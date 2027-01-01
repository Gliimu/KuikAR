// records.js
// The Records page at the till. A member picks a document, this device turns it into
// a fingerprint, and only the fingerprint is sent — the file is never uploaded, never
// opened here and never held. What the business keeps is a reference it can quote in a
// dispute: proof that this exact file existed on this date, attested by a named person,
// without KuikAR ever knowing what the file says.
//
// The behaviour lives in js/utils/proofs.js, which record.kuikar.com imports too; this
// file is the till's own markup, its sidebar and its paper.
import { state } from '../state.js?v=180';
import { getSidebar } from '../layouts/sidebar.js?v=180';
import { getTopbar } from '../layouts/topbar.js?v=180';
import { getFooter } from '../layouts/footer.js?v=180';
import { supabase } from '../config/supabaseClient.js?v=180';
import { BACKEND_URL } from '../config/backend.js?v=180';
import { brandingOf } from '../utils/theme.js?v=180';
import { isBackOffice } from '../utils/access.js?v=180';
import {
    VERTICALS, shapeOf, sizeOf, dayOf, shortDigest, ledgerMissing,
    readLedger, fingerprintOf, recordProof, endProof, kindsByVertical, proofLines
} from '../utils/proofs.js?v=180';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The slip is a witness statement on till paper. It carries no file name, because a
// file name is often where a patient's or a customer's name actually lives.
function printProof(proof, brand) {
    const area = document.getElementById('print-area');
    if (!area) return;
    area.className = `receipt-design-${brand.receiptDesign}`;
    area.innerHTML = `
        <div class="receipt-copy">
            <div class="receipt-header">
                <h2 style="margin: 0; font-size: 16px;">${esc(brand.receiptName)}</h2>
                <p style="margin: 4px 0 0;">RECORD PROOF</p>
            </div>
            <table class="receipt-items">
                ${proofLines(proof).map(([label, value]) => `<tr><td>${esc(label)}</td><td style="text-align:right;">${esc(value)}</td></tr>`).join('')}
            </table>
            <div class="receipt-total"><span>SHA-256</span></div>
            <p style="margin: 0; font-size: 11px; word-break: break-all; line-height: 1.5;">${esc(proof.digest)}</p>
            <div class="receipt-footer">
                <p style="margin: 8px 0 0;">The document itself is not held by KuikAR.</p>
                <p>record.kuikar.com/${esc(proof.code)}</p>
                <p>Re-read the document and compare its SHA-256 above to prove this slip.</p>
            </div>
        </div>
    `;
    window.print();
    area.innerHTML = '';
}

const proofRow = (proof) => `
    <tr class="rec-row ${proof.action === 'void' ? 'is-end' : ''}">
        <td>
            <button type="button" class="rec-code" data-copy="${esc(proof.code)}">${esc(proof.code)}</button>
            ${proof.action === 'void' ? '<span class="badge end">Ended</span>' : ''}
        </td>
        <td>${esc(proof.kind_label || '')}${proof.sealed ? ' <span class="badge">Sealed</span>' : ''} <span class="muted small">· ${esc(VERTICALS[proof.vertical] || proof.vertical || '')}</span></td>
        <td class="small">${esc(dayOf(proof.happened_at))}</td>
        <td class="small">${esc(proof.attester_name || '')}${proof.mine ? ' <span class="muted">(you)</span>' : ''}</td>
        <td class="small rec-digest" title="${esc(proof.digest || '')}">${esc(shortDigest(proof.digest))}…</td>
        <td class="small">${esc(sizeOf(proof.byte_length))}</td>
        <td class="rec-acts">
            <button type="button" class="btn ghost sm" data-print="${esc(proof.code)}">Print</button>
            ${proof.mine && proof.action === 'attest' && !proof.sealed ? `<button type="button" class="btn ghost sm danger" data-end="${esc(proof.code)}">End this proof</button>` : ''}
        </td>
    </tr>`;

const endingForm = (code) => `
    <div class="rec-end" data-end-form="${esc(code)}" hidden>
        <p class="small">Ending a proof does not delete it. The proof stays on the record and a second reference is added beside it, saying you withdrew it.
           Type your full name exactly as the business has it, in capital letters.</p>
        <div class="rec-end-row">
            <input type="text" class="rec-end-name" placeholder="Your full name, in capitals" autocomplete="off">
            <button type="button" class="btn sm primary rec-end-go">Confirm</button>
            <button type="button" class="btn sm ghost rec-end-cancel">Cancel</button>
        </div>
        <p class="rec-end-note small" role="status"></p>
    </div>`;

