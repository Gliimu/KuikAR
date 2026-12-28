#!/usr/bin/env node
/* node tools/bill.mjs status                 — every business, its window, and what it owes
   node tools/bill.mjs waive [--for <slug>] [--reason launch_gift] [--yes]
                                            — close the running window as a written-off statement

   Why a script rather than the console: a waiver is a billing act that has to survive being
   questioned later, and it must be computed by the same code the product uses. This file imports
   `system/backend/billing.mjs` — the one place a bill becomes numbers — so the figure written
   here and the figure a business reads on the Usage page cannot drift apart.

   What it writes is a row in `public.kuikar_invoices`, state 'waived', with the rates the window
   opened with, the lines that made the total, and `waived_for` from a short enum. It never writes
   a `subscriptions` row: that ledger means money arrived, and here none did. And it never touches
   a window that has already been settled or waived — those are closed statements, and the
   `kuikar_invoice_guard` trigger from migration 060 would (correctly) refuse it.

   Transport is PostgREST with the service-role key from the gitignored system/backend/.env. Both
   new tables are RLS-on with no policies, so this key is the only ordinary way in from outside.
   Nothing here prints a secret. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BILL_DUE_DAY, BILL_GRACE_DAYS, DEFAULT_RATES,
  billWindow, ratesFrom, priceWindow, billLines, billDayKey
} from '../system/backend/billing.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const REASONS = ['launch_gift', 'goodwill', 'correction'];

async function env() {
  const raw = await readFile(resolve(ROOT, 'system/backend/.env'), 'utf8');
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const creds = await env();
const base = creds.SUPABASE_URL;
const key = creds.SUPABASE_SERVICE_ROLE_KEY;
if (!base || !key) {
  console.error('Need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in system/backend/.env.');
  process.exit(1);
}

// `columns` is deliberately a list, so a query can never become a select *.
async function rest(path, { params = {}, ...init } = {}) {
  const url = new URL(`${base}/rest/v1/${path}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      ...(init.headers || {})
    }
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${path}: ${text.slice(0, 240)}`);
  return text ? JSON.parse(text) : null;
}

const naira = (value) => `₦${Number(value || 0).toLocaleString('en-NG')}`;
const day = (value) => value ? String(value).slice(0, 10) : '—';

/* The same read getBill() performs, in the same order, so a figure this tool prints is the figure
   the product would print. A database that has not run 060 answers 42P01 for the day ledger, and
   that is not an error here: the days simply fall back to the current shape, as they do in the app. */
async function businesses() {
  const [settings] = await rest('platform_settings', {
    params: { select: Object.keys(DEFAULT_RATES).concat('trial_days').join(','), id: 'eq.1' }
  });
  const orgs = await rest('organizations', {
    params: {
      select: 'id,name,slug,code,created_at,enabled_features,till_locked_at,status',
      order: 'created_at.asc'
    }
  });

  for (const org of orgs) {
    const [{ count }, ledger, waived, days] = await Promise.all([
      restHead(org.id),
      rest('subscriptions', {
        params: {
          select: 'plan,status,trial_end_date,subscription_end_date,paystack_reference,created_at',
          organization_id: `eq.${org.id}`,
          order: 'created_at.desc',
          limit: 30
        }
      }),
      rest('kuikar_invoices', {
        params: {
          select: 'code,state,window_start,due_date,grace_end,rates,lines,total_naira,waived_for',
          organization_id: `eq.${org.id}`,
          state: 'eq.waived',
          order: 'window_start.desc',
          limit: 1
        }
      }).catch(() => null),
      rest('kuikar_bill_days', {
        params: { organization_id: `eq.${org.id}`, select: 'day,members,features,turnover_naira' }
      }).catch(() => null)
    ]);

    const paid = latest(ledger, 'subscription_end_date', (r) => !!r.paystack_reference);
    const trial = latest(ledger, 'trial_end_date', () => true);
    const period = billWindow({
      created: org.created_at,
      trialThrough: trial,
      paidThrough: paid,
      waivedThrough: waived?.[0]?.grace_end || null,
      today: new Date(),
      dueDay: BILL_DUE_DAY,
      graceDays: BILL_GRACE_DAYS
    });

    const features = Array.isArray(org.enabled_features) && org.enabled_features.length
      ? org.enabled_features
      : [];
    const members = Math.max(count ?? 1, 1);
    const rates = ratesFrom(waived?.[0]?.rates || settings);
    const priced = priceWindow(rates, period.days, days || [], { features, members });

    org.period = period;
    org.rates = rates;
    org.priced = priced;
    org.members = members;
    org.features = features;
    org.recorded = (days || []).length;
    org.invoice = await invoiceRow(org, period);
  }
  return { orgs, settings };
}

