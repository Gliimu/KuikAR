// payments.js
import { state, setOrganization } from '../state.js?v=11';
import { getSidebar } from '../layouts/sidebar.js?v=11';
import { getTopbar } from '../layouts/topbar.js?v=11';
import { supabase } from '../config/supabaseClient.js?v=11';
import { showModal } from '../utils/modal.js?v=11';
import { initializePayment, verifyPayment, clearSubscriptionCache } from '../utils/subscription.js?v=11';
import { brandingOf, WORKSPACE_FEATURES } from '../utils/theme.js?v=11';
import { getFooter } from '../layouts/footer.js?v=11';
import { cached, invalidate } from '../utils/cache.js?v=11';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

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

async function loadPlatformMessages(organizationId) {
    if (!organizationId) return [];
    try {
        const { data } = await supabase
            .from('platform_messages')
            .select('id, body, created_at, read_at')
            .eq('sender_role', 'platform')
            .order('created_at', { ascending: false })
            .limit(10);
        return data || [];
    } catch (error) {
        console.error('Error loading platform messages:', error);
        return [];
    }
}

async function markMessagesRead(organizationId) {
    try {
        await supabase
            .from('platform_messages')
            .update({ read_at: new Date().toISOString() })
            .eq('organization_id', organizationId)
            .is('read_at', null);
    } catch (error) {
        console.error('Error marking messages read:', error);
    }
}

