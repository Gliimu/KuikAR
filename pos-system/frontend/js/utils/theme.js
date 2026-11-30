// theme.js
// Resolves an organization row into the branding the UI uses, with KuikAR
// defaults when the tenant has not customized anything yet.

// Workspace features are part of every business; add-ons are optional extras
// that managers choose at signup or in Settings.
export const WORKSPACE_FEATURES = ['analytics', 'pos', 'inventory'];
export const ADDON_FEATURES = ['management', 'forum'];
export const ALL_FEATURES = [...WORKSPACE_FEATURES, ...ADDON_FEATURES];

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
    const stored = Array.isArray(o.enabled_features) ? o.enabled_features : [];
    return {
        name: o.name || codeName,
        appName: o.app_name || o.name || codeName,
        logoUrl: o.logo_url || 'assets/logo.png',
        primaryColor: o.primary_color || '#0E5D52',
        buttonColor: o.button_color || '#0E5D52',
        layout: o.layout || 'classic',
        receiptDesign: o.receipt_design || 'classic',
        address: o.address || '',
        phone: o.phone || '',
        code: o.code || '',
        features: [
            ...WORKSPACE_FEATURES,
            // Legacy rows with no stored list keep the old behaviour (add-ons on).
            ...(stored.length ? ADDON_FEATURES.filter(f => stored.includes(f)) : ADDON_FEATURES)
        ]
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