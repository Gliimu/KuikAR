// choose.js
// A personal KuIKAR account that reached the terminal without naming a
// business. The person picks one here, and the backend hands its own login
// over; no second password is asked and nothing about a till is faked. A
// personal session with no business to open is not an error to be signed out
// of — the account page is the place to start one.

import { supabase } from '../config/supabaseClient.js?v=100';
import { BACKEND_URL } from '../config/backend.js?v=100';
import { showModal } from '../utils/modal.js?v=100';
import { esc } from '/market/js/format.js?v=100';
import { personalProfile, signOutEverywhere } from '../utils/sessionBridge.js?v=100';

export function renderChoose(container) {
    container.innerHTML = `
        <div class="login-container">
            <div class="login-card">
                <div class="login-header">
                    <span class="choose-face" id="choose-face" aria-hidden="true"></span>
                    <h1>Which business?</h1>
                    <p id="choose-as">signed in as your KuIKAR account</p>
                </div>
                <div id="choose-list">
                    <p class="login-hint">Reading the businesses on this account…</p>
                </div>
                <div class="login-footer">
                    <div><a href="https://kuikar.com/account" style="color: var(--primary);">Open your KuIKAR account</a></div>
                    <div style="margin-top: 8px;"><a href="#stores" style="color: var(--primary);">Browse the shops on KuIKAR</a></div>
                    <div style="margin-top: 8px;"><a href="#" id="choose-signout" style="color: var(--primary);">Sign out</a></div>
                </div>
            </div>
        </div>
    `;

    document.getElementById('choose-signout').addEventListener('click', async (e) => {
        e.preventDefault();
        await signOutEverywhere();
        window.location.assign('/#login');
    });

    load(container);
}

async function load(container) {
    const list = container.querySelector('#choose-list');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.hash = '#login';
        return;
    }

    // The picture chosen at kuikar.com/account is the same face on this screen:
    // the till a person opens belongs to a business, but the browser is still theirs.
    const me = await personalProfile().catch(() => null);
    if (me) {
        document.getElementById('choose-as').textContent = `signed in as ${me.name} (@${me.username})`;
        document.getElementById('choose-face').innerHTML = me.avatar_url
            ? `<img src="${esc(me.avatar_url)}" alt="">`
            : esc((me.name || me.username || '?').charAt(0).toUpperCase());
    }

    let body = {};
    try {
        const response = await fetch(`${BACKEND_URL}/api/account/overview`, {
            headers: { Authorization: `Bearer ${session.access_token}` }
        });
        body = await response.json().catch(() => ({}));
        if (response.status === 401) {
            // Not a personal account after all; the sign-in form is the honest
            // place to leave them.
            await supabase.auth.signOut();
            window.location.hash = '#login';
            return;
        }
        if (!response.ok) throw new Error(body.error || 'Could not read your businesses');
    } catch (error) {
        list.innerHTML = `<p class="login-hint">${error.message}. Check your connection and reload this page.</p>`;
        return;
    }

    const businesses = Array.isArray(body.businesses) ? body.businesses : [];
    if (!businesses.length) {
        list.innerHTML = `
            <p class="login-hint">This account does not run a business yet.</p>
            <a class="btn primary" href="https://kuikar.com/account"
               style="display:block;margin-top:10px;padding:12px 14px;text-align:center;text-decoration:none;">Start a business</a>
        `;
        return;
    }

    list.innerHTML = '';
    businesses.forEach((business) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn primary';
        button.style.cssText = 'display:block;width:100%;margin-top:8px;padding:12px 14px;text-align:left;';
        button.textContent = business.name;
        if (business.pos?.code) button.textContent += ` — ${business.pos.code}`;
        button.addEventListener('click', async () => {
            button.disabled = true;
            button.textContent = 'Opening…';
            try {
                const opened = await fetch(`${BACKEND_URL}/api/account/open`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                    body: JSON.stringify({ tool: 'pos', business_id: business.id })
                });
                const result = await opened.json().catch(() => ({}));
                if (!opened.ok) throw new Error(result.error || 'That business could not be opened.');
                window.location.assign(result.url);
            } catch (error) {
                await showModal(error.message);
                button.disabled = false;
                button.textContent = business.name;
            }
        });
        list.appendChild(button);
    });
}
