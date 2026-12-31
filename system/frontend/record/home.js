/* home.js — the proof ledger at record.kuikar.com.

   This host is Records without the till: a business attests a document from here, reads its own ledger and hands a
   reference to whoever it needs to convince. The rules of a proof — what is kept, what a fingerprint means, how an
   ending is written — live in /js/utils/proofs.js, which the POS page imports too, so the two doors cannot grow two
   answers. What lives here is only this surface: the sign-in that gets a till session onto the host, the picker that
   hands a business in, and the rows.

   Nothing on this page holds a file. The fingerprint is made in this tab from bytes the tab then forgets. */

import '/js/sso.js?v=175';
import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=175';
import { supabase } from '/js/config/supabaseClient.js?v=175';
import { rememberSession } from '/js/utils/sessionBridge.js?v=175';
import {
    VERTICALS, shapeOf, sizeOf, dayOf, shortDigest, ledgerMissing,
    readLedger, fingerprintOf, recordProof, endProof, kindsByVertical
} from '/js/utils/proofs.js?v=175';

const $ = (id) => document.getElementById(id);
const CODE = /^[A-Z0-9-]{6,24}$/;

/* A signed-in reader sees three faces at once — the figures, the field, the ledger — and a signed-out one sees
   exactly one of the gate, the till form or the business list. So the closed set is named once here and every
   transition goes through open(), which cannot leave two of them showing. */
const faces = ['rec-gate', 'rec-till', 'rec-choose', 'rec-figures', 'rec-attest', 'rec-ledger'];

function open(...visible) {
    for (const id of faces) $(id).hidden = !visible.includes(id);
}

function say(node, message, kind = '') {
    node.textContent = message || '';
    node.classList.toggle('is-ok', kind === 'ok');
    node.classList.toggle('is-error', kind === 'error');
}

let rows = [];
let kinds = [];
let me = '';

/* ---------- The rows ---------- */

function rowMeta(proof) {
    if (proof.action === 'void') {
        const back = rows.find(p => p.id && p.id === proof.ref_id);
        return [`Ends ${back ? back.code : proof.ref || 'a proof'}`, `on ${dayOf(proof.created_at)}`,
            proof.attester_name].filter(Boolean).join(' · ');
    }
    return [
        // A sealed row is the product's own paper, not a file somebody carried to this page, and
        // the list says so up front — it is the difference between "I kept a witness" and
        // "the till wrote this as it happened".
        proof.sealed ? `Sealed · ${proof.kind_label || 'by the door that wrote it'}` : proof.kind_label || 'Proof',
        VERTICALS[proof.vertical] || proof.vertical,
        `dated ${dayOf(proof.happened_at)}`,
        `${proof.attester_name || '—'}${proof.mine ? ' (you)' : ''}`,
        proof.attester_role,
        sizeOf(proof.byte_length),
        `${shortDigest(proof.digest)}…`
    ].filter(Boolean).join(' · ');
}

function proofNode(proof) {
    const node = document.createElement('div');
    node.className = `tool-row is-proof${proof.action === 'void' ? ' is-off' : ''}`;

    const name = document.createElement('p');
    name.className = 'tool-row-name';
    const link = document.createElement('a');
    link.href = `/${encodeURIComponent(proof.code)}`;
    link.textContent = proof.code;
    name.append(link);

    const meta = document.createElement('p');
    meta.className = 'tool-row-meta';
    meta.textContent = rowMeta(proof);

    const acts = document.createElement('div');
    acts.className = 'tool-row-actions';
    const openDoor = document.createElement('a');
    openDoor.className = 'btn btn-sm';
    openDoor.href = `/${encodeURIComponent(proof.code)}`;
    openDoor.textContent = 'Open';
    acts.append(openDoor);

    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'btn btn-sm btn-ghost';
    copy.dataset.copy = proof.code;
    copy.textContent = 'Copy';
    acts.append(copy);

    if (proof.mine && proof.action === 'attest') {
        const end = document.createElement('button');
        end.type = 'button';
        end.className = 'btn btn-sm btn-ghost';
        end.dataset.end = proof.code;
        end.textContent = 'End this proof';
        acts.append(end);
    }

    node.append(name, meta, acts);
    return node;
}

function endingNode(proof) {
    const form = document.createElement('div');
    form.className = 'tool-row-form rec-end';
    form.dataset.endForm = proof.code;
    form.hidden = true;
    // Only this form's own words are static; the reference it names is held in the dataset, never written out.
    form.innerHTML = '<input class="input rec-end-name" type="text" maxlength="80" autocomplete="off" '
        + 'placeholder="Your full name, in capitals, exactly as the business has it">'
        + '<button class="btn btn-sm btn-primary rec-end-go" type="button">Confirm</button>'
        + '<button class="btn btn-sm btn-ghost rec-end-cancel" type="button">Cancel</button>'
        + '<p class="tool-state rec-end-note" role="status"></p>';
    return form;
}

