// print.js
import { state } from '../state.js?v=173';
import { brandingOf } from '../utils/theme.js?v=173';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function printReceipt(cart, total, attendantName, modeOfPayment, paymentNote, proofCode) {
    const date = new Date().toLocaleString();
    // The slip is the customer's proof of who they bought from, so it leads with the
    // name the manager chose for printing — or the business name when they have not
    // chosen one — rather than the shorter app name shown in the app.
    const brand = brandingOf(state.organization);
    const printedName = brand.receiptName;

    let itemsHTML = '';
    cart.forEach(item => {
        itemsHTML += `
            <tr>
                <td>${esc(item.qty)}x ${esc(item.name)}</td>
                <td style="text-align: right;">₦${(item.price * item.qty).toLocaleString()}</td>
            </tr>
        `;
    });

    const headerHTML = `
        <div class="receipt-header">
            <img src="${esc(brand.logoUrl)}" alt="${esc(printedName)}">
            <h2 style="margin: 0; font-size: 18px;">${esc(printedName)}</h2>
            ${brand.address ? `<p style="margin: 2px 0;">${esc(brand.address)}</p>` : ''}
            ${brand.phone ? `<p style="margin: 2px 0;">Tel: ${esc(brand.phone)}</p>` : ''}
            <p style="margin: 5px 0 0 0;">${date}</p>
        </div>
    `;

    const itemsTable = `
        <table class="receipt-items">
            ${itemsHTML}
        </table>
    `;

    const totalDiv = `
        <div class="receipt-total">
            <span>TOTAL:</span>
            <span>₦${total.toLocaleString()}</span>
        </div>
        <div style="text-align: center; margin-bottom: 15px;">
            <p style="margin: 0;">Payment Method: ${esc(modeOfPayment)}</p>
            ${paymentNote ? `<p style="margin: 2px 0;">Note: ${esc(paymentNote)}</p>` : ''}
        </div>
    `;

    // A sealed slip carries the reference anyone can check later, and prints it only when the
    // seal actually happened — a citation to a proof that does not exist would be the worst
    // kind of receipt.
    const sealHTML = proofCode ? `
        <div style="text-align: center; margin-top: 8px;">
            <p style="margin: 0; font-size: 11px;">KuikAR proof <strong>${esc(proofCode)}</strong></p>
            <p style="margin: 0; font-size: 10px;">record.kuikar.com/${esc(proofCode)}</p>
        </div>
    ` : '';

    // 1. Customer Copy
    const customerCopy = `
        <div class="receipt-copy">
            ${headerHTML}
            ${itemsTable}
            ${totalDiv}
            <div class="receipt-footer">
                <p style="margin-top: 10px; font-weight: bold;">Thank you for patronizing us!</p>
                <p>Attendant: ${esc(attendantName)}</p>
                ${sealHTML}
            </div>
        </div>
    `;

    // 2. Attendant Copy (No Thank You message)
    const attendantCopy = `
        <div class="receipt-copy">
            ${headerHTML}
            ${itemsTable}
            ${totalDiv}
            <div class="receipt-footer">
                <p>Attendant: ${esc(attendantName)}</p>
                ${sealHTML}
                <p style="margin-top: 10px; font-weight: bold;">*** ATTENDANT COPY ***</p>
            </div>
        </div>
    `;

    // Combine and inject
    const printArea = document.getElementById('print-area');
    printArea.className = `receipt-design-${brand.receiptDesign}`;
    printArea.innerHTML = customerCopy + attendantCopy;

    // Trigger print
    window.print();

    // Clear print area
    printArea.innerHTML = '';
}

/* The paper a correction leaves behind (066). It is not a receipt and does not look like one: it
   states what was rung up, what the business did about it, and the two references that prove the
   correction was made rather than the first slip erased. A customer who kept the original can hold
   both, and they agree with each other. */
export function printCorrectionSlip(sale, row) {
    const brand = brandingOf(state.organization);
    const printedName = brand.receiptName;
    const lines = Array.isArray(sale.items) ? sale.items : [];
    const qty = (line) => Number(line.qty ?? line.quantity) || 0;
    const money = (value) => `₦${(Number(value) || 0).toLocaleString()}`;
    const date = new Date().toLocaleString();

    const body = `
        <div style="text-align:center;">
            <h2 style="margin:0 0 2px;font-size:16px;letter-spacing:.06em;">${row.action === 'replace' ? 'SALE CORRECTED AND RE-RUNG' : 'SALE TAKEN BACK'}</h2>
            <p style="margin:0;font-size:11px;">${esc(printedName)} · ${date}</p>
        </div>
        <table class="receipt-items" style="margin-top:12px;">
            ${lines.map((line) => `
                <tr>
                    <td>${esc(qty(line))}x ${esc(line.name || line.title || 'Item')}</td>
                    <td style="text-align:right;">${money(line.price * qty(line))}</td>
                </tr>`).join('')}
            <tr>
                <td><strong>Sale of ${new Date(sale.created_at).toLocaleString()}</strong></td>
                <td style="text-align:right;"><strong>${money(sale.total_amount)}</strong></td>
            </tr>
        </table>
        <div class="receipt-total">
            <span>TAKEN BACK:</span>
            <span>${money(row.naira)}</span>
        </div>
        ${row.replacement ? `
            <div style="text-align:center;margin-bottom:10px;border-top:1px dashed #999;padding-top:8px;">
                <p style="margin:0;font-weight:bold;">Rung again: ${money(row.replacement.total_amount)}</p>
                <p style="margin:2px 0;font-size:11px;">${(Array.isArray(row.replacement.items) ? row.replacement.items : [])
                    .map((line) => `${esc(qty(line))}x ${esc(line.name || 'Item')}`).join(' · ')}</p>
                <p style="margin:2px 0;font-size:11px;">New slip reference ${esc(row.replacement.proof_code || row.replacement_code || '')}</p>
            </div>` : ''}
        <div style="margin:10px 0;">
            <p style="margin:0;font-size:12px;">Reason: ${esc(row.reason || '—')}</p>
            <p style="margin:2px 0;font-size:12px;">Corrected by: ${esc(row.corrector_name || 'A manager')}</p>
        </div>
        <div style="text-align:center;margin-top:8px;">
            ${row.proof_code ? `
                <p style="margin:0;font-size:11px;">KuikAR proof <strong>${esc(row.proof_code)}</strong></p>
                <p style="margin:0;font-size:10px;">record.kuikar.com/${esc(row.proof_code)}</p>` : ''}
            ${sale.proof_code ? `<p style="margin:4px 0 0;font-size:10px;">The original slip ${esc(sale.proof_code)} stands as what was rung up at the time.</p>` : ''}
        </div>
    `;

    const copies = ['CUSTOMER COPY', 'BUSINESS COPY'].map((label) => `
        <div class="receipt-copy">
            <div class="receipt-header">
                <img src="${esc(brand.logoUrl)}" alt="${esc(printedName)}">
            </div>
            ${body}
            <div class="receipt-footer">
                <p style="margin-top:10px;font-weight:bold;">*** ${label} ***</p>
            </div>
        </div>`).join('');

    const printArea = document.getElementById('print-area');
    printArea.className = `receipt-design-${brand.receiptDesign}`;
    printArea.innerHTML = copies;
    window.print();
    printArea.innerHTML = '';
}