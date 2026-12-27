// notices.js
// The bell. One table holds what a person has been told — an order to answer, a message waiting, a
// bill that has fallen due, a shop plan that ran out — and every row in it was written by KuikAR's own
// code at the moment the thing happened, by the functions migration 057 installs. This file is only the
// reading end: it never decides what a notice says, and it never has to check whose notices they are,
// because the row policy lets a person read their own and nothing else.

import { esc, timeAgo } from './format.js?v=163';
import { icon } from './icons.js?v=163';
import { getNotices, markNoticesRead, noticeUnread } from './api.js?v=163';

// The word a notice is filed under. A row's kind is set by whichever KuikAR code wrote it, so a person
// sees the same six words here as the board's own pages use for the same things.
const KINDS = {
    chat: 'Messages',
    order: 'Orders',
    payment: 'Money',
    shop: 'Your shop',
    listing: 'Listings',
    company: 'Your company'
};

// A notice carries its own whole address, because one bell serves both boards and a shop owner who reads
// a company notice on the market still has to land on jobs.kuikar.com. Only an https link onto a KuikAR
// page is something to send a person to, whatever a row happens to hold.
const KUIKAR_LINK = /^https:\/\/([a-z0-9-]+\.)?kuikar\.com(\/|$)/i;

// Read once per page, then handed to every badge on it: the bar and the notices page are painted by
// different code and must not disagree about the same number.
let unreadNow = { total: 0, byKind: {} };
let latest = [];
let asked = false;

// How many the account panel shows before it hands you to the page. Three is what the panel has room for
// under its own doors; the read is one indexed select of a person's own rows, so asking for more costs
// nothing on the way round, and the page that lists them all asks again for the full window.
const PANEL_ROWS = 6;
// Two lines, not three: the panel is a scroll box on a short window and its own doors — post a listing,
// open an order — must not need a scroll to reach. Two sentences plus the door is enough to know what
// arrived, and the six rows read above are what lets the door count honestly without a second request.
const PANEL_SHOWN = 2;

// The one writer of both figures, so a badge and a panel painted from different calls cannot disagree.
function applyNotices(counts, rows) {
    unreadNow = counts;
    latest = rows;
    asked = true;
    paintNoticeBadges();
    paintNoticePanel();
    return unreadNow;
}

export async function refreshNoticeCount(force = false, limit = PANEL_ROWS) {
    if (asked && !force) return unreadNow;
    const [counts, rows] = await Promise.all([noticeUnread(), getNotices(limit)]);
    return applyNotices(counts, rows);
}

export function noticeCount() {
    return unreadNow.total;
}

export function noticeBell(label = 'Notices') {
    const count = unreadNow.total;
    return `
        <a class="icon-btn notice-btn" href="/notices" data-notice-bell
            aria-label="${esc(label)}${count ? `, ${count} unread` : ''}">
            ${icon('bell')}<span class="btn-label">${esc(label)}</span>
            <span class="notice-badge" data-notice-badge${count ? '' : ' hidden'}>${count > 99 ? '99+' : count}</span>
        </a>`;
}

// The bar is built before the read comes back, so the number is written into the glyph afterwards.
// Every badge on the page takes the same figure, which is why this looks for all of them rather than one.
export function paintNoticeBadges(scope = document) {
    const count = unreadNow.total;
    scope.querySelectorAll('[data-notice-badge]').forEach(badge => {
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.hidden = !count;
        const link = badge.closest('[data-notice-bell]');
        if (link) {
            const base = (link.getAttribute('aria-label') || '').replace(/, \d+ unread$/, '');
            link.setAttribute('aria-label', count ? `${base}, ${count} unread` : base);
        }
    });
}

/* The panel door: what the notices are, seen the moment you open your own face. The bar's bell says a
   thing arrived; the panel says what it was, because a count on a glyph without a sentence under it is a
   person clicking around looking for where the number came from. Three rows, newest first, then the way to
   the rest — the panel is a summary of an inbox, not a second inbox. */
export function noticePanel() {
    return '<div class="acct-notices" data-notice-panel></div>';
}

function panelRow(row) {
    const href = KUIKAR_LINK.test(row.href || '') ? row.href : '';
    return `
        <a class="acct-notice${row.read_at ? '' : ' is-new'}" data-tone="${esc(row.tone || 'info')}"
            ${href ? `href="${esc(href)}"` : 'role="article"'}
            data-notice="${esc(row.id)}" data-unread="${row.read_at ? '' : '1'}">
            <span class="notice-dot" aria-hidden="true"></span>
            <span class="acct-notice-text">
                <strong>${esc(row.title)}</strong>
                <span>${esc(KINDS[row.kind] || 'Notice')} · ${esc(timeAgo(row.created_at))}</span>
            </span>
        </a>`;
}

