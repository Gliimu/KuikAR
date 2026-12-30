/* home.js — the roster at team.kuikar.com.

   One list of who works where, for the three places a person can stand in: a till, a shop, a company. The
   model is migrations 068–070: `kuikar_members` holds one row per person per place, with a role word the
   platform already knows and a job title the business chooses for itself. This page never computes a
   permission — it reads the roster the database hands it and writes through the same five functions the
   backend calls, so a rule cannot be argued around by a client that does not run this code.

   What is deliberately not here: a way to make a login. A row on a roster is a seat, not a password. The
   till's own staff page still makes logins, and pay.kuikar.com still bills the `profiles` rows behind them
   (system/backend/server.js:508), which 068 never wrote to — so nobody can be added to a bill from here.
   Taking the login-making half over is the next task, not this page. */

import '/js/sso.js?v=170';
import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=170';
import { supabase } from '/js/config/supabaseClient.js?v=170';
import { rememberSession } from '/js/utils/sessionBridge.js?v=170';

const $ = (id) => document.getElementById(id);

/* Two doors and one room: a stranger gets the gate, a person mid-handover gets the till form or the
   business list, and anybody signed in sees the roster. open() closes the rest, so no path can leave two
   of them on the page at once. */
const faces = ['tm-gate', 'tm-till', 'tm-choose', 'tm-team'];

function open(...visible) {
    for (const id of faces) $(id).hidden = !visible.includes(id);
}

function say(node, message, kind = '') {
    node.textContent = message || '';
    node.classList.toggle('is-ok', kind === 'ok');
    node.classList.toggle('is-error', kind === 'error');
}

function dayOf(value) {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? ''
        : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/* The three kinds, in the words a owner uses for them, and the roles each one knows. `owner` is absent on
   purpose: it is the person the place belongs to, not a seat somebody hands out. A shop or a company has no
   till roles, so an attendant does not appear there. */
const KINDS = {
    pos: {
        door: 'the till',
        tool: 'Point of sale',
        host: 'https://pos.kuikar.com',
        roles: [['manager', 'Manager'], ['admin', 'Admin'], ['pos_attendant', 'Attendant'], ['helper', 'Helper']],
        note: 'A till seat needs a login made on the point of sale too — this row sets the role, that one sets the password.'
    },
    market: {
        door: 'the shop',
        tool: 'Market',
        host: 'https://shop.kuikar.com',
        roles: [['manager', 'Manager'], ['helper', 'Helper']],
        note: 'A shop seat records who works the page. Until the shop doors read this table, a helper still signs in as the shop itself.'
    },
    jobs: {
        door: 'the company',
        tool: 'Job board',
        host: 'https://jobs.kuikar.com',
        roles: [['manager', 'Manager'], ['helper', 'Helper']],
        note: 'A company seat records who may answer applicants. The vacancy page still signs in as the company itself.'
    }
};

const ROLE_WORDS = { owner: 'Owner', manager: 'Manager', admin: 'Admin', pos_attendant: 'Attendant', helper: 'Helper' };

let places = [];
let chosen = -1;
let roster = [];

function place() { return places[chosen] || null; }
function canRule() { return Boolean(place()?.manages); }

/* ---------- The head of the panel ---------- */

function renderChips() {
    $('tm-places').replaceChildren(...places.map((entry, index) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `chip${index === chosen ? ' is-active' : ''}`;
        chip.append(document.createTextNode(`${entry.place_name} `));
        const kind = document.createElement('span');
        kind.textContent = KINDS[entry.kind].door.replace('the ', '');
        chip.append(kind);
        chip.addEventListener('click', () => select(index));
        return chip;
    }));
}

function paintHead() {
    const entry = place();
    if (!entry) {
        $('tm-place-name').textContent = 'No place yet';
        $('tm-place-note').textContent = 'A roster begins with a business, a shop or a company. Open one and this page fills in.';
        $('tm-places').replaceChildren();
        $('tm-add').hidden = true;
        $('tm-who-line').textContent = '';
        setPanelNote('');
        return;
    }
    $('tm-place-name').textContent = entry.place_name;
    $('tm-place-note').textContent = `${KINDS[entry.kind].tool} · ${KINDS[entry.kind].note}`;
    $('tm-who-line').textContent = canRule()
        ? `You rule this roster. Rows here are not billed.`
        : `You read this roster but do not rule it — an owner or a manager appoints.`;
    $('tm-add').hidden = !canRule();
    setPanelNote(`${KINDS[entry.kind].door.replace('the ', '')}: ${entry.place_name}`);
    fillRoles();
}

