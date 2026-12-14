// account.js
// The person's own KuikAR account on the job board. One login is enough to
// walk into any company they run: the account page and this board both use
// the same one-time handover, so the company's own password is never asked
// for again. A company's staff login keeps working exactly as before.

import { supabase } from '/js/config/supabaseClient.js?v=124';
import { BACKEND_URL } from '/js/config/backend.js?v=124';
import { rememberSession } from '/js/utils/sessionBridge.js?v=124';

const ACCOUNT_DOMAIN = '@kuikar.com';

export async function signInAccount(username, password) {
    const raw = String(username || '').toLowerCase().replace(/\s+/g, '');
    const { error } = await supabase.auth.signInWithPassword({
        email: `${raw}${ACCOUNT_DOMAIN}`,
        password
    });
    if (error) throw new Error('That username or password is not right');

    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch(`${BACKEND_URL}/api/account/overview`, {
        headers: { Authorization: `Bearer ${session?.access_token || ''}` }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
        await supabase.auth.signOut();
        throw new Error('That login is not a personal KuikAR account.');
    }
    await rememberSession();
    return body.businesses || [];
}

export async function openCompany(businessId) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const response = await fetch(`${BACKEND_URL}/api/account/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ tool: 'jobs', business_id: businessId })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'That company could not be opened.');
    window.location.assign(body.url);
}
