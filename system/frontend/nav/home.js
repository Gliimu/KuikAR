/* home.js — the map at nav.kuikar.com.

   This host is the map without the till: anyone can look up a street, see which KuikAR shops and companies have
   pinned themselves there, and get the road route to one of them. Nothing here decides what a pin means or who
   may set one — a shop's pin is its own profile column (071, granted in 072), and this page reads only what the
   board has already published.

   The four questions go to the backend doors (/api/nav/*), which is where Nominatim and OSRM are asked: one
   request per second, duplicates collapsed, answers kept. That is why the finder runs on submit and not on
   every key — a live search box here would be a queue the reader watches, one second per letter.

   The tiles are the one thing this page fetches by itself. A map is a grid of images and sending each square
   through the API would only add a hop, so Leaflet pulls them from tile.openstreetmap.org and the credit line
   under the map is the attribution those tiles require. */

import '/js/sso.js?v=170';
import { API, currentPerson, mountShell } from '/tool/tool.js?v=170';

const $ = (id) => document.getElementById(id);

/* A person who has never said where they are gets the country, not a guess about their city. Abuja is simply
   where the map starts, and "Near me" is the choice that moves it. */
const START = { center: [9.06, 7.49], zoom: 11 };
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const INK = { market: 'nv-pin-shop', jobs: 'nv-pin-work', place: 'nv-pin-place' };

function say(node, message, kind = '') {
    node.textContent = message || '';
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

// ---------- the map ----------

const map = L.map($('nv-map'), {
    center: START.center,
    zoom: START.zoom,
    maxZoom: 19,
    scrollWheelZoom: false
});
L.tileLayer(TILES, { maxZoom: 19, attribution: TILE_CREDIT }).addTo(map);

const pins = L.layerGroup().addTo(map);
let pinned = [];
let chosen = null;
let chosenMarker = null;
let routeLine = null;

/* A pin made of markup rather than Leaflet's default images: this host ships no marker PNGs, and a pin drawn
   here can take the colour of what stands at it — a shop, a company, or a place only OpenStreetMap knows. */
function pinIcon(kind, isChosen) {
    const ink = INK[kind] || INK.place;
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
    const marker = L.marker(at(place), { icon: pinIcon(place.kind, isChosen) }).addTo(group);
    marker.bindTooltip(tipFor(place.name), { direction: 'top' });
    marker.on('click', () => choose(place));
    return marker;
}

/* One read of the board for the life of the page, then the visible squares decide what is drawn. Asking again
   on every pan would spend the per-address budget on the same handful of rows. */
async function loadPinned() {
    try {
        const data = await ask('/api/nav/places');
        pinned = (data.places || []).filter(holds);
    } catch (error) {
        pinned = [];
        say($('nv-find-say'), error.message, 'error');
    }
    drawPinned();
}

function drawPinned() {
    pins.clearLayers();
    const view = map.getBounds().pad(0.2);
    pinned.filter(place => view.contains(at(place))).forEach(place => drop(place, pins, false));
}

// ---------- the place panel ----------

function clearRoute() {
    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
    $('nv-turns').replaceChildren();
    $('nv-figure').hidden = true;
}

function clearChosen() {
    if (chosenMarker) { map.removeLayer(chosenMarker); chosenMarker = null; }
    clearRoute();
}

function actionsFor(place) {
    const acts = $('nv-acts');
    acts.replaceChildren();
    if (place.url) {
        const board = document.createElement('a');
        board.className = 'btn';
        board.href = place.url;
        board.textContent = place.kind === 'jobs' ? 'Open the company page' : 'Open the shop';
        acts.append(board);
    }
    const phone = document.createElement('a');
    phone.className = 'btn btn-quiet';
    phone.href = `https://www.google.com/maps/dir/?api=1&destination=${at(place).join(',')}`;
    phone.rel = 'noopener';
    phone.textContent = 'Directions in your phone';
    acts.append(phone);
}

function choose(place) {
    if (!holds(place)) return;
    clearChosen();
    chosen = place;
    chosenMarker = drop(place, map, true);
    map.panTo(at(place));

    $('nv-place').hidden = false;
    $('nv-kicker').textContent = place.source === 'kuikar'
        ? (place.kind === 'jobs' ? 'A company on KuikAR' : 'A shop on KuikAR')
        : (place.kind ? `On the map as a ${place.kind}` : 'On the map');
    $('nv-name').textContent = place.name;
    $('nv-note').textContent = place.note || '';
    $('nv-addr').textContent = place.address || label(place);
    actionsFor(place);
    say($('nv-route-say'), '');

    history.replaceState(null, '', `?to=${at(place).join(',')}&name=${encodeURIComponent(place.name)}`);
    $('nv-place').scrollIntoView({ block: 'nearest' });
}

$('nv-close').addEventListener('click', () => {
    clearChosen();
    chosen = null;
    $('nv-place').hidden = true;
    history.replaceState(null, '', location.pathname);
});

// ---------- the finder ----------

function resultRow(place) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'nv-result';

    const name = document.createElement('span');
    name.className = 'nv-result-name';
    name.textContent = place.name;

    const where = document.createElement('span');
    where.className = 'nv-result-where';
    where.textContent = place.address || label(place);

    const tag = document.createElement('span');
    tag.className = 'nv-result-tag';
    tag.textContent = place.source === 'kuikar'
        ? (place.kind === 'jobs' ? 'KuikAR company' : 'KuikAR shop')
        : (place.kind || 'on the map');

    row.append(name, where, tag);
    row.addEventListener('click', () => {
        $('nv-results').hidden = true;
        choose(place);
    });
    return row;
}

