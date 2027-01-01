// signup.js
import { setUser } from '../state.js?v=180';
import { showModal } from '../utils/modal.js?v=180';
import { DEFAULT_LOGO } from '../utils/theme.js?v=180';
import { supabase } from '../config/supabaseClient.js?v=180';

import { BACKEND_URL } from '../config/backend.js?v=180';

export async function renderSignup(container) {
    let pricing = null;
    try {
        const response = await fetch(`${BACKEND_URL}/api/pricing`);
        if (response.ok) pricing = await response.json();
    } catch (e) {
        console.warn('Could not load pricing', e);
    }

    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="${DEFAULT_LOGO}" alt="KuikAR">
                    <h1>Create your business</h1>
                    <p>Start a ${pricing ? pricing.trial_days : 3}-day free trial</p>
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
                    <div class="input-group">
                        <label>What's included</label>
                        <p style="color: var(--text-muted); font-size: 13px; margin: 0;">
                            Every business starts with Analytics, Point of Sale and Inventory.
                            After creating your account you can switch on optional extras at pay.kuikar.com.
                        </p>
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
        const button = e.target.querySelector('button[type="submit"]');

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
                email: `${result.slug}.${username}@pos.kuikar.com`,
                password
            });
            if (error) throw error;

            const { data: profile, error: profileError } = await supabase
                .from('profiles')
                .select('full_name, role, category, organization_id')
                .eq('id', data.user.id)
                .single();
            if (profileError) throw profileError;

            setUser(profile.full_name, profile.role, profile.category, profile.organization_id, undefined, profile.avatar_url);
            await showModal(`Business created! Your business code is ${result.code}. Your bill and any add-ons are on pay.kuikar.com — the sign-in is this same one.`);
            window.location.hash = '#dashboard';
        } catch (error) {
            await showModal('Could not create account: ' + error.message);
            button.disabled = false;
            button.textContent = 'Create account';
        }
    });
}