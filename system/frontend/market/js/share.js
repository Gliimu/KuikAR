// share.js
// A shop's address is the one thing a vendor can put on a poster, a receipt or a status, so the board
// has to make it easy to send. Where the operating system keeps its own share sheet the door opens that —
// it is the only way onto Instagram, TikTok or a contact's number. Everywhere else the door opens a short
// list of the places a link actually travels, with the address itself under them for anywhere the list
// does not name.

import { esc } from './format.js?v=176';
import { icon } from './icons.js?v=176';

const encode = (value) => encodeURIComponent(String(value ?? ''));

// Absolute, because a shared link has to open for the person receiving it. A page already carries the
// address it is about, so the caller only names the route.
export function shareUrl(path) {
    try {
        return new URL(path, window.location.origin).href;
    } catch {
        return window.location.href;
    }
}

/* Named rows, not logos: a hand-drawn brand mark is wrong more often than it is right, and a row that
   says what it opens needs no picture. WhatsApp leads because it carries more market links than the rest. */
export function shareTargets({ url, title = '', words = '' }) {
    const lead = words || title;
    const sentence = lead ? `${lead} — ${url}` : url;
    return [
        { name: 'WhatsApp', href: `https://wa.me/?text=${encode(sentence)}` },
        { name: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${encode(url)}` },
        { name: 'X', href: `https://twitter.com/intent/tweet?url=${encode(url)}&text=${encode(title)}` },
        { name: 'Telegram', href: `https://t.me/share/url?url=${encode(url)}&text=${encode(sentence)}` },
        { name: 'Email', href: `mailto:?subject=${encode(title || url)}&body=${encode(sentence)}` }
    ];
}

export function shareDoor({ url, title = '', label = 'Share', className = 'btn btn-sm' }) {
    if (!url) return '';
    return '<span class="share-hold">'
        + `<button class="share-door ${esc(className)}" type="button" data-share`
        + ` data-share-url="${esc(url)}" data-share-title="${esc(title)}"`
        + ' aria-expanded="false"'
        + ` title="${esc(label)}">${icon('share-2')}${esc(label)}</button>`
        + '</span>';
}

function shut(door) {
    if (!door) return;
    door.removeAttribute('data-share-open');
    door.setAttribute('aria-expanded', 'false');
    door.parentElement?.querySelector('.share-list')?.remove();
}

function shutAll() {
    document.querySelectorAll('[data-share-open]').forEach(shut);
}

async function copyInto(url) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            return true;
        }
    } catch { /* refused, or a browser that only offers the API over https */ }
    return false;
}

function open(door, url, title) {
    const host = door.parentElement;
    if (!host) return;
    const list = document.createElement('div');
    list.className = 'share-list';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Share this page');

    for (const target of shareTargets({ url, title })) {
        const row = document.createElement('a');
        row.className = 'share-row';
        row.href = target.href;
        row.target = '_blank';
        row.rel = 'noopener';
        row.textContent = target.name;
        list.append(row);
    }

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'share-row share-copy';
    copy.textContent = 'Copy link';
    copy.addEventListener('click', async () => {
        copy.disabled = true;
        if (await copyInto(url)) {
            copy.textContent = 'Link copied';
            window.setTimeout(() => shut(door), 900);
            return;
        }
        /* Without the clipboard API the address is the next best thing: written out where it can be
           selected and copied by hand, rather than a button that quietly does nothing. */
        const shown = document.createElement('p');
        shown.className = 'share-addr';
        shown.textContent = url;
        copy.parentElement?.append(shown);
        copy.textContent = 'Select the address and copy it';
    });
    list.append(copy);

    host.append(list);
    door.setAttribute('data-share-open', '1');
    door.setAttribute('aria-expanded', 'true');
    /* The list hangs from the door's right edge because that is where the plate's doors stand. A listing
       card's door sits against the page's left, where that would run half the box off screen, so it turns
       round and hangs from the left edge instead. */
    if (list.getBoundingClientRect().left < 10) {
        list.style.right = 'auto';
        list.style.left = '0';
    }
    list.querySelector('.share-row')?.focus({ preventScroll: true });
}

export function wireShare(root = document) {
    for (const door of root.querySelectorAll('[data-share]')) {
        if (door.dataset.shareWired) continue;
        door.dataset.shareWired = '1';
        door.addEventListener('click', async (event) => {
            event.preventDefault();
            if (door.hasAttribute('data-share-open')) {
                shut(door);
                return;
            }
            shutAll();
            const url = door.dataset.shareUrl || window.location.href;
            const title = door.dataset.shareTitle || document.title;
            if (typeof navigator.share === 'function') {
                try {
                    // Has to be raised inside the click, before anything is awaited.
                    await navigator.share({ title, url });
                    return;
                } catch (error) {
                    /* A sheet the person closed leaves nothing to say. A browser that advertises the API
                       and refuses it — some desktop builds until the site is installed — falls through
                       to the list instead of looking like a dead button. */
                    if (error?.name === 'AbortError' || error?.name === 'NotAllowedError') return;
                }
            }
            open(door, url, title);
        });
    }

    if (document.documentElement.dataset.shareArmed) return;
    document.documentElement.dataset.shareArmed = '1';
    document.addEventListener('click', (event) => {
        if (event.target.closest('.share-door') || event.target.closest('.share-list')) return;
        shutAll();
    });
    /* Capture, because the board's own Escape handlers already sit on document and one of them stops the
       event: a sheet that ignores the key a person is pressing to close it is worse than one that closes
       twice. */
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        const door = document.querySelector('[data-share-open]');
        if (!door) return;
        shut(door);
        door.focus({ preventScroll: true });
    }, true);
}
