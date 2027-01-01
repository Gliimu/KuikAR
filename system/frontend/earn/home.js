// home.js — a page that can now say a number, and say where it came from.
//
// Nothing here is computed except a sum. The naira in the figures, in the chart and in the reports are
// columns ads_partner_slot() wrote when a painted frame billed an advertiser (migration 077), read back
// through /api/ads/partner; the price list comes from /api/ads/rates, the same list the ad doors bill from;
// and the links and their clicks come from /api/ads/links, the door the short-link pages already use. So a
// figure on this page cannot disagree with a bill, and an earning is never an estimate dressed as a balance.
//
// What was retired here is the older claim that this page would never print an earning because KuikAR had no
// ledger to print from. It has one now. The rule it still keeps is the one that mattered: a number appears
// only when something real was counted, and a share becomes owed only on a report the partner has agreed.

import { API, currentPerson, mountShell } from '/tool/tool.js?v=182';

const stateLine = document.getElementById('en-state');
const applyLine = document.getElementById('ap-status');
const siteLine = document.getElementById('site-status');
const reportLine = document.getElementById('report-status');
const gate = document.getElementById('en-gate');
const linksCard = document.getElementById('en-links');

const METRICS = {
    share_naira: { word: naira, axis: 'naira' },
    views: { word: count, axis: 'views' }
};

const drawn = { metric: 'share_naira', days: 90, series: [], peak: null };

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

// A row of buttons: el() writes textContent, so a button passed through it would print as "[object …]".
function btnRow(...nodes) {
    const row = el('div', 'form-actions');
    row.append(...nodes);
    return row;
}

function svg(tag, attrs = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
}

// A door that answers 200 with a page instead of JSON is a misroute, not an answer — the tool hosts are known
// to hand back their own shell for a path the Worker does not forward, so a body has to prove it is data.
async function call(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        ...options
    });
    const data = await response.json().catch(() => ({}));
    const shaped = String(response.headers.get('content-type') || '').includes('json');
    return { response, data, shaped };
}

function naira(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return '—';
    return `₦${amount.toLocaleString('en-NG')}`;
}

function count(value) {
    const amount = Number(value) || 0;
    return amount.toLocaleString('en-NG');
}

function day(iso, withYear = false) {
    const stamp = new Date(iso);
    if (Number.isNaN(stamp.getTime())) return '';
    const parts = { day: 'numeric', month: 'short' };
    if (withYear) parts.year = 'numeric';
    return stamp.toLocaleDateString('en-GB', parts);
}

// A number on an axis has to be one a person can read off a bar, so the top of the scale is rounded up to a
// step of its own magnitude rather than to the exact largest day. The steps are fine enough that a peak of
// 1,045 tops at 1,200 rather than at 2,000, which would leave half the plot empty.
function niceMax(value) {
    if (!(value > 0)) return 4;
    const magnitude = 10 ** Math.floor(Math.log10(value));
    for (const step of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
        if (step * magnitude >= value) return step * magnitude;
    }
    return 10 * magnitude;
}

// -----------------------------------------
// The chart
// -----------------------------------------

const readLine = document.getElementById('en-read');

function readRow(index) {
    const row = drawn.series[index];
    if (!row) return '';
    const views = `${count(row.views)} paid ${Number(row.views) === 1 ? 'view' : 'views'}`;
    const clicks = `${count(row.clicks)} ${Number(row.clicks) === 1 ? 'click' : 'clicks'}`;
    const money = naira(row.share_naira);
    // Both figures are always said, whichever column is drawn: a day that earned nothing but drew traffic and
    // a day that drew traffic but earned nothing are different facts, and the reader should not have to switch.
    return drawn.metric === 'share_naira'
        ? `${day(row.day, true)} — ${money} from ${views} and ${clicks}.`
        : `${day(row.day, true)} — ${views} and ${clicks}, worth ${money}.`;
}

function highlight(index) {
    drawn.at = index;
    readLine.textContent = index === null ? drawn.summary : readRow(index);
    drawn.bars.forEach((bar, i) => bar.classList.toggle('is-read', i === index));
}

