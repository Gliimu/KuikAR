// post.js — one published post, at blog.kuikar.com/<business>/<post>.
//
// The reader is already here: the address came from a chat, a shop window or the business's own receipt, so this
// page's job is to get out of the way of the words. The server hands back the post split into paragraphs and has
// already refused to answer for a draft, a hidden post or a post on a business that does not exist — so a 404 here
// is the honest answer, not a state to dress up.
//
// Every sentence a business wrote is put on the page with textContent, and the one link it offers carries
// rel="nofollow" from the shell: a post is the business's voice, not a recommendation from KuikAR.

import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=155';

const $ = (id) => document.getElementById(id);

const stateLine = $('post-state');
const back = $('post-back');
const card = $('post-card');
const mark = $('post-mark');
const businessLink = $('post-business');
const metaLine = $('post-meta');
const headline = $('post-head');
const figure = $('post-figure');
const image = $('post-img');
const prose = $('post-prose');
const askWrap = $('post-linkwrap');
const askLink = $('post-link');
const copyBtn = $('post-copy');
const address = $('post-address');
const nextCard = $('post-next');
const nextTitle = $('post-next-title');
const nextList = $('post-next-list');
const missingCard = $('post-missing');
const missingLine = $('post-missing-line');
const retryCard = $('post-retry');
const retryBtn = $('post-retry-btn');

const WORD = /^[a-z0-9][a-z0-9-]{0,38}$/;
const POST_WORD = /^[a-z0-9][a-z0-9-]{0,58}$/;
const GLYPH = '/assets/platform-blog-glyph.svg?v=155';

let businessWord = '';
let signedIn = null;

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

