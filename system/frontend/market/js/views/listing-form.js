// listing-form.js
// Posting something, or changing it afterwards. Photos and the video are one
// ordered list on the row: the seller picks files in any order, each file's
// kind is read from the file itself, and the gallery keeps that order.

import { getOwnListing, saveListing } from '../api.js?v=180';
import { getPlan } from '../plan.js?v=180';
import { uploadShopImage, uploadListingVideo, mediaKind, discardListingVideo, PHOTO_MAX_MB } from '../upload.js?v=180';
import { go } from '../nav.js?v=180';
import { esc, NIGERIAN_STATES } from '../format.js?v=180';
import { icon } from '../icons.js?v=180';
import { videoPlayerMarkup, initVideoPlayers, videoSrc, isVideoUrl } from '../player.js?v=180';

/* Posting is five questions asked one at a time rather than one long form: the rail says which
   question is being answered, a step holds only its own fields, and nothing is refused until the
   seller tries to leave the step it belongs to. */
const STEPS = [
    { chip: 'What it is' },
    { chip: 'Price' },
    { chip: 'Where buyers get it' },
    { chip: 'Photos' },
    { chip: 'Check and post' }
];

const stepError = (n) => `<p class="step-error" id="step-error-${n}" role="alert" hidden></p>`;

// Every step answers itself; only the last one posts, and its own buttons are written there.
const stepActions = (n, total) => `
    <div class="form-actions">
        ${n > 1 ? `<button class="btn" type="button" data-back>${icon('arrow-left', { class: 'mk-ico-sm' })}Back</button>` : ''}
        <button class="btn btn-primary" type="button" data-next>${icon('arrow-right', { class: 'mk-ico-sm' })}Next</button>
        <span class="small muted">Step ${n} of ${total}</span>
    </div>`;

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
    // The caps are the database's (the 038 and 040 triggers); this read is how the
    // form says the same numbers before a save fails. An unreadable plan falls back
    // to the free caps, which is the safe side of the line. The photo cap counts the
    // whole list, so a video takes one of the ten or three places.
    const plan = await getPlan().catch(() => null);
    const mediaCap = plan ? plan.photos : 3;
    // Regular buys one clip and Pro or Promax two. A shop whose paid time has ended reads as
    // Free and gets none, whatever the row it is editing still carries.
    const clipCap = plan ? plan.videos : 0;
    const planLabel = plan ? plan.name : 'Free';
    const clipWords = clipCap === 1 ? 'one video' : `${clipCap} videos`;
    // Video is two switches: the plan and the storage behind it. Until both
    // are on, the form says so instead of offering a button that fails.
    const videoCap = plan?.video || { enabled: false, max_mb: 50, max_seconds: 60 };
    const videoOn = clipCap > 0 && !!videoCap.enabled;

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
    // One ordered list for the whole gallery. Rows saved before the video sat
    // in the same list have it in its own column; it joins the end here, and a
    // save folds it into the list for good.
    const media = (Array.isArray(row.images) ? row.images : []).map(url => ({
        kind: isVideoUrl(url) ? 'video' : 'image',
        url,
        seconds: isVideoUrl(url) ? row.video_seconds || null : null
    }));
    if (row.video_url && !media.some(item => item.kind === 'video')) {
        media.push({ kind: 'video', url: row.video_url, seconds: row.video_seconds || null });
    }
    // What the row carried when the form opened: a clip that is no longer in
    // the list after a successful save is removed from storage.
    const originalVideos = [
        ...media.filter(item => item.kind === 'video').map(item => item.url),
        ...(Array.isArray(row.images) ? row.images : []).filter(isVideoUrl)
    ];

    const videoTeaser = !plan
        ? 'Video settings could not be read just now, so a video cannot be added here.'
        : videoCap.enabled
            ? `Video comes with Regular, Pro and Promax — ${clipWords} on a listing, each up to ${videoCap.max_mb} MB and ${videoCap.max_seconds} seconds. <a href="/dashboard/plan">See your plan</a>.`
            : 'Video is not switched on yet. Photos work as they always have.';
    // The same refusal in a line that is escaped with the file's name, so it
    // carries no markup.
    const videoRefusal = !plan
        ? 'video settings could not be read just now'
        : (videoCap.enabled
            ? `video comes with Regular, Pro or Promax, and this shop is on ${planLabel}`
            : 'video is not switched on yet');

    // The numbers are the same ones the checks enforce, written where the
    // seller picks the file rather than after an upload has failed.
    const mediaNote = videoOn
        ? `Up to ${mediaCap} items in the order you pick them — photos and ${clipWords}. Photos are shrunk to ${PHOTO_MAX_MB} MB or less each; a video can be up to ${videoCap.max_mb} MB and ${videoCap.max_seconds} seconds.`
        : `Up to ${mediaCap} photos, each at most ${PHOTO_MAX_MB} MB once stored (large camera files are shrunk first). ${videoTeaser}`;

    // Migration 055 closes posting for a free shop after its first week — with one post kept back for a shop
    // that posted nothing in it. Said here so a seller is not left filling a form that cannot save; the
    // database is what refuses, and it refuses an edit of an existing listing never at all.
    const weekOver = !editing && plan && plan.plan === 'free' && plan.free_closes_at && !plan.free_days_left;
    const postingNote = weekOver
        ? plan.free_posted
            ? `<div class="notice notice-warn">Your shop posted during its seven free days, and that week has ended, so a new
                listing will not go up. What is on the board stays there. <a href="/dashboard/plan">Regular, Pro or Promax</a>
                post without a limit.</div>`
            : `<div class="notice notice-trust">Your seven free posting days have passed and this shop has posted nothing,
                so one item is still yours to put up.</div>`
        : '';

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>${editing ? 'Change this listing' : 'Post something new'}</h1>
                <p class="muted">Five short steps, one thing asked in each. A listing appears on the board the moment
                    you save it, so write what you would want to read as a buyer.</p>
            </div>

            ${postingNote}

            <ol class="step-rail" id="step-rail" aria-label="Steps">
                ${STEPS.map((step, index) => `
                    <li><button type="button" class="step-chip" data-goto="${index + 1}" id="chip-${index + 1}">
                        <span class="step-num" aria-hidden="true">${index + 1}</span>${step.chip}
                    </button></li>`).join('')}
            </ol>

            <form class="card form-steps" id="listing-form" novalidate>
                <section class="step" data-step="1">
                    <h2 class="step-title">What you are selling</h2>
                    <p class="step-help">Name it the way you would search for it, then say what a buyer actually gets.</p>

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

                    <label class="field">Category
                        <select class="input" name="category_id">
                            <option value="">Choose one</option>
                            ${categories.map(cat => `<option value="${cat.id}"${String(cat.id) === String(row.category_id) ? ' selected' : ''}>${esc(cat.name)}</option>`).join('')}
                        </select>
                    </label>

                    ${stepError(1)}
                    ${stepActions(1, STEPS.length)}
                </section>

                <section class="step" data-step="2" hidden>
                    <h2 class="step-title">What it costs</h2>
                    <p class="step-help">A stated price is what makes a card worth tapping. If you would rather talk
                        first, say so instead of leaving it blank.</p>

                    <div class="form-two">
                        <label class="field">Price
                            <select class="input" name="price_type">
                                <option value="fixed"${row.price_type === 'fixed' ? ' selected' : ''}>Fixed price</option>
                                <option value="negotiable"${row.price_type === 'negotiable' ? ' selected' : ''}>Negotiable</option>
                                <option value="on_request"${row.price_type === 'on_request' ? ' selected' : ''}>Price on request</option>
                            </select>
                        </label>
                        <label class="field" id="amount-field">Amount (₦)
                            <input class="input" name="price" type="number" min="0" step="50" value="${esc(row.price ?? '')}" placeholder="0">
                        </label>
                    </div>

                    ${stepError(2)}
                    ${stepActions(2, STEPS.length)}
                </section>

                <section class="step" data-step="3" hidden>
                    <h2 class="step-title">Where a buyer gets it</h2>
                    <p class="step-help">Town and state decide who sees the listing when somebody searches near them,
                        so name the place you actually hand the thing over.</p>

                    <div class="form-two">
                        <label class="field">State
                            <select class="input" name="state">
                                <option value="">Not stated</option>
                                ${NIGERIAN_STATES.map(s => `<option value="${esc(s)}"${s === row.state ? ' selected' : ''}>${esc(s)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="field">Town or city buyers collect from
                            <input class="input" name="city" maxlength="60" value="${esc(row.city || '')}">
                        </label>
                    </div>

                    ${stepError(3)}
                    ${stepActions(3, STEPS.length)}
                </section>

                <section class="step" data-step="4" hidden>
                    <h2 class="step-title">Photos and video</h2>
                    <p class="step-help">Pictures of the actual item, not a stock image, are what makes a shop worth
                        writing to. Pick them in the order a buyer should see them.</p>

                    <div class="thumbs photo-strip" id="media-strip"></div>
                    <div id="video-slot"></div>
                    <input class="input" type="file" id="media-file" accept="image/*,video/*" multiple>
                    <div class="upload-meter" id="media-meter" hidden><span></span></div>
                    <p class="small muted" id="media-note">${mediaNote}</p>
                    <p class="small media-alert" id="media-state"></p>

                    ${stepError(4)}
                    ${stepActions(4, STEPS.length)}
                </section>

                <section class="step" data-step="5" hidden>
                    <h2 class="step-title">Check it, then put it on the board</h2>
                    <p class="step-help">This is the card a buyer sees. Jump back to any step above to change it.</p>

                    <dl class="review-list" id="review-list"></dl>

                    <div class="notice notice-warn">
                        ${icon('triangle-alert', { class: 'mk-ico-sm' })}
                        Say what the buyer gets and where they collect it. Photos of the actual item, not a stock image,
                        are what makes a shop worth writing to.
                    </div>

                    ${stepError(5)}
                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon(editing ? 'check' : 'plus', { class: 'mk-ico-sm' })}${editing ? 'Save changes' : 'Put it on the board'}</button>
                        <button class="btn" type="button" data-back>${icon('arrow-left', { class: 'mk-ico-sm' })}Back</button>
                        <a class="btn btn-ghost" href="/dashboard">Cancel</a>
                        <span class="small muted" id="listing-state"></span>
                    </div>
                </section>
            </form>
        </div>`;

    const form = document.getElementById('listing-form');
    const strip = document.getElementById('media-strip');
    const state = document.getElementById('listing-state');
    const mediaInput = document.getElementById('media-file');
    const mediaMeter = document.getElementById('media-meter');
    const mediaState = document.getElementById('media-state');
    const meterFill = meter => meter.querySelector('span');
    const megabytes = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

    function mediaPoster() {
        const still = media.find(item => item.kind === 'image');
        return still ? still.url : '';
    }

    // The strip is the seller's own order: whatever was picked first sits
    // first, whether it is a photo or the video.
    function drawMedia() {
        strip.innerHTML = media.map((item, index) => `
            <span class="thumb-wrap">
                <span class="thumb${item.kind === 'video' ? ' is-video' : ''}">
                    ${item.kind === 'video'
                        ? `${mediaPoster() ? `<img src="${esc(mediaPoster())}" alt="">` : ''}
                           <span class="thumb-play">${icon('play', { fill: 'currentColor' })}</span>`
                        : `<img src="${esc(item.url)}" alt="">`}
                </span>
                <button type="button" class="thumb-remove" data-drop="${index}"
                    aria-label="Remove this ${item.kind === 'video' ? 'video' : 'photo'}">${icon('x')}</button>
            </span>`).join('');
        strip.querySelectorAll('[data-drop]').forEach(button => {
            button.addEventListener('click', () => {
                media.splice(Number(button.dataset.drop), 1);
                drawMedia();
            });
        });
        drawVideoPreview();
    }

    // A clip is worth seeing play back before the listing is saved, and the
    // same player the board uses is the honest way to check it. Pro and Promax
    // can carry more than one, so every clip gets its own player and its own
    // removal — a shop taking back the second video must not lose the first.
    function drawVideoPreview() {
        const slot = document.getElementById('video-slot');
        const clips = [];
        media.forEach((item, index) => { if (item.kind === 'video') clips.push({ ...item, index }); });
        if (!clips.length) {
            slot.innerHTML = '';
            return;
        }
        slot.innerHTML = clips.map((clip, n) => `
            <div class="video-preview">
                ${videoPlayerMarkup({
                    src: videoSrc(clip.url),
                    label: clips.length > 1 ? `video ${n + 1} of ${clips.length}` : 'your video'
                })}
                <button type="button" class="thumb-remove" data-drop="${clip.index}"
                    aria-label="Remove this video">${icon('x')}</button>
            </div>`).join('');
        slot.querySelectorAll('[data-drop]').forEach(button => {
            button.addEventListener('click', () => {
                media.splice(Number(button.dataset.drop), 1);
                drawMedia();
            });
        });
        initVideoPlayers(slot);
    }
    drawMedia();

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

    /* One step on screen at a time. The rail and the buttons both walk through goStep, and every
       field stays inside the same form the whole time, so stepping back never costs a seller what
       they already typed. */
    const panels = [...form.querySelectorAll('.step')];
    const chips = [...document.querySelectorAll('#step-rail .step-chip')];
    const rail = document.getElementById('step-rail');
    let shown = 1;
    let furthest = 1;

    function say(n, message) {
        const box = document.getElementById(`step-error-${n}`);
        if (!box) return;
        box.textContent = message || '';
        box.hidden = !message;
    }

    // A step refuses only what would make the listing wrong rather than merely thin: a card with no
    // name cannot be searched for, and a fixed price with no figure reads as though it were free.
    function answered(n) {
        if (n === 1) {
            if (String(form.elements.title.value || '').trim()) return true;
            say(1, 'Give it a name a buyer would search for.');
            form.elements.title.focus();
            return false;
        }
        say(2, '');
        if (form.elements.price_type.value !== 'fixed') return true;
        const amount = Number(form.elements.price.value);
        if (Number.isFinite(amount) && amount > 0) return true;
        say(2, 'A fixed price needs a figure — or choose Negotiable or Price on request.');
        form.elements.price.focus();
        return false;
    }

    function paintReview() {
        const service = form.elements.kind.value === 'service';
        const priceType = form.elements.price_type.value;
        const amount = Number(form.elements.price.value);
        const figure = Number.isFinite(amount) && amount > 0 ? `₦${amount.toLocaleString('en-GB')}` : '';
        const price = priceType === 'on_request' ? 'Price on request'
            : priceType === 'negotiable' ? (figure ? `${figure}, negotiable` : 'Negotiable')
                : figure || 'Not stated';
        const chosen = categories.find(cat => String(cat.id) === String(form.elements.category_id.value));
        const town = [String(form.elements.city.value || '').trim(), String(form.elements.state.value || '').trim()]
            .filter(Boolean).join(', ');
        const photos = media.filter(item => item.kind === 'image').length;
        const clips = media.filter(item => item.kind === 'video').length;
        const rows = [
            ['Title', String(form.elements.title.value || '').trim()],
            ['Selling', service ? 'A service' : `A physical thing · ${form.elements.condition.value}`],
            ['Category', chosen ? chosen.name : ''],
            ['Price', price],
            ['Buyers collect from', town],
            ['Pictures', `${photos} photo${photos === 1 ? '' : 's'}${clips ? ` + ${clips} video${clips === 1 ? '' : 's'}` : ''}`]
        ];
        document.getElementById('review-list').innerHTML = rows
            .map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value || '—')}</dd></div>`)
            .join('');
    }

    function goStep(n, { check = true, scroll = true } = {}) {
        if (check) {
            for (let at = shown; at < n; at++) if (!answered(at)) return;
        }
        say(shown, '');
        shown = n;
        furthest = Math.max(furthest, n);
        panels.forEach(panel => { panel.hidden = Number(panel.dataset.step) !== n; });
        chips.forEach(chip => {
            const at = Number(chip.dataset.goto);
            chip.classList.toggle('is-now', at === n);
            chip.classList.toggle('is-done', at < n);
            chip.disabled = at > furthest;
            if (at === n) chip.setAttribute('aria-current', 'step');
            else chip.removeAttribute('aria-current');
        });
        if (n === STEPS.length) paintReview();
        if (scroll) rail.scrollIntoView({ block: 'start' });
    }

    form.querySelectorAll('[data-next]').forEach(button =>
        button.addEventListener('click', () => goStep(shown + 1)));
    form.querySelectorAll('[data-back]').forEach(button =>
        button.addEventListener('click', () => goStep(shown - 1, { check: false })));
    chips.forEach(chip => chip.addEventListener('click', () =>
        goStep(Number(chip.dataset.goto), { check: Number(chip.dataset.goto) > shown })));
    goStep(1, { check: false, scroll: false });

    // One picker for both kinds. Each file is classified on its own, in the
    // order it was picked, and a file that breaks a rule never starts uploading.
    mediaInput.addEventListener('change', async () => {
        const files = [...(mediaInput.files || [])];
        mediaInput.value = '';
        if (!files.length) return;

        const problems = [];
        let added = 0;
        const meter = percent => {
            mediaMeter.hidden = false;
            meterFill(mediaMeter).style.width = `${percent}%`;
        };
        const describe = (index, kind) => files.length > 1
            ? `item ${index + 1} of ${files.length}`
            : (kind === 'video' ? 'your video' : 'your photo');

        for (const [index, file] of files.entries()) {
            const name = file.name || 'That file';
            const kind = mediaKind(file);
            if (!kind) {
                problems.push(`${name} is not a photo or a video`);
                continue;
            }
            if (media.length >= mediaCap) {
                problems.push(`A ${planLabel} shop can keep up to ${mediaCap} items on one listing — the rest were not added`);
                break;
            }

            if (kind === 'video') {
                if (!videoOn) {
                    problems.push(`${name} was not added: ${videoRefusal}`);
                    continue;
                }
                if (media.filter(item => item.kind === 'video').length >= clipCap) {
                    problems.push(`A ${planLabel} listing holds ${clipWords} — ${name} was not added`);
                    continue;
                }
                if (file.size > videoCap.max_mb * 1024 * 1024) {
                    problems.push(`${name} is ${megabytes(file.size)} — a video can be up to ${videoCap.max_mb} MB`);
                    continue;
                }
                mediaState.textContent = `Reading ${name}…`;
                let seconds;
                try {
                    seconds = await readVideoSeconds(file);
                } catch (error) {
                    problems.push(`${name}: ${error.message}`);
                    continue;
                }
                if (seconds > videoCap.max_seconds + 1) {
                    problems.push(`${name} runs ${Math.round(seconds)} seconds — a video can be up to ${videoCap.max_seconds} seconds`);
                    continue;
                }
                try {
                    mediaState.textContent = `Uploading ${describe(index, kind)} — 0%`;
                    const saved = await uploadListingVideo(file, Math.round(seconds), percent => {
                        mediaState.textContent = `Uploading ${describe(index, kind)} — ${percent}% (keep this page open…)`;
                        meter(percent);
                    });
                    media.push({ kind: 'video', url: saved.url, seconds: saved.seconds });
                    drawMedia();
                    added++;
                } catch (error) {
                    problems.push(`${name}: ${error.message || 'that video did not upload.'}`);
                }
                continue;
            }

            const label = describe(index, kind);
            try {
                mediaState.textContent = `Uploading ${label} — 0%`;
                const url = await uploadShopImage(vendor.id, file, percent => {
                    // The meter is the bar; the words carry the number so the
                    // count survives even where the bar is too thin to read.
                    mediaState.textContent = `Uploading ${label} — ${percent}%`;
                    meter(percent);
                });
                media.push({ kind: 'image', url });
                drawMedia();
                added++;
            } catch (error) {
                problems.push(`${name}: ${error.message || 'that picture did not upload.'}`);
            }
        }

        mediaMeter.hidden = true;
        meterFill(mediaMeter).style.width = '0%';
        mediaState.innerHTML = problems.length
            ? problems.map(text => esc(text)).join('<br>')
            : (added ? 'Added to this listing — press the save button to put it on the board.' : '');
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        // Enter in a field submits the form whichever step the seller is standing on, so the two
        // answers that cannot be empty are settled here rather than left to the review card.
        for (const at of [1, 2]) {
            if (!answered(at)) {
                goStep(at, { check: false });
                return;
            }
        }
        const clips = media.filter(item => item.kind === 'video');
        if (media.length > mediaCap) {
            // A listing may have been saved under a paid plan that has since run
            // out; saving it again is what the database refuses.
            goStep(4, { check: false });
            say(4, `This listing has ${media.length} items — a ${planLabel} shop can keep up to ${mediaCap}. Remove the extras first.`);
            return;
        }
        if (clips.length > clipCap) {
            // Same story as the cap: the 040 trigger refuses more clips than the
            // plan allows, so say it before the round trip does.
            goStep(4, { check: false });
            say(4, clipCap === 0
                ? `Video comes with Regular, Pro or Promax. Your ${planLabel} plan does not carry it — remove the video, or upgrade, before saving.`
                : `A ${planLabel} listing holds ${clipWords}. This one has ${clips.length} — remove the extras before saving.`);
            return;
        }
        say(4, '');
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
            images: media.map(item => item.url),
            /* `video_url` names the clip a card opens first; every clip is in `images`
               with it, which is what the board plays and what the trigger counts. */
            video_url: clips[0] ? clips[0].url : null,
            video_seconds: clips[0] ? (clips[0].seconds || null) : null
        };
        if (editing) payload.id = editing.id;

        try {
            await saveListing(payload);
            // The save has landed, so a clip the shop replaced or withdrew is
            // nobody's any more. Storage cleanup never blocks leaving the page.
            const keptVideos = new Set(media.filter(item => item.kind === 'video').map(item => item.url));
            originalVideos.filter(url => !keptVideos.has(url)).forEach(url => discardListingVideo(url));
            go('/dashboard');
        } catch (error) {
            button.disabled = false;
            const message = error.message || 'That listing did not save.';
            // The line under the button is off screen when Enter was pressed two steps earlier,
            // so the refusal is also written where the seller is standing.
            state.textContent = message;
            say(shown, message);
        }
    });
}
