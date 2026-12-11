// api.js
// Every read the job board needs goes straight to Postgres through the anon key,
// exactly as the marketplace does it: migration 022's row-level policies decide what a
// stranger can see, so there is no public "vacancy" endpoint to keep in step. Anything a
// stranger could spam (an application, a report, a company registration) goes through the
// backend instead, where it can be rate limited and where the honeypot is checked.

import { supabase } from '/js/config/supabaseClient.js?v=104';
import { BACKEND_URL } from '/js/config/backend.js?v=104';

export const PAGE_SIZE = 20;

// The company is embedded with !inner, so a vacancy whose employer is no longer approved
// stops appearing rather than opening a page for a company that is not on the board.
// is_demo rides along with the company because it belongs to it: a vacancy KuikAR wrote
// has to wear the same word as the firm above it.
const POSTING_SELECT = `
    id, title, description, requirements, employment_type, work_mode, experience_years,
    salary_type, salary, salary_period, openings, city, state, closes_at,
    views, status, created_at, category_id,
    job_categories ( slug, name ),
    job_employers!inner ( company_slug, company_name, city, state, industry, logo_url, is_demo )
`;

function cleanTerm(term) {
    // Commas split PostgREST filters and % is its wildcard, so neither may survive from a
    // candidate's search box.
    return String(term || '').replace(/[,%()]/g, ' ').replace(/\s+/g, ' ').trim();
}

export async function getCategories() {
    const { data, error } = await supabase
        .from('job_categories')
        .select('id, slug, name')
        .eq('active', true)
        .order('sort_order');
    if (error) throw error;
    return data || [];
}

export async function browsePostings(params = {}) {
    const { term, categoryId, type, mode, state, minSalary, sort = 'newest', offset = 0 } = params;

    let query = supabase
        .from('job_postings')
        .select(POSTING_SELECT)
        .eq('status', 'live');

    const needle = cleanTerm(term);
    if (needle) query = query.or(`title.ilike.%${needle}%,description.ilike.%${needle}%`);
    if (categoryId) query = query.eq('category_id', categoryId);
    if (type) query = query.eq('employment_type', type);
    if (mode) query = query.eq('work_mode', mode);
    if (state) query = query.eq('state', state);
    // A floor only ever compares against a number that means the same thing twice a month. An
    // hourly or daily rate is not a monthly salary, so a floor hides those vacancies rather than
    // guessing at them — and the sheet says so in the same words.
    if (minSalary) query = query.in('salary_period', ['monthly', 'yearly']).gte('salary', Number(minSalary));

    if (sort === 'salary_high') query = query.order('salary', { ascending: false, nullsFirst: false });
    else if (sort === 'salary_low') query = query.order('salary', { ascending: true, nullsFirst: false });
    else if (sort === 'closing') query = query.order('closes_at', { ascending: true, nullsFirst: false });
    else query = query.order('created_at', { ascending: false });

    const { data, error } = await query.range(offset, offset + PAGE_SIZE);
    if (error) throw error;

    const items = data || [];
    return { items: items.slice(0, PAGE_SIZE), hasMore: items.length > PAGE_SIZE };
}

/* What the search panel offers as "popular". One cheap read of the newest vacancies,
   counted in the browser, for the same reason the marketplace counts its listings: a
   department's total on a board this young is a number nobody would recognise, while "the
   work companies are hiring for most" is both true and the more useful suggestion. */
