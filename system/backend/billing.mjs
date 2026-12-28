/* billing.mjs — the price list, and the only place a bill is turned into numbers.
 *
 * Kept free of imports, the database and the clock on purpose: getBill() gathers the
 * facts (the frozen rates, the day rows, the window) and hands them here, so the
 * arithmetic can be run against made-up numbers in a test instead of against a real
 * business's bill.
 *
 * Three rules shape everything below, and they are the reason the code is longer than
 * `features x members x price` used to be:
 *
 *   1. A day is priced at the team and the switches recorded FOR THAT DAY. Today's
 *      headcount only stands in for days that predate the daily ledger.
 *   2. A window is priced at the rates it OPENED with. Moving a dial in the console
 *      changes next month's bills, never one already accruing.
 *   3. The turnover charge is the only percentage on the bill, and it is capped, so the
 *      worst case is a number we can print on the page rather than a surprise.
 */

export const ADDON_DIALS = {
  management: 'addon_management_monthly',
  forum: 'addon_forum_monthly',
  port: 'addon_port_monthly'
};

export const RATE_KEYS = Object.freeze([
  'price_base_business',
  'members_included',
  'price_per_extra_member',
  'addon_management_monthly',
  'addon_forum_monthly',
  'addon_port_monthly',
  'turnover_rate_pct',
  'turnover_cap_monthly',
  'days_per_window'
]);

export const DEFAULT_RATES = Object.freeze({
  price_base_business: 3000,
  members_included: 3,
  price_per_extra_member: 700,
  addon_management_monthly: 2500,
  addon_forum_monthly: 1000,
  addon_port_monthly: 1500,
  turnover_rate_pct: 1,
  turnover_cap_monthly: 25000,
  days_per_window: 30
});

// The settings row carries other products' prices and the retired columns from
// migrations 006 and 054. Only the keys above are allowed to reach a bill, and a dial
// that is absent, blank or negative falls back to the published price rather than being
// read as zero — a database that has not run 060 must not hand out the workspace for
// nothing. A deliberate 0 (a waiver, turnover switched off) is still a number and stays.
/* ---------------------------------------------------------------------------
 * The calendar half of a bill. Kept here, rather than in the request handler,
 * for the same reason the money is: the console's waiver tool and the Usage
 * page must agree about which window a business is in, and two copies of the
 * date arithmetic is how a bill and a receipt start to disagree.
 * ------------------------------------------------------------------------- */

export const BILL_DUE_DAY = 28;
export const BILL_GRACE_DAYS = 3;

const utcDay = (value) => {
  const d = new Date(value);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};
const addDays = (date, days) => new Date(date.getTime() + days * 86400000);

// A bill day is a Nigeria calendar day (UTC+1 year-round), which is the rule
// till_turnover_for_day() applies in the database: a sale at 23:40 in Lagos belongs to
// that day even though it is 22:40 in UTC, and a bill reading the other way would
// disagree with the shop's own receipts.
const billDayKey = (value) => {
  const stamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return utcDay(addDays(new Date(stamp), 1 / 24)).toISOString().slice(0, 10);
};

function nextBillDueDay(windowStart, dueDay = BILL_DUE_DAY) {
  const thisMonth = new Date(Date.UTC(windowStart.getUTCFullYear(), windowStart.getUTCMonth(), dueDay));
  return windowStart <= thisMonth
    ? thisMonth
    : new Date(Date.UTC(windowStart.getUTCFullYear(), windowStart.getUTCMonth() + 1, dueDay));
}

/*
 * anchors — the dates a window could legitimately start from: the day the business was
 *           made, the day after its trial ran out, the day after its last settled bill.
 *           The latest is the one, because usage before any of them is already accounted
 *           for. Nothing earlier is ever billed twice.
 * A window's charge stops at the end of the grace days: past that the till is held and
 * the figure on it stops moving, which is what makes the statement a statement.
 */
