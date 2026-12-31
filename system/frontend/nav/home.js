/* home.js — the map at nav.kuikar.com.

   This host is the map without the till: anyone can look up a street, see which KuikAR shops and companies have
   pinned themselves there, and get the road route to one of them. Nothing here decides what a pin means or who
   may set one — a shop's pin is its own profile column (071, granted in 072), and this page reads only what the
   board has already published.

   The surface is a map with cards floating on it, not a page with a map in it: the plate fills the window under
   the bar and the finder, the results and the place card sit over it. That is the shape every reader already
   knows from a maps app, and it is the shape that keeps the streets the largest thing on the screen.

   The four questions go to the backend doors (/api/nav/*), which is where Nominatim and OSRM are asked: one
   request per second, duplicates collapsed, answers kept. That is why the finder runs on submit and not on
   every key — a live search box here would be a queue the reader watches, one second per letter.

   The tiles are the one thing this page fetches by itself. A map is a grid of images and sending each square
   through the API would only add a hop, so Leaflet pulls them from tile.openstreetmap.org and the attribution
   in the corner is the credit those tiles require. */

import '/js/sso.js?v=174';
import { icon } from '/market/js/icons.js?v=174';
import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=174';

const $ = (id) => document.getElementById(id);

/* A person who has never said where they are gets the country, not a guess about their city. Abuja is simply
   where the map starts, and the crosshair is the choice that moves it. */
const START = { center: [9.06, 7.49], zoom: 11 };
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const INK = { market: 'nv-pin-shop', jobs: 'nv-pin-work', place: 'nv-pin-place' };

/* A landmark the team pinned by hand wears its own ink, never the shop's amber. A "market" pin that takes the shop
   colour reads as some vendor's claim about itself, and the reason a hand-pinned place exists at all is that the
   map had no answer for it. Keyed on the source, not the kind, because 074 lets one name be a bank or a market. */
function inkFor(place) {
    return place.source === 'landmark' ? 'nv-pin-land' : (INK[place.kind] || INK.place);
}

/* The kinds migration 074 allows, in the words a reader would say and with a mark this host already vendors. */
const SEED_SPOKEN = {
    bank: 'a bank', fuel: 'a fuel station', market: 'a market', hospital: 'a hospital', clinic: 'a clinic',
    school: 'a school', pharmacy: 'a pharmacy', estate: 'an estate', government: 'a government office',
    transport: 'a transport stop',
};
const SEED_GLYPH = {
    bank: 'banknote', fuel: 'flame', market: 'shopping-bag', hospital: 'heart-pulse', clinic: 'heart-pulse',
    school: 'graduation-cap', pharmacy: 'life-buoy', estate: 'building-2', government: 'building-2',
    transport: 'truck',
};

/* The vendored icon set has no device-position mark, and this one is three lines and a circle, so it is drawn
   here rather than added to a generated file. */
const CROSSHAIR = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" '
    + 'stroke-width="1.9" stroke-linecap="round" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="4.4"></circle>'
    + '<path d="M12 2.4v3.2M12 18.4v3.2M2.4 12h3.2M18.4 12h3.2"></path></svg>';

function say(node, message, kind = '') {
    node.textContent = message || '';
    // A line the reader cannot see is not a message, so writing one always reveals it. Only the code that
    // folds a panel away is allowed to hide the line again.
    if (message) node.hidden = false;
    node.classList.toggle('is-ok', kind === 'ok');
    node.classList.toggle('is-error', kind === 'error');
}

/* Every fetch to the doors ends here: a sentence the reader can act on, never a status code. The doors answer
   429 when one address has asked too often and 503 when the map service stayed silent, and calling either one
   "something went wrong" would waste the only advice the page has. */
async function ask(path, query) {
    const url = new URL(`${API}${path}`, location.href);
    Object.entries(query || {}).forEach(([key, value]) => {
        if (value !== '' && value !== null && value !== undefined) url.searchParams.set(key, value);
    });
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(data.error || 'Nav could not answer just now.');
        error.status = response.status;
        throw error;
    }
    return data;
}

function at(place) {
    return [Number(place.latitude), Number(place.longitude)];
}

