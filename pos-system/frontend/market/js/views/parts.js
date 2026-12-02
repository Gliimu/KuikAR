// parts.js
// Markup shared by the marketplace pages.

import { esc, priceLabel, place, timeAgo, initials } from '../format.js?v=18';

export function listingCard(listing) {
    const photo = firstImage(listing);
    const shop = listing.marketplace_vendors || {};
    return `
        <a class="listing" href="/l/${esc(listing.id)}">
            <div class="listing-photo">
                ${photo
                    ? `<img src="${esc(photo)}" alt="" loading="lazy">`
                    : `<span class="placeholder">${esc(initials(shop.shop_name || listing.title))}</span>`}
            </div>
            <div class="listing-body">
                <p class="listing-price">${esc(priceLabel(listing))}</p>
                <p class="listing-title">${esc(listing.title)}</p>
                <p class="listing-meta">${esc(shop.shop_name || 'Kuikar shop')} &middot; ${esc(place(listing))}</p>
                <p class="listing-meta">${esc(timeAgo(listing.created_at))}${listing.kind === 'service' ? ' &middot; service' : ''}</p>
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
        <nav class="chips" aria-label="Categories">
            <a class="chip${!activeSlug ? ' is-active' : ''}" href="/">All</a>
            ${categories.map(cat => `<a class="chip${cat.slug === activeSlug ? ' is-active' : ''}" href="${link(cat)}">${esc(cat.name)}</a>`).join('')}
        </nav>`;
}

export function errorBox(message) {
    return `<div class="notice notice-warn">${esc(message)}</div>`;
}

export function emptyBox(title, body, action = '') {
    return `
        <div class="empty">
            <h3>${esc(title)}</h3>
            <p>${esc(body)}</p>
            ${action}
        </div>`;
}

export function verifiedPill() {
    return '<span class="pill pill-verified">Verified shop</span>';
}
