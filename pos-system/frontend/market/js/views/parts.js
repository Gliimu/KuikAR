// parts.js
// Markup shared by the marketplace pages: the cards a buyer scans, and the three
// overlays that belong to the bar rather than to any one page.

import { esc, priceLabel, place, timeAgo, initials, moneyNote, NIGERIAN_STATES } from '../format.js?v=34';
import { icon } from '../icons.js?v=34';
import { CURRENCIES, LANGUAGES, LANGUAGES_SOON, getCurrency, getRegion, ratesReady } from '../prefs.js?v=34';

export function listingCard(listing) {
    const photo = firstImage(listing);
    const shop = listing.marketplace_vendors || {};
    const note = moneyNote(listing.price);
    return `
        <a class="listing" href="/l/${esc(listing.id)}">
            <div class="listing-photo">
                ${photo
                    ? `<img src="${esc(photo)}" alt="" loading="lazy">`
                    : `<span class="placeholder">${esc(initials(shop.shop_name || listing.title))}</span>
                       <span class="no-photo">${icon('camera', { class: 'mk-ico-sm' })}No photo</span>`}
                ${listing.kind === 'service' ? `<div class="listing-flags"><span class="pill pill-service">Service</span></div>` : ''}
            </div>
            <div class="listing-body">
                <p class="listing-price"${note ? ` title="${esc(note)}"` : ''}>${esc(priceLabel(listing))}</p>
                <p class="listing-title">${esc(listing.title)}</p>
                <p class="listing-meta">${icon('store', { class: 'mk-ico-sm' })}${esc(shop.shop_name || 'Kuikar shop')}</p>
                <p class="listing-meta">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(place(listing))}</p>
                <p class="listing-meta">${icon('clock', { class: 'mk-ico-sm' })}${esc(timeAgo(listing.created_at))}</p>
            </div>
        </a>`;
}

export function firstImage(listing) {
    const images = Array.isArray(listing?.images) ? listing.images : parseImages(listing?.images);
    return images[0] || '';
}

export function parseImages(value) {
    if (Array.isArray(value)) return value.filter(Boolean);
    if (typeof value === 'string' && value.trim()) {
        try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
        } catch {
            return [];
        }
    }
    return [];
}

export function listingGrid(listings) {
    return `<div class="grid">${listings.map(listingCard).join('')}</div>`;
}

export function loadingGrid(count = 8) {
    return `<div class="grid">${'<div class="skeleton"></div>'.repeat(count)}</div>`;
}

/* The departments live in a panel that slides off the left edge, opened by the button
   in front of the name. A list rather than a row of tabs, because a narrow column holds
   a list, and because fourteen departments on one line is exactly why the row needed a
   switch to hide it. main.js paints this once, outside the page, and repaints it.

   The categories are rows in the database, so a glyph cannot be stored with them: it is
   looked up by slug here. Anything a platform admin adds later falls back to `tag`, so a
   new department still gets a mark instead of a blank column. */
const CAT_ICONS = {
    'phones-gadgets': 'smartphone',
    computers: 'laptop',
    'home-appliances': 'washing-machine',
    'fashion-beauty': 'shirt',
    'food-drinks': 'utensils',
    'building-materials': 'brick-wall',
    'auto-transport': 'truck',
    'office-supplies': 'briefcase',
    'farming-agriculture': 'sprout',
    industrial: 'factory',
    'health-medical': 'heart-pulse',
    'baby-kids': 'baby',
    services: 'wrench',
    other: 'ellipsis'
};

const catGlyph = slug => icon(CAT_ICONS[slug] || 'tag', { class: 'mk-ico-sm' });

