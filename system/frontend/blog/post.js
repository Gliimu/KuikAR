// blog/post.js — one entry at blog.kuikar.com/<word>.
//
// The address IS the entry: /api/blog/:word answers by the same word, so a headline may change afterwards without
// breaking a link somebody already shared. The door hands back paragraphs, already split on a blank line, and this
// file prints them as text — the only formatting an author has is a blank line, on purpose.
import { BACKEND_URL } from '/js/config/backend.js?v=177';

const kicker = document.getElementById('entry-kicker');
const heading = document.getElementById('entry-title');
const stand = document.getElementById('entry-stand');
const byline = document.getElementById('entry-byline');
const bodyBox = document.getElementById('entry-body');
const state = document.getElementById('entry-state');

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KINDS = { update: 'Update', news: 'News' };

function word() {
    const parts = window.location.pathname.split('/').filter(Boolean);
    const at = parts.indexOf('blog');
    return (at >= 0 ? parts[at + 1] : parts[parts.length - 1] || '').toLowerCase();
}

function stuck(message) {
    heading.textContent = 'Nothing to read here';
    [kicker, stand, byline, bodyBox].forEach(el => { el.hidden = true; });
    if (state) {
        state.textContent = message;
        state.hidden = false;
    }
}

function text(value) {
    const span = document.createElement('span');
    span.textContent = value;
    return span;
}

function longDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getDate()} ${MONTHS_LONG[date.getMonth()]} ${date.getFullYear()}`;
}

function paint(entry) {
    // The template canonical points at the list, which would tell a search engine that every entry is a copy of
    // it. The word-address never changes once written, so it is the entry.
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.href = `https://blog.kuikar.com/${encodeURIComponent(entry.slug)}`;
    document.title = `${entry.title} · KuikAR`;
    kicker.textContent = `KuikAR · ${KINDS[entry.kind] || 'Update'}`;
    kicker.hidden = false;
    heading.textContent = entry.title || '';

    const lead = String(entry.standfirst || '').trim();
    stand.textContent = lead;
    stand.hidden = !lead;

    const written = [longDate(entry.date), entry.author].filter(Boolean).join(' · ');
    byline.textContent = written;
    byline.hidden = !written;

    const paragraphs = Array.isArray(entry.paragraphs) ? entry.paragraphs : [];
    bodyBox.replaceChildren(...paragraphs.map(para => {
        const p = document.createElement('p');
        p.append(text(para));
        return p;
    }));
    if (!paragraphs.length) {
        const p = document.createElement('p');
        p.append(text('This entry has no body yet.'));
        bodyBox.append(p);
    }
    bodyBox.hidden = false;
    state.hidden = true;
}

async function load() {
    const slug = word();
    if (!/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/.test(slug)) {
        stuck('That address is not one this page can read. The list of everything published is one click away.');
        return;
    }

    let body = null;
    try {
        const res = await fetch(`${BACKEND_URL}/api/blog/${encodeURIComponent(slug)}`);
        // HTML at 200 is the app shell answering, not the door — see blog/home.js.
        if (!(res.headers.get('content-type') || '').includes('application/json')) {
            stuck('The blog could not be reached just now. Reload in a moment.');
            return;
        }
        body = await res.json();
    } catch {
        stuck('The blog could not be reached just now. Reload in a moment.');
        return;
    }

    if (body && body.entry) {
        paint(body.entry);
        return;
    }
    stuck(String((body && body.error) || 'Nothing is published at that address.'));
}

load();
