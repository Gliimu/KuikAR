// settings.js
import { state, clearUser, setOrganization } from '../state.js';
import { getSidebar } from '../layouts/sidebar.js';
import { supabase } from '../config/supabaseClient.js';
import { showModal } from '../utils/modal.js';
import { brandingOf, applyBranding } from '../utils/theme.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderSettings(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };
    const org = state.organization;
    const brand = brandingOf(org);
    const canBrand = user.role === 'manager' || user.role === 'admin';

    const isDarkMode = localStorage.getItem('darkMode') === 'true';

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('settings', user.role, state.subscriptionActive)}
            </aside>
            <header class="topbar">
                <h2>Settings</h2>
                <div style="display: flex; align-items: center; gap: 15px;">
                    <span>${user.name}</span>
                    <button id="logout-btn" class="icon-btn" title="Logout">
                        <svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                    </button>
                </div>
            </header>
            <main class="main-content">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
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
                            <label style="display: flex; align-items: center; gap: 12px; color: var(--text); font-size: 14px;">
                                <img id="brand-logo-preview" src="${esc(brand.logoUrl)}" alt="logo" style="height: 40px; max-width: 90px; object-fit: contain; background: white; border-radius: 6px; padding: 4px;">
                                <input type="file" id="brand-logo" accept="image/*">
                            </label>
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

    document.getElementById('update-password-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const newPass = document.getElementById('new-password').value;
        const confirmPass = document.getElementById('confirm-password').value;

        if (newPass !== confirmPass) {
            return await showModal('Passwords do not match!');
        }

        try {
            const { data, error } = await supabase.auth.updateUser({
                password: newPass
            });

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

            const button = e.target.querySelector('button[type="submit"]');
            button.disabled = true;
            button.textContent = 'Saving...';

            try {
                const updates = {
                    name: document.getElementById('brand-name').value.trim() || null,
                    app_name: document.getElementById('brand-app-name').value.trim() || null,
                    primary_color: document.getElementById('brand-color').value,
                    layout: document.getElementById('brand-layout').value,
                    receipt_design: document.getElementById('brand-receipt').value,
                    address: document.getElementById('brand-address').value.trim() || null,
                    phone: document.getElementById('brand-phone').value.trim() || null
                };

                const file = document.getElementById('brand-logo').files[0];
                if (file) {
                    if (!file.type.startsWith('image/')) throw new Error('Choose an image file for the logo');
                    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
                    const path = `org/${orgId}/brand_${Date.now()}.${ext}`;
                    const { error: uploadError } = await supabase.storage
                        .from('item_images')
                        .upload(path, file);
                    if (uploadError) throw uploadError;
                    const { data: urlData } = supabase.storage
                        .from('item_images')
                        .getPublicUrl(path);
                    updates.logo_url = urlData.publicUrl;
                }

                const { data: updated, error } = await supabase
                    .from('organizations')
                    .update(updates)
                    .eq('id', orgId)
                    .select('name, app_name, code, logo_url, primary_color, layout, receipt_design, address, phone')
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