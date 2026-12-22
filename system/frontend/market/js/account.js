// account.js
// A buyer's own KuikAR account, and the shortlist that travels with it.
//
// One login per human, opened in one form with nobody approving it: reading the board, keeping a
// list and coming back on another phone are things a stranger cannot hurt anyone with. The shop
// account in session.js is a different thing and keeps its review, because that one lets a person
// sell to the public.
//
// Both kinds sign in through the same Supabase session, so a browser is one identity at a time —
// a shop owner who wants their buyer list opens the account instead, and the device keeps its own
// shortlist the whole time underneath, so signing out returns them to exactly what they had.
//
// The address is a handle, not a mailbox: <username>@kuikar.com never receives anything. A forgotten
// password is opened by the proofs set on the KuIKAR account page — two private questions, or a code
// to a verified email — never by mail sent to the handle.

import { supabase } from '/js/config/supabaseClient.js?v=161';
import { BACKEND_URL } from '/js/config/backend.js?v=161';
import { bindSync, markSyncFailed, savedEntries, setServerRows } from './shortlist.js?v=161';
import { accountIdentity, forgetSharedSession, rememberSession } from '/js/utils/sessionBridge.js?v=161';

const ACCOUNT_EMAIL_DOMAIN = '@kuikar.com';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAVED_SELECT = 'id, listing_id, title, created_at';

let account = null;
let businesses = null;
let accountShop = null;

export function accountOf() {
    return account;
}

// What this person runs, for the account panel's shop doors. Read once per
// session; a business's own login is not queried here because the panel only
// draws this column for the buyer account. The shop that hangs off the
// account itself is read in the same answer.
export async function loadBusinesses(force) {
    if (businesses && !force) return businesses;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        businesses = null;
        accountShop = null;
        return null;
    }
    try {
        const response = await fetch(`${BACKEND_URL}/api/account/overview`, {
            headers: { Authorization: `Bearer ${session.access_token}` }
        });
        const body = response.ok ? await response.json().catch(() => ({})) : {};
        businesses = Array.isArray(body.businesses) ? body.businesses : [];
        accountShop = body.shop || null;
    } catch {
        businesses = null;
        accountShop = null;
    }
    return businesses;
}

export function businessesOf() {
    return businesses;
}

export function accountShopOf() {
    return accountShop;
}

// Both shop doors post with the account's own token and neither carries a
// password: the backend is where the choice between the account's shop and a
// business's shop is decided.
async function postAccount(path, payload) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const response = await fetch(`${BACKEND_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(payload)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'That application was not accepted.');
    return body;
}

export function openAccountShop(payload) {
    return postAccount('/api/account/shop', payload);
}

export function openBusinessShop(businessId, payload) {
    return postAccount(`/api/account/business/${encodeURIComponent(businessId)}/shop`, payload);
}

// Opening a shop is the same one-time handover the account page uses: the
// backend mints a link for the business that owns it, and this origin swaps
// the buyer session for the shop's.
export async function openOwnedShop(businessId) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const response = await fetch(`${BACKEND_URL}/api/account/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ tool: 'market', business_id: businessId })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'That shop could not be opened.');
    handover(body.url);
}

// The shop's own host mints the handover, so from a shop page the address differs by nothing
// but the fragment. main.js spends that token while the page boots, so a bare hash change would
// leave it unspent and the board would simply repaint — a real load is needed instead.
function handover(url) {
    const target = new URL(url, window.location.href);
    if (target.origin !== window.location.origin) {
        window.location.assign(url);
        return;
    }
    history.replaceState(null, '', `${target.pathname}${target.search}${target.hash}`);
    window.location.reload();
}

export async function currentAccount() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        if (account) setServerRows(null);
        account = null;
        businesses = null;
        accountShop = null;
        return null;
    }
    if (account && account.user_id === session.user.id) return account;

    const { data, error } = await supabase
        .from('kuikar_accounts')
        .select('id, user_id, username, display_name, recovery_contact, created_at')
        .eq('user_id', session.user.id)
        .maybeSingle();
    // An error here is the migration not being applied yet, and a shop session
    // asking for a buyer row finds nothing either way. Both mean "no account".
    if (error || !data) {
        if (error) console.warn('[kuikar] account lookup:', error.message);
        account = null;
        setServerRows(null);
        return null;
    }
    account = data;

    // The picture column arrives with migration 027; read separately so the
    // disc keeps its letter until then instead of the whole lookup failing.
    const { data: face, error: faceError } = await supabase
        .from('kuikar_accounts')
        .select('avatar_url')
        .eq('id', data.id)
        .maybeSingle();
    account.avatar_url = faceError ? null : face?.avatar_url || null;
    return account;
}

/* The face the round door wears. A buyer's sign-in already carries it on the account row above. A shop's
   sign-in is a business handle with no row of its own in `kuikar_accounts` — so until now the disc fell
   back to the shop's letters and the picture the person chose at account.kuikar.com never appeared here,
   even though it shows on the till. The backend answers that login with the person who owns the business
   (server.js, ownerAccountFromRequest), so one read covers both kinds of sign-in. Cached per session, and
   a refusal leaves the disc on its letters rather than an empty circle. */
