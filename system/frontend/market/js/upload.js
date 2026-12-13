// upload.js
// Vendor pictures go into the bucket the business app already uses, under a
// folder named for the shop rather than the file, so nobody can steer an upload
// into another shop's path with a crafted filename.
//
// A listing video is different in scale: it goes straight to Cloudflare R2 on
// a PUT the backend signs for this shop alone, and only the public address
// comes back. Nothing about the video passes through the API.

import { supabase } from '/js/config/supabaseClient.js?v=109';
import { BACKEND_URL } from '/js/config/backend.js?v=109';

const BUCKET = 'item_images';

export async function uploadShopImage(vendorId, file) {
    const ext = String(file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext || 'jpg'}`;
    const path = `market/${vendorId}/${name}`;

    const { error } = await supabase.storage.from(BUCKET).upload(path, file);
    if (error) throw new Error('That picture could not be uploaded.');
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// The duration is measured before asking for a signature, because it is part
// of what the backend agrees to: a clip longer than the plan states is refused
// there as well as in the form.
export async function uploadListingVideo(file, seconds) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');

    const signResponse = await fetch(`${BACKEND_URL}/api/market/video/sign`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ type: file.type, size: file.size, seconds })
    });
    const signed = await signResponse.json().catch(() => ({}));
    if (!signResponse.ok) throw new Error(signed.error || 'The video upload could not start.');

    let put;
    try {
        put = await fetch(signed.upload_url, { method: 'PUT', body: file });
    } catch {
        throw new Error('The video could not reach storage. Check the connection and try again.');
    }
    if (!put.ok) throw new Error('The video upload did not finish. Try again.');

    return { url: signed.public_url, seconds };
}
