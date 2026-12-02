// state.js
import { invalidate } from './utils/cache.js?v=17';

export const state = {
    user: null,
    organizationId: null,
    organization: null,
    subscriptionActive: true,
    subscriptionData: null,
    isPlatformAdmin: false,
    footerLinks: []
};

export function setUser(name, role, category, organizationId, mustChangePassword) {
    state.user = { name, role, category, mustChangePassword: !!mustChangePassword };
    state.organizationId = organizationId || null;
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
    invalidate('kuikar:');
}

export function setSubscription(data) {
    state.subscriptionData = data;
    state.subscriptionActive = data?.is_active === true;
}
