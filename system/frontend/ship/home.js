/* home.js — the delivery desk at ship.kuikar.com.

   This host is Delivery without the till: a shop writes a waybill here, names the rider it sent, taps what happened
   and hands the buyer a code. The rules of a waybill — that it belongs to a place, that a status means a person said
   it, that the trail only ever appends — live in the three tables of 075 and the doors under /api/ship/*, so nothing
   on this page decides those things on its own. What lives here is the surface: the sign-in that gets a till session
   onto the host, the picker that hands a business in, the two pins a parcel needs, and the board.

   Two things this page never does. It does not guess a place: a door is a mark a person put on the map, or a pick
   from the map's own answer, never a suburb inferred from typed words. And it does no arithmetic with money — the
   "to bring back" figure is the shop's own number, counted from the open waybills by the server. */

import '/js/sso.js?v=174';
import { API, currentPerson, mountShell } from '/tool/tool.js?v=174';
import { supabase } from '/js/config/supabaseClient.js?v=174';
import { rememberSession } from '/js/utils/sessionBridge.js?v=174';

const $ = (id) => document.getElementById(id);
const CODE = /^SD-[0-9A-F]{8}$/;
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const LEAFLET = ['/nav/vendor/leaflet.css', '/nav/vendor/leaflet.js'];
/* The country, not a guess about the shop's city — the same starting plate the shop's own pin picker opens on. */
const START = { center: [9.06, 7.49], zoom: 7 };

const faces = ['sh-gate', 'sh-till', 'sh-choose', 'sh-figures', 'sh-new', 'sh-riders', 'sh-board'];

function open(...visible) {
    for (const id of faces) $(id).hidden = !visible.includes(id);
}

function say(node, message, kind = '') {
    node.textContent = message || '';
    node.classList.toggle('is-ok', kind === 'ok');
    node.classList.toggle('is-error', kind === 'error');
}

/* The desk doors read a bearer token, exactly as the till's own doors do: a waybill is written by the login that runs
   the place, and the sealed shared cookie only ever proves an account to the businesses picker. Every write and every
   read of the book goes through here so the token is never forgotten on one door. */
async function deskFetch(path, options = {}) {
    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch(`${API}${path}`, {
        cache: 'no-store',
        ...options,
        headers: {
            accept: 'application/json',
            ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
            ...(options.body ? { 'content-type': 'application/json' } : {})
        }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'The desk did not answer. Try again in a moment.');
    return body;
}

const deskPost = (path, payload) => deskFetch(path, { method: 'POST', body: JSON.stringify(payload || {}) });

const held = (value) => String(value ?? '').trim() !== '' && Number.isFinite(Number(value));

function moneyOf(value) {
    const n = Number(value);
    return Number.isFinite(n) ? `₦${n.toLocaleString('en-NG')}` : '—';
}

function clockOf(iso) {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    return at.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/* Hours and minutes the way a person says them, so a board never reads "134 min". Under an hour it is minutes
   alone; a round hour says the hour and nothing after it — the same shape Nav's arrival line uses. */
function spoken(seconds) {
    const mins = Math.max(1, Math.round(Number(seconds) / 60));
    if (mins < 60) return `${mins} mins`;
    const hours = Math.floor(mins / 60);
    const rest = mins % 60;
    return rest ? `${hours}hr ${rest}min` : `${hours}hr`;
}

/* ---------- The public door ---------- */

$('look-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const code = $('look-code').value.trim().toUpperCase();
    if (!CODE.test(code)) {
        return say($('sh-state'), 'A delivery code looks like SD-1A2B3C4D — check it against the message you were sent.', 'error');
    }
    // The code is the address. Opening it as a page means a customer can forward it to somebody else, and it is the
    // same page the link on a waybill card points at.
    window.location.assign(`/${encodeURIComponent(code)}`);
});

/* ---------- Signing a business in ---------- */

async function openTool(businessId, button) {
    button.disabled = true;
    button.textContent = 'Opening…';
    try {
        const response = await fetch(`${API}/api/account/open`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tool: 'ship', business_id: businessId })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.url) throw new Error(body.error || 'That business could not be opened.');

        /* The token rides in the fragment and is spent while this host boots, so the address has to be loaded
           rather than merely changed — a bare hash change would leave home.js running against the old session. */
        const target = new URL(body.url, window.location.href);
        if (target.origin !== window.location.origin) return window.location.assign(body.url);
        history.replaceState(null, '', `${target.pathname}${target.search}${target.hash}`);
        window.location.reload();
    } catch (error) {
        button.disabled = false;
        button.textContent = 'Open Delivery';
        say($('sh-state'), error.message, 'error');
    }
}

