// feed.js — a business's public blog page at blog.kuikar.com/<business>.
//
// This is the page a business sends people to. It is read without signing in, and it holds only what the
// business published: the API has already dropped the drafts, put the leading post first and counted the reader,
// so there is nothing for this file to decide. Every word coming back is written with textContent — a post is
// somebody else's sentences, and the page must not run them.
//
// The address carries the tenant, so the page reads the business from location.pathname rather than a query
// string: a business's own word is what a customer types, or what survives being pasted into a chat.

import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=159';

const $ = (id) => document.getElementById(id);

const stateLine = $('feed-state');
const plate = $('feed-plate');
const mark = $('feed-mark');
const nameLine = $('feed-name');
const whereLine = $('feed-where');
const missingCard = $('feed-missing');
const missingLine = $('feed-missing-line');
const retryCard = $('feed-retry');
const retryBtn = $('feed-retry-btn');
const body = $('feed-body');
const items = $('blog-items');
const foot = $('feed-foot');

// A business word is what 052 lets a slug be, and the API looks the business up by it. Anything longer or
// stranger is not an address this page can answer, so it is said here instead of asking the server.
const WORD = /^[a-z0-9][a-z0-9-]{0,38}$/;

const GLYPH = '/assets/platform-blog-glyph.svg?v=159';

let word = '';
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
    img.loading = 'lazy';
    into.append(img);
}

const letterOf = (text) => String(text || '?').trim().charAt(0).toUpperCase() || '?';

/* A page is worth finding, so the head takes the business's own words once they arrive. Nothing here is read
   by a person — it is what a chat preview and a search result show when somebody sends the address on. */
function setMeta(attr, key, value) {
    let node = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!node) {
        node = document.createElement('meta');
        node.setAttribute(attr, key);
        document.head.append(node);
    }
    node.setAttribute('content', value);
}

