// shop-details.js
// The shop's own card: what buyers see at the top of its page.

import { saveShopDetails, directoryVisibility } from '../api.js?v=182';
import { pinMarkup, pinValues, wirePin } from '../pin.js?v=182';
import { uploadShopImage } from '../upload.js?v=182';
import { squareIconBlob } from '/js/utils/appicon.js?v=182';
import { go } from '../nav.js?v=182';
import { esc, NIGERIAN_STATES } from '../format.js?v=182';
import { tabs } from './tabs.js?v=182';
import { hubBrandNote } from './parts.js?v=182';
import { icon } from '../icons.js?v=182';

export async function renderShopDetails(page, { vendor }) {
    const hiddenFromDirectory = await directoryVisibility(vendor.id).catch(() => null);
    /* A shop opened from account.kuikar.com belongs to a business, and a business has one brand: the logo, its
       square cut and the cover band are copied onto the till, this board and the hiring page whenever the owner
       changes them. So the chooser lives on the account page, and this card only shows what buyers will see.
       A shop that applied to the board directly has no business behind it, and keeps its own pickers. */
    const hubBrand = !!vendor.business_id;
    const artCard = hubBrand ? `
                <div class="card">
                    <h3>${icon('image', { class: 'mk-ico-sm' })}Shop pictures</h3>
                    <div class="cover-preview">
                        ${vendor.banner_url
                            ? `<img src="${esc(vendor.banner_url)}" alt="">`
                            : '<span class="muted small">No cover band set.</span>'}
                    </div>
                    <div class="logo-preview">
                        ${vendor.logo_url
                            ? `<img src="${esc(vendor.logo_url)}" alt="">`
                            : '<span class="muted small">No logo set.</span>'}
                    </div>
                    ${hubBrandNote('brand')}
                </div>` : `
                <div class="card">
                    <h3>${icon('image', { class: 'mk-ico-sm' })}Cover band</h3>
                    <p class="small muted">A wide picture across the top of your shop page. Roughly 3&times;1 works best —
                        nothing is written over it, so a busy photo still reads.</p>
                    <div id="cover-preview" class="cover-preview">
                        ${vendor.banner_url
                            ? `<img src="${esc(vendor.banner_url)}" alt="">`
                            : '<span class="muted small">No cover yet — your page wears the board&rsquo;s own band.</span>'}
                    </div>
                    <input class="input" type="file" id="cover-file" accept="image/*">
                    <p class="small muted" id="cover-state"></p>

                    <h3 class="pic-next">${icon('camera', { class: 'mk-ico-sm' })}Shop logo</h3>
                    <p class="small muted">Square pictures look best. It appears beside your shop name, and a square cut
                        is made from it for the icon a buyer sees when they add your shop to their Home Screen — the
                        button that does that is part of the Promax plan.</p>
                    <div id="logo-preview" class="logo-preview">
                        ${vendor.logo_url
                            ? `<img src="${esc(vendor.logo_url)}" alt="" width="80" height="80">`
                            : '<span class="muted small">No logo yet.</span>'}
                    </div>
                    <input class="input" type="file" id="logo-file" accept="image/*">
                    <p class="small muted" id="logo-state"></p>
                </div>`;

    page.innerHTML = `
        <div class="wrap">
            <div class="page-head">
                <h1>Shop details</h1>
                <p class="muted">This is the page buyers land on when they click your name on a listing.</p>
            </div>
            ${tabs('shop')}

            <div class="split">
                <form class="card form-grid" id="shop-form">
                    <label class="field">Shop name
                        <input class="input" name="shop_name" required maxlength="80" value="${esc(vendor.shop_name)}">
                    </label>
                    <label class="field">Tell buyers about the shop
                        <textarea class="input box" name="description" maxlength="1000">${esc(vendor.description || '')}</textarea>
                    </label>
                    <div class="form-two">
                        <label class="field">State
                            <select class="input" name="state">
                                <option value="">Not stated</option>
                                ${NIGERIAN_STATES.map(s => `<option value="${esc(s)}"${s === vendor.state ? ' selected' : ''}>${esc(s)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="field">Town or city
                            <input class="input" name="city" maxlength="60" value="${esc(vendor.city || '')}">
                        </label>
                    </div>
                    ${pinMarkup(vendor)}
                    <div class="form-two">
                        <label class="field">Your phone (published for buyers)
                            <input class="input" name="phone" maxlength="24" value="${esc(vendor.phone || '')}">
                        </label>
                        <label class="field">Email (published for buyers)
                            <input class="input" name="email" type="email" maxlength="120" value="${esc(vendor.email || '')}">
                        </label>
                    </div>
                    <label class="field">Main line of business
                        <input class="input" name="category" maxlength="60" value="${esc(vendor.category || '')}">
                    </label>
                    ${'is_dealer' in vendor ? `
                    <label class="pick-row">
                        <input type="checkbox" name="is_dealer" ${vendor.is_dealer ? 'checked' : ''}>
                        I deal in what I sell &mdash; it is my trade, not things I am clearing out
                    </label>` : ''}
                    ${hiddenFromDirectory === null ? '' : `
                    <label class="pick-row">
                        <input type="checkbox" name="hide_from_directory" ${hiddenFromDirectory ? 'checked' : ''}>
                        Keep my shop out of the public shops list on KuikAR Terminal
                    </label>`}
                    <div class="notice notice-trust notice-final">
                        ${icon('shield-check', { class: 'mk-ico-sm' })}A buyer reaches you two ways: the chat door on
                        your listing, which needs no account from them until they reply, and whatever phone number and
                        email you put above — both are printed on your listings and your shop page for anyone to use.
                        Leave a field blank if you would rather not publish it; a number you type here is one you are
                        willing to answer.
                    </div>
                    <div class="form-actions">
                        <button class="btn btn-primary" type="submit">${icon('check', { class: 'mk-ico-sm' })}Save changes</button>
                        <span class="small muted" id="shop-state"></span>
                    </div>
                </form>

                ${artCard}
            </div>
        </div>`;

    const form = document.getElementById('shop-form');
    const state = document.getElementById('shop-state');

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        state.textContent = 'Saving...';
        try {
            const fields = new FormData(form);
            const patch = Object.fromEntries(fields);
            /* A point is two numbers or nothing at all, and FormData would hand the database an empty string
               for a column that holds a coordinate. Read from the plate instead, which is also what the
               "Take me off the map" button set. */
            Object.assign(patch, pinValues(form));
            if ('hide_from_directory' in patch) {
                patch.hide_from_directory = form.querySelector('[name="hide_from_directory"]').checked;
            }
            /* A box that is ticked off sends nothing at all, so this one is read from the control rather than
               the form data — otherwise a shop could say it deals and never take that back. */
            const dealer = form.querySelector('[name="is_dealer"]');
            if (dealer) patch.is_dealer = dealer.checked;
            const { skipped } = await saveShopDetails(vendor.id, patch);
            state.textContent = skipped.length
                ? `Saved, except the ${skipped.join(' and ')} — this database does not have that yet.`
                : 'Saved.';
            if (!skipped.length) go('/dashboard/shop');
        } catch (error) {
            button.disabled = false;
            state.textContent = error.message || 'That did not save.';
        }
    });

    /* A pin belongs to every shop, including one that came from a business on the account hub — the picture
       pickers are the only thing that moves to the account page. */
    wirePin(vendor);

    /* Both pickers are gone on a business's shop, so nothing below has a control to attach to. */
    if (hubBrand) return;

    /* One pick, two stored pictures: the logo as it came, and a square version of it for the manifest a
       browser reads when a buyer adds the shop to a Home Screen. A launcher crops whatever it is given, so
       the wide version of a logo would arrive cut in half — this is the same cut Settings previews for the
       terminal, done here so a shop owner never has to make two files. */
    const logoInput = document.getElementById('logo-file');
    logoInput.addEventListener('change', async () => {
        const file = logoInput.files?.[0];
        if (!file) return;
        const note = document.getElementById('logo-state');
        note.textContent = 'Uploading...';
        try {
            const url = await uploadShopImage(vendor.id, file);
            const patch = { logo_url: url };
            const square = await squareIconBlob(file, '#ffffff').catch(() => null);
            if (square) patch.app_icon_url = await uploadShopImage(vendor.id, new File([square], 'app-icon.png', { type: 'image/png' }));
            const { skipped } = await saveShopDetails(vendor.id, patch);
            // The manifest falls back to the plain logo when there is no square cut, so losing only
            // this column costs an installed app its shaped icon, not the shop its picture.
            if (skipped.includes('logo_url')) {
                note.textContent = 'The picture is safely stored, but this board cannot show a shop logo yet.';
                return;
            }
            go('/dashboard/shop');
        } catch (error) {
            note.textContent = error.message || 'That picture did not upload.';
        }
    });

    /* An upload that the database cannot hold is said out loud rather than reported as a save, because a
       shop owner who is told "saved" and sees nothing learns that the board lies. */
    const coverInput = document.getElementById('cover-file');
    coverInput.addEventListener('change', async () => {
        const file = coverInput.files?.[0];
        if (!file) return;
        const note = document.getElementById('cover-state');
        note.textContent = 'Uploading...';
        try {
            const url = await uploadShopImage(vendor.id, file);
            const { skipped } = await saveShopDetails(vendor.id, { banner_url: url });
            if (skipped.includes('banner_url')) {
                note.textContent = 'The picture is safely stored, but this board cannot show a cover band yet.';
                return;
            }
            go('/dashboard/shop');
        } catch (error) {
            note.textContent = error.message || 'That picture did not upload.';
        }
    });
}
