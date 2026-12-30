// sidebar.js
import { state } from '../state.js?v=171';
import { brandingOf } from '../utils/theme.js?v=171';
import { canOpen } from '../utils/access.js?v=171';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (path) => `<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">${path}</svg>`;

const ICONS = {
    companies: '<path d="M3 21h18"></path><path d="M5 21V7l7-4 7 4v14"></path><line x1="9" y1="10" x2="9" y2="10.01"></line><line x1="15" y1="10" x2="15" y2="10.01"></line><line x1="9" y1="14" x2="9" y2="14.01"></line><line x1="15" y1="14" x2="15" y2="14.01"></line>',
    team: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path>',
    messages: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>',
    queries: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>',
    pricing: '<line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>',
    pages: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line>',
    market: '<path d="M3.5 9.5L5 4.5h14l1.5 5z"></path><path d="M4.5 9.5v9.5a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V9.5"></path><path d="M9 12.5l2.5 2.5L9 17.5"></path><path d="M13.5 12.5L16 15l-2.5 2.5"></path>',
    jobs: '<path d="M9 7.5v-2A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5v2"></path><rect x="3.5" y="7.5" width="17" height="12.5" rx="2.5"></rect><path d="M9.5 17.5L12 15l2.5 2.5"></path><path d="M9.5 13.5L12 11l2.5 2.5"></path>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>'
};

// The platform console has its own sidebar: only the sections an owner actually
// administers, no business tabs. Items switch the panels already wired on
// #admin-tabs, so each one carries its panel key.
export function getConsoleSidebar(activeKey, sections) {
    return `
        <div class="sidebar-brand">
            <img class="brand-logo" src="/assets/logo.png?v=171" alt="KuikAR">
            <span class="brand-name">KuikAR</span>
        </div>
        <div class="nav-console-label">Platform console</div>

        <div class="nav-section">Manage</div>
        ${sections.map(s => `
            <a class="nav-item admin-nav ${activeKey === s.key ? 'active' : ''}" href="#admin" data-tab="${s.key}">
                ${svg(ICONS[s.key] || ICONS.pages)}
                <span>${esc(s.label)}</span>
            </a>`).join('')}

        <div class="sidebar-footer">
            <div class="nav-section">Signed in as</div>
            <div class="nav-item nav-user" style="cursor: default;">
                ${svg(ICONS.shield)}
                <span>${esc(state.user?.name || 'Owner')}</span>
            </div>
        </div>
    `;
}

export function getSidebar(activePage, userRole) {
    const brand = brandingOf(state.organization);
    const isAdmin = state.isPlatformAdmin;
    const has = (feature) => isAdmin || brand.features.includes(feature);
    // Support is asked of the same access table the router refuses with, so the
    // menu can never promise a page that then bounces the member back out.
    const supportOpen = canOpen('#support', userRole);

    const item = (key, href, icon, label) => `
        <a class="nav-item ${activePage === key ? 'active' : ''}" href="${href}">
            ${icon}
            <span>${label}</span>
        </a>`;

    const section = (label) => `<div class="nav-section">${label}</div>`;

    const basicItems = [
        has('analytics') && canOpen('#dashboard', userRole) ? item('dashboard', '#dashboard', svg('<line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line>'), 'Analytics') : '',
        has('pos') ? item('pos', '#pos', svg('<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path><line x1="3" y1="6" x2="21" y2="6"></line><path d="M16 10a4 4 0 0 1-8 0"></path>'), 'Point of Sale') : '',
        has('inventory') && canOpen('#inventory', userRole) ? item('inventory', '#inventory', svg('<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line>'), 'Inventory') : '',
        // Records is not an add-on: it stores no document, so it costs the business
        // nothing to have open and every member can stand behind what they attested.
        canOpen('#records', userRole) ? item('records', '#records', svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><polyline points="8.5 14.5 11 17 15.5 12.5"></polyline>'), 'Records') : ''
    ].filter(Boolean).join('');

    const addonItems = [
        has('management') && canOpen('#team', userRole) ? item('team', '#team', svg('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path>'), 'Management') : '',
        has('forum') ? item('forum', '#forum', svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>'), 'Forum') : '',
        has('port') ? item('port', '#port', svg('<rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line>'), 'Port') : ''
    ].filter(Boolean).join('');

    return `
        <div class="sidebar-brand">
            <img class="brand-logo" src="${esc(brand.logoUrl)}" alt="${esc(brand.appName)}">
            <span class="brand-name">${esc(brand.appName)}</span>
        </div>

        ${basicItems ? section('Workspace') + basicItems : ''}
        ${addonItems ? section('Add-ons') + addonItems : ''}

        <div class="sidebar-footer">
            ${section('Platform')}
            ${supportOpen ? item('support', '/support', svg('<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>'), 'Support') : ''}
            ${canOpen('#payments', userRole) ? item('payments', '#payments', svg('<rect x="1" y="4" width="22" height="16" rx="2" ry="2"></rect><line x1="1" y1="10" x2="23" y2="10"></line>'), 'Usage') : ''}
            ${item('settings', '#settings', svg('<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>'), 'Settings')}
            ${isAdmin ? item('admin', '#admin', svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>'), 'Platform Admin') : ''}
        </div>
    `;
}
