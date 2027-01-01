// main.js
// The marketplace is a small SPA of its own. The Worker answers every path on
// shop.kuikar.com with market/home.html, so this file reads the path and builds the
// page. Plain links are used everywhere and upgraded to in-page navigation,
// which means a cold visit to /l/<id> from Google or a shared message works
// even if the script fails.

import { currentVendor } from './session.js?v=181';
import { currentAccount, currentFace, loadSaved, signOutAccount, loadBusinesses, openOwnedShop } from './account.js?v=181';
import { supabase } from '/js/config/supabaseClient.js?v=181';
import { getCategories, getPopularCategories, sendReport } from './api.js?v=181';
import { esc, initials } from './format.js?v=181';
import { packBoard, watchBoard } from './pack.js?v=181';
import { icon } from './icons.js?v=181';
import { getCurrency, getRegion, loadRates, pushAccountPrefs, setCurrency, setRegion, syncAccountPrefs } from './prefs.js?v=181';
import { renderHome } from './views/home.js?v=181';
import { renderResults } from './views/results.js?v=181';
import { renderListing } from './views/listing.js?v=181';
import { renderShop } from './views/shop.js?v=181';
import { renderApply } from './views/apply.js?v=181';
import { renderSignIn } from './views/sign-in.js?v=181';
import { renderJoin } from './views/join.js?v=181';
import { renderAccount } from './views/account.js?v=181';
import { renderDashboard } from './views/dashboard.js?v=181';
import { renderEnquiries } from './views/enquiries.js?v=181';
import { renderShopDetails } from './views/shop-details.js?v=181';
import { renderPlan } from './views/plan.js?v=181';
import { renderListingForm } from './views/listing-form.js?v=181';
import { renderVerify } from './views/verify.js?v=181';
import { renderShortlist } from './views/shortlist.js?v=181';
import { renderCheckout } from './views/checkout.js?v=181';
import { renderOrders } from './views/orders.js?v=181';
import { renderVendorOrders } from './views/vendor-orders.js?v=181';
import { renderBuyerChats, renderVendorChats, renderChat } from './views/chats.js?v=181';
import { clearShortlist, shortlistCount, toggleSaved } from './shortlist.js?v=181';
import { noticeBell, refreshNoticeCount, renderNotices } from './notices.js?v=181';
import { askForStrip, hideStrip, paintStrip } from './promo.js?v=181';
import { applyShopBrand, installDoor, setShopPlain, wireInstallDoors } from './brand.js?v=181';
import { accountMenu, cartFab, drawer, errorBox, findModal, headFind, productsMenu, productsToggle, regionSheet, reportSheet, subPanel } from './views/parts.js?v=181';
import { rememberSession, sessionReady, watchSession } from '/js/utils/sessionBridge.js?v=181';
import { productMark } from '/landing/product-list.js?v=181';

const ROUTES = [
    [/^\/$/, () => ({ view: renderHome })],
    [/^\/search$/, () => ({ view: renderResults })],
    [/^\/shortlist$/, () => ({ view: renderShortlist })],
    [/^\/c\/([a-z0-9-]+)$/, m => ({ view: renderResults, categorySlug: m[1] })],
    [/^\/l\/([0-9a-f-]{36})$/, m => ({ view: renderListing, id: m[1] })],
    [/^\/checkout\/([0-9a-f-]{36})$/, m => ({ view: renderCheckout, id: m[1], accountOnly: true })],
    [/^\/orders$/, () => ({ view: renderOrders, accountOnly: true })],
    [/^\/notices$/, () => ({ view: renderNotices, anySignIn: true })],
    [/^\/messages$/, () => ({ view: renderBuyerChats, accountOnly: true })],
    // A thread is read by whichever party holds the session — the policies decide,
    // so the route asks for no role of its own.
    [/^\/chat\/([0-9a-f-]{36})$/, m => ({ view: renderChat, id: m[1] })],
    [/^\/shop\/([a-z0-9-]+)$/, m => ({ view: renderShop, slug: m[1] })],
    [/^\/start-selling$/, () => ({ view: renderApply })],
    [/^\/sign-in$/, () => ({ view: renderSignIn })],
    [/^\/join$/, () => ({ view: renderJoin })],
    [/^\/account$/, () => ({ view: renderAccount, accountOnly: true })],
    [/^\/sign-out$/, () => ({ signOutHere: true })],
    [/^\/dashboard$/, () => ({ view: renderDashboard, vendorOnly: true })],
    [/^\/dashboard\/orders$/, () => ({ view: renderVendorOrders, vendorOnly: true })],
    [/^\/dashboard\/enquiries$/, () => ({ view: renderEnquiries, vendorOnly: true })],
    [/^\/dashboard\/chats$/, () => ({ view: renderVendorChats, vendorOnly: true })],
    [/^\/dashboard\/shop$/, () => ({ view: renderShopDetails, vendorOnly: true })],
    [/^\/dashboard\/plan$/, () => ({ view: renderPlan, vendorOnly: true })],
    [/^\/dashboard\/verify$/, () => ({ view: renderVerify, vendorOnly: true })],
    [/^\/dashboard\/new$/, () => ({ view: renderListingForm, vendorOnly: true, needsIdentity: true })],
    [/^\/dashboard\/edit\/([0-9a-f-]{36})$/, m => ({ view: renderListingForm, id: m[1], vendorOnly: true })]
];

const root = document.getElementById('market-root');

// Which overlay is open is kept on <html> rather than on the bar, because render() throws
// the bar away on every route and a panel that is open belongs to the page underneath it,
// not to the row that opened it. The category panel and the region sheet are painted outside
// #market-root for the same reason: they are repainted, not rebuilt.
const DRAWER_CLASS = 'show-drawer';
const ACCOUNT_CLASS = 'show-account';
const PRODUCTS_CLASS = 'show-products';
const SHEET_CLASS = 'show-region';
const SEARCH_CLASS = 'show-search';
const REPORT_CLASS = 'show-report';

// home.html already chose light or dark before the stylesheet loaded, so the
// board never flashes white at a night reader. This keeps the address-bar tint
// and the button in step with that choice, and only the click remembers it.
function setTheme(theme, remember) {
    document.documentElement.dataset.theme = theme;
    const tint = document.querySelector('meta[name="theme-color"]');
    if (tint) {
        // The phone's own chrome takes the bar's colour — the opaque version of it, since a
        // translucent colour means nothing to an address bar. Read from the token rather
        // than repeated here, so the two can never disagree about which colour is meant. The
        // fallback is the same pair the tokens hold, written out only for the case where the
        // stylesheet has not been read yet; the bar inverts with the board, so it does depend on one.
        tint.setAttribute('content',
            getComputedStyle(document.documentElement).getPropertyValue('--head-tint').trim()
            || (theme === 'dark' ? '#ffffff' : '#0e1110'));
    }
    if (!remember) return;
    // One switch for the whole of KuikAR: the shared head script keeps the choice on this device
    // and hands it to the sister hosts through a .kuikar.com cookie, which localStorage cannot do
    // because it belongs to a single origin.
    window.KuikarLights?.set(theme);
    pushAccountPrefs({ theme });
}

