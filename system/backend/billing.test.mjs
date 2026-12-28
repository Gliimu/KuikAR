/* The arithmetic, run against made-up numbers. Nothing here reaches a database, which
   is the whole point of billing.mjs: a bill is proved before it is ever charged.
   Run with: node --test system/backend/billing.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RATES,
  RATE_KEYS,
  ratesFrom,
  monthlyPrice,
  turnoverFee,
  priceWindow,
  billLines,
  billWindow,
  billDayKey
} from './billing.mjs';

const days = (count, start = '2026-12-01') => {
  const out = [];
  const base = Date.parse(`${start}T00:00:00Z`);
  for (let i = 0; i < count; i += 1) out.push(new Date(base + i * 86400000).toISOString().slice(0, 10));
  return out;
};

test('the price list is the nine dials and nothing else', () => {
  assert.deepEqual(Object.keys(ratesFrom({})).sort(), [...RATE_KEYS].sort());
  // Migration 006's retired columns must not ride along into a bill.
  const rates = ratesFrom({ min_monthly: 5000, price_per_feature_member: 1000, ...DEFAULT_RATES });
  assert.equal('min_monthly' in rates, false);
  assert.equal('price_per_feature_member' in rates, false);
});

test('a missing or nonsense dial falls back instead of poisoning a total', () => {
  assert.equal(ratesFrom({ price_base_business: null }).price_base_business, 3000);
  assert.equal(ratesFrom({ price_base_business: '3500' }).price_base_business, 3500);
  assert.equal(ratesFrom({ price_base_business: -5 }).price_base_business, 3000);
  assert.equal(ratesFrom({ turnover_rate_pct: 0 }).turnover_rate_pct, 0);
});

test('the base covers three staff, extra staff cost 700 each, add-ons are flat', () => {
  const plain = monthlyPrice(DEFAULT_RATES, ['analytics', 'pos', 'inventory'], 1);
  assert.equal(plain.monthly_naira, 3000);
  assert.equal(monthlyPrice(DEFAULT_RATES, [], 3).monthly_naira, 3000);
  assert.equal(monthlyPrice(DEFAULT_RATES, [], 5).monthly_naira, 4400);
  assert.equal(monthlyPrice(DEFAULT_RATES, ['management'], 5).monthly_naira, 6900);
  assert.equal(monthlyPrice(DEFAULT_RATES, ['management', 'forum', 'port'], 5).monthly_naira, 9400);
});

test('a headcount of zero is still a business of one', () => {
  assert.equal(monthlyPrice(DEFAULT_RATES, [], 0).monthly_naira, 3000);
});

test('a full window at one shape bills exactly one month', () => {
  const priced = priceWindow(DEFAULT_RATES, days(30), [], { features: ['management'], members: 5 });
  assert.equal(priced.subscription_naira, 6900);
  assert.equal(priced.days_recorded, 0);
});

test('a part window is priced by the day', () => {
  const priced = priceWindow(DEFAULT_RATES, days(15), [], { features: [], members: 1 });
  assert.equal(priced.subscription_naira, 1500);
});

test('each day is billed at the team that day, not the team today', () => {
  // Two weeks of three staff, two weeks of twelve. Deleting the team on the 27th
  // cannot undo the fortnight it was there.
  const rows = days(30).map((day, i) => ({ day, members: i < 15 ? 3 : 12, features: [], turnover_naira: 0 }));
  const priced = priceWindow(DEFAULT_RATES, days(30), rows, { features: [], members: 1 });
  assert.equal(priced.days_recorded, 30);
  // 3000 + 9 extra x 700 = 9300 for the last 15 days, 3000 for the first 15.
  assert.equal(priced.subscription_naira, Math.round((3000 * 15 + 9300 * 15) / 30));
  assert.equal(priced.subscription_naira, 6150);
});

test('a switch turned off mid-window bills the days it was on', () => {
  const rows = days(30).map((day, i) => ({
    day, members: 1, turnover_naira: 0, features: i < 10 ? ['management'] : []
  }));
  const priced = priceWindow(DEFAULT_RATES, days(30), rows, { features: [], members: 1 });
  assert.equal(priced.subscription_naira, Math.round((3000 + 2500) * 10 / 30 + 3000 * 20 / 30));
  assert.equal(priced.addon_lines.length, 1);
  assert.equal(priced.addon_lines[0].word, 'management');
});

test('the turnover charge is one percent and the cap is the worst case', () => {
  assert.equal(turnoverFee(DEFAULT_RATES, 250000), 2500);
  assert.equal(turnoverFee(DEFAULT_RATES, 2500000), 25000);
  assert.equal(turnoverFee(DEFAULT_RATES, 500000000), 25000);
  assert.equal(turnoverFee({ ...DEFAULT_RATES, turnover_rate_pct: 0 }, 5000000), 0);
});

test('the statement adds up to the figure on it', () => {
  const rows = days(30).map((day, i) => ({
    day, members: i < 20 ? 2 : 9, features: ['management', 'port'], turnover_naira: 40000
  }));
  const priced = priceWindow(DEFAULT_RATES, days(30), rows, { features: [], members: 1 });
  const lines = billLines(priced, DEFAULT_RATES, 1200);
  assert.equal(lines.reduce((n, line) => n + line.naira, 0), priced.subscription_naira + 1200);
  assert.ok(priced.turnover_uncapped > 0);
});

test('console rates move a future bill, never the frozen one', () => {
  const opened = ratesFrom({ ...DEFAULT_RATES });
  const raised = ratesFrom({ ...DEFAULT_RATES, price_base_business: 9000, price_per_extra_member: 5000 });
  const before = priceWindow(opened, days(30), [], { features: [], members: 4 }).subscription_naira;
  const after = priceWindow(raised, days(30), [], { features: [], members: 4 }).subscription_naira;
  assert.equal(before, 3700);
  assert.equal(after, 14000);
  // Reading the same window again with the frozen rates gives the same answer.
  assert.equal(priceWindow(opened, days(30), [], { features: [], members: 4 }).subscription_naira, before);
});

test('a trial window with no days bills nothing', () => {
  const priced = priceWindow(DEFAULT_RATES, [], [], { features: ['management'], members: 8 });
  assert.equal(priced.subscription_naira, 0);
  assert.equal(billLines(priced, DEFAULT_RATES, 0).reduce((n, l) => n + l.naira, 0), 0);
});

/* ---- the calendar ---- */

