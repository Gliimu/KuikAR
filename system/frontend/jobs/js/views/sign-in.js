// sign-in.js
// Company sign-in. The same three boxes the business app and the marketplace ask for, so nobody has
// to learn a second habit for a third board.

import { signIn } from '../session.js?v=76';
import { go } from '/market/js/nav.js?v=76';
import { esc } from '../format.js?v=76';
import { icon } from '/market/js/icons.js?v=76';

export async function renderSignIn(page, { query }) {
    const next = query.get('next') || '/dashboard';

    page.innerHTML = `
        <div class="wrap">
            <div class="card card-narrow">
                <img class="signin-mark" src="/assets/platform-jobs-glyph.svg?v=76" width="44" height="44" alt="">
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
                    ${icon('shield-check', { class: 'mk-ico-sm' })}Signing in here opens the job board only. It is a
                    separate account from a KuikAR business on pos.kuikar.com and from a shop on shop.kuikar.com,
                    even where the same person runs all three.
                </p>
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
}
