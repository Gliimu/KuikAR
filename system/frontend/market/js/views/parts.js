// parts.js
// Markup shared by the marketplace pages: the cards a buyer scans, and the three
// overlays that belong to the bar rather than to any one page.

import { esc, priceLabel, place, timeAgo, initials, moneyNote, NIGERIAN_STATES } from '../format.js?v=181';
import { icon } from '../icons.js?v=181';
import { CURRENCIES, LANGUAGES, LANGUAGES_SOON, getCurrency, getRegion, ratesReady } from '../prefs.js?v=181';
import { isSaved, shortlistCount } from '../shortlist.js?v=181';
import { businessesOf, accountShopOf } from '../account.js?v=181';
import { noticePanel } from '../notices.js?v=181';
import { openChat, openOrderChat } from '../api.js?v=181';
import { go } from '../nav.js?v=181';
import { productOrigin } from '/js/utils/env.js?v=181';
import { accountDoors, SIGN_OUT_LABEL } from '/js/utils/account-menu.js?v=181';
import { editButton, editHint, orderedProducts } from '/landing/product-order.js?v=181';
import { productLabel } from '/landing/product-list.js?v=181';
import { isVideoUrl } from '../player.js?v=181';

/* A card is a whole target, so the anchor carries the frame and the words and the shortlist disc sits
   beside it rather than inside it — a button in a link is not something a browser or a screen reader
   can be asked to guess the meaning of. */
