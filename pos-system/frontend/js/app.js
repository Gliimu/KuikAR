// app.js
import './router.js';

// Apply dark mode on initial load
if (localStorage.getItem('darkMode') === 'true') {
    document.body.classList.add('dark-mode');
}

// Off-canvas navigation for phones and tablets. The sidebar itself is
// rendered per view, so the toggle lives on <body> and CSS handles it.
function setupMobileNav() {
    if (document.getElementById('nav-toggle')) return;

    const btn = document.createElement('button');
    btn.id = 'nav-toggle';
    btn.className = 'nav-toggle';
    btn.setAttribute('aria-label', 'Open menu');
    btn.innerHTML = `
        <svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <line x1="3" y1="6" x2="21" y2="6"></line>
            <line x1="3" y1="12" x2="21" y2="12"></line>
            <line x1="3" y1="18" x2="21" y2="18"></line>
        </svg>`;

    const backdrop = document.createElement('div');
    backdrop.className = 'nav-backdrop';

    document.body.appendChild(btn);
    document.body.appendChild(backdrop);

    const close = () => document.body.classList.remove('sidebar-open');
    btn.addEventListener('click', () => document.body.classList.toggle('sidebar-open'));
    backdrop.addEventListener('click', close);
    window.addEventListener('hashchange', close);
    document.addEventListener('click', (e) => {
        if (e.target.closest('.nav-item')) close();
    });
}

setupMobileNav();

// The name in the top-right corner opens the profile page (and its sign-in
// QR code). Delegated so every view gets it without changing its markup.
document.addEventListener('click', (e) => {
    if (e.target.closest('.topbar-user > span')) {
        window.location.hash = '#profile';
    }
});
