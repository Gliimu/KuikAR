// main.js
// The job board is a small SPA, built the way the marketplace is. The Worker answers every
// extensionless path on jobs.kuikar.com with jobs/home.html, so this file reads the path and builds
// the page. Plain links are used everywhere and upgraded to in-page navigation, which means a cold
// visit to /j/<id> from Google or from a WhatsApp message works even if the script fails.

import { currentEmployer, signOut } from './session.js?v=174';
import { supabase } from '/js/config/supabaseClient.js?v=174';
import { getCategories, getPopularCategories, sendReport } from './api.js?v=174';
import { esc, initials } from './format.js?v=174';
import { icon } from '/market/js/icons.js?v=174';
import { productMark } from '/landing/product-list.js?v=174';
import { getCurrency, getRegion, loadRates, pushAccountPrefs, setCurrency, setRegion, syncAccountPrefs } from '/market/js/prefs.js?v=174';
import { clearShortlist, shortlistCount, toggleSaved } from '/market/js/shortlist.js?v=174';
/* The bell is the market's module, not a copy: a hirer can also run a shop, and one person reading
   either board should see the same notices, because a notice carries the address of the page it is
   about — including the other board's. */
import { noticeBell, refreshNoticeCount, renderNotices } from '/market/js/notices.js?v=174';
import { accountMenu, drawer, errorBox, findModal, headFind, productsMenu, productsToggle, regionSheet, reportSheet, savedFab, subPanel } from './views/parts.js?v=174';
import { renderHome } from './views/home.js?v=174';
import { renderResults } from './views/results.js?v=174';
import { renderPosting } from './views/posting.js?v=174';
import { renderCompany } from './views/company.js?v=174';
import { renderRegister } from './views/register.js?v=174';
import { renderSignIn } from './views/sign-in.js?v=174';
import { renderDashboard } from './views/dashboard.js?v=174';
import { renderApplicants } from './views/applicants.js?v=174';
import { renderCompanyDetails } from './views/company-details.js?v=174';
import { renderPostingForm } from './views/posting-form.js?v=174';
import { renderVerify } from '/market/js/views/verify.js?v=174';
import { renderSupport } from './views/support.js?v=174';
import { renderSaved } from './views/saved.js?v=174';
import { personalProfile, rememberSession, sessionReady, watchSession } from '/js/utils/sessionBridge.js?v=174';

const ROUTES = [
    [/^\/$/, () => ({ view: renderHome })],
    [/^\/search$/, () => ({ view: renderResults })],
    [/^\/support$/, () => ({ view: renderSupport })],
    [/^\/saved$/, () => ({ view: renderSaved })],
    [/^\/notices$/, () => ({ view: renderNotices, anySignIn: true })],
    [/^\/c\/([a-z0-9-]+)$/, m => ({ view: renderResults, categorySlug: m[1] })],
    [/^\/j\/([0-9a-f-]{36})$/, m => ({ view: renderPosting, id: m[1] })],
    [/^\/company\/([a-z0-9-]+)$/, m => ({ view: renderCompany, slug: m[1] })],
    [/^\/start-hiring$/, () => ({ view: renderRegister })],
    [/^\/sign-in$/, () => ({ view: renderSignIn })],
    [/^\/sign-out$/, () => ({ signOutHere: true })],
    [/^\/dashboard$/, () => ({ view: renderDashboard, employerOnly: true })],
    [/^\/dashboard\/applicants$/, () => ({ view: renderApplicants, employerOnly: true })],
    [/^\/dashboard\/profile$/, () => ({ view: renderCompanyDetails, employerOnly: true })],
    [/^\/dashboard\/verify$/, () => ({ view: renderVerify, employerOnly: true, subjectType: 'company' })],
    [/^\/dashboard\/new$/, () => ({ view: renderPostingForm, employerOnly: true, needsIdentity: true })],
    [/^\/dashboard\/edit\/([0-9a-f-]{36})$/, m => ({ view: renderPostingForm, id: m[1], employerOnly: true })]
];

const root = document.getElementById('jobs-root');

// Which overlay is open is kept on <html> rather than on the bar, because render() throws the bar
// away on every route and a panel that is open belongs to the page underneath it, not to the row
// that opened it. The field list, the filter sheet and the search dialog are painted outside
// #jobs-root for the same reason: they are repainted, not rebuilt.
const DRAWER_CLASS = 'show-drawer';
const ACCOUNT_CLASS = 'show-account';
const PRODUCTS_CLASS = 'show-products';
const SHEET_CLASS = 'show-region';
const SEARCH_CLASS = 'show-search';
const REPORT_CLASS = 'show-report';