export function paintNoticePanel(scope = document) {
    scope.querySelectorAll('[data-notice-panel]').forEach(host => {
        const fresh = latest.filter(row => !row.read_at);
        const shown = (fresh.length ? fresh : latest).slice(0, PANEL_SHOWN);
        // Counted from the grouped read, not from the rows in hand: six rows is all the panel needs to
        // show, and a person with eleven unread should be told eleven, not six.
        const waiting = fresh.length ? Math.max(unreadNow.total, fresh.length) : latest.length;
        const extra = Math.max(0, waiting - shown.length);
        host.innerHTML = shown.length
            ? `<p class="acct-title">${fresh.length ? 'Notices' : 'Recent notices'}</p>`
                + shown.map(panelRow).join('')
                + `<a class="acct-link" href="/notices">${icon('bell', { class: 'mk-ico-sm' })}<span>${
                    extra ? `See all ${waiting} notices` : 'Open your notices'}</span>${
                    unreadNow.total ? `<span class="acct-note">${
                        unreadNow.total > 99 ? '99+' : unreadNow.total}</span>` : ''}</a>`
            : `<p class="acct-title">Notices</p>
               <p class="acct-notice-empty">Nothing is waiting. Orders, messages and bills appear here as
                   they happen.</p>`;
        wireNoticeLinks(host);
    });
}

// One handler for both lists: an unread row is marked before the person is sent away, so the figure on
// the bar is true on the page that arrives next.
function wireNoticeLinks(scope) {
    scope.querySelectorAll('[data-notice]').forEach(link => {
        if (link.dataset.noticeWired) return;
        link.dataset.noticeWired = '1';
        link.addEventListener('click', async event => {
            const href = link.getAttribute('href');
            // A row with nowhere to go is a sentence, not a door; a read row has no write left to make.
            if (!href || !link.dataset.unread) return;
            event.preventDefault();
            await markNoticesRead([link.dataset.notice]);
            unreadNow = { total: Math.max(0, unreadNow.total - 1), byKind: unreadNow.byKind };
            latest = latest.map(row => row.id === link.dataset.notice ? { ...row, read_at: new Date().toISOString() } : row);
            paintNoticeBadges();
            paintNoticePanel();
            window.location.href = href;
        });
    });
}

function noticeRow(row) {
    const href = KUIKAR_LINK.test(row.href || '') ? row.href : '';
    const kind = KINDS[row.kind] || 'Notice';
    const unread = !row.read_at;
    return `
        <a class="notice-row${unread ? ' is-new' : ''}" data-tone="${esc(row.tone || 'info')}"
            ${href ? `href="${esc(href)}"` : 'role="article"'}
            data-notice="${esc(row.id)}" data-unread="${unread ? '1' : ''}">
            <span class="notice-dot" aria-hidden="true"></span>
            <span class="notice-main">
                <span class="notice-title">${esc(row.title)}</span>
                ${row.body ? `<span class="notice-body">${esc(row.body)}</span>` : ''}
                <span class="notice-meta">${esc(kind)} · ${esc(timeAgo(row.created_at))}</span>
            </span>
            ${href ? `<span class="notice-go" aria-hidden="true">${icon('chevron-right')}</span>` : ''}
        </a>`;
}

export async function renderNotices(page) {
    page.innerHTML = '<div class="wrap"><div class="card">Loading your notices&hellip;</div></div>';
    const [rows, counts] = await Promise.all([getNotices(), noticeUnread()]);
    applyNotices(counts, rows);

    const fresh = rows.filter(row => !row.read_at).length;
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Notices</h1>
                <p class="muted">What has happened since you last looked: orders and applications waiting for
                    an answer, messages, money you owe or have settled, and anything KuikAR changed about your
                    shop or your company. A notice you have read is cleared away after two months.</p>
                ${fresh ? `<button class="btn btn-sm btn-ghost" type="button" data-notice-read-all
                    >${icon('check', { class: 'mk-ico-sm' })}Mark all ${fresh} as read</button>` : ''}
            </div>
            ${rows.length
        ? `<div class="notice-list">${rows.map(noticeRow).join('')}</div>`
        : `<div class="empty">
                    ${icon('bell')}
                    <p>Nothing is waiting.</p>
                    <p class="small muted">Orders, messages and bills appear here as they happen. KuikAR also
                        posts the weightier ones to your email when a shop has one.</p>
                    <a class="btn btn-primary" href="/">Back to the board</a>
                </div>`}
        </div>`;

    const readAll = page.querySelector('[data-notice-read-all]');
    if (readAll) {
        readAll.addEventListener('click', async () => {
            readAll.disabled = true;
            await markNoticesRead(null);
            await renderNotices(page);
        });
    }

    // The same marking the panel's rows do, so a row read from either place clears itself the same way.
    wireNoticeLinks(page);
}
