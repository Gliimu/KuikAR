// home.js — the money page at pay.kuikar.com.
//
// Nothing on this page works out a price. /api/pay/summary runs getBill(), the same computation the till's own
// Payments page reads, so one bill cannot mean two things depending on which door you opened. This page arranges
// those figures per business, hands a card payment to Paystack, and re-reads the bill when the payer comes back.
//
// Every server string is written with textContent: a business name is typed by somebody, somewhere else.

import { API, currentPerson, mountShell, setPanelNote } from '/tool/tool.js?v=179';

const $ = (id) => document.getElementById(id);
const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG')}`;

const pageState = $('pay-state');
const figures = $('pay-figures');
const gate = $('pay-gate');
const retryCard = $('pay-retry');
const noneCard = $('pay-none');
const billsCard = $('pay-bills');
const featuresCard = $('pay-features');
const plansCard = $('pay-plans');
const historyCard = $('pay-history');
const returnCard = $('pay-return');
const returnLine = $('pay-return-line');

const reference = new URLSearchParams(location.search).get('reference') || '';

let summary = null;
let rates = {
    price_base_business: 3000, members_included: 3, price_per_extra_member: 700,
    addon_management_monthly: 2500, addon_forum_monthly: 1000, addon_port_monthly: 1500,
    turnover_rate_pct: 1, turnover_cap_monthly: 25000, days_per_window: 30,
    market_regular_monthly: 900, market_pro_monthly: 1500, market_promax_monthly: 3000,
    trial_days: 3, due_day: 28, grace_days: 3
};

/* The three optional features, in the words a person decides on. Which keys exist and what each is
   called come from the server — the same table that prices them — so a feature that stops being
   sellable disappears from this page without a second list having to be edited here. The one thing
   kept here is the sentence, because a page of prices without a sentence explains nothing. */
const ADDON_WORDS = {
    management: 'Add staff, set their roles and departments, and decide who may open Inventory, sell at the till or read Analytics.',
    forum: 'A private notice board for the team — announcements, shift notes and handovers, kept out of a chat group.',
    port: 'Put the till on a phone or tablet: staff scan a code, enter their password, and carry the till to the customer.'
};
const FALLBACK_ADDONS = [
    { key: 'management', label: 'Management', rate_key: 'addon_management_monthly' },
    { key: 'forum', label: 'Forum', rate_key: 'addon_forum_monthly' },
    { key: 'port', label: 'Port', rate_key: 'addon_port_monthly' }
];
const addOns = () => (summary?.add_ons?.length ? summary.add_ons : FALLBACK_ADDONS)
    .filter((addon) => ADDON_WORDS[addon.key]);
const addOnLabel = (key) => (addOns().find((a) => a.key === key) || {}).label || key;

