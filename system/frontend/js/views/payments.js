// payments.js
import { state, setOrganization } from '../state.js?v=171';
import { getSidebar } from '../layouts/sidebar.js?v=171';
import { getTopbar } from '../layouts/topbar.js?v=171';
import { supabase } from '../config/supabaseClient.js?v=171';
import { showModal } from '../utils/modal.js?v=171';
import { initializePayment, verifyPayment, clearSubscriptionCache, collectPayments } from '../utils/subscription.js?v=171';
import { brandingOf } from '../utils/theme.js?v=171';
import { getFooter } from '../layouts/footer.js?v=171';
import { cached, invalidate } from '../utils/cache.js?v=171';

import { BACKEND_URL } from '../config/backend.js?v=171';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ADDON_DIAL_KEYS = {
    management: 'addon_management_monthly',
    forum: 'addon_forum_monthly',
    port: 'addon_port_monthly'
};

const ADDON_CATALOG = [
    {
        key: 'management',
        label: 'Management',
        summary: 'Run your team from one place — add staff, set roles and departments, and control who can open Inventory, sell at the POS or view Analytics. Worth turning on as soon as more than one person uses the system.'
    },
    {
        key: 'forum',
        label: 'Forum',
        summary: 'A private discussion board for your team. Post announcements, share shift notes and keep everyone on the same page without a separate chat group.'
    },
    {
        key: 'port',
        label: 'Port',
        summary: 'Put the till on a phone or tablet. Staff scan a code from the Port page, enter their password and carry the POS to the customer; managers see every connected device and control when each one stops working.'
    }
];

async function authHeader() {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {};
}

// One add-on, on or off. The switch lives on the backend so the feature list a
// business is billed for is written in the same place the bill is read, instead
// of being rebuilt in a browser from whatever page state it happens to hold.
// Migration 036 took the column away from the browser, so this is the only path.
async function setAddon(feature, add) {
    const response = await fetch(`${BACKEND_URL}/api/features`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ feature, add })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'That add-on could not be changed.');
    return body;
}

// The rates come from the platform settings, so this page cannot drift away from what the backend
// actually charges; the figures below are only used if the backend cannot be reached. They are a copy
// of billing.mjs's published price list — the fallback has to be the real prices, or a cold backend
// would show a business a bill we would never send.
const PRICING_FALLBACK = {
    rates: {
        price_base_business: 3000,
        members_included: 3,
        price_per_extra_member: 700,
        addon_management_monthly: 2500,
        addon_forum_monthly: 1000,
        addon_port_monthly: 1500,
        turnover_rate_pct: 1,
        turnover_cap_monthly: 25000,
        days_per_window: 30
    },
    trial_days: 3,
    features: {
        analytics: { label: 'Analytics', group: 'basic' },
        pos: { label: 'Point of Sale', group: 'basic' },
        inventory: { label: 'Inventory', group: 'basic' },
        management: { label: 'Management', group: 'addon' },
        forum: { label: 'Forum', group: 'addon' },
        port: { label: 'Port', group: 'addon' }
    },
    billing: { due_day: 28, grace_days: 3, days_per_month: 30 }
};

async function loadPricing() {
    try {
        return await cached('kuikar:pricing', 30 * 60 * 1000, async () => {
            const response = await fetch(`${BACKEND_URL}/api/pricing`);
            if (!response.ok) throw new Error('pricing unavailable');
            const data = await response.json();
            if (!data?.rates?.price_base_business) throw new Error('pricing incomplete');
            return {
                ...PRICING_FALLBACK,
                ...data,
                rates: { ...PRICING_FALLBACK.rates, ...(data.rates || {}) },
                billing: { ...PRICING_FALLBACK.billing, ...(data.billing || {}) }
            };
        });
    } catch (error) {
        console.error('Error loading pricing:', error);
        return null;
    }
}

function ordinal(n) {
    const words = { 1: 'st', 2: 'nd', 3: 'rd' };
    return `${n}${words[n % 10] || 'th'}`;
}