async function fetchJson(path) {
    const response = await fetch(`${API}${path}`, { credentials: 'include', cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    return { response, data };
}

const letterOf = (text) => String(text || '?').trim().charAt(0).toUpperCase() || '?';

function picture(into, url, letter) {
    into.textContent = '';
    if (!url) {
        into.textContent = letter;
        into.classList.add('is-letter');
        return;
    }
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    into.append(img);
}

function setMeta(attr, key, value) {
    let node = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!node) {
        node = document.createElement('meta');
        node.setAttribute(attr, key);
        document.head.append(node);
    }
    node.setAttribute('content', value);
}

const longDay = (stamp) => {
    const at = new Date(stamp);
    return Number.isNaN(at.getTime()) ? ''
        : at.toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' });
};

const shortDay = (stamp) => {
    const at = new Date(stamp);
    return Number.isNaN(at.getTime()) ? ''
        : at.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
};

const host = (url) => {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
};

/* A post is worth sharing, and a share is only as good as the preview. The head takes the post's own title and
   opening line, and its picture when the business attached one, so a link sent on WhatsApp shows the story. */
function describe(post, business) {
    const title = `${post.title} — ${business.name}`;
    const line = post.excerpt || `A post by ${business.name} on KuikAR.`;
    document.title = title;
    setMeta('name', 'description', line.slice(0, 200));
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', line.slice(0, 200));
    setMeta('property', 'og:url', `https://blog.kuikar.com/${business.slug}/${post.word}`);
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', line.slice(0, 200));
    if (post.image_url) setMeta('property', 'og:image', post.image_url);
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.href = `https://blog.kuikar.com/${business.slug}/${post.word}`;
}

// The writer separates paragraphs with an empty line; a single line inside one is a break the reader meant, so
// it survives as a line break rather than being glued onto the sentence before it.
function paragraph(text) {
    const node = el('p');
    const lines = String(text).split('\n');
    lines.forEach((line, at) => {
        if (at) node.append(el('br'));
        node.append(document.createTextNode(line));
    });
    return node;
}

function teaser(item) {
    const link = el('a', 'blog-item');
    link.href = `/${businessWord}/${item.word}`;

    /* These rows share the feed's row shape, so the picture track is filled rather than left as a gutter:
       the post's own photo when it carries one, its first letter when it does not. */
    const thumb = el('span', 'blog-thumb');
    picture(thumb, item.image_url, letterOf(item.title));
    link.append(thumb);

    const wrap = el('span', 'blog-item-body');
    wrap.append(el('span', 'blog-item-title', item.title));
    wrap.append(el('span', 'blog-item-meta', shortDay(item.published_at)));
    link.append(wrap);
    link.append(el('span', 'blog-item-go', 'Read'));
    return link;
}

function show(which) {
    card.hidden = !['post', 'more'].includes(which);
    back.hidden = !['post', 'more'].includes(which);
    nextCard.hidden = which !== 'more';
    missingCard.hidden = which !== 'missing';
    retryCard.hidden = which !== 'retry';
}

function paint(data) {
    const { post, business } = data;
    const where = `https://blog.kuikar.com/${business.slug}/${post.word}`;

    back.href = `/${business.slug}`;
    back.textContent = `All posts by ${business.name}`;

    picture(mark, business.logo_url, letterOf(business.name));
    businessLink.href = `/${business.slug}`;
    businessLink.textContent = business.name;
    const opened = longDay(post.published_at);
    const readers = Number(post.views) || 0;
    metaLine.textContent = [opened, `${readers} ${readers === 1 ? 'reader' : 'readers'}`]
        .filter(Boolean).join('  ·  ');

    headline.textContent = post.title;

    if (post.image_url) {
        image.src = post.image_url;
        image.alt = post.title;
        image.loading = 'eager';
        figure.hidden = false;
    } else {
        image.removeAttribute('src');
        figure.hidden = true;
    }

    prose.textContent = '';
    const parts = Array.isArray(post.paragraphs) && post.paragraphs.length
        ? post.paragraphs
        : (post.body ? String(post.body).split(/\n/) : []);
    for (const part of parts) prose.append(paragraph(part));

    if (post.link_url) {
        askLink.href = post.link_url;
        askLink.textContent = `Open ${host(post.link_url) || 'the link'}`;
        askWrap.hidden = false;
    } else {
        askWrap.hidden = true;
    }

    address.textContent = where.replace(/^https:\/\//, '');

    nextList.textContent = '';
    for (const item of data.next || []) nextList.append(teaser(item));
    nextTitle.textContent = `More from ${business.name}`;

    describe(post, business);
    setPanelNote(`${business.name} · ${readers} ${readers === 1 ? 'reader' : 'readers'}`);
    say('');
    show(nextList.children.length ? 'more' : 'post');
}

async function load() {
    say('Loading…');
    const postWord = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '').toLowerCase();
    if (!WORD.test(businessWord) || !POST_WORD.test(postWord)) return missing('That is not a post address on KuikAR.');

    let response;
    let data;
    try {
        ({ response, data } = await fetchJson(
            `/api/blog/page/${encodeURIComponent(businessWord)}/${encodeURIComponent(postWord)}`));
    } catch {
        say('The post did not load. Try again in a moment.', 'error');
        show('retry');
        return;
    }

    /* Only the API's own 404 says a post is absent. An edge or an older build answers a request it does not
       know with an HTML error at the same status, and that is a fault to retry, not a sentence about the post. */
    const said = Boolean(data && data.error) && !data.post;
    if (said && response.status === 404) {
        return missing(data.error === 'No post at that address.'
            ? 'This post is not here. It may have been taken down, or rewritten under another address.'
            : data.error);
    }
    if (said && response.status === 503) {
        document.title = 'Blog — KuikAR';
        show('missing');
        missingLine.textContent = data.error || 'The blog is not switched on yet.';
        say('');
        return;
    }
    if (!data || !data.post || !data.business) {
        say((data && data.error) || 'The post came back empty. Try again.', 'error');
        show('retry');
        return;
    }
    paint(data);
    ownerNote(businessWord);
}

function missing(line) {
    document.title = 'No post at that address — KuikAR';
    show('missing');
    missingLine.textContent = line;
    say('');
}

/* The owner reading their own post is the one visitor who wants the way back into the editor, and the account's
   businesses only come back when the sealed cookie is on the request — so a reader never waits for this call. */
async function ownerNote(slug) {
    if (!signedIn) return;
    try {
        const { data } = await fetchJson('/api/blog/businesses');
        const mine = (data.businesses || []).find((item) => item.slug === slug);
        if (!mine) return;
        mountShell(barProps(signedIn, mine));
    } catch {
        /* the bar already painted is a working bar */
    }
}

function barProps(person, owner = null) {
    const doors = owner
        ? [['https://blog.kuikar.com/', 'Write on this page', 'pencil'],
            [`/${owner.slug}`, 'Their posts', 'file-text']]
        : [['https://kuikar.com', 'What KuikAR does', 'external-link'],
            ['https://shop.kuikar.com', 'Browse the Market', 'external-link']];
    return {
        here: 'Blog',
        product: 'Blog',
        tool: 'blog',
        glyph: GLYPH,
        person,
        doors,
        note: owner ? `You own this page: ${owner.posts.live} live, ${owner.posts.draft} in draft.`
            : (person ? '' : 'You do not need an account to read this.'),
        trust: [['pencil', 'Written by the business itself'],
            ['shield-check', 'A post\'s link is checked before it goes live']],
        links: [['https://blog.kuikar.com/', 'Write a post'], ['https://account.kuikar.com', 'Your account']]
    };
}

copyBtn.addEventListener('click', async () => {
    const where = address.textContent;
    try {
        await navigator.clipboard.writeText(`https://${where}`);
        copyBtn.textContent = 'Copied';
    } catch {
        copyBtn.textContent = 'Select it here';
    }
    setTimeout(() => { copyBtn.textContent = 'Copy the address'; }, 2200);
});

retryBtn.addEventListener('click', load);

(async () => {
    businessWord = decodeURIComponent(location.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();
    signedIn = await currentPerson();
    mountShell(barProps(signedIn));
    await load();
})();
