// orders.js
// Orders pass through the backend, not PostgREST: it prices the basket from the
// listing rows, reserves stock, and writes the POS sale when the shop completes
// the order. The browser only says which listing and how many.

import { supabase } from '/js/config/supabaseClient.js?v=101';
import { BACKEND_URL } from '/js/config/backend.js?v=101';

async function sessionToken() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    return session.access_token;
}

async function call(path, { method = 'GET', body } = {}) {
    const token = await sessionToken();
    const response = await fetch(`${BACKEND_URL}${path}`, {
        method,
        headers: {
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            Authorization: `Bearer ${token}`
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'That order did not go through. Try again.');
    return payload;
}

export function placeOrder(payload) {
    return call('/api/market/orders', { method: 'POST', body: payload });
}

export function myOrders() {
    return call('/api/market/orders');
}

export function cancelMyOrder(id) {
    return call(`/api/market/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
}

export function sendReceipt(id, url) {
    return call(`/api/market/orders/${encodeURIComponent(id)}/receipt`, { method: 'POST', body: { url } });
}

export function vendorOrders() {
    return call('/api/market/vendor/orders');
}

export function vendorOrderAction(id, action) {
    return call(`/api/market/vendor/orders/${encodeURIComponent(id)}`, { method: 'POST', body: { action } });
}

export async function uploadReceipt(file) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const ext = String(file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext || 'jpg'}`;
    const path = `market-receipts/${session.user.id}/${name}`;
    const { error } = await supabase.storage.from('item_images').upload(path, file);
    if (error) throw new Error('That receipt could not be uploaded.');
    return supabase.storage.from('item_images').getPublicUrl(path).data.publicUrl;
}
