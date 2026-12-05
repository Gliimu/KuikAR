// team.js
import { state } from '../state.js?v=49';
import { getSidebar } from '../layouts/sidebar.js?v=49';
import { getTopbar } from '../layouts/topbar.js?v=49';
import { supabase } from '../config/supabaseClient.js?v=49';
import { showModal, showConfirm } from '../utils/modal.js?v=49';
import { getFooter } from '../layouts/footer.js?v=49';
import { cached, invalidate } from '../utils/cache.js?v=49';
import { invalidateCategories } from '../utils/categories.js?v=49';

import { BACKEND_URL } from '../config/backend.js?v=49';

const TEAM_TTL = 5 * 60 * 1000;
const teamKey = () => `kuikar:team:${state.organizationId || 'none'}`;
const optionsKey = () => `kuikar:orgoptions:${state.organizationId || 'none'}`;
const orgKey = () => `kuikar:org:${state.organizationId || 'none'}`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ACCESS_LABELS = {
    manager: 'Manager access',
    admin: 'Admin access',
    pos_attendant: 'POS access'
};

const FALLBACK_ROLES = [
    { id: 'fallback-manager', name: 'Manager', access_level: 'manager' },
    { id: 'fallback-admin', name: 'Admin', access_level: 'admin' },
    { id: 'fallback-pos', name: 'POS Attendant', access_level: 'pos_attendant' }
];
const FALLBACK_DEPARTMENTS = ['General'];
const FALLBACK_CATEGORIES = ['food', 'drinks', 'services'];

async function loadOrgOptions(force = false) {
    if (force) invalidate(optionsKey());
    return cached(optionsKey(), TEAM_TTL, async () => {
        const { data, error } = await supabase
            .from('org_options')
            .select('id, kind, name, access_level')
            .order('name');
        if (error) {
            console.error('Error fetching roles/departments:', error);
            return [];
        }
        return data || [];
    });
}

async function backendHeaders() {
    const { data: { session } } = await supabase.auth.getSession();
    return {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
    };
} 

