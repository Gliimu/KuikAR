/* tool.js — the bar and the footer worn by the KuikAR tools that are not boards.

   The board products (shop.kuikar.com, jobs.kuikar.com) each own a header() inside their own app, because
   their row carries the department drawer, the filter sheet and the search modal. A tool page has none of
   those: it needs the brand so the reader knows whose platform they are on, the dots that lead to the rest
   of KuikAR, and the face that says whether they are signed in. This module builds exactly that from the
   same stylesheet and the same Products panel the boards use, so one catalogue drives every surface.

   It is deliberately not a router: a tool page is one file, and the page keeps its own markup between the
   bar and the footer. */

import { esc } from '/market/js/format.js?v=179';
import { icon } from '/market/js/icons.js?v=179';
import { productsMenu, productsToggle } from '/market/js/views/parts.js?v=179';
import { productMark } from '/landing/product-list.js?v=179';
import { accountDoors, SIGN_OUT_LABEL } from '/js/utils/account-menu.js?v=179';

const ACCOUNT_CLASS = 'show-account';
const PRODUCTS_CLASS = 'show-products';

/* Production serves the page and the API from one host — the Worker proxies /api/* to Render — while a
   local preview has no API of its own and asks production, whose CORS allowlist already accepts localhost.
   Same answer every tool page reached for before this file existed. */
export const API = location.hostname.endsWith('kuikar.com') ? '' : 'https://kuikar.com';

/* The lights are the member's one choice for all of KuikAR, read by the shared head script and written
   back through it, so a tool page a visitor has never set a switch on still starts where the shop board
   left off. The phone's chrome follows the bar, read from the token rather than repeated. */
export function setTheme(theme, remember = true) {
    document.documentElement.dataset.theme = theme;
    const tint = document.querySelector('meta[name="theme-color"]');
    if (tint) {
        tint.setAttribute('content',
            getComputedStyle(document.documentElement).getPropertyValue('--head-tint').trim() || '#f8f2e9');
    }
    if (remember) window.KuikarLights?.set(theme);
    for (const opt of document.querySelectorAll('[data-theme-set]')) {
        opt.setAttribute('aria-pressed', String(opt.dataset.themeSet === theme));
    }
}

export function startTheme() {
    setTheme(document.documentElement.dataset.theme || 'light', false);
}

// The shared sealed cookie is the whole sign-in a tool needs; no tool has its own account.
export async function currentPerson() {
    try {
        const response = await fetch(`${API}/api/session/state`, { credentials: 'include', cache: 'no-store' });
        const data = await response.json().catch(() => ({}));
        return data && data.signedIn ? data.profile : null;
    } catch {
        return null;
    }
}

const initials = (text) => String(text || '?').trim().charAt(0).toUpperCase();

/* The account panel is a list of places you can go, so a row whose address is the page you are standing on is
   removed before the panel is drawn — a door to the room you are in reads as a bug, and every section a page
   offers as a #anchor is already in front of the reader. The check keeps a trailing slash honest, because
   /record/ and /record are one page to a person. */
const here = location.pathname.replace(/\/+$/, '');
const elsewhere = ([href]) => !!href && !href.startsWith('#') && href.replace(/\/+$/, '') !== here;

function letters(value) {
    return esc(initials(value));
}

/* One overlay at a time, and the trigger keeps its focus, for the same reason the boards do it that way:
   a panel left open under the next tap looks like part of the page that arrived. */
let lastReturn = null;

