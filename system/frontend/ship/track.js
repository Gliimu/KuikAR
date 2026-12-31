/* track.js — the page a delivery code opens, at ship.kuikar.com/SD-XXXXXXXX.

   Nobody signs in here. A shop books a parcel, sends the code to the buyer over WhatsApp, and this is what the buyer
   taps — so the whole answer comes from one public door that returns a fixed list of fields, and the page adds nothing
   of its own. What that door holds back is the point: the receiver's number is never in it, their name is cut to the
   first word, and the trail gives the shop's own lines rather than its private notes.

   The rail below the code is deliberately not a prediction. A stage is filled because the shop said that stage
   happened, and a stage it never tapped stays empty even when a later one is full. KuikAR does not watch roads, so an
   arrival hour or a moving pin would be invented rather than reported. */

import { API, currentPerson, mountShell } from '/tool/tool.js?v=175';

const $ = (id) => document.getElementById(id);
const CODE = /^SD-[0-9A-F]{8}$/;

/* Filled in the order a parcel actually moves. `failed` and `cancelled` are not on the rail: they replace it, because
   a strip of four steps with the last one empty reads as a parcel still coming when it has stopped. */
const RAIL = [['booked', 'Booked'], ['assigned', 'Rider named'], ['picked_up', 'Picked up'], ['arrived', 'At the door'], ['delivered', 'Delivered']];

// The Worker rewrites /<CODE> onto this file, so the code is read from the address rather than a query.
const code = decodeURIComponent(location.pathname).split('/').filter(Boolean).pop().toUpperCase();

function say(node, message, kind = '') {
    node.textContent = message || '';
    node.classList.toggle('is-ok', kind === 'ok');
    node.classList.toggle('is-error', kind === 'error');
}

function clockOf(iso) {
    const at = new Date(iso);
    return Number.isNaN(at.getTime()) ? '' : at.toLocaleString('en-GB', {
        weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
    });
}

function moneyOf(value) {
    const n = Number(value);
    return Number.isFinite(n) ? `₦${n.toLocaleString('en-NG')}` : '';
}

function fact(label, value) {
    const wrap = document.createElement('div');
    wrap.className = 'rec-fact';
    const term = document.createElement('dt');
    term.textContent = label;
    const body = document.createElement('dd');
    body.textContent = value || '—';
    wrap.append(term, body);
    return wrap;
}

/* Only stages the trail actually names are filled. A parcel marked delivered without a "picked up" line shows that
   gap rather than a tidy four-in-a-row, because the gap is the truth about what the shop wrote down. */
function paintRail(trail, status) {
    const rail = $('tr-rail');
    rail.replaceChildren();
    if (status === 'failed' || status === 'cancelled') {
        const stopped = document.createElement('p');
        stopped.className = 'sh-rail-stopped';
        stopped.textContent = status === 'failed'
            ? 'The rider could not deliver this. The line below the trail says what was written.'
            : 'This delivery was cancelled by the shop.';
        rail.append(stopped);
        return;
    }
    const spoken = new Set(trail.map(event => event.kind));
    for (const [kind, word] of RAIL) {
        const step = document.createElement('div');
        step.className = `sh-step${spoken.has(kind) ? ' is-done' : ''}${status === kind ? ' is-now' : ''}`;
        const dot = document.createElement('span');
        dot.className = 'sh-step-dot';
        dot.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.className = 'sh-step-word';
        label.textContent = word;
        step.append(dot, label);
        rail.append(step);
    }
}

function paintFacts(parcel) {
    const lines = [
        fact('Sent by', parcel.sent_by),
        fact('What is in it', parcel.goods),
        fact('Pieces', String(parcel.pieces || '')),
        fact('Leaves from', parcel.from_place),
        fact('Going to', parcel.to_place),
        parcel.arrival_note ? fact('Getting in', parcel.arrival_note) : null,
        parcel.rider
            ? fact('On a rider', `${parcel.rider.name}${parcel.rider.kind && parcel.rider.kind !== 'other' ? ` · ${parcel.rider.kind}` : ''}`)
            : fact('On a rider', 'Not named yet'),
        parcel.to_first_name ? fact('For', parcel.to_first_name) : null,
        parcel.collect_amount ? fact('To pay on delivery', moneyOf(parcel.collect_amount)) : fact('To pay on delivery', 'Nothing'),
        fact('Booked', clockOf(parcel.booked_at)),
        fact('Last word', clockOf(parcel.status_at))
    ].filter(Boolean);
    $('tr-facts').replaceChildren(...lines);
}