function businessRow(business) {
    const node = document.createElement('div');
    node.className = 'tool-row';

    const name = document.createElement('p');
    name.className = 'tool-row-name';
    name.textContent = business.name;

    const meta = document.createElement('p');
    meta.className = 'tool-row-meta';
    meta.textContent = business.has_till
        ? `Till ${business.code} · signs in as ${business.login}`
        : 'No till has been opened for this business, so it has no login for a waybill to be written under yet';

    const acts = document.createElement('div');
    acts.className = 'tool-row-actions';
    if (business.has_till) {
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'btn btn-sm btn-primary';
        go.textContent = 'Open Delivery';
        go.addEventListener('click', () => openTool(business.id, go));
        acts.append(go);
    }
    node.append(name, meta, acts);
    return node;
}

async function loadBusinesses() {
    const response = await fetch(`${API}/api/ship/businesses`, { credentials: 'include', cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(body.businesses)) {
        open('sh-gate');
        say($('sh-state'), body.error || 'Your businesses could not be read right now.', 'error');
        return;
    }
    if (!body.businesses.length) {
        open('sh-gate');
        say($('sh-state'), 'Your account has no business yet. A waybill belongs to a business, so start one on your '
            + 'account page first — or sign in with a till login.');
        return;
    }
    $('choose-list').replaceChildren(...body.businesses.map(businessRow));
    open('sh-choose');
}

/* The till's own password, for the manager or attendant who has a till login and no account page to hand off from.
   A login that runs a shop on the board rather than a till answers here too: the desk takes either and files the
   waybill under whichever place the login actually runs, which is a question the server answers, not this page. */
async function signIn(event) {
    event.preventDefault();
    const button = $('till-go');
    const business = $('till-business').value.trim();
    const user = $('till-user').value.trim();
    const pass = $('till-pass').value;
    if (!business || !user || !pass) return say($('sh-state'), 'Fill in the business, your login and your password.');

    button.disabled = true;
    say($('sh-state'), 'Signing in…');
    try {
        const lookup = await fetch(`${API}/api/resolve-org`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ business })
        });
        const found = await lookup.json().catch(() => ({}));
        if (!lookup.ok) throw new Error(found.error || 'That business was not found.');

        /* The same two handles the till itself tries: a staff login lives at the till namespace, and a business
           started from the account page also answers as the owner's own handle. */
        const staff = `${found.staff_prefix ? `${found.staff_prefix}.${user}` : user}@pos.kuikar.com`;
        let attempt = await supabase.auth.signInWithPassword({ email: staff, password: pass });
        if (attempt.error && found.prefix) {
            const owner = `${found.prefix}.${user}${found.domain || '@kuikar.com'}`;
            attempt = await supabase.auth.signInWithPassword({ email: owner, password: pass });
        }
        if (attempt.error) throw new Error(attempt.error.message || 'Invalid login credentials.');

        // Share this sign-in before the page moves, exactly as the till does, so the next KuikAR product a manager
        // opens already knows them.
        await rememberSession();
        $('till-pass').value = '';
        say($('sh-state'), '');
        await loadDesk();
    } catch (error) {
        say($('sh-state'), error.message || 'Sign in failed.', 'error');
    } finally {
        button.disabled = false;
    }
}

/* ---------- The two pins ---------- */

let leafletAsk = null;

function loadLeaflet() {
    if (leafletAsk) return leafletAsk;
    leafletAsk = new Promise((resolve, reject) => {
        const sheet = document.createElement('link');
        sheet.rel = 'stylesheet';
        sheet.href = LEAFLET[0];
        document.head.append(sheet);
        const script = document.createElement('script');
        script.src = LEAFLET[1];
        script.onload = () => resolve(window.L);
        script.onerror = () => {
            leafletAsk = null;
            reject(new Error('The map library did not arrive. Check your connection and open the desk again.'));
        };
        document.body.append(script);
    });
    return leafletAsk;
}

async function mapAsk(path, query) {
    const url = new URL(`${API}${path}`, location.href);
    Object.entries(query || {}).forEach(([key, value]) => {
        if (value !== '' && value !== null && value !== undefined) url.searchParams.set(key, value);
    });
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The map service did not answer.');
    return data;
}

