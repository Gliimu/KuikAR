// posting.js
// One vacancy, the company behind it, and the application that reaches them.

import { countView, getPosting, getSimilar, sendApplication } from '../api.js?v=69';
import {
    closesLabel, employmentLabel, esc, expLabel, modeLabel, openingsLabel,
    plainSalary, place, salaryLabel, salaryNote, timeAgo
} from '../format.js?v=69';
import { icon } from '/market/js/icons.js?v=69';
import {
    companyPill, emptyBox, errorBox, isSample, keepRow, loadingRows, postingGrid, readError,
    reportButton, safetyStrip
} from './parts.js?v=69';

export async function renderPosting(page, { id }) {
    page.innerHTML = '<div class="wrap"><div class="split"><div class="card">Loading the vacancy&hellip;</div></div></div>';

    let posting;
    try {
        posting = await getPosting(id);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(readError(error, 'This vacancy could not be loaded.'))}</div>`;
        return;
    }

    if (!posting || posting.status !== 'live') {
        page.innerHTML = `<div class="wrap">${emptyBox('This vacancy is gone',
            'The company has filled it, taken it down, or KuikAR has removed it. The company may still be hiring for something else.',
            '<a class="btn btn-primary" href="/">Back to the board</a>', 'briefcase')}</div>`;
        return;
    }

    const company = posting.job_employers || {};
    const demo = isSample(company);
    const closes = closesLabel(posting.closes_at);
    const facts = [
        { glyph: 'briefcase', text: employmentLabel(posting.employment_type) },
        { glyph: posting.work_mode === 'remote' ? 'laptop' : 'building-2', text: modeLabel(posting.work_mode) },
        { glyph: 'map-pin', text: place(posting) },
        { glyph: 'clock', text: expLabel(posting.experience_years) },
        { glyph: 'users', text: openingsLabel(posting.openings) },
        closes ? { glyph: 'calendar-days', text: closes } : null,
        { glyph: 'eye', text: `${posting.views || 0} views` },
        { glyph: 'tag', text: posting.job_categories?.name || 'Other' }
    ].filter(Boolean);

    // Printed only when the reader has asked to read pay in another money: the number a company will
    // actually pay must be on the page, not behind a hover.
    const written = plainSalary(posting);

    page.innerHTML = `
        <div class="wrap">
            <div class="split">
                <div>
                    <div class="card">
                        <p class="crumb">${posting.job_categories?.slug
                            ? `<a href="/c/${esc(posting.job_categories.slug)}">${esc(posting.job_categories.name)}</a> · ` : ''}${esc(place(posting))}</p>
                        <h2>${esc(posting.title)}</h2>
                        <p class="pay-line"${salaryNote(posting) ? ` title="${esc(salaryNote(posting))}"` : ''}>${esc(salaryLabel(posting))}</p>
                        ${written ? `<p class="pay-alt small muted">${icon('banknote', { class: 'mk-ico-sm' })}${esc(written)}</p>` : ''}
                        <ul class="spec-list">${facts.map(fact => `<li class="pill">${icon(fact.glyph, { class: 'mk-ico-sm' })}${esc(fact.text)}</li>`).join('')}</ul>
                        <div class="posting-body"></div>
                        ${demo ? safetyStrip() : ''}
                    </div>
                </div>

                <div>
                    <div class="card seller-card">
                        <h3>${esc(company.company_name || 'KuikAR company')}</h3>
                        <p class="small muted">${companyPill(company)} <span class="pill">${icon('map-pin', { class: 'mk-ico-sm' })}${esc([company.city, company.state].filter(Boolean).join(', ') || 'Nigeria')}</span></p>
                        <p class="small muted">Posted ${esc(timeAgo(posting.created_at))}</p>
                        <dl>
                            <dt>Company</dt>
                            <dd><a href="/company/${esc(company.company_slug || '')}">${icon('building-2', { class: 'mk-ico-sm' })}Read about them</a></dd>
                            ${company.industry ? `<dt>Works in</dt><dd>${esc(company.industry)}</dd>` : ''}
                        </dl>
                        ${keepRow(posting)}
                        <p class="report-line">${reportButton({
                            postingId: posting.id,
                            postingTitle: posting.title,
                            companySlug: company.company_slug || '',
                            companyName: company.company_name || ''
                        })}</p>
                    </div>

                    ${demo ? `
                    <div class="card">
                        <h3>${icon('info')}About this vacancy</h3>
                        ${sampleNote()}
                        <p class="small muted">The board carries a few of these while real companies are still
                            arriving, so there is no application form on this page: nobody is behind it to read
                            one. Every other part of the page is exactly what a company's own vacancy looks like.</p>
                    </div>` : `
                    <div class="card">
                        <h3>${icon('send')}Apply for this</h3>
                        <p class="small muted">Your details go to ${esc(company.company_name || 'the company')} alone. KuikAR
                            does not forward them anywhere else, and sending an application reserves nothing: the
                            company decides who to contact.</p>
                        <form id="apply-form" class="form-grid" autocomplete="on">
                            <label class="field">Your name
                                <input class="input" name="name" required maxlength="80" autocomplete="name" placeholder="Who is applying?">
                            </label>
                            <label class="field">Phone or email
                                <input class="input" name="contact" required maxlength="120" placeholder="How the company reaches you">
                            </label>
                            <label class="field">CV or portfolio link
                                <input class="input" name="cv_link" maxlength="300" inputmode="url"
                                    placeholder="Optional — a Google Drive, Dropbox or site link">
                            </label>
                            <label class="field">Why you for this
                                <textarea class="input box" name="note" maxlength="2000"
                                    placeholder="Optional. What you have done that fits it, and when you can start."></textarea>
                            </label>
                            <div class="honeypot" aria-hidden="true">
                                <label>Leave this empty<input type="text" name="company_website" tabindex="-1" autocomplete="off"></label>
                            </div>
                            <div class="notice notice-warn">
                                ${icon('triangle-alert', { class: 'mk-ico-sm' })}
                                <strong>Never pay to be considered.</strong> A genuine employer does not ask for an
                                application fee, a training fee or a transport fare before an interview. If one does,
                                report the vacancy before you send anything.
                            </div>
                            <div class="form-actions">
                                <button class="btn btn-primary" type="submit">${icon('send', { class: 'mk-ico-sm' })}Send application</button>
                                <span class="small muted" id="apply-state"></span>
                            </div>
                        </form>
                    </div>`}
                </div>
            </div>

            <div class="section-head"><h2>Similar vacancies</h2></div>
            <div id="similar">${loadingRows(3)}</div>
        </div>`;

    // Both fields are written by a stranger and keep their line breaks, so they become escaped
    // paragraphs rather than raw markup.
    const body = document.querySelector('.posting-body');
    const described = String(posting.description || '').trim();
    body.innerHTML = described
        ? described.split(/\n{2,}/).map(par => `<p class="muted">${esc(par)}</p>`).join('')
        : '<p class="muted">The company wrote the title and the pay, and nothing more.</p>';
    const asked = String(posting.requirements || '').trim();
    if (asked) {
        body.insertAdjacentHTML('beforeend', `<h3>What they are looking for</h3>`
            + asked.split(/\n+/).map(line => `<p class="muted">${esc(line.replace(/^[-•*]\s*/, ''))}</p>`).join(''));
    }

    const form = document.getElementById('apply-form');
    const state = document.getElementById('apply-state');
    form?.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Sending...';
        try {
            await sendApplication({
                posting_id: posting.id,
                name: fields.get('name'),
                contact: fields.get('contact'),
                cv_link: fields.get('cv_link'),
                note: fields.get('note'),
                company_website: fields.get('company_website')
            });
            form.innerHTML = `<div class="notice notice-trust">
                ${icon('check', { class: 'mk-ico-sm' })}
                <strong>Sent.</strong> ${esc(company.company_name || 'The company')} can see your name, your contact
                and what you wrote, on this vacancy's applications page. Nothing is promised by sending it —
                watch the number or address you left.
            </div>`;
        } catch (error) {
            state.textContent = '';
            button.disabled = false;
            form.insertAdjacentHTML('afterbegin', errorBox(error.message || 'Your application was not sent. Try again.'));
        }
    });

    // A view is counted after the page exists, so a page that failed to load is not a reading.
    countView(posting.id);

    try {
        const similar = await getSimilar(posting);
        document.getElementById('similar').innerHTML = similar.length
            ? postingGrid(similar)
            : emptyBox('Nothing else in this field yet',
                'No other approved company has posted here. The whole board is one click away.',
                '<a class="btn btn-primary" href="/">See every vacancy</a>', 'briefcase');
    } catch {
        // Similar vacancies are a nicety; the page is complete without them.
    }
}
