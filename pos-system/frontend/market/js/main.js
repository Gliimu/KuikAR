// main.js
// The marketplace is a small SPA of its own. The Worker answers every path on
// shop.kuikar.com with market/home.html, so this file reads the path and builds
// the page. Plain links are used everywhere and upgraded to in-page navigation,
// which means a cold visit to /l/<id> from Google or a shared message works
// even if the script fails.

import { currentVendor, signOut } from './session.js?v=32';
import { getCategories } from './api.js?v=32';
import { esc } from './format.js?v=32';
import { icon } from './icons.js?v=32';
import { renderHome } from './views/home.js?v=32';
import { renderResults } from './views/results.js?v=32';
import { renderListing } from './views/listing.js?v=32';
import { renderShop } from './views/shop.js?v=32';
import { renderApply } from './views/apply.js?v=32';
import { renderSignIn } from './views/sign-in.js?v=32';
import { renderDashboard } from './views/dashboard.js?v=32';
import { renderEnquiries } from './views/enquiries.js?v=32';
import { renderShopDetails } from './views/shop-details.js?v=32';
import { renderListingForm } from './views/listing-form.js?v=32';
import { drawer } from './views/parts.js?v=32';

const ROUTES = [
    [/^\/$/, () => ({ view: renderHome })],
    [/^\/search$/, () => ({ view: renderResults })],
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

// Whether the category panel is slid out over the left edge of the screen. The state
// lives on <html> rather than on the bar because render() throws the bar away on every
// route; the panel itself sits outside #market-root and is repainted, not rebuilt.
const DRAWER_CLASS = 'show-drawer';

// Whether the search field is slid over the bar. Same reason for the same place: the bar
// is rebuilt on every route, and a field a buyer is typing into must survive the repaint
// that the "/" key, a click, or a route change can trigger around it.
const SEARCH_CLASS = 'show-search';

/* The brand mark, drawn here instead of loaded as a picture so it can take the two
   colours the theme sets: by day a white tile with a black line and black arrows, at
   night the same tile turned over to black with a white line. market/img/mark-*.svg is
   the same geometry for the browser tab. */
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
        // The phone's own chrome takes the bar's green — the opaque version of it, since a
        // translucent colour means nothing to an address bar. Read from the token rather
        // than repeated here, so the two can never disagree about which green is meant.
        tint.setAttribute('content',
            getComputedStyle(document.documentElement).getPropertyValue('--head-tint').trim()
            || (theme === 'dark' ? '#0b3b34' : '#0e5d52'));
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

// The bar grows to a second row once the search field needs its own line, and anything
// pinned beneath it has to clear its height, so the number is measured rather than
// guessed.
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

function paintDrawer(cats, activeSlug) {
    // Repainting throws away focus, so a panel that is already open and already has its
    // list is left alone — the buyer is reading it, not waiting for it.
    if (drawerHost && drawerHost.querySelector('.drawer-link')
        && document.documentElement.classList.contains(DRAWER_CLASS)) return;
    if (!drawerHost) {
        drawerHost = document.createElement('div');
        drawerHost.className = 'drawer-host';
        document.body.appendChild(drawerHost);
    }
    drawerHost.innerHTML = drawer(cats, activeSlug);
}

let drawerReturn = null;

// Opening hands focus to the panel and stops the page behind it from moving; closing
// hands focus back to whatever opened it, which is where a keyboard user expects to
// find themselves again. Navigation closes it without moving focus anywhere.
function setDrawer(open, restoreFocus = false) {
    document.documentElement.classList.toggle(DRAWER_CLASS, open);
    const btn = root.querySelector('[data-drawer-toggle]');
    if (btn) btn.setAttribute('aria-expanded', String(open));
    if (open) {
        drawerReturn = document.activeElement;
        document.querySelector('#market-drawer .drawer-close')?.focus();
    } else if (restoreFocus) {
        // A click that never focused the button — a tap, or a script — leaves the body
        // as where focus came from, and handing it back there puts it nowhere.
        const back = drawerReturn && drawerReturn !== document.body && drawerReturn.isConnected
            ? drawerReturn
            : btn;
        back?.focus();
        drawerReturn = null;
    }
}

// The field is not in the bar until it is asked for, so opening it moves focus rather than
// moving the layout: the sheet covers the row it slides over, and the caret lands on the
// term that is already there, selected, ready to be typed over.
let searchReturn = null;

function setSearch(open, restoreFocus = false) {
    document.documentElement.classList.toggle(SEARCH_CLASS, open);
    const btn = root.querySelector('[data-search-toggle]');
    if (btn) btn.setAttribute('aria-expanded', String(open));
    if (open) {
        searchReturn = document.activeElement;
        const box = root.querySelector('.search-input');
        box?.focus();
        box?.select();
    } else if (restoreFocus) {
        const back = searchReturn && searchReturn !== document.body && searchReturn.isConnected
            ? searchReturn
            : btn;
        back?.focus();
        searchReturn = null;
    }
}

// The glyph is the mode you are in, so the button never has to be read to be
// understood: a sun means the board is currently dark.
const themeGlyph = theme => (theme === 'dark' ? 'sun' : 'moon');
const themeLabel = theme => (theme === 'dark' ? 'Switch to day mode' : 'Switch to night mode');

function header(vendor) {
    // One door for a shop. Opening a shop is still offered — by the sign-in page
    // itself and by the card on the front page — but the bar does not need a
    // second button that goes to the same place. Every word here sits in a
    // .btn-label because a phone bar shows the glyph alone.
    const account = vendor
        ? `<a class="btn btn-sm" href="/dashboard" aria-label="Your shop: ${esc(vendor.shop_name)}"
              title="${esc(vendor.shop_name)}">${icon('store', { class: 'mk-ico-sm' })}<span class="btn-label">${esc(vendor.shop_name)}</span></a>
           <a class="btn btn-sm btn-ghost" href="/sign-out" aria-label="Sign out" title="Sign out">
               ${icon('log-out', { class: 'mk-ico-sm' })}<span class="btn-label">Sign out</span></a>`
        : `<a class="btn btn-sm btn-primary" href="/sign-in" aria-label="Sign in to your shop" title="Sign in">
               ${icon('user', { class: 'mk-ico-sm' })}<span class="btn-label">Sign in</span></a>`;

    const current = document.documentElement.dataset.theme || 'light';
    const drawerOn = document.documentElement.classList.contains(DRAWER_CLASS);
    const searchOn = document.documentElement.classList.contains(SEARCH_CLASS);
    // The term stays in the box, so a search result page still shows what was
    // searched for rather than an empty field over filtered results.
    const term = new URLSearchParams(window.location.search).get('q') || '';

    // The departments live in a panel that slides off the left edge, and it sits next to the
    // name rather than leading the bar: who you are looking at comes first, what it sells
    // second. Jiji keeps its bar to four things; so does this.
    const drawerBtn = `<button class="icon-btn drawer-btn" type="button" data-drawer-toggle
                aria-expanded="${drawerOn}" aria-controls="market-drawer"
                aria-label="Categories">${icon('drawer')}<span class="btn-label">Categories</span></button>`;

    // Search is an icon until it is a field. A query already in the address marks the icon
    // as holding something — the words themselves stay on the page, where the results heading
    // says them — so the bar never has to be open to show what you are looking at.
    const searchBtn = `<button class="icon-btn search-btn" type="button" data-search-toggle
                aria-expanded="${searchOn}" aria-controls="market-search"${term ? ' aria-pressed="true"' : ''}
                aria-label="${term ? `Search the marketplace, currently “${esc(term)}”` : 'Search the marketplace'}"
                ${term ? `title="${esc(term)}"` : ''}>${icon('search')}</button>`;

    return `
        <header class="topbar">
            <div class="head-row">
                <a class="brand" href="/" aria-label="Kuikar">
                    ${mark()}<span>Kuikar</span>
                </a>
                ${drawerBtn}
                <div class="head-actions">
                    ${searchBtn}
                    <button class="icon-btn" type="button" data-theme-toggle
                        aria-label="${themeLabel(current)}">${icon(themeGlyph(current))}</button>
                    ${account}
                </div>
            </div>
            <div class="head-search">
                <form class="search-form" id="market-search" action="/search" method="get">
                    <input class="search-input" type="search" name="q" value="${esc(term)}"
                        placeholder="What are you looking for?" aria-label="Search the marketplace">
                    <button class="search-go" type="submit" aria-label="Search">${icon('search')}</button>
                </form>
                <button class="icon-btn search-x" type="button" data-search-close
                    aria-label="Close search">${icon('x')}</button>
            </div>
        </header>`;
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
                <a href="https://pos.kuikar.com/support">Support</a>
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
        'The page you asked for is not part of the marketplace. Use the search icon in the bar to find a listing, or start from the front page.',
        '<a class="btn btn-primary" href="/">Front page</a>');
}

