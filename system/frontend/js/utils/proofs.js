// proofs.js
// What the two Records surfaces have in common: reading the ledger, turning a file into
// a fingerprint on this device, and asking the doors to record a proof or an ending.
// The till's own page and record.kuikar.com both import this file, so a rule about what a
// proof means cannot drift into two answers depending on which door a person opened.
//
// Nothing here renders a page. Markup belongs to each surface, because the till prints on
// till paper and the host prints a card — the facts they carry are the same facts.
import { supabase } from '../config/supabaseClient.js?v=181';

export const VERTICALS = {
    health: 'Health',
    commerce: 'Trade',
    property: 'Property',
    education: 'School',
    logistics: 'Delivery',
    people: 'People',
    general: 'Anything else'
};

// Which box a file belongs in, from its own declared type and its extension. The ledger
// stores this word so a list can draw the right mark without ever seeing the file.
export function shapeOf(type = '', name = '') {
    const t = String(type).toLowerCase();
    const n = String(name).toLowerCase();
    if (t.startsWith('image/')) return 'image';
    if (t.startsWith('video/')) return 'video';
    if (t.startsWith('audio/')) return 'audio';
    if (/pdf|word|text/.test(t) || /\.(pdf|docx?|txt)$/.test(n)) return 'document';
    if (/sheet|csv|excel/.test(t) || /\.(csv|xlsx?)$/.test(n)) return 'sheet';
    if (/zip|tar|compressed/.test(t) || /\.(zip|tar|gz|7z)$/.test(n)) return 'archive';
    return 'file';
}

export function sizeOf(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${Math.round(n / 1024)} KB`;
    if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`;
    return `${(n / 1073741824).toFixed(2)} GB`;
}

export function dayOf(value) {
    const at = new Date(value);
    return Number.isNaN(at.getTime()) ? '—' : at.toLocaleDateString();
}

export function momentOf(value) {
    const at = new Date(value);
    return Number.isNaN(at.getTime()) ? '—' : at.toLocaleString();
}

export function shortDigest(digest) {
    return String(digest || '').slice(0, 8);
}

// A missing table is the one error worth naming on its own: it means Records is not open
// here, which the reader can act on, rather than a page that looks broken.
export function ledgerMissing(error) {
    return /could not find|schema cache|does not exist/i.test(String(error?.message || ''));
}

/* Which rows arrive is decided by the ledger's own reading rule in the database, never by
   this page: a till member gets their own rows, the business owners get all of them.
   The kinds come back split. A word marked `automated` (062) describes a paper a KuikAR door
   wrote — a receipt, an order, a signing — and a person may not attach it to a file of their
   own making, so it is never offered in the picker. It is still read here, because the list
   has to be able to say which of its proofs the product sealed itself. */
export async function readLedger(userId) {
    const [proofs, kinds] = await Promise.all([
        supabase
            .from('kuikar_record_proofs')
            .select('id, code, action, ref_id, kind_code, kind_label, vertical, digest, byte_length, media, happened_at, created_at, attester_name, attester_role, org_name, attested_by')
            .order('created_at', { ascending: false })
            .limit(60),
        supabase.from('kuikar_record_kinds').select('code, label, blurb, hint, vertical, sort, automated').order('sort')
    ]);
    const listed = kinds.data || [];
    const machine = new Set(listed.filter(kind => kind.automated).map(kind => kind.code));
    const rows = (proofs.data || []).map(row => ({
        ...row,
        mine: !!userId && row.attested_by === userId,
        sealed: machine.has(row.kind_code)
    }));
    return { rows, kinds: listed.filter(kind => !kind.automated), error: proofs.error || kinds.error };
}

/* The fingerprint is made here, from bytes that never leave this machine. That is the whole
   argument for Records: the business keeps the document and KuikAR keeps a witness. */
export async function fingerprintOf(file) {
    if (!window.isSecureContext || !window.crypto?.subtle) {
        throw new Error('This browser will only read a file without sending it on a secure address. Open KuikAR at its own address and try again.');
    }
    const buffer = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function accessToken() {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token || '';
}

// base is BACKEND_URL on the till and '' on a KuikAR host, where the Worker already
// carries /api/* to the backend. A failure always carries the server's own words.
export async function send(path, payload, base) {
    const response = await fetch(`${base || ''}${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${await accessToken()}`
        },
        body: JSON.stringify(payload || {})
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Nothing was recorded. Try again in a moment.');
    return body;
}

export async function recordProof(input, base) {
    const result = await send('/api/records/attest', input, base);
    if (!result.proof) throw new Error('Nothing came back, so nothing was recorded. Try again in a moment.');
    return result.proof;
}

export async function endProof(code, fullName, base) {
    const result = await send('/api/records/void', { code, full_name: fullName }, base);
    if (!result.proof) throw new Error('The ending could not be recorded.');
    return result.proof;
}

// Groups the catalogue the way the picker shows it: one band per kind of business.
export function kindsByVertical(kinds) {
    const byVertical = new Map();
    for (const kind of kinds) {
        const key = kind.vertical || 'general';
        if (!byVertical.has(key)) byVertical.set(key, []);
        byVertical.get(key).push(kind);
    }
    return [...byVertical.entries()];
}

/* The lines a proof is made of, in the order a reader should meet them. Both the printed
   slip and the public page ask for these, so a fact cannot appear on one and not the other.
   No file name is ever among them — a name is often where the patient's lives. */
export function proofLines(proof) {
    return [
        ['Reference', proof.code],
        ['Kind', proof.kind_label || '—'],
        ['Attested by', proof.attester_name || '—'],
        ['As', proof.attester_role || '—'],
        ['Business', proof.org_name || '—'],
        ['Document date', dayOf(proof.happened_at)],
        ['Recorded', momentOf(proof.created_at)],
        ['Size', sizeOf(proof.byte_length)]
    ];
}
