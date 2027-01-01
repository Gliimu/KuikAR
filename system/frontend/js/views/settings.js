// settings.js
import { state, setOrganization, setAccountIdentity } from '../state.js?v=178';
import { getSidebar } from '../layouts/sidebar.js?v=178';
import { getTopbar } from '../layouts/topbar.js?v=178';
import { supabase } from '../config/supabaseClient.js?v=178';
import { showModal } from '../utils/modal.js?v=178';
import { brandingOf, applyBranding } from '../utils/theme.js?v=178';
import { squareIconBlob, uploadAppIcon } from '../utils/appicon.js?v=178';
import { pushAccountPrefs } from '../utils/accountPrefs.js?v=178';
import { saveAccountIdentity } from '../utils/sessionBridge.js?v=178';
import { getFooter } from '../layouts/footer.js?v=178';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function renderSettings(container) {
    const user = state.user || { name: 'Guest', role: 'pos_attendant' };
    const org = state.organization;
    const brand = brandingOf(org);
    // Branding belongs to the business owner (manager); staff admins keep their
    // other rights but cannot restyle the app.
    const canBrand = state.isPlatformAdmin || user.role === 'manager';
    /* A till opened from account.kuikar.com belongs to a business whose logo is set once for every KuikAR tool,
       so this card shows that picture and points at the account page rather than offering a second upload that
       would repaint only the till. A tenant that signed up here keeps its own picker. */
    const hubBrand = !!org?.business_id;

    const { data: { user: authUser } } = await supabase.auth.getUser();
    const { data: ownProfile } = await supabase
        .from('profiles')
        .select('full_name, avatar_url')
        .eq('id', authUser?.id)
        .maybeSingle();

    // The owner's name and picture live on the personal account and are synced
    // to every product; a staff login keeps its own profile row. When the
    // overlay is present, it is the truth this form shows.
    const hasAccount = !!user.username;
    const faceUrl = hasAccount ? (user.avatarUrl || '') : (ownProfile?.avatar_url || '');
    const faceName = hasAccount ? (user.name || '') : (ownProfile?.full_name || user.name);

    // The switch shows the choice the member actually lives with, which the shop board or the
    // hub may have made — not only one thrown on this origin.
    const isDarkMode = window.KuikarLights?.get() === 'dark';


    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">
                ${getSidebar('settings', user.role, state.subscriptionActive)}
            </aside>
            ${getTopbar('Settings')}
            <main class="main-content">
                <div class="two-col-even">

                    <div class="card" style="grid-column: 1 / -1;">
                        <h3 style="margin-bottom: 20px;">Personal details</h3>
                        <form id="profile-form" style="display: flex; gap: 20px; align-items: center; flex-wrap: wrap;">
                            <img id="avatar-preview" src="${esc(faceUrl || '/assets/logo.png')}" alt="avatar" style="width: 64px; height: 64px; border-radius: 50%; object-fit: cover; background: var(--bg); border: 1px solid var(--border);">
                            <div style="display: flex; flex-direction: column; gap: 10px; flex: 1; min-width: 220px;">
                                <input type="text" id="profile-name" placeholder="Your full name" value="${esc(faceName)}">
                                <input type="file" id="profile-avatar" accept="image/*">
                                <div style="display: flex; gap: 10px;">
                                    <button type="submit">Save profile</button>
                                    ${faceUrl ? '<button type="button" id="remove-avatar" style="background: var(--danger);">Remove picture</button>' : ''}
                                </div>
                            </div>
                        </form>
                    </div>

                    ${canBrand ? `
                    <div class="card" style="grid-column: 1 / -1;">
                        <h3 style="margin-bottom: 6px;">Business Branding</h3>
                        <p class="muted small" style="margin-bottom: 20px;">
                            Business ID: <strong>${esc(brand.code || 'not assigned')}</strong> — your team enters this code (or your business name) with their username at sign-in.
                        </p>
                        <form id="branding-form" class="form-grid">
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
                            <input type="text" id="brand-receipt-name" placeholder="Name printed on receipts" value="${esc(org?.receipt_name || '')}">
                            <input type="text" id="brand-address" placeholder="Address on receipts" value="${esc(brand.address)}">
                            <input type="text" id="brand-phone" placeholder="Phone on receipts" value="${esc(brand.phone)}">
                            ${hubBrand ? `
                            <label style="display: flex; align-items: center; gap: 12px; color: var(--text); font-size: 14px; grid-column: 1 / -1; flex-wrap: wrap;">
                                <img src="${esc(brand.logoUrl)}" alt="logo" style="height: 40px; max-width: 90px; object-fit: contain; background: white; border-radius: 6px; padding: 4px;">
                                <img src="${esc(brand.appIconUrl || brand.logoUrl)}" alt="desktop app icon" title="Used for the installed desktop app and a phone home screen" style="width: 52px; height: 52px; border-radius: 12px; object-fit: contain; background: white; border: 1px solid var(--border); padding: 5px;">
                            </label>
                            <p class="muted small" style="grid-column: 1 / -1; margin: -6px 0 0;">
                                This business is on your KuikAR account, so its logo is set once there and copied onto
                                your till, your shop page and your hiring page — it is also the icon a phone shows when
                                the app is added to a home screen.
                                <a href="https://account.kuikar.com" target="_blank" rel="noopener" style="color: var(--primary); font-weight: 600;">Change it in your account</a>.
                                The rest of what is on this page — the name, colours, layout and receipts — belongs to
                                the till alone.
                            </p>` : `
                            <label style="display: flex; align-items: center; gap: 12px; color: var(--text); font-size: 14px; grid-column: 1 / -1; flex-wrap: wrap;">
                                <img id="brand-logo-preview" src="${esc(brand.logoUrl)}" alt="logo" style="height: 40px; max-width: 90px; object-fit: contain; background: white; border-radius: 6px; padding: 4px;">
                                <img id="app-icon-preview" src="${esc(brand.appIconUrl || brand.logoUrl)}" alt="desktop app icon" title="Used for the installed desktop app and a phone home screen" style="width: 52px; height: 52px; border-radius: 12px; object-fit: contain; background: white; border: 1px solid var(--border); padding: 5px;">
                                <input type="file" id="brand-logo" accept="image/*" style="flex: 1; min-width: 170px;">
                            </label>
                            <p class="muted small" style="grid-column: 1 / -1; margin: -6px 0 0;">
                                The first is your logo as it prints. The second is the square version built from it for
                                the installed desktop app and a phone's home screen.
                            </p>`}

                            <div style="grid-column: 1 / -1; border-top: 1px solid var(--border); padding-top: 15px;">
                                <p style="color: var(--text-muted); font-size: 13px;">
                                    Add-ons and your monthly bill are on <a href="https://pay.kuikar.com" style="color: var(--primary); font-weight: 600;">pay.kuikar.com</a>.
                                    Leave "Name printed on receipts" empty to print your business name instead.
                                </p>
                            </div>

                            <button type="submit" style="justify-self: start;">Save branding</button>
                        </form>
                    </div>` : ''}

                    <div class="card">
                        <h3 style="margin-bottom: 20px;">Change Password</h3>
                        <form id="update-password-form" style="display: flex; flex-direction: column; gap: 15px;">
                            <input type="password" id="new-password" placeholder="New Password" required minlength="6">
                            <input type="password" id="confirm-password" placeholder="Confirm New Password" required minlength="6">
                            <button type="submit">Update Password</button>
                        </form>
                    </div>

                    <div class="card">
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


    document.getElementById('theme-toggle').addEventListener('change', (e) => {
        // One switch for the whole of KuikAR: the shared head script keeps the choice on this
        // device, on the sister hosts through the .kuikar.com cookie, and on the account below.
        window.KuikarLights?.set(e.target.checked ? 'dark' : 'light');
        document.body.classList.toggle('dark-mode', e.target.checked);
        pushAccountPrefs({ theme: e.target.checked ? 'dark' : 'light' });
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
            if (hasAccount) {
                // Save on the personal account; the backend mirrors it onto
                // every owned business's till profile.
                const patch = { display_name: updates.full_name };
                if ('avatar_url' in updates) patch.avatar_url = updates.avatar_url;
                const saved = await saveAccountIdentity(patch);
                if (!saved.ok) throw new Error(saved.error);
                setAccountIdentity(saved.account);
            } else {
                const { error } = await supabase.from('profiles').update(updates).eq('id', authUser.id);
                if (error) throw error;
                user.name = updates.full_name;
                if ('avatar_url' in updates) user.avatarUrl = updates.avatar_url;
                state.user = user;
            }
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
            if (hasAccount) {
                const saved = await saveAccountIdentity({ avatar_url: null });
                if (!saved.ok) return showModal('Could not remove picture: ' + saved.error);
                setAccountIdentity(saved.account);
            } else {
                const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', authUser.id);
                if (error) return showModal('Could not remove picture: ' + error.message);
                user.avatarUrl = null;
                state.user = user;
            }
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
        // Built once when the file is chosen, so the preview and the saved icon are
        // the same picture rather than two guesses.
        let pendingIcon = null;

        document.getElementById('brand-logo')?.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            document.getElementById('brand-logo-preview').src = URL.createObjectURL(file);
            const iconEl = document.getElementById('app-icon-preview');
            pendingIcon = null;
            iconEl.style.opacity = '0.35';
            try {
                pendingIcon = await squareIconBlob(file, '#ffffff');
                iconEl.src = URL.createObjectURL(pendingIcon);
            } catch {
                // A picture the browser cannot decode (an SVG or HEIC, say) still
                // saves as a logo; it just cannot become the desktop icon.
                iconEl.title = 'This file could not be turned into a square icon, so the desktop icon stays as it is.';
            } finally {
                iconEl.style.opacity = '1';
            }
        });

        document.getElementById('branding-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const orgId = state.organizationId;
            if (!orgId) return showModal('No business is linked to this account');

            const button = e.target.querySelector('button[type="submit"]');
            button.disabled = true;
            button.textContent = 'Saving...';

            let iconFailed = false;

            try {
                const updates = {
                    name: document.getElementById('brand-name').value.trim() || null,
                    app_name: document.getElementById('brand-app-name').value.trim() || null,
                    primary_color: document.getElementById('brand-color').value,
                    button_color: document.getElementById('button-color').value,
                    layout: document.getElementById('brand-layout').value,
                    receipt_design: document.getElementById('brand-receipt').value,
                    receipt_name: document.getElementById('brand-receipt-name').value.trim() || null,
                    address: document.getElementById('brand-address').value.trim() || null,
                    phone: document.getElementById('brand-phone').value.trim() || null
                };

                const file = document.getElementById('brand-logo')?.files[0];
                if (file) {
                    if (!file.type.startsWith('image/')) throw new Error('Choose an image file for the logo');
                    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
                    const path = `org/${orgId}/brand_${Date.now()}.${ext}`;
                    const { error: uploadError } = await supabase.storage.from('item_images').upload(path, file);
                    if (uploadError) throw uploadError;
                    const { data: urlData } = supabase.storage.from('item_images').getPublicUrl(path);
                    updates.logo_url = urlData.publicUrl;
                    if (pendingIcon) {
                        try {
                            updates.app_icon_url = await uploadAppIcon(orgId, pendingIcon);
                        } catch {
                            iconFailed = true;
                        }
                    }
                }

                const { data: updated, error } = await supabase
                    .from('organizations')
                    .update(updates)
                    .eq('id', orgId)
                    .select('name, app_name, receipt_name, app_icon_url, code, logo_url, business_id, primary_color, button_color, layout, receipt_design, address, phone, enabled_features')
                    .single();
                if (error) throw error;

                setOrganization(updated);
                applyBranding(updated);
                await showModal(iconFailed
                    ? 'Branding saved. Your logo is set, but the square desktop icon could not be uploaded, so it stays as it was.'
                    : 'Branding saved!');
                renderSettings(container);
            } catch (error) {
                await showModal('Could not save branding: ' + error.message);
                button.disabled = false;
                button.textContent = 'Save branding';
            }
        });
    }
}
