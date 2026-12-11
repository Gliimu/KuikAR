// posting-form.js
// Posting a vacancy, or changing one afterwards. Everything on this form is a column on
// job_postings, and the two rules the database enforces are asked here first: a number needs a
// period, and a company keeps fifteen live vacancies at a time.

import { getOwnPosting, savePosting } from '../api.js?v=104';
import { go } from '/market/js/nav.js?v=104';
import { EMPLOYMENT_TYPES, NIGERIAN_STATES, SALARY_PERIODS, WORK_MODES, esc } from '../format.js?v=104';
import { icon } from '/market/js/icons.js?v=104';
import { dashTabs } from './parts.js?v=104';

export async function renderPostingForm(page, { employer, categories, id }) {
    const editing = id ? await getOwnPosting(id, employer.id) : null;
    if (id && !editing) {
        page.innerHTML = `<div class="wrap"><div class="notice notice-warn">That vacancy is not one of yours, or it has gone.</div></div>`;
        return;
    }

    const row = editing || {
        title: '', description: '', requirements: '', employment_type: 'full_time', work_mode: 'onsite',
        experience_years: '', salary_type: 'fixed', salary: '', salary_period: 'monthly', openings: 1,
        city: employer.city || '', state: employer.state || '', closes_at: '', category_id: null
    };
    // A date input wants YYYY-MM-DD; the row may carry a timestamp.
    const closes = row.closes_at ? String(row.closes_at).slice(0, 10) : '';

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${editing ? 'Change this vacancy' : 'Post a vacancy'}</h1>
                <p class="muted">A vacancy appears on the board as soon as you save it, so write what a candidate
                    would need to read before deciding to apply.</p>
            </div>
            ${dashTabs('postings')}

            <form class="card form-grid" id="posting-form">
                <label class="field">Job title
                    <input class="input" name="title" required minlength="3" maxlength="120" value="${esc(row.title)}"
                        placeholder="Delivery rider for a pharmacy in Ikeja">
                </label>

                <label class="field">What the work is
                    <textarea class="input box" name="description" maxlength="6000"
                        placeholder="What the person does day to day, where, the hours, and what they are paid.">${esc(row.description)}</textarea>
                </label>

                <label class="field">What you are looking for
                    <textarea class="input box" name="requirements" maxlength="2000"
                        placeholder="One per line: school certificate, own laptop, three years driving a bus...">${esc(row.requirements)}</textarea>
                </label>

                <div class="form-two">
                    <label class="field">Field of work
                        <select class="input" name="category_id">
                            <option value="">Choose one</option>
                            ${categories.map(cat => `<option value="${cat.id}"${String(cat.id) === String(row.category_id) ? ' selected' : ''}>${esc(cat.name)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field">Kind of work
                        <select class="input" name="employment_type">
                            ${EMPLOYMENT_TYPES.map(({ value, label }) => `<option value="${value}"${value === row.employment_type ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                        </select>
                    </label>
                </div>

                <div class="form-two">
                    <label class="field">Where it is done
                        <select class="input" name="work_mode">
                            ${WORK_MODES.map(({ value, label }) => `<option value="${value}"${value === row.work_mode ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field">Openings
                        <input class="input" name="openings" type="number" min="1" max="9999" step="1"
                            value="${esc(row.openings ?? 1)}">
                    </label>
                </div>

                <div class="form-two">
                    <label class="field">Years of experience needed
                        <input class="input" name="experience_years" type="number" min="0" max="60" step="1"
                            value="${esc(row.experience_years ?? '')}" placeholder="Leave empty for none">
                    </label>
                    <label class="field">Last day to apply
                        <input class="input" name="closes_at" type="date" value="${esc(closes)}">
                    </label>
                </div>

                <div class="form-two">
                    <label class="field">Pay
                        <select class="input" name="salary_type">
                            <option value="fixed"${row.salary_type === 'fixed' ? ' selected' : ''}>A stated figure</option>
                            <option value="negotiable"${row.salary_type === 'negotiable' ? ' selected' : ''}>A figure, open to talk about</option>
                            <option value="on_request"${row.salary_type === 'on_request' ? ' selected' : ''}>Say it at interview</option>
                        </select>
                    </label>
                    <label class="field" id="amount-field">Amount (₦)
                        <input class="input" name="salary" type="number" min="0" step="1000" value="${esc(row.salary ?? '')}" placeholder="0">
                    </label>
                </div>

                <label class="field" id="period-field">Paid
                    <select class="input" name="salary_period">
                        ${SALARY_PERIODS.map(({ value, label }) => `<option value="${value}"${value === row.salary_period ? ' selected' : ''}>${esc(label)}</option>`).join('')}
                    </select>
                </label>

                <div class="form-two">
                    <label class="field">State
                        <select class="input" name="state">
                            <option value="">Not stated</option>
                            ${NIGERIAN_STATES.map(state => `<option value="${esc(state)}"${state === row.state ? ' selected' : ''}>${esc(state)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field">Town or city
                        <input class="input" name="city" maxlength="60" value="${esc(row.city || '')}">
                    </label>
                </div>

                <div class="notice notice-warn">
                    ${icon('triangle-alert', { class: 'mk-ico-sm' })}
                    Write the pay, or say you will discuss it. A vacancy with no figure gets almost no applications,
                    and asking a candidate for money — for a form, training or transport — is not allowed on this board.
                </div>

                <div class="form-actions">
                    <button class="btn btn-primary" type="submit">${icon(editing ? 'check' : 'plus', { class: 'mk-ico-sm' })}${editing ? 'Save changes' : 'Put it on the board'}</button>
                    <a class="btn" href="/dashboard">Cancel</a>
                    <span class="small muted" id="posting-state"></span>
                </div>
            </form>
        </div>`;

    const form = document.getElementById('posting-form');
    const state = document.getElementById('posting-state');

    // "Say it at interview" has no number and no period, so both rows go rather than sit there
    // waiting for a figure that would contradict the choice above them.
    function syncFields() {
        const hidden = form.elements.salary_type.value === 'on_request' ? 'none' : '';
        document.getElementById('amount-field').style.display = hidden;
        document.getElementById('period-field').style.display = hidden;
    }
    form.elements.salary_type.addEventListener('change', syncFields);
    syncFields();

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Saving...';

        const fields = new FormData(form);
        const salaryType = fields.get('salary_type');
        const amount = Number(fields.get('salary'));
        const years = Number(fields.get('experience_years'));
        const openings = Number(fields.get('openings'));

        const payload = {
            employer_id: employer.id,
            title: String(fields.get('title') || '').trim(),
            description: String(fields.get('description') || '').trim(),
            requirements: String(fields.get('requirements') || '').trim(),
            category_id: fields.get('category_id') ? Number(fields.get('category_id')) : null,
            employment_type: fields.get('employment_type'),
            work_mode: fields.get('work_mode'),
            experience_years: Number.isFinite(years) && fields.get('experience_years') !== '' ? Math.round(years) : null,
            openings: Number.isFinite(openings) && openings > 0 ? Math.round(openings) : null,
            salary_type: salaryType,
            salary: salaryType === 'on_request' || !Number.isFinite(amount) || amount <= 0 ? null : amount,
            salary_period: salaryType === 'on_request' ? null : (fields.get('salary_period') || 'monthly'),
            city: String(fields.get('city') || '').trim() || null,
            state: String(fields.get('state') || '').trim() || null,
            closes_at: fields.get('closes_at') || null
        };
        // The id decides whether this is a new row or a change to one, and only a new row is put on
        // the board by this form — an edit must not silently reopen a vacancy the company closed.
        if (editing) payload.id = editing.id;
        else payload.status = 'live';

        try {
            await savePosting(payload);
            go('/dashboard');
        } catch (error) {
            button.disabled = false;
            state.textContent = error.message || 'That vacancy did not save.';
        }
    });
}
