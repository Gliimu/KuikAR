// admin.js
import { state, clearUser } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { supabase } from '../config/supabaseClient.js';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

async function authHeaders() {
    const { data: { session } } = await supabase.auth.getSession();
    return {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
    };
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
                    <span>${user.name}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">
                <div style="background: var(--card-bg); padding: 20px; border-radius: 8px;">
                    <h3 style="margin-bottom: 20px; color: var(--text);">Organizations</h3>
                    <table style="width: 100%; border-collapse: collapse;">
                        <thead>
                            <tr style="text-align: left; border-bottom: 2px solid var(--border);">
                                <th style="padding: 10px; color: var(--text);">Business</th>
                                <th style="padding: 10px; color: var(--text);">Slug</th>
                                <th style="padding: 10px; color: var(--text);">Plan</th>
                                <th style="padding: 10px; color: var(--text);">Status</th>
                                <th style="padding: 10px; color: var(--text);">Members</th>
                                <th style="padding: 10px; color: var(--text); text-align: right;">Actions</th>
                            </tr>
                        </thead>
                        <tbody id="orgs-table"></tbody>
                    </table>
                </div>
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
            const response = await fetch(`${BACKEND_URL}/api/admin/orgs`, { headers: await authHeaders() });
            const orgs = await response.json();
            if (!response.ok) throw new Error(orgs.error || 'Failed to load organizations');

            tbody.innerHTML = orgs.map(o => `
                <tr style="border-bottom: 1px solid var(--border);">
                    <td style="padding: 10px; color: var(--text);">${o.name || `Business ${o.code || ''}`}</td>
                    <td style="padding: 10px; color: var(--text-muted);">${o.slug}<br><span style="font-size: 12px;">#${o.code || '—'}</span></td>
                    <td style="padding: 10px; color: var(--text); text-transform: capitalize;">${o.plan}</td>
                    <td style="padding: 10px; color: ${o.status === 'active' ? '#16a34a' : 'var(--danger)'}; text-transform: capitalize;">${o.status}</td>
                    <td style="padding: 10px; color: var(--text);">${o.member_count}</td>
                    <td style="padding: 10px; text-align: right;">
                        <button class="status-btn" data-id="${o.id}" data-status="${o.status === 'active' ? 'suspended' : 'active'}">
                            ${o.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                    </td>
                </tr>
            `).join('');

            document.querySelectorAll('.status-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const { id, status } = e.currentTarget.dataset;
                    e.currentTarget.disabled = true;
                    const response = await fetch(`${BACKEND_URL}/api/admin/orgs/${id}/status`, {
                        method: 'POST',
                        headers: await authHeaders(),
                        body: JSON.stringify({ status })
                    });
                    if (response.ok) await loadOrgs();
                    else e.currentTarget.disabled = false;
                });
            });
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px; color: var(--danger);">${error.message}</td></tr>`;
        }
    }

    await loadOrgs();
}