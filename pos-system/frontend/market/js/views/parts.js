// parts.js
// Markup shared by the marketplace pages: the cards a buyer scans, and the three
// overlays that belong to the bar rather than to any one page.

import { esc, priceLabel, place, timeAgo, initials, moneyNote, NIGERIAN_STATES } from '../format.js?v=43';
import { icon } from '../icons.js?v=43';
import { CURRENCIES, LANGUAGES, LANGUAGES_SOON, getCurrency, getRegion, ratesReady } from '../prefs.js?v=43';
import { isSaved, shortlistCount } from '../shortlist.js?v=43';

/* A card is a whole target, so the anchor carries the frame and the words and the shortlist disc sits
   beside it rather than inside it — a button in a link is not something a browser or a screen reader
   can be asked to guess the meaning of. */
export function listingCard(listing) {
    const photo = firstImage(listing);
    const shop = listing.marketplace_vendors || {};
    const note = moneyNote(listing.price);
    return `
        <div class="listing">
            <a class="listing-hit" href="/l/${esc(listing.id)}">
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
            </a>
            ${saveButton(listing)}
        </div>`;
}

export function saveButton(listing) {
    const kept = isSaved(listing.id);
    return `
        <button class="save-btn" type="button" data-save="${esc(listing.id)}"
                data-title="${esc(listing.title || '')}" aria-pressed="${kept}"
                title="${kept ? 'On your shortlist' : 'Keep on your shortlist'}"
                aria-label="${kept ? 'Take off your shortlist: ' : 'Keep on your shortlist: '}${esc(listing.title || 'this listing')}">${icon('bookmark')}</button>`;
}

/* The same bookmark a card carries, given words, because a listing page has room to say what pressing
   it does: it keeps the item on this device, and reserves nothing. */
