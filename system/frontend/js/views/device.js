// device.js
// Landing page for the sign-in QR code. Opening it on a phone or tablet asks
// for the user's password (never stored in the code) and starts their session.
import { state, setUser, setAccountIdentity } from '../state.js?v=146';
import { supabase } from '../config/supabaseClient.js?v=146';
import { brandingOf } from '../utils/theme.js?v=146';
import { accountIdentity } from '../utils/sessionBridge.js?v=146';

const DEVICE_KEY = 'kuikar:deviceExp';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function shell(inner) {
    const brand = brandingOf(state.organization);
    return `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <img src="${esc(brand.logoUrl)}" alt="${esc(brand.appName)}">
                    <h1>${esc(brand.appName)}</h1>
                    <p>open the till on this device</p>
                </div>
                ${inner}
            </div>
        </div>
    `;
}

export async function renderDeviceLogin(container) {
    const params = new URLSearchParams(window.location.hash.split('?')[1] || '');
    const email = (params.get('u') || '').trim();
    const expiresAt = Number(params.get('x') || 0);
    const username = email ? email.split('@')[0].split('.').pop() : '';

    if (!email) {
        container.innerHTML = shell(`
            <p class="muted" style="text-align: center; line-height: 1.6;">
                This sign-in code is incomplete. On the POS computer open <strong>Port</strong> and scan a fresh code.
            </p>
            <p style="text-align: center; margin-top: 16px;"><a href="#login" style="color: var(--primary);">Go to normal sign in</a></p>`);
        return;
    }

    if (expiresAt > 0 && Date.now() > expiresAt) {
        container.innerHTML = shell(`
            <p class="muted" style="text-align: center; line-height: 1.6;">
                This code stopped working on <strong>${esc(new Date(expiresAt).toLocaleString())}</strong>.
                Ask a manager for a new code from the POS computer.
            </p>
            <p style="text-align: center; margin-top: 16px;"><a href="#login" style="color: var(--primary);">Go to normal sign in</a></p>`);
        return;
    }

    const { data: { session } } = await supabase.auth.getSession();

    if (session) {
        const { data: profile } = await supabase
            .from('profiles')
            .select('full_name, role')
            .eq('id', session.user.id)
            .maybeSingle();
        const currentName = profile?.full_name || session.user.email || 'someone';
        const home = (profile?.role === 'manager' || profile?.role === 'admin') ? '#dashboard' : '#pos';
        container.innerHTML = shell(`
            <p class="muted" style="text-align: center; line-height: 1.6;">
                This device is already signed in as <strong>${esc(currentName)}</strong>.
            </p>
            <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 18px;">
                <button type="button" class="btn primary" id="device-continue">Continue to the app</button>
                <button type="button" class="btn ghost" id="device-switch">Sign out and use this code</button>
            </div>`);

        document.getElementById('device-continue').addEventListener('click', () => {
            window.location.hash = home;
        });
        document.getElementById('device-switch').addEventListener('click', async () => {
            await supabase.auth.signOut();
            localStorage.removeItem(DEVICE_KEY);
            renderDeviceLogin(container);
        });
        return;
    }

    container.innerHTML = shell(`
        <p class="muted" style="text-align: center; line-height: 1.6; margin-bottom: 18px;">
            Signing in as <strong>${esc(username)}</strong>. Enter your password to start using the till on this device.
        </p>
        <form id="device-form" class="login-form">
            <div class="input-group">
                <label>Username</label>
                <input type="text" class="login-input" value="${esc(username)}" readonly>
            </div>
            <div class="input-group">
                <label>Password</label>
                <input type="password" id="device-password" class="login-input" placeholder="Enter password" required autofocus>
            </div>
            <p id="device-error" style="display: none; color: var(--danger); font-size: 13px; margin-top: 6px;"></p>
            <button type="submit" style="margin-top: 10px;">Sign In</button>
        </form>
        <p style="text-align: center; margin-top: 16px; font-size: 12.5px;">
            <a href="#login" style="color: var(--text-muted);">Use a different account</a>
        </p>`);

    const form = document.getElementById('device-form');
    const errorEl = document.getElementById('device-error');

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        errorEl.style.display = 'none';
        try {
            const { data, error } = await supabase.auth.signInWithPassword({
                email,
                password: document.getElementById('device-password').value
            });
            if (error) throw error;

            const { data: profile, error: profileError } = await supabase
                .from('profiles')
                .select('full_name, role, category, organization_id, avatar_url')
                .eq('id', data.user.id)
                .single();
            if (profileError) throw profileError;

            setUser(profile.full_name, profile.role, profile.category, profile.organization_id, undefined, profile.avatar_url);
            setAccountIdentity(await accountIdentity().catch(() => null));

            // Record the device on the Port page. A manager's code never
            // expires; everyone else is signed out once their window closes.
            let sessionId = null;
            try {
                const { data: sessionRow, error: sessionError } = await supabase
                    .from('device_sessions')
                    .insert({
                        organization_id: profile.organization_id,
                        profile_id: data.user.id,
                        device_label: navigator.userAgent ? navigator.userAgent.slice(0, 180) : null,
                        expires_at: expiresAt > 0 ? new Date(expiresAt).toISOString() : null
                    })
                    .select('id')
                    .maybeSingle();
                if (!sessionError) sessionId = sessionRow?.id || null;
            } catch {
                /* device_sessions arrives with migration 011 */
            }

            if (expiresAt > 0 || sessionId) {
                localStorage.setItem(DEVICE_KEY, JSON.stringify({ expiresAt: expiresAt > 0 ? expiresAt : 0, sessionId }));
            } else {
                localStorage.removeItem(DEVICE_KEY);
            }

            window.location.hash = (profile.role === 'manager' || profile.role === 'admin') ? '#dashboard' : '#pos';
        } catch (error) {
            errorEl.textContent = 'Could not sign in: ' + error.message;
            errorEl.style.display = 'block';
            button.disabled = false;
        }
    });
}