export async function renderPayments(container) {
    const user = state.user || { name: 'Guest', role: 'manager' };
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;

    const [usage, messages, historyRows] = await Promise.all([
        cached('kuikar:usage', 5 * 60 * 1000, async () => {
            const data = await loadUsage();
            if (!data) throw new Error('usage unavailable');
            return data;
        }).catch(() => null),
        loadPlatformMessages(state.organizationId),
        loadPaymentHistoryRows()
    ]);

    const bill = usage?.bill || null;
    const featureLabels = { analytics: 'Analytics', pos: 'Point of Sale', inventory: 'Inventory', management: 'Management', forum: 'Forum', port: 'Port' };
    const addonLabels = (usage?.features || []).filter(f => !WORKSPACE_FEATURES.includes(f) && featureLabels[f]).map(f => featureLabels[f]);
    const brand = brandingOf(state.organization);
    const basicPrice = usage?.price_per_feature_member || 1000;
    const addonPrice = usage?.price_per_addon_member || 500;
    const naira = (value) => `₦${Number(value || 0).toLocaleString()}`;
    const day = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const floorApplies = usage && usage.per_member * usage.billed_members < usage.min_monthly;
    const [billLabel, billTone] = ({
        trial: ['Trial', 'ok'],
        current: ['Accruing', 'ok'],
        due: ['Payment due', ''],
        overdue: ['Overdue', 'off']
    })[bill?.state] || ['Unavailable', ''];

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('payments', user.role, state.subscriptionActive)}
            </aside>
            ${getTopbar('Usage')}
            <main class="main-content">

                ${messages.length ? `
                <div class="card" style="margin-bottom: 20px; border-left: 4px solid var(--button-bg);">
                    <h3 style="margin-bottom: 12px;">Messages from KuikAR</h3>
                    ${messages.map(m => `
                        <div style="padding: 10px 0; border-bottom: 1px solid var(--border);">
                            <p style="white-space: pre-wrap;">${esc(m.body)}</p>
                            <p class="muted small" style="margin-top: 4px;">${new Date(m.created_at).toLocaleString()}</p>
                        </div>
                    `).join('')}
                </div>` : ''}

                <div class="two-col-even" style="margin-bottom: 20px;">
                    <div class="card">
                        <div class="card-head">
                            <h3>Amount Due</h3>
                            <span class="badge ${billTone}">${billLabel}</span>
                        </div>
                        ${bill ? `
                            <p style="font-size: 32px; font-weight: bold; color: var(--button-bg); margin-bottom: 6px;">${naira(bill.amount_due)}</p>
                            <p class="muted small">
                                ${bill.state === 'trial'
                                    ? `Your trial is running — billing starts on ${day(bill.window_start)}.`
                                    : `Covers ${day(bill.window_start)} to ${day(bill.coverage_end)} · ${bill.days_used} of ${bill.days_per_month} days`}
                            </p>
                            <button class="btn primary" id="pay-bill" ${bill.amount_due ? '' : 'disabled'} style="margin-top: 16px;">
                                ${bill.amount_due ? `Pay ${naira(bill.amount_due)}` : 'Nothing due yet'}
                            </button>
                            <p class="small" style="margin-top: 12px; color: ${bill.state === 'overdue' ? 'var(--danger)' : 'var(--text-muted)'};">
                                ${bill.state === 'overdue'
                                    ? `Unpaid since ${day(bill.due_date)}. Selling stays paused until this bill is settled.`
                                    : `Pay by ${day(bill.due_date)}. Use after that is billed for 3 more days, then selling pauses.`}
                            </p>
                        ` : `<p class="muted">Bill unavailable right now. Reload this page in a moment.</p>`}
                    </div>

                    <div class="card">
                        <h3 style="margin-bottom: 15px;">How this bill is built</h3>
                        ${usage ? `
                            <table class="bill-lines">
                                <tr>
                                    <td>Basic features — ${usage.basic_count} × ${naira(basicPrice)}</td>
                                    <td>${naira(usage.basic_count * basicPrice)}</td>
                                </tr>
                                <tr>
                                    <td>Add-ons — ${usage.addon_count} × ${naira(addonPrice)}</td>
                                    <td>${naira(usage.addon_count * addonPrice)}</td>
                                </tr>
                                <tr>
                                    <td>Per member</td>
                                    <td>${naira(usage.per_member)}</td>
                                </tr>
                                <tr>
                                    <td>${usage.billed_members} billed of ${usage.member_count} member${usage.member_count === 1 ? '' : 's'}${usage.free_members ? ` (${usage.free_members} free — every 9th person is not billed)` : ''}</td>
                                    <td>${naira(usage.per_member * usage.billed_members)}</td>
                                </tr>
                                ${floorApplies ? `
                                    <tr>
                                        <td>Monthly minimum</td>
                                        <td>${naira(usage.min_monthly)}</td>
                                    </tr>` : ''}
                                <tr>
                                    <td>Full month rate</td>
                                    <td>${naira(usage.monthly_total)}</td>
                                </tr>
                                ${bill && bill.state !== 'trial' ? `
                                    <tr>
                                        <td>Used ${bill.days_used} of ${bill.days_per_month} days</td>
                                        <td>${naira(bill.amount_due)}</td>
                                    </tr>` : ''}
                            </table>
                            <p class="muted small" style="margin-top: 14px;">
                                <strong>Included:</strong> ${WORKSPACE_FEATURES.map(f => featureLabels[f]).join(', ')}
                            </p>
                            <p class="muted small" style="margin-top: 4px;">
                                <strong>Add-ons:</strong> ${addonLabels.length ? addonLabels.join(', ') : 'None — choose extras below.'}
                            </p>
                            <p class="muted small" style="margin-top: 14px;">
                                You are billed after using the app: the amount grows daily and closes on the 28th of each month. Once settled, a fresh count starts the next day.
                            </p>
                        ` : `<p class="muted">Pricing unavailable right now.</p>`}
                    </div>
                </div>

                <div class="card" style="margin-bottom: 20px;">
                    <h3 style="margin-bottom: 6px;">Add-ons</h3>
                    <p class="muted small" style="margin-bottom: 16px;">
                        Optional extras for your business. Each add-on adds ${naira(addonPrice)} per billed member per month
                        to the bill, and is only charged for the days you keep it on.
                    </p>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px;">
                        ${ADDON_CATALOG.map(a => {
                            const on = brand.features.includes(a.key);
                            return `
                            <div style="border: 1px solid ${on ? 'var(--primary)' : 'var(--border)'}; border-radius: 13px; padding: 16px; display: flex; flex-direction: column; gap: 10px;">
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

    if (messages.some(m => !m.read_at)) {
        markMessagesRead(state.organizationId);
    }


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

    document.querySelectorAll('.addon-toggle').forEach(btn => {
        btn.addEventListener('click', async () => {
            const key = btn.dataset.key;
            const turnOn = btn.dataset.on !== 'true';
            const current = brandingOf(state.organization).features;
            const addons = ADDON_CATALOG.map(a => a.key).filter(k => k === key ? turnOn : current.includes(k));
            btn.disabled = true;
            btn.textContent = turnOn ? 'Adding...' : 'Removing...';
            try {
                const { data: updated, error } = await supabase
                    .from('organizations')
                    .update({ enabled_features: [...WORKSPACE_FEATURES, ...addons] })
                    .eq('id', state.organizationId)
                    .select('name, app_name, code, logo_url, primary_color, button_color, layout, receipt_design, address, phone, enabled_features')
                    .single();
                if (error) throw error;
                clearSubscriptionCache();
                invalidate('kuikar:usage');
                setOrganization(updated);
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