function setTheme(theme, remember) {
    document.documentElement.dataset.theme = theme;
    const tint = document.querySelector('meta[name="theme-color"]');
    if (tint) {
        // The phone's own chrome takes the bar's colour, read from the token rather than repeated
        // here, so the two can never disagree about which colour is meant.
        tint.setAttribute('content',
            getComputedStyle(document.documentElement).getPropertyValue('--head-tint').trim()
            || (theme === 'dark' ? '#ffffff' : '#0e1110'));
    }
    if (!remember) return;
    // One switch for the whole of KuikAR: the shared head script keeps the choice on this device
    // and hands it to the sister hosts through a .kuikar.com cookie, which localStorage cannot do
    // because it belongs to a single origin.
    window.KuikarLights?.set(theme);
    pushAccountPrefs({ theme });
}

// The account's saved choice, adopted rather than clicked. See the same note in the marketplace.
function adoptTheme(theme) {
    setTheme(theme, false);
    window.KuikarLights?.sync(theme);
}

setTheme(document.documentElement.dataset.theme || 'light', false);

// Two bands, one number each — the bar's own height and, below 760px, the height of the strip the
// two switches move to. Both are measured rather than guessed, because each is whatever its words
// add up to. See the same note in the marketplace's main.js.
let headWatch = null;

function measureHead() {
    const bar = root.querySelector('.topbar');
    if (!bar) return;
    const find = root.querySelector('.head-find');
    const write = () => {
        const style = document.documentElement.style;
        style.setProperty('--head-h', `${Math.round(bar.offsetHeight)}px`);
        style.setProperty('--find-h', `${Math.round(find ? find.offsetHeight : 0)}px`);
    };
    write();
    if (headWatch) headWatch.disconnect();
    headWatch = new ResizeObserver(write);
    headWatch.observe(bar);
    if (find) headWatch.observe(find);
}

// Cached as a promise, not a value, so the panel and the page it sits above can ask for the same
// fields at the same moment and still make one request.
let categoriesPromise = null;
let categoriesCache = [];

function categories() {
    if (!categoriesPromise) {
        categoriesPromise = getCategories()
            .then(list => {
                categoriesCache = list;
                return list;
            })
            .catch(error => {
                categoriesPromise = null;
                throw error;
            });
    }
    return categoriesPromise;
}

let drawerHost = null;
let sheetHost = null;
let findHost = null;
let reportHost = null;

function paintDrawer(activeSlug) {
    if (drawerHost && drawerHost.querySelector('.drawer-link')
        && document.documentElement.classList.contains(DRAWER_CLASS)) return;
    if (!drawerHost) {
        drawerHost = document.createElement('div');
        drawerHost.className = 'drawer-host';
        document.body.appendChild(drawerHost);
    }
    drawerHost.innerHTML = drawer(categoriesCache, activeSlug);
}

function paintSheet() {
    if (!sheetHost) {
        sheetHost = document.createElement('div');
        sheetHost.className = 'sheet-host';
        document.body.appendChild(sheetHost);
    }
    sheetHost.innerHTML = regionSheet();
}

function paintFind() {
    if (!findHost) {
        findHost = document.createElement('div');
        findHost.className = 'find-host';
        document.body.appendChild(findHost);
    }
    findHost.innerHTML = findModal(new URLSearchParams(window.location.search).get('q') || '');
}

/* The report sheet is the one panel whose contents depend on what you are looking at, so it is
   built when it is opened rather than on every route: a vacancy hands over its own id, a company
   page hands over its handle, and the support page hands over nothing and asks the reader to name
   the company. It is painted on <body> with the other four because the bar blurs, and a blurred
   ancestor is the box a fixed panel is measured against. */
function paintReport(ctx) {
    if (!reportHost) {
        reportHost = document.createElement('div');
        reportHost.className = 'report-host';
        document.body.appendChild(reportHost);
    }
    reportHost.innerHTML = reportSheet(ctx);
}

/* ---------- A field's job titles, opened beside it ---------- */

/* The panel is painted on <body> and placed from the row's own rectangle, because the list it
   belongs to scrolls and a scrolling column clips whatever tries to leave its edge. It is pulled
   back inside the window when there is no room to the right, which on a phone there never is. */
let subHost = null;
let subSlug = null;
let subPinned = false;

function hideSub() {
    if (!subHost) return;
    subHost.classList.remove('is-open');
    subSlug = null;
    subPinned = false;
    for (const btn of document.querySelectorAll('#jobs-drawer .sub-toggle')) {
        btn.setAttribute('aria-expanded', 'false');
    }
}

function placeSub(item) {
    const row = (item.querySelector('.drawer-row') || item).getBoundingClientRect();
    const panel = subHost?.firstElementChild?.getBoundingClientRect();
    if (!panel?.width) return;
    const left = Math.min(Math.max(row.right, 10), Math.max(10, window.innerWidth - panel.width - 10));
    const top = Math.min(Math.max(row.top - 6, 10), Math.max(10, window.innerHeight - panel.height - 10));
    subHost.style.setProperty('--sub-left', `${Math.round(left)}px`);
    subHost.style.setProperty('--sub-top', `${Math.round(top)}px`);
}

