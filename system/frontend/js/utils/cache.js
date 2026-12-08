// cache.js — tiny read-through cache with memory + sessionStorage layers.
// Keys are namespaced per tenant at the call site so a different login never
// reads another business's rows.

const memory = new Map();

export async function cached(key, ttlMs, loader) {
    const hit = memory.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.data;

    try {
        const raw = sessionStorage.getItem(key);
        if (raw) {
            const { at, data } = JSON.parse(raw);
            if (Date.now() - at < ttlMs) {
                memory.set(key, { at, data });
                return data;
            }
        }
    } catch {
        /* ignore malformed cache */
    }

    const data = await loader();
    const at = Date.now();
    memory.set(key, { at, data });
    try {
        sessionStorage.setItem(key, JSON.stringify({ at, data }));
    } catch {
        /* storage unavailable */
    }
    return data;
}

export function invalidate(prefix) {
    for (const key of [...memory.keys()]) {
        if (key.startsWith(prefix)) memory.delete(key);
    }
    try {
        Object.keys(sessionStorage)
            .filter(k => k.startsWith(prefix))
            .forEach(k => sessionStorage.removeItem(k));
    } catch {
        /* storage unavailable */
    }
}
