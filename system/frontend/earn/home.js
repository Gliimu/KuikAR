// home.js — the only two numbers on this page are counted elsewhere and merely read here.
//
// The links and their clicks come from /api/ads/links, the same door the short-link pages use, and the prices
// come from /api/ads/rates, the list the ad doors bill from — so nothing here can drift away from a bill. What
// this page deliberately never does is print an earning: KuikAR has no earnings ledger, so a balance would be
// an invented figure. The partnership form writes one row through the public queries door that a person reads
// in the console, which is how an arrangement gets agreed before any number exists.

import { API, currentPerson, mountShell } from '/tool/tool.js?v=175';

const stateLine = document.getElementById('en-state');
const applyLine = document.getElementById('ap-status');
const gate = document.getElementById('en-gate');
const listCard = document.getElementById('en-links');

function say(line, message, kind = '') {
    line.textContent = message || '';
    line.classList.toggle('is-ok', kind === 'ok');
    line.classList.toggle('is-error', kind === 'error');
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

// A door that answers 200 with a page instead of JSON is a misroute, not an answer — the tool hosts are known
// to hand back their own shell for a path the Worker does not forward, so a body has to prove it is data.
async function call(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        ...options
    });
    const data = await response.json().catch(() => ({}));
    const shaped = String(response.headers.get('content-type') || '').includes('json');
    return { response, data, shaped };
}

function naira(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '—';
    return `₦${amount.toLocaleString('en-NG')}`;
}

function count(value) {
    const amount = Number(value) || 0;
    return amount.toLocaleString('en-NG');
}

