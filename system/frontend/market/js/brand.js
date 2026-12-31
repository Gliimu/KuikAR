// brand.js
// The board installs as an app the way the terminal does: a browser reads market/manifest.webmanifest and
// puts "KuikAR Market" on the Home Screen. While a shop page is open this module hands that manifest to the
// shop instead — its name, its square picture — so a person who installs from a shop they buy from gets the
// shop, which is what theme.js already does for a business on the terminal. Leaving the page takes the board's
// own identity back: an install made from the board belongs to the board.
import { esc } from './format.js?v=177';
import { icon } from './icons.js?v=177';

const APP_NAME = 'KuikAR Market';
const STATIC_MANIFEST = '/market/manifest.webmanifest?v=177';
// The three sizes a launcher asks for, and the two pictures the head already carries.
const STOCK_ICONS = [
    { src: '/assets/platform-market-192.png?v=177', sizes: '192x192', type: 'image/png' },
    { src: '/assets/platform-market-512.png?v=177', sizes: '512x512', type: 'image/png' },
    { src: '/assets/platform-market-maskable.png?v=177', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
];
const STOCK_TOUCH = '/assets/platform-market-touch.png?v=177';
/* Captured from the head before anything is written over it. There are two icon links — a png and the
   monochrome svg — and a browser picks between them itself, so replacing one and leaving the other would
   still show the KuikAR mark. Restoring puts back exactly what home.html asked for. */
const STOCK_TAB_ICONS = [...document.querySelectorAll('link[rel="icon"]')].map(link => link.getAttribute('href'));
const STOCK_TITLE = document.title;

function setLink(rel, href) {
    let link = document.querySelector(`link[rel="${rel}"]`);
    if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
    }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}

// The bar's own colour, opaque: a phone paints its chrome with this while the app starts. Read from the
// token rather than repeated here, because the bar inverts with the theme and a literal would be wrong
// for half the readers.
function tint() {
    return getComputedStyle(document.documentElement)
        .getPropertyValue('--head-tint').trim() || '#f8f2e9';
}

function manifestOf(shop) {
    const origin = window.location.origin;
    const picture = shop.appIconUrl || shop.logoUrl || '';
    const icons = picture
        // The board's 192 stays in the list so a shop whose file goes missing is still installable.
        ? [
            STOCK_ICONS[0],
            { src: picture, sizes: '192x192 512x512', type: 'image/png' },
            { src: picture, sizes: '192x192 512x512', type: 'image/png', purpose: 'maskable' }
        ]
        : STOCK_ICONS;
    return {
        name: shop.name,
        short_name: shop.name,
        description: `Buy from ${shop.name} on KuikAR Market.`,
        /* The shop page is what the installed app opens, so the tile is the shop rather than the whole
           board — while the scope stays at the root, because a shop's listings link into the board and an
           app that could not leave its own page would be a dead end. Absolute, because a blob: address has
           no folder for a relative path to resolve against. */
        start_url: `${origin}${shop.start || '/'}`,
        scope: `${origin}/`,
        display: 'standalone',
        background_color: '#fbf3ea',
        theme_color: tint(),
        icons: icons.map(one => ({ ...one, src: new URL(one.src, origin).href }))
    };
}

let written = '';
let blobUrl = '';