export function drawer(categories, activeSlug) {
    const row = (href, label, glyph = '', active = false) =>
        `<a class="drawer-link${active ? ' is-active' : ''}" href="${href}">${glyph}${esc(label)}</a>`;
    return `
        <div class="drawer-scrim" data-drawer-close></div>
        <aside class="drawer" id="market-drawer" aria-label="Categories">
            <div class="drawer-head">
                <p class="drawer-title">Browse by category</p>
                <button class="icon-btn drawer-close" type="button" data-drawer-close
                        aria-label="Close the category list">${icon('x')}</button>
            </div>
            <div class="drawer-list">
                ${row('/', 'All listings', icon('layout-grid', { class: 'mk-ico-sm' }), !activeSlug)}
                ${categories.map(cat => row(`/c/${esc(cat.slug)}`, cat.name, catGlyph(cat.slug), cat.slug === activeSlug)).join('')}
            </div>
        </aside>`;
}

/* ---------- The bar's own overlays ---------- */

/* Jumia keeps an account row of icon-and-word links whose hover panel is mostly help
   centre. Only two of its columns are true here: this board takes no orders, so there is
   no "Track an order" or "Returns" to offer, and a buyer who is told otherwise will look
   for a button that does not exist. What is offered is the shop's own work, the buyer's
   way in, and the help column that points at /support. */
const HELP_ROWS = [
    ['/support', 'Support centre', 'circle-help'],
    ['/support#buying', 'How to buy on the board', 'shopping-bag'],
    ['/support#selling', 'How to sell and post listings', 'store'],
    ['/support#safety', 'Staying safe: paying and meeting', 'shield-check'],
    ['/support#report', 'Report a shop or a listing', 'triangle-alert']
];

export function accountMenu(vendor) {
    const shop = vendor
        ? [
            ['/dashboard', 'Shop overview', 'layout-grid'],
            ['/dashboard/enquiries', 'Buyer enquiries', 'message-square'],
            ['/dashboard/new', 'Post a listing', 'plus'],
            ['/dashboard/shop', 'Shop page and details', 'store']
        ]
        : [
            ['/sign-in', 'Sign in to your shop', 'user'],
            ['/start-selling', 'Open a shop — free today', 'sparkles'],
            ['/search', 'Browse everything on the board', 'search']
        ];
    const row = ([href, label, glyph]) =>
        `<a class="acct-link" href="${href}">${icon(glyph, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></a>`;

    // The saved region is readable here as one line, with the sheet's own button beside it,
    // so a buyer who only ever opens this panel can still find where money is decided.
    const chosen = getRegion() || 'Nigeria';
    return `
        <div class="acct" id="market-account" aria-label="Account and help">
            <div class="acct-col">
                <p class="acct-title">${vendor ? 'Your shop' : 'Your visit'}</p>
                ${shop.map(row).join('')}
            </div>
            <div class="acct-col">
                <p class="acct-title">Help centre</p>
                ${HELP_ROWS.map(row).join('')}
            </div>
            <div class="acct-foot">
                <span class="acct-region">${icon('globe', { class: 'mk-ico-sm' })}${esc(chosen)} · English · ${esc(CURRENCIES.find(c => c.code === getCurrency()).symbol)}</span>
                <button class="btn btn-sm" type="button" data-region-toggle>${icon('settings', { class: 'mk-ico-sm' })}Region and language</button>
            </div>
            ${vendor ? `<div class="acct-signout"><a class="btn btn-sm btn-ghost" href="/sign-out" data-reload>${icon('log-out', { class: 'mk-ico-sm' })}Sign out</a></div>` : ''}
        </div>`;
}

/* Temu's panel, kept to what this board can actually honour: one country, the part of it
   you want to see, one language today, and a money to read prices in. A search box is
   offered for the states because thirty-seven names do not fit in a column, and because a
   buyer from Borno types "Borno" rather than hunting. */
