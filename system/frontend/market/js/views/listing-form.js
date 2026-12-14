// listing-form.js
// Posting something, or changing it afterwards. Pictures are uploaded into the
// shop's own folder and kept as a list of URLs on the row.

import { getOwnListing, saveListing } from '../api.js?v=111';
import { getPlan } from '../plan.js?v=111';
import { uploadShopImage, uploadListingVideo } from '../upload.js?v=111';
import { go } from '../nav.js?v=111';
import { esc, NIGERIAN_STATES } from '../format.js?v=111';
import { icon } from '../icons.js?v=111';
import { videoPlayerMarkup, initVideoPlayers } from '../player.js?v=111';

// Browsers only know a clip's length once its metadata has arrived, so the
// form waits for that before it asks the backend for an upload address.
function readVideoSeconds(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const probe = document.createElement('video');
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => {
            const seconds = probe.duration;
            URL.revokeObjectURL(url);
            if (!Number.isFinite(seconds) || seconds <= 0) reject(new Error('The length of that clip could not be read.'));
            else resolve(seconds);
        };
        probe.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('That file could not be read as a video. MP4 plays on every phone.'));
        };
        probe.src = url;
    });
}

export async function renderListingForm(page, { vendor, categories, id }) {
    // The cap is the database's (038 trigger); this read is how the form says
    // the same number before a save fails. An unreadable plan falls back to the
    // free cap, which is the safe side of the line.
    const plan = await getPlan().catch(() => null);
    const photoCap = plan
        ? (plan.plan === 'pro' ? plan.limits.pro_photos : plan.limits.free_photos)
        : 3;
    const isPro = plan?.plan === 'pro';
    // Video is two switches: the plan and the storage behind it. Until both
    // are on, the form says so instead of offering a button that fails.
    const videoCap = plan?.video || { enabled: false, max_mb: 50, max_seconds: 60 };
    const videoOn = isPro && !!videoCap.enabled;

    const editing = id ? await getOwnListing(id, vendor.id) : null;
    if (id && !editing) {
        page.innerHTML = `<div class="wrap"><div class="notice notice-warn">That listing is not one of yours, or it has gone.</div></div>`;
        return;
    }

    const row = editing || {
        title: '', description: '', kind: 'goods', condition: 'new',
        price_type: 'fixed', price: '', city: vendor.city || '', state: vendor.state || '',
        category_id: null, images: [], video_url: null, video_seconds: null
    };
    const photos = [...(Array.isArray(row.images) ? row.images : [])];
    let video = row.video_url ? { url: row.video_url, seconds: row.video_seconds || null } : null;

    const videoNote = !plan
        ? 'Video settings could not be read just now; photos still work.'
        : videoCap.enabled
            ? `A video on a listing comes with Pro, up to ${videoCap.max_mb} MB and ${videoCap.max_seconds} seconds. <a href="/dashboard/plan">See your plan</a>.`
            : 'Video is not switched on yet. Photos work as they always have.';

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
                    <p class="field">Photos (up to ${photoCap})</p>
                    <div class="thumbs photo-strip" id="photo-strip"></div>
                    <input class="input" type="file" id="photo-file" accept="image/*" multiple>
                    <div class="upload-meter" id="photo-meter" hidden><span></span></div>
                    <p class="small muted" id="photo-state"></p>
                </div>

                <div>
                    <p class="field">Video${videoOn ? ' (Pro)' : ''}</p>
                    ${videoOn || video
                        ? `<div id="video-slot"></div>
                           ${videoOn
                               ? `<input class="input" type="file" id="video-file" accept="video/mp4,video/x-m4v,video/webm,video/quicktime">
                                  <div class="upload-meter" id="video-meter" hidden><span></span></div>
                                  <p class="small muted" id="video-state">One clip, up to ${videoCap.max_mb} MB and ${videoCap.max_seconds} seconds.
                                      MP4 plays on every phone.</p>`
                               : `<p class="small muted" id="video-state">Video is a Pro feature. This listing keeps its
                                      video while it is on the board, but saving it again needs the video removed or Pro renewed.</p>`}`
                        : `<p class="small muted">${videoNote}</p>`}
                </div>

                <div class="notice notice-warn">
                    ${icon('triangle-alert', { class: 'mk-ico-sm' })}
                    Say what the buyer gets and where they collect it. Photos of the actual item, not a stock image,
                    are what makes a shop worth writing to.
                </div>

                <div class="form-actions">
                    <button class="btn btn-primary" type="submit">${icon(editing ? 'check' : 'plus', { class: 'mk-ico-sm' })}${editing ? 'Save changes' : 'Put it on the board'}</button>
                    <a class="btn" href="/dashboard">Cancel</a>
                    <span class="small muted" id="listing-state"></span>
                </div>
            </form>
        </div>`;

    const form = document.getElementById('listing-form');
    const strip = document.getElementById('photo-strip');
    const state = document.getElementById('listing-state');

    function drawPhotos() {
        strip.innerHTML = photos.map((src, index) => `
            <span class="thumb-wrap">
                <span class="thumb is-active"><img src="${esc(src)}" alt=""></span>
                <button type="button" class="thumb-remove" data-drop="${index}"
                    aria-label="Remove this photo">${icon('x')}</button>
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

    const meterFill = meter => meter.querySelector('span');

    const fileInput = document.getElementById('photo-file');
    const photoMeter = document.getElementById('photo-meter');
    fileInput.addEventListener('change', async () => {
        const files = [...(fileInput.files || [])];
        if (!files.length) return;
        const note = document.getElementById('photo-state');
        const room = Math.max(0, photoCap - photos.length);
        for (const [index, file] of files.slice(0, room).entries()) {
            const label = files.length > 1
                ? `photo ${index + 1} of ${Math.min(files.length, room)}`
                : 'your photo';
            note.textContent = `Uploading ${label}…`;
            try {
                photos.push(await uploadShopImage(vendor.id, file, percent => {
                    // The meter is the bar; the words carry the number so the
                    // count survives even where the bar is too thin to read.
                    note.textContent = `Uploading ${label} — ${percent}%`;
                    photoMeter.hidden = false;
                    meterFill(photoMeter).style.width = `${percent}%`;
                }));
                drawPhotos();
                note.textContent = '';
            } catch (error) {
                note.textContent = error.message || 'That picture did not upload.';
            }
        }
        if (files.length > room) {
            note.innerHTML = `A ${plan?.plan === 'pro' ? 'Pro' : 'Free'} shop can attach ${photoCap} photos to one listing.`
                + (plan?.plan === 'pro' ? '' : ` <a href="/dashboard/plan">Pro allows ${plan?.limits.pro_photos || 10}.</a>`);
        }
        photoMeter.hidden = true;
        meterFill(photoMeter).style.width = '0%';
        fileInput.value = '';
    });

    function drawVideo() {
        const slot = document.getElementById('video-slot');
        if (!slot) return;
        slot.innerHTML = video
            ? `<div class="video-preview">
                   ${videoPlayerMarkup({ src: video.url, label: 'your video' })}
                   <button type="button" class="thumb-remove" id="video-drop" aria-label="Remove this video">${icon('x')}</button>
               </div>`
            : '';
        initVideoPlayers(slot);
        document.getElementById('video-drop')?.addEventListener('click', () => {
            video = null;
            drawVideo();
        });
    }
    drawVideo();

    const videoInput = document.getElementById('video-file');
    const videoMeter = document.getElementById('video-meter');
    videoInput?.addEventListener('change', async () => {
        const file = videoInput.files?.[0];
        if (!file) return;
        const note = document.getElementById('video-state');
        if (!String(file.type || '').startsWith('video/')) {
            note.textContent = 'That file is not a video.';
            videoInput.value = '';
            return;
        }
        if (file.size > videoCap.max_mb * 1024 * 1024) {
            note.textContent = `A video can be up to ${videoCap.max_mb} MB.`;
            videoInput.value = '';
            return;
        }
        note.textContent = 'Reading the clip…';
        let seconds;
        try {
            seconds = await readVideoSeconds(file);
        } catch (error) {
            note.textContent = error.message;
            videoInput.value = '';
            return;
        }
        if (seconds > videoCap.max_seconds + 1) {
            note.textContent = `A video can be up to ${videoCap.max_seconds} seconds. This one runs ${Math.round(seconds)}.`;
            videoInput.value = '';
            return;
        }
        note.textContent = 'Uploading — keep this page open…';
        try {
            video = await uploadListingVideo(file, Math.round(seconds), percent => {
                note.textContent = `Uploading — ${percent}% (keep this page open…)`;
                if (videoMeter) {
                    videoMeter.hidden = false;
                    meterFill(videoMeter).style.width = `${percent}%`;
                }
            });
            drawVideo();
            note.textContent = 'The video is on the listing once you save.';
        } catch (error) {
            note.textContent = error.message || 'That video did not upload.';
        }
        if (videoMeter) {
            videoMeter.hidden = true;
            meterFill(videoMeter).style.width = '0%';
        }
        videoInput.value = '';
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        if (photos.length > photoCap) {
            // A listing may have been saved under a Pro plan that has since run
            // out; saving it again is what the database refuses.
            state.textContent = `This listing has ${photos.length} photos — a ${plan?.plan === 'pro' ? 'Pro' : 'Free'} shop can keep up to ${photoCap}. Remove the extras first.`;
            return;
        }
        if (video && plan && plan.plan !== 'pro') {
            // Same story as the photos: the 040 trigger refuses a video from a
            // Free shop, so say it before the round trip does.
            state.textContent = 'Video is a Pro feature. Your Pro time has ended — remove the video, or renew, before saving.';
            return;
        }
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
            images: photos,
            video_url: video ? video.url : null,
            video_seconds: video ? video.seconds : null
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
