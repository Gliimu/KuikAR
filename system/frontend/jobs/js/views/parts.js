// parts.js
// Markup shared by the job board's pages: the rows a candidate scans, and the overlays that
// belong to the bar rather than to any one page. The pieces with nothing job-specific about
// them — an error line, an empty state, the skeleton, the bookmark disc — are imported from
// the marketplace rather than copied, so both boards fail and improve together.

import { esc, salaryLabel, employmentLabel, modeLabel, place, timeAgo, closesLabel, closesSoon, salaryNote, EMPLOYMENT_TYPES, WORK_MODES } from '../format.js?v=166';
import { icon } from '/market/js/icons.js?v=166';
import { CURRENCIES, LANGUAGES, LANGUAGES_SOON, getCurrency, getRegion, ratesReady } from '/market/js/prefs.js?v=166';
import { NIGERIAN_STATES } from '/market/js/format.js?v=166';
import { isSaved, shortlistCount } from '/market/js/shortlist.js?v=166';
import { errorBox, readError, emptyBox, productsMenu, productsToggle, noteBoardResults, resultsProved, onBoardCount } from '/market/js/views/parts.js?v=166';
import { accountDoors, SIGN_OUT_LABEL } from '/js/utils/account-menu.js?v=166';
import { noticePanel } from '/market/js/notices.js?v=166';

export { errorBox, readError, emptyBox, productsMenu, productsToggle, noteBoardResults };

/* A vacancy is read as a line, not as a tile: what it pays and what it is are the two things a
   candidate is deciding on, so they sit at the two ends of the row and the company sits under the
   title. A product board can afford a photograph first because the picture is the thing; a job is
   a paragraph, and pretending otherwise would put a logo where the pay belongs. */
export function postingRow(posting) {
    const company = posting.job_employers || {};
    const chips = [
        `<span class="jp-chip">${icon('briefcase', { class: 'mk-ico-sm' })}${esc(employmentLabel(posting.employment_type))}</span>`,
        `<span class="jp-chip">${icon(posting.work_mode === 'remote' ? 'globe' : 'map-pin', { class: 'mk-ico-sm' })}${esc(modeLabel(posting.work_mode))}</span>`
    ];
    const closes = closesLabel(posting.closes_at);
    if (closes && closesSoon(posting.closes_at)) {
        chips.push(`<span class="jp-chip is-soon">${icon('calendar-days', { class: 'mk-ico-sm' })}${esc(closes)}</span>`);
    }


    return `
        <article class="jp-row">
            <a class="jp-hit" href="/j/${esc(posting.id)}">
                <div class="jp-head">
                    <p class="jp-title">${esc(posting.title)}</p>
                    <p class="jp-pay"${salaryNote(posting) ? ` title="${esc(salaryNote(posting))}"` : ''}>${esc(salaryLabel(posting))}</p>
                </div>
                <p class="jp-company">${icon('building-2', { class: 'mk-ico-sm' })}${esc(company.company_name || 'KuikAR company')}</p>
                <div class="jp-chips">${chips.join('')}</div>
                <p class="jp-meta">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(place(posting))} · ${esc(timeAgo(posting.created_at))}</p>
            </a>
            ${saveButton(posting)}
        </article>`;
}

export function saveButton(posting) {
    const kept = isSaved(posting.id);
    return `
        <button class="save-btn" type="button" data-save="${esc(posting.id)}"
                data-title="${esc(posting.title || '')}" aria-pressed="${kept}"
                title="${kept ? 'On your shortlist' : 'Keep on your shortlist'}"
                aria-label="${kept ? 'Take off your shortlist: ' : 'Keep on your shortlist: '}${esc(posting.title || 'this vacancy')}">${icon('bookmark')}</button>`;
}

export function keepRow(posting) {
    const kept = isSaved(posting.id);
    return `
        <button class="btn btn-sm keep-row${kept ? ' btn-primary' : ''}" type="button" data-save="${esc(posting.id)}"
                data-title="${esc(posting.title || '')}" aria-pressed="${kept}">
            ${icon('bookmark', { class: 'mk-ico-sm' })}${kept ? 'On your shortlist' : 'Keep on your shortlist'}
        </button>`;
}

export function postingGrid(postings) {
    return `<div class="jp-list">${postings.map(postingRow).join('')}</div>`;
}

