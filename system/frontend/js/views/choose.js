// choose.js
// Two doors live on this page.
//
// A personal KuikAR account that reached the till without naming a business picks one
// here, and the backend hands that business's own login over: no second password is asked
// and nothing about a till is faked.
//
// Someone with no till session at all — a member sent to run a counter — names their shop
// first and then signs in to that shop. The business is therefore typed once, and the handle
// the till needs (`<business>.<username>@pos.kuikar.com`) is built for them instead of being
// something they have to remember the shape of.
//
// There is no sign-out door. This page only moves a person forward — into a business, or to
// account.kuikar.com, which is where the account, its businesses and its sign-out all live.

import { supabase } from '../config/supabaseClient.js?v=156';
import { BACKEND_URL } from '../config/backend.js?v=156';
import { showModal } from '../utils/modal.js?v=156';
import { esc } from '/market/js/format.js?v=156';
import { personalProfile, accountIdentity, rememberSession } from '../utils/sessionBridge.js?v=156';
import { setAccountIdentity, setUser } from '../state.js?v=156';
import { loadSignInProfile } from '../utils/profile.js?v=156';

// The product's own drawing, in one ink: this is the till, so the mark on the page is the
// mark the till uses everywhere else — not the apex brand, which lives on kuikar.com.
const POS_GLYPH =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M6.6 3.6h10.8v15.6l-1.8-1.15-1.8 1.15-1.8-1.15-1.8 1.15-1.8-1.15V3.6Z"></path>' +
    '<g transform="translate(7.65 6.16) scale(0.37)" stroke-width="4.2">' +
    '<path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path></g>' +
    '</svg>';

export function renderChoose(container) {
    container.innerHTML = `
        <div class="login-container choose-screen">
            <div class="login-card choose-card">
                <div class="choose-brand">
                    <span class="choose-mark" aria-hidden="true">${POS_GLYPH}</span>
                    <span class="choose-brand-words">
                        <strong>Point of sale</strong>
                        <span>Till sign-in</span>
                    </span>
                </div>

                <div class="choose-who">
                    <span class="choose-face" id="choose-face" aria-hidden="true"></span>
                    <div class="choose-who-words">
                        <strong id="choose-name">Your account</strong>
                        <span id="choose-as">Reading the businesses on this account…</span>
                    </div>
                </div>

                <h1 class="choose-title" id="choose-title">Which business are you opening?</h1>
                <p class="choose-sub" id="choose-sub">Pick a business and its till opens straight away. You stay signed in as yourself, so no business asks you for a second password.</p>

                <div id="choose-door" class="choose-door" hidden></div>
                <div id="choose-list" class="choose-list" hidden></div>

                <div class="choose-foot" id="choose-foot">
                    <a href="https://account.kuikar.com">Add or manage businesses</a>
                    <a href="#stores">Browse shops selling online</a>
                </div>
            </div>
        </div>
    `;

    load(container);
}

function tile(business) {
    const name = esc(business.name || 'Untitled business');
    const pos = business.pos;
    if (!pos) {
        return `
            <div class="choose-item choose-item-off">
                <span class="choose-chip" aria-hidden="true">${POS_GLYPH}</span>
                <span class="choose-words">
                    <span class="choose-item-name">${name}</span>
                    <span class="choose-meta">This business has no till yet.</span>
                </span>
                <a class="choose-go" href="https://account.kuikar.com">Set it up</a>
            </div>`;
    }
    const status = pos.status && pos.status !== 'active' ? ` · ${esc(pos.status)}` : '';
    return `
        <button type="button" class="choose-item" data-business="${esc(business.id)}">
            <span class="choose-chip" aria-hidden="true">${POS_GLYPH}</span>
            <span class="choose-words">
                <span class="choose-item-name">${name}</span>
                <span class="choose-meta">Code ${esc(pos.code || '—')}${status}</span>
            </span>
            <span class="choose-go">Open</span>
        </button>`;
}

// The handover for the till is minted for this same host, so its address differs from the
// page under the person's feet by nothing but the fragment — and sso.js spends that token once,
// while the page boots. A hash change alone leaves it unspent and the router bounces the
// address back here, which looks exactly like a button that does nothing. Same-host handovers
// therefore have to be a real load.
function openHandover(url) {
    const target = new URL(url, window.location.href);
    if (target.origin !== window.location.origin) {
        window.location.assign(url);
        return;
    }
    history.replaceState(null, '', `${target.pathname}${target.search}${target.hash}`);
    window.location.reload();
}