// PostgREST puts an exact count in a header, not the body, for a head request.
async function restHead(organizationId) {
  const url = new URL(`${base}/rest/v1/profiles?organization_id=eq.${organizationId}&select=id`);
  const res = await fetch(url, {
    method: 'HEAD',
    headers: { apikey: key, authorization: `Bearer ${key}`, prefer: 'count=exact' }
  });
  const range = res.headers.get('content-range') || '';
  const total = Number(range.split('/')[1]);
  return { count: Number.isFinite(total) ? total : null };
}

function latest(rows, column, include) {
  const values = (rows || [])
    .filter(include)
    .map((row) => row[column])
    .filter(Boolean)
    .map((value) => new Date(value).getTime())
    .filter((time) => time > 0);
  return values.length ? new Date(Math.max(...values)).toISOString() : null;
}

async function invoiceRow(org, period) {
  try {
    const rows = await rest('kuikar_invoices', {
      params: { organization_id: `eq.${org.id}`, window_start: `eq.${period.window_key}`, select: '*' }
    });
    return rows?.[0] || null;
  } catch (e) {
    // 42P01 — migration 060 has not run. Nothing is open yet, which is the same answer.
    if (/42P01|relation .* does not exist/i.test(e.message)) return null;
    throw e;
  }
}

const codeFor = (org, windowKey) =>
  `INV-${windowKey.replace(/-/g, '').slice(0, 6)}-${org.code || 'ORG'}-${windowKey.slice(8)}`;

function show(orgs) {
  for (const org of orgs) {
    const { period, priced, invoice } = org;
    console.log(`\n${org.name}  (${org.slug})`);
    console.log(`  window    ${day(period.window_start.toISOString())} → due ${day(period.due_date.toISOString())}`
      + ` (grace ${day(period.grace_end.toISOString())}) · ${period.state}`);
    console.log(`  shape     ${org.members} staff · ${(org.features || []).join(', ') || 'no features'}`
      + ` · ${priced.days_recorded}/${priced.days_billed} days recorded`);
    console.log(`  bill      ${naira(priced.subscription_naira)} = base ${naira(priced.base_naira)}`
      + ` + staff ${naira(priced.members_naira)} + add-ons ${naira(priced.addons_naira)}`
      + ` + turnover ${naira(priced.turnover_fee)} on ${naira(priced.turnover_naira)} rung`);
    console.log(`  statement ${invoice ? `${invoice.code} [${invoice.state}]` : 'not opened yet'}`);
    console.log(`  till      ${org.till_locked_at ? `stops after ${day(org.till_locked_at)}` : 'open'}`
      + ` · status ${org.status}`);
  }
}