/* The marketplace's skeleton is a grid of product tiles, which is the wrong shape for a list of
   lines. These wear the row's own classes so the block occupies exactly the height the loaded row
   will, and the page does not jump when the read comes back. */
export function loadingRows(count = 6) {
    const line = `
        <div class="jp-row is-loading" aria-hidden="true">
            <span class="skeleton sk-title"></span>
            <span class="skeleton sk-sub"></span>
        </div>`;
    return `<div class="jp-list">${line.repeat(count)}</div>`;
}

/* ---------- A field's job titles, opened beside it ---------- */

/* The departments are rows in the database and have no parent column, so these names live here: they
   are the words candidates actually type, and each one is a category plus that word in the search box.
   A field a platform admin adds later simply gets no sub-list, which is the honest answer. */
const CAT_ICONS = {
    'accounting-finance': 'banknote',
    'admin-office': 'briefcase',
    'beauty-fitness': 'scissors',
    'construction-trades': 'hard-hat',
    'driving-logistics': 'truck',
    'education-teaching': 'graduation-cap',
    'engineering-technical': 'wrench',
    'health-care': 'heart-pulse',
    'hospitality-food': 'utensils',
    'it-software': 'laptop',
    'media-marketing': 'megaphone',
    'retail-sales': 'shopping-bag',
    'security-safety': 'shield-check',
    other: 'ellipsis'
};

const catGlyph = slug => icon(CAT_ICONS[slug] || 'tag', { class: 'mk-ico-sm' });

const SUB_CATEGORIES = {
    'accounting-finance': ['Accountant', 'Bookkeeper', 'Auditor', 'Finance officer', 'Cashier'],
    'admin-office': ['Administrative assistant', 'Receptionist', 'Personal assistant', 'HR officer', 'Office manager'],
    'beauty-fitness': ['Hairdresser', 'Barber', 'Makeup artist', 'Nail technician', 'Gym trainer'],
    'construction-trades': ['Mason', 'Carpenter', 'Tiler', 'Painter and decorator', 'Site supervisor'],
    'driving-logistics': ['Bus and truck driver', 'Keke and okada rider', 'Delivery rider', 'Dispatcher', 'Warehouse keeper'],
    'education-teaching': ['Primary school teacher', 'Secondary school teacher', 'Tutor', 'Computer studies teacher', 'School administrator'],
    'engineering-technical': ['Electrician', 'Plumber', 'Welder', 'Generator engineer', 'Mechanic'],
    'health-care': ['Nurse', 'Community health extension worker', 'Pharmacy assistant', 'Lab scientist', 'Caregiver'],
    'hospitality-food': ['Cook and chef', 'Waiter', 'Bartender', 'Catering assistant', 'Food vendor'],
    'it-software': ['Software developer', 'Data entry', 'IT support', 'Networking', 'Digital analyst'],
    'media-marketing': ['Sales promoter', 'Social media handler', 'Graphic designer', 'Photographer and video', 'Marketer'],
    'retail-sales': ['Shop attendant', 'Sales executive', 'Storekeeper', 'Customer care', 'Cashier'],
    'security-safety': ['Security guard', 'Supervisor', 'CCTV operator', 'Fire and safety officer'],
    other: ['Volunteer', 'Apprenticeship', 'Weekend work', 'Work from home']
};

const subNames = slug => SUB_CATEGORIES[slug] || [];

const subLinks = slug => subNames(slug)
    .map(name => `<a class="sub-link" href="/c/${esc(slug)}?q=${encodeURIComponent(name)}">${esc(name)}</a>`)
    .join('');

export function drawer(categories, activeSlug) {
    const item = ({ href, label, glyph, slug, active }) => {
        const link = `<a class="drawer-link${active ? ' is-active' : ''}" href="${href}">${glyph}<span>${esc(label)}</span></a>`;
        if (!subNames(slug).length) return `<div class="drawer-item">${link}</div>`;
        return `
            <div class="drawer-item" data-slug="${esc(slug)}" data-name="${esc(label)}">
                <div class="drawer-row">
                    ${link}
                    <button class="sub-toggle" type="button" data-sub-toggle aria-expanded="false"
                            aria-label="Job titles in ${esc(label)}">${icon('chevron-right', { class: 'mk-ico-sm' })}</button>
                </div>
            </div>`;
    };
    return `
        <div class="drawer-scrim" data-drawer-close></div>
        <aside class="drawer" id="jobs-drawer" aria-label="Fields of work">
            <div class="drawer-head">
                <p class="drawer-title">Browse by field</p>
                <button class="icon-btn drawer-close" type="button" data-drawer-close
                        aria-label="Close the field list">${icon('x')}</button>
            </div>
            <div class="drawer-list">
                ${item({ href: '/', label: 'Every vacancy', glyph: icon('layout-grid', { class: 'mk-ico-sm' }), slug: '', active: !activeSlug })}
                ${categories.map(cat => item({
                    href: `/c/${esc(cat.slug)}`, label: cat.name, glyph: catGlyph(cat.slug),
                    slug: cat.slug, active: cat.slug === activeSlug
                })).join('')}
            </div>
        </aside>`;
}