// The figures a bill is made of live next to the bill. The rules that decide them are written once
// for the company at kuikar.com/terms, so this card states amounts and the document states terms.
function ratesCard(p) {
    const naira = (value) => `₦${Number(value || 0).toLocaleString()}`;
    const names = (group) => Object.values(p.features).filter(f => f.group === group).map(f => f.label).join(', ');
    const r = p.rates;
    const b = p.billing;
    // The dial is a percentage of takings; what a business reads is the naira that percentage
    // costs for a round ₦1,000 rung through the till, because "1%" is a rate and "₦10" is a price.
    const perThousand = Math.round(Number(r.turnover_rate_pct) * 10);
    const addonWords = ADDON_CATALOG.map(a => `${a.label} ${naira(r[ADDON_DIAL_KEYS[a.key]])}`).join(' · ');
    return `
                <div class="card" style="margin-bottom: 20px;">
                    <h3 style="margin-bottom: 6px;">What you pay for</h3>
                    <p class="muted small" style="margin-bottom: 16px;">
                        One price for the business rather than one per person. The workspace covers your first
                        ${r.members_included} staff, an add-on costs the same whether you have two people or twenty,
                        and the only percentage on a bill is on what the till rings up — capped, so the worst case
                        is a figure printed here rather than something you have to trust a meter to stay under.
                    </p>
                    <table class="bill-lines">
                        <tr>
                            <td>Workspace — ${names('basic')}</td>
                            <td>${naira(r.price_base_business)} a month, ${r.members_included} staff included</td>
                        </tr>
                        <tr>
                            <td>Extra staff</td>
                            <td>${naira(r.price_per_extra_member)} each, per month</td>
                        </tr>
                        <tr>
                            <td>Add-ons</td>
                            <td>${addonWords} — flat, whatever the headcount</td>
                        </tr>
                        <tr>
                            <td>Turnover</td>
                            <td>${naira(perThousand)} per ${naira(1000)} rung through the till, capped at ${naira(r.turnover_cap_monthly)} a month</td>
                        </tr>
                        <tr>
                            <td>Trial</td>
                            <td>${p.trial_days} days before billing starts</td>
                        </tr>
                    </table>

                    <h3 style="margin: 22px 0 6px;">When the bill is paid</h3>
                    <ul class="rule-list">
                        <li>KuikAR is post-paid: you use the app first and settle the bill after. The amount grows daily and closes on the ${ordinal(b.due_day)} of each month. Once it is paid, a fresh count starts the next day.</li>
                        <li>Usage after the due date is billed for ${b.grace_days} more days. If the bill is still unpaid then, selling stops — the Point of Sale, Port and Forum stay closed until it is settled.</li>
                        <li>A business that starts mid-month pays for the days it ran, counted against a ${b.days_per_month}-day month.</li>
                        <li>Each day is billed for the team and the add-ons that day actually had, so the person you removed on the 12th is not on your bill for the rest of the month — and a switch you turned off is still billed for the days it was on.</li>
                        <li>The rates on a bill are the ones that month opened with. If we change a price, your next bill moves and the one already running does not.</li>
                        <li>Money a customer pays for a Market order is billed by the shop's plan, so it is not counted again as till turnover.</li>
                        <li>Payments are processed by Paystack. Cards, bank transfer and USSD are accepted.</li>
                    </ul>
                </div>`;
}

async function loadUsage() {
    try {
        const response = await fetch(`${BACKEND_URL}/api/usage`, { headers: await authHeader() });
        if (!response.ok) return null;
        return await response.json();
    } catch (error) {
        console.error('Error loading usage:', error);
        return null;
    }
}