/* Which of the two doors the next tap belongs to. Two marks on one map, and the buttons say which one is being
   moved, because a tap that silently moved the drop when the shop meant the pick-up would put a parcel on the wrong
   street and nobody would know until the rider called. */
let target = 'pickup';
let map = null;
let L = null;
let marks = { pickup: null, drop: null };
/* A name comes back from the reverse door seconds after the hand moves on. Only the newest point may write the
   line, or the plate reports the street the shopkeeper has already left. */
let lookSeq = 0;

const pinInput = (which, field) => $(`sh-${which}-${field}`);

function writePin(which, lat, lng) {
    pinInput(which, 'lat').value = Number(lat).toFixed(6);
    pinInput(which, 'lng').value = Number(lng).toFixed(6);
}

function clearPin(which) {
    pinInput(which, 'lat').value = '';
    pinInput(which, 'lng').value = '';
    if (marks[which] && map) {
        map.removeLayer(marks[which]);
        marks[which] = null;
    }
}

function bothPinsSet() {
    return held(pinInput('pickup', 'lat').value) && held(pinInput('pickup', 'lng').value)
        && held(pinInput('drop', 'lat').value) && held(pinInput('drop', 'lng').value);
}

function paintTarget() {
    $('sh-pick-pickup').classList.toggle('is-on', target === 'pickup');
    $('sh-pick-drop').classList.toggle('is-on', target === 'drop');
    $('sh-target').textContent = target === 'pickup'
        ? 'Moving the pick-up mark — your shop, or wherever the parcel starts.'
        : 'Moving the drop-off mark — the door the customer is at.';
}

// One shape for a mark wherever it comes from — a tap, a drag or a pick from the search — so the hand that placed
// it can always be moved again afterwards.
function dropMark(which, at) {
    if (!map || !L) return null;
    if (marks[which]) map.removeLayer(marks[which]);
    const icon = L.divIcon({
        className: `sh-mark is-${which}`,
        html: '<span></span>',
        iconSize: [22, 28],
        iconAnchor: [11, 26]
    });
    marks[which] = L.marker(at, { draggable: true, icon }).addTo(map);
    marks[which].on('dragend', () => place(which, marks[which].getLatLng()));
    return marks[which];
}

async function nameFor(which, lat, lng) {
    const seq = ++lookSeq;
    try {
        const back = await mapAsk('/api/nav/reverse', { latitude: lat, longitude: lng });
        if (seq !== lookSeq) return;
        const field = $(`sh-${which}`);
        if (back.name && !field.value.trim()) field.value = back.name;
    } catch (error) {
        /* A silent name is not a failed pin. The mark is still where the hand put it, and the words are the shop's
           own to type — refusing a booking because a street name did not come back would be the worse failure. */
    }
}

/* The road, asked for and answered now, never stored. Nav's hours are what the road is like at this moment; writing
   them against a parcel would turn a measurement into a promise KuikAR has to defend. */
async function readDistance() {
    if (!bothPinsSet()) return;
    const from = `${pinInput('pickup', 'lat').value},${pinInput('pickup', 'lng').value}`;
    const to = `${pinInput('drop', 'lat').value},${pinInput('drop', 'lng').value}`;
    const line = $('sh-say');
    say(line, 'Measuring the road…');
    try {
        const answer = await mapAsk('/api/nav/route', { from, to, mode: 'motorcycle' });
        const km = (Number(answer.distance_m) / 1000).toFixed(1);
        say(line, `${km} km on the road, about ${spoken(answer.duration_s)} by bike right now.`, 'ok');
    } catch (error) {
        say(line, error.message || 'The road could not be measured just now.', 'error');
    }
}

function place(which, latlng) {
    const lat = +Number(latlng.lat).toFixed(6);
    const lng = +Number(latlng.lng).toFixed(6);
    writePin(which, lat, lng);
    say($('sh-say'), `${which === 'pickup' ? 'Pick-up' : 'Drop-off'} set at ${lat.toFixed(4)}, ${lng.toFixed(4)}.`, 'ok');
    nameFor(which, lat, lng);
    readDistance();
}

// A pick from the search list sets the mark and borrows the words from that row, so a shop never has to type a
// street the map has already named.
function pickPin(which, lat, lng) {
    writePin(which, lat, lng);
    const hit = $('sh-list').querySelector('.sh-hit-name');
    const field = $(`sh-${which}`);
    if (hit && hit.textContent && !field.value.trim()) field.value = hit.textContent;
    say($('sh-say'), `${which === 'pickup' ? 'Pick-up' : 'Drop-off'} taken from the map.`, 'ok');
    nameFor(which, lat, lng);
    readDistance();
}

