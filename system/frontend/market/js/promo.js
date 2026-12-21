// promo.js
// The one sentence the platform writes to everybody on the board: a promotion, a seasonal greeting,
// a fact worth noticing once. It is painted above the bar, it opens one door, and its cross puts it
// away. The words come from /api/board/strip, which the console edits; nothing here decides what is
// announced.
//
// A dismissal is remembered against the sentence itself rather than as a switch. So the notice stays
// away on the device that closed it, and the day the admin writes a different one it returns by itself —
// which is the difference between a person who does not want to be told and a page that has stopped
// telling anybody anything.

import { BACKEND_URL } from '/js/config/backend.js?v=156';
import { esc } from './format.js?v=156';
import { icon } from './icons.js?v=156';

const OFF_KEY = 'market-promo-off';
// Held in the module, not in storage: a page load asks once, and a route change inside it repaints from
// the same answer instead of calling the backend for every view.
let stated = null;
let asked = null;

function dismissed() {
    try {
        return localStorage.getItem(OFF_KEY) || '';
    } catch {
        return '';
    }
}

export function askForStrip() {
    if (asked) return asked;
    asked = fetch(`${BACKEND_URL}/api/board/strip`, { cache: 'no-store' })
        .then(response => (response.ok ? response.json() : {}))
        .then(payload => {
            const text = String(payload.text || '').trim().slice(0, 160);
            const href = String(payload.href || '').trim();
            stated = text ? { text, href } : null;
            return stated;
        })
        .catch(() => null);
    return asked;
}

function markup() {
    if (!stated || stated.text === dismissed()) return '';
    const words = `<span class="promo-text">${esc(stated.text)}</span>`;
    const door = stated.href
        ? `<a class="promo-link" href="${esc(stated.href)}">${icon('megaphone')}${words}${icon('arrow-right', { class: 'promo-arrow' })}</a>`
        : `<span class="promo-link">${icon('megaphone')}${words}</span>`;
    return `<div class="promo"><p class="promo-row">${door}`
        + `<button class="promo-x" type="button" data-promo-close aria-label="Hide this notice">${icon('x')}</button>`
        + '</p></div>';
}

// The band is drawn after the page, never written into header(): the bar is rebuilt on every route
// change, and the answer to the strip request arrives some time after the first one. Painting it here
// keeps that to a single insertion point, so there is never a second copy of the sentence on the page.
export function paintStrip(root) {
    const bar = root.querySelector('.topbar');
    if (!bar) return false;
    const live = root.querySelector('.promo');
    const wanted = markup();
    if (!wanted) {
        if (live) live.remove();
        return !!live;
    }
    if (live && live.dataset.text === stated.text) return false;
    const host = document.createElement('div');
    host.innerHTML = wanted;
    const band = host.firstElementChild;
    band.dataset.text = stated.text;
    if (live) live.replaceWith(band);
    else bar.before(band);
    return true;
}

export function hideStrip(root) {
    const live = root.querySelector('.promo');
    if (live) {
        try {
            localStorage.setItem(OFF_KEY, live.dataset.text || '');
        } catch {
            /* private mode: the notice comes back next load, which is the honest fallback */
        }
        live.remove();
    }
    return !!live;
}
