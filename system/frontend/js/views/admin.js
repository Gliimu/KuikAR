// admin.js
// Platform console: companies, per-company team management, support queries,
// pricing and the footer/page editor.
import { state } from '../state.js?v=181';
import { getConsoleSidebar } from '../layouts/sidebar.js?v=181';
import { getTopbar } from '../layouts/topbar.js?v=181';
import { supabase } from '../config/supabaseClient.js?v=181';
import { showModal, showConfirm } from '../utils/modal.js?v=181';
import { getFooter } from '../layouts/footer.js?v=181';
import { invalidate } from '../utils/cache.js?v=181';
import { avatarDisc } from '../utils/avatar.js?v=181';

import { BACKEND_URL } from '../config/backend.js?v=181';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* The pricing form in one list: the box, the column it writes. One list means a dial cannot be
   added to the markup here and quietly left out of the save — which is exactly how the retired
   per-member prices survived in this form for a release after migration 060 took them away. */
const PRICING_FIELDS = [
    ['price-base', 'price_base_business'],
    ['members-included', 'members_included'],
    ['price-per-extra', 'price_per_extra_member'],
    ['addon-management', 'addon_management_monthly'],
    ['addon-forum', 'addon_forum_monthly'],
    ['addon-port', 'addon_port_monthly'],
    ['turnover-rate', 'turnover_rate_pct'],
    ['turnover-cap', 'turnover_cap_monthly'],
    ['market-regular-monthly', 'market_regular_monthly'],
    ['market-pro-monthly', 'market_pro_monthly'],
    ['market-promax-monthly', 'market_promax_monthly']
];

const FEATURE_LABELS = {
    analytics: 'Analytics',
    pos: 'Point of Sale',
    inventory: 'Inventory',
    management: 'Management',
    forum: 'Forum',
    port: 'Port'
};

const ROLE_OPTIONS = [
    { value: 'manager', label: 'Manager' },
    { value: 'admin', label: 'Admin' },
    { value: 'pos_attendant', label: 'POS Attendant' }
];

async function authHeaders() {
    const { data: { session } } = await supabase.auth.getSession();
    return {
        'Content-Type': 'application/json',
        ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
    };
}

async function api(path, options = {}) {
    const response = await fetch(`${BACKEND_URL}${path}`, { ...options, headers: await authHeaders() });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
}

// What this signed-in admin is allowed to open. A database without migration 028
// answers only user_id, and everyone on that list is treated as a full admin.
let adminPermissions = ['all'];

async function loadAdminAccess() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { allowed: false, permissions: [] };
    const { data, error } = await supabase
        .from('platform_admins')
        .select('user_id, permissions')
        .eq('user_id', user.id)
        .maybeSingle();
    if (!error) {
        adminPermissions = data
            ? (Array.isArray(data.permissions) ? data.permissions : ['all'])
            : [];
        return { allowed: !!data, permissions: adminPermissions };
    }
    const { data: legacy } = await supabase
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();
    adminPermissions = legacy ? ['all'] : [];
    return { allowed: !!legacy, permissions: adminPermissions };
}

const canUse = (scope) => adminPermissions.includes('all') || adminPermissions.includes(scope);

// The one sentence the console uses for each grant, in the same words as its tabs.
const SCOPE_WORDS = {
    all: 'Everything, including other admins',
    companies: 'Companies and subscriptions',
    team: 'Business team members',
    messages: 'Messages to businesses',
    queries: 'Support queries',
    pricing: 'Pricing',
    market: 'Market moderation',
    jobs: 'Job board moderation',
    ads: 'Short link moderation',
    places: 'Places pinned on the map',
    identity: 'Identity checks',
    pages: 'Pages and footer',
    blog: 'KuikAR blog entries',
    admins: 'Other platform admins'
};

const TABS = [
    { key: 'companies', label: 'Companies' },
    { key: 'team', label: 'Team' },
    { key: 'messages', label: 'Messages' },
    { key: 'queries', label: 'Queries' },
    { key: 'pricing', label: 'Pricing' },
    { key: 'market', label: 'Market' },
    { key: 'jobs', label: 'Jobs' },
    { key: 'ads', label: 'Ads' },
    { key: 'places', label: 'Places' },
    { key: 'identity', label: 'Identity' },
    { key: 'pages', label: 'Pages & Footer' },
    { key: 'blog', label: 'Blog' }
];

let threadPolling = null;
// The sidebar owns section switching; remembered so a re-render keeps the place.
let activeSection = 'companies';

function stopThreadPolling() {
    if (threadPolling) {
        clearInterval(threadPolling);
        threadPolling = null;
    }
}

window.addEventListener('hashchange', stopThreadPolling);

