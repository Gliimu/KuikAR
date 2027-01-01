// blog/home.js — the list at blog.kuikar.com.
//
// One door, no sign-in: /api/blog answers whatever is published, newest first, as a fixed field list. The row is
// built with the DOM rather than a string of HTML because an entry's headline is text somebody typed, and a page
// that paints it as markup hands that person the page.
import { BACKEND_URL } from '/js/config/backend.js?v=180';

const list = document.getElementById('blog-list');
const state = document.getElementById('blog-state');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KINDS = { update: 'Update', news: 'News' };

function when(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function plate(date) {
    const box = document.createElement('time');
    box.className = 'blog-date';
    box.dateTime = date.toISOString();
    const day = document.createElement('span');
    day.className = 'blog-date-day';
    day.textContent = String(date.getDate());
    const month = document.createElement('span');
    month.className = 'blog-date-when';
    month.textContent = `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
    box.append(day, month);
    return box;
}

function line(className, text) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    return span;
}

function row(entry) {
    const link = document.createElement('a');
    link.className = 'blog-item';
    link.href = `/${encodeURIComponent(entry.slug)}`;

    const date = when(entry.date);
    if (date) link.append(plate(date));

    link.append(line('blog-kind', KINDS[entry.kind] || 'Update'));
    link.append(line('blog-item-title', entry.title || ''));
    link.append(line('blog-item-stand', entry.standfirst || entry.opening || ''));

    const go = line('blog-item-go', 'Read');
    link.append(go);
    return link;
}

function show(message) {
    if (state) {
        state.textContent = message;
        state.hidden = false;
    }
    if (list) list.hidden = true;
}

async function load() {
    let body = null;
    try {
        const res = await fetch(`${BACKEND_URL}/api/blog`);
        // An undeployed door answers the app shell as HTML at 200, so a response is only a blog answer when it
        // says so in its own words.
        if (!(res.headers.get('content-type') || '').includes('application/json')) {
            show('The blog could not be reached just now. Reload in a moment.');
            return;
        }
        body = await res.json();
    } catch {
        show('The blog could not be reached just now. Reload in a moment.');
        return;
    }

    if (body && body.error) {
        show(String(body.error));
        return;
    }

    const entries = (body && Array.isArray(body.entries)) ? body.entries : [];
    if (!entries.length) {
        show('Nothing has been published yet. News about KuikAR appears here.');
        return;
    }

    list.replaceChildren(...entries.map(row));
    list.hidden = false;
    if (state) state.hidden = true;
}

load();
