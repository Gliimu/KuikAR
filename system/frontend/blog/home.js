// home.js — the writer at blog.kuikar.com.
//
// A business picks which of its pages it is writing, types a post, saves it as a draft (which costs nothing and
// shows to nobody) and publishes when the words are right. Publishing is the one step the server checks hardest:
// the post has to say something, its single link has to have been examined, and the page has to have room.
// Everything coming back from the API is written with textContent — a post's words are somebody's words.

import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=158';

const $ = (id) => document.getElementById(id);

const pageState = $('blog-state');
const gate = $('blog-gate');
const noBiz = $('blog-nobiz');
const retryCard = $('blog-retry');
const chooseCard = $('blog-choose');
const editorCard = $('blog-new');
const listCard = $('blog-list');

const businessField = $('blog-business');
const pageHint = $('blog-page-hint');
const editorTitle = $('editor-title');

const form = $('post-form');
const formState = $('form-state');
const titleField = $('post-title');
const wordField = $('post-word');
const wordHint = $('word-hint');
const summaryField = $('post-summary');
const bodyField = $('post-body');
const pictureField = $('post-picture');
const pictureHint = $('picture-hint');
const linkField = $('post-link');
const linkHint = $('link-hint');
const saveBtn = $('post-save');
const publishBtn = $('post-publish');
const clearBtn = $('post-clear');

const PICTURE_MAX = 3 * 1024 * 1024;
const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const REMEMBER = 'blog-business';
const DIACRITICS = /[̀-ͯ]/g;

let business = null;          // { business_id, name, slug }
let liveMax = 10;
let posts = [];
let editing = null;           // the post id in the form, or null for a new one
let pictureUrl = '';
let pictureBusy = false;

function say(line, message, kind = '') {
    line.textContent = message || '';
    line.classList.toggle('is-ok', kind === 'ok');
    line.classList.toggle('is-error', kind === 'error');
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(label, { primary = false, ghost = false, type = 'button' } = {}) {
    const node = el('button', `btn btn-sm${primary ? ' btn-primary' : ''}${ghost ? ' btn-ghost' : ''}`, label);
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

const day = (stamp) => {
    const at = new Date(stamp);
    return Number.isNaN(at.getTime()) ? ''
        : at.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
};

const readRemembered = () => {
    try { return localStorage.getItem(REMEMBER) || ''; } catch { return ''; }
};
const remember = (id) => {
    try { localStorage.setItem(REMEMBER, id); } catch { /* private mode: this visit is enough */ }
};

/* ---------- The form ---------- */

// The server owns the real word: it dedupes inside the business and refuses our own routes. This only previews
// what a title would become, so a writer is not surprised by the address after the first save.
function blogWordPreview(title) {
    const words = String(title || '')
        .normalize('NFKD').replace(DIACRITICS, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '');
    return words.length >= 3 ? words : '';
}

function paintWordHint() {
    const typed = wordField.value.trim();
    const word = typed || blogWordPreview(titleField.value);
    const who = business ? business.slug : 'your-shop';
    wordHint.textContent = word
        ? `The address becomes blog.kuikar.com/${who}/${word}`
        : `The address is made from your title: blog.kuikar.com/${who}/…`;
}

function paintLinkHint() {
    linkHint.textContent = linkField.value.trim()
        ? 'This link is checked before the post can be published.'
        : 'Where a reader goes next. Checked before the post can go live.';
}

function resetForm() {
    editing = null;
    form.reset();
    pictureUrl = '';
    editorTitle.textContent = 'New post';
    clearBtn.hidden = true;
    publishBtn.hidden = false;
    publishBtn.textContent = 'Publish';
    pictureHint.textContent = 'JPG, PNG or WebP, up to 3 MB. It is stored on KuikAR, so your page does not depend on another site.';
    paintWordHint();
    paintLinkHint();
}

function fillForm(post) {
    editing = post.id;
    titleField.value = post.title || '';
    wordField.value = post.word || '';
    summaryField.value = post.summary || '';
    bodyField.value = post.body || '';
    linkField.value = post.link_url || '';
    pictureUrl = post.image_url || '';
    pictureHint.textContent = post.image_url
        ? 'Picture attached. Choose a file to replace it.'
        : 'JPG, PNG or WebP, up to 3 MB.';
    editorTitle.textContent = 'Edit post';
    clearBtn.hidden = false;
    // A post a reader can already open is published, so the button takes it back rather than offering a
    // second publish of the same thing.
    publishBtn.textContent = post.status === 'live' ? 'Hide from readers' : 'Publish';
    paintWordHint();
    paintLinkHint();
    window.scrollTo({ top: editorCard.offsetTop - 70, behavior: 'smooth' });
    titleField.focus();
}

function formBody(extra = {}) {
    const body = {
        business_id: business.business_id,
        title: titleField.value.trim(),
        summary: summaryField.value.trim(),
        body: bodyField.value,
        link_url: linkField.value.trim()
    };
    if (editing) body.id = editing;
    if (wordField.value.trim()) body.slug = wordField.value.trim();
    if (pictureUrl) body.image_url = pictureUrl;
    return { ...body, ...extra };
}

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!business) { say(formState, 'Choose which business this is for first.', 'error'); return; }
    if (pictureBusy) return;
    if (titleField.value.trim().length < 3) {
        say(formState, 'Give the post a title — it is the line people read first.', 'error');
        titleField.focus();
        return;
    }
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    say(formState, '');
    try {
        const { response, data } = await call('/api/blog/save', { method: 'POST', body: JSON.stringify(formBody()) });
        if (!response.ok) {
            say(formState, data.error || 'That could not be saved.', 'error');
            return;
        }
        editing = data.post.id;
        wordField.value = data.post.word;
        editorTitle.textContent = 'Edit post';
        clearBtn.hidden = false;
        publishBtn.textContent = data.post.status === 'live' ? 'Hide from readers' : 'Publish';
        say(formState, `Saved. Customers will see it at ${data.post.url} once you publish.`, 'ok');
        paintWordHint();
        await loadPosts();
    } catch {
        say(formState, 'The network did not answer. Try again.', 'error');
    } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save draft';
    }
});

