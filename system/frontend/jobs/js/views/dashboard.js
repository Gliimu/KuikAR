// dashboard.js
// The company's own board: what is posted, how many people read it, and the buttons that change it.

import { loadApplications, loadEmployerPostings, removePosting, setPostingStatus } from '../api.js?v=100';
import { go } from '/market/js/nav.js?v=100';
import { closesLabel, employmentLabel, esc, salaryLabel, timeAgo } from '../format.js?v=100';
import { icon } from '/market/js/icons.js?v=100';
import { dashTabs, emptyBox } from './parts.js?v=100';

const STATUS_PILLS = {
    live: `<span class="pill pill-live">${icon('check', { class: 'mk-ico-sm' })}On the board</span>`,
    closed: `<span class="pill pill-sold">${icon('user-check', { class: 'mk-ico-sm' })}Marked filled</span>`,
    removed: `<span class="pill">${icon('eye-off', { class: 'mk-ico-sm' })}Taken down by KuikAR</span>`
};

export async function renderDashboard(page, { employer }) {
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(employer.company_name)}</h1>
                <p class="muted">A vacancy you save appears on the board at once. Candidates cannot see one you have
                    marked filled, and a vacancy KuikAR has taken down stays down until the team reopens it.</p>
            </div>
            ${dashTabs('postings')}
            ${employer.identity_status !== 'verified' && employer.identity_status !== 'unknown' ? `
                <div class="notice notice-warn">
                    ${icon('shield-check', { class: 'mk-ico-sm' })}
                    ${employer.identity_status === 'pending'
                        ? 'Your identity check is with us. Posting opens the moment it passes.'
                        : 'Your company is on the board, but posting waits on one identity check. It takes a name, an identity number and a selfie.'}
                    <a class="btn btn-sm" href="/dashboard/verify" style="margin-left: 10px;">${icon('shield-check', { class: 'mk-ico-sm' })}${employer.identity_status === 'pending' ? 'See the check' : 'Verify identity'}</a>
                </div>` : ''}
            <div class="notice notice-trust">
                ${icon('shield-check', { class: 'mk-ico-sm' })}
                KuikAR never charges a candidate to apply, and never touches a salary. Ask nothing of the people who
                apply — no application fee, no training fee, no transport money — because a company that does is
                taken off the board.
            </div>
            <div class="section-head">
                <h2>Your vacancies</h2>
                <a class="btn btn-sm btn-primary" href="/dashboard/new">${icon('plus', { class: 'mk-ico-sm' })}Post a vacancy</a>
            </div>
            <div id="posting-rows" class="rows"><p class="muted">Loading&hellip;</p></div>
        </div>`;

    const target = document.getElementById('posting-rows');

    async function refresh() {
        try {
            // Two reads at once: the applications are only counted here, and the page that lists them
            // in full is the tab next door.
            const [postings, applications] = await Promise.all([
                loadEmployerPostings(employer.id),
                loadApplications(employer.id).catch(() => [])
            ]);
            const seen = new Map();
            for (const row of applications) {
                seen.set(row.posting_id, (seen.get(row.posting_id) || 0) + 1);
            }

            if (!postings.length) {
                target.innerHTML = emptyBox('Nothing posted yet',
                    'Write your first vacancy and it appears on the job board immediately.',
                    '<a class="btn btn-primary" href="/dashboard/new">Post a vacancy</a>', 'briefcase');
                return;
            }

            target.innerHTML = postings.map(item => {
                const hits = seen.get(item.id) || 0;
                const closes = closesLabel(item.closes_at);
                return `
                    <div class="row" data-id="${esc(item.id)}">
                        <div class="row-main">
                            <p class="row-title">${esc(item.title)}</p>
                            <p class="row-sub">${esc(salaryLabel(item))} &middot; ${esc(employmentLabel(item.employment_type))}${
                                closes ? ` &middot; ${esc(closes)}` : ''} &middot; posted ${esc(timeAgo(item.created_at))}</p>
                            <p class="row-sub">${icon('eye', { class: 'mk-ico-sm' })}${item.views || 0} views &middot;
                                ${icon('users', { class: 'mk-ico-sm' })}${hits} ${hits === 1 ? 'application' : 'applications'}</p>
                        </div>
                        <div>${STATUS_PILLS[item.status] || ''}</div>
                        <div class="row-actions">
                            <a class="btn btn-sm" href="/dashboard/edit/${esc(item.id)}">${icon('pencil', { class: 'mk-ico-sm' })}Edit</a>
                            ${item.status === 'live'
                                ? `<button class="btn btn-sm" type="button" data-act="closed">${icon('user-check', { class: 'mk-ico-sm' })}Mark filled</button>`
                                : `<button class="btn btn-sm btn-accent" type="button" data-act="live">${icon('check', { class: 'mk-ico-sm' })}Open it again</button>`}
                            <a class="btn btn-sm btn-ghost" href="/j/${esc(item.id)}" data-reload>${icon('external-link', { class: 'mk-ico-sm' })}View</a>
                            <button class="btn btn-sm btn-ghost" type="button" data-act="delete">${icon('trash-2', { class: 'mk-ico-sm' })}Delete</button>
                        </div>
                    </div>`;
            }).join('');

            target.querySelectorAll('.row').forEach(row => {
                const id = row.dataset.id;
                row.querySelectorAll('[data-act]').forEach(button => {
                    button.addEventListener('click', async () => {
                        const act = button.dataset.act;
                        button.disabled = true;
                        try {
                            if (act === 'delete') {
                                if (!window.confirm('Delete this vacancy? Applications already sent stay in your applications tab.')) {
                                    button.disabled = false;
                                    return;
                                }
                                await removePosting(id, employer.id);
                            } else {
                                await setPostingStatus(id, employer.id, act);
                            }
                            await refresh();
                        } catch (error) {
                            button.disabled = false;
                            go('/dashboard');
                            page.insertAdjacentHTML('afterbegin',
                                `<div class="wrap"><div class="notice notice-warn">${esc(error.message || 'That change did not save.')}</div></div>`);
                        }
                    });
                });
            });
        } catch (error) {
            target.innerHTML = `<div class="notice notice-warn">${esc(error.message || 'Your vacancies could not be loaded.')}</div>`;
        }
    }

    await refresh();
}
