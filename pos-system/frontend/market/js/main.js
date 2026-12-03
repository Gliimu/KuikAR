// main.js
// The marketplace is a small SPA of its own. The Worker answers every path on
// shop.kuikar.com with market/home.html, so this file reads the path and builds
// the page. Plain links are used everywhere and upgraded to in-page navigation,
// which means a cold visit to /l/<id> from Google or a shared message works
// even if the script fails.

import { currentVendor, signOut } from './session.js?v=25';
import { getCategories } from './api.js?v=25';
import { esc } from './format.js?v=25';
import { icon } from './icons.js?v=25';
import { renderHome } from './views/home.js?v=25';
import { renderResults } from './views/results.js?v=25';
import { renderListing } from './views/listing.js?v=25';
import { renderShop } from './views/shop.js?v=25';
import { renderApply } from './views/apply.js?v=25';
import { renderSignIn } from './views/sign-in.js?v=25';
import { renderDashboard } from './views/dashboard.js?v=25';
import { renderEnquiries } from './views/enquiries.js?v=25';
import { renderShopDetails } from './views/shop-details.js?v=25';
import { renderListingForm } from './views/listing-form.js?v=25';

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

// The sticky category strip hangs from --head-h, and the bar changes height when
// the search field drops to its own row, so the number is measured, not guessed.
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

function header(vendor) {
    // "Sell" steps through the sign-in door, which carries both halves of the
    // job: returning shops go straight to /start-selling afterwards, and the
    // page itself offers the shop-opening form to anyone who has none.
    const account = vendor
        ? `<a class="btn btn-sm" href="/dashboard">${icon('store', { class: 'mk-ico-sm' })}${esc(vendor.shop_name)}</a>
           <a class="btn btn-sm btn-ghost" href="/sign-out">${icon('log-out', { class: 'mk-ico-sm' })}Sign out</a>`
        : `<a class="btn btn-sm" href="/sign-in">Sign in</a>
           <a class="btn btn-sm btn-primary" href="/sign-in?next=%2Fstart-selling">${icon('plus', { class: 'mk-ico-sm' })}Sell</a>`;

    // The glyph is the mode you are in, so the button never has to be read to be
    // understood: a sun means the board is currently dark.
    const current = document.documentElement.dataset.theme || 'light';
    // The term stays in the box, so a search result page still shows what was
    // searched for rather than an empty field over filtered results.
    const term = new URLSearchParams(window.location.search).get('q') || '';

    return `
        <header class="topbar">
            <a class="brand" href="/">
                <img src="/assets/logo.png?v=25" alt="" width="38" height="38">
                <span>Kuikar<span class="brand-tag">Marketplace</span></span>
            </a>
            <div class="top-search">
                <form class="search-form" id="market-search" action="/search" method="get">
                    <input class="search-input" type="search" name="q" value="${esc(term)}"
                        placeholder="What are you looking for?" aria-label="Search the marketplace">
                    <button class="search-go" type="submit" aria-label="Search">${icon('search')}</button>
                </form>
            </div>
            <nav class="top-actions">
                <button class="theme-btn" type="button" data-theme-toggle
                    aria-label="${themeLabel(current)}">${icon(themeGlyph(current))}</button>
                ${account}
            </nav>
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
        'The page you asked for is not part of the marketplace. Use the search box to find a listing, or start from the front page.',
        '<a class="btn btn-primary" href="/">Front page</a>');
}

async function render() {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const matched = ROUTES.map(entry => [entry[0].exec(path), entry[1]]).find(pair => pair[0]);

    let vendor = null;
    try {
        vendor = await currentVendor();
    } catch (error) {
        console.warn('Vendor session lookup failed:', error);
    }

    root.innerHTML = header(vendor) + '<div id="market-page"></div>' + footer();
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

// The theme switch, kept at document level because render() replaces the bar on
// every route. The button is retouched in place rather than re-rendered, so
// flipping the lights does not re-fetch the shops or jump the page to the top.
document.addEventListener('click', event => {
    const button = event.target.closest('[data-theme-toggle]');
    if (!button) return;
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next, true);
    button.innerHTML = icon(themeGlyph(next));
    button.setAttribute('aria-label', themeLabel(next));
});

window.addEventListener('popstate', render);

// "/" jumps to the search box, the way every other board the buyer already uses
// behaves. Typing in a field must not steal the key, so the target is checked.
document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    const box = document.querySelector('#market-search input[name="q"]');
    if (!box) return;
    event.preventDefault();
    box.focus();
    box.select();
});

render();