async function find(words) {
    const list = $('nv-results');
    say($('nv-find-say'), 'Asking the map…');
    list.replaceChildren();
    list.hidden = true;

    let data;
    try {
        data = await ask('/api/nav/search', { q: words });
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

    clearChosen();
    pins.clearLayers();
    places.forEach(place => drop(place, pins, false));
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
    switch (step.action) {
        case 'depart': return step.road ? `Set off along ${step.road}.` : 'Set off.';
        case 'arrive': return 'Arrive.';
        case 'roundabout': case 'rotary': return `Take the roundabout${road}.`;
        case 'merge': return `Merge${step.detail ? ` ${step.detail}` : ''}${road}.`;
        case 'fork': return `Keep ${step.detail || 'left'}${road}.`;
        case 'end of road': return `At the end of the road, turn${step.detail ? ` ${step.detail}` : ''}${road}.`;
        case 'new name': return `Continue${road}.`;
        default: return `Turn ${step.detail || ''}${road}.`;
    }
}

function distance(meters) {
    return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function drawRoute(data, fromName) {
    if (routeLine) map.removeLayer(routeLine);
    const line = data.geometry || [];
    routeLine = L.polyline(line, { className: 'nv-line', weight: 5, opacity: .9 }).addTo(map);
    if (line.length > 1) map.fitBounds(routeLine.getBounds().pad(0.25));

    const figure = $('nv-figure');
    figure.hidden = false;
    figure.replaceChildren();
    const strong = document.createElement('strong');
    strong.textContent = `${distance(data.distance_m)}, about ${Math.max(1, Math.round(data.duration_s / 60))} min by road`;
    const rest = document.createElement('span');
    // A district is bigger than a street, so routing "from Gwarinpa to Gwarinpa" is a real journey between
    // two points inside the same named area. Saying it twice would read like a bug, and saying one name would
    // hide where the seeker actually started, so the sentence owns the repetition.
    rest.textContent = fromName && fromName.toLowerCase() === chosen.name.toLowerCase()
        ? ` between two places both called ${chosen.name}.`
        : ` from ${fromName} to ${chosen.name}.`;
    figure.append(strong, rest);

    const list = $('nv-turns');
    list.replaceChildren();
    (data.steps || []).forEach(step => {
        const li = document.createElement('li');
        const words = document.createElement('span');
        words.textContent = turnWords(step);
        const after = document.createElement('em');
        after.textContent = distance(step.distance_m);
        li.append(words, after);
        list.append(li);
    });

    const hand = document.createElement('li');
    hand.className = 'nv-turn-go';
    const link = document.createElement('a');
    link.href = `https://www.google.com/maps/dir/?api=1&origin=${data.from}&destination=${data.to}&travelmode=driving`;
    link.rel = 'noopener';
    link.textContent = 'Take this route into your phone';
    hand.append(link);
    list.append(hand);
}

async function route(from, fromName) {
    if (!chosen) return;
    say($('nv-route-say'), 'Finding the road…');
    let data;
    try {
        data = await ask('/api/nav/route', {
            from: `${from.latitude},${from.longitude}`,
            to: `${at(chosen)[0]},${at(chosen)[1]}`
        });
    } catch (error) {
        say($('nv-route-say'), error.message, 'error');
        return;
    }
    say($('nv-route-say'), '');
    // The door echoes nothing back, so the hand-off link is built from the same two points that were asked.
    drawRoute({ ...data, from: `${from.latitude},${from.longitude}`, to: at(chosen).join(',') }, fromName);
}

$('nv-route-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!chosen) return;
    const words = $('nv-from').value.trim();
    if (!words) {
        say($('nv-route-say'), 'Say where you are starting from, or press Use my position.');
        return;
    }
    say($('nv-route-say'), 'Asking the map where that is…');
    let found;
    try {
        found = await ask('/api/nav/search', { q: words });
    } catch (error) {
        say($('nv-route-say'), error.message, 'error');
        return;
    }
    const start = (found.places || []).filter(holds)[0];
    if (!start) {
        say($('nv-route-say'), `Nothing answers to "${words}", so there is no way to start from there.`, 'error');
        return;
    }
    await route({ latitude: Number(start.latitude), longitude: Number(start.longitude) }, start.name);
});

$('nv-here').addEventListener('click', () => whereAmI(
    me => route(me, 'where you are now'),
    message => say($('nv-route-say'), message, 'error')
));

// ---------- start ----------

const person = await currentPerson();
mountShell({
    here: 'Nav',
    product: 'Nav',
    tool: 'nav',
    // The nav mark is cut with the host switches; until then the bar wears the house mark rather than a
    // fourteenth shape invented here.
    glyph: '/assets/logo.png?v=170',
    person,
    doors: [['#nv-find', 'Find a place', 'search'], ['#nv-map', 'The board’s pins', 'map-pin']],
    note: 'A pin is a shop’s own claim about where its door is.',
    trust: [['map-pin', 'Streets and searches come from OpenStreetMap, under ODbL'],
        ['shield-check', 'KuikAR shops appear only where the shop itself set a pin']],
    links: [['https://shop.kuikar.com', 'The market board'], ['https://account.kuikar.com', 'Your account']]
});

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
