// state.js
import { invalidate } from './utils/cache.js?v=180';

export const state = {
    user: null,
    organizationId: null,
    organization: null,
    subscriptionActive: true,
    subscriptionData: null,
    isPlatformAdmin: false,
    footerLinks: [],
    // The shop and company this business also runs on the other boards, so the
    // header can offer the same doors every product offers.
    marketShop: null,
    jobCompany: null,
    // What this login itself belongs to: { runs, places, personal }. The Products panel is drawn from
    // it, so an attendant is offered the till and the boards their own name is on rather than the
    // whole platform.
    products: null
};

export function setUser(name, role, category, organizationId, mustChangePassword, avatarUrl) {
    state.user = { name, role, category, mustChangePassword: !!mustChangePassword, avatarUrl: avatarUrl || null };
    state.organizationId = organizationId || null;
}

// The personal account's one name and picture, read from the account itself.
// The till signs in as a business login, so its own profile row is only a
// mirror; this overlay makes the bar agree with every other product. Staff
// have no personal account and get null, keeping their profile row.
export function setAccountIdentity(identity) {
    if (!state.user || !identity) return;
    if (identity.name) state.user.name = identity.name;
    state.user.avatarUrl = identity.avatar_url || null;
    state.user.username = identity.username || null;
}

export function setProductLinks(links) {
    state.marketShop = links?.shop || null;
    state.jobCompany = links?.company || null;
}

export function setProductAccess(access) {
    state.products = access && typeof access === 'object' ? access : null;
}

export function setOrganization(organization) {
    state.organization = organization || null;
}

export function setPlatformAdmin(value) {
    state.isPlatformAdmin = !!value;
}

export function setFooterLinks(links) {
    state.footerLinks = Array.isArray(links) ? links : [];
}

export function clearUser() {
    state.user = null;
    state.organizationId = null;
    state.organization = null;
    state.subscriptionActive = true;
    state.subscriptionData = null;
    state.isPlatformAdmin = false;
    state.footerLinks = [];
    state.marketShop = null;
    state.jobCompany = null;
    state.products = null;
    invalidate('kuikar:');
}

export function setSubscription(data) {
    state.subscriptionData = data;
    state.subscriptionActive = data?.is_active === true;
}
