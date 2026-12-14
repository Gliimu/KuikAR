// nav-account.js
// The clay pages (landing, ads, shorten, links, earn) share one top bar. When
// a KuIKAR account is signed in on this browser, the bare "Log in" link becomes
// that person's face and name, linking to the account hub. The shared sign-in
// cookie is the source, read through the API; a signed-out visitor keeps the
// plain Log in link untouched.

const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

function paint(profile) {
    const link = document.querySelector('.nav-login');
    if (!link || !profile || !profile.name) return;
    const name = String(profile.name);
    const letter = name.trim().charAt(0).toUpperCase() || '?';
    const picture = typeof profile.avatar_url === 'string' && /^https:\/\//i.test(profile.avatar_url)
        ? `<span class="nav-face"><img src="${escapeHtml(profile.avatar_url)}" alt=""></span>`
        : `<span class="nav-face" aria-hidden="true">${escapeHtml(letter)}</span>`;
    link.classList.add('nav-account');
    link.innerHTML = `${picture}<span class="nav-name">${escapeHtml(name)}</span>`;
    link.setAttribute('aria-label', `Signed in as ${name} — open your KuIKAR account`);
    link.setAttribute('title', name);
    link.setAttribute('href', `${API}/account`);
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
        /* offline or blocked: the Log in link stays as it was */
    }
})();
