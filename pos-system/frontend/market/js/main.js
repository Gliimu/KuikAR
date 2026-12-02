// main.js
// The marketplace is a small SPA of its own. The Worker answers every path on
// shop.kuikar.com with market/home.html, so this file reads the path and builds
// the page. Plain links are used everywhere and upgraded to in-page navigation,
// which means a cold visit to /l/<id> from Google or a shared message works
// even if the script fails.

import { currentVendor, signOut } from './session.js?v=18';
import { getCategories } from './api.js?v=18';
import { esc } from './format.js?v=18';
import { renderHome } from './views/home.js?v=18';
import { renderResults } from './views/results.js?v=18';
import { renderListing } from './views/listing.js?v=18';
import { renderShop } from './views/shop.js?v=18';
import { renderApply } from './views/apply.js?v=18';
import { renderSignIn } from './views/sign-in.js?v=18';
import { renderDashboard } from './views/dashboard.js?v=18';
import { renderEnquiries } from './views/enquiries.js?v=18';
import { renderShopDetails } from './views/shop-details.js?v=18';
import { renderListingForm } from './views/listing-form.js?v=18';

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

// Cached so a browse session does not ask for the same chips on every click.
let categoriesCache = null;

async function categories() {
    if (!categoriesCache) categoriesCache = await getCategories();
    return categoriesCache;
}

function header(vendor) {
    const account = vendor
        ? `<a class="clay-btn clay-btn-sm" href="/dashboard">${esc(vendor.shop_name)}</a>
           <a class="clay-btn clay-btn-sm clay-btn-ghost" href="/sign-out">Sign out</a>`
        : `<a class="clay-btn clay-btn-sm clay-btn-ghost" href="/sign-in">Shop sign-in</a>
           <a class="clay-btn clay-btn-sm clay-btn-primary" href="/start-selling">Start selling</a>`;

    return `
        <header class="topbar">
            <a class="brand" href="/">
                <img src="/assets/logo.png?v=18" alt="" width="38" height="38">
                <span>Kuikar<span class="brand-tag">Marketplace</span></span>
            </a>
            <div class="top-search">
                <form class="search-form" id="market-search" action="/search" method="get">
                    <input class="search-input" type="search" name="q" placeholder="What are you looking for?"
                        aria-label="Search the marketplace">
                    <button class="clay-btn clay-btn-sm clay-btn-teal" type="submit">Search</button>
                </form>
            </div>
            <nav class="top-actions">${account}</nav>
        </header>`;
}

function footer() {
    return `
        <footer class="footer">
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
            <div class="card" style="max-width: 640px; margin: 40px auto;">
                <h2>${esc(title)}</h2>
                <p class="muted">${body}</p>
                <div class="form-actions">${actions}</div>
            </div>
        </div>`;
}

function statusGate(vendor) {
    if (vendor.status === 'approved') return null;
    const note = vendor.review_note ? `<p class="small muted">${esc(vendor.review_note)}</p>` : '';
    const bodies = {
        pending: 'We are checking your application. Approved shops can post listings, and we email you when the shop opens.',
        rejected: 'We could not approve this shop. If you think that is a mistake, write to support with your shop name.',
        suspended: 'This shop is on hold. Buyers can no longer see its listings. Contact support to ask what is needed to reopen it.'
    };
    return noticePage(`Welcome back, ${vendor.shop_name}`, bodies[vendor.status] || bodies.pending + note,
        '<a class="clay-btn clay-btn-primary" href="/">Back to the marketplace</a>');
}

function notFound() {
    return noticePage('Nothing at this address',
        'The page you asked for is not part of the marketplace. Use the search box to find a listing, or start from the front page.',
        '<a class="clay-btn clay-btn-primary" href="/">Front page</a>');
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
                `<a class="clay-btn clay-btn-primary" href="/sign-in?next=${next}">Sign in</a>
                 <a class="clay-btn" href="/start-selling">Start selling instead</a>`);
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

window.addEventListener('popstate', render);

render();