publishBtn.addEventListener('click', async () => {
    if (!business) { say(formState, 'Choose which business this is for first.', 'error'); return; }
    const isLive = Boolean(editing) && posts.some((p) => p.id === editing && p.status === 'live');
    if (!isLive) {
        if (titleField.value.trim().length < 3) {
            say(formState, 'Give the post a title first.', 'error');
            return;
        }
        if (String(bodyField.value || '').trim().length < 40) {
            say(formState, 'A post needs at least a paragraph before anyone can read it.', 'error');
            return;
        }
    }
    // Publishing the words on the screen means those words reach the row first — otherwise a writer would
    // publish what they last saved, not what they just typed.
    saveBtn.disabled = true;
    publishBtn.disabled = true;
    const label = publishBtn.textContent;
    publishBtn.textContent = 'Checking…';
    say(formState, '');
    try {
        const saved = await call('/api/blog/save', { method: 'POST', body: JSON.stringify(formBody()) });
        if (!saved.response.ok) {
            say(formState, saved.data.error || 'That could not be saved.', 'error');
            return;
        }
        editing = saved.data.post.id;
        wordField.value = saved.data.post.word;
        const next = isLive
            ? await call('/api/blog/unpublish', {
                method: 'POST', body: JSON.stringify({ business_id: business.business_id, id: editing })
            })
            : await call('/api/blog/publish', {
                method: 'POST', body: JSON.stringify({ business_id: business.business_id, id: editing })
            });
        if (!next.response.ok) {
            say(formState, next.data.error || 'That could not be published.', 'error');
            await loadPosts();
            return;
        }
        say(formState, isLive
            ? 'Taken off your page. The words are kept, so you can publish it again.'
            : `Live at ${next.data.post.url}`, 'ok');
        await loadPosts();
        publishBtn.textContent = isLive ? 'Publish' : 'Hide from readers';
    } catch {
        say(formState, 'The network did not answer. Try again.', 'error');
    } finally {
        saveBtn.disabled = false;
        publishBtn.disabled = false;
        if (publishBtn.textContent === 'Checking…') publishBtn.textContent = label;
    }
});

clearBtn.addEventListener('click', resetForm);
titleField.addEventListener('input', paintWordHint);
wordField.addEventListener('input', paintWordHint);
linkField.addEventListener('input', paintLinkHint);

