// profile.js
import { supabase } from '../config/supabaseClient.js?v=101';

// must_change_password only exists once migration 014 has been run. Sign-in
// cannot depend on that having happened, so the narrower select is the fallback
// and the member simply is not asked to change anything until it is.
const WIDE = 'full_name, role, category, organization_id, must_change_password, avatar_url';
const NARROW = 'full_name, role, category, organization_id, avatar_url';

export async function loadSignInProfile(userId) {
    const first = await supabase.from('profiles').select(WIDE).eq('id', userId).single();
    if (!first.error) return first.data;
    if (!/does not exist|Could not find the column/i.test(first.error.message || '')) throw first.error;

    const second = await supabase.from('profiles').select(NARROW).eq('id', userId).single();
    if (second.error) throw second.error;
    return second.data;
}
