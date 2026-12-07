// shortlist.js
// What a buyer asks the board to hold on to. Two places it can be held, and only one of them
// is real at a time: while nobody is signed in it is this browser, and while a Kuikar account is
// open it is the account, so the same list is waiting on the other phone. Nothing here reserves
// an item or notifies the shop: Kuikar takes no payment on a listing, so the most a board can
// honestly promise is a list that is still there when you come back. Titles are stored with the
// ids so a listing the shop has since taken down can still say what it was.

const STORE_KEY = 'market-shortlist';
// Sixty is a shopping list, not a database. Past that, the oldest entry gives its place to the one in
// front of the buyer, which is the only order that can be judged from here. The account holds more
// (200, by migration 023) because a saved list there is not costing anyone's storage quota.
const LIMIT = 60;

let memory = null;
// null means a guest on this device. An array means these are the account's own rows, read
// from the database, and the device list underneath is left alone so signing out loses nothing.
let remote = null;
let hooks = null;
let syncFailed = false;

function read() {
    if (memory) return memory;
    let rows = [];
    try {
        const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
        if (Array.isArray(parsed)) {
            rows = parsed
                .filter(row => row && typeof row.id === 'string')
                .map(row => ({ id: row.id, title: typeof row.title === 'string' ? row.title : '' }));
        }
    } catch {
        /* a corrupt entry is simply no list */
    }
    memory = dedupe(rows);
    return memory;
}

function dedupe(rows) {
    const seen = new Set();
    return rows.filter(row => (seen.has(row.id) ? false : seen.add(row.id)));
}

function write(rows) {
    memory = dedupe(rows).slice(0, LIMIT);
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(memory));
    } catch {
        /* private mode: the list lasts for the visit, which is what it ever was */
    }
    return memory;
}

// The list in force: the account's, when a buyer is signed in.
function active() {
    return remote === null ? read() : remote;
}

export function savedEntries() {
    return active().slice();
}

export function savedIds() {
    return active().map(row => row.id);
}

export function shortlistCount() {
    return active().length;
}

export function isSaved(id) {
    return active().some(row => row.id === id);
}

// True means the listing is now kept.
export function toggleSaved(id, title = '') {
    if (!id) return false;
    const rows = active();
    const wasOn = rows.some(row => row.id === id);
    const next = wasOn ? rows.filter(row => row.id !== id) : [{ id, title }, ...rows];
    if (remote === null) write(next);
    else remote = next;
    // Reaching the database is the account's business, not this module's: it is
    // asked to do it and the answer arrives later, by setServerRows.
    if (remote !== null && hooks) hooks.toggle(id, !wasOn, title);
    return !wasOn;
}

export function clearShortlist() {
    if (remote === null) {
        write([]);
        return;
    }
    remote = [];
    if (hooks) hooks.clear();
}

/* ---------- The account side, wired by account.js ---------- */

export function bindSync(next) {
    hooks = next;
}

// An array replaces the device list as what the board shows; null puts the device
// list back, which is what a guest has.
export function setServerRows(rows) {
    remote = Array.isArray(rows)
        ? dedupe(rows.filter(row => row && typeof row.id === 'string').map(row => ({ id: row.id, title: typeof row.title === 'string' ? row.title : '' })))
        : null;
    syncFailed = false;
}

export function isAccountList() {
    return remote !== null;
}

// A write that could not reach the database leaves the disc flipped on this device
// only. The shortlist page says so rather than letting a buyer believe more is kept
// than is.
export function markSyncFailed() {
    syncFailed = true;
}

export function savedSyncFailed() {
    return syncFailed;
}