let faceCache = { userId: null, url: '' };

export async function currentFace() {
    if (account?.avatar_url) return account.avatar_url;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        faceCache = { userId: null, url: '' };
        return '';
    }
    if (faceCache.userId === session.user.id) return faceCache.url;
    const identity = await accountIdentity().catch(() => null);
    faceCache = { userId: session.user.id, url: identity?.avatar_url || '' };
    return faceCache.url;
}

/* ---------- Opening and entering ---------- */

export async function joinAccount({ username, password, display_name, recovery_contact, honeypot }) {
    const response = await fetch(`${BACKEND_URL}/api/account/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username,
            password,
            display_name,
            recovery_contact,
            company_website: honeypot || ''
        })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'That account could not be opened.');
    return signInAccount(username, password);
}

export async function signInAccount(username, password) {
    const raw = String(username || '').toLowerCase().replace(/\s+/g, '');
    const { error } = await supabase.auth.signInWithPassword({
        email: `${raw}${ACCOUNT_EMAIL_DOMAIN}`,
        password
    });
    if (error) throw new Error('That username or password is not right');

    const found = await currentAccount();
    if (!found) {
        await supabase.auth.signOut();
        throw new Error('No KuikAR account is open under that username. Creating one takes a minute and nobody approves it.');
    }
    await rememberSession();
    await loadSaved(true);
    if (await mergeDeviceList()) await loadSaved(true);
    return found;
}

export async function signOutAccount() {
    // The visible Sign out ends the shared personal sign-in on every product.
    await forgetSharedSession();
    await supabase.auth.signOut();
    account = null;
    businesses = null;
    accountShop = null;
    setServerRows(null);
}

// The row's own owner may edit it — migration 023's update policy is what allows this,
// and nothing here can reach another person's account. The display name goes
// through the API so the change is mirrored onto the person's till profiles.
export async function updateAccount(patch) {
    if (!account) throw new Error('You are not signed in.');
    if ('display_name' in patch) {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error('Sign in first.');
        const response = await fetch(`${BACKEND_URL}/api/account/profile`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ display_name: patch.display_name })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.account) throw new Error(body.error || 'That could not be saved.');
        account.display_name = body.account.display_name;
        account.avatar_url = body.account.avatar_url || null;
        account.username = body.account.username || account.username;
    }
    if ('recovery_contact' in patch) {
        const row = { recovery_contact: String(patch.recovery_contact || '').trim().slice(0, 160) || null };
        const { error } = await supabase.from('kuikar_accounts').update(row).eq('id', account.id);
        if (error) throw new Error('That could not be saved.');
        Object.assign(account, row);
    }
    return account;
}

/* ---------- The list that travels ---------- */

async function loadSaved(force) {
    if (!account) {
        setServerRows(null);
        return;
    }
    if (!force && account.savedRows) return;
    const { data, error } = await supabase
        .from('market_saved')
        .select(SAVED_SELECT)
        .eq('account_id', account.id)
        .order('created_at', { ascending: false })
        .limit(200);
    if (error) {
        console.warn('[kuikar] saved list:', error.message);
        setServerRows(null);
        return;
    }
    account.savedRows = data || [];
    setServerRows(account.savedRows.map(row => ({ id: row.listing_id, title: row.title || '' })));
}

// Whatever this device already held goes up once, on the way in. A buyer who
// saved nine things as a guest should not find an empty list after signing up.
// True is returned when something moved, so the caller knows to read it back.
async function mergeDeviceList() {
    if (!account) return false;
    const mine = new Set((account.savedRows || []).map(row => row.listing_id));
    const rows = savedEntries()
        .filter(entry => UUID.test(entry.id) && !mine.has(entry.id))
        .slice(0, 60)
        .map(entry => ({
            account_id: account.id,
            listing_id: entry.id,
            title: String(entry.title || '').slice(0, 90)
        }));
    if (!rows.length) return false;
    const { error } = await supabase
        .from('market_saved')
        .upsert(rows, { onConflict: 'account_id,listing_id', ignoreDuplicates: true });
    if (error) {
        console.warn('[kuikar] shortlist merge:', error.message);
        return false;
    }
    return true;
}

bindSync({
    toggle(listingId, on, title) {
        if (!account) return;
        const call = on
            ? supabase.from('market_saved').insert({
                account_id: account.id,
                listing_id: listingId,
                title: String(title || '').slice(0, 90)
            })
            : supabase.from('market_saved').delete()
                .eq('account_id', account.id)
                .eq('listing_id', listingId);
        call.then(({ error }) => {
            if (error) markSyncFailed();
        }).catch(() => markSyncFailed());
    },
    clear() {
        if (!account) return;
        supabase.from('market_saved').delete().eq('account_id', account.id)
            .then(({ error }) => { if (error) markSyncFailed(); })
            .catch(() => markSyncFailed());
    }
});

export { loadSaved };
