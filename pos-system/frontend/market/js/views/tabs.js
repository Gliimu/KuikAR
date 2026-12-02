// tabs.js
// The three places a vendor can go from their own dashboard.

export function tabs(active) {
    const item = (href, key, label) => `<a class="tab${key === active ? ' is-active' : ''}" href="${href}">${label}</a>`;
    return `
        <nav class="tabs">
            ${item('/dashboard', 'listings', 'My listings')}
            ${item('/dashboard/enquiries', 'enquiries', 'Buyer enquiries')}
            ${item('/dashboard/shop', 'shop', 'Shop details')}
        </nav>`;
}
