// verify.js
// The identity check that stands between a new shop or company and its first
// listing. A shop opens the moment it is written; posting is what waits.
//
// Two pictures are sent from the browser straight into the private identity_docs
// bucket, under the signed-in account's own folder — never through the backend,
// whose JSON body is deliberately small. Only the paths and the number go to the
// backend, which hands the selfie to Dojah (or queues it for a person when Dojah
// is not connected yet).

import { supabase } from '/js/config/supabaseClient.js?v=101';
import { BACKEND_URL } from '/js/config/backend.js?v=101';
import { esc } from '../format.js?v=101';
import { icon } from '../icons.js?v=101';

const ID_TYPES = [
    ['nin', 'NIN — National Identification Number', '11 digits', '11', 'numeric', 'e.g. 12345678901'],
    ['dl', "Driver's licence", 'the number printed on the licence', '20', 'text', 'e.g. ABC12345678'],
    ['passport', 'International passport', 'the number printed on the passport', '12', 'text', 'e.g. A12345678']
];

async function sessionAuth() {
    const { data: { session } } = await supabase.auth.getSession();
    return session;
}

function setBusy(button, busy, workingLabel) {
    if (!button) return;
    if (busy) {
        button.dataset.label = button.textContent;
        button.disabled = true;
        button.textContent = workingLabel || 'Working…';
    } else {
        button.disabled = false;
        button.textContent = button.dataset.label || button.textContent;
    }
}

// A phone camera makes 3–8 MB pictures; an identity photo does not need them,
// and a smaller JPEG also keeps a slow connection inside its patience.
async function prepareJpeg(file, maxSide) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) throw new Error('That picture could not be read. Try another photo.');
    return blob;
}

