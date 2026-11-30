// settings.js
import { state, clearUser, setOrganization } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { supabase } from '../config/supabaseClient.js';
import { showModal } from '../utils/modal.js';
import { brandingOf, applyBranding } from '../utils/theme.js';
import { getFooter } from '../layouts/footer.js';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FEATURE_OPTIONS = [
    { key: 'analytics', label: 'Analytics', group: 'Basic' },
    { key: 'pos', label: 'Point of Sale', group: 'Basic' },
    { key: 'inventory', label: 'Inventory', group: 'Basic' },
    { key: 'management', label: 'Management', group: 'Add-on' },
    { key: 'forum', label: 'Forum', group: 'Add-on' },
    { key: 'reports', label: 'Reports (CSV export)', group: 'Add-on' }
];

async function loadUsage() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return null;
    try {
        const response = await fetch(`${BACKEND_URL}/api/usage`, {
            headers: { Authorization: `Bearer ${session.access_token}` }
        });
        if (!response.ok) return null;
        return await response.json();
    } catch (error) {
        console.error('Error loading usage:', error);
        return null;
    }
}

export async function renderSettings(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };
    const org = state.organization;
    const brand = brandingOf(org);
    const canBrand = user.role === 'manager' || user.role === 'admin';
    const usage = await loadUsage();

    const { data: { user: authUser } } = await supabase.auth.getUser();
    const { data: ownProfile } = await supabase
        .from('profiles')
        .select('full_name, avatar_url')
        .eq('id', authUser?.id)
        .maybeSingle();

    const isDarkMode = localStorage.getItem('darkMode') === 'true';

    const featureRows = FEATURE_OPTIONS.map(f => `
        <label style="display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text);">
            <input type="checkbox" name="feature" value="${f.key}" ${brand.features.includes(f.key) ? 'checked' : ''}>
            ${f.label} <span style="color: var(--text-muted); font-size: 12px;">(${f.group})</span>
        </label>
    `).join('') + `
        <label style="display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text-muted);">
            <input type="checkbox" disabled> Scan <span style="font-size: 12px;">(coming soon)</span>
        </label>
    `;

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('settings', user.role, state.subscriptionActive)}
            </aside>
            <header class="topbar">
                <h2>Settings</h2>
                <div style="display: flex; align-items: center; gap: 15px;">
                    <span>${esc(user.name)}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">

                    <div style="grid-column: 1 / -1; background: var(--card-bg); padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <h3 style="margin-bottom: 20px;">My Profile</h3>
                        <form id="profile-form" style="display: flex; gap: 20px; align-items: center; flex-wrap: wrap;">
                            <img id="avatar-preview" src="${esc(ownProfile?.avatar_url || 'assets/logo.png')}" alt="avatar" style="width: 64px; height: 64px; border-radius: 50%; object-fit: cover; background: var(--bg); border: 1px solid var(--border);">
                            <div style="display: flex; flex-direction: column; gap: 10px; flex: 1; min-width: 220px;">
                                <input type="text" id="profile-name" placeholder="Your full name" value="${esc(ownProfile?.full_name || user.name)}">
                                <input type="file" id="profile-avatar" accept="image/*">
                                <div style="display: flex; gap: 10px;">
                                    <button type="submit">Save profile</button>
                                    ${ownProfile?.avatar_url ? '<button type="button" id="remove-avatar" style="background: var(--danger);">Remove picture</button>' : ''}
                                </div>
                            </div>
                        </form>
                    </div>

                    ${canBrand ? `
                    <div style="grid-column: 1 / -1; background: var(--card-bg); padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <h3 style="margin-bottom: 6px;">Business Branding</h3>
                        <p style="color: var(--text-muted); font-size: 13px; margin-bottom: 20px;">
                            Business ID: <strong>${esc(brand.code || 'not assigned')}</strong> — your team enters this code (or your business name) with their username at sign-in.
                        </p>
                        <form id="branding-form" style="display: grid; grid-template-columns: 1fr 1fr; gap: 15px;">
                            <input type="text" id="brand-name" placeholder="Business name" value="${esc(org?.name || '')}">
                            <input type="text" id="brand-app-name" placeholder="App name shown in the app" value="${esc(org?.app_name || '')}">
                            <label style="display: flex; align-items: center; gap: 10px; color: var(--text); font-size: 14px;">
                                Brand color
                                <input type="color" id="brand-color" value="${esc(brand.primaryColor)}" style="width: 50px; height: 32px; padding: 0; border: none; background: none;">
                            </label>
                            <label style="display: flex; align-items: center; gap: 10px; color: var(--text); font-size: 14px;">
                                Button color
                                <input type="color" id="button-color" value="${esc(brand.buttonColor)}" style="width: 50px; height: 32px; padding: 0; border: none; background: none;">
                            </label>
                            <select id="brand-layout">
                                <option value="classic" ${brand.layout === 'classic' ? 'selected' : ''}>Layout: Classic</option>
                                <option value="compact" ${brand.layout === 'compact' ? 'selected' : ''}>Layout: Compact</option>
                            </select>
                            <select id="brand-receipt">
                                <option value="classic" ${brand.receiptDesign === 'classic' ? 'selected' : ''}>Receipt: Classic</option>
                                <option value="minimal" ${brand.receiptDesign === 'minimal' ? 'selected' : ''}>Receipt: Minimal</option>
                            </select>
                            <input type="text" id="brand-address" placeholder="Address on receipts" value="${esc(brand.address)}">
                            <input type="text" id="brand-phone" placeholder="Phone on receipts" value="${esc(brand.phone)}">
                            <label style="display: flex; align-items: center; gap: 12px; color: var(--text); font-size: 14px; grid-column: 1 / -1;">
                                <img id="brand-logo-preview" src="${esc(brand.logoUrl)}" alt="logo" style="height: 40px; max-width: 90px; object-fit: contain; background: white; border-radius: 6px; padding: 4px;">
                                <input type="file" id="brand-logo" accept="image/*">
                            </label>

                            <div style="grid-column: 1 / -1; border-top: 1px solid var(--border); padding-top: 15px;">
                                <h4 style="margin-bottom: 6px;">Features</h4>
                                <p style="color: var(--text-muted); font-size: 13px; margin-bottom: 12px;">
                                    Your bill is features × members × ₦${(usage?.price_per_feature_member || 1000).toLocaleString()}, with a monthly minimum of ₦${(usage?.min_monthly || 5000).toLocaleString()}.
                                    ${usage ? `Current bill: <strong>₦${usage.monthly_total.toLocaleString()}/month</strong>.` : ''}
                                </p>
                                <div style="display: flex; flex-wrap: wrap; gap: 20px;">${featureRows}</div>
                            </div>

                            <button type="submit" style="grid-column: 1 / -1;">Save branding</button>
                        </form>
                    </div>` : ''}

                    <div style="background: var(--card-bg); padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <h3 style="margin-bottom: 20px;">Change Password</h3>
                        <form id="update-password-form" style="display: flex; flex-direction: column; gap: 15px;">
                            <input type="password" id="new-password" placeholder="New Password" required minlength="6">
                            <input type="password" id="confirm-password" placeholder="Confirm New Password" required minlength="6">
                            <button type="submit">Update Password</button>
                        </form>
                    </div>

                    <div style="background: var(--card-bg); padding: 20px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
                        <h3 style="margin-bottom: 20px;">Appearance</h3>
                        <div style="display: flex; justify-content: space-between; align-items: center; padding: 10px 0;">
                            <span>Dark Mode</span>
                            <label style="position: relative; display: inline-block; width: 50px; height: 24px;">
                                <input type="checkbox" id="theme-toggle" ${isDarkMode ? 'checked' : ''} style="opacity: 0; width: 0; height: 0;">
                                <span style="position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0; background-color: #ccc; border-radius: 24px; transition: 0.4s;">
                                    <span style="position: absolute; height: 16px; width: 16px; left: 4px; bottom: 4px; background-color: white; border-radius: 50%; transition: 0.4s;"></span>
                                </span>
                            </label>
                        </div>
                        <p style="color: var(--text-muted); font-size: 12px; margin-top: 10px;">Toggle dark mode for a more comfortable viewing experience in low light.</p>
                    </div>

                </div>
                ${getFooter()}
            </main>
        </div>
    `;

    const style = document.createElement('style');
    style.innerHTML = `
        input:checked + span { background-color: var(--primary) !important; }
        input:checked + span span { transform: translateX(26px); }
    `;
    document.head.appendChild(style);

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabase.auth.signOut();
        clearUser();
        window.location.hash = '#login';
    });

    document.getElementById('theme-toggle').addEventListener('change', (e) => {
        if (e.target.checked) {
            document.body.classList.add('dark-mode');
            localStorage.setItem('darkMode', 'true');
        } else {
            document.body.classList.remove('dark-mode');
            localStorage.setItem('darkMode', 'false');
        }
    });

    document.getElementById('profile-avatar').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) document.getElementById('avatar-preview').src = URL.createObjectURL(file);
    });

    document.getElementById('profile-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const button = e.target.querySelector('button[type="submit"]');
        button.disabled = true;
        button.textContent = 'Saving...';
        try {
            const updates = { full_name: document.getElementById('profile-name').value.trim() || user.name };
            const file = document.getElementById('profile-avatar').files[0];
            if (file) {
                if (!file.type.startsWith('image/')) throw new Error('Choose an image file for your picture');
                if (!state.organizationId) throw new Error('No business is linked to this account');
                const ext = (file.name.split('.').pop() || 'png').toLowerCase();
                const path = `org/${state.organizationId}/avatars/${authUser.id}_${Date.now()}.${ext}`;
                const { error: uploadError } = await supabase.storage.from('item_images').upload(path, file);
                if (uploadError) throw uploadError;
                const { data: urlData } = supabase.storage.from('item_images').getPublicUrl(path);
                updates.avatar_url = urlData.publicUrl;
            }
            const { error } = await supabase.from('profiles').update(updates).eq('id', authUser.id);
            if (error) throw error;
            user.name = updates.full_name;
            state.user = user;
            await showModal('Profile saved!');
            renderSettings(container);
        } catch (error) {
            await showModal('Could not save profile: ' + error.message);
            button.disabled = false;
            button.textContent = 'Save profile';
        }
    });

    const removeAvatarBtn = document.getElementById('remove-avatar');
    if (removeAvatarBtn) {
        removeAvatarBtn.addEventListener('click', async () => {
            const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', authUser.id);
            if (error) return showModal('Could not remove picture: ' + error.message);
            renderSettings(container);
        });
    }

    document.getElementById('update-password-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const newPass = document.getElementById('new-password').value;
        const confirmPass = document.getElementById('confirm-password').value;

        if (newPass !== confirmPass) {
            return await showModal('Passwords do not match!');
        }

        try {
            const { error } = await supabase.auth.updateUser({ password: newPass });
            if (error) throw error;
            await showModal('Password updated successfully!');
            e.target.reset();
        } catch (error) {
            await showModal('Error updating password: ' + error.message);
        }
    });

    if (canBrand) {
        document.getElementById('brand-logo').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) document.getElementById('brand-logo-preview').src = URL.createObjectURL(file);
        });

        document.getElementById('branding-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const orgId = state.organizationId;
            if (!orgId) return showModal('No business is linked to this account');

            const selectedFeatures = Array.from(document.querySelectorAll('input[name="feature"]:checked')).map(c => c.value);
            if (selectedFeatures.length === 0) return showModal('Keep at least one feature enabled');

            const button = e.target.querySelector('button[type="submit"]');
            button.disabled = true;
            button.textContent = 'Saving...';

            try {
                const updates = {
                    name: document.getElementById('brand-name').value.trim() || null,
                    app_name: document.getElementById('brand-app-name').value.trim() || null,
                    primary_color: document.getElementById('brand-color').value,
                    button_color: document.getElementById('button-color').value,
                    layout: document.getElementById('brand-layout').value,
                    receipt_design: document.getElementById('brand-receipt').value,
                    address: document.getElementById('brand-address').value.trim() || null,
                    phone: document.getElementById('brand-phone').value.trim() || null,
                    enabled_features: selectedFeatures
                };

                const file = document.getElementById('brand-logo').files[0];
                if (file) {
                    if (!file.type.startsWith('image/')) throw new Error('Choose an image file for the logo');
                    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
                    const path = `org/${orgId}/brand_${Date.now()}.${ext}`;
                    const { error: uploadError } = await supabase.storage.from('item_images').upload(path, file);
                    if (uploadError) throw uploadError;
                    const { data: urlData } = supabase.storage.from('item_images').getPublicUrl(path);
                    updates.logo_url = urlData.publicUrl;
                }

                const { data: updated, error } = await supabase
                    .from('organizations')
                    .update(updates)
                    .eq('id', orgId)
                    .select('name, app_name, code, logo_url, primary_color, button_color, layout, receipt_design, address, phone, enabled_features')
                    .single();
                if (error) throw error;

                setOrganization(updated);
                applyBranding(updated);
                await showModal('Branding saved!');
                renderSettings(container);
            } catch (error) {
                await showModal('Could not save branding: ' + error.message);
                button.disabled = false;
                button.textContent = 'Save branding';
            }
        });
    }
}
