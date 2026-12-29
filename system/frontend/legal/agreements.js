// agreements.js — the script behind kuikar.com/agreement and kuikar.com/consent.
//
// Two public documents, one file, because they read the same archive and neither page has a model
// of its own. The certificate opens a signing reference for a stranger; the consent page publishes a
// template anyone can print. Both take their words from the backend rather than from this file, so a
// document that changed years after a signature cannot be shown here in an old form.
//
// Everything drawn is escaped on the way in. An archived document is plain text written by us, but it
// is still text that reaches the page through a fetch, and a page of legal records is the last place a
// stray angle bracket should turn into markup.

const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const API = '/api';

// A signing moment is meaningless without the timezone it was read in, and the record is stored in
// UTC. Say which clock is being used rather than letting a reader guess theirs.
function when(iso) {
    if (!iso) return '';
    const stamp = new Date(iso);
    if (Number.isNaN(stamp.getTime())) return '';
    const text = new Intl.DateTimeFormat('en-NG', {
        day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
        timeZone: 'Africa/Lagos'
    }).format(stamp);
    return `${text} in Lagos (WAT)`;
}

const shortPrint = (hash) => String(hash || '').replace(/(.{8})/g, '$1 ').trim();

/* ---------------- the certificate ---------------- */

function askShape() {
    return `<div class="card-soft warn-card">
        <h2>No reference given</h2>
        <p>A KuikAR signing reference is printed on the certificate link that came with a signature, and on the
            document itself once it is signed. It looks like <code>KW-1A2B3C4D</code>.</p>
        <form class="cert-ask" autocomplete="off">
            <label class="fld">Reference
                <input class="inp" name="code" type="text" placeholder="KW-1A2B3C4D" maxlength="24" required>
            </label>
            <button class="clay-btn clay-btn-sm" type="submit">Check it</button>
        </form>
    </div>
    <p class="small privacy-note">This page shows which agreement was signed, by whom in what capacity, for which
        business, and when. It never shows an identification number, an email address, a telephone number or the
        device the signature was made from — those stay in the archive and are released to a regulator, not a
        webpage.</p>`;
}

function fact(label, value) {
    return value ? `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>` : '';
}

function certShape(body) {
    const withdrawn = body.state === 'withdrawn';
    const intact = body.text_unaffected !== false;
    const rows = [
        fact('Reference', `<code>${esc(body.reference)}</code>`),
        fact('Agreement', `${esc(body.document.title)} <span class="small">(${esc(body.document.code)})</span>`),
        fact('Version', `version ${esc(body.document.version)}`),
        fact('Signed by', `${esc(body.by)} <span class="small">(initials of the person named on the document)</span>`),
        fact('Their role', esc(body.signed_as)),
        fact('Binding', `${esc(body.organisation.name)}${body.organisation.rc ? ` <span class="small">RC ${esc(body.organisation.rc)}</span>` : ''}`),
        fact('Signed on', esc(when(body.signed_at))),
        withdrawn ? fact('Withdrawn on', esc(when(body.withdrawn_at))) : '',
        // A withdrawal is its own row, so its certificate points back at the signing it ends. The signing
        // it ends carries the withdrawal's date but not a second link, because it is already the reference
        // being read.
        body.action === 'withdraw' && body.certificate_reference && body.certificate_reference !== body.reference
            ? fact('Ends the signature', `<a href="/agreement?c=${encodeURIComponent(body.certificate_reference)}">${esc(body.certificate_reference)}</a>`)
            : ''
    ].filter(Boolean).join('');

    return `<div class="cert-state ${withdrawn ? 'is-off' : 'is-on'}">${withdrawn ? 'Signature withdrawn' : 'Signature in force'}</div>
    <div class="card-soft cert-panel">
        <dl class="cert-facts">${rows}</dl>
        <p class="cert-print-line">Archive fingerprint <span class="cert-print">${esc(shortPrint(body.document.fingerprint))}</span></p>
        ${body.record_reference ? `<p class="cert-print-line">Records proof
            <a class="cert-print" href="https://record.kuikar.com/${encodeURIComponent(body.record_reference)}"
               target="_blank" rel="noopener">${esc(body.record_reference)}</a></p>` : ''}
    </div>
    ${intact ? '' : `<div class="card-soft warn-card">
        <h2>The words underneath this reference have moved</h2>
        <p>The text now in the archive no longer hashes to the fingerprint recorded when this was signed. Treat the
            certificate as unreliable and write to <a href="/contact">kuikar.com/contact</a> quoting the
            reference.</p>
    </div>`}
    ${body.document.superseded
        ? `<p class="small">A newer version of this agreement is in use today. This certificate describes the version
            that stood when the signature was given, which is the version the person agreed to.</p>`
        : ''}
    <div class="cert-doors">
        <button class="clay-btn clay-btn-sm" type="button" data-cert-print>Print this certificate</button>
    </div>
    <p class="small privacy-note">A certificate is evidence that a named person signed a named document for a named
        business at a stated moment. It is not legal advice and it is not a contract of its own.</p>`;
}

