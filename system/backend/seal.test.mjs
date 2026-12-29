/* A standalone harness for the seal rules 067 added. The functions are sliced out
   of system/backend/server.js rather than copied, so a test that passes here is a
   statement about the code that ships. Nothing real is signed: the key below is a
   throwaway and the ids are invented. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import crypto from 'node:crypto';

const src = readFileSync(resolve(process.cwd(), 'server.js'), 'latin1');

function body(name) {
    const start = src.indexOf(name);
    assert.notEqual(start, -1, `${name} is not in server.js any more`);
    let depth = 0;
    let i = src.indexOf('{', start);
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (!depth) break; }
    }
    return src.slice(start, i + 1);
}

const isUuid = (v) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(String(v || ''));
const SSO_TTL = 30 * 24 * 60 * 60 * 1000;
process.env.SSO_SECRET = 'test-key-not-a-real-one';

// All of them compile in one scope, because they call each other the way the
// server calls them.
const names = ['ssoConfigured', 'ssoKey', 'ssoSign', 'ssoSeal', 'ssoOpen',
    'sealHonoured', 'bearerIssuedAt', 'mintAllowed'];
const compiled = new Function('crypto', 'Buffer', 'isUuid', 'SSO_TTL', 'process', `
${names.map((n) => body(`function ${n}(`)).join('\n\n')}
return { ${names.join(', ')} };
`)(crypto, Buffer, isUuid, SSO_TTL, process);
const { ssoSign, ssoSeal, ssoOpen, sealHonoured, bearerIssuedAt, mintAllowed } = compiled;

const ME = '11111111-2222-3333-4444-555555555555';
const DAY = 24 * 60 * 60 * 1000;

test('a seal round-trips and carries the moment it was struck', () => {
    const opened = ssoOpen(ssoSeal(ME));
    assert.equal(opened.u, ME);
    assert.ok(Math.abs(opened.t - Date.now()) < 5000, 'mint time is now');
});

test('with nobody having ended anything, every seal still works', () => {
    const opened = ssoOpen(ssoSeal(ME));
    assert.equal(sealHonoured(opened, null), true);
    assert.equal(mintAllowed({ seal_revoked_at: null }, Date.now() / 1000), true);
});

test('an ending refuses a seal struck before it and keeps one struck after', () => {
    const floor = new Date(Date.now() - DAY).toISOString();
    assert.equal(sealHonoured({ u: ME, t: Date.now() - 2 * DAY }, floor), false);
    assert.equal(sealHonoured({ u: ME, t: Date.now() - 1000 }, floor), true);
});

test('a seal minted before the mint time existed is refused once anyone ends a sign-in', () => {
    // The shape server.js wrote before 067: no `t`. It is not evidence of a
    // stale sign-in while no floor exists, and it cannot be proof of a fresh
    // one once it does, so it fails closed.
    assert.equal(sealHonoured({ u: ME, t: null }, null), true);
    assert.equal(sealHonoured({ u: ME, t: null }, new Date().toISOString()), false);
});

test('a seal nobody holds is never honoured', () => {
    assert.equal(sealHonoured(null, null), false);
});

test('a seal signed with another key, tampered with, or expired opens as nobody', () => {
    const good = ssoSeal(ME);
    process.env.SSO_SECRET = 'a-different-key';
    assert.equal(ssoOpen(good), null, 'another key cannot mint a valid seal');
    process.env.SSO_SECRET = 'test-key-not-a-real-one';
    const parts = good.split('.');
    assert.equal(ssoOpen(`v1.${parts[1]}.${ssoSign('something-else')}`), null, 'tampered signature');
    const past = Buffer.from(JSON.stringify({ u: ME, e: Date.now() - DAY, t: Date.now() - 2 * DAY })).toString('base64url');
    assert.equal(ssoOpen(`v1.${past}.${ssoSign(past)}`), null, 'past its own expiry');
    const bogus = Buffer.from(JSON.stringify({ u: 'not-a-uuid', e: Date.now() + DAY })).toString('base64url');
    assert.equal(ssoOpen(`v1.${bogus}.${ssoSign(bogus)}`), null, 'names nobody');
});

test('a session older than the ending cannot mint a fresh seal', () => {
    const floor = new Date(Date.now()).toISOString();
    const older = Math.floor(Date.now() / 1000) - 60;
    const newer = Math.floor(Date.now() / 1000) + 60;
    assert.equal(mintAllowed({ seal_revoked_at: floor }, older), false);
    assert.equal(mintAllowed({ seal_revoked_at: floor }, newer), true);
    // Supabase always stamps iat; a session we cannot date is treated as the
    // older one, so a signing-out tab cannot quietly extend itself.
    assert.equal(mintAllowed({ seal_revoked_at: floor }, null), false);
});

test('the mint gate reads the bearer token it is given, and nothing else', () => {
    const claims = Buffer.from(JSON.stringify({ iat: 1700000000 })).toString('base64url');
    assert.equal(bearerIssuedAt({ headers: { authorization: `Bearer header.${claims}.sig` } }), 1700000000);
    assert.equal(bearerIssuedAt({ headers: {} }), null);
    assert.equal(bearerIssuedAt({ headers: { authorization: 'not a bearer token' } }), null);
    assert.equal(bearerIssuedAt({ headers: { authorization: 'Bearer a.b.c' } }), null);
});