export async function getPopularCategories(limit = 5) {
    const { data, error } = await supabase
        .from('job_postings')
        .select('category_id')
        .eq('status', 'live')
        .limit(500);
    if (error) throw error;

    const counts = new Map();
    for (const row of data || []) {
        if (!row.category_id) continue;
        counts.set(row.category_id, (counts.get(row.category_id) || 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([id]) => id);
}

/* One read for a list of ids a candidate kept. Status is not filtered: the saved list has
   to be able to say "this one closed" instead of dropping the row quietly. */
export async function getPostings(ids) {
    if (!ids.length) return [];
    const { data, error } = await supabase
        .from('job_postings')
        .select(POSTING_SELECT)
        .in('id', ids);
    if (error) throw error;
    return data || [];
}

export async function getPosting(id) {
    const { data, error } = await supabase
        .from('job_postings')
        .select(POSTING_SELECT)
        .eq('id', id)
        .maybeSingle();
    if (error) throw error;
    return data;
}

export async function getSimilar(posting) {
    if (!posting?.category_id) return [];
    const { data, error } = await supabase
        .from('job_postings')
        .select(POSTING_SELECT)
        .eq('status', 'live')
        .eq('category_id', posting.category_id)
        .neq('id', posting.id)
        .order('created_at', { ascending: false })
        .limit(4);
    if (error) throw error;
    return data || [];
}

export async function getCompany(slug) {
    const { data: employer, error } = await supabase
        .from('job_employers')
        .select('id, company_slug, company_name, contact_name, city, state, industry, about, website, logo_url, status, is_demo, created_at')
        .eq('company_slug', slug)
        .eq('status', 'approved')
        .maybeSingle();
    if (error) throw error;
    if (!employer) return null;

    const { data: identity, error: identityError } = await supabase
        .from('job_employers')
        .select('identity_status')
        .eq('id', employer.id)
        .maybeSingle();
    employer.identity_status = identityError ? 'unknown' : (identity?.identity_status || 'none');

    const { data: postings, error: postError } = await supabase
        .from('job_postings')
        .select(POSTING_SELECT)
        .eq('status', 'live')
        .eq('employer_id', employer.id)
        .order('created_at', { ascending: false })
        .limit(48);
    if (postError) throw postError;

    return { employer, postings: postings || [] };
}

// ---------- Writes that must pass through the backend ----------

async function post(path, body) {
    const res = await fetch(`${BACKEND_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    return data;
}

export function sendApplication(payload) {
    return post('/api/jobs/apply', payload);
}

/* Telling KuikAR a company or a vacancy is wrong. Through the backend for the same two
   reasons an application is: the address can be rate limited there, and the company the
   report belongs to is read from the row rather than typed in by the caller. */
export function sendReport(payload) {
    return post('/api/jobs/report', payload);
}

export function registerCompany(payload) {
    return post('/api/jobs/register', payload);
}

export function resolveCompany(company) {
    return post('/api/jobs/resolve-company', { company });
}

export function countView(id) {
    // A view is a courtesy to the employer, never worth an error message on the page.
    post('/api/jobs/view', { id }).catch(() => {});
}

// ---------- Employer dashboard (PostgREST under the 022 employer policies) ----------

export async function loadEmployerPostings(employerId) {
    const { data, error } = await supabase
        .from('job_postings')
        .select('id, title, employment_type, work_mode, salary_type, salary, salary_period, city, state, status, views, closes_at, created_at, category_id, experience_years, openings, requirements, description')
        .eq('employer_id', employerId)
        .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
}

export async function getOwnPosting(id, employerId) {
    const { data, error } = await supabase
        .from('job_postings')
        .select('id, title, description, requirements, employment_type, work_mode, experience_years, salary_type, salary, salary_period, openings, city, state, closes_at, status, category_id')
        .eq('id', id)
        .eq('employer_id', employerId)
        .maybeSingle();
    if (error) throw error;
    return data;
}

export async function savePosting(row) {
    const { data, error } = await supabase
        .from('job_postings')
        .upsert(row, { onConflict: 'id' })
        .select('id')
        .single();
    if (error) throw error;
    return data;
}

export async function setPostingStatus(id, employerId, status) {
    const { error } = await supabase
        .from('job_postings')
        .update({ status })
        .eq('id', id)
        .eq('employer_id', employerId);
    if (error) throw error;
}

export async function removePosting(id, employerId) {
    const { error } = await supabase
        .from('job_postings')
        .delete()
        .eq('id', id)
        .eq('employer_id', employerId);
    if (error) throw error;
}

export async function loadApplications(employerId) {
    const { data, error } = await supabase
        .from('job_applications')
        .select(`
            id, posting_id, applicant_name, applicant_contact, cv_link, note, status,
            employer_reply, created_at,
            job_postings ( id, title, status )
        `)
        .eq('employer_id', employerId)
        .order('created_at', { ascending: false })
        .limit(200);
    if (error) throw error;
    return data || [];
}

export async function markApplication(id, employerId, patch) {
    const { error } = await supabase
        .from('job_applications')
        .update(patch)
        .eq('id', id)
        .eq('employer_id', employerId);
    if (error) throw error;
}

export async function saveCompanyDetails(employerId, patch) {
    const { error } = await supabase
        .from('job_employers')
        .update(patch)
        .eq('id', employerId);
    if (error) throw error;
}