function showSub(item, pin = false) {
    const slug = item.dataset.slug;
    const html = subPanel(slug, item.dataset.name || '');
    if (!html) return hideSub();
    if (!subHost) {
        subHost = document.createElement('div');
        subHost.className = 'sub-host';
        document.body.appendChild(subHost);
    }
    if (subSlug !== slug) {
        subHost.innerHTML = html;
        subSlug = slug;
    }
    if (pin) subPinned = true;
    subHost.classList.add('is-open');
    placeSub(item);
    for (const btn of document.querySelectorAll('#jobs-drawer .sub-toggle')) {
        btn.setAttribute('aria-expanded', String(btn.closest('.drawer-item') === item));
    }
}

/* A mouse gets the panel by arriving; a finger does not, because the tap that lands on a row is
   going somewhere and does not want a second panel under it. Moving out of a row deliberately does
   not close the list: the panel leaves only by its own switch, by Escape, by a choice inside it, or
   with the drawer. */
document.addEventListener('pointerover', event => {
    if (event.pointerType === 'touch' || subPinned) return;
    const item = event.target.closest?.('.drawer-item[data-slug]');
    if (item) showSub(item);
});

document.addEventListener('focusin', event => {
    const item = event.target.closest?.('.drawer-item[data-slug]');
    if (item) showSub(item);
});

document.addEventListener('scroll', event => {
    if (!subHost?.classList.contains('is-open') || !subSlug) return;
    if (!event.target?.classList?.contains('drawer-list')) return;
    const item = [...document.querySelectorAll('#jobs-drawer .drawer-item')]
        .find(entry => entry.dataset.slug === subSlug);
    if (item) placeSub(item);
    else hideSub();
}, true);

window.addEventListener('resize', () => {
    if (!subHost?.classList.contains('is-open')) return;
    const item = [...document.querySelectorAll('#jobs-drawer .drawer-item')]
        .find(entry => entry.dataset.slug === subSlug);
    if (item) placeSub(item);
});

let lastReturn = {};

function setOpen(className, open, selector, focusSelector, restoreFocus) {
    document.documentElement.classList.toggle(className, open);
    const btn = root.querySelector(selector);
    if (btn?.hasAttribute('aria-expanded')) btn.setAttribute('aria-expanded', String(open));
    const key = className;
    if (open) {
        lastReturn[key] = document.activeElement;
        if (focusSelector) document.querySelector(focusSelector)?.focus();
    } else if (restoreFocus) {
        // A click that never focused the button — a tap, or a script — leaves the body as where
        // focus came from, and handing it back there puts it nowhere.
        const held = lastReturn[key];
        const back = held && held !== document.body && held.isConnected ? held : btn;
        back?.focus();
        lastReturn[key] = null;
    }
}

const setDrawer = (open, restoreFocus = false) => {
    if (!open) hideSub();
    setOpen(DRAWER_CLASS, open, '[data-drawer-toggle]', '#jobs-drawer .drawer-close', restoreFocus);
};
const setAccount = (open, restoreFocus = false) =>
    setOpen(ACCOUNT_CLASS, open, '[data-account-toggle]', null, restoreFocus);
// The launcher opens on its first tile, the board you are standing in, so the keyboard starts where
// the reader already is. It is the same panel the market bar builds, from the same product catalogue.
const setProducts = (open, restoreFocus = false) =>
    setOpen(PRODUCTS_CLASS, open, '[data-products-toggle]', '#jobs-products .prod-tile', restoreFocus);
const setSheet = (open, restoreFocus = false) =>
    setOpen(SHEET_CLASS, open, '[data-region-toggle]', '#jobs-region .sheet-close', restoreFocus);
const setSearch = (open, restoreFocus = false) =>
    setOpen(SEARCH_CLASS, open, '[data-search-toggle]', '.search-input', restoreFocus);
const setReport = (open, restoreFocus = false) =>
    setOpen(REPORT_CLASS, open, '[data-report]', '#jobs-report-box [data-report-close]', restoreFocus);

// One overlay at a time: a panel over the field you are typing into, or a settings sheet behind an
// account menu, is one layer too many to read. Held at module level because the report sheet is
// opened by a button on the page rather than by the bar, and still has to obey the rule.
function closeOthers(except) {
    if (except !== DRAWER_CLASS) setDrawer(false);
    if (except !== ACCOUNT_CLASS) setAccount(false);
    if (except !== PRODUCTS_CLASS) setProducts(false);
    if (except !== SHEET_CLASS) setSheet(false);
    if (except !== SEARCH_CLASS) setSearch(false);
    if (except !== REPORT_CLASS) setReport(false);
}

function openReport(ctx) {
    closeOthers(REPORT_CLASS);
    paintReport(ctx);
    setReport(true);
}

