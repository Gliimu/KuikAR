// enquiries.js
// The archive of what buyers left before chat existed. A stranger can no longer
// write to a shop — the ask door is chat, and chat needs an account on both
// sides — so nothing new lands here. The shop still reads and closes what is in
// it, because a buyer who was promised an answer here may still be waiting for one.

import { loadEnquiries, markEnquiry } from '../api.js?v=139';
import { esc, timeAgo } from '../format.js?v=139';
import { tabs } from './tabs.js?v=139';
import { emptyBox, waNumber } from './parts.js?v=139';
import { icon } from '../icons.js?v=139';

const STATUS_PILLS = {
    new: `<span class="pill pill-service">${icon('inbox', { class: 'mk-ico-sm' })}New</span>`,
    read: `<span class="pill pill-live">${icon('clock', { class: 'mk-ico-sm' })}Waiting on you</span>`,
    closed: `<span class="pill">${icon('check', { class: 'mk-ico-sm' })}Closed</span>`
};

/* Reaching the buyer is the whole point of the inbox, so the door is a button,
   not a string to copy out. Email gets a mail draft; a phone gets a call and a
   WhatsApp chat, both on the number the buyer left. */
function contactActions(contact) {
    const raw = String(contact || '').trim();
    if (!raw) return '';
    if (raw.includes('@')) {
        return `<a class="btn btn-sm btn-accent" href="mailto:${esc(raw)}">${icon('mail', { class: 'mk-ico-sm' })}Email</a>`;
    }
    const digits = raw.replace(/[^0-9+]/g, '');
    return `
        <a class="btn btn-sm btn-accent" href="tel:${esc(digits)}">${icon('phone', { class: 'mk-ico-sm' })}Call</a>
        <a class="btn btn-sm" href="https://wa.me/${esc(waNumber(raw))}" target="_blank" rel="noopener">${icon('message-square', { class: 'mk-ico-sm' })}WhatsApp</a>`;
}

export async function renderEnquiries(page, { vendor, query }) {
    const filter = query.get('status') || 'all';

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Past enquiries</h1>
                <p class="muted">Buyers now message the shop inside KuikAR Market instead of leaving a note here, so
                    nothing new arrives. What is listed is everything a buyer left while this was the door — reply on
                    the contact they gave.</p>
            </div>
            ${tabs('enquiries')}
            <p class="small muted" id="enq-count"></p>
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

            document.getElementById('enq-count').textContent = all.length
                ? `${all.length} enquiry${all.length === 1 ? '' : 's'} in total${fresh ? `, ${fresh} still new.` : '.'}`
                : '';

            if (!rows.length) {
                target.innerHTML = emptyBox(
                    all.length ? 'Nothing in this filter' : 'Nothing here yet',
                    all.length ? 'Use the chips above to see the rest.'
                        : 'Buyers reach the shop through Shop chat now. This list is only what arrived while an enquiry form was the door.',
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
                            ${contactActions(item.buyer_contact)}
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
