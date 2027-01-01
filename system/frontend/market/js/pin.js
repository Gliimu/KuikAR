/* pin.js — the shop puts its own mark on the map.

   071 gave a shop `latitude`, `longitude` and `pin_note`, and 072 handed those three columns back to the shop's
   own login. Nothing on this board ever asked for them, which is the whole reason nav.kuikar.com opens onto a
   map with no shops on it: there was no door. This is that door, and it is deliberately small — a plate inside
   the shop's own details form, saved by the same button that saves the phone number.

   Two things it does not do. It does not guess: KuikAR never derives a location from a typed address, because a
   suburb centroid is not a door and a buyer who is sent there blames the shop. Every point on this plate comes
   from OpenStreetMap's own search or from the owner's hand. And it does not load a map library for somebody who
   never opens the plate — Leaflet is 147 KB, and the dashboard is a place people come to read an order. */

import { icon } from './icons.js?v=179';
import { esc } from './format.js?v=179';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
/* Where the plate starts when the shop has said nothing: the country, not a guess about their city. */
const START = { center: [9.06, 7.49], zoom: 11 };
const LEAFLET = ['/nav/vendor/leaflet.css', '/nav/vendor/leaflet.js'];
/* Same rule every shell uses: production serves the API from the page's own host, a local preview has none. */
const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';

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
            reject(new Error('The map library did not arrive. Check your connection and open the plate again.'));
        };
        document.body.append(script);
    });
    return leafletAsk;
}

async function ask(path, query) {
    const url = new URL(`${API}${path}`, location.href);
    Object.entries(query || {}).forEach(([key, value]) => {
        if (value !== '' && value !== null && value !== undefined) url.searchParams.set(key, value);
    });
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The map service did not answer.');
    return data;
}

const held = (value) => Number.isFinite(Number(value)) && String(value ?? '').trim() !== '';

/* Read by the form's own submit, which is why the point lives in two hidden inputs rather than in this module:
   a pin the shop dragged must be saved by the same button that saves the rest of the card, or the plate can
   say one thing and the form another. An empty pair is a wish to be off the map, and 071's check keeps the two
   halves of a point together, so they are always sent as a pair. */
export function pinValues(form) {
    const lat = form.querySelector('[name="latitude"]')?.value || '';
    const lng = form.querySelector('[name="longitude"]')?.value || '';
    return {
        latitude: held(lat) ? +Number(lat).toFixed(6) : null,
        longitude: held(lng) ? +Number(lng).toFixed(6) : null
    };
}

export function pinMarkup(vendor) {
    const set = held(vendor.latitude) && held(vendor.longitude);
    return `
        <div class="pin-field">
            <p class="pin-word">${icon('map-pin', { class: 'mk-ico-sm' })}Where buyers find your door</p>
            <p class="small muted">A pin puts this shop on <a href="https://nav.kuikar.com" target="_blank"
                rel="noopener">KuikAR Nav</a> and prints your shop's address on the board. Nothing is guessed for
                you: put the mark on the street, then move it to your own door.</p>
            <div class="pin-plate" id="pin-plate" hidden>
                <div class="pin-find">
                    <input class="input" id="pin-q" type="search" maxlength="90" autocomplete="off"
                        placeholder="Street, area or landmark" aria-label="Search the map">
                    <button class="btn btn-sm" type="button" id="pin-find">${icon('search', { class: 'mk-ico-sm' })}Find</button>
                </div>
                <div class="pin-list" id="pin-list"></div>
                <div class="pin-map" id="pin-map"></div>
                <p class="small muted" id="pin-say">Tap the map to move the mark, or drag it.</p>
            </div>
            <input type="hidden" name="latitude" value="${set ? Number(vendor.latitude).toFixed(6) : ''}">
            <input type="hidden" name="longitude" value="${set ? Number(vendor.longitude).toFixed(6) : ''}">
            <label class="field">Anything that helps a buyer arrive?
                <input class="input" name="pin_note" maxlength="160" value="${esc(vendor.pin_note || '')}"
                    placeholder="Blue gate opposite the filling station">
            </label>
            <div class="pin-acts">
                <button class="btn btn-sm" type="button" id="pin-toggle" aria-expanded="false"
                    aria-controls="pin-plate">${set ? 'Move my pin' : 'Set my pin'}</button>
                <button class="btn btn-sm btn-ghost" type="button" id="pin-clear"${set ? '' : ' hidden'}>Take me off the map</button>
                <span class="small muted" id="pin-state">${set
                    ? `Pinned at ${Number(vendor.latitude).toFixed(5)}, ${Number(vendor.longitude).toFixed(5)}.`
                    : 'Not on the map yet.'}</span>
            </div>
        </div>`;
}