function fillRoles() {
    const entry = place();
    const select = $('add-role');
    if (!entry) return;
    select.replaceChildren(...KINDS[entry.kind].roles.map(([value, word]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = word;
        option.selected = value === 'helper';
        return option;
    }));
}

/* ---------- The rows ---------- */

function rowNode(row) {
    const node = document.createElement('div');
    node.className = `tool-row is-member${row.status === 'paused' ? ' is-off' : ''}`;

    const name = document.createElement('p');
    name.className = 'tool-row-name';
    name.textContent = `${row.name || 'a member'}${row.is_self ? ' (you)' : ''}`;

    const meta = document.createElement('p');
    meta.className = 'tool-row-meta';
    const words = [
        ROLE_WORDS[row.role] || row.role,
        row.label,
        row.status === 'paused' ? 'paused' : '',
        row.created_at ? `on the roster since ${dayOf(row.created_at)}` : ''
    ];
    meta.textContent = words.filter(Boolean).join(' · ');

    const acts = document.createElement('div');
    acts.className = 'tool-row-actions';

    /* The owner row is shown and left alone: 068 refuses to remove it and 070 makes it the business itself,
       so the only useful edit is the job title, and even that changes nothing about who owns the place. */
    if (row.role === 'owner') {
        const lock = document.createElement('span');
        lock.className = 'tool-row-meta';
        lock.textContent = 'this is the business';
        acts.append(lock);
        node.append(name, meta, acts);
        return node;
    }

    const editable = canRule();
    const own = row.is_self;
    if (!editable && !own) {
        node.append(name, meta);
        return node;
    }

    const role = document.createElement('select');
    role.className = 'input';
    role.setAttribute('aria-label', `Role for ${row.name || 'this member'}`);
    role.disabled = !editable;
    const current = [[row.role, ROLE_WORDS[row.role] || row.role],
        ...KINDS[place()?.kind || 'pos'].roles.filter(([value]) => value !== row.role)];
    for (const [value, word] of current) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = word;
        option.selected = value === row.role;
        role.append(option);
    }

    const label = document.createElement('input');
    label.className = 'input';
    label.type = 'text';
    label.maxLength = 60;
    label.placeholder = 'Job, e.g. Counter';
    label.value = row.label || '';
    label.setAttribute('aria-label', `Job title for ${row.name || 'this member'}`);
    label.disabled = !editable;

    const pause = document.createElement('label');
    pause.className = 'tool-row-check';
    const tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.checked = row.status === 'paused';
    tick.disabled = !editable;
    pause.append(tick, document.createTextNode(' paused'));

    acts.append(role, label, pause);

    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-sm btn-primary';
    save.textContent = 'Save';
    save.disabled = !editable;
    save.addEventListener('click', () => write(row, {
        p_role: role.value, p_label: label.value, p_status: tick.checked ? 'paused' : 'active'
    }, save));
    acts.append(save);

    const out = document.createElement('button');
    out.type = 'button';
    out.className = 'btn btn-sm btn-ghost';
    out.textContent = own ? 'Leave' : 'Remove';
    out.disabled = !editable && !own;
    out.addEventListener('click', () => write(row, null, out, own && !editable ? 'kuikar_members_leave' : 'kuikar_members_remove'));
    acts.append(out);

    node.append(name, meta, acts);
    return node;
}

function renderRoster() {
    const entry = place();
    if (!entry) return $('tm-roster').replaceChildren();
    if (!roster.length) {
        const empty = document.createElement('p');
        empty.className = 'tool-row-meta';
        empty.textContent = canRule()
            ? 'Nobody on this roster yet. Add the first person with their email address or KuikAR username.'
            : 'Nobody on this roster yet.';
        return $('tm-roster').replaceChildren(empty);
    }
    $('tm-roster').replaceChildren(...roster.map(rowNode));
}

/* One door for every write, because all five RPCs fail the same way: the database raises a sentence, and
   PostgREST hands it straight back. */
async function write(row, fields, button, fn = 'kuikar_members_update') {
    const entry = place();
    if (!entry) return;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Saving…';
    say($('add-state'), '');
    try {
        const args = fn === 'kuikar_members_update' ? { p_id: row.id, ...fields } : { p_id: row.id };
        const { error } = await supabase.rpc(fn, args);
        if (error) throw new Error(error.message || 'That change was refused.');
        await loadRoster();
        say($('add-state'), fn === 'kuikar_members_update'
            ? 'Saved.'
            : `${label === 'Leave' ? 'You are off that roster.' : 'They are off the roster.'}`, 'ok');
    } catch (error) {
        say($('add-state'), error.message || 'That change was refused.', 'error');
    } finally {
        button.disabled = false;
        button.textContent = label;
    }
}

