// payments.js
import { state, setOrganization } from '../state.js?v=158';
import { getSidebar } from '../layouts/sidebar.js?v=158';
import { getTopbar } from '../layouts/topbar.js?v=158';
import { supabase } from '../config/supabaseClient.js?v=158';
import { showModal } from '../utils/modal.js?v=158';
import { initializePayment, verifyPayment, clearSubscriptionCache, collectPayments } from '../utils/subscription.js?v=158';
import { brandingOf } from '../utils/theme.js?v=158';
import { getFooter } from '../layouts/footer.js?v=158';
import { cached, invalidate } from '../utils/cache.js?v=158';

import { BACKEND_URL } from '../config/backend.js?v=158';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
// actually charges; the figures below are only used if the backend cannot be reached.
const PRICING_FALLBACK = {
    price_per_feature_member: 1000,
    price_per_addon_member: 500,
    min_monthly: 5000,
    trial_days: 3,
    features: {
        analytics: { label: 'Analytics', group: 'basic' },
        pos: { label: 'Point of Sale', group: 'basic' },
        inventory: { label: 'Inventory', group: 'basic' },
        management: { label: 'Management', group: 'addon' },
        forum: { label: 'Forum', group: 'addon' },
        port: { label: 'Port', group: 'addon' }
    },
    billing: { due_day: 28, grace_days: 3, days_per_month: 30, free_member_every: 9 }
};

async function loadPricing() {
    try {
        return await cached('kuikar:pricing', 30 * 60 * 1000, async () => {
            const response = await fetch(`${BACKEND_URL}/api/pricing`);
            if (!response.ok) throw new Error('pricing unavailable');
            const data = await response.json();
            if (!data?.price_per_feature_member) throw new Error('pricing incomplete');
            return { ...PRICING_FALLBACK, ...data, billing: { ...PRICING_FALLBACK.billing, ...(data.billing || {}) } };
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
    const b = p.billing;
    return `
                <div class="card" style="margin-bottom: 20px;">
                    <h3 style="margin-bottom: 6px;">What you pay for</h3>
                    <p class="muted small" style="margin-bottom: 16px;">
                        Charges are per person on your team, per month, and only for the days that person could use the feature.
                    </p>
                    <table class="bill-lines">
                        <tr>
                            <td>Workspace — ${names('basic')}</td>
                            <td>${naira(p.price_per_feature_member)} per member, per feature</td>
                        </tr>
                        <tr>
                            <td>Add-ons — ${names('addon')}</td>
                            <td>${naira(p.price_per_addon_member)} per member, per add-on</td>
                        </tr>
                        <tr>
                            <td>Free members</td>
                            <td>every ${ordinal(b.free_member_every)} member is not billed</td>
                        </tr>
                        <tr>
                            <td>Monthly minimum</td>
                            <td>${naira(p.min_monthly)}</td>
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
                        <li>An add-on you switch off stops being charged on the next bill; the tab it opens closes once that bill is settled.</li>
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
    const addonPrice = usage?.price_per_addon_member || 500;
    const naira = (value) => `₦${Number(value || 0).toLocaleString()}`;
    const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const [billLabel, billTone] = ({
        trial: ['Trial', 'ok'],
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
                                        : `Covers ${day(bill.window_start)} to ${day(bill.coverage_end)} · ${bill.days_used} of ${bill.days_per_month} days`}
                                </p>
                            </div>
                            <div class="bill-action">
                                <button class="btn primary" id="pay-bill" ${bill.amount_due ? '' : 'disabled'}>
                                    ${bill.amount_due ? `Pay ${naira(bill.amount_due)}` : 'Nothing due yet'}
                                </button>
                                <p class="small ${bill.state === 'overdue' ? 'urgent' : ''}">
                                    ${bill.state === 'overdue'
                                        ? `Unpaid since ${day(bill.due_date)}. Selling stays paused until this bill is settled.`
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
                        Optional extras for your business. Each add-on adds ${naira(addonPrice)} per billed member per month
                        to the bill, and is only charged for the days you keep it on.
                    </p>
                    <div class="addon-grid">
                        ${ADDON_CATALOG.map(a => {
                            const on = brand.features.includes(a.key);
                            return `
                            <div class="addon-card" style="border-color: ${on ? 'var(--primary)' : 'var(--border)'};">
                                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                                    <h4 style="margin: 0;">${a.label}</h4>
                                    ${on
                                        ? '<span class="badge ok small">Active</span>'
                                        : `<span class="muted small">+${naira(addonPrice)}/member/mo</span>`}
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
                    <h3 style="margin-bottom: 15px;">Payment History</h3>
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

    renderPaymentHistory(historyRows);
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

function renderPaymentHistory(data) {
    const historyContainer = document.getElementById('payment-history');
    if (!historyContainer) return;

    const paid = (data || []).filter(row => row.paystack_reference);
    if (paid.length === 0) {
        historyContainer.innerHTML = '<p style="color: var(--text-muted);">No bills have been paid yet.</p>';
        return;
    }

    historyContainer.innerHTML = `
        <div class="table-wrap">
        <table class="data-table">
            <thead>
                <tr>
                    <th>Paid on</th>
                    <th>Period covered</th>
                    <th>Amount</th>
                    <th>Reference</th>
                </tr>
            </thead>
            <tbody>
                ${paid.map(row => `
                    <tr>
                        <td>${new Date(row.created_at).toLocaleDateString()}</td>
                        <td>
                            ${row.subscription_start_date && row.subscription_end_date
                                ? `${new Date(row.subscription_start_date).toLocaleDateString()} – ${new Date(row.subscription_end_date).toLocaleDateString()}`
                                : '—'}
                        </td>
                        <td>₦${(row.amount_paid || 0).toLocaleString()}</td>
                        <td class="muted small">${esc(row.paystack_reference)}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
        </div>
    `;
}
