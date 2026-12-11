// install.js
// "Get the app": the site is installable (see installManifestOf in theme.js, which
// turns the shared KuikAR manifest into this business's own), so Chrome and Edge
// offer to add it to the Home Screen or desktop. iOS has no prompt API, so iPhone
// users get the Safari steps instead.
import { state } from '../state.js?v=103';
import { brandingOf } from './theme.js?v=103';

let deferredPrompt = null;

window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
});

window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
});

export function promptInstall() {
    if (deferredPrompt) {
        // Must run inside the click gesture, before any await.
        const choice = deferredPrompt.prompt();
        choice.finally(() => { deferredPrompt = null; });
        return;
    }
    const appName = brandingOf(state.organization).appName;
    import('./modal.js?v=103').then(({ showModal }) => {
        const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
        return showModal(ios
            ? `Add ${appName} to your Home Screen: tap the Share button in Safari, then choose "Add to Home Screen".`
            : 'Open this site in Chrome or Edge, then choose "Install app" or "Add to Home Screen" from the browser menu.');
    });
}
