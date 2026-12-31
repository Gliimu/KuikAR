// topbar.js
// Shared page header: title on the left, then the two switches on the right — the nine dots that open
// the rest of KuikAR, and the avatar that opens the account. That account menu used to carry doors to the
// other boards and to Profile and Settings; those rows are gone because the dots now hold the products
// and the sidebar already shows Profile and Settings, and a menu that repeats the page next to it is
// noise. What stays is the person's own account: the four hub doors and the way out. The doors to the
// rest of the platform are the same on every product, and a panel is drawn from what the backend says
// this login belongs to. Click handling lives in app.js so every view gets it without extra wiring.
import { state } from '../state.js?v=177';
import { isAdminHost, adminOrigin } from '../utils/env.js?v=177';
import { accountDoors, SIGN_OUT_LABEL } from '../utils/account-menu.js?v=177';
import { productsPanel, productsToggle } from './products.js?v=177';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

// The account's own doors, each leaving for the hub it is reached from. A till signs
// in as the business, so these only appear once the backend has said which person is
// behind it — an attendant with no account of their own is not offered a door to a
// room they cannot enter.
function accountGroup(user) {
    if (!user.username) return '';
    const rows = accountDoors().map((door) =>
        `<a class="user-menu-item" href="${esc(door.href)}" target="_blank" rel="noopener">${esc(door.label)}</a>`);
    return `<div class="user-menu-sep" role="presentation"></div>${rows.join('')}`;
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
                <button type="button" class="user-menu-btn" aria-expanded="false" aria-controls="user-menu">
                    <span class="user-avatar" aria-hidden="true">${user.avatarUrl
                        ? `<img src="${esc(user.avatarUrl)}" alt="">`
                        : esc(initials(user.name))}</span>
                    <span class="user-menu-name">${esc(user.name)}</span>
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
                </button>
                <div class="user-menu" id="user-menu" role="group" aria-label="Your account" hidden>
                    ${user.username ? `<p class="user-menu-who">${esc(user.name)}<span>@${esc(user.username)}</span></p>` : ''}
                    ${accountGroup(user)}
                    <div class="user-menu-foot">
                        <button type="button" class="user-menu-item danger" id="user-menu-signout">${SIGN_OUT_LABEL}</button>
                    </div>
                </div>
            </div>
        </header>`;
}
