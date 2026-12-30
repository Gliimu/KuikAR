/* proof.js — the door a reference opens, at record.kuikar.com/RP-XXXXXXXX.

   Nothing here asks who you are. A business hands a reference to the person it needs to convince — a customer, a
   hospital, a bank — and that stranger reads the answer without a KuikAR account. So the page calls a public route
   that returns one row and nothing else, and that row carries exactly what the owner agreed may be said about a
   proof: the kind, the dates, the outline, the fingerprint, and the name and role of the person who attested it.
   Never the document, and never its file name, which is so often where the other party's name actually lives.

   The lines themselves come from /js/utils/proofs.js, the same list the ledger rows and the till's printed slip
   read, so a reference cannot mean one thing on a slip and another here. */

import { API, currentPerson, mountShell } from '/tool/tool.js?v=172';
import { VERTICALS, sizeOf, proofLines } from '/js/utils/proofs.js?v=172';

const $ = (id) => document.getElementById(id);
const CODE = /^[A-Z0-9-]{6,24}$/;

// The Worker rewrites /<CODE> onto this file, so the reference is read from the address rather than a query.
const code = decodeURIComponent(location.pathname).split('/').filter(Boolean).pop().toUpperCase();

function say(node, message, kind = '') {
    node.textContent = message || '';
    node.classList.toggle('is-ok', kind === 'ok');
    node.classList.toggle('is-error', kind === 'error');
}

function fact(label, value) {
    const wrap = document.createElement('div');
    wrap.className = 'rec-fact';
    const term = document.createElement('dt');
    term.textContent = label;
    const body = document.createElement('dd');
    body.textContent = value || '—';
    wrap.append(term, body);
    return wrap;
}

/* The shared order first — reference, kind, witness, role, business, the two dates, the size — then the three
   lines only a stranger reading a single proof needs: what shape the file was, and whether it was later ended. */
function paint(proof) {
    $('pf-title').textContent = `Proof ${proof.code}`;
    $('pf-code').textContent = proof.code;
    document.title = `${proof.code} — KuikAR Records`;
    const canonical = document.createElement('link');
    canonical.rel = 'canonical';
    canonical.href = `https://record.kuikar.com/${proof.code}`;
    document.head.append(canonical);

    const badge = $('pf-state-badge');
    badge.hidden = false;
    badge.textContent = proof.state === 'ended' ? 'Ended'
        : (proof.action === 'void' ? 'An ending' : 'Standing');
    badge.classList.toggle('is-end', proof.state === 'ended');

    const lines = $('pf-facts');
    for (const [label, value] of proofLines(proof)) {
        if (label === 'Reference') continue;          // it is the headline, not a row
        lines.append(fact(label, value));
    }
    lines.append(fact('The file was', `${proof.media || 'a plain file'} · ${sizeOf(proof.byte_length)}`));
    if (proof.vertical) lines.append(fact('Business kind', VERTICALS[proof.vertical] || proof.vertical));
    if (proof.action === 'void' && proof.ends_code) {
        lines.append(fact('This ending refers to', proof.ends_code));
    }
    if (proof.state === 'ended') {
        lines.append(fact('Withdrawn on', proof.ended_at || 'an unrecorded date'));
        if (proof.ending_code) {
            const row = fact('Ending reference', proof.ending_code);
            const door = document.createElement('a');
            door.className = 'link-more';
            door.href = `/${encodeURIComponent(proof.ending_code)}`;
            door.textContent = 'Read the ending';
            row.append(door);
            lines.append(row);
        }
    }

    $('pf-digest').textContent = proof.digest || '—';
    $('pf-slip').hidden = false;
    if (proof.state === 'ended') {
        say($('pf-state'), 'This proof was withdrawn by the business. The record of it standing is still true, and '
            + 'so is the ending above.', 'error');
    }

    /* A corrected sale is not a broken proof. The seal says what was rung at the counter, and it stays true; the
       correction is a second sealed fact that names itself. The reader is given the reference to walk to, never a
       reason — the words a manager typed are printed on the slip, not published to whoever types in a code. */
    const corr = proof.correction;
    if (corr) {
        const when = corr.at ? new Date(corr.at).toLocaleString() : 'a date the ledger holds';
        if (corr.about === 'receipt') {
            lines.append(fact('Corrected on', when));
            if (corr.code) lines.append(referenceRow('Correction reference', corr.code, 'Read the correction'));
            if (corr.re_rung_code) {
                lines.append(referenceRow('Rung again as', corr.re_rung_code, 'Read the new sale'));
            }
            if (proof.state !== 'ended') {
                say($('pf-state'), `This slip was taken back and corrected on ${when}. What is sealed here is the sale `
                    + 'as it was first rung up, which the business chose to keep rather than erase.');
            }
        } else {
            if (corr.original_code) {
                lines.append(referenceRow('Corrects this receipt', corr.original_code, 'Read the original sale'));
            }
            lines.append(fact('Corrected on', when));
            lines.append(fact('The business', corr.action === 'replace'
                ? 'took the sale back and rang it again'
                : 'took the sale back'));
            if (corr.re_rung_code) {
                lines.append(referenceRow('Rung again as', corr.re_rung_code, 'Read the new sale'));
            }
        }
    }
}

