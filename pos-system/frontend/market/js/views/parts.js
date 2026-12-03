// parts.js
// Markup shared by the marketplace pages.

import { esc, priceLabel, place, timeAgo, initials } from '../format.js?v=33';
import { icon } from '../icons.js?v=33';

export function listingCard(listing) {
    const photo = firstImage(listing);
    const shop = listing.marketplace_vendors || {};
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
                <p class="listing-price">${esc(priceLabel(listing))}</p>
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