export async function wirePin(vendor) {
    const plate = document.getElementById('pin-plate');
    const toggle = document.getElementById('pin-toggle');
    const clear = document.getElementById('pin-clear');
    const state = document.getElementById('pin-state');
    const say = document.getElementById('pin-say');
    const list = document.getElementById('pin-list');
    const latField = document.querySelector('[name="latitude"]');
    const lngField = document.querySelector('[name="longitude"]');
    if (!plate || !toggle) return;

    let map = null;
    let mark = null;
    let L = null;
    /* A name comes back from the reverse door seconds after the hand moves on. Only the newest point may
        write the line, or the plate reports the street the owner has already left. */
    let lookSeq = 0;

    /* One shape for the mark wherever it comes from — a stored point, a tap, or a pick from the search — so the
       hand that placed it can always be moved again afterwards. */
    const dropMark = (at) => {
        const mark = L.marker(at, {
            draggable: true,
            icon: L.divIcon({ className: 'pin-mark', html: '<span></span>', iconSize: [22, 28], iconAnchor: [11, 26] })
        }).addTo(map);
        mark.on('dragend', () => place(mark.getLatLng()));
        return mark;
    };

    const place = (latlng, spoken) => {
        const lat = +Number(latlng.lat).toFixed(6);
        const lng = +Number(latlng.lng).toFixed(6);
        latField.value = lat.toFixed(6);
        lngField.value = lng.toFixed(6);
        state.textContent = `Pinned at ${lat.toFixed(5)}, ${lng.toFixed(5)}.`;
        clear.hidden = false;
        if (mark) mark.setLatLng(latlng);
        else mark = dropMark([latlng.lat, latlng.lng]);
        if (spoken) return;
        const seq = ++lookSeq;
        state.textContent = 'Finding that spot…';
        ask('/api/nav/reverse', { latitude: lat, longitude: lng }).then((hit) => {
            if (seq !== lookSeq) return;
            say.textContent = hit.address ? `You chose: ${hit.address}` : 'Nothing is named there yet.';
            state.textContent = `Pinned at ${hit.latitude.toFixed(5)}, ${hit.longitude.toFixed(5)}.`;
        }).catch((error) => {
            if (seq !== lookSeq) return;
            // The point is still the owner's own choice even when no street is named at it, so the number stays
            // on the line rather than being left at "Finding…" — which would read as work still happening.
            state.textContent = `Pinned at ${lat.toFixed(5)}, ${lng.toFixed(5)}.`;
            say.textContent = `${error.message} The mark stays where you put it.`;
        });
    };

    async function open() {
        plate.hidden = false;
        toggle.setAttribute('aria-expanded', 'true');
        toggle.textContent = 'Hide the map';
        if (map) { map.invalidateSize(); return; }
        try {
            L = await loadLeaflet();
        } catch (error) {
            say.textContent = error.message;
            return;
        }
        const known = held(latField.value) && held(lngField.value);
        map = L.map(document.getElementById('pin-map'), {
            center: known ? [Number(latField.value), Number(lngField.value)] : START.center,
            zoom: known ? 16 : START.zoom,
            maxZoom: 19,
            scrollWheelZoom: false
        });
        L.tileLayer(TILES, { maxZoom: 19, attribution: TILE_CREDIT }).addTo(map);
        map.on('click', (event) => place(event.latlng));
        if (known) mark = dropMark([Number(latField.value), Number(lngField.value)]);
        /* Leaflet measures its own container when it is built, and a plate that was `hidden` a moment ago has
           no height to find — without this the tiles arrive in a 0-pixel square and the map looks broken. */
        map.invalidateSize();
        say.textContent = 'Tap the map to move the mark, or drag it.';
    }

    function close() {
        plate.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
        toggle.textContent = held(latField.value) ? 'Move my pin' : 'Set my pin';
    }

    toggle.addEventListener('click', () => (plate.hidden ? open() : close()));

    clear.addEventListener('click', () => {
        latField.value = '';
        lngField.value = '';
        if (mark) { map.removeLayer(mark); mark = null; }
        clear.hidden = true;
        lookSeq++;
        state.textContent = 'Taken off the map — Save changes sends that.';
        say.textContent = 'Nothing is saved until you save the card.';
    });

    async function find() {
        const words = document.getElementById('pin-q').value.trim();
        if (words.length < 3) {
            list.replaceChildren();
            say.textContent = 'Type at least three letters, like Wuse or 3rd Avenue.';
            return;
        }
        say.textContent = 'Searching…';
        list.replaceChildren();
        try {
            const data = await ask('/api/nav/search', { q: words });
            const found = (data.places || []).slice(0, 6);
            if (!found.length) {
                say.textContent = 'The map has nothing under that name. Try the street instead of the shop.';
                return;
            }
            say.textContent = 'Pick the place you mean, then move the mark to your own door.';
            for (const hit of found) {
                const row = document.createElement('button');
                row.type = 'button';
                row.className = 'pin-row';
                row.innerHTML = `${icon('map-pin', { class: 'mk-ico-sm' })}<span><strong>${esc(hit.name)}</strong>`
                    + `<em>${esc(hit.address || '')}</em></span>`;
                row.addEventListener('click', () => {
                    const at = [hit.latitude, hit.longitude];
                    map.setView(at, 16);
                    if (!mark) mark = dropMark(at);
                    place({ lat: hit.latitude, lng: hit.longitude }, true);
                    say.textContent = `You chose: ${hit.address || hit.name}`;
                });
                list.append(row);
            }
        } catch (error) {
            say.textContent = error.message;
        }
    }

    document.getElementById('pin-find').addEventListener('click', find);
    document.getElementById('pin-q').addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            find();
        }
    });
}
