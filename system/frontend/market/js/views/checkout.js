// checkout.js
// One listing, one order. The buyer chooses pickup or delivery and how they
// will pay; KuikAR records the order and tells the shop, and never holds the
// money.

import { getListing } from '../api.js?v=174';
import { placeOrder } from '../orders.js?v=174';
import { accountOf } from '../account.js?v=174';
import { esc, priceLabel, place } from '../format.js?v=174';
import { firstImage, errorBox, readError, emptyBox, orderSealLine } from './parts.js?v=174';
import { icon } from '../icons.js?v=174';

export async function renderCheckout(page, { id }) {
    page.innerHTML = '<div class="wrap"><div class="card">Loading the order&hellip;</div></div>';

    let listing;
    try {
        listing = await getListing(id);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(readError(error, 'This listing could not be loaded.'))}</div>`;
        return;
    }
    if (!listing || listing.status !== 'live' || listing.price_type !== 'fixed' || !(Number(listing.price) > 0)) {
        page.innerHTML = `<div class="wrap">${emptyBox('This listing cannot be ordered',
            'It has been sold or taken down, or the shop prices it on request — in that case use Ask the shop on the listing.',
            '<a class="btn btn-primary" href="/">Back to the board</a>', 'box')}</div>`;
        return;
    }

    const shop = listing.marketplace_vendors || {};
    const account = accountOf();
    const photo = firstImage(listing);

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Place an order</h1>
                <p class="muted">The shop confirms your order, then you pick it up or it is delivered. KuikAR does not
                    hold the money: you pay the shop directly when you collect or receive the item, or by transfer
                    with the receipt attached.</p>
            </div>
            <div class="split">
                <div class="card">
                    <form id="order-form" class="form-grid">
                        <div class="order-summary">
                            ${photo ? `<img src="${esc(photo)}" alt="">` : ''}
                            <div>
                                <p class="row-title">${esc(listing.title)}</p>
                                <p class="small muted">${esc(shop.shop_name || 'KuikAR shop')} &middot; ${esc(place(listing))}</p>
                                <p class="listing-price">${esc(priceLabel(listing))}</p>
                            </div>
                        </div>

                        <label class="field">How many?
                            <input class="input" type="number" name="quantity" min="1" max="99" value="1" required>
                        </label>

                        <fieldset class="field">
                            <legend>How do you want it?</legend>
                            <label class="pick-row"><input type="radio" name="fulfilment" value="pickup"> I will pick it up from the shop</label>
                            <label class="pick-row"><input type="radio" name="fulfilment" value="delivery" checked> Deliver it to my address</label>
                        </fieldset>

                        <div id="delivery-fields">
                            <label class="field">Delivery address
                                <textarea class="input box" name="address" rows="3" placeholder="Street, area, landmark" required></textarea>
                            </label>
                            <div class="two-col">
                                <label class="field">Town or city
                                    <input class="input" name="city" maxlength="60" placeholder="e.g. Wuse">
                                </label>
                                <label class="field">State
                                    <input class="input" name="state" maxlength="60" placeholder="e.g. FCT">
                                </label>
                            </div>
                            <p class="sheet-note">Delivery is paid to the shop or its rider on arrival. Choosing pickup skips
                                the delivery fee entirely.</p>
                        </div>

                        <label class="field">Your name
                            <input class="input" name="buyer_name" maxlength="80" required
                                value="${esc(account?.display_name || account?.username || '')}">
                            <span class="hint">This is the name the shop sees. It comes from your KuikAR account and you can correct it for one order.</span>
                        </label>

                        <fieldset class="field">
                            <legend>How will you pay?</legend>
                            <label class="pick-row"><input type="radio" name="payment_method" value="on_delivery" checked> Cash when I collect or receive it</label>
                            <label class="pick-row"><input type="radio" name="payment_method" value="transfer"> Bank transfer — I will attach the receipt</label>
                            <label class="pick-row"><input type="radio" name="payment_method" value="paystack"> Card through Paystack — the shop sends a payment link</label>
                            <p class="sheet-note">KuikAR's own payment product is coming; until then a card payment goes
                                through the shop's Paystack and the shop confirms the order as paid.</p>
                        </fieldset>

                        <label class="field">Anything the shop should know?
                            <textarea class="input box" name="note" maxlength="500" placeholder="Colour, a gate code, when you are around…"></textarea>
                        </label>

                        <div class="notice notice-trust">
                            ${icon('shield-check', { class: 'mk-ico-sm' })}
                            Pay only for what you have seen or received. If a shop asks for a deposit before you have the
                            item, walk away and report it.
                        </div>

                        <div class="form-actions">
                            <button class="btn btn-primary" type="submit">${icon('package', { class: 'mk-ico-sm' })}Place order</button>
                            <a class="btn" href="/l/${esc(listing.id)}">Back to the listing</a>
                        </div>
                        <p class="small muted" id="order-state"></p>
                    </form>
                </div>
                <div>
                    <div class="card">
                        <h3>${esc(shop.shop_name || 'This shop')}</h3>
                        <p class="small muted">${esc(shop.description || '')}</p>
                        <p><a href="/shop/${esc(shop.shop_slug || '')}">${icon('store', { class: 'mk-ico-sm' })}See the whole shop</a></p>
                        <p class="small muted">Orders are free to place. The shop sees the name on this order and
                            answers you in KuikAR Market chat — there is a link to it on the order.</p>
                    </div>
                </div>
            </div>
        </div>`;

    const form = document.getElementById('order-form');
    const state = document.getElementById('order-state');
    const deliveryFields = document.getElementById('delivery-fields');

    form.querySelectorAll('input[name="fulfilment"]').forEach(radio => {
        radio.addEventListener('change', () => {
            const pickup = form.querySelector('input[name="fulfilment"]:checked').value === 'pickup';
            deliveryFields.hidden = pickup;
            deliveryFields.querySelectorAll('input, textarea').forEach(field => { field.required = !pickup; });
        });
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Placing the order...';
        const fields = new FormData(form);
        const fulfilment = fields.get('fulfilment');
        try {
            const result = await placeOrder({
                items: [{ listing_id: listing.id, quantity: Number(fields.get('quantity') || 1) }],
                fulfilment,
                address: fulfilment === 'delivery' ? fields.get('address') : '',
                city: fields.get('city'),
                state: fields.get('state'),
                buyer_name: fields.get('buyer_name'),
                note: fields.get('note'),
                payment_method: fields.get('payment_method')
            });
            form.innerHTML = `
                <div class="notice notice-trust">
                    ${icon('check', { class: 'mk-ico-sm' })}
                    <strong>Order ${esc(result.order.code)} placed.</strong>
                    ${esc(result.shop?.name || 'The shop')} has it in its dashboard and will confirm it.
                </div>
                <p class="muted">Your order is in <a href="/orders">your orders</a>, where you can attach a transfer
                    receipt or cancel it while it is still new.</p>
                ${orderSealLine(result.order)}
                <div class="form-actions">
                    <a class="btn btn-primary" href="/orders">See my orders</a>
                    <a class="btn" href="/">Back to the board</a>
                </div>`;
        } catch (error) {
            button.disabled = false;
            state.textContent = '';
            form.insertAdjacentHTML('afterbegin', errorBox(error.message || 'The order was not placed.'));
        }
    });
}