// The account's saved choice, adopted rather than clicked: the head script keeps it only on a
// device that has never chosen, so an account written from this browser cannot undo a newer switch.
function adoptTheme(theme) {
    setTheme(theme, false);
    window.KuikarLights?.sync(theme);
}

setTheme(document.documentElement.dataset.theme || 'light', false);

// Two bands, one number each. The bar's own height is what anything pinned beneath it has to clear —
// which on a phone is the space left at the bottom of the screen for the nav. The shell asks for no
// `viewport-fit=cover`, so the home indicator stays outside the viewport and `bottom: 0` already clears
// it; an `env(safe-area-inset-bottom)` here would be zero on every device and a lie in the CSS.
// The switches strip is the other band: on a phone it leaves the bar and pins to the top instead, so the
// page is pushed down by its height rather than by the bar's. The announcement band sits above both and
// is the only one that may not exist, so its number is zero when it does not. Each is measured rather
// than guessed, because each is whatever its words add up to.
let headWatch = null;

function measureHead() {
    const bar = root.querySelector('.topbar');
    if (!bar) return;
    const find = root.querySelector('.head-find');
    const write = () => {
        const style = document.documentElement.style;
        style.setProperty('--head-h', `${Math.round(bar.offsetHeight)}px`);
        style.setProperty('--find-h', `${Math.round(find ? find.offsetHeight : 0)}px`);
        // The announcement band is the third band and the only optional one: no notice, or one that was
        // closed, measures nothing, which is what lets the switches sit back at the top edge.
        const promo = root.querySelector('.promo');
        style.setProperty('--promo-h', `${Math.round(promo ? promo.offsetHeight : 0)}px`);
        // The home banner is measured off the same row so its edges can be asked to line up with the mark
        // and the avatar; 100vw would be the viewport including the scrollbar, which is wider than the bar.
        const row = root.querySelector('.head-row');
        if (row) style.setProperty('--hero-w', `${Math.round(row.offsetWidth)}px`);
    };
    write();
    if (headWatch) headWatch.disconnect();
    headWatch = new ResizeObserver(write);
    headWatch.observe(bar);
    if (find) headWatch.observe(find);
}

// Cached as a promise, not a value, so the panel and the page it sits above can ask
// for the same departments at the same moment and still make one request.
let categoriesPromise = null;
let categoriesCache = [];

function categories() {
    if (!categoriesPromise) {
        categoriesPromise = getCategories()
            .then(list => {
                categoriesCache = list;
                return list;
            })
            .catch(error => {
                categoriesPromise = null;
                throw error;
            });
    }
    return categoriesPromise;
}

// The panel of categories is built once, outside the page it floats over, so a route
// change repaints a list instead of rebuilding the board underneath it.
let drawerHost = null;
let sheetHost = null;
let findHost = null;

function paintDrawer(activeSlug) {
    // Repainting throws away focus, so a panel that is already open and already has its
    // list is left alone — the buyer is reading it, not waiting for it.
    if (drawerHost && drawerHost.querySelector('.drawer-link')
        && document.documentElement.classList.contains(DRAWER_CLASS)) return;
    if (!drawerHost) {
        drawerHost = document.createElement('div');
        drawerHost.className = 'drawer-host';
        document.body.appendChild(drawerHost);
    }
    drawerHost.innerHTML = drawer(categoriesCache, activeSlug);
}

function paintSheet() {
    if (!sheetHost) {
        sheetHost = document.createElement('div');
        sheetHost.className = 'sheet-host';
        document.body.appendChild(sheetHost);
    }
    sheetHost.innerHTML = regionSheet();
}

/* Search is a modal rather than a second row, so it is painted with the other panels the bar cannot
   hold: a blurred ancestor is the box a fixed panel is measured against, and a modal inside the bar
   would be centred on the bar. The term comes back from the address, so a shared search link still
   shows what was searched for. */
function paintFind() {
    if (!findHost) {
        findHost = document.createElement('div');
        findHost.className = 'find-host';
        document.body.appendChild(findHost);
    }
    findHost.innerHTML = findModal(new URLSearchParams(window.location.search).get('q') || '');
}

/* The report sheet is the one panel whose contents depend on what you are looking at, so it is built
   when it is opened rather than on every route: a listing hands over its own id, a shop page hands over
   its handle, and the support page hands over nothing and asks the buyer to name the shop. It is painted
   on <body> with the other four because the bar blurs, and a blurred ancestor is the box a fixed panel is
   measured against. */
let reportHost = null;

function paintReport(ctx) {
    if (!reportHost) {
        reportHost = document.createElement('div');
        reportHost.className = 'report-host';
        document.body.appendChild(reportHost);
    }
    reportHost.innerHTML = reportSheet(ctx);
}

/* ---------- A department's sub-categories, opened beside it ---------- */

/* The panel is painted on <body> and placed from the row's own rectangle, because the list it belongs
   to scrolls and a scrolling column clips whatever tries to leave its edge. It is pulled back inside
   the window when there is no room to the right, which on a phone there never is: the panel then
   covers part of the list rather than the board behind it, and still opens from the same edge. */
let subHost = null;
let subSlug = null;
// A click on a row's switch pins its list; a mouse arriving on a row only borrows the panel. Pinning
// is what makes the list clickable, because nothing a pointer does afterwards is allowed to take it away.
let subPinned = false;

function hideSub() {
    if (!subHost) return;
    subHost.classList.remove('is-open');
    subSlug = null;
    subPinned = false;
    for (const btn of document.querySelectorAll('#market-drawer .sub-toggle')) {
        btn.setAttribute('aria-expanded', 'false');
    }
}

function placeSub(item) {
    const row = (item.querySelector('.drawer-row') || item).getBoundingClientRect();
    const panel = subHost?.firstElementChild?.getBoundingClientRect();
    if (!panel?.width) return;
    const left = Math.min(Math.max(row.right, 10), Math.max(10, window.innerWidth - panel.width - 10));
    const top = Math.min(Math.max(row.top - 6, 10), Math.max(10, window.innerHeight - panel.height - 10));
    subHost.style.setProperty('--sub-left', `${Math.round(left)}px`);
    subHost.style.setProperty('--sub-top', `${Math.round(top)}px`);
}

