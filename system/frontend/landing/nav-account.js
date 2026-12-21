// nav-account.js
// The clay pages (landing, ads, shorten, links, earn) share one top bar. When
// a KuIKAR account is signed in on this browser, the person door becomes that
// person's face, or their initials (e.g. "JA" for John Adeyemi), linking to
// the account hub. The shared sign-in cookie is the source, read through the
// API; a signed-out visitor keeps the account's own mark.

import { productMark } from './product-list.js?v=159';

const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';
/* The hub is a page on its own host, so its door is always written out in full:
   a root-relative /account would be read against whichever product drew the bar
   and land on that product's own page instead. */
const HUB = 'https://account.kuikar.com';

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

function initials(name) {
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function paint(profile) {
    const link = document.querySelector('.nav-login');
    if (!link || !profile || !profile.name) return;
    const name = String(profile.name);
    const hasPhoto = typeof profile.avatar_url === 'string' && /^https:\/\//i.test(profile.avatar_url);
    link.classList.add('is-signed');
    if (hasPhoto) {
        link.classList.add('has-photo');
        link.innerHTML = `<img src="${escapeHtml(profile.avatar_url)}" alt="">`;
    } else {
        link.innerHTML = `<span aria-hidden="true">${escapeHtml(initials(name))}</span>`;
    }
    link.setAttribute('aria-label', `Signed in as ${name} — open your KuIKAR account`);
    link.setAttribute('title', name);
    link.setAttribute('href', HUB);
}

(async () => {
    try {
        const response = await fetch(`${API}/api/session/state`, {
            credentials: 'include',
            cache: 'no-store'
        });
        if (!response.ok) return;
        const body = await response.json().catch(() => ({}));
        if (body && body.signedIn && body.profile) paint(body.profile);
    } catch {
        /* offline or blocked: the account mark stays as it was */
    }
})();

/* The door's signed-out face is drawn from the product catalogue the moment this module
   runs, which is the same drawing the Products tile wears. Each clay page also carries it
   in its HTML so the bar is right before the script loads; this keeps the ten copies from
   drifting away from the one source. Nothing is written once a face is in place. */
const door = document.querySelector('.nav-login');
if (door && !door.querySelector('img, span')) door.innerHTML = productMark('Account', 'disc-glyph');
