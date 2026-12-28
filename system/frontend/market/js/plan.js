// plan.js
// The shop's plan reads and the two checkout calls. Every call carries the
// vendor's own Supabase token; the backend decides which shop that is, so a
// browser never names the shop it is paying for.

import { supabase } from '/js/config/supabaseClient.js?v=167';
import { BACKEND_URL } from '/js/config/backend.js?v=167';

async function call(path, { method = 'GET', body } = {}) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const response = await fetch(`${BACKEND_URL}${path}`, {
        method,
        headers: {
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            Authorization: `Bearer ${session.access_token}`
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'That plan request did not go through. Try again.');
    return payload;
}

export function getPlan() {
    return call('/api/market/plan');
}

/* What a shop a stranger is reading is on right now: the word it bought, and only while its prepaid time
   lasts. The backend (`effectivePlan`) and the database (`market_vendor_plan`, 038/054/056) answer the same
   question the same way, because a page that showed a shop's Promax privileges after its month ended would be
   giving away a plan nobody is paying for. Read from the shop row a visitor already fetches — no second call. */
export function planNow(vendor) {
    const word = vendor?.plan;
    if (!word || word === 'free') return 'free';
    const until = vendor?.plan_expires_at ? Date.parse(vendor.plan_expires_at) : NaN;
    return Number.isFinite(until) && until > Date.now() ? word : 'free';
}

export function startPlanCheckout(months, tier) {
    return call('/api/market/plan/initialize', { method: 'POST', body: { months, tier } });
}

export function confirmPlanPayment(reference) {
    return call('/api/market/plan/verify', { method: 'POST', body: { reference } });
}