function header(employer, person) {
    const searchBtn = `<button class="icon-btn search-btn" type="button" data-search-toggle
                aria-expanded="${document.documentElement.classList.contains(SEARCH_CLASS)}"
                aria-controls="jobs-find"
                aria-label="Search the job board">${icon('search')}<span class="btn-label">Search</span></button>`;

    /* The shortlist keeps no seat of its own, exactly as it does on the shop: the round tab is that door
       on a wide screen and the panel under the face is it on a phone, so the row stays a handful of
       controls and the number rides the disc, because a face wearing a count says something is waiting
       without asking for another glyph to read. */
    const kept = shortlistCount();
    const count = `<span class="avatar-count" aria-hidden="true"${kept ? '' : ' hidden'}>${kept > 99 ? '99+' : kept}</span>`;

    /* The account is a face, not a word: a disc wearing the company's initials, the picture the
       person chose at account.kuikar.com when a personal account is signed in, the person's
       initials before a picture exists, or the person mark before either exists. The full name
       goes to the label and the tooltip. */
    const who = employer ? esc(employer.company_name) : person ? esc(person.name) : 'Account';
    const face = employer ? esc(initials(employer.company_name))
        : person?.avatar_url ? `<img src="${esc(person.avatar_url)}" alt="">`
        : person ? esc(initials(person.name)) : productMark('Account', 'disc-glyph');
    const accountBtn = `<button class="avatar-btn" type="button" data-account-toggle
                aria-expanded="${document.documentElement.classList.contains(ACCOUNT_CLASS)}"
                aria-controls="jobs-account"
                aria-label="${who}${kept ? `, ${kept} kept` : ''}" title="${who}"
                data-label="${who}">
                <span class="avatar-disc" aria-hidden="true">${face}${count}</span>
                <span class="avatar-caret" aria-hidden="true">${icon('chevron-down')}</span>
            </button>`;

    /* The bell takes the seat beside the search, exactly as it does on the shop: it is the one control
       here that can be full of something not yet seen, so it wears a figure instead of a word. A hirer
       is told about an application, a review of their company, or an identity check; and the same
       person running a shop on the other board sees those too, because one table holds both. */
    const bell = (employer || person) ? noticeBell() : '';

    // Searching is what a candidate comes here to do, so it takes the first seat of the right group and the
    // dots lead out of the board — the same order the shop's row uses, so one bar reads the same on both.
    return `
        <header class="topbar">
            <div class="head-row">
                <a class="brand" href="/" aria-label="KuikAR Jobs">
                    <img class="mk-mark" src="/assets/platform-jobs-glyph.svg?v=174" width="30" height="30" alt=""><span>KuikAR</span>
                </a>
                ${headFind()}
                <nav class="head-nav" aria-label="Ways into the board">
                    ${searchBtn}
                    ${bell}
                    ${productsToggle('jobs-products')}
                    ${accountBtn}
                </nav>
                ${productsMenu('Job board', 'jobs-products')}
                ${accountMenu(employer, person)}
            </div>
        </header>`;
}

// Popular fields, counted from the newest vacancies by api.js and turned into the names the drawer
// already knows. Cached for the visit, and silent if the read fails: a search row without
// suggestions is still a search row.
let hotPromise = null;

function paintHot() {
    const host = findHost?.querySelector('[data-hot]');
    if (!host) return;
    if (!hotPromise) {
        hotPromise = Promise.all([categories().catch(() => []), getPopularCategories()])
            .then(([, ids]) => ids.map(id => categoriesCache.find(cat => cat.id === id)).filter(cat => cat?.slug))
            .catch(() => []);
    }
    hotPromise.then(rows => {
        if (!rows.length || !host.isConnected) return;
        host.innerHTML = `<span class="hot-label">${icon('flame', { class: 'mk-ico-sm' })}Hiring for</span>`
            + rows.map(cat => `<a class="hot-chip" href="/c/${esc(cat.slug)}">${esc(cat.name)}</a>`).join('');
    });
}

function footer() {
    return `
        <footer class="footer">
            <ul class="footer-trust">
                <li>${icon('shield-check', { class: 'mk-ico-sm' })}A person approves every company before it can post</li>
                <li>${icon('ban', { class: 'mk-ico-sm' })}KuikAR never asks a candidate to pay for a job</li>
                <li>${icon('mail', { class: 'mk-ico-sm' })}Applications go straight to the company</li>
            </ul>
            <span>&copy; ${new Date().getFullYear()} KuikAR</span>
            <nav class="footer-links">
                <a href="https://kuikar.com">About KuikAR</a>
                <a href="https://kuikar.com/terms">Terms</a>
                <a href="https://kuikar.com/privacy">Privacy</a>
                <a href="https://blog.kuikar.com">Blog</a>
                <a href="https://kuikar.com/contact">Contact</a>
                <a href="https://ads.kuikar.com">Advertising</a>
                <a href="/support">Support</a>
                <a href="https://shop.kuikar.com">Buy and sell: KuikAR market</a>
            </nav>
        </footer>`;
}

function noticePage(title, body, actions = '') {
    return `
        <div class="wrap">
            <div class="card card-narrow">
                <h2>${esc(title)}</h2>
                <p class="muted">${body}</p>
                <div class="form-actions">${actions}</div>
            </div>
        </div>`;
}