pictureField.addEventListener('change', async () => {
    const file = pictureField.files && pictureField.files[0];
    if (!file) return;
    if (!PICTURE_TYPES.includes(file.type)) {
        pictureHint.textContent = 'That is not a JPG, PNG or WebP picture.';
        pictureField.value = '';
        return;
    }
    if (file.size > PICTURE_MAX) {
        pictureHint.textContent = `That picture is ${(file.size / 1048576).toFixed(1)} MB. The limit is 3 MB.`;
        pictureField.value = '';
        return;
    }
    pictureBusy = true;
    saveBtn.disabled = true;
    pictureHint.textContent = 'Uploading…';
    try {
        const response = await fetch(`${API}/api/blog/picture`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': file.type },
            body: file
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.image_url) {
            pictureHint.textContent = data.error || 'The picture did not upload. Try again.';
            pictureField.value = '';
        } else {
            pictureUrl = data.image_url;
            pictureHint.textContent = 'Picture added — save the post to keep it.';
        }
    } catch {
        pictureHint.textContent = 'The network did not answer. Try again.';
        pictureField.value = '';
    } finally {
        pictureBusy = false;
        saveBtn.disabled = false;
    }
});

/* ---------- The list ---------- */

function showTab(which) {
    for (const tab of ['live', 'draft', 'gone']) {
        const on = tab === which;
        const chip = $(`tab-${tab}`);
        chip.classList.toggle('is-active', on);
        chip.setAttribute('aria-selected', String(on));
        $(`pane-${tab}`).hidden = !on;
    }
}

listCard.querySelectorAll('[data-tab]').forEach((chip) => chip.addEventListener('click', () => showTab(chip.dataset.tab)));

async function act(control, path, body, okLine, confirmLine) {
    if (confirmLine && !window.confirm(confirmLine)) return false;
    control.disabled = true;
    say(pageState, '');
    try {
        const { response, data } = await call(path, {
            method: 'POST',
            body: JSON.stringify({ business_id: business.business_id, ...body })
        });
        if (!response.ok) {
            say(pageState, data.error || 'That did not work.', 'error');
            return false;
        }
        say(pageState, typeof okLine === 'function' ? okLine(data) : okLine, 'ok');
        await loadPosts();
        return true;
    } catch {
        say(pageState, 'The network did not answer. Try again.', 'error');
        return false;
    } finally {
        control.disabled = false;
    }
}

function blogWords(body) {
    const n = String(body || '').trim().split(/\s+/).filter(Boolean).length;
    return `${n} ${n === 1 ? 'word' : 'words'}`;
}

function renderRow(item) {
    const row = el('article', `tool-row${item.status === 'live' ? '' : ' is-off'}`);

    const name = item.status === 'live'
        ? el('a', 'tool-row-name', item.title)
        : el('h3', 'tool-row-name', item.title);
    if (item.status === 'live') {
        name.href = item.url;
        name.target = '_blank';
        name.rel = 'noopener';
    }
    row.append(name);

    const bits = [
        item.status === 'live' ? `Live${item.pinned ? ' · leads the page' : ''}`
            : item.status === 'removed' ? 'Taken down by KuikAR' : 'Draft',
        item.published_at ? `published ${day(item.published_at)}` : `saved ${day(item.updated_at)}`,
        `${item.views} ${item.views === 1 ? 'reader' : 'readers'}`,
        blogWords(item.body)
    ];
    row.append(el('p', 'tool-row-meta', bits.join(' · ')));
    row.append(el('p', 'tool-row-meta', `blog.kuikar.com/${business.slug}/${item.word}`));
    if (item.status === 'removed' && item.review_note) {
        row.append(el('p', 'tool-row-meta', `Why: ${item.review_note}`));
    }

    const actions = el('div', 'tool-row-actions');
    const edit = button('Edit');
    edit.addEventListener('click', () => fillForm(item));
    actions.append(edit);

    if (item.status === 'draft') {
        const go = button('Publish', { primary: true });
        go.addEventListener('click', () => act(go, '/api/blog/publish', { id: item.id },
            (data) => `Live at ${data.post.url}`));
        actions.append(go);
    }
    if (item.status === 'live') {
        const lead = button(item.pinned ? 'Unpin' : 'Pin first', { primary: !item.pinned });
        lead.addEventListener('click', () => act(lead, '/api/blog/pin', { id: item.id, pinned: !item.pinned },
            item.pinned ? 'No post leads the page now.' : 'This post leads the page.'));
        actions.append(lead);
        const back = button('Hide');
        back.addEventListener('click', () => act(back, '/api/blog/unpublish', { id: item.id },
            'Taken off your page. The words are kept.'));
        actions.append(back);
    }
    const del = button('Delete');
    del.addEventListener('click', () => act(del, '/api/blog/delete', { id: item.id }, 'The post is gone.',
        'Delete this post for good? Its words and picture are removed.'));
    actions.append(del);
    row.append(actions);
    return row;
}

