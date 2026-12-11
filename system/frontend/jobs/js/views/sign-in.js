// sign-in.js
// Company sign-in. The same three boxes the business app and the marketplace ask for, so nobody has
// to learn a second habit for a third board. The second card takes the person's own KuikAR account,
// which opens any company they run without a second password — the company's staff login stays.

import { signIn } from '../session.js?v=100';
import { signInAccount, openCompany } from '../account.js?v=100';
import { go } from '/market/js/nav.js?v=100';
import { esc } from '../format.js?v=100';
import { icon } from '/market/js/icons.js?v=100';

export async function renderSignIn(page, { query }) {
    const next = query.get('next') || '/dashboard';

    page.innerHTML = `
        <div class="wrap">
            <div class="card card-narrow">
                <img class="signin-mark" src="/assets/platform-jobs-glyph.svg?v=100" width="44" height="44" alt="">
                <h2>Sign in to your company</h2>
                <p class="small muted">Use the company name you registered with, your username and the password you
                    chose. No company yet? The second button below registers one free, in one form.</p>
                <form id="signin-form" class="form-grid">
                    <label class="field">Company name
                        <input class="input" name="company" required autocomplete="organization" placeholder="Amina Foods Ltd">
                    </label>
                    <label class="field">Username
                        <input class="input" name="username" required autocomplete="username" placeholder="hr">
                    </label>
                    <label class="field">Password
                        <input class="input" name="password" type="password" required autocomplete="current-password">
                    </label>
                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('user', { class: 'mk-ico-sm' })}Open my company</button>
                        <a class="btn btn-ghost" href="/start-hiring">${icon('plus', { class: 'mk-ico-sm' })}Register a company</a>
                    </div>
                    <p class="small muted" id="signin-error"></p>
                </form>
                <p class="notice notice-trust notice-final">
                    ${icon('shield-check', { class: 'mk-ico-sm' })}This door is for a company's own staff login. If the
                    company belongs to your KuikAR account, the card below opens it without the company password.
                </p>
            </div>

            <div class="card card-narrow" style="margin-top: 18px;">
                <h2>Or use your KuikAR account</h2>
                <p class="small muted">The same username and password that opens the market and the terminal.
                    Any company you run is listed after signing in.</p>
                <form id="account-signin" class="form-grid">
                    <label class="field">Username
                        <input class="input" name="username" required autocomplete="username" autocapitalize="none"
                            spellcheck="false" placeholder="the name before @kuikar.com">
                    </label>
                    <label class="field">Password
                        <input class="input" name="password" type="password" required autocomplete="current-password">
                    </label>
                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('briefcase', { class: 'mk-ico-sm' })}Continue</button>
                    </div>
                    <p class="small muted" id="account-error"></p>
                </form>
                <div id="company-doors" class="form-grid"></div>
            </div>
        </div>`;

    const form = document.getElementById('signin-form');
    const errorLine = document.getElementById('signin-error');

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        errorLine.textContent = 'Checking...';

        try {
            await signIn(fields.get('company'), fields.get('username'), fields.get('password'));
            go(next);
        } catch (error) {
            button.disabled = false;
            errorLine.innerHTML = `${esc(error.message || 'That sign-in was refused.')} `
                + 'If you have not registered a company yet, <a href="/start-hiring">that starts here</a>.';
        }
    });

    const accountForm = document.getElementById('account-signin');
    const accountError = document.getElementById('account-error');
    const doors = document.getElementById('company-doors');

    accountForm.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(accountForm);
        const button = accountForm.querySelector('button[type="submit"]');
        button.disabled = true;
        accountError.textContent = 'Checking...';
        doors.innerHTML = '';

        try {
            const businesses = await signInAccount(fields.get('username'), fields.get('password'));
            const companies = businesses.filter(business => business.company);
            button.hidden = true;
            accountError.textContent = '';
            if (!companies.length) {
                doors.innerHTML = `<p class="small muted">No company on this account yet.
                    <a href="https://kuikar.com/account">Start one at kuikar.com/account</a>.</p>`;
                button.hidden = false;
                button.disabled = false;
                return;
            }
            companies.forEach(business => {
                const open = document.createElement('button');
                open.type = 'button';
                open.className = 'btn btn-primary';
                open.style.cssText = 'width: 100%; justify-content: flex-start;';
                open.textContent = `Open ${business.company.name}`;
                open.addEventListener('click', async () => {
                    open.disabled = true;
                    try {
                        await openCompany(business.id);
                    } catch (error) {
                        open.disabled = false;
                        accountError.textContent = error.message;
                    }
                });
                doors.appendChild(open);
            });
        } catch (error) {
            button.disabled = false;
            accountError.textContent = error.message
                || 'That sign-in was refused. Creating an account takes a minute at kuikar.com/account.';
        }
    });
}
