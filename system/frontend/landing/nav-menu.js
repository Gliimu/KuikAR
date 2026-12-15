// nav-menu.js
// One Products menu for every clay page, shaped like a phone's app launcher:
// a grid button opens a panel of product tiles, each an icon with its name
// under it. Live products open their own host; planned ones stay visible but
// are labels rather than links, because a door that goes nowhere is worse
// than a quiet "Soon". The panel is built here once so every clay page agrees.

const ICON = (body) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const CHEVRONS = (x, y, scale) =>
    `<g transform="translate(${x} ${y}) scale(${scale})" stroke-width="4.2"><path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path></g>`;

const GROUPS = [
    {
        label: 'Open today',
        items: [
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
            }
        ]
    },
    {
        label: 'More tools',
        items: [
            {
                name: 'Advertising',
                href: 'https://ads.kuikar.com',
                note: 'Live',
                icon: 'icon-ads',
                svg: ICON(
                    '<path d="M14 6.6v10.8L5.9 13.8a1.6 1.6 0 0 1 0-3.2L14 6.6Z"></path>' +
                    '<path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"></path>' +
                    CHEVRONS(14.25, 7.56, 0.37)
                )
            },
            {
                name: 'Payments',
                note: 'Soon',
                summary: 'Take payment by link, QR or till. Money lands in your bank.',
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
                note: 'Soon',
                summary: 'Pickup from the till, with live tracking.',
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
                note: 'Soon',
                summary: 'Your people, meetings and expert advice.',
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
                note: 'Soon',
                summary: 'Business news in plain words.',
                icon: 'icon-blog',
                svg: ICON(
                    '<rect x="4.4" y="3.8" width="15.2" height="16.4" rx="2"></rect>' +
                    '<path d="M8.4 3.8v16.4"></path>' +
                    CHEVRONS(9.45, 7.96, 0.37)
                )
            },
            {
                name: 'Earn',
                note: 'Soon',
                summary: 'Share ads and links for pay. Rates agreed in writing.',
                icon: 'icon-earn',
                svg: ICON(
                    '<path d="M3.4 17.8l4.8-4.3 3.4 2.7 5.2-5.9"></path>' +
                    '<path d="M3.4 19.9h17"></path>' +
                    '<g transform="translate(10.6 9.5) rotate(-42) scale(0.37)" stroke-width="4.2"><path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path></g>'
                )
            }
        ]
    }
];

const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
};

function build() {
    const nav = document.querySelector('.nav');
    const links = nav?.querySelector('.nav-links');
    if (!nav || !links || links.querySelector('.nav-menu-btn')) return;

    const button = el('button', 'nav-menu-btn');
    button.type = 'button';
    button.id = 'nav-menu-btn';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', 'nav-menu');
    button.setAttribute('aria-label', 'Products menu');
    button.innerHTML = `<svg class="nav-menu-glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
        [5, 12, 19].flatMap((y) => [5, 12, 19].map((x) => `<circle cx="${x}" cy="${y}" r="1.85"/>`)).join('') +
        `</svg><span class="nav-menu-word">Products</span>`;

    const panel = el('div', 'nav-menu');
    panel.id = 'nav-menu';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'KuikAR products');

    const head = el('div', 'nav-menu-head');
    head.append(el('span', 'nav-menu-title', 'Products'));
    const close = el('button', 'nav-menu-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close products menu');
    head.append(close);
    panel.append(head);

    for (const group of GROUPS) {
        const section = el('section', 'nav-menu-group');
        section.append(el('h2', 'nav-menu-label', group.label));
        const grid = el('div', 'nav-menu-grid');
        for (const item of group.items) {
            const live = Boolean(item.href);
            const tile = el(live ? 'a' : 'div', `nav-tile${live ? '' : ' is-planned'}`);
            if (live) {
                tile.href = item.href;
            } else {
                tile.setAttribute('aria-disabled', 'true');
            }
            const icon = el('span', `card-icon ${item.icon}`);
            icon.setAttribute('aria-hidden', 'true');
            icon.innerHTML = item.svg;
            const words = el('span', 'nav-tile-words');
            words.append(el('span', 'nav-tile-name', item.name));
            if (item.summary) words.append(el('span', 'nav-tile-desc', item.summary));
            if (item.note) words.append(el('span', `nav-tile-note${live ? ' is-live' : ''}`, item.note));
            tile.append(icon, words);
            grid.append(tile);
        }
        section.append(grid);
        panel.append(section);
    }

    const login = links.querySelector('.nav-login');
    links.insertBefore(button, login || null);
    button.after(panel);

    const setOpen = (open) => {
        panel.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        if (open) panel.querySelector('.nav-tile')?.focus();
    };

    button.addEventListener('click', () => setOpen(panel.hidden));
    close.addEventListener('click', () => {
        setOpen(false);
        button.focus();
    });
    panel.addEventListener('click', (event) => {
        if (event.target.closest('a.nav-tile')) setOpen(false);
    });
    document.addEventListener('click', (event) => {
        if (panel.hidden) return;
        if (nav.contains(event.target)) return;
        setOpen(false);
    });
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || panel.hidden) return;
        setOpen(false);
        button.focus();
    });
}

build();