export function billWindow({ created, trialThrough, paidThrough, waivedThrough, today = new Date(), dueDay = BILL_DUE_DAY, graceDays = BILL_GRACE_DAYS }) {
  const start = utcDay(created || today);
  const anchors = [start];
  if (trialThrough) anchors.push(addDays(utcDay(trialThrough), 1));
  if (paidThrough) anchors.push(addDays(utcDay(paidThrough), 1));
  /* A bill that was written off is closed exactly as a paid one is — the window after it
     starts the next day — but it must not leave a payment behind. `subscriptions` is the
     ledger of money that moved, and a waiver moves none: the anchor comes from the invoice
     row instead, which is the record that says this window was disposed of and why. */
  if (waivedThrough) anchors.push(addDays(utcDay(waivedThrough), 1));
  const windowStart = new Date(Math.max(...anchors));

  const now = utcDay(today);
  const dueDate = nextBillDueDay(windowStart, dueDay);
  const graceEnd = addDays(dueDate, graceDays);
  const coverageEnd = now < windowStart ? null : (now > graceEnd ? graceEnd : now);
  const days = [];
  if (coverageEnd) {
    let cursor = windowStart.getTime();
    while (cursor <= coverageEnd.getTime() && days.length < 40) {
      days.push(billDayKey(cursor));
      cursor += 86400000;
    }
  }
  let state = 'current';
  if (!days.length) {
    /* Nothing has accrued, and there are two quite different reasons. A business is either
       still on its trial, or its last bill was closed (paid or written off) and the next
       window has not reached today yet. Calling the second one "trial" would tell the owner
       they owe nothing because they are new, so the anchor that opened the window decides. */
    const closed = [paidThrough, waivedThrough].filter(Boolean)
      .map((end) => addDays(utcDay(end), 1).getTime());
    const from = Math.max(...closed);
    state = closed.length && from === windowStart.getTime() ? 'ahead' : 'trial';
  }
  else if (now > graceEnd) state = 'overdue';
  else if (now >= dueDate) state = 'due';

  return {
    window_start: windowStart,
    due_date: dueDate,
    grace_end: graceEnd,
    coverage_end: coverageEnd,
    days,
    state,
    window_key: billDayKey(windowStart)
  };
}

export { utcDay, billDayKey };

/* ---------------------------------------------------------------------------
 * The money half.
 * ------------------------------------------------------------------------- */

export function ratesFrom(settings) {
  const rates = {};
  for (const key of RATE_KEYS) {
    const raw = settings?.[key];
    const value = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
    rates[key] = Number.isFinite(value) && value >= 0 ? Math.round(value) : DEFAULT_RATES[key];
  }
  rates.days_per_window = rates.days_per_window || DEFAULT_RATES.days_per_window;
  return rates;
}

// What one whole month costs for one shape of business. The word "monthly" is
// deliberate: the window charge is this figure divided by the length of a month and
// multiplied by the days that were actually that shape.
export function monthlyPrice(rates, features, members) {
  const base = rates.price_base_business;
  const headcount = Math.max(1, Math.trunc(members || 0));
  const extraMembers = Math.max(0, headcount - rates.members_included);
  const membersNaira = extraMembers * rates.price_per_extra_member;
  const addons = [];
  let addonsNaira = 0;
  for (const [word, dial] of Object.entries(ADDON_DIALS)) {
    if ((features || []).includes(word)) {
      addons.push(word);
      addonsNaira += rates[dial];
    }
  }
  return {
    members: headcount,
    extra_members: extraMembers,
    base_naira: base,
    members_naira: membersNaira,
    addons,
    addons_naira: addonsNaira,
    monthly_naira: base + membersNaira + addonsNaira
  };
}

// The percentage, before the cap. Split out so a test can ask what a business would
// have paid without the ceiling and show the owner the difference.
export function rawTurnoverFee(rates, turnoverNaira) {
  return Math.round(Math.max(0, turnoverNaira || 0) * rates.turnover_rate_pct / 100);
}

export function turnoverFee(rates, turnoverNaira) {
  return Math.min(rawTurnoverFee(rates, turnoverNaira), rates.turnover_cap_monthly);
}