async function loadRoster() {
    const entry = place();
    if (!entry) return;
    const { data, error } = await supabase.rpc('kuikar_members_list', { p_kind: entry.kind, p_place: entry.place_id });
    if (error) {
        roster = [];
        renderRoster();
        say($('tm-state'), error.message || 'That roster could not be read.', 'error');
        return;
    }
    roster = Array.isArray(data) ? data : [];
    renderRoster();
}

function select(index) {
    chosen = index;
    paintHead();
    say($('tm-state'), '');
    loadRoster();
}

/* ---------- Loading the roster for whoever is signed in ---------- */

async function loadTeam(session) {
    const { data, error } = await supabase.rpc('kuikar_member_places_for', { p_user: session.user.id });
    if (error) {
        open('tm-team');
        say($('tm-state'), error.message || 'Your places could not be read.', 'error');
        return;
    }
    places = Array.isArray(data) ? data : [];
    /* A till login that owns a business appears here through 070 even with no row of its own; a person with
       nothing to show is sent back to the gate rather than left inside an empty panel. */
    if (!places.length) {
        open('tm-gate');
        say($('tm-state'), 'This login belongs to no till, shop or company yet. Pick a business to open its people.');
        return;
    }
    open('tm-team');
    select(0);
}

/* ---------- Signing a business in ---------- */

async function openBusiness(businessId, button) {
    button.disabled = true;
    button.textContent = 'Opening…';
    try {
        const response = await fetch(`${API}/api/account/open`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tool: 'team', business_id: businessId })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.url) throw new Error(body.error || 'That business could not be opened.');

        /* The token is spent by this host while it boots, so the address has to be loaded rather than
           merely changed — a bare hash change would leave home.js running against the old session. */
        const target = new URL(body.url, window.location.href);
        if (target.origin !== window.location.origin) return window.location.assign(body.url);
        history.replaceState(null, '', `${target.pathname}${target.search}${target.hash}`);
        window.location.reload();
    } catch (error) {
        button.disabled = false;
        button.textContent = 'Open Team';
        say($('tm-state'), error.message, 'error');
    }
}

async function loadBusinesses() {
    const response = await fetch(`${API}/api/team/businesses`, { credentials: 'include', cache: 'no-store' });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(body.businesses)) {
        open('tm-gate');
        say($('tm-state'), body.error || 'Your businesses could not be read right now.', 'error');
        return;
    }
    if (!body.businesses.length) {
        open('tm-gate');
        say($('tm-state'), 'Your account has no business yet. A roster belongs to a business, so start one on your account page first.');
        return;
    }

    $('choose-list').replaceChildren(...body.businesses.map((business) => {
        const node = document.createElement('div');
        node.className = 'tool-row';

        const name = document.createElement('p');
        name.className = 'tool-row-name';
        name.textContent = business.name;

        const meta = document.createElement('p');
        meta.className = 'tool-row-meta';
        const held = [
            business.has_till ? 'a till' : '',
            business.has_shop ? 'a shop' : '',
            business.has_company ? 'a company' : ''
        ].filter(Boolean);
        meta.textContent = held.length
            ? `${held.join(', ')} · signs in as ${business.login}`
            : `No till, shop or company has been opened for this business, so it has nobody to keep yet`;

        const acts = document.createElement('div');
        acts.className = 'tool-row-actions';
        if (business.can_open) {
            const go = document.createElement('button');
            go.type = 'button';
            go.className = 'btn btn-sm btn-primary';
            go.textContent = 'Open Team';
            go.addEventListener('click', () => openBusiness(business.id, go));
            acts.append(go);
        }
        node.append(name, meta, acts);
        return node;
    }));
    open('tm-choose');
}

