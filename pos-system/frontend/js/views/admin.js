// admin.js
import { state, clearUser } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { supabase } from '../config/supabaseClient.js';
import { showModal, showConfirm } from '../utils/modal.js';
import { getFooter } from '../layouts/footer.js';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FEATURE_LABELS = {
    analytics: 'Analytics',
    pos: 'Point of Sale',
    inventory: 'Inventory',
    management: 'Management',
    forum: 'Forum',
    reports: 'Reports'
};

const PAGE_SLUGS = [
    { slug: 'terms', label: 'Terms of Usage' },
    { slug: 'privacy', label: 'Privacy Policy' },
    { slug: 'support', label: 'Contact Support' },
    { slug: 'blog', label: 'Blog' },
    { slug: 'training', label: 'Training' }
];

async function authHeaders() {
    const { data: { session } } = await supabase.auth.getSession();
    return {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
    };
}

async function api(path, options = {}) {
    const response = await fetch(`${BACKEND_URL}${path}`, { ...options, headers: await authHeaders() });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
}

async function isPlatformAdmin() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const { data } = await supabase
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();
    return !!data;
}

function composeMessageModal(org) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.5); z-index: 9999;
            display: flex; justify-content: center; align-items: center;
        `;
        overlay.innerHTML = `
            <div style="background: var(--card-bg); padding: 25px; border-radius: 12px; width: 460px; max-width: 92%;">
                <h3 style="margin-bottom: 6px;">Message ${esc(org.name || 'Business ' + (org.code || ''))}</h3>
                <p style="color: var(--text-muted); font-size: 13px; margin-bottom: 12px;">Managers see this on their Usage page.</p>
                <textarea id="admin-message-body" rows="6" maxlength="2000" placeholder="Type your message..." style="width: 100%; padding: 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text); font-size: 14px;"></textarea>
                <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 15px;">
                    <button id="admin-message-cancel" style="background: #6b7280;">Cancel</button>
                    <button id="admin-message-send">Send</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        const close = (value) => { overlay.remove(); resolve(value); };
        document.getElementById('admin-message-cancel').addEventListener('click', () => close(null));
        document.getElementById('admin-message-send').addEventListener('click', () => {
            const text = document.getElementById('admin-message-body').value.trim();
            if (!text) return showModal('Type a message first');
            close(text);
        });
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
    });
}