function paintLedger() {
    $('ledger-list').replaceChildren(...rows.map(proofNode));
    // A sealed row has no ending button. The receipt in someone's pocket cites that reference, and
    // an attendant who regrets a sale corrects the sale — they do not un-sign the witness of it.
    $('ledger-forms').replaceChildren(...rows.filter(p => p.mine && p.action === 'attest' && !p.sealed).map(endingNode));
    $('ledger-note').textContent = rows.length
        ? `The last ${rows.length} proofs this business can see. Nothing here can be edited or erased — an ending is `
            + 'a second reference beside the first, saying you withdrew it. A row marked Sealed was written by the till, '
            + 'the board or the signing page as the paper happened, so nobody chose its words and it cannot be ended here.'
        : 'Nothing has been proved here yet.';
    paintFigures();
}

function paintFigures() {
    const lived = rows.filter(p => p.action === 'attest');
    $('sum-count').textContent = String(lived.length);
    $('sum-count-note').textContent = lived.length
        ? `${rows.length - lived.length} of them ended. Each still stands on the record.`
        : 'A proof costs nothing and takes a minute.';

    const latest = lived[0];
    $('sum-latest').textContent = latest ? dayOf(latest.created_at) : '—';
    $('sum-latest-note').textContent = latest
        ? `${latest.kind_label || 'A document'} attested by ${latest.attester_name || '—'}.`
        : 'The first one you record appears here.';

    const mine = lived.filter(p => p.mine).length;
    $('sum-mine').textContent = String(mine);
    $('sum-mine-note').textContent = mine
        ? 'You are the named witness on these. A fingerprint matches a file, not a person.'
        : 'Nothing here carries your name yet.';
}

/* ---------- Reading the ledger ---------- */

async function openLedger(session) {
    me = session.user.id;
    const read = await readLedger(me);

    if (read.error) {
        open();
        say($('rec-state'), ledgerMissing(read.error)
            ? 'Records is not switched on for this business yet. Whoever set your KuikAR account up can turn it on, '
                + 'and kuikar.com/contact reaches us directly.'
            : read.error.message || 'The ledger could not be read.', 'error');
        return false;
    }

    rows = read.rows;
    kinds = read.kinds;
    paintKinds();
    $('rec-file').value = '';
    clearDraft();
    say($('rec-draft-state'), '');
    $('rec-when').value = new Date().toISOString().slice(0, 10);
    /* The handle is the honest answer to "which business am I standing in" — the ledger's own org_name only
       appears once a row exists. */
    $('rec-who-line').textContent = `Signed in as ${session.user.email}. Every row you write carries the name and `
        + 'role this business has for you.';
    paintLedger();
    open('rec-figures', 'rec-attest', 'rec-ledger');
    setPanelNote(`${rows.filter(p => p.action === 'attest').length} proofs on record`);
    return true;
}

function paintKinds() {
    $('rec-kind').replaceChildren(...[
        new Option('What kind is it?', ''),
        ...kindsByVertical(kinds).map(([vertical, items]) => {
            const group = document.createElement('optgroup');
            group.label = VERTICALS[vertical] || vertical;
            for (const kind of items) group.append(new Option(kind.label, kind.code));
            return group;
        })
    ]);
}

/* ---------- Signing a business in ---------- */

async function openTool(businessId, button) {
    button.disabled = true;
    button.textContent = 'Opening…';
    try {
        const response = await fetch(`${API}/api/account/open`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tool: 'record', business_id: businessId })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.url) throw new Error(body.error || 'That business could not be opened.');

        /* The token rides in the fragment and is spent while this host boots, so the address has to be loaded
           rather than merely changed — a bare hash change would leave home.js running against the old session. */
        const target = new URL(body.url, window.location.href);
        if (target.origin !== window.location.origin) return window.location.assign(body.url);
        history.replaceState(null, '', `${target.pathname}${target.search}${target.hash}`);
        window.location.reload();
    } catch (error) {
        button.disabled = false;
        button.textContent = 'Open Records';
        say($('rec-state'), error.message, 'error');
    }
}