function drawChart() {
    const host = document.getElementById('en-chart');
    const rows = drawn.series.slice(-drawn.days);
    const metric = METRICS[drawn.metric];
    const width = Math.max(host.clientWidth || 0, 280);
    const height = 208;
    const left = 52;
    const right = 6;
    const top = 12;
    const bottom = 22;
    const plotW = width - left - right;
    const plotH = height - top - bottom;
    const peak = rows.reduce((best, row) => (row[drawn.metric] > (best?.[drawn.metric] ?? -1) ? row : best), null);
    const top_ = niceMax(rows.reduce((max, row) => Math.max(max, Number(row[drawn.metric]) || 0), 0));

    host.replaceChildren();
    const board = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'en-svg' });
    board.setAttribute('role', 'img');
    board.setAttribute('aria-label', `${drawn.days} days of ${metric.axis}, drawn as columns`);

    // Three lines is enough to read a height against, and every one of them is a number rather than a grid.
    for (const part of [0, 0.5, 1]) {
        const y = top + plotH - part * plotH;
        board.append(svg('line', { x1: left, y1: y, x2: width - right, y2: y, class: 'en-gline' }));
        const mark = svg('text', { x: left - 8, y: y + 4, class: 'en-axis', 'text-anchor': 'end' });
        mark.textContent = drawn.metric === 'share_naira' ? `₦${Math.round(top_ * part).toLocaleString('en-NG')}`
            : `${Math.round(top_ * part).toLocaleString('en-NG')}`;
        board.append(mark);
    }

    const step = plotW / Math.max(rows.length, 1);
    const barW = Math.max(2, Math.min(22, step * 0.66));
    drawn.bars = [];
    rows.forEach((row, index) => {
        const value = Number(row[drawn.metric]) || 0;
        const h = top_ > 0 ? Math.max(value > 0 ? 2 : 0, (value / top_) * plotH) : 0;
        const x = left + index * step + (step - barW) / 2;
        const bar = svg('rect', {
            x, y: top + plotH - h, width: barW, height: h, rx: Math.min(3, barW / 2),
            class: 'en-bar' + (value > 0 ? ' has-value' : '')
        });
        const title = svg('title');
        title.textContent = `${row.day}: ${metric.word(value)}`;
        bar.append(title);
        bar.addEventListener('pointerenter', () => highlight(index));
        board.append(bar);
        drawn.bars.push(bar);
    });

    // The dates at the bottom say where you are, not every day there is — a label per bar is a smear, and a
    // narrow screen puts seven "26 Dec" labels closer than the words are long.
    const wanted = drawn.days <= 7 ? rows.map((row, index) => index)
        : [0, Math.floor(rows.length / 2), rows.length - 1];
    let lastX = -Infinity;
    const marks = [];
    for (const index of wanted) {
        const row = rows[index];
        if (!row) continue;
        const x = left + index * step + step / 2;
        const isLast = index === rows.length - 1;
        if (x - lastX < 48 && !isLast) continue;
        lastX = x;
        marks.push([row, x, marks.length === 0 ? 'start' : isLast ? 'end' : 'middle']);
    }
    for (const [row, x, anchor] of marks) {
        const label = svg('text', { x, y: height - 6, class: 'en-axis', 'text-anchor': anchor });
        label.textContent = day(row.day);
        board.append(label);
    }

    board.addEventListener('pointerleave', () => highlight(null));
    host.append(board);

    // A pointer cannot reach a column one at a time, so the arrow keys walk the same readout. The host is the
    // tab stop rather than each column: ninety tab stops in a page is not a keyboard path, it is a punishment.
    host.tabIndex = 0;
    host.setAttribute('aria-label', `Earnings chart, ${drawn.days} days. Use the left and right arrow keys to read a day.`);
    host.onkeydown = event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        const last = rows.length - 1;
        let index = drawn.at === null || drawn.at === undefined ? last : drawn.at;
        index = event.key === 'ArrowRight' ? Math.min(last, index + 1) : Math.max(0, index - 1);
        highlight(index);
    };
    host.onblur = () => highlight(null);

    const total = rows.reduce((sum, row) => sum + (Number(row[drawn.metric]) || 0), 0);
    const best = peak && peak[drawn.metric] > 0
        ? ` The best day was ${day(peak.day, true)}, at ${metric.word(peak[drawn.metric])}.`
        : '';
    drawn.summary = drawn.metric === 'share_naira'
        ? `${naira(total)} earned over ${drawn.days} days.${best}`
        : `${count(total)} paid views over ${drawn.days} days.${best}`;
    highlight(null);
}

