// theme.js
// Resolves an organization row into the branding the UI uses, with KuikAR
// defaults when the tenant has not customized anything yet.

export function brandingOf(org) {
    const o = org || {};
    const codeName = o.code ? `Business ${o.code}` : 'KuikAR';
    return {
        name: o.name || codeName,
        appName: o.app_name || o.name || codeName,
        logoUrl: o.logo_url || 'assets/logo.png',
        primaryColor: o.primary_color || '#F5A623',
        layout: o.layout || 'classic',
        receiptDesign: o.receipt_design || 'classic',
        address: o.address || '',
        phone: o.phone || '',
        code: o.code || ''
    };
}

export function applyBranding(org) {
    const b = brandingOf(org);
    document.title = b.appName;
    document.documentElement.style.setProperty('--primary', b.primaryColor);
    document.body.classList.remove('layout-classic', 'layout-compact');
    document.body.classList.add(`layout-${b.layout}`);
}