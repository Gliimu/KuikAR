// home.js — the ad seller at ads.kuikar.com.
//
// A member writes an ad, sets a budget and saves it as a draft, which costs nothing and hands back the ad's
// own link to preview. Publishing is the one step that screens the destination and lets the ad be seen.
// Everything the server sends back is written with textContent: an ad's words are a stranger's words.

import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=149';

const $ = (id) => document.getElementById(id);
const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG')}`;

const pageState = $('ads-state');
const gate = $('ads-gate');
const noBiz = $('ads-nobiz');
const retryCard = $('ads-retry');
const newCard = $('ads-new');
const listCard = $('ads-list');

const form = $('ad-form');
const formState = $('form-state');
const placementWrap = $('placement-wrap');
const placementField = $('ad-placement');
const nameField = $('ad-name');
const urlField = $('ad-url');
const budgetField = $('ad-budget');
const budgetHint = $('budget-hint');
const businessWrap = $('business-wrap');
const businessField = $('ad-business');
const brandField = $('ad-brand');
const headField = $('ad-headline');
const bodyField = $('ad-body');
const ctaField = $('ad-cta');
const toneField = $('ad-tone');
const pictureField = $('ad-picture');
const pictureHint = $('picture-hint');
const wordField = $('ad-word');
const saveBtn = $('ad-save');

const result = $('ad-result');
const resultOut = $('ad-out');
const resultQuote = $('ad-quote');
const publishBtn = $('ad-publish');
const previewLink = $('ad-preview');
const copyBtn = $('ad-copy');

const TONES = ['amber', 'teal', 'ink', 'purple'];
const PICTURE_MAX = 3 * 1024 * 1024;
const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

let rates = {
    popup_per_mille: 600, sponsor_per_mille: 1500, min_budget: 1500, week_minimum: 3000,
    partner_share_pct: 70, founding_seats_left: 20, founding_rate_pct: 50
};
let pictureUrl = '';
let pictureBusy = false;
let saved = null;

function say(line, message, kind = '') {
    line.textContent = message || '';
    line.classList.toggle('is-ok', kind === 'ok');
    line.classList.toggle('is-error', kind === 'error');
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function button(label, { primary = false, type = 'button' } = {}) {
    const node = el('button', `btn btn-sm${primary ? ' btn-primary' : ''}`, label);
    node.type = type;
    return node;
}

async function call(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        ...options
    });
    const data = await response.json().catch(() => ({}));
    return { response, data };
}

const family = () => form.querySelector('input[name="family"]:checked')?.value || 'popup';
const rateOf = (fam) => (fam === 'sponsor' ? rates.sponsor_per_mille : rates.popup_per_mille);
const floorOf = (fam) => (fam === 'sponsor' ? rates.week_minimum : rates.min_budget);
const launchRate = (fam) => Math.max(1, Math.round(rateOf(fam) * rates.founding_rate_pct / 100));
const previewHref = (slug) => `/c/${encodeURIComponent(slug)}?own=1`;

/* ---------- Prices ---------- */

function paintRates() {
    $('rate-popup').textContent = naira(rates.popup_per_mille);
    $('rate-sponsor').textContent = naira(rates.sponsor_per_mille);
    $('rate-popup-min').textContent = naira(rates.min_budget);
    $('rate-sponsor-min').textContent = naira(rates.week_minimum);
    const seats = Number(rates.founding_seats_left) || 0;
    $('rate-launch').textContent = seats > 0 ? `${100 - rates.founding_rate_pct}% off` : 'Taken';
    $('rate-launch-note').textContent = seats > 0
        ? `For the first advertisers: ${seats} seat${seats === 1 ? '' : 's'} left. Applied when your first ad goes live.`
        : 'Every launch seat has been taken.';
    $('why-share').textContent = `Partner sites keep ${rates.partner_share_pct}% of what their sponsorship earns.`;
    budgetField.min = String(floorOf(family()));
    budgetField.placeholder = String(floorOf(family()));
    paintBudget();
}

async function loadRates() {
    try {
        const { response, data } = await call('/api/ads/rates', { method: 'GET', credentials: 'omit' });
        if (response.ok && data && data.popup_per_mille) rates = { ...rates, ...data };
    } catch { /* the printed defaults stand */ }
    paintRates();
}

