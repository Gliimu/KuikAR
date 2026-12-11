// topbar.js
// Shared page header: title on the left, avatar button with a Profile /
// Settings / Sign out menu on the right. The doors to the other boards sit
// under those three, and only for the roles that run the business: an attendant
// is offered their own page, the settings they are allowed to change, and
// nothing else. Click handling lives in app.js so every view gets it without
// extra wiring.
import { state } from '../state.js?v=104';
import { isBackOffice } from '../utils/access.js?v=104';
import { isAdminHost, adminOrigin, productOrigin } from '../utils/env.js?v=104';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

// Every product wears the same door order: the thing this business runs on the
// other boards first, then the two public boards themselves.
function productDoors() {
    const market = productOrigin('shop');
    const jobs = productOrigin('jobs');
    const rows = [];
    if (state.marketShop) {
        rows.push(`<a class="user-menu-item" role="menuitem" href="${esc(market)}/shop/${esc(state.marketShop)}" target="_blank" rel="noopener">View shop</a>`);
    }
    if (state.jobCompany) {
        rows.push(`<a class="user-menu-item" role="menuitem" href="${esc(jobs)}/company/${esc(state.jobCompany)}" target="_blank" rel="noopener">View job board</a>`);
    }
    rows.push(`<a class="user-menu-item" role="menuitem" href="${esc(market)}">KuikAR Market</a>`);
    rows.push(`<a class="user-menu-item" role="menuitem" href="${esc(jobs)}">KuikAR Jobs</a>`);
    rows.push('<a class="user-menu-item" role="menuitem" href="/stores">Shops directory</a>');
    return rows.join('');
}

export function getTopbar(title, { adminLink = false } = {}) {
    const user = state.user || { name: 'Guest' };
    const onConsole = isAdminHost();
    // The staff page and the settings are everyone's. The doors to the rest of the
    // platform stay with the people who run the business — and with a visitor who
    // has no business at all, for whom they are the only way out of the terminal.
    const appMenu = !onConsole;
    const isStaff = !!state.user && !isBackOffice(user.role);
    const showDoors = appMenu && !isStaff;
    return `
        <header class="topbar">
            <h2>${esc(title)}</h2>
            <div class="topbar-user">
                ${adminLink && !onConsole ? `<a id="platform-admin-link" href="${esc(adminOrigin())}/#admin" style="display: none; font-size: 13px; color: var(--primary); text-decoration: none;">Platform console</a>` : ''}
                <button type="button" class="user-menu-btn" aria-haspopup="menu" aria-expanded="false">
                    <span class="user-avatar" aria-hidden="true">${user.avatarUrl
                        ? `<img src="${esc(user.avatarUrl)}" alt="">`
                        : esc(initials(user.name))}</span>
                    <span class="user-menu-name">${esc(user.name)}</span>
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
                </button>
                <div class="user-menu" role="menu" hidden>
                    ${appMenu ? '<a class="user-menu-item" role="menuitem" href="#profile">Profile</a>' : ''}
                    ${appMenu ? '<a class="user-menu-item" role="menuitem" href="#settings">Settings</a>' : ''}
                    ${showDoors ? productDoors() : ''}
                    <button type="button" class="user-menu-item danger" role="menuitem" id="user-menu-signout">Sign out</button>
                </div>
            </div>
        </header>`;
}
