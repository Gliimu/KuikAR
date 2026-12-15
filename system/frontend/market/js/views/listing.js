// listing.js
// One listing, the shop behind it, and the enquiry form that reaches them.

import { getListing, getRelated, sendEnquiry, countView, openChat } from '../api.js?v=129';
import { parseImages, shopPill, isSample, sampleNote, reportButton, errorBox, readError, emptyBox, listingGrid, keepRow } from './parts.js?v=129';
import { esc, priceLabel, place, timeAgo, initials, moneyNote, moneyPlain } from '../format.js?v=129';
import { icon } from '../icons.js?v=129';
import { go } from '../nav.js?v=129';
import { videoPlayerMarkup, initVideoPlayers, videoSrc, isVideoUrl } from '../player.js?v=129';

const CONDITION_LABELS = { new: 'New', used: 'Used', refurbished: 'Refurbished', any: 'Any condition' };

export async function renderListing(page, { id, account }) {
    page.innerHTML = '<div class="wrap"><div class="split"><div class="card">Loading the listing&hellip;</div></div></div>';

    let listing;
    try {
        listing = await getListing(id);
    } catch (error) {
        page.innerHTML = `<div class="wrap">${errorBox(readError(error, 'This listing could not be loaded.'))}</div>`;
        return;
    }

    if (!listing || listing.status !== 'live') {
        page.innerHTML = `<div class="wrap">${emptyBox('This listing is gone',
            'The shop has sold it, taken it down, or KuikAR has removed it. The shop may still have other things on.',
            '<a class="btn btn-primary" href="/">Back to the board</a>', 'box')}</div>`;
        return;
    }

    const shop = listing.marketplace_vendors || {};
    // Photos and the video live in one ordered list, so a video can sit first
    // or between photos rather than always at the end. Rows saved while the
    // video had a column of its own join the gallery here.
    const media = parseImages(listing.images);
    if (listing.video_url && !media.some(url => videoSrc(url) === videoSrc(listing.video_url))) {
        media.push(listing.video_url);
    }
    const poster = media.find(url => !isVideoUrl(url)) || '';
    const specs = [
        { glyph: listing.kind === 'service' ? 'wrench' : 'package', text: listing.kind === 'service' ? 'Service' : 'Goods' },
        listing.kind === 'goods' && listing.condition
            ? { glyph: 'badge-check', text: CONDITION_LABELS[listing.condition] } : null,
        listing.marketplace_categories?.name ? { glyph: 'tag', text: listing.marketplace_categories.name } : null,
        { glyph: 'map-pin', text: place(listing) },
        { glyph: 'clock', text: `Posted ${timeAgo(listing.created_at)}` },
        { glyph: 'eye', text: `${listing.views || 0} views` }
    ].filter(Boolean);
    // Printed only when the reader has asked to read prices in another money.
    const alt = moneyPlain(listing);
    const demo = isSample(shop);
    const report = reportButton({
        listingId: listing.id,
        listingTitle: listing.title,
        shopSlug: shop.shop_slug || '',
        shopName: shop.shop_name || ''
    });

    page.innerHTML = `
        <div class="wrap">
            <div class="split">
                <div>
                    <div class="gallery">
                        <div class="gallery-stage">
                            <div class="gallery-main" id="gallery-main">
                                ${media.length
                                    ? media.map((url, i) => `
                                        <div class="gallery-slide" data-slide="${i}"${i ? ' hidden' : ''}>
                                            ${isVideoUrl(url)
                                                ? videoPlayerMarkup({ src: videoSrc(url), poster, label: listing.title })
                                                : `<img src="${esc(url)}" alt="">`}
                                        </div>`).join('')
                                    : `<span class="placeholder">${esc(initials(shop.shop_name || listing.title))}</span>
                                       <span class="no-photo">${icon('camera', { class: 'mk-ico-sm' })}The shop did not add a photo</span>`}
                            </div>
                            ${media.length > 1 ? `
                                <button class="gallery-nav prev" type="button" data-step="-1" aria-label="Previous photo or video">${icon('arrow-left')}</button>
                                <button class="gallery-nav next" type="button" data-step="1" aria-label="Next photo or video">${icon('arrow-right')}</button>
                                <span class="gallery-count" id="gallery-count">1 / ${media.length}</span>` : ''}
                        </div>
                        ${media.length > 1 ? `<div class="thumbs">
                            ${media.map((url, i) => isVideoUrl(url)
                                ? `<button class="thumb is-video${i === 0 ? ' is-active' : ''}" type="button" data-index="${i}" aria-label="Video">
                                       ${poster ? `<img src="${esc(poster)}" alt="">` : ''}
                                       <span class="thumb-play">${icon('play', { fill: 'currentColor' })}</span>
                                   </button>`
                                : `<button class="thumb${i === 0 ? ' is-active' : ''}" type="button" data-index="${i}" aria-label="Photo ${i + 1}"><img src="${esc(url)}" alt=""></button>`).join('')}
                        </div>` : ''}
                    </div>
                    <div class="card">
                        <h2>${esc(listing.title)}</h2>
                        <ul class="spec-list">${specs.map(s => `<li class="pill">${icon(s.glyph, { class: 'mk-ico-sm' })}${esc(s.text)}</li>`).join('')}</ul>
                        <div class="listing-description"></div>
                    </div>
                </div>

                <div>
                    <div class="card seller-card">
                        <p class="price-line"${moneyNote(listing.price) ? ` title="${esc(moneyNote(listing.price))}"` : ''}>${esc(priceLabel(listing))}</p>
                        ${alt ? `<p class="price-alt small muted">${icon('banknote', { class: 'mk-ico-sm' })}${esc(alt)}</p>` : ''}
                        ${!demo && listing.price_type === 'fixed' && Number(listing.price) > 0
                            ? `<p><a class="btn btn-primary" href="/checkout/${esc(listing.id)}">${icon('shopping-bag', { class: 'mk-ico-sm' })}Buy now — pay when you receive it</a></p>`
                            : ''}
                        ${!demo ? `<p><button class="btn" type="button" id="chat-open">${icon('message-square', { class: 'mk-ico-sm' })}Message the shop</button></p>
                        <p class="small muted" id="chat-open-state"></p>` : ''}
                        <h3>${esc(shop.shop_name || 'KuikAR shop')}</h3>
                        <p class="small muted">${shopPill(shop)} <span class="pill">${icon('map-pin', { class: 'mk-ico-sm' })}${esc(place(listing))}</span></p>
                        <p class="small muted">Posted ${esc(timeAgo(listing.created_at))}</p>
                        <dl>
                            <dt>Shop</dt><dd><a href="/shop/${esc(shop.shop_slug || '')}">${icon('store', { class: 'mk-ico-sm' })}See everything</a></dd>
                            <dt>Selling</dt><dd>${esc(listing.kind === 'service' ? 'a service' : 'goods')}</dd>
                        </dl>
                        ${keepRow(listing)}
                        <p class="report-line">${report}</p>
                    </div>

                    ${demo ? `
                    <div class="card">
                        <h3>${icon('info')}About this listing</h3>
                        ${sampleNote()}
                        <p class="small muted">The board has a few of these while real shops are still
                            arriving, so there is no enquiry form on this page: nobody is behind it to
                            read a message. Every other part of the page is exactly what a shop's own
                            listing looks like.</p>
                    </div>` : `
                    <div class="card">
                        <h3>${icon('message-square')}Ask about this</h3>
                        <p class="small muted">The shop gets your message in its dashboard and replies on the contact you leave.</p>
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
                            <div class="notice notice-warn">
                                ${icon('triangle-alert', { class: 'mk-ico-sm' })}
                                <strong>Pay only after you have seen it.</strong> KuikAR never collects money for a
                                listing, so anyone asking you to send a deposit, a delivery charge or a release fee
                                first is not us.
                            </div>
                            <div class="form-actions">
                                <button class="btn btn-primary" type="submit">${icon('send', { class: 'mk-ico-sm' })}Send enquiry</button>
                                <span class="small muted" id="enquiry-state"></span>
                            </div>
                        </form>
                    </div>`}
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

    // One gallery for every kind of media: the arrows and the thumbs move
    // through the seller's own order, and leaving a video pauses it.
    const slides = [...document.querySelectorAll('[data-slide]')];
    const thumbs = [...document.querySelectorAll('.thumb[data-index]')];
    const counter = document.getElementById('gallery-count');
    let shown = 0;
    function showSlide(index) {
        shown = (index + slides.length) % slides.length;
        slides.forEach((slide, i) => {
            slide.hidden = i !== shown;
            if (i !== shown) slide.querySelector('video')?.pause();
        });
        thumbs.forEach((thumb, i) => thumb.classList.toggle('is-active', i === shown));
        if (counter) counter.textContent = `${shown + 1} / ${slides.length}`;
    }
    thumbs.forEach(thumb => thumb.addEventListener('click', () => showSlide(Number(thumb.dataset.index))));
    document.querySelectorAll('[data-step]').forEach(button => {
        button.addEventListener('click', () => showSlide(shown + Number(button.dataset.step)));
    });

    initVideoPlayers(page);

    const form = document.getElementById('enquiry-form');
    const state = document.getElementById('enquiry-state');
    // An example listing has no form: there is no shop to receive the message.
    form?.addEventListener('submit', async event => {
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
            form.innerHTML = `<div class="notice notice-trust">${icon('check', { class: 'mk-ico-sm' })}Sent. The shop can see your message and will reply on the contact you left.</div>`;
        } catch (error) {
            state.textContent = '';
            button.disabled = false;
            form.insertAdjacentHTML('afterbegin', errorBox(error.message || 'Your message was not sent.'));
        }
    });

    // Chat is the Pro shops' door; a free shop's answer is the enquiry form above,
    // and the database refuses the thread rather than this page guessing the plan.
    const chatButton = document.getElementById('chat-open');
    const chatState = document.getElementById('chat-open-state');
    chatButton?.addEventListener('click', async () => {
        if (!account) {
            go(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
            return;
        }
        chatButton.disabled = true;
        chatState.textContent = 'Opening the chat…';
        try {
            const chatId = await openChat(shop.id, listing.id, listing.title);
            go(`/chat/${chatId}`);
        } catch (error) {
            chatButton.disabled = false;
            chatState.textContent = error.message;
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
