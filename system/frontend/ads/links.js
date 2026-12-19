// links.js — the member's own short links and their 30-day Bin.
//
// The list comes from /api/ads/links, which reads the shared sign-in cookie. Everything the server sends is
// written with textContent: a destination is a stranger's address and must never be parsed as markup.

import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=154';

const stateLine = document.getElementById('links-state');
const gate = document.getElementById('links-gate');
const body = document.getElementById('links-body');
const tabLinks = document.getElementById('tab-links');
const tabBin = document.getElementById('tab-bin');
const countLinks = document.getElementById('count-links');
const countBin = document.getElementById('count-bin');
const paneLinks = document.getElementById('pane-links');
const paneBin = document.getElementById('pane-bin');
const capNote = document.getElementById('links-cap');
const retryWrap = document.getElementById('links-retry');
const retryBtn = document.getElementById('links-retry-btn');

function say(message, kind = '') {
    stateLine.textContent = message || '';
    stateLine.classList.toggle('is-ok', kind === 'ok');
    stateLine.classList.toggle('is-error', kind === 'error');
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

// A control that finishes the row's one job is filled; everything else on the row stays a plain outline, so
// fifty rows do not turn the page into fifty amber buttons.
function button(label, { primary = false, type = 'button' } = {}) {
    const node = el('button', `btn btn-sm${primary ? ' btn-primary' : ''}`, label);
    node.type = type;
    return node;
}

async function call(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        ...options
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
}

async function shell() {
    const person = await currentPerson();
    mountShell({
        here: 'Shorten',
        product: 'Shorten',
        tool: 'shorten',
        glyph: '/assets/platform-link-glyph.svg?v=154',
        person,
        doors: [['/', 'Shorten a link', 'scissors']],
        trust: [['clock', 'A binned link stays restorable for 30 days'],
            ['shield-check', 'Destinations are re-checked when you move one']],
        links: [['/', 'Shorten a link'], ['/links', 'Your links']]
    });
    return person;
}

let member = null;

/* Three states, not two: the list, the door that signs you in, and a way to try again. A member whose call
   merely failed gets the retry, never a Sign in button for the account they already used. */
function show(which) {
    gate.hidden = which !== 'out';
    retryWrap.hidden = which !== 'retry';
    body.hidden = which !== 'list';
}

function showTab(which) {
    const live = which === 'links';
    tabLinks.classList.toggle('is-active', live);
    tabBin.classList.toggle('is-active', !live);
    tabLinks.setAttribute('aria-selected', String(live));
    tabBin.setAttribute('aria-selected', String(!live));
    paneLinks.hidden = !live;
    paneBin.hidden = live;
}

tabLinks.addEventListener('click', () => showTab('links'));
tabBin.addEventListener('click', () => showTab('bin'));

function screenWord(value) {
    if (value === 'clean') return 'Checked';
    if (value === 'unchecked') return 'Not fully checked';
    return 'Checked';
}

// One row: the short address is the door, everything else is a line under it, and what you can do to it
// waits at the trailing edge.
function rowStart(item, { off = false } = {}) {
    const row = el('article', `tool-row${off ? ' is-off' : ''}`);
    const name = el('a', 'tool-row-name', item.short_url.replace(/^https?:\/\//, ''));
    name.href = item.short_url;
    name.target = '_blank';
    name.rel = 'noopener';
    row.append(name);
    return row;
}

function renderLive(item) {
    const row = rowStart(item);
    const clicks = `${item.clicks} ${item.clicks === 1 ? 'click' : 'clicks'}`;
    const flags = [item.custom ? 'Your word' : 'Random word', screenWord(item.screen)];
    row.append(el('p', 'tool-row-meta', `Points to ${item.target} · ${clicks} · ${flags.join(' · ')}`));

    const actions = el('div', 'tool-row-actions');
    const editBtn = button('Edit');
    const delBtn = button('Delete');
    actions.append(editBtn, delBtn);
    row.append(actions);

    const editForm = el('form', 'tool-row-form');
    editForm.hidden = true;
    const editField = el('input', 'input');
    editField.type = 'url';
    editField.value = item.target;
    editField.required = true;
    editField.setAttribute('aria-label', 'New destination');
    const saveBtn = button('Save', { primary: true, type: 'submit' });
    const cancelBtn = button('Cancel');
    editForm.append(editField, saveBtn, cancelBtn);
    row.append(editForm);

    editBtn.addEventListener('click', () => {
        editForm.hidden = !editForm.hidden;
        if (!editForm.hidden) editField.focus();
    });
    cancelBtn.addEventListener('click', () => {
        editForm.hidden = true;
        editField.value = item.target;
    });
    editForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        saveBtn.disabled = true;
        saveBtn.textContent = 'Checking…';
        say('');
        try {
            const { response, data } = await call(`/api/ads/links/${encodeURIComponent(item.slug)}`, {
                method: 'PATCH',
                body: JSON.stringify({ url: editField.value.trim(), host: item.short_host })
            });
            if (!response.ok) {
                say(data.error || 'That could not be saved.', 'error');
                return;
            }
            say('Destination updated.', 'ok');
            await load();
        } catch {
            say('The network did not answer. Try again.', 'error');
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save';
        }
    });

    delBtn.addEventListener('click', async () => {
        if (!window.confirm('Move this link to the Bin? It stops working until you restore it.')) return;
        delBtn.disabled = true;
        say('');
        try {
            const { response, data } = await call(
                `/api/ads/links/${encodeURIComponent(item.slug)}?host=${encodeURIComponent(item.short_host || '')}`,
                { method: 'DELETE' });
            if (!response.ok) {
                say(data.error || 'That could not be removed.', 'error');
                return;
            }
            say('Moved to the Bin. It stays restorable for 30 days.', 'ok');
            await load();
        } catch {
            say('The network did not answer. Try again.', 'error');
        } finally {
            delBtn.disabled = false;
        }
    });

    return row;
}

function renderBinned(item) {
    const row = rowStart(item, { off: true });
    const days = Number(item.days_left);
    const left = days === 1 ? '1 day left' : `${days} days left`;
    row.append(el('p', 'tool-row-meta', `Points to ${item.target} · In the Bin · ${left}`));

    const actions = el('div', 'tool-row-actions');
    const restoreBtn = button('Restore', { primary: true });
    const purgeBtn = button('Delete forever');
    actions.append(restoreBtn, purgeBtn);
    row.append(actions);

    restoreBtn.addEventListener('click', async () => {
        restoreBtn.disabled = true;
        say('');
        try {
            const { response, data } = await call(`/api/ads/links/${encodeURIComponent(item.slug)}/restore`,
                { method: 'POST', body: JSON.stringify({ host: item.short_host }) });
            if (!response.ok) {
                say(data.error || 'That could not be restored.', 'error');
                return;
            }
            say('Link restored.', 'ok');
            await load();
        } catch {
            say('The network did not answer. Try again.', 'error');
        } finally {
            restoreBtn.disabled = false;
        }
    });

    purgeBtn.addEventListener('click', async () => {
        if (!window.confirm('Delete this link forever? This cannot be undone.')) return;
        purgeBtn.disabled = true;
        say('');
        try {
            const { response, data } = await call(
                `/api/ads/links/${encodeURIComponent(item.slug)}?host=${encodeURIComponent(item.short_host || '')}`,
                { method: 'DELETE' });
            if (!response.ok) {
                say(data.error || 'That could not be deleted.', 'error');
                return;
            }
            say('Deleted for good.', 'ok');
            await load();
        } catch {
            say('The network did not answer. Try again.', 'error');
        } finally {
            purgeBtn.disabled = false;
        }
    });

    return row;
}

function render(data) {
    const live = data.links || [];
    const bin = data.bin || [];
    countLinks.textContent = String(live.length);
    countBin.textContent = String(bin.length);

    paneLinks.replaceChildren();
    if (!live.length) {
        const empty = el('p', 'hint');
        empty.append('No links yet. ');
        const a = el('a', '', 'Shorten one');
        a.href = '/';
        empty.append(a, '.');
        paneLinks.append(empty);
    } else {
        live.forEach(item => paneLinks.append(renderLive(item)));
    }

    paneBin.replaceChildren();
    if (!bin.length) {
        paneBin.append(el('p', 'hint', 'The Bin is empty. Deleted links stay here for 30 days.'));
    } else {
        bin.forEach(item => paneBin.append(renderBinned(item)));
    }

    const cap = Number(data.cap) || 50;
    capNote.textContent = `${live.length + bin.length} of ${cap} links used. Unused links are cleaned up after 30 days.`;
}

async function load() {
    say('');
    try {
        const { response, data } = await call('/api/ads/links', { method: 'GET' });
        if (response.status === 401) {
            show('out');
            return;
        }
        if (!response.ok) {
            say(data.error || 'Your links could not be loaded.', 'error');
            show(member ? 'retry' : 'out');
            return;
        }
        show('list');
        render(data);
        setPanelNote(`${countLinks.textContent} live · ${countBin.textContent} in the Bin`);
    } catch {
        say('The network did not answer. Try again.', 'error');
        show(member ? 'retry' : 'out');
    }
}

retryBtn.addEventListener('click', () => load());

// The bar is painted from the session call, and the list needs the same cookie, so one fetch answers both.
(async () => {
    member = await shell();
    await load();
})();