function holds(place) {
    return Number.isFinite(Number(place?.latitude)) && Number.isFinite(Number(place?.longitude));
}

function label(place) {
    return [place.city, place.state].filter(Boolean).join(', ');
}

function addressOf(place) {
    return place.address || label(place);
}

// ---------- the map ----------

const map = L.map($('nv-map'), {
    center: START.center,
    zoom: START.zoom,
    maxZoom: 19,
    scrollWheelZoom: false,
    zoomControl: false
});
L.tileLayer(TILES, { maxZoom: 19, attribution: TILE_CREDIT }).addTo(map);

/* The corner stack, bottom right: the reader's own position above the zoom wheel, the attribution under both.
   Leaflet puts each new control at the top of its corner, so the zoom is asked for first to land below the
   crosshair — the seat a maps app gives the recenter button. */
const Locate = L.Control.extend({
    onAdd() {
        const wrap = L.DomUtil.create('div', 'nv-fab-wrap');
        const btn = L.DomUtil.create('button', 'nv-fab');
        btn.type = 'button';
        btn.id = 'nv-near';
        btn.setAttribute('aria-label', 'Find places near me');
        btn.title = 'Near me';
        btn.innerHTML = CROSSHAIR;
        L.DomEvent.disableClickPropagation(btn);
        L.DomEvent.disableScrollPropagation(wrap);
        wrap.append(btn);
        return wrap;
    }
});
L.control.zoom({ position: 'bottomright' }).addTo(map);
new Locate({ position: 'bottomright' }).addTo(map);
L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 110 }).addTo(map);

const pins = L.layerGroup().addTo(map);
/* The picks from the last search keep their own layer. Board pins are redrawn every time the view moves, so
   sharing one group meant choosing a result — which pans the map — erased the other results beside it. */
const picksLayer = L.layerGroup().addTo(map);
let pinned = [];
let chosen = null;
let chosenMarker = null;
let routeLine = null;
let routeCasing = null;
let routeStart = null;

/* Four ways of going, and each is a different road rather than the same road re-labelled: the door routes the
   car on the road graph, the foot and the bicycle on the pedestrian and cycle graphs, and a motorcycle on the
   two-wheel graph — the only free router that costs for one sends it down roads a bicycle may not use, at
   speeds well under a car's. A bus is not offered because no free router answers it, and the seeker's own phone
   does. The handoff has no two-wheel value, so a motorcycle is handed over as the road vehicle it is. */
const MODE_SPOKEN = { driving: 'by car', motorcycle: 'by motorcycle', walking: 'on foot', cycling: 'by bicycle' };
const MODE_HANDOFF = { driving: 'driving', motorcycle: 'driving', walking: 'walking', cycling: 'bicycling' };
const MODE_GLYPH = { driving: 'car-front', motorcycle: 'motorcycle', walking: 'footprints', cycling: 'bike' };
let mode = 'driving';
let lastTrip = null;
/* Each mode answers at its own speed — a cycle graph can take seconds longer than the road one — so an answer
   that arrives after the seeker has already picked again is stale, and painting it would put one vehicle's
   minutes under another vehicle's mark. Every ask takes a number, and only the newest one is allowed to draw. */
let tripSeq = 0;

/* A pin made of markup rather than Leaflet's default images: this host ships no marker PNGs, and a pin drawn
   here can take the colour of what stands at it — a shop, a company, a place only OpenStreetMap knows, or a
   landmark the team pinned by hand. */
function pinIcon(place, isChosen) {
    const ink = inkFor(place);
    return L.divIcon({
        className: `nv-pin ${ink}${isChosen ? ' is-chosen' : ''}`,
        html: '<span></span>',
        iconSize: [22, 28],
        iconAnchor: [11, 26],
        tooltipAnchor: [0, -22]
    });
}

// A node and not a string: a shop's name is its own words and must never be read back as markup.
function tipFor(text) {
    const tip = document.createElement('span');
    tip.textContent = text;
    return tip;
}

function drop(place, group, isChosen) {
    const marker = L.marker(at(place), { icon: pinIcon(place, isChosen) }).addTo(group);
    marker.bindTooltip(tipFor(place.name), { direction: 'top' });
    marker.on('click', () => choose(place));
    return marker;
}