const groupKinds = (kinds) => kindsByVertical(kinds).map(([vertical, items]) => `
    <optgroup label="${esc(VERTICALS[vertical] || vertical)}">
        ${items.map(k => `<option value="${esc(k.code)}">${esc(k.label)}</option>`).join('')}
    </optgroup>`).join('');

const shell = (user, inner) => `
    <div class="app-layout">
        <aside class="sidebar">${getSidebar('records', user.role)}</aside>
        ${getTopbar('Records')}
        <main class="main-content">
            ${inner}
            ${getFooter()}
        </main>
    </div>`;

export async function renderRecords(container) {
    const user = state.user || {};
    const brand = brandingOf(state.organization);
    const { data: { session } } = await supabase.auth.getSession();
    const { rows, kinds, error } = await readLedger(session?.user?.id || '');

    if (error && ledgerMissing(error)) {
        container.innerHTML = shell(user, `
            <div class="card" style="margin-bottom: 20px;">
                <h3 style="margin-bottom: 6px;">Records is not open here yet</h3>
                <p class="muted small" style="margin-bottom: 0;">The proof ledger is not switched on for this business yet. Whoever set your KuikAR account up can turn it on, and the Support page reaches us directly.</p>
            </div>`);
        return;
    }

    // A sealed row has no ending to offer: the name on it says who stood at the counter, not who
    // chose the words, and the database refuses it too (065). A wrong sale is corrected on the sale.
    const ownProofs = rows.filter(p => p.mine && p.action === 'attest' && !p.sealed);

    container.innerHTML = shell(user, `
        <div class="card rec-intro" style="margin-bottom: 20px;">
            <div class="rec-intro-head">
                <h3 style="margin-bottom: 4px;">Prove a document existed, without handing it over</h3>
                <p class="muted small" style="margin-bottom: 0;">Pick a file and this device works out its fingerprint. Only the fingerprint is recorded — the document stays where you keep it, and nobody at KuikAR sees inside it. Papers KuikAR writes itself, such as a receipt off the till, arrive here marked <strong>Sealed</strong>: the same witness, made by the door as it happened rather than carried to it.</p>
            </div>
            <div class="rec-pick">
                <input type="file" id="rec-file" accept="*/*">
                <label class="btn primary" for="rec-file">Choose a document</label>
                <select id="rec-kind" aria-label="What kind of document">
                    <option value="">What kind is it?</option>
                    ${groupKinds(kinds)}
                </select>
                <input type="date" id="rec-when" aria-label="Date of the document" value="${esc(new Date().toISOString().slice(0, 10))}">
            </div>
            <div class="rec-draft" id="rec-draft" hidden></div>
            <p class="rec-note small" id="rec-status" role="status"></p>
        </div>

        <div class="card" style="margin-bottom: 20px;">
            <div class="rec-head">
                <div>
                    <h3 style="margin-bottom: 4px;">The proof ledger</h3>
                    <p class="muted small" style="margin-bottom: 0;">${rows.length ? `The last ${rows.length} proofs you can see. Nothing in here can be edited or erased.` : 'Nothing has been proved from this business yet.'}</p>
                </div>
                <span class="muted small">${isBackOffice(user.role) ? 'You see every proof in this business.' : 'You see the proofs you made.'}</span>
            </div>
            <div class="rec-table">
                <table class="data-table">
                    <thead>
                        <tr><th>Reference</th><th>Kind</th><th>Document date</th><th>Attested by</th><th>Fingerprint</th><th>Size</th><th></th></tr>
                    </thead>
                    <tbody>
                        ${rows.map(proofRow).join('') || '<tr><td colspan="7" class="muted small">No proofs yet.</td></tr>'}
                    </tbody>
                </table>
            </div>
            ${ownProofs.map(p => endingForm(p.code)).join('')}
            <p class="muted small" style="margin-top: 12px;">A fingerprint matches a file, not a person — so do not attest a document you would not be named against.</p>
        </div>
    `);

    wire(container, brand, rows);
}

