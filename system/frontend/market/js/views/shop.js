// shop.js
// A vendor's own page on the board.

import { getShop, openChat } from '../api.js?v=136';
import { listingGrid, shopPill, isSample, sampleNote, reportButton, errorBox, readError, emptyBox, safetyStrip } from './parts.js?v=136';
import { esc, initials } from '../format.js?v=136';
import { icon } from '../icons.js?v=136';
import { go } from '../nav.js?v=136';

export async function renderShop(page, { slug, account }) {
    page.innerHTML = '<div class="wrap"><div class="card">Loading the shop&hellip;</div></div>';

    let shop;
    try {
        shop = await getShop(slug);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(readError(error, 'This shop could not be loaded.'))}</div>`;
        return;
    }

    if (!shop) {
        page.innerHTML = `<div class="wrap">${emptyBox('No shop at this address',
            'The shop may have closed, or the link may have a spelling mistake in it.',
            '<a class="btn btn-primary" href="/">Back to the board</a>')}</div>`;
        return;
    }

    const { vendor, listings } = shop;
    const town = [vendor.city, vendor.state].filter(Boolean).join(', ');

    page.innerHTML = `
        <div class="wrap">
            <div class="card shop-head">
                ${vendor.logo_url
                    ? `<img class="shop-mark" src="${esc(vendor.logo_url)}" alt="">`
                    : `<span class="shop-mark" aria-hidden="true">${esc(initials(vendor.shop_name))}</span>`}
                <div class="shop-names">
                    <h1>${esc(vendor.shop_name)}</h1>
                    <p class="shop-marks">${shopPill(vendor)}${town ? ` <span class="pill">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(town)}</span>` : ''}${vendor.category ? ` <span class="pill">${icon('tag', { class: 'mk-ico-sm' })}${esc(vendor.category)}</span>` : ''}</p>
                    <p class="muted">${esc(vendor.description || 'This shop has not written a description yet.')}</p>
                    ${isSample(vendor) ? sampleNote('shop') : `<p><button class="btn btn-sm" type="button" id="shop-chat">${icon('message-square', { class: 'mk-ico-sm' })}Message this shop</button> <span class="small muted" id="shop-chat-state"></span></p>`}
                    <p class="report-line">${reportButton({ shopSlug: vendor.shop_slug, shopName: vendor.shop_name })}</p>
                </div>
            </div>

            ${safetyStrip()}

            <div class="section-head">
                <h2>On sale here</h2>
                <span class="small muted">${icon('package', { class: 'mk-ico-sm' })} ${listings.length} listing${listings.length === 1 ? '' : 's'}</span>
            </div>
            ${listings.length
                ? listingGrid(listings)
                : emptyBox('Nothing posted yet', 'This shop is open but has not put anything on the board.', '', 'package')}
        </div>`;

    const chatButton = document.getElementById('shop-chat');
    const chatState = document.getElementById('shop-chat-state');
    chatButton?.addEventListener('click', async () => {
        if (!account) {
            go(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
            return;
        }
        chatButton.disabled = true;
        chatState.textContent = 'Opening the chat…';
        try {
            const chatId = await openChat(vendor.id, null, '');
            go(`/chat/${chatId}`);
        } catch (error) {
            chatButton.disabled = false;
            chatState.textContent = error.message;
        }
    });
}