function showSub(item, pin = false) {
    const slug = item.dataset.slug;
    const html = subPanel(slug, item.dataset.name || '');
    if (!html) return hideSub();
    if (!subHost) {
        subHost = document.createElement('div');
        subHost.className = 'sub-host';
        document.body.appendChild(subHost);
    }
    if (subSlug !== slug) {
        subHost.innerHTML = html;
        subSlug = slug;
    }
    if (pin) subPinned = true;
    subHost.classList.add('is-open');
    placeSub(item);
    for (const btn of document.querySelectorAll('#market-drawer .sub-toggle')) {
        btn.setAttribute('aria-expanded', String(btn.closest('.drawer-item') === item));
    }
}

/* A mouse gets the panel by arriving; a finger does not, because the tap that lands on a row is going
   somewhere and does not want a second panel under it. Touch reaches the same list through the row's
   own switch. */
document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || subPinned) return;
    const item = event.target.closest?.('.drawer-item[data-slug]');
    // Moving out of a row deliberately does not close the list. The panel is painted on <body> over a
    // host that ignores pointers, so the few pixels between the row and its list read to a mouse as
    // bare scrim, and closing on that bridge was what made a sub-category impossible to reach. The
    // panel now leaves only by its own switch, by Escape, by a choice inside it, or with the drawer.
    if (item) showSub(item);
});

// The row's switch is also the keyboard door, so a tab stop opens what a hover would have.
document.addEventListener('focusin', event => {
    const item = event.target.closest?.('.drawer-item[data-slug]');
    if (item) showSub(item);
});

// The panel is fixed and the list under it moves, so a scroll has to move the panel with its row.
// Putting the list away instead was worse than it looked: on a phone the drawer's own rows scroll to
// reach a department, and the panel vanished on the way into it.
document.addEventListener('scroll', event => {
    if (!subHost?.classList.contains('is-open') || !subSlug) return;
    if (!event.target?.classList?.contains('drawer-list')) return;
    const item = [...document.querySelectorAll('#market-drawer .drawer-item')]
        .find(entry => entry.dataset.slug === subSlug);
    if (item) placeSub(item);
    else hideSub();
}, true);

// The drawer's own scrolling is handled above; a window that changes shape moves the row without a
// scroll at all, so the panel is dragged back to the edge it belongs to.
window.addEventListener('resize', () => {
    if (!subHost?.classList.contains('is-open')) return;
    const item = [...document.querySelectorAll('#market-drawer .drawer-item')]
        .find(entry => entry.dataset.slug === subSlug);
    if (item) placeSub(item);
});

let lastReturn = {};

