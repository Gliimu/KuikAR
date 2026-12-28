// records.js
// The Records page at the till. A member picks a document, this device turns it into
// a fingerprint, and only the fingerprint is sent — the file is never uploaded, never
// opened here and never held. What the business keeps is a reference it can quote in a
// dispute: proof that this exact file existed on this date, attested by a named person,
// without KuikAR ever knowing what the file says.
import { state } from '../state.js?v=163';
import { getSidebar } from '../layouts/sidebar.js?v=163';
import { getTopbar } from '../layouts/topbar.js?v=163';
import { getFooter } from '../layouts/footer.js?v=163';
import { supabase } from '../config/supabaseClient.js?v=163';
import { BACKEND_URL } from '../config/backend.js?v=163';
import { brandingOf } from '../utils/theme.js?v=163';
import { isBackOffice } from '../utils/access.js?v=163';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const VERTICALS = {
    health: 'Health',
    commerce: 'Trade',
    property: 'Property',
    education: 'School',
    logistics: 'Delivery',
    people: 'People',
    general: 'Anything else'
};

const shapeOf = (type = '', name = '') => {
    const t = String(type).toLowerCase();
    const n = String(name).toLowerCase();
    if (t.startsWith('image/')) return 'image';
    if (t.startsWith('video/')) return 'video';
    if (t.startsWith('audio/')) return 'audio';
    if (/pdf|word|text/.test(t) || /\.(pdf|docx?|txt)$/.test(n)) return 'document';
    if (/sheet|csv|excel/.test(t) || /\.(csv|xlsx?)$/.test(n)) return 'sheet';
    if (/zip|tar|compressed/.test(t) || /\.(zip|tar|gz|7z)$/.test(n)) return 'archive';
    return 'file';
};