/* The till's own password, for the manager who has a till login and no account page to hand off from. */
async function signIn(event) {
    event.preventDefault();
    const button = $('till-go');
    const business = $('till-business').value.trim();
    const user = $('till-user').value.trim();
    const pass = $('till-pass').value;
    if (!business || !user || !pass) return say($('tm-state'), 'Fill in the business, your login and your password.');

    button.disabled = true;
    say($('tm-state'), 'Signing in…');
    try {
        const lookup = await fetch(`${API}/api/resolve-org`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ business })
        });
        const found = await lookup.json().catch(() => ({}));
        if (!lookup.ok) throw new Error(found.error || 'That business was not found.');

        /* The same two handles the till itself tries: a staff login lives at the till namespace, and a
           business started from the account page also answers as the owner's own handle. */
        const staff = `${found.staff_prefix ? `${found.staff_prefix}.${user}` : user}@pos.kuikar.com`;
        let attempt = await supabase.auth.signInWithPassword({ email: staff, password: pass });
        if (attempt.error && found.prefix) {
            const owner = `${found.prefix}.${user}${found.domain || '@kuikar.com'}`;
            attempt = await supabase.auth.signInWithPassword({ email: owner, password: pass });
        }
        if (attempt.error) throw new Error(attempt.error.message || 'Invalid login credentials.');

        // Share this sign-in before the page moves, exactly as the till does.
        await rememberSession();
        $('till-pass').value = '';
        say($('tm-state'), '');
        await loadTeam(attempt.data.session);
    } catch (error) {
        say($('tm-state'), error.message || 'Sign in failed.', 'error');
    } finally {
        button.disabled = false;
    }
}

/* ---------- Wiring ---------- */

function wireAdd() {
    $('tm-add').addEventListener('submit', async (event) => {
        event.preventDefault();
        const entry = place();
        if (!entry) return;
        const handle = $('add-handle').value.trim();
        if (!handle) return say($('add-state'), 'Give an email address or a KuikAR username.');
        const button = $('add-go');
        button.disabled = true;
        button.textContent = 'Adding…';
        say($('add-state'), '');
        try {
            const { error } = await supabase.rpc('kuikar_members_add', {
                p_kind: entry.kind,
                p_place: entry.place_id,
                p_handle: handle,
                p_role: $('add-role').value || 'helper',
                p_label: $('add-label').value.trim()
            });
            if (error) throw new Error(error.message || 'That person could not be added.');
            $('add-handle').value = '';
            $('add-label').value = '';
            await loadRoster();
            await refreshPlaces(entry);
            say($('add-state'), `Added as ${ROLE_WORDS[$('add-role').value] || 'a member'}. They are not billed.`, 'ok');
        } catch (error) {
            say($('add-state'), error.message || 'That person could not be added.', 'error');
        } finally {
            button.disabled = false;
            button.textContent = 'Add them';
        }
    });
}

/* Adding the first person at a place that had no rows can turn the panel from empty to ruled, so the
   places are re-read after a write rather than trusted from the last load. */
async function refreshPlaces(previous) {
    const session = await supabase.auth.getSession().then(({ data }) => data.session);
    if (!session) return;
    const { data, error } = await supabase.rpc('kuikar_member_places_for', { p_user: session.user.id });
    if (error || !Array.isArray(data) || !data.length) return;
    places = data;
    const index = places.findIndex(p => p.kind === previous.kind && p.place_id === previous.place_id);
    chosen = index < 0 ? 0 : index;
    renderChips();
}

$('tm-till-open').addEventListener('click', () => {
    open('tm-till');
    $('till-business').focus();
});
$('till-form').addEventListener('submit', signIn);
$('tm-switch').addEventListener('click', async () => {
    // Only this host's copy of the sign-in ends: the shared seal stays, so the account page and the other
    // products do not ask again, and another business can be picked straight away.
    await supabase.auth.signOut();
    window.location.reload();
});

(async () => {
    const [person, session] = await Promise.all([
        currentPerson(),
        supabase.auth.getSession().then(({ data }) => data.session)
    ]);
    mountShell({
        here: 'Team',
        product: 'Team',
        tool: 'team',
        glyph: '/assets/platform-team-glyph.svg?v=170',
        person,
        doors: session ? [['#tm-team', 'The roster', 'users']] : [],
        note: session ? '' : (person ? 'Pick the business whose people you keep.' : 'A roster is free, and so is signing in.'),
        trust: [['users', 'One list of who works where, kept by the business itself'],
            ['shield-check', 'A person on a roster is never billed — an invoice counts logins, and this page makes none']],
        links: [['https://pos.kuikar.com', 'Open the till'], ['https://account.kuikar.com', 'Your account']]
    });
    wireAdd();
    open();

    if (session) return loadTeam(session);
    if (person) return loadBusinesses();
    open('tm-gate');
})();
