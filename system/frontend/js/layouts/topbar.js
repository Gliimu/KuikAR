// topbar.js
// Shared page header: title on the left, then the two switches on the right — the nine dots that open
// the rest of KuikAR, and the avatar that opens the account's own rows. The corner is the same shape every
// other product draws: a round mark and nothing beside it, since a name there would be the person printed
// twice and, on a narrow screen, would push the two switches off the bar. What the avatar opens is this
// screen's own Settings and the way out: the account is a product like the rest, so its doors are listed
// in the dots rather than copied again underneath. Click handling lives in app.js for every view.
import { state } from '../state.js?v=180';
import { isAdminHost, adminOrigin } from '../utils/env.js?v=180';
import { SIGN_OUT_LABEL } from '../utils/account-menu.js?v=180';
import { productsPanel, productsToggle } from './products.js?v=180';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function getTopbar(title, { adminLink = false } = {}) {
    const user = state.user || { name: 'Guest' };
    const onConsole = isAdminHost();
    const appMenu = !onConsole;
    return `
        <header class="topbar">
            <h2>${esc(title)}</h2>
            <div class="topbar-user">
                ${adminLink && !onConsole ? `<a id="platform-admin-link" href="${esc(adminOrigin())}/#admin" style="display: none; font-size: 13px; color: var(--primary); text-decoration: none;">Platform console</a>` : ''}
                ${appMenu ? `<span class="topbar-switch">${productsToggle()}${productsPanel()}</span>` : ''}
                <button type="button" class="user-menu-btn" aria-expanded="false" aria-controls="user-menu"
                        aria-label="Your account" title="Your account">
                    <span class="user-avatar" aria-hidden="true">${user.avatarUrl
                        ? `<img src="${esc(user.avatarUrl)}" alt="">`
                        : esc(initials(user.name))}</span>
                </button>
                <div class="user-menu" id="user-menu" role="group" aria-label="Your account" hidden>
                    <a class="user-menu-item" href="#settings">Settings</a>
                    <div class="user-menu-foot">
                        <button type="button" class="user-menu-item danger" id="user-menu-signout">${SIGN_OUT_LABEL}</button>
                    </div>
                </div>
            </div>
        </header>`;
}
