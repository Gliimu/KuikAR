// sign-in.js
// Two kinds of visitor arrive here and they are not the same person. A buyer wants the list they
// kept yesterday, on the phone in their hand. A shop wants its dashboard. The board used to offer
// only the shop door, which left a buyer looking for a sign-up that did not exist and a shop
// wondering why the first field asked for a name they had not applied with.

import { signInAccount } from '../account.js?v=139';
import { signIn } from '../session.js?v=139';
import { go, returnTo } from '../nav.js?v=139';
import { esc } from '../format.js?v=139';
import { icon } from '../icons.js?v=139';

export async function renderSignIn(page, { query }) {
    const next = returnTo(query, '');
    const buyerBack = returnTo(query);

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Sign in</h1>
                <p class="muted">Two doors, because there are two things you might be. Neither one costs anything,
                    neither asks for your email address or phone number, and a buyer's account opens without waiting
                    for anyone.</p>
            </div>

            <div class="split split-even">
                <form class="card form-grid" id="account-form" autocomplete="on">
                    <h2>${icon('user', { class: 'mk-ico-sm' })}I am buying</h2>
                    <p class="small muted">A KuikAR account: your username and your password. It carries your saved
                        list to any device you sign in on, and it is what lets you message a shop.</p>
                    <label class="field">Username
                        <input class="input" name="username" required autocomplete="username" placeholder="tunde">
                    </label>
                    <label class="field">Password
                        <input class="input" name="password" type="password" required autocomplete="current-password">
                    </label>
                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">Sign in</button>
                        <a class="btn btn-ghost" href="/join${next ? `?next=${encodeURIComponent(next)}` : ''}">${icon('user-plus', { class: 'mk-ico-sm' })}Open an account</a>
                    </div>
                    <p class="small muted">Forgotten the password? <a href="https://kuikar.com/account#recover">The KuIKAR account page finds the way back in</a> — with the answers you set there, or a code to your verified email.</p>
                    <p class="small muted" id="account-error"></p>
                </form>

                <form class="card form-grid" id="signin-form" autocomplete="on">
                    <h2>${icon('store', { class: 'mk-ico-sm' })}I am selling</h2>
                    <p class="small muted">The shop name and the login that opened it: either the shop's own
                        username and password, or the KuIKAR account the shop belongs to.</p>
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
                        <button class="btn btn-primary" type="submit">Open my shop</button>
                        <a class="btn btn-ghost" href="/start-selling">${icon('plus', { class: 'mk-ico-sm' })}Open a shop</a>
                    </div>
                    <p class="small muted" id="signin-error"></p>
                </form>
            </div>

            <p class="notice notice-trust notice-final">
                ${icon('shield-check', { class: 'mk-ico-sm' })}One login at a time in a browser: the shop and the
                buyer account are separate, so signing in as one puts the other away. KuikAR never asks a shop for
                bank details or a payment to stay open — space on the board is free while it is growing.
            </p>
        </div>`;

    const buyer = document.getElementById('account-form');
    const buyerError = document.getElementById('account-error');
    const shop = document.getElementById('signin-form');
    const shopError = document.getElementById('signin-error');

    buyer.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(buyer);
        const button = buyer.querySelector('button[type="submit"]');
        button.disabled = true;
        buyerError.textContent = 'Checking...';
        try {
            await signInAccount(fields.get('username'), fields.get('password'));
            if (buyerBack.startsWith('/')) go(buyerBack); else window.location.assign(buyerBack);
        } catch (error) {
            button.disabled = false;
            buyerError.innerHTML = `${esc(error.message || 'That sign-in was refused.')} `
                + 'New here? <a href="/join">An account takes a minute</a>.';
        }
    });

    shop.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(shop);
        const button = shop.querySelector('button[type="submit"]');
        button.disabled = true;
        shopError.textContent = 'Checking...';
        try {
            await signIn(fields.get('shop'), fields.get('username'), fields.get('password'));
            go(next || '/dashboard');
        } catch (error) {
            button.disabled = false;
            shopError.innerHTML = `${esc(error.message || 'That sign-in was refused.')} `
                + 'If you have not opened a shop yet, <a href="/start-selling">that starts here</a>.';
        }
    });
}
