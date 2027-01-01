// corrections.js
// The door a business walks through when a sale was wrong.
//
// Nothing here decides anything. Every rule — who may correct, what happens to the day's takings,
// whether stock goes back on the shelf, what gets sealed — lives in migration 066's
// `kuikar_sale_correct`, which checks them again whatever a browser sends. This file only asks a
// person for the two things the database cannot know on its own: what they want to do, and why.
import { state } from '../state.js?v=182';
import { supabase } from '../config/supabaseClient.js?v=182';
import { correctSale } from '../api.js?v=182';
import { showConfirm } from './modal.js?v=182';
import { printCorrectionSlip } from './print.js?v=182';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const naira = (value) => `₦${(Number(value) || 0).toLocaleString()}`;
const when = (value) => new Date(value).toLocaleString();

// Analytics is already a back-office page, but the button is not drawn for a role the database
// would refuse — an attendant should see a figure they can ask about, not a door that says no.
export const mayCorrect = (role = state.user?.role) => ['manager', 'admin'].includes(role);

// A corrections row is about one sale, so the ledger is indexed by it: one correction per sale is
// 066's rule, and the table has room for exactly one mark.
export function indexCorrections(rows) {
    const bySale = {};
    (rows || []).forEach((row) => { bySale[row.sale_id] = row; });
    return bySale;
}

// A row the till no longer has, because it was taken back: the ledger shows it in its own words.
export async function readCorrections() {
    const { data, error } = await supabase.from('kuikar_sale_corrections')
        .select('id, sale_id, action, reason, naira, sale_total, sale_at, sale_source, receipt_code, replacement_id, replacement_code, proof_code, corrector_name, corrector_role, created_at, receipt')
        .order('created_at', { ascending: false });
    if (error) { console.warn('[kuikar] corrections:', error.message); return []; }
    return data || [];
}

/* A customer comes back a week later and the paper they were given says the sale was corrected. The
   manager needs the second slip, not a re-do of the first, so a row already in the ledger opens into
   its own reader — the whole sentence the correction holds, and the reprint door.

   `again` is the live sale the re-ring became, passed in by the page that already has the ledger.
   The corrections row keeps only its reference, so without it the slip states the re-rung figure it
   was able to read rather than inventing the lines. */
export function openCorrectionRow(row, again) {
    return new Promise((resolve) => {
        const receipt = row.receipt || {};
        const lines = Array.isArray(receipt.items) ? receipt.items : [];

        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;justify-content:center;align-items:center;padding:16px;';
        document.body.appendChild(overlay);

        const close = () => { overlay.remove(); resolve(); };
        const nairaValue = naira(row.naira);
        overlay.innerHTML = `
            <div style="background:var(--glass-strong);backdrop-filter:blur(24px);border:1px solid var(--glass-border);border-radius:16px;box-shadow:var(--shadow-lg);padding:26px;width:480px;max-width:100%;max-height:90vh;overflow-y:auto;">
                <h3 style="margin:0 0 4px;color:var(--text);font-size:18px;">${row.action === 'replace' ? 'Taken back and rung again' : 'Sale taken back'}</h3>
                <p style="margin:0 0 14px;color:var(--text-muted);font-size:13px;">Corrected ${when(row.created_at)} by ${esc(row.corrector_name || 'a manager')}${row.corrector_role ? ` (${esc(String(row.corrector_role).replace(/_/g, ' '))})` : ''}.</p>
                <p style="margin:0 0 10px;color:var(--text);">
                    <strong>${naira(row.sale_total)}</strong> rung up ${when(row.sale_at)}${row.receipt_code ? ` as <strong>${esc(row.receipt_code)}</strong>` : ''}
                    — ${nairaValue} came off that day’s takings.
                </p>
                ${lines.length ? `<p style="margin:0 0 10px;color:var(--text-muted);font-size:12px;">${lines.map((l) => `${Number(l.qty ?? l.quantity) || 0}x ${esc(l.name || l.title || 'Item')}`).join(' · ')}</p>` : ''}
                ${row.replacement_id ? `<p style="margin:0 0 10px;color:var(--text);font-size:13px;">Rung again${again ? ` as ${naira(again.total_amount)}` : ''}, sealed as <strong>${esc(row.replacement_code || 'no reference')}</strong>.</p>` : ''}
                <p style="margin:0 0 14px;padding:12px;border-radius:10px;background:var(--card-bg);border:1px solid var(--border);color:var(--text);font-size:13px;">
                    <strong>Why:</strong> ${esc(row.reason || '—')}
                </p>
                <p style="margin:0 0 18px;color:var(--text-muted);font-size:12px;">
                    ${row.proof_code ? `This correction is sealed as <strong>${esc(row.proof_code)}</strong> — record.kuikar.com/${esc(row.proof_code)}`
                        : 'No reference was written for this correction.'}
                    ${row.receipt_code ? ` The original slip ${esc(row.receipt_code)} stands as what was rung at the time.` : ''}
                </p>
                <div style="display:flex;gap:10px;">
                    ${row.receipt && window.print ? `<button type="button" id="cx-again" class="dialog-btn dialog-btn--ghost" style="flex:1;padding:12px;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text);font-weight:700;">Print the slip</button>` : ''}
                    <button type="button" id="cx-done" class="dialog-btn" style="flex:1;padding:12px;border:none;border-radius:10px;background:var(--button-bg);color:#fff;font-weight:700;">Close</button>
                </div>
            </div>`;

        const reprint = overlay.querySelector('#cx-again');
        if (reprint) {
            reprint.addEventListener('click', () => printCorrectionSlip(receipt, { ...row, code: row.proof_code, replacement: again || null }));
        }
        overlay.querySelector('#cx-done').addEventListener('click', close);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    });
}