export async function renderTeam(container) {
    const user = state.user || { name: 'Guest', role: 'manager' };
    const [teamData, options, orgSlug] = await Promise.all([
        getTeam(),
        loadOrgOptions(),
        state.organizationId
            ? cached(orgKey(), TEAM_TTL, async () => {
                const { data } = await supabase
                    .from('organizations')
                    .select('slug')
                    .eq('id', state.organizationId)
                    .single();
                return data?.slug || null;
            })
            : Promise.resolve(null)
    ]);

    let team = teamData;
    let roleList = options.filter(o => o.kind === 'role');
    let deptList = options.filter(o => o.kind === 'department');
    let catList = options.filter(o => o.kind === 'category');
    if (roleList.length === 0) roleList = FALLBACK_ROLES;
    if (deptList.length === 0) deptList = FALLBACK_DEPARTMENTS.map((name, i) => ({ id: `fallback-dept-${i}`, name }));
    if (catList.length === 0) catList = FALLBACK_CATEGORIES.map((name, i) => ({ id: `fallback-cat-${i}`, name }));

    async function reloadOptions() {
        options = await loadOrgOptions(true);
        invalidateCategories();
        const roles = options.filter(o => o.kind === 'role');
        const depts = options.filter(o => o.kind === 'department');
        const cats = options.filter(o => o.kind === 'category');
        if (roles.length) roleList = roles;
        if (depts.length) deptList = depts;
        if (cats.length) catList = cats;
        renderOptions();
    }

    function displayUsername(email) {
        const local = (email || '').split('@')[0];
        const prefix = orgSlug ? `${orgSlug}.` : '';
        return prefix && local.startsWith(prefix) ? local.slice(prefix.length) : local;
    }

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('team', user.role, state.subscriptionActive)}
            </aside>
            ${getTopbar('Management')}
            <main class="main-content">
                <div class="two-col">
                    
                    <!-- Add Member Form -->
                    <div class="card" style="height: fit-content;">
                        <h3 style="margin-bottom: 20px;">Add Team Member</h3>
                        <form id="add-member-form" style="display: flex; flex-direction: column; gap: 15px;">
                            <input type="text" id="member-name" placeholder="Full Name" required>
                            <input type="text" id="member-username" placeholder="Username (e.g., tunde)" required>
                            <select id="member-role" required></select>
                            <select id="member-department"></select>
                            <button type="submit">Add Member</button>
                        </form>
                        <p class="muted small" style="margin-top: 12px;">Roles and departments come from your business setup below.</p>
                    </div>

                    <!-- Team Table -->
                    <div class="card">
                        <h3 style="margin-bottom: 20px;">Current Team</h3>
                        <div class="table-wrap">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Name</th>
                                        <th>Username</th>
                                        <th>Role</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="team-table"></tbody>
                            </table>
                        </div>
                    </div>

                    <!-- Roles, Departments & Categories -->
                    <div class="card" style="grid-column: 1 / -1;">
                        <h3 style="margin-bottom: 6px;">Roles, Departments &amp; Categories</h3>
                        <p class="muted small" style="margin-bottom: 20px;">Shape these around your company. Members pick from the first two when added; categories are what Inventory and the POS offer.</p>
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 24px;">
                            <div>
                                <h4 style="margin-bottom: 10px; color: var(--text);">Roles</h4>
                                <div id="roles-list"></div>
                                <form id="add-role-form" style="display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap;">
                                    <input type="text" id="new-role-name" placeholder="New role (e.g. Receptionist)" required style="flex: 1; min-width: 150px;">
                                    <select id="new-role-access">
                                        <option value="pos_attendant">POS access</option>
                                        <option value="admin">Admin access</option>
                                        <option value="manager">Manager access</option>
                                    </select>
                                    <button type="submit">Add</button>
                                </form>
                            </div>
                            <div>
                                <h4 style="margin-bottom: 10px; color: var(--text);">Departments</h4>
                                <div id="departments-list"></div>
                                <form id="add-department-form" style="display: flex; gap: 8px; margin-top: 12px;">
                                    <input type="text" id="new-department-name" placeholder="New department (e.g. Pool)" required style="flex: 1;">
                                    <button type="submit">Add</button>
                                </form>
                            </div>
                            <div>
                                <h4 style="margin-bottom: 10px; color: var(--text);">Item Categories</h4>
                                <div id="categories-list"></div>
                                <form id="add-category-form" style="display: flex; gap: 8px; margin-top: 12px;">
                                    <input type="text" id="new-category-name" placeholder="New category (e.g. Retail)" required style="flex: 1;">
                                    <button type="submit">Add</button>
                                </form>
                            </div>
                        </div>
                    </div>
                </div>
                ${getFooter()}
            </main>
        </div>

        <!-- Edit Modal -->
        <div id="edit-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.5); z-index:50; justify-content:center; align-items:center;">
            <div style="background:var(--card-bg); padding:30px; border-radius:12px; width:400px; box-shadow: 0 10px 15px rgba(0,0,0,0.1);">
                <h3 style="margin-bottom:20px; color:var(--primary);">Edit Team Member</h3>
                <form id="edit-member-form" style="display: flex; flex-direction: column; gap: 15px;">
                    <input type="hidden" id="edit-id">
                    <input type="text" id="edit-name" placeholder="Full Name" required>
                    <select id="edit-role"></select>
                    <select id="edit-department"></select>
                    <div style="display:flex; gap:10px; margin-top:10px;">
                        <button type="submit">Save Changes</button>
                        <button type="button" id="cancel-edit">Cancel</button>
                    </div>
                </form>
            </div>
        </div>
    `;


    document.getElementById('cancel-edit').addEventListener('click', () => {
        document.getElementById('edit-modal').style.display = 'none';
    });

    function roleOptionsHtml(selectedName, fallbackAccess = 'pos_attendant') {
        const entries = roleList.map(r => ({ name: r.name, access: r.access_level }));
        if (selectedName && !entries.some(e => e.name === selectedName)) {
            entries.push({ name: selectedName, access: fallbackAccess });
        }
        return entries.map(e => `
            <option value="${esc(e.name)}" data-access="${esc(e.access)}" ${e.name === selectedName ? 'selected' : ''}>
                ${esc(e.name)} — ${ACCESS_LABELS[e.access] || esc(e.access)}
            </option>
        `).join('');
    }

    function departmentOptionsHtml(selectedName) {
        const names = deptList.map(d => d.name);
        if (selectedName && !names.includes(selectedName)) names.push(selectedName);
        return '<option value="">No department</option>' + names.map(name => `
            <option value="${esc(name)}" ${name === selectedName ? 'selected' : ''}>${esc(name)}</option>
        `).join('');
    }

    function renderOptions() {
        const roleSelect = document.getElementById('member-role');
        const selectedRole = roleSelect.value;
        const selectedAccess = roleSelect.selectedOptions[0]?.dataset.access;
        roleSelect.innerHTML = roleOptionsHtml(selectedRole || roleList[0]?.name, selectedAccess || roleList[0]?.access_level);
        if (selectedRole) roleSelect.value = selectedRole;

        const deptSelect = document.getElementById('member-department');
        const selectedDept = deptSelect.value;
        deptSelect.innerHTML = departmentOptionsHtml(selectedDept);
        if (selectedDept) deptSelect.value = selectedDept;

        const row = (kind, item) => {
            const deletable = !String(item.id).startsWith('fallback-');
            const meta = kind === 'role'
                ? `<span style="font-size: 12px; color: var(--text-muted);">${ACCESS_LABELS[item.access_level] || ''}</span>`
                : '';
            return `
                <div style="display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border);">
                    <span style="color: var(--text);">${esc(item.name)}</span>
                    ${meta}
                    ${deletable ? `<button class="icon-btn option-delete" data-kind="${kind}" data-id="${esc(item.id)}" title="Remove" style="margin-left: auto; color: var(--danger);">&#10005;</button>` : ''}
                </div>
            `;
        };

        document.getElementById('roles-list').innerHTML = roleList.map(r => row('role', r)).join('')
            || '<p style="color: var(--text-muted); font-size: 13px;">No roles yet.</p>';
        document.getElementById('departments-list').innerHTML = deptList.map(d => row('department', d)).join('')
            || '<p style="color: var(--text-muted); font-size: 13px;">No departments yet.</p>';
        document.getElementById('categories-list').innerHTML = catList.map(c => row('category', c)).join('')
            || '<p style="color: var(--text-muted); font-size: 13px;">No categories yet.</p>';

        document.querySelectorAll('.option-delete').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const { kind, id } = e.currentTarget.dataset;
                try {
                    const { error } = await supabase.from('org_options').delete().eq('id', id);
                    if (error) throw error;
                    if (kind === 'role') roleList = roleList.filter(r => r.id !== id);
                    else if (kind === 'department') deptList = deptList.filter(d => d.id !== id);
                    else catList = catList.filter(c => c.id !== id);
                    invalidateCategories();
                    renderOptions();
                } catch (error) {
                    await showModal('Could not remove: ' + error.message);
                }
            });
        });
    }

    document.getElementById('add-role-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('new-role-name').value.trim();
        const access_level = document.getElementById('new-role-access').value;
        if (!name) return;
        try {
            const { error } = await supabase.from('org_options').insert({
                organization_id: state.organizationId,
                kind: 'role',
                name,
                access_level
            });
            if (error) throw error;
            e.target.reset();
            await reloadOptions();
        } catch (error) {
            await showModal(/duplicate|unique/i.test(error.message) ? 'That role already exists.' : 'Could not add role: ' + error.message);
        }
    });

    document.getElementById('add-department-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('new-department-name').value.trim();
        if (!name) return;
        try {
            const { error } = await supabase.from('org_options').insert({
                organization_id: state.organizationId,
                kind: 'department',
                name
            });
            if (error) throw error;
            e.target.reset();
            await reloadOptions();
        } catch (error) {
            await showModal(/duplicate|unique/i.test(error.message) ? 'That department already exists.' : 'Could not add department: ' + error.message);
        }
    });

    document.getElementById('add-category-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('new-category-name').value.trim();
        if (!name) return;
        try {
            const { error } = await supabase.from('org_options').insert({
                organization_id: state.organizationId,
                kind: 'category',
                name
            });
            if (error) throw error;
            e.target.reset();
            await reloadOptions();
        } catch (error) {
            await showModal(/duplicate|unique/i.test(error.message)
                ? 'That category already exists.'
                : /check constraint|org_options_kind_check/i.test(error.message)
                    ? 'Add migration 012 in Supabase first — it lets the business store item categories.'
                    : 'Could not add category: ' + error.message);
        }
    });

    document.getElementById('add-member-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = document.getElementById('member-name').value;
        const username = document.getElementById('member-username').value;
        const roleSelect = document.getElementById('member-role');
        const role = roleSelect.selectedOptions[0]?.dataset.access || 'pos_attendant';
        const job_title = roleSelect.value || null;
        const department = document.getElementById('member-department').value || null;
        
        try {
            const response = await fetch(`${BACKEND_URL}/api/create-user`, {
                method: 'POST',
                headers: await backendHeaders(),
                body: JSON.stringify({ username, full_name: name, role, job_title, department })
            });

            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Failed to create user');
            
            await showModal(result.message);
            team = await getTeam(true);
            renderTable(team);
            e.target.reset();
            renderOptions();
        } catch (error) {
            await showModal('Error adding member: ' + error.message);
        }
    });

    document.getElementById('edit-member-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('edit-id').value;
        const name = document.getElementById('edit-name').value;
        const roleSelect = document.getElementById('edit-role');
        const role = roleSelect.selectedOptions[0]?.dataset.access || 'pos_attendant';
        const job_title = roleSelect.value || null;
        const department = document.getElementById('edit-department').value || null;

        try {
            let { error } = await supabase
                .from('profiles')
                .update({ full_name: name, role, job_title, department })
                .eq('id', id);
            if (error && /does not exist|Could not find/i.test(error.message)) {
                ({ error } = await supabase
                    .from('profiles')
                    .update({ full_name: name, role })
                    .eq('id', id));
            }

            if (error) throw error;

            await showModal('User updated successfully!');
            document.getElementById('edit-modal').style.display = 'none';
            team = await getTeam(true);
            renderTable(team);
        } catch (error) {
            await showModal('Error updating user: ' + error.message);
        }
    });

    function renderTable(teamArray) {
        const tbody = document.getElementById('team-table');
        if (teamArray.length === 0) {
            tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:20px; color:var(--text-muted);">No team members added yet</td></tr>';
            return;
        }
        
        const editIcon = `<svg width="16" height="16" fill="none" stroke="var(--primary)" stroke-width="2" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`;
        const resetIcon = `<svg width="16" height="16" fill="none" stroke="#f59e0b" stroke-width="2" viewBox="0 0 24 24"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 6.5m0 0l3 3L22 6l-3-3m-3.5 3.5L19 9"></path></svg>`;
        const deleteIcon = `<svg width="16" height="16" fill="none" stroke="var(--danger)" stroke-width="2" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>`;
        
        tbody.innerHTML = teamArray.map(m => `
            <tr style="border-bottom: 1px solid var(--border);">
                <td style="padding: 10px; color: var(--text);">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        ${m.avatar_url
                            ? `<img src="${m.avatar_url}" alt="" style="width: 30px; height: 30px; border-radius: 50%; object-fit: cover;">`
                            : `<span style="width: 30px; height: 30px; border-radius: 50%; background: var(--bg); border: 1px solid var(--border); display: inline-flex; align-items: center; justify-content: center; font-size: 12px; color: var(--text-muted);">${(m.full_name || '?').charAt(0).toUpperCase()}</span>`}
                        ${m.full_name || 'N/A'}
                    </div>
                </td>
                <td style="padding: 10px; color: var(--text);">${displayUsername(m.email)}</td>
                <td style="padding: 10px; color: var(--text);">
                    ${m.job_title
                        ? `<div>${esc(m.job_title)}</div>`
                        : `<div style="text-transform: capitalize;">${m.role.replace('_', ' ')}</div>`}
                    ${m.department ? `<div style="font-size: 12px; color: var(--text-muted);">${esc(m.department)}</div>` : ''}
                </td>
                <td style="padding: 10px; text-align: right; white-space: nowrap;">
                    <button class="icon-btn edit-btn" data-id="${m.id}" title="Edit User" style="display: inline-flex; vertical-align: middle; margin-right: 5px;">${editIcon}</button>
                    <button class="icon-btn reset-btn" data-id="${m.id}" title="Reset Password" style="display: inline-flex; vertical-align: middle; margin-right: 5px;">${resetIcon}</button>
                    <button class="icon-btn delete-btn" data-id="${m.id}" title="Delete User" style="display: inline-flex; vertical-align: middle;">${deleteIcon}</button>
                </td>
            </tr>
        `).join('');

        document.querySelectorAll('.delete-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const member = team.find(m => m.id === id);
                await showDeletePasswordModal(member, id);
            });
        });

        document.querySelectorAll('.reset-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                if(await showConfirm('Give this member a new password? It is shown once, and they choose their own the next time they sign in.')) {
                    try {
                        const response = await fetch(`${BACKEND_URL}/api/reset-password`, {
                            method: 'POST',
                            headers: await backendHeaders(),
                            body: JSON.stringify({ user_id: id })
                        });
                        const result = await response.json();
                        if (!response.ok) throw new Error(result.error);
                        await showModal(result.message);
                    } catch (err) {
                        await showModal('Error resetting password: ' + err.message);
                    }
                }
            });
        });

        document.querySelectorAll('.edit-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const id = e.currentTarget.dataset.id;
                const member = team.find(m => m.id === id);
                
                document.getElementById('edit-id').value = member.id;
                document.getElementById('edit-name').value = member.full_name || '';
                document.getElementById('edit-role').innerHTML = roleOptionsHtml(member.job_title, member.role);
                document.getElementById('edit-department').innerHTML = departmentOptionsHtml(member.department);
                
                document.getElementById('edit-modal').style.display = 'flex';
            });
        });
    }

    async function showDeletePasswordModal(member, userId) {
        const { data: { session } } = await supabase.auth.getSession();
        const managerEmail = session?.user?.email;
        
        const overlay = document.createElement('div');
        overlay.id = 'delete-password-modal';
        overlay.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0, 0, 0, 0.6); z-index: 10000;
            display: flex; justify-content: center; align-items: center;
        `;

        overlay.innerHTML = `
            <div style="background: var(--card-bg); padding: 30px; border-radius: 12px; width: 420px; max-width: 90%; position: relative; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.3);">
                <button id="cancel-delete" class="dialog-close" style="position: absolute; top: 15px; right: 15px; background: transparent; border: none; cursor: pointer; padding: 5px;">
                    <svg width="20" height="20" fill="none" stroke="var(--text-muted)" stroke-width="2" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
                <div style="text-align: center;">
                    <div style="width: 60px; height: 60px; background: var(--danger); border-radius: 50%; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px;">
                        <svg width="30" height="30" fill="none" stroke="white" stroke-width="2" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                    </div>
                    <h3 style="color: var(--text); margin: 0 0 10px 0; font-size: 20px;">Delete User</h3>
                    <p style="color: var(--text); font-size: 14px; margin-bottom: 20px;">
                        You are about to delete <strong>${member.full_name || 'this user'}</strong>.<br>
                        This action cannot be undone.
                    </p>
                    <p style="color: var(--text-muted); font-size: 13px; margin-bottom: 15px;">Enter your password to confirm:</p>
                    <input type="password" id="delete-confirm-password" placeholder="Your password" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 15px; background: var(--bg); color: var(--text); margin-bottom: 15px;">
                    <p id="delete-error" style="color: var(--danger); font-size: 13px; margin-bottom: 10px; display: none;"></p>
                    <div style="display: flex; gap: 10px;">
                        <button id="cancel-delete-btn" class="dialog-btn" style="flex: 1; padding: 12px; background: #6b7280; color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold; font-size: 15px;">Cancel</button>
                        <button id="confirm-delete-btn" class="dialog-btn" style="flex: 1; padding: 12px; background: var(--danger); color: white; border: none; border-radius: 8px; cursor: pointer; font-weight: bold; font-size: 15px;">Delete</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(overlay);
        document.getElementById('delete-confirm-password').focus();

        document.getElementById('cancel-delete').addEventListener('click', () => overlay.remove());
        document.getElementById('cancel-delete-btn').addEventListener('click', () => overlay.remove());
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.remove();
        });

        document.getElementById('confirm-delete-btn').addEventListener('click', async () => {
            const password = document.getElementById('delete-confirm-password').value;
            const errorEl = document.getElementById('delete-error');
            
            if (!password) {
                errorEl.textContent = 'Please enter your password';
                errorEl.style.display = 'block';
                return;
            }

            try {
                // Verify password by signing in
                const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
                    email: managerEmail,
                    password: password
                });

                if (signInError) {
                    errorEl.textContent = 'Incorrect password';
                    errorEl.style.display = 'block';
                    return;
                }

                // Password correct, now delete the user via backend
                const response = await fetch(`${BACKEND_URL}/api/delete-user`, {
                    method: 'POST',
                    headers: await backendHeaders(),
                    body: JSON.stringify({ 
                        user_id: userId, 
                        manager_password: password 
                    })
                });

                const result = await response.json();
                
                if (!response.ok) throw new Error(result.error);

                overlay.remove();
                await showModal('User deleted successfully!');
                team = await getTeam(true);
                renderTable(team);

            } catch (error) {
                errorEl.textContent = error.message;
                errorEl.style.display = 'block';
            }
        });

        document.getElementById('delete-confirm-password').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                document.getElementById('confirm-delete-btn').click();
            }
        });
    }

    renderOptions();
    renderTable(team);
}

async function getTeam(force = false) {
    if (force) invalidate(teamKey());
    return cached(teamKey(), TEAM_TTL, async () => {
        const { data, error } = await supabase
            .from('profiles')
            .select('id, full_name, email, role, job_title, department, avatar_url, created_at')
            .order('created_at', { ascending: true });

        if (error) {
            console.error('Error fetching team:', error);
            return [];
        }
        return data || [];
    });
}
