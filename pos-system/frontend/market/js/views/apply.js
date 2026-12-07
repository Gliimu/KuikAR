// apply.js
// Opening a shop. A person reads every application before the shop appears on the board,
// which is all the "Approved by KuikAR" pill on a shop page claims: that a human saw it.

import { applyAsVendor } from '../api.js?v=56';
import { go } from '../nav.js?v=56';
import { esc, NIGERIAN_STATES } from '../format.js?v=56';
import { icon } from '../icons.js?v=56';

export async function renderApply(page) {
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Rent space on the marketplace</h1>
                <p class="muted">Space is free while KuikAR is filling the board. You keep your own prices and your
                    own customers; a person reads every application before a shop goes live.</p>
            </div>

            <div class="split">
                <form class="card form-grid" id="apply-form" autocomplete="on">
                    <div class="form-two">
                        <label class="field">Shop name
                            <input class="input" name="shop_name" required maxlength="80" placeholder="Aso Rock Provisions">
                        </label>
                        <label class="field">Your full name
                            <input class="input" name="owner_name" required maxlength="80" placeholder="As it appears on your ID">
                        </label>
                    </div>

                    <div class="form-two">
                        <label class="field">Phone
                            <input class="input" name="phone" required maxlength="24" placeholder="08031234567">
                        </label>
                        <label class="field">Email (optional)
                            <input class="input" name="email" type="email" maxlength="120" placeholder="you@example.com">
                        </label>
                    </div>

                    <div class="form-two">
                        <label class="field">State
                            <select class="input" name="state" required>
                                <option value="">Choose a state</option>
                                ${NIGERIAN_STATES.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="field">Town or city
                            <input class="input" name="city" maxlength="60" placeholder="Where buyers collect">
                        </label>
                    </div>

                    <label class="field">What you mainly sell
                        <input class="input" name="category" maxlength="60" placeholder="Electronics, catering, tailoring...">
                    </label>

                    <label class="field">Tell buyers about the shop
                        <textarea class="input box" name="description" maxlength="1000" placeholder="Two lines about what you deal in and how long you have done it."></textarea>
                    </label>

                    <div class="form-two">
                        <label class="field">Login username
                            <input class="input" name="username" required minlength="3" maxlength="32" placeholder="lowercase, no spaces">
                        </label>
                        <label class="field">Password
                            <input class="input" name="password" required type="password" minlength="8" placeholder="At least 8 characters">
                        </label>
                    </div>

                    <div class="honeypot" aria-hidden="true">
                        <label>Leave this empty<input type="text" name="company_website" tabindex="-1" autocomplete="off"></label>
                    </div>

                    <label class="field field-check">
                        <input type="checkbox" name="agree" required>
                        <span class="small">I will sell only what I am allowed to sell, and I understand KuikAR reviews
                            each application before the shop opens.</span>
                    </label>

                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('store', { class: 'mk-ico-sm' })}Apply to open a shop</button>
                        <span class="small muted" id="apply-state"></span>
                    </div>
                </form>

                <div>
                    <div class="card">
                        <h3>${icon('check', { class: 'mk-ico-sm' })}What happens next</h3>
                        <ol class="muted steps">
                            <li>We check your name and phone against what you have written.</li>
                            <li>A person reads the application and opens the shop. Nothing is emailed to you, so you
                                sign back in with these details to see whether it has opened.</li>
                            <li>You post goods or services. They appear on the board at once.</li>
                            <li>Buyers send enquiries into your dashboard, and you reply however you like.</li>
                        </ol>
                        <p class="small muted">An account for buying is a separate thing and opens instantly —
                            that one is <a href="/join">here</a>, and it is what carries your own saved list between
                            phones.</p>
                    </div>
                    <div class="card">
                        <h3>${icon('banknote', { class: 'mk-ico-sm' })}What we do not do yet</h3>
                        <p class="small muted">Money never passes through the marketplace today: no checkout, no fees,
                            no delivery. Agree prices and collection with the buyer directly. When selling for vendors
                            and delivering is ready, we will tell you here.</p>
                    </div>
                </div>
            </div>
        </div>`;

    const form = document.getElementById('apply-form');
    const state = document.getElementById('apply-state');

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Sending...';

        try {
            const result = await applyAsVendor({
                shop_name: fields.get('shop_name'),
                owner_name: fields.get('owner_name'),
                phone: fields.get('phone'),
                email: fields.get('email'),
                state: fields.get('state'),
                city: fields.get('city'),
                category: fields.get('category'),
                description: fields.get('description'),
                username: fields.get('username'),
                password: fields.get('password'),
                company_website: fields.get('company_website')
            });

            page.innerHTML = `
                <div class="wrap">
                    <div class="card card-narrow">
                        <h2>Your application is with us</h2>
                        <p class="muted">We review applications during working hours. Sign in any time with these
                            details to see whether the shop has opened.</p>
                        <div class="notice notice-trust">
                            ${icon('shield-check', { class: 'mk-ico-sm' })}Shop name: <strong>${esc(result.shop_name)}</strong><br>
                            Username: <strong>${esc(result.username)}</strong>
                            ${result.shop_slug ? `<br>Your page, once it opens: <strong>shop.kuikar.com/shop/${esc(result.shop_slug)}</strong>` : ''}
                        </div>
                        <div class="form-actions">
                            <button class="btn btn-primary" type="button" id="go-sign-in">${icon('user', { class: 'mk-ico-sm' })}Sign in to check</button>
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
