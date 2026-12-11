// appicon.js
// Browsers take an installed app's icon from the web manifest, and a launcher crops
// that square down to a circle or squircle. A company logo is usually a wide banner,
// so it cannot be used as-is. This draws the logo centred inside a square with room
// to spare, which is also what Settings previews as the desktop icon.
import { supabase } from '../config/supabaseClient.js?v=103';

const SIZE = 512;
// Chrome crops the outer ring, so the artwork stays inside the middle 84%.
const SAFE = 0.84;

export async function squareIconBlob(file, background = '#ffffff') {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, SIZE, SIZE);
    const max = SIZE * SAFE;
    const scale = Math.min(max / bitmap.width, max / bitmap.height);
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, Math.round((SIZE - w) / 2), Math.round((SIZE - h) / 2), w, h);
    bitmap.close();
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error('the browser refused to export the image'));
        }, 'image/png');
    });
}

export async function uploadAppIcon(orgId, blob) {
    const path = `org/${orgId}/app_icon_${Date.now()}.png`;
    const { error } = await supabase.storage
        .from('item_images')
        .upload(path, blob, { contentType: 'image/png', upsert: true });
    if (error) throw error;
    return supabase.storage.from('item_images').getPublicUrl(path).data.publicUrl;
}
