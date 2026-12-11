// register.js
// Registering a company. The company is on the board the moment it is written and is labelled a new
// company; a person does not read it first. What comes before the first vacancy is an identity check,
// and that check is the only thing the tick on a company page ever claims.

import { registerCompany } from '../api.js?v=101';
import { go } from '/market/js/nav.js?v=101';
import { esc, NIGERIAN_STATES } from '../format.js?v=101';
import { icon } from '/market/js/icons.js?v=101';

export async function renderRegister(page) {
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Post vacancies on the job board</h1>
                <p class="muted">Registering is free while KuikAR is filling the board, and posting costs nothing per
                    applicant. The company goes on the board as soon as you write it; one identity check comes
                    before the first vacancy, not before the company.</p>
            </div>

            <div class="split">
                <form class="card form-grid" id="register-form" autocomplete="on">
                    <div class="form-two">
                        <label class="field">Company name
                            <input class="input" name="company_name" required maxlength="80" placeholder="Amina Foods Ltd">
                        </label>
                        <label class="field">Your full name
                            <input class="input" name="contact_name" required maxlength="80" placeholder="As it appears on your ID">
                        </label>
                    </div>

                    <div class="form-two">
                        <label class="field">Phone
                            <input class="input" name="phone" required maxlength="24" inputmode="tel" placeholder="08031234567">
                        </label>
                        <label class="field">Email (optional)
                            <input class="input" name="email" type="email" maxlength="120" placeholder="hr@example.com">
                        </label>
                    </div>

                    <div class="form-two">
                        <label class="field">State
                            <select class="input" name="state" required>
                                <option value="">Choose a state</option>
                                ${NIGERIAN_STATES.map(state => `<option value="${esc(state)}">${esc(state)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="field">Town or city
                            <input class="input" name="city" maxlength="60" placeholder="Where the work is">
                        </label>
                    </div>

                    <div class="form-two">
                        <label class="field">What the company does
                            <input class="input" name="industry" maxlength="60" placeholder="Retail, construction, catering...">
                        </label>
                        <label class="field">Website (optional)
                            <input class="input" name="website" maxlength="200" inputmode="url" placeholder="https://...">
                        </label>
                    </div>

                    <label class="field">Tell candidates about the company
                        <textarea class="input box" name="about" maxlength="1000" placeholder="Two lines about what the company does, where it works and how long it has been doing it."></textarea>
                    </label>

                    <div class="form-two">
                        <label class="field">Login username
                            <input class="input" name="username" required minlength="3" maxlength="32" autocomplete="username" placeholder="lowercase, no spaces">
                        </label>
                        <label class="field">Password
                            <input class="input" name="password" required type="password" minlength="8" autocomplete="new-password" placeholder="At least 8 characters">
                        </label>
                    </div>

                    <!-- The real website field above makes this one easy to guess, so the honeypot carries a
                         different name; a bot filling it is refused without the company being told why. -->
                    <div class="honeypot" aria-hidden="true">
                        <label>Leave this empty<input type="text" name="company_website_extra" tabindex="-1" autocomplete="off"></label>
                    </div>

                    <label class="field field-check">
                        <input type="checkbox" name="agree" required>
                        <span class="small">I work for this company, I will not ask candidates for money, and I
                            understand KuikAR checks my identity before the company can post its first vacancy.</span>
                    </label>

                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('building-2', { class: 'mk-ico-sm' })}Put the company on the board</button>
                        <span class="small muted" id="register-state"></span>
                    </div>
                </form>

                <div>
                    <div class="card">
                        <h3>${icon('check', { class: 'mk-ico-sm' })}What happens next</h3>
                        <ol class="muted steps">
                            <li>The company opens at once and appears on the board labelled a new company.</li>
                            <li>The company opens, and you sign in with the company name, your username and this password.</li>
                            <li>Before your first vacancy, verify your identity from the dashboard: the name on your ID, an identity number and a selfie. The pictures are deleted after the check.</li>
                            <li>You post vacancies. Each one appears on the board as soon as it is saved.</li>
                            <li>Applications land in your dashboard, and you reply on the number or email each person left.</li>
                        </ol>
                    </div>
                    <div class="card">
                        <h3>${icon('shield-check', { class: 'mk-ico-sm' })}What KuikAR does not do</h3>
                        <p class="small muted">KuikAR is not the employer and never touches a salary. We do not interview,
                            referee, or guarantee anyone — including the company you are reading about. Charging a
                            candidate for an application, training or transport is not allowed on this board, and a
                            company that does it is taken down.</p>
                    </div>
                    <div class="card">
                        <h3>${icon('banknote', { class: 'mk-ico-sm' })}What it costs</h3>
                        <p class="small muted">Nothing today: no fee per vacancy, no fee per applicant, no subscription.
                            When the board starts charging, a company already posting is told here first.</p>
                    </div>
                </div>
            </div>
        </div>`;

    const form = document.getElementById('register-form');
    const state = document.getElementById('register-state');

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Sending...';

        try {
            const result = await registerCompany({
                company_name: fields.get('company_name'),
                contact_name: fields.get('contact_name'),
                phone: fields.get('phone'),
                email: fields.get('email'),
                website: fields.get('website'),
                state: fields.get('state'),
                city: fields.get('city'),
                industry: fields.get('industry'),
                about: fields.get('about'),
                username: fields.get('username'),
                password: fields.get('password'),
                company_website_extra: fields.get('company_website_extra')
            });

            page.innerHTML = `
                <div class="wrap">
                    <div class="card card-narrow">
                        <h2>Your company is on the board</h2>
                        <p class="muted">It is on the board already, labelled a new company. Sign in with these details and
                            one identity check stands between you and your first vacancy — nothing is emailed to you.</p>
                        <div class="notice notice-trust">
                            ${icon('shield-check', { class: 'mk-ico-sm' })}Company name: <strong>${esc(result.company_name)}</strong><br>
                            Username: <strong>${esc(result.username)}</strong>
                        </div>
                        <div class="form-actions">
                            <button class="btn btn-primary" type="button" id="go-sign-in">${icon('user', { class: 'mk-ico-sm' })}Sign in</button>
                            <a class="btn" href="/">Back to the board</a>
                        </div>
                    </div>
                </div>`;
            document.getElementById('go-sign-in').addEventListener('click', () => go('/sign-in'));
        } catch (error) {
            button.disabled = false;
            state.textContent = '';
            form.insertAdjacentHTML('afterbegin', `<div class="notice notice-warn">${esc(error.message || 'That application was not accepted.')}</div>`);
        }
    });
}
