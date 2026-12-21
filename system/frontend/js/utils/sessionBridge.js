// sessionBridge.js
// One personal KuikAR account, one sign-in across every product.
//
// Supabase keeps a session per origin, so signing in at account.kuikar.com
// leaves pos., shop. and jobs. looking signed out. The backend holds the one
// fact they can share: an HttpOnly cookie on .kuikar.com naming the personal
// account. This module is what each product calls at boot:
//
//   sessionReady()  — the boot gate: no local session and a shared one exists,
//                      take it over through a one-time link. A local session
//                      whose shared sign-in was ended elsewhere is dropped. A
//                      network failure changes nothing. Awaited by every app
//                      before it paints, including the POS router.
//   watchSession()   — after any sign-in, tell the backend who it was, so a
//                      personal login sets the cookie and a staff login clears
//                      it (a shared till must not remember the last browser).
//   signOutEverywhere() — the visible Sign out: end the shared session, then
//                      drop this product's copy.
//
// The cookie names a personal account only. A business or staff login keeps
// its own product exactly as before.

import { supabase } from '../config/supabaseClient.js?v=159';
import { BACKEND_URL } from '../config/backend.js?v=159';

// A personal handle is one bare word before the @. A business handle is
// <business>.<username>@kuikar.com and belongs to a product, not to the person.
const PERSONAL_EMAIL = /^[^@.]+@kuikar\.com$/i;
const SLOW = 4000;

// Before settle has finished, an INITIAL_SESSION must not re-create the
// shared cookie: the cookie being absent may be exactly what a sign-out on
// another product just did.
let settled = false;

const personal = (session) => PERSONAL_EMAIL.test(session?.user?.email || '');

// admin.<domain> may only be entered by a platform admin, and the backend
// checks that again before it mints the link.
function audience() {
    return /^admin\./i.test(window.location.hostname) ? 'admin' : 'app';
}

async function call(path, { method = 'GET', session, timeout = SLOW } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
        const response = await fetch(`${BACKEND_URL}${path}`, {
            method,
            credentials: 'include',
            // A cached answer here is worse than no answer: the express ETag makes
            // a plain GET revalidate to 304, and the browser would then hand back
            // the signed-in state somebody had already signed out of.
            cache: 'no-store',
            signal: controller.signal,
            headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
        });
        const body = await response.json().catch(() => ({}));
        return { ok: response.ok, status: response.status, body };
    } catch {
        // Offline, cold backend, a closed TLS connection: none of these is
        // evidence that anybody signed out, so the caller must not act.
        return { ok: false, offline: true, body: {} };
    } finally {
        clearTimeout(timer);
    }
}

// True when this call brought a shared sign-in into the page.
//
// A deferred module's top-level await does not hold back DOMContentLoaded, so
// the POS router can run while settle is still fetching. Whoever boots first
// starts the check and everybody else awaits the same promise, so no product
// paints a sign-in form for a person the shared session is about to sign in.
let ready = null;

export function sessionReady() {
    if (!ready) ready = settleSession().catch(() => false);
    return ready;
}

// A personal session that the auth server no longer recognises.
//
// Supabase ends every session of a person when one product signs out, so a page
// left open on another product keeps a token that fails on its first call. This
// is settled before a page is painted, so what appears is the sign-in form
// rather than a signed-in shell whose every request answers 403.
async function dropStaleSession(session) {
    const kept = await call('/api/session/remember', { method: 'POST', session });
    if (!kept.ok || kept.body.ended !== true) return;
    await supabase.auth.signOut();
}