function statusGate(employer) {
    if (employer.status === 'approved') return null;
    // Whatever the reason, it is written by a person in the console, so it is shown under every
    // state — a rejection without it leaves the company guessing.
    const note = employer.review_note ? `<p class="small muted">${esc(employer.review_note)}</p>` : '';
    const bodies = {
        pending: 'We are checking this company. Nothing is emailed to you: come back with these same details to see whether it has opened.',
        rejected: 'We could not approve this company. If you think that is a mistake, write to support with your company name.',
        suspended: 'This company is on hold. Candidates can no longer see its vacancies. Contact support to ask what is needed to reopen it.'
    };
    return noticePage(`Welcome back, ${employer.company_name}`, (bodies[employer.status] || bodies.pending) + note,
        '<a class="btn btn-primary" href="/">Back to the job board</a>');
}

function notFound() {
    return noticePage('Nothing at this address',
        'The page you asked for is not part of the job board. Use the search to find a vacancy, or start from the front page.',
        '<a class="btn btn-primary" href="/">Front page</a>');
}

// One function writes every filter, because the bar, the sheet and the chips on a results page all
// change the same keys. An area is the one preference as well as a query, so it is saved too: the
// two must never disagree about what "the board" means. The address is rewritten rather than
// remembered only in the page, so a filtered board stays a link worth sending.
function setParam(name, value) {
    if (name === 'state') setRegion(value);
    const url = new URL(window.location.href);
    const boardPages = url.pathname === '/' || url.pathname === '/search' || url.pathname.startsWith('/c/');
    url.searchParams.delete(name);
    if (value) url.searchParams.set(name, value);
    if (!boardPages || (value && url.pathname === '/')) url.pathname = '/search';
    if (!url.searchParams.toString() && url.pathname === '/search') url.pathname = '/';
    window.history.pushState({}, '', url);
    render(true);
}

// The word a candidate typed is not a filter, so it survives: this clears the switches, and the
// search box still has its own way of being emptied.
const FILTER_KEYS = ['type', 'mode', 'state', 'min', 'sort'];

function clearFilters() {
    const url = new URL(window.location.href);
    for (const key of FILTER_KEYS) url.searchParams.delete(key);
    if (!url.searchParams.toString() && url.pathname === '/search') url.pathname = '/';
    setRegion('');
    window.history.pushState({}, '', url);
    render(true);
}

async function render(keepOverlays) {
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const matched = ROUTES.map(entry => [entry[0].exec(path), entry[1]]).find(pair => pair[0]);
    // A panel left open over the page you have just left is covering the new one, so a real
    // navigation puts all six away before the bar is rebuilt. A filter chosen inside a panel is not
    // a navigation: that panel is asked to stay where the hand already is.
    if (!keepOverlays) closeAll();
    const categorySlug = /^\/c\/([a-z0-9-]+)$/.exec(path)?.[1] || '';

    let employer = null;
    try {
        employer = await currentEmployer();
    } catch (error) {
        console.warn('Employer session lookup failed:', error);
    }
    // The personal KuIKAR account signed in on this browser, if any. It is what
    // the bar shows when no company is signed in, because the person is still
    // signed in — just not as a hirer.
    const person = employer ? null : await personalProfile();

    // The round tab is a way to the shortlist, so the shortlist itself is the one page that does not
    // carry it — a button pointing at the page you are standing on reads as a bug.
    const isSavedPage = path === '/saved';
    root.innerHTML = header(employer, person) + '<div id="jobs-page"></div>'
        + (isSavedPage ? '' : savedFab()) + footer();
    measureHead();
    // Painted from the bar rather than from a view: the panels belong to every page, including the
    // ones that show no board and the ones that never reach a view.
    paintDrawer(categorySlug);
    paintSheet();
    paintFind();
    categories().then(() => paintDrawer(categorySlug)).catch(() => {});
    paintHot();
    /* The bell's figure arrives after the bar, because the bar has to exist to wear it, and it is re-read
       on every route so a hirer sitting on their applicant list while a candidate writes sees the number
       move without a reload. The read is one grouped count of that person's own rows. */
    if (employer || person) refreshNoticeCount(true);
    const page = document.getElementById('jobs-page');

    if (!matched) {
        page.innerHTML = notFound();
        return;
    }

    const route = matched[0];
    const spec = matched[1](route);

    if (spec.signOutHere) {
        await signOut();
        window.location.assign('/');
        return;
    }

    // Either door of the bar carries the bell, so either door has to open the list: a candidate who gave a
    // shop their number has notices, and so does a hirer, without holding a personal account.
    if (spec.anySignIn && !employer && !person) {
        const next = encodeURIComponent(path);
        page.innerHTML = noticePage('Your notices need a sign-in',
            'This page holds what KuikAR has written to you: applications to answer, a company reviewed, a plan or a check that needs you. Whoever you signed in as, that is whose notices these are.',
            `<a class="btn btn-primary" href="/sign-in?next=${next}">Sign in</a>
             <a class="btn" href="/start-hiring">Register a company instead</a>`);
        return;
    }

    if (spec.employerOnly) {
        if (!employer) {
            const next = encodeURIComponent(path);
            page.innerHTML = noticePage('Sign in to open your company',
                'Your vacancies and the applications they received are behind a company sign-in: the company name you registered with, your username and your password.',
                `<a class="btn btn-primary" href="/sign-in?next=${next}">Sign in</a>
                 <a class="btn" href="/start-hiring">Register a company instead</a>`);
            return;
        }
        const gate = statusGate(employer);
        if (gate) {
            page.innerHTML = gate;
            return;
        }
        if (spec.needsIdentity && employer.identity_status !== 'verified' && employer.identity_status !== 'unknown') {
            page.innerHTML = noticePage('One check before your first vacancy',
                'Your company is on the board and candidates can find it. Posting needs a quick identity check first — a name, an identity number and a selfie, so nobody hires behind a made-up name.',
                `<a class="btn btn-primary" href="/dashboard/verify">${icon('shield-check', { class: 'mk-ico-sm' })}Verify my identity</a>
                 <a class="btn" href="/dashboard">Back to the dashboard</a>`);
            return;
        }
    }

    const cats = await categories().catch(() => []);
    await spec.view(page, {
        employer,
        categories: cats,
        id: spec.id,
        slug: spec.slug,
        subjectType: spec.subjectType,
        categorySlug: spec.categorySlug,
        query: new URLSearchParams(window.location.search)
    });

    // A link that named a part of the page goes there; any other navigation starts at the top.
    // scroll-margin-top in market.css keeps the sticky bar off whatever lands.
    const anchor = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null;
    if (anchor) anchor.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
}

