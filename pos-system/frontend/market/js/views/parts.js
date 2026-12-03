// parts.js
// Markup shared by the marketplace pages.

import { esc, priceLabel, place, timeAgo, initials } from '../format.js?v=28';
import { icon } from '../icons.js?v=28';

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

export function chips(categories, activeSlug) {
    const link = cat => `/c/${esc(cat.slug)}`;
    return `
        <nav class="chips" id="market-chips" aria-label="Categories">
            <a class="chip${!activeSlug ? ' is-active' : ''}" href="/">${icon('layout-grid', { class: 'mk-ico-sm' })}All</a>
            ${categories.map(cat => `<a class="chip${cat.slug === activeSlug ? ' is-active' : ''}" href="${link(cat)}">${esc(cat.name)}</a>`).join('')}
        </nav>`;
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
