// sign-in.js
// Shop sign-in. Same three boxes the business app asks for, so nobody has to
// learn a second habit.

import { signIn } from '../session.js?v=34';
import { go } from '../nav.js?v=34';
import { esc } from '../format.js?v=34';
import { icon } from '../icons.js?v=34';

export async function renderSignIn(page, { query }) {
    const next = query.get('next') || '/dashboard';

    page.innerHTML = `
        <div class="wrap">
            <div class="card card-narrow">
                <h2>Sign in, or open a shop</h2>
                <p class="small muted">Returning shops: use the shop name you applied with, your username and the
                    password you chose. Never applied? The second button below opens a shop free, in one form.</p>
                <form id="signin-form" class="form-grid">
                    <label class="field">Shop name
                        <input class="input" name="shop" required autocomplete="organization" placeholder="Aso Rock Provisions">
                    </label>
                    <label class="field">Username
                        <input class="input" name="username" required autocomplete="username" placeholder="tunde">
                    </label>
                    <label class="field">Password
                        <input class="input" name="password" type="password" required autocomplete="current-password">
                    </label>
                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('user', { class: 'mk-ico-sm' })}Open my shop</button>
                        <a class="btn btn-ghost" href="/start-selling">${icon('plus', { class: 'mk-ico-sm' })}Open a shop</a>
                    </div>
                    <p class="small muted" id="signin-error"></p>
                </form>
                <p class="notice notice-trust notice-final">
                    ${icon('shield-check', { class: 'mk-ico-sm' })}Kuikar never asks a shop for bank details or a
                    payment to stay open. Space on the board is free while the marketplace is growing.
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
            await signIn(fields.get('shop'), fields.get('username'), fields.get('password'));
            go(next);
        } catch (error) {
            button.disabled = false;
            errorLine.innerHTML = `${esc(error.message || 'That sign-in was refused.')} `
                + 'If you have not opened a shop yet, <a href="/start-selling">that starts here</a>.';
        }
    });
}
