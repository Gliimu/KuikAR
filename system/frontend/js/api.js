// api.js
import { supabase } from './config/supabaseClient.js?v=168';
import { BACKEND_URL } from './config/backend.js?v=168';
import { state } from './state.js?v=168';
import { cached, invalidate } from './utils/cache.js?v=168';

const itemsKey = () => `kuikar:items:${state.organizationId || 'none'}`;
const ITEMS_TTL = 45 * 1000;

// --- Items / Inventory API ---
export async function getItems() {
    return cached(itemsKey(), ITEMS_TTL, async () => {
        const { data, error } = await supabase.from('items').select('*');
        if (error) { console.error('Error fetching items:', error); return []; }
        return data || [];
    });
}

export async function addItem(name, price, category, imageUrl, barcode, extra = {}) {
    const base = { name, price: parseFloat(price), category, image_url: imageUrl, barcode: barcode || null, organization_id: state.organizationId };
    let { data, error } = await supabase.from('items').insert([{ ...base, ...extra }]).select();
    // Before migration 029 the stock/online columns are unknown; the item is
    // still saved rather than the whole form failing over a cache detail.
    if (error && Object.keys(extra).length && /could not find|schema cache|column .* does not exist/i.test(error.message)) {
        ({ data, error } = await supabase.from('items').insert([base]).select());
    }
    if (error) throw error;
    invalidate('kuikar:items:');
    return data[0];
}

export async function deleteItem(id) {
    const { error } = await supabase.from('items').delete().eq('id', id);
    if (error) throw error;
    invalidate('kuikar:items:');
}

export async function updateItem(id, name, price, category, imageUrl, barcode, extra = {}) {
    const base = { name, price: parseFloat(price), category, image_url: imageUrl, barcode: barcode || null };
    let { data, error } = await supabase.from('items').update({ ...base, ...extra }).eq('id', id).select();
    if (error && Object.keys(extra).length && /could not find|schema cache|column .* does not exist/i.test(error.message)) {
        ({ data, error } = await supabase.from('items').update(base).eq('id', id).select());
    }
    if (error) throw error;
    invalidate('kuikar:items:');
    return data[0];
}

// Putting one inventory item on the global market, or taking it back off. The
// backend owns the listing and the shop check; this only carries the token.
export async function publishItem(itemId, on, description) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in again to change what is on the market.');
    const response = await fetch(`${BACKEND_URL}/api/pos/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ item_id: itemId, sell_online: !!on, description: description || '' })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'That could not be put on the market.');
    return body;
}

// --- The same business on the other boards ---
// The shop and the company hang off the business, not the terminal login, so
// the header asks the backend once rather than guessing from an email handle.
export async function getProductLinks() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    try {
        const response = await fetch(`${BACKEND_URL}/api/pos/links`, {
            headers: { Authorization: `Bearer ${session.access_token}` }
        });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
}

// --- Sales API ---
// Migration 037 moved the overdue bill into the database, so a till that outlived
// its grace days is refused by row-level security on the insert itself. PostgREST
// reports that as a privilege error naming no cause, which means nothing to whoever
// is standing at the counter with a customer waiting. The bill the router fetched at
// boot is what says why, so the sentence follows that verdict instead of guessing:
// a refusal with no overdue bill behind it stays the raw error it was.
function describeSaleError(error) {
    const refused = error?.code === '42501' || /row-level security/i.test(error?.message || '');
    const verdict = state.subscriptionData?.status;
    if (!refused || (verdict !== 'overdue' && verdict !== 'suspended')) return error;
    const held = new Error(verdict === 'overdue'
        ? 'this business is past its grace days, so the till stays closed until the bill is settled'
        : 'this business is suspended, so the till is closed');
    held.cause = error;
    return held;
}

export async function saveSale(cart, total, attendantName, paymentMethod, paymentNote) {
    const record = {
        attendant_name: attendantName,
        total_amount: total,
        items: cart,
        organization_id: state.organizationId,
        payment_method: paymentMethod || null,
        payment_note: paymentNote || null
    };
    // The row comes back because 062 stamps its proof reference onto it as it lands, and
    // the slip has to carry the code that belongs to this sale and no other.
    let { data, error } = await supabase.from('sales').insert([record]).select('id, proof_code');

    // Databases created before migration 010 lack the payment columns; the
    // sale itself must still go through.
    if (error && (error.code === '42703' || /payment_(method|note)/.test(error.message || ''))) {
        delete record.payment_method;
        delete record.payment_note;
        ({ data, error } = await supabase.from('sales').insert([record]).select('id, proof_code'));
    }
    if (error) throw describeSaleError(error);
    invalidate('kuikar:sales:');
    // Counted stock leaves the shelf with the sale, exactly as an online order
    // takes it. An old database without 029 simply logs nothing here; the sale
    // itself is already recorded and must not be lost.
    const counted = cart.filter(line => line.id && line.stock !== null && line.stock !== undefined);
    if (counted.length) {
        supabase.rpc('pos_take_stock', {
            p_lines: counted.map(line => ({ item_id: line.id, quantity: line.qty }))
        }).then(({ error: stockError }) => {
            if (stockError) console.warn('[kuikar] stock update:', stockError.message);
            else invalidate('kuikar:items:');
        }).catch(() => {});
    }
    return data;
}
