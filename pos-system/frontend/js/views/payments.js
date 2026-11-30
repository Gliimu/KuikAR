// payments.js
import { state, clearUser, setOrganization } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { supabase } from '../config/supabaseClient.js';
import { showModal } from '../utils/modal.js';
import { getSubscriptionStatus, initializePayment, verifyPayment, getDaysUntilExpiry, clearSubscriptionCache } from '../utils/subscription.js';
import { brandingOf, WORKSPACE_FEATURES } from '../utils/theme.js';
import { getFooter } from '../layouts/footer.js';
import { cached, invalidate } from '../utils/cache.js';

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

    const [subscription, usage, messages, historyRows] = await Promise.all([
        userId ? getSubscriptionStatus(userId) : Promise.resolve(null),
        cached('kuikar:usage', 5 * 60 * 1000, async () => {
            const data = await loadUsage();
            if (!data) throw new Error('usage unavailable');
            return data;
        }).catch(() => null),
        loadPlatformMessages(state.organizationId),
        loadPaymentHistoryRows()
    ]);
    const daysLeft = getDaysUntilExpiry(subscription);

    const plans = usage?.plans || {};
    const planKeys = ['monthly', 'biannual', 'annual'].filter(k => plans[k]);
    const featureLabels = { analytics: 'Analytics', pos: 'Point of Sale', inventory: 'Inventory', management: 'Management', forum: 'Forum' };
    const addonLabels = (usage?.features || []).filter(f => !WORKSPACE_FEATURES.includes(f) && featureLabels[f]).map(f => featureLabels[f]);
    const brand = brandingOf(state.organization);
    const unitPrice = usage?.price_per_feature_member || 1000;

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('payments', user.role, state.subscriptionActive)}
            </aside>
            <header class="topbar">
                <h2>Usage</h2>
                <div class="topbar-user">
                    <span>${esc(user.name)}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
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
                        <h3 style="margin-bottom: 15px;">Current Status</h3>
                        ${subscription ? `
                            <div style="display: flex; gap: 25px; flex-wrap: wrap;">
                                <div>
                                    <p style="color: var(--text-muted); font-size: 13px;">Plan</p>
                                    <p style="color: var(--text); font-size: 18px; font-weight: bold; text-transform: capitalize;">${esc(subscription.plan)}</p>
                                </div>
                                <div>
                                    <p style="color: var(--text-muted); font-size: 13px;">Status</p>
                                    <p style="color: ${subscription.is_active ? 'var(--success)' : 'var(--danger)'}; font-size: 18px; font-weight: bold; text-transform: capitalize;">${subscription.is_active ? 'Active' : 'Expired'}</p>
                                </div>
                                <div>
                                    <p style="color: var(--text-muted); font-size: 13px;">Days Remaining</p>
                                    <p style="color: ${daysLeft <= 3 ? 'var(--danger)' : 'var(--text)'}; font-size: 18px; font-weight: bold;">${daysLeft} days</p>
                                </div>
                                ${subscription.subscription_end_date ? `
                                    <div>
                                        <p style="color: var(--text-muted); font-size: 13px;">Expires On</p>
                                        <p style="color: var(--text); font-size: 18px; font-weight: bold;">${new Date(subscription.subscription_end_date).toLocaleDateString()}</p>
                                    </div>
                                ` : ''}
                            </div>
                        ` : `
                            <p style="color: var(--text-muted);">No subscription found. Please select a plan below.</p>
                        `}
                    </div>

                    <div class="card">
                        <h3 style="margin-bottom: 15px;">This Month's Bill</h3>
                        ${usage ? `
                            <p style="font-size: 32px; font-weight: bold; color: var(--button-bg); margin-bottom: 10px;">₦${(usage.lock ? usage.lock.monthly : usage.monthly_total).toLocaleString()}</p>
                            <p style="color: var(--text-muted); font-size: 13px;">
                                ${usage.feature_count} feature${usage.feature_count === 1 ? '' : 's'} × ${usage.member_count} member${usage.member_count === 1 ? '' : 's'} × ₦${usage.price_per_feature_member.toLocaleString()}
                                ${usage.monthly_total === usage.min_monthly && usage.feature_count * usage.member_count * usage.price_per_feature_member < usage.min_monthly
                                    ? ` — minimum of ₦${usage.min_monthly.toLocaleString()} applies`
                                    : ''}
                            </p>
                            <p style="color: var(--text); font-size: 13px; margin-top: 12px;">
                                <strong>Included:</strong> ${WORKSPACE_FEATURES.map(f => featureLabels[f]).join(', ')}
                            </p>
                            <p style="color: var(--text); font-size: 13px; margin-top: 6px;">
                                <strong>Add-ons:</strong> ${addonLabels.length ? addonLabels.join(', ') : 'None — choose extras in Settings.'}
                            </p>
                            ${usage.lock ? `
                                <p style="color: var(--text); font-size: 13px; margin-top: 12px; background: var(--bg); border-radius: 6px; padding: 10px;">
                                    Your ${esc(usage.lock.plan_label)} plan keeps the same ₦${usage.lock.monthly.toLocaleString()}/month price until ${new Date(usage.lock.end_date).toLocaleDateString()}. Members or features added before then are billed at renewal.
                                </p>` : ''}
                            <p style="color: var(--text-muted); font-size: 12px; margin-top: 6px;">Workspace features are always on. Add-ons are managed above; add members in Team.</p>
                        ` : `
                            <p style="color: var(--text-muted);">Bill unavailable right now.</p>
                        `}
                    </div>
                </div>

                <div class="card" style="margin-bottom: 20px;">
                    <h3 style="margin-bottom: 6px;">Add-ons</h3>
                    <p class="muted small" style="margin-bottom: 16px;">
                        Optional extras for your business. Each add-on adds one feature to your monthly bill
                        (₦${unitPrice.toLocaleString()} per member per month).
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
                                        : `<span class="muted small">+₦${unitPrice.toLocaleString()}/member/mo</span>`}
                                </div>
                                <p class="muted small" style="margin: 0; line-height: 1.5;">${a.summary}</p>
                                <button class="btn ${on ? 'ghost' : 'primary'} addon-toggle" data-key="${a.key}" data-on="${on}" style="align-self: flex-start; margin-top: auto;">
                                    ${on ? 'Remove add-on' : 'Add add-on'}
                                </button>
                            </div>`;
                        }).join('')}
                    </div>
                    ${usage?.lock ? `
                        <p class="muted small" style="margin-top: 14px;">
                            Your plan keeps its current monthly price until ${new Date(usage.lock.end_date).toLocaleDateString()}; add-on changes take effect at renewal.
                        </p>` : ''}
                </div>

                <div class="plan-grid" style="margin-bottom: 30px;">
                    ${planKeys.map(key => {
                        const plan = plans[key];
                        return `
                        <div class="card plan-card ${key === 'biannual' ? 'featured' : ''}">
                            ${key === 'biannual' ? `<div class="plan-badge">MOST POPULAR</div>` : ''}
                            <h3>${esc(plan.label)}</h3>
                            <p class="plan-price">₦${plan.amount.toLocaleString()}</p>
                            <p class="muted small" style="margin-bottom: 20px;">${plan.duration_days} days access</p>
                            <button class="pay-btn" data-plan="${key}">Subscribe Now</button>
                        </div>`;
                    }).join('')}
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

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabase.auth.signOut();
        clearUser();
        window.location.hash = '#login';
    });

    document.querySelectorAll('.pay-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const plan = e.target.dataset.plan;
            try {
                const result = await initializePayment(userId, plan, session?.user?.email);
                if (result && result.authorization_url) {
                    window.location.href = result.authorization_url;
                } else {
                    await showModal('Failed to initialize payment. Please try again.');
                }
            } catch (error) {
                await showModal('Error: ' + error.message);
            }
        });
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
            await showModal('Payment successful! Your subscription is now active.');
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

    if (!data || data.length === 0) {
        historyContainer.innerHTML = '<p style="color: var(--text-muted);">No payment history.</p>';
        return;
    }

    historyContainer.innerHTML = `
        <div class="table-wrap">
        <table class="data-table">
            <thead>
                <tr>
                    <th>Date</th>
                    <th>Plan</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Expiry</th>
                </tr>
            </thead>
            <tbody>
                ${data.map(sub => `
                    <tr>
                        <td>${new Date(sub.created_at).toLocaleDateString()}</td>
                        <td style="text-transform: capitalize;">${sub.plan}</td>
                        <td>₦${(sub.amount_paid || 0).toLocaleString()}</td>
                        <td style="color: ${sub.status === 'active' ? 'var(--success)' : 'var(--text-muted)'}; text-transform: capitalize;">${sub.status}</td>
                        <td>${sub.subscription_end_date ? new Date(sub.subscription_end_date).toLocaleDateString() : 'N/A'}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
        </div>
    `;
}
