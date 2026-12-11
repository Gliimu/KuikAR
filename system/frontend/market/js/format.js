// format.js
// Shared text rules for the marketplace. Everything a vendor types is escaped
// here before it reaches innerHTML, because listings, shop names and buyer
// messages are all written by strangers.
//
// Money is the one thing on this board that a reader's device can change (prefs.js holds
// the choice), so every price on the page is written by money() and nothing else.

import { currencyOf, getCurrency, rateFor, ratesWhen } from './prefs.js?v=103';

export function esc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function naira(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return '';
    return '₦' + n.toLocaleString('en-NG', { maximumFractionDigits: 0 });
}

// A price in the money the reader asked for. Until a rate has actually arrived the board
// answers in naira, because a made-up number under a dollar sign is worse than a foreign
// one under a naira sign.
export function money(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return '';
    const code = getCurrency();
    if (code === 'NGN') return naira(n);
    const rate = rateFor(code);
    if (!rate) return naira(n);
    const { symbol, group } = currencyOf(code);
    const value = n * rate;
    const decimals = value >= 1000 ? 0 : 2;
    return symbol + value.toLocaleString(group, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

// The naira figure stays reachable: a tooltip on any converted price, and nothing at all
// when the board is already speaking naira.
export function moneyNote(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n) || getCurrency() === 'NGN' || !rateFor(getCurrency())) return '';
    return `${naira(n)} — the price on the listing, shown in ${currencyOf(getCurrency()).name} at the indicative rate of ${ratesWhen()}.`;
}

// On the page where a buyer decides, the naira amount is not a footnote: a shop is paid that
// number, so it is printed under the reading aid rather than hidden behind a hover.
export function moneyPlain(listing) {
    const note = moneyNote(listing?.price);
    if (!note || listing.price_type === 'on_request') return '';
    return `${naira(listing.price)} is the price on this listing — the shop is paid naira.`;
}

// Three price intentions, one label. A buyer should never read "₦0" as free.
export function priceLabel(listing) {
    if (!listing) return '';
    if (listing.price_type === 'on_request') return 'Price on request';
    if (listing.price_type === 'negotiable') return `${money(listing.price)} negotiable`;
    return money(listing.price);
}

export function timeAgo(iso) {
    const then = new Date(iso).getTime();
    if (!Number.isFinite(then)) return '';
    const mins = Math.round((Date.now() - then) / 60000);
    if (mins < 60) return mins <= 1 ? 'just now' : `${mins} minutes ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
    const days = Math.round(hours / 24);
    if (days < 31) return days === 1 ? 'yesterday' : `${days} days ago`;
    return new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function place(listing) {
    const city = (listing?.city || '').trim();
    const state = (listing?.state || '').trim();
    if (city && state) return `${city}, ${state}`;
    return city || state || 'Nigeria';
}

// Initial letters for the photo-less card, so an empty gallery still reads as
// a shop rather than a broken image.
export function initials(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return 'K';
    return (words[0][0] + (words[1]?.[0] || '')).toUpperCase();
}

export const NIGERIAN_STATES = [
    'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno',
    'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT - Abuja', 'Gombe',
    'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
    'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto',
    'Taraba', 'Yobe', 'Zamfara'
];