/* One read of the board for the life of the page, then the visible squares decide what is drawn. Asking again
   on every pan would spend the per-address budget on the same handful of rows. */
async function loadPinned() {
    let read = false;
    try {
        const data = await ask('/api/nav/places');
        pinned = (data.places || []).filter(holds);
        read = true;
    } catch (error) {
        pinned = [];
        say($('nv-find-say'), error.message, 'error');
    }
    drawPinned();
    /* The panel's line is a count, so it is only said when the count is real: a board that could not be read
       would otherwise be reported to the reader as an empty one. The two kinds of mark are counted apart because
       they mean different things — one is a vendor's own claim, the other a place the team pinned by hand. */
    const marks = pinned.filter(place => place.source === 'landmark').length;
    const doors = pinned.length - marks;
    setPanelNote('A pin is a shop’s own claim about where its door is. ' + (read
        ? `${doors} ${doors === 1 ? 'business has' : 'businesses have'} one so far`
            + (marks ? `, and ${marks} ${marks === 1 ? 'place is' : 'places are'} pinned by hand.` : '.')
        : 'The board could not be read just now.'));
    return read;
}

function drawPinned() {
    pins.clearLayers();
    const view = map.getBounds().pad(0.2);
    pinned.filter(place => view.contains(at(place))).forEach(place => drop(place, pins, false));
}

// ---------- the place card ----------

function clearRoute() {
    for (const layer of [routeLine, routeCasing, routeStart]) {
        if (layer) map.removeLayer(layer);
    }
    routeLine = routeCasing = routeStart = null;
    $('nv-turns').replaceChildren();
    $('nv-figure').hidden = true;
    $('nv-route-form').hidden = true;
}

function clearChosen() {
    if (chosenMarker) { map.removeLayer(chosenMarker); chosenMarker = null; }
    clearRoute();
}

function cardButton(label, opts = {}) {
    const node = document.createElement(opts.onClick ? 'button' : 'a');
    node.className = `btn btn-sm${opts.quiet ? ' btn-quiet' : ''}`;
    if (opts.onClick) {
        node.type = 'button';
        node.addEventListener('click', opts.onClick);
    } else {
        node.href = opts.href;
        if (/^https?:/.test(opts.href)) node.rel = 'noopener';
    }
    if (opts.glyph) {
        const mark = document.createElement('span');
        mark.className = 'nv-act-ico';
        mark.setAttribute('aria-hidden', 'true');
        mark.innerHTML = icon(opts.glyph, { class: 'mk-ico-sm' });
        node.append(mark);
    }
    node.append(document.createTextNode(label));
    return node;
}

/* Directions is the reason the card exists, so it leads and the exits follow. The phone's own maps are offered
   because a free router has no voice guidance, and a reader already in a car needs that. */
function actionsFor(place) {
    const acts = $('nv-acts');
    acts.replaceChildren();
    acts.append(cardButton('Directions', {
        glyph: 'arrow-up-right',
        onClick: openRoute
    }));
    if (place.url) {
        acts.append(cardButton(place.kind === 'jobs' ? 'The company page' : 'Open the shop', {
            href: place.url, quiet: true
        }));
    }
    acts.append(cardButton('In my phone', {
        quiet: true,
        href: `https://www.google.com/maps/dir/?api=1&destination=${at(place).join(',')}&travelmode=driving`
    }));
}

function openRoute() {
    const form = $('nv-route-form');
    form.hidden = false;
    $('nv-to').value = chosen ? chosen.name : '';
    $('nv-from').focus();
}

/* Nominatim hands back its own column name — "amenity", "shop", "tourism" — which is a schema word, not
   something a reader would say about a place. The common ones are translated; the rest at least get the
   article that matches their own first letter, which the generic "a" got wrong in production. */
