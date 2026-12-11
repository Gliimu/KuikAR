// applicants.js
// What candidates left, in one list. Nothing is answered inside the board: the company replies on the
// phone or email the candidate left, and this inbox is the record that it happened.

import { loadApplications, markApplication } from '../api.js?v=102';
import { esc, timeAgo } from '../format.js?v=102';
import { icon } from '/market/js/icons.js?v=102';
import { dashTabs, emptyBox } from './parts.js?v=102';

const STATUS_PILLS = {
    new: `<span class="pill pill-service">${icon('inbox', { class: 'mk-ico-sm' })}New</span>`,
    read: `<span class="pill pill-live">${icon('clock', { class: 'mk-ico-sm' })}Waiting on you</span>`,
    closed: `<span class="pill">${icon('check', { class: 'mk-ico-sm' })}Closed</span>`
};

/* A CV link is typed by a stranger, so it only becomes a link when it says https. Anything else is
   printed as text, where a reader can see it rather than click it. */
function cvLink(href) {
    const url = String(href || '').trim();
    if (!/^https:\/\/[^\s]{4,}$/i.test(url)) {
        return url ? `<p class="row-sub">${icon('file-text', { class: 'mk-ico-sm' })}Link written: ${esc(url)}</p>` : '';
    }
    return `<p class="row-sub">${icon('file-text', { class: 'mk-ico-sm' })}<a href="${esc(url)}" target="_blank"
        rel="noopener noreferrer nofollow">Their CV or portfolio</a></p>`;
}

export async function renderApplicants(page, { employer, query }) {
    const filter = query.get('status') || 'all';

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Applications</h1>
                <p class="muted">Reply on the contact each person left. Closing an application only keeps your own list
                    tidy — KuikAR cannot see what you decide afterwards.</p>
            </div>
            ${dashTabs('applicants')}
            <nav class="chips" aria-label="Which applications to show">
                ${['all', 'new', 'read', 'closed'].map(key => `<a class="chip${key === filter ? ' is-active' : ''}"
                    href="/dashboard/applicants${key === 'all' ? '' : `?status=${key}`}">${key === 'all' ? 'Everyone' : key}</a>`).join('')}
            </nav>
            <div id="applicant-rows" class="rows"><p class="muted">Loading&hellip;</p></div>
        </div>`;

    const target = document.getElementById('applicant-rows');

    async function refresh() {
        try {
            const all = await loadApplications(employer.id);
            const rows = filter === 'all' ? all : all.filter(item => item.status === filter);
            const fresh = all.filter(item => item.status === 'new').length;

            document.querySelector('.page-head p').textContent = all.length
                ? `${all.length} application${all.length === 1 ? '' : 's'} in total${fresh ? `, ${fresh} still unread.` : '.'}`
                : 'Reply on the contact each person left. Closing an application only keeps your own list tidy.';

            if (!rows.length) {
                target.innerHTML = emptyBox(
                    all.length ? 'Nothing in this filter' : 'No applications yet',
                    all.length ? 'Use the chips above to see the rest.' : 'When a candidate applies on one of your vacancies, what they left lands here.',
                    '', 'users');
                return;
            }

            target.innerHTML = rows.map(item => {
                const posting = item.job_postings;
                const isMail = /@/.test(item.applicant_contact || '');
                const contact = isMail
                    ? `<a href="mailto:${esc(item.applicant_contact)}">${esc(item.applicant_contact)}</a>`
                    : `<a href="tel:${esc(String(item.applicant_contact).replace(/[^0-9+]/g, ''))}">${esc(item.applicant_contact)}</a>`;
                return `
                    <div class="row enquiry" data-id="${esc(item.id)}">
                        <div class="enquiry-body">
                            <p class="row-title">${esc(item.applicant_name)} &middot; ${icon(isMail ? 'mail' : 'phone', { class: 'mk-ico-sm' })}${contact}</p>
                            <p class="row-sub">${posting ? `For <a href="/j/${esc(posting.id)}">${esc(posting.title)}</a> · ` : 'For a vacancy you have since deleted · '}${esc(timeAgo(item.created_at))}</p>
                            ${cvLink(item.cv_link)}
                            <p class="enquiry-text">${esc(item.note || 'No message written.')}</p>
                            ${item.employer_reply ? `<p class="enquiry-text muted">Your note: ${esc(item.employer_reply)}</p>` : ''}
                        </div>
                        <div>${STATUS_PILLS[item.status] || ''}</div>
                        <div class="row-actions">
                            ${item.status === 'new' ? `<button class="btn btn-sm" type="button" data-act="read">${icon('check', { class: 'mk-ico-sm' })}Mark read</button>` : ''}
                            ${item.status !== 'closed'
                                ? `<button class="btn btn-sm btn-ghost" type="button" data-act="close">${icon('x', { class: 'mk-ico-sm' })}Close</button>`
                                : `<button class="btn btn-sm btn-accent" type="button" data-act="read">${icon('inbox', { class: 'mk-ico-sm' })}Reopen</button>`}
                        </div>
                    </div>`;
            }).join('');

            target.querySelectorAll('.row').forEach(row => {
                const id = row.dataset.id;
                row.querySelectorAll('[data-act]').forEach(button => {
                    button.addEventListener('click', async () => {
                        const act = button.dataset.act;
                        button.disabled = true;
                        const patch = act === 'close'
                            ? { status: 'closed', employer_reply: window.prompt('Anything to record about this one? (optional)') || '' }
                            : { status: 'read' };
                        try {
                            await markApplication(id, employer.id, patch);
                            await refresh();
                        } catch (error) {
                            button.disabled = false;
                            row.insertAdjacentHTML('afterend',
                                `<div class="notice notice-warn">${esc(error.message || 'That change did not save.')}</div>`);
                        }
                    });
                });
            });
        } catch (error) {
            target.innerHTML = `<div class="notice notice-warn">${esc(error.message || 'The applications could not be loaded.')}</div>`;
        }
    }

    await refresh();
}