function describe(business, posts) {
    const title = `${business.name} — blog on KuikAR`;
    const line = posts.length
        ? `What ${business.name} has been telling its customers: ${posts.length} ${posts.length === 1 ? 'post' : 'posts'}, written by the business.`
        : `${business.name} keeps a page on KuikAR for its news, and has not published a post yet.`;
    document.title = title;
    setMeta('name', 'description', line);
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', line);
    setMeta('property', 'og:url', `https://blog.kuikar.com/${business.slug}`);
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', line);
    if (business.logo_url) setMeta('property', 'og:image', business.logo_url);
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.href = `https://blog.kuikar.com/${business.slug}`;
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

const readers = (count) => {
    const n = Number(count) || 0;
    return `${n} ${n === 1 ? 'reader' : 'readers'}`;
};

function itemNode(post) {
    const link = el('a', 'blog-item');
    link.href = `/${word}/${post.word}`;

    const thumb = el('span', 'blog-thumb');
    picture(thumb, post.image_url, letterOf(post.title));
    link.append(thumb);

    const wrap = el('span', 'blog-item-body');
    wrap.append(el('span', 'blog-item-title', post.title));
    if (post.excerpt) wrap.append(el('span', 'blog-item-ex', post.excerpt));
    wrap.append(el('span', 'blog-item-meta', [shortDay(post.published_at), readers(post.views)].filter(Boolean).join(' · ')));
    link.append(wrap);
    link.append(el('span', 'blog-item-go', 'Read'));
    return link;
}

function show(which) {
    plate.hidden = which !== 'page';
    body.hidden = which !== 'page';
    missingCard.hidden = which !== 'missing';
    retryCard.hidden = which !== 'retry';
}

function paint(data) {
    const business = data.business;
    const posts = Array.isArray(data.posts) ? data.posts : [];

    picture(mark, business.logo_url, letterOf(business.name));
    nameLine.textContent = business.name;
    const opened = longDay(business.since);
    whereLine.textContent = [
        `blog.kuikar.com/${business.slug}`,
        posts.length ? `${posts.length} ${posts.length === 1 ? 'post' : 'posts'}` : 'No post yet',
        opened ? `On KuikAR since ${opened}` : ''
    ].filter(Boolean).join('  ·  ');

    items.textContent = '';
    for (const post of posts) items.append(itemNode(post));

    foot.textContent = posts.length
        ? 'These posts were written by the business. KuikAR checks the one link in a post before it goes live.'
        : 'Nothing published yet. This page fills up as the business writes.';

    say('');
    show('page');
    describe(business, posts);
    return posts;
}

async function load() {
    say('Loading…');
    let response;
    let data;
    try {
        ({ response, data } = await fetchJson(`/api/blog/page/${encodeURIComponent(word)}`));
    } catch {
        say('The page did not answer. Try again in a moment.', 'error');
        show('retry');
        return;
    }

    /* A page is only declared absent when the API itself said so in its own words. An edge or an older
       build can answer a request with an HTML error at 404, and "no business keeps a page here" would
       then be a sentence about a fault in KuikAR rather than about the address — which is what the retry
       card below is for. */
    const said = Boolean(data && data.error) && !data.business;
    if (said && (response.status === 404 || response.status === 503)) {
        document.title = 'No page at that address — KuikAR';
        show('missing');
        missingLine.textContent = response.status === 404
            ? 'No business keeps a page at that address on KuikAR. It may still be writing its first post somewhere else.'
            : data.error;
        say('');
        return;
    }
    if (data && data.error && !data.business) {
        say(data.error, 'error');
        show('retry');
        return;
    }
    if (!data || !data.business) {
        say('The page came back empty. Try again.', 'error');
        show('retry');
        return;
    }

    const posts = paint(data);
    ownerNote(word, posts, signedIn);
}

/* The owner of a page is the only visitor for whom "write here" means anything, and the list of an account's
   businesses sits behind sign-in. A reader never waits for that call; an owner gets the door and their own
   numbers in the panel, which is what makes the public page worth opening from a phone. */
async function ownerNote(slug, posts, person) {
    setPanelNote(posts.length ? `${posts.length} live on this page` : 'Nothing published here yet');
    if (!person) return;
    try {
        const { data } = await fetchJson('/api/blog/businesses');
        const mine = (data.businesses || []).find((item) => item.slug === slug);
        if (!mine) return;
        mountShell(barProps(person, {
            href: 'https://blog.kuikar.com/',
            label: 'Write on this page',
            note: `You own this page: ${mine.posts.live} live, ${mine.posts.draft} in draft.`
        }));
    } catch {
        /* the bar already painted is a working bar */
    }
}

function barProps(person, owner = null) {
    const doors = owner
        ? [[owner.href, owner.label, 'pencil'], ['https://shop.kuikar.com', 'Market', 'external-link']]
        : [['https://kuikar.com', 'What KuikAR does', 'external-link'],
            ['https://shop.kuikar.com', 'Browse the Market', 'external-link']];
    return {
        here: 'Blog',
        product: 'Blog',
        tool: 'blog',
        glyph: GLYPH,
        person,
        doors,
        note: owner ? owner.note : (person ? '' : 'You do not need an account to read this page.'),
        trust: [['pencil', 'Written by the business itself'],
            ['shield-check', 'A post\'s link is checked before it goes live']],
        links: [['https://blog.kuikar.com/', 'Write a post'], ['https://account.kuikar.com', 'Your account']]
    };
}

retryBtn.addEventListener('click', () => load());

(async () => {
    word = decodeURIComponent(location.pathname.split('/').filter(Boolean)[0] || '').toLowerCase();
    signedIn = await currentPerson();
    mountShell(barProps(signedIn));

    if (!WORD.test(word)) {
        document.title = 'No page at that address — KuikAR';
        show('missing');
        missingLine.textContent = 'A blog page is addressed by the business\'s own word, like blog.kuikar.com/your-shop.';
        return;
    }
    await load();
})();
