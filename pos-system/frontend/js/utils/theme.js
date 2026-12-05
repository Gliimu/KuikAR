// theme.js
// Resolves an organization row into the branding the UI uses, with KuikAR
// defaults when the tenant has not customized anything yet.

// Workspace features are part of every business; add-ons are optional extras
// that managers buy on the Usage page.
export const WORKSPACE_FEATURES = ['analytics', 'pos', 'inventory'];
export const ADDON_FEATURES = ['management', 'forum', 'port'];
export const ALL_FEATURES = [...WORKSPACE_FEATURES, ...ADDON_FEATURES];
export const DEFAULT_LOGO = '/assets/logo.png';

export const DEFAULT_FOOTER_LINKS = [
    { slug: 'terms', title: 'Terms of Usage' },
    { slug: 'privacy', title: 'Privacy Policy' },
    { slug: 'support', title: 'Support' }
];

export function brandingOf(org) {
    const o = org || {};
    const codeName = o.code ? `Business ${o.code}` : 'KuikAR';
    const stored = Array.isArray(o.enabled_features) ? o.enabled_features : [];
    return {
        name: o.name || codeName,
        appName: o.app_name || o.name || codeName,
        // What goes across the top of a printed slip. A business can say so on
        // Settings without changing the name its team signs in with.
        receiptName: o.receipt_name || o.name || o.app_name || codeName,
        logoUrl: o.logo_url || DEFAULT_LOGO,
        primaryColor: o.primary_color || '#0E5D52',
        buttonColor: o.button_color || '#0E5D52',
        layout: o.layout || 'classic',
        receiptDesign: o.receipt_design || 'classic',
        address: o.address || '',
        phone: o.phone || '',
        code: o.code || '',
        features: [
            ...WORKSPACE_FEATURES,
            // An add-on only exists for a business once it is switched on.
            ...ADDON_FEATURES.filter(f => stored.includes(f))
        ]
    };
}

function setLink(rel, href) {
    let link = document.querySelector(`link[rel="${rel}"]`);
    if (!link) {
        link = document.createElement('link');
        link.rel = rel;
        document.head.appendChild(link);
    }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}

export function applyBranding(org) {
    const b = brandingOf(org);
    document.title = b.appName;
    document.documentElement.style.setProperty('--primary', b.primaryColor);
    document.documentElement.style.setProperty('--button-bg', b.buttonColor);
    document.body.classList.remove('layout-classic', 'layout-compact');
    document.body.classList.add(`layout-${b.layout}`);
    // The tab icon follows the uploaded logo; an unchanged tenant keeps the
    // smaller KuikAR favicon.
    if (b.logoUrl !== DEFAULT_LOGO) {
        setLink('icon', b.logoUrl);
        setLink('apple-touch-icon', b.logoUrl);
    }
}