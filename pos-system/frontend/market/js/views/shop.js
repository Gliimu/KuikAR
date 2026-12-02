// shop.js
// A vendor's own page on the board.

import { getShop } from '../api.js?v=19';
import { listingGrid, verifiedPill, errorBox, emptyBox, safetyStrip } from './parts.js?v=19';
import { esc, initials } from '../format.js?v=19';
import { icon } from '../icons.js?v=19';

export async function renderShop(page, { slug }) {
    page.innerHTML = '<div class="wrap"><div class="card">Loading the shop&hellip;</div></div>';

    let shop;
    try {
        shop = await getShop(slug);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(error.message || 'This shop could not be loaded.')}</div>`;
        return;
    }

    if (!shop) {
        page.innerHTML = `<div class="wrap">${emptyBox('No shop at this address',
            'The shop may have closed, or the link may have a spelling mistake in it.',
            '<a class="clay-btn clay-btn-primary" href="/">Back to the board</a>')}</div>`;
        return;
    }

    const { vendor, listings } = shop;
    const town = [vendor.city, vendor.state].filter(Boolean).join(', ');

    page.innerHTML = `
        <div class="wrap">
            <div class="card" style="display: flex; gap: 20px; align-items: center; flex-wrap: wrap;">
                ${vendor.logo_url
                    ? `<img src="${esc(vendor.logo_url)}" alt="" width="76" height="76" style="border-radius: 22px; box-shadow: var(--shadow-soft);">`
                    : `<span style="display:grid;place-items:center;width:76px;height:76px;border-radius:22px;box-shadow:var(--shadow-soft);font-weight:900;font-size:26px;color:var(--ink-faint);background:var(--surface)">${esc(initials(vendor.shop_name))}</span>`}
                <div style="flex:1 1 260px;">
                    <h1 style="font-size: clamp(24px, 4vw, 34px);">${esc(vendor.shop_name)}</h1>
                    <p class="small muted">${verifiedPill()}${town ? ` <span class="pill">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(town)}</span>` : ''}${vendor.category ? ` <span class="pill">${icon('tag', { class: 'mk-ico-sm' })}${esc(vendor.category)}</span>` : ''}</p>
                    <p class="muted">${esc(vendor.description || 'This shop has not written a description yet.')}</p>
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
}