// Same-origin links navigate in place; anything else (an external terms page, a sign-out that must
// reload the shell) keeps the browser's own behaviour.
document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="/"]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    if (link.getAttribute('target') === '_blank' || link.hasAttribute('data-reload')) return;
    event.preventDefault();
    const url = new URL(link.href, window.location.origin);
    if (url.search === window.location.search && url.pathname === window.location.pathname) {
        // A link that goes where you already are never re-renders, so the panel it was tapped from
        // has to be put away here or it would stay over the page — and an in-page anchor on the same
        // page has to be scrolled by hand, since nothing reruns.
        if (link.closest('#jobs-drawer') || link.closest('.sub-host')) setDrawer(false, true);
        if (link.closest('#jobs-account')) setAccount(false);
        if (link.closest('#jobs-products')) setProducts(false);
        if (url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView({ block: 'start' });
        return;
    }
    window.history.pushState({}, '', url);
    render();
});

// The search form is a GET form so it works with no script; upgraded here.
document.addEventListener('submit', event => {
    if (event.target.id !== 'jobs-search') return;
    event.preventDefault();
    const term = new FormData(event.target).get('q');
    const url = new URL('/search', window.location.origin);
    if (term) url.searchParams.set('q', term);
    // The saved area travels with the search: a candidate who narrowed the board to Kano and then
    // types a word means both.
    const area = getRegion();
    if (area) url.searchParams.set('state', area);
    window.history.pushState({}, '', url);
    render();
});

/* A report is the one thing a candidate sends that is not meant for a company, so it goes to KuikAR
   rather than to the employer's dashboard. What it is about comes from the button that opened the
   sheet; on the support page there is no button carrying a subject, so the free-text field is read as
   a vacancy link (anything holding /j/<id>) and otherwise as a company handle — which is all a reader
   has when someone sent them a screenshot. The backend resolves both, so a made-up company name
   simply answers "no company by that name". */
document.addEventListener('submit', async event => {
    const form = event.target;
    if (form.id !== 'jobs-report') return;
    event.preventDefault();

    const fields = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    const state = document.getElementById('report-state');
    const about = String(fields.get('about') || '').trim();
    let postingId = form.dataset.posting || '';
    let company = form.dataset.company || '';

    if (!postingId && !company && about) {
        const link = /\/j\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(about);
        if (link) postingId = link[1];
        else company = about.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    }
    if (!postingId && !company) {
        state.textContent = 'Say which company or vacancy you mean.';
        return;
    }
    if (!fields.get('reason')) {
        state.textContent = 'Pick what is wrong.';
        return;
    }

    button.disabled = true;
    state.textContent = 'Sending...';
    try {
        await sendReport({
            posting_id: postingId || null,
            company,
            reason: fields.get('reason'),
            note: fields.get('note'),
            name: fields.get('name'),
            contact: fields.get('contact'),
            company_website: fields.get('company_website')
        });
        form.innerHTML = `<div class="notice notice-trust">${icon('check', { class: 'mk-ico-sm' })}Received. A person reads every report before anything is decided about the company.</div>`;
    } catch (error) {
        state.textContent = '';
        button.disabled = false;
        form.insertAdjacentHTML('afterbegin', errorBox(error.message || 'Your report was not sent. Try again.'));
    }
});

