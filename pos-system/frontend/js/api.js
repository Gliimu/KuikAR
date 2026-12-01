// api.js
import { supabase } from './config/supabaseClient.js?v=11';
import { state } from './state.js?v=11';
import { cached, invalidate } from './utils/cache.js?v=11';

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

export async function addItem(name, price, category, imageUrl, barcode) {
    const { data, error } = await supabase
        .from('items')
        .insert([{ name, price: parseFloat(price), category, image_url: imageUrl, barcode: barcode || null, organization_id: state.organizationId }])
        .select();
    if (error) throw error;
    invalidate('kuikar:items:');
    return data[0];
}

export async function deleteItem(id) {
    const { error } = await supabase.from('items').delete().eq('id', id);
    if (error) throw error;
    invalidate('kuikar:items:');
}

export async function updateItem(id, name, price, category, imageUrl, barcode) {
    const { data, error } = await supabase
        .from('items')
        .update({ 
            name, 
            price: parseFloat(price), 
            category, 
            image_url: imageUrl,
            barcode: barcode || null
        })
        .eq('id', id)
        .select();
    if (error) throw error;
    invalidate('kuikar:items:');
    return data[0];
}

// --- Sales API ---
export async function saveSale(cart, total, attendantName, paymentMethod, paymentNote) {
    const record = {
        attendant_name: attendantName,
        total_amount: total,
        items: cart,
        organization_id: state.organizationId,
        payment_method: paymentMethod || null,
        payment_note: paymentNote || null
    };
    let { data, error } = await supabase.from('sales').insert([record]);

    // Databases created before migration 010 lack the payment columns; the
    // sale itself must still go through.
    if (error && (error.code === '42703' || /payment_(method|note)/.test(error.message || ''))) {
        delete record.payment_method;
        delete record.payment_note;
        ({ data, error } = await supabase.from('sales').insert([record]));
    }
    if (error) throw error;
    invalidate('kuikar:sales:');
    return data;
}