// Opening hands focus to the panel and stops the page behind it from moving; closing
// hands focus back to whatever opened it, which is where a keyboard user expects to find
// themselves again. Navigation closes everything without moving focus anywhere.
function setOpen(className, open, selector, focusSelector, restoreFocus) {
    document.documentElement.classList.toggle(className, open);
    const btn = root.querySelector(selector);
    if (btn?.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', String(open));
    const key = className;
    if (open) {
        lastReturn[key] = document.activeElement;
        if (focusSelector) document.querySelector(focusSelector)?.focus();
    } else if (restoreFocus) {
        // A click that never focused the button — a tap, or a script — leaves the body
        // as where focus came from, and handing it back there puts it nowhere.
        const held = lastReturn[key];
        const back = held && held !== document.body && held.isConnected ? held : btn;
        back?.focus();
        lastReturn[key] = null;
    }
}

// Putting the department list away also puts away the panel hanging off its right edge, which is
// painted on <body> and so cannot see the drawer close.
const setDrawer = (open, restoreFocus = false) => {
    if (!open) hideSub();
    setOpen(DRAWER_CLASS, open, '[data-drawer-toggle]', '#market-drawer .drawer-close', restoreFocus);
};
const setAccount = (open, restoreFocus = false) =>
    setOpen(ACCOUNT_CLASS, open, '[data-account-toggle]', null, restoreFocus);
// The launcher opens on its first tile — the product you are already in — so a keyboard reader starts
// where they are standing and walks forward into the rest of the platform.
const setProducts = (open, restoreFocus = false) =>
    setOpen(PRODUCTS_CLASS, open, '[data-products-toggle]', '#market-products .prod-tile', restoreFocus);
const setSheet = (open, restoreFocus = false) =>
    setOpen(SHEET_CLASS, open, '[data-region-toggle]', '#market-region .sheet-close', restoreFocus);
// Opening the dialog puts the caret straight in its field, which is the only thing a buyer can do there;
// closing hands focus back to the switch, because the field it was in has just been put away.
const setSearch = (open, restoreFocus = false) =>
    setOpen(SEARCH_CLASS, open, '[data-search-toggle]', '.search-input', restoreFocus);
// The report opens from a button on the page, so the switch whose aria-expanded is written is whichever
// one was pressed — a listing's or a shop's. Focus goes to its own cross and comes back to that button.
const setReport = (open, restoreFocus = false) =>
    setOpen(REPORT_CLASS, open, '[data-report]', '#market-report-box [data-report-close]', restoreFocus);

// One overlay at a time: a panel over the field the buyer is typing into, or a settings sheet behind an
// account menu, is one layer too many to read. Held at module level because the report sheet is opened by
// a button on the page rather than by the bar, and still has to obey the rule.
function closeOthers(except) {
    if (except !== DRAWER_CLASS) setDrawer(false);
    if (except !== ACCOUNT_CLASS) setAccount(false);
    if (except !== PRODUCTS_CLASS) setProducts(false);
    if (except !== SHEET_CLASS) setSheet(false);
    if (except !== SEARCH_CLASS) setSearch(false);
    if (except !== REPORT_CLASS) setReport(false);
}

function openReport(ctx) {
    closeOthers(REPORT_CLASS);
    paintReport(ctx);
    setReport(true);
}

// On a wide screen every word in the bar is shown. On a phone the bar is a bottom nav, and four glyphs
// with captions under them is not a nav — so the group's words go and the `aria-label` (plus a tooltip
// where one helps) carries the name instead. The two switches above keep theirs: they are a strip of
// their own, with room for a word beside each glyph.

function header(vendor, account, faceUrl) {
    // The bar is the name, then the two switches that change what the board holds, then — at the far end —
    // the search, the platform, and yourself. On a phone the last three drop to the bottom of
    // the screen as a nav and the two switches pin to the top, which is where a thumb is
    // already away from rather than on top of.

    const searchBtn = `<button class="icon-btn search-btn" type="button" data-search-toggle
                aria-expanded="${document.documentElement.classList.contains(SEARCH_CLASS)}"
                aria-controls="market-find"
                aria-label="Search the market">${icon('search')}<span class="btn-label">Search</span></button>`;

    /* What you kept no longer has a place of its own in the row: the round tab is that door on a wide
       screen and the panel under the avatar is it on a phone, so the bar was holding a third way to one
       page. The count moves onto the avatar — where the list is opened from below 760px — because a face
       wearing a number says "something is waiting here" without asking for another glyph to read. */
    const kept = shortlistCount();
    const count = `<span class="avatar-count" aria-hidden="true"${kept ? '' : ' hidden'}>${kept > 99 ? '99+' : kept}</span>`;

    /* The account is a face, not a word: a disc wearing the shop's initials, or the buyer's own, or the
       person mark before anyone is signed in — with the same caret the labelled button used to carry so the
       drop is still a thing you can see is coming. A shop called "Mama Nkechi Natural Hair & Beauty Supplies"
       never fitted the row anyway and had to be clipped — three letters do. The full name goes to the label
       and the tooltip. */
    const who = esc(vendor ? vendor.shop_name : account ? (account.display_name || account.username) : '');
    const name = vendor ? vendor.shop_name : account ? (account.display_name || account.username) : '';
    // The picture the person chose at account.kuikar.com is the same face here, whether they came as a
    // buyer or as their own shop, because it is the same account; a shop or a stranger with no picture
    // keeps the letters, and a stranger with nothing to show wears the account's own mark — the one
    // drawing the Products tile wears, so the door to an account is one picture across the platform.
    const face = faceUrl
        ? `<img src="${esc(faceUrl)}" alt="">`
        : name ? esc(initials(name)) : productMark('Account', 'disc-glyph');
    const accountBtn = `<button class="avatar-btn" type="button" data-account-toggle
                aria-expanded="${document.documentElement.classList.contains(ACCOUNT_CLASS)}"
                aria-controls="market-account"
                aria-label="${who || 'Account'}${kept ? `, ${kept} saved` : ''}"${name ? ` title="${who}"` : ''}
                data-label="${who || 'Account'}">
                <span class="avatar-disc" aria-hidden="true">${face}${count}</span>
                <span class="avatar-caret" aria-hidden="true">${icon('chevron-down')}</span>
            </button>`;

    /* The bell takes the seat beside the search: it is the only control on the bar that can be full of
       something the person has not seen, so it wears a number rather than a word, and on a phone — where
       the group's words are gone — a figure on a glyph is what tells them to open it. It is not shown to a
       stranger: notices belong to a person, and an empty bell would be a door to nothing. */
    const bell = (vendor || account) ? noticeBell() : '';

    // The search is the thing a buyer comes to do, so it takes the first seat of the right group; the dots
    // lead out of the board and the disc into what you are. The departments and the filter sit beside the
    // name with a hairline between them, and the lights are inside the account drop.
    return `
        <header class="topbar">
            <div class="head-row">
                <a class="brand" href="/" aria-label="KuikAR Market">
                    <img class="mk-mark" src="/assets/platform-market-glyph.svg?v=181" width="30" height="30" alt=""><span>KuikAR</span>
                </a>
                ${headFind()}
                <nav class="head-nav" aria-label="Ways into the board">
                    ${searchBtn}
                    ${bell}
                    ${productsToggle()}
                    ${accountBtn}
                </nav>
                ${productsMenu('Market')}
                ${accountMenu(vendor, account)}
            </div>
        </header>`;
}

// Popular departments, counted from the newest listings by api.js and turned into the
// department names the drawer already knows. Cached for the visit, and silent if the read
// fails: a search row without suggestions is still a search row.
let hotPromise = null;

function paintHot() {
    const host = findHost?.querySelector('[data-hot]');
    if (!host) return;
    if (!hotPromise) {
        // The names come from the department list, so the count waits for it rather than
        // resolving to an empty row that would then be cached for the visit.
        hotPromise = Promise.all([categories().catch(() => []), getPopularCategories()])
            .then(([, ids]) => ids.map(id => categoriesCache.find(cat => cat.id === id)).filter(cat => cat?.slug))
            .catch(() => []);
    }
    hotPromise.then(rows => {
        if (!rows.length || !host.isConnected) return;
        host.innerHTML = `<span class="hot-label">${icon('flame', { class: 'mk-ico-sm' })}Popular</span>`
            + rows.map(cat => `<a class="hot-chip" href="/c/${esc(cat.slug)}">${esc(cat.name)}</a>`).join('');
    });
}

/* The door is the board's own ask, so it is dropped on a shop page: the card up there offers the shop, and
   a second button in the footer would say "the app" while handing over the manifest of whoever's page is
   open. The copyright keeps its row either way. */
function footer(withInstall = true) {
    return `
        <footer class="footer">
            <ul class="footer-trust">
                <li>${icon('shield-check', { class: 'mk-ico-sm' })}A person checks every seller's identity before they can post</li>
                <li>${icon('banknote', { class: 'mk-ico-sm' })}KuikAR does not take payment on your listing</li>
                <li>${icon('message-square', { class: 'mk-ico-sm' })}Chat with the shop, or use the number it publishes</li>
            </ul>
            <p class="footer-foot">
                <span>&copy; ${new Date().getFullYear()} KuikAR</span>
                ${withInstall ? installDoor('Get the app') : ''}
            </p>
            <nav class="footer-links">
                <a href="https://kuikar.com">About KuikAR</a>
                <a href="https://kuikar.com/terms">Terms</a>
                <a href="https://kuikar.com/privacy">Privacy</a>
                <a href="https://blog.kuikar.com">Blog</a>
                <a href="https://kuikar.com/contact">Contact</a>
                <a href="https://ads.kuikar.com">Advertising</a>
                <a href="https://kuikar.com/support">Support</a>
                <a href="https://pos.kuikar.com">Business owners: KuikAR Terminal</a>
            </nav>
        </footer>`;
}

function noticePage(title, body, actions = '') {
    return `
        <div class="wrap">
            <div class="card card-narrow">
                <h2>${esc(title)}</h2>
                <p class="muted">${body}</p>
                <div class="form-actions">${actions}</div>
            </div>
        </div>`;
}

// Everything but an approved shop stops at this card, and the card says how to
// come back — an account that opened the shop has nothing extra to remember,
// while a shop that applied with its own login signs back in with it. A pending
// shop may still fill in its page: the details route is let through below.
function statusGate(vendor, account) {
    if (vendor.status === 'approved') return null;
    const note = vendor.review_note ? `<p class="small muted">${esc(vendor.review_note)}</p>` : '';
    const address = vendor.shop_slug
        ? `<p class="small muted">Your page is already shop.kuikar.com/shop/${esc(vendor.shop_slug)} — it stays empty, and buyers cannot see it, until the shop opens.</p>`
        : '';

    if (vendor.status === 'pending') {
        const wayBack = account && account.user_id === vendor.user_id
            ? 'Your KuIKAR account opens this shop, so there is no second login to remember: sign in with it and the dashboard is here.'
            : 'Nothing is emailed to you: come back and sign in with the shop name and the login you applied with.';
        return `
            <div class="wrap">
                <div class="card card-narrow">
                    <h2>Your shop is with us, ${esc(vendor.shop_name)}</h2>
                    <p class="muted">A person is looking at this shop. Nothing can be posted until it opens.
                        ${wayBack}</p>
                    ${address}
                    ${note}
                    <div class="form-actions">
                        <a class="btn btn-primary" href="/dashboard/shop">${icon('store', { class: 'mk-ico-sm' })}Edit shop details</a>
                        <a class="btn btn-ghost" href="/">Back to the market</a>
                    </div>
                </div>
            </div>`;
    }

    // Whatever the reason, it is written by a person in the console, so it is
    // shown under every state — a rejection without it leaves the shop guessing.
    const bodies = {
        rejected: 'We could not approve this shop. If you think that is a mistake, write to support with your shop name.',
        suspended: 'This shop is on hold. Buyers can no longer see its listings. Contact support to ask what is needed to reopen it.'
    };
    return noticePage(`Welcome back, ${vendor.shop_name}`, (bodies[vendor.status] || bodies.rejected) + note,
        '<a class="btn btn-primary" href="/">Back to the market</a>');
}

function notFound() {
    return noticePage('Nothing at this address',
        'The page you asked for is not part of the market. Use the search box at the top to find a listing, or start from the front page.',
        '<a class="btn btn-primary" href="/">Front page</a>');
}

// One function writes every filter, because the bar, the sheet and the chips on a results page all
// change the same four keys. An area is the one preference as well as a query, so it is saved too:
// the two must never disagree about what "the board" means. The address is rewritten rather than
// remembered only in the page, so a filtered board stays a link worth sending.
function setParam(name, value) {
    if (name === 'state') setRegion(value);
    const url = new URL(window.location.href);
    const boardPages = url.pathname === '/' || url.pathname === '/search' || url.pathname.startsWith('/c/');
    url.searchParams.delete(name);
    if (value) url.searchParams.set(name, value);
    // An area is a filter, and a filter belongs on the list: from a listing page, a shop, or
    // the sign-in screen the choice takes the buyer to the results, exactly as tapping a
    // location on Jiji does. Clearing it from the plain board puts the board back.
    if (!boardPages || (value && url.pathname === '/')) url.pathname = '/search';
    if (!url.searchParams.toString() && url.pathname === '/search') url.pathname = '/';
    window.history.pushState({}, '', url);
    // The sheet stays open across choices — a buyer setting a price and an area is one visit,
    // not two — and the panels are repainted to match the address render() just rewrote.
    render(true);
}

// The word a buyer typed is not a filter, so it survives: this clears the four switches, and the
// search box still has its own way of being emptied.
const FILTER_KEYS = ['kind', 'state', 'max', 'sort'];

function clearFilters() {
    const url = new URL(window.location.href);
    for (const key of FILTER_KEYS) url.searchParams.delete(key);
    if (!url.searchParams.toString() && url.pathname === '/search') url.pathname = '/';
    setRegion('');
    window.history.pushState({}, '', url);
    render(true);
}

async function render(keepOverlays) {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const matched = ROUTES.map(entry => [entry[0].exec(path), entry[1]]).find(pair => pair[0]);
    // A panel left open over the page you have just left is covering the new one, so a real
    // navigation puts all four away before the bar is rebuilt. A filter chosen inside a panel is
    // not a navigation: that panel is asked to stay where the hand already is.
    if (!keepOverlays) closeAll();
    const categorySlug = /^\/c\/([a-z0-9-]+)$/.exec(path)?.[1] || '';

    let vendor = null;
    try {
        vendor = await currentVendor();
    } catch (error) {
        console.warn('Vendor session lookup failed:', error);
    }

    // The buyer's own account, which is a different row on the same session. Read before the bar is
    // built, because the kept-count on the round tab is the account's list when there is one.
    let account = null;
    try {
        account = await currentAccount();
        if (account) {
            await loadSaved();
            // The shops this person runs, for the account panel's doors.
            await loadBusinesses().catch(() => null);
        }
    } catch (error) {
        console.warn('Account session lookup failed:', error);
    }

    // The picture for the round door, which a shop's sign-in does not carry on its own row.
    let faceUrl = '';
    try {
        faceUrl = await currentFace();
    } catch (error) {
        console.warn('Account face lookup failed:', error);
    }

    // The round tab is a way to the shortlist, so the shortlist itself is the one page that does not
    // carry it — a button pointing at the page you are standing on reads as a bug.
    const isShortlist = path === '/shortlist';
    /* A shop page drops the footer's install ask because the plate up there already offers the shop. The
       owner's preview of that same plate (`/dashboard?as=visitor`) is the same page seen from the other
       side, so it drops the ask too rather than showing a button the real page has no room for. */
    const shopView = path.startsWith('/shop/')
        || (path === '/dashboard' && new URLSearchParams(window.location.search).get('as') === 'visitor');
    root.innerHTML = header(vendor, account, faceUrl) + '<div id="market-page"></div>'
        + (isShortlist ? '' : cartFab()) + footer(!shopView);
    // The band is put back over from the sentence already read, not asked for again: a route change
    // rebuilds the bar, and a notice that reappeared with its own request each time would arrive late.
    paintStrip(root);
    /* Every page starts as the board. A shop page takes the installed app's name and picture back from
       here when it has drawn its own card, so leaving a shop puts KuikAR Market on the Home Screen again
       rather than whatever shop was read last. */
    applyShopBrand(null);
    // Every page starts with the bar. A Promax shop page takes it back off after its own read, and a page
    // that is not a shop's has to leave nothing behind from the one before it.
    setShopPlain(false);
    wireInstallDoors(root);
    // A term in the address is shown by the field, which the buyer opens when they want it: a dialog
    // sprung over the results it belongs to would hide the very thing the link was sent for.
    measureHead();
    // Painted from the bar rather than from a view: the panels belong to every page,
    // including the ones that show no board and the ones that never reach a view.
    paintDrawer(categorySlug);
    paintSheet();
    paintFind();
    categories().then(cats => paintDrawer(categorySlug)).catch(() => {});
    paintHot();
    /* The bell's number arrives after the bar, because the bar has to exist to wear it. Re-read on every
       route: a shop owner who has been sitting on their orders list while a buyer messaged should see the
       figure move without a reload, and the read is one grouped count of their own rows. */
    if (vendor || account) refreshNoticeCount(true);
    const page = document.getElementById('market-page');

    if (!matched) {
        page.innerHTML = notFound();
        return;
    }

    const route = matched[0];
    const spec = matched[1](route);

    if (spec.signOutHere) {
        // One Supabase session serves both kinds of login in a browser, so leaving
        // is one call and the buyer's cached row goes with it.
        await signOutAccount();
        window.location.assign('/');
        return;
    }

    // Not a buyer gate and not a shop gate: notices are addressed to whoever is signed in, and a shop
    // opened with its own login is a person with rows waiting even though they hold no buyer account.
    if (spec.anySignIn && !vendor && !account) {
        const next = encodeURIComponent(path);
        page.innerHTML = noticePage('Your notices need a sign-in',
            'This page holds what KuikAR has written to you: a shop replying about an order, a bill to settle, a plan about to end. Whoever you signed in as, that is whose notices these are.',
            `<a class="btn btn-primary" href="/sign-in?next=${next}">Sign in</a>
             <a class="btn" href="/join?next=${next}">Create an account</a>`);
        return;
    }

    if (spec.accountOnly && !account) {
        const next = encodeURIComponent(path);
        page.innerHTML = noticePage('This is your account page',
            'It shows what a KuikAR account holds: the list you kept, and the contact detail that gets you back in if you forget your password. Creating one takes a minute and nobody reviews it.',
            `<a class="btn btn-primary" href="/join?next=${next}">Create an account</a>
             <a class="btn" href="/sign-in">Sign in</a>`);
        return;
    }

    if (spec.vendorOnly) {
        if (!vendor) {
            const next = encodeURIComponent(path);
            page.innerHTML = noticePage('Sign in to open your shop',
                'Your listings, orders and shop chat are behind a sign-in: the KuIKAR account that opened the shop, or the shop name and login you applied with. An account with no shop under it has nothing to open yet.',
                `<a class="btn btn-primary" href="/sign-in?next=${next}">Sign in</a>
                 <a class="btn" href="/start-selling">Start selling instead</a>`);
            return;
        }
        const gate = statusGate(vendor, account);
        // A pending shop can still fill in its page while it waits: the details
        // form writes to the shop's own row, which the vendor policy allows.
        const waitingDetails = path === '/dashboard/shop' && vendor.status === 'pending';
        if (gate && !waitingDetails) {
            page.innerHTML = gate;
            return;
        }
        // Posting is what waits for the identity check, not the shop: it opened
        // the moment it was written. The database refuses the insert too (027),
        // so this card is the explanation, not the lock.
        if (spec.needsIdentity && vendor.identity_status !== 'verified' && vendor.identity_status !== 'unknown') {
            page.innerHTML = noticePage('One check before your first listing',
                'Your shop is on the board and buyers can find it. Posting needs a quick identity check first — a name, an identity number and a selfie, so nobody sells behind a made-up name.',
                `<a class="btn btn-primary" href="/dashboard/verify">${icon('shield-check', { class: 'mk-ico-sm' })}Verify my identity</a>
                 <a class="btn" href="/dashboard">Back to the dashboard</a>`);
            return;
        }
    }

    const cats = await categories().catch(() => []);
    await spec.view(page, {
        vendor,
        account,
        categories: cats,
        id: spec.id,
        slug: spec.slug,
        categorySlug: spec.categorySlug,
        query: new URLSearchParams(window.location.search)
    });

    // Packed before the page is scrolled: an anchor's position is measured against the heights the
    // board will actually have, and a row of cards is about to change height.
    packBoard();
    // A page may add its own door to the same install prompt the footer carries. Wiring happens once
    // per button, so calling this again costs nothing on the ones already live.
    wireInstallDoors(root);

    // A link that named a part of the page goes there; any other navigation starts at the
    // top. scroll-margin-top in market.css keeps the sticky bar off whatever lands.
    const anchor = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null;
    if (anchor) anchor.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
}

// Same-origin links navigate in place; anything else (an external terms page, a
// sign-out that must reload the shell) keeps the browser's own behaviour.
document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="/"]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    if (link.getAttribute('target') === '_blank' || link.hasAttribute('data-reload')) return;
    event.preventDefault();
    const url = new URL(link.href, window.location.origin);
    if (url.search === window.location.search && url.pathname === window.location.pathname) {
        // A link that goes where you already are never re-renders, so the panel it was
        // tapped from has to be put away here or it would stay over the page — and an
        // in-page anchor on the same page has to be scrolled by hand, since nothing reruns.
        if (link.closest('#market-drawer') || link.closest('.sub-host')) setDrawer(false, true);
        if (link.closest('#market-account')) setAccount(false);
        if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView({ block: 'start' });
        return;
    }
    window.history.pushState({}, '', url);
    render();
});