// The switches, kept at document level because render() replaces the bar on every route and three of
// the five panels are not in the bar at all. Each retouches what is already there instead of calling
// render(), which would re-fetch the employer session and jump the page to the top.
document.addEventListener('click', event => {
    const opened = document.documentElement.classList;

    if (event.target.closest('[data-drawer-toggle]')) {
        const open = !opened.contains(DRAWER_CLASS);
        closeOthers(DRAWER_CLASS);
        setDrawer(open);
        return;
    }
    if (event.target.closest('[data-drawer-close]')) {
        setDrawer(false, true);
        return;
    }
    // Every field's list opens from this switch and stays open — on a thumb and on a mouse alike. The
    // row itself cannot simply navigate: the reader wants to see what is inside it first.
    const subToggle = event.target.closest('[data-sub-toggle]');
    if (subToggle) {
        const item = subToggle.closest('.drawer-item');
        if (subPinned && subSlug === item.dataset.slug) hideSub();
        else showSub(item, true);
        return;
    }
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
    if (event.target.closest('[data-search-toggle]')) {
        const open = !opened.contains(SEARCH_CLASS);
        closeOthers(SEARCH_CLASS);
        setSearch(open, !open);
        return;
    }
    if (event.target.closest('[data-search-close]')) {
        setSearch(false, true);
        return;
    }
    if (event.target.closest('[data-region-toggle]')) {
        const open = !opened.contains(SHEET_CLASS);
        // Including the account menu, which is where most people find this button: a sheet behind an
        // open panel reads as one long list nobody asked for.
        closeOthers(SHEET_CLASS);
        setSheet(open);
        return;
    }
    if (event.target.closest('[data-region-close]')) {
        setSheet(false, true);
        return;
    }
    const reporter = event.target.closest('[data-report]');
    if (reporter) {
        if (opened.contains(REPORT_CLASS)) setReport(false, true);
        else openReport({
            postingId: reporter.dataset.posting || '',
            postingTitle: reporter.dataset.title || '',
            companySlug: reporter.dataset.company || '',
            companyName: reporter.dataset.companyName || ''
        });
        return;
    }
    if (event.target.closest('[data-report-close]')) {
        setReport(false, true);
        return;
    }
    // Every filter row carries the key it changes and the value it sets, so the bar's sheet and the
    // chips on a results page go through one branch. An empty value means "stop filtering".
    const paramRow = event.target.closest('[data-param]');
    if (paramRow) {
        setParam(paramRow.dataset.param, paramRow.dataset.value || '');
        return;
    }
    if (event.target.closest('[data-clear-filters]')) {
        clearFilters();
        return;
    }
    /* Keeping a vacancy is the one action on the board that changes nothing but this device, so it is
       answered where it was pressed: the disc changes, the tab's count changes, and only the shortlist
       page — which is nothing but that list — is worth rebuilding. */
    const keep = event.target.closest('[data-save]');
    if (keep) {
        const on = toggleSaved(keep.dataset.save, keep.dataset.title || '');
        if (keep.classList.contains('save-btn')) {
            keep.setAttribute('aria-pressed', String(on));
            keep.setAttribute('title', on ? 'On your shortlist' : 'Keep on your shortlist');
            keep.setAttribute('aria-label',
                `${on ? 'Take off your shortlist: ' : 'Keep on your shortlist: '}${keep.dataset.title || 'this vacancy'}`);
        } else if (keep.classList.contains('keep-row')) {
            keep.className = `btn btn-sm keep-row${on ? ' btn-primary' : ''}`;
            keep.setAttribute('aria-pressed', String(on));
            keep.innerHTML = `${icon('bookmark', { class: 'mk-ico-sm' })}${on ? 'On your shortlist' : 'Keep on your shortlist'}`;
        }
        const tab = root.querySelector('.cart-fab');
        if (tab) tab.outerHTML = savedFab();
        // The disc wears the same number as the tab, so it is written here rather than by rebuilding the
        // bar around a click that changes nothing else on the page.
        const mark = root.querySelector('.avatar-btn');
        if (mark) {
            const left = shortlistCount();
            const bubble = mark.querySelector('.avatar-count');
            if (bubble) {
                bubble.textContent = left > 99 ? '99+' : left;
                bubble.hidden = left === 0;
            }
            mark.setAttribute('aria-label', `${mark.dataset.label || 'Account'}${left ? `, ${left} kept` : ''}`);
        }
        if (window.location.pathname === '/saved') render();
        return;
    }
    if (event.target.closest('[data-clear-shortlist]')) {
        clearShortlist();
        render();
        return;
    }
    if (event.target.closest('[data-region-clear]')) {
        setParam('state', '');
        return;
    }
    const moneyRow = event.target.closest('[data-region-currency]');
    if (moneyRow) {
        setCurrency(moneyRow.dataset.regionCurrency);
        if (getCurrency() === 'NGN') {
            render(true);
            return;
        }
        // The money is chosen before the number exists, so the wait is spent fetching it and a
        // failure puts the board back to naira rather than leaving an amount unconverted.
        loadRates().then(ok => {
            if (!ok) setCurrency('NGN');
            render(true);
        });
        return;
    }
    // Outside any of the panels is the request to put them away.
    if (opened.contains(PRODUCTS_CLASS)
        && !event.target.closest('#jobs-products') && !event.target.closest('[data-products-toggle]')) {
        setProducts(false);
    }
    if (opened.contains(ACCOUNT_CLASS)
        && !event.target.closest('#jobs-account') && !event.target.closest('[data-account-toggle]')) {
        setAccount(false);
    }
    // The lights moved into the account panel. Choosing one repaints the board behind the panel and
    // marks the choice taken, without closing the panel or rebuilding the page.
    const chosen = event.target.closest('[data-theme-set]');
    if (!chosen) return;
    setTheme(chosen.dataset.themeSet, true);
    for (const opt of document.querySelectorAll('[data-theme-set]')) {
        opt.setAttribute('aria-pressed', String(opt === chosen));
    }
});