function setOpen(className, open, selector, focusSelector, restoreFocus) {
    document.documentElement.classList.toggle(className, open);
    const btn = document.querySelector(selector);
    if (btn?.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', String(open));
    if (open) {
        lastReturn = { ...lastReturn, [className]: document.activeElement };
        if (focusSelector) document.querySelector(focusSelector)?.focus();
        return;
    }
    if (!restoreFocus) return;
    const held = lastReturn?.[className];
    const back = held && held !== document.body && held.isConnected ? held : btn;
    back?.focus();
    lastReturn = null;
}

const setAccount = (open, restoreFocus = false) =>
    setOpen(ACCOUNT_CLASS, open, '[data-account-toggle]', null, restoreFocus);
const setProducts = (open, restoreFocus = false) =>
    setOpen(PRODUCTS_CLASS, open, '[data-products-toggle]', '#tool-products .prod-tile', restoreFocus);
const closeOthers = (except) => {
    if (except !== ACCOUNT_CLASS) setAccount(false);
    if (except !== PRODUCTS_CLASS) setProducts(false);
};

export function bar({ here, product, glyph, person, doors = [], note = '' }) {
    const who = person ? esc(person.name) : 'Account';
    const face = person?.avatar_url
        ? `<img src="${esc(person.avatar_url)}" alt="">`
        : person ? letters(person.name) : productMark('Account', 'disc-glyph');
    const row = ([href, label, glyphName, away]) =>
        `<a class="acct-link" href="${href}"${away ? ' target="_blank" rel="noopener"' : ''}>${icon(glyphName, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></a>`;
    /* The account's own doors, the same four the hub, the till and the two boards print. They leave in a
       fresh tab: a half-written ad or post must not be thrown away to go and read a bill. */
    const acctDoors = person ? `<div class="acct-sep" role="presentation"></div>${
        accountDoors().map((door) => row([door.href, door.label, door.glyph, true])).join('')}` : '';
    const theme = document.documentElement.dataset.theme;
    return `
        <header class="topbar">
            <div class="head-row">
                <a class="brand" href="/" aria-label="KuikAR ${esc(product)}">
                    <img class="mk-mark" src="${glyph}" width="30" height="30" alt=""><span>KuikAR</span>
                </a>
                <nav class="head-nav" aria-label="KuikAR tools">
                    ${productsToggle('tool-products')}
                    <button class="avatar-btn" type="button" data-account-toggle
                        aria-expanded="${document.documentElement.classList.contains(ACCOUNT_CLASS)}"
                        aria-controls="tool-account" aria-label="${who}" title="${who}">
                        <span class="avatar-disc" aria-hidden="true">${face}</span>
                        <span class="avatar-caret" aria-hidden="true">${icon('chevron-down')}</span>
                    </button>
                </nav>
                ${productsMenu(here, 'tool-products')}
                <div class="acct" id="tool-account" aria-label="Account">
                    <div class="acct-col">
                        ${person ? `
                        <div class="acct-who">
                            ${person.avatar_url
                                ? `<span class="acct-face"><img src="${esc(person.avatar_url)}" alt=""></span>`
                                : `<span class="acct-face" aria-hidden="true">${letters(person.name)}</span>`}
                            <span class="acct-who-text">
                                <strong>${esc(person.name)}</strong>
                                <span>@${esc(person.username)}</span>
                            </span>
                        </div>` : ''}
                        <p class="acct-title">${person ? 'Your account' : 'Your visit'}</p>
                        ${doors.filter(elsewhere).map(row).join('')}
                        ${note ? `<p class="acct-quiet">${esc(note)}</p>` : ''}${acctDoors}
                    </div>
                    <div class="theme-set">
                        <p class="theme-set-label">Lights</p>
                        <button class="theme-opt" type="button" data-theme-set="light"
                            aria-pressed="${theme !== 'dark'}">${icon('sun', { class: 'mk-ico-sm' })}Day</button>
                        <button class="theme-opt" type="button" data-theme-set="dark"
                            aria-pressed="${theme === 'dark'}">${icon('moon', { class: 'mk-ico-sm' })}Night</button>
                    </div>
                    <div class="acct-foot">
                        <span class="acct-region">${icon('globe', { class: 'mk-ico-sm' })}Nigeria · English · ₦</span>
                        ${person
                            ? '<button class="btn btn-sm btn-ghost acct-signout" type="button" data-sign-out>'
                                + `${icon('log-out', { class: 'mk-ico-sm' })}${SIGN_OUT_LABEL}</button>`
                            : `<a class="btn btn-sm btn-ghost acct-signin" href="https://account.kuikar.com">${
                                icon('user', { class: 'mk-ico-sm' })}Sign in</a>`}
                    </div>
                </div>
            </div>
        </header>`;
}

/* The same foot the boards wear, and the same order: what KuikAR promises, the year, then the doors. A tool
   page adds its own sibling doors — a link manager points at the form, an ad seller points at the money — and
   the four central documents stay because terms, privacy and contact are one set of pages at kuikar.com
   rather than a page per product. */
export function footer({ trust = [], links = [] } = {}) {
    const glyph = ([name, line]) => `<li>${icon(name, { class: 'mk-ico-sm' })}${esc(line)}</li>`;
    return `
        <footer class="footer">
            ${trust.length ? `<ul class="footer-trust">${trust.map(glyph).join('')}</ul>` : ''}
            <p class="footer-foot"><span>&copy; ${new Date().getFullYear()} KuikAR</span></p>
            <nav class="footer-links">
                <a href="https://kuikar.com">About KuikAR</a>
                ${links.map(([href, label]) => `<a href="${href}">${esc(label)}</a>`).join('')}
                <a href="https://kuikar.com/terms">Terms</a>
                <a href="https://kuikar.com/privacy">Privacy</a>
                <a href="https://blog.kuikar.com">Blog</a>
                <a href="https://kuikar.com/support">Support</a>
                <a href="https://kuikar.com/contact">Contact</a>
            </nav>
        </footer>`;
}

/* The bar is written into the page before any of it works, so a page that fails its own data call still
   shows a way out. Wiring lives here rather than in each tool because the two panels, the escape key and
   the lights are the same behaviour everywhere. */
export function wireShell() {
    document.addEventListener('click', (event) => {
        const opened = document.documentElement.classList;
        if (event.target.closest('[data-products-toggle]')) {
            const open = !opened.contains(PRODUCTS_CLASS);
            closeOthers(PRODUCTS_CLASS);
            setProducts(open, !open);
            return;
        }
        if (event.target.closest('[data-products-close]')) {
            setProducts(false, true);
            return;
        }
        if (event.target.closest('[data-account-toggle]')) {
            const open = !opened.contains(ACCOUNT_CLASS);
            closeOthers(ACCOUNT_CLASS);
            setAccount(open);
            return;
        }
        if (event.target.closest('#tool-account [href], #tool-account .acct-link')) {
            setAccount(false);
            return;
        }
        const lights = event.target.closest('[data-theme-set]');
        if (lights) {
            setTheme(lights.dataset.themeSet, true);
            return;
        }
        if (event.target.closest('[data-sign-out]')) {
            signOut();
            return;
        }
        if (opened.contains(PRODUCTS_CLASS)
            && !event.target.closest('#tool-products') && !event.target.closest('[data-products-toggle]')) {
            setProducts(false);
        }
        if (opened.contains(ACCOUNT_CLASS)
            && !event.target.closest('#tool-account') && !event.target.closest('[data-account-toggle]')) {
            setAccount(false);
        }
    });

    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        if (document.documentElement.classList.contains(PRODUCTS_CLASS)) setProducts(false, true);
        else if (document.documentElement.classList.contains(ACCOUNT_CLASS)) setAccount(false, true);
    });
}