async function loadBusinesses() {
    const response = await fetch(`${API}/api/records/businesses`, { credentials: 'include', cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(body.businesses)) {
        open('rec-gate');
        say($('rec-state'), body.error || 'Your businesses could not be read right now.', 'error');
        return;
    }
    if (!body.businesses.length) {
        open('rec-gate');
        say($('rec-state'), 'Your account has no business yet. Records proves a document for a business, so start '
            + 'one on your account page first.');
        return;
    }

    $('choose-list').replaceChildren(...body.businesses.map((business) => {
        const node = document.createElement('div');
        node.className = 'tool-row';

        const name = document.createElement('p');
        name.className = 'tool-row-name';
        name.textContent = business.name;

        const meta = document.createElement('p');
        meta.className = 'tool-row-meta';
        meta.textContent = business.has_till
            ? `Till ${business.code} · signs in as ${business.login}`
            : 'No till has been opened for this business, so it has nothing to attest with yet';

        const acts = document.createElement('div');
        acts.className = 'tool-row-actions';
        if (business.has_till) {
            const go = document.createElement('button');
            go.type = 'button';
            go.className = 'btn btn-sm btn-primary';
            go.textContent = 'Open Records';
            go.addEventListener('click', () => openTool(business.id, go));
            acts.append(go);
        }
        node.append(name, meta, acts);
        return node;
    }));
    open('rec-choose');
}

/* The till's own password, for the manager or attendant who has a till login and no account page to hand off from. */
async function signIn(event) {
    event.preventDefault();
    const button = $('till-go');
    const business = $('till-business').value.trim();
    const user = $('till-user').value.trim();
    const pass = $('till-pass').value;
    if (!business || !user || !pass) return say($('rec-state'), 'Fill in the business, your login and your password.');

    button.disabled = true;
    say($('rec-state'), 'Signing in…');
    try {
        const lookup = await fetch(`${API}/api/resolve-org`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ business })
        });
        const found = await lookup.json().catch(() => ({}));
        if (!lookup.ok) throw new Error(found.error || 'That business was not found.');

        /* The same two handles the till itself tries: a staff login lives at the till namespace, and a business
           started from the account page also answers as the owner's own handle. */
        const staff = `${found.staff_prefix ? `${found.staff_prefix}.${user}` : user}@pos.kuikar.com`;
        let attempt = await supabase.auth.signInWithPassword({ email: staff, password: pass });
        if (attempt.error && found.prefix) {
            const owner = `${found.prefix}.${user}${found.domain || '@kuikar.com'}`;
            attempt = await supabase.auth.signInWithPassword({ email: owner, password: pass });
        }
        if (attempt.error) throw new Error(attempt.error.message || 'Invalid login credentials.');

        // Share this sign-in before the page moves, exactly as the till does, so the next KuikAR product a manager
        // opens already knows them.
        await rememberSession();
        $('till-pass').value = '';
        say($('rec-state'), '');
        await openLedger(attempt.data.session);
    } catch (error) {
        say($('rec-state'), error.message || 'Sign in failed.', 'error');
    } finally {
        button.disabled = false;
    }
}

/* ---------- Recording a proof ---------- */

let pending = null;

function clearDraft() {
    pending = null;
    $('rec-draft').hidden = true;
    $('rec-draft').replaceChildren();
}

function wireAttest() {
    const picker = $('rec-file');
    const draft = $('rec-draft');
    const note = $('rec-draft-state');

    picker.addEventListener('change', async () => {
        const file = picker.files?.[0];
        clearDraft();
        say(note, '');
        if (!file) return;
        say(note, 'Reading the file on this device…');
        try {
            const digest = await fingerprintOf(file);
            pending = { digest, bytes: file.size, name: file.name, type: file.type };

            const line = document.createElement('p');
            line.className = 'rec-file-line';
            line.textContent = `${file.name} — ${sizeOf(file.size)}. Read here only; nothing is uploaded.`;

            const print = document.createElement('p');
            print.className = 'rec-digest';
            print.title = digest;
            print.textContent = `Fingerprint ${digest.slice(0, 16)}…${digest.slice(-8)}`;

            const acts = document.createElement('div');
            acts.className = 'rec-draft-acts';
            const go = document.createElement('button');
            go.type = 'button';
            go.className = 'btn btn-sm btn-primary';
            go.id = 'rec-go';
            go.textContent = 'Record the proof';
            const no = document.createElement('button');
            no.type = 'button';
            no.className = 'btn btn-sm btn-ghost';
            no.id = 'rec-no';
            no.textContent = 'Discard';
            acts.append(go, no);

            draft.replaceChildren(line, print, acts);
            draft.hidden = false;
            say(note, 'Nothing has been sent yet. Recording keeps the fingerprint, the size, the date and your name '
                + '— never the document.');
        } catch (error) {
            picker.value = '';
            say(note, error.message || 'That file could not be read.', 'error');
        }
    });

    draft.addEventListener('click', async (event) => {
        if (event.target.id === 'rec-no') {
            picker.value = '';
            clearDraft();
            return say(note, 'Discarded. Nothing was recorded.');
        }
        if (event.target.id !== 'rec-go' || !pending) return;

        const kind = $('rec-kind').value;
        const group = kind ? $('rec-kind').selectedOptions[0]?.parentElement?.label : '';
        const stated = $('rec-when').value ? new Date(`${$('rec-when').value}T12:00:00`) : new Date();
        if (!kind) return say(note, 'Say what kind of document it is first.', 'error');
        if (Number.isNaN(stated.getTime())) return say(note, 'Give the date the document is from.', 'error');

        event.target.disabled = true;
        say(note, 'Recording…');
        try {
            const stored = await recordProof({
                kind,
                digest: pending.digest,
                bytes: pending.bytes,
                media: shapeOf(pending.type, pending.name),
                happened: stated.toISOString()
            }, API);
            /* What the ledger wrote back is what gets shown, so a row can never disagree with the slip a person
               prints from it. The read-back carries no id, so this row links out by its reference instead. */
            const proof = { ...stored, action: 'attest', vertical: group, mine: true };
            picker.value = '';
            $('rec-kind').value = '';
            clearDraft();
            say(note, `Proved. Keep the reference: ${proof.code} — record.kuikar.com/${proof.code}`, 'ok');
            rows.unshift(proof);
            paintLedger();
        } catch (error) {
            event.target.disabled = false;
            say(note, error.message || 'The proof could not be recorded.', 'error');
        }
    });
}

