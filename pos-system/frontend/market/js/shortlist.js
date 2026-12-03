// shortlist.js
// What a buyer asks the board to hold on to, on the device they are using. Nothing here reserves an
// item or notifies the shop: Kuikar takes no payment on a listing, so the most a board can honestly
// promise is a list that is still there when you come back. Titles are stored with the ids so a
// listing the shop has since taken down can still say what it was.

const STORE_KEY = 'market-shortlist';
// Sixty is a shopping list, not a database. Past that, the oldest entry gives its place to the one in
// front of the buyer, which is the only order that can be judged from here.
const LIMIT = 60;

let memory = null;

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
    return rows.filter(row => (seen.has(row.id) ? false : seen.add(row.id))).slice(0, LIMIT);
}

function write(rows) {
    memory = dedupe(rows);
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(memory));
    } catch {
        /* private mode: the list lasts for the visit, which is what it ever was */
    }
    return memory;
}

export function savedEntries() {
    return read().slice();
}

export function savedIds() {
    return read().map(row => row.id);
}

export function shortlistCount() {
    return read().length;
}

export function isSaved(id) {
    return read().some(row => row.id === id);
}

// True means the listing is now kept.
export function toggleSaved(id, title = '') {
    if (!id) return false;
    const rows = read();
    if (rows.some(row => row.id === id)) {
        write(rows.filter(row => row.id !== id));
        return false;
    }
    write([{ id, title }, ...rows]);
    return true;
}

export function clearShortlist() {
    write([]);
}
