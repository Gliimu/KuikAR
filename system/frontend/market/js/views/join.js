// join.js
// Opening a KuikAR account: the one login a person uses on this board, and later on every
// KuikAR product. No shop, no application, nobody approving it — the whole point of this page is
// that a buyer can be typing a username and looking at their saved list thirty seconds later.
// It is also the door in front of shop chat, so it asks for nothing but a name: no email, no phone.

import { joinAccount } from '../account.js?v=150';
import { go, returnTo } from '../nav.js?v=150';
import { icon } from '../icons.js?v=150';

export async function renderJoin(page, { query }) {
    const next = returnTo(query);

    page.innerHTML = `
        <div class="wrap">
            <div class="card card-narrow">
                <h1>Open a KuikAR account</h1>
                <p class="small muted">Free, and it opens the moment you press the button — nothing is checked and
                    nobody approves it. It is what lets you message a shop here and keep a saved list on any phone
                    you sign in to. A username and a password are all it asks for.</p>

                <form id="join-form" class="form-grid" autocomplete="on">
                    <label class="field">Pick a username
                        <input class="input" name="username" required minlength="3" maxlength="30"
                            autocomplete="username" placeholder="lowercase, no spaces">
                        <span class="hint">This is how you are known on KuikAR. One name, one person, across every
                            product.</span>
                    </label>
                    <label class="field">Password
                        <input class="input" name="password" required type="password" minlength="8"
                            autocomplete="new-password" placeholder="At least 8 characters">
                    </label>
                    <label class="field">Name to show (optional)
                        <input class="input" name="display_name" maxlength="60" autocomplete="name"
                            placeholder="Tunde or Tunde's Tools — whatever you prefer">
                    </label>

                    <div class="honeypot" aria-hidden="true">
                        <label>Leave this empty<input type="text" name="company_website" tabindex="-1" autocomplete="off"></label>
                    </div>

                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('user-plus', { class: 'mk-ico-sm' })}Open my account</button>
                        <a class="btn btn-ghost" href="/sign-in${next === 'https://account.kuikar.com' ? '' : `?next=${encodeURIComponent(next)}`}">I already have one</a>
                    </div>
                    <p class="small muted" id="join-error"></p>
                </form>

                <p class="notice notice-trust notice-final">
                    ${icon('shield-check', { class: 'mk-ico-sm' })}No email address and no phone number are kept here —
                    a shop sees the name on your account and answers you inside KuikAR Market. An account pays for
                    nothing and reserves nothing; KuikAR takes no money on the board today. Selling needs a shop, and
                    that is <a href="/start-selling">opened here</a>.
                </p>
            </div>
        </div>`;

    const form = document.getElementById('join-form');
    const errorLine = document.getElementById('join-error');

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        errorLine.textContent = 'Opening...';

        try {
            await joinAccount({
                username: fields.get('username'),
                password: fields.get('password'),
                display_name: fields.get('display_name'),
                honeypot: fields.get('company_website')
            });
            window.location.assign(next);
        } catch (error) {
            button.disabled = false;
            errorLine.textContent = error.message || 'That account could not be opened.';
        }
    });
}