test('a bill day is the Nigerian day, not the UTC one', () => {
  assert.equal(billDayKey('2026-12-27T22:40:00Z'), '2026-12-27');
  assert.equal(billDayKey('2026-12-27T23:30:00Z'), '2026-12-28');
  assert.equal(billDayKey('2026-12-31T23:59:00Z'), '2027-01-01');
});

test('a fresh window opens on the day the business was made and runs to the 28th', () => {
  const period = billWindow({ created: '2026-12-01T09:00:00Z', today: '2026-12-28T10:00:00Z' });
  assert.equal(period.window_start.toISOString().slice(0, 10), '2026-12-01');
  assert.equal(period.due_date.toISOString().slice(0, 10), '2026-12-28');
  assert.equal(period.grace_end.toISOString().slice(0, 10), '2026-12-31');
  assert.equal(period.days.length, 28);
  assert.equal(period.days[0], '2026-12-01');
  assert.equal(period.days[27], '2026-12-28');
  assert.equal(period.state, 'due');
});

test('a settled bill moves the window forward and nothing is billed twice', () => {
  const period = billWindow({
    created: '2026-11-01T09:00:00Z',
    paidThrough: '2026-12-28T00:00:00Z',
    today: '2026-12-30T00:00:00Z'
  });
  assert.equal(period.window_start.toISOString().slice(0, 10), '2026-12-29');
  assert.equal(period.due_date.toISOString().slice(0, 10), '2027-01-28');
  // Still inside its first day of running, so nothing has accrued and nothing is owed.
  assert.equal(period.days.length, 2);
});

test('a waived window closes like a paid one and reopens nothing', () => {
  // The same window read twice: once before the write-off and once after.
  const before = billWindow({
    created: '2026-11-01T09:00:00Z',
    today: '2026-12-30T00:00:00Z'
  });
  assert.equal(before.state, 'overdue');
  assert.equal(before.due_date.toISOString().slice(0, 10), '2026-11-28');

  const after = billWindow({
    created: '2026-11-01T09:00:00Z',
    waivedThrough: before.grace_end.toISOString(),
    today: '2026-12-30T00:00:00Z'
  });
  // The day after the written-off window's grace end, and nothing from the old window.
  assert.equal(after.window_start.toISOString().slice(0, 10), '2026-12-02');
  assert.equal(after.due_date.toISOString().slice(0, 10), '2026-12-28');
  assert.equal(after.state, 'due');
  assert.ok(!after.days.includes(before.window_start.toISOString().slice(0, 10)));
});

test('a trial holds the window open until the day after it ends', () => {
  const inside = billWindow({ created: '2026-12-26T00:00:00Z', trialThrough: '2026-12-29T00:00:00Z', today: '2026-12-27T00:00:00Z' });
  assert.equal(inside.state, 'trial');
  assert.equal(inside.days.length, 0);
  const after = billWindow({ created: '2026-12-26T00:00:00Z', trialThrough: '2026-12-29T00:00:00Z', today: '2026-12-30T00:00:00Z' });
  assert.equal(after.window_start.toISOString().slice(0, 10), '2026-12-30');
  assert.equal(after.days.length, 1);
});

test('past the grace days the figure stops growing and the window reads overdue', () => {
  const period = billWindow({ created: '2026-11-01T00:00:00Z', today: '2026-12-27T00:00:00Z' });
  assert.equal(period.state, 'overdue');
  assert.equal(period.due_date.toISOString().slice(0, 10), '2026-11-28');
  assert.equal(period.grace_end.toISOString().slice(0, 10), '2026-12-01');
  // Accrual stopped at the grace end a month ago: a window that ran into 57 days bills 31.
  // Ignoring a bill brings the till hold, not a second month of charge.
  assert.equal(period.coverage_end.toISOString().slice(0, 10), '2026-12-01');
  assert.equal(period.days.length, 31);
});

test('a window that opens because a bill closed reads cleared, not on trial', () => {
  const paid = billWindow({ created: '2026-11-01T00:00:00Z', paidThrough: '2027-01-15T00:00:00Z', today: '2026-12-28T00:00:00Z' });
  assert.equal(paid.days.length, 0);
  assert.equal(paid.state, 'ahead');
  const waived = billWindow({ created: '2026-11-01T00:00:00Z', waivedThrough: '2027-01-15T00:00:00Z', today: '2026-12-28T00:00:00Z' });
  assert.equal(waived.state, 'ahead');
  assert.equal(waived.window_start.toISOString().slice(0, 10), '2027-01-16');
  // A trial reaching the same date is a different fact about the business, so it keeps its own word.
  const trial = billWindow({ created: '2026-11-01T00:00:00Z', trialThrough: '2027-01-15T00:00:00Z', today: '2026-12-28T00:00:00Z' });
  assert.equal(trial.state, 'trial');
});
