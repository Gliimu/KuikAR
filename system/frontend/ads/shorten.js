// shorten.js — the one short-link form, at shorten.kuikar.com. Each link is made on a random short host
// (s., l. or sl.kuikar.com) and that host is its own namespace; the API picks and stores it.
//
// The bar, the foot and the sign-in are not invented here: /tool/tool.js builds them from the marketplace's
// own Products panel and stylesheet, so Shorten reads as one KuikAR surface rather than a fifth design.

import { API, currentPerson, mountShell } from '/tool/tool.js?v=158';

const form = document.getElementById('link-form');
const field = document.getElementById('link-url');
const wordWrap = document.getElementById('word-wrap');
const wordField = document.getElementById('link-word');
const guestNote = document.getElementById('guest-note');
const linksDoor = document.getElementById('links-door');
const go = document.getElementById('link-go');
const state = document.getElementById('link-state');
const result = document.getElementById('link-result');
const out = document.getElementById('link-out');
const copy = document.getElementById('link-copy');
const open = document.getElementById('link-open');

let signedIn = false;

// The failure line is the only place on this page that may wear the red; a finished link is amber, which is
// what every KuikAR surface already means by "this is the thing you came for".
function say(message, kind = '') {
    state.textContent = message || '';
    state.classList.toggle('is-ok', kind === 'ok');
    state.classList.toggle('is-error', kind === 'error');
}

// The shared sealed cookie says whether this visitor is a KuikAR member; a guest keeps the random code and
// the sign-in hint, and never sees a word field that the API would ignore.
async function loadSession() {
    const person = await currentPerson();
    signedIn = Boolean(person);
    wordWrap.hidden = !signedIn;
    linksDoor.hidden = !signedIn;
    guestNote.hidden = signedIn;
    mountShell({
        here: 'Shorten',
        product: 'Shorten',
        tool: 'shorten',
        glyph: '/assets/platform-link-glyph.svg?v=158',
        person,
        doors: signedIn ? [['/links', 'Your links', 'external-link']] : [],
        note: signedIn ? 'Free while you are learning. 50 links.' : 'Free. Sign in to keep and edit links.',
        trust: [['shield-check', 'Every destination is checked before a link goes live'],
            ['megaphone', 'One short ad shows before the page opens']],
        links: [['/', 'Shorten a link'], ['/links', 'Your links']]
    });
}

loadSession();

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const url = field.value.trim();
    if (!url) {
        say('Paste a link to shorten.', 'error');
        field.focus();
        return;
    }

    const body = { url };
    const word = wordField.value.trim();
    if (signedIn && word) body.word = word;

    go.disabled = true;
    go.textContent = 'Checking…';
    say('');
    result.hidden = true;

    try {
        const response = await fetch(`${API}/api/ads/links`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            say(data.error || 'That could not be shortened. Try again.', 'error');
            return;
        }
        out.textContent = data.short_url;
        open.href = data.short_url;
        result.hidden = false;
        let note = data.signed_in ? 'Your link is ready and saved under Your links.' : 'Your link is ready.';
        if (data.screen === 'unchecked') note += ' The site could not be opened to check fully.';
        say(note, 'ok');
    } catch {
        say('The network did not answer. Try again.', 'error');
    } finally {
        go.disabled = false;
        go.textContent = 'Shorten';
    }
});

copy.addEventListener('click', async () => {
    const text = out.textContent.trim();
    if (!text) return;
    try {
        await navigator.clipboard.writeText(text);
        copy.textContent = 'Copied';
        setTimeout(() => { copy.textContent = 'Copy'; }, 1600);
    } catch {
        // Clipboard permission is not guaranteed; selecting the text is the fallback that works everywhere.
        const range = document.createRange();
        range.selectNodeContents(out);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        say('Press Ctrl+C to copy.', 'ok');
    }
});
