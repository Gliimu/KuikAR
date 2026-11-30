// payments.js
import { state, clearUser } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { supabase } from '../config/supabaseClient.js';
import { showModal } from '../utils/modal.js';
import { getSubscriptionStatus, initializePayment, verifyPayment, getDaysUntilExpiry } from '../utils/subscription.js';
import { getFooter } from '../layouts/footer.js';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

    let subscription = null;
    if (userId) subscription = await getSubscriptionStatus(userId);

    const usage = await loadUsage();
    const messages = await loadPlatformMessages(state.organizationId);
    const daysLeft = getDaysUntilExpiry(subscription);

    const plans = usage?.plans || {};
    const planKeys = ['monthly', 'biannual', 'annual'].filter(k => plans[k]);
    const featureLabels = { analytics: 'Analytics', pos: 'Point of Sale', inventory: 'Inventory', management: 'Management', forum: 'Forum', reports: 'Reports (CSV export)' };

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('payments', user.role, state.subscriptionActive)}
            </aside>
            <header class="topbar">
                <h2>Usage</h2>
                <div style="display: flex; align-items: center; gap: 15px;">
                    <span>${esc(user.name)}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">

                ${messages.length ? `
                <div style="background: var(--card-bg); padding: 20px; border-radius: 8px; margin-bottom: 20px; border-left: 4px solid var(--button-bg);">
                    <h3 style="color: var(--text); margin-bottom: 12px;">Messages from KuikAR</h3>
                    ${messages.map(m => `
                        <div style="padding: 10px 0; border-bottom: 1px solid var(--border);">
                            <p style="color: var(--text); white-space: pre-wrap;">${esc(m.body)}</p>
                            <p style="color: var(--text-muted); font-size: 12px; margin-top: 4px;">${new Date(m.created_at).toLocaleString()}</p>
                        </div>
                    `).join('')}
                </div>` : ''}

                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px;">
                    <div style="background: var(--card-bg); padding: 25px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <h3 style="color: var(--text); margin-bottom: 15px;">Current Status</h3>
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

                    <div style="background: var(--card-bg); padding: 25px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <h3 style="color: var(--text); margin-bottom: 15px;">This Month's Bill</h3>
                        ${usage ? `
                            <p style="font-size: 32px; font-weight: bold; color: var(--button-bg); margin-bottom: 10px;">₦${(usage.lock ? usage.lock.monthly : usage.monthly_total).toLocaleString()}</p>
                            <p style="color: var(--text-muted); font-size: 13px;">
                                ${usage.feature_count} feature${usage.feature_count === 1 ? '' : 's'} × ${usage.member_count} member${usage.member_count === 1 ? '' : 's'} × ₦${usage.price_per_feature_member.toLocaleString()}
                                ${usage.monthly_total === usage.min_monthly && usage.feature_count * usage.member_count * usage.price_per_feature_member < usage.min_monthly
                                    ? ` — minimum of ₦${usage.min_monthly.toLocaleString()} applies`
                                    : ''}
                            </p>
                            <p style="color: var(--text); font-size: 13px; margin-top: 12px;">
                                Features: ${usage.features.map(f => featureLabels[f] || f).join(', ')}
                            </p>
                            ${usage.lock ? `
                                <p style="color: var(--text); font-size: 13px; margin-top: 12px; background: var(--bg); border-radius: 6px; padding: 10px;">
                                    Your ${esc(usage.lock.plan_label)} plan keeps the same ₦${usage.lock.monthly.toLocaleString()}/month price until ${new Date(usage.lock.end_date).toLocaleDateString()}. Members or features added before then are billed at renewal.
                                </p>` : ''}
                            <p style="color: var(--text-muted); font-size: 12px; margin-top: 6px;">Change features in Settings; add members in Team.</p>
                        ` : `
                            <p style="color: var(--text-muted);">Bill unavailable right now.</p>
                        `}
                    </div>
                </div>

                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 20px; margin-bottom: 30px;">
                    ${planKeys.map(key => {
                        const plan = plans[key];
                        return `
                        <div style="background: var(--card-bg); padding: 30px; border-radius: 12px; text-align: center; border: 2px solid ${key === 'biannual' ? 'var(--button-bg)' : 'var(--border)'}; position: relative; ${key === 'biannual' ? 'transform: scale(1.05);' : ''}">
                            ${key === 'biannual' ? `<div style="position: absolute; top: -12px; left: 50%; transform: translateX(-50%); background: var(--button-bg); color: white; padding: 4px 16px; border-radius: 12px; font-size: 12px; font-weight: bold;">MOST POPULAR</div>` : ''}
                            <h3 style="color: var(--text); margin-bottom: 10px;">${esc(plan.label)}</h3>
                            <p style="font-size: 32px; font-weight: bold; color: var(--button-bg); margin: 15px 0;">₦${plan.amount.toLocaleString()}</p>
                            <p style="color: var(--text-muted); font-size: 14px; margin-bottom: 20px;">${plan.duration_days} days access</p>
                            <button class="pay-btn" data-plan="${key}" style="width: 100%; padding: 12px; background: var(--button-bg); color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold; font-size: 15px;">Subscribe Now</button>
                        </div>`;
                    }).join('')}
                </div>

                <div style="background: var(--card-bg); padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                    <h3 style="color: var(--text); margin-bottom: 15px;">Payment History</h3>
                    <div id="payment-history" style="color: var(--text-muted);">Loading...</div>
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

    const urlParams = new URLSearchParams(window.location.search);
    const reference = urlParams.get('reference');
    if (reference) {
        const result = await verifyPayment(reference);
        if (result) {
            await showModal('Payment successful! Your subscription is now active.');
            window.history.replaceState({}, document.title, window.location.pathname);
            window.location.reload();
        }
    }

    await loadPaymentHistory(userId);
}

async function loadPaymentHistory(userId) {
    try {
        const { data, error } = await supabase
            .from('subscriptions')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });

        if (error) throw error;

        const historyContainer = document.getElementById('payment-history');
        if (!historyContainer) return;

        if (!data || data.length === 0) {
            historyContainer.innerHTML = '<p style="color: var(--text-muted);">No payment history.</p>';
            return;
        }

        historyContainer.innerHTML = `
            <table style="width: 100%; border-collapse: collapse;">
                <thead>
                    <tr style="text-align: left; border-bottom: 2px solid var(--border);">
                        <th style="padding: 10px; color: var(--text);">Date</th>
                        <th style="padding: 10px; color: var(--text);">Plan</th>
                        <th style="padding: 10px; color: var(--text);">Amount</th>
                        <th style="padding: 10px; color: var(--text);">Status</th>
                        <th style="padding: 10px; color: var(--text);">Expiry</th>
                    </tr>
                </thead>
                <tbody>
                    ${data.map(sub => `
                        <tr style="border-bottom: 1px solid var(--border);">
                            <td style="padding: 10px; color: var(--text);">${new Date(sub.created_at).toLocaleDateString()}</td>
                            <td style="padding: 10px; color: var(--text); text-transform: capitalize;">${sub.plan}</td>
                            <td style="padding: 10px; color: var(--text);">₦${(sub.amount_paid || 0).toLocaleString()}</td>
                            <td style="padding: 10px; color: ${sub.status === 'active' ? 'var(--success)' : 'var(--text-muted)'}; text-transform: capitalize;">${sub.status}</td>
                            <td style="padding: 10px; color: var(--text);">${sub.subscription_end_date ? new Date(sub.subscription_end_date).toLocaleDateString() : 'N/A'}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
    } catch (error) {
        console.error('Error loading payment history:', error);
    }
}
