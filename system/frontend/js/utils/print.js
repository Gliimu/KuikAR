// print.js
import { state } from '../state.js?v=101';
import { brandingOf } from '../utils/theme.js?v=101';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function printReceipt(cart, total, attendantName, modeOfPayment, paymentNote) {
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

    // 1. Customer Copy
    const customerCopy = `
        <div class="receipt-copy">
            ${headerHTML}
            ${itemsTable}
            ${totalDiv}
            <div class="receipt-footer">
                <p style="margin-top: 10px; font-weight: bold;">Thank you for patronizing us!</p>
                <p>Attendant: ${esc(attendantName)}</p>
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