export function keepRow(listing) {
    const kept = isSaved(listing.id);
    return `
        <button class="btn btn-sm keep-row${kept ? ' btn-primary' : ''}" type="button" data-save="${esc(listing.id)}"
                data-title="${esc(listing.title || '')}" aria-pressed="${kept}">
            ${icon('bookmark', { class: 'mk-ico-sm' })}${kept ? 'On your shortlist' : 'Keep on your shortlist'}
        </button>`;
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

/* A department is too wide a door: a buyer looking for a phone charger should not have to read
   fourteen listings in Phones and Gadgets to find it. The departments are rows in the database and
   have no parent column, so these names are written here rather than stored — they are words the
   board already searches for, and each one is a category plus that word in the search box. A
   category a platform admin adds later simply gets no sub-list, which is the honest answer. */
const SUB_CATEGORIES = {
    'phones-gadgets': ['iPhones', 'Android phones', 'Tablets', 'Smartwatches', 'Chargers and cables'],
    computers: ['Laptops', 'Desktops', 'Monitors', 'Printers and scanners', 'Hard drives and USB'],
    'home-appliances': ['Refrigerators', 'Freezers', 'Washing machines', 'Air conditioners', 'Generators', 'Blenders and fans'],
    'fashion-beauty': ['Shoes and sneakers', 'Bags and wallets', 'Wigs and extensions', 'Men\'s clothing', 'Children\'s wear'],
    'food-drinks': ['Fresh produce', 'Cooking oil and staples', 'Drinks and beverages', 'Frozen foods', 'Snacks'],
    'building-materials': ['Cement and sand', 'Tiles and flooring', 'Pipes and fittings', 'Electrical wires', 'Paints and finishes'],
    'auto-transport': ['Cars', 'Motorcycles and tricycles', 'Tyres and rims', 'Batteries', 'Oils and fluids', 'Spare parts'],
    'office-supplies': ['Chairs and desks', 'Printers and toner', 'Paper and files', 'Stationery'],
    'farming-agriculture': ['Poultry', 'Fish and seafood', 'Goats and sheep', 'Feed and vaccines', 'Farm tools'],
    industrial: ['Welding machines', 'Compressors and pumps', 'Metal and steel', 'Workshop tools'],
    'health-medical': ['Medicine and supplements', 'First aid', 'Wheelchairs and crutches', 'Sanitary wear'],
    'baby-kids': ['Diapers and wipes', 'Baby clothes', 'Cribs and cots', 'Toys', 'Strollers and carriers'],
    services: ['Tailors and fashion designers', 'Plumbers', 'Electricians', 'Photographers', 'Movers', 'Cleaners', 'Mechanics'],
    other: ['Odds and ends', 'Second-hand lots', 'Bulk and wholesale', 'Cartons and pallets']
};

const subNames = slug => SUB_CATEGORIES[slug] || [];

const subLinks = slug => subNames(slug)
    .map(name => `<a class="sub-link" href="/c/${esc(slug)}?q=${encodeURIComponent(name)}">${esc(name)}</a>`)
    .join('');

/* The list opens three ways, because the panel is read on all three: a mouse hovering the row, a
   keyboard reaching the sub-category switch, and a thumb that has neither and presses the switch.

   The sub-list itself is not inside the row: it is a panel that opens to the right of the drawer, and
   it has to be painted outside it. `.drawer-list` scrolls, and a scrolling box clips whatever tries to
   leave its edge, so a list placed beside its row would be cut off by the very column it belongs to.
   main.js measures the row and places `subPanel()` next to it. */
export function drawer(categories, activeSlug) {
    const item = ({ href, label, glyph, slug, active }) => {
        const link = `<a class="drawer-link${active ? ' is-active' : ''}" href="${href}">${glyph}<span>${esc(label)}</span></a>`;
        if (!subNames(slug).length) return `<div class="drawer-item">${link}</div>`;
        return `
            <div class="drawer-item" data-slug="${esc(slug)}" data-name="${esc(label)}">
                <div class="drawer-row">
                    ${link}
                    <button class="sub-toggle" type="button" data-sub-toggle aria-expanded="false"
                            aria-label="Sub-categories in ${esc(label)}">${icon('chevron-right', { class: 'mk-ico-sm' })}</button>
                </div>
            </div>`;
    };
    return `
        <div class="drawer-scrim" data-drawer-close></div>
        <aside class="drawer" id="market-drawer" aria-label="Categories">
            <div class="drawer-head">
                <p class="drawer-title">Browse by category</p>
                <button class="icon-btn drawer-close" type="button" data-drawer-close
                        aria-label="Close the category list">${icon('x')}</button>
            </div>
            <div class="drawer-list">
                ${item({ href: '/', label: 'All listings', glyph: icon('layout-grid', { class: 'mk-ico-sm' }), slug: '', active: !activeSlug })}
                ${categories.map(cat => item({
                    href: `/c/${esc(cat.slug)}`, label: cat.name, glyph: catGlyph(cat.slug),
                    slug: cat.slug, active: cat.slug === activeSlug
                })).join('')}
            </div>
        </aside>`;
}

/* One department's door opened beside it: the department's own name as the way to everything in it,
   then the four to seven words buyers actually type. Named by the row it belongs to, so the panel
   never has to be read together with the list behind it to know what it holds. */
export function subPanel(slug, name) {
    const subs = subNames(slug);
    if (!subs.length) return '';
    return `
        <div class="sub-fly" id="market-sub" aria-label="Sub-categories in ${esc(name)}">
            <p class="sub-fly-title">${esc(name)}</p>
            <a class="sub-fly-all" href="/c/${esc(slug)}">All ${esc(name.toLowerCase())}${icon('arrow-up-right', { class: 'mk-ico-sm' })}</a>
            <div class="sub-fly-list">${subLinks(slug)}</div>
        </div>`;
}

/* ---------- The bar's own overlays ---------- */

/* Jumia keeps an account row of icon-and-word links whose hover panel is mostly help
   centre. Only two of its columns are true here: this board takes no orders, so there is
   no "Track an order" or "Returns" to offer, and a buyer who is told otherwise will look
   for a button that does not exist. What is offered is the shop's own work — or, for a
   visitor, the two doors to a shop — and the help column that points at /support. Nothing
   here repeats what the page already gives: the board is searched from the field under the
   banner and kept from the round bookmark tab, so a "browse everything" row and a
   "your shortlist" row were extra ways to reach two places already one tap away. */
const HELP_ROWS = [
    ['/support', 'Support centre', 'circle-help'],
    ['/support#buying', 'How to buy on the board', 'shopping-bag'],
    ['/support#selling', 'How to sell and post listings', 'store'],
    ['/support#safety', 'Staying safe: paying and meeting', 'shield-check'],
    ['/support#report', 'Report a shop or a listing', 'triangle-alert']
];

export function accountMenu(vendor) {
    const theme = document.documentElement.dataset.theme;
    const light = `<button class="theme-opt" type="button" data-theme-set="light"
            aria-pressed="${theme !== 'dark'}">${icon('sun', { class: 'mk-ico-sm' })}Day</button>`;
    const dark = `<button class="theme-opt" type="button" data-theme-set="dark"
            aria-pressed="${theme === 'dark'}">${icon('moon', { class: 'mk-ico-sm' })}Night</button>`;
    const shop = vendor
        ? [
            ['/dashboard', 'Shop overview', 'layout-grid'],
            ['/dashboard/enquiries', 'Buyer enquiries', 'message-square'],
            ['/dashboard/new', 'Post a listing', 'plus'],
            ['/dashboard/shop', 'Shop page and details', 'store']
        ]
        : [
            ['/sign-in', 'Sign in to your shop', 'user'],
            ['/start-selling', 'Open a shop — free today', 'sparkles']
        ];
    const row = ([href, label, glyph]) =>
        `<a class="acct-link" href="${href}">${icon(glyph, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></a>`;

    // The saved region is readable here as one line, and it is all the foot holds: narrowing the board
    // happens on the Filter button under the banner, so this only says what the board is showing you.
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
            <div class="theme-set">
                <p class="theme-set-label">Lights</p>
                ${light}
                ${dark}
            </div>
            <div class="acct-foot">
                <span class="acct-region">${icon('globe', { class: 'mk-ico-sm' })}${esc(chosen)} · English · ${esc(CURRENCIES.find(c => c.code === getCurrency()).symbol)}</span>
            </div>
            ${vendor ? `<div class="acct-signout"><a class="btn btn-sm btn-ghost" href="/sign-out" data-reload>${icon('log-out', { class: 'mk-ico-sm' })}Sign out</a></div>` : ''}
        </div>`;
}

/* Temu's panel, kept to what this board can actually honour. It is the filter sheet now, and the
   only place a buyer narrows the board: kind, area, price and order sit above the money and language
   choices so that one button answers "change what I am shown". A search box is offered for the states
   because thirty-seven names do not fit in a column, and because a buyer from Borno types "Borno"
   rather than hunting. Every choice is written into the address by main.js, so a filtered board is
   still a link that can be sent to somebody. */
const KINDS = [
    ['', 'Goods and services', 'layout-grid'],
    ['goods', 'Goods only', 'box'],
    ['service', 'Services only', 'wrench']
];

const SORTS = [
    ['newest', 'Newest first', 'clock'],
    ['price_low', 'Price: low to high', 'arrow-left'],
    ['price_high', 'Price: high to low', 'arrow-up-right']
];

export function regionSheet() {
    const params = new URLSearchParams(window.location.search);
    // The page you are looking at wins over the saved area, so the sheet never shows a choice
    // the board is not honouring.
    const region = params.get('state') || getRegion();
    const kind = params.get('kind') || '';
    const max = params.get('max') || '';
    const sort = params.get('sort') || 'newest';
    const currency = getCurrency();
    const active = !!region || !!kind || !!max || sort !== 'newest';

    const stateRow = name => `
        <button class="state-row${name === region ? ' is-on' : ''}" type="button"
                data-param="state" data-value="${esc(name)}">${icon('map-pin', { class: 'mk-ico-sm' })}<span>${esc(name)}</span></button>`;
    const pick = (key, value, label, glyph, isOn) => `
        <button class="state-row${isOn ? ' is-on' : ''}" type="button"
                data-param="${key}" data-value="${esc(value)}">${icon(glyph, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></button>`;
    const moneyRow = ({ code, symbol, name }) => `
        <button class="money-row${code === currency ? ' is-on' : ''}" type="button"
                data-region-currency="${code}"><span class="money-sym">${esc(symbol)}</span><span>${esc(name)}</span></button>`;
    return `
        <div class="sheet-scrim" data-region-close></div>
        <aside class="sheet" id="market-region" aria-label="Filters, region and language">
            <div class="sheet-head">
                <p class="sheet-title">Filter the board</p>
                <button class="icon-btn sheet-close" type="button" data-region-close
                        aria-label="Close the filters">${icon('x')}</button>
            </div>
            <div class="sheet-body">
                <section class="sheet-sec">
                    <p class="sheet-label">What you are looking for</p>
                    <div class="pick-list">
                        ${KINDS.map(([value, label, glyph]) =>
        pick('kind', value, label, glyph, kind === value)).join('')}
                    </div>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Show listings from</p>
                    <p class="sheet-static">${icon('globe', { class: 'mk-ico-sm' })}Nigeria — every shop on this board is here</p>
                    <label class="state-search">
                        ${icon('search', { class: 'mk-ico-sm' })}
                        <input class="input" type="search" placeholder="Search a state" aria-label="Search the state list"
                            data-state-filter autocomplete="off">
                    </label>
                    <div class="state-list" data-state-list>
                        ${pick('state', '', 'All Nigeria', 'layout-grid', !region)}
                        ${NIGERIAN_STATES.map(stateRow).join('')}
                    </div>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Highest price</p>
                    <input class="input" type="number" min="0" step="500" placeholder="No limit"
                        value="${esc(max)}" aria-label="Maximum price in naira" data-region-max>
                    <p class="sheet-note">A limit hides anything priced above it. A shop that wrote
                        "price on request" gave no number, so it is hidden by a limit rather than guessed at.</p>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Order the listings by</p>
                    <div class="pick-list">
                        ${SORTS.map(([value, label, glyph]) =>
        pick('sort', value === 'newest' ? '' : value, label, glyph, sort === value)).join('')}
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
            <div class="sheet-foot">
                ${active
                    ? '<button class="btn btn-sm btn-ghost" type="button" data-clear-filters>Clear all filters</button>'
                    : '<span class="sheet-note">Nothing is filtered right now.</span>'}
            </div>
        </aside>`;
}

/* ---------- The board's own way in ---------- */

/* A field you can type into and the one switch that changes what the list holds, sitting on the page
   rather than on the bar: the bar is a band of identity and three switches, and a field wide enough
   to be worth typing in would have made it two things at once. This is also the row the old
   "See everything" link used to occupy, which asked for a click to reach a search box instead of being
   one. The term comes back from the address so a shared results link still shows what was searched.
   Filter leads and the field runs to the right edge of it, because narrowing comes before searching:
   you decide what kind of thing you want, then say what it is.

   `aria-expanded` starts false and is written by the same [data-region-toggle] switch the bar used, so
   the sheet cannot disagree with the button that opens it. */
export function boardFind() {
    const params = new URLSearchParams(window.location.search);
    const filters = [params.get('state') || getRegion() || '', params.get('kind'), params.get('max'),
        params.get('sort') && params.get('sort') !== 'newest' ? 'ordered' : ''].filter(Boolean).length;
    return `
        <div class="board-find">
            <button class="icon-btn filter-btn" type="button" data-region-toggle
                    aria-expanded="false" aria-controls="market-region"
                    aria-label="Filters${filters ? `, ${filters} active` : ''}">${icon('filter')}<span class="btn-label">Filter</span>${filters
                        ? `<span class="btn-count" aria-hidden="true">${filters}</span>` : ''}</button>
            <form class="search-form" action="/search" method="get">
                <span class="search-lead">${icon('search')}</span>
                <input class="search-input" type="search" name="q"
                    value="${esc(params.get('q') || '')}" placeholder="What are you looking for?"
                    aria-label="Search the board" autocomplete="off">
                <button class="search-go" type="submit">${icon('search', { class: 'mk-ico-sm' })}<span>Search</span></button>
            </form>
        </div>`;
}

/* ---------- The search modal ---------- */

/* A buyer asks for search and gets a panel in the middle of the page: the field is the widest thing in
   it, the busiest departments sit under it, and the board behind the scrim is visibly still there, so
   closing is understood without looking for a button. It is painted on <body> rather than left in the
   bar because the bar blurs, and a blurred ancestor is the box a fixed panel is measured against — a
   modal inside the bar would be centred on the bar. */
export function findModal(query) {
    return `
        <div class="find-scrim" data-search-close></div>
        <div class="find-modal" id="market-find" role="dialog" aria-modal="true" aria-label="Search the marketplace">
            <div class="find-head">
                <p class="find-title">Search the board</p>
                <button class="icon-btn find-close" type="button" data-search-close
                        aria-label="Close search">${icon('x')}</button>
            </div>
            <form class="search-form" id="market-search" action="/search" method="get">
                <span class="search-lead">${icon('search')}</span>
                <input class="search-input" type="search" name="q" value="${esc(query)}"
                    placeholder="What are you looking for?" aria-label="Search the marketplace" autocomplete="off">
                <button class="search-go" type="submit">${icon('search', { class: 'mk-ico-sm' })}<span>Search</span></button>
            </form>
            <div class="find-hot" data-hot></div>
        </div>`;
}

/* Temu floats a tab that follows you down the page; this one carries the list rather than the help,
   because help is now two clicks deep in a panel a buyer has already opened once, while the shortlist is
   the thing you are building as you scroll. It wears the same bookmark as a card's keep button, because
   that is exactly what it opens — a basket would promise a checkout this board does not have. The count
   only appears when there is one — a zero on a button advertises an empty feature. */
export function cartFab() {
    const count = shortlistCount();
    return `
        <a class="cart-fab" href="/shortlist" title="Your shortlist"
           aria-label="Your shortlist${count ? `, ${count} kept` : ''}">
            ${icon('bookmark')}${count ? `<span class="cart-count" aria-hidden="true">${count > 99 ? '99+' : count}</span>` : ''}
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
