// state.js
export const state = {
    user: null,
    organizationId: null,
    organization: null,
    subscriptionActive: true,
    subscriptionData: null
};

export function setUser(name, role, category, organizationId) {
    state.user = { name, role, category };
    state.organizationId = organizationId || null;
}

export function setOrganization(organization) {
    state.organization = organization || null;
}

export function clearUser() {
    state.user = null;
    state.organizationId = null;
    state.organization = null;
    state.subscriptionActive = true;
    state.subscriptionData = null;
}

export function setSubscription(data) {
    state.subscriptionData = data;
    state.subscriptionActive = data?.is_active === true;
}