// shop is null on every page that is not a shop, and { name, logoUrl, appIconUrl } on one. A shop with no
// picture still gets its name: the picture is what a shop may never have, the name it always has.
export function applyShopBrand(shop) {
    if (!shop?.name) {
        written = '';
        setLink('manifest', STATIC_MANIFEST);
        setLink('apple-touch-icon', STOCK_TOUCH);
        STOCK_TAB_ICONS.forEach((href, i) => {
            const link = document.querySelectorAll('link[rel="icon"]')[i];
            // Written only when it differs: re-setting an href the page already has makes a
            // browser fetch the picture again, and this runs on every route change.
            if (link && href && link.getAttribute('href') !== href) link.setAttribute('href', href);
        });
        if (document.title !== STOCK_TITLE) document.title = STOCK_TITLE;
        return;
    }
    const json = JSON.stringify(manifestOf(shop));
    if (json !== written) {
        const next = URL.createObjectURL(new Blob([json], { type: 'application/manifest+json' }));
        written = json;
        // Released only once something has taken its place, since a browser may still be reading it.
        if (blobUrl) URL.revokeObjectURL(blobUrl);
        blobUrl = next;
        setLink('manifest', next);
    }
    const picture = shop.appIconUrl || shop.logoUrl || '';
    /* An installed app's window is titled with the page title, not the manifest name, so a shop that took
       the icon and the name has to take the title too — otherwise the launcher says one thing and the open
       window says "KuikAR Market". Nothing else on the board writes the title, so restoring is safe. */
    const heading = `${shop.name} — ${APP_NAME}`;
    if (document.title !== heading) document.title = heading;
    if (picture) {
        setLink('apple-touch-icon', picture);
        for (const link of document.querySelectorAll('link[rel="icon"]')) {
            if (link.getAttribute('href') !== picture) link.setAttribute('href', picture);
        }
    }
}

let deferredPrompt = null;

/* A Promax shop buys a room of its own: the KuikAR bar — the name, the departments, the products, the
   account — comes off the shop's pages, so a person who arrives from a link or a shared listing is looking at
   the shop rather than at ways to leave it. The footer and the report line stay: who is hosting the sale is
   still written at the bottom of the page and a buyer keeps the way to tell KuikAR something is wrong.
   Nothing is hidden from the shop's own pages — /dashboard/* keeps its bar — and nothing is hidden by a
   stylesheet alone: main.js measures the bar into `--head-h` as an inline property on the root, which a rule
   cannot beat, so the numbers are written here from what is actually on screen and the next route change
   measures the real bar back. */
export function setShopPlain(on) {
    document.documentElement.classList.toggle('shop-plain', !!on);
    const style = document.documentElement.style;
    if (on) {
        style.setProperty('--head-h', '0px');
        style.setProperty('--find-h', '0px');
        style.setProperty('--promo-h', '0px');
        return;
    }
    const bar = document.querySelector('.topbar');
    const find = document.querySelector('.head-find');
    const promo = document.querySelector('.promo');
    if (bar) style.setProperty('--head-h', `${Math.round(bar.offsetHeight)}px`);
    style.setProperty('--find-h', `${Math.round(find ? find.offsetHeight : 0)}px`);
    style.setProperty('--promo-h', `${Math.round(promo ? promo.offsetHeight : 0)}px`);
}

window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
});
window.addEventListener('appinstalled', () => { deferredPrompt = null; });

export function alreadyInstalled() {
    return window.matchMedia('(display-mode: standalone)').matches
        || window.navigator.standalone === true;
}

export function installDoor(label = 'Get the app', cls = '') {
    if (alreadyInstalled()) return '';
    return `<button class="install-door ${cls}" type="button" data-install>${icon('smartphone')}${esc(label)}</button>`;
}

/* iOS has no install API, so the button cannot raise the prompt there. Rather than a second overlay, the
   door says what to do where it stands, once — a person who is not on a browser that can install is told
   the steps instead of being left with a button that does nothing. */
export function wireInstallDoors(root = document, appName = APP_NAME) {
    for (const door of root.querySelectorAll('[data-install]')) {
        if (door.dataset.wired) continue;
        door.dataset.wired = '1';
        door.addEventListener('click', () => {
            if (deferredPrompt) {
                // Must run inside the click gesture, before any await.
                const choice = deferredPrompt.prompt();
                choice.finally(() => { deferredPrompt = null; });
                return;
            }
            const host = door.parentElement;
            if (!host || host.querySelector('.install-note')) return;
            const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
            const note = document.createElement('p');
            note.className = 'install-note';
            note.textContent = ios
                ? `To add ${appName} to your Home Screen: tap the Share button in Safari, then "Add to Home Screen".`
                : `To install ${appName}: open the browser menu, then choose "Install app" or "Add to Home Screen".`;
            host.append(note);
        });
    }
}
