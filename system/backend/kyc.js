// kyc.js
// The identity check a shop or company must pass before its first listing.
// Dojah matches a selfie against the NIN / vNIN / BVN record, so the answer is a
// person's face against a government record rather than a name typed into a form.
//
// The keys are dashboard secrets: they live in the Render environment, never in
// this repository and never in a request from the browser. If they are absent,
// nothing breaks — the check is simply parked for a person to review, and the
// board behaves exactly as it did before Dojah was connected.

const BASE_URL = 'https://api.dojah.io';

// Each identifier type has its own endpoint and body key, exactly as Dojah
// documents them. BVN notably sits outside the /api prefix.
const ID_ENDPOINTS = {
    nin:  { path: '/api/v1/kyc/nin/verify',  key: 'nin' },
    vnin: { path: '/api/v1/kyc/vnin/verify', key: 'vnin' },
    bvn:  { path: '/v1/kyc/bvn/verify',      key: 'bvn' }
};

export function kycConfigured() {
    return Boolean(process.env.DOJAH_APP_ID && process.env.DOJAH_SECRET_KEY);
}

function flag(value) {
    if (value === true) return 'verified';
    if (value === false) return 'rejected';
    return null;
}

// Dojah's response shape is not contractually documented, and it has changed
// fields between products before. Only an explicit positive or negative signal
// is trusted; anything unrecognised comes back "unknown" and a person decides.
// A rejected applicant is never produced by a network fault or a mistyped key.
function interpret(body) {
    if (!body || typeof body !== 'object') return 'unknown';
    if (body.error === true) {
        const message = String(body.error_message || body.message || '');
        // "No record found" is a real answer about the number; a bad key or a
        // rate limit is not an answer about the person.
        if (/no record|not found|invalid (nin|vnin|bvn|number)|does not exist/i.test(message)) return 'rejected';
        return 'unknown';
    }

    const entity = body.entity || body.data || body;
    const selfie = entity.selfie_verification || entity.selfieVerification || entity.match || {};

    const directMatch = flag(selfie.match ?? selfie.matched ?? selfie.is_match ?? entity.match ?? entity.verified);
    if (directMatch) return directMatch;

    const confidence = Number(
        selfie.confidenceValue ?? selfie.confidence_value ?? selfie.confidence ??
        entity.confidenceValue ?? entity.confidence
    );
    if (Number.isFinite(confidence)) {
        // Dojah reports either 0–100 or 0–1 depending on the product.
        const percent = confidence <= 1 ? confidence * 100 : confidence;
        if (percent >= 90) return 'verified';
        if (percent < 50) return 'rejected';
    }
    return 'unknown';
}

// answers { outcome: 'verified' | 'rejected' | 'unknown', reason, raw }
export async function verifyNigeriaId({ idType, idNumber, selfieDataUrl }) {
    if (!kycConfigured()) return { outcome: 'unknown', reason: 'not_configured' };

    const endpoint = ID_ENDPOINTS[idType];
    if (!endpoint) return { outcome: 'unknown', reason: 'unsupported_id' };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
        const response = await fetch(`${BASE_URL}${endpoint.path}`, {
            method: 'POST',
            headers: {
                Authorization: process.env.DOJAH_SECRET_KEY,
                AppId: process.env.DOJAH_APP_ID,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                [endpoint.key]: idNumber,
                selfie_image: selfieDataUrl
            }),
            signal: controller.signal
        });

        const text = await response.text();
        let body = null;
        try { body = text ? JSON.parse(text) : null; } catch { body = null; }

        if (response.status === 401 || response.status === 403) {
            return { outcome: 'unknown', reason: 'provider_auth', status: response.status };
        }
        if (response.status === 429) {
            return { outcome: 'unknown', reason: 'provider_limit', status: 429 };
        }
        if (!response.ok && !body) {
            return { outcome: 'unknown', reason: 'provider_http', status: response.status };
        }

        const outcome = interpret(body);
        return { outcome, reason: outcome === 'unknown' ? 'unrecognised_response' : 'provider', raw: body };
    } catch (error) {
        return {
            outcome: 'unknown',
            reason: error.name === 'AbortError' ? 'provider_timeout' : 'provider_unreachable'
        };
    } finally {
        clearTimeout(timer);
    }
}
