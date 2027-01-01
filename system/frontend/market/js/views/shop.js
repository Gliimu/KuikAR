// shop.js
// A vendor's own page on the board: its cover band, who it is, how to reach it, and what it has for sale.
// The plate and the sale section are exported, because the vendor's own desk at /dashboard is the same shop
// with its own controls bolted on rather than a second page that has to be kept in step by hand.

import { getShop } from '../api.js?v=180';
import { listingGrid, shopPill, isSample, sampleNote, reportButton, errorBox, readError,
    emptyBox, safetyStrip, chatDoor, wireChatDoors, shopContact } from './parts.js?v=180';
import { esc, initials } from '../format.js?v=180';
import { icon } from '../icons.js?v=180';
import { applyShopBrand, installDoor, setShopPlain, wireInstallDoors } from '../brand.js?v=180';
import { shareDoor, shareUrl, wireShare } from '../share.js?v=180';
import { planNow } from '../plan.js?v=180';

// "Since Mar 2026" rather than a date: a shop's age is the fact, the day it was written is nobody's business.
function since(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

function stats(vendor, town) {
    const rows = [];
    if (town) rows.push(`${icon('map-pin', { class: 'mk-ico-sm' })}${esc(town)}`);
    if (vendor.category) rows.push(`${icon('tag', { class: 'mk-ico-sm' })}${esc(vendor.category)}`);
    /* A dealer is the shop's own word for itself — it deals in this rather than clearing out its own — and
       nothing checks it (053), so it reads as a line among the others instead of a mark like the shield. */
    if (vendor.is_dealer) rows.push(`${icon('building-2', { class: 'mk-ico-sm' })}Dealer`);
    const opened = since(vendor.created_at);
    if (opened) rows.push(`${icon('clock', { class: 'mk-ico-sm' })}On the board since ${esc(opened)}`);
    if (!rows.length) return '';
    return `<ul class="shop-stats">${rows.map(row => `<li>${row}</li>`).join('')}</ul>`;
}

/* The plate is one piece of markup with two readers. A buyer is offered the ask door and the way to report
   the shop; the shop's own people are offered the way to change what is on the plate, and are not invited to
   report themselves. Everything else — the band, the mark, the shield, the words, the published line — is the
   same element, because the whole point of a shop page is that what its owner sees is what a buyer sees. */
export function shopPlate(vendor, { owner = false, account = null, own = false, sample = false } = {}) {
    const town = [vendor.city, vendor.state].filter(Boolean).join(', ');
    /* Only a real cover band is stretched across the top. A shop with nothing but a logo keeps the board's
       own wash there: cropping a square mark into a wide strip cuts the sides off the drawing, and the logo
       already reads at full size in the mark below it. */
    const banner = sample ? '' : (vendor.banner_url || '');
    /* The mark is a 68px square, so it wears the square cut when the shop has one: a wide wordmark pushed
       through `cover` arrives with its own name cut off, and that cut is exactly what the upload already
       made for the install icon. */
    const mark = sample ? '' : (vendor.app_icon_url || vendor.logo_url || '');

    return `
        <section class="shop-plate">
            <div class="shop-banner${banner ? ' has-art' : ''}">
                ${banner ? `<img src="${esc(banner)}" alt="">` : ''}
            </div>
            <div class="shop-id">
                ${mark ? `<span class="shop-mark"><img src="${esc(mark)}" alt=""></span>`
                    : `<span class="shop-mark" aria-hidden="true">${esc(initials(vendor.shop_name))}</span>`}
                <div class="shop-names">
                    <h1>${esc(vendor.shop_name)}${vendor.identity_status === 'verified' && !sample
                        ? `<span class="verified-mark" title="Identity verified">${icon('shield-check')}</span>` : ''}</h1>
                    <p class="shop-marks">${shopPill(vendor)}${town ? ` <span class="pill">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(town)}</span>` : ''}</p>
                </div>
                <div class="shop-doors">
                    ${owner
                        ? `<a class="btn btn-primary" href="/dashboard/shop">${icon('pencil', { class: 'mk-ico-sm' })}Edit shop details</a>`
                        : (sample ? '' : chatDoor({
                            vendorId: vendor.id, label: 'Message this shop',
                            className: 'btn btn-primary', signedIn: !!account
                        }))}
                    ${sample ? '' : shareDoor({
                        url: shareUrl(`/shop/${vendor.shop_slug}`),
                        title: `${vendor.shop_name} on KuikAR Market`,
                        label: owner ? 'Share your shop' : 'Share this shop'
                    })}
                    ${own ? installDoor('Add to Home Screen', 'btn btn-sm') : ''}
                </div>
            </div>
            ${stats(vendor, town)}
            <p class="shop-about">${esc(vendor.description || 'This shop has not written a description yet.')}</p>
            ${sample ? sampleNote('shop') : ''}
            ${shopContact(vendor, { owner })}
            ${owner ? '' : `<p class="report-line">${reportButton({ shopSlug: vendor.shop_slug, shopName: vendor.shop_name })}</p>`}
        </section>`;
}

// What a shop has for sale, said the way the board says it: the count, then the cards.
export function onSaleSection(listings) {
    return `
        <div class="section-head">
            <h2>On sale here</h2>
            <span class="small muted">${icon('package', { class: 'mk-ico-sm' })} ${listings.length} listing${listings.length === 1 ? '' : 's'}</span>
        </div>
        ${listings.length
            ? listingGrid(listings)
            : emptyBox('Nothing posted yet', 'This shop is open but has not put anything on the board.', '', 'package')}`;
}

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
    const sample = isSample(vendor);
    /* Only the top plan is a shop of its own. A Promax page opens with the KuikAR bar gone and is the one shop
       a buyer can put on their Home Screen under the shop's own name and picture; every other plan is a stall on
       the board and keeps the board's chrome and the board's install. `planNow` is the shop's live word rather
       than the one it once bought, because a month that has run out has stopped paying for either. An example
       shop is neither: its goods and pictures are written by KuikAR, so it stays inside the board it belongs to. */
    const own = planNow(vendor) === 'promax' && !sample;
    setShopPlain(own);
    if (own) {
        applyShopBrand({
            name: vendor.shop_name,
            start: `/shop/${vendor.shop_slug}`,
            logoUrl: vendor.logo_url,
            appIconUrl: vendor.app_icon_url
        });
    }

    page.innerHTML = `
        <div class="wrap">
            ${shopPlate(vendor, { account, own, sample })}
            ${safetyStrip()}
            ${onSaleSection(listings)}
        </div>`;

    wireChatDoors(page);
    wireShare(page);
    wireInstallDoors(page, vendor.shop_name);
}
