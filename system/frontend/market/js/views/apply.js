// apply.js
// Opening a shop. The shop is written and live at once, labelled a new shop;
// nobody reads an application first. What a person checks is identity, and only
// when the first listing is about to be posted — that is what buys the
// "Identity verified" pill on a shop page, and the database will not take a
// listing before it.
//
// Three visitors arrive here. A signed-in KuIKAR account opens the shop with
// the login it already has — the form asks which business (if any) the shop
// belongs to and never for a second username or password. A shop that is
// already signed in is simply pointed back at its dashboard. Everyone else
// gets the original form and mints the shop's own login.

import { applyAsVendor } from '../api.js?v=142';
import { loadBusinesses, businessesOf, accountShopOf, openAccountShop, openBusinessShop } from '../account.js?v=142';
import { go } from '../nav.js?v=142';
import { esc, NIGERIAN_STATES } from '../format.js?v=142';
import { icon } from '../icons.js?v=142';

const STATUS_WORD = {
    pending: 'under review',
    approved: 'open',
    rejected: 'not approved',
    suspended: 'on hold'
};

// Both forms are written by the same board, so both right-hand columns say the
// same true things: the order flow exists, and money never passes through KuIKAR.
const sellingFacts = () => `
    <div class="card">
        <h3>${icon('banknote', { class: 'mk-ico-sm' })}How money and orders work</h3>
        <ul class="point-list small muted">
            <li>${icon('package', { class: 'mk-ico-sm' })}<span><strong>Orders are real.</strong> A buyer can place
                one from any fixed-price listing — pickup or delivery — and it lands in your Orders tab.</span></li>
            <li>${icon('banknote', { class: 'mk-ico-sm' })}<span><strong>KuIKAR never holds the money.</strong> The
                buyer pays you when they collect or receive the item, by transfer with the receipt attached, or
                through your own Paystack link.</span></li>
            <li>${icon('check', { class: 'mk-ico-sm' })}<span><strong>Completing an order records the sale</strong> —
                in your POS when the shop runs one, on the order page either way.</span></li>
            <li>${icon('store', { class: 'mk-ico-sm' })}<span><strong>No rent, no commission</strong> while the
                board is still filling.</span></li>
        </ul>
    </div>`;

export async function renderApply(page, { vendor, account }) {
    if (vendor) {
        page.innerHTML = alreadyOpen(vendor);
        return;
    }
    if (account) {
        await renderAccountApply(page, account);
        return;
    }
    renderGuestApply(page);
}

/* ---------- A shop is already signed in ---------- */

function alreadyOpen(vendor) {
    return `
        <div class="wrap">
            <div class="card card-narrow">
                <h2>You already run ${esc(vendor.shop_name)}</h2>
                <p class="muted">This browser is signed in as that shop, so anything you open here belongs to it.
                    Manage it from the dashboard.</p>
                <div class="form-actions">
                    <a class="btn btn-primary" href="/dashboard">${icon('layout-grid', { class: 'mk-ico-sm' })}Open my dashboard</a>
                    ${vendor.status === 'approved' && vendor.shop_slug ? `<a class="btn" href="/shop/${esc(vendor.shop_slug)}">${icon('external-link', { class: 'mk-ico-sm' })}View my shop page</a>` : ''}
                </div>
            </div>
        </div>`;
}

/* ---------- A KuIKAR account is signed in: no second credentials ---------- */