export function regionSheet() {
    const region = getRegion();
    const currency = getCurrency();
    const stateRow = name => `
        <button class="state-row${name === region ? ' is-on' : ''}" type="button"
                data-region-state="${esc(name)}">${icon('map-pin', { class: 'mk-ico-sm' })}<span>${esc(name)}</span></button>`;
    const moneyRow = ({ code, symbol, name }) => `
        <button class="money-row${code === currency ? ' is-on' : ''}" type="button"
                data-region-currency="${code}"><span class="money-sym">${esc(symbol)}</span><span>${esc(name)}</span></button>`;
    return `
        <div class="sheet-scrim" data-region-close></div>
        <aside class="sheet" id="market-region" aria-label="Region and language">
            <div class="sheet-head">
                <p class="sheet-title">Region and language</p>
                <button class="icon-btn sheet-close" type="button" data-region-close
                        aria-label="Close region settings">${icon('x')}</button>
            </div>
            <div class="sheet-body">
                <section class="sheet-sec">
                    <p class="sheet-label">Country and region</p>
                    <p class="sheet-static">${icon('globe', { class: 'mk-ico-sm' })}Nigeria</p>
                    <p class="sheet-note">Every shop on this board is in Nigeria, so there is nothing to change here yet.</p>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Show listings from</p>
                    <label class="state-search">
                        ${icon('search', { class: 'mk-ico-sm' })}
                        <input class="input" type="search" placeholder="Search a state" aria-label="Search the state list"
                            data-state-filter autocomplete="off">
                    </label>
                    <div class="state-list" data-state-list>
                        <button class="state-row${region ? '' : ' is-on'}" type="button"
                                data-region-state="">${icon('layout-grid', { class: 'mk-ico-sm' })}<span>All Nigeria</span></button>
                        ${NIGERIAN_STATES.map(stateRow).join('')}
                    </div>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Language</p>
                    ${LANGUAGES.map(l => `
                        <p class="sheet-static is-on">${icon('languages', { class: 'mk-ico-sm' })}${esc(l.name)}</p>`).join('')}
                    <p class="sheet-note">${esc(LANGUAGES_SOON.join(', '))} versions are being written. The board shows English until they are ready.</p>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Read prices in</p>
                    <div class="money-list">${CURRENCIES.map(moneyRow).join('')}</div>
                    <p class="sheet-note">
                        ${currency === 'NGN'
                            ? 'Shops are paid in naira. Pick another money to read a listing\'s price in figures you think in.'
                            : ratesReady()
                                ? `Shown against an indicative rate from ${new Date().toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}. The shop is still paid the naira price, and hover any price to see it.`
                                : 'That rate could not be fetched, so prices are back in naira.'}
                    </p>
                </section>
            </div>
        </aside>`;
}

/* Temu floats a support tab; Jumia buries the same links under the account row. The board
   does both, because they answer different moments: the tab is for a buyer already stuck on
   a listing page, and the panel opens onto the /support page rather than trying to hold the
   answers inside the bar. */
export function supportFab() {
    return `
        <a class="fab" href="/support" aria-label="Support and help centre">
            ${icon('life-buoy')}<span>Support</span>
        </a>`;
}

export function errorBox(message) {
    return `<div class="notice notice-warn">${icon('triangle-alert', { class: 'mk-ico-sm' })}${esc(message)}</div>`;
}

export function emptyBox(title, body, action = '', glyph = 'info') {
    return `
        <div class="empty">
            ${icon(glyph)}
            <h3>${esc(title)}</h3>
            <p>${esc(body)}</p>
            ${action}
        </div>`;
}

export function verifiedPill() {
    return `<span class="pill pill-verified">${icon('shield-check', { class: 'mk-ico-sm' })}Verified shop</span>`;
}

/* Standing safety line. Worded for what is true today: Kuikar is not in the
   payment path yet, so the buyer pays the shop and only after seeing the item.
   The delivery and consignment phase has to revisit every sentence here. */
export function safetyStrip() {
    return `
        <p class="safety-strip">
            ${icon('shield-check')}
            <span><strong>Kuikar does not take payment here.</strong> Agree the price with the shop,
            see the item, then pay the shop directly.</span>
        </p>`;
}