async function search() {
    const words = $('sh-q').value.trim();
    const list = $('sh-list');
    // The plate is drawn before the library lands, so a fast hand can type into it first. The words are kept.
    if (!map) return say($('sh-say'), 'The map is still arriving. Search again in a moment.', 'error');
    if (words.length < 3) return say($('sh-say'), 'Type at least three letters, like Wuse or Gwarinpa.', 'error');
    say($('sh-say'), 'Searching…');
    try {
        const answer = await mapAsk('/api/nav/search', { q: words });
        const places = (answer.places || []).slice(0, 8);
        list.replaceChildren(...places.map((found) => {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'sh-hit';
            const name = document.createElement('span');
            name.className = 'sh-hit-name';
            name.textContent = found.name || 'A place on the map';
            const where = document.createElement('span');
            where.className = 'sh-hit-where';
            where.textContent = [found.town, found.state].filter(Boolean).join(', ')
                || `${Number(found.latitude).toFixed(3)}, ${Number(found.longitude).toFixed(3)}`;
            row.append(name, where);
            row.addEventListener('click', () => {
                const which = target;
                const lat = Number(found.latitude);
                const lng = Number(found.longitude);
                map.setView([lat, lng], 15);
                dropMark(which, [lat, lng]);
                pickPin(which, lat, lng);
                list.replaceChildren();
            });
            return row;
        }));
        if (!places.length) say($('sh-say'), 'The map has nothing by that name. Move the mark by hand instead.', 'error');
        else say($('sh-say'), 'Pick one, or tap the map to place it yourself.');
    } catch (error) {
        say($('sh-say'), error.message, 'error');
    }
}

async function wireMap() {
    try {
        L = await loadLeaflet();
    } catch (error) {
        $('sh-plate').replaceChildren();
        say($('sh-say'), error.message, 'error');
        return;
    }

    map = L.map('sh-map', { zoomControl: true, scrollWheelZoom: false }).setView(START.center, START.zoom);
    L.tileLayer(TILES, { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    marks = { pickup: null, drop: null };

    map.on('click', (event) => {
        dropMark(target, event.latlng);
        place(target, event.latlng);
    });

    $('sh-pick-pickup').addEventListener('click', () => { target = 'pickup'; paintTarget(); });
    $('sh-pick-drop').addEventListener('click', () => { target = 'drop'; paintTarget(); });
    $('sh-find').addEventListener('click', search);
    $('sh-q').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            search();
        }
    });
    paintTarget();
}

/* ---------- The board ---------- */

let desk = { waybills: [], riders: [], tallies: { open: 0, owed: 0, delivered_week: 0 } };

const ACTIONS = [
    ['assigned', 'Assigned'],
    ['picked_up', 'Picked up'],
    ['arrived', 'At the door'],
    ['delivered', 'Delivered'],
    ['failed', 'Could not deliver'],
    ['cancelled', 'Cancel'],
    ['note', 'Note']
];

function riderOption(rider) {
    const option = document.createElement('option');
    option.value = rider.id;
    const kind = rider.kind && rider.kind !== 'other' ? ` · ${rider.kind}` : '';
    option.textContent = `${rider.name}${kind}${rider.active ? '' : ' (off)'}`;
    return option;
}

function riderRow(rider) {
    const node = document.createElement('div');
    node.className = `tool-row${rider.active ? '' : ' is-off'}`;

    const name = document.createElement('p');
    name.className = 'tool-row-name';
    name.textContent = rider.name;

    const meta = document.createElement('p');
    meta.className = 'tool-row-meta';
    meta.textContent = [rider.kind, rider.phone, rider.note].filter(Boolean).join(' · ')
        || (rider.active ? 'On the list' : 'Switched off');

    const acts = document.createElement('div');
    acts.className = 'tool-row-actions';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn btn-sm btn-ghost';
    toggle.textContent = rider.active ? 'Switch off' : 'Bring back';
    toggle.addEventListener('click', () => saveRider({
        id: rider.id,
        name: rider.name,
        phone: rider.phone || '',
        kind: rider.kind,
        note: rider.note || '',
        active: !rider.active
    }));
    acts.append(toggle);

    node.append(name, meta, acts);
    return node;
}

