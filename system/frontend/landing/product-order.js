// product-order.js
// The Products menu is one catalogue, but a person is allowed to arrange it. The pen in a
// menu's corner turns the launcher into something you can drag: tiles move, and where they
// end up is kept so the next menu opens that way.
//
// The arrangement lives on the browser, not in an account. It is written to a cookie scoped
// to .kuikar.com, which is the only thing every product host can read without a server round
// trip, so the till and the shop board do not each insist on their own order; where that
// domain will not take (a local preview) the copy simply stays on that host. Nothing personal
// is in it — a list of product names, in the order somebody prefers.
//
// Nothing here is wired per page: the controller is delegated from this module, so any menu
// built by market/js/views/parts.js, landing/nav-menu.js or js/layouts/products.js can be
// arranged without the host knowing about it. Tiles are anchors, so while arranging, a press must
// not leave the page — that is suppressed here rather than in each renderer.

import { PRODUCTS } from './product-list.js?v=182';

const COOKIE = 'kuikar_product_order';
const FALLBACK_KEY = 'kuikar-product-order';
const KEEP_DAYS = 365;

// Every launcher's own vocabulary, so one controller serves the market bar, the job board, the tool shells,
// the clay headers and the till without any of them importing the others. A panel is arrangeable because it
// is named here, not because a page wired it up.
const PANEL = '.prods, .nav-menu, .pos-prods';
const TILE = '.prod-tile, .nav-tile, .pos-prod';
const EDITOR = '[data-products-edit]';
const EDITOR_ATTR = 'data-products-edit';

export const ARRANGING = 'Drag a tile to move it, or press the arrow keys on a focused tile. Your order is kept on this browser.';
export const SAVED = 'Saved — this is the order your menu opens in.';

const PENCIL = '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" />';
const CHECK = '<path d="M20 6 9 17l-5-5" />';

const stroke = (body) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
    + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + body + '</svg>';

function clean(list) {
    const known = new Set(PRODUCTS.map((item) => item.name));
    const names = [];
    for (const name of Array.isArray(list) ? list : []) {
        if (typeof name === 'string' && known.has(name) && !names.includes(name)) names.push(name);
    }
    return names;
}

function readStored() {
    const pair = document.cookie.split(';').find((row) => row.trim().startsWith(`${COOKIE}=`));
    if (pair) {
        try {
            return clean(JSON.parse(decodeURIComponent(pair.trim().slice(COOKIE.length + 1))));
        } catch {
            /* a damaged cookie is no arrangement at all */
        }
    }
    try {
        return clean(JSON.parse(localStorage.getItem(FALLBACK_KEY) || 'null'));
    } catch {
        return [];
    }
}

let order = readStored();

function remember(names) {
    order = names;
    const value = JSON.stringify(names);
    try {
        if (/(^|\.)kuikar\.com$/.test(window.location.hostname)) {
            const secure = window.location.protocol === 'https:' ? ';Secure' : '';
            // SameSite has to stay Lax: the seal the products share is read the same way, and a
            // Strict cookie would be withheld from the very navigations this one is for.
            document.cookie = `${COOKIE}=${encodeURIComponent(value)};domain=.kuikar.com;path=/;max-age=${KEEP_DAYS * 86400};SameSite=Lax${secure}`;
        }
    } catch {
        /* a browser that refuses the domain still gets the host copy below */
    }
    try {
        localStorage.setItem(FALLBACK_KEY, value);
    } catch {
        /* private mode: the order holds until the tab closes */
    }
}

// The saved names first, in the order they were left in, then anything the catalogue has
// gained since — a product added after somebody arranged their menu must still appear.
export function orderedProducts() {
    if (!order.length) return PRODUCTS;
    const byName = new Map(PRODUCTS.map((item) => [item.name, item]));
    const picked = order.map((name) => byName.get(name)).filter(Boolean);
    for (const item of PRODUCTS) if (!picked.includes(item)) picked.push(item);
    return picked;
}

export function editButton() {
    return `<button class="menu-edit" type="button" ${EDITOR_ATTR} aria-pressed="false"
        aria-label="Rearrange the products" title="Rearrange the products">
        <span class="menu-edit-pen">${stroke(PENCIL)}</span>
        <span class="menu-edit-done">${stroke(CHECK)}</span>
    </button>`;
}

export function editHint() {
    return `<p class="menu-hint" role="status" hidden>${ARRANGING}</p>`;
}

const indexIn = (grid, node) => Array.prototype.indexOf.call(grid.children, node);

function tilesIn(grid) {
    return Array.prototype.slice.call(grid.children).filter((child) => child.matches(TILE));
}