const size = (bytes) => {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1048576).toFixed(1)} MB`;
};

const day = (value) => {
    const at = new Date(value);
    return Number.isNaN(at.getTime()) ? '—' : at.toLocaleDateString();
};

// Which rows arrive is decided by the ledger's own reading rule in the database, not by
// anything on this page: a till member gets their own rows, an owner gets the business's.
async function readLedger(userId) {
    const [proofs, kinds] = await Promise.all([
        supabase
            .from('kuikar_record_proofs')
            .select('id, code, action, kind_label, vertical, digest, byte_length, media, happened_at, created_at, attester_name, attester_role, attested_by')
            .order('created_at', { ascending: false })
            .limit(60),
        supabase.from('kuikar_record_kinds').select('code, label, blurb, hint, vertical, sort').order('sort')
    ]);
    const rows = (proofs.data || []).map(row => ({ ...row, mine: !!userId && row.attested_by === userId }));
    return { rows, kinds: kinds.data || [], error: proofs.error || kinds.error };
}

async function fingerprintOf(file) {
    if (!window.isSecureContext || !window.crypto?.subtle) {
        throw new Error('This browser will only read a file without sending it on a secure address. Open the till at pos.kuikar.com and try again.');
    }
    const buffer = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buffer);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function callBackend(path, payload) {
    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch(`${BACKEND_URL}${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session?.access_token || ''}`
        },
        body: JSON.stringify(payload || {})
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Nothing was recorded. Try again in a moment.');
    return body;
}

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
                <tr><td>Reference</td><td style="text-align:right;">${esc(proof.code)}</td></tr>
                <tr><td>Kind</td><td style="text-align:right;">${esc(proof.kind_label)}</td></tr>
                <tr><td>Attested by</td><td style="text-align:right;">${esc(proof.attester_name)}</td></tr>
                <tr><td>As</td><td style="text-align:right;">${esc(proof.attester_role)}</td></tr>
                <tr><td>Document date</td><td style="text-align:right;">${esc(day(proof.happened_at))}</td></tr>
                <tr><td>Recorded</td><td style="text-align:right;">${esc(new Date(proof.created_at).toLocaleString())}</td></tr>
                <tr><td>Size</td><td style="text-align:right;">${esc(size(proof.byte_length))}</td></tr>
            </table>
            <div class="receipt-total"><span>SHA-256</span></div>
            <p style="margin: 0; font-size: 11px; word-break: break-all; line-height: 1.5;">${esc(proof.digest)}</p>
            <div class="receipt-footer">
                <p style="margin: 8px 0 0;">The document itself is not held by KuikAR.</p>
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
        <td>${esc(proof.kind_label || '')} <span class="muted small">· ${esc(VERTICALS[proof.vertical] || proof.vertical || '')}</span></td>
        <td class="small">${esc(day(proof.happened_at))}</td>
        <td class="small">${esc(proof.attester_name || '')}${proof.mine ? ' <span class="muted">(you)</span>' : ''}</td>
        <td class="small rec-digest" title="${esc(proof.digest || '')}">${esc(String(proof.digest || '').slice(0, 8))}…</td>
        <td class="small">${esc(size(proof.byte_length))}</td>
        <td class="rec-acts">
            <button type="button" class="btn ghost sm" data-print="${esc(proof.code)}">Print</button>
            ${proof.mine && proof.action === 'attest' ? `<button type="button" class="btn ghost sm danger" data-end="${esc(proof.code)}">End this proof</button>` : ''}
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

const groupKinds = (kinds) => {
    const byVertical = new Map();
    for (const kind of kinds) {
        const key = kind.vertical || 'general';
        if (!byVertical.has(key)) byVertical.set(key, []);
        byVertical.get(key).push(kind);
    }
    return [...byVertical].map(([vertical, items]) => `
        <optgroup label="${esc(VERTICALS[vertical] || vertical)}">
            ${items.map(k => `<option value="${esc(k.code)}">${esc(k.label)}</option>`).join('')}
        </optgroup>`).join('');
};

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

    if (error && /could not find|schema cache|does not exist/i.test(String(error.message || ''))) {
        container.innerHTML = shell(user, `
            <div class="card" style="margin-bottom: 20px;">
                <h3 style="margin-bottom: 6px;">Records is not open here yet</h3>
                <p class="muted small" style="margin-bottom: 0;">The proof ledger is not switched on for this business yet. Whoever set your KuikAR account up can turn it on, and the Support page reaches us directly.</p>
            </div>`);
        return;
    }

    const ownProofs = rows.filter(p => p.mine && p.action === 'attest');

    container.innerHTML = shell(user, `
        <div class="card rec-intro" style="margin-bottom: 20px;">
            <div class="rec-intro-head">
                <h3 style="margin-bottom: 4px;">Prove a document existed, without handing it over</h3>
                <p class="muted small" style="margin-bottom: 0;">Pick a file and this device works out its fingerprint. Only the fingerprint is recorded — the document stays where you keep it, and nobody at KuikAR sees inside it.</p>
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
                <p class="small"><strong>${esc(file.name)}</strong> — ${esc(size(file.size))}. Read here only; nothing is uploaded.</p>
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
            const result = await callBackend('/api/records/attest', {
                kind,
                digest: pending.digest,
                bytes: pending.bytes,
                media: shapeOf(pending.type, pending.name),
                happened: happened.toISOString()
            });
            // Whatever the ledger stored is what gets shown and printed, so a slip can
            // never disagree with the row behind it.
            const stored = result.proof || {};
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
            const result = await callBackend('/api/records/void', {
                code,
                full_name: form.querySelector('.rec-end-name').value
            });
            note.textContent = `Ended. The proof stays, and ${result.proof?.code} records that you withdrew it.`;
            form.hidden = true;
            container.querySelector(`[data-end="${CSS.escape(code)}"]`)?.remove();
        } catch (error) {
            note.textContent = error.message || 'The ending could not be recorded.';
        } finally {
            go.disabled = false;
        }
    });
}