/* A reference the reader can follow, drawn like the ending row above it so one door looks like another. */
function referenceRow(label, reference, doorText) {
    const row = fact(label, reference);
    const door = document.createElement('a');
    door.className = 'link-more';
    door.href = `/${encodeURIComponent(reference)}`;
    door.textContent = doorText;
    row.append(door);
    return row;
}

function refuse(message) {
    $('pf-none').hidden = false;
    $('pf-none-line').textContent = message;
}

async function look() {
    if (!CODE.test(code)) {
        say($('pf-state'), '');
        return refuse('That address does not carry a KuikAR reference. It reads like record.kuikar.com/RP-1A2B3C4D, '
            + 'and the words are on the slip you were given.');
    }

    say($('pf-state'), 'Reading the ledger…');
    let response = null;
    let body = {};
    try {
        response = await fetch(`${API}/api/records/proof/${encodeURIComponent(code)}`, { cache: 'no-store' });
        body = await response.json().catch(() => ({}));
    } catch {
        return say($('pf-state'), 'The record could not be reached. Try again in a moment.', 'error');
    }

    /* Only the ledger is allowed to say a reference does not exist. An answer that is not the ledger's own — a
       proxy page, a maintenance notice — gets named as unreachable, because "no such proof" is a claim a bank or
       a hospital may act on. */
    if (!/application\/json/.test(response.headers.get('content-type') || '')) {
        return say($('pf-state'), 'The record could not be reached. Try again in a moment.', 'error');
    }

    say($('pf-state'), '');
    if (response.status === 404) return refuse(body.error || 'No KuikAR proof carries that reference.');
    if (!response.ok || !body.code) {
        return refuse(body.error || 'That proof could not be read just now. Try again in a few minutes.');
    }
    paint(body);
}

$('look-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const wanted = $('look-code').value.trim().toUpperCase().replace(/\s+/g, '');
    if (!CODE.test(wanted)) return say($('pf-state'), 'A reference looks like RP-1A2B3C4D.', 'error');
    window.location.assign(`/${encodeURIComponent(wanted)}`);
});

$('pf-print').addEventListener('click', () => window.print());

(async () => {
    const person = await currentPerson();
    mountShell({
        here: 'Records',
        product: 'Records',
        tool: 'record',
        glyph: '/assets/platform-record-glyph.svg?v=172',
        person,
        doors: [['/', 'Records home', 'file-text'], ['https://kuikar.com', 'About KuikAR', 'info']],
        note: 'You are reading one proof, not an account.',
        trust: [['shield-check', 'KuikAR holds no copy of the document'],
            ['clock', 'The day the ledger took it is kept apart from the date on the paper']],
        links: [['/', 'Keep your own proofs']]
    });
    await look();
})();
