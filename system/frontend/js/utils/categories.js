// categories.js
// Item categories are company-defined (Management page). Reads stay cached per
// business; the Management page invalidates the key after an edit.
import { state } from '../state.js?v=104';
import { supabase } from '../config/supabaseClient.js?v=104';
import { cached, invalidate } from './cache.js?v=104';

const FALLBACK = ['food', 'drinks', 'services'];
const TTL = 5 * 60 * 1000;

const categoriesKey = () => `kuikar:categories:${state.organizationId || 'none'}`;

export function invalidateCategories() {
    invalidate(categoriesKey());
}

export async function getItemCategories() {
    if (!state.organizationId) return FALLBACK;
    const rows = await cached(categoriesKey(), TTL, async () => {
        const { data, error } = await supabase
            .from('org_options')
            .select('name')
            .eq('kind', 'category')
            .order('name');
        if (error) {
            console.error('Error fetching categories:', error);
            return [];
        }
        return (data || []).map(r => r.name).filter(Boolean);
    }).catch(() => []);
    if (!rows.length) invalidateCategories();
    return rows.length ? rows : FALLBACK;
}

// Includes a category already stored on an item but since removed from the list.
export function withCurrent(categories, current) {
    if (!current) return categories;
    return categories.some(c => c.toLowerCase() === current.toLowerCase())
        ? categories
        : [...categories, current];
}