// The search form is a GET form so it works with no script; upgraded here.
document.addEventListener('submit', event => {
    if (event.target.id !== 'market-search') return;
    event.preventDefault();
    const term = new FormData(event.target).get('q');
    const url = new URL('/search', window.location.origin);
    if (term) url.searchParams.set('q', term);
    // The saved area travels with the search: a buyer who narrowed the board to Enugu and
    // then types a word means both.
    const area = getRegion();
    if (area) url.searchParams.set('state', area);
    window.history.pushState({}, '', url);
    render();
});

/* A report is the one thing a buyer sends that is not meant for a shop, so it goes to KuikAR rather than
   to the seller's dashboard. What it is about comes from the button that opened the sheet; on the support
   page there is no button carrying a subject, so the free-text field is read as a listing link (anything
   holding /l/<id>) and otherwise as a shop handle — which is what a buyer has when someone sent them a
   screenshot. The backend resolves both, so a made-up shop name simply answers "no shop by that name". */
document.addEventListener('submit', async event => {
    const form = event.target;
    if (form.id !== 'market-report') return;
    event.preventDefault();

    const fields = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    const state = document.getElementById('report-state');
    const about = String(fields.get('about') || '').trim();
    let listingId = form.dataset.listing || '';
    let shop = form.dataset.shop || '';

    if (!listingId && !shop && about) {
        const link = /\/l\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(about);
        if (link) listingId = link[1];
        else shop = about.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    }
    if (!listingId && !shop) {
        state.textContent = 'Say which shop or listing you mean.';
        return;
    }
    if (!fields.get('reason')) {
        state.textContent = 'Pick what is wrong.';
        return;
    }

    button.disabled = true;
    state.textContent = 'Sending...';
    try {
        await sendReport({
            listing_id: listingId || null,
            shop,
            reason: fields.get('reason'),
            note: fields.get('note'),
            name: fields.get('name'),
            contact: fields.get('contact'),
            company_website: fields.get('company_website')
        });
        form.innerHTML = `<div class="notice notice-trust">${icon('check', { class: 'mk-ico-sm' })}Received. A person reads every report before anything is decided about the shop.</div>`;
    } catch (error) {
        state.textContent = '';
        button.disabled = false;
        form.insertAdjacentHTML('afterbegin', errorBox(error.message || 'Your report was not sent. Try again.'));
    }
});