async function renderAccountApply(page, account) {
    await loadBusinesses().catch(() => null);
    const owned = businessesOf() || [];
    const available = owned.filter(business => !business.shop);
    const ownShop = accountShopOf();
    const who = account.display_name || account.username;

    if (ownShop && !available.length) {
        page.innerHTML = `
            <div class="wrap">
                <div class="card card-narrow">
                    <h2>${esc(who)} already has a shop</h2>
                    <p class="muted">${esc(ownShop.name)} is ${esc(STATUS_WORD[ownShop.status] || ownShop.status)} on the market.
                        One KuikAR account carries one shop of its own; more shops open under a business, which you start
                        from your account page.</p>
                    ${ownShop.note ? `<p class="small muted">${esc(ownShop.note)}</p>` : ''}
                    <div class="form-actions">
                        <a class="btn btn-primary" href="/dashboard">${icon('layout-grid', { class: 'mk-ico-sm' })}Open my dashboard</a>
                        ${ownShop.status === 'approved' ? `<a class="btn" href="/shop/${esc(ownShop.slug)}">${icon('external-link', { class: 'mk-ico-sm' })}View the shop page</a>` : ''}
                    </div>
                </div>
            </div>`;
        return;
    }

    const businessField = available.length ? `
        <label class="field">Which business is this shop for?
            <select class="input" name="business">
                <option value="">My KuIKAR account only — no business</option>
                ${available.map(business => `<option value="${esc(business.id)}"${available.length === 1 ? ' selected' : ''}>${esc(business.name)}</option>`).join('')}
            </select>
        </label>
        <p class="small muted">A business brings its terminal login with it; the shop itself is opened by your account either way.</p>` : '';

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Open a shop</h1>
                <p class="muted">Signed in as <strong>${esc(who)}</strong>. The shop belongs to this KuIKAR account,
                    so there is no second username or password to remember — one sign-in opens the market and the shop.</p>
            </div>

            <div class="split">
                <form class="card form-grid" id="apply-form" autocomplete="on">
                    <label class="field">Shop name
                        <input class="input" name="shop_name" required maxlength="80" placeholder="Aso Rock Provisions">
                    </label>

                    ${businessField}

                    <div class="form-two">
                        <label class="field">Phone buyers can call
                            <input class="input" name="phone" required maxlength="24" placeholder="08031234567">
                            <span class="hint">Printed on every listing and on your shop page. A buyer who does not
                                want an account uses it.</span>
                        </label>
                        <label class="field">State
                            <select class="input" name="state" required>
                                <option value="">Choose a state</option>
                                ${NIGERIAN_STATES.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
                            </select>
                        </label>
                    </div>

                    <div class="form-two">
                        <label class="field">Town or city
                            <input class="input" name="city" maxlength="60" placeholder="Where buyers collect">
                        </label>
                        <label class="field">What you mainly sell
                            <input class="input" name="category" maxlength="60" placeholder="Electronics, catering, tailoring...">
                        </label>
                    </div>

                    <label class="field">Tell buyers about the shop
                        <textarea class="input box" name="description" maxlength="1000" placeholder="Two lines about what you deal in and how long you have done it."></textarea>
                    </label>

                    <label class="field field-check">
                        <input type="checkbox" name="agree" required>
                        <span class="small">I will sell only what I am allowed to sell, and I understand KuIKAR checks
                            my identity before my first listing.</span>
                    </label>

                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('store', { class: 'mk-ico-sm' })}Open my shop</button>
                        <span class="small muted" id="apply-state"></span>
                    </div>
                </form>

                <div>
                    <div class="card">
                        <h3>${icon('check', { class: 'mk-ico-sm' })}What happens next</h3>
                        <ol class="muted steps">
                            <li>The shop opens at once and appears on the board labelled a new shop.</li>
                            <li>Before your first listing, verify your identity — the name on your ID, an identity
                                number and a selfie. It is one check, and the pictures are deleted after it.</li>
                            <li>You post goods or services. They appear on the board at once.</li>
                            <li>Buyers message the shop inside KuikAR Market, or call the number you publish. An
                                order for pickup or delivery lands in the dashboard, where you confirm, prepare and
                                complete it.</li>
                        </ol>
                        <p class="small muted">Already buying with this account? The shortlist stays where it is —
                            the same login carries both.</p>
                    </div>
                    ${sellingFacts()}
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

        const payload = {
            shop_name: fields.get('shop_name'),
            phone: fields.get('phone'),
            state: fields.get('state'),
            city: fields.get('city'),
            category: fields.get('category'),
            description: fields.get('description')
        };

        try {
            const businessId = String(fields.get('business') || '');
            const result = businessId
                ? await openBusinessShop(businessId, payload)
                : await openAccountShop(payload);
            // The backend answers a filled honeypot with a pretend success; a
            // signed-in form has no honeypot any more, and a save always comes
            // back with a slug, so anything else is not a shop.
            if (!result.shop || !result.shop.slug) {
                throw new Error('That shop did not save. Please try again.');
            }
            const shop = result.shop;
            page.innerHTML = `
                <div class="wrap">
                    <div class="card card-narrow">
                        <h2>Your shop is open</h2>
                        <p class="muted">It is on the board already, labelled a new shop. One identity check stands
                            between you and your first listing — your KuIKAR account opens the dashboard.</p>
                        <div class="notice notice-trust">
                            ${icon('shield-check', { class: 'mk-ico-sm' })}Shop name: <strong>${esc(shop.name || payload.shop_name)}</strong>
                            ${shop.slug ? `<br>Your page: <strong>shop.kuikar.com/shop/${esc(shop.slug)}</strong>` : ''}
                        </div>
                        <div class="form-actions">
                            <a class="btn btn-primary" href="/dashboard">${icon('layout-grid', { class: 'mk-ico-sm' })}Go to my dashboard</a>
                            <a class="btn" href="/">Back to the board</a>
                        </div>
                    </div>
                </div>`;
            await loadBusinesses(true).catch(() => null);
        } catch (error) {
            button.disabled = false;
            state.textContent = '';
            form.insertAdjacentHTML('afterbegin', `<div class="notice notice-warn">${esc(error.message || 'That application was not accepted.')}</div>`);
        }
    });
}

