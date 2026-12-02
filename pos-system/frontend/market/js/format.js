// format.js
// Shared text rules for the marketplace. Everything a vendor types is escaped
// here before it reaches innerHTML, because listings, shop names and buyer
// messages are all written by strangers.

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

// Three price intentions, one label. A buyer should never read "₦0" as free.
export function priceLabel(listing) {
    if (!listing) return '';
    if (listing.price_type === 'on_request') return 'Price on request';
    if (listing.price_type === 'negotiable') return `${naira(listing.price)} negotiable`;
    return naira(listing.price);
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