function certFault(message, retry) {
    return `<div class="card-soft warn-card">
        <h2>This reference cannot be read right now</h2>
        <p>${esc(message)}</p>
        ${retry ? '<p><button class="clay-btn clay-btn-sm" type="button" data-cert-retry>Try again</button></p>' : ''}
    </div>`;
}

async function openCertificate(root) {
    const lead = document.getElementById('cert-lead');
    const title = document.getElementById('cert-title');
    const reference = (new URLSearchParams(location.search).get('c') || '').trim().toUpperCase();
    const wait = document.getElementById('cert-wait');

    if (!/^[A-Z0-9-]{6,24}$/.test(reference)) {
        if (wait) wait.remove();
        root.innerHTML = askShape();
        const form = root.querySelector('.cert-ask');
        if (form) form.addEventListener('submit', (event) => {
            event.preventDefault();
            const typed = String(new FormData(form).get('code') || '').trim().toUpperCase().replace(/^KW-?/, '');
            const clean = typed.replace(/[^A-Z0-9-]/g, '');
            if (!clean) return;
            location.search = `?c=KW-${clean}`;
        });
        return;
    }

    try {
        const response = await fetch(`${API}/agreement/verify/${encodeURIComponent(reference)}`, {
            headers: { accept: 'application/json' }
        });
        const body = await response.json().catch(() => ({}));
        if (wait) wait.remove();
        if (!response.ok) {
            root.innerHTML = certFault(body.error || 'The record did not answer.', response.status === 503);
            const again = root.querySelector('[data-cert-retry]');
            if (again) again.addEventListener('click', () => location.reload());
            return;
        }
        if (title) title.textContent = body.document.title;
        if (lead) lead.textContent = `Reference ${body.reference} · checked just now against the KuikAR archive.`;
        root.innerHTML = certShape(body);
        const printer = root.querySelector('[data-cert-print]');
        if (printer) printer.addEventListener('click', () => window.print());
    } catch {
        if (wait) wait.remove();
        root.innerHTML = certFault('The archive could not be reached from this connection.', true);
        const again = root.querySelector('[data-cert-retry]');
        if (again) again.addEventListener('click', () => location.reload());
    }
}

/* ---------------- the printable template ---------------- */

const isHeading = (line) => line.length <= 90 && /^[A-Z0-9][A-Z0-9 .,()&'/-]*$/.test(line) && /[A-Z]{4}/.test(line);

// Blanks and ticks are the only formatting the archive carries, so they are drawn as they print: a
// box a pen can fill, and a rule that keeps its length at the edge of a line.
function inline(text) {
    return esc(text)
        .replace(/\[ \]/g, '<span class="consent-box" aria-hidden="true"></span>')
        .replace(/_{3,}/g, (run) => `<span class="consent-rule">${run}</span>`);
}

function consentForm(paragraphs) {
    const out = [];
    let note = false;
    for (const paragraph of paragraphs) {
        for (const line of paragraph.split('\n').map((value) => value.trim()).filter(Boolean)) {
            if (/^A NOTE FOR\b/.test(line)) {
                out.push(`<h2 class="consent-h">${inline(line)}</h2>`);
                note = true;
            } else if (isHeading(line)) {
                out.push(`<h2 class="consent-h">${inline(line)}</h2>`);
            } else if (/^\[ \]/.test(line)) {
                out.push(`<p class="consent-opt">${inline(line)}</p>`);
            } else if (/^[-•]/.test(line)) {
                out.push(`<p class="consent-item">${inline(line.replace(/^[-•]\s*/, ''))}</p>`);
            } else {
                out.push(`<p class="${note ? 'consent-note' : 'consent-line'}">${inline(line)}</p>`);
                note = false;
            }
        }
    }
    return `<div class="consent-sheet">${out.join('')}</div>`;
}

async function openTemplate(root) {
    const wait = document.getElementById('consent-wait');
    const whenLine = document.getElementById('consent-when');
    try {
        const response = await fetch(`${API}/agreement/template/consent-1`, { headers: { accept: 'application/json' } });
        const body = await response.json().catch(() => ({}));
        if (wait) wait.remove();
        if (!response.ok || !Array.isArray(body.paragraphs)) {
            root.innerHTML = `<div class="card-soft warn-card"><h2>The form could not be loaded</h2>
                <p>${esc(body.error || 'The archive did not answer.')} The document is not invented on this page, so
                nothing is shown until it can be read — try again in a moment, or ask at
                <a href="/contact">kuikar.com/contact</a>.</p></div>`;
            return;
        }
        if (whenLine) {
            whenLine.textContent = `Version ${body.version} of this form, read from the archive. `
                + `Its fingerprint is ${shortPrint(body.fingerprint).slice(0, 17)}…`;
        }
        root.innerHTML = consentForm(body.paragraphs);
        const printer = document.querySelector('[data-consent-print]');
        if (printer) printer.addEventListener('click', () => window.print());
    } catch {
        if (wait) wait.remove();
        root.innerHTML = `<div class="card-soft warn-card"><h2>The form could not be loaded</h2>
            <p>The archive could not be reached from this connection. Try again in a moment.</p></div>`;
    }
}

const certificate = document.getElementById('cert-root');
if (certificate) openCertificate(certificate);

const template = document.getElementById('consent-root');
if (template) openTemplate(template);
