// main.js
// The marketplace is a small SPA of its own. The Worker answers every path on
// shop.kuikar.com with market/home.html, so this file reads the path and builds the
// page. Plain links are used everywhere and upgraded to in-page navigation,
// which means a cold visit to /l/<id> from Google or a shared message works
// even if the script fails.

import { currentVendor, signOut } from './session.js?v=34';
import { getCategories, getPopularCategories } from './api.js?v=34';
import { esc } from './format.js?v=34';
import { icon } from './icons.js?v=34';
import { getCurrency, getRegion, loadRates, setCurrency, setRegion } from './prefs.js?v=34';
import { renderHome } from './views/home.js?v=34';
import { renderResults } from './views/results.js?v=34';
import { renderListing } from './views/listing.js?v=34';
import { renderShop } from './views/shop.js?v=34';
import { renderApply } from './views/apply.js?v=34';
import { renderSignIn } from './views/sign-in.js?v=34';
import { renderDashboard } from './views/dashboard.js?v=34';
import { renderEnquiries } from './views/enquiries.js?v=34';
import { renderShopDetails } from './views/shop-details.js?v=34';
import { renderListingForm } from './views/listing-form.js?v=34';
import { renderSupport } from './views/support.js?v=34';
import { drawer, accountMenu, regionSheet, supportFab } from './views/parts.js?v=34';

const ROUTES = [
    [/^\/$/, () => ({ view: renderHome })],
    [/^\/search$/, () => ({ view: renderResults })],
    [/^\/support$/, () => ({ view: renderSupport })],
    [/^\/c\/([a-z0-9-]+)$/, m => ({ view: renderResults, categorySlug: m[1] })],
    [/^\/l\/([0-9a-f-]{36})$/, m => ({ view: renderListing, id: m[1] })],
    [/^\/shop\/([a-z0-9-]+)$/, m => ({ view: renderShop, slug: m[1] })],
    [/^\/start-selling$/, () => ({ view: renderApply })],
    [/^\/sign-in$/, () => ({ view: renderSignIn })],
    [/^\/sign-out$/, () => ({ signOutHere: true })],
    [/^\/dashboard$/, () => ({ view: renderDashboard, vendorOnly: true })],
    [/^\/dashboard\/enquiries$/, () => ({ view: renderEnquiries, vendorOnly: true })],
    [/^\/dashboard\/shop$/, () => ({ view: renderShopDetails, vendorOnly: true })],
    [/^\/dashboard\/new$/, () => ({ view: renderListingForm, vendorOnly: true })],
    [/^\/dashboard\/edit\/([0-9a-f-]{36})$/, m => ({ view: renderListingForm, id: m[1], vendorOnly: true })]
];

const root = document.getElementById('market-root');

// Which overlay is open is kept on <html> rather than on the bar, because render() throws
// the bar away on every route and a panel that is open belongs to the page underneath it,
// not to the row that opened it. The category panel and the region sheet are painted outside
// #market-root for the same reason: they are repainted, not rebuilt.
const DRAWER_CLASS = 'show-drawer';
const ACCOUNT_CLASS = 'show-account';
const SHEET_CLASS = 'show-region';

/* The brand mark, drawn here instead of loaded as a picture so it can take the two
   colours the theme sets: by day a near-black tile punched out of the white glass with
   white chevrons, at night the same tile turned over to warm white with dark chevrons.
   market/img/mark-*.svg is the same geometry for the browser tab. */
const mark = () => `
    <svg class="mk-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <rect class="mark-tile" x="4" y="4" width="56" height="56" rx="15" stroke-width="3"></rect>
        <path class="mark-arrow" d="M19 21 L29 32 L19 43"></path>
        <path class="mark-arrow" d="M35 21 L45 32 L35 43"></path>
    </svg>`;

// home.html already chose light or dark before the stylesheet loaded, so the
// board never flashes white at a night reader. This keeps the address-bar tint
// and the button in step with that choice, and only the click remembers it.
function setTheme(theme, remember) {
    document.documentElement.dataset.theme = theme;
    const tint = document.querySelector('meta[name="theme-color"]');
    if (tint) {
        // The phone's own chrome takes the bar's colour — the opaque version of it, since a
        // translucent colour means nothing to an address bar. Read from the token rather
        // than repeated here, so the two can never disagree about which colour is meant.
        tint.setAttribute('content',
            getComputedStyle(document.documentElement).getPropertyValue('--head-tint').trim()
            || (theme === 'dark' ? '#0e1110' : '#ffffff'));
    }
    // The tab icon is the same mark as the one in the bar, so it follows the board
    // rather than the operating system — a night reader never gets a white tile.
    for (const iconLink of document.querySelectorAll('link[rel="icon"][data-dark]')) {
        iconLink.setAttribute('href', theme === 'dark' ? iconLink.dataset.dark : iconLink.dataset.light);
    }
    if (!remember) return;
    try {
        localStorage.setItem('market-theme', theme);
    } catch {
        /* private mode: the choice lasts for the visit, which is honest */
    }
}