export async function renderPayments(container) {
    const user = state.user || { name: 'Guest', role: 'manager' };
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;

    const [usage, historyRows, pricing] = await Promise.all([
        cached('kuikar:usage', 5 * 60 * 1000, async () => {
            const data = await loadUsage();
            if (!data) throw new Error('usage unavailable');
            return data;
        }).catch(() => null),
        loadPaymentHistoryRows(),
        loadPricing()
    ]);

    const bill = usage?.bill || null;
    const rates = ratesCard(pricing || PRICING_FALLBACK);
    const brand = brandingOf(state.organization);
    // An add-on's price is read from the same rate list the bill was priced with, so a card
    // and the statement underneath it cannot disagree.
    const liveRates = bill?.rates || pricing?.rates || PRICING_FALLBACK.rates;
    const addonPrice = (key) => Number(liveRates[ADDON_DIAL_KEYS[key]]) || 0;
    const naira = (value) => `₦${Number(value || 0).toLocaleString()}`;
    const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const [billLabel, billTone] = ({
        trial: ['Trial', 'ok'],
        ahead: ['Cleared', 'ok'],
        current: ['Accruing', 'ok'],
        due: ['Payment due', ''],
        overdue: ['Overdue', 'off']
    })[bill?.state] || ['Unavailable', ''];

    // A cold backend answers nothing here, and an empty page with a zero on it
    // reads like a zero bill. Say the figures are asleep and wake them up.
    const usageRetry = bill ? '' : `
        <div class="muted small" style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;">
            <span>Your figures could not be reached, so the amounts below are not real yet.</span>
            <button class="btn ghost sm" id="retry-usage" type="button">Try again</button>
        </div>`;

    // Money can leave a bank account and never reach this page: the payer closes the tab
    // between Paystack and back, and the webhook that would have told us is on another
    // site's single field. Whoever paid is the one who knows, so they get the door. Asking
    // is one read, the answer is only ever what Paystack confirms as settled for this
    // business, and it stays out of the way while a bill is merely accruing.
    const verdict = state.subscriptionData?.status;
    const billCheck = bill && (bill.state === 'due' || bill.state === 'overdue' || verdict === 'suspended') ? `
                        <button class="btn ghost sm" id="check-payment" type="button">I paid and it still shows here</button>
                        <p class="muted small" id="check-payment-note"></p>` : '';

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('payments', user.role, state.subscriptionActive)}
            </aside>
            ${getTopbar('Usage')}
            <main class="main-content">

                <div class="card" style="margin-bottom: 20px;">
                    <div class="card-head">
                        <h3>Amount Due</h3>
                        <span class="badge ${billTone}">${billLabel}</span>
                    </div>
                    ${usageRetry}
                    ${bill ? `
                        <div class="bill-hero">
                            <div>
                                <p class="bill-amount">${naira(bill.amount_due)}</p>
                                <p class="muted small">
                                    ${bill.state === 'trial'
                                        ? `Your trial is running — billing starts on ${day(bill.window_start)}.`
                                        : bill.state === 'ahead'
                                            ? `Nothing has accrued yet — the next statement opens ${day(bill.window_start)} and closes ${day(bill.due_date)}.`
                                            : `Covers ${day(bill.window_start)} to ${day(bill.coverage_end)} · ${bill.days_used} of ${bill.days_per_month} days`}
                                    ${bill.waived
                                        ? ` · Your ${day(bill.waived.window_start)} bill of ${naira(bill.waived.naira)} was written off`
                                        : ''}
                                </p>
                            </div>
                            <div class="bill-action">
                                <button class="btn primary" id="pay-bill" ${bill.amount_due ? '' : 'disabled'}>
                                    ${bill.amount_due ? `Pay ${naira(bill.amount_due)}` : 'Nothing due yet'}
                                </button>
                                <p class="small ${bill.state === 'overdue' ? 'urgent' : ''}">
                                    ${bill.state === 'overdue'
                                        ? `Unpaid since ${day(bill.due_date)}. Selling stays paused until this bill is settled.`
                                        : bill.state === 'ahead'
                                            ? `Nothing is owed. The till stays open — the figure appears when the window closes.`
                                            : `Pay by ${day(bill.due_date)}. Use after that is billed for ${bill.grace_days ?? 3} more days, then selling pauses.`}
                                </p>
                                ${billCheck}
                            </div>
                        </div>
                        <p class="muted small" style="margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--border);">
                            The rates this amount is made of are listed just below. The terms behind them are in the
                            <a href="https://kuikar.com/terms#pricing" target="_blank" rel="noopener" style="color: var(--primary); font-weight: 600;">KuikAR terms of usage</a>.
                            Every business on your account, with what each owes and what has been paid, sits on
                            <a href="https://pay.kuikar.com" target="_blank" rel="noopener" style="color: var(--primary); font-weight: 600;">pay.kuikar.com</a>.
                        </p>
                    ` : `<p class="muted">Bill unavailable right now. Reload this page in a moment.</p>`}
                </div>

                ${rates}

                <div class="card" style="margin-bottom: 20px;">
                    <h3 style="margin-bottom: 6px;">Add-ons</h3>
                    <p class="muted small" style="margin-bottom: 16px;">
                        Optional extras for your business. Each add-on carries one flat monthly price for
                        the whole business — the same figure whether you have two staff or twenty — and is
                        charged only for the days it stays on.
                    </p>
                    <div class="addon-grid">
                        ${ADDON_CATALOG.map(a => {
                            const on = brand.features.includes(a.key);
                            const price = naira(addonPrice(a.key));
                            return `
                            <div class="addon-card" style="border-color: ${on ? 'var(--primary)' : 'var(--border)'};">
                                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                                    <h4 style="margin: 0;">${a.label}</h4>
                                    ${on
                                        ? '<span class="badge ok small">Active</span>'
                                        : `<span class="muted small">+${price}/mo</span>`}
                                </div>
                                <p class="muted small" style="margin: 0; line-height: 1.5;">${a.summary}</p>
                                <button class="btn ${on ? 'ghost' : 'primary'} addon-toggle" data-key="${a.key}" data-on="${on}" style="align-self: flex-start; margin-top: auto;">
                                    ${on ? 'Remove add-on' : 'Add add-on'}
                                </button>
                            </div>`;
                        }).join('')}
                    </div>
                    <p class="muted small" style="margin-top: 14px;">Turning an add-on off stops charging for it on the next bill; the tab closes once that bill is settled.</p>
                </div>

                <div class="card">
                    <h3 style="margin-bottom: 15px;">Statements</h3>
                    <div id="payment-history" class="muted">Loading...</div>
                </div>

                ${getFooter()}
            </main>
        </div>
    `;

    document.getElementById('retry-usage')?.addEventListener('click', async () => {
        invalidate('kuikar:usage');
        await renderPayments(container);
    });

    const payBtn = document.getElementById('pay-bill');
    payBtn?.addEventListener('click', async () => {
        payBtn.disabled = true;
        payBtn.textContent = 'Opening Paystack...';
        try {
            const result = await initializePayment(userId);
            if (result?.authorization_url) {
                window.location.href = result.authorization_url;
            } else {
                await showModal(result?.error || 'Could not start the payment. Please try again.');
                payBtn.disabled = false;
                payBtn.textContent = `Pay ${naira(bill?.amount_due)}`;
            }
        } catch (error) {
            await showModal('Error: ' + error.message);
            payBtn.disabled = false;
            payBtn.textContent = `Pay ${naira(bill?.amount_due)}`;
        }
    });

    const checkBtn = document.getElementById('check-payment');
    checkBtn?.addEventListener('click', async () => {
        const note = document.getElementById('check-payment-note');
        checkBtn.disabled = true;
        checkBtn.textContent = 'Asking Paystack...';
        const result = await collectPayments();
        checkBtn.disabled = false;
        checkBtn.textContent = 'I paid and it still shows here';
        if (result?.error) {
            if (note) note.textContent = result.error;
            return;
        }
        if (!result?.credited) {
            if (note) {
                note.textContent = 'Paystack has not settled a payment for this business that we have not already recorded. '
                    + 'A payment can show as pending for a few minutes before it settles, so try again shortly.';
            }
            return;
        }
        clearSubscriptionCache(userId);
        invalidate('kuikar:usage');
        await renderPayments(container);
        await showModal('Payment found and credited. The till opens again now.');
    });

    document.querySelectorAll('.addon-toggle').forEach(btn => {
        btn.addEventListener('click', async () => {
            const key = btn.dataset.key;
            const turnOn = btn.dataset.on !== 'true';
            btn.disabled = true;
            btn.textContent = turnOn ? 'Adding...' : 'Removing...';
            try {
                const { features } = await setAddon(key, turnOn);
                clearSubscriptionCache();
                invalidate('kuikar:usage');
                setOrganization({ ...state.organization, enabled_features: features });
                await renderPayments(container);
            } catch (error) {
                await showModal('Could not update add-ons: ' + error.message);
                btn.disabled = false;
                btn.textContent = turnOn ? 'Add add-on' : 'Remove add-on';
            }
        });
    });

    const urlParams = new URLSearchParams(window.location.search);
    const reference = urlParams.get('reference');
    if (reference) {
        const result = await verifyPayment(reference);
        if (result) {
            clearSubscriptionCache(userId);
            invalidate('kuikar:usage');
            await showModal('Bill settled. Your next billing period starts tomorrow.');
            window.history.replaceState({}, document.title, window.location.pathname);
            window.location.reload();
        }
    }

    renderPaymentHistory(historyRows, bill?.statements);
}

async function loadPaymentHistoryRows() {
    try {
        const { data, error } = await supabase
            .from('subscriptions')
            .select('*')
            .eq('organization_id', state.organizationId)
            .order('created_at', { ascending: false });

        if (error) throw error;
        return data || [];
    } catch (error) {
        console.error('Error loading payment history:', error);
        return [];
    }
}

function renderPaymentHistory(subRows, statements) {
    const historyContainer = document.getElementById('payment-history');
    if (!historyContainer) return;

    /* A statement is what a window was owed and how it ended; a `subscriptions` row is proof
       money arrived. Every closed window now writes a statement, and only payments made before
       that was built exist solely in the ledger — so both are read, and one reference that
       appears in each prints once. */
    const seen = new Set();
    const rows = (statements || []).map(st => {
        if (st.reference) seen.add(st.reference);
        return st;
    });
    for (const sub of (subRows || []).filter(r => r.paystack_reference && !seen.has(r.paystack_reference))) {
        rows.push({
            code: '',
            window_start: sub.subscription_start_date,
            due_date: sub.subscription_end_date,
            naira: Number(sub.amount_paid) || 0,
            days: 0,
            lines: [],
            state: 'settled',
            reference: sub.paystack_reference,
            closed_on: sub.created_at,
            reason: ''
        });
    }
    rows.sort((a, b) => new Date(b.closed_on || 0) - new Date(a.closed_on || 0));

    if (rows.length === 0) {
        historyContainer.innerHTML = '<p style="color: var(--text-muted);">No bill has been closed yet. Until one is, the figure above is still moving.</p>';
        return;
    }

    const WAIVED_WORDS = { launch_gift: 'a launch gift', goodwill: 'goodwill', correction: 'a correction' };
    const stamp = (iso) => iso ? new Date(iso).toLocaleDateString() : '—';
    historyContainer.innerHTML = `
        <div class="table-wrap">
        <table class="data-table">
            <thead>
                <tr>
                    <th>Closed</th>
                    <th>Statement</th>
                    <th>Period covered</th>
                    <th>Amount</th>
                    <th>How it settled</th>
                </tr>
            </thead>
            <tbody>
                ${rows.map(row => `
                    <tr>
                        <td>${stamp(row.closed_on)}</td>
                        <td>
                            ${row.code ? esc(row.code) : '<span class="muted small">payment</span>'}
                            <span class="badge ${row.state === 'waived' ? '' : 'ok'}">${row.state === 'waived' ? 'Waived' : 'Paid'}</span>
                        </td>
                        <td>
                            ${row.window_start && row.due_date
                                ? `${stamp(row.window_start)} – ${stamp(row.due_date)}${row.days ? ` · ${row.days} days` : ''}`
                                : '—'}
                        </td>
                        <td>₦${(row.naira || 0).toLocaleString()}</td>
                        <td class="muted small">${row.state === 'waived'
                            ? `written off as ${WAIVED_WORDS[row.reason] || 'goodwill'}`
                            : esc(row.reference || '—')}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
        </div>
    `;
}