// The switches, kept at document level because render() replaces the bar on every
// route and two of the three panels are not in the bar at all. Each retouches what is
// already there instead of calling render(), which would re-fetch the vendor session and
// jump the page to the top.
document.addEventListener('click', event => {
    const opened = document.documentElement.classList;

    // The cross is the one control that removes the row it lives in, so it is answered here rather than
    // by a view that may not exist: on a phone the band is a fixed band, and the page has to be told the
    // top edge moved back up.
    if (event.target.closest('[data-promo-close]')) {
        if (hideStrip(root)) measureHead();
        return;
    }
    if (event.target.closest('[data-drawer-toggle]')) {
        const open = !opened.contains(DRAWER_CLASS);
        closeOthers(DRAWER_CLASS);
        setDrawer(open);
        return;
    }
    if (event.target.closest('[data-drawer-close]')) {
        setDrawer(false, true);
        return;
    }
    // Every department's list opens from this switch and stays open — on a thumb and on a mouse
    // alike. The row itself cannot simply navigate: the buyer wants to see what is inside it first,
    // and the panel would have to survive the trip across the gap between the two.
    const subToggle = event.target.closest('[data-sub-toggle]');
    if (subToggle) {
        const item = subToggle.closest('.drawer-item');
        // The first press claims the list for that row even when a hover had already put it up — the
        // switch is being asked to keep it, not to answer a panel nobody pressed for. The second
        // press on the same row is the way back out.
        if (subPinned && subSlug === item.dataset.slug) hideSub();
        else showSub(item, true);
        return;
    }
    if (event.target.closest('[data-products-toggle]')) {
        const open = !opened.contains(PRODUCTS_CLASS);
        closeOthers(PRODUCTS_CLASS);
        setProducts(open, !open);
        return;
    }
    if (event.target.closest('[data-products-close]')) {
        setProducts(false, true);
        return;
    }
    if (event.target.closest('[data-account-toggle]')) {
        const open = !opened.contains(ACCOUNT_CLASS);
        closeOthers(ACCOUNT_CLASS);
        setAccount(open);
        return;
    }
    if (event.target.closest('[data-search-toggle]')) {
        const open = !opened.contains(SEARCH_CLASS);
        closeOthers(SEARCH_CLASS);
        // Opening hands the caret to the field; closing takes it back to the switch, because the
        // field it was in has just been put away.
        setSearch(open, !open);
        return;
    }
    if (event.target.closest('[data-search-close]')) {
        setSearch(false, true);
        return;
    }
    if (event.target.closest('[data-region-toggle]')) {
        const open = !opened.contains(SHEET_CLASS);
        // Including the account menu, which is where most people find this button: a sheet
        // behind an open panel reads as one long list nobody asked for.
        closeOthers(SHEET_CLASS);
        setSheet(open);
        return;
    }
    if (event.target.closest('[data-region-close]')) {
        setSheet(false, true);
        return;
    }
    // The report sheet opens from a button on the page rather than from the bar, and it carries its own
    // subject: whatever the buyer was looking at when they decided it was wrong. Pressing the same button
    // again is the way back out, so the switch behaves like the other four.
    const reporter = event.target.closest('[data-report]');
    if (reporter) {
        if (opened.contains(REPORT_CLASS)) setReport(false, true);
        else openReport({
            listingId: reporter.dataset.listing || '',
            listingTitle: reporter.dataset.title || '',
            shopSlug: reporter.dataset.shop || '',
            shopName: reporter.dataset.shopName || ''
        });
        return;
    }
    if (event.target.closest('[data-report-close]')) {
        setReport(false, true);
        return;
    }
    // Every filter row carries the key it changes and the value it sets, so the bar's sheet and the
    // chips on a results page go through one branch. An empty value means "stop filtering".
    const paramRow = event.target.closest('[data-param]');
    if (paramRow) {
        setParam(paramRow.dataset.param, paramRow.dataset.value || '');
        return;
    }
    if (event.target.closest('[data-clear-filters]')) {
        clearFilters();
        return;
    }
    // The sheet holds four choices and applies each one as it is made, so it has no way-out button:
    // the scrim, the cross and Escape all put it away, and the board is already repainted underneath.
    /* Keeping a listing is the one action on the board that changes nothing but this device, so it is
       answered where it was pressed: the disc changes, the round tab's count changes, and only the
       shortlist page — which is nothing but that list — is worth rebuilding. */
    const keep = event.target.closest('[data-save]');
    if (keep) {
        const on = toggleSaved(keep.dataset.save, keep.dataset.title || '');
        if (keep.classList.contains('save-btn')) {
            keep.setAttribute('aria-pressed', String(on));
            keep.setAttribute('title', on ? 'On your shortlist' : 'Keep on your shortlist');
            keep.setAttribute('aria-label',
                `${on ? 'Take off your shortlist: ' : 'Keep on your shortlist: '}${keep.dataset.title || 'this listing'}`);
        } else if (keep.classList.contains('keep-row')) {
            // The worded version says what it did, so the word has to change with it.
            keep.className = `btn btn-sm keep-row${on ? ' btn-primary' : ''}`;
            keep.setAttribute('aria-pressed', String(on));
            keep.innerHTML = `${icon('bookmark', { class: 'mk-ico-sm' })}${on ? 'On your shortlist' : 'Keep on your shortlist'}`;
        }
        const tab = root.querySelector('.cart-fab');
        if (tab) tab.outerHTML = cartFab();
        // The avatar's bubble is the same number on the other door, so it is written here rather than by
        // rebuilding the bar around a click that changes nothing else on the page.
        const mark = root.querySelector('.avatar-btn');
        if (mark) {
            const left = shortlistCount();
            const bubble = mark.querySelector('.avatar-count');
            if (bubble) {
                bubble.textContent = left > 99 ? '99+' : left;
                bubble.hidden = left === 0;
            }
            mark.setAttribute('aria-label', `${mark.dataset.label || 'Account'}${left ? `, ${left} saved` : ''}`);
        }
        if (window.location.pathname === '/shortlist') render();
        return;
    }
    if (event.target.closest('[data-clear-shortlist]')) {
        clearShortlist();
        render();
        return;
    }
    // The board itself offers the way out of a saved area, so a buyer who narrowed the front
    // page to one state and found it empty is never looking at a dead end.
    if (event.target.closest('[data-region-clear]')) {
        setParam('state', '');
        return;
    }
    const moneyRow = event.target.closest('[data-region-currency]');
    if (moneyRow) {
        setCurrency(moneyRow.dataset.regionCurrency);
        if (getCurrency() === 'NGN') {
            render(true);
            return;
        }
        // The money is chosen before the number exists, so the wait is spent fetching it and
        // a failure puts the board back to naira rather than leaving a price unconverted.
        loadRates().then(ok => {
            if (!ok) setCurrency('NGN');
            render(true);
        });
        return;
    }
    // Outside a panel is the request to put it away.
    if (opened.contains(PRODUCTS_CLASS)
        && !event.target.closest('#market-products') && !event.target.closest('[data-products-toggle]')) {
        setProducts(false);
    }
    if (opened.contains(ACCOUNT_CLASS)
        && !event.target.closest('#market-account') && !event.target.closest('[data-account-toggle]')) {
        setAccount(false);
    }
    // A shop door in the account panel: the backend hands over the business's
    // own session, so the buyer login stays a buyer login until this is asked.
    const shopDoor = event.target.closest('[data-open-shop]');
    if (shopDoor) {
        shopDoor.disabled = true;
        openOwnedShop(shopDoor.dataset.openShop).catch(error => {
            shopDoor.disabled = false;
            const label = shopDoor.querySelector('span');
            if (label) label.textContent = 'Could not open — try again';
            console.warn('Open shop:', error);
        });
        return;
    }
    // The lights moved into this panel. Choosing one repaints the board behind the panel and marks the
    // choice taken, without closing the panel or rebuilding the page: the row you just used stays put,
    // and the meta colour and the tab's favicon still follow the theme because setTheme owns them.
    const chosen = event.target.closest('[data-theme-set]');
    if (!chosen) return;
    setTheme(chosen.dataset.themeSet, true);
    for (const opt of document.querySelectorAll('[data-theme-set]')) {
        opt.setAttribute('aria-pressed', String(opt === chosen));
    }
});

