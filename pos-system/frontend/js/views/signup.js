// signup.js
import { setUser } from '../state.js';
import { showModal } from '../utils/modal.js';
import { supabase } from '../config/supabaseClient.js';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

export function renderSignup(container) {
    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="assets/logo.png" alt="KuikAR">
                    <h1>Create your business</h1>
                    <p>Start a 3-day free trial</p>
                </div>

                <form id="signup-form" class="login-form">
                    <div class="input-group">
                        <label>Business name</label>
                        <input type="text" id="signup-business" class="login-input" placeholder="e.g. Gliimu Stores" required>
                    </div>
                    <div class="input-group">
                        <label>Your full name</label>
                        <input type="text" id="signup-name" class="login-input" placeholder="e.g. Gloria Ibrahim" required>
                    </div>
                    <div class="input-group">
                        <label>Username</label>
                        <input type="text" id="signup-username" class="login-input" placeholder="e.g. gloria" required>
                        <small style="color: var(--text-muted); font-size: 12px;">Only needs to be unique inside your business.</small>
                    </div>
                    <div class="input-group">
                        <label>Password</label>
                        <input type="password" id="signup-password" class="login-input" placeholder="At least 8 characters" required>
                    </div>
                    <button type="submit" style="margin-top: 10px;">Create account</button>
                </form>

                <div class="login-footer">
                    Already have an account? <a href="#login" style="color: var(--primary);">Sign in</a>
                </div>
            </div>
        </div>
    `;

    document.getElementById('signup-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const business = document.getElementById('signup-business').value.trim();
        const fullName = document.getElementById('signup-name').value.trim();
        const username = document.getElementById('signup-username').value.trim().toLowerCase().replace(/\s+/g, '');
        const password = document.getElementById('signup-password').value;
        const button = e.target.querySelector('button');

        button.disabled = true;
        button.textContent = 'Creating account...';

        try {
            const response = await fetch(`${BACKEND_URL}/api/signup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ business_name: business, full_name: fullName, username, password })
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Signup failed');

            const { data, error } = await supabase.auth.signInWithPassword({
                email: `${result.slug}.${username}@ramsypos.app`,
                password
            });
            if (error) throw error;

            const { data: profile, error: profileError } = await supabase
                .from('profiles')
                .select('full_name, role, category, organization_id')
                .eq('id', data.user.id)
                .single();
            if (profileError) throw profileError;

            setUser(profile.full_name, profile.role, profile.category, profile.organization_id);
            await showModal(`Business created! Your business code is ${result.code} - enter it (or your business name) with your username when signing in.`);
            window.location.hash = '#dashboard';
        } catch (error) {
            await showModal('Could not create account: ' + error.message);
            button.disabled = false;
            button.textContent = 'Create account';
        }
    });
}