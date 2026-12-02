// dashboard.js
// The vendor's own shelf: what is posted, what it cost in views, and the
// buttons that change it.

import { loadVendorListings, setListingStatus, removeListing } from '../api.js?v=18';
import { go } from '../nav.js?v=18';
import { esc, priceLabel, place, timeAgo } from '../format.js?v=18';
import { tabs } from './tabs.js?v=18';

const STATUS_PILLS = {
    live: '<span class="pill pill-new">On the board</span>',
    sold: '<span class="pill pill-sold">Marked sold</span>',
    removed: '<span class="pill">Taken down</span>'
};

export async function renderDashboard(page, { vendor }) {
    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${esc(vendor.shop_name)}</h1>
                <p class="muted">Everything you post appears on the board at once. Buyers cannot see a listing you
                    have marked sold or taken down.</p>
            </div>
            ${tabs('listings')}
            <div class="section-head">
                <h2>Your listings</h2>
                <a class="clay-btn clay-btn-sm clay-btn-primary" href="/dashboard/new">Post something new</a>
            </div>
            <div id="listing-rows" class="rows"><p class="muted">Loading&hellip;</p></div>
        </div>`;

    const target = document.getElementById('listing-rows');

    async function refresh() {
        try {
            const listings = await loadVendorListings(vendor.id);
            if (!listings.length) {
                target.innerHTML = `
                    <div class="empty">
                        <h3>Nothing posted yet</h3>
                        <p>Post your first good or service and it appears on the marketplace immediately.</p>
                        <a class="clay-btn clay-btn-primary" href="/dashboard/new">Post something new</a>
                    </div>`;
                return;
            }

            target.innerHTML = listings.map(item => `
                <div class="row" data-id="${esc(item.id)}">
                    <div class="row-main">
                        <p class="row-title">${esc(item.title)}</p>
                        <p class="row-sub">${esc(priceLabel(item))} &middot; ${esc(place(item))} &middot; ${esc(timeAgo(item.created_at))} &middot; ${item.views || 0} views</p>
                    </div>
                    <div>${STATUS_PILLS[item.status] || ''}</div>
                    <div class="row-actions">
                        <a class="clay-btn clay-btn-sm" href="/dashboard/edit/${esc(item.id)}">Edit</a>
                        ${item.status === 'live'
                            ? `<button class="clay-btn clay-btn-sm" type="button" data-act="sold">Mark sold</button>
                               <button class="clay-btn clay-btn-sm clay-btn-ghost" type="button" data-act="down">Take down</button>`
                            : `<button class="clay-btn clay-btn-sm clay-btn-teal" type="button" data-act="live">Put back</button>`}
                        <a class="clay-btn clay-btn-sm clay-btn-ghost" href="/l/${esc(item.id)}" data-reload>View</a>
                        <button class="clay-btn clay-btn-sm clay-btn-ghost" type="button" data-act="delete">Delete</button>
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
