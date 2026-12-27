// dashboard.js
// The vendor's own shelf: what is posted, what it cost in views, and the
// buttons that change it.

import { loadVendorListings, chatSummary, setListingStatus, removeListing } from '../api.js?v=162';
import { getPlan } from '../plan.js?v=162';
import { go } from '../nav.js?v=162';
import { esc, priceLabel, place, timeAgo } from '../format.js?v=162';
import { tabs } from './tabs.js?v=162';
import { emptyBox } from './parts.js?v=162';
import { icon } from '../icons.js?v=162';
import { discardListingVideo } from '../upload.js?v=162';
import { isVideoUrl } from '../player.js?v=162';
import { shareDoor, shareUrl, wireShare } from '../share.js?v=162';

// A row says how much a listing carries, because "3 photos + video" is what
// tells a shop at a glance whether the media it meant to attach is there.
function mediaLine(item) {
    const images = Array.isArray(item.images) ? item.images : [];
    const photos = images.filter(url => !isVideoUrl(url)).length;
    const clip = !!item.video_url || images.some(isVideoUrl);
    const photoWord = `${photos} photo${photos === 1 ? '' : 's'}`;
    return clip ? `${photoWord} + video` : photoWord;
}

// The badge says what a free shop may still do, because migration 055 closes posting after a shop's first
// week and keeps one post back for a week it never used. A plan read without those marks — the file has not
// run yet — keeps the plain wording rather than inventing a date.
function freePill(plan) {
    if (!plan.free_closes_at) return `Free — up to ${plan.photos} photos a listing`;
    if (plan.free_days_left) {
        return `Free — ${plan.photos} photos a listing, ${plan.free_days_left} day${plan.free_days_left === 1 ? '' : 's'} left to post`;
    }
    return plan.free_posted ? 'Free — posting week over' : 'Free — one post left';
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
        ? (plan.plan === 'free'
            ? `<span class="pill">${freePill(plan)}</span>`
            : `<span class="pill pill-verified">${esc(plan.name)} until ${esc(new Date(plan.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }))}</span>`)
        : '';
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(vendor.shop_name)} ${planLine}</h1>
                <p class="muted">Everything you post appears on the board at once. Buyers cannot see a listing you
                    have marked sold or taken down.</p>
                <p><a class="btn btn-sm" href="/shop/${esc(vendor.shop_slug)}">${icon('external-link', { class: 'mk-ico-sm' })}View your shop</a>
                   ${shareDoor({
                       url: shareUrl(`/shop/${vendor.shop_slug}`),
                       title: `${vendor.shop_name} on KuikAR Market`,
                       label: 'Share your shop'
                   })}
                   <a class="btn btn-sm" href="/dashboard/plan">${icon('banknote', { class: 'mk-ico-sm' })}${plan && plan.plan !== 'free' ? 'Your plan' : 'Upgrade your shop'}</a></p>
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
    wireShare(page);

    async function refresh() {
        try {
            // The chat read only decorates the rows; losing it must not cost the
            // shop its listing controls.
            const [listings, chats] = await Promise.all([
                loadVendorListings(vendor.id),
                chatSummary(vendor.id).catch(() => ({ threads: 0, waiting: 0, perListing: new Map() }))
            ]);
            const byId = new Map(listings.map(item => [item.id, item]));

            const chatLine = id => {
                const n = chats.perListing.get(id) || 0;
                return n ? `${n} chat${n === 1 ? '' : 's'}` : 'no chats yet';
            };

            const live = listings.filter(item => item.status === 'live').length;
            const views = listings.reduce((sum, item) => sum + (item.views || 0), 0);
            stats.innerHTML = `
                <span class="pill pill-live">${icon('check', { class: 'mk-ico-sm' })}${live} live</span>
                <span class="pill">${icon('eye', { class: 'mk-ico-sm' })}${views.toLocaleString('en-GB')} views</span>
                <a class="pill${chats.waiting ? ' pill-verified' : ''}" href="/dashboard/chats">${icon('message-square', { class: 'mk-ico-sm' })}${chats.waiting ? `${chats.waiting} chat${chats.waiting === 1 ? '' : 's'} waiting on you` : chats.threads ? 'No unanswered chats' : 'No buyer chats yet'}</a>
                <a class="pill" href="/dashboard/orders">${icon('truck', { class: 'mk-ico-sm' })}Orders</a>`;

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
                        <p class="row-sub">${esc(priceLabel(item))} &middot; ${esc(mediaLine(item))} &middot; ${esc(place(item))} &middot; ${esc(timeAgo(item.created_at))} &middot; ${item.views || 0} views &middot; ${esc(chatLine(item.id))}</p>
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
                                if (!window.confirm('Delete this listing? Chats about it stay in your shop chat.')) {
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