function paintRiders() {
    $('rider-list').replaceChildren(...desk.riders.map(riderRow));
    const chosen = $('sh-rider').value;
    $('sh-rider').replaceChildren(
        Object.assign(document.createElement('option'), { value: '', textContent: 'Nobody yet' }),
        ...desk.riders.filter(rider => rider.active).map(riderOption)
    );
    $('sh-rider').value = chosen;
}

function trailNode(waybill) {
    const list = document.createElement('div');
    list.className = 'sh-trail';
    // The last four lines on the card, and the code opens the whole trail — a board is for scanning, the page a
    // customer holds is for reading.
    (waybill.trail || []).slice(-4).forEach((event) => {
        const line = document.createElement('p');
        line.className = `sh-trail-line is-${event.kind}`;
        const word = document.createElement('span');
        word.textContent = event.word || event.kind;
        const where = document.createElement('span');
        where.className = 'sh-trail-where';
        where.textContent = event.place || '';
        const at = document.createElement('span');
        at.className = 'sh-trail-at';
        at.textContent = clockOf(event.at);
        line.append(word, where, at);
        list.append(line);
    });
    return list;
}

function waybillCard(waybill) {
    const node = document.createElement('div');
    node.className = `sh-card sh-is-${waybill.status}${waybill.closed ? ' is-closed' : ''}`;

    const head = document.createElement('div');
    head.className = 'sh-card-head';
    const code = document.createElement('a');
    code.className = 'sh-code';
    code.href = `/${encodeURIComponent(waybill.code)}`;
    code.textContent = waybill.code;
    const word = document.createElement('span');
    word.className = 'sh-status';
    word.textContent = waybill.status_word;
    head.append(code, word);

    const line = document.createElement('p');
    line.className = 'sh-line';
    line.textContent = `${waybill.goods} · ${waybill.pieces} piece${waybill.pieces === 1 ? '' : 's'}`;

    const route = document.createElement('p');
    route.className = 'sh-route';
    route.textContent = `${waybill.pickup_place} → ${waybill.drop_place}`;

    const meta = document.createElement('p');
    meta.className = 'tool-row-meta';
    meta.textContent = [
        waybill.rider_name ? `with ${waybill.rider_name}` : 'no rider yet',
        waybill.collect_amount ? `bring back ${moneyOf(waybill.collect_amount)}` : 'nothing to collect',
        `booked ${clockOf(waybill.created_at)}`
    ].filter(Boolean).join(' · ');

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn-sm btn-ghost sh-copy';
    copy.dataset.copy = waybill.code;
    copy.textContent = 'Copy code';

    const acts = document.createElement('div');
    acts.className = 'sh-acts';
    ACTIONS.forEach(([kind, label]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-sm';
        button.textContent = label;
        button.addEventListener('click', () => tell(waybill, kind, button));
        acts.append(button);
    });

    node.append(head, line, route, meta, trailNode(waybill), acts, copy);
    return node;
}

async function tell(waybill, kind, button) {
    button.disabled = true;
    try {
        await deskPost(`/api/ship/waybills/${encodeURIComponent(waybill.code)}/trail`, { kind });
        await loadDesk();
    } catch (error) {
        button.disabled = false;
        say($('sh-state'), error.message, 'error');
    }
}

function paintBoard() {
    $('board-list').replaceChildren(...desk.waybills.map(waybillCard));
    $('board-note').textContent = desk.waybills.length
        ? `${desk.tallies.open} still out. Newest first — the lines under a card are everything that was said about it.`
        : 'Nothing booked yet. The first parcel you send out appears here with its code.';
}

function paintFigures() {
    const tallies = desk.tallies || { open: 0, owed: 0, delivered_week: 0 };
    $('sum-open').textContent = String(tallies.open);
    $('sum-owed').textContent = moneyOf(tallies.owed);
    $('sum-done').textContent = String(tallies.delivered_week);
}

async function loadDesk() {
    let body;
    try {
        body = await deskFetch('/api/ship/desk');
    } catch (error) {
        open('sh-gate');
        say($('sh-state'), error.message, 'error');
        return false;
    }
    desk = { waybills: [], riders: [], tallies: { open: 0, owed: 0, delivered_week: 0 }, ...body };
    paintFigures();
    paintRiders();
    paintBoard();
    open('sh-figures', 'sh-new', 'sh-riders', 'sh-board');
    return true;
}

/* ---------- Saving ---------- */

