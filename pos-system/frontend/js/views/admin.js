// admin.js
// Platform console: companies, per-company team management, support queries,
// pricing and the footer/page editor.
import { state } from '../state.js?v=14';
import { getConsoleSidebar } from '../layouts/sidebar.js?v=14';
import { getTopbar } from '../layouts/topbar.js?v=14';
import { supabase } from '../config/supabaseClient.js?v=14';
import { showModal, showConfirm } from '../utils/modal.js?v=14';
import { getFooter } from '../layouts/footer.js?v=14';
import { invalidate } from '../utils/cache.js?v=14';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FEATURE_LABELS = {
    analytics: 'Analytics',
    pos: 'Point of Sale',
    inventory: 'Inventory',
    management: 'Management',
    forum: 'Forum',
    port: 'Port'
};

const ROLE_OPTIONS = [
    { value: 'manager', label: 'Manager' },
    { value: 'admin', label: 'Admin' },
    { value: 'pos_attendant', label: 'POS Attendant' }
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
        overlay.className = 'modal-overlay';
        overlay.innerHTML = `
            <div class="modal-card">
                <h3 style="margin-bottom: 6px;">Message ${esc(org.name || 'Business ' + (org.code || ''))}</h3>
                <p class="muted" style="font-size: 13px; margin-bottom: 12px;">Managers see this on their Usage page.</p>
                <textarea id="admin-message-body" rows="6" maxlength="2000" placeholder="Type your message..."></textarea>
                <div class="modal-actions">
                    <button class="btn ghost" id="admin-message-cancel">Cancel</button>
                    <button class="btn primary" id="admin-message-send">Send</button>
                </div>
            </div>`;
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

const TABS = [
    { key: 'companies', label: 'Companies' },
    { key: 'team', label: 'Team' },
    { key: 'messages', label: 'Messages' },
    { key: 'queries', label: 'Queries' },
    { key: 'pricing', label: 'Pricing' },
    { key: 'pages', label: 'Pages & Footer' }
];

let threadPolling = null;
// The sidebar owns section switching; remembered so a re-render keeps the place.
let activeSection = 'companies';

function stopThreadPolling() {
    if (threadPolling) {
        clearInterval(threadPolling);
        threadPolling = null;
    }
}

window.addEventListener('hashchange', stopThreadPolling);

export async function renderAdmin(container) {
    const allowed = await isPlatformAdmin();

    if (!allowed) {
        container.innerHTML = `
            <div class="login-container">
                <div class="login-card" style="text-align: center;">
                    <h1>Not authorized</h1>
                    <p class="muted" style="margin: 15px 0 25px;">This area is for platform administrators.</p>
                    <a href="#dashboard" style="color: var(--primary);">Back to dashboard</a>
                </div>
            </div>
        `;
        return;
    }

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">${getConsoleSidebar(activeSection, TABS)}</aside>
            ${getTopbar('Platform Console')}
            <main class="main-content">
                <p class="muted" style="margin-bottom: 18px;">Manage every business, its team, the support inbox and public pages.</p>

                <!-- Panel switching is driven from the console sidebar. -->
                <nav class="seg-tabs" id="admin-tabs" hidden>
                    ${TABS.map((t, i) => `<button class="seg-btn ${i === 0 ? 'active' : ''}" data-tab="${t.key}">${t.label}</button>`).join('')}
                </nav>

                <section class="admin-panel" data-panel="companies">
                    <div class="card">
                        <div class="card-head">
                            <h3>Companies</h3>
                            <button class="btn ghost sm" id="refresh-orgs">Refresh</button>
                        </div>
                        <div class="table-wrap">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Business</th>
                                        <th>Features</th>
                                        <th>Members</th>
                                        <th>Subscription</th>
                                        <th>Status</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="orgs-table"></tbody>
                            </table>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="team">
                    <div class="two-col">
                        <div class="card">
                            <h3 style="margin-bottom: 16px;">Add team member</h3>
                            <form id="admin-member-form" class="stack-form">
                                <label>Business<select id="member-org" required></select></label>
                                <label>Full name<input type="text" id="member-name" placeholder="e.g. Ada Obi" required></label>
                                <label>Username<input type="text" id="member-username" placeholder="e.g. ada" required></label>
                                <label>Role
                                    <select id="member-role">
                                        ${ROLE_OPTIONS.map(r => `<option value="${r.value}">${r.label}</option>`).join('')}
                                    </select>
                                </label>
                                <label>Job title (optional)<input type="text" id="member-title" placeholder="e.g. Cashier"></label>
                                <label>Department (optional)<input type="text" id="member-department" placeholder="e.g. Bar"></label>
                                <button type="submit" class="btn primary">Add member</button>
                            </form>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">New members sign in with the business code, their username and the default password.</p>
                        </div>
                        <div class="card">
                            <div class="card-head">
                                <h3>Team members</h3>
                                <button class="btn ghost sm" id="refresh-members">Refresh</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Name</th>
                                            <th>Username</th>
                                            <th>Role</th>
                                            <th>Department</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="members-table"></tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="messages">
                    <div class="two-col">
                        <div class="card">
                            <div class="card-head">
                                <h3>Conversations</h3>
                                <button class="btn ghost sm" id="refresh-threads">Refresh</button>
                            </div>
                            <div id="threads-list" class="thread-list"><p class="muted">Loading...</p></div>
                        </div>
                        <div class="card">
                            <div class="card-head">
                                <h3 id="thread-title">Select a business</h3>
                                <button class="btn ghost sm" id="thread-refresh" style="display: none;">Refresh</button>
                            </div>
                            <div id="thread-view">
                                <p class="muted">Pick a conversation on the left to read and reply.</p>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="queries">
                    <div class="card">
                        <div class="card-head">
                            <h3>Support queries</h3>
                            <button class="btn ghost sm" id="refresh-queries">Refresh</button>
                        </div>
                        <div id="queries-list" class="query-list"></div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="pricing">
                    <div class="card">
                        <h3 style="margin-bottom: 15px;">Pricing settings</h3>
                        <form id="pricing-form" class="inline-form">
                            <label>Basic feature price (₦ per member)
                                <input type="number" id="price-per-feature" min="1" style="width: 170px;">
                            </label>
                            <label>Add-on price (₦ per member)
                                <input type="number" id="price-per-addon" min="1" style="width: 170px;">
                            </label>
                            <label>Minimum monthly bill (₦)
                                <input type="number" id="min-monthly" min="1" style="width: 170px;">
                            </label>
                            <label>Default trial (days)
                                <input type="number" id="trial-days" min="1" style="width: 120px;">
                            </label>
                            <button type="submit" class="btn primary">Save pricing</button>
                        </form>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="pages">
                    <div class="two-col">
                        <div class="card">
                            <h3 style="margin-bottom: 16px;">Edit page</h3>
                            <form id="pages-form" class="stack-form">
                                <label>Page<select id="page-slug"></select></label>
                                <label>Title<input type="text" id="page-title" placeholder="Page title"></label>
                                <label style="flex-direction: row; align-items: center; gap: 8px;">
                                    <input type="checkbox" id="page-footer" style="width: auto;"> Show link in footer
                                </label>
                                <label>Footer order<input type="number" id="page-order" min="0" style="width: 120px;"></label>
                                <label>Content<textarea id="page-content" rows="14" placeholder="Page content"></textarea></label>
                                <button type="submit" class="btn primary">Save page</button>
                            </form>
                        </div>
                        <div class="card">
                            <h3 style="margin-bottom: 16px;">Add a new page</h3>
                            <form id="new-page-form" class="stack-form">
                                <label>Address (slug)<input type="text" id="new-page-slug" placeholder="e.g. faq" required></label>
                                <label>Title<input type="text" id="new-page-title" placeholder="e.g. Frequently Asked Questions" required></label>
                                <label style="flex-direction: row; align-items: center; gap: 8px;">
                                    <input type="checkbox" id="new-page-footer" checked style="width: auto;"> Show link in footer
                                </label>
                                <button type="submit" class="btn primary">Create page</button>
                            </form>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">Pages appear in the footer for every business. The link opens at <code>#page/&lt;slug&gt;</code>.</p>
                        </div>
                    </div>
                </section>

                ${getFooter()}
            </main>
        </div>
    `;


    // Tabs
    const tabs = document.getElementById('admin-tabs');
    tabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        document.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.admin-panel').forEach(p => {
            p.classList.toggle('hidden', p.dataset.panel !== btn.dataset.tab);
        });
        if (btn.dataset.tab !== 'messages') stopThreadPolling();
        if (btn.dataset.tab === 'messages') {
            loadThreads();
            if (activeThreadOrg) openThread(activeThreadOrg);
        }
    });

    function showTab(key) {
        const btn = tabs.querySelector(`.seg-btn[data-tab="${key}"]`);
        if (btn) btn.click();
    }

    // The console sidebar is the section picker; the hidden tab strip does the
    // panel work so both entry points stay in sync.
    document.querySelectorAll('.admin-nav').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            activeSection = link.dataset.tab;
            document.querySelectorAll('.admin-nav').forEach(n => n.classList.toggle('active', n === link));
            showTab(link.dataset.tab);
        });
    });

    if (activeSection !== 'companies') showTab(activeSection);

    let orgs = [];

    async function loadOrgs() {
        const tbody = document.getElementById('orgs-table');
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';

        try {
            orgs = await api('/api/admin/orgs');
            fillOrgSelects();
            tbody.innerHTML = orgs.map(o => {
                const sub = o.subscription;
                const subText = sub
                    ? `${esc(sub.plan || '')} · ${esc(sub.status || '')}${sub.trial_end_date && sub.status === 'trial' ? ` (trial ends ${new Date(sub.trial_end_date).toLocaleDateString()})` : ''}`
                    : 'No subscription';
                const features = (o.enabled_features || []).map(f => FEATURE_LABELS[f]).filter(Boolean).join(', ') || '—';
                return `
                <tr>
                    <td>
                        ${esc(o.name || `Business ${o.code || ''}`)}
                        <div class="muted small">${esc(o.slug)} · #${esc(o.code || '—')}</div>
                    </td>
                    <td class="small">${features}</td>
                    <td>${o.member_count}</td>
                    <td class="small" style="text-transform: capitalize;">${subText}</td>
                    <td><span class="badge ${o.status === 'active' ? 'ok' : 'off'}">${esc(o.status)}</span></td>
                    <td>
                        <div class="row-actions">
                            <button class="btn ghost sm team-btn" data-id="${o.id}">Team</button>
                            <button class="btn ghost sm status-btn" data-id="${o.id}" data-status="${o.status === 'active' ? 'suspended' : 'active'}">
                                ${o.status === 'active' ? 'Pause' : 'Activate'}
                            </button>
                            <span class="inline-group">
                                <input type="number" class="trial-days-input" data-id="${o.id}" min="1" max="365" placeholder="days" style="width: 64px;">
                                <button class="btn ghost sm trial-btn" data-id="${o.id}">Trial</button>
                            </span>
                            <button class="btn ghost sm message-btn" data-id="${o.id}">Message</button>
                            <button class="btn danger sm delete-btn" data-id="${o.id}" data-name="${esc(o.name || o.slug)}">Delete</button>
                        </div>
                    </td>
                </tr>`;
            }).join('');

            tbody.querySelectorAll('.team-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    document.getElementById('member-org').value = e.currentTarget.dataset.id;
                    showTab('team');
                    loadMembers();
                });
            });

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
                    const confirmed = await showConfirm(`Delete ${name} permanently? All its members, items, sales, and messages will be removed. This cannot be undone.`, 'Delete company');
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

    function fillOrgSelects() {
        const options = orgs.map(o => `<option value="${o.id}">${esc(o.name || `Business ${o.code || ''}`)}${o.code ? ` · #${esc(o.code)}` : ''}</option>`).join('');
        const memberOrg = document.getElementById('member-org');
        const current = memberOrg.value;
        memberOrg.innerHTML = options;
        if (current) memberOrg.value = current;
    }

    async function loadMembers() {
        const orgId = document.getElementById('member-org').value;
        const tbody = document.getElementById('members-table');
        if (!orgId) {
            tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">Create a company first.</td></tr>';
            return;
        }
        tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const members = await api(`/api/admin/orgs/${orgId}/members`);
            const orgSlug = orgs.find(o => o.id === orgId)?.slug || '';
            const usernameOf = (email) => {
                const local = (email || '').split('@')[0];
                return orgSlug && local.startsWith(`${orgSlug}.`) ? local.slice(orgSlug.length + 1) : local;
            };
            if (!members.length) {
                tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">No members yet.</td></tr>';
                return;
            }
            tbody.innerHTML = members.map(m => {
                const username = usernameOf(m.email);
                return `
                <tr>
                    <td>
                        <div class="member-name">
                            <span class="avatar-dot">${esc((m.full_name || '?').charAt(0).toUpperCase())}</span>
                            ${esc(m.full_name || 'N/A')}
                            ${m.job_title ? `<span class="muted small">· ${esc(m.job_title)}</span>` : ''}
                        </div>
                    </td>
                    <td class="small">${esc(username)}</td>
                    <td>
                        <select class="role-select" data-id="${m.id}" style="width: auto; padding: 6px 10px; font-size: 13px;">
                            ${ROLE_OPTIONS.map(r => `<option value="${r.value}" ${m.role === r.value ? 'selected' : ''}>${r.label}</option>`).join('')}
                        </select>
                    </td>
                    <td class="small">${esc(m.department || '—')}</td>
                    <td style="text-align: right;">
                        <button class="btn danger sm member-delete" data-id="${m.id}" data-name="${esc(m.full_name || 'member')}">Delete</button>
                    </td>
                </tr>`;
            }).join('');

            tbody.querySelectorAll('.role-select').forEach(select => {
                select.addEventListener('change', async (e) => {
                    const id = e.currentTarget.dataset.id;
                    const role = e.currentTarget.value;
                    e.currentTarget.disabled = true;
                    try {
                        await api(`/api/admin/members/${id}`, { method: 'POST', body: JSON.stringify({ role }) });
                        showModal('Role updated');
                    } catch (error) {
                        await showModal(error.message);
                    }
                    e.currentTarget.disabled = false;
                });
            });

            tbody.querySelectorAll('.member-delete').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const { id, name } = e.currentTarget.dataset;
                    const confirmed = await showConfirm(`Delete ${name} from this business? They will no longer be able to sign in.`, 'Delete member');
                    if (!confirmed) return;
                    e.currentTarget.disabled = true;
                    try {
                        const result = await api(`/api/admin/members/${id}/delete`, { method: 'POST' });
                        await showModal(result.message);
                        await loadMembers();
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 20px; color: var(--danger);">${esc(error.message)}</td></tr>`;
        }
    }

    document.getElementById('member-org').addEventListener('change', loadMembers);
    document.getElementById('refresh-members').addEventListener('click', loadMembers);
    document.getElementById('refresh-orgs').addEventListener('click', loadOrgs);

    document.getElementById('admin-member-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const orgId = document.getElementById('member-org').value;
        if (!orgId) return showModal('Add a company first');
        const button = e.target.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const result = await api(`/api/admin/orgs/${orgId}/members`, {
                method: 'POST',
                body: JSON.stringify({
                    username: document.getElementById('member-username').value.trim(),
                    full_name: document.getElementById('member-name').value.trim(),
                    role: document.getElementById('member-role').value,
                    job_title: document.getElementById('member-title').value.trim(),
                    department: document.getElementById('member-department').value.trim()
                })
            });
            await showModal(result.message);
            e.target.reset();
            fillOrgSelects();
            document.getElementById('member-org').value = orgId;
            await loadMembers();
            await loadOrgs();
        } catch (error) {
            await showModal(error.message);
        }
        button.disabled = false;
    });

    async function loadQueries() {
        const list = document.getElementById('queries-list');
        list.innerHTML = '<p class="muted">Loading...</p>';
        try {
            const queries = await api('/api/admin/queries');
            if (!queries.length) {
                list.innerHTML = '<p class="muted">No queries yet.</p>';
                return;
            }
            list.innerHTML = queries.map(q => {
                const org = q.organizations;
                const orgLabel = org ? (org.name || org.slug) : 'Not signed in';
                return `
                <article class="query ${q.read_at ? 'read' : 'unread'}">
                    <div class="query-head">
                        <div>
                            <strong>${esc(q.name)}</strong>
                            <span class="muted small">· ${esc(orgLabel)}</span>
                            ${q.contact ? `<span class="muted small">· ${esc(q.contact)}</span>` : ''}
                        </div>
                        <span class="muted small">${new Date(q.created_at).toLocaleString()}</span>
                    </div>
                    <p class="query-body">${esc(q.message)}</p>
                    <div class="row-actions">
                        ${q.read_at ? '' : `<button class="btn ghost sm query-read" data-id="${q.id}">Mark read</button>`}
                        <button class="btn danger sm query-delete" data-id="${q.id}">Delete</button>
                    </div>
                </article>`;
            }).join('');

            list.querySelectorAll('.query-read').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    try {
                        await api(`/api/admin/queries/${e.currentTarget.dataset.id}/read`, { method: 'POST' });
                        await loadQueries();
                    } catch (error) {
                        await showModal(error.message);
                    }
                });
            });
            list.querySelectorAll('.query-delete').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    if (!(await showConfirm('Delete this query?', 'Delete query'))) return;
                    try {
                        await api(`/api/admin/queries/${e.currentTarget.dataset.id}/delete`, { method: 'POST' });
                        await loadQueries();
                    } catch (error) {
                        await showModal(error.message);
                    }
                });
            });
        } catch (error) {
            list.innerHTML = `<p style="color: var(--danger);">${esc(error.message)}</p>`;
        }
    }
    document.getElementById('refresh-queries').addEventListener('click', loadQueries);

    let activeThreadOrg = null;

    function threadChatRow(message, mine) {
        const when = new Date(message.created_at).toLocaleString([], {
            day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
        });
        return `
            <div class="chat-row ${mine ? 'mine' : ''}">
                <div class="chat-bubble">${esc(message.body)}</div>
                <div class="chat-meta">${esc(mine ? 'You' : (message.sender_name || 'Business'))} · ${when}</div>
            </div>`;
    }

    async function loadThreads() {
        const list = document.getElementById('threads-list');
        if (!list) return;
        try {
            const threads = await api('/api/admin/support/threads');
            if (!threads.length) {
                list.innerHTML = '<p class="muted">No conversations yet. Managers start one from their Support page.</p>';
                return;
            }
            list.innerHTML = threads.map(t => `
                <button type="button" class="thread-item ${activeThreadOrg === t.organization_id ? 'active' : ''}" data-id="${t.organization_id}">
                    <span style="display: flex; justify-content: space-between; gap: 8px; align-items: center;">
                        <strong>${esc(t.name)}</strong>
                        ${t.unread ? `<span class="thread-unread">${t.unread}</span>` : ''}
                    </span>
                    <span class="muted small">${t.last_sender === 'platform' ? 'You: ' : ''}${esc(String(t.last_body || '').slice(0, 48))}</span>
                    <span class="muted small">${new Date(t.last_at).toLocaleString()}</span>
                </button>`).join('');
            list.querySelectorAll('.thread-item').forEach(btn => {
                btn.addEventListener('click', () => openThread(btn.dataset.id));
            });
        } catch (error) {
            list.innerHTML = `<p style="color: var(--danger);">${esc(error.message)}</p>`;
        }
    }

    async function openThread(orgId) {
        activeThreadOrg = orgId;
        stopThreadPolling();
        document.querySelectorAll('.thread-item').forEach(b => b.classList.toggle('active', b.dataset.id === orgId));
        const view = document.getElementById('thread-view');
        document.getElementById('thread-refresh').style.display = 'inline-flex';
        view.innerHTML = '<p class="muted">Loading...</p>';
        try {
            const data = await api(`/api/support/thread?org=${encodeURIComponent(orgId)}`);
            if (activeThreadOrg !== orgId || !document.getElementById('thread-view')) return;
            document.getElementById('thread-title').innerText = data.organization?.name || 'Conversation';
            renderThread(data.messages || []);
            loadThreads();
        } catch (error) {
            view.innerHTML = `<p style="color: var(--danger);">${esc(error.message)}</p>`;
        }
    }

    function renderThread(messages) {
        const view = document.getElementById('thread-view');
        view.innerHTML = `
            <div id="admin-chat-log" class="chat-log">
                ${messages.length
                    ? messages.map(m => threadChatRow(m, m.sender_role === 'platform')).join('')
                    : '<p class="muted">No messages yet.</p>'}
            </div>
            <form id="thread-reply-form" class="chat-compose">
                <textarea id="thread-reply-input" rows="2" maxlength="4000" placeholder="Reply to this business..." required></textarea>
                <button type="submit" class="btn primary">Send</button>
            </form>`;

        const log = document.getElementById('admin-chat-log');
        log.scrollTop = log.scrollHeight;

        document.getElementById('thread-reply-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const input = document.getElementById('thread-reply-input');
            const body = input.value.trim();
            if (!body || !activeThreadOrg) return;
            const button = e.target.querySelector('button[type="submit"]');
            button.disabled = true;
            try {
                await api('/api/support/messages', {
                    method: 'POST',
                    body: JSON.stringify({ org: activeThreadOrg, body })
                });
                await openThread(activeThreadOrg);
            } catch (error) {
                await showModal(error.message);
                button.disabled = false;
            }
        });

        threadPolling = setInterval(async () => {
            const panel = document.querySelector('[data-panel="messages"]');
            const input = document.getElementById('thread-reply-input');
            if (!panel || panel.classList.contains('hidden') || !activeThreadOrg) return;
            if (input && input.value.trim()) return;
            try {
                const data = await api(`/api/support/thread?org=${encodeURIComponent(activeThreadOrg)}`);
                const logNow = document.getElementById('admin-chat-log');
                if (!logNow) return;
                logNow.innerHTML = (data.messages || []).length
                    ? data.messages.map(m => threadChatRow(m, m.sender_role === 'platform')).join('')
                    : '<p class="muted">No messages yet.</p>';
                logNow.scrollTop = logNow.scrollHeight;
            } catch {
                /* transient network error */
            }
        }, 15000);
    }

    document.getElementById('refresh-threads').addEventListener('click', loadThreads);
    document.getElementById('thread-refresh').addEventListener('click', () => {
        if (activeThreadOrg) openThread(activeThreadOrg);
    });

    async function loadSettings() {
        try {
            const settings = await api('/api/admin/settings');
            document.getElementById('price-per-feature').value = settings.price_per_feature_member;
            document.getElementById('price-per-addon').value = settings.price_per_addon_member;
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
                    price_per_addon_member: Number(document.getElementById('price-per-addon').value),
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
            fillPageSelect();
            fillPage();
        } catch (error) {
            await showModal(error.message);
        }
    }

    function fillPageSelect() {
        const select = document.getElementById('page-slug');
        const current = select.value;
        select.innerHTML = pages.map(p => `<option value="${p.slug}">${esc(p.title)} (${esc(p.slug)})</option>`).join('');
        if (current && pages.some(p => p.slug === current)) select.value = current;
    }

    function fillPage() {
        const slug = document.getElementById('page-slug').value;
        const page = pages.find(p => p.slug === slug);
        document.getElementById('page-title').value = page?.title || '';
        document.getElementById('page-content').value = page?.content || '';
        document.getElementById('page-footer').checked = page?.in_footer !== false;
        document.getElementById('page-order').value = page?.sort_order ?? 100;
    }

    document.getElementById('page-slug').addEventListener('change', fillPage);

    document.getElementById('pages-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const slug = document.getElementById('page-slug').value;
        if (!slug) return;
        const title = document.getElementById('page-title').value.trim();
        const content = document.getElementById('page-content').value;
        try {
            await api(`/api/admin/pages/${slug}`, {
                method: 'POST',
                body: JSON.stringify({
                    title,
                    content,
                    in_footer: document.getElementById('page-footer').checked,
                    sort_order: Number(document.getElementById('page-order').value) || 100
                })
            });
            invalidate('kuikar:page:');
            invalidate('kuikar:footer');
            await showModal('Page saved');
            await loadPages();
        } catch (error) {
            await showModal(error.message);
        }
    });

    document.getElementById('new-page-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const created = await api('/api/admin/pages', {
                method: 'POST',
                body: JSON.stringify({
                    slug: document.getElementById('new-page-slug').value.trim(),
                    title: document.getElementById('new-page-title').value.trim(),
                    content: '',
                    in_footer: document.getElementById('new-page-footer').checked
                })
            });
            e.target.reset();
            invalidate('kuikar:page:');
            invalidate('kuikar:footer');
            await showModal('Page created');
            await loadPages();
            document.getElementById('page-slug').value = created.slug;
            fillPage();
        } catch (error) {
            await showModal(error.message);
        }
    });

    await loadOrgs();
    await Promise.all([loadMembers(), loadSettings(), loadPages(), loadQueries(), loadThreads()]);
}
