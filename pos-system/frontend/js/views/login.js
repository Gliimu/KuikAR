// login.js
import { setUser } from '../state.js';
import { showModal } from '../utils/modal.js';
import { supabase } from '../config/supabaseClient.js';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

export function renderLogin(container) {
    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="assets/logo.png" alt="KuikAR">
                    <h1>KuikAR</h1>
                    <p>sign in to continue</p>
                </div>
                
                <form id="login-form" class="login-form">
                    <div class="input-group">
                        <label>Business name or code</label>
                        <input type="text" id="business" class="login-input" placeholder="e.g. Gliimu Stores or 4821" required>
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
                    Report to manager if you forget your password or want to sign in for the first time.
                    <div style="margin-top: 12px;">New business? <a href="#signup" style="color: var(--primary);">Create an account</a></div>
                </div>
            </div>
        </div>
    `;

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
            if (result.namespace) localPart = `${result.namespace}.${rawUsername}`;

            const fakeEmail = `${localPart}@ramsypos.app`;

            const { data, error } = await supabase.auth.signInWithPassword({
                email: fakeEmail,
                password: password,
            });

            if (error) throw error;

            const { data: profile, error: profileError } = await supabase
                .from('profiles')
                .select('full_name, role, category, organization_id')
                .eq('id', data.user.id)
                .single();

            if (profileError) throw profileError;

            setUser(profile.full_name, profile.role, profile.category, profile.organization_id);
            
            if (profile.role === 'manager' || profile.role === 'admin') {
                window.location.hash = '#dashboard';
            } else {
                window.location.hash = '#pos';
            }

        } catch (error) {
            await showModal('Login failed: ' + error.message);
        }
    });
}
