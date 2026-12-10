// avatar.js
// A face for a message: the sender's own picture when their profile has one, an
// initial when it does not. Support conversations are the reason this is shared —
// whoever reads a message in the console should see the same picture the sender sees
// in their own top bar, so an account is recognised rather than merely named.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

// The image tag carries an empty alt: it repeats the name already written beside it,
// so a screen reader would read the same person twice.
export function avatarDisc(name, url, className = 'avatar-disc') {
    return `<span class="${className}" aria-hidden="true">${url
        ? `<img src="${esc(url)}" alt="">`
        : esc(initials(name))}</span>`;
}
