// api.js
import { supabase } from './config/supabaseClient.js';
import { state } from './state.js';

// --- Items / Inventory API ---
export async function getItems() {
    const { data, error } = await supabase.from('items').select('*');
    if (error) { console.error('Error fetching items:', error); return []; }
    return data || [];
}

export async function addItem(name, price, category, imageUrl, barcode) {
    const { data, error } = await supabase
        .from('items')
        .insert([{ name, price: parseFloat(price), category, image_url: imageUrl, barcode: barcode || null, organization_id: state.organizationId }])
        .select();
    if (error) throw error;
    return data[0];
}

export async function deleteItem(id) {
    const { error } = await supabase.from('items').delete().eq('id', id);
    if (error) throw error;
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
    return data[0];
}

// --- Sales API ---
export async function saveSale(cart, total, attendantName) {
    const { data, error } = await supabase
        .from('sales')
        .insert([
            { 
                attendant_name: attendantName, 
                total_amount: total, 
                items: cart,
                organization_id: state.organizationId
            }
        ]);
    if (error) throw error;
    return data;
}
