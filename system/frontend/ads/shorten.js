// shorten.js — the short-link form on ads.kuikar.com/shorten.
//
// In production the page and the API share a host (the Worker proxies /api/*
// to Render). A local preview has no API, so it asks production instead; the
// backend's CORS allowlist already accepts localhost.
const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';

const form = document.getElementById('link-form');
const field = document.getElementById('link-url');
const go = document.getElementById('link-go');
const state = document.getElementById('link-state');
const result = document.getElementById('link-result');
const out = document.getElementById('link-out');
const copy = document.getElementById('link-copy');
const open = document.getElementById('link-open');

function say(message, ok = false) {
    state.textContent = message || '';
    state.classList.toggle('is-ok', ok);
}

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const url = field.value.trim();
    if (!url) {
        say('Paste a link to shorten.');
        field.focus();
        return;
    }

    go.disabled = true;
    go.textContent = 'Shortening…';
    say('');
    result.classList.remove('is-shown');

    try {
        const response = await fetch(`${API}/api/ads/links`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ url })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            say(data.error || 'That could not be shortened. Try again.');
            return;
        }
        out.textContent = data.short_url;
        open.href = data.short_url;
        result.classList.add('is-shown');
        say('Your link is ready.', true);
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
