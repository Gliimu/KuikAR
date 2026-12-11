// upload.js
// A company's logo goes into the bucket the business app and the marketplace already use,
// under a folder named for the company rather than the file, so nobody can steer an upload
// into another firm's path with a crafted filename. Migration 022's storage policy is what
// makes that folder real: it refuses a write anywhere but jobs/<their own company id>/.

import { supabase } from '/js/config/supabaseClient.js?v=102';

const BUCKET = 'item_images';

export async function uploadCompanyLogo(employerId, file) {
    const ext = String(file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext || 'png'}`;
    const path = `jobs/${employerId}/${name}`;

    const { error } = await supabase.storage.from(BUCKET).upload(path, file);
    if (error) throw new Error('That logo could not be uploaded.');
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