function grouped() {
    const at = { live: [], draft: [], removed: [] };
    for (const item of posts) (at[item.status] || at.draft).push(item);
    for (const key of Object.keys(at)) {
        at[key].sort((a, b) => String(b.published_at || b.updated_at)
            .localeCompare(String(a.published_at || a.updated_at)));
    }
    return at;
}

function refreshCounts() {
    const at = grouped();
    $('count-live').textContent = String(at.live.length);
    $('count-draft').textContent = String(at.draft.length);
    $('count-gone').textContent = String(at.removed.length);
    $('blog-cap').textContent = `${at.live.length} of ${liveMax} posts on your page. Drafts do not count.`;
    setPanelNote(`${at.live.length} live · ${at.draft.length} draft${at.draft.length === 1 ? '' : 's'}`);
    return at;
}

function fillList() {
    const at = grouped();
    const panes = [['live', at.live, 'Nothing is published yet. Write a post and publish it.'],
        ['draft', at.draft, 'No drafts.'],
        ['gone', at.removed, 'KuikAR has not taken any post down.']];
    for (const [tab, items, empty] of panes) {
        const pane = $(`pane-${tab}`);
        pane.replaceChildren();
        if (!items.length) pane.append(el('p', 'hint', empty));
        else items.forEach((item) => pane.append(renderRow(item)));
    }
    refreshCounts();
    listCard.hidden = false;
}

async function loadPosts() {
    if (!business) return;
    const { response, data } = await call(`/api/blog/mine/${encodeURIComponent(business.business_id)}`, { method: 'GET' });
    if (!response.ok) {
        say(pageState, data.error || 'Your posts could not be loaded.', 'error');
        return;
    }
    posts = data.posts || [];
    liveMax = Number(data.live_max) || liveMax;
    fillList();
}

/* ---------- Start ---------- */

function show(which) {
    gate.hidden = which !== 'out';
    noBiz.hidden = which !== 'nobiz';
    retryCard.hidden = which !== 'retry';
    chooseCard.hidden = which !== 'app';
    editorCard.hidden = which !== 'app';
    if (which !== 'app') listCard.hidden = true;
}

function paintPage() {
    pageHint.textContent = `${business.name} reads at blog.kuikar.com/${business.slug}.`;
    paintWordHint();
}

async function chooseBusiness(chosen) {
    business = chosen;
    businessField.value = chosen.business_id;
    remember(chosen.business_id);
    resetForm();
    paintPage();
    say(pageState, '');
    await loadPosts();
}

businessField.addEventListener('change', async () => {
    const chosen = (businessesCache || []).find((b) => b.business_id === businessField.value);
    if (chosen) await chooseBusiness(chosen);
});

let businessesCache = null;

async function loadAccount(person) {
    say(pageState, '');
    if (!person) { show('out'); return; }
    try {
        const { response, data } = await call('/api/blog/businesses', { method: 'GET' });
        if (response.status === 401) { show('out'); return; }
        if (!response.ok) {
            say(pageState, data.error || 'Your businesses could not be loaded.', 'error');
            show('retry');
            return;
        }
        businessesCache = data.businesses || [];
        if (!businessesCache.length) { show('nobiz'); return; }
        const held = readRemembered();
        business = businessesCache.find((b) => b.business_id === held) || businessesCache[0];
        businessField.replaceChildren(...businessesCache.map((b) => {
            const option = el('option', '', b.name);
            option.value = b.business_id;
            return option;
        }));
        businessField.value = business.business_id;
        remember(business.business_id);
        paintPage();
        show('app');
        await loadPosts();
    } catch (error) {
        say(pageState, error?.data?.error || 'Your businesses could not be loaded.', 'error');
        show('retry');
    }
}

(async () => {
    const person = await currentPerson();
    mountShell({
        here: 'Blog',
        product: 'Blog',
        tool: 'blog',
        glyph: '/assets/platform-blog-glyph.svg?v=158',
        person,
        doors: person ? [['#blog-new', 'Write a post', 'pencil'], ['#blog-list', 'Your posts', 'file-text']] : [],
        note: person ? '' : 'Sign in to write.',
        trust: [['eye', 'A published post is readable by anyone with the address'],
            ['shield-check', 'The one link in a post is checked before it goes live']],
        links: [['/', 'Write'], ['https://account.kuikar.com', 'Your account']]
    });
    resetForm();
    $('blog-retry-btn').addEventListener('click', () => loadAccount(person));
    await loadAccount(person);
})();
