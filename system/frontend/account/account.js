// account.js — the KuikAR account page at account.kuikar.com.
//
// One personal account, opened once, that holds every setting a person has and
// lists what they can open: the market as a buyer, and every business they
// started. The business is a separate login (its own password) so it can carry
// staff and outlive a personal password change; ownership is what lets this page
// open it without asking for that password again.
//
// Every call to the backend carries the Supabase access token. The backend
// decides from that token what the person owns — nothing here is trusted with
// an id it could swap.

import { supabase } from '/js/config/supabaseClient.js?v=169';
import { BACKEND_URL } from '/js/config/backend.js?v=169';
import { esc, NIGERIAN_STATES } from '/market/js/format.js?v=169';
import { squareIconBlob } from '/js/utils/appicon.js?v=169';
import { rememberSession, sessionReady, signOutEverywhere, watchSession } from '/js/utils/sessionBridge.js?v=169';
import { productMark } from '/landing/product-list.js?v=169';
import { accountDoors, SIGN_OUT_LABEL } from '/js/utils/account-menu.js?v=169';

/* The page talks to the API through its own address. worker.js hands /api/* to the
   service on every kuikar.com host, so a call here is same-origin: no preflight
   before each save, and the shared sign-in cookie needs no cross-origin
   permission. Only off kuikar.com — a local preview — is the apex named outright. */
const API = location.hostname.endsWith('kuikar.com') ? '' : BACKEND_URL;

const ACCOUNT_DOMAIN = '@kuikar.com';
const hub = document.getElementById('hub');

let overview = null;
let notice = '';
let tab = window.location.hash === '#create' ? 'create' : 'signin';
let accountPrefs = null;
let prefsStored = false;
let security = null;
let securityStep = 'idle';
let securityHint = '';
let questionsOpen = false;
let recovery = window.location.hash === '#recover' ? { step: 'username' } : null;
let lastUsername = '';

// What KuikAR has asked this person to sign, what they already signed, and which sheet is open.
// Read after the account is known, because a document nobody is signed in as cannot be bound.
let documents = [];
let signings = [];
let signingDoc = '';
let withdrawing = '';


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

function showError(form, message) {
    const box = form.querySelector('.acc-error')
        || form.closest('.acc-card')?.querySelector('.acc-error')
        || form.parentElement?.querySelector('.acc-error');
    if (!box) return;
    box.textContent = message;
    box.hidden = false;
}

async function sessionToken() {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token || '';
}

