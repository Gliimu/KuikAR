// enquiries.js
// What buyers left, in one list. Nothing is answered inside the marketplace:
// the shop replies on the phone or email the buyer left, and this inbox is the
// record that it happened.

import { loadEnquiries, markEnquiry } from '../api.js?v=102';
import { esc, timeAgo } from '../format.js?v=102';
import { tabs } from './tabs.js?v=102';
import { emptyBox } from './parts.js?v=102';
import { icon } from '../icons.js?v=102';

const STATUS_PILLS = {
    new: `<span class="pill pill-service">${icon('inbox', { class: 'mk-ico-sm' })}New</span>`,
    read: `<span class="pill pill-live">${icon('clock', { class: 'mk-ico-sm' })}Waiting on you</span>`,
    closed: `<span class="pill">${icon('check', { class: 'mk-ico-sm' })}Closed</span>`
};

export async function renderEnquiries(page, { vendor, query }) {
    const filter = query.get('status') || 'all';

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Buyer enquiries</h1>
                <p class="muted">Reply on the contact the buyer left. Closing an enquiry only keeps your own list tidy.</p>
            </div>
            ${tabs('enquiries')}
            <nav class="chips" id="enquiry-filter">
                ${['all', 'new', 'read', 'closed'].map(key => `<a class="chip${key === filter ? ' is-active' : ''}"
                    href="/dashboard/enquiries${key === 'all' ? '' : `?status=${key}`}">${key === 'all' ? 'Everything' : key}</a>`).join('')}
            </nav>
            <div id="enquiry-rows" class="rows"><p class="muted">Loading&hellip;</p></div>
        </div>`;

    const target = document.getElementById('enquiry-rows');

    async function refresh() {
        try {
            const all = await loadEnquiries(vendor.id);
            const rows = filter === 'all' ? all : all.filter(item => item.status === filter);
            const fresh = all.filter(item => item.status === 'new').length;

            document.querySelector('.page-head p').textContent = all.length
                ? `${all.length} enquiry${all.length === 1 ? '' : 's'} in total${fresh ? `, ${fresh} still new.` : '.'}`
                : 'Reply on the contact the buyer left. Closing an enquiry only keeps your own list tidy.';

            if (!rows.length) {
                target.innerHTML = emptyBox(
                    all.length ? 'Nothing in this filter' : 'No enquiries yet',
                    all.length ? 'Use the chips above to see the rest.' : 'When a buyer sends a message on one of your listings it lands here.',
                    '', 'inbox');
                return;
            }

            target.innerHTML = rows.map(item => {
                const listing = item.marketplace_listings;
                const glyph = /@/.test(item.buyer_contact || '') ? 'mail' : 'phone';
                const contact = /@/.test(item.buyer_contact || '')
                    ? `<a href="mailto:${esc(item.buyer_contact)}">${esc(item.buyer_contact)}</a>`
                    : `<a href="tel:${esc(String(item.buyer_contact).replace(/[^0-9+]/g, ''))}">${esc(item.buyer_contact)}</a>`;
                return `
                    <div class="row enquiry" data-id="${esc(item.id)}">
                        <div class="enquiry-body">
                            <p class="row-title">${esc(item.buyer_name)} &middot; ${icon(glyph, { class: 'mk-ico-sm' })}${contact}</p>
                            <p class="row-sub">${listing ? `On <a href="/l/${esc(listing.id)}">${esc(listing.title)}</a> &middot; ` : 'About a listing you have since deleted &middot; '}${esc(timeAgo(item.created_at))}</p>
                            <p class="enquiry-text">${esc(item.message || 'No message written.')}</p>
                            ${item.vendor_reply ? `<p class="enquiry-text muted">Your note: ${esc(item.vendor_reply)}</p>` : ''}
                        </div>
                        <div>${STATUS_PILLS[item.status] || ''}</div>
                        <div class="row-actions">
                            ${item.status === 'new' ? `<button class="btn btn-sm" type="button" data-act="read">${icon('check', { class: 'mk-ico-sm' })}Mark read</button>` : ''}
                            ${item.status !== 'closed'
                                ? `<button class="btn btn-sm btn-ghost" type="button" data-act="close">${icon('x', { class: 'mk-ico-sm' })}Close</button>`
                                : `<button class="btn btn-sm btn-accent" type="button" data-act="read">${icon('inbox', { class: 'mk-ico-sm' })}Reopen</button>`}
                        </div>
                    </div>`;
            }).join('');

            target.querySelectorAll('.row').forEach(row => {
                const id = row.dataset.id;
                row.querySelectorAll('[data-act]').forEach(button => {
                    button.addEventListener('click', async () => {
                        const act = button.dataset.act;
                        button.disabled = true;
                        const patch = act === 'close'
                            ? { status: 'closed', vendor_reply: window.prompt('Anything to record about this one? (optional)') || '' }
                            : { status: 'read' };
                        try {
                            await markEnquiry(id, vendor.id, patch);
                            await refresh();
                        } catch (error) {
                            button.disabled = false;
                            row.insertAdjacentHTML('afterend',
                                `<div class="notice notice-warn">${esc(error.message || 'That change did not save.')}</div>`);
                        }
                    });
                });
            });
        } catch (error) {
            target.innerHTML = `<div class="notice notice-warn">${esc(error.message || 'The enquiries could not be loaded.')}</div>`;
        }
    }

    await refresh();
}