function paintBudget() {
    const fam = family();
    const budget = Number(budgetField.value);
    const floor = floorOf(fam);
    if (!budget) {
        budgetHint.textContent = fam === 'sponsor'
            ? `From ${naira(floor)}, a week of holding the spot. It stops when this is spent.`
            : `From ${naira(floor)}. The most you will be charged; it stops when this is spent.`;
        return;
    }
    if (budget < floor) {
        budgetHint.textContent = `The smallest ${fam === 'sponsor' ? 'sponsorship' : 'pop-up'} is ${naira(floor)}.`;
        return;
    }
    const views = Math.floor(budget / rateOf(fam) * 1000);
    let line = `About ${views.toLocaleString('en-NG')} views at ${naira(rateOf(fam))} per 1,000.`;
    if (Number(rates.founding_seats_left) > 0) {
        const launch = Math.floor(budget / launchRate(fam) * 1000);
        line += ` About ${launch.toLocaleString('en-NG')} at the launch price.`;
    }
    budgetHint.textContent = line;
}

/* ---------- The form ---------- */

function paintFamily() {
    const sponsor = family() === 'sponsor';
    placementWrap.hidden = !sponsor;
    budgetField.min = String(floorOf(family()));
    budgetField.placeholder = String(floorOf(family()));
    paintBudget();
}

form.querySelectorAll('input[name="family"]').forEach((radio) => radio.addEventListener('change', paintFamily));
budgetField.addEventListener('input', paintBudget);

// The look beside the form is drawn from the same fields the server will clip, so what is typed is what the
// door will show — including the defaults it fills in for an empty field.
function paintLook() {
    const look = $('ad-look');
    const tone = TONES.includes(toneField.value) ? toneField.value : 'amber';
    look.className = `ad-look tone-${tone}`;
    $('look-brand').textContent = brandField.value.trim() || 'Your business';
    $('look-head').textContent = headField.value.trim() || nameField.value.trim() || 'Your headline';
    $('look-body').textContent = bodyField.value.trim();
    $('look-cta').textContent = `${ctaField.value.trim() || 'Open'} →`;
    const pic = $('look-pic');
    if (pictureUrl) {
        pic.src = pictureUrl;
        pic.hidden = false;
    } else {
        pic.removeAttribute('src');
        pic.hidden = true;
    }
}

[nameField, brandField, headField, bodyField, ctaField].forEach((field) => field.addEventListener('input', paintLook));
toneField.addEventListener('change', paintLook);

