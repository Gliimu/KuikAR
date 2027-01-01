// theme.js
// Resolves an organization row into the branding the UI uses, with KuikAR
// defaults when the tenant has not customized anything yet.

import { isAdminHost } from './env.js?v=182';

// Workspace features are part of every business; add-ons are optional extras
// that managers switch on at pay.kuikar.com.
export const WORKSPACE_FEATURES = ['analytics', 'pos', 'inventory'];
export const ADDON_FEATURES = ['management', 'forum', 'port'];
export const ALL_FEATURES = [...WORKSPACE_FEATURES, ...ADDON_FEATURES];
export const DEFAULT_LOGO = isAdminHost() ? '/assets/logo.png?v=182' : '/assets/platform-pos-glyph.svg?v=182';
const DEFAULT_FAVICON = isAdminHost() ? '/assets/favicon.png?v=182' : '/assets/platform-pos-favicon.png?v=182';
const DEFAULT_TOUCH_ICON = isAdminHost() ? '/assets/logo.png?v=182' : '/assets/platform-pos-touch.png?v=182';

// The footer before a business has chosen any: the company's own pages, which footer.js points at
// kuikar.com. Support is not listed here because it is printed on every app page already.
export const DEFAULT_FOOTER_LINKS = [
    { slug: 'terms', title: 'Terms of Usage' },
    { slug: 'privacy', title: 'Privacy Policy' }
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
        // The square cut from the logo, for things that crop: the installed app's
        // icon and a phone's home-screen tile.
        appIconUrl: o.app_icon_url || '',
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

const STOCK_ICONS = isAdminHost() ? [
    { src: '/assets/icon-192.png?v=182', sizes: '192x192', type: 'image/png' },
    { src: '/assets/icon-512.png?v=182', sizes: '512x512', type: 'image/png' },
    { src: '/assets/icon-512.png?v=182', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
] : [
    { src: '/assets/platform-pos-192.png?v=182', sizes: '192x192', type: 'image/png' },
    { src: '/assets/platform-pos-512.png?v=182', sizes: '512x512', type: 'image/png' },
    { src: '/assets/platform-pos-maskable.png?v=182', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
];

// The name and picture a browser shows for "Install <app>" come from here, so a
// business with its own logo gets its own manifest instead of the shared KuikAR one.
function installManifestOf(b) {
    // A blob: address has no folder of its own, so relative paths inside it would
    // not resolve. The values stay root-relative in shape but absolute in full,
    // which is what the static manifest already resolves to, so a computer that has
    // the app installed keeps the same app identity rather than getting a second one.
    const origin = window.location.origin;
    const icons = b.appIconUrl
        ? [
            // Left in so a business whose icon file goes missing is still installable.
            STOCK_ICONS[0],
            { src: b.appIconUrl, sizes: '192x192 512x512', type: 'image/png' },
            { src: b.appIconUrl, sizes: '192x192 512x512', type: 'image/png', purpose: 'maskable' }
        ]
        : STOCK_ICONS;
    return {
        name: b.appName,
        short_name: b.appName,
        description: 'Point of sale, inventory and analytics for businesses.',
        start_url: `${origin}/`,
        scope: `${origin}/`,
        display: 'standalone',
        background_color: b.primaryColor,
        theme_color: b.primaryColor,
        icons: icons.map(icon => ({ ...icon, src: new URL(icon.src, origin).href }))
    };
}

let manifestJson = '';
let manifestUrl = '';

export function applyBranding(org) {
    const onConsole = isAdminHost();
    const b = brandingOf(onConsole ? null : org);
    document.title = onConsole ? 'KuikAR — Platform Console' : b.appName;
    document.documentElement.style.setProperty('--primary', b.primaryColor);
    document.documentElement.style.setProperty('--button-bg', b.buttonColor);
    document.body.classList.remove('layout-classic', 'layout-compact');
    document.body.classList.add(`layout-${b.layout}`);
    if (b.logoUrl !== DEFAULT_LOGO) {
        setLink('icon', b.logoUrl);
        setLink('apple-touch-icon', b.appIconUrl || b.logoUrl);
    } else {
        setLink('icon', DEFAULT_FAVICON);
        setLink('apple-touch-icon', b.appIconUrl || DEFAULT_TOUCH_ICON);
    }
    const json = JSON.stringify(installManifestOf(b));
    if (json === manifestJson) return;
    const next = URL.createObjectURL(new Blob([json], { type: 'application/manifest+json' }));
    manifestJson = json;
    // The old one is only released once something has taken its place, because a
    // browser may still be reading it.
    if (manifestUrl) URL.revokeObjectURL(manifestUrl);
    manifestUrl = next;
    setLink('manifest', next);
}
