// shortlist.js
// The page the round tab opens. It is a list of things one buyer asked the board to remember, held in
// this browser and nowhere else — which is the honest version of a cart on a board that takes no
// payment, and it is written as one: no totals, no checkout, no promise that a shop is waiting.

import { esc, priceLabel, place, timeAgo } from '../format.js?v=101';
import { icon } from '../icons.js?v=101';
import { getListings } from '../api.js?v=101';
import { isAccountList, savedEntries, savedSyncFailed } from '../shortlist.js?v=101';
import { firstImage, emptyBox, errorBox, readError, safetyStrip } from './parts.js?v=101';

function shell(body) {
    return `
        <div class="wrap">
            ${body}
        </div>`;
}

function goneRow(entry) {
    return `
        <article class="sl-row sl-gone">
            <span class="sl-photo is-empty" aria-hidden="true">${icon('package')}</span>
            <div class="sl-body">
                <p class="listing-title">${esc(entry.title || 'A listing')}</p>
                <p class="listing-meta">This one is no longer on the board — the shop took it down, or it was
                    removed. Anything you wrote down from it, like a phone number, is still yours.</p>
            </div>
            <div class="sl-actions">
                <button class="btn btn-sm" type="button" data-save="${esc(entry.id)}" data-title="${esc(entry.title || '')}">
                    ${icon('trash-2', { class: 'mk-ico-sm' })}Remove</button>
            </div>
        </article>`;
}

function liveRow(listing) {
    const photo = firstImage(listing);
    const shop = listing.marketplace_vendors || {};
    return `
        <article class="sl-row">
            <a class="sl-photo" href="/l/${esc(listing.id)}" aria-label="Open ${esc(listing.title)}">
                ${photo
                    ? `<img src="${esc(photo)}" alt="" loading="lazy">`
                    : `<span class="placeholder">${esc(shop.shop_name || listing.title || '').slice(0, 2).toUpperCase()}</span>`}
            </a>
            <div class="sl-body">
                <p class="listing-price">${esc(priceLabel(listing))}</p>
                <p class="listing-title">${esc(listing.title)}</p>
                <p class="listing-meta">${icon('store', { class: 'mk-ico-sm' })}${esc(shop.shop_name || 'KuikAR shop')}</p>
                <p class="listing-meta">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(place(listing))} · ${esc(timeAgo(listing.created_at))}</p>
            </div>
            <div class="sl-actions">
                <a class="btn btn-sm btn-primary" href="/l/${esc(listing.id)}">Open and contact the shop</a>
                <button class="btn btn-sm" type="button" data-save="${esc(listing.id)}" data-title="${esc(listing.title || '')}">
                    ${icon('trash-2', { class: 'mk-ico-sm' })}Remove</button>
            </div>
        </article>`;
}

export async function renderShortlist(page) {
    const kept = savedEntries();
    const onAccount = isAccountList();
    if (!kept.length) {
        page.innerHTML = shell(emptyBox(
            'Nothing kept yet',
            'Tap the bookmark on any listing and it waits here. KuikAR does not hold an item or take payment, so keeping one reserves nothing — it is a list for you to work from.',
            `<a class="btn btn-primary" href="/">Browse the board</a>${onAccount
                ? '' : ' <a class="btn" href="/join">Keep it on every device</a>'}`,
            'bookmark'
        ));
        return;
    }

    let rows;
    try {
        rows = await getListings(kept.map(entry => entry.id));
    } catch (error) {
        page.innerHTML = shell(errorBox(readError(error, 'The shortlist could not be read.')));
        return;
    }

    const byId = new Map(rows.map(row => [row.id, row]));
    const lines = kept.map(entry => {
        const listing = byId.get(entry.id);
        return listing && listing.status === 'live' ? liveRow(listing) : goneRow(entry);
    });
    const offBoard = kept.filter(entry => byId.get(entry.id)?.status !== 'live').length;
    // A write that could not reach the database leaves the disc flipped on this device only.
    // Saying so is the difference between a list and a promise.
    const unsynced = onAccount && savedSyncFailed()
        ? `<p class="notice notice-warn">${icon('triangle-alert', { class: 'mk-ico-sm' })}The last change did not
            reach your account, so this list may not match the one on another device. It is saved on this
            browser either way.</p>`
        : '';

    page.innerHTML = shell(`
        <h1>Your shortlist</h1>
        <p class="muted">${kept.length} ${kept.length === 1 ? 'thing' : 'things'} kept ${onAccount
            ? 'on your account, so they are here on any device you sign in to'
            : 'on this device'}${offBoard
            ? ` — ${offBoard} ${offBoard === 1 ? 'is' : 'are'} no longer on the board` : ''}.
            Nothing here is reserved and no shop is told: prices and stock move, so ask the shop before you travel.</p>
        ${onAccount ? '' : `<p class="small muted">${icon('user-plus', { class: 'mk-ico-sm' })}This list lives in this
            browser only. <a href="/join">Opening a KuikAR account</a> takes a minute, needs no approval, and the
            list follows you to any phone you sign in on.</p>`}
        ${unsynced}
        <div class="row-actions">
            <a class="btn btn-sm" href="/">Keep browsing</a>
            <button class="btn btn-sm btn-ghost" type="button" data-clear-shortlist>
                ${icon('trash-2', { class: 'mk-ico-sm' })}Clear the list</button>
        </div>
        <div class="sl-list">${lines.join('')}</div>
        ${safetyStrip()}`);
}
