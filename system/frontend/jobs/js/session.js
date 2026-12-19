// session.js
// An employer signs in the way a business signs into the app: company name plus username plus
// password. The account lives in its own @jobs.kuikar.com namespace, so a company on the job
// board can never be mistaken for a member of a business, nor for a shop on the marketplace,
// and the three kinds of account cannot collide on a username. The address is a handle, not a
// mailbox: nothing is ever sent to it.

import { supabase } from '/js/config/supabaseClient.js?v=149';
import { resolveCompany } from './api.js?v=149';
import { forgetSharedSession, rememberSession } from '/js/utils/sessionBridge.js?v=149';

const EMPLOYER_EMAIL_DOMAIN = '@jobs.kuikar.com';

const EMPLOYER_FIELDS = 'id, user_id, business_id, company_slug, username, company_name, contact_name, phone, email, website, city, state, industry, about, logo_url, status, is_demo, review_note, created_at';

export async function currentEmployer() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;

    const { data: employer, error } = await supabase
        .from('job_employers')
        .select(EMPLOYER_FIELDS)
        .eq('user_id', session.user.id)
        .maybeSingle();
    if (error) throw error;
    if (!employer) return null;

    // Separate read so a session opens before migration 027; the status then
    // reads "unknown" and posting stays open under the old rules, because the
    // database is what enforces the gate.
    const { data: identity, error: identityError } = await supabase
        .from('job_employers')
        .select('identity_status')
        .eq('id', employer.id)
        .maybeSingle();
    employer.identity_status = identityError ? 'unknown' : (identity?.identity_status || 'none');
    return employer;
}

export async function signIn(company, username, password) {
    const rawName = String(username || '').toLowerCase().replace(/\s+/g, '');
    const resolved = await resolveCompany(company);
    const localPart = resolved.namespace ? `${resolved.namespace}.${rawName}` : rawName;
    // A company registered from account.kuikar.com signs in with its business
    // handle; a company that registered on this board keeps @jobs.kuikar.com.
    const domain = resolved.domain || EMPLOYER_EMAIL_DOMAIN;

    const { error } = await supabase.auth.signInWithPassword({
        email: `${localPart}${domain}`,
        password
    });
    // One sentence for both failures on purpose: a reply that distinguished a wrong company
    // from a wrong password would turn the sign-in form into a way to list the companies here.
    if (error) throw new Error('Company name, username or password is not right');

    const employer = await currentEmployer();
    if (!employer) {
        await supabase.auth.signOut();
        throw new Error('No company on the job board is linked to that login yet');
    }
    await rememberSession();
    return employer;
}

export async function signOut() {
    // Signing out on the board ends a shared personal sign-in on every product.
    await forgetSharedSession();
    await supabase.auth.signOut();
}
