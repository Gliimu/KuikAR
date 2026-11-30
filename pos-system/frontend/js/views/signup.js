// signup.js
import { setUser } from '../state.js';
import { showModal } from '../utils/modal.js';
import { supabase } from '../config/supabaseClient.js';

const BACKEND_URL = 'https://ramsypos-backend.onrender.com';

const FEATURE_OPTIONS = [
    { key: 'analytics', label: 'Analytics', group: 'Basic', checked: true },
    { key: 'pos', label: 'Point of Sale', group: 'Basic', checked: true },
    { key: 'inventory', label: 'Inventory', group: 'Basic', checked: true },
    { key: 'management', label: 'Management', group: 'Add-on', checked: false },
    { key: 'forum', label: 'Forum', group: 'Add-on', checked: false },
    { key: 'reports', label: 'Reports (CSV export)', group: 'Add-on', checked: false }
];

export async function renderSignup(container) {
    let pricing = null;
    try {
        const response = await fetch(`${BACKEND_URL}/api/pricing`);
        if (response.ok) pricing = await response.json();
    } catch (e) {
        console.warn('Could not load pricing', e);
    }

    const featureRows = FEATURE_OPTIONS.map(f => `
        <label style="display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text);">
            <input type="checkbox" name="signup-feature" value="${f.key}" ${f.checked ? 'checked' : ''}>
            ${f.label} <span style="color: var(--text-muted); font-size: 12px;">(${f.group})</span>
        </label>
    `).join('') + `
        <label style="display: flex; align-items: center; gap: 8px; font-size: 14px; color: var(--text-muted);">
            <input type="checkbox" disabled>
            Scan <span style="font-size: 12px;">(coming soon)</span>
        </label>
    `;

    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="assets/logo.png" alt="KuikAR">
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
                        <label>Features</label>
                        <div style="display: flex; flex-direction: column; gap: 8px;">${featureRows}</div>
                        <small id="feature-estimate" style="color: var(--text-muted); font-size: 12px;"></small>
                    </div>
                    <button type="submit" style="margin-top: 10px;">Create account</button>
                </form>

                <div class="login-footer">
                    Already have an account? <a href="#login" style="color: var(--primary);">Sign in</a>
                </div>
            </div>
        </div>
    `;

    function selectedFeatures() {
        return Array.from(document.querySelectorAll('input[name="signup-feature"]:checked')).map(c => c.value);
    }

    function updateEstimate() {
        const el = document.getElementById('feature-estimate');
        if (!pricing) {
            el.textContent = '';
            return;
        }
        const count = selectedFeatures().length;
        const raw = count * 1 * pricing.price_per_feature_member;
        const total = Math.max(raw, pricing.min_monthly);
        el.textContent = `Estimated monthly: ₦${total.toLocaleString()} (${count} feature${count === 1 ? '' : 's'} × 1 member × ₦${pricing.price_per_feature_member.toLocaleString()}, minimum ₦${pricing.min_monthly.toLocaleString()}). More members and add-ons adjust the bill.`;
    }

    document.querySelectorAll('input[name="signup-feature"]').forEach(cb => cb.addEventListener('change', updateEstimate));
    updateEstimate();

    document.getElementById('signup-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const business = document.getElementById('signup-business').value.trim();
        const fullName = document.getElementById('signup-name').value.trim();
        const username = document.getElementById('signup-username').value.trim().toLowerCase().replace(/\s+/g, '');
        const password = document.getElementById('signup-password').value;
        const features = selectedFeatures();
        const button = e.target.querySelector('button[type="submit"]');

        if (features.length === 0) {
            return showModal('Choose at least one feature.');
        }

        button.disabled = true;
        button.textContent = 'Creating account...';

        try {
            const response = await fetch(`${BACKEND_URL}/api/signup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ business_name: business, full_name: fullName, username, password, features })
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