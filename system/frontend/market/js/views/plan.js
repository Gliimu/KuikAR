// plan.js
// The shop's own plan page: what it is on today, what Regular and Pro add, and the months
// a shop can buy. The prices and the caps are read live from the backend, never written here.
// Paystack hands the shop back to this same address with a reference, and the
// backend asks Paystack what happened before the plan moves.

import { getPlan, startPlanCheckout, confirmPlanPayment } from '../plan.js?v=168';
import { esc, naira } from '../format.js?v=168';
import { icon } from '../icons.js?v=168';
import { tabs } from './tabs.js?v=168';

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
const PLAN_WORDS = { regular: 'Regular', pro: 'Pro', promax: 'Promax' };

function planName(word) {
    return PLAN_WORDS[word] || 'Regular';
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
    const boughtName = (byWord[plan.plan_bought] || byWord.free).name;
    const videoOn = !!plan.video?.enabled;

    // One card per plan, in the order a shop moves through them. What each buys is written from the
    // backend's own table, so this page cannot promise a number the trigger refuses.
    const clipLine = tier => {
        if (!tier.videos) return videoOn ? 'No video on a listing' : 'Video on a listing — coming soon';
        return `${tier.videos} video${tier.videos === 1 ? '' : 's'} a listing, up to ${plan.video.max_seconds} seconds`;
    };

    // One badge per card, and only where it is true: the plan this shop is living on now reads Current, the
    // plan it bought and let run out reads Expired. A card with neither is simply what the next plan costs.
    function badgeFor(tier) {
        if (tier.word === plan.plan) return '<span class="pill pill-verified">Current</span>';
        if (!plan.active && plan.plan_bought === tier.word) return '<span class="pill pill-warn">Expired</span>';
        return '';
    }

    /* The plans a shop can buy, and the one worth the accent. A shop already paying is shown only what it could
       move to — the Free card is a description of a state it has left, and a person renewing should not have to
       hunt past it to find the button. A shop that has never paid, or whose months have run out, still sees Free:
       it is living there, and the card says what it is worth before it decides. */
    const buying = tiers.filter(tier => plan.active ? tier.word !== 'free' : true);
    const accent = plan.active ? plan.plan : 'regular';

    // What the top plan adds around a listing rather than on it, drawn from the same table the checkout
    // prices from, so a card cannot promise a right the backend does not hand out.
    function perkLines(tier) {
        const rows = [];
        if (tier.clean) rows.push(['store', 'Your shop opens without the KuikAR bar: buyers see your goods, not our links']);
        if (tier.install) rows.push(['smartphone', 'Buyers can add your shop to their Home Screen under your own name and picture']);
        if (tier.marketed) rows.push(['megaphone', 'Your listings go in front of buyers on the board and on partner pages — no campaign, no ad budget']);
        return rows.map(([glyph, words]) => `<li>${icon(glyph, { class: 'mk-ico-sm' })}${words}</li>`).join('');
    }

    // The posting week 055 gives a free shop, said once about this shop rather than three times about every
    // plan. A shop whose paid months have ended is a free shop again, so it is said for those too.
    function postingLine() {
        if (plan.plan !== 'free' || !plan.free_closes_at) return '';
        if (plan.free_days_left) {
            return `A free shop posts for its first 7 days. This one has <strong>${plan.free_days_left} day${plan.free_days_left === 1 ? '' : 's'}</strong> left — until ${esc(dateLabel(plan.free_closes_at))}, then one post if none was used.`;
        }
        return plan.free_posted
            ? 'The 7 free posting days are over and this shop posted in them, so a new listing needs a plan. What is already on the board stays there.'
            : 'The 7 free posting days are over and this shop posted nothing in them, so <strong>one listing</strong> is still its own to put up.';
    }

    function tierCard(tier) {
        const held = tier.word === plan.plan;
        return `
            <section class="card plan-card${held ? ' plan-card-held' : ''}${tier.word === accent ? ' plan-card-next' : ''}">
                <h2>${esc(tier.name)}${badgeFor(tier)}</h2>
                <h2 class="plan-price">${tier.monthly
                    ? `${naira(tier.monthly)}<span class="small muted"> / month</span>`
                    : 'Free'}</h2>
                <ul class="point-list plan-list">
                    <li>${icon('image', { class: 'mk-ico-sm' })}${tier.photos} photos a listing</li>
                    <li>${icon('camera', { class: 'mk-ico-sm' })}${esc(clipLine(tier))}</li>
                    ${tier.word === 'free' && plan.free_closes_at
                        ? `<li>${icon('clock', { class: 'mk-ico-sm' })}Posting for the first 7 days, then one more listing</li>` : ''}
                    ${perkLines(tier)}
                </ul>
            </section>`;
    }

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Your plan</h1>
                <p class="muted">Selling is free: chat, orders and the board cost nothing on any plan. Regular and
                    Pro add room on each listing; Promax adds a shop of its own and markets it for you.</p>
                ${postingLine() ? `<p class="muted">${postingLine()}</p>` : ''}
            </div>

            ${tabs('plan')}

            ${outcome ? `<div class="notice ${outcome.ok ? 'notice-trust' : 'notice-warn'}">${icon(outcome.ok ? 'check' : 'triangle-alert', { class: 'mk-ico-sm' })}${esc(outcome.text)}</div>` : ''}

            <div class="plan-grid">
                ${buying.map(tierCard).join('')}
            </div>

            <div class="card card-gap">
                <h2>Buy a plan</h2>
                ${plan.active
                    ? `<p class="muted">On <strong>${esc(current.name)}</strong> until <strong>${esc(dateLabel(plan.expires_at))}</strong>.
                        Months bought now add to the end of that date rather than starting again today.</p>`
                    : plan.plan_bought !== 'free'
                        ? `<p class="muted">Your <strong>${esc(boughtName)}</strong> ran out on <strong>${esc(dateLabel(plan.expires_at))}</strong>, so
                            the shop posts as Free again — buying it back starts from today, and everything already posted stays on the board.</p>`
                        : `<p class="muted">Nothing is due until you choose, and nothing is taken automatically. Listings
                            you already posted stay up whichever plan you choose.</p>`}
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