setTheme(document.documentElement.dataset.theme || 'light', false);

// The bar is two rows tall — the controls, then the field — and anything pinned beneath it
// has to clear its height, so the number is measured rather than guessed.
let headWatch = null;

function measureHead() {
    const bar = root.querySelector('.topbar');
    if (!bar) return;
    const write = () => document.documentElement.style
        .setProperty('--head-h', `${Math.round(bar.offsetHeight)}px`);
    write();
    if (headWatch) headWatch.disconnect();
    headWatch = new ResizeObserver(write);
    headWatch.observe(bar);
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

const setDrawer = (open, restoreFocus = false) =>
    setOpen(DRAWER_CLASS, open, '[data-drawer-toggle]', '#market-drawer .drawer-close', restoreFocus);
const setAccount = (open, restoreFocus = false) =>
    setOpen(ACCOUNT_CLASS, open, '[data-account-toggle]', null, restoreFocus);
const setSheet = (open, restoreFocus = false) =>
    setOpen(SHEET_CLASS, open, '[data-region-toggle]', '#market-region .sheet-close', restoreFocus);

// A phone bar carries glyphs, so every word here is inside a .btn-label and the media
// queries in market.css decide when the row has no room left for one.
// The glyph is the mode you are in, so the button never has to be read to be
// understood: a sun means the board is currently dark.
const themeGlyph = theme => (theme === 'dark' ? 'sun' : 'moon');
const themeLabel = theme => (theme === 'dark' ? 'Switch to day mode' : 'Switch to night mode');

function header(vendor) {
    const current = document.documentElement.dataset.theme || 'light';
    // The term stays in the box, so a search result page still shows what was
    // searched for rather than an empty field over filtered results.
    const params = new URLSearchParams(window.location.search);
    const term = params.get('q') || '';
    // A filter on the page you are looking at wins over the saved one: a shared
    // "things in Lagos" link should show Lagos in the bar, not the area on this device.
    const area = params.get('state') || getRegion() || 'All Nigeria';
    const sellHref = vendor ? '/dashboard/new' : '/start-selling';

    const drawerBtn = `<button class="icon-btn drawer-btn" type="button" data-drawer-toggle
                aria-expanded="${document.documentElement.classList.contains(DRAWER_CLASS)}"
                aria-controls="market-drawer"
                aria-label="Categories">${icon('drawer')}<span class="btn-label">Categories</span></button>`;

    // Jiji keeps a location switch on the bar and the board answers to it; here it is the
    // same control as the region sheet, so one button carries both jobs.
    const regionBtn = `<button class="icon-btn region-btn" type="button" data-region-toggle
                aria-expanded="${document.documentElement.classList.contains(SHEET_CLASS)}"
                aria-controls="market-region"
                aria-label="Region and language, currently ${esc(area)}">${icon('globe')}<span class="btn-label">${esc(area)}</span>${icon('chevron-down', { class: 'mk-ico-sm caret' })}</button>`;

    const accountBtn = `<button class="icon-btn account-btn" type="button" data-account-toggle
                aria-expanded="${document.documentElement.classList.contains(ACCOUNT_CLASS)}"
                aria-controls="market-account"
                aria-label="${vendor ? `Your account: ${esc(vendor.shop_name)}` : 'Account and help'}"
                ${vendor ? `title="${esc(vendor.shop_name)}"` : ''}>${icon('user')}<span class="btn-label">${esc(vendor ? vendor.shop_name : 'Account')}</span>${icon('chevron-down', { class: 'mk-ico-sm caret' })}</button>`;

    return `
        <header class="topbar">
            <div class="head-row">
                <a class="brand" href="/" aria-label="Kuikar">
                    ${mark()}<span>Kuikar</span>
                </a>
                ${drawerBtn}
                <div class="head-actions">
                    ${regionBtn}
                    <button class="icon-btn" type="button" data-theme-toggle
                        aria-label="${themeLabel(current)}">${icon(themeGlyph(current))}</button>
                    <a class="btn btn-sm btn-primary" href="${sellHref}"
                        title="${vendor ? 'Post a new listing' : 'Open a shop and start selling'}">
                        ${icon('plus', { class: 'mk-ico-sm' })}<span class="btn-label">${vendor ? 'Post a listing' : 'Sell'}</span></a>
                    ${accountBtn}
                    ${accountMenu(vendor)}
                </div>
            </div>
            <div class="head-find">
                <form class="search-form" id="market-search" action="/search" method="get">
                    <span class="search-lead">${icon('search')}</span>
                    <input class="search-input" type="search" name="q" value="${esc(term)}"
                        placeholder="What are you looking for?" aria-label="Search the marketplace" autocomplete="off">
                    <button class="search-go" type="submit">${icon('search', { class: 'mk-ico-sm' })}<span>Search</span></button>
                </form>
                <div class="find-hot" data-hot></div>
            </div>
        </header>`;
}

// Popular departments, counted from the newest listings by api.js and turned into the
// department names the drawer already knows. Cached for the visit, and silent if the read
// fails: a search row without suggestions is still a search row.
let hotPromise = null;

function paintHot() {
    const host = root.querySelector('[data-hot]');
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

function footer() {
    return `
        <footer class="footer">
            <ul class="footer-trust">
                <li>${icon('shield-check', { class: 'mk-ico-sm' })}Every shop is checked by Kuikar before it opens</li>
                <li>${icon('banknote', { class: 'mk-ico-sm' })}Kuikar does not take payment on your listing</li>
                <li>${icon('message-square', { class: 'mk-ico-sm' })}Enquiries go straight to the shop</li>
            </ul>
            <span>&copy; ${new Date().getFullYear()} Kuikar</span>
            <nav class="footer-links">
                <a href="https://kuikar.com">About Kuikar</a>
                <a href="https://pos.kuikar.com/terms">Terms</a>
                <a href="https://pos.kuikar.com/privacy">Privacy</a>
                <a href="/support">Support</a>
                <a href="https://pos.kuikar.com">Business owners: KuikAR POS</a>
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

function statusGate(vendor) {
    if (vendor.status === 'approved') return null;
    // Whatever the reason, it is written by a person in the console, so it is
    // shown under every state — a rejection without it leaves the shop guessing.
    const note = vendor.review_note ? `<p class="small muted">${esc(vendor.review_note)}</p>` : '';
    const bodies = {
        pending: 'We are checking your application. Approved shops can post listings. Nothing is emailed to you: come back with these same details to see whether the shop has opened.',
        rejected: 'We could not approve this shop. If you think that is a mistake, write to support with your shop name.',
        suspended: 'This shop is on hold. Buyers can no longer see its listings. Contact support to ask what is needed to reopen it.'
    };
    return noticePage(`Welcome back, ${vendor.shop_name}`, (bodies[vendor.status] || bodies.pending) + note,
        '<a class="btn btn-primary" href="/">Back to the marketplace</a>');
}

function notFound() {
    return noticePage('Nothing at this address',
        'The page you asked for is not part of the marketplace. Use the search box at the top to find a listing, or start from the front page.',
        '<a class="btn btn-primary" href="/">Front page</a>');
}

// Both the saved area and the address have to agree, so choosing one is a single function:
// write the preference, rewrite the query, and let the router repaint.
function applyRegion(state) {
    setRegion(state);
    const url = new URL(window.location.href);
    const boardPages = url.pathname === '/' || url.pathname === '/search' || url.pathname.startsWith('/c/');
    url.searchParams.delete('state');
    if (state) url.searchParams.set('state', state);
    // An area is a filter, and a filter belongs on the list: from a listing page, a shop, or
    // the sign-in screen the choice takes the buyer to the results, exactly as tapping a
    // location on Jiji does. Clearing it from the plain board puts the board back.
    if (!boardPages || (state && url.pathname === '/')) url.pathname = '/search';
    if (!state && url.pathname === '/search' && !url.search) url.pathname = '/';
    window.history.pushState({}, '', url);
    render();
}

async function render() {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const matched = ROUTES.map(entry => [entry[0].exec(path), entry[1]]).find(pair => pair[0]);
    // A panel left open over the page you have just left is covering the new one, so
    // every navigation puts all three away before the bar is rebuilt.
    setDrawer(false);
    setAccount(false);
    setSheet(false);
    const categorySlug = /^\/c\/([a-z0-9-]+)$/.exec(path)?.[1] || '';

    let vendor = null;
    try {
        vendor = await currentVendor();
    } catch (error) {
        console.warn('Vendor session lookup failed:', error);
    }

    // The floating tab would only compete with the page it covers on the page that answers
    // it, so Support is the one route that does not get it.
    const isSupport = /^\/support$/.test(path);
    root.innerHTML = header(vendor) + '<div id="market-page"></div>'
        + (isSupport ? '' : supportFab()) + footer();
    measureHead();
    // Painted from the bar rather than from a view: the panels belong to every page,
    // including the ones that show no board and the ones that never reach a view.
    paintDrawer(categorySlug);
    paintSheet();
    categories().then(cats => paintDrawer(categorySlug)).catch(() => {});
    paintHot();
    const page = document.getElementById('market-page');

    if (!matched) {
        page.innerHTML = notFound();
        return;
    }

    const route = matched[0];
    const spec = matched[1](route);

    if (spec.signOutHere) {
        await signOut();
        window.location.assign('/');
        return;
    }

    if (spec.vendorOnly) {
        if (!vendor) {
            const next = encodeURIComponent(path);
            page.innerHTML = noticePage('Sign in to open your shop',
                'Your listings and buyer enquiries are behind a shop sign-in: the shop name you applied with, your username and your password.',
                `<a class="btn btn-primary" href="/sign-in?next=${next}">Sign in</a>
                 <a class="btn" href="/start-selling">Start selling instead</a>`);
            return;
        }
        const gate = statusGate(vendor);
        if (gate) {
            page.innerHTML = gate;
            return;
        }
    }

    const cats = await categories().catch(() => []);
    await spec.view(page, {
        vendor,
        categories: cats,
        id: spec.id,
        slug: spec.slug,
        categorySlug: spec.categorySlug,
        query: new URLSearchParams(window.location.search)
    });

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
        if (link.closest('#market-drawer')) setDrawer(false, true);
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

// The switches, kept at document level because render() replaces the bar on every
// route and two of the three panels are not in the bar at all. Each retouches what is
// already there instead of calling render(), which would re-fetch the vendor session and
// jump the page to the top.
document.addEventListener('click', event => {
    const opened = document.documentElement.classList;
    // One overlay at a time: a panel over the field the buyer is typing into, or a settings
    // sheet behind an account menu, is one layer too many to read.
    const closeOthers = except => {
        if (except !== DRAWER_CLASS) setDrawer(false);
        if (except !== ACCOUNT_CLASS) setAccount(false);
        if (except !== SHEET_CLASS) setSheet(false);
    };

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
    if (event.target.closest('[data-account-toggle]')) {
        const open = !opened.contains(ACCOUNT_CLASS);
        closeOthers(ACCOUNT_CLASS);
        setAccount(open);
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
    const stateRow = event.target.closest('[data-region-state]');
    if (stateRow) {
        applyRegion(stateRow.dataset.regionState);
        setSheet(false);
        return;
    }
    // The board itself offers the way out of a saved area, so a buyer who narrowed the front
    // page to one state and found it empty is never looking at a dead end.
    if (event.target.closest('[data-region-clear]')) {
        applyRegion('');
        return;
    }
    const moneyRow = event.target.closest('[data-region-currency]');
    if (moneyRow) {
        setCurrency(moneyRow.dataset.regionCurrency);
        if (getCurrency() === 'NGN') {
            render();
            return;
        }
        // The money is chosen before the number exists, so the wait is spent fetching it and
        // a failure puts the board back to naira rather than leaving a price unconverted.
        loadRates().then(ok => {
            if (!ok) setCurrency('NGN');
            render();
        });
        return;
    }
    // Outside any of the three is the request to put them away.
    if (opened.contains(ACCOUNT_CLASS)
        && !event.target.closest('#market-account') && !event.target.closest('[data-account-toggle]')) {
        setAccount(false);
    }
    const theme = event.target.closest('[data-theme-toggle]');
    if (!theme) return;
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next, true);
    theme.innerHTML = icon(themeGlyph(next));
    theme.setAttribute('aria-label', themeLabel(next));
});

// The state list is thirty-seven names, so the box above it filters what is already in the
// panel instead of asking anything of the server. "All Nigeria" is never filtered away: a
// reader who types the wrong spelling still needs the row that puts the whole board back.
document.addEventListener('input', event => {
    const box = event.target.closest('[data-state-filter]');
    if (!box) return;
    const needle = box.value.trim().toLowerCase();
    for (const row of document.querySelectorAll('#market-region [data-region-state]')) {
        if (!row.dataset.regionState) continue;
        row.hidden = !!needle && !row.dataset.regionState.toLowerCase().includes(needle);
    }
});

window.addEventListener('popstate', render);

// "/" drops the caret into the field, the way every other board the buyer already uses
// behaves, and the field is on the page whether or not it has been asked for. Typing in a
// field must not steal the key, so the target is checked. Escape answers the smallest thing
// open: the caret steps out of the box, then the account menu, then the sheet, then the
// category panel.
document.addEventListener('keydown', event => {
    const box = root.querySelector('.search-input');
    if (event.key === 'Escape') {
        if (document.activeElement === box) {
            box.blur();
            return;
        }
        if (document.documentElement.classList.contains(ACCOUNT_CLASS)) {
            setAccount(false, true);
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
    box?.focus();
    box?.select();
});

function closeAll() {
    setDrawer(false);
    setAccount(false);
    setSheet(false);
}

// A returning reader who left the board reading dollars should not have to ask twice, so the
// rate is fetched as soon as the page exists — and a page that never set a second money never
// makes the request.
if (getCurrency() !== 'NGN') loadRates().then(ok => { if (ok) render(); });

render();