const KIND_SPOKEN = {
    amenity: 'a place', shop: 'a shop', tourism: 'a landmark', historic: 'a landmark',
    leisure: 'a place', office: 'an office', craft: 'a workshop', building: 'a building',
    highway: 'a road', place: 'an area', natural: 'an area', landuse: 'an area',
    waterway: 'a waterway', railway: 'a railway', boundary: 'a boundary', route: 'a route',
};
function kindPhrase(kind) {
    if (SEED_SPOKEN[kind]) return SEED_SPOKEN[kind];
    if (KIND_SPOKEN[kind]) return KIND_SPOKEN[kind];
    return /^[aeiou]/i.test(kind) ? `an ${kind}` : `a ${kind}`;
}
function kindChip(kind) {
    if (!kind) return 'On the map';
    const spoken = kindPhrase(kind).replace(/^an?\s+/, '');
    return spoken.charAt(0).toUpperCase() + spoken.slice(1);
}

function choose(place) {
    if (!holds(place)) return;
    clearChosen();
    chosen = place;
    chosenMarker = drop(place, map, true);
    map.panTo(at(place));

    const card = $('nv-place');
    card.hidden = false;
    $('nv-peek').hidden = true;
    $('nv-results').hidden = true;
    // The line above reads "pick the one you mean", which stops being true the moment one is picked.
    $('nv-find-say').hidden = true;
    $('nv-kicker').textContent = place.source === 'kuikar'
        ? (place.kind === 'jobs' ? 'A company on KuikAR' : 'A shop on KuikAR')
        : place.source === 'landmark'
            ? `Pinned by KuikAR${place.kind ? ` as ${kindPhrase(place.kind)}` : ''}`
            : (place.kind ? `On the map as ${kindPhrase(place.kind)}` : 'On the map');
    $('nv-name').textContent = place.name;
    $('nv-note').textContent = place.note || '';
    $('nv-note').hidden = !place.note;
    $('nv-addr').textContent = addressOf(place);
    actionsFor(place);
    say($('nv-route-say'), '');

    history.replaceState(null, '', `?to=${at(place).join(',')}&name=${encodeURIComponent(place.name)}`);
}

/* The card is a sheet laid over the map, and on a phone it can be half the screen. Folding it away hides the
   sheet and nothing else: the road, the pins and where you are all stay drawn, because the reason to fold is to
   look at them. */
function foldCard(on) {
    const card = $('nv-place');
    const peek = $('nv-peek');
    if (on) {
        if (card.hidden) return;
        card.hidden = true;
        $('nv-peek-word').textContent = chosen ? `Show ${chosen.name}` : 'Show the card';
        peek.hidden = false;
        $('nv-words').focus();
        return;
    }
    if (peek.hidden && card.hidden) return;
    peek.hidden = true;
    card.hidden = false;
    card.focus();
}

$('nv-fold').addEventListener('click', () => foldCard(true));
$('nv-peek').addEventListener('click', () => foldCard(false));

$('nv-close').addEventListener('click', () => {
    clearChosen();
    chosen = null;
    lastTrip = null;
    $('nv-place').hidden = true;
    $('nv-peek').hidden = true;
    // Closing a place goes back to the picks it came from, the same way a map sheet does.
    const picks = $('nv-results').children.length > 0;
    $('nv-results').hidden = !picks;
    $('nv-find-say').hidden = !picks;
    history.replaceState(null, '', location.pathname);
    $('nv-words').focus();
});

// ---------- the finder ----------

/* Ask about what is in front of the reader. Measured on 2026-12-30: "chicken republic" with no box answers with
   Lagos branches while the map sits on Abuja, and with this box it answers with the station across town. The door
   uses it as a bias and not a filter, so naming another city still finds that city. */
function lookBox() {
    const view = map.getBounds();
    const sw = view.getSouthWest();
    const ne = view.getNorthEast();
    return {
        south_west: `${sw.lat.toFixed(5)},${sw.lng.toFixed(5)}`,
        north_east: `${ne.lat.toFixed(5)},${ne.lng.toFixed(5)}`
    };
}

