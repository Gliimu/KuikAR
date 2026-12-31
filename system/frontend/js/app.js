// app.js
// sso.js must evaluate first:
// a sign-in handed over from account.kuikar.com is exchanged for a session
// before the router reads one.
import './sso.js?v=176';
import './router.js?v=176';
import { clearUser } from './state.js?v=176';
import { applyBranding } from './utils/theme.js?v=176';
import { promptInstall } from './utils/install.js?v=176';
import { sessionReady, signOutEverywhere, watchSession } from './utils/sessionBridge.js?v=176';

// One personal sign-in follows the person here from any other KuIKAR product.
// Settled before the first paint so the router reads the session, not a gap.
watchSession();
await sessionReady();

applyBranding(null);

// The member's one Day/Night choice, read the same way every other product reads it:
// the value the sister hosts shared, this device's own record, or the operating system's wish.
if (window.KuikarLights?.get() === 'dark') {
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
        await signOutEverywhere();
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

    // A door inside the panel is used once, so the panel steps aside the way the
    // account hub's does. Its own toggle is handled above, and a link that leaves for
    // another product opens in a fresh tab so a sale in progress is never abandoned.
    if (e.target.closest('.user-menu a')) closeUserMenu();

    if (!e.target.closest('.user-menu')) closeUserMenu();
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeUserMenu();
});
window.addEventListener('hashchange', closeUserMenu);