// Reads the signed-in person's world. A 401 means the session's login is not a
// personal account (a business handle typed into the sign-in form, say), so the
// browser is signed out rather than left in a state the page cannot explain.
async function readOverview() {
    const token = await sessionToken();
    if (!token) return null;
    const response = await fetch(`${API}/api/account/overview`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    if (response.status === 401) {
        await supabase.auth.signOut();
        return null;
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Could not read your account');
    return body;
}

async function hubCall(path, payload) {
    const token = await sessionToken();
    if (!token) throw new Error('Sign in first');
    const response = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Something went wrong');
    return body;
}

// Preferences live on the person's account row, so every product picks them up
// at sign-in. `stored` is false while the account table has no place for them
// yet; the page still shows the choices, they just save nothing.
async function readPrefs() {
    const token = await sessionToken();
    if (!token) return;
    const response = await fetch(`${API}/api/account/prefs`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    const body = await response.json().catch(() => ({}));
    accountPrefs = body.preferences || {};
    prefsStored = response.ok && body.stored === true;
    // The saved choice arrives after the head script has painted this device's own, so it is adopted
    // only where nothing has been chosen here yet: an account written from this browser cannot undo a
    // switch thrown a moment ago, and a browser that has never chosen gets the look it earns.
    if (accountPrefs.theme === 'dark' || accountPrefs.theme === 'light') {
        window.KuikarLights?.sync(accountPrefs.theme);
    }
}

async function savePrefs(patch) {
    const token = await sessionToken();
    if (!token) throw new Error('Sign in first');
    const response = await fetch(`${API}/api/account/prefs`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(patch)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Could not save preferences');
    return body.preferences || {};
}

/* The document archive is read after the account is known and a failure is silent: a hub that
   cannot reach it must still show everything else a person owns, and the signing is offered
   again the moment the page is opened with the network back. */
async function readDocuments() {
    const token = await sessionToken();
    if (!token) return;
    const response = await fetch(`${API}/api/account/documents`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) return;
    const body = await response.json().catch(() => ({}));
    documents = body.documents || [];
    signings = body.signings || [];
    if (!signingDoc && !withdrawing) return;
    if (!documents.some((doc) => doc.code === signingDoc)) signingDoc = '';
    if (!signings.some((row) => row.code === withdrawing)) withdrawing = '';
}

async function signInPersonal(username, password) {
    const { error } = await supabase.auth.signInWithPassword({
        email: `${username}${ACCOUNT_DOMAIN}`,
        password
    });
    if (error) throw new Error('That username or password is not right');
    const next = await readOverview();
    if (!next) {
        await supabase.auth.signOut();
        throw new Error('That login is not a personal KuIKAR account. Sign in with the username alone, not a business handle.');
    }
    // Settle the shared cookie before the page paints its product doors: a
    // person who clicks one straight away must not beat the cookie there.
    await rememberSession();
    await readPrefs().catch(() => null);
    security = await readSecurity().catch(() => null);
    await readDocuments().catch(() => null);
    return next;
}

// Recovery settings: whether the saved contact is verified, and the questions
// chosen. `ready` is false until migration 030 is pasted, and the card says so
// instead of pretending a save went somewhere.
async function readSecurity() {
    const token = await sessionToken();
    if (!token) return null;
    const response = await fetch(`${API}/api/account/security`, {
        headers: { Authorization: `Bearer ${token}` }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'Could not read your recovery settings');
    return body;
}

// The way back in is walked signed out, so it carries no token.
async function publicCall(path, payload) {
    const response = await fetch(`${API}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || 'That did not work. Try again.');
    return body;
}

/* ---------- Drawing ---------- */

// A picture is the person, a letter is the stand-in: both are the same disc, so
// a row never jumps when a picture arrives.
function avatarBadge(account) {
    const letter = String(account.display_name || account.username || '?').trim().charAt(0).toUpperCase();
    return account.avatar_url
        ? `<span class="acc-avatar"><img src="${esc(account.avatar_url)}" alt=""></span>`
        : `<span class="acc-avatar acc-avatar-letter" aria-hidden="true">${esc(letter)}</span>`;
}

/* ---------- The bar's account door ---------- */

// Same two letters the other product bars show, so a person meets one face at
// the top of every KuikAR page.
function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

let barDoorEl = null;
let barMenuEl = null;

function setBarMenu(open) {
    if (!barMenuEl || !barDoorEl) return;
    barMenuEl.hidden = !open;
    barDoorEl.setAttribute('aria-expanded', String(open));
}

// The bar is not inside #hub, so a repaint of the page does not rebuild it and
// every state change re-mounts the door. Signed out it is the Account mark from
// the one product catalogue, and it jumps to the forms below. Signed in it is the
// person's own picture or initials and opens their settings. Nothing announces
// the sign-in: a face in the bar is the proof, and the page has no room left for
// a card that says it twice.
function mountBar() {
    const links = document.querySelector('body > .nav .nav-links');
    const anchor = links?.querySelector('.nav-login');
    if (!anchor) return;
    const account = overview ? overview.account : null;
    const name = account ? (account.display_name || account.username) : '';
    const face = !account ? productMark('Account', 'disc-glyph')
        : account.avatar_url ? `<img src="${esc(account.avatar_url)}" alt="">`
        : `<span aria-hidden="true">${esc(initials(name))}</span>`;

    const menu = !account ? '' : `
        <div class="nav-acct-menu" id="nav-acct-menu" role="group" aria-label="Your account" hidden>
            <p class="nav-acct-who">${esc(name)}<span>@${esc(account.username)} · a name, not a mailbox</span></p>
            ${accountDoors({ onAccountPage: true }).map((door) =>
                `<a class="nav-acct-row" href="${door.href}">${esc(door.label)}</a>`).join('')}
            <div class="nav-acct-foot">
                <button type="button" class="nav-acct-row" id="acc-signout">${SIGN_OUT_LABEL}</button>
            </div>
        </div>`;

    // A panel left behind by the signed-in mount would still be clickable here.
    links.querySelector('.nav-acct-menu')?.remove();
    anchor.outerHTML = (account
        ? `<button type="button" class="nav-login is-signed${account.avatar_url ? ' has-photo' : ''}"
                aria-expanded="false" aria-controls="nav-acct-menu"
                aria-label="Your account — @${esc(account.username)}" title="${esc(name)}">${face}</button>`
        : `<a class="nav-login" href="#acc-auth" aria-label="Sign in to your KuikAR account" title="Sign in">${face}</a>`) + menu;

    barDoorEl = links.querySelector('.nav-login');
    barMenuEl = links.querySelector('.nav-acct-menu');
    if (!barMenuEl) return;

    barDoorEl.addEventListener('click', () => setBarMenu(barMenuEl.hidden));
    barMenuEl.addEventListener('click', (event) => {
        if (event.target.closest('a,button')) setBarMenu(false);
    });
    barMenuEl.querySelector('#acc-signout')?.addEventListener('click', signOutFromBar);
}

// One sign-out ends the session everywhere, because the seal is shared.
async function signOutFromBar() {
    await signOutEverywhere();
    overview = null;
    notice = '';
    tab = 'signin';
    accountPrefs = null;
    prefsStored = false;
    security = null;
    securityStep = 'idle';
    securityHint = '';
    questionsOpen = false;
    recovery = null;
    lastUsername = '';
    paint();
}

/* A click outside the door, or Escape, ends the menu the same way the Products
   panel does. These listeners belong to the module, not to one mounting of the
   door, so repainting the page cannot stack them up. */
document.addEventListener('click', (event) => {
    if (!barMenuEl || barMenuEl.hidden) return;
    if (event.target.closest('.nav-login, .nav-acct-menu')) return;
    setBarMenu(false);
});
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !barMenuEl || barMenuEl.hidden) return;
    setBarMenu(false);
    barDoorEl?.focus();
});

// Square, 512px and JPEG: a profile picture is looked at at 40–64px, so anything
// larger only spends the person's data allowance.
async function squareJpeg(file, size = 512) {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.getContext('2d').drawImage(
        bitmap,
        (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side,
        0, 0, size, size
    );
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('That picture could not be read. Try another one.');
    return blob;
}

async function uploadAvatar(file) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const blob = await squareJpeg(file);
    const path = `avatars/${session.user.id}/${Date.now().toString(36)}.jpg`;
    const { error } = await supabase.storage.from('item_images').upload(path, blob, {
        contentType: 'image/jpeg',
        upsert: false
    });
    if (error) throw new Error('That picture could not be uploaded. Try another one.');
    return supabase.storage.from('item_images').getPublicUrl(path).data.publicUrl;
}

/* A business wears one brand instead of uploading the same logo three times. What is chosen here is copied by
   the backend onto the till, the shop page and the hiring page (POST /api/account/business/:id/brand), which
   is also where an installed app gets its icon — so the square is cut here, from the same picture, exactly as
   the terminal cuts one in appicon.js. Files land in brand/<this person's id>/, the one folder Storage lets
   them write (050) and the only folder the backend will accept a link to. */
const BRAND_MAX_BYTES = 3 * 1024 * 1024;

async function uploadBrand(kind, file) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error('Sign in first');
    const ext = String(file.name?.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'png';
    const path = `brand/${session.user.id}/${kind}-${Date.now().toString(36)}.${ext}`;
    const { error } = await supabase.storage.from('item_images').upload(path, file, {
        contentType: file.type || 'image/png',
        upsert: false
    });
    if (error) throw new Error('That picture could not be uploaded. Try another one.');
    return supabase.storage.from('item_images').getPublicUrl(path).data.publicUrl;
}

function brandNote(businessId, message) {
    const note = hub.querySelector(`[data-brand-state="${businessId}"]`);
    if (!note) return;
    note.textContent = message || '';
    note.hidden = !message;
}

async function saveBrandPicture(businessId, input, kind) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
        return brandNote(businessId, 'Choose an image file.');
    }
    if (file.size > BRAND_MAX_BYTES) {
        return brandNote(businessId, 'That picture is over 3 MB. A smaller one loads faster for everyone.');
    }

    brandNote(businessId, kind === 'logo' ? 'Uploading the logo and building its square icon…' : 'Uploading the cover…');
    try {
        const payload = {};
        if (kind === 'logo') {
            payload.logo_url = await uploadBrand('logo', file);
            /* The square is a courtesy, not a condition: a file the canvas cannot read (an SVG or a HEIC)
               still becomes the logo, and the installed app keeps whatever icon was last built. */
            const square = await squareIconBlob(file, '#ffffff').catch(() => null);
            if (square) payload.app_icon_url = await uploadBrand('icon', new File([square], 'app-icon.png', { type: 'image/png' }));
        } else {
            payload.banner_url = await uploadBrand('banner', file);
        }
        await hubCall(`/api/account/business/${businessId}/brand`, payload);
        overview = await readOverview();
        notice = kind === 'logo'
            ? (payload.app_icon_url
                ? 'Logo set. The till, the shop page and the hiring page now wear it, and so does the app icon when someone adds one of them to a Home Screen.'
                : 'Logo set, but this browser could not cut a square icon from that file, so the app icon stays as it was.')
            : 'Cover set — it is the band across the top of your shop page.';
        paint();
    } catch (error) {
        brandNote(businessId, error.message);
    }
}

async function clearBrand(businessId, button) {
    setBusy(button, true, 'Removing…');
    try {
        await hubCall(`/api/account/business/${businessId}/brand`, {
            logo_url: '', app_icon_url: '', banner_url: ''
        });
        overview = await readOverview();
        notice = 'The brand is removed. Each product keeps working with its plain name.';
        paint();
    } catch (error) {
        brandNote(businessId, error.message);
        setBusy(button, false);
    }
}

function paint() {
    if (!overview) return paintSignedOut();
    return paintSignedIn();
}

function paintSignedOut(message) {
    document.title = recovery ? 'A way back in — KuikAR account' : 'Sign in — KuikAR account';
    hub.innerHTML = `
        <header class="acc-head">
            <h1>${recovery ? 'Find your way back in' : 'Sign in to your KuikAR account'}</h1>
            <p>${recovery
                ? 'Two things can prove an account whose password is forgotten: the answers you set, or a code to the email you verified. Neither one emails a password.'
                : 'One account holds your details, your businesses and the tools they open.'}</p>
        </header>

        ${recovery ? '' : `
        <ul class="acc-points">
            <li>One sign-in opens the market, the job board, a till and the bill page.</li>
            <li>Each business keeps its own login, so staff can join without yours.</li>
            <li>Your handle is a name, not a mailbox — nothing is ever sent to it.</li>
        </ul>`}

        ${recovery ? recoveryPanel() : `
        <div class="acc-card acc-auth" id="acc-auth">
            <div class="acc-tabs" role="tablist" aria-label="Account">
                <button type="button" class="acc-tab" role="tab" data-tab="signin" aria-selected="${tab === 'signin'}">Sign in</button>
                <button type="button" class="acc-tab" role="tab" data-tab="create" aria-selected="${tab === 'create'}">Create account</button>
            </div>

            <form id="acc-signin" class="acc-form" ${tab === 'create' ? 'hidden' : ''}>
                <label class="acc-field">Username
                    <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="the name before @kuikar.com" required>
                    <span class="acc-hint">Your handle is this username followed by @kuikar.com.</span>
                </label>
                <label class="acc-field">Password
                    <input name="password" type="password" autocomplete="current-password" required>
                </label>
                <button class="clay-btn clay-btn-primary" type="submit">Sign in</button>
                <button type="button" class="acc-link" id="acc-forgot">Forgot your password?</button>
            </form>

            <form id="acc-create" class="acc-form" ${tab === 'signin' ? 'hidden' : ''}>
                <label class="acc-field">Username
                    <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="3" maxlength="30" pattern="[a-z0-9][a-z0-9._-]{2,29}" placeholder="e.g. bala" required>
                    <span class="acc-hint">3–30 characters: letters, numbers, dots, dashes, underscores. It becomes your handle.</span>
                </label>
                <label class="acc-field">Display name (optional)
                    <input name="display_name" maxlength="60" autocomplete="name">
                </label>
                <label class="acc-field">Password
                    <input name="password" type="password" minlength="8" autocomplete="new-password" required>
                    <span class="acc-hint">At least 8 characters.</span>
                </label>
                <label class="acc-field">Recovery email or phone (optional)
                    <input name="recovery_contact" maxlength="160" placeholder="Only used to help you get back in">
                    <span class="acc-hint">Set up a way back in after the account opens: two private questions, or a code to this email.</span>
                </label>
                <div class="honeypot" aria-hidden="true">
                    <label>Company website<input name="company_website" tabindex="-1" autocomplete="off"></label>
                </div>
                <button class="clay-btn clay-btn-primary" type="submit">Create my account</button>
                <p class="acc-fine">The account opens instantly — nobody reviews it. Your handle is a name, not a mailbox: nothing is ever sent to <strong>username@kuikar.com</strong>.</p>
            </form>

            ${message ? `<p class="acc-notice" role="status">${esc(message)}</p>` : ''}
            <p class="acc-error" role="alert" hidden></p>
        </div>`}`;

    if (recovery) {
        hub.querySelectorAll('[data-recover-back]').forEach((button) => {
            button.addEventListener('click', () => {
                recovery = null;
                tab = 'signin';
                if (window.location.hash === '#recover') {
                    history.replaceState(null, '', window.location.pathname);
                }
                paintSignedOut();
            });
        });

        const startForm = document.getElementById('acc-recover-start');
        startForm?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = startForm.querySelector('button[type="submit"]');
            setBusy(button, true, 'Looking…');
            const data = new FormData(startForm);
            const username = String(data.get('username') || '').toLowerCase().replace(/\s+/g, '');
            try {
                const result = await publicCall('/api/recover/start', {
                    username,
                    company_website: String(data.get('company_website') || '')
                });
                lastUsername = result.username || username;
                recovery = result.step === 'questions'
                    ? { step: 'questions', username: lastUsername, questions: result.questions || [] }
                    : { step: 'code', username: lastUsername, hint: result.hint || 'your email' };
                paintSignedOut();
            } catch (error) {
                showError(startForm, error.message);
                setBusy(button, false);
            }
        });

        const answersForm = document.getElementById('acc-answers');
        answersForm?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = answersForm.querySelector('button[type="submit"]');
            setBusy(button, true, 'Checking…');
            const data = new FormData(answersForm);
            try {
                const result = await publicCall('/api/recover/answer', {
                    username: lastUsername,
                    answers: recovery.questions.map((question) => ({
                        id: question.id,
                        answer: String(data.get(`a${question.id}`) || '')
                    }))
                });
                recovery = { step: 'reset', username: lastUsername, ticket: result.ticket };
                paintSignedOut();
            } catch (error) {
                showError(answersForm, error.message);
                setBusy(button, false);
            }
        });

        const codeForm = document.getElementById('acc-code');
        codeForm?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = codeForm.querySelector('button[type="submit"]');
            setBusy(button, true, 'Checking…');
            const data = new FormData(codeForm);
            try {
                const result = await publicCall('/api/recover/code', {
                    username: lastUsername,
                    code: String(data.get('code') || '')
                });
                recovery = { step: 'reset', username: lastUsername, ticket: result.ticket };
                paintSignedOut();
            } catch (error) {
                showError(codeForm, error.message);
                setBusy(button, false);
            }
        });

        const resetForm = document.getElementById('acc-reset');
        resetForm?.addEventListener('submit', async (event) => {
            event.preventDefault();
            const data = new FormData(resetForm);
            const password = String(data.get('password') || '');
            if (password !== String(data.get('repeat') || '')) {
                showError(resetForm, 'The two passwords are not the same.');
                return;
            }
            const button = resetForm.querySelector('button[type="submit"]');
            setBusy(button, true, 'Changing…');
            try {
                await publicCall('/api/recover/reset', { ticket: recovery.ticket, password });
                recovery = { step: 'done' };
                paintSignedOut();
            } catch (error) {
                showError(resetForm, error.message);
                setBusy(button, false);
            }
        });
        return;
    }

    hub.querySelectorAll('[data-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            tab = button.dataset.tab;
            paintSignedOut();
        });
    });

    document.getElementById('acc-forgot')?.addEventListener('click', () => {
        recovery = { step: 'username' };
        history.replaceState(null, '', `${window.location.pathname}#recover`);
        paintSignedOut();
    });

    const signInForm = document.getElementById('acc-signin');
    signInForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = signInForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Signing in…');
        const data = new FormData(signInForm);
        const username = String(data.get('username') || '').toLowerCase().replace(/\s+/g, '');
        try {
            overview = await signInPersonal(username, String(data.get('password') || ''));
            notice = '';
            paint();
        } catch (error) {
            showError(signInForm, error.message);
            setBusy(button, false);
        }
    });

    const createForm = document.getElementById('acc-create');
    createForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = createForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Opening…');
        const data = new FormData(createForm);
        const username = String(data.get('username') || '').toLowerCase().replace(/\s+/g, '');
        const password = String(data.get('password') || '');
        try {
            const response = await fetch(`${API}/api/account/join`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username,
                    password,
                    display_name: String(data.get('display_name') || ''),
                    recovery_contact: String(data.get('recovery_contact') || ''),
                    company_website: String(data.get('company_website') || '')
                })
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error || 'That account could not be opened');
            overview = await signInPersonal(username, password);
            notice = 'Your personal account is open. Finish your details below — they carry into every KuIKAR product.';
            paint();
            document.getElementById('acc-finish')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (error) {
            showError(createForm, error.message);
            setBusy(button, false);
        }
    });

    mountBar();
}

