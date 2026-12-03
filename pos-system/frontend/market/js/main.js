// main.js
// The marketplace is a small SPA of its own. The Worker answers every path on
// shop.kuikar.com with market/home.html, so this file reads the path and builds
// the page. Plain links are used everywhere and upgraded to in-page navigation,
// which means a cold visit to /l/<id> from Google or a shared message works
// even if the script fails.

import { currentVendor, signOut } from './session.js?v=27';
import { getCategories } from './api.js?v=27';
import { esc } from './format.js?v=27';
import { icon } from './icons.js?v=27';
import { renderHome } from './views/home.js?v=27';
import { renderResults } from './views/results.js?v=27';
import { renderListing } from './views/listing.js?v=27';
import { renderShop } from './views/shop.js?v=27';
import { renderApply } from './views/apply.js?v=27';
import { renderSignIn } from './views/sign-in.js?v=27';
import { renderDashboard } from './views/dashboard.js?v=27';
import { renderEnquiries } from './views/enquiries.js?v=27';
import { renderShopDetails } from './views/shop-details.js?v=27';
import { renderListingForm } from './views/listing-form.js?v=27';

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

// Whether the buyer is looking at the row of category tabs. It lives on <html>
// rather than on the bar because render() throws the bar away on every route,
// and a shopper who opened the tabs should not lose them by clicking a listing.
const FILTER_CLASS = 'show-filters';

// A shared category link has to arrive showing which category it is in, so the
// tabs start open on /c/<slug>. Everywhere else the buyer asks for them.
if (/^\/c\//.test(window.location.pathname)) {
    document.documentElement.classList.add(FILTER_CLASS);
}

// home.html already chose light or dark before the stylesheet loaded, so the
// board never flashes white at a night reader. This keeps the address-bar tint
// and the button in step with that choice, and only the click remembers it.
function setTheme(theme, remember) {
    document.documentElement.dataset.theme = theme;
    const tint = document.querySelector('meta[name="theme-color"]');
    if (tint) tint.setAttribute('content', theme === 'dark' ? '#171a19' : '#ffffff');
    if (!remember) return;
    try {
        localStorage.setItem('market-theme', theme);
    } catch {
        /* private mode: the choice lasts for the visit, which is honest */
    }
}

setTheme(document.documentElement.dataset.theme || 'light', false);

// The sticky category strip hangs from --head-h, and the bar grows when a search
// opens its shelf, so the number is measured rather than guessed.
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

// Cached so a browse session does not ask for the same chips on every click.
let categoriesCache = null;

async function categories() {
    if (!categoriesCache) categoriesCache = await getCategories();
    return categoriesCache;
}

// The glyph is the mode you are in, so the button never has to be read to be
// understood: a sun means the board is currently dark.
const themeGlyph = theme => (theme === 'dark' ? 'sun' : 'moon');
const themeLabel = theme => (theme === 'dark' ? 'Switch to day mode' : 'Switch to night mode');

function header(vendor, hasTabs) {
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
    const filtersOn = document.documentElement.classList.contains(FILTER_CLASS);
    // The term stays in the box, so a search result page still shows what was
    // searched for rather than an empty field over filtered results.
    const term = new URLSearchParams(window.location.search).get('q') || '';

    // Only the board pages hang the tabs, so only they get the switch: a button
    // that reveals nothing on a listing page is worse than no button. The funnel
    // is the shape a shopper already reads as "narrow this down", and it cannot be
    // mistaken for the four squares on the All tab.
    const filters = hasTabs
        ? `<button class="icon-btn filters-btn" type="button" data-filters-toggle
                aria-expanded="${filtersOn}" aria-controls="market-chips"
                aria-label="Category tabs">${icon('filter')}</button>`
        : '<span class="head-slot"></span>';

    return `
        <header class="topbar">
            <div class="head-row">
                ${filters}
                <a class="brand" href="/" aria-label="Kuikar">
                    <img src="/assets/logo.png?v=27" alt="" width="38" height="38">
                    <span>Kui<span class="brand-tail">kAR</span></span>
                </a>
                <div class="head-actions">
                    <button class="icon-btn" type="button" data-search-toggle
                        aria-expanded="false" aria-label="Search the marketplace">${icon('search')}</button>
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
        'The page you asked for is not part of the marketplace. Use the search icon at the top of the page to find a listing, or start from the front page.',
        '<a class="btn btn-primary" href="/">Front page</a>');
}

async function render() {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const matched = ROUTES.map(entry => [entry[0].exec(path), entry[1]]).find(pair => pair[0]);
    // The tabs are hung by two views only, and a listing page reached from one of
    // them is where the switch stays open: reading it from the route, not from a
    // flag each view sets, keeps a page from promising a control it has no use for.
    const hasTabs = path === '/' || path === '/search' || path.startsWith('/c/');

    let vendor = null;
    try {
        vendor = await currentVendor();
    } catch (error) {
        console.warn('Vendor session lookup failed:', error);
    }

    root.innerHTML = header(vendor, hasTabs) + '<div id="market-page"></div>' + footer();
    measureHead();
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
    if (url.search === window.location.search && url.pathname === window.location.pathname) return;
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

// The three controls in the bar, kept at document level because render() replaces
// the bar on every route. Each retouches what is already there instead of calling
// render(), which would re-fetch the vendor session and jump the page to the top.

// The field only exists while it is being used: the bar keeps its single row and
// the masthead stays centred, and a search opens a shelf under it.
function toggleSearch(force) {
    const bar = root.querySelector('.topbar');
    const button = bar && bar.querySelector('[data-search-toggle]');
    if (!button) return;
    const open = force === undefined ? !bar.classList.contains('is-search') : force;
    bar.classList.toggle('is-search', open);
    button.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const box = bar.querySelector('.search-input');
    box.focus();
    box.select();
}

document.addEventListener('click', event => {
    const filters = event.target.closest('[data-filters-toggle]');
    if (filters) {
        const on = document.documentElement.classList.toggle(FILTER_CLASS);
        filters.setAttribute('aria-expanded', String(on));
        return;
    }
    if (event.target.closest('[data-search-toggle]')) {
        toggleSearch();
        return;
    }
    const theme = event.target.closest('[data-theme-toggle]');
    if (!theme) return;
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next, true);
    theme.innerHTML = icon(themeGlyph(next));
    theme.setAttribute('aria-label', themeLabel(next));
});

// Escape gives back the strip of page the field took, and puts the caret where the
// hand already is.
document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const bar = root.querySelector('.topbar.is-search');
    if (!bar) return;
    toggleSearch(false);
    bar.querySelector('[data-search-toggle]').focus();
});

window.addEventListener('popstate', render);

// "/" opens the search and lands in it, the way every other board the buyer already
// uses behaves. Typing in a field must not steal the key, so the target is checked.
document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if (!root.querySelector('.search-input')) return;
    event.preventDefault();
    toggleSearch(true);
});

render();
