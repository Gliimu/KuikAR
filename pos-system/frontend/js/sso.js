// sso.js
// A sign-in handed over from kuikar.com/account: the account page mints a
// one-time token for the business this person owns and sends it in the address
// fragment, so it never travels to a server. Exchange it before the router runs,
// then take it out of the address. A failed exchange is remembered for the
// sign-in page rather than thrown away silently.
//
// This module is imported before router.js in app.js on purpose: module
// evaluation is ordered, so the session is in place before the first route.
import { supabase } from './config/supabaseClient.js?v=75';

const match = /(?:^#|[#&])sso=([A-Za-z0-9._-]+)/.exec(window.location.hash);
if (match) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
    try {
        const { error } = await supabase.auth.verifyOtp({ token_hash: match[1], type: 'magiclink' });
        if (error) throw error;
    } catch {
        try { sessionStorage.setItem('kuikar:ssoExpired', '1'); } catch { /* private mode */ }
    }
}
