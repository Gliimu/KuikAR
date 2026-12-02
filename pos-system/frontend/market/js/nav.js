// nav.js
// Views change the address themselves (a filter, a page of results) and then
// ask the router in main.js to run again. Dispatching popstate is how that
// happens without main.js importing every view back.

export function go(url) {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
}