async function load(container) {
    const list = container.querySelector('#choose-list');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        // Being signed out of the till is not a reason to hand somebody back to a form that
        // asks for the business a second time. The picker becomes their sign-in door instead.
        staffDoor(container);
        return;
    }

    // The picture chosen at account.kuikar.com is the face of this screen: the till
    // a person opens belongs to a business, but the browser is still theirs.
    const me = await personalProfile().catch(() => null);
    if (me) {
        container.querySelector('#choose-name').textContent = me.name || me.username || 'Your account';
        container.querySelector('#choose-as').textContent = `@${me.username} · your account`;
        container.querySelector('#choose-face').innerHTML = me.avatar_url
            ? `<img src="${esc(me.avatar_url)}" alt="">`
            : esc((me.name || me.username || '?').charAt(0).toUpperCase());
    } else {
        // No account row readable: say what is true rather than leave the loading
        // line on screen.
        container.querySelector('#choose-name').textContent = 'This device';
        container.querySelector('#choose-as').textContent = 'Signed in, but your account details are not readable';
    }

    let body = {};
    try {
        const response = await fetch(`${BACKEND_URL}/api/account/overview`, {
            headers: { Authorization: `Bearer ${session.access_token}` }
        });
        body = await response.json().catch(() => ({}));
        if (response.status === 401) {
            // Not a personal account after all; the sign-in form is the honest
            // place to leave them.
            await supabase.auth.signOut();
            window.location.hash = '#login';
            return;
        }
        if (!response.ok) throw new Error(body.error || 'Could not read your businesses');
    } catch (error) {
        list.hidden = false;
        list.innerHTML = `<p class="choose-empty">${esc(error.message)}. Check your connection and reload this page.</p>`;
        return;
    }

    const businesses = Array.isArray(body.businesses) ? body.businesses : [];
    list.hidden = false;
    if (!businesses.length) {
        list.innerHTML = `
            <p class="choose-empty">No business runs on this account yet. Start one and it appears here.</p>
            <a class="choose-start" href="https://account.kuikar.com#create">Start a business</a>
        `;
        return;
    }

    list.innerHTML = `<p class="choose-label">Your businesses</p>` + businesses.map(tile).join('');
    list.addEventListener('click', async (event) => {
        const button = event.target.closest('button.choose-item');
        if (!button) return;
        const id = button.dataset.business;
        const business = businesses.find((b) => String(b.id) === String(id));
        const go = button.querySelector('.choose-go');
        button.disabled = true;
        go.textContent = 'Opening…';
        // A cold backend really can take most of a minute, so say it is still working
        // rather than pretending the press failed and handing back a live button.
        const wait = setTimeout(() => { go.textContent = 'Still opening…'; }, 8000);
        try {
            const opened = await fetch(`${BACKEND_URL}/api/account/open`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
                body: JSON.stringify({ tool: 'pos', business_id: id })
            });
            const result = await opened.json().catch(() => ({}));
            if (!opened.ok) throw new Error(result.error || 'That business could not be opened.');
            // The reload is the whole point: this button stays pressed until the page
            // moves, so a person never presses twice into a spent token.
            openHandover(result.url);
        } catch (error) {
            clearTimeout(wait);
            button.disabled = false;
            go.textContent = 'Open';
            showModal(
                `${error.message} You can still open ${business ? business.name : 'this business'} from account.kuikar.com.`,
                'Could not open'
            );
        }
    });
}

/* ---------- The staff door: name the shop, then sign in to it ---------- */

// /api/resolve-org answers the namespaces a business signs in under, not a display name, so
// the picked row reads the registration name back to the person and adds the code they know.
function shopWord(org) {
    const words = String(org.slug || '').split('-').filter(Boolean);
    if (!words.length) return org.code ? `Business ${org.code}` : 'Your shop';
    return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

const typed = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, '');

function staffHandle(org, username) {
    return `${org.staff_prefix ? `${org.staff_prefix}.${username}` : username}@pos.kuikar.com`;
}

// The same two attempts the sign-in form makes, kept in one place so the two doors cannot
// disagree about what a till login looks like: staff always sign in at the till namespace,
// and a business started at account.kuikar.com also answers its owner's own handle.
async function signInToTill(org, username, password) {
    const staffEmail = staffHandle(org, username);
    let { data, error } = await supabase.auth.signInWithPassword({ email: staffEmail, password });

    if (error && org.prefix) {
        const ownerEmail = `${org.prefix}.${username}${org.domain || '@kuikar.com'}`;
        ({ data, error } = await supabase.auth.signInWithPassword({ email: ownerEmail, password }));
        if (!error) return data;
    }

    if (error) {
        // "Invalid login credentials" is what people hit here, and it is almost always the
        // handle rather than the password: the same words at the till and at the hub mean
        // two different accounts. Say which handle was tried.
        if (/invalid login credentials/i.test(error.message || '')) {
            throw new Error(`Nothing signs in as ${staffEmail}, or that password is not right. `
                + `Check the code and your username — a manager can reset a password.`);
        }
        if (/email not confirmed/i.test(error.message || '')) {
            throw new Error('That till account has not been confirmed yet. Ask the manager who added you.');
        }
        throw new Error(error.message || 'Sign-in failed.');
    }
    return data;
}

function staffDoor(container) {
    container.querySelector('#choose-name').textContent = 'Not signed in';
    container.querySelector('#choose-as').textContent = 'This device has no till session';
    container.querySelector('#choose-title').textContent = 'Which shop are you running?';
    container.querySelector('#choose-sub').textContent =
        'Type your shop name or the 4-digit code on its sign-in page, then sign in with the username '
        + 'and password your manager gave you. You only type the shop once.';
    container.querySelector('#choose-foot').innerHTML = `
        <a href="https://account.kuikar.com">Sign in with your own account instead</a>
        <a href="#stores">Browse shops selling online</a>
    `;
    const door = container.querySelector('#choose-door');
    door.hidden = false;
    stepOne(container, door);
}