function paintTrail(trail) {
    const list = $('tr-events');
    list.replaceChildren(...trail.map((event, index) => {
        const line = document.createElement('li');
        line.className = `sh-event is-${event.kind}${index === trail.length - 1 ? ' is-latest' : ''}`;

        const word = document.createElement('p');
        word.className = 'sh-event-word';
        word.textContent = event.word || event.kind;

        const at = document.createElement('p');
        at.className = 'sh-event-at';
        at.textContent = clockOf(event.at);

        line.append(word, at);
        if (event.place) {
            const where = document.createElement('p');
            where.className = 'sh-event-place';
            where.textContent = event.place;
            line.append(where);
        }
        return line;
    }));
}

function paint(parcel) {
    document.title = `${parcel.code} — KuikAR Delivery`;
    $('tr-title').textContent = parcel.sent_by ? `From ${parcel.sent_by}.` : 'Your parcel.';
    $('tr-code').textContent = parcel.code;
    $('tr-from').textContent = parcel.sent_by || 'a KuikAR shop';

    const badge = $('tr-badge');
    badge.textContent = parcel.status_word;
    badge.classList.add('sh-badge', `is-${parcel.status}`);

    const trail = Array.isArray(parcel.trail) ? parcel.trail : [];
    paintRail(trail, parcel.status);
    paintFacts(parcel);
    paintTrail(trail);
    $('tr-card').hidden = false;

    if (parcel.status === 'delivered') {
        say($('tr-state'), 'Marked delivered. If you never received it, tell the shop — the trail keeps whatever '
            + 'line is added after this one.', 'ok');
    }
}

function refuse(message) {
    $('tr-none').hidden = false;
    $('tr-none-line').textContent = message;
}

async function look() {
    if (!CODE.test(code)) {
        return refuse('That address does not carry a KuikAR delivery code. It reads like ship.kuikar.com/SD-1A2B3C4D, '
            + 'and the code is the one the shop sent you.');
    }

    say($('tr-state'), 'Reading the desk…');
    let response = null;
    let body = {};
    try {
        response = await fetch(`${API}/api/ship/track/${encodeURIComponent(code)}`, { cache: 'no-store' });
        body = await response.json().catch(() => ({}));
    } catch {
        return say($('tr-state'), 'The desk could not be reached. Try again in a moment.', 'error');
    }

    /* Only the desk is allowed to say a code means nothing. An answer that is not the desk's own JSON — a proxy page,
       a maintenance notice — is named as unreachable, because "no such parcel" is a sentence a customer may act on. */
    if (!/application\/json/.test(response.headers.get('content-type') || '')) {
        return say($('tr-state'), 'The desk could not be reached. Try again in a moment.', 'error');
    }

    say($('tr-state'), '');
    if (response.status === 404) return refuse(body.error || 'No parcel carries that code.');
    if (!response.ok || !body.code) {
        return refuse(body.error || 'That parcel could not be read just now. Try again in a few minutes.');
    }
    paint(body);
}

$('look-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const wanted = $('look-code').value.trim().toUpperCase().replace(/\s+/g, '');
    if (!CODE.test(wanted)) return say($('tr-state'), 'A delivery code looks like SD-1A2B3C4D.', 'error');
    window.location.assign(`/${encodeURIComponent(wanted)}`);
});

$('tr-print').addEventListener('click', () => window.print());

(async () => {
    const person = await currentPerson();
    mountShell({
        here: 'Delivery',
        product: 'Delivery',
        tool: 'ship',
        glyph: '/assets/platform-ship-glyph.svg?v=175',
        person,
        doors: [['/', 'Track a parcel', 'search'], ['https://kuikar.com', 'About KuikAR', 'info']],
        note: 'You are reading one parcel, not an account.',
        trust: [['eye-off', 'Your phone number is never printed on this page'],
            ['shield-check', 'Every line was written by the shop that sent your parcel']],
        links: [['/', 'Track another parcel']]
    });
    await look();
})();
