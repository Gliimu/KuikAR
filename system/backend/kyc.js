// kyc.js
// The identity check a shop or company must pass before its first listing.
// A NIN is matched against the national record with the owner's selfie; a
// driver's licence or international passport is matched by comparing the
// selfie with the photo printed on the document itself. No bank number is
// ever asked for or sent.
//
// The keys are dashboard secrets: they live in the Render environment, never in
// this repository and never in a request from the browser. If they are absent,
// nothing breaks — the check is simply parked for a person to review, and the
// board behaves exactly as it did before Dojah was connected.

const BASE_URL = 'https://api.dojah.io';

// Two Dojah products. The NIN endpoint takes the number and a selfie; the
// photo-ID endpoint takes the document photograph and a selfie and matches the
// two faces (passport, NIN card, voter's card or driver's licence).
const ID_ENDPOINTS = {
    nin:      { path: '/api/v1/kyc/nin/verify',      mode: 'number',   key: 'nin' },
    dl:       { path: '/api/v1/kyc/photoid/verify',  mode: 'document' },
    passport: { path: '/api/v1/kyc/photoid/verify',  mode: 'document' }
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
function interpret(body, idType) {
    if (!body || typeof body !== 'object') return 'unknown';
    if (body.error === true) {
        const message = String(body.error_message || body.message || '');
        // "No record found" is a real answer about the number; a bad key or a
        // rate limit is not an answer about the person.
        if (/no record|not found|invalid (nin|licen[cs]e|passport|number)|does not exist/i.test(message)) return 'rejected';
        return 'unknown';
    }

    const entity = body.entity || body.data || body;
    const selfie = entity.selfie_verification || entity.selfieVerification || entity.selfie || entity.match || {};

    // The document endpoint also says what it thinks the card is; a passport
    // uploaded under the licence choice, or the reverse, is not a rejection of
    // the person, just something a person should look at.
    if (idType !== 'nin' && selfie.card_type) {
        const card = String(selfie.card_type);
        const wanted = idType === 'passport' ? /passport/i : /licen[cs]e|driver|dl/i;
        if (!wanted.test(card)) return 'unknown';
    }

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

function bareBase64(value) {
    return String(value || '').replace(/^data:[^;]+;base64,/, '');
}

// answers { outcome: 'verified' | 'rejected' | 'unknown', reason, raw }
export async function verifyNigeriaId({ idType, idNumber, selfieBase64, documentBase64 }) {
    if (!kycConfigured()) return { outcome: 'unknown', reason: 'not_configured' };

    const endpoint = ID_ENDPOINTS[idType];
    if (!endpoint) return { outcome: 'unknown', reason: 'unsupported_id' };

    const payload = { selfie_image: bareBase64(selfieBase64) };
    if (endpoint.mode === 'number') {
        payload[endpoint.key] = idNumber;
    } else {
        // Dojah reads the document photograph itself, so the number is kept in
        // our own record but is not part of this call.
        if (!documentBase64) return { outcome: 'unknown', reason: 'no_document' };
        payload.photoid_image = bareBase64(documentBase64);
    }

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
            body: JSON.stringify(payload),
            signal: controller.signal
        });

        const text = await response.text();
        let body = null;
        try { body = text ? JSON.parse(text) : null; } catch { body = null; }

        if (response.status === 401 || response.status === 403) {
            return { outcome: 'unknown', reason: 'provider_auth', status: response.status };
        }
        if (response.status === 402) {
            return { outcome: 'unknown', reason: 'provider_funds', status: 402 };
        }
        if (response.status === 429) {
            return { outcome: 'unknown', reason: 'provider_limit', status: 429 };
        }
        if (!response.ok && !body) {
            return { outcome: 'unknown', reason: 'provider_http', status: response.status };
        }

        const outcome = interpret(body, idType);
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
