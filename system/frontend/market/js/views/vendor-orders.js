// vendor-orders.js
// What the shop does with an order: confirm it, say it is ready, hand it over,
// or cancel it (which returns counted stock to the inventory).

import { vendorOrders, vendorOrderAction } from '../orders.js?v=139';
import { esc, timeAgo, naira } from '../format.js?v=139';
import { tabs } from './tabs.js?v=139';
import { errorBox, waNumber, orderChatDoor, wireOrderChats } from './parts.js?v=139';
import { icon } from '../icons.js?v=139';

const STATUS = {
    placed: 'New — not confirmed yet',
    confirmed: 'Confirmed',
    ready: 'Ready for pickup or delivery',
    completed: 'Completed',
    cancelled: 'Cancelled'
};

const PAY = { on_delivery: 'Cash on delivery/pickup', transfer: 'Bank transfer', paystack: 'Card through Paystack' };
const PAY_STATE = { unpaid: 'Not paid', receipt_sent: 'Receipt sent', paid: 'Paid', refunded: 'Refunded' };

const FILTERS = {
    all: () => true,
    open: order => !['completed', 'cancelled'].includes(order.status),
    done: order => ['completed', 'cancelled'].includes(order.status)
};

export async function renderVendorOrders(page, { vendor, query }) {
    const filter = FILTERS[query.get('status')] ? query.get('status') : 'all';

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(vendor.shop_name)}</h1>
                <p class="muted" id="order-summary">Orders buyers placed on the board. Completing one writes it into the
                    business's POS sales, so the terminal's analytics count it too.</p>
            </div>
            ${tabs('orders')}
            <nav class="chips" id="order-filter">
                ${['all', 'open', 'done'].map(key => `<a class="chip${key === filter ? ' is-active' : ''}"
                    href="/dashboard/orders${key === 'all' ? '' : `?status=${key}`}">${key === 'all' ? 'Everything' : key === 'open' ? 'Still open' : 'Finished'}</a>`).join('')}
            </nav>
            <div id="order-list"><p class="muted">Loading orders&hellip;</p></div>
        </div>`;

    const target = document.getElementById('order-list');
    const summary = document.getElementById('order-summary');

    async function refresh() {
        try {
            const data = await vendorOrders();
            const all = data.orders || [];
            const orders = all.filter(FILTERS[filter]);
            const open = all.filter(FILTERS.open).length;

            if (all.length) {
                summary.textContent = `${all.length} order${all.length === 1 ? '' : 's'} in total, `
                    + `${open} still open${open ? '.' : ' — all finished.'}`;
            }
            if (!orders.length) {
                target.innerHTML = all.length
                    ? `<div class="empty">${icon('inbox')}<p>Nothing in this filter.</p>
                        <p class="small muted">Use the chips above to see the rest.</p></div>`
                    : `<div class="empty">${icon('inbox')}<p>No orders yet.</p>
                        <p class="small muted">When a buyer orders something from your shop it appears here.</p></div>`;
                return;
            }
            target.innerHTML = `<div class="rows">${orders.map(card).join('')}</div>`;
            wireOrderChats(target);

            target.querySelectorAll('[data-order-act]').forEach(button => {
                button.addEventListener('click', async () => {
                    const { orderAct: action, orderId } = button.dataset;
                    if (action === 'cancel' && !window.confirm('Cancel this order and return its stock?')) return;
                    button.disabled = true;
                    try {
                        await vendorOrderAction(orderId, action);
                        await refresh();
                    } catch (error) {
                        button.disabled = false;
                        page.querySelector('.wrap').insertAdjacentHTML('afterbegin', errorBox(error.message));
                    }
                });
            });
        } catch (error) {
            target.innerHTML = errorBox(error.message || 'Orders could not be loaded.');
        }
    }

    await refresh();
}

function waLine(order) {
    const raw = String(order.buyer_phone || '').trim();
    if (!raw) return '';
    const digits = raw.replace(/[^0-9+]/g, '');
    return `
        <p class="small muted">${icon('phone', { class: 'mk-ico-sm' })}<a href="tel:${esc(digits)}">${esc(raw)}</a>
            &middot; <a href="https://wa.me/${esc(waNumber(raw))}" target="_blank" rel="noopener">WhatsApp</a></p>`;
}

function card(order) {
    const open = !['completed', 'cancelled'].includes(order.status);
    const next = order.status === 'placed' ? 'confirm'
        : order.status === 'confirmed' ? 'ready'
            : order.status === 'ready' ? 'complete' : null;
    const nextWord = { confirm: 'Confirm order', ready: 'Mark ready', complete: 'Mark completed' }[next];

    return `
        <div class="row">
            <div class="row-main">
                <p class="row-title">${esc(order.code)} &middot; ${esc(order.buyer_name)}</p>
                <p class="row-sub">${esc(timeAgo(order.created_at))} &middot; ${esc(STATUS[order.status] || '')} &middot;
                    ${esc(order.fulfilment === 'pickup' ? 'Pickup' : 'Delivery')} &middot;
                    ${esc(PAY[order.payment_method] || '')} (${esc(PAY_STATE[order.payment_status] || '')})</p>
                <ul class="order-lines">
                    ${(order.items || []).map(item => `<li>${esc(item.quantity)} × ${esc(item.title)} — ${esc(naira(Number(item.price) * item.quantity))}</li>`).join('')}
                </ul>
                ${waLine(order)}
                ${!order.buyer_phone ? `<p class="small muted">${icon('info', { class: 'mk-ico-sm' })}This buyer kept their number private — answer them in chat.</p>` : ''}
                ${order.fulfilment === 'delivery' && order.address
                    ? `<p class="small muted">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(order.address)}${order.city ? `, ${esc(order.city)}` : ''}${order.state ? `, ${esc(order.state)}` : ''}</p>` : ''}
                ${order.delivery_note ? `<p class="small muted">${icon('message-square', { class: 'mk-ico-sm' })}${esc(order.delivery_note)}</p>` : ''}
                ${order.transfer_receipt_url
                    ? `<p class="small"><a href="${esc(order.transfer_receipt_url)}" target="_blank" rel="noopener">${icon('external-link', { class: 'mk-ico-sm' })}See the transfer receipt</a></p>` : ''}
            </div>
            <div class="row-side">
                <p class="row-total">${esc(naira(order.subtotal))}</p>
                ${orderChatDoor(order.id)}
                ${next ? `<button class="btn btn-sm btn-primary" type="button" data-order-act="${next}" data-order-id="${esc(order.id)}">${icon('check', { class: 'mk-ico-sm' })}${nextWord}</button>` : ''}
                ${open && order.payment_status !== 'paid'
                    ? `<button class="btn btn-sm" type="button" data-order-act="paid" data-order-id="${esc(order.id)}">${icon('banknote', { class: 'mk-ico-sm' })}Mark paid</button>` : ''}
                ${open ? `<button class="btn btn-sm btn-ghost" type="button" data-order-act="cancel" data-order-id="${esc(order.id)}">Cancel</button>` : ''}
            </div>
        </div>`;
}