async function waive(orgs, { forSlug, reason, apply }) {
  const picked = forSlug ? orgs.filter((o) => o.slug === forSlug) : orgs;
  if (forSlug && !picked.length) {
    console.error(`No business with the slug "${forSlug}".`);
    process.exit(1);
  }

  const todo = [];
  for (const org of picked) {
    const { period, priced, invoice } = org;
    if (invoice && invoice.state !== 'open') {
      console.log(`  skip   ${org.slug}: ${invoice.code} is already ${invoice.state}.`);
      continue;
    }
    if (!period.days.length) {
      console.log(`  skip   ${org.slug}: still on trial, so there is no window to write off.`);
      continue;
    }
    todo.push({ org, period, priced, invoice });
  }

  if (!todo.length) {
    console.log('\nNothing to waive.');
    return;
  }

  const total = todo.reduce((sum, t) => sum + t.priced.subscription_naira, 0);
  console.log(`\nWriting off ${todo.length} statement${todo.length === 1 ? '' : 's'} for `
    + `${naira(total)} — reason "${reason}".`);
  for (const t of todo) {
    console.log(`  ${t.org.slug}: ${codeFor(t.org, t.period.window_key)} · `
      + `${day(t.period.window_start.toISOString())} → ${day(t.period.due_date.toISOString())} · `
      + `${naira(t.priced.subscription_naira)}`);
  }
  if (!apply) {
    console.log('\nNo row was written. Re-run with --yes to record these waivers.');
    return;
  }

  const stamp = new Date().toISOString();
  for (const { org, period, priced, invoice } of todo) {
    /* The statement is written with the same numbers the reading produced, and the same columns
       saveInvoice() would have written, so the artefact is complete whichever door closed it. */
    const body = {
      organization_id: org.id,
      org_name: String(org.name || org.slug).slice(0, 120),
      window_start: period.window_key,
      due_date: billDayKey(period.due_date),
      grace_end: billDayKey(period.grace_end),
      rates: org.rates,
      lines: billLines(priced, org.rates, 0),
      days_billed: priced.days_billed,
      base_naira: priced.base_naira,
      members_naira: priced.members_naira,
      addons_naira: priced.addons_naira,
      turnover_naira: priced.turnover_naira,
      turnover_fee: priced.turnover_fee,
      ads_naira: 0,
      total_naira: priced.subscription_naira,
      state: 'waived',
      waived_for: reason,
      finalised_at: stamp
    };
    if (invoice?.id) {
      // An open row: its numbers may still move, and the guard lets an open window become waived.
      await rest(`kuikar_invoices?id=eq.${invoice.id}`, {
        method: 'PATCH',
        headers: { prefer: 'return=representation' },
        body: JSON.stringify({ ...body, code: invoice.code })
      });
      console.log(`  ✓ ${invoice.code} waived (${naira(priced.subscription_naira)})`);
    } else {
      const opened = await rest('kuikar_invoices', {
        method: 'POST',
        headers: { prefer: 'return=representation' },
        body: JSON.stringify([{ ...body, code: codeFor(org, period.window_key), opened_at: stamp, reference: '' }])
      });
      console.log(`  ✓ ${opened?.[0]?.code || codeFor(org, period.window_key)} recorded as waived `
        + `(${naira(priced.subscription_naira)})`);
    }
  }

  // Read it back, because a write nobody verified is a claim rather than a fact.
  console.log('\nRead back:');
  const rows = await rest('kuikar_invoices', {
    params: {
      select: 'code,org_name,window_start,total_naira,state,waived_for,finalised_at',
      state: 'eq.waived',
      order: 'window_start.asc'
    }
  });
  for (const row of rows) {
    console.log(`  ${row.code}  ${row.window_start}  ${naira(row.total_naira)}  ${row.waived_for}`);
  }
}

const command = process.argv[2];
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true) : null;
};

if (!command || !['status', 'waive'].includes(command)) {
  console.error('Usage: node tools/bill.mjs status | waive [--for <slug>] [--reason launch_gift] [--yes]');
  process.exit(1);
}

const reason = String(arg('reason') || 'launch_gift');
if (!REASONS.includes(reason)) {
  console.error(`--reason must be one of ${REASONS.join(', ')}. A waiver needs a stated reason, not prose.`);
  process.exit(1);
}

const { orgs, settings } = await businesses();
if (command === 'status') {
  const list = ratesFrom(settings);
  console.log(`Rate list: ${Object.entries(list).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  show(orgs);
  console.log('');
} else {
  show(orgs);
  await waive(orgs, { forSlug: arg('for') || null, reason, apply: arg('yes') === true });
}
