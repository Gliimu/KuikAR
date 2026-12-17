// choose.js
// A personal KuikAR account that reached the till without naming a business picks
// one here, and the backend hands that business's own login over: no second
// password is asked and nothing about a till is faked.
//
// There is no sign-out door. This page only moves a person forward — into a
// business, or to account.kuikar.com, which is where the account, its businesses
// and its sign-out all live.

import { supabase } from '../config/supabaseClient.js?v=146';
import { BACKEND_URL } from '../config/backend.js?v=146';
import { showModal } from '../utils/modal.js?v=146';
import { esc } from '/market/js/format.js?v=146';
import { personalProfile } from '../utils/sessionBridge.js?v=146';

// The same receipt drawing the landing pages use for this product, so the mark on
// a tile is the thing the person is about to open.
const POS_GLYPH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M6.6 3.6h10.8v15.6l-1.8-1.15-1.8 1.15-1.8-1.15-1.8 1.15-1.8-1.15V3.6Z"></path>' +
    '<g transform="translate(7.65 6.16) scale(0.37)" stroke-width="4.2">' +
    '<path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path></g>' +
    '</svg>';

export function renderChoose(container) {
    container.innerHTML = `
        <div class="login-container choose-screen">
            <div class="login-card choose-card">
                <div class="choose-brand">
                    <img src="/assets/logo.png?v=146" alt="" width="30" height="30">
                    <span>KuikAR</span>
                    <em>Point of sale</em>
                </div>

                <div class="choose-who">
                    <span class="choose-face" id="choose-face" aria-hidden="true"></span>
                    <div class="choose-who-words">
                        <strong id="choose-name">Your account</strong>
                        <span id="choose-as">Reading the businesses on this account…</span>
                    </div>
                </div>

                <h1 class="choose-title">Which business are you opening?</h1>
                <p class="choose-sub">Pick one and its till opens — you stay signed in as yourself, and a business never asks you for a second password. Staff at the counter sign in with the business code shown here.</p>

                <div id="choose-list" class="choose-list" hidden></div>

                <div class="choose-foot">
                    <a href="https://account.kuikar.com">Add or manage businesses</a>
                    <a href="#stores">Browse the shops on KuikAR</a>
                </div>
            </div>
        </div>
    `;

    load(container);
}

function tile(business) {
    const name = esc(business.name || 'Untitled business');
    const pos = business.pos;
    if (!pos) {
        return `
            <div class="choose-item choose-item-off">
                <span class="choose-chip" aria-hidden="true">${POS_GLYPH}</span>
                <span class="choose-words">
                    <span class="choose-item-name">${name}</span>
                    <span class="choose-meta">This business has no till yet.</span>
                </span>
                <a class="choose-go" href="https://account.kuikar.com">Set it up</a>
            </div>`;
    }
    const status = pos.status && pos.status !== 'active' ? ` · ${esc(pos.status)}` : '';
    return `
        <button type="button" class="choose-item" data-business="${esc(business.id)}">
            <span class="choose-chip" aria-hidden="true">${POS_GLYPH}</span>
            <span class="choose-words">
                <span class="choose-item-name">${name}</span>
                <span class="choose-meta">Code ${esc(pos.code || '—')}${status}</span>
            </span>
            <span class="choose-go">Open</span>
        </button>`;
}

async function load(container) {
    const list = container.querySelector('#choose-list');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.hash = '#login';
        return;
    }

    // The picture chosen at account.kuikar.com is the face of this screen: the till
    // a person opens belongs to a business, but the browser is still theirs.
    const me = await personalProfile().catch(() => null);
    if (me) {
        container.querySelector('#choose-name').textContent = me.name || me.username || 'Your account';
        container.querySelector('#choose-as').textContent = `@${me.username} — your KuikAR account`;
        container.querySelector('#choose-face').innerHTML = me.avatar_url
            ? `<img src="${esc(me.avatar_url)}" alt="">`
            : esc((me.name || me.username || '?').charAt(0).toUpperCase());
    } else {
        // No account row readable: say what is true rather than leave the loading
        // line on screen.
        container.querySelector('#choose-name').textContent = 'This browser';
        container.querySelector('#choose-as').textContent = 'Signed in with your KuikAR account';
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
        list.hidden = false;
        list.innerHTML = `<p class="choose-empty">${esc(error.message)}. Check your connection and reload this page.</p>`;
        return;
    }

    const businesses = Array.isArray(body.businesses) ? body.businesses : [];
    list.hidden = false;
    if (!businesses.length) {
        list.innerHTML = `
            <p class="choose-empty">No business runs on this account yet. Start one and it appears here.</p>
            <a class="choose-start" href="https://account.kuikar.com#create">Start a business</a>
        `;
        return;
    }

    list.innerHTML = businesses.map(tile).join('');
    list.addEventListener('click', async (event) => {
        const button = event.target.closest('button.choose-item');
        if (!button) return;
        const id = button.dataset.business;
        const business = businesses.find((b) => String(b.id) === String(id));
        button.disabled = true;
        button.querySelector('.choose-go').textContent = 'Opening…';
        try {
            const opened = await fetch(`${BACKEND_URL}/api/account/open`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify({ tool: 'pos', business_id: id })
            });
            const result = await opened.json().catch(() => ({}));
            if (!opened.ok) throw new Error(result.error || 'That business could not be opened.');
            window.location.assign(result.url);
        } catch (error) {
            button.disabled = false;
            button.querySelector('.choose-go').textContent = 'Open';
            showModal(
                `${error.message} You can still open ${business ? business.name : 'this business'} from account.kuikar.com.`,
                'Could not open'
            );
        }
    });
}