export async function renderAdmin(container) {
    const allowed = await isPlatformAdmin();
    const user = state.user || { name: 'Guest', role: 'manager' };

    if (!allowed) {
        container.innerHTML = `
            <div class="login-container">
                <div class="login-card" style="text-align: center;">
                    <h1>Not authorized</h1>
                    <p style="color: var(--text-muted); margin: 15px 0 25px;">This area is for platform administrators.</p>
                    <a href="#dashboard" style="color: var(--primary);">Back to dashboard</a>
                </div>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">${getSidebar('admin', user.role, state.subscriptionActive)}</aside>
            <header class="topbar">
                <h2>Platform Admin</h2>
                <div style="display: flex; align-items: center; gap: 15px;">
                    <span>${esc(user.name)}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">
                <div style="background: var(--card-bg); padding: 20px; border-radius: 8px; margin-bottom: 20px; overflow-x: auto;">
                    <h3 style="margin-bottom: 20px; color: var(--text);">Companies</h3>
                    <table style="width: 100%; border-collapse: collapse; min-width: 900px;">
                        <thead>
                            <tr style="text-align: left; border-bottom: 2px solid var(--border);">
                                <th style="padding: 10px; color: var(--text);">Business</th>
                                <th style="padding: 10px; color: var(--text);">Features</th>
                                <th style="padding: 10px; color: var(--text);">Members</th>
                                <th style="padding: 10px; color: var(--text);">Subscription</th>
                                <th style="padding: 10px; color: var(--text);">Status</th>
                                <th style="padding: 10px; color: var(--text); text-align: right;">Actions</th>
                            </tr>
                        </thead>
                        <tbody id="orgs-table"></tbody>
                    </table>
                </div>

                <div style="background: var(--card-bg); padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                    <h3 style="margin-bottom: 15px;">Pricing Settings</h3>
                    <form id="pricing-form" style="display: flex; gap: 15px; flex-wrap: wrap; align-items: flex-end;">
                        <label style="display: flex; flex-direction: column; gap: 6px; color: var(--text); font-size: 13px;">
                            Price per feature per member (₦)
                            <input type="number" id="price-per-feature" min="1" style="width: 160px;">
                        </label>
                        <label style="display: flex; flex-direction: column; gap: 6px; color: var(--text); font-size: 13px;">
                            Minimum monthly bill (₦)
                            <input type="number" id="min-monthly" min="1" style="width: 160px;">
                        </label>
                        <label style="display: flex; flex-direction: column; gap: 6px; color: var(--text); font-size: 13px;">
                            Default trial (days)
                            <input type="number" id="trial-days" min="1" style="width: 120px;">
                        </label>
                        <button type="submit">Save pricing</button>
                    </form>
                </div>

                <div style="background: var(--card-bg); padding: 20px; border-radius: 8px;">
                    <h3 style="margin-bottom: 15px;">Platform Pages</h3>
                    <form id="pages-form" style="display: flex; flex-direction: column; gap: 12px;">
                        <select id="page-slug" style="max-width: 260px;">
                            ${PAGE_SLUGS.map(p => `<option value="${p.slug}">${p.label}</option>`).join('')}
                        </select>
                        <input type="text" id="page-title" placeholder="Page title">
                        <textarea id="page-content" rows="14" placeholder="Page content" style="width: 100%; padding: 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text); font-size: 14px;"></textarea>
                        <button type="submit" style="align-self: flex-start;">Save page</button>
                    </form>
                </div>
                ${getFooter()}
            </main>
        </div>
    `;

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabase.auth.signOut();
        clearUser();
        window.location.hash = '#login';
    });

    async function loadOrgs() {
        const tbody = document.getElementById('orgs-table');
        tbody.innerHTML = '<tr><td colspan="6" style="padding: 20px; color: var(--text-muted);">Loading...</td></tr>';

        try {
            const orgs = await api('/api/admin/orgs');
            tbody.innerHTML = orgs.map(o => {
                const sub = o.subscription;
                const subText = sub
                    ? `${esc(sub.plan || '')} · ${esc(sub.status || '')}${sub.trial_end_date && sub.status === 'trial' ? ` (trial ends ${new Date(sub.trial_end_date).toLocaleDateString()})` : ''}`
                    : 'No subscription';
                const features = (o.enabled_features || []).map(f => FEATURE_LABELS[f] || f).join(', ') || '—';
                return `
                <tr style="border-bottom: 1px solid var(--border); vertical-align: top;">
                    <td style="padding: 10px; color: var(--text);">
                        ${esc(o.name || `Business ${o.code || ''}`)}
                        <div style="color: var(--text-muted); font-size: 12px;">${esc(o.slug)} · #${esc(o.code || '—')}</div>
                    </td>
                    <td style="padding: 10px; color: var(--text); font-size: 13px; max-width: 180px;">${features}</td>
                    <td style="padding: 10px; color: var(--text);">${o.member_count}</td>
                    <td style="padding: 10px; color: var(--text); font-size: 13px; text-transform: capitalize;">${subText}</td>
                    <td style="padding: 10px; color: ${o.status === 'active' ? '#16a34a' : 'var(--danger)'}; text-transform: capitalize;">${esc(o.status)}</td>
                    <td style="padding: 10px;">
                        <div style="display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end;">
                            <button class="status-btn" data-id="${o.id}" data-status="${o.status === 'active' ? 'suspended' : 'active'}" style="font-size: 12px; padding: 6px 10px;">
                                ${o.status === 'active' ? 'Pause' : 'Activate'}
                            </button>
                            <span style="display: inline-flex; gap: 4px; align-items: center;">
                                <input type="number" class="trial-days-input" data-id="${o.id}" min="1" max="365" placeholder="days" style="width: 62px; padding: 6px; font-size: 12px;">
                                <button class="trial-btn" data-id="${o.id}" style="font-size: 12px; padding: 6px 10px;">Set trial</button>
                            </span>
                            <button class="message-btn" data-id="${o.id}" style="font-size: 12px; padding: 6px 10px;">Message</button>
                            <button class="delete-btn" data-id="${o.id}" data-name="${esc(o.name || o.slug)}" style="font-size: 12px; padding: 6px 10px; background: var(--danger);">Delete</button>
                        </div>
                    </td>
                </tr>`;
            }).join('');

            tbody.querySelectorAll('.status-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const { id, status } = e.currentTarget.dataset;
                    e.currentTarget.disabled = true;
                    try {
                        await api(`/api/admin/orgs/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });

            tbody.querySelectorAll('.trial-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const id = e.currentTarget.dataset.id;
                    const input = tbody.querySelector(`.trial-days-input[data-id="${id}"]`);
                    const days = Number(input.value);
                    if (!Number.isInteger(days) || days < 1) return showModal('Enter the number of trial days (1-365)');
                    e.currentTarget.disabled = true;
                    try {
                        const result = await api(`/api/admin/orgs/${id}/trial`, { method: 'POST', body: JSON.stringify({ days }) });
                        await showModal(result.message);
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });

            tbody.querySelectorAll('.message-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const id = e.currentTarget.dataset.id;
                    const org = orgs.find(o => o.id === id);
                    const body = await composeMessageModal(org);
                    if (!body) return;
                    e.currentTarget.disabled = true;
                    try {
                        await api(`/api/admin/orgs/${id}/message`, { method: 'POST', body: JSON.stringify({ body }) });
                        await showModal('Message sent');
                    } catch (error) {
                        await showModal(error.message);
                    }
                    e.currentTarget.disabled = false;
                });
            });

            tbody.querySelectorAll('.delete-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const { id, name } = e.currentTarget.dataset;
                    const confirmed = await showConfirm(`Delete ${esc(name)} permanently? All its members, items, sales, and messages will be removed. This cannot be undone.`, 'Delete company');
                    if (!confirmed) return;
                    e.currentTarget.disabled = true;
                    try {
                        const result = await api(`/api/admin/orgs/${id}/delete`, { method: 'POST' });
                        await showModal(result.message);
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px; color: var(--danger);">${esc(error.message)}</td></tr>`;
        }
    }

    async function loadSettings() {
        try {
            const settings = await api('/api/admin/settings');
            document.getElementById('price-per-feature').value = settings.price_per_feature_member;
            document.getElementById('min-monthly').value = settings.min_monthly;
            document.getElementById('trial-days').value = settings.trial_days;
        } catch (error) {
            await showModal(error.message);
        }
    }

    document.getElementById('pricing-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await api('/api/admin/settings', {
                method: 'POST',
                body: JSON.stringify({
                    price_per_feature_member: Number(document.getElementById('price-per-feature').value),
                    min_monthly: Number(document.getElementById('min-monthly').value),
                    trial_days: Number(document.getElementById('trial-days').value)
                })
            });
            await showModal('Pricing saved');
        } catch (error) {
            await showModal(error.message);
        }
    });

    let pages = [];
    async function loadPages() {
        try {
            pages = await api('/api/admin/pages');
            fillPage();
        } catch (error) {
            await showModal(error.message);
        }
    }

    function fillPage() {
        const slug = document.getElementById('page-slug').value;
        const page = pages.find(p => p.slug === slug);
        document.getElementById('page-title').value = page?.title || '';
        document.getElementById('page-content').value = page?.content || '';
    }

    document.getElementById('page-slug').addEventListener('change', fillPage);

    document.getElementById('pages-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const slug = document.getElementById('page-slug').value;
        const title = document.getElementById('page-title').value.trim();
        const content = document.getElementById('page-content').value;
        try {
            await api(`/api/admin/pages/${slug}`, { method: 'POST', body: JSON.stringify({ title, content }) });
            await showModal('Page saved');
            await loadPages();
        } catch (error) {
            await showModal(error.message);
        }
    });

    await loadOrgs();
    await loadSettings();
    await loadPages();
}