function day(iso) {
    const stamp = new Date(iso);
    if (Number.isNaN(stamp.getTime())) return '';
    return stamp.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

// One card, four figures, all of them live: the price list is cached for five minutes on purpose, so a page
// load cannot quote a rate that the ad doors have already left behind. A body without prices in it is ignored
// rather than painted, because the markup already carries the published numbers.
function paintRates(rates) {
    const popup = Number(rates.popup_per_mille);
    const sponsor = Number(rates.sponsor_per_mille);
    if (!Number.isFinite(popup) || !Number.isFinite(sponsor)) return;

    const share = Number(rates.partner_share_pct);
    if (Number.isFinite(share)) {
        document.getElementById('fig-share').textContent = `${share}%`;
        document.getElementById('apply-share').textContent = String(share);
        document.getElementById('none-share').textContent = String(share);
    }
    document.getElementById('cost-popup').textContent = naira(popup);
    document.getElementById('cost-sponsor').textContent = naira(sponsor);
    document.getElementById('cost-popup-min').textContent = naira(rates.min_budget);
    document.getElementById('cost-sponsor-min').textContent = naira(rates.week_minimum);

    const seats = Number(rates.founding_seats_left);
    if (!Number.isFinite(seats)) return;
    const off = 100 - (Number(rates.founding_rate_pct) || 100);
    if (seats <= 0) {
        document.getElementById('cost-launch').textContent = 'Every launch seat has been taken.';
    } else {
        document.getElementById('cost-launch').textContent =
            `${off}% off for the first advertisers — ${seats} ${seats === 1 ? 'seat' : 'seats'} still open.`;
    }
}

function linkRow(item) {
    const row = el('a', 'en-row');
    row.href = item.short_url;
    row.target = '_blank';
    row.rel = 'noopener';
    row.append(el('span', 'en-code', String(item.short_url || '').replace(/^https?:\/\//, '')));
    row.append(el('span', 'en-where', `→ ${item.target || 'somewhere'}`));
    const when = item.last_click_at ? day(item.last_click_at) : '';
    row.append(el('span', 'en-clicks', `${count(item.clicks)} ${Number(item.clicks) === 1 ? 'click' : 'clicks'}`));
    row.append(el('span', 'en-quiet', when ? `last ${when}` : 'not clicked yet'));
    return row;
}

// The bar is painted from the same call that answers whether this person is signed in, so the list is asked
// for straight away: an anonymous visitor gets the door, not an error.
function showGate() {
    gate.hidden = false;
    listCard.hidden = true;
}

async function loadLinks(person) {
    try {
        const { response, data, shaped } = await call('/api/ads/links', { method: 'GET' });
        if (response.status === 401 || response.status === 403) {
            showGate();
            return;
        }
        if (!response.ok || !shaped) {
            showGate();
            say(stateLine, data.error || 'Your links could not be loaded right now.', 'error');
            return;
        }
        const links = Array.isArray(data.links) ? data.links : [];
        const clicks = links.reduce((sum, item) => sum + (Number(item.clicks) || 0), 0);
        document.getElementById('fig-links').textContent = count(links.length);
        document.getElementById('fig-clicks').textContent = count(clicks);
        if (data.cap) document.getElementById('fig-cap').textContent = count(data.cap);

        const rows = links.filter(item => item.short_url)
            .sort((a, b) => (Number(b.clicks) || 0) - (Number(a.clicks) || 0));
        const list = document.getElementById('en-list');
        list.replaceChildren(...rows.slice(0, 8).map(linkRow));
        list.hidden = rows.length === 0;
        document.getElementById('en-empty').hidden = rows.length > 0;
        gate.hidden = true;
        listCard.hidden = false;
        if (!person) say(stateLine, 'These are the links kept under this browser’s sign-in.');
    } catch {
        showGate();
        say(stateLine, 'The network did not answer. Reload to try again.', 'error');
    }
}

// The public queries door takes a name, a way to answer and one message, so the four fields are composed into
// the shape it already validates rather than a new door that needs a new table.
async function sendApplication(event) {
    event.preventDefault();
    const name = document.getElementById('ap-name').value.trim();
    const contact = document.getElementById('ap-contact').value.trim();
    const site = document.getElementById('ap-site').value.trim();
    const note = document.getElementById('ap-note').value.trim();
    if (!name) return say(applyLine, 'Your name, so we know who we are answering.', 'error');
    if (!contact) return say(applyLine, 'A phone number or an email, so an answer can reach you.', 'error');
    if (!site) return say(applyLine, 'Which site, channel or page you are offering.', 'error');

    const button = document.getElementById('ap-send');
    button.disabled = true;
    button.textContent = 'Sending…';
    say(applyLine, '');
    try {
        const message = [
            'Earn — showing KuikAR ads on my own site',
            `Site or channel: ${site}`,
            note ? `Who sees it: ${note}` : '',
            `Answer me at: ${contact}`
        ].filter(Boolean).join('\n');
        const { response, data, shaped } = await call('/api/queries', {
            method: 'POST',
            body: JSON.stringify({ name, contact, message })
        });
        if (!response.ok || !shaped) {
            say(applyLine, data.error || 'That did not reach us. Try again in a moment.', 'error');
            return;
        }
        document.getElementById('ap-site').value = '';
        document.getElementById('ap-note').value = '';
        say(applyLine, 'Sent. A person reads it in the same queue as a support message, and a rate and a start '
            + 'date are agreed with you before anything runs.', 'ok');
    } catch {
        say(applyLine, 'The network did not answer. Try again.', 'error');
    } finally {
        button.disabled = false;
        button.textContent = 'Send it';
    }
}

document.getElementById('apply-form').addEventListener('submit', sendApplication);

async function loadRates() {
    try {
        const { response, data, shaped } = await call('/api/ads/rates', { method: 'GET' });
        if (response.ok && shaped) paintRates(data);
    } catch {
        // The card already holds the published numbers as its markup, so a dead call leaves a real price on
        // the page rather than a row of dashes.
    }
}

(async () => {
    const person = await currentPerson();
    mountShell({
        here: 'Earn',
        product: 'Earn',
        tool: 'earn',
        glyph: '/assets/platform-earn-glyph.svg?v=175',
        person,
        doors: [
            ['https://shorten.kuikar.com', 'Shorten a link', 'scissors', true],
            ['#en-apply', 'Show KuikAR ads', 'megaphone']
        ],
        note: person ? '' : 'A link is free, and so is the sign-in that keeps it.',
        trust: [
            ['banknote', 'Advertising is billed on your KuikAR bill — nothing here touches your balance'],
            ['shield-check', 'No earning figure is printed that KuikAR cannot trace to a real count']
        ],
        links: [
            ['https://shorten.kuikar.com', 'Shorten a link'],
            ['https://ads.kuikar.com', 'Run an ad'],
            ['https://account.kuikar.com', 'Your account']
        ]
    });
    if (person?.name) document.getElementById('ap-name').value = person.name;
    loadRates();
    await loadLinks(person);
})();
