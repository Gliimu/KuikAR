// upload.js
// Vendor pictures go into the bucket the business app already uses, under a
// folder named for the shop rather than the file, so nobody can steer an upload
// into another shop's path with a crafted filename.

import { supabase } from '/js/config/supabaseClient.js?v=103';

const BUCKET = 'item_images';

export async function uploadShopImage(vendorId, file) {
    const ext = String(file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext || 'jpg'}`;
    const path = `market/${vendorId}/${name}`;

    const { error } = await supabase.storage.from(BUCKET).upload(path, file);
    if (error) throw new Error('That picture could not be uploaded.');
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
