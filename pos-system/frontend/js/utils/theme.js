// theme.js
// Resolves an organization row into the branding the UI uses, with KuikAR
// defaults when the tenant has not customized anything yet.

const DEFAULT_FEATURES = ['analytics', 'pos', 'inventory', 'management', 'forum'];

export const ALL_FEATURES = ['analytics', 'pos', 'inventory', 'management', 'forum', 'reports'];

export const DEFAULT_FOOTER_LINKS = [
    { slug: 'terms', title: 'Terms of Usage' },
    { slug: 'privacy', title: 'Privacy Policy' },
    { slug: 'support', title: 'Support' },
    { slug: 'blog', title: 'Blog' },
    { slug: 'training', title: 'Training' }
];

export function brandingOf(org) {
    const o = org || {};
    const codeName = o.code ? `Business ${o.code}` : 'KuikAR';
    return {
        name: o.name || codeName,
        appName: o.app_name || o.name || codeName,
        logoUrl: o.logo_url || 'assets/logo.png',
        primaryColor: o.primary_color || '#6B4A2B',
        buttonColor: o.button_color || '#6B4A2B',
        layout: o.layout || 'classic',
        receiptDesign: o.receipt_design || 'classic',
        address: o.address || '',
        phone: o.phone || '',
        code: o.code || '',
        features: Array.isArray(o.enabled_features) && o.enabled_features.length
            ? o.enabled_features
            : DEFAULT_FEATURES
    };
}

export function applyBranding(org) {
    const b = brandingOf(org);
    document.title = b.appName;
    document.documentElement.style.setProperty('--primary', b.primaryColor);
    document.documentElement.style.setProperty('--button-bg', b.buttonColor);
    document.body.classList.remove('layout-classic', 'layout-compact');
    document.body.classList.add(`layout-${b.layout}`);
}