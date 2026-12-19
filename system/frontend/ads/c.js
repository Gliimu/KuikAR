// c.js — one advertiser's own ad page, at ads.kuikar.com/c/<word>.
//
// The billed door is the unit of sale: a view is counted the moment this page paints, and the advertiser's
// budget pays for it. An owner reaching it through the app carries ?own=1, which reads the free preview
// route instead, so a person never spends their own money looking at their own ad. Nothing the campaign
// supplies is written as markup — every word goes through textContent, and a picture or a destination is
// only used if it parsed as https.

const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';
const slug = (location.pathname.match(/^\/c\/([A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9])\/?$/) || [])[1];
const own = new URLSearchParams(location.search).get('own') === '1';

const card = document.getElementById('door');
const label = document.getElementById('door-label');
const pic = document.getElementById('door-pic');
const badge = document.getElementById('door-badge');
const headline = document.getElementById('door-headline');
const body = document.getElementById('door-body');
const cta = document.getElementById('door-cta');
const dest = document.getElementById('door-dest');
const host = document.getElementById('door-host');
const go = document.getElementById('door-go');
const msg = document.getElementById('door-msg');
const note = document.getElementById('door-note');

function stop(message) {
    msg.textContent = message;
    msg.hidden = false;
    headline.textContent = 'This ad is not showing.';
    label.hidden = true;
    pic.hidden = true;
    badge.hidden = true;
    body.textContent = '';
    cta.hidden = true;
    go.hidden = true;
}

async function read() {
    if (!slug) {
        stop('The address is missing its ad name.');
        return null;
    }
    // A preview that cannot be proved — a lapsed sign-in, a campaign somebody else owns — falls back to the
    // ordinary door rather than showing nothing: the ad is the same, only this look is charged like a visitor's.
    const order = own ? [`/api/ads/campaign/${encodeURIComponent(slug)}/look`, `/api/ads/campaign/${encodeURIComponent(slug)}`]
        : [`/api/ads/campaign/${encodeURIComponent(slug)}`];
    for (const path of order) {
        try {
            const response = await fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store' });
            const data = await response.json().catch(() => ({}));
            if (response.ok && data.creative) return data;
        } catch {
            /* the next address, or the network line below */
        }
    }
    stop('The network did not answer. Try again in a moment.');
    return null;
}

async function start() {
    const data = await read();
    if (!data) return;

    const ad = data.creative;
    card.classList.add(`door-tone-${['amber', 'teal', 'ink', 'purple'].includes(ad.tone) ? ad.tone : 'amber'}`);
    badge.textContent = ad.brand;
    const image = typeof ad.image_url === 'string' ? ad.image_url : '';
    if (/^https:\/\/\S+$/i.test(image)) {
        pic.src = image;
        pic.alt = ad.brand ? `${ad.brand} advertisement` : 'Advertisement';
        pic.hidden = false;
    }
    headline.textContent = ad.headline;
    body.textContent = ad.body || '';
    if (/^https:\/\//.test(ad.href || '')) {
        cta.textContent = `${ad.cta} →`;
        cta.href = ad.href;
        cta.hidden = false;
    }

    let target = '';
    try { target = new URL(ad.href).hostname; } catch { /* no door without a destination */ }
    if (target) {
        host.textContent = target;
        dest.hidden = false;
    }

    if (data.owner) {
        label.textContent = data.state === 'live' ? 'Your ad, as your buyers see it' : 'Your ad, before it goes live';
        note.textContent = data.state === 'live'
            ? 'This is your own look, so it is not charged. Send the link to your buyers to start collecting views.'
            : `This is a preview. Nothing is shown to anybody until the campaign is published.${data.state === 'rejected' ? ' It needs a new destination address first.' : ''}`;
        note.hidden = false;
        go.textContent = 'Back to my ads';
    } else {
        go.textContent = 'Continue';
    }

    go.hidden = false;

    // Three seconds is long enough to read an ad and short enough that nobody feels held. Reduced motion
    // skips the count but never the click, which is what an advertiser is buying.
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let left = still || data.owner ? 0 : 3;
    go.disabled = left > 0;
    if (left > 0) go.textContent = `Continue in ${left}…`;
    if (left > 0) {
        const timer = setInterval(() => {
            left -= 1;
            if (left <= 0) {
                clearInterval(timer);
                go.disabled = false;
                go.textContent = 'Continue';
                go.focus();
            } else {
                go.textContent = `Continue in ${left}…`;
            }
        }, 1000);
    }

    go.addEventListener('click', async () => {
        if (data.owner) {
            history.length > 1 ? history.back() : (location.href = '/');
            return;
        }
        go.disabled = true;
        go.textContent = 'Opening…';
        // A click is counted and never charged, so a script cannot spend an advertiser's budget.
        fetch(`${API}/api/ads/campaign/${encodeURIComponent(slug)}/click`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}'
        }).catch(() => {});
        if (!/^https:\/\//.test(ad.href || '')) {
            stop('That ad has no address to open.');
            return;
        }
        location.replace(ad.href);
    });
}

start();
