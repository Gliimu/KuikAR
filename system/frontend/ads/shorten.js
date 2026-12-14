// shorten.js — the ONE short-link form, at shorten.kuikar.com. Each link is
// made on a random short host (s., l. or sl.kuikar.com) and that host is its
// own namespace; the API picks and stores it.
//
// In production the page and the API share a host (the Worker proxies /api/*
// to Render). A local preview has no API, so it asks production instead; the
// backend's CORS allowlist already accepts localhost.
const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';

const form = document.getElementById('link-form');
const field = document.getElementById('link-url');
const wordWrap = document.getElementById('word-wrap');
const wordField = document.getElementById('link-word');
const signinNote = document.getElementById('signin-note');
const go = document.getElementById('link-go');
const state = document.getElementById('link-state');
const result = document.getElementById('link-result');
const out = document.getElementById('link-out');
const copy = document.getElementById('link-copy');
const open = document.getElementById('link-open');

let signedIn = false;

function say(message, ok = false) {
    state.textContent = message || '';
    state.classList.toggle('is-ok', ok);
}

// The shared sign-in cookie says whether this visitor is a KuIKAR member; a
// guest keeps the random code and the sign-in hint.
async function loadSession() {
    try {
        const response = await fetch(`${API}/api/session/state`, { credentials: 'include', cache: 'no-store' });
        const data = await response.json().catch(() => ({}));
        signedIn = Boolean(data && data.signedIn);
    } catch {
        signedIn = false;
    }
    wordWrap.hidden = !signedIn;
    signinNote.hidden = signedIn;
}

loadSession();

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const url = field.value.trim();
    if (!url) {
        say('Paste a link to shorten.');
        field.focus();
        return;
    }

    const body = { url };
    const word = wordField.value.trim();
    if (signedIn && word) body.word = word;

    go.disabled = true;
    go.textContent = 'Checking…';
    say('');
    result.classList.remove('is-shown');

    try {
        const response = await fetch(`${API}/api/ads/links`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            say(data.error || 'That could not be shortened. Try again.');
            return;
        }
        out.textContent = data.short_url;
        open.href = data.short_url;
        result.classList.add('is-shown');
        let note = data.signed_in ? 'Your link is ready and saved under My links.' : 'Your link is ready.';
        if (data.screen === 'unchecked') note += ' The site could not be opened to check fully.';
        say(note, true);
    } catch {
        say('The network did not answer. Try again.');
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
        // Clipboard permission is not guaranteed; selecting the text is the
        // fallback that works everywhere.
        const range = document.createRange();
        range.selectNodeContents(out);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        say('Press Ctrl+C to copy.', true);
    }
});
