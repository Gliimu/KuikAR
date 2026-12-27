// plan.js
// The shop's own plan page: what it is on today, what Regular and Pro add, and the months
// a shop can buy. The prices and the caps are read live from the backend, never written here.
// Paystack hands the shop back to this same address with a reference, and the
// backend asks Paystack what happened before the plan moves.

import { getPlan, startPlanCheckout, confirmPlanPayment } from '../plan.js?v=162';
import { esc, naira } from '../format.js?v=162';
import { icon } from '../icons.js?v=162';
import { tabs } from './tabs.js?v=162';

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
                            <p class="row-title">${row.months} month${row.months === 1 ? '' : 's'} of ${esc(planName(row.tier))}</p>
                            <p class="row-sub">${esc(dateLabel(row.paid_at))} &middot;
                                ${row.source === 'admin' ? 'Granted by KuikAR' : 'Paid through Paystack'} &middot;
                                ${esc(row.reference)}</p>
                        </div>
                        <div>${naira(row.amount)}</div>
                    </div>`).join('')}
            </div>
        </div>`;
}

// The word for a tier, from the plan facts this page already has. A receipt older than the three-tier split
// is Regular, because ₦900 never bought anything else.
function planName(word) {
    return word === 'pro' ? 'Pro' : 'Regular';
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

    const tiers = plan.tiers || [];
    const byWord = Object.fromEntries(tiers.map(tier => [tier.word, tier]));
    const paid = tiers.filter(tier => tier.word !== 'free');
    const current = byWord[plan.plan] || byWord.free;
    const videoOn = !!plan.video?.enabled;

    // One card per plan, in the order a shop moves through them. What each buys is written from the
    // backend's own table, so this page cannot promise a number the trigger refuses.
    const clipLine = tier => {
        if (!tier.videos) return videoOn ? 'No video on a listing' : 'Video on a listing — coming soon';
        return `${tier.videos} video${tier.videos === 1 ? '' : 's'} a listing, up to ${plan.video.max_seconds} seconds`;
    };

    // A Free shop posts for its first week, then once more only if it posted nothing inside it. This is the
    // rule migration 055 refuses with, written here so a shop reads the date before a save tells it. Said
    // only about the shop's own column, and only when the marks exist: no deadline is shown for a week the
    // database has not started counting.
    function windowLine(tier) {
        if (tier.word !== 'free' || plan.plan !== 'free' || !plan.free_closes_at) return '';
        if (plan.free_days_left) {
            return `<li>${icon('clock', { class: 'mk-ico-sm' })}Free posting until ${esc(dateLabel(plan.free_closes_at))} — ${plan.free_days_left} day${plan.free_days_left === 1 ? '' : 's'} left</li>`;
        }
        return `<li>${icon('clock', { class: 'mk-ico-sm' })}${plan.free_posted
            ? 'Your posting week ended. What is up stays up; posting more needs a plan.'
            : 'Your posting week ended. One post is still yours — after that a plan posts without a limit.'}</li>`;
    }

    function tierCard(tier) {
        const held = tier.word === plan.plan;
        return `
            <section class="card plan-card${held ? ' plan-card-held' : ''}${tier.word === 'pro' ? ' plan-pro-card' : ''}">
                <p class="help-kicker">${held ? 'Your shop today' : `${tier.word === 'free' ? 'Included' : 'Upgrade'}`}</p>
                <h2>${esc(tier.name)}${held ? ' <span class="pill pill-verified">Active</span>' : ''}</h2>
                <h2 class="plan-price">${tier.monthly
                    ? `${naira(tier.monthly)}<span class="small muted"> / month</span>`
                    : 'Free'}</h2>
                <ul class="point-list plan-list">
                    <li>${icon('image', { class: 'mk-ico-sm' })}${tier.photos} photos a listing</li>
                    <li>${icon('camera', { class: 'mk-ico-sm' })}${esc(clipLine(tier))}</li>
                    ${windowLine(tier)}
                    <li>${icon('check', { class: 'mk-ico-sm' })}Chat, orders and the board stay free on every plan</li>
                </ul>
            </section>`;
    }

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Your plan</h1>
                <p class="muted">Selling is free. Regular and Pro only add room on each listing${videoOn ? ', including video' : ''}.</p>
            </div>

            ${tabs('plan')}

            ${plan.plan === 'free' && plan.free_closes_at && !plan.free_days_left ? `
                <div class="notice notice-warn">${icon('triangle-alert', { class: 'mk-ico-sm' })}
                    ${plan.free_posted
                        ? "This shop's seven free posting days are over and it has posted in them. Everything already on the board stays there; posting again needs a plan."
                        : "This shop's seven free posting days are over. It has posted nothing, so one post is still its own."}
                </div>` : ''}

            ${outcome ? `<div class="notice ${outcome.ok ? 'notice-trust' : 'notice-warn'}">${icon(outcome.ok ? 'check' : 'triangle-alert', { class: 'mk-ico-sm' })}${esc(outcome.text)}</div>` : ''}

            <div class="plan-grid">
                ${tiers.map(tierCard).join('')}
            </div>

            <div class="card card-gap">
                <h2>${plan.plan === 'free' ? 'Buy a plan' : `Change or extend: you are on ${esc(current.name)}`}</h2>
                ${plan.plan === 'free'
                    ? `<p class="muted">Nothing is due until you choose, and nothing is taken automatically. Listings
                        you already posted stay up whichever plan you leave.</p>`
                    : `<p class="muted">Paid until <strong>${esc(dateLabel(plan.expires_at))}</strong>. Months bought now
                        add to the end of that date rather than starting again today.</p>`}
                <form id="plan-form" class="plan-buy">
                    <div class="form-two">
                        <label class="field">Which plan
                            <select class="input" id="plan-tier">
                                ${paid.map(tier => `<option value="${esc(tier.word)}">${esc(tier.name)} — ${naira(tier.monthly)} a month</option>`).join('')}
                            </select>
                        </label>
                        <label class="field">For how long
                            <select class="input" id="plan-months">
                                ${(plan.months || [1]).map(m => `<option value="${m}">${m} month${m === 1 ? '' : 's'}</option>`).join('')}
                            </select>
                        </label>
                    </div>
                    <button class="btn btn-primary" type="submit">
                        ${icon('banknote', { class: 'mk-ico-sm' })}<span id="plan-verb">${plan.plan === 'free' ? 'Pay' : 'Add'}</span>
                        <span id="plan-total">${naira(paid[0] ? paid[0].monthly : 0)}</span> with Paystack
                    </button>
                    <p class="small muted" id="plan-state">Prepaid, no auto-renew, no refund once active. Card,
                        transfer or USSD via Paystack.</p>
                </form>
            </div>

            <div class="card card-gap">
                <h2>What stays free</h2>
                <p class="muted">Opening a shop, posting, buyer chat, orders and the board are free. No rent, no
                    commission. A plan only changes what one listing can carry.</p>
            </div>

            ${receipts(plan.payments || [])}
        </div>`;

    const form = document.getElementById('plan-form');
    const tierSelect = document.getElementById('plan-tier');
    const select = document.getElementById('plan-months');
    const total = document.getElementById('plan-total');
    const state = document.getElementById('plan-state');

    const costOf = () => (byWord[tierSelect.value] || paid[0] || { monthly: 0 }).monthly * Number(select.value);

    function reprice() {
        total.textContent = naira(costOf());
    }

    select.addEventListener('change', reprice);
    tierSelect.addEventListener('change', reprice);
    reprice();

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Opening Paystack…';
        try {
            const { authorization_url } = await startPlanCheckout(Number(select.value), tierSelect.value);
            window.location.assign(authorization_url);
        } catch (error) {
            button.disabled = false;
            state.textContent = error.message || 'The checkout could not start. Try again.';
        }
    });
}