function move(grid, tile, target) {
    if (!target || target === tile) return false;
    const at = indexIn(grid, tile);
    const to = indexIn(grid, target);
    if (at < 0 || to < 0) return false;
    if (to > at) target.after(tile);
    else target.before(tile);
    return true;
}

function saveFrom(grid, panel) {
    remember(tilesIn(grid).map((tile) => tile.dataset.product).filter(Boolean));
    const hint = panel.querySelector('.menu-hint');
    if (!hint) return;
    hint.textContent = SAVED;
    clearTimeout(hint._kuikarSaved);
    hint._kuikarSaved = setTimeout(() => { hint.textContent = ARRANGING; }, 1800);
}

function setEditing(panel, on) {
    panel.classList.toggle('is-editing', on);
    const button = panel.querySelector(EDITOR);
    if (button) {
        button.setAttribute('aria-pressed', String(on));
        button.setAttribute('aria-label', on ? 'Finish rearranging' : 'Rearrange the products');
        button.title = on ? 'Finish rearranging' : 'Rearrange the products';
    }
    const hint = panel.querySelector('.menu-hint');
    if (hint) {
        hint.hidden = !on;
        if (on) hint.textContent = ARRANGING;
    }
    for (const tile of panel.querySelectorAll(TILE)) {
        if (on) tile.setAttribute('tabindex', '0');
        else if (tile.tagName !== 'A') tile.removeAttribute('tabindex');
    }
}

let drag = null;

document.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    const panel = event.target.closest?.(PANEL);
    if (!panel || !panel.classList.contains('is-editing')) return;
    const tile = event.target.closest(TILE);
    const grid = tile?.parentElement;
    if (!tile || !grid || !panel.contains(grid)) return;
    drag = { tile, grid, panel, x: event.clientX, y: event.clientY, moved: false, id: event.pointerId };
    try {
        tile.setPointerCapture(event.pointerId);
    } catch {
        /* capture is a convenience; the drag still follows the pointer */
    }
});

document.addEventListener('pointermove', (event) => {
    if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.id)) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
    if (!drag.moved) {
        drag.moved = true;
        drag.tile.classList.add('is-dragging');
    }
    const over = document.elementFromPoint(event.clientX, event.clientY)?.closest?.(TILE);
    if (!over || !drag.grid.contains(over)) return;
    move(drag.grid, drag.tile, over);
});

function endDrag(event) {
    if (!drag || (event?.pointerId !== undefined && event.pointerId !== drag.id)) return;
    const { tile, grid, panel, moved } = drag;
    drag = null;
    tile.classList.remove('is-dragging');
    try {
        tile.releasePointerCapture(event.pointerId);
    } catch {
        /* already released with the pointer */
    }
    if (!moved) return;
    saveFrom(grid, panel);
}

document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);

// A press that was really a drag must not also follow the tile's link, and while arranging
// nobody expects a tap to leave the page. Capture phase, so the hosts' own click handlers —
// the clay header closes its panel when a tile is clicked — never see it.
document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return;
    const button = event.target.closest?.(EDITOR);
    if (button) {
        const panel = button.closest(PANEL);
        if (panel) setEditing(panel, !panel.classList.contains('is-editing'));
        return;
    }
    const panel = event.target.closest?.(PANEL);
    if (!panel || !panel.classList.contains('is-editing')) return;
    const tile = event.target.closest(TILE);
    if (!tile || !panel.contains(tile)) return;
    event.preventDefault();
    event.stopPropagation();
}, true);

// Anchors are draggable by the browser itself, which would show a ghost image of a tile while
// our own drag is moving it. There is nothing to drag out of a launcher.
document.addEventListener('dragstart', (event) => {
    if (event.target.closest?.(TILE)) event.preventDefault();
});

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        // Escape answers the smallest thing open: leaving the arrangement should not also throw
        // the launcher away, because the person may want to keep moving tiles.
        const panel = document.querySelector(`${PANEL}.is-editing`);
        if (!panel) return;
        event.stopImmediatePropagation();
        setEditing(panel, false);
        panel.querySelector(EDITOR)?.focus();
        return;
    }
    const tile = event.target.closest?.(TILE);
    if (!tile) return;
    const panel = tile.closest(PANEL);
    if (!panel || !panel.classList.contains('is-editing')) return;
    if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        return;
    }
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!step || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const grid = tile.parentElement;
    if (!grid || !panel.contains(grid)) return;
    const tiles = tilesIn(grid);
    const at = tiles.indexOf(tile);
    const target = tiles[at + step];
    if (at < 0 || !target) return;
    event.preventDefault();
    move(grid, tile, target);
    tile.focus();
    saveFrom(grid, panel);
});