export function subPanel(slug, name) {
    const subs = subNames(slug);
    if (!subs.length) return '';
    return `
        <div class="sub-fly" id="jobs-sub" aria-label="Job titles in ${esc(name)}">
            <p class="sub-fly-title">${esc(name)}</p>
            <a class="sub-fly-all" href="/c/${esc(slug)}">All ${esc(name.toLowerCase())}${icon('arrow-up-right', { class: 'mk-ico-sm' })}</a>
            <div class="sub-fly-list">${subLinks(slug)}</div>
        </div>`;
}

/* ---------- The bar's own overlays ---------- */

export function accountMenu(employer, person) {
    const theme = document.documentElement.dataset.theme;
    const light = `<button class="theme-opt" type="button" data-theme-set="light"
            aria-pressed="${theme !== 'dark'}">${icon('sun', { class: 'mk-ico-sm' })}Day</button>`;
    const dark = `<button class="theme-opt" type="button" data-theme-set="dark"
            aria-pressed="${theme === 'dark'}">${icon('moon', { class: 'mk-ico-sm' })}Night</button>`;
    // The public page first, so a company can see the board the way a candidate does. The other KuikAR
    // products are no longer listed here: the bar's dots open them for anyone, signed in or not, and a
    // hirer's own panel is the list of things this company can do.
    const doors = employer
        ? [
            [`/company/${employer.company_slug}`, 'View your company page', 'external-link'],
            ['/dashboard', 'Company overview', 'layout-grid'],
            ['/dashboard/applicants', 'Applications received', 'users'],
            ['/dashboard/new', 'Post a vacancy', 'plus'],
            ['/dashboard/profile', 'Company page and details', 'building-2']
        ]
        : [
            // A visitor needs a way in; a person does not. Their name and handle are already at
            // the top of this panel, and the account's own doors below it lead to the hub, so a
            // row saying "you are signed in" would only repeat what the panel has just shown.
            ...(person ? [] : [['/sign-in', 'Sign in to your company', 'user']]),
            ['/start-hiring', 'Register a company — free today', 'sparkles']
        ];
    const row = ([href, label, glyph, away]) =>
        `<a class="acct-link" href="${href}"${away ? ' target="_blank" rel="noopener"' : ''}>${icon(glyph, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></a>`;

    /* The shortlist needs a door in here now that the row has only three controls: below 760px the round
       tab is gone, and a phone would otherwise have no way to what it kept. The count is repeated from the
       disc's bubble rather than invented, so the two can never disagree, and on the shortlist page itself
       the row is not drawn — a door to the room you are standing in reads as a bug. */
    const kept = shortlistCount();
    /* What is waiting, in words, at the top of the panel — the same block the shop's bar opens, because a
       hirer can run a shop and a candidate can have a bill, and one person should read one list. */
    const notices = employer || person ? noticePanel() : '';
    const savedRow = window.location.pathname.replace(/\/+$/, '') === '/saved' ? ''
        : `<a class="acct-link" href="/saved">${icon('bookmark', { class: 'mk-ico-sm' })}<span>Shortlist</span>${
            kept ? `<span class="acct-note">${kept > 99 ? '99+' : kept}</span>` : ''}</a>`;

    // A signed-in person sees their own face, name and handle at the top of the panel, the
    // same identity every KuIKAR product shows.
    const who = person ? `
        <div class="acct-who">
            ${person.avatar_url
                ? `<span class="acct-face"><img src="${esc(person.avatar_url)}" alt=""></span>`
                : `<span class="acct-face" aria-hidden="true">${esc(String(person.name || person.username || '?').trim().charAt(0).toUpperCase())}</span>`}
            <span class="acct-who-text">
                <strong>${esc(person.name)}</strong>
                <span>@${esc(person.username)}</span>
            </span>
        </div>` : '';

    /* The account's own doors, read from the module the account hub's dropdown uses: a hirer who
       signs this account in on the board finds the same four words here as on the market and the
       till, because it is one sign-in holding all three. */
    const acctDoors = person ? `<div class="acct-sep" role="presentation"></div>${
        accountDoors().map((door) => row([door.href, door.label, door.glyph, true])).join('')}` : '';

    const chosen = getRegion() || 'Nigeria';
    // Leaving sits at the trailing edge of the foot, opposite the line that says where you are.
    const signOut = employer || person
        ? `<a class="btn btn-sm btn-ghost acct-signout" href="/sign-out" data-reload>${icon('log-out', { class: 'mk-ico-sm' })}${SIGN_OUT_LABEL}</a>`
        : '';
    return `
        <div class="acct" id="jobs-account" aria-label="Account">
            <div class="acct-col">
                ${who}${notices}
                <p class="acct-title">${employer ? 'Your company' : person ? 'Your account' : 'Your visit'}</p>
                ${doors.map(row).join('')}${savedRow}${acctDoors}
            </div>
            <div class="theme-set">
                <p class="theme-set-label">Lights</p>
                ${light}
                ${dark}
            </div>
            <div class="acct-foot">
                <span class="acct-region">${icon('globe', { class: 'mk-ico-sm' })}${esc(chosen)} · English · ${esc(CURRENCIES.find(c => c.code === getCurrency()).symbol)}</span>
                ${signOut}
            </div>
        </div>`;
}

