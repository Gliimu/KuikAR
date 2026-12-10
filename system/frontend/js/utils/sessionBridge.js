// sessionBridge.js
// One personal KuikAR account, one sign-in across every product.
//
// Supabase keeps a session per origin, so signing in at kuikar.com/account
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

import { supabase } from '../config/supabaseClient.js?v=91';
import { BACKEND_URL } from '../config/backend.js?v=91';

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

// Written on this origin the first time a shared sign-in is seen. A personal
// session that predates the cookie must not be read as "somebody signed out".
const SEEN_KEY = 'kuikar:sharedSeen';

const seenShared = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } };
const markShared = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode */ } };

async function settleSession() {
    let { data: { session } } = await supabase.auth.getSession();
    const state = await call('/api/session/state', { session });
    if (!state.ok) {
        settled = true;
        return false;
    }
    if (state.body.signedIn) markShared();

    // A different personal account holds the shared sign-in (two people on
    // one browser across products). The shared one is the person's choice,
    // so this origin follows it rather than keeping the older stranger.
    const localId = session && personal(session) ? session.user.id : null;
    if (state.body.signedIn && localId && state.body.userId && localId !== state.body.userId) {
        await supabase.auth.signOut();
        session = null;
    }

    settled = true;

    if (state.body.signedIn && !session) {
        const handed = await call(`/api/session/handoff?audience=${audience()}`, { method: 'POST' });
        if (!handed.ok || !handed.body.token_hash) return false;
        const { error } = await supabase.auth.verifyOtp({ token_hash: handed.body.token_hash, type: 'magiclink' });
        return !error;
    }

    // Only a personal session follows the shared one — decided by the shape of
    // this browser's own address, because a session that has been open for a
    // while may carry a token the server no longer reads. A business or staff
    // login on this browser is untouched.
    if (!state.body.signedIn && personal(session)) {
        if (seenShared()) await supabase.auth.signOut();
        // Signed in here before the shared cookie existed: join the family
        // rather than ending a sign-in nobody ended.
        else await rememberSession();
    }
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

export async function signOutEverywhere() {
    await call('/api/session/forget', { method: 'POST' });
    await supabase.auth.signOut();
}

// For a product's own sign-out route, which must end the shared session even
// when it is not the tab the person thinks of as "their account".
export function forgetSharedSession() {
    return call('/api/session/forget', { method: 'POST' });
}