async function uploadPrivate(uid, file, kind, maxSide) {
    const blob = await prepareJpeg(file, maxSide);
    const name = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${kind}.jpg`;
    const path = `${uid}/${name}`;
    const { error } = await supabase.storage.from('identity_docs').upload(path, blob, {
        contentType: 'image/jpeg',
        upsert: false
    });
    if (error) {
        throw new Error(/bucket/i.test(error.message || '')
            ? 'Identity checks are not switched on yet.'
            : 'That picture could not be uploaded.');
    }
    return path;
}

async function readStatus(subjectType) {
    const session = await sessionAuth();
    if (!session) throw new Error('Sign in first');
    const response = await fetch(`${BACKEND_URL}/api/identity/status?subject_type=${subjectType}`, {
        headers: { Authorization: `Bearer ${session.access_token}` }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'The check could not be read.');
    return body;
}

const STATUS_WORDS = {
    none: 'Not started',
    pending: 'With KuikAR',
    verified: 'Verified',
    rejected: 'Did not match'
};

function statusCard(subjectType, subjectName, info) {
    const status = info.status || 'none';
    const back = '/dashboard';
    const what = subjectType === 'company' ? 'vacancy' : 'listing';
    const reader = subjectType === 'company' ? 'candidate' : 'buyer';

    if (status === 'verified') {
        return `
            <div class="wrap">
                <div class="card card-narrow">
                    <h1>${icon('shield-check', { class: 'mk-ico-sm' })} ${esc(subjectName)} is verified</h1>
                    <p class="muted">Your identity matched the ID you gave us. You can post ${what}s on the board.</p>
                    <div class="form-actions">
                        <a class="btn btn-primary" href="/dashboard/new">${icon('plus', { class: 'mk-ico-sm' })}Post a ${what}</a>
                        <a class="btn" href="${back}">Back to the dashboard</a>
                    </div>
                </div>
            </div>`;
    }

    if (status === 'pending') {
        return `
            <div class="wrap">
                <div class="card card-narrow">
                    <h1>Your identity check is with us</h1>
                    <p class="muted">${info.configured
                        ? 'The provider did not give an instant answer, so a person will look at it. Nothing else is needed from you.'
                        : 'KuikAR checks these by hand at the moment. Nothing else is needed from you.'}</p>
                    ${info.latest?.note ? `<p class="small muted">${esc(info.latest.note)}</p>` : ''}
                    <div class="form-actions">
                        <a class="btn" href="${back}">Back to the dashboard</a>
                    </div>
                </div>
            </div>`;
    }

    return `
        <div class="wrap">
            <div class="page-head">
                <h1>Verify your identity</h1>
                <p class="muted">One check, once. Posting on the board stays closed until it passes, and it is how a
                    ${reader} knows the person behind ${esc(subjectName)} gave us a real name.</p>
            </div>
            ${status === 'rejected' ? `
                <div class="notice notice-warn">
                    ${icon('triangle-alert', { class: 'mk-ico-sm' })}
                    The last check did not match. ${info.latest?.note ? esc(info.latest.note) : ''}
                    Try again with the exact details printed on the document.
                </div>` : ''}
            ${info.configured ? '' : `
                <div class="notice">
                    ${icon('info', { class: 'mk-ico-sm' })}
                    The instant provider is not connected yet, so a person at KuikAR checks this by hand.
                </div>`}

            <form class="card form-grid" id="identity-form">
                <label class="field">Full name on the document
                    <input class="input" name="legal_name" required maxlength="120" autocomplete="name"
                        placeholder="Exactly as printed">
                </label>

                <div class="form-two">
                    <label class="field">Identity number
                        <select class="input" name="id_type" required>
                            ${ID_TYPES.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field">The number
                        <input class="input" name="id_number" required inputmode="numeric" maxlength="17"
                            autocomplete="off" placeholder="e.g. 12345678901">
                        <span class="small muted" id="id-hint">11 digits</span>
                    </label>
                </div>

                <div class="form-two">
                    <label class="field">Photo of the identity document
                        <input class="input" type="file" id="doc-file" accept="image/*" capture="environment" required>
                        <span class="small muted">The side with your photo and number. A phone camera is fine.</span>
                        <span class="verify-preview" id="doc-preview"></span>
                    </label>
                    <label class="field">A selfie, face clear
                        <input class="input" type="file" id="selfie-file" accept="image/*" capture="user" required>
                        <span class="small muted">Taken now, in good light, nothing covering your face.</span>
                        <span class="verify-preview" id="selfie-preview"></span>
                    </label>
                </div>

                <label class="field verify-consent">
                    <input type="checkbox" name="consent" required>
                    <span>I am the person in these pictures, and KuikAR may check this name, number and these
                        pictures with its identity provider. I have read the
                        <a href="https://kuikar.com/privacy" target="_blank" rel="noopener">privacy page</a>.</span>
                </label>

                <div class="notice notice-trust">
                    ${icon('shield-check', { class: 'mk-ico-sm' })}
                    The pictures go into a private folder that no ${reader} can open. They are deleted as soon as the
                    check is answered; only the answer stays on your page.
                </div>

                <div class="form-actions">
                    <button class="btn btn-primary" type="submit">${icon('shield-check', { class: 'mk-ico-sm' })}Send the check</button>
                    <a class="btn" href="${back}">Cancel</a>
                    <span class="small muted" id="identity-state"></span>
                </div>
                <p class="notice notice-warn" role="alert" hidden></p>
            </form>
        </div>`;
}

export async function renderVerify(page, { vendor, employer, subjectType }) {
    const type = subjectType === 'company' ? 'company' : 'shop';
    const subjectName = type === 'company' ? employer?.company_name : vendor?.shop_name;

    let info;
    try {
        info = await readStatus(type);
    } catch (error) {
        page.innerHTML = `<div class="wrap"><div class="card card-narrow">
            <h1>Identity checks are not open yet</h1>
            <p class="muted">${esc(error.message || 'The check could not be read.')}</p>
            <div class="form-actions"><a class="btn" href="/dashboard">Back to the dashboard</a></div>
        </div></div>`;
        return;
    }

    page.innerHTML = statusCard(type, subjectName, info);
    const form = document.getElementById('identity-form');
    if (!form) return;

    const numberSelect = form.elements.id_type;
    const numberInput = form.elements.id_number;
    const hint = document.getElementById('id-hint');
    const syncNumber = () => {
        const rule = ID_TYPES.find(([value]) => value === numberSelect.value) || ID_TYPES[0];
        numberInput.maxLength = rule[3];
        numberInput.inputMode = rule[4];
        numberInput.placeholder = rule[5];
        hint.textContent = rule[2];
    };
    numberSelect.addEventListener('change', syncNumber);
    syncNumber();

    const preview = (input, target) => {
        input.addEventListener('change', () => {
            const file = input.files?.[0];
            target.innerHTML = '';
            if (!file) return;
            const img = document.createElement('img');
            img.src = URL.createObjectURL(file);
            img.alt = '';
            target.appendChild(img);
        });
    };
    preview(document.getElementById('doc-file'), document.getElementById('doc-preview'));
    preview(document.getElementById('selfie-file'), document.getElementById('selfie-preview'));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('button[type="submit"]');
        const note = document.getElementById('identity-state');
        const errorBox = form.querySelector('.notice-warn');
        const docFile = document.getElementById('doc-file').files?.[0];
        const selfieFile = document.getElementById('selfie-file').files?.[0];

        errorBox.hidden = true;
        if (!docFile || !selfieFile) {
            note.textContent = 'Both pictures are needed.';
            return;
        }

        setBusy(button, true, 'Sending…');
        try {
            const session = await sessionAuth();
            if (!session) throw new Error('Sign in first');

            note.textContent = 'Uploading the document…';
            const documentPath = await uploadPrivate(session.user.id, docFile, 'doc', 1600);
            note.textContent = 'Uploading the selfie…';
            const selfiePath = await uploadPrivate(session.user.id, selfieFile, 'selfie', 1280);

            note.textContent = 'Checking…';
            const response = await fetch(`${BACKEND_URL}/api/identity/submit`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify({
                    subject_type: type,
                    legal_name: form.elements.legal_name.value,
                    id_type: form.elements.id_type.value,
                    id_number: form.elements.id_number.value,
                    document_path: documentPath,
                    selfie_path: selfiePath,
                    consent: form.elements.consent.checked
                })
            });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(body.error || 'The check could not be sent.');

            info = await readStatus(type);
            page.innerHTML = statusCard(type, subjectName, {
                ...info,
                latest: { ...(info.latest || {}), note: body.message || info.latest?.note }
            });
        } catch (error) {
            errorBox.textContent = error.message || 'The check could not be sent.';
            errorBox.hidden = false;
            note.textContent = '';
            setBusy(button, false);
        }
    });
}
