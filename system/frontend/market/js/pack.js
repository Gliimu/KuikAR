// pack.js
// A CSS grid gives every cell in a row the height of the tallest one, so a listing whose name fits on
// a line carries the blank half of a card whose name runs to three. This lays the board out by hand
// instead: the grid's rows become a small fixed step (market.css's --pack-unit) and each card is told
// how many steps it needs, so a card ends where its own content ends and the next card in that column
// moves up.
//
// Nothing is moved and no element leaves the page — CSS places each card in the first free cell, which
// is the top of the shortest stack — so the order on screen stays the order in the document and a
// keyboard still walks the board in the sequence it was written.
//
// Every pass is a fresh measurement and a span is only written when it differs, so the passes below
// can be fired as often as they like: a second pass on a settled board changes no height and nothing
// follows it.

const FALLBACK_UNIT = 6;
const FALLBACK_SPACE = 30;

/* Where a browser can pack the columns itself, it should: measuring every card is a worse answer to
   the same question. Nothing is then written on a card and market.css takes the grid from there. */
const native = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    && CSS.supports('grid-template-rows', 'masonry');

let watcher = null;
let seen = null;
let busy = false;

function px(raw, fallback) {
    const value = parseFloat(raw);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

function packGrid(grid) {
    const style = getComputedStyle(grid);
    const unit = px(style.getPropertyValue('--pack-unit'), FALLBACK_UNIT);
    const space = px(style.getPropertyValue('--row-space'), FALLBACK_SPACE);
    // Switched on before anything is read: this is what stops the cards being stretched into their
    // cells, so the height measured below is the card's own rather than the row's.
    grid.classList.add('is-packed');
    for (const card of grid.children) {
        const height = card.offsetHeight;
        // A card the page is not showing has no height to answer with, and the next pass reads it
        // once it is.
        if (!height) continue;
        const span = `span ${Math.max(1, Math.round((height + space) / unit))}`;
        if (card.style.gridRowEnd !== span) card.style.gridRowEnd = span;
    }
}

function packAll() {
    if (native || busy) return;
    busy = true;
    try {
        for (const grid of document.querySelectorAll('.grid')) {
            // A board is replaced, not edited: the route paints a new .grid over the old one, so the
            // watch has to move to whatever is on the page now.
            if (watcher && seen && !seen.has(grid)) {
                seen.add(grid);
                watcher.observe(grid);
            }
            packGrid(grid);
        }
    } finally {
        busy = false;
    }
}

/* A board changes shape for four reasons, and each is watched rather than guessed at:
   — the page was repainted (a route, a search, "Show 24 more", a card kept);
   — the window changed shape, which changes how many columns there are;
   — the grid's own box changed, which is what a scrollbar appearing does to a column;
   — the fonts arrived, which is when a title learns how many lines it needs.
   None of them waits on a frame: a page drawn while nobody is looking at it is still a page that has
   to be right when they turn. */
export function watchBoard() {
    if (native || watcher) return;
    watcher = new ResizeObserver(packAll);
    seen = new WeakSet();
    // Records come in batches, so a page built in several writes is measured once. Only a change at or
    // inside a board counts: the chat drawer and the shortlist badge repaint constantly and sit nowhere
    // near the grid.
    new MutationObserver(records => {
        if (records.some(matters)) packAll();
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', packAll);
    if (document.fonts?.ready) document.fonts.ready.then(packAll).catch(() => {});
    packAll();
}

function matters(record) {
    const host = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (host?.closest?.('.grid')) return true;
    return [...record.addedNodes, ...record.removedNodes]
        .some(node => node.nodeType === 1 && (node.classList.contains('grid') || node.querySelector('.grid')));
}

// Called once a page has been painted, before anything scrolls to an anchor: an anchor's position is
// measured against the heights the board is about to have, so the packing has to come first.
export function packBoard() {
    packAll();
}