/* ---------- A stranger: the shop mints its own login ---------- */

function renderGuestApply(page) {
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Rent space on the market</h1>
                <p class="muted">Space is free while KuIKAR is filling the board. You keep your own prices and your
                    own customers. The shop opens as soon as you write it; an identity check comes before the first
                    listing, not before the shop.</p>
                <p class="small muted">Already have a KuIKAR account? <a href="/sign-in?next=/start-selling">Sign in
                    first</a> and the shop opens from it — no second username or password.</p>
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
                        <label class="field">Phone buyers can call
                            <input class="input" name="phone" required maxlength="24" placeholder="08031234567">
                            <span class="hint">Printed on every listing and on your shop page. A buyer who does not
                                want an account uses it.</span>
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
                        <span class="small">I will sell only what I am allowed to sell, and I understand KuIKAR checks
                            my identity before my first listing.</span>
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
                            <li>The shop opens at once and appears on the board labelled a new shop.</li>
                            <li>Before your first listing, verify your identity with the name on your ID, an identity
                                number and a selfie. Nothing is emailed to you — the dashboard carries the answer.</li>
                            <li>You post goods or services. They appear on the board at once.</li>
                            <li>Buyers message the shop inside KuikAR Market, or call the number you publish. An
                                order for pickup or delivery lands in the dashboard, where you confirm, prepare and
                                complete it.</li>
                        </ol>
                        <p class="small muted">An account for buying is a separate thing and opens instantly —
                            that one is <a href="/join">here</a>, and it is what carries your own saved list between
                            phones.</p>
                    </div>
                    ${sellingFacts()}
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

            // A honeypot hit is answered with a pretend success that carries no
            // slug; only a saved shop prints the card.
            if (!result.shop_slug) {
                throw new Error('That shop did not save. Please try again.');
            }

            page.innerHTML = `
                <div class="wrap">
                    <div class="card card-narrow">
                        <h2>Your shop is open</h2>
                        <p class="muted">It is on the board already, labelled a new shop. Sign in with these details
                            and verify your identity before the first listing.</p>
                        <div class="notice notice-trust">
                            ${icon('shield-check', { class: 'mk-ico-sm' })}Shop name: <strong>${esc(result.shop_name)}</strong><br>
                            Username: <strong>${esc(result.username)}</strong>
                            ${result.shop_slug ? `<br>Your page: <strong>shop.kuikar.com/shop/${esc(result.shop_slug)}</strong>` : ''}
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
