// nav.js
// Views change the address themselves (a filter, a page of results) and then
// ask the router in main.js to run again. Dispatching popstate is how that
// happens without main.js importing every view back.

export function go(url) {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
}

/* Where a finished sign-in or sign-up goes. The board sends a buyer through one of those
   doors to reach a chat, so the page they came from has to come back with them — but only a
   path on this host is honoured, so a `?next=` in a shared link can never become a redirect
   to somebody else's site. */
export function returnTo(query, fallback = 'https://account.kuikar.com') {
    const raw = String(query.get('next') || '');
    return raw.startsWith('/') && !raw.startsWith('//') ? raw : fallback;
}
