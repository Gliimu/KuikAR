// listing-form.js
// Posting something, or changing it afterwards. Pictures are uploaded into the
// shop's own folder and kept as a list of URLs on the row.

import { getOwnListing, saveListing } from '../api.js?v=19';
import { uploadShopImage } from '../upload.js?v=19';
import { go } from '../nav.js?v=19';
import { esc, NIGERIAN_STATES } from '../format.js?v=19';
import { icon } from '../icons.js?v=19';

const MAX_PHOTOS = 6;

export async function renderListingForm(page, { vendor, categories, id }) {
    const editing = id ? await getOwnListing(id, vendor.id) : null;
    if (id && !editing) {
        page.innerHTML = `<div class="wrap"><div class="notice notice-warn">That listing is not one of yours, or it has gone.</div></div>`;
        return;
    }

    const row = editing || {
        title: '', description: '', kind: 'goods', condition: 'new',
        price_type: 'fixed', price: '', city: vendor.city || '', state: vendor.state || '',
        category_id: null, images: []
    };
    const photos = [...(Array.isArray(row.images) ? row.images : [])];

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${editing ? 'Change this listing' : 'Post something new'}</h1>
                <p class="muted">Listings appear on the board as soon as you save them, so write what you would want
                    to read as a buyer.</p>
            </div>

            <form class="card form-grid" id="listing-form">
                <label class="field">Title
                    <input class="input" name="title" required maxlength="120" value="${esc(row.title)}"
                        placeholder="Brother printer, works well, Lagos">
                </label>

                <label class="field">Description
                    <textarea class="input box" name="description" maxlength="4000"
                        placeholder="What it is, what state it is in, what is included, how a buyer collects it.">${esc(row.description)}</textarea>
                </label>

                <div class="form-two">
                    <label class="field">Selling
                        <select class="input" name="kind">
                            <option value="goods"${row.kind === 'goods' ? ' selected' : ''}>A physical thing</option>
                            <option value="service"${row.kind === 'service' ? ' selected' : ''}>A service</option>
                        </select>
                    </label>
                    <label class="field" id="condition-field">Condition
                        <select class="input" name="condition">
                            ${['new', 'used', 'refurbished', 'any'].map(c => `<option value="${c}"${row.condition === c ? ' selected' : ''}>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}
                        </select>
                    </label>
                </div>

                <div class="form-two">
                    <label class="field">Category
                        <select class="input" name="category_id">
                            <option value="">Choose one</option>
                            ${categories.map(cat => `<option value="${cat.id}"${String(cat.id) === String(row.category_id) ? ' selected' : ''}>${esc(cat.name)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field">Price
                        <select class="input" name="price_type">
                            <option value="fixed"${row.price_type === 'fixed' ? ' selected' : ''}>Fixed price</option>
                            <option value="negotiable"${row.price_type === 'negotiable' ? ' selected' : ''}>Negotiable</option>
                            <option value="on_request"${row.price_type === 'on_request' ? ' selected' : ''}>Price on request</option>
                        </select>
                    </label>
                </div>

                <div class="form-two">
                    <label class="field" id="amount-field">Amount (₦)
                        <input class="input" name="price" type="number" min="0" step="50" value="${esc(row.price ?? '')}" placeholder="0">
                    </label>
                    <label class="field">State
                        <select class="input" name="state">
                            <option value="">Not stated</option>
                            ${NIGERIAN_STATES.map(s => `<option value="${esc(s)}"${s === row.state ? ' selected' : ''}>${esc(s)}</option>`).join('')}
                        </select>
                    </label>
                </div>

                <label class="field">Town or city buyers collect from
                    <input class="input" name="city" maxlength="60" value="${esc(row.city || '')}">
                </label>

                <div>
                    <p class="field" style="margin-bottom: 8px;">Photos (up to ${MAX_PHOTOS})</p>
                    <div class="thumbs" id="photo-strip"></div>
                    <input class="input" type="file" id="photo-file" accept="image/*" style="box-shadow:none;background:transparent;margin-top:12px;">
                    <p class="small muted" id="photo-state"></p>
                </div>

                <div class="notice notice-warn">
                    ${icon('triangle-alert', { class: 'mk-ico-sm' })}
                    Say what the buyer gets and where they collect it. Photos of the actual item, not a stock image,
                    are what makes a shop worth writing to.
                </div>

                <div class="form-actions">
                    <button class="clay-btn clay-btn-primary" type="submit">${icon(editing ? 'check' : 'plus', { class: 'mk-ico-sm' })}${editing ? 'Save changes' : 'Put it on the board'}</button>
                    <a class="clay-btn" href="/dashboard">Cancel</a>
                    <span class="small muted" id="listing-state"></span>
                </div>
            </form>
        </div>`;

    const form = document.getElementById('listing-form');
    const strip = document.getElementById('photo-strip');
    const state = document.getElementById('listing-state');

    function drawPhotos() {
        strip.innerHTML = photos.map((src, index) => `
            <span style="position: relative; display: inline-block;">
                <span class="thumb is-active" style="display:block;cursor:default;"><img src="${esc(src)}" alt=""></span>
                <button type="button" class="clay-btn clay-btn-sm" data-drop="${index}"
                    style="position:absolute; top:-6px; right:-6px; width:28px; height:28px; padding:0; border-radius:50%; line-height:1;"
                    aria-label="Remove photo">${icon('x', { class: 'mk-ico-sm' })}</button>
            </span>`).join('');
        strip.querySelectorAll('[data-drop]').forEach(button => {
            button.addEventListener('click', () => {
                photos.splice(Number(button.dataset.drop), 1);
                drawPhotos();
            });
        });
    }
    drawPhotos();

    // A service has no condition and no fixed amount, so hide what does not apply.
    function syncFields() {
        const service = form.elements.kind.value === 'service';
        document.getElementById('condition-field').style.display = service ? 'none' : '';
        const onRequest = form.elements.price_type.value === 'on_request';
        document.getElementById('amount-field').style.display = onRequest ? 'none' : '';
    }
    form.elements.kind.addEventListener('change', syncFields);
    form.elements.price_type.addEventListener('change', syncFields);
    syncFields();

    const fileInput = document.getElementById('photo-file');
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        if (photos.length >= MAX_PHOTOS) {
            document.getElementById('photo-state').textContent = `Six photos is the limit.`;
            return;
        }
        const note = document.getElementById('photo-state');
        note.textContent = 'Uploading...';
        try {
            photos.push(await uploadShopImage(vendor.id, file));
            drawPhotos();
            note.textContent = '';
        } catch (error) {
            note.textContent = error.message || 'That picture did not upload.';
        }
        fileInput.value = '';
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Saving...';

        const fields = new FormData(form);
        const kind = fields.get('kind');
        const priceType = fields.get('price_type');
        const amount = Number(fields.get('price'));

        const payload = {
            vendor_id: vendor.id,
            title: String(fields.get('title') || '').trim(),
            description: String(fields.get('description') || '').trim(),
            kind,
            condition: kind === 'service' ? null : (fields.get('condition') || 'any'),
            price_type: priceType,
            price: priceType === 'on_request' || !Number.isFinite(amount) || amount <= 0 ? null : amount,
            category_id: fields.get('category_id') ? Number(fields.get('category_id')) : null,
            city: String(fields.get('city') || '').trim() || null,
            state: String(fields.get('state') || '').trim() || null,
            images: photos
        };
        if (editing) payload.id = editing.id;

        try {
            await saveListing(payload);
            go('/dashboard');
        } catch (error) {
            button.disabled = false;
            state.textContent = error.message || 'That listing did not save.';
        }
    });
}
