// company.js
// A company's own page: what it says about itself, and the vacancies it has open.

import { getCompany } from '../api.js?v=56';
import { esc, initials } from '../format.js?v=56';
import { icon } from '/market/js/icons.js?v=56';
import {
    companyPill, emptyBox, errorBox, isSample, loadingRows, postingGrid, readError, reportButton, safetyStrip
} from './parts.js?v=56';

export async function renderCompany(page, { slug }) {
    page.innerHTML = '<div class="wrap"><div class="card">Loading the company&hellip;</div></div>';

    let shop;
    try {
        shop = await getCompany(slug);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(readError(error, 'This company could not be loaded.'))}</div>`;
        return;
    }

    if (!shop) {
        page.innerHTML = `<div class="wrap">${emptyBox('No company at this address',
            'The company may not be approved any more, or the link may have a spelling mistake in it.',
            '<a class="btn btn-primary" href="/">Back to the board</a>')}</div>`;
        return;
    }

    const { employer, postings } = shop;
    const town = [employer.city, employer.state].filter(Boolean).join(', ');
    const site = String(employer.website || '').trim();
    const about = String(employer.about || '').trim();

    page.innerHTML = `
        <div class="wrap">
            <div class="card shop-head">
                ${employer.logo_url
                    ? `<img class="shop-mark" src="${esc(employer.logo_url)}" alt="">`
                    : `<span class="shop-mark" aria-hidden="true">${esc(initials(employer.company_name))}</span>`}
                <div class="shop-names">
                    <h1>${esc(employer.company_name)}</h1>
                    <p class="shop-marks">${companyPill(employer)}${town ? ` <span class="pill">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(town)}</span>` : ''}${employer.industry ? ` <span class="pill">${icon('tag', { class: 'mk-ico-sm' })}${esc(employer.industry)}</span>` : ''}</p>
                    <p class="muted">${esc(about || 'This company has not written about itself yet.')}</p>
                    <ul class="jobs-facts">
                        <li>${icon('briefcase', { class: 'mk-ico-sm' })}<span>${postings.length} open ${postings.length === 1 ? 'vacancy' : 'vacancies'}</span></li>
                        <li>${icon('clock', { class: 'mk-ico-sm' })}<span>On the board since ${esc(new Date(employer.created_at).toLocaleDateString('en-NG', { month: 'long', year: 'numeric' }))}</span></li>
                        ${site ? `<li>${icon('globe', { class: 'mk-ico-sm' })}<span><a href="${esc(site)}" target="_blank" rel="noopener noreferrer nofollow">Their own site</a> — KuikAR has not checked it</span></li>` : ''}
                    </ul>
                    ${isSample(employer) ? sampleBand() : ''}
                    <p class="report-line">${reportButton({ companySlug: employer.company_slug, companyName: employer.company_name })}</p>
                </div>
            </div>

            ${safetyStrip()}

            <div class="section-head">
                <h2>Working here</h2>
                <span class="small muted">${icon('briefcase', { class: 'mk-ico-sm' })} ${postings.length} ${postings.length === 1 ? 'vacancy' : 'vacancies'}</span>
            </div>
            ${postings.length
                ? postingGrid(postings)
                : emptyBox('Nothing open right now',
                    'This company is approved and has no vacancy on the board at the moment. Companies add one from their own dashboard, so it may return.',
                    '<a class="btn btn-primary" href="/">See who else is hiring</a>', 'briefcase')}
        </div>`;
}

/* The word an example deserves, written once here rather than left to each page: a reader who finds
   out alone stops trusting the label as well as the company. */
function sampleBand() {
    return `
        <p class="notice notice-trust">
            ${icon('info', { class: 'mk-ico-sm' })}
            <strong>An example company.</strong> KuikAR wrote this page to show what a company's own page looks
            like. Nobody works here and the vacancies under it are not open, so do not apply to them.
        </p>`;
}
