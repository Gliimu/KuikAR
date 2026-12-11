// account.js
// The buyer's own page: what their account holds, and the one thing on it that decides whether a
// forgotten password is a nuisance or the end of the list. Nothing here is a profile other people
// read — the board shows a shop, never a buyer.

import { updateAccount } from '../account.js?v=102';
import { esc } from '../format.js?v=102';
import { icon } from '../icons.js?v=102';
import { isAccountList, shortlistCount } from '../shortlist.js?v=102';

function day(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? '—'
        : date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

export async function renderAccount(page, { account }) {
    const kept = shortlistCount();
    const name = account.display_name || account.username;

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(name)}</h1>
                <p class="muted">${icon('user', { class: 'mk-ico-sm' })}@${esc(account.username)} · opened
                    ${esc(day(account.created_at))}${isAccountList() ? ` · ${kept} ${kept === 1 ? 'item' : 'items'} kept` : ''}</p>
            </div>

            <div class="split split-even">
                <div class="card">
                    <h3>${icon('bookmark', { class: 'mk-ico-sm' })}Your saved list</h3>
                    <p class="small muted">Kept on the account now, so it is waiting for you on any phone or computer
                        you sign in to. Keeping something reserves nothing and tells no shop — it is a list for you to
                        work from, and prices and stock move.</p>
                    <div class="form-actions">
                        <a class="btn btn-primary" href="/shortlist">${kept ? 'Open my shortlist' : 'Browse the board'}</a>
                        <a class="btn btn-ghost" href="/">Keep browsing</a>
                    </div>
                </div>

                <form class="card form-grid" id="details-form">
                    <h3>${icon('life-buoy', { class: 'mk-ico-sm' })}A way back in</h3>
                    <p class="small muted">${account.recovery_contact
                        ? `A recovery contact is saved: ${esc(account.recovery_contact)}.`
                        : 'Nothing is saved that could prove this account yours if the password went.'}
                        Whether the contact is verified, and the two private questions, are managed on the
                        <a href="https://kuikar.com/account#recover">KuIKAR account page</a> — the same sign-in as this board.</p>
                    <label class="field">Name to show
                        <input class="input" name="display_name" maxlength="60"
                            placeholder="Whatever you prefer above your own name"
                            value="${esc(account.display_name || '')}">
                    </label>
                    <div class="form-actions">
                        <button class="btn" type="submit">Save</button>
                        <a class="btn btn-ghost" href="/sign-out" data-reload>${icon('log-out', { class: 'mk-ico-sm' })}Sign out</a>
                    </div>
                    <p class="small muted" id="details-state"></p>
                </form>
            </div>

            <p class="notice notice-trust notice-final">
                ${icon('shield-check', { class: 'mk-ico-sm' })}KuikAR takes no payment on the board today, so an
                account never holds your card or bank details. Anyone asking you to pay to release an account, a shop
                or a job is not KuikAR.
            </p>
        </div>`;

    const form = document.getElementById('details-form');
    const state = document.getElementById('details-state');

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        state.textContent = 'Saving...';
        try {
            await updateAccount({ display_name: fields.get('display_name') });
            state.textContent = 'Saved.';
        } catch (error) {
            state.textContent = error.message || 'That could not be saved.';
        }
    });
}