const lineTotal = (line) => Math.round((Number(line.price) || 0) * (Number(line.qty) || 0) * 100) / 100;
const sumLines = (lines) => Math.round(lines.reduce((n, l) => n + lineTotal(l), 0) * 100) / 100;

// The cart's own shape is what 066 receives: name, qty, price, and the item id when the line was
// picked from inventory. A line typed at the till without an id is corrected the same way.
const linesOf = (items) => (Array.isArray(items) ? items : []).map((item) => ({
    id: item.id || null,
    name: item.name || item.title || 'Item',
    qty: Number(item.qty ?? item.quantity) || 1,
    price: Number(item.price) || 0
}));

export function openCorrection(sale) {
    return new Promise((resolve) => {
        const canPrint = Boolean(window.print);
        const draft = { action: 'void', lines: linesOf(sale.items) };

        const overlay = document.createElement('div');
        overlay.id = 'correction-overlay';
        overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;justify-content:center;align-items:center;padding:16px;';
        document.body.appendChild(overlay);

        const close = (value) => { overlay.remove(); resolve(value); };

        function paint() {
            const replace = draft.action === 'replace';
            const reason = (overlay.querySelector('#cx-reason') || {}).value || '';
            const total = sumLines(draft.lines);
            overlay.innerHTML = `
                <form style="background:var(--glass-strong);backdrop-filter:blur(24px);border:1px solid var(--glass-border);border-radius:16px;box-shadow:var(--shadow-lg);padding:24px;width:560px;max-width:100%;max-height:90vh;overflow-y:auto;">
                    <h3 style="margin:0 0 4px;color:var(--text);font-size:18px;">Correct a sale</h3>
                    <p style="margin:0 0 16px;color:var(--text-muted);font-size:13px;">
                        ${naira(sale.total_amount)} · ${(sale.items || []).length} line${(sale.items || []).length === 1 ? '' : 's'} · ${when(sale.created_at)}
                        ${sale.proof_code ? ` · ${esc(sale.proof_code)}` : ''}
                    </p>

                    <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;">
                        ${[['void', 'Take it back', 'The money comes off that day’s takings and counted stock goes back on the shelf.'],
                           ['replace', 'Take it back and ring it again', 'A new sale is written in its place, with its own receipt and its own reference.']]
                          .map(([key, title, blurb]) => `
                            <label style="display:flex;gap:10px;align-items:flex-start;padding:12px;border:1px solid var(--border);border-radius:12px;cursor:pointer;background:${draft.action === key ? 'rgba(14,93,82,.08)' : 'transparent'};">
                                <input type="radio" name="cx-action" value="${key}" ${draft.action === key ? 'checked' : ''} style="margin-top:3px;">
                                <span><strong style="color:var(--text);">${title}</strong>
                                <span style="display:block;color:var(--text-muted);font-size:12px;">${blurb}</span></span>
                            </label>`).join('')}
                    </div>

                    <label style="display:block;color:var(--text);font-size:13px;font-weight:700;margin-bottom:6px;">Why was it wrong?
                        <span style="font-weight:400;color:var(--text-muted);"> ${reason.length}/300</span>
                    </label>
                    <textarea id="cx-reason" maxlength="300" rows="3" placeholder="e.g. ₦12,000 keyed instead of ₦1,200"
                        style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--border);border-radius:10px;background:var(--card-bg);color:var(--text);font:inherit;resize:vertical;">${esc(reason)}</textarea>
                    <p style="margin:6px 0 16px;color:var(--text-muted);font-size:12px;">
                        Written on the record and sealed with it, so the reason cannot be edited later. The sale you take back keeps its own reference either way.
                    </p>

                    ${replace ? `
                        <div style="border-top:1px solid var(--border);padding-top:14px;margin-bottom:14px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                                <strong style="color:var(--text);font-size:13px;">The new sale</strong>
                                <button type="button" class="cx-add btn ghost" style="padding:6px 10px;font-size:12px;">Add a line</button>
                            </div>
                            <div id="cx-lines">
                                ${draft.lines.map((line, i) => `
                                    <div style="display:grid;grid-template-columns:1fr 62px 92px 34px;gap:6px;margin-bottom:6px;align-items:center;">
                                        <input class="cx-name" data-i="${i}" value="${esc(line.name)}" placeholder="Item"
                                            style="padding:9px;border:1px solid var(--border);border-radius:8px;background:var(--card-bg);color:var(--text);min-width:0;">
                                        <input class="cx-qty" data-i="${i}" type="number" min="1" step="1" value="${esc(line.qty)}" aria-label="Quantity"
                                            style="padding:9px;border:1px solid var(--border);border-radius:8px;background:var(--card-bg);color:var(--text);min-width:0;">
                                        <input class="cx-price" data-i="${i}" type="number" min="0" step="0.01" value="${esc(line.price)}" aria-label="Price"
                                            style="padding:9px;border:1px solid var(--border);border-radius:8px;background:var(--card-bg);color:var(--text);min-width:0;">
                                        <button type="button" class="cx-del icon-btn" data-i="${i}" aria-label="Remove this line" style="color:var(--text-muted);">✕</button>
                                    </div>`).join('')}
                            </div>
                            <div style="display:flex;justify-content:space-between;color:var(--text);font-weight:700;padding-top:6px;">
                                <span>New total</span><span id="cx-total">${naira(total)}</span>
                            </div>
                        </div>` : ''}

                    <div style="display:flex;gap:10px;">
                        <button type="button" id="cx-cancel" class="dialog-btn dialog-btn--ghost" style="flex:1;padding:12px;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text);font-weight:700;">Leave it</button>
                        <button type="submit" id="cx-go" class="dialog-btn" style="flex:1;padding:12px;border:none;border-radius:10px;background:var(--button-bg);color:#fff;font-weight:700;">
                            ${replace ? `Ring ${naira(total)} instead` : `Take back ${naira(sale.total_amount)}`}
                        </button>
                    </div>
                    <p style="margin:12px 0 0;color:var(--text-muted);font-size:12px;text-align:center;">
                        The receipt you already printed stays on the record as what was rung up at the time.
                    </p>
                </form>`;

            overlay.querySelectorAll('input[name="cx-action"]').forEach((el) => {
                el.addEventListener('change', () => { draft.action = el.value; paint(); });
            });
            overlay.querySelectorAll('.cx-name').forEach((el) => el.addEventListener('input', () => { draft.lines[+el.dataset.i].name = el.value; }));
            overlay.querySelectorAll('.cx-qty').forEach((el) => el.addEventListener('input', () => { draft.lines[+el.dataset.i].qty = Number(el.value) || 0; refresh(); }));
            overlay.querySelectorAll('.cx-price').forEach((el) => el.addEventListener('input', () => { draft.lines[+el.dataset.i].price = Number(el.value) || 0; refresh(); }));
            overlay.querySelectorAll('.cx-del').forEach((el) => el.addEventListener('click', () => {
                draft.lines.splice(+el.dataset.i, 1);
                if (!draft.lines.length) draft.lines.push({ id: null, name: 'Item', qty: 1, price: 0 });
                paint();
            }));
            const add = overlay.querySelector('.cx-add');
            if (add) add.addEventListener('click', () => { draft.lines.push({ id: null, name: '', qty: 1, price: 0 }); paint(); });

            overlay.querySelector('#cx-cancel').addEventListener('click', () => close(null));
            overlay.addEventListener('click', (e) => { if (e.target === overlay) close(null); });
            overlay.querySelector('form').addEventListener('submit', submit);
        }

        // A figure on a money button has to be the figure that will be written, so it is retyped
        // as the lines are edited rather than left until a repaint.
        function refresh() {
            const total = sumLines(draft.lines);
            const cell = overlay.querySelector('#cx-total');
            if (cell) cell.textContent = naira(total);
            const go = overlay.querySelector('#cx-go');
            if (go) go.textContent = draft.action === 'replace' ? `Ring ${naira(total)} instead` : `Take back ${naira(sale.total_amount)}`;
        }

        async function submit(e) {
            e.preventDefault();
            const reason = String(overlay.querySelector('#cx-reason').value || '').trim();
            const replace = draft.action === 'replace';
            const lines = draft.lines
                .map((l) => ({ ...(l.id ? { id: l.id } : {}), name: String(l.name || '').trim(), qty: Math.ceil(Number(l.qty) || 0), price: Number(l.price) || 0 }))
                .filter((l) => l.name && l.qty > 0 && l.price >= 0);
            const total = sumLines(lines);

            if (reason.length < 3) { overlay.querySelector('#cx-reason').focus(); return; }
            if (replace && (!lines.length || total <= 0)) { return; }

            const going = overlay.querySelector('#cx-go');
            going.disabled = true;

            // The consequence is said out loud before it is done, because a correction moves a
            // figure somebody else may already have counted.
            const ask = replace
                ? `Take ${naira(sale.total_amount)} back and ring ${naira(total)} in its place? Both stay on the record — the sale that was wrong, and the one that answers it.`
                : `Take ${naira(sale.total_amount)} back? It comes off ${new Date(sale.created_at).toLocaleDateString()}’s takings, and the sale is struck from the ledger.`;
            if (!await showConfirm(ask, 'Correct this sale')) { going.disabled = false; paint(); return; }

            try {
                const made = await correctSale(sale.id, draft.action, reason, replace ? lines : null);
                done(made, replace);
            } catch (err) {
                going.disabled = false;
                paint();
                const note = document.createElement('p');
                note.style.cssText = 'color:#b3261e;font-size:13px;margin:10px 0 0;text-align:center;';
                note.textContent = (err && err.message ? String(err.message) : 'The correction could not be written.');
                overlay.querySelector('form').appendChild(note);
            }
        }

        function done(row, replace) {
            overlay.innerHTML = `
                <div style="background:var(--glass-strong);backdrop-filter:blur(24px);border:1px solid var(--glass-border);border-radius:16px;box-shadow:var(--shadow-lg);padding:26px;width:460px;max-width:100%;text-align:center;">
                    <h3 style="margin:0 0 8px;color:var(--text);font-size:18px;">${replace ? 'Taken back and re-rung' : 'Taken back'}</h3>
                    <p style="margin:0 0 4px;color:var(--text);">${naira(row.naira)} came off ${new Date(sale.created_at).toLocaleDateString()}’s takings.</p>
                    ${row.code ? `<p style="margin:10px 0 0;color:var(--text-muted);font-size:13px;">This correction carries its own reference:<br><strong style="color:var(--text);">${esc(row.code)}</strong></p>` : ''}
                    ${replace && row.replacement_code ? `<p style="margin:8px 0 0;color:var(--text-muted);font-size:13px;">The new sale is sealed as <strong style="color:var(--text);">${esc(row.replacement_code)}</strong> — print it for the customer.</p>` : ''}
                    ${!row.code ? '<p style="margin:10px 0 0;color:#b3261e;font-size:12px;">No reference was written for this correction. Tell KuikAR.</p>' : ''}
                    <div style="display:flex;gap:10px;margin-top:20px;">
                        ${canPrint ? `<button type="button" id="cx-print" class="dialog-btn dialog-btn--ghost" style="flex:1;padding:12px;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text);font-weight:700;">Print the slip</button>` : ''}
                        <button type="button" id="cx-close" class="dialog-btn" style="flex:1;padding:12px;border:none;border-radius:10px;background:var(--button-bg);color:#fff;font-weight:700;">Done</button>
                    </div>
                </div>`;
            const print = overlay.querySelector('#cx-print');
            if (print) print.addEventListener('click', () => printCorrectionSlip(sale, row));
            overlay.querySelector('#cx-close').addEventListener('click', () => close(row));
        }

        paint();
    });
}