/* The two pick lists are built from the labels in format.js rather than written again here, so a
   kind of work added on one side cannot go missing on the other. Only the glyph is this file's own
   business, and the "no filter" row leads each list. */
const TYPE_GLYPHS = { full_time: 'briefcase', part_time: 'clock', contract: 'file-text', internship: 'graduation-cap', temporary: 'star' };
const MODE_GLYPHS = { onsite: 'building-2', hybrid: 'arrow-left', remote: 'laptop' };

const TYPES = [{ value: '', label: 'Every kind of work', glyph: 'layout-grid' },
    ...EMPLOYMENT_TYPES.map(({ value, label }) => ({ value, label, glyph: TYPE_GLYPHS[value] || 'briefcase' }))];

const MODES = [{ value: '', label: 'Anywhere', glyph: 'globe' },
    ...WORK_MODES.map(({ value, label }) => ({ value, label, glyph: MODE_GLYPHS[value] || 'map-pin' }))];

const SORTS = [
    ['newest', 'Newest first', 'clock'],
    ['salary_high', 'Pay: high to low', 'arrow-up-right'],
    ['salary_low', 'Pay: low to high', 'arrow-left'],
    ['closing', 'Closing soonest', 'calendar-days']
];

export function regionSheet() {
    const params = new URLSearchParams(window.location.search);
    const region = params.get('state') || getRegion();
    const type = params.get('type') || '';
    const mode = params.get('mode') || '';
    const min = params.get('min') || '';
    const sort = params.get('sort') || 'newest';
    const currency = getCurrency();
    const active = !!region || !!type || !!mode || !!min || sort !== 'newest';

    const stateRow = name => `
        <button class="state-row${name === region ? ' is-on' : ''}" type="button"
                data-param="state" data-value="${esc(name)}">${icon('map-pin', { class: 'mk-ico-sm' })}<span>${esc(name)}</span></button>`;
    const pick = (key, value, label, glyph, isOn) => `
        <button class="state-row${isOn ? ' is-on' : ''}" type="button"
                data-param="${key}" data-value="${esc(value)}">${icon(glyph, { class: 'mk-ico-sm' })}<span>${esc(label)}</span></button>`;
    const moneyRow = ({ code, symbol, name }) => `
        <button class="money-row${code === currency ? ' is-on' : ''}" type="button"
                data-region-currency="${code}"><span class="money-sym">${esc(symbol)}</span><span>${esc(name)}</span></button>`;

    return `
        <div class="sheet-scrim" data-region-close></div>
        <aside class="sheet" id="jobs-region" aria-label="Filters, region and language">
            <div class="sheet-head">
                <p class="sheet-title">Filter the board</p>
                <button class="icon-btn sheet-close" type="button" data-region-close
                        aria-label="Close the filters">${icon('x')}</button>
            </div>
            <div class="sheet-body">
                <section class="sheet-sec">
                    <p class="sheet-label">Kind of work</p>
                    <div class="pick-list">
                        ${TYPES.map(({ value, label, glyph }) =>
        pick('type', value, label, glyph, type === value)).join('')}
                    </div>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Where you would work</p>
                    <div class="pick-list">
                        ${MODES.map(({ value, label, glyph }) =>
        pick('mode', value, label, glyph, mode === value)).join('')}
                    </div>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Show vacancies from</p>
                    <p class="sheet-static">${icon('globe', { class: 'mk-ico-sm' })}Nigeria — every company on this board is here</p>
                    <label class="state-search">
                        ${icon('search', { class: 'mk-ico-sm' })}
                        <input class="input" type="search" placeholder="Search a state" aria-label="Search the state list"
                            data-state-filter autocomplete="off">
                    </label>
                    <div class="state-list" data-state-list>
                        ${pick('state', '', 'All Nigeria', 'layout-grid', !region)}
                        ${NIGERIAN_STATES.map(stateRow).join('')}
                    </div>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Lowest monthly pay</p>
                    <input class="input" type="number" min="0" step="10000" placeholder="No floor"
                        value="${esc(min)}" aria-label="Lowest monthly pay in naira" data-region-min>
                    <p class="sheet-note">A floor reads only vacancies that wrote a monthly or yearly figure.
                        Work paid per day, per hour or as one fee is hidden by a floor rather than guessed at,
                        because ₦3,000 a day is not ₦3,000 a month.</p>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Order the vacancies by</p>
                    <div class="pick-list">
                        ${SORTS.map(([value, label, glyph]) =>
        pick('sort', value === 'newest' ? '' : value, label, glyph, sort === value)).join('')}
                    </div>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Language</p>
                    ${LANGUAGES.map(l => `
                        <p class="sheet-static is-on">${icon('languages', { class: 'mk-ico-sm' })}${esc(l.name)}</p>`).join('')}
                    <p class="sheet-note">${esc(LANGUAGES_SOON.join(', '))} versions are being written. The board shows English until they are ready.</p>
                </section>
                <section class="sheet-sec">
                    <p class="sheet-label">Read pay in</p>
                    <div class="money-list">${CURRENCIES.map(moneyRow).join('')}</div>
                    <p class="sheet-note">
                        ${currency === 'NGN'
                            ? 'Companies pay in naira. Pick another money to read a vacancy\'s pay in figures you think in.'
                            : ratesReady()
                                ? `Shown against an indicative rate from ${new Date().toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}. The company still pays the naira figure, and hover any amount to see it.`
                                : 'That rate could not be fetched, so pay is back in naira.'}
                    </p>
                </section>
            </div>
            <div class="sheet-foot">
                ${active
                    ? '<button class="btn btn-sm btn-ghost" type="button" data-clear-filters>Clear all filters</button>'
                    : '<span class="sheet-note">Nothing is filtered right now.</span>'}
            </div>
        </aside>`;
}

