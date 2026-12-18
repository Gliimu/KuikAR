// s.js — the ad door between a short link and its destination.
//
// One ad is shown, then a short countdown, then "Continue" counts the click
// and hands the browser to the real page. Nothing here trusts the creative's
// words as markup: every field is written with textContent, and the CTA link
// is only accepted if it parsed as https.

const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';
// s.kuikar.com/<word> (or l./sl.) is the address people share; the /s/<word>
// form from the first release still opens the same door. Each host is its own
// namespace, so every API call names the host it was opened on.
const doorHost = location.hostname;
const hostQuery = `?host=${encodeURIComponent(doorHost)}`;
const slug = (
    location.pathname.match(/^\/s\/([A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9])\/?$/) ||
    location.pathname.match(/^\/([A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9])\/?$/) ||
    []
)[1];

const card = document.getElementById('door');
const pic = document.getElementById('door-pic');
const badge = document.getElementById('door-badge');
const headline = document.getElementById('door-headline');
const body = document.getElementById('door-body');
const cta = document.getElementById('door-cta');
const dest = document.getElementById('door-dest');
const host = document.getElementById('door-host');
const go = document.getElementById('door-go');
const msg = document.getElementById('door-msg');
const report = document.getElementById('door-report');
const reportOpen = document.getElementById('report-open');
const reportReasons = document.getElementById('report-reasons');
const reportMsg = document.getElementById('report-msg');

function stop(message) {
    msg.textContent = message;
    msg.hidden = false;
    headline.textContent = 'This link is not here.';
    badge.hidden = true;
    pic.hidden = true;
    body.textContent = '';
    cta.hidden = true;
    go.hidden = true;
    report.hidden = true;
}

// A visitor who sees a bad destination can flag it without leaving the door;
// the report lands in the admin console beside the link.
function wireReport() {
    report.hidden = false;
    reportOpen.addEventListener('click', () => {
        reportReasons.hidden = !reportReasons.hidden;
        reportOpen.hidden = true;
    });
    reportReasons.querySelectorAll('.door-reason').forEach((button) => {
        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                const response = await fetch(`${API}/api/ads/link/${encodeURIComponent(slug)}/report${hostQuery}`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ reason: button.dataset.reason || 'other' })
                });
                if (!response.ok) throw new Error('report failed');
                reportReasons.hidden = true;
                reportMsg.textContent = 'Reported. Thank you.';
                reportMsg.hidden = false;
            } catch {
                reportMsg.textContent = 'The report did not go through. Try again.';
                reportMsg.hidden = false;
                button.disabled = false;
            }
        });
    });
}

async function start() {
    if (!slug) {
        stop('The address is missing its link name.');
        return;
    }

    let data;
    try {
        const response = await fetch(`${API}/api/ads/link/${encodeURIComponent(slug)}${hostQuery}`, { cache: 'no-store' });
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
        // A campaign can bring its own picture. The address is the platform's own
        // storage, but https is still checked here rather than trusted from the API.
        const image = typeof ad.image_url === 'string' ? ad.image_url : '';
        if (/^https:\/\/\S+$/i.test(image)) {
            pic.src = image;
            pic.alt = ad.brand ? `${ad.brand} advertisement` : 'Advertisement';
            pic.hidden = false;
        }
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
    wireReport();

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
        // When the surface was bought, the click also credits the campaign that paid
        // for this door — not only the link the visitor happened to come through.
        const credited = data.campaign
            ? fetch(`${API}/api/ads/campaign/${encodeURIComponent(data.campaign)}/click`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}'
            }).catch(() => {})
            : null;
        try {
            const response = await fetch(`${API}/api/ads/link/${encodeURIComponent(slug)}/click${hostQuery}`, {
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
            if (credited) await credited;
            location.replace(target.href);
        } catch {
            stop('The network did not answer. Try again.');
        }
    });
}

start();