export function listingCard(listing) {
    const photo = firstImage(listing);
    const shop = listing.marketplace_vendors || {};
    const note = moneyNote(listing.price);
    // Nothing is pinned over the photograph. Whether the listing is a service, whether it carries a
    // clip, and whether it is one of KuikAR's own examples are all said on the listing page and on
    // the shop page, where there is room to say them properly; on the board a card is a picture, a
    // price and a name, because that is what a buyer is deciding on.
    // The same tick as the shop page, small enough for a card: one shield beside the name, and only
    // where the check has actually passed. An example shop never wears it.
    const verified = shop.identity_status === 'verified' && !isSample(shop)
        ? `<span class="verified-mark" title="Identity verified">${icon('shield-check')}</span>`
        : '';
    return `
        <div class="listing">
            <a class="listing-hit" href="/l/${esc(listing.id)}">
                <div class="listing-photo">
                    ${photo
                        ? `<img src="${esc(photo)}" alt="" loading="lazy">`
                        : `<span class="placeholder">${esc(initials(shop.shop_name || listing.title))}</span>
                           <span class="no-photo">${icon('camera', { class: 'mk-ico-sm' })}No photo</span>`}
                </div>
                <div class="listing-body">
                    <p class="listing-price"${note ? ` title="${esc(note)}"` : ''}>${esc(priceLabel(listing))}</p>
                    <p class="listing-title">${esc(listing.title)}</p>
                    <p class="listing-meta">${icon('store', { class: 'mk-ico-sm' })}${esc(shop.shop_name || 'KuikAR shop')}${verified}</p>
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

// A card is a still picture, so a listing whose only media is a video shows
// its placeholder rather than handing an <img> a .mp4.
export function firstImage(listing) {
    const images = Array.isArray(listing?.images) ? listing.images : parseImages(listing?.images);
    return images.find(url => url && !isVideoUrl(url)) || '';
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
    property: 'building-2',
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
    property: ['Land and plots', 'Duplex and bungalows', 'Flats and apartments to rent', 'Shortlet apartments', 'Offices and warehouses', 'Buildings for sale'],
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
   centre. This panel offers only the shop's own work — or, for a visitor, the doors to a
   shop. Support is not repeated here: the footer already carries it. Nothing here repeats
   what the page already gives: the board is searched from the field under the banner, and what you kept
   opens from the avatar on a phone — so the kept list is a row here rather than a fourth glyph in the
   bar, and the round tab on a wide screen needs no second mention. */

export function accountMenu(vendor, account) {
    const theme = document.documentElement.dataset.theme;
    const light = `<button class="theme-opt" type="button" data-theme-set="light"
            aria-pressed="${theme !== 'dark'}">${icon('sun', { class: 'mk-ico-sm' })}Day</button>`;
    const dark = `<button class="theme-opt" type="button" data-theme-set="dark"
            aria-pressed="${theme === 'dark'}">${icon('moon', { class: 'mk-ico-sm' })}Night</button>`;
    /* Three states, because a buyer with an account is not the same visitor as a shop or a stranger:
       the shop's column is its work, the buyer's is the two things an account is actually for, and a
       stranger gets the doors. No row repeats what the bar already holds — the board is searched from
       the strip, so that is not a link here either. A buyer who runs shops
       gets those as buttons first: one account is enough to walk into any of them. */
    const title = vendor ? 'Your shop' : account ? 'Your account' : 'Your visit';
    /* A door to the room you are already standing in reads as a bug, so no row in this panel may point at
       the address it is being opened on. The shortlist row has always removed itself for that reason; the
       rule now covers every row, and it runs on the trailing slash too because /dashboard/ and /dashboard
       are the same page to a reader. A button row — one with no address, which opens a shop the account
       owns — is an action rather than a place, so it always stays. */
    const here = window.location.pathname.replace(/\/+$/, '');
    const elsewhere = (rows) => rows.filter((row) => row[3] || (row[0] && row[0].replace(/\/+$/, '') !== here));
    // The shop that hangs off the account itself is opened by the same session, so its door is a
    // plain link; a business's shop needs the one-time handover and stays a button.
    const ownShop = account ? accountShopOf() : null;
    const owned = account
        ? (businessesOf() || []).filter(business => business.shop)
        : [];
    /* A shop that is signed in has one page now: /dashboard carries the shop's own plate with its controls
       on, and the same plate without them is the button inside it. A row for the buyer's address beside it
       would be two doors to one room, and the address is on the plate the moment you want to send it. */
    const shop = elsewhere(vendor
        ? [
            ['/dashboard', 'My shop', 'store'],
            ['/dashboard/orders', 'Shop orders', 'truck'],
            ['/dashboard/chats', 'Shop chat', 'message-square'],
            ['/dashboard/enquiries', 'Past enquiries', 'inbox'],
            ['/dashboard/new', 'Post a listing', 'plus'],
            ['/dashboard/shop', 'Shop details', 'pencil'],
            ['/dashboard/plan', 'Your plan', 'banknote']
        ]
        : account
            ? (ownShop ? [
                [`/shop/${ownShop.slug}`, `View your shop — ${ownShop.name}`, 'external-link'],
                ['/dashboard', 'Shop overview', 'layout-grid']
            ] : [])
                .concat(owned.map(business => ['', `Open ${business.shop.name}`, 'store', business.id]))
                .concat([
                    ['/orders', 'Your orders', 'package'],
                    ['/messages', 'Your messages', 'message-square'],
                    ['/start-selling', 'Open a shop', 'sparkles']
                ])
            : [
                ['/join', 'Create an account', 'user-plus'],
                ['/sign-in', 'Sign in', 'user'],
                ['/start-selling', 'Open a shop', 'sparkles']
            ]);
    // The bar's own product doors live in productsMenu(), not here: an account panel is the list of
    // things you can do as this shop or this person, and a switcher between the platform's tools is a
    // different kind of list that the reader should be able to find from every page, signed in or not.
    const row = ([href, label, glyph, businessId, away]) =>
        businessId
            ? `<button class="acct-link" type="button" data-open-shop="${esc(businessId)}">${icon(glyph, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></button>`
            : `<a class="acct-link" href="${href}"${away ? ' target="_blank" rel="noopener"' : ''}>${icon(glyph, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></a>`;

    /* The kept listings, which a phone reaches from here because the bar below 760px has three seats and
       the bookmark took one of them until now. The count is repeated from the avatar's bubble rather than
       invented here, so the two can never disagree; on the shortlist page itself the row is not drawn, for
       the same reason the round tab is not: a door to the room you are standing in reads as a bug. */
    const kept = shortlistCount();
    /* What is waiting, in words, at the top of the panel: the bar's bell says a thing arrived and this says
       what it was, so nobody has to hunt for where a number on a glyph came from. Filled by notices.js
       after the read returns — the panel is built before it, exactly as the badge is. */
    const notices = vendor || account ? noticePanel() : '';
    const onShortlist = window.location.pathname.replace(/\/+$/, '') === '/shortlist';
    const savedRow = onShortlist ? '' : `<a class="acct-link" href="/shortlist">${icon('bookmark', { class: 'mk-ico-sm' })}<span>Saved</span>${
        kept ? `<span class="acct-note">${kept > 99 ? '99+' : kept}</span>` : ''}</a>`;

    // A signed-in person sees their own face, name and handle at the top of the panel, the
    // same identity every KuIKAR product shows.
    const who = account ? `
        <div class="acct-who">
            ${account.avatar_url
                ? `<span class="acct-face"><img src="${esc(account.avatar_url)}" alt=""></span>`
                : `<span class="acct-face" aria-hidden="true">${esc(String(account.display_name || account.username || '?').trim().charAt(0).toUpperCase())}</span>`}
            <span class="acct-who-text">
                <strong>${esc(account.display_name || account.username)}</strong>
                <span>@${esc(account.username)}</span>
            </span>
        </div>` : '';

    /* The account's own doors, read from the same module the account hub's dropdown
       uses: the board and the hub are one sign-in, so a person who wants their name,
       their lights or their bill finds the same four words on either. They only appear
       for a person with an account — a shop's own login has none of its own. */
    const doors = account ? `<div class="acct-sep" role="presentation"></div>${
        accountDoors().map((door) => row([door.href, door.label, door.glyph, null, true])).join('')}` : '';

    // The saved region is readable here as one line, and it is all the foot holds: narrowing the board
    // happens on the Filter button under the banner, so this only says what the board is showing you.
    const chosen = getRegion() || 'Nigeria';
    // Leaving sits at the trailing edge of the foot, opposite the line that says where you are: the foot
    // is the panel's edge, and a door out of the panel belongs on an edge rather than under a list.
    const signOut = vendor || account
        ? `<a class="btn btn-sm btn-ghost acct-signout" href="/sign-out" data-reload>${icon('log-out', { class: 'mk-ico-sm' })}${SIGN_OUT_LABEL}</a>`
        : '';
    return `
        <div class="acct" id="market-account" aria-label="Account">
            <div class="acct-col">
                ${who}${notices}
                <p class="acct-title">${title}</p>
                ${shop.map(row).join('')}${savedRow}${doors}
            </div>
            <div class="theme-set">
                <p class="theme-set-label">Lights</p>
                ${light}
                ${dark}
            </div>
            <div class="acct-foot">
                <span class="acct-region">${icon('globe', { class: 'mk-ico-sm' })}${esc(chosen)} · English · ${esc(CURRENCIES.find(c => c.code === getCurrency()).symbol)}</span>
                ${signOut}
            </div>
        </div>`;
}

/* The one way between KuikAR products. The list is the landing page's own catalogue, imported rather than
   copied, so a product renamed or added appears here and on every clay header at the same time. A tile goes
   to the product's live host where it has one and to its page at kuikar.com otherwise, which is where a
   buyer learns what is planned; the product you are standing in is marked and links to this board's own home
   instead of out and back again. The pen beside the cross hands the order to whoever is using it,
   which landing/product-order.js keeps and draws. */
const PRODUCT_HOSTS = {
    Market: 'shop',
    Terminal: 'pos',
    'Job board': 'jobs',
    Advertising: 'ads',
    Shorten: 'shorten',
    Earn: 'earn',
    Account: 'account',
    Payments: 'pay',
    Record: 'record',
    Team: 'team',
    Nav: 'nav',
    Delivery: 'ship'
};

/* Every name above has a hostname that answers, which is the rule this list is held to: a tile that points at
   an address Cloudflare has no record for is a button that goes nowhere, so Nav waited here for its host while
   the product was being built. Delivery waited for the same reason and joined the day
   ship.kuikar.com began answering: a tile is a promise that an address opens. */

/* The switch that opens productsMenu(). Nine dots, which is the mark every clay header already uses for
   the same list, so the thing that says "the rest of KuikAR" looks the same on the four pages that offer
   it. Its `aria-expanded` starts from the class on <html>, which is the same answer the other bar
   switches give when the header is rebuilt around a panel that was left open.
   It carries no word: the row it sits in has three controls, two of them glyphs, and the dots already mean
   "the other KuikAR tools" wherever they appear. The name stays in the label and the tooltip. */
export function productsToggle(id = 'market-products') {
    const dots = [5, 12, 19].flatMap(y => [5, 12, 19].map(x => `<circle cx="${x}" cy="${y}" r="1.85"/>`)).join('');
    return `<button class="icon-btn prods-btn" type="button" data-products-toggle
            aria-expanded="${document.documentElement.classList.contains('show-products')}"
            aria-controls="${id}"
            aria-label="KuikAR products" title="KuikAR products"><svg class="prods-glyph" viewBox="0 0 24 24" fill="currentColor"
            aria-hidden="true">${dots}</svg></button>`;
}

export function productsMenu(here, id = 'market-products') {
    const tile = (product) => {
        const current = product.name === here;
        const host = PRODUCT_HOSTS[product.name];
        const href = current ? '/' : host ? productOrigin(host) : product.href;
        return `<a class="prod-tile" href="${href}" data-product="${esc(product.name)}"${current ? ' aria-current="page"' : ''}>`
            + `${product.svg}<span>${esc(productLabel(product.name))}</span></a>`;
    };
    return `
        <div class="prods" id="${id}" aria-label="KuikAR products">
            <div class="prods-head">
                <p class="prods-title">Products</p>
                <div class="prods-acts">
                    ${editButton()}
                    <button class="prods-close" type="button" data-products-close
                            aria-label="Close products menu">${icon('x')}</button>
                </div>
            </div>
            ${editHint()}
            <div class="prods-grid">${orderedProducts().map(tile).join('')}</div>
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

/* ---------- The board's two switches, on the bar ---------- */

/* The two switches that change what the list holds, back on the bar where a buyer looks for them before
   reading anything: the departments first, because picking one is how most people start, and the filter
   beside it because narrowing is the same job done from the other end. A hairline divides the pair, so the
   row reads as two separate switches rather than one long label. They wear the bar's ink like everything
   else up there — quiet until you are on them, then amber — and the count of filters that have brought
   something back is the one fill the bar carries.

   Both `aria-expanded` values start false and are written by the same [data-drawer-toggle] and
   [data-region-toggle] switches the panels are keyed to, so a panel cannot disagree with the button that
   opens it. Exactly one of each exists in the document: setOpen styles the first node it finds, so a
   control is moved with CSS rather than duplicated. */
/* The filters the bar's sheet can set, read the way the sheet reads them: the page you are looking at
   wins over the saved area, and ordering newest first is how the board arrives anyway, so neither of
   those two is a narrowing. */
function activeFilters() {
    const params = new URLSearchParams(window.location.search);
    return [
        params.get('state') || getRegion() || '',
        params.get('kind') || '',
        params.get('max') || '',
        params.get('sort') && params.get('sort') !== 'newest' ? 'ordered' : ''
    ].filter(Boolean);
}

/* A marker on the Filter switch says "this narrowing is on", and it is worth wearing only when there is
   something behind it: a badge on a filter that emptied the board advertises a dead end. So the number
   waits for a board to be read — noteBoardResults is what a page calls when it knows what the listing
   read returned — and it is proved against the address it was read from. Change one switch, and the
   mark goes until the new list lands. Both boards that wear this bar read and note through one proof;
   each registers the filters it owns, so neither can print a count it has not seen results for. */
let proof = { key: '', items: 0 };
let countOnBar = () => 0;

function boardKey() { return `${window.location.pathname}${window.location.search}|${getRegion()}`; }

export function noteBoardResults(items) {
    proof = { key: boardKey(), items: Number(items) || 0 };
    paintFilterCount();
}

export function resultsProved() { return proof.items > 0 && proof.key === boardKey(); }

export function onBoardCount(count) { countOnBar = count; }

function filterCount() { return resultsProved() ? activeFilters().length : 0; }

// The bar is rebuilt on every route, so the badge has two ways of being drawn: inside the button when
// the bar is made, and onto the button that already exists when a board finishes loading under it.
function paintFilterCount() {
    const btn = document.querySelector('.filter-btn');
    if (!btn) return;
    const count = countOnBar();
    const badge = btn.querySelector('.btn-count');
    if (!count) {
        if (badge) badge.remove();
    } else if (badge) {
        badge.textContent = count;
    } else {
        const mark = document.createElement('span');
        mark.className = 'btn-count';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = count;
        btn.appendChild(mark);
    }
    btn.setAttribute('aria-label', count ? `Filters, ${count} active` : 'Filters');
}

export function headFind() {
    onBoardCount(filterCount);
    const filters = filterCount();
    return `
        <div class="head-find" role="group" aria-label="Ways to narrow the board">
            <button class="icon-btn drawer-btn" type="button" data-drawer-toggle
                    aria-expanded="false" aria-controls="market-drawer"
                    aria-label="Categories">${icon('drawer')}<span class="btn-label">Categories</span></button>
            <button class="icon-btn filter-btn" type="button" data-region-toggle
                    aria-expanded="false" aria-controls="market-region"
                    aria-label="${filters ? `Filters, ${filters} active` : 'Filters'}">${icon('filter')}<span class="btn-label">Filter</span>${filters
                        ? `<span class="btn-count" aria-hidden="true">${filters}</span>` : ''}</button>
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
        <div class="find-modal" id="market-find" role="dialog" aria-modal="true" aria-label="Search the market">
            <div class="find-head">
                <p class="find-title">Search the board</p>
                <button class="icon-btn find-close" type="button" data-search-close
                        aria-label="Close search">${icon('x')}</button>
            </div>
            <form class="search-form" id="market-search" action="/search" method="get">
                <span class="search-lead">${icon('search')}</span>
                <input class="search-input" type="search" name="q" value="${esc(query)}"
                    placeholder="What are you looking for?" aria-label="Search the market" autocomplete="off">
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

/* A Postgres error names the table or column it could not find. That is a sentence no buyer can act on,
   and it hands a stranger the shape of the database, so the board shows the plain words instead while the
   real message stays in the console for whoever is reading the site. A message written by the backend for
   a person — "Say which shop you mean" — has none of those words in it and passes straight through. */
export function readError(error, fallback) {
    const message = String(error?.message || '');
    if (/column|relation|table|view|schema cache|does not exist|permission denied/i.test(message)) {
        console.error('[kuikar]', message);
        return fallback;
    }
    return message || fallback;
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

/* ---------- What a shop is allowed to claim about itself ---------- */

/* The board is young and the two shops on it were written by KuikAR, not applied
   for. Saying so is not a confession: a buyer who finds out on their own that a
   "verified" seller was never a seller stops believing the label as well as the
   listing. `is_demo` comes from the shop row (migration 021), so a listing inherits
   the honest word from the only place that knows it, and a real shop that replaces a
   sample needs its flag lifted in the console rather than new markup. */
const SAMPLE_TITLE = 'An example shop KuikAR wrote to show the board working. Nobody is selling this.';

export function isSample(shop) {
    return !!shop?.is_demo;
}

/* The tick means one thing and it means it exactly: the owner matched a selfie
   to a government identity number. It is not an inspection of goods, and the
   support page says so in those words, so the pill may not say more than that.
   A shop opens the moment it is written, so until the check passes it is simply
   new; the board never dresses an unchecked shop as an approved one. */
export function shopPill(shop) {
    if (isSample(shop)) {
        return `<span class="pill pill-demo" title="${esc(SAMPLE_TITLE)}">${icon('info', { class: 'mk-ico-sm' })}Example shop</span>`;
    }
    if (shop?.identity_status === 'verified') {
        return `<span class="pill pill-verified">${icon('shield-check', { class: 'mk-ico-sm' })}Identity verified</span>`;
    }
    if (shop?.identity_status === 'rejected') {
        return `<span class="pill pill-warn">${icon('triangle-alert', { class: 'mk-ico-sm' })}Not verified</span>`;
    }
    if (shop?.identity_status === 'none' || shop?.identity_status === 'pending') {
        return `<span class="pill pill-new">${icon('sparkles', { class: 'mk-ico-sm' })}New shop</span>`;
    }
    return '';
}

export function sampleNote(what = 'listing') {
    return `
        <p class="notice notice-trust">
            ${icon('info', { class: 'mk-ico-sm' })}
            <strong>An example, not an offer.</strong> KuikAR wrote this ${esc(what)} to show what the board
            looks like. Nobody is selling anything here, so there is nothing to message and no number to
            call — the shop, the price and the phone line in it are all made up.
        </p>`;
}

/* ---------- Talking to a shop ---------- */

/* The shop's own published lines. A buyer who would rather not sign in — or who
   simply prefers a phone — has these, which is why the board stopped asking for a
   buyer's contact details: the shop is the one that leaves a way back. An example
   shop's numbers are invented, so a sample prints none of them; a stranger must
   never be dialled toward a real line by art. */
export function shopContact(shop, { owner = false } = {}) {
    if (isSample(shop)) return '';
    const phone = String(shop?.phone || '').trim();
    const email = String(shop?.email || '').trim();
    const rows = [];
    if (phone) {
        rows.push(`<a class="btn btn-sm" href="tel:${esc(phone.replace(/[^0-9+]/g, ''))}">${icon('phone', { class: 'mk-ico-sm' })}Call ${esc(phone)}</a>`);
    }
    if (email) {
        rows.push(`<a class="btn btn-sm btn-ghost" href="mailto:${esc(email)}">${icon('mail', { class: 'mk-ico-sm' })}Email ${esc(email)}</a>`);
    }
    if (!rows.length) return '';
    return `
        <div class="shop-contact">
            <p class="shop-contact-row">${rows.join('')}</p>
            <p class="small muted">${icon('info', { class: 'mk-ico-sm' })}${owner
                ? 'These are the lines buyers dial from your shop page. Change them in Shop details.'
                : 'This is the shop&rsquo;s own line, not KuikAR&rsquo;s. The shop answers it itself.'}</p>
        </div>`;
}

/* The single ask door. A signed-in buyer gets a thread; anyone else is sent to the
   free account first, with the page they were on in `next` so the board hands them
   back to the same item. Chat needs two accounts because the conversation belongs
   to a person, and a message left by a stranger has nowhere to be replied to. */
export function chatDoor({
    vendorId,
    listingId = '',
    listingTitle = '',
    label = 'Ask the shop',
    className = 'btn btn-primary',
    signedIn = false
}) {
    if (String(vendorId || '').length !== 36) return '';
    return `
        <p class="door-row">
            <button class="${className}" type="button"
                    data-chat-vendor="${esc(vendorId)}" data-chat-listing="${esc(listingId)}"
                    data-chat-title="${esc(listingTitle)}" data-chat-next="${esc(window.location.pathname)}"
                    ${signedIn ? '' : 'data-chat-join="1"'}>
                ${icon('message-square', { class: 'mk-ico-sm' })}${esc(label)}
            </button>
            <span class="small muted" data-chat-state></span>
        </p>`;
}

/* One listener for every door a page drew, so a view never re-attaches after an
   in-place refresh. The database opens the thread and knows who is asking. */
export function wireChatDoors(root = document) {
    root.querySelectorAll('[data-chat-vendor]').forEach(button => {
        if (button.dataset.chatWired) return;
        button.dataset.chatWired = '1';
        const state = button.parentElement?.querySelector('[data-chat-state]') || null;
        button.addEventListener('click', async () => {
            if (button.dataset.chatJoin) {
                go(`/join?next=${encodeURIComponent(button.dataset.chatNext || '/')}`);
                return;
            }
            button.disabled = true;
            if (state) state.textContent = 'Opening the chat…';
            try {
                const chatId = await openChat(
                    button.dataset.chatVendor,
                    button.dataset.chatListing || null,
                    button.dataset.chatTitle || null
                );
                go(`/chat/${chatId}`);
            } catch (error) {
                button.disabled = false;
                if (state) state.textContent = error.message || 'The chat could not be opened.';
            }
        });
    });
}

/* The order is the one place a shop needs the buyer's number: a delivery has to be
   phoned. Since a buyer no longer leaves one, the shop's door is a thread on that
   order, opened by the shop side. A buyer who did share a number keeps the call link
   beside it. */
export function orderChatDoor(orderId, label = 'Message the buyer') {
    return `<button class="btn btn-sm" type="button" data-order-chat="${esc(orderId)}">
        ${icon('message-square', { class: 'mk-ico-sm' })}${esc(label)}
    </button>`;
}

/* An order the board sealed carries the Records reference it was witnessed under (064). Both
   sides are shown the same code, because the witness is of the order itself — the shop that is
   later asked what a buyer ordered re-derives it from its own rows, and does not need the
   buyer's screenshot. Nothing is printed when no seal was written. */
export function orderSealLine(order) {
    const code = order?.proof_code || order?.proof;
    if (!code) return '';
    return `<p class="small muted">${icon('shield-check', { class: 'mk-ico-sm' })}KuikAR sealed these lines as the
        order was written, under reference
        <a href="https://record.kuikar.com/${encodeURIComponent(code)}" target="_blank" rel="noopener">${esc(code)}</a></p>`;
}

export function wireOrderChats(root = document) {
    if (root.dataset.orderChatsWired) return;
    root.dataset.orderChatsWired = '1';
    root.addEventListener('click', async event => {
        const button = event.target.closest('[data-order-chat]');
        if (!button) return;
        button.disabled = true;
        try {
            const chatId = await openOrderChat(button.dataset.orderChat);
            go(`/chat/${chatId}`);
        } catch (error) {
            button.disabled = false;
            let note = button.nextElementSibling;
            if (!note || !note.matches('[data-order-chat-state]')) {
                button.insertAdjacentHTML('afterend', '<span class="small muted" data-order-chat-state></span>');
                note = button.nextElementSibling;
            }
            note.textContent = error.message || 'The chat could not be opened.';
        }
    });
}

/* ---------- Telling KuikAR something is wrong ---------- */

/* The words match the database: a report lands in the moderation queue (migration
   021) where a person reads it, and it is not a message to the shop. Saying that
   plainly is what stops a buyer waiting for a reply that will never come. */
const REPORT_REASONS = [
    ['fake', 'A scam, or the item is not real'],
    ['dead', 'Already sold, or never available'],
    ['price', 'The price is not what it seems'],
    ['prohibited', 'Something not allowed on this board'],
    ['offensive', 'Offensive, abusive, or dishonest messages'],
    ['other', 'Something else']
];

/* One button, two subjects: pressed under a listing it reports that listing, pressed on a shop page it
   reports the shop. A report always names the thing it is about, because a queue that has to ask
   "which one?" is a queue that answers a day later. */
export function reportButton({ listingId = '', listingTitle = '', shopSlug = '', shopName = '', primary = false } = {}) {
    const about = listingId ? 'this listing' : shopSlug ? 'this shop' : 'a shop or a listing';
    return `
        <button class="btn btn-sm ${primary ? 'btn-primary' : 'btn-ghost'} report-btn" type="button" data-report
                data-listing="${esc(listingId)}" data-title="${esc(listingTitle)}"
                data-shop="${esc(shopSlug)}" data-shop-name="${esc(shopName)}"
                aria-expanded="false" aria-controls="market-report-box">
            ${icon('triangle-alert', { class: 'mk-ico-sm' })}Report ${about}
        </button>`;
}

/* `about` only appears when the sheet was opened with nothing in hand — a reader who has a shop name or a
   link they were sent rather than the listing they are standing on. main.js reads a /l/<id> out of it as a
   listing, and treats anything else as a shop handle. */
export function reportSheet({ listingId = '', listingTitle = '', shopSlug = '', shopName = '' } = {}) {
    const subject = [listingTitle, shopName].filter(Boolean).join(' — ');
    return `
        <div class="report-scrim" data-report-close></div>
        <div class="report" id="market-report-box" role="dialog" aria-modal="true" aria-labelledby="report-title">
            <div class="find-head">
                <p class="find-title" id="report-title">Report to KuikAR</p>
                <button class="icon-btn find-close" type="button" data-report-close
                        aria-label="Close the report">${icon('x')}</button>
            </div>
            <!-- Both the subject line and the free-text field live inside the form: the send reads the
                 answer out of FormData, so a field left outside would never reach the report. -->
            <form id="market-report" class="report-form"
                  data-listing="${esc(listingId)}" data-shop="${esc(shopSlug)}">
                ${subject
                    ? `<p class="report-subject">${icon('package', { class: 'mk-ico-sm' })}<span>About</span> ${esc(subject)}</p>`
                    : `<label class="field">Which shop or listing
                            <input class="input" name="about" maxlength="200" autocomplete="off"
                                placeholder="The shop name, or a listing link that starts with /l/">
                        </label>`}
                <p class="report-label">What is wrong?</p>
                <div class="report-reasons">
                    ${REPORT_REASONS.map(([value, label], i) => `
                        <label class="report-reason">
                            <input type="radio" name="reason" value="${value}"${i === 0 ? ' required' : ''}>
                            <span>${esc(label)}</span>
                        </label>`).join('')}
                </div>
                <label class="field">Say more, if you want
                    <textarea class="input box" name="note" maxlength="1000"
                        placeholder="What did the shop say or ask for? Money asked for before an item is seen is the detail that matters."></textarea>
                </label>
                <div class="report-two">
                    <label class="field">Your name
                        <input class="input" name="name" maxlength="80" autocomplete="name" placeholder="Optional">
                    </label>
                    <label class="field">How to reach you
                        <input class="input" name="contact" maxlength="120" autocomplete="email" placeholder="Optional — only if you want an answer">
                    </label>
                </div>
                <div class="honeypot" aria-hidden="true">
                    <label>Leave this empty<input type="text" name="company_website" tabindex="-1" autocomplete="off"></label>
                </div>
                <p class="report-fact">
                    ${icon('info', { class: 'mk-ico-sm' })}
                    This goes to KuikAR, not to the shop. A person reads every report and can take a
                    listing down or put a shop on hold. KuikAR cannot refund money you paid a shop
                    directly, and nothing here opens a chat with the seller.
                </p>
                <div class="form-actions">
                    <button class="btn btn-primary" type="submit">${icon('send', { class: 'mk-ico-sm' })}Send report</button>
                    <span class="small muted" id="report-state"></span>
                </div>
            </form>
        </div>`;
}

/* Standing safety line. Worded for what is true today: KuikAR is not in the
   payment path yet, so the buyer pays the shop and only after seeing the item.
   The delivery and consignment phase has to revisit every sentence here. */
export function safetyStrip() {
    return `
        <p class="safety-strip">
            ${icon('shield-check')}
            <span><strong>KuikAR does not take payment here.</strong> Agree the price with the shop,
            see the item, then pay the shop directly.</span>
        </p>`;
}

/* The pictures of a surface that belongs to a business are copies of the brand set once at
   account.kuikar.com, which is mirrored onto the till, this board and the hiring page together. The chooser
   therefore lives there: a picker left here would put a picture on this one surface, and the owner would be
   back to uploading the same logo three times to see it in one place. A surface with no business behind it —
   a shop that applied to the board directly — keeps its own editor, because nothing else has it. */
export function hubBrandNote(what = 'picture') {
    return `
        <p class="small muted brand-hub-note">
            ${icon('external-link', { class: 'mk-ico-sm' })}Your ${what} is set once for all your KuikAR tools on
            your account page, which is also what a phone shows when a buyer adds this to a Home Screen.
            <a href="https://account.kuikar.com">Change it there</a>.
        </p>`;
}