async function render() {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const matched = ROUTES.map(entry => [entry[0].exec(path), entry[1]]).find(pair => pair[0]);
    // A panel left open over the page you have just left is covering the new one, so
    // every navigation puts it away before the bar is rebuilt. The search sheet goes with
    // it: the term it held is now in the address and printed in the page heading.
    setDrawer(false);
    setSearch(false);
    const categorySlug = /^\/c\/([a-z0-9-]+)$/.exec(path)?.[1] || '';

    let vendor = null;
    try {
        vendor = await currentVendor();
    } catch (error) {
        console.warn('Vendor session lookup failed:', error);
    }

    root.innerHTML = header(vendor) + '<div id="market-page"></div>' + footer();
    measureHead();
    // Painted from the bar rather than from a view: the panel belongs to every page,
    // including the ones that show no board and the ones that never reach a view.
    paintDrawer(categoriesCache, categorySlug);
    categories().then(cats => paintDrawer(cats, categorySlug)).catch(() => {});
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

    window.scrollTo(0, 0);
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
        // tapped from has to be put away here or it would stay over the page.
        if (link.closest('#market-drawer')) setDrawer(false, true);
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
    window.history.pushState({}, '', url);
    render();
});

// The switches, kept at document level because render() replaces the bar on every
// route and the panel is not in the bar at all. Each retouches what is already there
// instead of calling render(), which would re-fetch the vendor session and jump the
// page to the top.
document.addEventListener('click', event => {
    const toggle = event.target.closest('[data-drawer-toggle]');
    if (toggle) {
        const open = !document.documentElement.classList.contains(DRAWER_CLASS);
        // Two overlays at once is one too many: the panel would sit over the field the
        // buyer was typing into, so calling one door puts the other away first.
        if (open) setSearch(false);
        setDrawer(open);
        return;
    }
    if (event.target.closest('[data-drawer-close]')) {
        setDrawer(false, true);
        return;
    }
    const search = event.target.closest('[data-search-toggle]');
    if (search) {
        const open = !document.documentElement.classList.contains(SEARCH_CLASS);
        if (open) setDrawer(false);
        setSearch(open);
        return;
    }
    if (event.target.closest('[data-search-close]')) {
        setSearch(false, true);
        return;
    }
    // The sheet covers the bar instead of dimming the board behind it, so nothing tells a
    // buyer the page is still reachable. A click out there is the request to put it away.
    if (document.documentElement.classList.contains(SEARCH_CLASS)
        && !event.target.closest('.topbar')) {
        setSearch(false);
    }
    const theme = event.target.closest('[data-theme-toggle]');
    if (!theme) return;
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next, true);
    theme.innerHTML = icon(themeGlyph(next));
    theme.setAttribute('aria-label', themeLabel(next));
});

window.addEventListener('popstate', render);

// "/" brings up the search field from anywhere, the way every other board the buyer
// already uses behaves — and, since the field is not on the page until asked for, the key
// opens it and drops the caret in. Typing in a field must not steal the key, so the target
// is checked. Escape answers the smallest thing first: the caret steps out of the box
// without hiding the words in it, then the field goes, then the panel.
document.addEventListener('keydown', event => {
    const box = root.querySelector('.search-input');
    const onSearch = box && document.activeElement === box;
    if (event.key === 'Escape') {
        if (onSearch) {
            box.blur();
            return;
        }
        if (document.documentElement.classList.contains(SEARCH_CLASS)) {
            setSearch(false, true);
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
    setDrawer(false);
    setSearch(true);
});

render();
