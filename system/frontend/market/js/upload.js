// upload.js
// Vendor pictures go into the bucket the business app already uses, under a
// folder named for the shop rather than the file, so nobody can steer an upload
// into another shop's path with a crafted filename.
//
// A listing video is different in scale: it goes straight to Cloudflare R2 on
// a PUT the backend signs for this shop alone, and only the public address
// comes back. Nothing about the video passes through the API.

import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from '/js/config/supabaseClient.js?v=111';
import { BACKEND_URL } from '/js/config/backend.js?v=111';

const BUCKET = 'item_images';

// A phone camera makes 3–8 MB pictures; a listing photo does not need them,
// the bucket caps files at 3 MB, and a smaller JPEG also keeps a slow
// connection inside its patience. Anything above 1 MB is redrawn at most
// 1600 px on the long side. HEIC and anything else the canvas cannot read
// goes up untouched, and the original wins whenever shrinking makes it bigger.
async function shrinkPhoto(file) {
    if (!/^image\/(jpeg|png|webp|bmp)$/i.test(file.type)) return null;
    if (file.size <= 1024 * 1024) return null;
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
        return blob && blob.size < file.size ? blob : null;
    } catch {
        return null;
    }
}

// fetch cannot say how much of a body has gone up, so the two uploads below
// use XHR, whose upload events carry the count. onProgress gets 0–100.
function sendWithProgress(method, url, body, headers, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, url);
        Object.entries(headers || {}).forEach(([name, value]) => xhr.setRequestHeader(name, value));
        xhr.upload.onprogress = (event) => {
            if (!onProgress || !event.lengthComputable) return;
            onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        };
        xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status });
        xhr.onerror = () => reject(new Error('network'));
        xhr.onabort = () => reject(new Error('network'));
        xhr.send(body);
    });
}

export async function uploadShopImage(vendorId, file, onProgress) {
    const shrunk = await shrinkPhoto(file);
    const body = shrunk || file;
    const ext = shrunk
        ? 'jpg'
        : String(file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext || 'jpg'}`;
    const path = `market/${vendorId}/${name}`;

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    const sent = await sendWithProgress(
        'POST',
        `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${encoded}`,
        body,
        {
            apikey: SUPABASE_ANON_KEY,
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': body.type || 'application/octet-stream',
            'x-upsert': 'false'
        },
        onProgress
    ).catch(() => null);
    if (!sent || !sent.ok) throw new Error('That picture could not be uploaded.');
    return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// The duration is measured before asking for a signature, because it is part
// of what the backend agrees to: a clip longer than the plan states is refused
// there as well as in the form.
export async function uploadListingVideo(file, seconds, onProgress) {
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

    // Only the host is signed, so Content-Type is free to travel: R2 stores the
    // clip with the type it was sent as, and the bucket's CORS allows the header.
    let put;
    try {
        put = await sendWithProgress('PUT', signed.upload_url, file,
            { 'Content-Type': file.type || 'application/octet-stream' }, onProgress);
    } catch {
        throw new Error('The video could not reach storage. Check the connection and try again.');
    }
    if (!put.ok) throw new Error('The video upload did not finish. Try again.');

    return { url: signed.public_url, seconds };
}
