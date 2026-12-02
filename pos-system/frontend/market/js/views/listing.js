// listing.js
// One listing, the shop behind it, and the enquiry form that reaches them.

import { getListing, getRelated, sendEnquiry, countView } from '../api.js?v=18';
import { parseImages, verifiedPill, errorBox, emptyBox, listingGrid } from './parts.js?v=18';
import { esc, priceLabel, place, timeAgo, initials } from '../format.js?v=18';

const CONDITION_LABELS = { new: 'New', used: 'Used', refurbished: 'Refurbished', any: 'Any condition' };

export async function renderListing(page, { id }) {
    page.innerHTML = '<div class="wrap"><div class="split"><div class="card">Loading the listing&hellip;</div></div></div>';

    let listing;
    try {
        listing = await getListing(id);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(error.message || 'This listing could not be loaded.')}</div>`;
        return;
    }

    if (!listing || listing.status !== 'live') {
        page.innerHTML = `<div class="wrap">${emptyBox('This listing is gone',
            'The shop has sold it, taken it down, or Kuikar has removed it. The shop may still have other things on.',
            '<a class="clay-btn clay-btn-primary" href="/">Back to the board</a>')}</div>`;
        return;
    }

    const shop = listing.marketplace_vendors || {};
    const images = parseImages(listing.images);
    const specs = [
        listing.kind === 'service' ? 'Service' : 'Goods',
        listing.kind === 'goods' && listing.condition ? CONDITION_LABELS[listing.condition] : null,
        listing.marketplace_categories?.name,
        place(listing),
        `${listing.views || 0} views`
    ].filter(Boolean);

    page.innerHTML = `
        <div class="wrap">
            <div class="split">
                <div>
                    <div class="gallery">
                        <div class="gallery-main" id="gallery-main">
                            ${images.length
                                ? `<img src="${esc(images[0])}" alt="">`
                                : `<span class="placeholder" style="font-size:64px;font-weight:900;color:rgba(38,51,50,.2)">${esc(initials(shop.shop_name || listing.title))}</span>`}
                        </div>
                        ${images.length > 1 ? `<div class="thumbs">
                            ${images.map((src, i) => `<button class="thumb${i === 0 ? ' is-active' : ''}" type="button" data-src="${esc(src)}" aria-label="Photo ${i + 1}"><img src="${esc(src)}" alt=""></button>`).join('')}
                        </div>` : ''}
                    </div>
                    <div class="card" style="margin-top: 20px;">
                        <h2>${esc(listing.title)}</h2>
                        <ul class="spec-list">${specs.map(s => `<li class="pill">${esc(s)}</li>`).join('')}</ul>
                        <div class="listing-description"></div>
                    </div>
                </div>

                <div>
                    <div class="card seller-card">
                        <p class="price-line">${esc(priceLabel(listing))}</p>
                        <h3>${esc(shop.shop_name || 'Kuikar shop')}</h3>
                        <p class="small muted">${verifiedPill()} <span class="pill">${esc(place(listing))}</span></p>
                        <p class="small muted">Posted ${esc(timeAgo(listing.created_at))}</p>
                        <dl>
                            <dt>Shop</dt><dd><a href="/shop/${esc(shop.shop_slug || '')}">See everything</a></dd>
                            <dt>Selling</dt><dd>${esc(listing.kind === 'service' ? 'a service' : 'goods')}</dd>
                        </dl>
                    </div>

                    <div class="card" style="margin-top: 20px;">
                        <h3>Ask about this</h3>
                        <p class="small muted">The shop gets your message in its dashboard and replies on the contact you leave. Nothing is paid here.</p>
                        <form id="enquiry-form" class="form-grid" autocomplete="on">
                            <label class="field">Your name
                                <input class="input" name="name" required maxlength="80" placeholder="Who is asking?">
                            </label>
                            <label class="field">Phone or email
                                <input class="input" name="contact" required maxlength="120" placeholder="How the shop reaches you">
                            </label>
                            <label class="field">Message
                                <textarea class="input box" name="message" maxlength="2000" placeholder="Is it available? Where is it? Can it be delivered?"></textarea>
                            </label>
                            <div class="honeypot" aria-hidden="true">
                                <label>Leave this empty<input type="text" name="company_website" tabindex="-1" autocomplete="off"></label>
                            </div>
                            <div class="form-actions">
                                <button class="clay-btn clay-btn-primary" type="submit">Send enquiry</button>
                                <span class="small muted" id="enquiry-state"></span>
                            </div>
                        </form>
                    </div>
                </div>
            </div>

            <div class="section-head"><h2>Others in this category</h2></div>
            <div id="related">${''}</div>
        </div>`;

    // The description is the one piece of vendor text that keeps its line
    // breaks, so it is written as escaped paragraphs rather than raw markup.
    const written = String(listing.description || '').trim();
    document.querySelector('.listing-description').innerHTML = written
        ? written.split(/\n{2,}/).map(par => `<p class="muted">${esc(par)}</p>`).join('')
        : '<p class="muted">The shop did not write anything more.</p>';

    document.querySelectorAll('.thumb').forEach(button => {
        button.addEventListener('click', () => {
            document.getElementById('gallery-main').innerHTML = `<img src="${esc(button.dataset.src)}" alt="">`;
            document.querySelectorAll('.thumb').forEach(other => other.classList.toggle('is-active', other === button));
        });
    });

    const form = document.getElementById('enquiry-form');
    const state = document.getElementById('enquiry-state');
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = new FormData(form);
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Sending...';
        try {
            await sendEnquiry({
                listing_id: listing.id,
                name: fields.get('name'),
                contact: fields.get('contact'),
                message: fields.get('message'),
                company_website: fields.get('company_website')
            });
            form.innerHTML = '<div class="notice notice-teal">Sent. The shop can see your message and will reply on the contact you left.</div>';
        } catch (error) {
            state.textContent = '';
            button.disabled = false;
            form.insertAdjacentHTML('afterbegin', errorBox(error.message || 'Your message was not sent.'));
        }
    });

    countView(listing.id);

    try {
        const related = await getRelated(listing);
        document.getElementById('related').innerHTML = related.length
            ? listingGrid(related)
            : '<p class="muted">No other listing sits in this category yet.</p>';
    } catch {
        // Related listings are a nicety; the page is complete without them.
    }
}
