// links.js — the member's own short links and their 30-day Bin.
//
// The list comes from /api/ads/links, which reads the shared sign-in cookie.
// Everything the server sends is written with textContent: a destination is a
// stranger's address and must never be parsed as markup.

const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';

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

function say(message, ok = false) {
    stateLine.textContent = message || '';
    stateLine.classList.toggle('is-ok', ok);
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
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

function rowHead(item) {
    const top = el('div', 'link-top');
    const link = el('a', 'link-short', item.short_url.replace(/^https?:\/\//, ''));
    link.href = item.short_url;
    link.target = '_blank';
    link.rel = 'noopener';
    top.append(link);
    const meta = el('span', 'link-meta', `${item.clicks} ${item.clicks === 1 ? 'click' : 'clicks'}`);
    top.append(meta);
    return top;
}

function renderLive(item) {
    const card = el('article', 'link-item');
    card.append(rowHead(item));
    card.append(el('p', 'link-target', `Points to ${item.target}`));
    const flags = [`${item.custom ? 'Your word' : 'Random word'}`, screenWord(item.screen)];
    card.append(el('p', 'link-flags', flags.join(' · ')));

    const actions = el('div', 'link-actions');
    const editBtn = el('button', 'clay-btn clay-btn-sm', 'Edit');
    editBtn.type = 'button';
    const delBtn = el('button', 'clay-btn clay-btn-sm', 'Delete');
    delBtn.type = 'button';
    actions.append(editBtn, delBtn);
    card.append(actions);

    const editForm = el('form', 'link-edit');
    editForm.hidden = true;
    const editField = el('input', 'tool-field');
    editField.type = 'url';
    editField.value = item.target;
    editField.required = true;
    editField.setAttribute('aria-label', 'New destination');
    const saveBtn = el('button', 'clay-btn clay-btn-primary clay-btn-sm', 'Save');
    saveBtn.type = 'submit';
    const cancelBtn = el('button', 'clay-btn clay-btn-sm', 'Cancel');
    cancelBtn.type = 'button';
    editForm.append(editField, saveBtn, cancelBtn);
    card.append(editForm);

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
                say(data.error || 'That could not be saved.');
                return;
            }
            say('Destination updated.', true);
            await load();
        } catch {
            say('The network did not answer. Try again.');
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
            const { response, data } = await call(`/api/ads/links/${encodeURIComponent(item.slug)}?host=${encodeURIComponent(item.short_host || '')}`, { method: 'DELETE' });
            if (!response.ok) {
                say(data.error || 'That could not be removed.');
                return;
            }
            say('Moved to the Bin. It stays restorable for 30 days.', true);
            await load();
        } catch {
            say('The network did not answer. Try again.');
        } finally {
            delBtn.disabled = false;
        }
    });

    return card;
}

function renderBinned(item) {
    const card = el('article', 'link-item');
    card.append(rowHead(item));
    card.append(el('p', 'link-target', `Points to ${item.target}`));
    const days = Number(item.days_left);
    const left = days === 1 ? '1 day left' : `${days} days left`;
    card.append(el('p', 'link-flags', `In the Bin · ${left}`));

    const actions = el('div', 'link-actions');
    const restoreBtn = el('button', 'clay-btn clay-btn-primary clay-btn-sm', 'Restore');
    restoreBtn.type = 'button';
    const purgeBtn = el('button', 'clay-btn clay-btn-sm', 'Delete forever');
    purgeBtn.type = 'button';
    actions.append(restoreBtn, purgeBtn);
    card.append(actions);

    restoreBtn.addEventListener('click', async () => {
        restoreBtn.disabled = true;
        say('');
        try {
            const { response, data } = await call(`/api/ads/links/${encodeURIComponent(item.slug)}/restore`, { method: 'POST', body: JSON.stringify({ host: item.short_host }) });
            if (!response.ok) {
                say(data.error || 'That could not be restored.');
                return;
            }
            say('Link restored.', true);
            await load();
        } catch {
            say('The network did not answer. Try again.');
        } finally {
            restoreBtn.disabled = false;
        }
    });

    purgeBtn.addEventListener('click', async () => {
        if (!window.confirm('Delete this link forever? This cannot be undone.')) return;
        purgeBtn.disabled = true;
        say('');
        try {
            const { response, data } = await call(`/api/ads/links/${encodeURIComponent(item.slug)}?host=${encodeURIComponent(item.short_host || '')}`, { method: 'DELETE' });
            if (!response.ok) {
                say(data.error || 'That could not be deleted.');
                return;
            }
            say('Deleted for good.', true);
            await load();
        } catch {
            say('The network did not answer. Try again.');
        } finally {
            purgeBtn.disabled = false;
        }
    });

    return card;
}

function render(data) {
    const live = data.links || [];
    const bin = data.bin || [];
    countLinks.textContent = String(live.length);
    countBin.textContent = String(bin.length);

    paneLinks.replaceChildren();
    if (!live.length) {
        const empty = el('p', 'link-note');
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
        paneBin.append(el('p', 'link-note', 'The Bin is empty. Deleted links stay here for 30 days.'));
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
            gate.hidden = false;
            body.hidden = true;
            return;
        }
        if (!response.ok) {
            say(data.error || 'Your links could not be loaded.');
            return;
        }
        gate.hidden = true;
        body.hidden = false;
        render(data);
    } catch {
        say('The network did not answer. Try again.');
    }
}

load();