function stepOne(container, door, previous) {
    door.innerHTML = `
        <p class="choose-label">Step 1 · Find your shop</p>
        <form id="choose-org-form" class="login-form">
            <div class="input-group">
                <label>Business name or code</label>
                <input type="text" id="choose-org-field" class="login-input" placeholder="e.g. Baibatr Stores or 3736"
                    autocomplete="organization" required>
                <span class="login-hint">The code is the 4 digits on your till's sign-in page. Not sure of it? The manager who added you has it.</span>
            </div>
            <button type="submit">Find my shop</button>
        </form>
        <p class="choose-error" id="choose-org-error" hidden></p>
    `;

    const form = door.querySelector('#choose-org-form');
    const field = door.querySelector('#choose-org-field');
    const error = door.querySelector('#choose-org-error');
    const button = form.querySelector('button[type="submit"]');

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const wanted = field.value.trim();
        if (!wanted) return;
        button.disabled = true;
        button.textContent = 'Finding…';
        error.hidden = true;
        try {
            const response = await fetch(`${BACKEND_URL}/api/resolve-org`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ business: wanted })
            });
            const org = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(org.error || 'That business could not be found.');
            stepTwo(container, door, org);
        } catch (lookupError) {
            error.textContent = lookupError.message;
            error.hidden = false;
            button.disabled = false;
            button.textContent = 'Find my shop';
            field.focus();
        }
    });

    // Coming back from a mistyped username must not cost the code again.
    field.value = previous || '';
    field.focus();
}

function stepTwo(container, door, org) {
    container.querySelector('#choose-list').hidden = true;
    door.innerHTML = `
        <div class="choose-item choose-item-picked">
            <span class="choose-chip" aria-hidden="true">${POS_GLYPH}</span>
            <span class="choose-words">
                <span class="choose-item-name">${esc(shopWord(org))}</span>
                <span class="choose-meta">${org.code ? `Code ${esc(org.code)}` : 'Your shop'}</span>
            </span>
            <button type="button" class="choose-change" id="choose-change">Change</button>
        </div>
        <p class="choose-label">Step 2 · Sign in</p>
        <form id="choose-in-form" class="login-form">
            <div class="input-group">
                <label>Username</label>
                <input type="text" id="choose-user" class="login-input" placeholder="Your username"
                    autocomplete="username" required>
                <span class="login-hint" id="choose-handle"></span>
            </div>
            <div class="input-group">
                <label>Password</label>
                <input type="password" id="choose-pass" class="login-input" placeholder="Enter password"
                    autocomplete="current-password" required>
            </div>
            <button type="submit">Open the till</button>
        </form>
        <p class="choose-error" id="choose-in-error" hidden></p>
    `;

    const form = door.querySelector('#choose-in-form');
    const user = door.querySelector('#choose-user');
    const pass = door.querySelector('#choose-pass');
    const handle = door.querySelector('#choose-handle');
    const error = door.querySelector('#choose-in-error');
    const button = form.querySelector('button[type="submit"]');

    const showHandle = () => {
        const name = typed(user.value);
        handle.textContent = name
            ? `Signing in as ${staffHandle(org, name)}`
            : 'The full sign-in name the till uses appears here as you type.';
    };
    showHandle();
    user.addEventListener('input', showHandle);
    door.querySelector('#choose-change').addEventListener('click', () => stepOne(container, door, org.code || org.slug || ''));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const username = typed(user.value);
        if (!username || !pass.value) return;
        button.disabled = true;
        button.textContent = 'Opening…';
        error.hidden = true;
        try {
            const signed = await signInToTill(org, username, pass.value);
            // Share this sign-in before the page moves: the watcher runs on its own schedule,
            // and a till login that navigates first leaves the next product asking for a password.
            await rememberSession().catch(() => {});

            let profile = null;
            try {
                profile = await loadSignInProfile(signed.user.id);
            } catch { /* the session is real even if this read failed — said below, not as a failed login */ }
            if (!profile) {
                await showModal('You are signed in, but the till could not read your account just now. Reload this page.');
                button.disabled = false;
                button.textContent = 'Open the till';
                return;
            }

            setUser(profile.full_name, profile.role, profile.category, profile.organization_id,
                profile.must_change_password, profile.avatar_url);
            setAccountIdentity(await accountIdentity().catch(() => null));

            // A password a manager handed out only works until it is replaced.
            if (profile.must_change_password) window.location.hash = '#set-password';
            else window.location.hash = (profile.role === 'manager' || profile.role === 'admin') ? '#dashboard' : '#pos';
        } catch (signInError) {
            error.textContent = signInError.message;
            error.hidden = false;
            button.disabled = false;
            button.textContent = 'Open the till';
            pass.value = '';
            pass.focus();
        }
    });

    user.focus();
}