pictureField.addEventListener('change', async () => {
    const file = pictureField.files && pictureField.files[0];
    if (!file) {
        pictureUrl = '';
        paintLook();
        return;
    }
    if (!PICTURE_TYPES.includes(file.type)) {
        pictureHint.textContent = 'That is not a JPG, PNG or WebP picture.';
        pictureField.value = '';
        return;
    }
    if (file.size > PICTURE_MAX) {
        pictureHint.textContent = `That picture is ${(file.size / 1048576).toFixed(1)} MB. The limit is 3 MB.`;
        pictureField.value = '';
        return;
    }
    pictureBusy = true;
    saveBtn.disabled = true;
    pictureHint.textContent = 'Uploading…';
    try {
        const response = await fetch(`${API}/api/ads/campaign/picture`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': file.type },
            body: file
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.image_url) {
            pictureHint.textContent = data.error || 'The picture did not upload. Try again.';
            pictureField.value = '';
            pictureUrl = '';
        } else {
            pictureUrl = data.image_url;
            pictureHint.textContent = 'Picture added.';
        }
    } catch {
        pictureHint.textContent = 'The network did not answer. Try again.';
        pictureField.value = '';
        pictureUrl = '';
    } finally {
        pictureBusy = false;
        saveBtn.disabled = false;
        paintLook();
    }
});

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (pictureBusy) return;
    const fam = family();
    const budget = Number(budgetField.value);
    if (nameField.value.trim().length < 2) {
        say(formState, 'Give the campaign a name.', 'error');
        nameField.focus();
        return;
    }
    if (!urlField.value.trim()) {
        say(formState, 'Paste the address the ad should open.', 'error');
        urlField.focus();
        return;
    }
    if (!Number.isInteger(budget) || budget < floorOf(fam)) {
        say(formState, `The budget must be a whole number from ${naira(floorOf(fam))}.`, 'error');
        budgetField.focus();
        return;
    }

    const body = {
        family: fam,
        placement: fam === 'sponsor' ? placementField.value : 'own_door',
        name: nameField.value.trim(),
        url: urlField.value.trim(),
        budget_naira: budget,
        brand: brandField.value.trim(),
        headline: headField.value.trim(),
        body: bodyField.value.trim(),
        cta: ctaField.value.trim(),
        tone: toneField.value
    };
    if (pictureUrl) body.image_url = pictureUrl;
    if (wordField.value.trim()) body.slug = wordField.value.trim();
    if (!businessWrap.hidden && businessField.value) body.business_id = businessField.value;

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    say(formState, '');
    try {
        const { response, data } = await call('/api/ads/campaigns', { method: 'POST', body: JSON.stringify(body) });
        if (!response.ok) {
            say(formState, data.error || 'That could not be saved.', 'error');
            return;
        }
        saved = data.campaign;
        resultOut.textContent = saved.door_url.replace(/^https?:\/\//, '');
        previewLink.href = previewHref(saved.slug);
        resultQuote.textContent = `Saved as a draft for ${data.business}. ${data.quote?.note || ''}`.trim();
        publishBtn.hidden = false;
        publishBtn.disabled = false;
        result.hidden = false;
        say(formState, 'Saved. Preview it, then publish when it looks right.', 'ok');
        form.reset();
        pictureUrl = '';
        pictureHint.textContent = 'JPG, PNG or WebP, up to 3 MB. A wide picture looks best.';
        paintFamily();
        paintLook();
        await loadCampaigns();
    } catch {
        say(formState, 'The network did not answer. Try again.', 'error');
    } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save and preview';
    }
});

async function publish(slug, control, line) {
    control.disabled = true;
    const label = control.textContent;
    control.textContent = 'Checking the site…';
    say(line, '');
    try {
        const { response, data } = await call(`/api/ads/campaigns/${encodeURIComponent(slug)}/publish`,
            { method: 'POST', body: '{}' });
        if (!response.ok) {
            say(line, data.error || 'That could not be published.', 'error');
            return false;
        }
        say(line, `Live. ${data.rate_note || ''}`.trim(), 'ok');
        await Promise.all([loadCampaigns(), loadRates()]);
        return true;
    } catch {
        say(line, 'The network did not answer. Try again.', 'error');
        return false;
    } finally {
        control.disabled = false;
        control.textContent = label;
    }
}

publishBtn.addEventListener('click', async () => {
    if (!saved) return;
    if (await publish(saved.slug, publishBtn, formState)) publishBtn.hidden = true;
});

copyBtn.addEventListener('click', async () => {
    if (!saved) return;
    try {
        await navigator.clipboard.writeText(saved.door_url);
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1600);
    } catch {
        const range = document.createRange();
        range.selectNodeContents(resultOut);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
    }
});

/* ---------- The list ---------- */

const STATE_WORDS = {
    live: 'Running', draft: 'Draft', paused: 'Paused', spent: 'Budget spent',
    ended: 'Ended', rejected: 'Refused', binned: 'In the Bin'
};

function showTab(which) {
    for (const tab of ['running', 'resting', 'bin']) {
        const on = tab === which;
        const chip = $(`tab-${tab}`);
        chip.classList.toggle('is-active', on);
        chip.setAttribute('aria-selected', String(on));
        $(`pane-${tab}`).hidden = !on;
    }
}

listCard.querySelectorAll('[data-tab]').forEach((chip) => chip.addEventListener('click', () => showTab(chip.dataset.tab)));

