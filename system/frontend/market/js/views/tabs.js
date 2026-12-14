// tabs.js
// The six places a vendor can go from their own dashboard.

import { icon } from '../icons.js?v=115';

export function tabs(active) {
    const item = (href, key, label, glyph) =>
        `<a class="tab${key === active ? ' is-active' : ''}" href="${href}">${icon(glyph, { class: 'mk-ico-sm' })}${label}</a>`;
    return `
        <nav class="tabs">
            ${item('/dashboard', 'listings', 'My listings', 'package')}
            ${item('/dashboard/orders', 'orders', 'Orders', 'truck')}
            ${item('/dashboard/enquiries', 'enquiries', 'Buyer enquiries', 'inbox')}
            ${item('/dashboard/chats', 'chats', 'Shop chat', 'message-square')}
            ${item('/dashboard/shop', 'shop', 'Shop details', 'store')}
            ${item('/dashboard/plan', 'plan', 'Your plan', 'banknote')}
        </nav>`;
}
