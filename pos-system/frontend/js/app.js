// app.js
// sso.js must evaluate first:
// a sign-in handed over from kuikar.com/account is exchanged for a session
// before the router reads one.
import './sso.js?v=71';
import './router.js?v=71';
import { clearUser } from './state.js?v=71';
import { supabase } from './config/supabaseClient.js?v=71';
import { applyBranding } from './utils/theme.js?v=71';
import { promptInstall } from './utils/install.js?v=71';

applyBranding(null);

// Apply dark mode on initial load
if (localStorage.getItem('darkMode') === 'true') {
    document.body.classList.add('dark-mode');
}

// Top-right user menu: avatar + name opens a dropdown with Profile and
// Sign out. Delegated so every view gets it from the shared markup.
function closeUserMenu() {
    const btn = document.querySelector('.user-menu-btn');
    const menu = document.querySelector('.user-menu');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', async (e) => {
    if (e.target.closest('#install-app')) {
        e.preventDefault();
        promptInstall();
        return;
    }

    if (e.target.closest('#user-menu-signout')) {
        localStorage.removeItem('kuikar:deviceExp');
        await supabase.auth.signOut();
        clearUser();
        // From a clean page path a bare hash change would leave /terms#login.
        window.location.assign('/#login');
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