// A price limit is typed, not tapped, so it commits when the field is left rather than on every
// keystroke — the board would otherwise reload itself against each digit.
document.addEventListener('change', event => {
    const box = event.target.closest('[data-region-max]');
    if (!box) return;
    const value = box.value.trim();
    setParam('max', value && Number(value) >= 0 ? value : '');
});

// The state list is thirty-seven names, so the box above it filters what is already in the
// panel instead of asking anything of the server. "All Nigeria" is never filtered away: a
// reader who types the wrong spelling still needs the row that puts the whole board back.
document.addEventListener('input', event => {
    const box = event.target.closest('[data-state-filter]');
    if (!box) return;
    const needle = box.value.trim().toLowerCase();
    for (const row of document.querySelectorAll('#market-region [data-param="state"]')) {
        if (!row.dataset.value) continue;
        row.hidden = !!needle && !row.dataset.value.toLowerCase().includes(needle);
    }
});

window.addEventListener('popstate', render);

// "/" opens the panel and drops the caret into it, the way every other board the buyer already
// behaves. Typing in a field must not steal the key, so the target is checked. Escape answers the
// smallest thing open: a report sheet, then a department's sub-list, then the search panel, then the
// account menu, then the product launcher, then the sheet, then the category list — each handing focus back to the switch that
// opened it.
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        if (document.documentElement.classList.contains(REPORT_CLASS)) {
            setReport(false, true);
            return;
        }
        if (subHost?.classList.contains('is-open')) {
            const back = document.querySelector('#market-drawer .sub-toggle[aria-expanded="true"]');
            hideSub();
            back?.focus();
            return;
        }
        if (document.documentElement.classList.contains(SEARCH_CLASS)) {
            setSearch(false, true);
            return;
        }
        if (document.documentElement.classList.contains(ACCOUNT_CLASS)) {
            setAccount(false, true);
            return;
        }
        if (document.documentElement.classList.contains(PRODUCTS_CLASS)) {
            setProducts(false, true);
            return;
        }
        if (document.documentElement.classList.contains(SHEET_CLASS)) {
            setSheet(false, true);
            return;
        }
        if (document.documentElement.classList.contains(DRAWER_CLASS)) {
            setDrawer(false, true);
            return;
        }
    }
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    event.preventDefault();
    closeAll();
    setSearch(true);
    const box = findHost?.querySelector('.search-input');
    box?.focus();
    box?.select();
});

