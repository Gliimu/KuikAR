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
let asked = false;

export async function refreshNoticeCount(force = false) {
    if (!asked || force) {
        unreadNow = await noticeUnread();
        asked = true;
    }
    paintNoticeBadges();
    return unreadNow;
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
    const [rows] = await Promise.all([getNotices(), refreshNoticeCount(true)]);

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

    page.querySelectorAll('[data-notice]').forEach(link => {
        link.addEventListener('click', async event => {
            const href = link.getAttribute('href');
            const id = link.dataset.notice;
            // Only an unread row with somewhere to go has work to do. Marking it first, then moving,
            // is what keeps the badge honest on the page that appears next.
            if (!href || !link.dataset.unread) return;
            event.preventDefault();
            await markNoticesRead([id]);
            unreadNow = { total: Math.max(0, unreadNow.total - 1), byKind: unreadNow.byKind };
            paintNoticeBadges();
            window.location.href = href;
        });
    });
}