function resultRow(place) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'nv-result';

    const badge = document.createElement('span');
    badge.className = `nv-result-badge ${inkFor(place).replace('nv-pin-', 'nv-tint-')}`;
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = icon(
        place.source === 'kuikar' ? 'store' : (SEED_GLYPH[place.kind] || 'map-pin'),
        { class: 'mk-ico-sm' }
    );

    const text = document.createElement('span');
    text.className = 'nv-result-text';
    const name = document.createElement('span');
    name.className = 'nv-result-name';
    name.textContent = place.name;
    const where = document.createElement('span');
    where.className = 'nv-result-where';
    where.textContent = addressOf(place);
    text.append(name, where);

    const tag = document.createElement('span');
    tag.className = 'nv-result-tag';
    tag.textContent = place.source === 'kuikar'
        ? (place.kind === 'jobs' ? 'KuikAR company' : 'KuikAR shop')
        // "pinned" is the one word that separates a place a person placed here from one the map already knew.
        : place.source === 'landmark' ? `${kindChip(place.kind)} · pinned` : kindChip(place.kind);

    row.append(badge, text, tag);
    row.addEventListener('click', () => choose(place));
    return row;
}

async function find(words) {
    const list = $('nv-results');
    say($('nv-find-say'), 'Asking the map…');
    list.replaceChildren();
    list.hidden = true;
    clearChosen();
    lastTrip = null;
    $('nv-place').hidden = true;
    $('nv-peek').hidden = true;

    let data;
    try {
        data = await ask('/api/nav/search', { q: words, ...lookBox() });
    } catch (error) {
        say($('nv-find-say'), error.message, 'error');
        return;
    }

    const places = (data.places || []).filter(holds);
    if (!places.length) {
        say($('nv-find-say'), `Nothing on the mapped streets answers to "${words}". Name the area as well as the `
            + 'street, or move the pin by hand from the shop’s own profile.');
        return;
    }
    places.forEach(place => list.append(resultRow(place)));
    list.hidden = false;
    say($('nv-find-say'),
        places.length === 1 ? 'One place answers to that.' : `${places.length} places answer to that. Pick the one you mean.`);

    picksLayer.clearLayers();
    places.forEach(place => drop(place, picksLayer, false));
    if (places.length > 1) map.fitBounds(L.latLngBounds(places.map(at)).pad(0.3));
}

$('nv-find').addEventListener('submit', (event) => {
    event.preventDefault();
    const words = $('nv-words').value.trim();
    if (words.length < 3) {
        say($('nv-find-say'), 'Type at least three letters, like Wuse or Ahmadu Bello Way.');
        return;
    }
    find(words);
});

/* The reader's position is asked for only when they press something, and it is used for the one question on the
   screen: two numbers in the next request, kept nowhere. */
function whereAmI(onFound, onFailed) {
    if (!navigator.geolocation) {
        onFailed('This browser will not say where you are. Type the area instead.');
        return;
    }
    say($('nv-find-say'), 'Finding your position…');
    navigator.geolocation.getCurrentPosition(
        fix => onFound({ latitude: +fix.coords.latitude.toFixed(6), longitude: +fix.coords.longitude.toFixed(6) }),
        () => onFailed('Your position was not given, so type the area or street you are starting from.'),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
    );
}

$('nv-near').addEventListener('click', () => whereAmI(async (me) => {
    map.setView([me.latitude, me.longitude], 15);
    drawPinned();
    try {
        const back = await ask('/api/nav/reverse', { latitude: me.latitude, longitude: me.longitude });
        say($('nv-find-say'), `You are near ${back.name || back.address}.`, 'ok');
        find(`${back.name || ''} ${back.city || ''}`.trim() || 'Abuja');
    } catch (error) {
        say($('nv-find-say'), error.message, 'error');
    }
}, message => say($('nv-find-say'), message, 'error')));

// ---------- the route ----------

function turnWords(step) {
    const road = step.road ? ` onto ${step.road}` : '';
    /* A U-turn arrives two ways: OSRM calls it a turn whose detail is uturn, the other engine names the action.
       Either way "Turn uturn" is not something to put in front of a person about to drive. */
    if (step.action === 'u-turn' || step.detail === 'uturn') return `Make a U-turn${road}.`;
    switch (step.action) {
        case 'depart': return step.road ? `Set off along ${step.road}.` : 'Set off.';
        case 'arrive': return 'Arrive.';
        case 'roundabout': case 'rotary': return `Take the roundabout${road}.`;
        case 'merge': return `Merge${step.detail ? ` ${step.detail}` : ''}${road}.`;
        case 'fork': return `Keep ${step.detail || 'left'}${road}.`;
        case 'end of road': return `At the end of the road, turn${step.detail ? ` ${step.detail}` : ''}${road}.`;
        case 'continue': return `Continue${step.detail ? ` ${step.detail}` : ''}${road}.`;
        case 'ferry': return `Take the ferry${road}.`;
        case 'new name': return `Continue${road}.`;
        default: return `Turn ${step.detail || ''}${road}.`;
    }
}

