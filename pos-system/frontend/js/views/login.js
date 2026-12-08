// login.js
import { setUser } from '../state.js?v=71';
import { showModal } from '../utils/modal.js?v=71';
import { DEFAULT_LOGO } from '../utils/theme.js?v=71';
import { supabase } from '../config/supabaseClient.js?v=71';
import { isAdminHost } from '../utils/env.js?v=71';
import { loadSignInProfile } from '../utils/profile.js?v=71';

import { BACKEND_URL } from '../config/backend.js?v=71';

export function renderLogin(container) {
    // A sign-in handed over from kuikar.com/account leaves a note only when the
    // one-time link had already expired, so the page never silently forgets it.
    let ssoExpired = false;
    try {
        ssoExpired = sessionStorage.getItem('kuikar:ssoExpired') === '1';
        if (ssoExpired) sessionStorage.removeItem('kuikar:ssoExpired');
    } catch { /* private mode */ }
    // admin.<domain> is the owner's console: the business is already known, so
    // only the password really needs typing.
    const onConsole = isAdminHost();
    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="${DEFAULT_LOGO}" alt="KuikAR">
                    <h1>KuikAR</h1>
                    <p>${onConsole ? 'platform console — sign in with your owner account' : 'sign in to continue'}</p>
                </div>
                
                <form id="login-form" class="login-form">
                    <div class="input-group">
                        <label>Business name or code</label>
                        <input type="text" id="business" class="login-input" placeholder="e.g. Gliimu Stores or 4821" value="${onConsole ? 'kuikar' : ''}" required>
                    </div>
                    <div class="input-group">
                        <label>Username</label>
                        <input type="text" id="username" class="login-input" placeholder="Enter your username" required>
                    </div>
                    <div class="input-group">
                        <label>Password</label>
                        <input type="password" id="password" class="login-input" placeholder="Enter password" required>
                    </div>
                    <button type="submit" style="margin-top: 10px;">Sign In</button>
                </form>
                
                <div class="login-footer">
                    ${onConsole
                        ? 'Everything here applies to every business running on KuikAR.'
                        : 'Report to manager if you forget your password or want to sign in for the first time.'}
                    ${onConsole ? '' : '<div style="margin-top: 12px;">New to KuikAR? <a href="https://kuikar.com/account#create" style="color: var(--primary);">Create a KuikAR account</a></div>'}
                    <div style="margin-top: 8px;">Need help? <a href="#" id="login-support" style="color: var(--primary);">Contact support</a></div>
                </div>
            </div>
        </div>
    `;

    if (ssoExpired) {
        showModal('That sign-in link had expired. Open the tool again from kuikar.com/account, or sign in here with your business name.');
    }

    document.getElementById('login-support').addEventListener('click', (e) => {
        e.preventDefault();
        openSupportModal();
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const business = document.getElementById('business').value.trim();
        const rawUsername = document.getElementById('username').value.trim().toLowerCase().replace(/\s+/g, '');
        const password = document.getElementById('password').value;

        try {
            let localPart = rawUsername;
            const lookup = await fetch(`${BACKEND_URL}/api/resolve-org`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ business })
            });
            const result = await lookup.json();
            if (!lookup.ok) throw new Error(result.error || 'Business not found');
            // A business started from kuikar.com/account has one login for every
            // tool: <business>.<their username>@kuikar.com. Everything else keeps
            // its own terminal namespace exactly as it always has.
            if (result.prefix) localPart = `${result.prefix}.${rawUsername}`;
            else if (result.namespace) localPart = `${result.namespace}.${rawUsername}`;
            const fakeEmail = `${localPart}${result.domain || '@pos.kuikar.com'}`;

            const { data, error } = await supabase.auth.signInWithPassword({
                email: fakeEmail,
                password: password,
            });

            if (error) throw error;

            const profile = await loadSignInProfile(data.user.id);

            setUser(profile.full_name, profile.role, profile.category, profile.organization_id, profile.must_change_password);

            // A password the manager handed out only works until it is replaced.
            if (profile.must_change_password) {
                window.location.hash = '#set-password';
            } else if (profile.role === 'manager' || profile.role === 'admin') {
                window.location.hash = '#dashboard';
            } else {
                window.location.hash = '#pos';
            }

        } catch (error) {
            await showModal('Login failed: ' + error.message);
        }
    });
}

// Public support form for people who cannot sign in yet.
function openSupportModal() {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal-card" style="text-align: left;">
            <h3 style="margin-bottom: 6px;">Contact support</h3>
            <p class="muted small" style="margin-bottom: 16px;">Tell us what you need. We reply using the contact you leave.</p>
            <form id="login-support-form" class="stack-form">
                <label>Your name<input type="text" id="support-name" required></label>
                <label>Email or phone (optional)<input type="text" id="support-contact" placeholder="How should we reach you?"></label>
                <label>Message<textarea id="support-message" rows="5" placeholder="Type your message" required></textarea></label>
                <div class="modal-actions" style="margin-top: 4px;">
                    <button type="button" class="btn ghost" id="support-cancel">Cancel</button>
                    <button type="submit" class="btn primary" style="width: auto;">Send message</button>
                </div>
            </form>
        </div>`;
    document.body.appendChild(overlay);

    const close = () => overlay.remove();
    document.getElementById('support-cancel').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    document.getElementById('login-support-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const button = e.target.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const response = await fetch(`${BACKEND_URL}/api/queries`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    name: document.getElementById('support-name').value.trim(),
                    contact: document.getElementById('support-contact').value.trim(),
                    message: document.getElementById('support-message').value.trim()
                })
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error || 'Could not send your message');
            close();
            await showModal(result.message || 'Message sent');
        } catch (error) {
            await showModal(error.message);
            button.disabled = false;
        }
    });
}
