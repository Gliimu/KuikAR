// orders.js
// The buyer's side of an order: what was placed, what the shop has answered,
// and the three things the buyer can still do — cancel a new order, attach a
// transfer receipt, or message the shop.

import { myOrders, cancelMyOrder, sendReceipt, uploadReceipt } from '../orders.js?v=172';
import { esc, timeAgo, naira } from '../format.js?v=172';
import { errorBox, chatDoor, wireChatDoors, orderSealLine } from './parts.js?v=172';
import { icon } from '../icons.js?v=172';

const STATUS = {
    placed: ['New', 'The shop has your order and has not answered yet.'],
    confirmed: ['Confirmed', 'The shop accepted the order.'],
    ready: ['Ready', 'The shop says it is ready for pickup or delivery.'],
    completed: ['Completed', 'This order is finished.'],
    cancelled: ['Cancelled', 'This order was cancelled.']
};

const PAYMENT = {
    on_delivery: 'Cash on delivery or pickup',
    transfer: 'Bank transfer',
    paystack: 'Card through Paystack'
};

const PAY_STATE = {
    unpaid: 'Not paid yet',
    receipt_sent: 'Receipt sent — waiting for the shop',
    paid: 'Paid',
    refunded: 'Refunded'
};

export async function renderOrders(page) {
    page.innerHTML = '<div class="wrap"><div class="card">Loading your orders&hellip;</div></div>';
    let data;
    try {
        data = await myOrders();
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(error.message || 'Your orders could not be loaded.')}</div>`;
        return;
    }

    const orders = data.orders || [];
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Your orders</h1>
                <p class="muted">Orders you placed on the board. Payment is settled with the shop directly; KuikAR
                    keeps the record so both sides know what was agreed. Every order carries a link to the chat, so
                    you never have to give a shop your phone number.</p>
            </div>
            ${orders.length ? `<div class="rows" id="order-rows">${orders.map(orderCard).join('')}</div>` : `
                <div class="empty">
                    ${icon('package')}
                    <p>No orders yet.</p>
                    <p class="small muted">Find something on the board and order it; it will appear here.</p>
                    <a class="btn btn-primary" href="/">Browse the board</a>
                </div>`}
        </div>`;

    wireChatDoors(document);

    document.querySelectorAll('[data-cancel-order]').forEach(button => {
        button.addEventListener('click', async () => {
            if (!window.confirm('Cancel this order? Any counted stock goes back to the shop.')) return;
            button.disabled = true;
            try {
                await cancelMyOrder(button.dataset.cancelOrder);
                await renderOrders(page);
            } catch (error) {
                button.disabled = false;
                page.querySelector('.wrap').insertAdjacentHTML('afterbegin', errorBox(error.message));
            }
        });
    });

    document.querySelectorAll('[data-receipt-input]').forEach(input => {
        input.addEventListener('change', async () => {
            const orderId = input.dataset.receiptInput;
            const file = input.files?.[0];
            if (!file) return;
            input.disabled = true;
            const note = document.getElementById(`receipt-state-${orderId}`);
            if (note) note.textContent = 'Uploading…';
            try {
                const url = await uploadReceipt(file);
                await sendReceipt(orderId, url);
                await renderOrders(page);
            } catch (error) {
                input.disabled = false;
                if (note) note.textContent = error.message || 'That receipt did not upload.';
            }
        });
    });
}

function orderCard(order) {
    const [word, line] = STATUS[order.status] || ['Order', ''];
    const shop = order.marketplace_vendors || {};
    const open = !['completed', 'cancelled'].includes(order.status);
    const canCancel = order.status === 'placed';
    const wantsReceipt = order.payment_method === 'transfer' && open && order.payment_status !== 'paid';

    return `
        <div class="row">
            <div class="row-main">
                <p class="row-title">${esc(order.code)} &middot; <a href="/shop/${esc(shop.shop_slug || '')}">${esc(shop.shop_name || 'Shop')}</a></p>
                <p class="row-sub">${esc(timeAgo(order.created_at))} &middot; ${esc(word)} &middot; ${esc(order.fulfilment === 'pickup' ? 'Pickup' : 'Delivery')} &middot; ${esc(PAYMENT[order.payment_method] || '')} &middot; ${esc(PAY_STATE[order.payment_status] || '')}</p>
                <ul class="order-lines">
                    ${(order.items || []).map(item => `<li>${esc(item.quantity)} × ${esc(item.title)} — ${esc(naira(Number(item.price) * item.quantity))}</li>`).join('')}
                </ul>
                <p class="small muted">${esc(line)}</p>
                ${orderSealLine(order)}
                ${order.fulfilment === 'delivery' && order.address
                    ? `<p class="small muted">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(order.address)}</p>` : ''}
            </div>
            <div class="row-side">
                <p class="row-total">${esc(naira(order.subtotal))}</p>
                ${chatDoor({ vendorId: order.vendor_id, label: 'Message the shop', className: 'btn btn-sm', signedIn: true })}
                ${canCancel ? `<button class="btn btn-sm btn-ghost" type="button" data-cancel-order="${esc(order.id)}">Cancel order</button>` : ''}
                ${wantsReceipt ? `
                    <label class="btn btn-sm" for="receipt-${esc(order.id)}">${icon('upload', { class: 'mk-ico-sm' })}Attach receipt</label>
                    <input id="receipt-${esc(order.id)}" type="file" accept="image/*,application/pdf" hidden
                        data-receipt-input="${esc(order.id)}">
                    <span class="small muted" id="receipt-state-${esc(order.id)}"></span>` : ''}
            </div>
        </div>`;
}
