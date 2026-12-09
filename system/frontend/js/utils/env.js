// env.js
// The platform console lives on its own host (admin.<domain>) so the owner's
// sign-in page never sits inside the business app they administer.

function firstLabel() {
    return window.location.hostname.split('.')[0].toLowerCase();
}

export function isAdminHost() {
    return firstLabel() === 'admin';
}

// Local development has no subdomains, so the console is reachable at #admin
// there; every deployed business host sends the owner to admin.<domain>.
export function isLocalHost() {
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '[::1]';
}

export function adminAllowedHere() {
    return isAdminHost() || isLocalHost();
}

// The app runs at pos.kuikar.com and the console beside it at admin.kuikar.com,
// so the console host is built from the zone, not from the app's own label.
export function adminOrigin() {
    if (isAdminHost() || isLocalHost()) return window.location.origin;
    const labels = window.location.hostname.split('.');
    const zone = labels.length > 2 ? labels.slice(1).join('.') : labels.join('.');
    return `${window.location.protocol}//admin.${zone}`;
}

// Every product lives on its own host under the same zone. Local preview has no
// subdomains at all, so a door from a local page points at the deployed product.
export function productOrigin(label) {
    if (isLocalHost()) return `https://${label}.kuikar.com`;
    const labels = window.location.hostname.split('.');
    const zone = labels.length > 2 ? labels.slice(1).join('.') : labels.join('.');
    return `${window.location.protocol}//${label}.${zone}`;
}