/* ---------- The bar's two switches ---------- */

/* The Filter mark counts the switches in force, and it is worn only once a read has come back with
   vacancies under that same address — the proof itself lives in the market's parts.js, which both bars
   read, so a filter that emptied the board shows nothing rather than advertising a dead end. */
function activeFilters() {
    const params = new URLSearchParams(window.location.search);
    return [
        params.get('state') || getRegion() || '',
        params.get('type') || '',
        params.get('mode') || '',
        params.get('min') || '',
        params.get('sort') && params.get('sort') !== 'newest' ? 'ordered' : ''
    ].filter(Boolean);
}

function filterCount() { return resultsProved() ? activeFilters().length : 0; }

export function headFind() {
    onBoardCount(filterCount);
    const filters = filterCount();
    return `
        <div class="head-find" role="group" aria-label="Ways to narrow the board">
            <button class="icon-btn drawer-btn" type="button" data-drawer-toggle
                    aria-expanded="false" aria-controls="jobs-drawer"
                    aria-label="Fields of work">${icon('drawer')}<span class="btn-label">Fields</span></button>
            <button class="icon-btn filter-btn" type="button" data-region-toggle
                    aria-expanded="false" aria-controls="jobs-region"
                    aria-label="Filters${filters ? `, ${filters} active` : ''}">${icon('filter')}<span class="btn-label">Filter</span>${filters
                        ? `<span class="btn-count" aria-hidden="true">${filters}</span>` : ''}</button>
        </div>`;
}

