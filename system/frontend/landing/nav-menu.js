// nav-menu.js
// One Products menu for every clay page except the landing, which shows the same
// products in its hero instead. A grid icon opens a panel of product tiles, each
// an icon with its name under it, in one plain list with no status notes. Every tile opens
// a product that operates, on that product's own host: the list stopped carrying tiles that
// described a tool instead of opening it, and kuikar.com/products/ went with them.

import { editButton, editHint, orderedProducts } from './product-order.js?v=176';
import { productLabel } from './product-list.js?v=176';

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
    button.title = 'Products';
    button.innerHTML = `<svg class="nav-menu-glyph" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">` +
        [5, 12, 19].flatMap((y) => [5, 12, 19].map((x) => `<circle cx="${x}" cy="${y}" r="1.85"/>`)).join('') +
        `</svg>`;

    const panel = el('div', 'nav-menu');
    panel.id = 'nav-menu';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'KuikAR products');

    const head = el('div', 'nav-menu-head');
    head.append(el('span', 'nav-menu-title', 'Products'));
    const acts = el('div', 'nav-menu-acts');
    acts.innerHTML = editButton();
    const close = el('button', 'nav-menu-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close products menu');
    acts.append(close);
    head.append(acts);
    panel.append(head);

    const hint = el('div');
    hint.innerHTML = editHint();
    panel.append(hint.firstElementChild);

    const grid = el('div', 'nav-menu-grid');
    for (const item of orderedProducts()) {
        const tile = el('a', 'nav-tile');
        tile.href = item.href;
        tile.dataset.product = item.name;
        const icon = el('span', `card-icon ${item.icon}`);
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML = item.svg;
        const words = el('span', 'nav-tile-words');
        words.append(el('span', 'nav-tile-name', productLabel(item.name)));
        tile.append(icon, words);
        grid.append(tile);
    }
    panel.append(grid);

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