// A Pay button asks once. The second tap on the same row is the instruction to open the card page.
let armed = '';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function when(value, withYear = false) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    return withYear
        ? `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`
        : `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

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

function button(label, { primary = false, href = '' } = {}) {
    if (href) {
        const link = el('a', `btn btn-sm${primary ? ' btn-primary' : ''}`, label);
        link.href = href;
        link.rel = 'noopener';
        return link;
    }
    const node = el('button', `btn btn-sm${primary ? ' btn-primary' : ''}`, label);
    node.type = 'button';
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

/* ---------- The glance ---------- */

const billable = () => (summary?.businesses || []).filter((b) => b.has_pos);
const owedBy = (b) => Number(b.bill?.amount_due) || 0;

function paintFigures() {
    const owed = Number(summary.total_due) || 0;
    const late = billable().filter((b) => b.bill.state === 'overdue').length;
    $('sum-total').textContent = naira(owed);
    $('sum-total-note').textContent = !owed
        ? 'Nothing is waiting on you today.'
        : (late
            ? `${late} business${late === 1 ? '' : 'es'} past its grace days — paying unlocks the till.`
            : `Due across ${owedCount()} bill${owedCount() === 1 ? '' : 's'}.`);

    const next = billable().map((b) => b.bill.due_date).filter(Boolean).sort()[0];
    $('sum-due').textContent = next ? when(next) : '—';
    $('sum-due-note').textContent = next
        ? `Grace runs to ${when(new Date(new Date(next).getTime() + (rates.grace_days || 3) * 864e5).toISOString())}, `
            + `then a new window opens on day ${rates.due_day || 28} of each month.`
        : 'A window opens the day a business starts being billed.';

    const spent = billable().reduce((sum, b) => sum + (b.bill.ads_naira || 0), 0);
    const views = billable().reduce((sum, b) => sum + (b.bill.ads_views || 0), 0);
    $('sum-ads').textContent = naira(spent);
    $('sum-ads-note').textContent = spent
        ? `${views.toLocaleString('en-NG')} ad views delivered, added to the same bill.`
        : 'Ads you buy ride this bill. Nothing spent yet.';
}

const owedCount = () => billable().filter(owedBy).length;

/* The three sentences that name a price, written from the settings the bill was computed with so the page
   cannot quote a rate the server did not use. Called before the first read as well, from the fallbacks, so
   the card below is never a list of empty bullets. */
function paintRules() {
    $('why-members').textContent = `The workspace costs ${naira(rates.price_base_business)} a month and covers your first `
        + `${rates.members_included} staff; each person after that is ${naira(rates.price_per_extra_member)}, `
        + `and an add-on is one flat price for the business — Management ${naira(rates.addon_management_monthly)}, `
        + `Forum ${naira(rates.addon_forum_monthly)}, Port ${naira(rates.addon_port_monthly)}.`;
    $('why-part').textContent = 'There is no minimum to a bill: a part month is counted by the day, each day is billed '
        + 'for the team it actually had, and the only percentage is on what the till rings up — '
        + `${naira(Math.round(rates.turnover_rate_pct * 10))} per ${naira(1000)}, capped at ${naira(rates.turnover_cap_monthly)} a month. `
        + `A business runs ${rates.trial_days} days before its first window opens.`;
    $('why-ads').textContent = 'Ads you buy are added to this same bill, so one payment settles the till and '
        + 'the advertising together.';
}

/* ---------- Rows ---------- */

function row(name, lines, actions, stateClass = '') {
    const node = el('div', `tool-row${stateClass ? ` ${stateClass}` : ''}`);
    node.append(el('p', 'tool-row-name', name));
    node.append(el('p', 'tool-row-meta', lines.filter(Boolean).join(' · ')));
    const trail = el('div', 'tool-row-actions');
    for (const action of actions.filter(Boolean)) trail.append(action);
    node.append(trail);
    return node;
}

function billRow(business) {
    if (!business.has_pos) {
        return row(business.name,
            ['No till has been opened for this business, so it carries no bill', 'Open it once and it appears here'],
            [button('Open the till', { href: 'https://pos.kuikar.com' })]);
    }

    const bill = business.bill || {};
    const due = owedBy(business);
    const lines = [];

    if (bill.state === 'trial') lines.push(`Billing starts ${when(bill.window_start)} — a trial costs nothing`);
    else if (bill.state === 'ahead') lines.push(`Cleared — the next bill opens ${when(bill.window_start)} and closes ${when(bill.due_date)}`);
    else if (bill.state === 'overdue') lines.push(`Was due ${when(bill.due_date)} — the till is locked until it settles`);
    else if (bill.state === 'due') lines.push(`Due ${when(bill.due_date)}, grace to ${when(bill.grace_end)}`);
    else lines.push(`Next bill ${when(bill.due_date)}`);

    if (bill.waived) {
        const why = { launch_gift: 'launch gift', goodwill: 'goodwill', correction: 'a correction' }[bill.waived.reason]
            || 'written off';
        lines.push(`${naira(bill.waived.naira)} for ${when(bill.waived.window_start)} was waived as ${why}`);
    }

    lines.push(`${business.member_count} staff`
        + (bill.turnover_naira ? `, ${naira(bill.turnover_naira)} rung through the till` : ''));
    lines.push(`${business.feature_count} feature${business.feature_count === 1 ? '' : 's'} · `
        + `${naira(business.monthly_total)} a month`);
    if (bill.ads_naira) lines.push(`${naira(bill.ads_naira)} on ${bill.ads_views || 0} ad views`);
    if (bill.ads_unread) lines.push('ad spend could not be read into this bill');

    const actions = [due ? el('span', 'pay-amt', naira(due)) : null];
    if (due) {
        const pay = button(armed === business.business_id ? `Confirm ${naira(due)}` : `Pay ${naira(due)}`,
            { primary: true });
        pay.dataset.pay = business.business_id;
        if (armed === business.business_id) pay.classList.add('is-armed');
        const check = button('I already paid');
        check.dataset.check = business.business_id;
        actions.push(pay, check);
    }
    const node = row(business.name, lines, actions,
        `is-bill${bill.state === 'overdue' ? ' is-blocked' : ''}`);
    if (due) {
        const note = el('p', 'tool-row-form',
            'This opens Paystack. Nothing is charged until you finish there — and the amount is the bill, '
            + 'not something you type.');
        note.hidden = armed !== business.business_id;
        node.append(note);
    }
    return node;
}

/* One switch, one row. The business is named in the row because a person with four of them has to
   know which bill the feature lands on, and the price is read from the rates the bill was computed
   with — so a card and the statement under it cannot disagree. */
function featureRow(business, addon) {
    const live = (business.feature_keys || []).includes(addon.key);
    const price = naira(rates[addon.rate_key]);
    const toggle = button(live ? 'Turn off' : 'Turn on', { primary: !live });
    toggle.dataset.feature = addon.key;
    toggle.dataset.business = business.business_id;
    toggle.dataset.on = live ? '1' : '0';
    return row(`${business.name} · ${addon.label}`,
        [ADDON_WORDS[addon.key],
            live ? `On — ${price} a month, charged for the days it stays on` : `Off — ${price} a month if you turn it on`],
        [toggle]);
}

function planRow(plan) {
    const paid = plan.plan !== 'free';
    const live = plan.expires_at && new Date(plan.expires_at) >= new Date();
    const lines = [paid ? `Market ${plan.name}` : 'Free shop'];
    if (plan.expires_at) {
        lines.push(live ? `covered to ${when(plan.expires_at, true)}` : `ran out ${when(plan.expires_at, true)}`);
    }
    // A Free shop is quoted the plan it would move into, not its own ₦0, because the
    // number a person wants on the money page is what leaving free costs.
    lines.push(paid
        ? `${naira(plan.price_monthly)} a month on this plan`
        : `${naira(plan.price_monthly)} a month buys ${plan.offer_name || 'Regular'}`);
    return row(plan.shop_name || plan.shop_slug, lines,
        [button(paid ? 'Change plan on Market' : 'Get Regular', { href: plan.renew_url })]);
}

function historyRow(payment) {
    const lines = [payment.detail, `paid ${when(payment.at, true)}`];
    if (payment.through) lines.push(`covered to ${when(payment.through, true)}`);
    return row(payment.what, lines,
        [payment.amount ? el('span', 'pay-amt', naira(payment.amount)) : el('span', 'pay-amt', 'Included')],
    'is-paid');
}

function fill(list, items, emptyText, make) {
    if (!items.length) {
        list.replaceChildren(el('p', 'hint', emptyText));
        return;
    }
    list.replaceChildren(...items.map(make));
}

/* ---------- Painting ---------- */

function render() {
    paintFigures();
    paintRules();

    const businesses = summary.businesses || [];
    $('bill-list').replaceChildren(...businesses.map(billRow));
    $('bills-foot').textContent = owedCount()
        ? `${naira(summary.total_due)} is due right now. Paying here closes the same window a payment in the `
            + 'till would — it is one bill with two doors.'
        : 'Nothing is due today. Figures appear as each business fills its month.';

    const features = businesses.filter((b) => b.has_pos)
        .flatMap((b) => addOns().map((addon) => featureRow(b, addon)));
    fill($('feature-list'), features, 'None of your businesses is billed yet, so there is nothing to switch.',
        (node) => node);
    featuresCard.hidden = !features.length;
    $('features-foot').textContent = features.length
        ? 'Turning one off stops the charge on your next bill — the days it ran are still billed, and the tab closes '
            + 'once that bill is settled. This is the same switch the till used to keep.'
        : '';

    const plans = summary.plans || [];
    fill($('plan-list'), plans, 'No market shop sits on this account yet.', planRow);
    $('plans-foot').textContent = plans.length
        ? 'A shop plan is bought on the board, where the shop is. What it covers and when it runs out is read back here.'
        : '';
    plansCard.hidden = !plans.length;
}

async function load() {
    say(pageState, '');
    const { response, data } = await call('/api/pay/summary');
    if (response.status === 401) return show('out');
    // A body that is not shaped like a bill is not an answer about a bill. Anything that reads the server
    // without reaching it — a proxy page, a captive login — would otherwise fall through as "nothing owed",
    // which is the one wrong sentence this page must never print about money.
    if (!response.ok || !Array.isArray(data.businesses)) {
        say(pageState, data.error || 'Your bills could not be read.', 'error');
        return show('retry');
    }

    summary = data;
    rates = { ...rates, ...(data.rates || {}) };
    armed = '';
    const businesses = data.businesses || [];
    if (!businesses.length) {
        show('none');
        // A shop month can have been paid by an account that owns no billed business, so the ledger is read
        // here too and opens its own card.
        loadHistory();
        return;
    }
    show('app');
    render();
    if (!data.card_open) {
        say(pageState, 'Card payment is not switched on for this server right now. A bill can still be settled '
            + 'by transfer — write to us from kuikar.com/contact with the business name.', 'error');
    }
    setPanelNote(owedCount()
        ? `${naira(data.total_due)} due`
        : `Nothing due across ${billable().length} business${billable().length === 1 ? '' : 'es'}`);
    loadHistory();
}

async function loadHistory() {
    const { response, data } = await call('/api/pay/history');
    historyCard.hidden = false;
    if (!response.ok || !Array.isArray(data.payments)) {
        $('history-list').replaceChildren(el('p', 'hint',
            data.error || 'Your payment history could not be read right now.'));
        $('history-foot').textContent = '';
        return;
    }
    const payments = data.payments || [];
    fill($('history-list'), payments, 'Nothing has been paid from this account yet.', historyRow);
    $('history-foot').textContent = payments.length
        ? `The last ${payments.length} payments across every business and shop on this account.`
        : '';
}

/* ---------- Acting on a bill ---------- */

async function pay(businessId) {
    say(pageState, 'Opening Paystack…');
    const { response, data } = await call('/api/pay/bill/initialize', {
        method: 'POST',
        body: JSON.stringify({ business_id: businessId })
    });
    if (!response.ok || !data.authorization_url) {
        armed = '';
        if (summary) render();
        say(pageState, data.error || 'That payment could not be started.', 'error');
        return;
    }
    // The payer leaves the page; the bill is re-read on the way back rather than guessed at here.
    window.location.assign(data.authorization_url);
}

async function check(businessId) {
    say(pageState, 'Asking Paystack what has settled…');
    const { response, data } = await call('/api/pay/bill/collect', {
        method: 'POST',
        body: JSON.stringify({ business_id: businessId })
    });
    if (!response.ok || typeof data.credited !== 'number') {
        say(pageState, data.error || 'The payment could not be checked.', 'error');
        return;
    }
    const credited = Number(data.credited) || 0;
    if (summary) await load();
    say(pageState, credited
        ? `${credited} payment${credited === 1 ? '' : 's'} found and added to your bills.`
        : 'Paystack has not confirmed a payment for that business yet. A payment can take a few minutes to appear.',
    credited ? 'ok' : 'error');
}

/* ---------- Switching a feature ---------- */

/* The write goes to the same helper the till's own switch used, which also marks the day in the
   billing ledger. The page is re-read rather than patched, so the row, the monthly total and the
   amount due all move together — a feature card that said "on" above a bill that did not know it
   would be the worst kind of wrong. */
async function setFeature(businessId, key, add) {
    const label = addOnLabel(key);
    say(pageState, add ? `Adding ${label}…` : `Removing ${label}…`);
    const { response, data } = await call('/api/pay/features', {
        method: 'POST',
        body: JSON.stringify({ business_id: businessId, feature: key, add })
    });
    if (!response.ok) {
        if (summary) await load();
        say(pageState, data.error || 'That switch did not move.', 'error');
        return;
    }
    if (summary) await load();
    const who = data.business || 'That business';
    say(pageState, add
        ? `${label} is on for ${who}, and billed from today.`
        : `${label} is off for ${who}. The days it ran are still billed; the charge stops on your next bill.`,
    'ok');
}

/* ---------- Coming back from Paystack ---------- */

async function checkReturn() {
    if (!reference) return;
    returnCard.hidden = false;
    say(returnLine, 'Checking your payment with Paystack…');
    const { response, data } = await call(`/api/paystack/verify/${encodeURIComponent(reference)}`);
    // "Received" is only said when the server named the window the money bought. Anything else — an
    // intercepted page, a stalled proxy — is an unknown, and an unknown about a card charge gets the
    // wait-and-check answer rather than a receipt.
    if (response.ok && data.paid_through) {
        say(returnLine, `Received: ${naira(data.amount)}, settling your bill through `
            + `${when(data.paid_through, true)}. A till that was locked opens again now.`, 'ok');
        // The figures below are the point of coming back, so they are re-read rather than remembered.
        if (summary) await load();
        return;
    }
    say(returnLine, data.status && data.status !== 'success'
        ? 'Paystack says that payment did not complete, so nothing was charged for it.'
        : 'That payment is not confirmed here yet. Money that left your card is found by KuikAR on its own — '
            + 'check again in a few minutes.', 'error');
}

/* ---------- Start ---------- */

function show(which) {
    figures.hidden = which !== 'app';
    gate.hidden = which !== 'out';
    retryCard.hidden = which !== 'retry';
    noneCard.hidden = which !== 'none';
    billsCard.hidden = which !== 'app';
    featuresCard.hidden = which !== 'app';
    if (which !== 'app') {
        plansCard.hidden = true;
        historyCard.hidden = true;
    }
}

document.addEventListener('click', (event) => {
    const payBtn = event.target.closest('[data-pay]');
    if (payBtn) {
        const wanted = payBtn.dataset.pay;
        // Two taps, and the second one is on a button whose own label now names the amount it will charge.
        if (armed !== wanted) {
            armed = wanted;
            render();
            return;
        }
        pay(wanted);
        return;
    }
    const checkBtn = event.target.closest('[data-check]');
    if (checkBtn) check(checkBtn.dataset.check);
    const featureBtn = event.target.closest('[data-feature]');
    if (featureBtn) setFeature(featureBtn.dataset.business, featureBtn.dataset.feature, featureBtn.dataset.on !== '1');
});

$('pay-retry-btn').addEventListener('click', load);
$('pay-return-btn').addEventListener('click', checkReturn);

// The rates card holds its words even before an answer arrives.
paintRules();

(async () => {
    const person = await currentPerson();
    mountShell({
        here: 'Payments',
        product: 'Payments',
        tool: 'pay',
        glyph: '/assets/platform-pay-glyph.svg?v=179',
        person,
        note: person ? '' : 'Sign in to see what you owe.',
        trust: [['shield-check', 'The same bill your till shows — one answer, two doors'],
            ['external-link', 'Card details go to Paystack, never to KuikAR']],
        links: [['https://account.kuikar.com', 'Your account'], ['https://pos.kuikar.com', 'Open the till']]
    });
    if (!person) {
        show('out');
        checkReturn();
        return;
    }
    await load();
    await checkReturn();
})();