export function findModal(query) {
    return `
        <div class="find-scrim" data-search-close></div>
        <div class="find-modal" id="jobs-find" role="dialog" aria-modal="true" aria-label="Search the job board">
            <div class="find-head">
                <p class="find-title">Search for work</p>
                <button class="icon-btn find-close" type="button" data-search-close
                        aria-label="Close search">${icon('x')}</button>
            </div>
            <form class="search-form" id="jobs-search" action="/search" method="get">
                <span class="search-lead">${icon('search')}</span>
                <input class="search-input" type="search" name="q" value="${esc(query)}"
                    placeholder="Which job are you looking for?" aria-label="Search the job board" autocomplete="off">
                <button class="search-go" type="submit">${icon('search', { class: 'mk-ico-sm' })}<span>Search</span></button>
            </form>
            <div class="find-hot" data-hot></div>
        </div>`;
}

export function savedFab() {
    const count = shortlistCount();
    return `
        <a class="cart-fab" href="/saved" title="Your shortlist"
           aria-label="Your shortlist${count ? `, ${count} kept` : ''}">
            ${icon('bookmark')}${count ? `<span class="cart-count" aria-hidden="true">${count > 99 ? '99+' : count}</span>` : ''}
        </a>`;
}

/* ---------- The company's own dashboard ---------- */

export function dashTabs(active) {
    const item = (href, key, label, glyph) =>
        `<a class="tab${key === active ? ' is-active' : ''}" href="${href}">${icon(glyph, { class: 'mk-ico-sm' })}${label}</a>`;
    return `
        <nav class="tabs" aria-label="Your company">
            ${item('/dashboard', 'postings', 'My vacancies', 'briefcase')}
            ${item('/dashboard/applicants', 'applicants', 'Applications', 'users')}
            ${item('/dashboard/profile', 'profile', 'Company details', 'building-2')}
        </nav>`;
}

/* ---------- What a company is allowed to be called ---------- */

/* The board is empty until real companies register, so the vacancies written at the start are
   KuikAR's own. Saying so is what keeps the words that follow believable: a candidate who finds out
   alone stops trusting the label as well as the vacancy. `is_demo` comes from the company row
   (migration 022), so a vacancy inherits the honest word from the only place that knows it. */
const SAMPLE_TITLE = 'An example company KuikAR wrote to show the board working. Nobody is hiring.';

export function isSample(company) {
    return !!company?.is_demo;
}

/* A company opens on the board the moment it registers, so the tick is reserved for one
   thing exactly: the owner matched a selfie to a government identity number before the first
   vacancy went up. Until then the company is simply new, and the pill says nothing more. */
export function companyPill(company) {
    if (isSample(company)) {
        return `<span class="pill pill-demo" title="${esc(SAMPLE_TITLE)}">${icon('info', { class: 'mk-ico-sm' })}Example company</span>`;
    }
    if (company?.identity_status === 'verified') {
        return `<span class="pill pill-verified">${icon('shield-check', { class: 'mk-ico-sm' })}Identity verified</span>`;
    }
    if (company?.identity_status === 'rejected') {
        return `<span class="pill pill-warn">${icon('triangle-alert', { class: 'mk-ico-sm' })}Not verified</span>`;
    }
    if (company?.identity_status === 'none' || company?.identity_status === 'pending') {
        return `<span class="pill pill-new">${icon('sparkles', { class: 'mk-ico-sm' })}New company</span>`;
    }
    return '';
}

export function sampleNote(what = 'vacancy') {
    return `
        <p class="notice notice-trust">
            ${icon('info', { class: 'mk-ico-sm' })}
            <strong>An example, not an opening.</strong> KuikAR wrote this ${esc(what)} to show what the board
            looks like. Nobody is hiring for it, so do not apply to it.
        </p>`;
}

/* ---------- Telling KuikAR something is wrong ---------- */

/* `fee` is its own reason rather than a line inside "other": a vacancy that asks a candidate for
   money before an interview is the standard scam on a Nigerian job board, and a moderator has to be
   able to count the reports that say so. The words match the database — a report lands in the
   moderation queue where a person reads it, and it is not a message to the company. */