function closeAll() {
    closeOthers(null);
}

// One account follows the person: the lights, the money, the area and the
// language come from the account where it has a choice. Read before the first
// paint, so a device that has never been here does not flicker from the
// default into the person's own look.
const accountPrefs = await syncAccountPrefs().catch(() => null);
if (accountPrefs?.theme === 'dark' || accountPrefs?.theme === 'light') {
    adoptTheme(accountPrefs.theme);
}

// A returning reader who left the board reading dollars should not have to ask twice, so the
// rate is fetched as soon as the page exists — and a page that never set a second money never
// makes the request.
if (getCurrency() !== 'NGN') loadRates().then(ok => { if (ok) render(); });

// A sign-in handed over from account.kuikar.com: the account page signs the
// buyer's own KuIKAR account in here without a second password. The token sits
// in the address fragment, so no server ever sees it; it is spent once, then
// taken out of the address. An expired one lands on the sign-in page rather
// than a board that looks signed out for no stated reason.
const sso = /(?:^#|[#&])sso=([A-Za-z0-9._-]+)/.exec(window.location.hash);
if (sso) {
    history.replaceState({}, '', window.location.pathname + window.location.search);
    try {
        const { error } = await supabase.auth.verifyOtp({ token_hash: sso[1], type: 'magiclink' });
        if (error) throw error;
        // This sign-in happened before the watcher below existed, so the
        // shared cookie is set here rather than left to the SIGNED_IN event.
        await rememberSession();
    } catch {
        window.location.assign('/sign-in');
    }
}

// One personal account follows the person here from any other KuIKAR product;
// a sign-in ended elsewhere is dropped. Settled before the board is drawn.
watchSession();
const landed = await sessionReady();
if (landed) {
    const fresh = await syncAccountPrefs().catch(() => null);
    if (fresh?.theme === 'dark' || fresh?.theme === 'light') adoptTheme(fresh.theme);
}

// The board is packed, not stretched: watching starts before the first page so the grid the
// route is about to paint is already being measured when it appears.
watchBoard();
render();

// The announcement is read once per load and lands above the bar when it answers. A platform with
// nothing to say answers with an empty line, so the page keeps its shape and no band is drawn.
askForStrip().then(() => { if (paintStrip(root)) measureHead(); });