/* One arrow glyph turned to the way the road bends, so the list reads top to bottom as a route rather than as
   sentences. The vendored arrow points right, so the angle is measured from there. */
const TURN_ANGLE = {
    'sharp left': 135, left: 180, 'slight left': 225, straight: 270,
    'slight right': 315, right: 0, 'sharp right': 45
};

function turnAngle(step) {
    const action = step.action || '';
    const detail = step.detail || '';
    if (action === 'arrive') return null;
    if (action === 'depart' || action === 'new name') return 270;
    if (action === 'roundabout' || action === 'rotary') return 0;
    // A U-turn doubles back, and a ferry carries you where the road does not: neither is a bend to point at.
    if (action === 'u-turn' || detail === 'uturn') return 135;
    if (action === 'ferry') return 270;
    const key = `${detail} ${action}`.trim();
    for (const phrase of ['sharp left', 'sharp right', 'slight left', 'slight right', 'left', 'right', 'straight']) {
        if (key.includes(phrase)) return TURN_ANGLE[phrase];
    }
    return 270;
}

function distance(meters) {
    return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

/* The clock a mode arrives at, from the seconds the router gave and this device's own time. Nav knows no
   traffic and no bus timetable, so the one honest anchor is leaving now — which the sentence says out loud
   rather than leaving the reader to assume. */
function arrival(seconds) {
    const now = new Date();
    const lands = new Date(now.getTime() + seconds * 1000);
    const clock = lands.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return lands.toDateString() === now.toDateString() ? clock : `${clock} tomorrow`;
}

/* How long a trip takes, said the way a person says it: minutes alone under an hour, and hours first once the
   journey is longer than that. "142 min" is what a router returns, not what anyone answers with. A remainder of
   nothing is left as the round hour — "2hr" — because inventing "0min" would claim a precision the router does
   not have. */
function spokenTime(seconds) {
    const mins = Math.max(1, Math.round(Number(seconds || 0) / 60));
    if (mins < 60) return mins === 1 ? '1 min' : `${mins} mins`;
    const hours = Math.floor(mins / 60);
    const left = mins % 60;
    return left ? `${hours}hr ${left}min` : `${hours}hr`;
}

/* The road is drawn twice: a wide pale line under a narrower one, which is how a route stays readable where the
   streets underneath are crowded. One line alone disappears into the map at zoom 13. */
function paintLine(line) {
    routeCasing = L.polyline(line, { className: 'nv-line-case', weight: 9, opacity: .95 }).addTo(map);
    routeLine = L.polyline(line, { className: 'nv-line', weight: 5, opacity: 1 }).addTo(map);
}

function drawRoute(data, fromName) {
    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
    if (routeCasing) { map.removeLayer(routeCasing); routeCasing = null; }
    if (routeStart) { map.removeLayer(routeStart); routeStart = null; }

    const line = data.geometry || [];
    paintLine(line);
    routeStart = L.circleMarker(data.from.split(',').map(Number), {
        className: 'nv-line-start', radius: 5.5
    }).addTo(map);
    if (line.length > 1) map.fitBounds(routeLine.getBounds().pad(0.25));

    const figure = $('nv-figure');
    figure.hidden = false;
    figure.replaceChildren();
    const spoken = MODE_SPOKEN[data.mode] || MODE_SPOKEN.driving;
    const strong = document.createElement('strong');
    strong.textContent = `${distance(data.distance_m)} · about ${spokenTime(data.duration_s)} ${spoken}`;
    const rest = document.createElement('span');
    // A district is bigger than a street, so routing "from Gwarinpa to Gwarinpa" is a real journey between
    // two points inside the same named area. Saying it twice would read like a bug, and saying one name would
    // hide where the seeker actually started, so the sentence owns the repetition.
    rest.textContent = fromName && fromName.toLowerCase() === chosen.name.toLowerCase()
        ? ` between two places both called ${chosen.name}.`
        : ` from ${fromName} to ${chosen.name}.`;
    const via = (data.steps || [])
        .filter(step => step.road && step.action !== 'depart')
        .reduce((best, step) => (step.distance_m > (best?.distance_m || 0) ? step : best), null);
    figure.append(strong, rest);
    const eta = document.createElement('span');
    eta.className = 'nv-figure-eta';
    eta.textContent = `Arrive about ${arrival(data.duration_s)} leaving now — no traffic is in it.`;
    figure.append(eta);
    if (via) {
        const road = document.createElement('span');
        road.className = 'nv-figure-via';
        road.textContent = `via ${via.road}`;
        figure.append(document.createElement('br'), road);
    }

    const list = $('nv-turns');
    list.replaceChildren();
    (data.steps || []).forEach(step => {
        const li = document.createElement('li');
        li.className = 'nv-turn';

        const mark = document.createElement('span');
        mark.className = 'nv-turn-mark';
        const angle = turnAngle(step);
        if (angle === null) mark.innerHTML = icon('map-pin', { class: 'mk-ico-sm' });
        else {
            mark.innerHTML = icon('arrow-right', { class: 'mk-ico-sm' });
            mark.style.setProperty('--turn', `${angle}deg`);
        }

        const words = document.createElement('span');
        words.className = 'nv-turn-words';
        words.textContent = turnWords(step);
        const after = document.createElement('em');
        after.textContent = distance(step.distance_m);
        li.append(mark, words, after);
        list.append(li);
    });

    const hand = document.createElement('li');
    hand.className = 'nv-turn-go';
    const link = document.createElement('a');
    link.className = 'btn btn-sm btn-quiet nv-turn-hand';
    link.href = `https://www.google.com/maps/dir/?api=1&origin=${data.from}&destination=${data.to}&travelmode=${MODE_HANDOFF[data.mode] || 'driving'}`;
    link.rel = 'noopener';
    link.textContent = 'Take this route into my phone';
    hand.append(link);
    list.append(hand);
}

async function route(from, fromName) {
    if (!chosen) return;
    const seq = ++tripSeq;
    lastTrip = { from, fromName };
    $('nv-route-form').hidden = false;
    foldCard(false);
    say($('nv-route-say'), `Finding the way ${MODE_SPOKEN[mode]}…`);
    let data;
    try {
        data = await ask('/api/nav/route', {
            from: `${from.latitude},${from.longitude}`,
            to: `${at(chosen)[0]},${at(chosen)[1]}`,
            mode
        });
    } catch (error) {
        if (seq !== tripSeq) return;
        say($('nv-route-say'), error.message, 'error');
        return;
    }
    if (seq !== tripSeq) return;
    say($('nv-route-say'), '');
    // The door echoes nothing back, so the hand-off link is built from the same two points that were asked.
    drawRoute({ ...data, from: `${from.latitude},${from.longitude}`, to: at(chosen).join(',') }, fromName);
}

/* Pressing a mode re-asks for the same journey on that network. If no journey is open yet the choice simply
   waits for the next one, which is what a picker is for. */
$('nv-modes').addEventListener('click', (event) => {
    const chip = event.target.closest('.nv-mode');
    if (!chip || !MODE_SPOKEN[chip.dataset.mode] || chip.dataset.mode === mode) return;
    mode = chip.dataset.mode;
    for (const other of $('nv-modes').querySelectorAll('.nv-mode')) {
        const on = other.dataset.mode === mode;
        other.classList.toggle('is-on', on);
        other.setAttribute('aria-pressed', String(on));
    }
    if (lastTrip) route(lastTrip.from, lastTrip.fromName);
});

$('nv-route-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!chosen) return;
    const words = $('nv-from').value.trim();
    if (!words) {
        say($('nv-route-say'), 'Say where you are starting from, or press From where I am.');
        return;
    }
    say($('nv-route-say'), 'Asking the map where that is…');
    let found;
    try {
        // Choosing a place panned the map onto it, so the box here is the destination's neighbourhood — which is
        // where a person giving an area rather than a street address means their start to be found.
        found = await ask('/api/nav/search', { q: words, ...lookBox() });
    } catch (error) {
        say($('nv-route-say'), error.message, 'error');
        return;
    }
    const start = (found.places || []).filter(holds)[0];
    if (!start) {
        say($('nv-route-say'), `Nothing answers to "${words}", so there is no way to start from there.`, 'error');
        return;
    }
    $('nv-from').value = start.name;
    await route({ latitude: Number(start.latitude), longitude: Number(start.longitude) }, start.name);
});

