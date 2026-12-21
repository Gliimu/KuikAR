// account-menu.js
// The account half of a product header's dropdown: the doors back to a person's
// KuikAR account and the one wording that leaving has. The account hub, the till
// and the market board all draw this list, so it lives in one file rather than as
// a copy per host — which is how the three would start to disagree.
import { productOrigin } from './env.js?v=159';

/* The account page holds four sections. On the hub they are anchors in the
   document it is already standing on; on any other product they are those same
   sections on the account host, which reads the shared sign-in seal on its own —
   a door out of this product needs no #sso= handover. */
export function accountDoors({ onAccountPage = false } = {}) {
    const at = (section) => (onAccountPage ? `#${section}` : `${productOrigin('account')}/#${section}`);
    return [
        { href: at('acc-details'), label: 'Account details', glyph: 'settings' },
        { href: at('acc-prefs'), label: 'Preferences', glyph: 'languages' },
        { href: at('acc-security'), label: 'Security and a way back in', glyph: 'shield-check' },
        { href: productOrigin('pay'), label: 'Payments and bills', glyph: 'banknote' }
    ];
}

// One personal sign-in holds every product, so the button that ends it says so.
export const SIGN_OUT_LABEL = 'Sign out of every product';
