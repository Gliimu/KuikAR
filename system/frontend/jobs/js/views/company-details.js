// company-details.js
// The company's own card: what candidates see at the top of its page.

import { saveCompanyDetails } from '../api.js?v=161';
import { uploadCompanyLogo } from '../upload.js?v=161';
import { go } from '/market/js/nav.js?v=161';
import { esc, NIGERIAN_STATES } from '../format.js?v=161';
import { icon } from '/market/js/icons.js?v=161';
import { dashTabs } from './parts.js?v=161';
import { hubBrandNote } from '/market/js/views/parts.js?v=161';

export async function renderCompanyDetails(page, { employer }) {
    /* A company opened from account.kuikar.com belongs to a business, and its logo is copied there from the one
       brand the owner sets across every KuikAR tool — so the chooser lives on the account page instead of
       offering a second upload that only repaints this board. */
    const hubBrand = !!employer.business_id;
    const logoCard = hubBrand ? `
                <div class="card">
                    <h3>${icon('camera', { class: 'mk-ico-sm' })}Company logo</h3>
                    <div class="logo-preview">
                        ${employer.logo_url
                            ? `<img src="${esc(employer.logo_url)}" alt="">`
                            : '<span class="muted small">No logo set.</span>'}
                    </div>
                    ${hubBrandNote('logo')}
                </div>` : `
                <div class="card">
                    <h3>${icon('camera', { class: 'mk-ico-sm' })}Company logo</h3>
                    <p class="small muted">Square pictures look best. It appears beside your company name.</p>
                    <div id="logo-preview" class="logo-preview">
                        ${employer.logo_url
                            ? `<img src="${esc(employer.logo_url)}" alt="" width="80" height="80">`
                            : '<span class="muted small">No logo yet.</span>'}
                    </div>
                    <input class="input" type="file" id="logo-file" accept="image/*">
                    <p class="small muted" id="logo-state"></p>
                </div>`;

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Company details</h1>
                <p class="muted">This is the page candidates land on when they click your name on a vacancy.</p>
            </div>
            ${dashTabs('profile')}

            <div class="split">
                <form class="card form-grid" id="company-form">
                    <label class="field">Company name
                        <input class="input" name="company_name" required maxlength="80" value="${esc(employer.company_name)}">
                    </label>
                    <label class="field">Tell candidates about the company
                        <textarea class="input box" name="about" maxlength="1000">${esc(employer.about || '')}</textarea>
                    </label>
                    <div class="form-two">
                        <label class="field">State
                            <select class="input" name="state">
                                <option value="">Not stated</option>
                                ${NIGERIAN_STATES.map(state => `<option value="${esc(state)}"${state === employer.state ? ' selected' : ''}>${esc(state)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="field">Town or city
                            <input class="input" name="city" maxlength="60" value="${esc(employer.city || '')}">
                        </label>
                    </div>
                    <div class="form-two">
                        <label class="field">Your phone (for KuikAR to reach you)
                            <input class="input" name="phone" maxlength="24" inputmode="tel" value="${esc(employer.phone || '')}">
                        </label>
                        <label class="field">Email
                            <input class="input" name="email" type="email" maxlength="120" value="${esc(employer.email || '')}">
                        </label>
                    </div>
                    <div class="form-two">
                        <label class="field">What the company does
                            <input class="input" name="industry" maxlength="60" value="${esc(employer.industry || '')}">
                        </label>
                        <label class="field">Website
                            <input class="input" name="website" maxlength="200" inputmode="url" placeholder="https://..."
                                value="${esc(employer.website || '')}">
                        </label>
                    </div>
                    <div class="notice notice-trust notice-final">
                        ${icon('shield-check', { class: 'mk-ico-sm' })}Candidates reach you through the application form on
                        your vacancies, so your phone and email are not printed on your company page. A website you
                        write here is shown, but labelled as yours and unclaimed by KuikAR.
                    </div>
                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('check', { class: 'mk-ico-sm' })}Save changes</button>
                        <span class="small muted" id="company-state"></span>
                    </div>
                </form>

                ${logoCard}
            </div>
        </div>`;

    const form = document.getElementById('company-form');
    const state = document.getElementById('company-state');

    // Written key by key rather than passed through from the form: the approval, the handle, the
    // username and the Example mark belong to KuikAR, and a field a company should not be able to
    // touch must never reach the request at all.
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Saving...';
        const fields = new FormData(form);
        const site = String(fields.get('website') || '').trim();
        if (site && !/^https?:\/\//i.test(site)) {
            button.disabled = false;
            state.textContent = 'A website needs to start with http:// or https://';
            return;
        }
        try {
            await saveCompanyDetails(employer.id, {
                company_name: String(fields.get('company_name') || '').trim(),
                about: String(fields.get('about') || '').trim(),
                state: fields.get('state') || null,
                city: String(fields.get('city') || '').trim() || null,
                phone: String(fields.get('phone') || '').trim(),
                email: String(fields.get('email') || '').trim() || null,
                industry: String(fields.get('industry') || '').trim() || null,
                website: site || null
            });
            state.textContent = 'Saved.';
            go('/dashboard/profile');
        } catch (error) {
            button.disabled = false;
            state.textContent = error.message || 'That did not save.';
        }
    });

    if (hubBrand) return;

    const fileInput = document.getElementById('logo-file');
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        const note = document.getElementById('logo-state');
        note.textContent = 'Uploading...';
        try {
            const url = await uploadCompanyLogo(employer.id, file);
            await saveCompanyDetails(employer.id, { logo_url: url });
            go('/dashboard/profile');
        } catch (error) {
            note.textContent = error.message || 'That picture did not upload.';
        }
    });
}