function wire(container, brand, rows) {
    const fileInput = container.querySelector('#rec-file');
    const kindSelect = container.querySelector('#rec-kind');
    const whenInput = container.querySelector('#rec-when');
    const draft = container.querySelector('#rec-draft');
    const status = container.querySelector('#rec-status');
    if (!fileInput) return;

    // The only thing held between picking and recording is the fingerprint this device
    // made. The file's bytes are dropped as soon as the draft is discarded.
    let pending = null;

    const say = (text, tone = '') => {
        status.textContent = text || '';
        status.className = `rec-note small ${tone}`;
    };
    const clearDraft = () => {
        pending = null;
        draft.hidden = true;
        draft.innerHTML = '';
    };

    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        clearDraft();
        say('');
        if (!file) return;
        say('Reading the file on this device…');
        try {
            const digest = await fingerprintOf(file);
            pending = { digest, bytes: file.size, name: file.name, type: file.type };
            draft.hidden = false;
            draft.innerHTML = `
                <p class="small"><strong>${esc(file.name)}</strong> — ${esc(sizeOf(file.size))}. Read here only; nothing is uploaded.</p>
                <p class="rec-digest-line small" title="${esc(digest)}">Fingerprint ${esc(digest.slice(0, 16))}…${esc(digest.slice(-8))}</p>
                <div class="rec-draft-acts">
                    <button type="button" class="btn sm primary" id="rec-go">Record the proof</button>
                    <button type="button" class="btn sm ghost" id="rec-no">Discard</button>
                </div>`;
            say('Nothing has been sent yet. Recording keeps the fingerprint, the size, the date and your name.', 'soft');
        } catch (error) {
            fileInput.value = '';
            say(error.message || 'That file could not be read.', 'bad');
        }
    });

    draft.addEventListener('click', async (event) => {
        if (event.target.id === 'rec-no') {
            fileInput.value = '';
            clearDraft();
            return say('Discarded. Nothing was recorded.');
        }
        if (event.target.id !== 'rec-go' || !pending) return;

        const kind = kindSelect.value;
        const option = kind ? kindSelect.selectedOptions[0] : null;
        if (!kind) return say('Say what kind of document it is first.', 'bad');
        const happened = whenInput.value ? new Date(`${whenInput.value}T12:00:00`) : new Date();
        if (Number.isNaN(happened.getTime())) return say('Give the date the document is from.', 'bad');

        event.target.disabled = true;
        say('Recording…');
        try {
            const stored = await recordProof({
                kind,
                digest: pending.digest,
                bytes: pending.bytes,
                media: shapeOf(pending.type, pending.name),
                happened: happened.toISOString()
            }, BACKEND_URL);
            // Whatever the ledger stored is what gets shown and printed, so a slip can
            // never disagree with the row behind it.
            const row = { ...stored, action: 'attest', vertical: option.parentElement?.label || stored.vertical, mine: true };
            fileInput.value = '';
            kindSelect.value = '';
            clearDraft();
            say(`Proved. Keep the reference: ${row.code}`, 'good');
            const body = container.querySelector('.rec-table tbody');
            body?.insertAdjacentHTML('afterbegin', proofRow(row) + endingForm(row.code));
            rows.unshift(row);
        } catch (error) {
            event.target.disabled = false;
            say(error.message || 'The proof could not be recorded.', 'bad');
        }
    });

    container.addEventListener('click', async (event) => {
        const print = event.target.closest('[data-print]');
        if (print) {
            const found = rows.find(p => p.code === print.dataset.print);
            if (found) printProof(found, brand);
            return;
        }

        const copy = event.target.closest('[data-copy]');
        if (copy) {
            try {
                await navigator.clipboard.writeText(copy.dataset.copy);
                say(`Copied ${copy.dataset.copy}.`, 'good');
            } catch {
                say(`Write it down: ${copy.dataset.copy}`, 'soft');
            }
            return;
        }

        const end = event.target.closest('[data-end]');
        if (end) {
            const form = container.querySelector(`[data-end-form="${CSS.escape(end.dataset.end)}"]`);
            if (form) {
                form.hidden = !form.hidden;
                if (!form.hidden) form.querySelector('.rec-end-name')?.focus();
            }
            return;
        }

        const cancel = event.target.closest('.rec-end-cancel');
        if (cancel) {
            const form = cancel.closest('.rec-end');
            form.hidden = true;
            form.querySelector('.rec-end-note').textContent = '';
            return;
        }

        const go = event.target.closest('.rec-end-go');
        if (!go) return;
        const form = go.closest('.rec-end');
        const note = form.querySelector('.rec-end-note');
        const code = form.dataset.endForm;
        go.disabled = true;
        note.textContent = 'Recording the ending…';
        try {
            const result = await endProof(code, form.querySelector('.rec-end-name').value, BACKEND_URL);
            note.textContent = `Ended. The proof stays, and ${result.code} records that you withdrew it.`;
            form.hidden = true;
            container.querySelector(`[data-end="${CSS.escape(code)}"]`)?.remove();
        } catch (error) {
            note.textContent = error.message || 'The ending could not be recorded.';
        } finally {
            go.disabled = false;
        }
    });
}