/* ---------- Acting on a row ---------- */

function wireLedger() {
    $('rec-ledger').addEventListener('click', async (event) => {
        const copy = event.target.closest('[data-copy]');
        if (copy) {
            try {
                await navigator.clipboard.writeText(copy.dataset.copy);
                copy.textContent = 'Copied';
                setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
            } catch {
                say($('rec-state'), `Write it down: ${copy.dataset.copy}`, 'ok');
            }
            return;
        }

        const end = event.target.closest('[data-end]');
        if (end) {
            const form = $('ledger-forms').querySelector(`[data-end-form="${CSS.escape(end.dataset.end)}"]`);
            if (!form) return;
            form.hidden = !form.hidden;
            if (!form.hidden) form.querySelector('.rec-end-name')?.focus();
            return;
        }

        const cancel = event.target.closest('.rec-end-cancel');
        if (cancel) {
            const form = cancel.closest('.rec-end');
            form.hidden = true;
            say(form.querySelector('.rec-end-note'), '');
            return;
        }

        const go = event.target.closest('.rec-end-go');
        if (!go) return;
        const form = go.closest('.rec-end');
        const code = form.dataset.endForm;
        const note = form.querySelector('.rec-end-note');
        go.disabled = true;
        say(note, 'Recording the ending…');
        try {
            const result = await endProof(code, form.querySelector('.rec-end-name').value, API);
            rows.unshift({ ...result, mine: true });
            form.hidden = true;
            paintLedger();
            say($('rec-state'), `Ended. The proof stands, and ${result.code} records that you withdrew it.`, 'ok');
        } catch (error) {
            say(note, error.message || 'The ending could not be recorded.', 'error');
        } finally {
            go.disabled = false;
        }
    });
}

/* ---------- Start ---------- */

$('look-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const wanted = $('look-code').value.trim().toUpperCase().replace(/\s+/g, '');
    if (!CODE.test(wanted)) {
        return say($('rec-state'), 'A proof reference looks like RP-1A2B3C4D — the words on the slip, in capitals.',
            'error');
    }
    window.location.assign(`/${encodeURIComponent(wanted)}`);
});

$('rec-till-open').addEventListener('click', () => {
    open('rec-till');
    $('till-business').focus();
});

$('till-form').addEventListener('submit', signIn);

$('rec-switch').addEventListener('click', async () => {
    // Only this host's copy of the sign-in ends: the shared seal stays, so the account page and the other
    // products do not ask again, and another business can be picked straight away.
    await supabase.auth.signOut();
    window.location.reload();
});

(async () => {
    const [person, session] = await Promise.all([
        currentPerson(),
        supabase.auth.getSession().then(({ data }) => data.session)
    ]);
    mountShell({
        here: 'Records',
        product: 'Records',
        tool: 'record',
        glyph: '/assets/platform-record-glyph.svg?v=175',
        person,
        doors: session
            ? [['#rec-attest', 'Prove a document', 'upload'], ['#rec-ledger', 'The ledger', 'file-text']]
            : [['#rec-look', 'Check a reference', 'search']],
        note: session ? '' : (person ? 'Pick the business that is attesting.' : 'A proof is free, and so is signing in.'),
        trust: [['shield-check', 'The document never leaves this device — only its fingerprint is kept'],
            ['eye-off', 'No field in the ledger could hold what your file says']],
        links: [['https://pos.kuikar.com', 'Open the till'], ['https://account.kuikar.com', 'Your account']]
    });
    wireAttest();
    wireLedger();
    open();

    if (session) {
        await openLedger(session);
        return;
    }
    if (person) return loadBusinesses();
    open('rec-gate');
})();