$('nv-here').addEventListener('click', () => whereAmI(
    me => { $('nv-from').value = 'where you are now'; route(me, 'where you are now'); },
    message => say($('nv-route-say'), message, 'error')
));

// ---------- the chrome that is drawn, not typed ----------

$('nv-search-ico').innerHTML = icon('search', { class: 'mk-ico-sm' });
$('nv-close').innerHTML = icon('x', { class: 'mk-ico-sm' });
$('nv-fold').innerHTML = icon('chevron-down', { class: 'mk-ico-sm' });
$('nv-peek-ico').innerHTML = icon('chevron-down', { class: 'mk-ico-sm' });

/* The chips wear the machine instead of its name: a row of vehicles is read faster than a row of words and asks
   nothing of the seeker's language. The name stays on the button, where a reader still hears it. */
for (const chip of $('nv-modes').querySelectorAll('.nv-mode')) {
    chip.innerHTML = icon(MODE_GLYPH[chip.dataset.mode] || 'circle-help');
}

// ---------- the account panel's doors ----------

/* The two doors in the avatar panel name things on this page, so they do the thing instead of letting the
   browser jump the address bar to an id and leave the map where it was. Each one takes the panel's own link,
   and the panel closes itself on the click the shell already answers. */
function takeDoor(hash, act) {
    const link = document.querySelector(`#tool-account a[href="${hash}"]`);
    if (!link) return;
    link.addEventListener('click', (event) => {
        event.preventDefault();
        act();
    });
}