async function act(control, path, method, okLine, confirmLine) {
    if (confirmLine && !window.confirm(confirmLine)) return;
    control.disabled = true;
    say(pageState, '');
    try {
        const { response, data } = await call(path, { method, body: method === 'DELETE' ? undefined : '{}' });
        if (!response.ok) {
            say(pageState, data.error || 'That did not work.', 'error');
            return;
        }
        say(pageState, typeof okLine === 'function' ? okLine(data) : okLine, 'ok');
        await loadCampaigns();
    } catch {
        say(pageState, 'The network did not answer. Try again.', 'error');
    } finally {
        control.disabled = false;
    }
}

function renderRow(item) {
    const off = !['live'].includes(item.state);
    const row = el('article', `tool-row${off ? ' is-off' : ''}${item.state === 'rejected' ? ' is-blocked' : ''}`);
    const name = el('a', 'tool-row-name', item.name);
    name.href = previewHref(item.slug);
    name.target = '_blank';
    name.rel = 'noopener';
    row.append(name);

    const views = `${Number(item.views).toLocaleString('en-NG')} ${item.views === 1 ? 'view' : 'views'}`;
    const clicks = `${Number(item.clicks).toLocaleString('en-NG')} ${item.clicks === 1 ? 'click' : 'clicks'}`;
    const parts = [STATE_WORDS[item.state] || item.state, `On ${item.placement_name}`,
        `${naira(item.cost_naira)} of ${naira(item.budget_naira)} spent`, views, clicks,
        `${naira(item.rate_per_mille)} per 1,000${item.founding ? ' (launch price)' : ''}`];
    row.append(el('p', 'tool-row-meta', parts.join(' · ')));
    row.append(el('p', 'tool-row-meta', `Leads to ${item.site || item.url} · ads.kuikar.com/c/${item.slug}`));
    if (item.state === 'rejected' && item.reject_reason) {
        row.append(el('p', 'tool-row-meta', `Refused: ${item.reject_reason}`));
    }

    const actions = el('div', 'tool-row-actions');
    const slug = encodeURIComponent(item.slug);
    const base = `/api/ads/campaigns/${slug}`;

    if (item.state === 'binned') {
        const restore = button('Restore', { primary: true });
        restore.addEventListener('click', () => act(restore, `${base}/restore`, 'POST', 'Back as a draft.'));
        actions.append(restore);
        row.append(actions);
        return row;
    }

    if (item.state === 'draft' || item.state === 'rejected') {
        const go = button('Publish', { primary: true });
        go.addEventListener('click', () => publish(item.slug, go, pageState));
        actions.append(go);
    }
    if (item.state === 'paused') {
        const start = button('Start', { primary: true });
        start.addEventListener('click', () => act(start, `${base}/start`, 'POST', 'Running again.'));
        actions.append(start);
    }
    if (item.state === 'live') {
        const pause = button('Pause');
        pause.addEventListener('click', () => act(pause, `${base}/pause`, 'POST', 'Paused. Nothing is charged while it rests.'));
        actions.append(pause);
    }

    const editable = !['spent', 'ended'].includes(item.state);
    let editForm = null;
    if (editable) {
        const edit = button('Edit');
        actions.append(edit);
        editForm = el('form', 'tool-row-form');
        editForm.hidden = true;
        const budget = el('input', 'input');
        budget.type = 'number';
        budget.inputMode = 'numeric';
        budget.step = '100';
        budget.value = String(item.budget_naira);
        budget.setAttribute('aria-label', 'Budget in naira');
        const target = el('input', 'input');
        target.type = 'url';
        target.value = item.url;
        target.setAttribute('aria-label', 'Where the ad leads');
        const save = button('Save', { primary: true, type: 'submit' });
        const cancel = button('Cancel');
        editForm.append(budget, target, save, cancel);
        edit.addEventListener('click', () => { editForm.hidden = !editForm.hidden; if (!editForm.hidden) budget.focus(); });
        cancel.addEventListener('click', () => {
            editForm.hidden = true;
            budget.value = String(item.budget_naira);
            target.value = item.url;
        });
        editForm.addEventListener('submit', async (event) => {
            event.preventDefault();
            const patch = {};
            if (Number(budget.value) !== item.budget_naira) patch.budget_naira = Number(budget.value);
            if (target.value.trim() !== item.url) patch.url = target.value.trim();
            if (!Object.keys(patch).length) { editForm.hidden = true; return; }
            save.disabled = true;
            save.textContent = 'Checking…';
            say(pageState, '');
            try {
                const { response, data } = await call(base, { method: 'PATCH', body: JSON.stringify(patch) });
                if (!response.ok) {
                    say(pageState, data.error || 'That could not be saved.', 'error');
                    return;
                }
                say(pageState, 'Saved.', 'ok');
                await loadCampaigns();
            } catch {
                say(pageState, 'The network did not answer. Try again.', 'error');
            } finally {
                save.disabled = false;
                save.textContent = 'Save';
            }
        });
    }

    const del = button('Delete');
    del.addEventListener('click', () => act(del, base, 'DELETE',
        (data) => `Moved to the Bin. ${naira(data.spent_naira)} already spent stays on your bill.`,
        'Move this ad to the Bin? It stops showing straight away.'));
    actions.append(del);
    row.append(actions);
    if (editForm) row.append(editForm);
    return row;
}

