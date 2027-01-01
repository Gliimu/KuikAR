// app.js
// sso.js must evaluate first:
// a sign-in handed over from account.kuikar.com is exchanged for a session
// before the router reads one.
import './sso.js?v=182';
import './router.js?v=182';
import { clearUser } from './state.js?v=182';
import { applyBranding } from './utils/theme.js?v=182';
import { promptInstall } from './utils/install.js?v=182';
import { sessionReady, signOutEverywhere, watchSession } from './utils/sessionBridge.js?v=182';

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

// The menu's fold belongs to the device and the moment: a till two people stand at should keep whatever
// shape the person standing there wants, so it is stored locally and read before the first screen paints.
try {
    if (localStorage.getItem('kuikar:navFolded') === '1') document.body.classList.add('nav-collapsed');
} catch (e) { /* private mode: the menu simply opens wide */ }

// Top-right user menu: avatar + name opens a dropdown with Profile and
// Sign out. Delegated so every view gets it from the shared markup.
function closeUserMenu() {
    const btn = document.querySelector('.user-menu-btn');
    const menu = document.querySelector('.user-menu');
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

// The products panel and the account panel are two doors on the same corner of the header. Opening one
// shuts the other, the way the boards' header does it, so a member never has two panels over the page.
function closeProducts() {
    const panel = document.querySelector('#pos-products');
    const btn = document.querySelector('[data-pos-products]');
    if (panel) panel.hidden = true;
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
        closeProducts();
        menu.hidden = !open;
        btn.setAttribute('aria-expanded', String(open));
        return;
    }

    if (e.target.closest('[data-pos-products-close]')) {
        closeProducts();
        return;
    }

    // Folding the menu is a preference, so it is kept for the next screen and the next visit; the button
    // is re-labelled because the words "collapse" and "expand" describe opposite moves from one glyph.
    if (e.target.closest('[data-nav-toggle]')) {
        const btn = e.target.closest('[data-nav-toggle]');
        const folded = document.body.classList.toggle('nav-collapsed');
        try { localStorage.setItem('kuikar:navFolded', folded ? '1' : '0'); } catch (err) { /* private mode */ }
        const word = folded ? 'Expand' : 'Collapse';
        btn.setAttribute('aria-label', `${word} the menu`);
        btn.setAttribute('aria-expanded', String(!folded));
        btn.title = `${word} the menu`;
        return;
    }

    if (e.target.closest('[data-pos-products]')) {
        const panel = document.querySelector('#pos-products');
        if (!panel) return;
        const open = panel.hidden;
        closeUserMenu();
        panel.hidden = !open;
        e.target.closest('[data-pos-products]').setAttribute('aria-expanded', String(open));
        return;
    }

    // A door inside the panel is used once, so the panel steps aside the way the
    // account hub's does. Its own toggle is handled above, and a link that leaves for
    // another product opens in a fresh tab so a sale in progress is never abandoned.
    if (e.target.closest('.user-menu a')) closeUserMenu();
    if (e.target.closest('.pos-prods a')) closeProducts();

    if (!e.target.closest('.user-menu')) closeUserMenu();
    if (!e.target.closest('.pos-prods')) closeProducts();
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeUserMenu();
        closeProducts();
    }
});
window.addEventListener('hashchange', () => {
    closeUserMenu();
    closeProducts();
});