async function settleSession() {
    let { data: { session } } = await supabase.auth.getSession();
    const state = await call('/api/session/state', { session });
    if (!state.ok) return false;

    // A different personal account holds the shared sign-in (two people on
    // one browser across products). The shared one is the person's choice,
    // so this origin follows it rather than keeping the older stranger.
    const localId = session && personal(session) ? session.user.id : null;
    if (state.body.signedIn && localId && state.body.userId && localId !== state.body.userId) {
        await supabase.auth.signOut();
        session = null;
    }

    if (state.body.signedIn && !session) {
        const handed = await call(`/api/session/handoff?audience=${audience()}`, { method: 'POST' });
        if (!handed.ok || !handed.body.token_hash) return false;
        const { error } = await supabase.auth.verifyOtp({ token_hash: handed.body.token_hash, type: 'magiclink' });
        if (!error) settled = true;
        return !error;
    }

    settled = true;

    // Only a personal session follows the shared one — decided by the shape of
    // this browser's own address, because a session that has been open for a
    // while may carry a token the server no longer reads. A business or staff
    // login on this browser is untouched.
    if (!state.body.signedIn && personal(session)) await dropStaleSession(session);
    return false;
}

// Tell the backend who just signed in. Called by the watcher, and directly
// after a one-time link is spent: the SIGNED_IN event that verifyOtp raises
// fires before some products have attached the watcher, and a session that
// skips this step is signed out again by settleSession().
export async function rememberSession() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { ok: false };
    return call('/api/session/remember', { method: 'POST', session });
}

// Supabase already knows when a sign-in happened; this only tells the backend
// which kind it was. INITIAL_SESSION covers a browser that was already signed
// in before this file loaded.
export function watchSession() {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
        if (!session) return;
        if (event === 'SIGNED_IN' || (event === 'INITIAL_SESSION' && settled)) {
            rememberSession();
        }
    });
    return subscription;
}

// The person behind a local personal session, for a header that shows a face.
// Null for a business handle, and null before migration 023 on a fresh project.
let profileCache = { userId: null, value: null };

export async function personalProfile() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!personal(session)) return null;
    if (profileCache.userId === session.user.id) return profileCache.value;
    const { data, error } = await supabase
        .from('kuikar_accounts')
        .select('id, user_id, username, display_name')
        .eq('user_id', session.user.id)
        .maybeSingle();
    if (error || !data) return null;
    // The picture column arrives with migration 027; read separately so the
    // disc keeps its letter until then.
    const { data: face, error: faceError } = await supabase
        .from('kuikar_accounts')
        .select('avatar_url')
        .eq('id', data.id)
        .maybeSingle();
    profileCache = {
        userId: session.user.id,
        value: {
            id: data.id,
            username: data.username,
            name: data.display_name || data.username,
            avatar_url: faceError ? null : face?.avatar_url || null
        }
    };
    return profileCache.value;
}

// The signed-in person's one name and face, read from the account rather than
// from this product's own copy. A till session is the business's login, so the
// backend resolves it to the person who owns the business; staff get null and
// keep their own profile row.
export async function accountIdentity() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const res = await call('/api/account/identity', { session });
    return res.ok ? res.body.account || null : null;
}

// Change the shared name or picture. The backend saves it on the personal
// account and mirrors it onto every owned business's till profile, so one save
// here shows on every product.
export async function saveAccountIdentity(patch) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { ok: false, account: null, error: 'Sign in with your KuIKAR account' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SLOW);
    try {
        const response = await fetch(`${BACKEND_URL}/api/account/profile`, {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.access_token}`
            },
            body: JSON.stringify(patch)
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.account) {
            return { ok: false, account: null, error: body.error || 'Could not save your details' };
        }
        profileCache = { userId: null, value: null };
        return { ok: true, account: body.account, error: '' };
    } catch {
        return { ok: false, account: null, error: 'Could not reach the server. Try again.' };
    } finally {
        clearTimeout(timer);
    }
}

export async function signOutEverywhere() {
    await call('/api/session/forget', { method: 'POST' });
    await supabase.auth.signOut();
}

// For a product's own sign-out route, which must end the shared session even
// when it is not the tab the person thinks of as "their account".
export function forgetSharedSession() {
    return call('/api/session/forget', { method: 'POST' });
}
