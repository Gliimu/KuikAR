// accountPrefs.js
// The person's own choices, kept on the account instead of the device: the
// lights, the language, the money a price is read in, and the part of the
// country they watch. One KuIKAR account carries them to the terminal, the
// market and the job board; a guest keeps the device copy, exactly as before.
//
// The terminal and the shops sign in as the business's own login, so the
// backend resolves that login to the person who owns it. A staff login maps to
// nobody and simply keeps the device copy.

import { supabase } from '../config/supabaseClient.js?v=102';
import { BACKEND_URL } from '../config/backend.js?v=102';

let timer = null;
let pending = null;

export async function pullAccountPrefs() {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return null;
        const response = await fetch(`${BACKEND_URL}/api/account/prefs`, {
            headers: { Authorization: `Bearer ${session.access_token}` }
        });
        if (!response.ok) return null;
        const body = await response.json().catch(() => ({}));
        return body.stored ? (body.preferences || {}) : null;
    } catch {
        return null;
    }
}

// Gathered for a moment so a sheet that sets an area and a money in one visit
// makes one request. Nothing is sent when the browser has no session.
export function pushAccountPrefs(patch) {
    pending = { ...(pending || {}), ...patch };
    clearTimeout(timer);
    timer = setTimeout(async () => {
        const body = pending;
        pending = null;
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) return;
            await fetch(`${BACKEND_URL}/api/account/prefs`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify(body)
            });
        } catch {
            /* the device still holds the choice */
        }
    }, 600);
}
