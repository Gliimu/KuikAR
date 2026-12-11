// saved.js
// The page the bookmark opens. It is a list of vacancies one reader asked this browser to remember,
// held here and nowhere else — which is the honest version of an "applied" tracker on a board that
// cannot see what a company does afterwards. No statuses, no totals, no promise a company is waiting.

import { getPostings } from '../api.js?v=100';
import { esc, salaryLabel, place, timeAgo } from '../format.js?v=100';
import { icon } from '/market/js/icons.js?v=100';
import { savedEntries } from '/market/js/shortlist.js?v=100';
import { emptyBox, errorBox, keepRow, loadingRows, readError, safetyStrip } from './parts.js?v=100';

function goneRow(entry) {
    return `
        <article class="jp-row is-gone">
            <div class="jp-body">
                <p class="jp-title">${esc(entry.title || 'A vacancy')}</p>
                <p class="jp-meta">This one is no longer on the board — the company filled it, took it down, or
                    KuikAR removed it. Anything you wrote down from it, like a phone number, is still yours.</p>
            </div>
            <div class="jp-actions">
                <button class="btn btn-sm" type="button" data-save="${esc(entry.id)}" data-title="${esc(entry.title || '')}">
                    ${icon('trash-2', { class: 'mk-ico-sm' })}Remove</button>
            </div>
        </article>`;
}

function liveRow(posting) {
    const company = posting.job_employers || {};
    return `
        <article class="jp-row">
            <a class="jp-hit" href="/j/${esc(posting.id)}">
                <div class="jp-head">
                    <p class="jp-title">${esc(posting.title)}</p>
                    <p class="jp-pay">${esc(salaryLabel(posting))}</p>
                </div>
                <p class="jp-company">${icon('building-2', { class: 'mk-ico-sm' })}${esc(company.company_name || 'KuikAR company')}</p>
                <p class="jp-meta">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(place(posting))} · posted ${esc(timeAgo(posting.created_at))}</p>
            </a>
            <div class="jp-actions">
                <a class="btn btn-sm btn-primary" href="/j/${esc(posting.id)}">Open and apply</a>
                ${keepRow(posting)}
            </div>
        </article>`;
}

export async function renderSaved(page) {
    const kept = savedEntries();
    if (!kept.length) {
        page.innerHTML = `<div class="wrap">${emptyBox(
            'Nothing kept yet',
            'Press the bookmark on any vacancy and it waits here. KuikAR holds nothing and promises nothing, so keeping one reserves no interview — it is a list for you to work from.',
            '<a class="btn btn-primary" href="/">Browse the board</a>',
            'bookmark'
        )}</div>`;
        return;
    }

    page.innerHTML = '<div class="wrap"><div id="saved-list">' + loadingRows(3) + '</div></div>';

    let rows;
    try {
        rows = await getPostings(kept.map(entry => entry.id));
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(readError(error, 'Your shortlist could not be read.'))}</div>`;
        return;
    }

    const byId = new Map(rows.map(row => [row.id, row]));
    const lines = kept.map(entry => {
        const posting = byId.get(entry.id);
        return posting && posting.status === 'live' ? liveRow(posting) : goneRow(entry);
    });
    const offBoard = kept.filter(entry => byId.get(entry.id)?.status !== 'live').length;

    page.innerHTML = `
        <div class="wrap">
            <h1>Your shortlist</h1>
            <p class="muted">${kept.length} ${kept.length === 1 ? 'vacancy' : 'vacancies'} kept on this device${offBoard
                ? ` — ${offBoard} ${offBoard === 1 ? 'is' : 'are'} no longer on the board` : ''}.
                Nothing here tells a company you applied: send the application from the vacancy itself.</p>
            <div class="row-actions">
                <a class="btn btn-sm" href="/">Keep browsing</a>
                <button class="btn btn-sm btn-ghost" type="button" data-clear-shortlist>
                    ${icon('trash-2', { class: 'mk-ico-sm' })}Clear the list</button>
            </div>
            <div class="jp-list">${lines.join('')}</div>
            ${safetyStrip()}
        </div>`;
}
