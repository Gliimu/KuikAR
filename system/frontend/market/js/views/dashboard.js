// dashboard.js
// The vendor's own shelf: what is posted, what it cost in views, and the
// buttons that change it.

import { loadVendorListings, loadEnquiries, setListingStatus, removeListing } from '../api.js?v=123';
import { getPlan } from '../plan.js?v=123';
import { go } from '../nav.js?v=123';
import { esc, priceLabel, place, timeAgo } from '../format.js?v=123';
import { tabs } from './tabs.js?v=123';
import { emptyBox } from './parts.js?v=123';
import { icon } from '../icons.js?v=123';
import { discardListingVideo } from '../upload.js?v=123';
import { isVideoUrl } from '../player.js?v=123';

// A row says how much a listing carries, because "3 photos + video" is what
// tells a shop at a glance whether the media it meant to attach is there.
function mediaLine(item) {
    const images = Array.isArray(item.images) ? item.images : [];
    const photos = images.filter(url => !isVideoUrl(url)).length;
    const clip = !!item.video_url || images.some(isVideoUrl);
    const photoWord = `${photos} photo${photos === 1 ? '' : 's'}`;
    return clip ? `${photoWord} + video` : photoWord;
}

const STATUS_PILLS = {
    live: `<span class="pill pill-live">${icon('check', { class: 'mk-ico-sm' })}On the board</span>`,
    sold: `<span class="pill pill-sold">${icon('box', { class: 'mk-ico-sm' })}Marked sold</span>`,
    removed: `<span class="pill">${icon('eye-off', { class: 'mk-ico-sm' })}Taken down</span>`
};