/* Ending the shared session ends it on every KuikAR product, which is what a visible Sign out has meant
   since the seal existed. A failed call still leaves the page: the cookie is HttpOnly, so the browser is
   asked once and the reload is the answer either way. */
export async function signOut() {
    try {
        await fetch(`${API}/api/session/forget`, {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }
        });
    } catch {
        /* the reload below is the honest retry */
    }
    window.location.reload();
}

/* The panel's one informative line, written after the fact: a page learns its own counts from its first data
   call, and the bar is already painted by then. Empty text removes the line rather than leaving a gap, so a
   page never shows a sentence that no longer applies. */
export function setPanelNote(text) {
    const panel = document.querySelector('#tool-account .acct-col');
    if (!panel) return;
    let line = panel.querySelector('.acct-quiet');
    if (!text) { line?.remove(); return; }
    if (!line) {
        line = document.createElement('p');
        line.className = 'acct-quiet';
        panel.append(line);
    }
    line.textContent = text;
}

/* One mount call per page: the theme first so the bar is painted in the lights the reader chose, then the
   bar and the foot into the two placeholders the page leaves around its own markup, then the wiring. */
export function mountShell({ here, product, glyph, person, doors, note, trust = [], links = [], tool }) {
    document.documentElement.dataset.tool = tool;
    startTheme();
    const host = document.getElementById('tool-bar');
    host.innerHTML = bar({ here, product, glyph, person, doors, note });
    document.getElementById('tool-foot').innerHTML = footer({ trust, links });
    wireShell();
    return host;
}
