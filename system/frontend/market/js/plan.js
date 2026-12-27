// plan.js
// The shop's plan reads and the two checkout calls. Every call carries the
// vendor's own Supabase token; the backend decides which shop that is, so a
// browser never names the shop it is paying for.

import { supabase } from '/js/config/supabaseClient.js?v=162';
import { BACKEND_URL } from '/js/config/backend.js?v=162';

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

export function startPlanCheckout(months, tier) {
    return call('/api/market/plan/initialize', { method: 'POST', body: { months, tier } });
}

export function confirmPlanPayment(reference) {
    return call('/api/market/plan/verify', { method: 'POST', body: { reference } });
}