/* ---------- A business, and the boards it can stand on ---------- */

const stateOptions = () => NIGERIAN_STATES.map((state) => `<option value="${esc(state)}">${esc(state)}</option>`).join('');

const CURRENCIES = [['NGN', 'Naira'], ['USD', 'US dollar'], ['GBP', 'Pound'], ['EUR', 'Euro']];

function preferencesCard() {
    const prefs = accountPrefs || {};
    const theme = prefs.theme === 'dark' ? 'dark' : 'light';
    const currency = CURRENCIES.some(([code]) => code === prefs.currency) ? prefs.currency : 'NGN';
    const region = NIGERIAN_STATES.includes(prefs.region) ? prefs.region : '';
    return `
        <section class="acc-card" id="acc-prefs">
            <h2 class="acc-h2">Preferences</h2>
            <p class="acc-fine" style="margin-top: 6px;">Kept with your account, so the market, job board and point of sale look the same wherever you sign in.</p>
            <form id="acc-prefs-form" class="acc-form" style="margin-top: 16px;">
                <div class="biz-two">
                    <label class="acc-field">Theme
                        <select name="theme">
                            <option value="light" ${theme === 'light' ? 'selected' : ''}>Light</option>
                            <option value="dark" ${theme === 'dark' ? 'selected' : ''}>Dark</option>
                        </select>
                    </label>
                    <label class="acc-field">Currency
                        <select name="currency">
                            ${CURRENCIES.map(([code, label]) => `<option value="${code}" ${currency === code ? 'selected' : ''}>${label} (${code})</option>`).join('')}
                        </select>
                    </label>
                </div>
                <div class="biz-two">
                    <label class="acc-field">Region
                        <select name="region">
                            <option value="">No region</option>
                            ${NIGERIAN_STATES.map((state) => `<option value="${esc(state)}" ${region === state ? 'selected' : ''}>${esc(state)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="acc-field">Language
                        <select name="language" disabled><option value="en">English</option></select>
                        <span class="acc-hint">English for now; more are planned.</span>
                    </label>
                </div>
                <button class="clay-btn clay-btn-sm" type="submit">Save preferences</button>
            </form>
            <p class="acc-fine" style="margin-top: 12px;">${prefsStored
                ? 'Saved to your account.'
                : 'Account storage for preferences is not switched on yet, so these choices save nowhere for now.'}</p>
            <p class="acc-error" role="alert" hidden></p>
        </section>`;
}

/* ---------- Documents between you and KuikAR ----------

   A business that lets KuikAR hold information about the people it serves needs a written
   agreement with us, and it is not going to print, sign, scan and post paper to a company it has
   never met. So the words are shown here in full, the signature is the name copied in capitals
   from an identification document, and what is kept beside it is the date, the role, the business,
   and the fingerprint of exactly this text.

   Nothing here is agreed by a tick nobody read: the signature stays locked until the words have
   been scrolled to their end, and a withdrawn agreement is recorded as an ending rather than as a
   signing that quietly stops existing — the signing did happen, and a record that forgot it would
   be worth nothing in a dispute. */

const ID_TYPES = [
    ['national_id', 'National ID card'],
    ['passport', 'Passport'],
    ['drivers_license', "Driver's licence"],
    ['voter_card', 'Voter card'],
    ['other', 'Something else']
];

const CERT_DOOR = 'https://kuikar.com/agreement?c=';
const printOf = (hash) => String(hash || '').slice(0, 10).toUpperCase();

function signingSheet(doc) {
    const businesses = (overview && overview.businesses) || [];
    return `
        <form class="doc-form" data-doc-form="${esc(doc.code)}">
            <p class="doc-lead">These are the words, whole. Read them, then write your name in capitals exactly as it appears on your identification document. That is the signature.</p>
            <div class="doc-text" data-doc-text tabindex="0">${(doc.paragraphs || []).map((line) => `<p>${esc(line)}</p>`).join('')}</div>
            <p class="acc-hint" data-doc-lock>Read to the end of the words to unlock your signature.</p>
            <div class="biz-two">
                <label class="acc-field">Your name, in capitals
                    <input name="full_name" maxlength="120" autocomplete="name" spellcheck="false" placeholder="ADEBAYO OLUWASEUN" required>
                    <span class="acc-hint">As printed on the document, not as you usually write it.</span>
                </label>
                <label class="acc-field">Identification document
                    <select name="id_type" required>${ID_TYPES.map(([value, label]) => `<option value="${value}">${esc(label)}</option>`).join('')}</select>
                </label>
            </div>
            <div class="biz-two">
                <label class="acc-field">Its number
                    <input name="id_number" maxlength="60" spellcheck="false" required>
                    <span class="acc-hint">Held by KuikAR. It never appears on a certificate another person can read.</span>
                </label>
                <label class="acc-field">Your role there
                    <input name="role" maxlength="60" placeholder="Owner, Medical Director, Manager" required>
                </label>
            </div>
            <div class="biz-two">
                <label class="acc-field">Business this binds
                    <input name="org_name" maxlength="120" list="doc-businesses" placeholder="Legal name, as registered" required>
                    <datalist id="doc-businesses">${businesses.map((business) => `<option value="${esc(business.name)}"></option>`).join('')}</datalist>
                </label>
                <label class="acc-field">RC or registration number
                    <input name="org_rc" maxlength="40" spellcheck="false">
                    <span class="acc-hint">Optional, and useful when the business is registered.</span>
                </label>
            </div>
            <div class="biz-two">
                <label class="acc-field">Business email
                    <input name="org_email" type="email" maxlength="160">
                </label>
                <label class="acc-field">Business phone
                    <input name="org_phone" maxlength="24" inputmode="tel">
                </label>
            </div>
            <label class="doc-claim">
                <input type="checkbox" name="authority" required>
                <span>I hold the role above and may sign this agreement for the business named.</span>
            </label>
            <button class="clay-btn clay-btn-primary" type="submit" data-doc-sign disabled>Sign it in capitals</button>
            <p class="acc-fine">Kept with the fingerprint of these words: <strong>${esc(printOf(doc.fingerprint))}</strong>. A copy goes to your email.</p>
            <p class="acc-error" role="alert" hidden></p>
        </form>`;
}

function endingForm(doc) {
    return `
        <form class="doc-form doc-end" data-doc-end="${esc(doc.code)}">
            <p class="doc-lead">Write your name in capitals exactly as you signed it. The signing stays on the record — what changes is that from this moment the agreement is over, which may end the service that rested on it.</p>
            <label class="acc-field">Your name, as signed
                <input name="full_name" maxlength="120" spellcheck="false" required>
            </label>
            <button class="clay-btn clay-btn-sm" type="submit">End the agreement</button>
            <p class="acc-error" role="alert" hidden></p>
        </form>`;
}

function documentRow(doc) {
    const open = signingDoc === doc.code;
    const stamp = doc.state === 'signed'
        ? `<span class="acc-pill ok">Signed ${esc(when(doc.signed_at))}</span>`
        : doc.state === 'withdrawn' ? '<span class="acc-pill">Ended</span>' : '';
    const doors = [];
    if (doc.signable && doc.state !== 'signed') {
        doors.push(`<button class="clay-btn clay-btn-sm" type="button" data-doc-open="${esc(doc.code)}">${open ? 'Put it away' : 'Read and sign'}</button>`);
    }
    if (doc.print_path) {
        doors.push(`<a class="clay-btn clay-btn-sm" href="https://kuikar.com${esc(doc.print_path)}" target="_blank" rel="noopener">Open the printable form</a>`);
    }
    if (doc.state === 'signed') {
        doors.push(`<a class="clay-btn clay-btn-sm" href="${CERT_DOOR}${encodeURIComponent(doc.reference)}" target="_blank" rel="noopener">Read the certificate</a>`);
        doors.push(`<button class="clay-btn clay-btn-sm doc-danger" type="button" data-doc-end-open="${esc(doc.code)}">${withdrawing === doc.code ? 'Never mind' : 'End it'}</button>`);
    }
    return `
        <div class="doc-row${open || withdrawing === doc.code ? ' is-open' : ''}">
            <div class="doc-head">
                <strong>${esc(doc.title)}</strong>
                <span class="doc-version">version ${doc.version}</span>
                ${stamp}
            </div>
            <p class="acc-fine">${esc(doc.blurb)}</p>
            ${doors.length ? `<div class="doc-doors">${doors.join('')}</div>` : ''}
            ${open ? signingSheet(doc) : ''}
            ${withdrawing === doc.code && doc.state === 'signed' ? endingForm(doc) : ''}
        </div>`;
}

function documentsCard() {
    const rows = documents.length
        ? documents.map(documentRow).join('')
        : '<p class="acc-empty">Nothing needs your signature today. When KuikAR issues a document, it appears here with its full text.</p>';
    const signed = signings.filter((row) => row.action === 'sign');
    return `
        <section class="acc-card" id="acc-documents">
            <h2 class="acc-h2">Documents</h2>
            <p class="acc-fine">Agreements between your business and KuikAR, kept with your account rather than on anyone's desk. Signing one records who wrote the name, in what role, for which business, when, and which version of the words they were shown.</p>
            <div class="doc-list">${rows}</div>
            ${signed.length ? `
            <p class="acc-h2 doc-history-head">Your signatures</p>
            <ul class="doc-history">
                ${signed.map((row) => {
                    const ended = signings.some((other) => other.action === 'withdraw' && other.ref_id === row.id);
                    return `<li><a href="${CERT_DOOR}${encodeURIComponent(row.code)}" target="_blank" rel="noopener">${esc(row.doc_title)} <span class="acc-pill${ended ? '' : ' ok'}">${ended ? 'Ended' : 'In force'}</span></a>
                        <span>${esc(row.org_name)} · ${esc(when(row.created_at))} · ${esc(row.code)}</span></li>`;
                }).join('')}
            </ul>` : ''}
        </section>`;
}

/* ---------- A way back in ---------- */

function when(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? ''
        : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Walked signed out, so nothing here says whether a username exists until the
// backend answers — and a missing account gets the same honest answer as one
// with no way back.
function recoveryPanel() {
    const step = recovery.step;

    if (step === 'questions') {
        return `
            <div class="acc-card acc-auth">
                <h2 class="acc-h2">Answer your two questions</h2>
                <p class="acc-fine">For @${esc(recovery.username)}. The answers are compared with fingerprints kept when you
                    chose them; capital letters and extra spaces do not matter, the words do.</p>
                <form id="acc-answers" class="acc-form">
                    ${recovery.questions.map((question) => `
                    <label class="acc-field">${esc(question.text)}
                        <input name="a${question.id}" maxlength="80" autocomplete="off" required>
                    </label>`).join('')}
                    <button class="clay-btn clay-btn-primary" type="submit">Check my answers</button>
                    <p class="acc-error" role="alert" hidden></p>
                </form>
                <button type="button" class="acc-back" data-recover-back>Use a different username</button>
            </div>`;
    }

    if (step === 'code') {
        return `
            <div class="acc-card acc-auth">
                <h2 class="acc-h2">The code sent to ${esc(recovery.hint || 'your email')}</h2>
                <p class="acc-fine">Six digits, good for 15 minutes and once. If it does not arrive, look in the spam folder —
                    KuIKAR sends nothing else to that address.</p>
                <form id="acc-code" class="acc-form">
                    <label class="acc-field">Code
                        <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required>
                    </label>
                    <button class="clay-btn clay-btn-primary" type="submit">Check the code</button>
                    <p class="acc-error" role="alert" hidden></p>
                </form>
                <button type="button" class="acc-back" data-recover-back>Use a different username</button>
            </div>`;
    }

    if (step === 'reset') {
        return `
            <div class="acc-card acc-auth">
                <h2 class="acc-h2">Set a new password</h2>
                <p class="acc-fine">For @${esc(recovery.username)}. Eight characters or more. Nothing else about the account changes.</p>
                <form id="acc-reset" class="acc-form">
                    <label class="acc-field">New password
                        <input name="password" type="password" minlength="8" autocomplete="new-password" required>
                    </label>
                    <label class="acc-field">Repeat it
                        <input name="repeat" type="password" minlength="8" autocomplete="new-password" required>
                    </label>
                    <button class="clay-btn clay-btn-primary" type="submit">Change my password</button>
                    <p class="acc-error" role="alert" hidden></p>
                </form>
                <p class="acc-fine">A reset cannot sign out a device that is already open. If someone else may be signed in,
                    sign out there when you can.</p>
            </div>`;
    }

    if (step === 'done') {
        return `
            <div class="acc-card acc-auth">
                <h2 class="acc-h2">Password changed</h2>
                <p class="acc-fine">Sign in with the new one — the market, the job board and every business you run open
                    from the same account.</p>
                <button class="clay-btn clay-btn-primary" type="button" data-recover-back>Sign in</button>
            </div>`;
    }

    return `
        <div class="acc-card acc-auth">
            <h2 class="acc-h2">Whose account?</h2>
            <p class="acc-fine">The username before @kuikar.com. Two things can prove an account: the two answers you set, or
                a code to the email you verified.</p>
            <form id="acc-recover-start" class="acc-form">
                <label class="acc-field">Username
                    <input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="the name before @kuikar.com" required>
                </label>
                <div class="honeypot" aria-hidden="true">
                    <label>Company website<input name="company_website" tabindex="-1" autocomplete="off"></label>
                </div>
                <button class="clay-btn clay-btn-primary" type="submit">Find my account</button>
                <p class="acc-error" role="alert" hidden></p>
            </form>
            <button type="button" class="acc-back" data-recover-back>Back to sign in</button>
        </div>`;
}

// The signed-in half: does the way back in actually work? The verified mark is
// tied to the address it was proved against, so editing the email silently
// counts as unverified until a new code passes.
function securityCard() {
    if (!security) {
        return `
            <section class="acc-card" id="acc-security">
                <h2 class="acc-h2">A way back in</h2>
                <p class="acc-fine">Your recovery settings could not be read. Reload the page to try again.</p>
            </section>`;
    }

    const contact = security.contact || '';
    const isEmail = contact.includes('@');
    const chosen = security.questions || [];
    const bank = security.bank || [];
    const verified = security.verified;
    const contactPill = !contact
        ? '<span class="acc-pill">None saved</span>'
        : verified
            ? `<span class="acc-pill ok">Verified ${esc(when(security.verifiedAt))}</span>`
            : '<span class="acc-pill">Not verified</span>';

    const codeBlock = !contact || !isEmail || verified
        ? ''
        : !security.mailReady
            ? '<p class="acc-fine">KuIKAR cannot send email yet, so a code cannot reach you. The questions below work without it.</p>'
            : securityStep === 'sent'
                ? `
                <form id="acc-confirm-code" class="acc-form acc-sec-inline">
                    <label class="acc-field">The code sent to ${esc(securityHint)}
                        <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required>
                    </label>
                    <button class="clay-btn clay-btn-sm" type="submit">Mark verified</button>
                    <p class="acc-error" role="alert" hidden></p>
                </form>`
                : `
                <form id="acc-send-code" class="acc-form acc-sec-inline">
                    <label class="acc-field">Your password, to send the code
                        <input name="password" type="password" autocomplete="current-password" required>
                        <span class="acc-hint">Only someone holding the password may send a code — an open laptop must not hand the account to whoever sits down.</span>
                    </label>
                    <button class="clay-btn clay-btn-sm" type="submit">Send a code</button>
                    <p class="acc-error" role="alert" hidden></p>
                </form>`;

    return `
        <section class="acc-card" id="acc-security">
            <h2 class="acc-h2">A way back in</h2>
            <p class="acc-fine">A forgotten password ends the account unless something here can prove it was yours. Answers are
                kept as salted fingerprints, never as the words themselves; a code goes only to the email you verified.</p>

            ${security.ready === false ? `
            <p class="acc-notice" role="status">Recovery storage is not switched on yet, so nothing saved here sticks. This needs migration 030.</p>` : ''}

            ${security.lockedUntil ? `
            <p class="acc-notice" role="status">Recovery on this account is paused until ${esc(when(security.lockedUntil))} after too many wrong tries.</p>` : ''}

            <div class="acc-sec-block">
                <h3 class="acc-h3">Password</h3>
                <form id="acc-password-form" class="acc-form">
                    <div class="biz-two">
                        <label class="acc-field">New password
                            <input name="next" type="password" autocomplete="new-password" minlength="6" maxlength="72" required>
                        </label>
                        <label class="acc-field">Type it again
                            <input name="again" type="password" autocomplete="new-password" minlength="6" maxlength="72" required>
                        </label>
                    </div>
                    <span class="acc-hint">Six characters at least. This opens the account itself — each business keeps its own sign-in, so changing it here does not lock a till. It does end every shared sign-in that was open before it.</span>
                    <button class="clay-btn clay-btn-sm" type="submit">Change password</button>
                    <p class="acc-notice" data-password-state role="status" hidden></p>
                    <p class="acc-error" role="alert" hidden></p>
                </form>
            </div>

            <div class="acc-sec-block">
                <h3 class="acc-h3">Signed in on other products</h3>
                <p class="acc-sec-state">${security.sharedEndedAt
                    ? `Last ended ${esc(when(security.sharedEndedAt))}`
                    : 'Never ended'}</p>
                <p class="acc-fine">One sign-in carries you between KuikAR products for thirty days, and it lives on the browser that
                    took it, not on this page. Ending it here closes every door that sign-in can still open: no product will
                    continue you into another one without asking for the password again. A tab that is already open keeps
                    working until its own session ends.</p>
                <form id="acc-seal-form" class="acc-form acc-sec-inline">
                    <button class="clay-btn clay-btn-sm" type="submit">End every sign-in</button>
                    <p class="acc-notice" data-seal-state role="status" hidden></p>
                </form>
            </div>

            <div class="acc-sec-block">
                <h3 class="acc-h3">Email contact</h3>
                <p class="acc-sec-state">${contact ? esc(contact) : 'No email saved'} ${contactPill}</p>
                <form id="acc-contact-form" class="acc-form acc-sec-inline">
                    <label class="acc-field">Recovery email
                        <input name="recovery_contact" maxlength="160" inputmode="email" value="${esc(contact)}" placeholder="you@example.com">
                        <span class="acc-hint">Changing the address means verifying again — the old mark belongs to the old one. A phone number cannot receive a code yet.</span>
                    </label>
                    <button class="clay-btn clay-btn-sm" type="submit">Save email</button>
                    <p class="acc-error" role="alert" hidden></p>
                </form>
                ${codeBlock}
            </div>

            <div class="acc-sec-block">
                <h3 class="acc-h3">Private questions</h3>
                ${chosen.length === 2 && !questionsOpen ? `
                <ul class="acc-questions">${chosen.map((question) => `<li>${esc(question.text)}</li>`).join('')}</ul>
                <p class="acc-fine">Set ${esc(when(security.questionsSetAt))}. Right answers let you set a new password while signed out.</p>
                <button type="button" class="acc-link" id="acc-change-questions">Change the questions</button>` : `
                ${chosen.length === 2 ? '' : '<p class="acc-fine">Two answers you will not forget, from this list. This is the path that works even with no email connected.</p>'}
                <form id="acc-questions-form" class="acc-form">
                    <div class="biz-two">
                        <label class="acc-field">First question
                            <select name="q1">${bank.map((question) => `<option value="${question.id}" ${chosen[0]?.id === question.id ? 'selected' : ''}>${esc(question.text)}</option>`).join('')}</select>
                        </label>
                        <label class="acc-field">Your answer
                            <input name="a1" maxlength="80" autocomplete="off" required>
                        </label>
                    </div>
                    <div class="biz-two">
                        <label class="acc-field">Second question
                            <select name="q2">${bank.map((question) => `<option value="${question.id}" ${chosen[1]?.id === question.id ? 'selected' : ''}>${esc(question.text)}</option>`).join('')}</select>
                        </label>
                        <label class="acc-field">Your answer
                            <input name="a2" maxlength="80" autocomplete="off" required>
                        </label>
                    </div>
                    <label class="acc-field">Your password
                        <input name="password" type="password" autocomplete="current-password" required>
                    </label>
                    <div class="acc-sec-actions">
                        <button class="clay-btn clay-btn-sm" type="submit">Save questions</button>
                        ${chosen.length === 2 ? '<button type="button" class="acc-link" id="acc-cancel-questions">Keep the current ones</button>' : ''}
                    </div>
                    <p class="acc-error" role="alert" hidden></p>
                </form>`}
            </div>
        </section>`;
}

// A shop and a company open at once; the owner's identity check comes before
// the first listing or vacancy, never before the shop. The business password is
// the shop's and the company's password too, which is the whole point of this
// page: one handle, one password, every tool it can open.
function shopDoor(business) {
    const shop = business.shop;
    if (!shop) {
        return `
            <details class="biz-door biz-setup">
                <summary>${productMark('Market', 'door-glyph')}<span class="biz-door-name">Open a shop on the market</span></summary>
                <form class="acc-form biz-form" data-shop-form="${esc(business.id)}">
                    <label class="acc-field">Shop name
                        <input name="shop_name" required maxlength="80" value="${esc(business.name)}">
                    </label>
                    <div class="biz-two">
                        <label class="acc-field">Phone
                            <input name="phone" required maxlength="24" inputmode="tel" placeholder="08031234567">
                        </label>
                        <label class="acc-field">State
                            <select name="state" required><option value="">Choose a state</option>${stateOptions()}</select>
                        </label>
                    </div>
                    <div class="biz-two">
                        <label class="acc-field">Town
                            <input name="city" maxlength="60" placeholder="Where buyers collect">
                        </label>
                        <label class="acc-field">What you sell
                            <input name="category" maxlength="60" placeholder="Electronics, catering...">
                        </label>
                    </div>
                    <label class="acc-field">About the shop
                        <input name="description" maxlength="1000" placeholder="Two lines a buyer will read">
                    </label>
                    <div class="honeypot" aria-hidden="true">
                        <label>Company website<input name="company_website" tabindex="-1" autocomplete="off"></label>
                    </div>
                    <button class="clay-btn clay-btn-primary" type="submit">Open the shop</button>
                    <p class="acc-fine">The shop opens at once and appears as a new shop. Before its first listing you verify your identity from the market dashboard. It uses this business login, so there is no second password.</p>
                    <p class="acc-error" role="alert" hidden></p>
                </form>
            </details>`;
    }
    if (shop.status === 'approved') {
        return `
            <div class="biz-door">
                ${productMark('Market', 'door-glyph')}
                <span class="biz-door-name">Market</span>
                <span class="biz-state ok">${esc(shop.name)} is live</span>
                <button type="button" class="clay-btn clay-btn-sm" data-open-tool="market" data-open-business="${esc(business.id)}">Open the shop</button>
            </div>`;
    }
    const label = shop.status === 'pending' ? 'Shop under review'
        : shop.status === 'rejected' ? 'Shop was not accepted'
        : 'Shop paused';
    return `
        <div class="biz-door">
            ${productMark('Market', 'door-glyph')}
            <span class="biz-door-name">Market</span>
            <span class="biz-state">${label}</span>
            ${shop.note ? `<span class="biz-note">${esc(shop.note)}</span>` : ''}
            <a class="biz-link" href="https://shop.kuikar.com/support">Ask about it</a>
        </div>`;
}

function companyDoor(business) {
    const company = business.company;
    if (!company) {
        return `
            <details class="biz-door biz-setup">
                <summary>${productMark('Job board', 'door-glyph')}<span class="biz-door-name">Hire on the job board</span></summary>
                <form class="acc-form biz-form" data-company-form="${esc(business.id)}">
                    <label class="acc-field">Company name
                        <input name="company_name" required maxlength="80" value="${esc(business.name)}">
                    </label>
                    <div class="biz-two">
                        <label class="acc-field">Phone
                            <input name="phone" required maxlength="24" inputmode="tel" placeholder="08031234567">
                        </label>
                        <label class="acc-field">State
                            <select name="state" required><option value="">Choose a state</option>${stateOptions()}</select>
                        </label>
                    </div>
                    <div class="biz-two">
                        <label class="acc-field">Town
                            <input name="city" maxlength="60" placeholder="Where the work is">
                        </label>
                        <label class="acc-field">Industry
                            <input name="industry" maxlength="60" placeholder="Retail, construction...">
                        </label>
                    </div>
                    <label class="acc-field">Website (optional)
                        <input name="website" maxlength="200" inputmode="url" placeholder="https://...">
                    </label>
                    <label class="acc-field">About the company
                        <input name="about" maxlength="1000" placeholder="Two lines a candidate will read">
                    </label>
                    <div class="honeypot" aria-hidden="true">
                        <label>Leave this empty<input name="company_website_extra" tabindex="-1" autocomplete="off"></label>
                    </div>
                    <button class="clay-btn clay-btn-primary" type="submit">Put the company on the board</button>
                    <p class="acc-fine">The company appears at once as a new company. Before the first vacancy you verify your identity from the job board dashboard. KuikAR is never the employer and never touches a salary.</p>
                    <p class="acc-error" role="alert" hidden></p>
                </form>
            </details>`;
    }
    if (company.status === 'approved') {
        return `
            <div class="biz-door">
                ${productMark('Job board', 'door-glyph')}
                <span class="biz-door-name">Job board</span>
                <span class="biz-state ok">${esc(company.name)} is hiring</span>
                <button type="button" class="clay-btn clay-btn-sm" data-open-tool="jobs" data-open-business="${esc(business.id)}">Open hiring</button>
            </div>`;
    }
    const label = company.status === 'pending' ? 'Company under review'
        : company.status === 'rejected' ? 'Company was not accepted'
        : 'Company paused';
    return `
        <div class="biz-door">
            ${productMark('Job board', 'door-glyph')}
            <span class="biz-door-name">Job board</span>
            <span class="biz-state">${label}</span>
            ${company.note ? `<span class="biz-note">${esc(company.note)}</span>` : ''}
            <a class="biz-link" href="https://jobs.kuikar.com/support">Ask about it</a>
        </div>`;
}

/* The blog needs no password and no handover: blog.kuikar.com reads the shared sign-in this page
   just set, and the business is chosen on the writer. What the card owes the owner is the address
   to hand a customer — printed as the link's own words, since it is the sentence they will paste
   into a bio — and a truthful word about what stands on it. No word at all is printed when the
   counts could not be read, because "no posts yet" is a claim about the database, not this browser. */
function blogDoor(business) {
    const blog = business.blog;
    const words = String(business.slug || '');
    const page = `https://blog.kuikar.com/${encodeURIComponent(words)}`;
    const plural = (n) => `${n} ${n === 1 ? 'post' : 'posts'}`;
    const state = !blog ? ''
        : blog.live ? `${plural(blog.live)} live`
        : blog.draft ? `${plural(blog.draft)} in draft`
        : blog.removed ? `${plural(blog.removed)} taken down`
        : 'No posts yet';
    return `
        <div class="biz-door">
            ${productMark('Blog', 'door-glyph')}
            <span class="biz-door-name">Blog</span>
            ${state ? `<span class="biz-state${blog.live ? ' ok' : ''}">${esc(state)}</span>` : ''}
            ${words ? `<a class="biz-link" href="${esc(page)}">blog.kuikar.com/${esc(words)}</a>` : ''}
            <a class="clay-btn clay-btn-sm" href="https://blog.kuikar.com/">Write a post</a>
        </div>`;
}

/* The two pictures a business wears everywhere. Both tiles are the file picker: a clay card that shows what is
   set and opens the chooser when tapped. The logo is drawn square because a launcher crops it that way, and the
   cover wide because that is the shape of the band it fills on the shop page.

   The input is clipped rather than hidden. A `hidden` file input leaves the tab order, and a person at a
   keyboard would find a picture on the card they cannot change — the label still opens the chooser for them,
   and the ring below is what shows where they are standing. */
function bizBrand(business) {
    const brand = business.brand || {};
    const letter = String(business.name || '?').trim().charAt(0).toUpperCase();
    return `
        <div class="biz-brand">
            <p class="biz-brand-lead">Your brand. Set it once and the till, the shop page and the hiring page all wear it — including the icon a phone shows when someone adds one of them to a Home Screen.</p>
            <div class="biz-brand-row">
                <label class="biz-pick">
                    <span class="biz-pick-face${brand.logo ? ' has-art' : ''}">${brand.logo
                        ? `<img src="${esc(brand.logo)}" alt="Current logo">` : esc(letter)}</span>
                    <span class="biz-pick-cap">${brand.logo ? 'Change logo' : 'Add a logo'}</span>
                    <input class="biz-pick-file" type="file" accept="image/*" data-brand-logo="${esc(business.id)}">
                </label>
                <label class="biz-pick biz-pick-wide">
                    <span class="biz-pick-face${brand.banner ? ' has-art' : ''}">${brand.banner
                        ? `<img src="${esc(brand.banner)}" alt="Current cover">` : '<span class="biz-pick-hint">Cover band</span>'}</span>
                    <span class="biz-pick-cap">${brand.banner ? 'Change cover' : 'Add a cover band'}</span>
                    <input class="biz-pick-file" type="file" accept="image/*" data-brand-cover="${esc(business.id)}">
                </label>
                ${brand.logo || brand.banner
                    ? `<button type="button" class="clay-btn clay-btn-sm biz-brand-clear" data-brand-clear="${esc(business.id)}">Remove</button>` : ''}
            </div>
            <p class="biz-brand-state" data-brand-state="${esc(business.id)}" role="status" hidden></p>
        </div>`;
}

/* What a till is called, how it looks and what it prints. These belong to the terminal alone:
   a shop page and a hiring page take their own names, and the pictures a business wears
   everywhere are on the brand above.

   Folded, with the answers written on the fold. A person with three businesses would otherwise
   find three nine-field forms stacked between the door they came for and the shops below it. */
const TILL_DEFAULT_COLOUR = '#0E5D52';

function tillSummary(till) {
    const t = till || {};
    const parts = [];
    if (t.app_name) parts.push(`titled “${t.app_name}”`);
    if (t.receipt_name) parts.push(`prints “${t.receipt_name}”`);
    if (t.layout === 'compact') parts.push('compact');
    if (t.receipt_design === 'minimal') parts.push('minimal paper');
    if (t.address || t.phone) parts.push('footer set');
    return parts.length ? parts.join(' · ') : 'Still the default look';
}

function bizTill(business) {
    const till = business.pos?.till || {};
    const id = esc(business.id);
    const colour = (value) => /^#[0-9a-fA-F]{6}$/.test(value || '') ? value : TILL_DEFAULT_COLOUR;
    const cell = (key, label, value, placeholder, max) => `
        <label class="acc-field">
            ${esc(label)}
            <input data-till-field="${key}" type="text" value="${esc(value || '')}" placeholder="${esc(placeholder)}" maxlength="${max}">
        </label>`;
    return `
        <details class="biz-till" data-till="${id}">
            <summary class="biz-till-fold">
                <span class="biz-till-title">Till and receipts</span>
                <span class="biz-till-sum" data-till-sum="${id}">${esc(tillSummary(till))}</span>
                <span class="biz-till-caret" aria-hidden="true"></span>
            </summary>
            <div class="biz-till-body">
                <div class="biz-till-grid">
                    ${cell('name', 'Business name', till.name, business.name, 60)}
                    ${cell('app_name', 'Name across the top of the till', till.app_name, business.name, 40)}
                    ${cell('receipt_name', 'Name printed on receipts', till.receipt_name, 'The business name', 60)}
                    ${cell('address', 'Address on receipts', till.address, 'Shop address', 160)}
                    ${cell('phone', 'Phone on receipts', till.phone, 'A number buyers call', 40)}
                    <label class="acc-field">
                        Till colour
                        <input class="biz-till-colour" data-till-field="primary_color" type="color" value="${esc(colour(till.primary_color))}">
                    </label>
                    <label class="acc-field">
                        Button colour
                        <input class="biz-till-colour" data-till-field="button_color" type="color" value="${esc(colour(till.button_color))}">
                    </label>
                    <label class="acc-field">
                        Till layout
                        <select data-till-field="layout">
                            <option value="classic"${till.layout === 'compact' ? '' : ' selected'}>Classic</option>
                            <option value="compact"${till.layout === 'compact' ? ' selected' : ''}>Compact</option>
                        </select>
                    </label>
                    <label class="acc-field">
                        Receipt design
                        <select data-till-field="receipt_design">
                            <option value="classic"${till.receipt_design === 'minimal' ? '' : ' selected'}>Classic</option>
                            <option value="minimal"${till.receipt_design === 'minimal' ? ' selected' : ''}>Minimal</option>
                        </select>
                    </label>
                </div>
                <p class="biz-till-lead">The two colours are what the till wears — the first on its headings, the second on its buttons. Leaving “Name printed on receipts” empty prints the business name. Nothing here changes what your team types at sign-in: that stays <span class="biz-till-handle">${esc(business.login)}</span>.</p>
                <div class="biz-till-foot">
                    <button type="button" class="clay-btn clay-btn-sm" data-till-save="${id}">Save till settings</button>
                </div>
                <p class="biz-till-state" data-till-state="${id}" role="status" hidden></p>
            </div>
        </details>`;
}

function tillNote(businessId, message, bad) {
    const note = hub.querySelector(`[data-till-state="${businessId}"]`);
    if (!note) return;
    note.textContent = message || '';
    note.hidden = !message;
    note.classList.toggle('is-bad', !!bad);
}

async function saveTill(businessId, button) {
    const panel = hub.querySelector(`[data-till="${businessId}"]`);
    if (!panel) return;
    const payload = {};
    for (const field of panel.querySelectorAll('[data-till-field]')) {
        payload[field.dataset.tillField] = field.value;
    }
    setBusy(button, true, 'Saving…');
    tillNote(businessId, '');
    try {
        const body = await hubCall(`/api/account/business/${businessId}/till`, payload);
        const saved = body.till || payload;
        const business = (overview.businesses || []).find((item) => item.id === businessId);
        if (business) {
            if (business.pos) business.pos.till = saved;
            if (body.businessName) business.name = body.businessName;
        }
        /* The page is not repainted: a fold would snap shut on someone who is still
           working through the card. The two places a name shows are written instead. */
        const sum = hub.querySelector(`[data-till-sum="${businessId}"]`);
        if (sum) sum.textContent = tillSummary(saved);
        const title = hub.querySelector(`[data-biz-name="${businessId}"]`);
        if (title && body.businessName) title.textContent = body.businessName;
        tillNote(businessId, 'Saved. The till picks it up the next time it opens.');
    } catch (error) {
        tillNote(businessId, error.message, true);
    } finally {
        setBusy(button, false);
    }
}

function bizCard(business) {
    const code = business.pos?.code;
    return `
        <article class="biz-card">
            <div class="biz-head">
                ${productMark('POS / Terminal', 'door-glyph')}
                <div class="biz-copy">
                    <h3 data-biz-name="${esc(business.id)}">${esc(business.name)}</h3>
                    <p class="biz-meta">${business.pos ? `Point of sale · business code ${esc(code)}` : 'Point of sale not set up'}</p>
                    <p class="biz-login">${esc(business.login)}</p>
                </div>
                ${business.pos ? `<button type="button" class="clay-btn clay-btn-sm" data-open-pos="${esc(business.id)}">Open point of sale</button>` : ''}
            </div>
            ${bizBrand(business)}
            ${business.pos ? bizTill(business) : ''}
            <div class="biz-doors">
                ${shopDoor(business)}
                ${companyDoor(business)}
                ${blogDoor(business)}
            </div>
        </article>`;
}

// First-run nudge: the four details every product reads from the account.
// Shown only while something is missing; products stay open either way.
function finishCard(account, wayBack) {
    const items = [
        { label: 'Display name', href: '#acc-details', done: Boolean(String(account.display_name || '').trim()) },
        { label: 'Profile picture', href: '#acc-details', done: Boolean(account.avatar_url) },
        { label: 'Region and currency', href: '#acc-prefs', done: Boolean(accountPrefs && accountPrefs.region) },
        { label: 'A way back in', href: '#acc-security', done: wayBack === true }
    ];
    // Only once there is something to sign: a hub whose document archive is not
    // switched on yet must not nag about a door that leads nowhere.
    const asked = documents.filter((doc) => doc.signable);
    if (asked.length) {
        items.push({
            label: 'Agreements with KuikAR',
            href: '#acc-documents',
            done: asked.every((doc) => doc.state === 'signed')
        });
    }
    if (items.every((item) => item.done)) return '';
    return `
        <section class="acc-card acc-finish" id="acc-finish">
            <h2 class="acc-h2">Finish your account</h2>
            <p class="acc-fine">These details carry into every KuIKAR product — the market, the job board and the point of sale. Products stay open while you fill them in.</p>
            <ul class="acc-finish-list">
                ${items.map((item) => `<li class="acc-finish-item${item.done ? ' is-done' : ''}">
                    <a href="${item.href}">${esc(item.label)}</a>
                    <span class="acc-pill${item.done ? ' ok' : ''}">${item.done ? 'Done' : 'To do'}</span>
                </li>`).join('')}
            </ul>
        </section>`;
}

function paintSignedIn() {
    const account = overview.account;
    const name = account.display_name || account.username;
    const businesses = overview.businesses || [];
    const wayBack = security
        ? security.verified || (security.questions || []).length === 2
        : null;
    document.title = `${name} — KuikAR account`;

    hub.innerHTML = `
        <header class="acc-head">
            <h1>Your account</h1>
            <p>Your details, the businesses you run and the tools this sign-in opens.</p>
        </header>
        ${notice ? `<p class="acc-notice" role="status">${esc(notice)}</p>` : ''}
        ${finishCard(account, wayBack)}

        <section class="acc-section">
            <h2>Your account opens</h2>
            <p>One sign-in here, then straight into the tool — no second password.</p>
            <div class="tool-grid">
                <article class="tool-card">
                    ${productMark('Market', 'tool-glyph')}
                    <h3>Market</h3>
                    <p>Buy, keep a shortlist and find it again on another phone.</p>
                    ${overview.shop ? `<p class="acc-fine">Your shop — ${esc(overview.shop.name)} — is ${
                        overview.shop.status === 'approved' ? 'live'
                        : overview.shop.status === 'pending' ? 'under review'
                        : esc(overview.shop.status.replace(/_/g, ' '))
                    }. Manage it from the market dashboard once you open the market.</p>` : ''}
                    <button type="button" class="clay-btn clay-btn-sm" data-open-tool="market">Open the market</button>
                </article>
                <article class="tool-card">
                    ${productMark('Job board', 'tool-glyph')}
                    <h3>Job board</h3>
                    <p>Find work from companies that passed an identity check before posting.</p>
                    <a class="clay-btn clay-btn-sm" href="https://jobs.kuikar.com">Browse jobs</a>
                </article>
                <article class="tool-card">
                    ${productMark('Payments', 'tool-glyph')}
                    <h3>Payments</h3>
                    <p>What each business owes, when it is due, your shop plan and what you have paid.</p>
                    <a class="clay-btn clay-btn-sm" href="https://pay.kuikar.com">Open the bill page</a>
                </article>
            </div>
        </section>

        <section class="acc-section">
            <h2>Your businesses</h2>
            <p>A business is its own login, so staff can join it and it keeps running if your personal password changes. Add a shop or a company from its card and the same handle opens the market and the job board.</p>
            <div class="biz-list">
                ${businesses.length ? businesses.map(bizCard).join('') : '<p class="acc-empty">No business yet. Start one below.</p>'}
            </div>
        </section>

        <section class="acc-card">
            <h2 class="acc-h2">Start a business</h2>
            <p class="acc-fine">It gets a business code, its own password and a Point of sale workspace. You stay its owner and can open it from here.</p>
            <form id="acc-biz-form" class="acc-form">
                <label class="acc-field">Business name
                    <input name="name" maxlength="60" minlength="2" required placeholder="e.g. Bala Stores">
                </label>
                <label class="acc-field">Business password
                    <input name="password" type="password" minlength="8" autocomplete="new-password" required>
                    <span class="acc-hint">At the terminal, the business signs in with this name, your username <strong>@${esc(account.username)}</strong> and this password.</span>
                </label>
                <button class="clay-btn clay-btn-primary" type="submit">Start the business</button>
            </form>
            <p class="acc-error" role="alert" hidden></p>
        </section>

        ${preferencesCard()}

        ${documentsCard()}

        ${securityCard()}

        <section class="acc-card acc-details" id="acc-details">
            <h2 class="acc-h2">Account details</h2>
            <form id="acc-details-form" class="acc-form">
                <div class="acc-photo-row">
                    <span id="acc-avatar-preview">${avatarBadge(account)}</span>
                    <div class="acc-photo-actions">
                        <label class="clay-btn clay-btn-sm acc-photo-pick">
                            Choose a picture
                            <input type="file" id="acc-avatar-file" accept="image/*" capture="user" hidden>
                        </label>
                        ${account.avatar_url ? '<button class="clay-btn clay-btn-sm acc-photo-remove" type="button" id="acc-avatar-remove">Remove picture</button>' : ''}
                        <span class="acc-hint">Square works best. It is shown beside your name here and wherever your account opens a board.</span>
                    </div>
                </div>
                <label class="acc-field">Display name
                    <input name="display_name" maxlength="60" value="${esc(account.display_name || '')}">
                </label>
                <button class="clay-btn clay-btn-sm" type="submit">Save details</button>
            </form>
            <p class="acc-error" role="alert" hidden></p>
            <p class="acc-fine">Your handle is <strong>@${esc(account.username)}</strong> — a name, not a mailbox.</p>
        </section>`;

    mountBar();

    hub.querySelectorAll('[data-open-tool]').forEach((button) => {
        button.addEventListener('click', () => openTool(button.dataset.openTool, button.dataset.openBusiness || null, button));
    });
    hub.querySelectorAll('[data-open-pos]').forEach((button) => {
        button.addEventListener('click', () => openTool('pos', button.dataset.openPos, button));
    });

    hub.querySelectorAll('[data-brand-logo]').forEach((input) => {
        input.addEventListener('change', () => saveBrandPicture(input.dataset.brandLogo, input, 'logo'));
    });
    hub.querySelectorAll('[data-brand-cover]').forEach((input) => {
        input.addEventListener('change', () => saveBrandPicture(input.dataset.brandCover, input, 'cover'));
    });
    hub.querySelectorAll('[data-brand-clear]').forEach((button) => {
        button.addEventListener('click', () => clearBrand(button.dataset.brandClear, button));
    });

    hub.querySelectorAll('[data-till-save]').forEach((button) => {
        button.addEventListener('click', () => saveTill(button.dataset.tillSave, button));
    });

    const sendApplication = (form, path, payload, success) => {
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = form.querySelector('button[type="submit"]');
            setBusy(button, true, 'Sending…');
            try {
                await hubCall(path, payload(new FormData(form)));
                overview = await readOverview();
                notice = success;
                paint();
            } catch (error) {
                showError(form, error.message);
                setBusy(button, false);
            }
        });
    };

    hub.querySelectorAll('[data-shop-form]').forEach((form) => sendApplication(
        form,
        `/api/account/business/${form.dataset.shopForm}/shop`,
        (data) => ({
            shop_name: data.get('shop_name'),
            phone: data.get('phone'),
            state: data.get('state'),
            city: data.get('city'),
            category: data.get('category'),
            description: data.get('description'),
            company_website: data.get('company_website')
        }),
        'Your shop is open on the market. Verify your identity from its dashboard before the first listing.'
    ));

    hub.querySelectorAll('[data-company-form]').forEach((form) => sendApplication(
        form,
        `/api/account/business/${form.dataset.companyForm}/company`,
        (data) => ({
            company_name: data.get('company_name'),
            phone: data.get('phone'),
            state: data.get('state'),
            city: data.get('city'),
            industry: data.get('industry'),
            website: data.get('website'),
            about: data.get('about'),
            company_website_extra: data.get('company_website_extra')
        }),
        'Your company is on the job board. Verify your identity from its dashboard before the first vacancy.'
    ));

    const bizForm = document.getElementById('acc-biz-form');
    bizForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = bizForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Starting…');
        const data = new FormData(bizForm);
        const name = String(data.get('name') || '').trim();
        try {
            const result = await hubCall('/api/account/business', {
                name,
                password: String(data.get('password') || '')
            });
            overview = await readOverview();
            notice = `${result.business?.name || name} is ready. Its business code is ${result.business?.pos?.code || 'shown on its card'}.`;
            paint();
        } catch (error) {
            showError(bizForm, error.message);
            setBusy(button, false);
        }
    });

    const prefsForm = document.getElementById('acc-prefs-form');
    // Picking a surface repaints the hub at once and hands the choice to the sister hosts through the
    // shared cookie, which is what one switch for all of KuikAR means; Save writes it to the account.
    prefsForm?.theme?.addEventListener('change', (event) => window.KuikarLights?.set(event.target.value));
    prefsForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = prefsForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Saving…');
        const data = new FormData(prefsForm);
        try {
            accountPrefs = await savePrefs({
                theme: String(data.get('theme') || 'light'),
                language: 'en',
                currency: String(data.get('currency') || 'NGN'),
                region: String(data.get('region') || '')
            });
            // What the account now holds is what this device and every other product wears, so the
            // switch, the cookie and the saved preference cannot end up telling three stories.
            if (accountPrefs.theme === 'dark' || accountPrefs.theme === 'light') {
                window.KuikarLights?.set(accountPrefs.theme);
            }
            prefsStored = true;
            notice = 'Preferences saved.';
            paint();
        } catch (error) {
            showError(prefsForm, error.message);
            setBusy(button, false);
        }
    });

    hub.querySelectorAll('[data-doc-open]').forEach((button) => {
        button.addEventListener('click', () => {
            const code = button.dataset.docOpen;
            signingDoc = signingDoc === code ? '' : code;
            withdrawing = '';
            paint();
            document.getElementById('acc-documents')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });

    hub.querySelectorAll('[data-doc-end-open]').forEach((button) => {
        button.addEventListener('click', () => {
            const code = button.dataset.docEndOpen;
            withdrawing = withdrawing === code ? '' : code;
            signingDoc = '';
            paint();
        });
    });

    /* The signature belongs to someone who has been through the words to the end, so the box
       reports its own bottom and unlocks the button beside it. A document short enough to fit
       without scrolling counts as read the moment it is shown. */
    const docText = hub.querySelector('[data-doc-text]');
    if (docText) {
        const unlock = () => {
            const needsScroll = docText.scrollHeight > docText.clientHeight + 24;
            const atEnd = docText.scrollTop + docText.clientHeight >= docText.scrollHeight - 24;
            if (needsScroll && !atEnd) return;
            const form = docText.closest('.doc-form');
            form?.querySelector('[data-doc-lock]')?.remove();
            const sign = form?.querySelector('[data-doc-sign]');
            if (sign) sign.disabled = false;
        };
        docText.addEventListener('scroll', unlock, { passive: true });
        unlock();
    }

    const docForm = hub.querySelector('[data-doc-form]');
    docForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = docForm.querySelector('[data-doc-sign]');
        setBusy(button, true, 'Signing…');
        const data = new FormData(docForm);
        const typed = String(data.get('org_name') || '').trim();
        // The business is linked only when the typed legal name is one this sign-in owns —
        // the link is a convenience, and the name written on the agreement stays the record.
        const owned = ((overview && overview.businesses) || [])
            .find((business) => String(business.name || '').trim() === typed);
        try {
            const result = await hubCall('/api/account/documents/sign', {
                doc: docForm.dataset.docForm,
                full_name: String(data.get('full_name') || ''),
                id_type: String(data.get('id_type') || ''),
                id_number: String(data.get('id_number') || ''),
                role: String(data.get('role') || ''),
                org_name: typed,
                org_rc: String(data.get('org_rc') || ''),
                org_email: String(data.get('org_email') || ''),
                org_phone: String(data.get('org_phone') || ''),
                authority: data.get('authority') === 'on',
                business_id: owned ? owned.id : undefined
            });
            signingDoc = '';
            await readDocuments();
            notice = `Signed. Your reference is ${result.signing.code}, and a copy of what you agreed to is on its way to your email.`;
            paint();
        } catch (error) {
            showError(docForm, error.message);
            setBusy(button, false);
        }
    });

    hub.querySelectorAll('[data-doc-end]').forEach((form) => {
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const button = form.querySelector('button[type="submit"]');
            setBusy(button, true, 'Ending…');
            const doc = documents.find((other) => other.code === form.dataset.docEnd);
            try {
                const result = await hubCall('/api/account/documents/withdraw', {
                    code: doc ? doc.reference : '',
                    full_name: String(new FormData(form).get('full_name') || '')
                });
                withdrawing = '';
                await readDocuments();
                notice = `The agreement is ended. Reference ${result.signing.code} — the signing itself stays on the record, with this ending beside it.`;
                paint();
            } catch (error) {
                showError(form, error.message);
                setBusy(button, false);
            }
        });
    });

    const passwordForm = document.getElementById('acc-password-form');
    passwordForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = passwordForm.querySelector('button[type="submit"]');
        const note = passwordForm.querySelector('[data-password-state]');
        const data = new FormData(passwordForm);
        const next = String(data.get('next') || '');
        const again = String(data.get('again') || '');
        if (next !== again) {
            showError(passwordForm, 'The two new passwords do not match.');
            return;
        }
        setBusy(button, true, 'Changing…');
        if (note) note.hidden = true;
        try {
            /* The change is made by the account door rather than `supabase.auth.updateUser` here, because the
               same request ends every shared sign-in minted before the new password (067). A stamp the page
               could skip would leave a copied seal working through the rotation that was meant to kill it. */
            const result = await hubCall('/api/account/password', { password: next });
            passwordForm.reset();
            await supabase.auth.signOut();
            overview = null;
            tab = 'signin';
            notice = result.message || 'Password changed. Sign in with the new one.';
            paint();
        } catch (error) {
            showError(passwordForm, error.message);
            setBusy(button, false);
        }
    });

    /* Ending the shared sign-ins without a password change: the seal lives thirty days and a browser can be
       emptied only on the device it was copied to, so this is the door for a tablet handed over or a phone
       left somewhere. It says what it does and what it cannot do. */
    const sealForm = document.getElementById('acc-seal-form');
    sealForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = sealForm.querySelector('button[type="submit"]');
        const note = sealForm.querySelector('[data-seal-state]');
        setBusy(button, true, 'Ending…');
        if (note) note.hidden = true;
        try {
            await hubCall('/api/account/signins/end', {});
            await signOutEverywhere();
            overview = null;
            tab = 'signin';
            notice = 'Every shared sign-in that was open before now has ended. Each product will ask you to sign in again.';
            paint();
        } catch (error) {
            setBusy(button, false);
            if (note) {
                note.textContent = error.message;
                note.hidden = false;
            }
        }
    });

    const contactForm = document.getElementById('acc-contact-form');
    contactForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = contactForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Saving…');
        const contact = String(new FormData(contactForm).get('recovery_contact') || '').trim().slice(0, 160);
        try {
            const { error } = await supabase
                .from('kuikar_accounts')
                .update({ recovery_contact: contact || null })
                .eq('id', overview.account.id);
            if (error) throw new Error('That could not be saved');
            securityStep = 'idle';
            securityHint = '';
            overview = await readOverview();
            security = await readSecurity().catch(() => null);
            notice = contact ? 'Recovery email saved. Verify it to make it count.' : 'Recovery email removed.';
            paint();
        } catch (error) {
            showError(contactForm, error.message);
            setBusy(button, false);
        }
    });

    const sendForm = document.getElementById('acc-send-code');
    sendForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = sendForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Sending…');
        try {
            const result = await hubCall('/api/account/recovery/contact/send', {
                password: String(new FormData(sendForm).get('password') || '')
            });
            securityStep = 'sent';
            securityHint = result.hint || 'your email';
            paint();
        } catch (error) {
            showError(sendForm, error.message);
            setBusy(button, false);
        }
    });

    const confirmForm = document.getElementById('acc-confirm-code');
    confirmForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = confirmForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Checking…');
        try {
            await hubCall('/api/account/recovery/contact/confirm', {
                code: String(new FormData(confirmForm).get('code') || '')
            });
            securityStep = 'idle';
            securityHint = '';
            security = await readSecurity().catch(() => null);
            notice = 'That email is verified: a code can reach it if you forget the password.';
            paint();
        } catch (error) {
            showError(confirmForm, error.message);
            setBusy(button, false);
        }
    });

    const questionsForm = document.getElementById('acc-questions-form');
    questionsForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = questionsForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Saving…');
        const data = new FormData(questionsForm);
        try {
            await hubCall('/api/account/recovery/questions', {
                password: String(data.get('password') || ''),
                answers: [
                    { id: Number(data.get('q1')), answer: String(data.get('a1') || '') },
                    { id: Number(data.get('q2')), answer: String(data.get('a2') || '') }
                ]
            });
            questionsOpen = false;
            security = await readSecurity().catch(() => null);
            notice = 'Your two questions are saved.';
            paint();
        } catch (error) {
            showError(questionsForm, error.message);
            setBusy(button, false);
        }
    });

    document.getElementById('acc-change-questions')?.addEventListener('click', () => {
        questionsOpen = true;
        paint();
    });
    document.getElementById('acc-cancel-questions')?.addEventListener('click', () => {
        questionsOpen = false;
        paint();
    });

    const detailsForm = document.getElementById('acc-details-form');
    const avatarFile = document.getElementById('acc-avatar-file');
    const avatarPreview = document.getElementById('acc-avatar-preview');
    avatarFile?.addEventListener('change', () => {
        const file = avatarFile.files?.[0];
        delete detailsForm.dataset.removeAvatar;
        if (!file || !avatarPreview) return;
        const img = document.createElement('img');
        img.src = URL.createObjectURL(file);
        img.alt = '';
        avatarPreview.innerHTML = `<span class="acc-avatar">${img.outerHTML}</span>`;
    });
    document.getElementById('acc-avatar-remove')?.addEventListener('click', () => {
        detailsForm.dataset.removeAvatar = '1';
        if (avatarFile) avatarFile.value = '';
        const account = overview.account;
        if (avatarPreview) avatarPreview.innerHTML = avatarBadge({ ...account, avatar_url: null });
    });
    detailsForm?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = detailsForm.querySelector('button[type="submit"]');
        setBusy(button, true, 'Saving…');
        const data = new FormData(detailsForm);
        const displayName = String(data.get('display_name') || '').trim().slice(0, 60);
        const picture = document.getElementById('acc-avatar-file')?.files?.[0] || null;
        try {
            let avatarUrl = overview.account.avatar_url || null;
            if (picture) avatarUrl = await uploadAvatar(picture);
            else if (detailsForm.dataset.removeAvatar === '1') avatarUrl = null;

            // Saved through the API so the same name and picture are mirrored
            // onto every till the person owns; a direct table write would not
            // reach the POS profile rows.
            await hubCall('/api/account/profile', {
                display_name: displayName || null,
                avatar_url: avatarUrl
            });
            overview = await readOverview();
            notice = picture ? 'Picture saved with your account.'
                : detailsForm.dataset.removeAvatar === '1' ? 'Picture removed.'
                : 'Details saved.';
            paint();
        } catch (error) {
            showError(detailsForm, error.message);
            setBusy(button, false);
        }
    });
}

async function openTool(tool, businessId, button) {
    setBusy(button, true, 'Opening…');
    try {
        const { url } = await hubCall('/api/account/open', {
            tool,
            business_id: businessId || undefined
        });
        window.location.assign(url);
    } catch (error) {
        setBusy(button, false);
        notice = error.message;
        paint();
    }
}

/* ---------- Entering ---------- */

// The hub is the origin people sign in on, so it rarely needs the handoff
// itself — but a person who signed in on a product first should not find the
// account page asking for the password again.
/* The bar's door is drawn from the catalogue before anything is asked of the
   network, so the header is never an empty circle while the session is read. */
mountBar();
watchSession();
await sessionReady();

(async () => {
    try {
        overview = await readOverview();
    } catch (error) {
        overview = null;
        paintSignedOut(error.message);
        return;
    }
    if (overview) await readPrefs().catch(() => null);
    if (overview) security = await readSecurity().catch(() => null);
    if (overview) await readDocuments().catch(() => null);
    paint();
    if (overview && window.location.hash === '#recover') {
        document.getElementById('acc-security')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
})();
