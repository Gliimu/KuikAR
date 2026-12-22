// topbar.js
// Shared page header: title on the left, avatar button with an account menu on the
// right. That menu is the one place leaving lives, and it carries the same doors the
// account hub's own header carries — a till and a hub are the same person, so the way
// out and the way back to their settings must not differ by product. The doors to the
// other boards sit under those, and only for the roles that run the business: an
// attendant is offered their own page, the settings they are allowed to change, and
// nothing else. Click handling lives in app.js so every view gets it without extra
// wiring.
import { state } from '../state.js?v=160';
import { isBackOffice } from '../utils/access.js?v=160';
import { isAdminHost, adminOrigin, productOrigin } from '../utils/env.js?v=160';
import { accountDoors, SIGN_OUT_LABEL } from '../utils/account-menu.js?v=160';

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
        rows.push(`<a class="user-menu-item" href="${esc(market)}/shop/${esc(state.marketShop)}" target="_blank" rel="noopener">View shop</a>`);
    }
    if (state.jobCompany) {
        rows.push(`<a class="user-menu-item" href="${esc(jobs)}/company/${esc(state.jobCompany)}" target="_blank" rel="noopener">View job board</a>`);
    }
    rows.push(`<a class="user-menu-item" href="${esc(market)}">KuikAR Market</a>`);
    rows.push(`<a class="user-menu-item" href="${esc(jobs)}">KuikAR Jobs</a>`);
    rows.push('<a class="user-menu-item" href="/stores">Shops directory</a>');
    return rows.join('');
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
                <button type="button" class="user-menu-btn" aria-expanded="false" aria-controls="user-menu">
                    <span class="user-avatar" aria-hidden="true">${user.avatarUrl
                        ? `<img src="${esc(user.avatarUrl)}" alt="">`
                        : esc(initials(user.name))}</span>
                    <span class="user-menu-name">${esc(user.name)}</span>
                    <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
                </button>
                <div class="user-menu" id="user-menu" role="group" aria-label="Your account" hidden>
                    ${user.username ? `<p class="user-menu-who">${esc(user.name)}<span>@${esc(user.username)}</span></p>` : ''}
                    ${appMenu ? '<a class="user-menu-item" href="#profile">Profile</a>' : ''}
                    ${appMenu ? '<a class="user-menu-item" href="#settings">Settings</a>' : ''}
                    ${showDoors ? productDoors() : ''}
                    ${accountGroup(user)}
                    <div class="user-menu-foot">
                        <button type="button" class="user-menu-item danger" id="user-menu-signout">${SIGN_OUT_LABEL}</button>
                    </div>
                </div>
            </div>
        </header>`;
}
