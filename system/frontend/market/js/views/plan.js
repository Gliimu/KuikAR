// plan.js
// The shop's own plan page: what it is on today, what Pro adds, and the months
// a shop can buy. The price is read live from the backend, never written here.
// Paystack hands the shop back to this same address with a reference, and the
// backend asks Paystack what happened before the plan moves.

import { getPlan, startPlanCheckout, confirmPlanPayment } from '../plan.js?v=141';
import { esc, naira } from '../format.js?v=141';
import { icon } from '../icons.js?v=141';
import { tabs } from './tabs.js?v=141';

function dateLabel(iso) {
    if (!iso) return '';
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function receipts(payments) {
    if (!payments.length) return '';
    return `
        <div class="card card-gap">
            <h2>Receipts</h2>
            <div class="rows">
                ${payments.map(row => `
                    <div class="row">
                        <div class="row-main">
                            <p class="row-title">${row.months} month${row.months === 1 ? '' : 's'} of Pro</p>
                            <p class="row-sub">${esc(dateLabel(row.paid_at))} &middot;
                                ${row.source === 'admin' ? 'Granted by KuikAR' : 'Paid by card'} &middot;
                                ${esc(row.reference)}</p>
                        </div>
                        <div>${naira(row.amount)}</div>
                    </div>`).join('')}
            </div>
        </div>`;
}

export async function renderPlan(page, { vendor }) {
    // Paystack appends `reference` (and `trxref` for older checkouts). The read
    // happens before the page is drawn so the answer is on screen, not implied.
    const query = new URLSearchParams(window.location.search);
    const reference = (query.get('reference') || query.get('trxref') || '').trim();

    let outcome = null;
    if (reference) {
        try {
            outcome = { ok: true, text: (await confirmPlanPayment(reference)).message };
        } catch (error) {
            outcome = { ok: false, text: error.message || 'That payment could not be confirmed.' };
        }
        // A reload must not re-ask; the receipt is recorded either way.
        window.history.replaceState({}, '', window.location.pathname);
    }

    let plan;
    try {
        plan = await getPlan();
    } catch (error) {
        page.innerHTML = `<div class="wrap"><div class="notice notice-warn">${icon('triangle-alert', { class: 'mk-ico-sm' })}${esc(error.message || 'Your plan could not be read.')}</div></div>`;
        return;
    }

    const isPro = plan.plan === 'pro';
    const price = plan.price;

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Your plan</h1>
                <p class="muted">Free to sell. Pro adds more room on each listing${plan.video?.enabled ? ', video included' : ''}.</p>
            </div>

            ${tabs('plan')}

            ${outcome ? `<div class="notice ${outcome.ok ? 'notice-trust' : 'notice-warn'}">${icon(outcome.ok ? 'check' : 'triangle-alert', { class: 'mk-ico-sm' })}${esc(outcome.text)}</div>` : ''}

            <div class="plan-grid">
                <section class="card plan-card">
                    <p class="help-kicker">Today</p>
                    <h2>${isPro ? 'Pro' : 'Free'}${isPro ? ' <span class="pill pill-verified">Active</span>' : ''}</h2>
                    ${isPro
                        ? `<p class="muted">Paid until <strong>${esc(dateLabel(plan.expires_at))}</strong>. Extra months add to the end.</p>`
                        : `<p class="muted">Up to <strong>${plan.limits.free_photos} photos</strong> a listing. Listings stay up if Pro ends.</p>`}
                    <ul class="point-list plan-list">
                        <li>${icon('check', { class: 'mk-ico-sm' })}Free shop</li>
                        <li>${icon('check', { class: 'mk-ico-sm' })}${plan.limits.free_photos} photos a listing${isPro ? ` (Pro: ${plan.limits.pro_photos})` : ''}</li>
                        <li>${icon('check', { class: 'mk-ico-sm' })}Shop chat, orders and the whole board — free</li>
                    </ul>
                </section>

                <section class="card plan-card plan-pro-card">
                    <p class="help-kicker">Pro</p>
                    <h2 class="plan-price">${naira(price)}<span class="small muted"> / month</span></h2>
                    <ul class="point-list plan-list">
                        <li>${icon('image', { class: 'mk-ico-sm' })}${plan.video?.enabled
                            ? `Up to ${plan.limits.pro_photos} items a listing — photos and a video together`
                            : `Up to ${plan.limits.pro_photos} photos a listing`}</li>
                        <li>${icon('camera', { class: 'mk-ico-sm' })}${plan.video?.enabled
                            ? `A video on each listing, up to ${plan.video.max_seconds} seconds`
                            : 'Video on a listing — coming soon'}</li>
                        <li>${icon('check', { class: 'mk-ico-sm' })}Shop chat, orders and the board stay free on every plan</li>
                        <li>${icon('check', { class: 'mk-ico-sm' })}Everything Free has</li>
                    </ul>

                    <form id="plan-form" class="plan-buy">
                        <label class="field">For how long
                            <select class="input" id="plan-months">
                                ${plan.months.map(m => `<option value="${m}">${m} month${m === 1 ? '' : 's'} — ${naira(price * m)}</option>`).join('')}
                            </select>
                        </label>
                        <button class="btn btn-primary" type="submit">
                            ${icon('banknote', { class: 'mk-ico-sm' })}${isPro ? 'Add' : 'Pay'} <span id="plan-total">${naira(price)}</span> with Paystack
                        </button>
                        <p class="small muted" id="plan-state">Prepaid, no auto-renew, no refund once active. Card,
                            transfer or USSD via Paystack.</p>
                    </form>
                </section>
            </div>

            <div class="card card-gap">
                <h2>What stays free</h2>
                <p class="muted">Opening a shop, posting, buyer chat, orders and the board are free. No rent, no
                    commission. Pro only changes what a listing can carry.</p>
            </div>

            ${receipts(plan.payments || [])}
        </div>`;

    const form = document.getElementById('plan-form');
    const select = document.getElementById('plan-months');
    const total = document.getElementById('plan-total');
    const state = document.getElementById('plan-state');

    select.addEventListener('change', () => {
        total.textContent = naira(price * Number(select.value));
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Opening Paystack…';
        try {
            const { authorization_url } = await startPlanCheckout(Number(select.value));
            window.location.assign(authorization_url);
        } catch (error) {
            button.disabled = false;
            state.textContent = error.message || 'The checkout could not start. Try again.';
        }
    });
}
