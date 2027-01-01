// topbar.js
// Shared page header: title on the left, then the two switches on the right — the nine dots that open
// the rest of KuikAR, and the avatar that opens the account. The corner is the same shape every other
// product draws: a round mark and nothing beside it. A name next to the avatar would be a second copy of
// the person, since the menu it opens already opens with their name and handle, and on a narrow screen it
// would push the two switches off the bar. What the menu holds is the person's own account — Settings,
// the hub doors and the way out — while the doors to the other products stay in the dots, drawn from what
// the backend says this login belongs to. Click handling lives in app.js so every view gets it.
import { state } from '../state.js?v=178';
import { isAdminHost, adminOrigin } from '../utils/env.js?v=178';
import { accountDoors, SIGN_OUT_LABEL } from '../utils/account-menu.js?v=178';
import { productsPanel, productsToggle } from './products.js?v=178';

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
                <button type="button" class="user-menu-btn" aria-expanded="false" aria-controls="user-menu"
                        aria-label="Your account" title="Your account">
                    <span class="user-avatar" aria-hidden="true">${user.avatarUrl
                        ? `<img src="${esc(user.avatarUrl)}" alt="">`
                        : esc(initials(user.name))}</span>
                </button>
                <div class="user-menu" id="user-menu" role="group" aria-label="Your account" hidden>
                    ${user.username ? `<p class="user-menu-who">${esc(user.name)}<span>@${esc(user.username)}</span></p>` : ''}
                    <a class="user-menu-item" href="#settings">Settings</a>
                    ${accountGroup(user)}
                    <div class="user-menu-foot">
                        <button type="button" class="user-menu-item danger" id="user-menu-signout">${SIGN_OUT_LABEL}</button>
                    </div>
                </div>
            </div>
        </header>`;
}