// A day with no ledger row is priced at the shape the business has now. Days before the
// daily ledger existed are all in that case, which is what keeps a first bill under the
// new rules from coming out as zero.
function dayPrice(rates, row, fallback) {
  const members = row && row.members > 0 ? row.members : fallback.members;
  const features = row && Array.isArray(row.features) && row.features.length
    ? row.features
    : fallback.features;
  return monthlyPrice(rates, features, members);
}

/*
 * rates   — the price list frozen for this window
 * days    — ['2026-12-01', ...] every day the window covers, inclusive
 * rows    — [{ day, members, features, turnover_naira }] the daily ledger, any order
 * fallback— { features, members } what the business looks like right now
 */
export function priceWindow(rates, days, rows, fallback) {
  const byDay = new Map((rows || []).map(row => [String(row.day).slice(0, 10), row]));
  const length = rates.days_per_window || DEFAULT_RATES.days_per_window;
  const parts = { base: 0, members: 0, addons: {} };
  let turnover = 0;
  let recorded = 0;
  let biggest = monthlyPrice(rates, fallback.features, fallback.members);
  for (const day of days || []) {
    const row = byDay.get(String(day).slice(0, 10));
    if (row) recorded += 1;
    const priced = dayPrice(rates, row, fallback);
    parts.base += priced.base_naira / length;
    parts.members += priced.members_naira / length;
    for (const word of priced.addons) {
      parts.addons[word] = (parts.addons[word] || 0) + rates[ADDON_DIALS[word]] / length;
    }
    turnover += Number(row?.turnover_naira || 0);
    if (priced.monthly_naira > biggest.monthly_naira) biggest = priced;
  }
  /* Rounded once, at the end, and reconciled: the lines a business reads must add up to
     the figure they are asked to pay, so what rounding leaves over sits on the base line
     rather than in a total that disagrees with its own breakdown. */
  const addonLines = Object.entries(parts.addons)
    .map(([word, value]) => ({ word, naira: Math.round(value) }))
    .sort((a, b) => b.naira - a.naira);
  const addonTotal = addonLines.reduce((n, line) => n + line.naira, 0);
  const membersNaira = Math.round(parts.members);
  const total = Math.round(parts.base + parts.members + Object.values(parts.addons)
    .reduce((a, b) => a + b, 0));
  const baseNaira = total - addonTotal - membersNaira;
  const fee = turnoverFee(rates, turnover);
  return {
    days_billed: (days || []).length,
    days_recorded: recorded,
    base_naira: baseNaira,
    members_naira: membersNaira,
    addon_lines: addonLines,
    addons_naira: addonTotal,
    workspace_naira: total,
    monthly_naira: biggest.monthly_naira,
    turnover_naira: turnover,
    turnover_fee: fee,
    turnover_uncapped: rawTurnoverFee(rates, turnover),
    subscription_naira: total + fee
  };
}

/* The statement, as lines of words and figures. Built from the numbers above rather
   than stored separately, so the page a business reads and the row we keep cannot
   disagree about what they were charged. */
const ADDON_LABELS = { management: 'Management', forum: 'Forum', port: 'Port' };

export function billLines(priced, rates, adsNaira) {
  const lines = [{ label: 'Workspace', naira: priced.base_naira }];
  if (priced.members_naira) {
    lines.push({ label: `Extra staff beyond ${rates.members_included}`, naira: priced.members_naira });
  }
  for (const line of priced.addon_lines) {
    lines.push({ label: ADDON_LABELS[line.word] || line.word, naira: line.naira });
  }
  if (priced.turnover_naira || priced.turnover_fee) {
    lines.push({
      label: `Takings (₦${priced.turnover_naira.toLocaleString('en-NG')} at ${rates.turnover_rate_pct}%${
        priced.turnover_uncapped > priced.turnover_fee ? ', capped' : ''})`,
      naira: priced.turnover_fee
    });
  }
  if (adsNaira) lines.push({ label: 'Advertising', naira: adsNaira });
  return lines;
}