async function saveRider(fields) {
    const note = $('sh-rider-state');
    try {
        const body = await deskPost('/api/ship/riders', fields);
        desk.riders = body.riders || [];
        paintRiders();
        if (!fields.id) {
            $('r-name').value = '';
            $('r-phone').value = '';
        }
        say(note, `${fields.name} is on the list.`, 'ok');
    } catch (error) {
        say(note, error.message, 'error');
    }
}

$('rider-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = $('r-name').value.trim();
    if (name.length < 2) return say($('sh-rider-state'), 'What is the rider called?', 'error');
    saveRider({ name, phone: $('r-phone').value.trim(), kind: $('r-kind').value, active: true });
});

$('way-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const note = $('sh-form-state');
    const button = $('sh-book');
    if (!bothPinsSet()) {
        return say(note, 'Both doors need a mark on the map. KuikAR does not guess a place from the words typed for it.', 'error');
    }
    if (pinInput('pickup', 'lat').value === pinInput('drop', 'lat').value
        && pinInput('pickup', 'lng').value === pinInput('drop', 'lng').value) {
        return say(note, 'Both marks are on the same spot. Move the drop-off one to the customer.', 'error');
    }

    button.disabled = true;
    say(note, 'Booking…');
    try {
        const body = await deskPost('/api/ship/waybills', {
            goods: $('sh-goods').value.trim(),
            pieces: $('sh-pieces').value,
            pickup_place: $('sh-pickup').value.trim(),
            drop_place: $('sh-drop').value.trim(),
            drop_note: $('sh-note').value.trim(),
            receiver_name: $('sh-name').value.trim(),
            receiver_phone: $('sh-phone').value.trim(),
            rider_id: $('sh-rider').value,
            collect_amount: $('sh-collect').value.trim(),
            pickup_latitude: pinInput('pickup', 'lat').value,
            pickup_longitude: pinInput('pickup', 'lng').value,
            drop_latitude: pinInput('drop', 'lat').value,
            drop_longitude: pinInput('drop', 'lng').value
        });

        const code = body.waybill?.code || '';
        say(note, `Booked as ${code}. Send that code to the customer — they can follow it without an account.`, 'ok');
        $('way-form').reset();
        clearPin('pickup');
        clearPin('drop');
        $('sh-list').replaceChildren();
        await loadDesk();
    } catch (error) {
        say(note, error.message, 'error');
    } finally {
        button.disabled = false;
    }
});

document.addEventListener('click', (event) => {
    const code = event.target?.dataset?.copy;
    if (!code) return;
    const button = event.target;
    navigator.clipboard?.writeText(code).then(
        () => {
            button.textContent = 'Copied';
            setTimeout(() => { button.textContent = 'Copy code'; }, 1800);
        },
        () => say($('sh-state'), 'Copy it by hand — this browser will not let the page read the clipboard.', 'error')
    );
});

$('sh-till-open').addEventListener('click', () => {
    open('sh-till');
    $('till-business').focus();
});

$('till-form').addEventListener('submit', signIn);

(async () => {
    const [person, session] = await Promise.all([
        currentPerson(),
        supabase.auth.getSession().then(({ data }) => data.session)
    ]);
    mountShell({
        here: 'Delivery',
        product: 'Delivery',
        tool: 'ship',
        glyph: '/assets/platform-ship-glyph.svg?v=174',
        person,
        doors: session
            ? [['#sh-new', 'Send something out', 'package'], ['#sh-board', 'On the road', 'truck'], ['#sh-riders', 'Your riders', 'users']]
            : [['#sh-look', 'Track a parcel', 'search']],
        note: session ? '' : (person ? 'Pick the business that is sending.' : 'A waybill is free, and so is signing in.'),
        trust: [['shield-check', 'Your riders, your fees, your parcels — KuikAR takes no cut of a delivery'],
            ['eye-off', 'The buyer sees the trail, never the customer’s number']],
        links: [['https://nav.kuikar.com', 'Open Nav'], ['https://shop.kuikar.com', 'Your shop'],
            ['https://account.kuikar.com', 'Your account']]
    });
    open();

    if (session) {
        const shown = await loadDesk();
        /* Leaflet is 147 KB, and only the person booking a parcel has any use for it. A customer who came to read a
           code gets the answer without it, so the library is asked for once the desk is actually open. */
        if (shown) {
            wireMap();
            return;
        }
    }
    if (person) return loadBusinesses();
    open('sh-gate');
})();
