// set-password.js
import { state } from '../state.js?v=103';
import { supabase } from '../config/supabaseClient.js?v=103';
import { BACKEND_URL } from '../config/backend.js?v=103';
import { showModal } from '../utils/modal.js?v=103';
import { DEFAULT_LOGO } from '../utils/theme.js?v=103';
import { isAdminHost } from '../utils/env.js?v=103';
import { signOutEverywhere } from '../utils/sessionBridge.js?v=103';

// Shown instead of the app to anyone whose password a manager set for them, so
// the handed-out value stops working as soon as the person uses it.
export function renderSetPassword(container) {
    const name = state.user?.name || 'there';
    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="${DEFAULT_LOGO}" alt="KuikAR">
                    <h1>Choose your password</h1>
                    <p>Welcome, ${name}. The password below was set for you — replace it with one only you know.</p>
                </div>

                <form id="set-password-form" class="login-form">
                    <div class="input-group">
                        <label>New password</label>
                        <input type="password" id="new-password" class="login-input" placeholder="At least 8 characters" required>
                    </div>
                    <div class="input-group">
                        <label>Confirm new password</label>
                        <input type="password" id="confirm-password" class="login-input" placeholder="Type it again" required>
                    </div>
                    <button type="submit" style="margin-top: 10px;">Save and continue</button>
                </form>

                <div class="login-footer">
                    Not your account? <a href="#" id="set-password-signout" style="color: var(--primary);">Sign out</a>
                </div>
            </div>
        </div>
    `;

    document.getElementById('set-password-signout').addEventListener('click', async (e) => {
        e.preventDefault();
        await signOutEverywhere();
        window.location.hash = '#login';
    });

    document.getElementById('set-password-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const password = document.getElementById('new-password').value;
        const confirm = document.getElementById('confirm-password').value;

        if (password.length < 8) {
            await showModal('Use at least 8 characters.');
            return;
        }
        if (password !== confirm) {
            await showModal('The two passwords do not match.');
            return;
        }

        const button = e.target.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const { data: { session } } = await supabase.auth.getSession();
            const response = await fetch(`${BACKEND_URL}/api/set-password`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session?.access_token || ''}`
                },
                body: JSON.stringify({ password })
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error || 'Could not update your password');

            if (state.user) state.user.mustChangePassword = false;
            const manager = state.user?.role === 'manager' || state.user?.role === 'admin';
            window.location.hash = isAdminHost() ? '#admin' : (manager ? '#dashboard' : '#pos');
        } catch (error) {
            await showModal(error.message);
            button.disabled = false;
        }
    });
}