// A pay floor is typed, not tapped, so it commits when the field is left rather than on every
// keystroke — the board would otherwise reload itself against each digit.
document.addEventListener('change', event => {
    const box = event.target.closest('[data-region-min]');
    if (!box) return;
    const value = box.value.trim();
    setParam('min', value && Number(value) >= 0 ? value : '');
});

// The state list is thirty-seven names, so the box above it filters what is already in the panel
// instead of asking anything of the server. "All Nigeria" is never filtered away: a reader who types
// the wrong spelling still needs the row that puts the whole board back.
document.addEventListener('input', event => {
    const box = event.target.closest('[data-state-filter]');
    if (!box) return;
    const needle = box.value.trim().toLowerCase();
    for (const row of document.querySelectorAll('#jobs-region [data-param="state"]')) {
        if (!row.dataset.value) continue;
        row.hidden = !!needle && !row.dataset.value.toLowerCase().includes(needle);
    }
});

window.addEventListener('popstate', render);

// "/" opens the search dialog and drops the caret into it, the way every other board a reader
// already behaves with. Typing in a field must not steal the key, so the target is checked. Escape
// answers the smallest thing open, each handing focus back to the switch that opened it.
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        if (document.documentElement.classList.contains(REPORT_CLASS)) {
            setReport(false, true);
            return;
        }
        if (subHost?.classList.contains('is-open')) {
            const back = document.querySelector('#jobs-drawer .sub-toggle[aria-expanded="true"]');
            hideSub();
            back?.focus();
            return;
        }
        if (document.documentElement.classList.contains(SEARCH_CLASS)) {
            setSearch(false, true);
            return;
        }
        if (document.documentElement.classList.contains(ACCOUNT_CLASS)) {
            setAccount(false, true);
            return;
        }
        if (document.documentElement.classList.contains(PRODUCTS_CLASS)) {
            setProducts(false, true);
            return;
        }
        if (document.documentElement.classList.contains(SHEET_CLASS)) {
            setSheet(false, true);
            return;
        }
        if (document.documentElement.classList.contains(DRAWER_CLASS)) {
            setDrawer(false, true);
            return;
        }
    }
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    event.preventDefault();
    closeAll();
    setSearch(true);
    const box = findHost?.querySelector('.search-input');
    box?.focus();
    box?.select();
});

function closeAll() {
    closeOthers(null);
}

// A sign-in handed over from account.kuikar.com: the account page opens the
// business's hiring dashboard without a second password. The token sits in the
// address fragment, so no server ever sees it; it is spent once, then taken out
// of the address. An expired one lands on the sign-in page rather than a
// dashboard that looks signed out for no stated reason.
const sso = /(?:^#|[#&])sso=([A-Za-z0-9._-]+)/.exec(window.location.hash);
if (sso) {
    history.replaceState({}, '', window.location.pathname + window.location.search);
    try {
        const { error } = await supabase.auth.verifyOtp({ token_hash: sso[1], type: 'magiclink' });
        if (error) throw error;
        // This sign-in happened before the watcher below existed, so the
        // shared cookie is set here rather than left to the SIGNED_IN event.
        await rememberSession();
    } catch {
        window.location.assign('/sign-in');
    }
}

// One personal account follows the person here from any other KuIKAR product;
// a sign-in ended elsewhere is dropped. Settled before the board is drawn.
watchSession();
const landed = await sessionReady();
if (landed) {
    const fresh = await syncAccountPrefs().catch(() => null);
    if (fresh?.theme === 'dark' || fresh?.theme === 'light') adoptTheme(fresh.theme);
}

// One account follows the person: the lights, the money, the area and the
// language come from the account where it has a choice. Read before the first
// paint, so a fresh device does not flicker into the person's own look.
const accountPrefs = await syncAccountPrefs().catch(() => null);
if (accountPrefs?.theme === 'dark' || accountPrefs?.theme === 'light') {
    adoptTheme(accountPrefs.theme);
}

// A returning reader who left the board reading dollars should not have to ask twice, so the rate is
// fetched as soon as the page exists — and a page that never set a second money never asks.
if (getCurrency() !== 'NGN') loadRates().then(ok => { if (ok) render(); });

render();