const REPORT_REASONS = [
    ['fee', 'They asked me for money'],
    ['fake', 'A scam, or the job is not real'],
    ['dead', 'Already filled, or never open'],
    ['prohibited', 'Something not allowed on this board'],
    ['offensive', 'Offensive, abusive, or dishonest messages'],
    ['other', 'Something else']
];

export function reportButton({ postingId = '', postingTitle = '', companySlug = '', companyName = '', primary = false } = {}) {
    const about = postingId ? 'this vacancy' : companySlug ? 'this company' : 'a company or a vacancy';
    return `
        <button class="btn btn-sm ${primary ? 'btn-primary' : 'btn-ghost'} report-btn" type="button" data-report
                data-posting="${esc(postingId)}" data-title="${esc(postingTitle)}"
                data-company="${esc(companySlug)}" data-company-name="${esc(companyName)}"
                aria-expanded="false" aria-controls="jobs-report-box">
            ${icon('triangle-alert', { class: 'mk-ico-sm' })}Report ${about}
        </button>`;
}

export function reportSheet({ postingId = '', postingTitle = '', companySlug = '', companyName = '' } = {}) {
    const subject = [postingTitle, companyName].filter(Boolean).join(' — ');
    return `
        <div class="report-scrim" data-report-close></div>
        <div class="report" id="jobs-report-box" role="dialog" aria-modal="true" aria-labelledby="report-title">
            <div class="find-head">
                <p class="find-title" id="report-title">Report to KuikAR</p>
                <button class="icon-btn find-close" type="button" data-report-close
                        aria-label="Close the report">${icon('x')}</button>
            </div>
            <!-- Both the subject line and the free-text field live inside the form: the send reads the
                 answer out of FormData, so a field left outside would never reach the report. -->
            <form id="jobs-report" class="report-form"
                  data-posting="${esc(postingId)}" data-company="${esc(companySlug)}">
                ${subject
                    ? `<p class="report-subject">${icon('briefcase', { class: 'mk-ico-sm' })}<span>About</span> ${esc(subject)}</p>`
                    : `<label class="field">Which company or vacancy
                            <input class="input" name="about" maxlength="200" autocomplete="off"
                                placeholder="The company name, or a vacancy link that starts with /j/">
                        </label>`}
                <p class="report-label">What is wrong?</p>
                <div class="report-reasons">
                    ${REPORT_REASONS.map(([value, label], i) => `
                        <label class="report-reason">
                            <input type="radio" name="reason" value="${value}"${i === 0 ? ' required' : ''}>
                            <span>${esc(label)}</span>
                        </label>`).join('')}
                </div>
                <label class="field">Say more, if you want
                    <textarea class="input box" name="note" maxlength="1000"
                        placeholder="What did the company ask for? Money before an interview, a training fee, or a transport fare is the detail that matters."></textarea>
                </label>
                <div class="report-two">
                    <label class="field">Your name
                        <input class="input" name="name" maxlength="80" autocomplete="name" placeholder="Optional">
                    </label>
                    <label class="field">How to reach you
                        <input class="input" name="contact" maxlength="120" autocomplete="email" placeholder="Optional — only if you want an answer">
                    </label>
                </div>
                <div class="honeypot" aria-hidden="true">
                    <label>Leave this empty<input type="text" name="company_website" tabindex="-1" autocomplete="off"></label>
                </div>
                <p class="report-fact">
                    ${icon('info', { class: 'mk-ico-sm' })}
                    This goes to KuikAR, not to the company. A person reads every report and can take a
                    vacancy down or put a company on hold. KuikAR cannot refund money you paid a company
                    directly, and nothing here opens a chat with them.
                </p>
                <div class="form-actions">
                    <button class="btn btn-primary" type="submit">${icon('send', { class: 'mk-ico-sm' })}Send report</button>
                    <span class="small muted" id="report-state"></span>
                </div>
            </form>
        </div>`;
}

/* The standing line on a job board is not about payment — KuikAR never touches the salary — it is
   about the one request that is always a warning sign. Every sentence here is true today; the day the
   board sells anything, this has to be revisited. */
export function safetyStrip() {
    return `
        <p class="safety-strip">
            ${icon('shield-check')}
            <span><strong>KuikAR never asks you to pay for a job.</strong> No application fee, no training
            fee, no money for a form. If a company asks, report it before you send anything.</span>
        </p>`;
}