function fill(pane, items, empty) {
    pane.replaceChildren();
    if (!items.length) pane.append(el('p', 'hint', empty));
    else items.forEach((item) => pane.append(renderRow(item)));
}

async function loadCampaigns() {
    const { response, data } = await call('/api/ads/campaigns', { method: 'GET' });
    if (!response.ok) throw Object.assign(new Error(data.error || 'list'), { status: response.status, data });
    const running = data.running || [];
    const resting = data.resting || [];
    const bin = data.bin || [];
    $('count-running').textContent = String(running.length);
    $('count-resting').textContent = String(resting.length);
    $('count-bin').textContent = String(bin.length);
    fill($('pane-running'), running, 'Nothing is running. Publish a draft to start.');
    fill($('pane-resting'), resting, 'No drafts or paused ads.');
    fill($('pane-bin'), bin, 'The Bin is empty.');
    const used = running.length + resting.length;
    $('ads-cap').textContent = `${used} of ${data.cap || 10} ads in use. Binned ads keep their history but do not count.`;
    listCard.hidden = false;
    setPanelNote(`${running.length} running · ${resting.length} not running`);
}

/* ---------- Start ---------- */

function show(which) {
    gate.hidden = which !== 'out';
    noBiz.hidden = which !== 'nobiz';
    retryCard.hidden = which !== 'retry';
    newCard.hidden = which !== 'app';
    if (which !== 'app') listCard.hidden = true;
}

async function loadAccount(person) {
    say(pageState, '');
    if (!person) { show('out'); return; }
    try {
        const { response, data } = await call('/api/ads/businesses', { method: 'GET' });
        if (response.status === 401) { show('out'); return; }
        if (!response.ok) {
            say(pageState, data.error || 'Your ads could not be loaded.', 'error');
            show('retry');
            return;
        }
        const billable = (data.businesses || []).filter((b) => b.billable);
        if (!billable.length) { show('nobiz'); return; }
        businessField.replaceChildren(...billable.map((b) => {
            const option = el('option', '', b.name);
            option.value = b.business_id;
            return option;
        }));
        businessWrap.hidden = billable.length < 2;
        show('app');
        await loadCampaigns();
    } catch (error) {
        say(pageState, error?.data?.error || 'Your ads could not be loaded.', 'error');
        show('retry');
    }
}

(async () => {
    const person = await currentPerson();
    mountShell({
        here: 'Advertising',
        product: 'Ads',
        tool: 'ads',
        glyph: '/assets/platform-ads-glyph.svg?v=149',
        person,
        doors: person ? [['#ads-new', 'New ad', 'plus'], ['#ads-list', 'Your ads', 'megaphone']] : [],
        note: person ? '' : 'Sign in to run an ad.',
        trust: [['shield-check', 'Every destination is checked before an ad goes live'],
            ['eye', 'You pay for views, up to your budget, never for clicks']],
        links: [['/', 'Advertise'], ['https://shorten.kuikar.com', 'Shorten a link']]
    });
    paintFamily();
    paintLook();
    $('ads-retry-btn').addEventListener('click', () => loadAccount(person));
    await Promise.all([loadRates(), loadAccount(person)]);
})();
