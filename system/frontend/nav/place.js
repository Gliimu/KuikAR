/* place.js — the directions sheet a shop puts on its own card.

   One address: nav.kuikar.com/go/<slug>. It answers a
   single question — where is this place and how do I get there — for a shop or a company that has set a pin,
   and it asks nothing of the visitor: no sign-in, no session, no account.

   The sheet deliberately holds no route of its own. Drawing the road needs a starting point, and a person who
   has one wants the turn list and the map at the same time, which is what the map page is for. So the buttons
   here hand off: to Nav with the destination already chosen, to the phone's own maps for voice directions, and
   to the shop's board for whatever it sells.

   What the pin means stays the shop's own claim. 071 let a vendor and an employer hold a position, 072 let the
   shop save it from its own profile, and nothing between the three of them checks that the door is where the
   dot is — so this page says the same thing the profile does, and the sentence under the map says it out loud. */

import { API, currentPerson, mountShell } from '/tool/tool.js?v=181';

const $ = (id) => document.getElementById(id);
const SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;

function say(message) {
    $('nv-say').textContent = message || '';
}

function missing(title, body) {
    $('nv-sheet').hidden = true;
    $('nv-missing').hidden = false;
    $('nv-missing-title').textContent = title;
    $('nv-missing-body').textContent = body;
}

/* The slug arrives in the path in production and in the query for a preview served off disk, so both are read
   and neither is trusted: an unexpected shape is treated as no slug at all. */
function wantedSlug() {
    const fromQuery = (new URLSearchParams(location.search).get('shop') || '').trim().toLowerCase();
    if (SLUG.test(fromQuery)) return fromQuery;
    const parts = location.pathname.split('/').filter(Boolean);
    const seat = parts.indexOf('go');
    const last = parts[parts.length - 1] || '';
    const fromPath = seat >= 0 && last !== 'go' ? last : '';
    return SLUG.test(fromPath) ? fromPath : '';
}

function button(label, href, quietToo) {
    const link = document.createElement('a');
    link.className = quietToo ? 'btn btn-quiet' : 'btn';
    link.href = href;
    link.textContent = label;
    if (/^https?:/.test(href)) link.rel = 'noopener';
    return link;
}

const slug = wantedSlug();
if (!slug) {
    missing('No place was named.', 'A directions sheet is opened by an address that ends in a place, like '
        + '/go/gliimu-merch. Open the map and search instead, or follow a link someone gave you.');
} else {
    let place = null;
    let why = '';
    try {
        const response = await fetch(`${API}/api/nav/places?slug=${encodeURIComponent(slug)}`,
            { headers: { accept: 'application/json' } });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            why = data.error || 'The pinned places could not be read just now.';
        } else {
            place = (data.places || [])[0] || null;
        }
    } catch {
        why = 'Nav could not reach the board just now. Try again in a moment.';
    }

    if (!place) {
        missing('That place has no pin to show.', why
            || `Nothing on the KuikAR board answers to “${slug}” with a position of its own. A shop that has not `
                + 'set a pin from its profile will not appear here, and Nav does not guess where a door is.');
    } else {
        const point = [Number(place.latitude), Number(place.longitude)];
        $('nv-sheet').hidden = false;
        document.title = `${place.name} — getting there`;
        $('og-title').setAttribute('content', `${place.name} — getting there`);
        $('og-desc').setAttribute('content', place.note || place.address || [place.city, place.state].filter(Boolean).join(', '));

        $('nv-kicker').textContent = place.kind === 'jobs' ? 'A company on KuikAR' : 'A shop on KuikAR';
        $('nv-name').textContent = place.name;
        $('nv-note').textContent = place.note || '';
        $('nv-addr').textContent = [place.address, place.city, place.state]
            .filter(Boolean).filter((word, i, all) => all.indexOf(word) === i).join(' · ');

        const map = L.map($('nv-map'), {
            center: point, zoom: 15, scrollWheelZoom: false, zoomControl: false
        });
        L.control.zoom({ position: 'bottomright' }).addTo(map);
        L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 110 }).addTo(map);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);
        const tip = document.createElement('span');
        tip.textContent = place.name;
        L.marker(point, {
            icon: L.divIcon({
                className: `nv-pin ${place.kind === 'jobs' ? 'nv-pin-work' : 'nv-pin-shop'} is-chosen`,
                html: '<span></span>',
                iconSize: [22, 28],
                iconAnchor: [11, 26],
                tooltipAnchor: [0, -22]
            })
        }).addTo(map).bindTooltip(tip, { direction: 'top' });

        const acts = $('nv-acts');
        acts.append(button('Get directions', `/?to=${point.join(',')}&name=${encodeURIComponent(place.name)}`));
        acts.append(button('In my phone maps',
            `https://www.google.com/maps/dir/?api=1&destination=${point.join(',')}&travelmode=driving`, true));
        if (place.url) acts.append(button('Open the shop', place.url, true));

        const copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'btn btn-quiet';
        copy.textContent = 'Copy these coordinates';
        copy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(point.join(','));
                say('Copied. Anyone with a map app can paste those two numbers.');
            } catch {
                say(`This browser will not copy for you — the numbers are ${point.join(',')}.`);
            }
        });
        acts.append(copy);
    }
}

const person = await currentPerson();
mountShell({
    here: 'Nav',
    product: 'Nav',
    tool: 'nav',
    glyph: '/assets/platform-nav-glyph.svg?v=181',
    person,
    doors: [['/', 'The map', 'search']],
    note: 'A pin is the place’s own words about its door.',
    trust: [['map-pin', 'Street tiles from OpenStreetMap, under ODbL'],
        ['shield-check', 'Only a shop or company that pinned itself appears on this sheet']],
    links: [['https://shop.kuikar.com', 'The market board'], ['https://account.kuikar.com', 'Your account']]
});
