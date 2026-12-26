// product-list.js
// The one catalogue of KuikAR products: the header's Products menu on other clay
// pages and the grid shown in the landing hero both read this list, so a name,
// icon or link changes in one place.
//
// A product that answers on its own host is opened there. The four still only
// planned link to their brochure on kuikar.com, which says what they will be.

const ICON = (body) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const CHEVRONS = (x, y, scale) =>
    `<g transform="translate(${x} ${y}) scale(${scale})" stroke-width="4.2"><path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path></g>`;

/* The drawing a product wears, in one ink, wrapped for the caller's own sizing.
   A door in a header and the tile in the Products menu both read this, so the
   same product is never two different pictures on two pages. */
/* The catalogue keys on the short internal name: the reorder list, the host table
   and every mark are written against it. What a menu prints can be a phrase, so the
   two are kept apart here rather than renamed in place. */
const LABELS = {
    'POS / Terminal': 'POS',
    Market: 'Shop/Market'
};

export function productLabel(name) {
    return LABELS[name] || name;
}

export function productMark(name, cls) {
    const product = PRODUCTS.find((row) => row.name === name);
    return product ? `<span class="${cls}" aria-hidden="true">${product.svg}</span>` : '';
}

export const PRODUCTS = [
    {
        // Not a tool: this is where the person, their businesses and every setting
        // they own live, so the tile opens the hub itself rather than a page about it.
        // It leads the list because everything else on it is reached from there.
        name: 'Account',
        href: 'https://account.kuikar.com',
        icon: 'icon-account',
        svg: ICON(
            '<circle cx="9.4" cy="7.6" r="3.2"></circle>' +
            '<path d="M3.2 20.6v-1.5a6.2 6.2 0 0 1 6.2-6.2h.6a6.2 6.2 0 0 1 6.2 6.2v1.5"></path>' +
            CHEVRONS(14.6, 2.9, 0.34)
        )
    },
    {
        name: 'Market',
        href: 'https://shop.kuikar.com',
        icon: 'icon-market',
        svg: ICON(
            '<path d="M4.4 3.3h15.2l1.6 5.2H2.8Z"></path>' +
            '<path d="M2.8 8.5a3.07 3.07 0 0 0 6.13 0a3.07 3.07 0 0 0 6.14 0a3.07 3.07 0 0 0 6.13 0"></path>' +
            '<path d="M4.4 11.4v7.1a1.5 1.5 0 0 0 1.5 1.5h12.2a1.5 1.5 0 0 0 1.5-1.5v-7.1"></path>' +
            CHEVRONS(8.24, 11.86, 0.32)
        )
    },
    {
        name: 'POS / Terminal',
        href: 'https://pos.kuikar.com',
        icon: 'icon-pos',
        svg: ICON(
            '<path d="M6.6 3.6h10.8v15.6l-1.8-1.15-1.8 1.15-1.8-1.15-1.8 1.15-1.8-1.15-1.8 1.15V3.6Z"></path>' +
            CHEVRONS(7.65, 6.16, 0.37)
        )
    },
    {
        name: 'Shorten',
        href: 'https://shorten.kuikar.com',
        icon: 'icon-shorten',
        svg: ICON(
            '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>' +
            '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>' +
            '<g transform="translate(7.6 10.6) scale(0.3)" stroke-width="4.6"><path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path></g>'
        )
    },
    {
        name: 'Job board',
        href: 'https://jobs.kuikar.com',
        icon: 'icon-jobs',
        svg: ICON(
            '<circle cx="8.6" cy="6.5" r="3"></circle>' +
            '<path d="M2.7 20.6v-2.5a5.7 5.7 0 0 1 5.7-5.7h.4a5.7 5.7 0 0 1 5.7 5.7v2.5"></path>' +
            '<circle cx="17.5" cy="14.6" r="3.4"></circle>' +
            '<path d="M19.9 17.05 21.7 18.85"></path>' +
            CHEVRONS(13.9, 1.9, 0.37)
        )
    },
    {
        name: 'Advertising',
        href: 'https://ads.kuikar.com',
        icon: 'icon-ads',
        svg: ICON(
            '<path d="M14 6.6v10.8L5.9 13.8a1.6 1.6 0 0 1 0-3.2L14 6.6Z"></path>' +
            '<path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"></path>' +
            CHEVRONS(14.25, 7.56, 0.37)
        )
    },
    {
        name: 'Payments',
        href: 'https://pay.kuikar.com',
        icon: 'icon-pay',
        svg: ICON(
            '<path d="M3 9.8a2.2 2.2 0 0 1 2.2-2.2h13.6a2.2 2.2 0 0 1 2.2 2.2v5.6a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 15.4Z"></path>' +
            '<path d="M3 9.8V7.6a1.8 1.8 0 0 1 1.8-1.8h11.4"></path>' +
            '<circle cx="18.4" cy="12.6" r="0.9"></circle>' +
            CHEVRONS(5.85, 8.46, 0.37)
        )
    },
    {
        name: 'Delivery',
        href: 'https://kuikar.com/delivery',
        icon: 'icon-ship',
        svg: ICON(
            '<path d="M14.6 17.5V5.7a1.8 1.8 0 0 0-1.8-1.8H4.4a1.8 1.8 0 0 0-1.8 1.8v11.8"></path>' +
            '<path d="M15.6 17.5H9.4"></path>' +
            '<path d="M19.7 17.5h1.8a1 1 0 0 0 1-1v-3a1 1 0 0 0-.24-.64l-3.6-4.5a1 1 0 0 0-.78-.39H14.6"></path>' +
            '<circle cx="17.1" cy="17.9" r="1.6"></circle>' +
            '<circle cx="7.3" cy="17.9" r="1.6"></circle>' +
            CHEVRONS(4.2, 6.26, 0.37)
        )
    },
    {
        name: 'Team',
        href: 'https://kuikar.com/team',
        icon: 'icon-team',
        svg: ICON(
            '<g transform="translate(0.6 -0.1) scale(0.78)">' +
            '<path d="m21 3 1 11h-2"></path>' +
            '<path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"></path>' +
            '<path d="M3 4h8"></path>' +
            '<path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"></path>' +
            '<path d="m11 17 2 2a1 1 0 1 0 3-3"></path>' +
            '</g>' +
            CHEVRONS(16.9, 12.6, 0.37)
        )
    },
    {
        name: 'Blog',
        href: 'https://blog.kuikar.com',
        icon: 'icon-blog',
        svg: ICON(
            '<rect x="4.4" y="3.8" width="15.2" height="16.4" rx="2"></rect>' +
            '<path d="M8.4 3.8v16.4"></path>' +
            CHEVRONS(9.45, 7.96, 0.37)
        )
    },
    {
        name: 'Earn',
        href: 'https://earn.kuikar.com',
        icon: 'icon-earn',
        svg: ICON(
            '<path d="M3.4 17.8l4.8-4.3 3.4 2.7 5.2-5.9"></path>' +
            '<path d="M3.4 19.9h17"></path>' +
            '<g transform="translate(10.6 9.5) rotate(-42) scale(0.37)" stroke-width="4.2"><path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path></g>'
        )
    },
    {
        name: 'Nav',
        href: 'https://kuikar.com/nav',
        icon: 'icon-nav',
        svg: ICON(
            '<path d="M12 21.2c3.4-3.9 6.4-7.3 6.4-11.1a6.4 6.4 0 1 0-12.8 0c0 3.8 3 7.2 6.4 11.1Z"></path>' +
            CHEVRONS(8.9, 6.6, 0.34)
        )
    },
    {
        name: 'Record',
        href: 'https://kuikar.com/record',
        icon: 'icon-record',
        svg: ICON(
            '<rect x="4.4" y="3.6" width="15.2" height="16.8" rx="2"></rect>' +
            '<path d="M8 8.1h5.2"></path>' +
            '<path d="M8 11.5h3.2"></path>' +
            '<path d="M13.2 16.4v-1.8"></path>' +
            '<path d="M15.6 16.4v-3.4"></path>' +
            '<path d="M18 16.4v-4.8"></path>' +
            CHEVRONS(8.6, 13.1, 0.3)
        )
    }
];
