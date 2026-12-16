// shop-details.js
// The shop's own card: what buyers see at the top of its page.

import { saveShopDetails, directoryVisibility } from '../api.js?v=142';
import { uploadShopImage } from '../upload.js?v=142';
import { go } from '../nav.js?v=142';
import { esc, NIGERIAN_STATES } from '../format.js?v=142';
import { tabs } from './tabs.js?v=142';
import { icon } from '../icons.js?v=142';

export async function renderShopDetails(page, { vendor }) {
    const hiddenFromDirectory = await directoryVisibility(vendor.id).catch(() => null);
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
                    ${hiddenFromDirectory === null ? '' : `
                    <label class="pick-row">
                        <input type="checkbox" name="hide_from_directory" ${hiddenFromDirectory ? 'checked' : ''}>
                        Keep my shop out of the public shops list on KuikAR POS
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

                <div class="card">
                    <h3>${icon('camera', { class: 'mk-ico-sm' })}Shop logo</h3>
                    <p class="small muted">Square pictures look best. It appears beside your shop name.</p>
                    <div id="logo-preview" class="logo-preview">
                        ${vendor.logo_url
                            ? `<img src="${esc(vendor.logo_url)}" alt="" width="80" height="80">`
                            : '<span class="muted small">No logo yet.</span>'}
                    </div>
                    <input class="input" type="file" id="logo-file" accept="image/*">
                    <p class="small muted" id="logo-state"></p>
                </div>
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
            if ('hide_from_directory' in patch) {
                patch.hide_from_directory = form.querySelector('[name="hide_from_directory"]').checked;
            }
            await saveShopDetails(vendor.id, patch);
            state.textContent = 'Saved.';
            go('/dashboard/shop');
        } catch (error) {
            button.disabled = false;
            state.textContent = error.message || 'That did not save.';
        }
    });

    const fileInput = document.getElementById('logo-file');
    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        const note = document.getElementById('logo-state');
        note.textContent = 'Uploading...';
        try {
            const url = await uploadShopImage(vendor.id, file);
            await saveShopDetails(vendor.id, { logo_url: url });
            go('/dashboard/shop');
        } catch (error) {
            note.textContent = error.message || 'That picture did not upload.';
        }
    });
}