export async function renderDashboard(page, { vendor }) {
    const needsCheck = vendor.identity_status !== 'verified' && vendor.identity_status !== 'unknown';
    // The plan read is the badge's source, never a gate: a failure here must
    // not keep a shop out of its own shelf.
    const plan = await getPlan().catch(() => null);
    const planLine = plan
        ? (plan.plan === 'pro'
            ? `<span class="pill pill-verified">Pro until ${esc(new Date(plan.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))}</span>`
            : `<span class="pill">Free — up to ${plan.limits.free_photos} photos a listing</span>`)
        : '';
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(vendor.shop_name)} ${planLine}</h1>
                <p class="muted">Everything you post appears on the board at once. Buyers cannot see a listing you
                    have marked sold or taken down.</p>
                <p><a class="btn btn-sm" href="/shop/${esc(vendor.shop_slug)}">${icon('external-link', { class: 'mk-ico-sm' })}View your shop</a>
                   <a class="btn btn-sm" href="/dashboard/plan">${icon('banknote', { class: 'mk-ico-sm' })}${plan && plan.plan === 'pro' ? 'Your plan' : 'Upgrade to Pro'}</a></p>
            </div>
            <div id="dash-stats" class="dash-stats"></div>
            ${tabs('listings')}
            ${needsCheck ? `
                <div class="notice notice-warn">
                    ${icon('shield-check', { class: 'mk-ico-sm' })}
                    ${vendor.identity_status === 'pending'
                        ? 'Your identity check is with us. Posting opens the moment it passes.'
                        : 'Your shop is live, but posting waits on one identity check. It takes a name, an identity number and a selfie.'}
                    <a class="btn btn-sm" href="/dashboard/verify" style="margin-left: 10px;">${icon('shield-check', { class: 'mk-ico-sm' })}${vendor.identity_status === 'pending' ? 'See the check' : 'Verify identity'}</a>
                </div>` : ''}
            <div class="notice notice-trust">
                ${icon('shield-check', { class: 'mk-ico-sm' })}
                KuikAR never holds a buyer's money: they pay you when they collect or receive the item, by
                transfer with the receipt attached, or through your own Paystack link. Keep every order's
                payment on that footing — a shop that asks for a deposit before the buyer has seen the item
                is the one buyers walk away from.
            </div>
            <div class="section-head">
                <h2>Your listings</h2>
                <a class="btn btn-sm btn-primary" href="/dashboard/new">${icon('plus', { class: 'mk-ico-sm' })}Post something new</a>
            </div>
            <div id="listing-rows" class="rows"><p class="muted">Loading&hellip;</p></div>
        </div>`;

    const target = document.getElementById('listing-rows');
    const stats = document.getElementById('dash-stats');

    async function refresh() {
        try {
            // The enquiry read only decorates the rows; losing it must not cost
            // the shop its listing controls.
            const [listings, enquiries] = await Promise.all([
                loadVendorListings(vendor.id),
                loadEnquiries(vendor.id).catch(() => [])
            ]);
            const byId = new Map(listings.map(item => [item.id, item]));

            const counts = new Map();
            let fresh = 0;
            for (const enquiry of enquiries) {
                if (!enquiry.listing_id) continue;
                const at = counts.get(enquiry.listing_id) || { total: 0, fresh: 0 };
                at.total += 1;
                if (enquiry.status === 'new') { at.fresh += 1; fresh += 1; }
                counts.set(enquiry.listing_id, at);
            }
            const enquiryLine = id => {
                const at = counts.get(id);
                if (!at) return 'no enquiries';
                return `${at.total} enquir${at.total === 1 ? 'y' : 'ies'}${at.fresh ? ` (${at.fresh} new)` : ''}`;
            };

            const live = listings.filter(item => item.status === 'live').length;
            const views = listings.reduce((sum, item) => sum + (item.views || 0), 0);
            stats.innerHTML = `
                <span class="pill pill-live">${icon('check', { class: 'mk-ico-sm' })}${live} live</span>
                <span class="pill">${icon('eye', { class: 'mk-ico-sm' })}${views.toLocaleString('en-GB')} views</span>
                <a class="pill${fresh ? ' pill-verified' : ''}" href="/dashboard/enquiries${fresh ? '?status=new' : ''}">${icon('inbox', { class: 'mk-ico-sm' })}${fresh ? `${fresh} new enquir${fresh === 1 ? 'y' : 'ies'}` : 'No new enquiries'}</a>`;

            if (!listings.length) {
                target.innerHTML = emptyBox('Nothing posted yet',
                    'Post your first good or service and it appears on the market immediately.',
                    '<a class="btn btn-primary" href="/dashboard/new">Post something new</a>', 'package');
                return;
            }

            target.innerHTML = listings.map(item => `
                <div class="row" data-id="${esc(item.id)}">
                    <div class="row-main">
                        <p class="row-title">${esc(item.title)}</p>
                        <p class="row-sub">${esc(priceLabel(item))} &middot; ${esc(mediaLine(item))} &middot; ${esc(place(item))} &middot; ${esc(timeAgo(item.created_at))} &middot; ${item.views || 0} views &middot; ${esc(enquiryLine(item.id))}</p>
                    </div>
                    <div>${STATUS_PILLS[item.status] || ''}</div>
                    <div class="row-actions">
                        <a class="btn btn-sm" href="/dashboard/edit/${esc(item.id)}">${icon('pencil', { class: 'mk-ico-sm' })}Edit</a>
                        ${item.status === 'live'
                            ? `<button class="btn btn-sm" type="button" data-act="sold">${icon('check', { class: 'mk-ico-sm' })}Mark sold</button>
                               <button class="btn btn-sm btn-ghost" type="button" data-act="removed">${icon('eye-off', { class: 'mk-ico-sm' })}Take down</button>`
                            : `<button class="btn btn-sm btn-accent" type="button" data-act="live">${icon('check', { class: 'mk-ico-sm' })}Put back</button>`}
                        <a class="btn btn-sm btn-ghost" href="/l/${esc(item.id)}" data-reload>${icon('external-link', { class: 'mk-ico-sm' })}View</a>
                        <button class="btn btn-sm btn-ghost" type="button" data-act="delete">${icon('trash-2', { class: 'mk-ico-sm' })}Delete</button>
                    </div>
                </div>`).join('');

            target.querySelectorAll('.row').forEach(row => {
                const id = row.dataset.id;
                row.querySelectorAll('[data-act]').forEach(button => {
                    button.addEventListener('click', async () => {
                        const act = button.dataset.act;
                        button.disabled = true;
                        try {
                            if (act === 'delete') {
                                if (!window.confirm('Delete this listing? Buyer enquiries already sent stay in your inbox.')) {
                                    button.disabled = false;
                                    return;
                                }
                                await removeListing(id, vendor.id);
                                // The row is gone from the board, so any clip it
                                // carried is nobody's; storage cleanup is best-effort.
                                const gone = byId.get(id);
                                if (gone) {
                                    const clips = new Set(
                                        (Array.isArray(gone.images) ? gone.images : []).filter(isVideoUrl));
                                    if (gone.video_url) clips.add(gone.video_url);
                                    clips.forEach(url => discardListingVideo(url));
                                }
                            } else {
                                await setListingStatus(id, vendor.id, act);
                            }
                            await refresh();
                        } catch (error) {
                            button.disabled = false;
                            go('/dashboard');
                            page.insertAdjacentHTML('afterbegin',
                                `<div class="wrap"><div class="notice notice-warn">${esc(error.message || 'That change did not save.')}</div></div>`);
                        }
                    });
                });
            });
        } catch (error) {
            target.innerHTML = `<div class="notice notice-warn">${esc(error.message || 'Your listings could not be loaded.')}</div>`;
        }
    }

    await refresh();
}