/* Pull the map onto every place the board has claimed. The read is asked for again rather than trusted from
   page-open, because a shop owner who sets a pin in another tab should see it land when asked for pins. */
async function showPins() {
    const read = await loadPinned();
    if (!read || !pinned.length) {
        if (read) {
            say($('nv-find-say'), 'No shop has set a pin yet. A shop owner does that under Shop details on the market board.');
        }
        return;
    }
    map.fitBounds(L.latLngBounds(pinned.map(at)), { padding: [60, 60], maxZoom: 15 });
    say($('nv-find-say'), pinned.length === 1
        ? '1 place is pinned. Tap the mark to see the shop it belongs to.'
        : `${pinned.length} places are pinned — each mark is the shop's own claim, not a verified address.`);
}

// ---------- start ----------

const person = await currentPerson();
mountShell({
    here: 'Nav',
    product: 'Nav',
    tool: 'nav',
    glyph: '/assets/platform-nav-glyph.svg?v=174',
    person,
    doors: [['#nv-words', 'Find a place', 'search'], ['#nv-map', 'The board’s pins', 'map-pin']],
    note: 'A pin is a shop’s own claim about where its door is.',
    trust: [['map-pin', 'Streets and searches come from OpenStreetMap, under ODbL'],
        ['shield-check', 'KuikAR shops appear only where the shop itself set a pin']],
    links: [['https://shop.kuikar.com', 'The market board'], ['https://account.kuikar.com', 'Your account']]
});

takeDoor('#nv-words', () => {
    const words = $('nv-words');
    words.focus();
    words.select();
});
takeDoor('#nv-map', showPins);

await loadPinned();
map.on('moveend', drawPinned);

/* A link from a shop's card, or two numbers someone pasted: arrive with the place already chosen, so the page
   is useful the moment it opens. */
const opened = new URLSearchParams(location.search);
const aimed = (opened.get('to') || '').split(',').map(Number);
if (aimed.length === 2 && Number.isFinite(aimed[0]) && Number.isFinite(aimed[1])) {
    choose({
        source: 'osm',
        kind: 'place',
        name: opened.get('name') || 'That place',
        note: '',
        address: '',
        latitude: aimed[0],
        longitude: aimed[1],
        url: ''
    });
    map.setView(aimed, 15);
}
