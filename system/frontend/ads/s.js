// s.js — the ad door between a short link and its destination.
//
// One ad is shown, then a short countdown, then "Continue" counts the click
// and hands the browser to the real page. Nothing here trusts the creative's
// words as markup: every field is written with textContent, and the CTA link
// is only accepted if it parsed as https.

const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';
const slug = (location.pathname.match(/^\/s\/([A-Za-z0-9]{5,16})/) || [])[1];

const card = document.getElementById('door');
const badge = document.getElementById('door-badge');
const headline = document.getElementById('door-headline');
const body = document.getElementById('door-body');
const cta = document.getElementById('door-cta');
const dest = document.getElementById('door-dest');
const host = document.getElementById('door-host');
const go = document.getElementById('door-go');
const msg = document.getElementById('door-msg');

function stop(message) {
    msg.textContent = message;
    msg.hidden = false;
    headline.textContent = 'This link is not here.';
    badge.hidden = true;
    body.textContent = '';
    cta.hidden = true;
    go.hidden = true;
}

async function start() {
    if (!slug) {
        stop('The address is missing its link name.');
        return;
    }

    let data;
    try {
        const response = await fetch(`${API}/api/ads/link/${slug}`, { cache: 'no-store' });
        data = await response.json().catch(() => ({}));
        if (!response.ok) {
            stop(data.error || 'That link could not be opened.');
            return;
        }
    } catch {
        stop('The network did not answer. Try again.');
        return;
    }

    const ad = data.creative;
    if (ad) {
        card.classList.add(`door-tone-${['amber', 'teal', 'ink', 'purple'].includes(ad.tone) ? ad.tone : 'ink'}`);
        badge.textContent = ad.brand;
        headline.textContent = ad.headline;
        body.textContent = ad.body || '';
        if (typeof ad.cta === 'string' && /^https:\/\//.test(ad.href || '')) {
            cta.textContent = `${ad.cta} →`;
            cta.href = ad.href;
            cta.target = '_blank';
            cta.hidden = false;
        }
    } else {
        headline.textContent = 'Continue to your page';
        body.textContent = '';
    }

    host.textContent = data.destination;
    dest.hidden = false;

    // Three seconds is long enough for the ad to be read and short enough that
    // the visitor does not feel held. A reduced-motion preference skips the
    // count but never the click itself: the click is what the ad is paid on.
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let left = still ? 0 : 3;
    go.hidden = false;
    go.disabled = left > 0;
    go.textContent = left > 0 ? `Continue in ${left}…` : 'Continue to site';
    if (left > 0) {
        const timer = setInterval(() => {
            left -= 1;
            if (left <= 0) {
                clearInterval(timer);
                go.disabled = false;
                go.textContent = 'Continue to site';
                go.focus();
            } else {
                go.textContent = `Continue in ${left}…`;
            }
        }, 1000);
    }

    go.addEventListener('click', async () => {
        go.disabled = true;
        go.textContent = 'Opening…';
        try {
            const response = await fetch(`${API}/api/ads/link/${slug}/click`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ referrer: document.referrer || '' })
            });
            const clicked = await response.json().catch(() => ({}));
            if (!response.ok || !clicked.url) {
                stop(clicked.error || 'That link could not be opened.');
                return;
            }
            const target = new URL(clicked.url);
            if (!/^https?:$/.test(target.protocol)) {
                stop('That link is not a web page.');
                return;
            }
            location.replace(target.href);
        } catch {
            stop('The network did not answer. Try again.');
        }
    });
}

start();
