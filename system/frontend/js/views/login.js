// login.js
import { setUser, setAccountIdentity } from '../state.js?v=159';
import { showModal } from '../utils/modal.js?v=159';
import { DEFAULT_LOGO } from '../utils/theme.js?v=159';
import { supabase } from '../config/supabaseClient.js?v=159';
import { isAdminHost } from '../utils/env.js?v=159';
import { loadSignInProfile } from '../utils/profile.js?v=159';
import { accountIdentity, rememberSession } from '../utils/sessionBridge.js?v=159';

import { BACKEND_URL } from '../config/backend.js?v=159';

export function renderLogin(container) {
    // A sign-in handed over from account.kuikar.com leaves a note only when the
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
                    <p>${onConsole ? 'platform console — sign in with your owner account' : 'POS / Terminal — sign in to continue'}</p>
                    ${onConsole ? '' : '<p class="login-summary">Sales, stock and your numbers from any device.</p>'}
                </div>
                
                <form id="login-form" class="login-form">
                    <div class="input-group">
                        <label>Business name or code</label>
                        <input type="text" id="business" class="login-input" placeholder="e.g. Gliimu Stores or 4821" value="${onConsole ? 'kuikar' : ''}" ${onConsole ? 'required' : ''}>
                        ${onConsole ? '' : '<span class="login-hint">Leave it empty to sign in with your KuIKAR account — you then finish on account.kuikar.com.</span>'}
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
                    ${onConsole ? '' : '<div style="margin-top: 12px;">New to KuikAR? <a href="https://account.kuikar.com#create" style="color: var(--primary);">Create a KuikAR account</a></div>'}
                    ${onConsole ? '' : '<div style="margin-top: 8px;">Shopping? <a href="/stores" style="color: var(--primary);">Browse the shops on KuikAR</a></div>'}
                    ${onConsole ? '' : '<div style="margin-top: 8px;">Not sure of your business code? <a href="#choose" style="color: var(--primary);">Choose your shop first</a></div>'}
                    <div style="margin-top: 8px;">Need help? <a href="#" id="login-support" style="color: var(--primary);">Contact support</a></div>
                </div>
            </div>
        </div>
    `;

    if (ssoExpired) {
        showModal('That sign-in link had expired. Open the tool again from account.kuikar.com, or sign in here with your business name.');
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
        const submit = document.querySelector('#login-form button[type="submit"]');

        try {
            // One KuikAR account is enough to walk in anywhere: with the
            // business box empty, the username and password are the person's
            // own, and the business they want to open is chosen next.
            if (!business && !onConsole) {
                submit.disabled = true;
                await enterAsAccount(rawUsername, password);
                return;
            }

            const lookup = await fetch(`${BACKEND_URL}/api/resolve-org`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ business })
            });
            const result = await lookup.json();
            if (!lookup.ok) throw new Error(result.error || 'Business not found');

            // Staff sign in at the till namespace: <business>.<username>@pos.kuikar.com
            // (bare <username> for the default business). A business started from
            // account.kuikar.com also has its own login at <business>.<their
            // username>@kuikar.com, so that is tried once as a fallback — the
            // manager may be using the handle they chose at the hub.
            const staffLocal = result.staff_prefix ? `${result.staff_prefix}.${rawUsername}` : rawUsername;
            const staffEmail = `${staffLocal}@pos.kuikar.com`;

            let { data, error } = await supabase.auth.signInWithPassword({
                email: staffEmail,
                password: password,
            });

            if (error && result.prefix) {
                const ownerEmail = `${result.prefix}.${rawUsername}${result.domain || '@kuikar.com'}`;
                ({ data, error } = await supabase.auth.signInWithPassword({
                    email: ownerEmail,
                    password: password,
                }));
            }

            if (error) throw error;

            // Share this sign-in before anything moves the page: the watcher
            // fires on its own schedule, and a business login that navigates
            // away first would leave the next product asking for a password.
            await rememberSession();

            const profile = await loadSignInProfile(data.user.id);

            setUser(profile.full_name, profile.role, profile.category, profile.organization_id, profile.must_change_password, profile.avatar_url);
            setAccountIdentity(await accountIdentity().catch(() => null));

            // A password the manager handed out only works until it is replaced.
            if (profile.must_change_password) {
                window.location.hash = '#set-password';
            } else if (profile.role === 'manager' || profile.role === 'admin') {
                window.location.hash = '#dashboard';
            } else {
                window.location.hash = '#pos';
            }

        } catch (error) {
            if (submit) submit.disabled = false;
            await showModal('Login failed: ' + error.message);
        }
    });
}

const ACCOUNT_DOMAIN = '@kuikar.com';

async function sessionToken() {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token || '';
}

// The person's own login: every personal sign-in finishes on account.kuikar.com,
// where the account details are completed and any business is opened from there.
// The shared cookie lands first, so the account page paints already signed in.
async function enterAsAccount(username, password) {
    const { error } = await supabase.auth.signInWithPassword({
        email: `${username}${ACCOUNT_DOMAIN}`,
        password
    });
    if (error) {
        throw new Error('No business was named, and that username and password are not a KuIKAR account either. If you are staff, type your business name.');
    }

    const token = await sessionToken();
    const response = await fetch(`${BACKEND_URL}/api/account/overview`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        await supabase.auth.signOut();
        throw new Error(body.error || 'That login is not a personal KuIKAR account.');
    }

    await rememberSession();
    window.location.assign('https://account.kuikar.com');
}

// Public support form for people who cannot sign in yet.
function openSupportModal() {
    // Whoever is stuck at this box has usually typed part of the answer already, so
    // the two fields that identify them start with what the sign-in form holds.
    const typedBusiness = document.getElementById('business')?.value.trim() || '';
    const typedUsername = document.getElementById('username')?.value.trim() || '';
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal-card" style="text-align: left;">
            <h3 style="margin-bottom: 6px;">Contact support</h3>
            <p class="muted small" style="margin-bottom: 16px;">No account needed — a sign-in that will not open is a good reason to write. Say which business and username, and we can find the account.</p>
            <form id="login-support-form" class="stack-form">
                <label>Your name<input type="text" id="support-name" required></label>
                <div class="field-pair">
                    <label>Username<input type="text" id="support-username" placeholder="What you type at sign-in" autocomplete="off"></label>
                    <label>Business name or code<input type="text" id="support-company" placeholder="e.g. Gliimu Stores or 4821" autocomplete="off"></label>
                </div>
                <label>Email or phone (optional)<input type="text" id="support-contact" placeholder="How should we reach you?"></label>
                <label>Message<textarea id="support-message" rows="5" placeholder="Type your message" required></textarea></label>
                <div class="modal-actions" style="margin-top: 4px;">
                    <button type="button" class="btn ghost" id="support-cancel">Cancel</button>
                    <button type="submit" class="btn primary" style="width: auto;">Send message</button>
                </div>
            </form>
        </div>`;
    document.body.appendChild(overlay);
    // Set through .value rather than the markup: these came from the sign-in inputs
    // and must not be read back as HTML.
    document.getElementById('support-company').value = typedBusiness;
    document.getElementById('support-username').value = typedUsername;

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
                    username: document.getElementById('support-username').value.trim(),
                    company: document.getElementById('support-company').value.trim(),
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