function paintChart(series) {
    drawn.series = Array.isArray(series) ? series : [];
    document.getElementById('en-earn').hidden = false;
    drawChart();
}

for (const button of document.querySelectorAll('.en-seg-btn')) {
    button.addEventListener('click', () => {
        const group = button.parentElement;
        for (const sibling of group.querySelectorAll('.en-seg-btn')) {
            const on = sibling === button;
            sibling.classList.toggle('is-on', on);
            sibling.setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        if (button.dataset.metric) drawn.metric = button.dataset.metric;
        if (button.dataset.days) drawn.days = Number(button.dataset.days);
        drawChart();
    });
}

// -----------------------------------------
// What it came from
// -----------------------------------------

function sourceRow(name, meta, views, clicks, naira_) {
    const row = el('div', 'en-r');
    const word = el('div', 'en-r-name');
    word.append(el('span', '', name));
    if (meta) word.append(el('span', 'en-r-meta', meta));
    row.append(word);
    row.append(el('span', 'en-r-num', `${count(views)} views`));
    row.append(el('span', 'en-r-num', `${count(clicks)} clicks`));
    row.append(el('span', 'en-r-num is-money', naira_));
    return row;
}

function paintFrom(body) {
    const campaigns = document.getElementById('en-campaigns');
    const places = document.getElementById('en-places');
    const rows = Array.isArray(body.sources) ? body.sources : [];
    const sites = Array.isArray(body.places) ? body.places : [];

    campaigns.replaceChildren(...(rows.length
        ? rows.map(item => sourceRow(
            item.name,
            item.share_pct ? `${item.share_pct}% of ${naira(item.gross_naira)} billed` : '',
            item.views, item.clicks, naira(item.share_naira)
        ))
        : [el('p', 'muted', 'Nothing has been counted in this window yet.')]));
    places.replaceChildren(...(sites.length
        ? sites.map(item => sourceRow(item.label, '', item.views, item.clicks, naira(item.share_naira)))
        : [el('p', 'muted', 'Offer a site below and its earnings appear here.')]));
    document.getElementById('en-from').hidden = false;
}

// -----------------------------------------
// The sites and their keys
// -----------------------------------------

const RAILS = [['credit', 'Credit against my KuikAR bill'], ['bank', 'Bank transfer'], ['paystack', 'Paystack transfer']];

function payoutForm(site) {
    const form = el('form', 'en-payout');
    form.noValidate = true;

    const rail = el('select', 'input');
    rail.setAttribute('aria-label', `How you want to be paid for ${site.label}`);
    for (const [value, label] of RAILS) {
        const option = el('option', null, label);
        option.value = value;
        if (site.payout?.rail === value) option.selected = true;
        rail.append(option);
    }
    rail.addEventListener('change', () => {
        const needs = rail.value !== 'credit';
        form.querySelectorAll('.en-bank').forEach(field => { field.hidden = !needs; });
    });
    const railWrap = el('label', 'field', 'How to be paid');
    railWrap.append(rail);
    form.append(railWrap);
    const bank = el('input', 'input');
    bank.type = 'text';
    bank.maxLength = 60;
    bank.placeholder = 'Bank name';
    bank.value = site.payout?.bank || '';
    bank.setAttribute('aria-label', 'Bank name');

    const account = el('input', 'input');
    account.type = 'text';
    account.maxLength = 20;
    account.inputMode = 'numeric';
    account.placeholder = '10-digit account number';
    account.value = site.payout?.account || '';
    account.setAttribute('aria-label', 'Account number');

    const holder = el('input', 'input');
    holder.type = 'text';
    holder.maxLength = 60;
    holder.placeholder = 'Name on the account';
    holder.value = site.payout?.name || '';
    holder.setAttribute('aria-label', 'Name on the account');

    const bankWrap = el('label', 'field en-bank', 'Bank');
    bankWrap.append(bank);
    const accountWrap = el('label', 'field en-bank', 'Account');
    accountWrap.append(account);
    const holderWrap = el('label', 'field en-bank', 'Account name');
    holderWrap.append(holder);
    const needs = site.payout?.rail !== 'credit';
    for (const field of [bankWrap, accountWrap, holderWrap]) field.hidden = !needs;
    form.append(bankWrap, accountWrap, holderWrap);

    const status = el('p', 'tool-state');
    status.setAttribute('role', 'status');
    const button = el('button', 'btn btn-primary btn-sm', 'Save');
    button.type = 'submit';
    form.append(btnRow(button), status);

    form.addEventListener('submit', async event => {
        event.preventDefault();
        button.disabled = true;
        say(status, 'Saving…');
        const { response, data, shaped } = await call(`/api/ads/partner/site/${site.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
                payout_rail: rail.value,
                payout_bank: bank.value,
                payout_account: account.value,
                payout_name: holder.value
            })
        });
        button.disabled = false;
        if (!response.ok || !shaped) {
            say(status, data.error || 'That did not save.', 'error');
            return;
        }
        say(status, 'Saved. It is used when a report is paid.', 'ok');
    });
    return form;
}

function embedBlock(site) {
    const wrap = el('div', 'en-embed');
    if (site.state !== 'approved') {
        wrap.append(el('p', 'muted', 'The line appears here once KuikAR has looked at the site.'));
        return wrap;
    }
    wrap.append(el('p', 'en-embed-why', 'Paste this where the ad should sit:'));
    const code = el('pre', 'en-code-block', site.embed_code || '');
    code.tabIndex = 0;
    wrap.append(code);

    const copy = el('button', 'btn btn-ghost', 'Copy the line');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(site.embed_code || '');
            copy.textContent = 'Copied';
        } catch {
            copy.textContent = 'Select it and copy';
        }
        setTimeout(() => { copy.textContent = 'Copy the line'; }, 2400);
    });

    const rotate = el('button', 'btn btn-accent', 'Replace the key');
    rotate.type = 'button';
    const status = el('p', 'tool-state');
    status.setAttribute('role', 'status');
    rotate.addEventListener('click', async () => {
        rotate.disabled = true;
        say(status, 'Replacing…');
        const { response, data, shaped } = await call(`/api/ads/partner/site/${site.id}/token`, { method: 'POST' });
        rotate.disabled = false;
        if (!response.ok || !shaped) {
            say(status, data.error || 'That did not go through.', 'error');
            return;
        }
        code.textContent = data.site?.embed_code || '';
        say(status, data.note || 'The old line stops counting now.', 'ok');
    });

    wrap.append(btnRow(copy, rotate), status);
    return wrap;
}

function siteCard(site, earned) {
    const card = el('article', `en-site is-${site.state}`);

    const head = el('div', 'en-site-head');
    head.append(el('h3', 'en-site-name', site.label));
    const pill = el('span', `en-pill is-${site.state}`, {
        approved: 'Approved', pending: 'Waiting on us', paused: 'Paused', refused: 'Not taken'
    }[site.state] || site.state);
    head.append(pill);
    head.append(el('span', 'en-site-earned', naira(earned?.share_naira || 0)));
    card.append(head);

    card.append(el('p', 'en-site-where', site.site));
    if (site.note) card.append(el('p', 'en-site-note', `From KuikAR: ${site.note}`));

    const figures = el('p', 'en-site-figures',
        `${count(earned?.views || 0)} paid views · ${count(earned?.clicks || 0)} clicks · ${naira(earned?.gross_naira || 0)} billed to advertisers`);
    card.append(figures);

    card.append(embedBlock(site));

    const acts = el('div', 'en-site-acts');
    const toggle = el('button', 'btn btn-accent', site.state === 'approved' ? 'Pause this site' : 'Offer it again');
    toggle.type = 'button';
    const toggleStatus = el('p', 'tool-state');
    toggleStatus.setAttribute('role', 'status');
    if (['approved', 'paused'].includes(site.state)) {
        toggle.addEventListener('click', async () => {
            const want = site.state === 'approved' ? 'paused' : 'pending';
            toggle.disabled = true;
            say(toggleStatus, 'Sending…');
            const { response, data, shaped } = await call(`/api/ads/partner/site/${site.id}/state`, {
                method: 'POST', body: JSON.stringify({ state: want })
            });
            toggle.disabled = false;
            if (!response.ok || !shaped) {
                say(toggleStatus, data.error || 'That did not go through.', 'error');
                return;
            }
            say(toggleStatus, want === 'paused' ? 'Paused — your page keeps the line but stops counting.'
                : 'Offered again — a person will look at it.', 'ok');
        });
        acts.append(toggle, toggleStatus);
    }
    card.append(acts);

    card.append(el('p', 'en-sub', 'Payout'));
    card.append(payoutForm(site));
    return card;
}

function paintSites(body) {
    const host = document.getElementById('en-sites-list');
    const sites = Array.isArray(body.sites) ? body.sites : [];
    const earned = new Map((body.places || []).map(item => [item.partner_id, item]));

    host.replaceChildren(...sites.map(site => siteCard(site, earned.get(site.id))));
    document.getElementById('en-sites').hidden = false;

    const form = document.getElementById('offer-form');
    form.hidden = sites.length >= (body.cap || 5);
    document.getElementById('of-cap').textContent = form.hidden
        ? 'The limit is reached — retire a site before offering another.'
        : `${sites.length} of ${body.cap || 5} offered`;
}

document.getElementById('offer-form').addEventListener('submit', async event => {
    event.preventDefault();
    const label = document.getElementById('of-label').value.trim();
    const site = document.getElementById('of-site').value.trim();
    const audience = document.getElementById('of-audience').value.trim();
    if (!label) return say(siteLine, 'Give it a name, so the report says which site.', 'error');
    if (!site) return say(siteLine, 'Which site? Its address, or its channel name.', 'error');

    const button = document.getElementById('of-send');
    button.disabled = true;
    say(siteLine, 'Sending…');
    const { response, data, shaped } = await call('/api/ads/partner/site', {
        method: 'POST', body: JSON.stringify({ label, site, audience })
    });
    button.disabled = false;
    button.textContent = 'Offer it';
    if (!response.ok || !shaped) {
        say(siteLine, data.error || 'That did not reach us. Try again in a moment.', 'error');
        return;
    }
    document.getElementById('of-label').value = '';
    document.getElementById('of-site').value = '';
    document.getElementById('of-audience').value = '';
    say(siteLine, data.note || 'Offered. A person looks at it before anything runs.', 'ok');
    await loadEarn();
});

// -----------------------------------------
// Reports
// -----------------------------------------

function reportCard(report) {
    const card = el('article', `en-report is-${report.state}`);
    const head = el('div', 'en-report-head');
    head.append(el('h3', 'en-report-period', `${day(report.starts_on, true)} — ${day(report.ends_on, true)}`));
    head.append(el('span', `en-pill is-${report.state}`, {
        open: 'Waiting for you', agreed: 'Agreed, owed', paid: 'Paid', void: 'Withdrawn'
    }[report.state] || report.state));
    head.append(el('span', 'en-report-sum', naira(report.share_naira)));
    card.append(head);

    card.append(el('p', 'en-report-figures',
        `${count(report.views)} paid views · ${naira(report.gross_naira)} billed to advertisers`));

    const items = Array.isArray(report.items) ? report.items : [];
    if (items.length) {
        const list = el('ul', 'en-items');
        for (const item of items) {
            const line = el('li');
            line.append(el('span', '', item.campaign_name));
            line.append(el('span', 'en-item-num', `${count(item.views)} views at ${item.share_pct}%`));
            line.append(el('span', 'en-item-num is-money', naira(item.share_naira)));
            list.append(line);
        }
        card.append(list);
    }

    const status = el('p', 'tool-state');
    status.setAttribute('role', 'status');

    if (report.state === 'open') {
        const button = el('button', 'btn btn-primary', 'Yes, this is right');
        button.type = 'button';
        button.addEventListener('click', async () => {
            button.disabled = true;
            say(status, 'Agreeing…');
            const { response, data, shaped } = await call(`/api/ads/partner/statement/${report.id}/agree`, { method: 'POST' });
            button.disabled = false;
            if (!response.ok || !shaped) {
                say(status, data.error || 'That did not go through.', 'error');
                return;
            }
            say(reportLine, data.note || 'Agreed. Thank you.', 'ok');
            await loadEarn();
            return;
        });
        card.append(btnRow(button), status);
    } else if (report.state === 'agreed') {
        card.append(el('p', 'muted', `Owed. Paid by ${report.rail || 'the rail you chose'} when a person sends it.`));
    } else if (report.state === 'paid') {
        card.append(el('p', 'muted', `Paid by ${report.rail || 'transfer'}${report.reference ? `, reference ${report.reference}` : ''}.`));
    }
    return card;
}

function paintReports(statements) {
    const host = document.getElementById('en-reports-list');
    const rows = Array.isArray(statements) ? statements : [];
    host.replaceChildren(...rows.map(reportCard));
    document.getElementById('en-reports-empty').hidden = rows.length > 0;
    document.getElementById('en-reports').hidden = false;
}

// -----------------------------------------
// The reading of the page
// -----------------------------------------

function paintFigures(body) {
    const totals = body.totals || {};
    const lifetime = body.lifetime || {};
    document.getElementById('fig-earn').textContent = naira(totals.share_naira || 0);
    document.getElementById('fig-views').textContent = count(totals.views || 0);
    document.getElementById('fig-clicks').textContent = count(totals.clicks || 0);
    document.getElementById('fig-days').textContent = count(body.window_days || 90);

    const note = document.getElementById('en-earn-note');
    const all = Number(lifetime.share_naira) || 0;
    const window_ = Number(totals.share_naira) || 0;
    note.textContent = all > window_
        ? `All time, this account has earned ${naira(all)} — the figures above are the last ${body.window_days || 90} days.`
        : 'Everything this account has earned is inside the window above.';
}

// One read paints the whole signed-in page, so the figures, the chart and the reports cannot disagree about
// which moment they were taken from.
async function loadEarn() {
    const { response, data, shaped } = await call('/api/ads/partner', { method: 'GET' });
    if (response.status === 401 || response.status === 403) return false;
    if (!response.ok || !shaped) {
        say(stateLine, data.error || 'Your earnings could not be read right now.', 'error');
        return false;
    }
    paintFigures(data);
    paintChart(data.series);
    paintFrom(data);
    paintSites(data);
    paintReports(data.statements);
    if (data.rates?.partner_share_pct) document.getElementById('apply-share').textContent = String(data.rates.partner_share_pct);
    return true;
}

// -----------------------------------------
// The parts that were already here
// -----------------------------------------

function paintRates(rates) {
    const popup = Number(rates.popup_per_mille);
    const sponsor = Number(rates.sponsor_per_mille);
    if (!Number.isFinite(popup) || !Number.isFinite(sponsor)) return;

    const share = Number(rates.partner_share_pct);
    if (Number.isFinite(share)) document.getElementById('apply-share').textContent = String(share);
    document.getElementById('cost-popup').textContent = naira(popup);
    document.getElementById('cost-sponsor').textContent = naira(sponsor);
    document.getElementById('cost-popup-min').textContent = naira(rates.min_budget);
    document.getElementById('cost-sponsor-min').textContent = naira(rates.week_minimum);

    const seats = Number(rates.founding_seats_left);
    if (!Number.isFinite(seats)) return;
    const off = 100 - (Number(rates.founding_rate_pct) || 100);
    document.getElementById('cost-launch').textContent = seats <= 0
        ? 'Every launch seat has been taken.'
        : `${off}% off for the first advertisers — ${seats} ${seats === 1 ? 'seat' : 'seats'} still open.`;
}

function linkRow(item) {
    const row = el('a', 'en-row');
    row.href = item.short_url;
    row.target = '_blank';
    row.rel = 'noopener';
    row.append(el('span', 'en-code', String(item.short_url || '').replace(/^https?:\/\//, '')));
    row.append(el('span', 'en-where', `→ ${item.target || 'somewhere'}`));
    const when = item.last_click_at ? day(item.last_click_at) : '';
    row.append(el('span', 'en-clicks', `${count(item.clicks)} ${Number(item.clicks) === 1 ? 'click' : 'clicks'}`));
    row.append(el('span', 'en-quiet', when ? `last ${when}` : 'not clicked yet'));
    return row;
}

function showGate() {
    gate.hidden = false;
    linksCard.hidden = true;
}

async function loadLinks() {
    try {
        const { response, data, shaped } = await call('/api/ads/links', { method: 'GET' });
        if (response.status === 401 || response.status === 403) {
            showGate();
            return;
        }
        if (!response.ok || !shaped) {
            showGate();
            say(stateLine, data.error || 'Your links could not be loaded right now.', 'error');
            return;
        }
        const links = Array.isArray(data.links) ? data.links : [];
        const rows = links.filter(item => item.short_url)
            .sort((a, b) => (Number(b.clicks) || 0) - (Number(a.clicks) || 0));
        const list = document.getElementById('en-list');
        list.replaceChildren(...rows.slice(0, 8).map(linkRow));
        list.hidden = rows.length === 0;
        document.getElementById('en-empty').hidden = rows.length > 0;
        gate.hidden = true;
        linksCard.hidden = false;
    } catch {
        showGate();
        say(stateLine, 'The network did not answer. Reload to try again.', 'error');
    }
}

async function sendApplication(event) {
    event.preventDefault();
    const name = document.getElementById('ap-name').value.trim();
    const contact = document.getElementById('ap-contact').value.trim();
    const site = document.getElementById('ap-site').value.trim();
    const note = document.getElementById('ap-note').value.trim();
    if (!name) return say(applyLine, 'Your name, so we know who we are answering.', 'error');
    if (!contact) return say(applyLine, 'A phone number or an email, so an answer can reach you.', 'error');
    if (!site) return say(applyLine, 'Which site, channel or page you are offering.', 'error');

    const button = document.getElementById('ap-send');
    button.disabled = true;
    button.textContent = 'Sending…';
    say(applyLine, '');
    try {
        const message = [
            'Earn — showing KuikAR ads on my own site',
            `Site or channel: ${site}`,
            note ? `Who sees it: ${note}` : '',
            `Answer me at: ${contact}`
        ].filter(Boolean).join('\n');
        const { response, data, shaped } = await call('/api/queries', {
            method: 'POST',
            body: JSON.stringify({ name, contact, message })
        });
        if (!response.ok || !shaped) {
            say(applyLine, data.error || 'That did not reach us. Try again in a moment.', 'error');
            return;
        }
        document.getElementById('ap-site').value = '';
        document.getElementById('ap-note').value = '';
        say(applyLine, 'Sent. A person reads it in the same queue as a support message, and a rate and a start '
            + 'date are agreed with you before anything runs.', 'ok');
    } catch {
        say(applyLine, 'The network did not answer. Try again.', 'error');
    } finally {
        button.disabled = false;
        button.textContent = 'Send it';
    }
}

document.getElementById('apply-form').addEventListener('submit', sendApplication);

async function loadRates() {
    try {
        const { response, data, shaped } = await call('/api/ads/rates', { method: 'GET' });
        if (response.ok && shaped) paintRates(data);
    } catch {
        // The card already holds the published numbers as its markup, so a dead call leaves a real price on
        // the page rather than a row of dashes.
    }
}

(async () => {
    const person = await currentPerson();
    mountShell({
        here: 'Earn',
        product: 'Earn',
        tool: 'earn',
        glyph: '/assets/platform-earn-glyph.svg?v=182',
        person,
        doors: [['https://shorten.kuikar.com', 'Shorten a link', 'scissors', true]],
        note: person ? '' : 'A link is free, and so is the sign-in that keeps it.',
        trust: [
            ['banknote', 'Advertising is billed on your KuikAR bill — nothing here touches your balance'],
            ['banknote', 'A share is counted when the ad is painted, from the naira that view billed']
        ],
        links: [
            ['https://shorten.kuikar.com', 'Shorten a link'],
            ['https://ads.kuikar.com', 'Run an ad'],
            ['https://account.kuikar.com', 'Your account']
        ]
    });
    if (person?.name) document.getElementById('ap-name').value = person.name;
    loadRates();

    // The offer form and the signed-in shelf are the same act seen from either side of the sign-in, so only
    // one of them is ever on the page.
    const read = person ? await loadEarn() : false;
    if (!read) {
        showGate();
        loadLinks();
    } else {
        document.getElementById('en-apply').hidden = true;
        loadLinks();
    }
    // The chart is measured, so a font finishing or a bar collapsing changes the width it was drawn at.
    new ResizeObserver(() => { if (drawn.series.length) drawChart(); }).observe(document.getElementById('en-chart'));
})();