export async function renderAdmin(container) {
    const { allowed } = await loadAdminAccess();

    if (!allowed) {
        container.innerHTML = `
            <div class="login-container">
                <div class="login-card" style="text-align: center;">
                    <h1>Not authorized</h1>
                    <p class="muted" style="margin: 15px 0 25px;">This area is for platform administrators.</p>
                    <a href="#dashboard" style="color: var(--primary);">Back to dashboard</a>
                </div>
            </div>
        `;
        return;
    }

    // A limited admin sees only the sections they were given. The Team tab also
    // carries the platform admin list, so it stays when only "admins" is granted.
    const visibleTabs = TABS.filter(t => t.key === 'team'
        ? (canUse('team') || canUse('admins'))
        : canUse(t.key));
    if (!visibleTabs.some(t => t.key === activeSection)) {
        activeSection = visibleTabs[0]?.key || 'companies';
    }

    container.innerHTML = `
        <div class="app-layout">
            <aside class="sidebar">${getConsoleSidebar(activeSection, visibleTabs)}</aside>
            ${getTopbar('Platform Console')}
            <main class="main-content">
                <p class="muted" style="margin-bottom: 18px;">Manage every business, its team, the support inbox, the market, the job board and public pages.</p>

                <!-- Panel switching is driven from the console sidebar. -->
                <nav class="seg-tabs" id="admin-tabs" hidden>
                    ${visibleTabs.map(t => `<button class="seg-btn ${t.key === activeSection ? 'active' : ''}" data-tab="${t.key}">${t.label}</button>`).join('')}
                </nav>

                <section class="admin-panel" data-panel="companies">
                    <div class="card">
                        <div class="card-head">
                            <h3>Companies</h3>
                            <button class="btn ghost sm" id="refresh-orgs">Refresh</button>
                        </div>
                        <div class="table-wrap">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Business</th>
                                        <th>Features</th>
                                        <th>Members</th>
                                        <th>Subscription</th>
                                        <th>Status</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="orgs-table"></tbody>
                            </table>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="team">
                    <div class="card ${canUse('admins') ? '' : 'hidden'}" id="platform-admins-card" style="margin-bottom: 18px;">
                        <div class="card-head">
                            <h3>Platform admins</h3>
                            <button class="btn ghost sm" id="refresh-platform-admins">Refresh</button>
                        </div>
                        <p class="muted" style="font-size: 12px; margin-bottom: 14px;">
                            A full admin opens every tab. Give someone only the sections they need — a
                            limited admin cannot see or change the others. Removing an admin takes the
                            console away, not their KuikAR account.
                        </p>
                        <form id="platform-admin-form" class="inline-form" style="align-items: flex-start; flex-wrap: wrap; gap: 10px;">
                            <label style="min-width: 250px;">Their sign-in email
                                <input type="email" id="platform-admin-email" placeholder="name@pos.kuikar.com" required>
                            </label>
                            <div id="platform-admin-new-perms" style="display: flex; flex-wrap: wrap; gap: 4px 16px; max-width: 620px;"></div>
                            <button type="submit" class="btn primary sm">Add admin</button>
                        </form>
                        <div class="table-wrap" style="margin-top: 14px;">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Admin</th>
                                        <th>Access</th>
                                        <th>Added</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="platform-admins-table"></tbody>
                            </table>
                        </div>
                    </div>

                    <div class="two-col ${canUse('team') ? '' : 'hidden'}" id="business-team">
                        <div class="card">
                            <h3 style="margin-bottom: 16px;">Add team member</h3>
                            <form id="admin-member-form" class="stack-form">
                                <label>Business<select id="member-org" required></select></label>
                                <label>Full name<input type="text" id="member-name" placeholder="e.g. Ada Obi" required></label>
                                <label>Username<input type="text" id="member-username" placeholder="e.g. ada" required></label>
                                <label>Role
                                    <select id="member-role">
                                        ${ROLE_OPTIONS.map(r => `<option value="${r.value}">${r.label}</option>`).join('')}
                                    </select>
                                </label>
                                <label>Job title (optional)<input type="text" id="member-title" placeholder="e.g. Cashier"></label>
                                <label>Department (optional)<input type="text" id="member-department" placeholder="e.g. Bar"></label>
                                <button type="submit" class="btn primary">Add member</button>
                            </form>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">New members sign in with the business code, their username and the default password.</p>
                        </div>
                        <div class="card">
                            <div class="card-head">
                                <h3>Team members</h3>
                                <button class="btn ghost sm" id="refresh-members">Refresh</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Name</th>
                                            <th>Username</th>
                                            <th>Role</th>
                                            <th>Department</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="members-table"></tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="messages">
                    <div class="two-col">
                        <div class="card">
                            <div class="card-head">
                                <h3>Conversations</h3>
                                <button class="btn ghost sm" id="refresh-threads">Refresh</button>
                            </div>
                            <div id="threads-list" class="thread-list"><p class="muted">Loading...</p></div>
                        </div>
                        <div class="card">
                            <div class="card-head">
                                <h3 id="thread-title">Select a business</h3>
                                <button class="btn ghost sm" id="thread-refresh" style="display: none;">Refresh</button>
                            </div>
                            <div id="thread-view">
                                <p class="muted">Pick a conversation on the left to read and reply.</p>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="queries">
                    <div class="card">
                        <div class="card-head">
                            <h3>Support queries</h3>
                            <button class="btn ghost sm" id="refresh-queries">Refresh</button>
                        </div>
                        <div id="queries-list" class="query-list"></div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="pricing">
                    <div class="card">
                        <h3 style="margin-bottom: 8px;">Pricing settings</h3>
                        <p class="muted" style="font-size: 13px; margin-bottom: 14px;">
                            These are the published prices. A bill is priced by the list its month opened with, so
                            moving a figure here changes the bills that start after it — never one already accruing,
                            and never a statement that has closed.
                        </p>
                        <form id="pricing-form" class="inline-form">
                            <label>Workspace (₦ per month)
                                <input type="number" id="price-base" min="100" max="1000000" style="width: 170px;">
                            </label>
                            <label>Staff the workspace includes
                                <input type="number" id="members-included" min="1" max="100" style="width: 130px;">
                            </label>
                            <label>Each extra staff (₦ per month)
                                <input type="number" id="price-per-extra" min="0" max="100000" style="width: 170px;">
                            </label>
                            <label>Management (₦ flat per month)
                                <input type="number" id="addon-management" min="0" max="1000000" style="width: 170px;">
                            </label>
                            <label>Forum (₦ flat per month)
                                <input type="number" id="addon-forum" min="0" max="1000000" style="width: 170px;">
                            </label>
                            <label>Port (₦ flat per month)
                                <input type="number" id="addon-port" min="0" max="1000000" style="width: 170px;">
                            </label>
                            <label>Turnover (% of till takings)
                                <input type="number" id="turnover-rate" min="0" max="10" style="width: 130px;">
                            </label>
                            <label>Turnover cap (₦ per month)
                                <input type="number" id="turnover-cap" min="0" max="100000000" style="width: 170px;">
                            </label>
                            <label>Default trial (days)
                                <input type="number" id="trial-days" min="0" max="90" style="width: 120px;">
                            </label>
                            <label>Market Regular (₦ per month)
                                <input type="number" id="market-regular-monthly" min="100" max="100000" style="width: 170px;">
                            </label>
                            <label>Market Pro (₦ per month)
                                <input type="number" id="market-pro-monthly" min="100" max="100000" style="width: 170px;">
                            </label>
                            <label>Market Promax (₦ per month)
                                <input type="number" id="market-promax-monthly" min="100" max="100000" style="width: 170px;">
                            </label>
                            <button type="submit" class="btn primary">Save pricing</button>
                        </form>
                    </div>
                    <div class="card" style="margin-top: 18px;">
                        <h3 style="margin-bottom: 8px;">The board's announcement</h3>
                        <p class="muted" style="font-size: 13px; margin-bottom: 14px;">
                            One line that appears above the header on shop.kuikar.com, for everybody. A promotion,
                            a seasonal greeting, or a fact like "Open a shop for free now". A visitor can dismiss it,
                            and it returns the day you write a different line.
                        </p>
                        <form id="strip-form" class="stack-form">
                            <label>What it says
                                <input type="text" id="strip-text" maxlength="160" placeholder="e.g. New year, new sellers — rent space free">
                            </label>
                            <label>Where it goes (optional)
                                <input type="text" id="strip-href" placeholder="e.g. /start-selling">
                            </label>
                            <label style="flex-direction: row; align-items: center; gap: 8px;">
                                <input type="checkbox" id="strip-on" style="width: auto;"> Show this line on the board
                            </label>
                            <button type="submit" class="btn primary">Save announcement</button>
                        </form>
                        <p class="muted" style="font-size: 12px; margin-top: 12px;">
                            The link is a page of our own only, written the way this board's paths are written
                            (<code>/start-selling</code>, <code>/c/electronics</code>) — a banner cannot send a buyer
                            off KuikAR. A board can also say nothing: leave it switched off and the line is gone.
                        </p>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="pages">
                    <div class="two-col">
                        <div class="card">
                            <h3 style="margin-bottom: 16px;">Edit page</h3>
                            <form id="pages-form" class="stack-form">
                                <label>Page<select id="page-slug"></select></label>
                                <label>Title<input type="text" id="page-title" placeholder="Page title"></label>
                                <label style="flex-direction: row; align-items: center; gap: 8px;">
                                    <input type="checkbox" id="page-footer" style="width: auto;"> Show link in footer
                                </label>
                                <label>Footer order<input type="number" id="page-order" min="0" style="width: 120px;"></label>
                                <label>Content<textarea id="page-content" rows="14" placeholder="Page content"></textarea></label>
                                <button type="submit" class="btn primary">Save page</button>
                            </form>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">Saving a page called <code>terms</code> or <code>privacy</code> changes nothing a customer reads: both documents now live at kuikar.com and are written in the codebase, so every product can quote one copy.</p>
                        </div>
                        <div class="card">
                            <h3 style="margin-bottom: 16px;">Add a new page</h3>
                            <form id="new-page-form" class="stack-form">
                                <label>Address (slug)<input type="text" id="new-page-slug" placeholder="e.g. faq" required></label>
                                <label>Title<input type="text" id="new-page-title" placeholder="e.g. Frequently Asked Questions" required></label>
                                <label style="flex-direction: row; align-items: center; gap: 8px;">
                                    <input type="checkbox" id="new-page-footer" checked style="width: auto;"> Show link in footer
                                </label>
                                <button type="submit" class="btn primary">Create page</button>
                            </form>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">Pages appear in the footer for every business. The link opens at <code>/&lt;slug&gt;</code>.</p>
                        </div>
                    </div>
                </section>

                <!-- KuikAR's own blog (migration 076). The platform writes here and nobody else: a business has no
                     page to publish on, which is the whole difference from the product 052 built and why there is no
                     queue, no takedown and no reason attached to anything on this page. -->
                <section class="admin-panel hidden" data-panel="blog">
                    <div class="two-col">
                        <div class="card">
                            <div class="card-head">
                                <h3>Entries</h3>
                                <button class="btn ghost sm" id="refresh-blog">Refresh</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Headline</th>
                                            <th>Address</th>
                                            <th>State</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="blog-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                What stands on blog.kuikar.com, newest first. A reader signs in for none of it: the
                                page is reached from the footer of every product. There is no link out, no picture and
                                no count of who read it, because none of that is a thing this page is for.
                            </p>
                        </div>

                        <div class="card">
                            <h3 style="margin-bottom: 16px;" id="blog-form-head">Write an entry</h3>
                            <form id="blog-form" class="stack-form">
                                <input type="hidden" id="blog-id">
                                <label>Headline
                                    <input type="text" id="blog-title" maxlength="140" placeholder="e.g. Delivery opens for every shop" required>
                                </label>
                                <label>Kind
                                    <select id="blog-kind">
                                        <option value="update">What's new</option>
                                        <option value="news">News</option>
                                    </select>
                                </label>
                                <label>Standfirst
                                    <textarea id="blog-stand" rows="2" maxlength="240" placeholder="One line under the headline. Left empty, the list prints your opening line instead."></textarea>
                                </label>
                                <label>Body
                                    <textarea id="blog-body" rows="10" placeholder="Plain paragraphs, separated by a blank line. No links, no formatting." required></textarea>
                                </label>
                                <label>Address (optional)
                                    <input type="text" id="blog-slug" maxlength="60" placeholder="built from the headline">
                                </label>
                                <label>Byline
                                    <input type="text" id="blog-author" maxlength="60" placeholder="your name, or The KuikAR team">
                                </label>
                                <button type="submit" class="btn primary" id="blog-save">Save as draft</button>
                            </form>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                Saving keeps it a draft  nobody reads it until you publish. Publishing needs a
                                headline and a paragraph, and stamps the day it first appeared. Putting an entry back
                                to draft keeps that day, because it happened.
                            </p>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="market">
                    <div class="card" style="margin-bottom: 18px;">
                        <div class="stat-strip" id="market-stats" style="margin-bottom: 0;">
                            <p class="muted">Loading...</p>
                        </div>
                    </div>

                    <div class="seg-tabs" id="market-subtabs">
                        <button class="seg-btn active" data-mtab="vendors">Shops</button>
                        <button class="seg-btn" data-mtab="listings">Listings</button>
                        <button class="seg-btn" data-mtab="reports">Reports</button>
                        <button class="seg-btn" data-mtab="categories">Categories</button>
                        <button class="seg-btn" data-mtab="log">History</button>
                    </div>

                    <div class="mk-panel" data-mpanel="vendors">
                        <div class="card">
                            <div class="card-head">
                                <h3>Vendor shops</h3>
                                <button class="btn ghost sm" id="refresh-market-vendors">Refresh</button>
                            </div>
                            <div class="filter-row" id="market-vendor-filters">
                                <button class="filter-btn active" data-status="">All</button>
                                <button class="filter-btn" data-status="pending">Pending</button>
                                <button class="filter-btn" data-status="approved">Approved</button>
                                <button class="filter-btn" data-status="suspended">Suspended</button>
                                <button class="filter-btn" data-status="rejected">Rejected</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Shop</th>
                                            <th>Owner</th>
                                            <th>Contact</th>
                                            <th>Board</th>
                                            <th>Applied</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="market-vendors-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                The board shows every approved shop at once; the identity check, not the approval, is
                                what lets it post. A suspended or rejected shop has its listings taken down with it.
                            </p>
                        </div>
                    </div>

                    <div class="mk-panel hidden" data-mpanel="listings">
                        <div class="card">
                            <div class="card-head">
                                <h3>Listings</h3>
                                <button class="btn ghost sm" id="refresh-market-listings">Refresh</button>
                            </div>
                            <div class="filter-row" id="market-listing-filters">
                                <button class="filter-btn active" data-status="live">On the board</button>
                                <button class="filter-btn" data-status="removed">Taken down</button>
                                <button class="filter-btn" data-status="sold">Sold</button>
                            </div>
                            <form class="inline-form" id="market-listing-search" style="margin-bottom: 14px;">
                                <label>Search<input type="text" id="market-listing-q" placeholder="title or description"></label>
                                <button type="submit" class="btn ghost sm">Search</button>
                            </form>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Listing</th>
                                            <th>Shop</th>
                                            <th>Price</th>
                                            <th>Views</th>
                                            <th>Posted</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="market-listings-table"></tbody>
                                </table>
                            </div>
                        </div>
                    </div>

                    <div class="mk-panel hidden" data-mpanel="reports">
                        <div class="card">
                            <div class="card-head">
                                <h3>Buyer reports</h3>
                                <button class="btn ghost sm" id="refresh-market-reports">Refresh</button>
                            </div>
                            <div class="filter-row" id="market-report-filters">
                                <button class="filter-btn active" data-status="open">Open</button>
                                <button class="filter-btn" data-status="actioned">Actioned</button>
                                <button class="filter-btn" data-status="dismissed">Dismissed</button>
                                <button class="filter-btn" data-status="">All</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Reported</th>
                                            <th>What is wrong</th>
                                            <th>Buyer</th>
                                            <th>Arrived</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="market-reports-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                A report is a buyer telling KuikAR about a shop, not a message to the shop: the seller
                                never sees who wrote it or what was written. Closing one needs a sentence about what
                                was decided, and that sentence goes into the history tab.
                            </p>
                        </div>
                    </div>

                    <div class="mk-panel hidden" data-mpanel="categories">
                        <div class="two-col">
                            <div class="card">
                                <div class="card-head">
                                    <h3>Categories</h3>
                                    <button class="btn ghost sm" id="refresh-market-categories">Refresh</button>
                                </div>
                                <div class="table-wrap">
                                    <table class="data-table">
                                        <thead>
                                            <tr>
                                                <th>Name</th>
                                                <th>Address</th>
                                                <th>Order</th>
                                                <th style="text-align: right;">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody id="market-categories-table"></tbody>
                                    </table>
                                </div>
                            </div>
                            <div class="card">
                                <h3 style="margin-bottom: 16px;">Add a category</h3>
                                <form id="market-category-form" class="stack-form">
                                    <label>Name<input type="text" id="mk-cat-name" placeholder="e.g. Building materials" required></label>
                                    <label>Address (slug)<input type="text" id="mk-cat-slug" placeholder="built from the name"></label>
                                    <label>Order<input type="number" id="mk-cat-order" value="100" style="width: 120px;"></label>
                                    <button type="submit" class="btn primary">Add category</button>
                                </form>
                                <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                    The market browse page shows active categories only, in this order.
                                </p>
                            </div>
                        </div>
                    </div>
                    <div class="mk-panel hidden" data-mpanel="log">
                        <div class="card">
                            <div class="card-head">
                                <h3>Moderation history</h3>
                                <button class="btn ghost sm" id="refresh-market-log">Refresh</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>When</th>
                                            <th>Who</th>
                                            <th>What</th>
                                            <th>Detail</th>
                                        </tr>
                                    </thead>
                                    <tbody id="market-log-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                Every decision this console has made about the board, newest first, with the account
                                that made it. A takedown or a suspension with no line here was not made from here.
                            </p>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="jobs">
                    <div class="card" style="margin-bottom: 18px;">
                        <div class="stat-strip" id="jobs-stats" style="margin-bottom: 0;">
                            <p class="muted">Loading...</p>
                        </div>
                    </div>

                    <div class="seg-tabs" id="jobs-subtabs">
                        <button class="seg-btn active" data-jtab="companies">Companies</button>
                        <button class="seg-btn" data-jtab="postings">Vacancies</button>
                        <button class="seg-btn" data-jtab="reports">Reports</button>
                        <button class="seg-btn" data-jtab="categories">Categories</button>
                        <button class="seg-btn" data-jtab="log">History</button>
                    </div>

                    <div class="jp-panel" data-jpanel="companies">
                        <div class="card">
                            <div class="card-head">
                                <h3>Company accounts</h3>
                                <button class="btn ghost sm" id="refresh-jobs-companies">Refresh</button>
                            </div>
                            <div class="filter-row" id="jobs-company-filters">
                                <button class="filter-btn active" data-status="">All</button>
                                <button class="filter-btn" data-status="pending">Pending</button>
                                <button class="filter-btn" data-status="approved">Approved</button>
                                <button class="filter-btn" data-status="suspended">Suspended</button>
                                <button class="filter-btn" data-status="rejected">Rejected</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Company</th>
                                            <th>Contact</th>
                                            <th>Board</th>
                                            <th>Applied</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="jobs-companies-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                The board shows every approved company at once; the identity check, not the approval, is
                                what lets it post. A suspended or rejected
                                company has its live vacancies taken down with it.
                            </p>
                        </div>
                    </div>

                    <div class="jp-panel hidden" data-jpanel="postings">
                        <div class="card">
                            <div class="card-head">
                                <h3>Vacancies</h3>
                                <button class="btn ghost sm" id="refresh-jobs-postings">Refresh</button>
                            </div>
                            <div class="filter-row" id="jobs-posting-filters">
                                <button class="filter-btn active" data-status="live">On the board</button>
                                <button class="filter-btn" data-status="removed">Taken down</button>
                                <button class="filter-btn" data-status="closed">Closed</button>
                            </div>
                            <form class="inline-form" id="jobs-posting-search" style="margin-bottom: 14px;">
                                <label>Search<input type="text" id="jobs-posting-q" placeholder="title or description"></label>
                                <button type="submit" class="btn ghost sm">Search</button>
                            </form>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Vacancy</th>
                                            <th>Company</th>
                                            <th>Pay</th>
                                            <th>Views</th>
                                            <th>Posted</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="jobs-postings-table"></tbody>
                                </table>
                            </div>
                        </div>
                    </div>

                    <div class="jp-panel hidden" data-jpanel="reports">
                        <div class="card">
                            <div class="card-head">
                                <h3>Reader reports</h3>
                                <button class="btn ghost sm" id="refresh-jobs-reports">Refresh</button>
                            </div>
                            <div class="filter-row" id="jobs-report-filters">
                                <button class="filter-btn active" data-status="open">Open</button>
                                <button class="filter-btn" data-status="actioned">Actioned</button>
                                <button class="filter-btn" data-status="dismissed">Dismissed</button>
                                <button class="filter-btn" data-status="">All</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Reported</th>
                                            <th>What is wrong</th>
                                            <th>Reader</th>
                                            <th>Arrived</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="jobs-reports-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                A report is a reader telling KuikAR about a company or vacancy, not a message to the
                                company. Closing one needs a sentence about what was decided, and that sentence goes
                                into the history tab.
                            </p>
                        </div>
                    </div>

                    <div class="jp-panel hidden" data-jpanel="categories">
                        <div class="two-col">
                            <div class="card">
                                <div class="card-head">
                                    <h3>Categories</h3>
                                    <button class="btn ghost sm" id="refresh-jobs-categories">Refresh</button>
                                </div>
                                <div class="table-wrap">
                                    <table class="data-table">
                                        <thead>
                                            <tr>
                                                <th>Name</th>
                                                <th>Address</th>
                                                <th>Order</th>
                                                <th style="text-align: right;">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody id="jobs-categories-table"></tbody>
                                    </table>
                                </div>
                            </div>
                            <div class="card">
                                <h3 style="margin-bottom: 16px;">Add a category</h3>
                                <form id="jobs-category-form" class="stack-form">
                                    <label>Name<input type="text" id="job-cat-name" placeholder="e.g. Logistics" required></label>
                                    <label>Address (slug)<input type="text" id="job-cat-slug" placeholder="built from the name"></label>
                                    <label>Order<input type="number" id="job-cat-order" value="100" style="width: 120px;"></label>
                                    <button type="submit" class="btn primary">Add category</button>
                                </form>
                                <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                    The job board shows active categories only, in this order.
                                </p>
                            </div>
                        </div>
                    </div>

                    <div class="jp-panel hidden" data-jpanel="log">
                        <div class="card">
                            <div class="card-head">
                                <h3>Moderation history</h3>
                                <button class="btn ghost sm" id="refresh-jobs-log">Refresh</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>When</th>
                                            <th>Who</th>
                                            <th>What</th>
                                            <th>Detail</th>
                                        </tr>
                                    </thead>
                                    <tbody id="jobs-log-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                Every decision this console has made about the job board, newest first, with the
                                account that made it.
                            </p>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="ads">
                    <div class="card" id="ads-links-card">
                        <div class="card-head">
                            <h3>Short links</h3>
                            <button class="btn ghost sm" id="refresh-ads-links">Refresh</button>
                        </div>
                        <div class="table-wrap">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Link</th>
                                        <th>Points to</th>
                                        <th>Owner</th>
                                        <th>Clicks</th>
                                        <th>State</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="ads-links-table"></tbody>
                            </table>
                        </div>
                        <p class="muted" style="font-size: 12px; margin-top: 12px;">
                            Every short link on s., l. and sl.kuikar.com and where it really points. New destinations are
                            screened before they are saved; a blocked link stops opening at once and its owner
                            cannot restore it. Reports come from the ad door's "Report this link" button.
                        </p>
                    </div>
                    <div class="card" id="ads-partners-card">
                        <div class="card-head">
                            <h3>Site partnerships</h3>
                            <button class="btn ghost sm" id="refresh-partners">Refresh</button>
                        </div>
                        <div class="table-wrap">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Site</th>
                                        <th>Owner</th>
                                        <th>Paid views</th>
                                        <th>Their share</th>
                                        <th>State</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="ads-partners-table"></tbody>
                            </table>
                        </div>
                        <p class="muted" style="font-size: 12px; margin-top: 12px;">
                            A partner carries KuikAR ads on a page of their own and earns a share of the naira those
                            views billed an advertiser. Approving an address is a decision about a real page, so
                            nothing runs from it until a person has looked. Closing a period writes the report; the
                            partner agreeing to it is what makes the money owed, and the payment is recorded here by
                            whoever actually moved it.
                        </p>
                        <div class="table-wrap" style="margin-top: 18px;">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Report</th>
                                        <th>Partner</th>
                                        <th>Views</th>
                                        <th>Owed</th>
                                        <th>State</th>
                                        <th style="text-align: right;">Payment</th>
                                    </tr>
                                </thead>
                                <tbody id="ads-reports-table"></tbody>
                            </table>
                        </div>
                    </div>
                </section>

                <!-- Migration 074's own layer. A shop pins its own door from Market → Shop details; this shelf is
                     for the places the map has no answer for — the bank, the filling station, the junction a rider
                     actually names — and every point on it comes from a person's hand, never from a guess. -->
                <section class="admin-panel hidden" data-panel="places">
                    <div class="two-col">
                        <div class="card">
                            <div class="card-head">
                                <h3>Places KuikAR pinned</h3>
                                <button class="btn ghost sm" id="refresh-places">Refresh</button>
                            </div>
                            <div class="table-wrap">
                                <table class="data-table">
                                    <thead>
                                        <tr>
                                            <th>Place</th>
                                            <th>Kind</th>
                                            <th>Point</th>
                                            <th style="text-align: right;">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody id="places-table"></tbody>
                                </table>
                            </div>
                            <p class="muted" style="font-size: 12px; margin-top: 12px;">
                                These marks show on nav.kuikar.com in Nav green, beside the shops that pinned
                                themselves. A shop's own pin is not on this list: it belongs to the shop and is
                                edited from its Market details. A place only earns a mark here once the map has
                                been asked and stayed silent.
                            </p>
                        </div>

                        <div class="card">
                            <h3 style="margin-bottom: 16px;" id="place-form-head">Pin a place</h3>
                            <form id="place-form" class="stack-form">
                                <label>Name
                                    <input id="place-name" maxlength="120" required placeholder="Chicken Republic, Mpape">
                                </label>
                                <div class="field-pair">
                                    <label>Kind<select id="place-kind"></select></label>
                                    <label>Town / area<input id="place-town" maxlength="80" placeholder="Mpape"></label>
                                </div>
                                <div class="field-pair">
                                    <label>State<input id="place-state" maxlength="80" placeholder="FCT"></label>
                                    <label>How a rider knows it<input id="place-note" maxlength="200" placeholder="By the underbridge"></label>
                                </div>
                                <label>Find it on the map
                                    <span style="display: flex; gap: 8px; align-items: flex-end;">
                                        <input id="place-q" maxlength="90" placeholder="The street or area, not the shop" style="flex: 1;">
                                        <button type="button" class="btn ghost sm" id="place-find">Search</button>
                                    </span>
                                </label>
                                <div class="places-list" id="place-list" hidden></div>
                                <div class="places-map" id="place-map"></div>
                                <p class="muted" style="font-size: 12px;" id="place-say">
                                    Search first, then move the mark to the door itself: a suburb centroid is not a
                                    gate, and a place the map does not know has no point to take.
                                </p>
                                <div style="display: flex; gap: 8px; align-items: center;">
                                    <button type="submit" class="btn primary" id="place-save">Pin this place</button>
                                    <button type="button" class="btn ghost" id="place-cancel" hidden>Stop editing</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </section>

                <section class="admin-panel hidden" data-panel="identity">
                    <div class="seg-tabs" id="identity-subtabs">
                        <button class="seg-btn active" data-istatus="pending">Waiting</button>
                        <button class="seg-btn" data-istatus="verified">Passed</button>
                        <button class="seg-btn" data-istatus="rejected">Not matched</button>
                    </div>
                    <div class="card" id="identity-checks-card">
                        <div class="card-head">
                            <h3>Identity checks</h3>
                            <button class="btn ghost sm" id="refresh-identity">Refresh</button>
                        </div>
                        <div class="table-wrap">
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>Seller</th>
                                        <th>Name on ID</th>
                                        <th>Number</th>
                                        <th>Checked by</th>
                                        <th>Submitted</th>
                                        <th style="text-align: right;">Actions</th>
                                    </tr>
                                </thead>
                                <tbody id="identity-table"></tbody>
                            </table>
                        </div>
                        <p class="muted" style="font-size: 12px; margin-top: 12px;">
                            A passing check is what unlocks posting on the shop or the company; it is not an
                            inspection of the goods or the job. Pictures are opened through a five-minute link and
                            deleted when the row is decided.
                        </p>
                    </div>
                </section>

                ${getFooter()}
            </main>
        </div>
    `;


    // Tabs
    const tabs = document.getElementById('admin-tabs');
    tabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        document.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.admin-panel').forEach(p => {
            p.classList.toggle('hidden', p.dataset.panel !== btn.dataset.tab);
        });
        if (btn.dataset.tab !== 'messages') stopThreadPolling();
        if (btn.dataset.tab === 'messages') {
            loadThreads();
            if (activeThreadOrg) openThread(activeThreadOrg);
        }
        if (btn.dataset.tab === 'market') loadMarket();
        if (btn.dataset.tab === 'jobs') loadJobs();
        if (btn.dataset.tab === 'ads') { loadAds(); loadPartners(); }
        if (btn.dataset.tab === 'places') loadPlaces();
        if (btn.dataset.tab === 'blog') loadBlog();
        if (btn.dataset.tab === 'identity') openIdentity();
    });

    function showTab(key) {
        const btn = tabs.querySelector(`.seg-btn[data-tab="${key}"]`);
        if (btn) btn.click();
    }

    // The console sidebar is the section picker; the hidden tab strip does the
    // panel work so both entry points stay in sync.
    document.querySelectorAll('.admin-nav').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            activeSection = link.dataset.tab;
            document.querySelectorAll('.admin-nav').forEach(n => n.classList.toggle('active', n === link));
            showTab(link.dataset.tab);
        });
    });

    if (activeSection !== 'companies') showTab(activeSection);

    let orgs = [];

    async function loadOrgs() {
        const tbody = document.getElementById('orgs-table');
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';

        try {
            orgs = await api('/api/admin/orgs');
            fillOrgSelects();
            tbody.innerHTML = orgs.map(o => {
                const sub = o.subscription;
                const subText = sub
                    ? `${esc(sub.plan || '')} · ${esc(sub.status || '')}${sub.trial_end_date && sub.status === 'trial' ? ` (trial ends ${new Date(sub.trial_end_date).toLocaleDateString()})` : ''}`
                    : 'No subscription';
                const features = (o.enabled_features || []).map(f => FEATURE_LABELS[f]).filter(Boolean).join(', ') || '—';
                return `
                <tr>
                    <td>
                        ${esc(o.name || `Business ${o.code || ''}`)}
                        <div class="muted small">${esc(o.slug)} · #${esc(o.code || '—')}</div>
                    </td>
                    <td class="small">${features}</td>
                    <td>${o.member_count}</td>
                    <td class="small" style="text-transform: capitalize;">${subText}</td>
                    <td><span class="badge ${o.status === 'active' ? 'ok' : 'off'}">${esc(o.status)}</span></td>
                    <td>
                        <div class="row-actions">
                            <button class="btn ghost sm team-btn" data-id="${o.id}">Team</button>
                            <button class="btn ghost sm status-btn" data-id="${o.id}" data-status="${o.status === 'active' ? 'suspended' : 'active'}">
                                ${o.status === 'active' ? 'Pause' : 'Activate'}
                            </button>
                            <span class="inline-group">
                                <input type="number" class="trial-days-input" data-id="${o.id}" min="1" max="365" placeholder="days" style="width: 64px;">
                                <button class="btn ghost sm trial-btn" data-id="${o.id}">Trial</button>
                            </span>
                            <button class="btn danger sm delete-btn" data-id="${o.id}" data-name="${esc(o.name || o.slug)}">Delete</button>
                        </div>
                    </td>
                </tr>`;
            }).join('');

            tbody.querySelectorAll('.team-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    document.getElementById('member-org').value = e.currentTarget.dataset.id;
                    showTab('team');
                    loadMembers();
                });
            });

            tbody.querySelectorAll('.status-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const { id, status } = e.currentTarget.dataset;
                    e.currentTarget.disabled = true;
                    try {
                        await api(`/api/admin/orgs/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) });
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });

            tbody.querySelectorAll('.trial-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const id = e.currentTarget.dataset.id;
                    const input = tbody.querySelector(`.trial-days-input[data-id="${id}"]`);
                    const days = Number(input.value);
                    if (!Number.isInteger(days) || days < 1) return showModal('Enter the number of trial days (1-365)');
                    e.currentTarget.disabled = true;
                    try {
                        const result = await api(`/api/admin/orgs/${id}/trial`, { method: 'POST', body: JSON.stringify({ days }) });
                        await showModal(result.message);
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });

            tbody.querySelectorAll('.delete-btn').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const { id, name } = e.currentTarget.dataset;
                    const confirmed = await showConfirm(`Delete ${name} permanently? All its members, items, sales, and messages will be removed. This cannot be undone.`, 'Delete company');
                    if (!confirmed) return;
                    e.currentTarget.disabled = true;
                    try {
                        const result = await api(`/api/admin/orgs/${id}/delete`, { method: 'POST' });
                        await showModal(result.message);
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px; color: var(--danger);">${esc(error.message)}</td></tr>`;
        }
    }

    function fillOrgSelects() {
        const options = orgs.map(o => `<option value="${o.id}">${esc(o.name || `Business ${o.code || ''}`)}${o.code ? ` · #${esc(o.code)}` : ''}</option>`).join('');
        const memberOrg = document.getElementById('member-org');
        const current = memberOrg.value;
        memberOrg.innerHTML = options;
        if (current) memberOrg.value = current;
    }

    async function loadMembers() {
        const orgId = document.getElementById('member-org').value;
        const tbody = document.getElementById('members-table');
        if (!orgId) {
            tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">Create a company first.</td></tr>';
            return;
        }
        tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const members = await api(`/api/admin/orgs/${orgId}/members`);
            const orgSlug = orgs.find(o => o.id === orgId)?.slug || '';
            const usernameOf = (email) => {
                const local = (email || '').split('@')[0];
                return orgSlug && local.startsWith(`${orgSlug}.`) ? local.slice(orgSlug.length + 1) : local;
            };
            if (!members.length) {
                tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">No members yet.</td></tr>';
                return;
            }
            tbody.innerHTML = members.map(m => {
                const username = usernameOf(m.email);
                return `
                <tr>
                    <td>
                        <div class="member-name">
                            ${avatarDisc(m.full_name || '?', m.avatar_url, 'avatar-dot')}
                            ${esc(m.full_name || 'N/A')}
                            ${m.job_title ? `<span class="muted small">· ${esc(m.job_title)}</span>` : ''}
                        </div>
                    </td>
                    <td class="small">${esc(username)}</td>
                    <td>
                        <select class="role-select" data-id="${m.id}" style="width: auto; padding: 6px 10px; font-size: 13px;">
                            ${ROLE_OPTIONS.map(r => `<option value="${r.value}" ${m.role === r.value ? 'selected' : ''}>${r.label}</option>`).join('')}
                        </select>
                    </td>
                    <td class="small">${esc(m.department || '—')}</td>
                    <td style="text-align: right;">
                        <button class="btn danger sm member-delete" data-id="${m.id}" data-name="${esc(m.full_name || 'member')}">Delete</button>
                    </td>
                </tr>`;
            }).join('');

            tbody.querySelectorAll('.role-select').forEach(select => {
                select.addEventListener('change', async (e) => {
                    const id = e.currentTarget.dataset.id;
                    const role = e.currentTarget.value;
                    e.currentTarget.disabled = true;
                    try {
                        await api(`/api/admin/members/${id}`, { method: 'POST', body: JSON.stringify({ role }) });
                        showModal('Role updated');
                    } catch (error) {
                        await showModal(error.message);
                    }
                    e.currentTarget.disabled = false;
                });
            });

            tbody.querySelectorAll('.member-delete').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const { id, name } = e.currentTarget.dataset;
                    const confirmed = await showConfirm(`Delete ${name} from this business? They will no longer be able to sign in.`, 'Delete member');
                    if (!confirmed) return;
                    e.currentTarget.disabled = true;
                    try {
                        const result = await api(`/api/admin/members/${id}/delete`, { method: 'POST' });
                        await showModal(result.message);
                        await loadMembers();
                        await loadOrgs();
                    } catch (error) {
                        await showModal(error.message);
                        e.currentTarget.disabled = false;
                    }
                });
            });
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 20px; color: var(--danger);">${esc(error.message)}</td></tr>`;
        }
    }

    document.getElementById('member-org').addEventListener('change', loadMembers);
    document.getElementById('refresh-members').addEventListener('click', loadMembers);
    document.getElementById('refresh-orgs').addEventListener('click', loadOrgs);

    document.getElementById('admin-member-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const orgId = document.getElementById('member-org').value;
        if (!orgId) return showModal('Add a company first');
        const button = e.target.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const result = await api(`/api/admin/orgs/${orgId}/members`, {
                method: 'POST',
                body: JSON.stringify({
                    username: document.getElementById('member-username').value.trim(),
                    full_name: document.getElementById('member-name').value.trim(),
                    role: document.getElementById('member-role').value,
                    job_title: document.getElementById('member-title').value.trim(),
                    department: document.getElementById('member-department').value.trim()
                })
            });
            await showModal(result.message);
            e.target.reset();
            fillOrgSelects();
            document.getElementById('member-org').value = orgId;
            await loadMembers();
            await loadOrgs();
        } catch (error) {
            await showModal(error.message);
        }
        button.disabled = false;
    });

    // ---------- Platform admins ----------
    // The owner decides who runs the console and what each person may touch. The
    // server enforces the same sections; this only draws them.

    /* One checkbox per section. A scope the door honours but this list omits can only ever be given as part of
       "all": `ads` sat in that gap until the Ads tab came, and `blog` now sits beside the tab that writes it. */
    const PERMISSION_ORDER = ['all', 'companies', 'team', 'messages', 'queries', 'pricing', 'market', 'jobs', 'ads', 'places', 'identity', 'pages', 'blog', 'admins'];

    /* One checkbox per section. "Everything" is not a box that sits beside the
       others: ticking it clears them, and ticking any of them clears it. */
    function permissionChecks(container, selected = []) {
        if (!container) return;
        container.innerHTML = PERMISSION_ORDER.map(scope => `
            <label style="display: inline-flex; align-items: center; gap: 6px; white-space: nowrap;">
                <input type="checkbox" value="${scope}" ${selected.includes(scope) ? 'checked' : ''} style="width: auto;">
                <span class="small">${esc(SCOPE_WORDS[scope])}</span>
            </label>`).join('');
        const all = container.querySelector('input[value="all"]');
        const others = [...container.querySelectorAll('input:not([value="all"])')];
        all.addEventListener('change', () => {
            if (all.checked) others.forEach(box => { box.checked = false; });
        });
        others.forEach(box => box.addEventListener('change', () => { if (box.checked) all.checked = false; }));
    }

    function readPermissionChecks(container) {
        return container ? [...container.querySelectorAll('input:checked')].map(box => box.value) : [];
    }

    function editAdminAccess(email, selected) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            overlay.innerHTML = `
                <div class="modal-card">
                    <h3 style="margin-bottom: 6px;">Access for ${esc(email || 'this admin')}</h3>
                    <p class="muted" style="font-size: 13px; margin-bottom: 12px;">They see only the tabs ticked here.</p>
                    <div id="admin-edit-perms" style="display: flex; flex-wrap: wrap; gap: 4px 16px; margin-bottom: 14px;"></div>
                    <div class="modal-actions">
                        <button class="btn ghost" id="admin-edit-cancel">Cancel</button>
                        <button class="btn primary" id="admin-edit-save">Save access</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);
            permissionChecks(overlay.querySelector('#admin-edit-perms'), selected);
            const close = (value) => { overlay.remove(); resolve(value); };
            overlay.querySelector('#admin-edit-cancel').addEventListener('click', () => close(null));
            overlay.querySelector('#admin-edit-save').addEventListener('click', async () => {
                const permissions = readPermissionChecks(overlay.querySelector('#admin-edit-perms'));
                if (!permissions.length) return showModal('Tick at least one section');
                close(permissions);
            });
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
        });
    }

    async function loadAdmins() {
        const tbody = document.getElementById('platform-admins-table');
        if (!tbody) return;
        tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { admins, migration_pending } = await api('/api/admin/admins');
            if (migration_pending) {
                tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Paste migration 028 before the console can add or remove admins.</td></tr>';
                return;
            }
            tbody.innerHTML = admins.map(a => {
                const permissions = a.permissions || [];
                const isFull = permissions.includes('all');
                return `
                    <tr>
                        <td>${esc(a.email || 'Unknown sign-in')}<div class="muted small">${esc(a.user_id)}</div></td>
                        <td class="small">${isFull ? 'Everything' : permissions.map(s => SCOPE_WORDS[s] || s).map(esc).join(', ') || '—'}</td>
                        <td class="muted small">${a.created_at ? new Date(a.created_at).toLocaleDateString() : '—'}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">
                            <button class="btn ghost sm admin-edit" data-id="${a.user_id}" data-perms="${esc(JSON.stringify(permissions))}" data-email="${esc(a.email || '')}">Change access</button>
                            <button class="btn danger sm admin-remove" data-id="${a.user_id}" data-email="${esc(a.email || '')}">Remove</button>
                        </div></td>
                    </tr>`;
            }).join('');

            tbody.querySelectorAll('.admin-edit').forEach(b => b.addEventListener('click', async (e) => {
                const { id, perms, email } = e.currentTarget.dataset;
                let chosen = [];
                try { chosen = JSON.parse(perms || '[]'); } catch (error) { chosen = []; }
                const next = await editAdminAccess(email, chosen);
                if (!next) return;
                try {
                    await api(`/api/admin/admins/${id}`, {
                        method: 'POST',
                        body: JSON.stringify({ permissions: next })
                    });
                    await loadAdmins();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
            tbody.querySelectorAll('.admin-remove').forEach(b => b.addEventListener('click', async (e) => {
                const { id, email } = e.currentTarget.dataset;
                if (!(await showConfirm(`Remove ${email || 'this admin'} from the console? Their KuIKAR account stays.`, 'Remove admin'))) return;
                try {
                    await api(`/api/admin/admins/${id}/delete`, { method: 'POST' });
                    await loadAdmins();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="4" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    const adminNewPerms = document.getElementById('platform-admin-new-perms');
    permissionChecks(adminNewPerms, ['market']);
    document.getElementById('refresh-platform-admins').addEventListener('click', loadAdmins);
    document.getElementById('platform-admin-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const permissions = readPermissionChecks(adminNewPerms);
        if (!permissions.length) return showModal('Tick at least one section');
        const button = e.target.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            await api('/api/admin/admins', {
                method: 'POST',
                body: JSON.stringify({
                    email: document.getElementById('platform-admin-email').value.trim(),
                    permissions
                })
            });
            e.target.reset();
            permissionChecks(adminNewPerms, ['market']);
            await loadAdmins();
        } catch (error) {
            await showModal(error.message);
        }
        button.disabled = false;
    });

    // Wired unconditionally above; only called for an admin who can manage admins.
    if (canUse('admins')) loadAdmins();

    async function loadQueries() {
        const list = document.getElementById('queries-list');
        list.innerHTML = '<p class="muted">Loading...</p>';
        try {
            const queries = await api('/api/admin/queries');
            if (!queries.length) {
                list.innerHTML = '<p class="muted">No queries yet.</p>';
                return;
            }
            list.innerHTML = queries.map(q => {
                const org = q.organizations;
                // A business matched from what they typed wins; otherwise the console
                // reads the company exactly as the writer named it, because a message
                // from somebody who cannot sign in is the only record of that claim.
                const orgLabel = org ? (org.name || org.slug) : (q.company || 'Not signed in');
                return `
                <article class="query ${q.read_at ? 'read' : 'unread'}">
                    <div class="query-head">
                        ${avatarDisc(q.name, q.avatar_url, 'query-avatar')}
                        <div class="query-ident">
                            <strong>${esc(q.name)}</strong>
                            <span class="muted small">· ${esc(orgLabel)}</span>
                            ${q.username ? `<span class="muted small">· @${esc(q.username)}</span>` : ''}
                            ${q.contact ? `<span class="muted small">· ${esc(q.contact)}</span>` : ''}
                        </div>
                        <span class="muted small">${new Date(q.created_at).toLocaleString()}</span>
                    </div>
                    <p class="query-body">${esc(q.message)}</p>
                    <div class="row-actions">
                        ${q.read_at ? '' : `<button class="btn ghost sm query-read" data-id="${q.id}">Mark read</button>`}
                        <button class="btn danger sm query-delete" data-id="${q.id}">Delete</button>
                    </div>
                </article>`;
            }).join('');

            list.querySelectorAll('.query-read').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    try {
                        await api(`/api/admin/queries/${e.currentTarget.dataset.id}/read`, { method: 'POST' });
                        await loadQueries();
                    } catch (error) {
                        await showModal(error.message);
                    }
                });
            });
            list.querySelectorAll('.query-delete').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    if (!(await showConfirm('Delete this query?', 'Delete query'))) return;
                    try {
                        await api(`/api/admin/queries/${e.currentTarget.dataset.id}/delete`, { method: 'POST' });
                        await loadQueries();
                    } catch (error) {
                        await showModal(error.message);
                    }
                });
            });
        } catch (error) {
            list.innerHTML = `<p style="color: var(--danger);">${esc(error.message)}</p>`;
        }
    }
    document.getElementById('refresh-queries').addEventListener('click', loadQueries);

    let activeThreadOrg = null;

    function threadChatRow(message, mine) {
        const when = new Date(message.created_at).toLocaleString([], {
            day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
        });
        // The business's own picture sits beside what they wrote, so a thread shows
        // who sent each line instead of trusting a name that anybody could type.
        const who = mine ? 'You' : (message.sender_name || 'Business');
        const face = mine ? state.user?.avatarUrl : message.sender_avatar_url;
        return `
            <div class="chat-row ${mine ? 'mine' : ''}">
                <div class="chat-by">${avatarDisc(who, face, 'chat-avatar')}<span>${esc(who)}</span></div>
                <div class="chat-bubble">${esc(message.body)}</div>
                <div class="chat-meta">${when}</div>
            </div>`;
    }

    async function loadThreads() {
        const list = document.getElementById('threads-list');
        if (!list) return;
        try {
            const threads = await api('/api/admin/support/threads');
            if (!threads.length) {
                list.innerHTML = '<p class="muted">No conversations yet. Managers start one from their Support page.</p>';
                return;
            }
            list.innerHTML = threads.map(t => `
                <button type="button" class="thread-item ${activeThreadOrg === t.organization_id ? 'active' : ''}" data-id="${t.organization_id}">
                    <span class="thread-item-head">
                        ${avatarDisc(t.last_sender_name || t.name, t.last_avatar_url, 'thread-avatar')}
                        <strong>${esc(t.name)}</strong>
                        ${t.unread ? `<span class="thread-unread">${t.unread}</span>` : ''}
                    </span>
                    <span class="muted small">${t.last_sender === 'platform' ? 'You: ' : ''}${esc(String(t.last_body || '').slice(0, 48))}</span>
                    <span class="muted small">${new Date(t.last_at).toLocaleString()}</span>
                </button>`).join('');
            list.querySelectorAll('.thread-item').forEach(btn => {
                btn.addEventListener('click', () => openThread(btn.dataset.id));
            });
        } catch (error) {
            list.innerHTML = `<p style="color: var(--danger);">${esc(error.message)}</p>`;
        }
    }

    async function openThread(orgId) {
        activeThreadOrg = orgId;
        stopThreadPolling();
        document.querySelectorAll('.thread-item').forEach(b => b.classList.toggle('active', b.dataset.id === orgId));
        const view = document.getElementById('thread-view');
        document.getElementById('thread-refresh').style.display = 'inline-flex';
        view.innerHTML = '<p class="muted">Loading...</p>';
        try {
            const data = await api(`/api/support/thread?org=${encodeURIComponent(orgId)}`);
            if (activeThreadOrg !== orgId || !document.getElementById('thread-view')) return;
            document.getElementById('thread-title').innerText = data.organization?.name || 'Conversation';
            renderThread(data.messages || []);
            loadThreads();
        } catch (error) {
            view.innerHTML = `<p style="color: var(--danger);">${esc(error.message)}</p>`;
        }
    }

    function renderThread(messages) {
        const view = document.getElementById('thread-view');
        view.innerHTML = `
            <div id="admin-chat-log" class="chat-log">
                ${messages.length
                    ? messages.map(m => threadChatRow(m, m.sender_role === 'platform')).join('')
                    : '<p class="muted">No messages yet.</p>'}
            </div>
            <form id="thread-reply-form" class="chat-compose">
                <textarea id="thread-reply-input" rows="2" maxlength="4000" placeholder="Reply to this business..." required></textarea>
                <button type="submit" class="btn primary">Send</button>
            </form>`;

        const log = document.getElementById('admin-chat-log');
        log.scrollTop = log.scrollHeight;

        document.getElementById('thread-reply-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const input = document.getElementById('thread-reply-input');
            const body = input.value.trim();
            if (!body || !activeThreadOrg) return;
            const button = e.target.querySelector('button[type="submit"]');
            button.disabled = true;
            try {
                await api('/api/support/messages', {
                    method: 'POST',
                    body: JSON.stringify({ org: activeThreadOrg, body })
                });
                await openThread(activeThreadOrg);
            } catch (error) {
                await showModal(error.message);
                button.disabled = false;
            }
        });

        threadPolling = setInterval(async () => {
            const panel = document.querySelector('[data-panel="messages"]');
            const input = document.getElementById('thread-reply-input');
            if (!panel || panel.classList.contains('hidden') || !activeThreadOrg) return;
            if (input && input.value.trim()) return;
            try {
                const data = await api(`/api/support/thread?org=${encodeURIComponent(activeThreadOrg)}`);
                const logNow = document.getElementById('admin-chat-log');
                if (!logNow) return;
                logNow.innerHTML = (data.messages || []).length
                    ? data.messages.map(m => threadChatRow(m, m.sender_role === 'platform')).join('')
                    : '<p class="muted">No messages yet.</p>';
                logNow.scrollTop = logNow.scrollHeight;
            } catch {
                /* transient network error */
            }
        }, 15000);
    }

    document.getElementById('refresh-threads').addEventListener('click', loadThreads);
    document.getElementById('thread-refresh').addEventListener('click', () => {
        if (activeThreadOrg) openThread(activeThreadOrg);
    });

    /* Migration 060's dials. A database that has not run it answers nothing for them, so the box stays
       blank and the save sends no word for it — an empty field must never become a price nobody chose,
       which is the same reason the Promax box below is guarded. */
    const fillPrice = (id, value) => {
        const box = document.getElementById(id);
        if (box && Number.isInteger(Number(value)) && value !== null && value !== '') box.value = Number(value);
    };
    const readPrice = (id) => {
        const raw = String(document.getElementById(id).value).trim();
        return raw === '' ? null : Number(raw);
    };

    async function loadSettings() {
        try {
            const settings = await api('/api/admin/settings');
            for (const [id, key] of PRICING_FIELDS) fillPrice(id, settings[key]);
            document.getElementById('trial-days').value = settings.trial_days;
            // The same row carries the board's announcement (migration 048), so one read fills both forms.
            document.getElementById('strip-text').value = settings.banner_text || '';
            document.getElementById('strip-href').value = settings.banner_href || '';
            document.getElementById('strip-on').checked = settings.banner_on === true;
        } catch (error) {
            await showModal(error.message);
        }
    }

    document.getElementById('pricing-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const pricing = { trial_days: Number(document.getElementById('trial-days').value) };
            /* One list, so a dial cannot be added to the form here and quietly left out of the save.
               A blank box sends nothing rather than the 0 that Number('') would give. */
            for (const [id, key] of PRICING_FIELDS) {
                const value = readPrice(id);
                if (value !== null) pricing[key] = value;
            }
            /* A Promax box left empty means the database has not been given the column (056): the loop sends
               nothing for it rather than a price that is not a whole number. */
            await api('/api/admin/settings', { method: 'POST', body: JSON.stringify(pricing) });
            await showModal('Pricing saved');
        } catch (error) {
            await showModal(error.message);
        }
    });

    // Saved on its own form so a campaign edit cannot reach a billing number, and the other way round.
    // Switching a line off keeps its words: the platform may decide to say the same thing again next
    // season, and retyping a greeting is not what an off switch should cost.
    document.getElementById('strip-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await api('/api/admin/strip', {
                method: 'POST',
                body: JSON.stringify({
                    text: document.getElementById('strip-text').value,
                    href: document.getElementById('strip-href').value,
                    on: document.getElementById('strip-on').checked
                })
            });
            await showModal('Announcement saved');
        } catch (error) {
            await showModal(error.message);
        }
    });

    let pages = [];
    async function loadPages() {
        try {
            pages = await api('/api/admin/pages');
            fillPageSelect();
            fillPage();
        } catch (error) {
            await showModal(error.message);
        }
    }

    function fillPageSelect() {
        const select = document.getElementById('page-slug');
        const current = select.value;
        select.innerHTML = pages.map(p => `<option value="${p.slug}">${esc(p.title)} (${esc(p.slug)})</option>`).join('');
        if (current && pages.some(p => p.slug === current)) select.value = current;
    }

    function fillPage() {
        const slug = document.getElementById('page-slug').value;
        const page = pages.find(p => p.slug === slug);
        document.getElementById('page-title').value = page?.title || '';
        document.getElementById('page-content').value = page?.content || '';
        document.getElementById('page-footer').checked = page?.in_footer !== false;
        document.getElementById('page-order').value = page?.sort_order ?? 100;
    }

    document.getElementById('page-slug').addEventListener('change', fillPage);

    document.getElementById('pages-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const slug = document.getElementById('page-slug').value;
        if (!slug) return;
        const title = document.getElementById('page-title').value.trim();
        const content = document.getElementById('page-content').value;
        try {
            await api(`/api/admin/pages/${slug}`, {
                method: 'POST',
                body: JSON.stringify({
                    title,
                    content,
                    in_footer: document.getElementById('page-footer').checked,
                    sort_order: Number(document.getElementById('page-order').value) || 100
                })
            });
            invalidate('kuikar:page:');
            invalidate('kuikar:footer');
            await showModal('Page saved');
            await loadPages();
        } catch (error) {
            await showModal(error.message);
        }
    });

    document.getElementById('new-page-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const created = await api('/api/admin/pages', {
                method: 'POST',
                body: JSON.stringify({
                    slug: document.getElementById('new-page-slug').value.trim(),
                    title: document.getElementById('new-page-title').value.trim(),
                    content: '',
                    in_footer: document.getElementById('new-page-footer').checked
                })
            });
            e.target.reset();
            invalidate('kuikar:page:');
            invalidate('kuikar:footer');
            await showModal('Page created');
            await loadPages();
            document.getElementById('page-slug').value = created.slug;
            fillPage();
        } catch (error) {
            await showModal(error.message);
        }
    });

    // ---------- Marketplace moderation ----------

    // The board has its own host in production and a folder locally, so the
    // links are built from where the console itself is running.
    const MARKET_ORIGIN = location.hostname.endsWith('kuikar.com')
        ? 'https://shop.kuikar.com'
        : `${location.origin}/market`;

    let marketVendorStatus = '';
    let marketListingStatus = 'live';
    let marketReportStatus = 'open';

    // The six answers a buyer may pick on the board, in the words the console uses for them. They match
    // the check on marketplace_reports.reason, so a report can never arrive with a label nobody wrote.
    const REPORT_REASONS = {
        fake: 'A scam, or the item is not real',
        dead: 'Already sold, or never available',
        price: 'The price is not what it seems',
        prohibited: 'Not allowed on this board',
        offensive: 'Offensive, abusive, or dishonest messages',
        other: 'Something else'
    };

    /* Closing a report is a decision, so the console asks for it in one press: what was decided, and
       whether the listing came down with it. The tick only appears when a live listing is attached —
       a report about a shop has nothing to remove in the same action. */
    function promptResolution(listingId) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            overlay.innerHTML = `
                <div class="modal-card">
                    <h3 style="margin-bottom: 6px;">Close this report</h3>
                    <p class="muted" style="font-size: 13px; margin-bottom: 12px;">
                        Written for the next person at KuikAR, and kept in the history tab. The shop is not shown it.
                    </p>
                    <label style="display: block; margin-bottom: 12px;">What was decided
                        <textarea id="mk-res-body" rows="3" maxlength="1000" style="width: 100%;"
                            placeholder="e.g. Called the shop, the item sold last week. Listing taken down, shop warned."></textarea>
                    </label>
                    ${listingId
                        ? `<label style="display: block; margin-bottom: 14px;">
                                <input type="checkbox" id="mk-res-remove" style="width: auto; margin-right: 7px;"> Take the listing down as well
                           </label>`
                        : ''}
                    <div class="modal-actions">
                        <button class="btn ghost" id="mk-res-cancel">Cancel</button>
                        <button class="btn danger" id="mk-res-action">Mark actioned</button>
                        <button class="btn primary" id="mk-res-dismiss">Dismiss</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);
            const close = (value) => { overlay.remove(); resolve(value); };
            const read = (status) => {
                const resolution = overlay.querySelector('#mk-res-body').value.trim();
                if (!resolution) {
                    overlay.querySelector('#mk-res-body').focus();
                    return null;
                }
                return {
                    status,
                    resolution,
                    remove: status === 'actioned' && listingId
                        ? overlay.querySelector('#mk-res-remove').checked
                        : false
                };
            };
            overlay.querySelector('#mk-res-cancel').addEventListener('click', () => close(null));
            overlay.querySelector('#mk-res-action').addEventListener('click', () => {
                const answer = read('actioned');
                if (answer) close(answer);
            });
            overlay.querySelector('#mk-res-dismiss').addEventListener('click', () => {
                const answer = read('dismissed');
                if (answer) close(answer);
            });
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
        });
    }

    // `hint` says who reads the note, because two of the three places ask for a reason that is never
    // shown to anyone but the next person at KuikAR.
    async function promptNote(title, label, confirmText, hint = 'The vendor sees this note on their dashboard.') {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            overlay.innerHTML = `
                <div class="modal-card">
                    <h3 style="margin-bottom: 6px;">${esc(title)}</h3>
                    <p class="muted" style="font-size: 13px; margin-bottom: 12px;">${esc(hint)}</p>
                    <label style="display: block; margin-bottom: 12px;">${esc(label)}
                        <textarea id="mk-note-body" rows="3" maxlength="500" style="width: 100%;"></textarea>
                    </label>
                    <div class="modal-actions">
                        <button class="btn ghost" id="mk-note-cancel">Cancel</button>
                        <button class="btn primary" id="mk-note-send">${esc(confirmText)}</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);
            const close = (value) => { overlay.remove(); resolve(value); };
            overlay.querySelector('#mk-note-cancel').addEventListener('click', () => close(null));
            overlay.querySelector('#mk-note-send').addEventListener('click', () => close(overlay.querySelector('#mk-note-body').value.trim()));
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
        });
    }

    async function loadMarketStats() {
        const strip = document.getElementById('market-stats');
        try {
            const s = await api('/api/admin/market/stats');
            const stat = (label, value) => `
                <div class="stat">
                    <h3>${label}</h3>
                    <div class="stat-value">${value}</div>
                </div>`;
            strip.innerHTML = [
                stat('Awaiting approval', s.pending_vendors),
                stat('Identity checks waiting', s.pending_identities ?? ''),
                stat('Approved shops', s.approved_vendors),
                stat('Live listings', s.live_listings),
                stat('Buyer chats', s.open_chats),
                stat('Open reports', s.open_reports)
            ].join('<div class="stat-divider"></div>');
        } catch (error) {
            strip.innerHTML = `<p class="muted">${esc(error.message)}</p>`;
        }
    }

    const VENDOR_BADGES = {
        pending: '<span class="badge">Pending</span>',
        approved: '<span class="badge ok">Approved</span>',
        rejected: '<span class="badge off">Rejected</span>',
        suspended: '<span class="badge off">Suspended</span>'
    };

    const IDENTITY_BADGES = {
        none: '<span class="badge">ID not checked</span>',
        pending: '<span class="badge">ID waiting</span>',
        verified: '<span class="badge ok">ID verified</span>',
        rejected: '<span class="badge off">ID not matched</span>'
    };

    const ID_TYPE_WORDS = { nin: 'NIN', dl: "Driver's licence", passport: 'Passport' };

    /* The shop plans by the word the database stores. A word from a row this
       console does not know reads as Free here, which is what the shop actually is. */
    const SHOP_PLANS = { free: 'Free', regular: 'Regular', pro: 'Pro', promax: 'Promax' };

    async function loadMarketVendors() {
        const tbody = document.getElementById('market-vendors-table');
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { vendors } = await api(`/api/admin/market/vendors?status=${marketVendorStatus}`);
            if (!vendors.length) {
                tbody.innerHTML = `<tr><td colspan="6" class="muted" style="padding: 20px;">${marketVendorStatus ? `No ${marketVendorStatus} shops.` : 'No shops yet.'}</td></tr>`;
                return;
            }
            tbody.innerHTML = vendors.map(v => {
                const shop = v.shop_slug
                    ? `<a href="${MARKET_ORIGIN}/shop/${encodeURIComponent(v.shop_slug)}" target="_blank" rel="noopener">${esc(v.shop_name)}</a>`
                    : esc(v.shop_name);
                // Expiry is the truth, not the stored word: a paid row whose date
                // has passed reads as expired here, the same as on the plan page.
                const bought = SHOP_PLANS[v.plan] ? v.plan : 'free';
                const live = bought !== 'free' && v.plan_expires_at && new Date(v.plan_expires_at) > new Date();
                const planBadge = bought === 'free'
                    ? '<span class="badge">Free</span>'
                    : live
                        ? `<span class="badge ok" title="${esc(SHOP_PLANS[bought])} until ${esc(new Date(v.plan_expires_at).toLocaleDateString())}">${esc(SHOP_PLANS[bought])}</span>`
                        : `<span class="badge off">${esc(SHOP_PLANS[bought])} expired</span>`;
                const actions = [
                    `<button class="btn ghost sm mk-plan" data-id="${v.id}" data-name="${esc(v.shop_name)}" data-tier="regular">+1 month Regular</button>`,
                    `<button class="btn ghost sm mk-plan" data-id="${v.id}" data-name="${esc(v.shop_name)}" data-tier="pro">+1 month Pro</button>`,
                    `<button class="btn ghost sm mk-plan" data-id="${v.id}" data-name="${esc(v.shop_name)}" data-tier="promax">+1 month Promax</button>`,
                    v.identity_status === 'verified'
                        ? `<button class="btn ghost sm mk-unverify" data-id="${v.id}" data-name="${esc(v.shop_name)}">Remove ID mark</button>`
                        : `<button class="btn ghost sm mk-verify" data-id="${v.id}" data-name="${esc(v.shop_name)}">Verify ID</button>`,
                    v.status !== 'approved' ? `<button class="btn primary sm mk-approve" data-id="${v.id}">Approve</button>` : '',
                    v.status === 'approved' ? `<button class="btn ghost sm mk-suspend" data-id="${v.id}">Suspend</button>` : '',
                    v.status === 'pending' ? `<button class="btn danger sm mk-reject" data-id="${v.id}">Reject</button>` : '',
                    (v.status === 'rejected' || v.status === 'suspended') ? `<button class="btn ghost sm mk-reopen" data-id="${v.id}">Reopen</button>` : '',
                    `<button class="btn ghost sm mk-demo" data-id="${v.id}" data-on="${v.is_demo ? '0' : '1'}">${v.is_demo ? 'Mark real' : 'Mark example'}</button>`
                ].join('');
                return `
                    <tr>
                        <td>
                            <div>${shop} ${VENDOR_BADGES[v.status] || ''}${IDENTITY_BADGES[v.identity_status] || ''}${planBadge}${v.is_demo ? ' <span class="badge">example</span>' : ''}</div>
                            <div class="muted small">${esc(v.category || 'No category')} · ${esc([v.city, v.state].filter(Boolean).join(', ') || 'Location not given')}</div>
                            ${v.review_note ? `<div class="muted small">Note: ${esc(v.review_note)}</div>` : ''}
                        </td>
                        <td>${esc(v.owner_name)}<div class="muted small">@${esc(v.shop_slug || v.username)}</div></td>
                        <td>
                            <div>${esc(v.phone)}</div>
                            <div class="muted small">${esc(v.email || '')}</div>
                        </td>
                        <td>${v.live_listings} live<div class="muted small">${v.waiting_chats} ${v.waiting_chats === 1 ? 'chat' : 'chats'} waiting</div>
                            ${v.open_reports ? `<div class="muted small">${v.open_reports} open ${v.open_reports === 1 ? 'report' : 'reports'}</div>` : ''}</td>
                        <td class="muted small">${new Date(v.created_at).toLocaleDateString()}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">${actions}</div></td>
                    </tr>`;
            }).join('');

            const decide = async (id, status, note) => {
                try {
                    await api(`/api/admin/market/vendors/${id}/status`, {
                        method: 'POST',
                        body: JSON.stringify({ status, note })
                    });
                    await Promise.all([loadMarketVendors(), loadMarketStats()]);
                } catch (error) {
                    await showModal(error.message);
                }
            };

            /* The identity mark lives on the shop row, so passing a seller by hand sits in the
               same line of buttons as approving the shop — no separate page to find. */
            const setIdentity = async (id, decision) => {
                try {
                    await api(`/api/admin/identity/subjects/shop/${id}`, {
                        method: 'POST',
                        body: JSON.stringify({ decision })
                    });
                    await Promise.all([loadMarketVendors(), loadMarketStats()]);
                } catch (error) {
                    await showModal(error.message);
                }
            };

            tbody.querySelectorAll('.mk-verify').forEach(b => b.addEventListener('click', async (e) => {
                const { id, name } = e.currentTarget.dataset;
                if (!(await showConfirm(`Mark ${name || 'this shop'} as identity verified by hand? Its first listing unlocks straight away.`, 'Verify ID'))) return;
                await setIdentity(id, 'verified');
            }));
            tbody.querySelectorAll('.mk-unverify').forEach(b => b.addEventListener('click', async (e) => {
                const { id, name } = e.currentTarget.dataset;
                if (!(await showConfirm(`Take the identity mark off ${name || 'this shop'}? Its posts stay up; it needs a fresh check before the next listing.`, 'Remove ID mark'))) return;
                await setIdentity(id, 'none');
            }));

            tbody.querySelectorAll('.mk-approve').forEach(b => b.addEventListener('click', (e) => decide(e.currentTarget.dataset.id, 'approved', '')));
            tbody.querySelectorAll('.mk-reopen').forEach(b => b.addEventListener('click', (e) => decide(e.currentTarget.dataset.id, 'approved', '')));
            tbody.querySelectorAll('.mk-suspend').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                if (!(await showConfirm('Suspend this shop? Its listings come down too.', 'Suspend shop'))) return;
                const note = await promptNote('Why is the shop suspended?', 'Reason shown to the vendor', 'Suspend');
                if (note === null) return;
                await decide(id, 'suspended', note);
            }));
            tbody.querySelectorAll('.mk-reject').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const note = await promptNote('Reject this application?', 'Reason shown to the vendor', 'Reject');
                if (note === null) return;
                await decide(id, 'rejected', note);
            }));
            /* Marking a shop real or not is the one change that moves no gate: it only puts or removes the
               word "Example" on the board, which is why it needs no reason. */
            tbody.querySelectorAll('.mk-demo').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                try {
                    await api(`/api/admin/market/vendors/${id}/demo`, {
                        method: 'POST',
                        body: JSON.stringify({ is_demo: e.currentTarget.dataset.on === '1' })
                    });
                    await Promise.all([loadMarketVendors(), loadMarketListings()]);
                } catch (error) {
                    await showModal(error.message);
                }
            }));
            /* A month at a time, by hand: the comp switch for a seller KuikAR
               invited, and the remedy when a card payment could not be verified. */
            tbody.querySelectorAll('.mk-plan').forEach(b => b.addEventListener('click', async (e) => {
                const { id, name, tier } = e.currentTarget.dataset;
                const word = SHOP_PLANS[tier] || SHOP_PLANS.regular;
                if (!(await showConfirm(`Give ${name || 'this shop'} one month of ${word}, free? It stacks on whatever time is left.`, `Give ${word}`))) return;
                try {
                    const result = await api(`/api/admin/market/vendors/${id}/plan`, {
                        method: 'POST',
                        body: JSON.stringify({ months: 1, tier })
                    });
                    await showModal(result.message || `${word} granted`);
                    await loadMarketVendors();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function loadMarketListings() {
        const tbody = document.getElementById('market-listings-table');
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';
        const q = document.getElementById('market-listing-q').value.trim();
        try {
            const params = new URLSearchParams({ status: marketListingStatus });
            if (q) params.set('q', q);
            const { listings } = await api(`/api/admin/market/listings?${params}`);
            if (!listings.length) {
                tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Nothing here.</td></tr>';
                return;
            }
            tbody.innerHTML = listings.map(l => {
                const vendor = l.marketplace_vendors || {};
                const category = l.marketplace_categories || {};
                const price = l.price_type === 'on_request' ? 'On request' : `₦${Number(l.price || 0).toLocaleString()}`;
                return `
                    <tr>
                        <td>
                            <a href="${MARKET_ORIGIN}/l/${l.id}" target="_blank" rel="noopener">${esc(l.title)}</a>
                            <div class="muted small">${esc(category.name || 'Uncategorised')} · ${esc(l.kind === 'service' ? 'service' : 'goods')}${l.condition ? ` · ${esc(l.condition)}` : ''}</div>
                        </td>
                        <td>${esc(vendor.shop_name || '—')}${vendor.status === 'approved' ? '' : ' <span class="badge off">not approved</span>'}</td>
                        <td>${price}</td>
                        <td>${l.views || 0}</td>
                        <td class="muted small">${new Date(l.created_at).toLocaleDateString()}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">
                            ${l.status === 'live'
                                ? `<button class="btn danger sm mk-takedown" data-id="${l.id}">Take down</button>`
                                : `<button class="btn ghost sm mk-putback" data-id="${l.id}">Put back</button>`}
                        </div></td>
                    </tr>`;
            }).join('');

            const setStatus = async (id, status, note) => {
                try {
                    await api(`/api/admin/market/listings/${id}/status`, {
                        method: 'POST',
                        body: JSON.stringify({ status, note })
                    });
                    await Promise.all([loadMarketListings(), loadMarketStats(), loadMarketLog(), loadMarketReports()]);
                } catch (error) {
                    await showModal(error.message);
                }
            };
            // A takedown now needs a sentence before the backend accepts it, so the reason is asked for here
            // rather than the press being sent and coming back as an error.
            tbody.querySelectorAll('.mk-takedown').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const note = await promptNote('Take this listing off the board?', 'Why it came down', 'Take down',
                    'Kept in the board history and shown to the shop on its dashboard.');
                if (note === null || !note) return;
                await setStatus(id, 'removed', note);
            }));
            tbody.querySelectorAll('.mk-putback').forEach(b => b.addEventListener('click', (e) => setStatus(e.currentTarget.dataset.id, 'live', '')));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function loadMarketCategories() {
        const tbody = document.getElementById('market-categories-table');
        tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { categories } = await api('/api/admin/market/categories');
            if (!categories.length) {
                tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">No categories yet.</td></tr>';
                return;
            }
            tbody.innerHTML = categories.map(c => `
                <tr>
                    <td>${esc(c.name)}${c.active ? '' : ' <span class="badge">hidden</span>'}</td>
                    <td class="muted small">/${esc(c.slug)}</td>
                    <td>${c.sort_order}</td>
                    <td><div class="row-actions" style="justify-content: flex-end;">
                        <button class="btn ghost sm mk-cat-toggle" data-id="${c.id}">${c.active ? 'Hide' : 'Show'}</button>
                    </div></td>
                </tr>`).join('');

            tbody.querySelectorAll('.mk-cat-toggle').forEach(b => b.addEventListener('click', async (e) => {
                const row = categories.find(c => String(c.id) === e.currentTarget.dataset.id);
                if (!row) return;
                try {
                    await api('/api/admin/market/categories', {
                        method: 'POST',
                        body: JSON.stringify({
                            id: row.id,
                            slug: row.slug,
                            name: row.name,
                            sort_order: row.sort_order,
                            active: !row.active
                        })
                    });
                    await loadMarketCategories();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="4" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function loadMarketReports() {
        const tbody = document.getElementById('market-reports-table');
        tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { reports } = await api(`/api/admin/market/reports?status=${marketReportStatus}`);
            if (!reports.length) {
                tbody.innerHTML = `<tr><td colspan="5" class="muted" style="padding: 20px;">No ${marketReportStatus || 'closed'} reports.</td></tr>`;
                return;
            }
            tbody.innerHTML = reports.map(r => {
                const vendor = r.marketplace_vendors || {};
                const listing = r.marketplace_listings || {};
                const about = listing.id
                    ? `<a href="${MARKET_ORIGIN}/l/${listing.id}" target="_blank" rel="noopener">${esc(listing.title)}</a>
                       <div class="muted small">${vendor.shop_slug
                            ? `<a href="${MARKET_ORIGIN}/shop/${encodeURIComponent(vendor.shop_slug)}" target="_blank" rel="noopener">${esc(vendor.shop_name)}</a>`
                            : esc(vendor.shop_name || 'a shop')}${listing.status === 'live' ? '' : ` · listing ${esc(listing.status)}`}</div>`
                    : (vendor.shop_slug
                        ? `<a href="${MARKET_ORIGIN}/shop/${encodeURIComponent(vendor.shop_slug)}" target="_blank" rel="noopener">${esc(vendor.shop_name)}</a>
                           <div class="muted small">the shop itself</div>`
                        : '<span class="muted">No shop found in the report</span>');
                const said = [r.note, r.status !== 'open' ? `Decided: ${r.resolution}` : ''].filter(Boolean).join(' — ');
                return `
                    <tr>
                        <td>${about}</td>
                        <td>
                            <div>${esc(REPORT_REASONS[r.reason] || r.reason)}</div>
                            ${said ? `<div class="muted small">${esc(said)}</div>` : ''}
                        </td>
                        <td>
                            <div>${esc(r.reporter_name || 'Not given')}</div>
                            <div class="muted small">${esc(r.reporter_contact || '')}</div>
                        </td>
                        <td class="muted small">${new Date(r.created_at).toLocaleString()}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">
                            ${r.status === 'open'
                                ? `<button class="btn danger sm mk-report-close" data-id="${r.id}" data-listing="${listing.id && listing.status === 'live' ? listing.id : ''}">Decide</button>`
                                : `<button class="btn ghost sm mk-report-reopen" data-id="${r.id}">Reopen</button>`}
                        </div></td>
                    </tr>`;
            }).join('');

            tbody.querySelectorAll('.mk-report-close').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const listingId = e.currentTarget.dataset.listing;
                const answer = await promptResolution(listingId);
                if (!answer) return;
                await closeReport(id, answer);
            }));
            tbody.querySelectorAll('.mk-report-reopen').forEach(b => b.addEventListener('click', async (e) => {
                await closeReport(e.currentTarget.dataset.id, { status: 'open', resolution: '', remove: false });
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function closeReport(id, { status, resolution, remove }) {
        try {
            await api(`/api/admin/market/reports/${id}/status`, {
                method: 'POST',
                body: JSON.stringify({ status, resolution, remove_listing: remove })
            });
            await Promise.all([loadMarketReports(), loadMarketLog(), loadMarketStats(), loadMarketVendors(), loadMarketListings()]);
        } catch (error) {
            await showModal(error.message);
        }
    }

    async function loadMarketLog() {
        const tbody = document.getElementById('market-log-table');
        tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { entries } = await api('/api/admin/market/log');
            if (!entries.length) {
                tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Nothing has been decided on the board yet.</td></tr>';
                return;
            }
            tbody.innerHTML = entries.map(en => `
                <tr>
                    <td class="muted small">${new Date(en.created_at).toLocaleString()}</td>
                    <td class="muted small">${esc(en.actor_email || 'unknown')}</td>
                    <td><span class="badge${/\.(approved|live|put_back|unmark_demo|open)$/.test(en.action) ? ' ok' : ' off'}">${esc(en.action)}</span></td>
                    <td class="small">${esc(en.detail || '')}<div class="muted small">${esc(en.target_table)} ${esc(en.target_id)}</div></td>
                </tr>`).join('');
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="4" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    function loadMarket() {
        loadMarketStats();
        loadMarketVendors();
        loadMarketListings();
        loadMarketReports();
        loadMarketCategories();
        loadMarketLog();
    }

    // The marketplace panel keeps its own sub-tab strip: the console's global
    // handler answers only for #admin-tabs, so these buttons are wired here.
    const marketSubtabs = document.getElementById('market-subtabs');
    marketSubtabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        marketSubtabs.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.mk-panel').forEach(p => {
            p.classList.toggle('hidden', p.dataset.mpanel !== btn.dataset.mtab);
        });
    });

    document.getElementById('market-vendor-filters').addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-btn');
        if (!btn) return;
        marketVendorStatus = btn.dataset.status;
        document.querySelectorAll('#market-vendor-filters .filter-btn')
            .forEach(b => b.classList.toggle('active', b === btn));
        loadMarketVendors();
    });

    document.getElementById('market-listing-filters').addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-btn');
        if (!btn) return;
        marketListingStatus = btn.dataset.status;
        document.querySelectorAll('#market-listing-filters .filter-btn')
            .forEach(b => b.classList.toggle('active', b === btn));
        loadMarketListings();
    });

    document.getElementById('market-listing-search').addEventListener('submit', (e) => {
        e.preventDefault();
        loadMarketListings();
    });

    document.getElementById('market-report-filters').addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-btn');
        if (!btn) return;
        marketReportStatus = btn.dataset.status;
        document.querySelectorAll('#market-report-filters .filter-btn')
            .forEach(b => b.classList.toggle('active', b === btn));
        loadMarketReports();
    });

    document.getElementById('refresh-market-vendors').addEventListener('click', loadMarketVendors);
    document.getElementById('refresh-market-listings').addEventListener('click', loadMarketListings);
    document.getElementById('refresh-market-reports').addEventListener('click', loadMarketReports);
    document.getElementById('refresh-market-log').addEventListener('click', loadMarketLog);
    document.getElementById('refresh-market-categories').addEventListener('click', loadMarketCategories);

    document.getElementById('market-category-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await api('/api/admin/market/categories', {
                method: 'POST',
                body: JSON.stringify({
                    name: document.getElementById('mk-cat-name').value.trim(),
                    slug: document.getElementById('mk-cat-slug').value.trim(),
                    sort_order: Number(document.getElementById('mk-cat-order').value) || 0
                })
            });
            e.target.reset();
            document.getElementById('mk-cat-order').value = 100;
            await loadMarketCategories();
        } catch (error) {
            await showModal(error.message);
        }
    });

    // Load only the panels this admin was given; a limited admin's browser never
    // asks for another section and so never sees a 403 land in a hidden table.
    if (canUse('companies') || canUse('team')) await loadOrgs();
    const bootLoads = [];
    if (canUse('team')) bootLoads.push(loadMembers());
    if (canUse('pricing')) bootLoads.push(loadSettings());
    if (canUse('pages')) bootLoads.push(loadPages());
    if (canUse('queries')) bootLoads.push(loadQueries());
    if (canUse('messages')) bootLoads.push(loadThreads());
    await Promise.all(bootLoads);

    // ---------- Job board moderation ----------

    const JOBS_ORIGIN = location.hostname.endsWith('kuikar.com')
        ? 'https://jobs.kuikar.com'
        : `${location.origin}/jobs`;

    let jobCompanyStatus = '';
    let jobPostingStatus = 'live';
    let jobReportStatus = 'open';

    // The six answers a reader may pick on the board, in the console's words. They match the check on
    // job_reports.reason, so a report can never arrive with a label nobody wrote.
    const JOB_REPORT_REASONS = {
        fee: 'They asked me for money',
        fake: 'A scam, or the job is not real',
        dead: 'Already filled, or never open',
        prohibited: 'Something not allowed on this board',
        offensive: 'Offensive, abusive, or dishonest messages',
        other: 'Something else'
    };

    const JOB_SALARY_PERIODS = {
        hourly: 'per hour', daily: 'per day', weekly: 'per week',
        monthly: 'per month', yearly: 'per year', total: 'for the job'
    };

    /* Same decision sheet as the marketplace's, in a vacancy's words: what was decided, and whether
       the vacancy comes down with it. The tick only appears when a live vacancy is attached. */
    function promptJobResolution(postingId) {
        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'modal-overlay';
            overlay.innerHTML = `
                <div class="modal-card">
                    <h3 style="margin-bottom: 6px;">Close this report</h3>
                    <p class="muted" style="font-size: 13px; margin-bottom: 12px;">
                        Written for the next person at KuikAR, and kept in the history tab. The company is not shown it.
                    </p>
                    <label style="display: block; margin-bottom: 12px;">What was decided
                        <textarea id="jb-res-body" rows="3" maxlength="1000" style="width: 100%;"
                            placeholder="e.g. Phoned the company, they admit charging a training fee. Vacancy taken down, company suspended."></textarea>
                    </label>
                    ${postingId
                        ? `<label style="display: block; margin-bottom: 14px;">
                                <input type="checkbox" id="jb-res-remove" style="width: auto; margin-right: 7px;"> Take the vacancy down as well
                           </label>`
                        : ''}
                    <div class="modal-actions">
                        <button class="btn ghost" id="jb-res-cancel">Cancel</button>
                        <button class="btn danger" id="jb-res-action">Mark actioned</button>
                        <button class="btn primary" id="jb-res-dismiss">Dismiss</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);
            const close = (value) => { overlay.remove(); resolve(value); };
            const read = (status) => {
                const resolution = overlay.querySelector('#jb-res-body').value.trim();
                if (!resolution) {
                    overlay.querySelector('#jb-res-body').focus();
                    return null;
                }
                return {
                    status,
                    resolution,
                    remove: status === 'actioned' && postingId
                        ? overlay.querySelector('#jb-res-remove').checked
                        : false
                };
            };
            overlay.querySelector('#jb-res-cancel').addEventListener('click', () => close(null));
            overlay.querySelector('#jb-res-action').addEventListener('click', () => {
                const answer = read('actioned');
                if (answer) close(answer);
            });
            overlay.querySelector('#jb-res-dismiss').addEventListener('click', () => {
                const answer = read('dismissed');
                if (answer) close(answer);
            });
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
        });
    }

    async function loadJobStats() {
        const strip = document.getElementById('jobs-stats');
        try {
            const s = await api('/api/admin/jobs/stats');
            const stat = (label, value) => `
                <div class="stat">
                    <h3>${label}</h3>
                    <div class="stat-value">${value}</div>
                </div>`;
            strip.innerHTML = [
                stat('Awaiting approval', s.pending_companies),
                stat('Identity checks waiting', s.pending_identities ?? ''),
                stat('Approved companies', s.approved_companies),
                stat('Live vacancies', s.live_postings),
                stat('New applications', s.new_applications),
                stat('Open reports', s.open_reports)
            ].join('<div class="stat-divider"></div>');
        } catch (error) {
            strip.innerHTML = `<p class="muted">${esc(error.message)}</p>`;
        }
    }

    const JOB_COMPANY_BADGES = {
        pending: '<span class="badge">Pending</span>',
        approved: '<span class="badge ok">Approved</span>',
        rejected: '<span class="badge off">Rejected</span>',
        suspended: '<span class="badge off">Suspended</span>'
    };

    async function loadJobCompanies() {
        const tbody = document.getElementById('jobs-companies-table');
        tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { companies } = await api(`/api/admin/jobs/companies?status=${jobCompanyStatus}`);
            if (!companies.length) {
                tbody.innerHTML = `<tr><td colspan="5" class="muted" style="padding: 20px;">${jobCompanyStatus ? `No ${jobCompanyStatus} companies.` : 'No companies yet.'}</td></tr>`;
                return;
            }
            tbody.innerHTML = companies.map(c => {
                const name = c.company_slug
                    ? `<a href="${JOBS_ORIGIN}/company/${encodeURIComponent(c.company_slug)}" target="_blank" rel="noopener">${esc(c.company_name)}</a>`
                    : esc(c.company_name);
                const actions = [
                    c.identity_status === 'verified'
                        ? `<button class="btn ghost sm jb-unverify" data-id="${c.id}" data-name="${esc(c.company_name)}">Remove ID mark</button>`
                        : `<button class="btn ghost sm jb-verify" data-id="${c.id}" data-name="${esc(c.company_name)}">Verify ID</button>`,
                    c.status !== 'approved' ? `<button class="btn primary sm jb-approve" data-id="${c.id}">Approve</button>` : '',
                    c.status === 'approved' ? `<button class="btn ghost sm jb-suspend" data-id="${c.id}">Suspend</button>` : '',
                    c.status === 'pending' ? `<button class="btn danger sm jb-reject" data-id="${c.id}">Reject</button>` : '',
                    (c.status === 'rejected' || c.status === 'suspended') ? `<button class="btn ghost sm jb-reopen" data-id="${c.id}">Reopen</button>` : '',
                    `<button class="btn ghost sm jb-demo" data-id="${c.id}" data-on="${c.is_demo ? '0' : '1'}">${c.is_demo ? 'Mark real' : 'Mark example'}</button>`
                ].join('');
                return `
                    <tr>
                        <td>
                            <div>${name} ${JOB_COMPANY_BADGES[c.status] || ''}${IDENTITY_BADGES[c.identity_status] || ''}${c.is_demo ? ' <span class="badge">example</span>' : ''}</div>
                            <div class="muted small">${esc(c.industry || 'No industry')} · ${esc([c.city, c.state].filter(Boolean).join(', ') || 'Location not given')}</div>
                            ${c.review_note ? `<div class="muted small">Note: ${esc(c.review_note)}</div>` : ''}
                        </td>
                        <td>${esc(c.contact_name)}<div class="muted small">@${esc(c.company_slug || c.username)}</div></td>
                        <td>${c.live_postings} live <div class="muted small">${c.new_applications} new ${c.new_applications === 1 ? 'application' : 'applications'}</div>
                            ${c.open_reports ? `<div class="muted small">${c.open_reports} open ${c.open_reports === 1 ? 'report' : 'reports'}</div>` : ''}</td>
                        <td class="muted small">${new Date(c.created_at).toLocaleDateString()}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">${actions}</div></td>
                    </tr>`;
            }).join('');

            const decide = async (id, status, note) => {
                try {
                    await api(`/api/admin/jobs/companies/${id}/status`, {
                        method: 'POST',
                        body: JSON.stringify({ status, note })
                    });
                    await Promise.all([loadJobCompanies(), loadJobStats()]);
                } catch (error) {
                    await showModal(error.message);
                }
            };

            const setIdentity = async (id, decision) => {
                try {
                    await api(`/api/admin/identity/subjects/company/${id}`, {
                        method: 'POST',
                        body: JSON.stringify({ decision })
                    });
                    await Promise.all([loadJobCompanies(), loadJobStats()]);
                } catch (error) {
                    await showModal(error.message);
                }
            };

            tbody.querySelectorAll('.jb-verify').forEach(b => b.addEventListener('click', async (e) => {
                const { id, name } = e.currentTarget.dataset;
                if (!(await showConfirm(`Mark ${name || 'this company'} as identity verified by hand? Its first vacancy unlocks straight away.`, 'Verify ID'))) return;
                await setIdentity(id, 'verified');
            }));
            tbody.querySelectorAll('.jb-unverify').forEach(b => b.addEventListener('click', async (e) => {
                const { id, name } = e.currentTarget.dataset;
                if (!(await showConfirm(`Take the identity mark off ${name || 'this company'}? Its vacancies stay up; it needs a fresh check before the next one.`, 'Remove ID mark'))) return;
                await setIdentity(id, 'none');
            }));

            tbody.querySelectorAll('.jb-approve').forEach(b => b.addEventListener('click', (e) => decide(e.currentTarget.dataset.id, 'approved', '')));
            tbody.querySelectorAll('.jb-reopen').forEach(b => b.addEventListener('click', (e) => decide(e.currentTarget.dataset.id, 'approved', '')));
            tbody.querySelectorAll('.jb-suspend').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                if (!(await showConfirm('Suspend this company? Its live vacancies come down too.', 'Suspend company'))) return;
                const note = await promptNote('Why is the company suspended?', 'Reason shown to the company', 'Suspend',
                    'The company sees this note on its dashboard.');
                if (note === null) return;
                await decide(id, 'suspended', note);
            }));
            tbody.querySelectorAll('.jb-reject').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const note = await promptNote('Reject this application?', 'Reason shown to the company', 'Reject',
                    'The company sees this note on its dashboard.');
                if (note === null) return;
                await decide(id, 'rejected', note);
            }));
            tbody.querySelectorAll('.jb-demo').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                try {
                    await api(`/api/admin/jobs/companies/${id}/demo`, {
                        method: 'POST',
                        body: JSON.stringify({ is_demo: e.currentTarget.dataset.on === '1' })
                    });
                    await Promise.all([loadJobCompanies(), loadJobPostings()]);
                } catch (error) {
                    await showModal(error.message);
                }
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function loadJobPostings() {
        const tbody = document.getElementById('jobs-postings-table');
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';
        const q = document.getElementById('jobs-posting-q').value.trim();
        try {
            const params = new URLSearchParams({ status: jobPostingStatus });
            if (q) params.set('q', q);
            const { postings } = await api(`/api/admin/jobs/postings?${params}`);
            if (!postings.length) {
                tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Nothing here.</td></tr>';
                return;
            }
            tbody.innerHTML = postings.map(p => {
                const company = p.job_employers || {};
                const category = p.job_categories || {};
                const pay = p.salary_type === 'on_request' || p.salary === null || p.salary === undefined
                    ? 'On request'
                    : `₦${Number(p.salary || 0).toLocaleString()} ${esc(JOB_SALARY_PERIODS[p.salary_period] || 'per month')}`;
                return `
                    <tr>
                        <td>
                            <a href="${JOBS_ORIGIN}/j/${p.id}" target="_blank" rel="noopener">${esc(p.title)}</a>
                            <div class="muted small">${esc(category.name || 'Uncategorised')} · ${esc(String(p.employment_type || '').replace('_', ' '))}</div>
                        </td>
                        <td>${esc(company.company_name || '—')}${company.status === 'approved' ? '' : ' <span class="badge off">not approved</span>'}</td>
                        <td>${pay}</td>
                        <td>${p.views || 0}</td>
                        <td class="muted small">${new Date(p.created_at).toLocaleDateString()}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">
                            ${p.status === 'live'
                                ? `<button class="btn danger sm jb-takedown" data-id="${p.id}">Take down</button>`
                                : ''}
                            ${p.status === 'removed'
                                ? `<button class="btn ghost sm jb-putback" data-id="${p.id}">Put back</button>`
                                : ''}
                        </div></td>
                    </tr>`;
            }).join('');

            const setStatus = async (id, status, note) => {
                try {
                    await api(`/api/admin/jobs/postings/${id}/status`, {
                        method: 'POST',
                        body: JSON.stringify({ status, note })
                    });
                    await Promise.all([loadJobPostings(), loadJobStats(), loadJobLog(), loadJobReports()]);
                } catch (error) {
                    await showModal(error.message);
                }
            };
            tbody.querySelectorAll('.jb-takedown').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const note = await promptNote('Take this vacancy off the board?', 'Why it came down', 'Take down',
                    'Kept in the board history; the company is not shown it.');
                if (note === null || !note) return;
                await setStatus(id, 'removed', note);
            }));
            tbody.querySelectorAll('.jb-putback').forEach(b => b.addEventListener('click', (e) => setStatus(e.currentTarget.dataset.id, 'live', '')));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function loadJobReports() {
        const tbody = document.getElementById('jobs-reports-table');
        tbody.innerHTML = '<tr><td colspan="5" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { reports } = await api(`/api/admin/jobs/reports?status=${jobReportStatus}`);
            if (!reports.length) {
                tbody.innerHTML = `<tr><td colspan="5" class="muted" style="padding: 20px;">No ${jobReportStatus || 'closed'} reports.</td></tr>`;
                return;
            }
            tbody.innerHTML = reports.map(r => {
                const company = r.job_employers || {};
                const posting = r.job_postings || {};
                const about = posting.id
                    ? `<a href="${JOBS_ORIGIN}/j/${posting.id}" target="_blank" rel="noopener">${esc(posting.title)}</a>
                       <div class="muted small">${company.company_slug
                            ? `<a href="${JOBS_ORIGIN}/company/${encodeURIComponent(company.company_slug)}" target="_blank" rel="noopener">${esc(company.company_name)}</a>`
                            : esc(company.company_name || 'a company')}${posting.status === 'live' ? '' : ` · vacancy ${esc(posting.status)}`}</div>`
                    : (company.company_slug
                        ? `<a href="${JOBS_ORIGIN}/company/${encodeURIComponent(company.company_slug)}" target="_blank" rel="noopener">${esc(company.company_name)}</a>
                           <div class="muted small">the company itself</div>`
                        : '<span class="muted">No company found in the report</span>');
                const said = [r.note, r.status !== 'open' ? `Decided: ${r.resolution}` : ''].filter(Boolean).join(' — ');
                return `
                    <tr>
                        <td>${about}</td>
                        <td>
                            <div>${esc(JOB_REPORT_REASONS[r.reason] || r.reason)}</div>
                            ${said ? `<div class="muted small">${esc(said)}</div>` : ''}
                        </td>
                        <td>
                            <div>${esc(r.reporter_name || 'Not given')}</div>
                            <div class="muted small">${esc(r.reporter_contact || '')}</div>
                        </td>
                        <td class="muted small">${new Date(r.created_at).toLocaleString()}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">
                            ${r.status === 'open'
                                ? `<button class="btn danger sm jb-report-close" data-id="${r.id}" data-posting="${posting.id && posting.status === 'live' ? posting.id : ''}">Decide</button>`
                                : `<button class="btn ghost sm jb-report-reopen" data-id="${r.id}">Reopen</button>`}
                        </div></td>
                    </tr>`;
            }).join('');

            tbody.querySelectorAll('.jb-report-close').forEach(b => b.addEventListener('click', async (e) => {
                const id = e.currentTarget.dataset.id;
                const postingId = e.currentTarget.dataset.posting;
                const answer = await promptJobResolution(postingId);
                if (!answer) return;
                await closeJobReport(id, answer);
            }));
            tbody.querySelectorAll('.jb-report-reopen').forEach(b => b.addEventListener('click', async (e) => {
                await closeJobReport(e.currentTarget.dataset.id, { status: 'open', resolution: '', remove: false });
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="5" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function closeJobReport(id, { status, resolution, remove }) {
        try {
            await api(`/api/admin/jobs/reports/${id}/status`, {
                method: 'POST',
                body: JSON.stringify({ status, resolution, remove_posting: remove })
            });
            await Promise.all([loadJobReports(), loadJobLog(), loadJobStats(), loadJobCompanies(), loadJobPostings()]);
        } catch (error) {
            await showModal(error.message);
        }
    }

    async function loadJobCategories() {
        const tbody = document.getElementById('jobs-categories-table');
        tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { categories } = await api('/api/admin/jobs/categories');
            if (!categories.length) {
                tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">No categories yet.</td></tr>';
                return;
            }
            tbody.innerHTML = categories.map(c => `
                <tr>
                    <td>${esc(c.name)}${c.active ? '' : ' <span class="badge">hidden</span>'}</td>
                    <td class="muted small">/${esc(c.slug)}</td>
                    <td>${c.sort_order}</td>
                    <td><div class="row-actions" style="justify-content: flex-end;">
                        <button class="btn ghost sm jb-cat-toggle" data-id="${c.id}">${c.active ? 'Hide' : 'Show'}</button>
                    </div></td>
                </tr>`).join('');

            tbody.querySelectorAll('.jb-cat-toggle').forEach(b => b.addEventListener('click', async (e) => {
                const row = categories.find(c => String(c.id) === e.currentTarget.dataset.id);
                if (!row) return;
                try {
                    await api('/api/admin/jobs/categories', {
                        method: 'POST',
                        body: JSON.stringify({
                            id: row.id,
                            slug: row.slug,
                            name: row.name,
                            sort_order: row.sort_order,
                            active: !row.active
                        })
                    });
                    await loadJobCategories();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="4" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    async function loadJobLog() {
        const tbody = document.getElementById('jobs-log-table');
        tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { entries } = await api('/api/admin/jobs/log');
            if (!entries.length) {
                tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Nothing has been decided on the job board yet.</td></tr>';
                return;
            }
            tbody.innerHTML = entries.map(en => `
                <tr>
                    <td class="muted small">${new Date(en.created_at).toLocaleString()}</td>
                    <td class="muted small">${esc(en.actor_email || 'unknown')}</td>
                    <td><span class="badge${/\.(approved|live|open|unmark_demo)$/.test(en.action) ? ' ok' : ' off'}">${esc(en.action)}</span></td>
                    <td class="small">${esc(en.detail || '')}<div class="muted small">${esc(en.target_table)} ${esc(en.target_id)}</div></td>
                </tr>`).join('');
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="4" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    function loadJobs() {
        loadJobStats();
        loadJobCompanies();
        loadJobPostings();
        loadJobReports();
        loadJobCategories();
        loadJobLog();
    }

    const jobsSubtabs = document.getElementById('jobs-subtabs');
    jobsSubtabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        jobsSubtabs.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.jp-panel').forEach(p => {
            p.classList.toggle('hidden', p.dataset.jpanel !== btn.dataset.jtab);
        });
    });

    document.getElementById('jobs-company-filters').addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-btn');
        if (!btn) return;
        jobCompanyStatus = btn.dataset.status;
        document.querySelectorAll('#jobs-company-filters .filter-btn')
            .forEach(b => b.classList.toggle('active', b === btn));
        loadJobCompanies();
    });

    document.getElementById('jobs-posting-filters').addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-btn');
        if (!btn) return;
        jobPostingStatus = btn.dataset.status;
        document.querySelectorAll('#jobs-posting-filters .filter-btn')
            .forEach(b => b.classList.toggle('active', b === btn));
        loadJobPostings();
    });

    document.getElementById('jobs-posting-search').addEventListener('submit', (e) => {
        e.preventDefault();
        loadJobPostings();
    });

    document.getElementById('jobs-report-filters').addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-btn');
        if (!btn) return;
        jobReportStatus = btn.dataset.status;
        document.querySelectorAll('#jobs-report-filters .filter-btn')
            .forEach(b => b.classList.toggle('active', b === btn));
        loadJobReports();
    });

    document.getElementById('refresh-jobs-companies').addEventListener('click', loadJobCompanies);
    document.getElementById('refresh-jobs-postings').addEventListener('click', loadJobPostings);
    document.getElementById('refresh-jobs-reports').addEventListener('click', loadJobReports);
    document.getElementById('refresh-jobs-log').addEventListener('click', loadJobLog);
    document.getElementById('refresh-jobs-categories').addEventListener('click', loadJobCategories);

    // The other side of earn.kuikar.com. Nothing here works money out: ads_partner_statement_close does the
    // arithmetic, the partner's own agree button is what makes a report owed, and this shelf is the decision to
    // let a real page carry the ads plus the record of a payment somebody actually moved.
    async function loadPartners() {
        const sitesBody = document.getElementById('ads-partners-table');
        const reportsBody = document.getElementById('ads-reports-table');
        if (!sitesBody || !reportsBody) return;
        sitesBody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';
        reportsBody.innerHTML = '';
        const money = n => '&#8358;' + Math.round(Number(n) || 0).toLocaleString('en-NG');

        let read;
        try {
            read = await api('/api/admin/ads/partners');
        } catch (error) {
            sitesBody.innerHTML = `<tr><td colspan="6" class="muted" style="padding: 20px;">${esc(error.message)}</td></tr>`;
            return;
        }

        const sites = read.sites || [];
        const names = new Map(sites.map(s => [s.id, s.label]));
        sitesBody.innerHTML = sites.length ? sites.map(s => {
            const earned = s.earned || {};
            return `
                <tr>
                    <td>
                        <div>${esc(s.label)}</div>
                        <div class="muted small" style="word-break: break-all;">${esc(s.site)}</div>
                        ${s.audience ? `<div class="muted small">${esc(s.audience)}</div>` : ''}
                    </td>
                    <td class="small">${esc(s.owner || 'An account')}</td>
                    <td>${(Number(earned.views) || 0).toLocaleString('en-NG')}</td>
                    <td>${money(earned.share_naira)}</td>
                    <td>
                        <span class="badge${s.state === 'approved' ? ' ok' : (s.state === 'refused' ? ' off' : '')}">${esc(s.state)}</span>
                        ${s.note ? `<div class="muted small">${esc(s.note)}</div>` : ''}
                    </td>
                    <td>
                        <div class="row-actions" style="justify-content: flex-end;">
                            ${s.state === 'approved'
                                ? `<button class="btn ghost sm partner-pause" data-id="${esc(s.id)}" data-site="${esc(s.label)}">Pause</button>`
                                : `<button class="btn ghost sm partner-approve" data-id="${esc(s.id)}" data-site="${esc(s.site)}">Approve</button>`}
                            ${s.state === 'refused' ? '' : `<button class="btn danger sm partner-refuse" data-id="${esc(s.id)}" data-site="${esc(s.label)}">Refuse</button>`}
                            <button class="btn ghost sm partner-close" data-id="${esc(s.id)}" data-site="${esc(s.label)}">Close a period</button>
                        </div>
                    </td>
                </tr>`;
        }).join('') : '<tr><td colspan="6" class="muted" style="padding: 20px;">Nobody has offered a site yet.</td></tr>';

        const reports = read.statements || [];
        reportsBody.innerHTML = reports.length ? reports.map(r => `
            <tr>
                <td class="small">${esc(String(r.starts_on || '').slice(0, 10))} to ${esc(String(r.ends_on || '').slice(0, 10))}</td>
                <td class="small">${esc(names.get(r.partner_id) || 'A site')}</td>
                <td>${(Number(r.views) || 0).toLocaleString('en-NG')}</td>
                <td>${money(r.share_naira)}</td>
                <td>
                    <span class="badge${r.state === 'paid' ? ' ok' : (r.state === 'void' ? ' off' : '')}">${esc(r.state)}</span>
                    ${r.reference ? `<div class="muted small">${esc(r.reference)}</div>` : ''}
                </td>
                <td>
                    ${r.state === 'agreed' ? `
                        <div class="row-actions" style="justify-content: flex-end;">
                            <select class="input pay-rail" data-id="${esc(r.id)}" style="width: auto;">
                                <option value="credit">Credit against their bill</option>
                                <option value="bank"${r.rail === 'bank' ? ' selected' : ''}>Bank transfer</option>
                                <option value="paystack"${r.rail === 'paystack' ? ' selected' : ''}>Paystack transfer</option>
                            </select>
                            <input class="input pay-ref" data-id="${esc(r.id)}" placeholder="Reference" style="width: 130px;"
                                aria-label="Payment reference for this report">
                            <button class="btn ghost sm partner-pay" data-id="${esc(r.id)}" data-sum="${money(r.share_naira)}">Record it</button>
                        </div>`
                        : '<span class="muted small">' + (r.state === 'paid' ? 'Settled' : 'Not owed yet') + '</span>'}
                </td>
            </tr>`).join('')
            : '<tr><td colspan="6" class="muted" style="padding: 20px;">No report has been closed yet.</td></tr>';

        const send = async (button, path, body, question) => {
            if (question && !(await showConfirm(question, 'Partnership'))) return;
            button.disabled = true;
            try {
                await api(path, { method: 'POST', body: JSON.stringify(body || {}) });
                await loadPartners();
            } catch (error) {
                button.disabled = false;
                await showModal(error.message);
            }
        };

        sitesBody.querySelectorAll('.partner-approve').forEach(b => b.addEventListener('click', e => send(
            e.currentTarget, `/api/admin/ads/partner/${e.currentTarget.dataset.id}/state`, { state: 'approved' },
            `Let ${e.currentTarget.dataset.site} carry KuikAR ads? A sponsorship shown on that page reads as KuikAR vouching for it.`
        )));
        sitesBody.querySelectorAll('.partner-pause').forEach(b => b.addEventListener('click', e => send(
            e.currentTarget, `/api/admin/ads/partner/${e.currentTarget.dataset.id}/state`, { state: 'paused' },
            `Stop the ads on ${e.currentTarget.dataset.site}? Their page keeps the line but it stops counting and nothing bills.`
        )));
        sitesBody.querySelectorAll('.partner-refuse').forEach(b => b.addEventListener('click', e => send(
            e.currentTarget, `/api/admin/ads/partner/${e.currentTarget.dataset.id}/state`, { state: 'refused' },
            `Turn down ${e.currentTarget.dataset.site}? They cannot offer it again on their own, so say why in the note if there is a reason worth keeping.`
        )));
        sitesBody.querySelectorAll('.partner-close').forEach(b => b.addEventListener('click', e => send(
            e.currentTarget, `/api/admin/ads/partner/${e.currentTarget.dataset.id}/close`, {},
            `Close ${e.currentTarget.dataset.site} up to today? Everything counted since the last report becomes a report they are asked to agree.`
        )));
        reportsBody.querySelectorAll('.partner-pay').forEach(b => b.addEventListener('click', e => {
            const id = e.currentTarget.dataset.id;
            const rail = reportsBody.querySelector(`.pay-rail[data-id="${id}"]`)?.value || 'credit';
            const reference = (reportsBody.querySelector(`.pay-ref[data-id="${id}"]`)?.value || '').trim();
            send(e.currentTarget, `/api/admin/ads/partner/statement/${id}/pay`, { rail, reference },
                `Mark this report of ${e.currentTarget.dataset.sum} as paid by ${rail}? This only records it -- the money has to have been moved already.`
            );
        }));
    }

    async function loadAds() {
        const tbody = document.getElementById('ads-links-table');
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { links } = await api('/api/admin/ads/links');
            if (!links || !links.length) {
                tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">No short links yet.</td></tr>';
                return;
            }
            tbody.innerHTML = links.map(l => {
                const tone = l.status === 'live' ? ' ok' : (l.status === 'blocked' ? ' off' : '');
                const screen = l.screen === 'clean' ? 'checked' : (l.screen === 'unchecked' ? 'not fully checked' : esc(l.screen || 'unchecked'));
                const reports = l.reports && l.reports.count
                    ? `<div class="muted small">${l.reports.count} report${l.reports.count === 1 ? '' : 's'}${Object.keys(l.reports.reasons || {}).length ? `: ${esc(Object.entries(l.reports.reasons).map(([k, v]) => `${k} ${v}`).join(', '))}` : ''}</div>`
                    : '';
                return `
                <tr>
                    <td>
                        <div>${esc(String(l.short_url || '').replace(/^https?:\/\//, '') || l.slug)}${l.custom ? ' <span class="badge">own word</span>' : ''}</div>
                        <div class="muted small">${new Date(l.created_at).toLocaleString()}</div>
                    </td>
                    <td class="small" style="word-break: break-all; max-width: 300px;">${esc(l.target)}</td>
                    <td class="small">${l.owner ? esc(l.owner) : '<span class="muted">Guest</span>'}</td>
                    <td>${l.clicks}</td>
                    <td>
                        <span class="badge${tone}">${esc(l.status)}</span>
                        <div class="muted small">${screen}</div>
                        ${reports}
                    </td>
                    <td>
                        <div class="row-actions" style="justify-content: flex-end;">
                            ${l.status === 'blocked'
                                ? `<button class="btn ghost sm ads-unblock" data-slug="${esc(l.slug)}" data-host="${esc(l.short_host || l.host || '')}">Unblock</button>`
                                : `<button class="btn danger sm ads-block" data-slug="${esc(l.slug)}" data-host="${esc(l.short_host || l.host || '')}">Block</button>`}
                            <button class="btn ghost sm ads-remove" data-slug="${esc(l.slug)}" data-host="${esc(l.short_host || l.host || '')}">Remove</button>
                        </div>
                    </td>
                </tr>`;
            }).join('');

            tbody.querySelectorAll('.ads-block').forEach(b => b.addEventListener('click', async (e) => {
                const slug = e.currentTarget.dataset.slug;
                const host = e.currentTarget.dataset.host;
                try {
                    await api(`/api/admin/ads/links/${encodeURIComponent(slug)}/status`, {
                        method: 'POST',
                        body: JSON.stringify({ status: 'blocked', host })
                    });
                    await loadAds();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
            tbody.querySelectorAll('.ads-unblock').forEach(b => b.addEventListener('click', async (e) => {
                const slug = e.currentTarget.dataset.slug;
                const host = e.currentTarget.dataset.host;
                if (!(await showConfirm(`Let ${host || 'the host'}/${slug} open again?`, 'Unblock link'))) return;
                try {
                    await api(`/api/admin/ads/links/${encodeURIComponent(slug)}/status`, {
                        method: 'POST',
                        body: JSON.stringify({ status: 'live', host })
                    });
                    await loadAds();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
            tbody.querySelectorAll('.ads-remove').forEach(b => b.addEventListener('click', async (e) => {
                const slug = e.currentTarget.dataset.slug;
                const host = e.currentTarget.dataset.host;
                if (!(await showConfirm(`Delete ${host || 'the host'}/${slug} forever? Its word becomes free for anyone to take.`, 'Remove link'))) return;
                try {
                    await api(`/api/admin/ads/links/${encodeURIComponent(slug)}?host=${encodeURIComponent(host || '')}`, { method: 'DELETE' });
                    await loadAds();
                } catch (error) {
                    await showModal(error.message);
                }
            }));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    document.getElementById('refresh-ads-links').addEventListener('click', loadAds);
    document.getElementById('refresh-partners').addEventListener('click', loadPartners);

    document.getElementById('jobs-category-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            await api('/api/admin/jobs/categories', {
                method: 'POST',
                body: JSON.stringify({
                    name: document.getElementById('job-cat-name').value.trim(),
                    slug: document.getElementById('job-cat-slug').value.trim(),
                    sort_order: Number(document.getElementById('job-cat-order').value) || 0
                })
            });
            e.target.reset();
            document.getElementById('job-cat-order').value = 100;
            await loadJobCategories();
        } catch (error) {
            await showModal(error.message);
        }
    });

    /* ---------- KuikAR's own blog (migration 076) ---------- */

    // The list shows drafts beside what is published, because the person writing has to know which is which.
    // A reader never sees a draft: /api/blog asks the table for published rows only.
    const BLOG_DAY = (value) => {
        const at = value ? new Date(value) : null;
        return at && !Number.isNaN(at.getTime())
            ? at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
            : 'no date yet';
    };

    function resetBlogForm() {
        document.getElementById('blog-id').value = '';
        document.getElementById('blog-title').value = '';
        document.getElementById('blog-kind').value = 'update';
        document.getElementById('blog-stand').value = '';
        document.getElementById('blog-body').value = '';
        document.getElementById('blog-slug').value = '';
        document.getElementById('blog-slug').disabled = false;
        document.getElementById('blog-author').value = '';
        document.getElementById('blog-form-head').textContent = 'Write an entry';
        document.getElementById('blog-save').textContent = 'Save as draft';
    }

    // An entry already written keeps its address whatever its headline becomes: a link somebody shared is
    // that address, not the words around it. So the field is disabled rather than merely prefilled.
    function openBlogEntry(row) {
        document.getElementById('blog-id').value = row.id;
        document.getElementById('blog-title').value = row.title || '';
        document.getElementById('blog-kind').value = row.kind === 'news' ? 'news' : 'update';
        document.getElementById('blog-stand').value = row.standfirst || '';
        document.getElementById('blog-body').value = (row.paragraphs || []).join('\n\n');
        document.getElementById('blog-slug').value = row.slug;
        document.getElementById('blog-slug').disabled = true;
        document.getElementById('blog-author').value = row.author || '';
        document.getElementById('blog-form-head').textContent = `Change ${row.title}`;
        document.getElementById('blog-save').textContent = 'Save changes';
        document.getElementById('blog-form').scrollIntoView({ block: 'nearest' });
    }

    async function loadBlog() {
        const tbody = document.getElementById('blog-table');
        tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Loading...</td></tr>';
        let rows = [];
        try {
            rows = (await api('/api/admin/blog/posts')).entries || [];
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="4" class="muted" style="padding: 20px;">${esc(error.message)}</td></tr>`;
            return;
        }
        if (!rows.length) {
            tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Nothing written yet.</td></tr>';
            return;
        }
        tbody.innerHTML = rows.map(row => `
            <tr>
                <td>
                    <div>${esc(row.title)}</div>
                    <div class="muted small">${esc(row.kind === 'news' ? 'News' : "What's new")} � ${esc(row.author)}</div>
                </td>
                <td class="small">blog.kuikar.com/${esc(row.slug)}</td>
                <td class="small">${row.published ? `Out since ${esc(BLOG_DAY(row.date))}` : 'Draft'}</td>
                <td>
                    <div class="row-actions" style="justify-content: flex-end;">
                        <button class="btn ghost sm blog-edit" data-id="${esc(row.id)}">Change</button>
                        <button class="btn ${row.published ? 'ghost' : 'primary'} sm blog-publish" data-id="${esc(row.id)}" data-on="${row.published ? 'off' : 'on'}">${row.published ? 'Take back' : 'Publish'}</button>
                        <button class="btn danger sm blog-remove" data-id="${esc(row.id)}" data-title="${esc(row.title)}">Delete</button>
                    </div>
                </td>
            </tr>`).join('');

        tbody.querySelectorAll('.blog-edit').forEach(btn => btn.addEventListener('click', () => {
            const row = rows.find(r => r.id === btn.dataset.id);
            if (row) openBlogEntry(row);
        }));
        tbody.querySelectorAll('.blog-publish').forEach(btn => btn.addEventListener('click', async () => {
            try {
                await api('/api/admin/blog/publish', {
                    method: 'POST',
                    body: JSON.stringify({ id: btn.dataset.id, published: btn.dataset.on === 'on' })
                });
                await loadBlog();
            } catch (error) {
                await showModal(error.message);
            }
        }));
        tbody.querySelectorAll('.blog-remove').forEach(btn => btn.addEventListener('click', async () => {
            if (!(await showConfirm(`Delete ${btn.dataset.title} from the blog? Nobody can read it afterwards.`))) return;
            try {
                await api('/api/admin/blog/delete', { method: 'POST', body: JSON.stringify({ id: btn.dataset.id }) });
                await loadBlog();
            } catch (error) {
                await showModal(error.message);
            }
        }));
    }

    document.getElementById('refresh-blog').addEventListener('click', loadBlog);
    document.getElementById('blog-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const button = document.getElementById('blog-save');
        button.disabled = true;
        try {
            const id = document.getElementById('blog-id').value;
            await api('/api/admin/blog/save', {
                method: 'POST',
                body: JSON.stringify({
                    id: id || undefined,
                    title: document.getElementById('blog-title').value,
                    kind: document.getElementById('blog-kind').value,
                    standfirst: document.getElementById('blog-stand').value,
                    body: document.getElementById('blog-body').value,
                    slug: document.getElementById('blog-slug').value,
                    author: document.getElementById('blog-author').value
                })
            });
            resetBlogForm();
            await loadBlog();
        } catch (error) {
            await showModal(error.message);
        }
        button.disabled = false;
    });
    resetBlogForm();

    /* ---------- Places on the map (migration 074) ---------- */

    /* Nav's own layer: the bank, the filling station, the junction a rider names that OpenStreetMap has never
       heard of. A shop's pin is deliberately not editable here — 072 gave those three columns back to the shop's
       own login, and a door moved by the platform would be a claim about somebody else's business.
       Leaflet is 147 KB and only this shelf needs it, so it arrives when the tab is opened, never on boot. */

    const PLACE_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    const PLACE_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
    const PLACE_START = { center: [9.06, 7.49], zoom: 11 };
    const KIND_WORDS = {
        bank: 'A bank', fuel: 'A filling station', market: 'A market', hospital: 'A hospital',
        clinic: 'A clinic', school: 'A school', pharmacy: 'A pharmacy', estate: 'An estate or gated area',
        landmark: 'A landmark', government: 'A government office', transport: 'A transport stop'
    };

    let leafletAsk = null;
    let placeMap = null;
    let placeMark = null;
    let placePoint = null;
    let placeEditing = '';
    // The reverse door answers seconds after the hand moves on; only the newest point may write the line.
    let placeLookSeq = 0;

    function loadLeaflet() {
        if (leafletAsk) return leafletAsk;
        leafletAsk = new Promise((resolve, reject) => {
            const sheet = document.createElement('link');
            sheet.rel = 'stylesheet';
            sheet.href = '/nav/vendor/leaflet.css';
            document.head.append(sheet);
            const script = document.createElement('script');
            script.src = '/nav/vendor/leaflet.js';
            script.onload = () => resolve(window.L);
            script.onerror = () => {
                leafletAsk = null;
                reject(new Error('The map library did not arrive. Reload the page and open Places again.'));
            };
            document.body.append(script);
        });
        return leafletAsk;
    }

    const placeSay = (text) => {
        const node = document.getElementById('place-say');
        if (node) node.textContent = text;
    };

    function markPlace() {
        if (!placeMap || !placePoint || !window.L) return;
        const at = [placePoint.lat, placePoint.lng];
        if (placeMark) placeMark.setLatLng(at);
        else {
            placeMark = window.L.marker(at, {
                draggable: true,
                icon: window.L.divIcon({
                    className: 'places-mark', html: '<span></span>',
                    iconSize: [22, 28], iconAnchor: [11, 26]
                })
            }).addTo(placeMap);
            placeMark.on('dragend', () => setPlacePoint(placeMark.getLatLng(), true));
        }
    }

    function setPlacePoint(point, spoken) {
        placePoint = { lat: +Number(point.lat).toFixed(6), lng: +Number(point.lng).toFixed(6) };
        markPlace();
        const shown = `${placePoint.lat.toFixed(5)}, ${placePoint.lng.toFixed(5)}`;
        if (spoken) {
            placeSay(`The mark is at ${shown}. Save sends it.`);
            return;
        }
        const seq = ++placeLookSeq;
        placeSay(`Finding what is at ${shown}…`);
        api(`/api/nav/reverse?latitude=${placePoint.lat}&longitude=${placePoint.lng}`)
            .then((hit) => {
                if (seq !== placeLookSeq) return;
                placeSay(hit.address ? `You are pinning: ${hit.address}`
                    : `Nothing is named at ${shown} yet — which is the reason for pinning it.`);
            })
            .catch(() => {
                if (seq !== placeLookSeq) return;
                placeSay(`The mark is at ${shown}. The map could not name that spot.`);
            });
    }

    function resetPlaceForm() {
        placeEditing = '';
        ['place-name', 'place-town', 'place-state', 'place-note'].forEach(id => {
            const node = document.getElementById(id);
            if (node) node.value = '';
        });
        document.getElementById('place-kind').value = 'landmark';
        document.getElementById('place-form-head').textContent = 'Pin a place';
        document.getElementById('place-cancel').hidden = true;
        document.getElementById('place-save').textContent = 'Pin this place';
        placePoint = null;
        if (placeMark && placeMap) { placeMap.removeLayer(placeMark); }
        placeMark = null;
        placeLookSeq++;
        placeSay('Search first, then move the mark to the door itself.');
    }

    async function findPlace() {
        const words = document.getElementById('place-q').value.trim();
        const list = document.getElementById('place-list');
        list.replaceChildren();
        list.hidden = true;
        if (words.length < 3) {
            placeSay('Type at least three letters, like Wuse or 3rd Avenue.');
            return;
        }
        placeSay('Asking the map…');
        let data;
        try {
            data = await api(`/api/nav/search?q=${encodeURIComponent(words)}`);
        } catch (error) {
            placeSay(error.message);
            return;
        }
        const found = (data.places || []).slice(0, 6);
        if (!found.length) {
            placeSay('The map has nothing under that name. Search the street or the area instead.');
            return;
        }
        for (const hit of found) {
            const row = document.createElement('button');
            row.type = 'button';
            row.className = 'places-row';
            row.innerHTML = `<strong>${esc(hit.name)}</strong><span class="muted small">${esc(hit.address || '')}</span>`;
            row.addEventListener('click', () => {
                placePoint = { lat: Number(hit.latitude), lng: Number(hit.longitude) };
                if (placeMap) placeMap.setView([placePoint.lat, placePoint.lng], 16);
                markPlace();
                setPlacePoint(placePoint, true);
            });
            list.append(row);
        }
        list.hidden = false;
        placeSay('Pick the one you mean, then drag the mark onto the door.');
    }

    async function loadPlaces() {
        const tbody = document.getElementById('places-table');
        tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Loading...</td></tr>';
        let kinds = Object.keys(KIND_WORDS);
        try {
            const read = await api('/api/admin/nav/landmarks');
            kinds = read.kinds || kinds;
            const select = document.getElementById('place-kind');
            if (!select.dataset.filled) {
                select.innerHTML = kinds.map(k => `<option value="${esc(k)}">${esc(KIND_WORDS[k] || k)}</option>`).join('');
                select.dataset.filled = '1';
            }
            const rows = read.landmarks || [];
            if (!rows.length) {
                tbody.innerHTML = '<tr><td colspan="4" class="muted" style="padding: 20px;">Nothing pinned by hand yet.</td></tr>';
            } else {
                tbody.innerHTML = rows.map(p => `
                    <tr>
                        <td>
                            <div>${esc(p.name)}</div>
                            <div class="muted small">${esc([p.note, p.town, p.state].filter(Boolean).join(' · '))}</div>
                        </td>
                        <td class="small">${esc(KIND_WORDS[p.kind] || p.kind)}</td>
                        <td class="small">${Number(p.latitude).toFixed(5)}, ${Number(p.longitude).toFixed(5)}</td>
                        <td>
                            <div class="row-actions" style="justify-content: flex-end;">
                                <button class="btn ghost sm place-edit" data-id="${esc(p.id)}">Change</button>
                                <button class="btn danger sm place-remove" data-id="${esc(p.id)}" data-name="${esc(p.name)}">Remove</button>
                            </div>
                        </td>
                    </tr>`).join('');
                tbody.querySelectorAll('.place-edit').forEach(b => b.addEventListener('click', async (e) => {
                    const row = rows.find(p => p.id === e.currentTarget.dataset.id);
                    if (!row) return;
                    placeEditing = row.id;
                    document.getElementById('place-name').value = row.name || '';
                    document.getElementById('place-kind').value = row.kind || 'landmark';
                    document.getElementById('place-town').value = row.town || '';
                    document.getElementById('place-state').value = row.state || '';
                    document.getElementById('place-note').value = row.note || '';
                    document.getElementById('place-form-head').textContent = `Change “${row.name}”`;
                    document.getElementById('place-cancel').hidden = false;
                    document.getElementById('place-save').textContent = 'Save this pin';
                    setPlacePoint({ lat: row.latitude, lng: row.longitude }, true);
                    if (placeMap) placeMap.setView([row.latitude, row.longitude], 16);
                }));
                tbody.querySelectorAll('.place-remove').forEach(b => b.addEventListener('click', async (e) => {
                    const id = e.currentTarget.dataset.id;
                    if (!(await showConfirm(`Take ${e.currentTarget.dataset.name} off the map?`))) return;
                    try {
                        await api(`/api/admin/nav/landmarks/${encodeURIComponent(id)}/delete`, { method: 'POST' });
                        await loadPlaces();
                    } catch (error) {
                        await showModal(error.message);
                    }
                }));
            }
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="4" class="muted" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }

        if (placeMap) { placeMap.invalidateSize(); return; }
        try {
            await loadLeaflet();
        } catch (error) {
            placeSay(error.message);
            return;
        }
        placeMap = window.L.map(document.getElementById('place-map'), {
            center: PLACE_START.center, zoom: PLACE_START.zoom, maxZoom: 19, scrollWheelZoom: false
        });
        window.L.tileLayer(PLACE_TILES, { maxZoom: 19, attribution: PLACE_CREDIT }).addTo(placeMap);
        placeMap.on('click', (event) => setPlacePoint(event.latlng));
        // A point chosen before the plate existed still has to be drawn once it does.
        markPlace();
        // A plate that was `hidden` a moment ago has no height for Leaflet to find without this.
        placeMap.invalidateSize();
    }

    document.getElementById('refresh-places').addEventListener('click', loadPlaces);
    document.getElementById('place-find').addEventListener('click', findPlace);
    document.getElementById('place-q').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); findPlace(); }
    });
    document.getElementById('place-cancel').addEventListener('click', resetPlaceForm);
    document.getElementById('place-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!placePoint) {
            placeSay('The pin needs a point. Search the area, then put the mark on the door.');
            return;
        }
        const body = {
            name: document.getElementById('place-name').value,
            kind: document.getElementById('place-kind').value,
            town: document.getElementById('place-town').value,
            state: document.getElementById('place-state').value,
            note: document.getElementById('place-note').value,
            latitude: placePoint.lat,
            longitude: placePoint.lng
        };
        try {
            const path = placeEditing
                ? `/api/admin/nav/landmarks/${encodeURIComponent(placeEditing)}`
                : '/api/admin/nav/landmarks';
            const saved = await api(path, { method: 'POST', body: JSON.stringify(body) });
            resetPlaceForm();
            await loadPlaces();
            await showModal(`“${saved.landmark.name}” is on Nav now.`);
        } catch (error) {
            placeSay(error.message);
        }
    });

    /* ---------- Identity queue ---------- */
    // A shop or a company opens on the board without a person reading it; the
    // check here is what unlocks its first listing or vacancy. Dojah answers
    // most of these on its own, so the queue is mostly what it could not.

    let identityStatus = 'pending';

    // The queue of submitted checks. Passing a seller by hand lives on the shop or
    // company row itself, in the Market and Jobs tabs, where a person looks first.
    function openIdentity() {
        loadIdentity();
    }

    async function openIdentityDoc(id, kind) {
        try {
            const { url } = await api(`/api/admin/identity/${id}/docs?kind=${kind}`);
            window.open(url, '_blank', 'noopener');
        } catch (error) {
            await showModal(error.message);
        }
    }

    async function loadIdentity() {
        const tbody = document.getElementById('identity-table');
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="padding: 20px;">Loading...</td></tr>';
        try {
            const { checks } = await api(`/api/admin/identity?status=${identityStatus}`);
            if (!checks.length) {
                const word = identityStatus === 'pending' ? 'checks waiting'
                    : identityStatus === 'verified' ? 'passed checks'
                    : 'checks that did not match';
                tbody.innerHTML = `<tr><td colspan="6" class="muted" style="padding: 20px;">No ${word}.</td></tr>`;
                return;
            }
            tbody.innerHTML = checks.map(c => {
                const subject = c.subject || {};
                const page = c.subject_type === 'shop'
                    ? `${MARKET_ORIGIN}/shop/${encodeURIComponent(subject.slug || '')}`
                    : `${JOBS_ORIGIN}/company/${encodeURIComponent(subject.slug || '')}`;
                const name = subject.name
                    ? (subject.slug ? `<a href="${page}" target="_blank" rel="noopener">${esc(subject.name)}</a>` : esc(subject.name))
                    : 'Seller no longer on the board';
                const actions = identityStatus === 'pending'
                    ? `<button class="btn primary sm id-pass" data-id="${c.id}">Pass it</button>
                       <button class="btn danger sm id-refuse" data-id="${c.id}">Refuse</button>
                       <button class="btn ghost sm id-doc" data-id="${c.id}" data-kind="document">ID photo</button>
                       <button class="btn ghost sm id-doc" data-id="${c.id}" data-kind="selfie">Selfie</button>`
                    : '';
                return `
                    <tr>
                        <td>
                            <div>${name}</div>
                            <div class="muted small">${esc(c.subject_type === 'shop' ? 'Shop' : 'Company')}${subject.status ? ` · ${esc(subject.status)}` : ''} ${IDENTITY_BADGES[subject.identity_status] || ''}</div>
                        </td>
                        <td>${esc(c.legal_name)}</td>
                        <td>${esc(ID_TYPE_WORDS[c.id_type] || String(c.id_type || '').toUpperCase())} · ••••${esc(c.id_tail || '')}</td>
                        <td class="muted small">${c.provider === 'dojah' ? 'Dojah (instant)' : 'Person'}</td>
                        <td class="muted small">${new Date(c.created_at).toLocaleString()}${c.note ? `<div>Note: ${esc(c.note)}</div>` : ''}</td>
                        <td><div class="row-actions" style="justify-content: flex-end;">${actions}</div></td>
                    </tr>`;
            }).join('');

            const decide = async (id, decision, note) => {
                try {
                    await api(`/api/admin/identity/${id}/decide`, {
                        method: 'POST',
                        body: JSON.stringify({ decision, note })
                    });
                    await loadIdentity();
                    loadMarketStats();
                    loadJobStats();
                } catch (error) {
                    await showModal(error.message);
                }
            };

            tbody.querySelectorAll('.id-pass').forEach(b => b.addEventListener('click', (e) => decide(e.currentTarget.dataset.id, 'verified', '')));
            tbody.querySelectorAll('.id-refuse').forEach(b => b.addEventListener('click', async (e) => {
                const note = await promptNote('Refuse this identity check?', 'Why it did not match — the seller sees this note', 'Refuse',
                    'A person can submit again with the exact details on the document.');
                if (note === null) return;
                await decide(e.currentTarget.dataset.id, 'rejected', note);
            }));
            tbody.querySelectorAll('.id-doc').forEach(b => b.addEventListener('click', (e) => openIdentityDoc(e.currentTarget.dataset.id, e.currentTarget.dataset.kind)));
        } catch (error) {
            tbody.innerHTML = `<tr><td colspan="6" style="padding: 20px;">${esc(error.message)}</td></tr>`;
        }
    }

    const identitySubtabs = document.getElementById('identity-subtabs');
    identitySubtabs.addEventListener('click', (e) => {
        const btn = e.target.closest('.seg-btn');
        if (!btn) return;
        identitySubtabs.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        identityStatus = btn.dataset.istatus;
        openIdentity();
    });
    document.getElementById('refresh-identity').addEventListener('click', loadIdentity);
}
