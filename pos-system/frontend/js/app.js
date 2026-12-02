// app.js
import './router.js';
import { clearUser } from './state.js?v=15';
import { supabase } from './config/supabaseClient.js?v=15';
import { isAdminHost } from './utils/env.js?v=15';

// Apply dark mode on initial load
if (localStorage.getItem('darkMode') === 'true') {
    document.body.classList.add('dark-mode');
}

if (isAdminHost()) document.title = 'KuikAR — Platform Console';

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

// Top-right user menu: avatar + name opens a dropdown with Profile and
// Sign out. Delegated so every view gets it from the shared markup.
function closeUserMenu() {
    const btn = document.querySelector('.user-menu-btn');
    const menu = document.querySelector('.user-menu');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', async (e) => {
    if (e.target.closest('#user-menu-signout')) {
        localStorage.removeItem('kuikar:deviceExp');
        await supabase.auth.signOut();
        clearUser();
        window.location.hash = '#login';
        return;
    }

    if (e.target.closest('.user-menu-btn')) {
        const menu = document.querySelector('.user-menu');
        const btn = e.target.closest('.user-menu-btn');
        const open = menu.hidden;
        menu.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        return;
    }

    if (!e.target.closest('.user-menu')) closeUserMenu();
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeUserMenu();
});
window.addEventListener('hashchange', closeUserMenu);
