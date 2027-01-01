// server.js
import crypto from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { kycConfigured, verifyNigeriaId } from './kyc.js';
import { mailConfigured, sendMail } from './mail.js';
import { listSettledBillPayments, listSettled, paystackReadable } from './settlements.js';
import {
  BILL_DUE_DAY, BILL_GRACE_DAYS, DEFAULT_RATES,
  utcDay, billDayKey, billWindow,
  ratesFrom, priceWindow, billLines
} from './billing.mjs';

dotenv.config();

const app = express();
// The products live on different hosts but share one sign-in. Only the app
// origins may read a response that carries the shared cookie, so the old
// blanket CORS is replaced by an allowlist that keeps credentials working.
const APP_ORIGIN = /^https:\/\/([a-z0-9-]+\.)?kuikar\.com$/i;
const LOCAL_ORIGIN = /^http:\/\/(localhost|admin\.localhost|127\.0\.0\.1)(:\d+)?$/i;
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || APP_ORIGIN.test(origin) || LOCAL_ORIGIN.test(origin)),
  credentials: true
}));
// Paystack signs the raw request bytes, so keep them for the webhook check.
app.use(express.json({
  verify: (req, res, buf) => {
    if (buf && buf.length) req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true })); // For Paystack webhook

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

function getBearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

async function getCaller(req) {
  try {
    return await readCaller(req);
  } catch (error) {
    // Transient: say what failed, treat the caller as not signed in, and let the
    // client try again rather than taking every other till down with us.
    console.error('Could not read caller for a request:', error && error.message);
    return null;
  }
}

async function readCaller(req) {
  if (req.caller) return req.caller;
  const token = getBearerToken(req);
  if (!token) return null;

  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('id, role, organization_id')
    .eq('id', user.id)
    .single();

  if (!profile || !profile.organization_id) return null;
  return { user, profile };
}

// Upstream errors name tables, columns and internal addresses. A shopkeeper
// cannot act on that text and it describes the database to anyone who asks, so
// the answer is one honest sentence and the detail goes to the log.
function serverError(req, res, error) {
  console.error(`${req.method} ${req.path} failed:`, error && error.message);
  return res.status(500).json({ error: 'Something went wrong on our side. Try again in a moment.' });
}

function isManager(profile) {
  return profile?.role === 'manager' || profile?.role === 'admin';
}

// Adding, changing or removing members is the manager's alone. An admin runs the
// floor and the stock, but does not own the roster.
function isOwner(profile) {
  return profile?.role === 'manager';
}

// The sections a platform admin can be given. "all" sees everything; the rest map
// one-to-one onto the console's tabs. Migration 028 adds the column, so a console
// on a database that has not been migrated yet is treated as fully allowed.
const ADMIN_SCOPES = ['all', 'companies', 'team', 'messages', 'queries', 'pricing', 'market', 'jobs', 'identity', 'pages', 'admins'];

async function getPlatformAdmin(userId) {
  const { data, error } = await supabaseAdmin
    .from('platform_admins')
    .select('user_id, permissions, added_by, created_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (!error) {
    return data ? { ...data, permissions: Array.isArray(data.permissions) ? data.permissions : ['all'] } : null;
  }
  const { data: legacy, error: legacyError } = await supabaseAdmin
    .from('platform_admins')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (legacyError) return null;
  return legacy ? { user_id: userId, permissions: ['all'], added_by: null, created_at: null } : null;
}

async function isPlatformAdmin(userId) {
  return !!(await getPlatformAdmin(userId));
}

function adminCan(admin, scope) {
  return !!admin && (admin.permissions.includes('all') || admin.permissions.includes(scope));
}

function adminScopeForPath(path) {
  if (path.startsWith('/admins')) return 'admins';
  if (path.startsWith('/market')) return 'market';
  if (path.startsWith('/jobs')) return 'jobs';
  if (path.startsWith('/ads')) return 'ads';
  if (path.startsWith('/blog')) return 'blog';
  // 074's landmark layer is public data that KuikAR signs its name to, so it is not the same trust as moderating
  // a board: a limited admin who can pull a shop cannot put a place on the map until they are given 'places'.
  if (path.startsWith('/nav')) return 'places';
  // The hand-decision button lives on the shop/company row, so whoever moderates
  // that board may use it without being given the whole Identity tab.
  if (path.startsWith('/identity/subjects')) return ['identity', 'market', 'jobs'];
  if (path.startsWith('/identity')) return 'identity';
  if (path.startsWith('/queries')) return 'queries';
  if (path.startsWith('/support')) return 'messages';
  if (path.startsWith('/pages')) return 'pages';
  if (path.startsWith('/settings')) return 'pricing';
  if (path.includes('/members') || path.startsWith('/members')) return 'team';
  if (path.startsWith('/orgs')) return 'companies';
  return 'all';
}

const signupAttempts = new Map();

function signupRateLimited(ip) {
  const now = Date.now();
  const attempts = (signupAttempts.get(ip) || []).filter(t => now - t < 60 * 60 * 1000);
  attempts.push(now);
  signupAttempts.set(ip, attempts);
  return attempts.length > 5;
}

// Usernames are unique per business: "tunde" in Gliimu Stores maps to
// gliimu-stores.tunde@pos.kuikar.com. The default KuikAR tenant keeps the
// plain form so existing logins are untouched.
//
// This address is a login handle, never a mailbox: the hostname has no MX
// record and nothing is sent to it. Migration 016 moved the accounts that were
// built under @ramsypos.app.
const DEFAULT_ORG_SLUG = 'kuikar';
const STAFF_EMAIL_DOMAIN = '@pos.kuikar.com';

function orgLoginLocalPart(slug, username) {
  return slug === DEFAULT_ORG_SLUG ? username : `${slug}.${username}`;
}

// Every business gets a unique 4-digit code; it identifies the business at
// login and is shown as its ID until a business name is set.
async function generateOrgCode() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = String(1000 + Math.floor(Math.random() * 9000));
    const { data } = await supabaseAdmin
      .from('organizations')
      .select('id')
      .eq('code', candidate)
      .maybeSingle();
    if (!data) return candidate;
  }
  throw new Error('Could not allocate a business code');
}

const resolveAttempts = new Map();

function resolveRateLimited(ip) {
  const now = Date.now();
  const attempts = (resolveAttempts.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  attempts.push(now);
  resolveAttempts.set(ip, attempts);
  return attempts.length > 20;
}

// The success card is on kuikar.com, not on the till, so it has no session to
// present and settles by reference alone. That makes each anonymous call one
// Paystack lookup, so it is counted like the other doors.
const verifyAttempts = new Map();

function verifyRateLimited(ip) {
  const now = Date.now();
  const attempts = (verifyAttempts.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  attempts.push(now);
  verifyAttempts.set(ip, attempts);
  return attempts.length > 30;
}

// Every new member used to start with one shared word, which meant guessing it
// once opened every business on the platform. Starter passwords are now
// generated per account, shown to the manager once, and replaced by the member
// on first sign-in. Look-alike characters are left out so one can be read over
// the phone.
const INVITE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function generateStarterPassword() {
  const group = () => Array.from(
    { length: 5 },
    () => INVITE_ALPHABET[crypto.randomInt(INVITE_ALPHABET.length)]
  ).join('');
  return `${group()}-${group()}-${group()}`;
}

// must_change_password (014) and job_title/department (007) may not be on the
// live database yet, so retry without them rather than making member creation
// depend on a migration landing first.
const PROFILE_COLUMN_TRIALS = [
  [],
  ['must_change_password'],
  ['must_change_password', 'job_title', 'department']
];

async function upsertProfile(row) {
  let lastError = null;
  for (const drop of PROFILE_COLUMN_TRIALS) {
    const attempt = { ...row };
    drop.forEach(column => delete attempt[column]);
    const { error } = await supabaseAdmin.from('profiles').upsert(attempt, { onConflict: 'id' });
    if (!error) {
      // Migration 060: the day a business grew is the day its bill should start counting
      // the new person, not the day somebody next opens the Usage page.
      await recordBillShape(row.organization_id);
      return null;
    }
    lastError = error;
    // PostgREST reports unknown columns as "Could not find the 'x' column of
    // 'profiles' in the schema cache", which the old narrower pattern missed —
    // so an un-migrated database turned member creation into a 500 after the
    // login already existed, leaving a trigger-made profile with no business.
    const missingColumn = error.code === 'PGRST204'
      || error.code === '42703'
      || /does not exist|Could not find|schema cache/i.test(error.message || '');
    if (!missingColumn) return error;
  }
  return lastError;
}

// Supabase has no getUserByEmail, and a failed createUser only says "already
// registered" — so a retry has to find the login it collided with.
async function findAuthUserByEmail(email) {
  const wanted = email.toLowerCase();
  for (let page = 1; page <= 25; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) return null;
    const hit = (data?.users || []).find(user => (user.email || '').toLowerCase() === wanted);
    if (hit) return hit;
    if ((data?.users || []).length < 200) return null;
  }
  return null;
}

// Feature catalog. Workspace features (group 'basic') are included in every business's
// base price; only add-ons are selectable, and each is a flat sum per business rather
// than a price per head. See billing.mjs for what a bill is made of.
const FEATURES = {
  analytics: { label: 'Analytics', group: 'basic' },
  pos: { label: 'Point of Sale', group: 'basic' },
  inventory: { label: 'Inventory', group: 'basic' },
  management: { label: 'Management', group: 'addon' },
  forum: { label: 'Forum', group: 'addon' },
  port: { label: 'Port', group: 'addon' }
};
const DEFAULT_FEATURES = ['analytics', 'pos', 'inventory'];

// Post-paid billing. A business uses the app first and settles the bill on the 28th of
// the month; the 3 grace days after that still count as usage, and selling stops if it is
// still unpaid. A part month is prorated against the platform's own `days_per_window`, and
// every day of a window is priced at the team and switches that day actually had. The
// dates and the money both live in billing.mjs, so the console's waiver tool and the
// Usage page cannot fall out of agreement about which window a business is in.

function sanitizeFeatures(list) {
  const addons = Array.isArray(list)
    ? [...new Set(list)].filter(f => FEATURES[f] && FEATURES[f].group === 'addon')
    : [];
  return [...DEFAULT_FEATURES, ...addons];
}

// Every business starts with the same role/department/category choices;
// managers and admins edit them from the Management page.
const DEFAULT_ROLES = [
  { name: 'Manager', access_level: 'manager' },
  { name: 'Admin', access_level: 'admin' },
  { name: 'POS Attendant', access_level: 'pos_attendant' },
  { name: 'Receptionist', access_level: 'pos_attendant' }
];
const DEFAULT_DEPARTMENTS = ['Gym', 'Bar', 'Restaurant', 'Saloon', 'General'];
// Lowercase to match the categories already stored on existing items rows.
const DEFAULT_CATEGORIES = ['food', 'drinks', 'services'];

async function seedOrgOptions(organizationId) {
  const rows = [
    ...DEFAULT_ROLES.map(r => ({
      organization_id: organizationId,
      kind: 'role',
      name: r.name,
      access_level: r.access_level
    })),
    ...DEFAULT_DEPARTMENTS.map(name => ({
      organization_id: organizationId,
      kind: 'department',
      name,
      access_level: null
    })),
    ...DEFAULT_CATEGORIES.map(name => ({
      organization_id: organizationId,
      kind: 'category',
      name,
      access_level: null
    }))
  ];
  const { error } = await supabaseAdmin.from('org_options').insert(rows);
  if (error) console.error('Could not seed org options:', error.message);
}

async function getPlatformSettings() {
  const { data } = await supabaseAdmin
    .from('platform_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();
  return {
    // Migration 060's price list. Repeating it here keeps a bill readable on a database
    // that has not run 060 yet, and `ratesFrom` still vetoes any dial the row leaves null.
    ...DEFAULT_RATES,
    trial_days: 3,
    // Migration 054 split the shop plan in two: ₦900 buys Regular, ₦1,500 buys Pro.
    market_regular_monthly: 900,
    market_pro_monthly: 1500,
    // Migration 056 put a third paid tier above them: ₦3,000 buys Promax.
    market_promax_monthly: 3000,
    // Migration 051 owns these on the row; repeating them here only keeps a price list
    // readable on a database that has not been migrated yet.
    ads_popup_per_mille: 600,
    ads_sponsor_per_mille: 1500,
    ads_min_budget: 1500,
    ads_week_minimum: 3000,
    ads_partner_share: 70,
    ads_founding_left: 20,
    ads_founding_rate_pct: 50,
    ...(data || {})
  };
}

// The days this window was already recorded. Absent days are not treated as zero: they
// are priced at the shape the business has now, which is all anyone can honestly say
// about a day that predates migration 060.
async function readBillDays(organizationId, days) {
  if (!days.length) return [];
  const { data, error } = await supabaseAdmin
    .from('kuikar_bill_days')
    .select('day, members, features, turnover_naira')
    .eq('organization_id', organizationId)
    .gte('day', days[0])
    .lte('day', days[days.length - 1]);
  if (error) {
    console.error('Could not read the daily bill ledger:', error.message);
    return [];
  }
  return data || [];
}

/* Record today's shape. The headcount and the switches only ever move upwards for a day
   that is already written — the biggest team and the widest set of add-ons the business
   showed today are what today is billed for — so deleting staff at 6pm does not make the
   morning cheaper, and switching an add-on off on the 20th still bills the 20.
   Anything not supplied is left out of the write rather than written as zero: a day whose
   headcount was never observed stays unrecorded and is priced at the current team, which
   is the honest answer, whereas a spurious `1` would be a claim. Turnover is never written
   here either; migration 061's trigger owns that figure from the till itself. */
async function countBillDay(organizationId, shape = {}) {
  const day = billDayKey(new Date());
  try {
    const { data: seen } = await supabaseAdmin
      .from('kuikar_bill_days')
      .select('members, features')
      .eq('organization_id', organizationId)
      .eq('day', day)
      .maybeSingle();
    const patch = { organization_id: organizationId, day, counted_at: new Date().toISOString() };
    if (shape.members !== undefined && shape.members !== null) {
      patch.members = Math.max(Number(seen?.members) || 0, Number(shape.members) || 1);
    }
    if (Array.isArray(shape.features) && shape.features.length) {
      patch.features = [...new Set([...(seen?.features || []), ...shape.features])];
    }
    const { error } = await supabaseAdmin
      .from('kuikar_bill_days')
      .upsert(patch, { onConflict: 'organization_id,day' });
    if (error) console.error('Could not record the bill day:', error.message);
  } catch (e) {
    // A database that has not run 060 still bills, at today's shape.
    console.error('Bill day ledger unavailable:', e.message);
  }
}

// Where a headcount changed, note it on the day it changed rather than leaving the bill to
// guess from whoever happens to be in the database next time the page is opened.
async function recordBillShape(organizationId) {
  if (!organizationId) return;
  const [{ count }, { data: org }] = await Promise.all([
    supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId),
    supabaseAdmin.from('organizations').select('enabled_features').eq('id', organizationId).maybeSingle()
  ]);
  await countBillDay(organizationId, {
    members: Math.max(count ?? 1, 1),
    features: sanitizeFeatures(org?.enabled_features)
  });
}

/* One statement per window, opened the first time the window is read. The rates it opens
   with are copied into the row and used for every later reading of that window, so a dial
   moved in the console on the 27th prices next month and not this one. */
async function openInvoice(org, period, settings) {
  if (!org?.id || !period?.window_start) return null;
  const windowKey = period.window_key;
  const wanted = {
    organization_id: org.id,
    org_name: String(org.name || org.slug || 'Business').slice(0, 120),
    window_start: windowKey,
    due_date: billDayKey(period.due_date),
    grace_end: billDayKey(period.grace_end)
  };
  const { data: existing } = await supabaseAdmin
    .from('kuikar_invoices')
    .select('*')
    .eq('organization_id', org.id)
    .eq('window_start', windowKey)
    .maybeSingle();
  if (existing) return existing;

  const rates = ratesFrom(settings);
  // INV-YYYYMM-<business code>-<day>: quotable, and unique per window because a business
  // never opens two windows that start on the same day.
  const code = `INV-${windowKey.replace(/-/g, '').slice(0, 6)}-${org.code || 'ORG'}-${windowKey.slice(8)}`;
  const { data: opened, error } = await supabaseAdmin
    .from('kuikar_invoices')
    .insert([{ ...wanted, code, rates, state: 'open' }])
    .select('*')
    .maybeSingle();
  if (error) {
    // Two tabs opening the same window at once is ordinary; the first row wins.
    const { data: raced } = await supabaseAdmin
      .from('kuikar_invoices').select('*')
      .eq('organization_id', org.id).eq('window_start', windowKey).maybeSingle();
    if (raced) return raced;
    console.error('Could not open an invoice for this window:', error.message);
    return null;
  }
  return opened;
}

// The figures follow the days; the state only ever moves forwards, and the database
// refuses to let a closed statement's numbers change at all.
async function saveInvoice(invoice, priced, adsNaira, closed) {
  if (!invoice || invoice.state !== 'open') return;
  const total = priced.subscription_naira + adsNaira;
  const { error } = await supabaseAdmin
    .from('kuikar_invoices')
    .update({
      days_billed: priced.days_billed,
      base_naira: priced.base_naira,
      members_naira: priced.members_naira,
      addons_naira: priced.addons_naira,
      turnover_naira: priced.turnover_naira,
      turnover_fee: priced.turnover_fee,
      ads_naira: adsNaira,
      total_naira: total,
      lines: billLines(priced, ratesFrom(invoice.rates), adsNaira),
      ...(closed ? { state: 'final' } : {})
    })
    .eq('id', invoice.id);
  if (error) console.error('Could not write this invoice:', error.message);
}

// The current post-paid bill for a business: the window it covers, what each day of that
// window was shaped like, and the statement those days add up to.
async function getBill(organizationId) {
  const settings = await getPlatformSettings();
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('id, name, slug, code, created_at, status, enabled_features, till_locked_at')
    .eq('id', organizationId)
    .single();
  const features = sanitizeFeatures(org?.enabled_features);
  const basicCount = features.filter(f => FEATURES[f].group === 'basic').length;
  const addonCount = features.length - basicCount;

  const { count } = await supabaseAdmin
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', organizationId);
  const memberCount = Math.max(count ?? 1, 1);

  const { data: ledger } = await supabaseAdmin
    .from('subscriptions')
    .select('plan, status, trial_end_date, subscription_end_date, paystack_reference')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(30);

  const paidThrough = latestDate(ledger, 'subscription_end_date', row => !!row.paystack_reference);
  const trialThrough = latestDate(ledger, 'trial_end_date', () => true);

  /* Every window already disposed of — settled or written off — in one read, doing two jobs.
     The newest one closes the clock: the next window starts the day after its grace end, so no
     day is ever charged twice. The list is the statement history the Usage page prints, which
     is what a dispute is actually settled with. A waiver belongs here rather than in
     `subscriptions`, because that ledger means money arrived and here it did not. */
  const { data: closedInvoices } = await supabaseAdmin
    .from('kuikar_invoices')
    .select('code, window_start, due_date, grace_end, total_naira, days_billed, lines, state, reference, settled_at, finalised_at, waived_for')
    .eq('organization_id', organizationId)
    .in('state', ['settled', 'waived'])
    .order('window_start', { ascending: false })
    .limit(12);
  const closed = closedInvoices || [];
  const statements = closed.map(row => ({
    code: row.code,
    window_start: row.window_start,
    due_date: row.due_date,
    naira: Number(row.total_naira) || 0,
    days: Number(row.days_billed) || 0,
    lines: Array.isArray(row.lines) ? row.lines : [],
    state: row.state,
    reference: row.reference || '',
    closed_on: row.settled_at || row.finalised_at,
    reason: row.waived_for || ''
  }));
  const waivedRow = closed.find(row => row.state === 'waived') || null;
  const waivedThrough = waivedRow?.grace_end || null;

  /* One window, worked out by the same function the console's waiver tool calls. Usage is
     billed from the later of the day after the trial ran out and the day after the last bill
     was settled — so no day is ever charged twice — and it stops at the end of the grace
     days, because past that the till is held and the figure becomes a statement rather than
     a running total. */
  const period = billWindow({
    created: org?.created_at,
    trialThrough,
    paidThrough,
    waivedThrough,
    today: new Date(),
    dueDay: BILL_DUE_DAY,
    graceDays: BILL_GRACE_DAYS
  });
  const {
    window_start: windowStart, due_date: dueDate, grace_end: graceEnd,
    coverage_end: accrualEnd, days, state
  } = period;
  const today = utcDay(new Date());

  /* The window's own price list, then the days inside it. `invoice.rates` is the list the
     window opened with, so a statement already begun keeps being priced by it for the rest
     of its length however the console moves underneath. Days that were never recorded —
     any day before migration 060 — are priced at the shape the business has now. */
  const invoice = await openInvoice(org, period, settings);
  const rates = ratesFrom(invoice?.rates || settings);
  await countBillDay(organizationId, { features, members: memberCount });
  const rows = await readBillDays(organizationId, days);
  const priced = priceWindow(rates, days, rows, { features, members: memberCount });
  const monthlyTotal = priced.monthly_naira;

  // The bill's verdict belongs in the database, not only on the screen: the
  // `sales_insert_org` policy from migration 037 refuses a till write once this
  // instant has passed. Storing an instant rather than a flag is what makes the
  // hold bind with nothing scheduled: it is written while the bill is still
  // current, so it fires on its own, and settling pushes it forward. The due
  // date and the grace days are worked out above and nowhere else, so the
  // database holds a result rather than a second copy of the rules.
  const lockAt = org?.status === 'suspended' ? utcDay(new Date()) : graceEnd;
  const stored = org?.till_locked_at ? new Date(org.till_locked_at).getTime() : null;
  if (org && stored !== lockAt.getTime()) {
    await supabaseAdmin
      .from('organizations')
      .update({ till_locked_at: lockAt.toISOString() })
      .eq('id', organizationId);
  }

  // Advertising spend (051) rides this same bill rather than getting one of its own.
  // ads_usage holds one row per campaign per day, written by the same statement that
  // counted the view, so the naira here is a sum of doors that were actually painted.
  // A window that has not opened yet means the business is still on its trial, and a
  // trial is free software rather than free advertising — so in that case everything
  // spent so far rides the first bill instead of falling before its lower bound.
  let adsNaira = 0;
  let adsViews = 0;
  let adsUnread = false;
  const { data: spend, error: spendError } = await supabaseAdmin
    .from('ads_usage')
    .select('views, naira')
    .eq('organization_id', organizationId)
    .lte('day', utcDay(accrualEnd || today).toISOString().slice(0, 10))
    .gte('day', windowStart > today ? '1970-01-01' : utcDay(windowStart).toISOString().slice(0, 10));
  if (spendError) {
    // No ads tables at all is the ordinary state of a database that has not run 051.
    // Anything else is a read that failed, and a failed read must not silently bill
    // zero — the page is told the figure is unavailable instead.
    if (!['42P01', 'PGRST205', '42883'].includes(spendError.code)) {
      adsUnread = true;
      console.error('Could not read advertising spend for the bill:', spendError.message);
    }
  } else {
    for (const row of spend || []) {
      adsNaira += row.naira || 0;
      adsViews += row.views || 0;
    }
  }

  // The statement is written with the same numbers this reading returned, and closes when
  // the grace days do: past graceEnd nothing more accrues, so the figure becomes the one
  // the business is held to.
  await saveInvoice(invoice, priced, adsNaira, state === 'overdue');

  /* The bill speaks here, in the same breath that sets the till hold, so no business is ever
     locked out without a bell having gone first. Money KuikAR cannot find a manager for stays
     silent — there is nobody to tell, and the Usage page still shows the figure. */
  if ((state === 'due' || state === 'overdue') && claimBillNews(org?.id, state, windowStart)) {
    const readers = await billReaders(organizationId);
    if (readers.length) {
      const dueNow = priced.subscription_naira + adsNaira;
      for (const to of readers) {
        noticeBill(to, organizationId, org?.name || 'Your business', state, dueNow,
          billWindowMonth(windowStart), billWindowDay(windowStart));
        if (state === 'overdue') {
          mailPerson(to, `${org?.name || 'Your business'} is locked until the bill is paid`,
            `${dueNow.toLocaleString('en-NG')} naira for ${billWindowMonth(windowStart)} is outstanding, `
            + `and the grace days have passed.\n\nThe till refuses a sale until it is settled: `
            + `https://pay.kuikar.com\n\nKuikAR`);
        }
      }
    }
  }

  return {
    org,
    features,
    feature_count: features.length,
    basic_count: basicCount,
    addon_count: addonCount,
    member_count: memberCount,
    rates,
    monthly_total: priced.monthly_naira,
    base_naira: priced.base_naira,
    members_naira: priced.members_naira,
    addons_naira: priced.addons_naira,
    addon_lines: priced.addon_lines,
    turnover_naira: priced.turnover_naira,
    turnover_fee: priced.turnover_fee,
    days_recorded: priced.days_recorded,
    ads_naira: adsNaira,
    ads_views: adsViews,
    ads_unread: adsUnread,
    suspended: org?.status === 'suspended',
    bill: {
      window_start: windowStart.toISOString(),
      due_date: dueDate.toISOString(),
      grace_end: graceEnd.toISOString(),
      coverage_end: accrualEnd ? accrualEnd.toISOString() : windowStart.toISOString(),
      days_used: days.length,
      days_per_month: rates.days_per_window,
      grace_days: BILL_GRACE_DAYS,
      subscription_naira: priced.subscription_naira,
      workspace_naira: priced.workspace_naira,
      turnover_naira: priced.turnover_naira,
      turnover_fee: priced.turnover_fee,
      // The statement, as the business reads it. The same lines the invoice row keeps.
      lines: billLines(priced, rates, adsNaira),
      invoice: invoice ? { code: invoice.code, state: invoice.state, opened_at: invoice.opened_at } : null,
      // Windows already closed, paid or written off, newest first — the statements a business
      // can hold us to. `lines` is stored on the row, so what prints here is what was sent.
      statements,
      // The most recent window that was written off rather than paid, so a gift is visible
      // where the bill is read instead of being a row only an operator can see.
      waived: waivedRow ? {
        code: waivedRow.code,
        window_start: waivedRow.window_start,
        naira: Number(waivedRow.total_naira) || 0,
        reason: waivedRow.waived_for || 'goodwill'
      } : null,
      ads_naira: adsNaira,
      ads_views: adsViews,
      ads_unread: adsUnread,
      amount_due: priced.subscription_naira + adsNaira,
      settled_through: paidThrough,
      state
    }
  };
}

function latestDate(rows, column, include) {
  const values = (rows || [])
    .filter(include)
    .map(row => row[column])
    .filter(Boolean)
    .map(value => new Date(value).getTime())
    .filter(time => time > 0);
  return values.length ? new Date(Math.max(...values)).toISOString() : null;
}

// Paystack prints this address on the checkout page, so it carries the business
// identity rather than the internal login address.
function checkoutEmail(userEmail, org) {
  let local = String(userEmail || '').split('@')[0].toLowerCase();
  const label = String(org?.slug || org?.name || `org${org?.id || 1}`)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'business';
  // Login addresses are namespaced (slug.username@pos.kuikar.com); drop the prefix.
  for (const prefix of [label && `${label}.`, org?.code && `${org.code}.`]) {
    if (prefix && local.startsWith(prefix)) local = local.slice(prefix.length);
  }
  local = local.replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'manager';
  // The suffix has to be a domain that really exists: Paystack answers 400
  // `"email" must be a valid email` for an invented TLD, so an address ending in a bare
  // `.kuikar` was refused on every attempt. The checkout reads "tosin@ramsy-stores.pay.kuikar.com".
  return `${local}@${label}.pay.kuikar.com`;
}

// Paystack Configuration
const PAYSTACK_SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;
const PAYSTACK_BASE_URL = 'https://api.paystack.co';
// Where Paystack hands the payer back. The card lives on the apex, not on the
// till's origin, because it is the address a payer keeps; an env var overrides it.
const SUCCESS_URL = process.env.SUCCESS_URL || 'https://kuikar.com/successful';
// Where a market plan checkout hands the shop back, and where the photos of a
// plan live in prose. The plan page verifies the reference on return.
const MARKET_URL = process.env.MARKET_URL || 'https://shop.kuikar.com';
// Support is written once, at kuikar.com, and an email quotes that address rather than a product's
// own — a person told to go to a product page for help finds a page that no longer exists.
const SUPPORT_URL = 'https://kuikar.com/support';

// The caps are a product rule, not a price: they live here and in the 054 triggers, which are the copy
// that actually binds. They are served through /api/pricing and the plan facts so the form, the plan page
// and the pay host all explain the same number.
const MARKET_PLANS = {
  free: { name: 'Free', photos: 3, videos: 0, monthly: 0 },
  regular: { name: 'Regular', photos: 10, videos: 1, monthly: 900 },
  pro: { name: 'Pro', photos: 10, videos: 2, monthly: 1500 },
  /* Promax buys the same room on a listing as Pro and three things around it: a shop page with no KuikAR bar,
     the right to be added to a phone's Home Screen under the shop's own name, and a place in the rotation that
     markets shops on the surfaces advertising sells. Migration 056 is the copy that binds. */
  promax: { name: 'Promax', photos: 10, videos: 2, monthly: 3000, clean: true, install: true, marketed: true }
};
const MARKET_PRICE_COLUMN = { regular: 'market_regular_monthly', pro: 'market_pro_monthly', promax: 'market_promax_monthly' };
const PLAN_RANK = { free: 0, regular: 1, pro: 2, promax: 3 };
// A Free shop posts for its first week. Migration 055 refuses the write; this number only lets the shop
// read the same window on its own plan page. Keep the two in step.
const FREE_POST_DAYS = 7;

// What a shop is on right now: the word it bought while its prepaid time lasts, Free after that. A plan
// the table does not know reads as Free rather than as an unknown allowance.
function effectivePlan(vendor) {
  const bought = MARKET_PLANS[vendor?.plan] ? vendor.plan : 'free';
  if (bought === 'free') return 'free';
  const until = vendor?.plan_expires_at ? new Date(vendor.plan_expires_at) : null;
  return until && until > new Date() ? bought : 'free';
}

function planPrice(word, settings) {
  const column = MARKET_PRICE_COLUMN[word];
  if (!column) return 0;
  return Number(settings?.[column]) || MARKET_PLANS[word].monthly;
}

// Listing video for the paid plans. The bytes live in Cloudflare R2: the browser
// asks here for one short-lived PUT and uploads straight to the bucket. Until
// every R2_* value is present the feature reads as "not switched on" everywhere
// (plan facts, pricing, form), so the dark launch is honest rather than a
// button that always fails.
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET = process.env.R2_BUCKET;
const R2_PUBLIC_BASE = (process.env.R2_PUBLIC_BASE || '').replace(/\/+$/, '');
const R2_CONFIGURED = !!(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_BUCKET);

// A bucket address only plays if it is a public one. The S3 host that answers
// on <account>.r2.cloudflarestorage.com wants a signature on every read, so a
// listing pointing there shows a black stage; those play through the API's own
// streaming door instead (GET /api/market/video/…), which signs each read.
const R2_PUBLIC_OK = !!R2_PUBLIC_BASE && !/\.r2\.cloudflarestorage\.com(\/|$)/i.test(R2_PUBLIC_BASE);
const PUBLIC_API_BASE = (process.env.PUBLIC_API_BASE || 'https://kuikar.com/api').replace(/\/+$/, '');

// Product limits, not cost. 50 MB holds a minute of phone video comfortably;
// the free R2 tier (10 GB) is roughly two hundred of them.
const MARKET_VIDEO_MAX_MB = 50;
const MARKET_VIDEO_MAX_SECONDS = 60;
const MARKET_VIDEO_TYPES = {
  'video/mp4': 'mp4',
  'video/x-m4v': 'm4v',
  'video/webm': 'webm',
  'video/quicktime': 'mov'
};

function videoFacts() {
  return {
    enabled: R2_CONFIGURED,
    max_mb: MARKET_VIDEO_MAX_MB,
    max_seconds: MARKET_VIDEO_MAX_SECONDS
  };
}

app.get('/', (req, res) => {
  res.send('KuikAR Backend is running!');
});

// =========================================
// USER MANAGEMENT ROUTES
// =========================================

// Create user with Username
app.post('/api/create-user', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!isOwner(caller.profile)) {
    return res.status(403).json({ error: 'Only the business manager can add users' });
  }

  const { username, full_name, role, category, job_title, department } = req.body;

  if (!username || !full_name || !role) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!['pos_attendant', 'admin', 'manager'].includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  const jobTitle = typeof job_title === 'string' ? job_title.trim().slice(0, 60) || null : null;
  const dept = typeof department === 'string' ? department.trim().slice(0, 60) || null : null;

  const organizationId = caller.profile.organization_id;
  const localName = username.toLowerCase().replace(/\s+/g, '');
  if (!/^[a-z0-9._-]{2,32}$/.test(localName)) {
    return res.status(400).json({ error: 'Username can only use letters, numbers, dots, dashes and underscores' });
  }

  try {
    const { data: org } = await supabaseAdmin
      .from('organizations')
      .select('slug, code')
      .eq('id', organizationId)
      .single();
    if (!org) {
      return res.status(400).json({ error: 'Your account is not linked to a business' });
    }

    const fakeEmail = `${orgLoginLocalPart(org.slug, localName)}${STAFF_EMAIL_DOMAIN}`;
    const metadata = {
      full_name: full_name,
      role: role,
      category: category || 'all',
      job_title: jobTitle,
      department: dept,
      organization_id: organizationId
    };

    const starterPassword = generateStarterPassword();
    let user = null;
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: fakeEmail,
      password: starterPassword,
      email_confirm: true,
      user_metadata: metadata
    });

    if (error) {
      const duplicate = /already (been )?registered|email[_ ]?exists|User already exists/i.test(error.message || '');
      const existing = duplicate ? await findAuthUserByEmail(fakeEmail) : null;
      if (!existing) throw error;

      // The login exists. Whose is it? A profile already in this business means
      // the username belongs to the manager's own sign-in, or to a member who
      // is already on the team — either way, adding it again must not reset
      // somebody else's password.
      const { data: occupant } = await supabaseAdmin
        .from('profiles')
        .select('id, organization_id')
        .eq('id', existing.id)
        .maybeSingle();
      if (occupant && occupant.organization_id === organizationId) {
        return res.status(409).json({
          error: `"${localName}" is already in use in this business — it may be your own sign-in. Choose a different username, or use the key icon on the team list to give a staff member a new password.`
        });
      }
      if (occupant && occupant.organization_id && occupant.organization_id !== organizationId) {
        return res.status(409).json({ error: `"${localName}" is already in use by another business. Choose a different username.` });
      }

      // No profile, or one without a business: an earlier add stopped after
      // the login was made (a downstream step failed and the request 500'd).
      // Finish that attempt with a fresh starter password instead of trapping
      // the manager in a duplicate forever.
      const { error: updateError } = await supabaseAdmin.auth.admin.updateUserById(existing.id, {
        password: starterPassword,
        email_confirm: true,
        user_metadata: metadata
      });
      if (updateError) throw updateError;
      console.log('Recovered a previously half-created login for', localName);
      user = existing;
    } else {
      user = data.user;
    }

    // The auth trigger may create the profile row without an org; make sure
    // the new user belongs to the manager's organization.
    const profileError = await upsertProfile({
      id: user.id,
      full_name: full_name,
      role: role,
      category: category || 'all',
      organization_id: organizationId,
      job_title: jobTitle,
      department: dept,
      must_change_password: true
    });

    if (profileError) throw profileError;

    // One trial subscription per member; a recovered login may already have one.
    const { data: existingSub } = await supabaseAdmin
      .from('subscriptions')
      .select('id')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!existingSub) {
      const settings = await getPlatformSettings();
      const trialStart = new Date();
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + (settings.trial_days || 3));

      const { error: subError } = await supabaseAdmin.from('subscriptions').insert({
        user_id: user.id,
        organization_id: organizationId,
        plan: 'trial',
        status: 'trial',
        trial_start_date: trialStart.toISOString(),
        trial_end_date: trialEnd.toISOString()
      });

      // The member exists and can sign in; a missing trial row must not turn
      // the response into a 500 that makes the manager retry and collide.
      if (subError) console.error('Trial subscription not created:', subError.message);
    }

    const businessNote = org.slug === DEFAULT_ORG_SLUG
      ? ''
      : `, business code: ${org.code}`;
    res.status(200).json({
      starter_password: starterPassword,
      message: `User created! They sign in with username: ${localName}${businessNote} and password: ${starterPassword}. This is shown once — they choose their own the first time they sign in.`
    });
  } catch (error) {
    console.error('Error creating user:', error);
    return serverError(req, res, error);
  }
});

// Manager Reset Password
app.post('/api/reset-password', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!isOwner(caller.profile)) {
    return res.status(403).json({ error: 'Only the business manager can reset passwords' });
  }

  const { user_id } = req.body;
  if (!user_id) return res.status(400).json({ error: 'Missing user_id' });

  try {
    const { data: target } = await supabaseAdmin
      .from('profiles')
      .select('id, organization_id')
      .eq('id', user_id)
      .single();

    if (!target || target.organization_id !== caller.profile.organization_id) {
      return res.status(404).json({ error: 'User not found in your organization' });
    }

    // A reset hands out a fresh one-time password for this member alone, never
    // a word that works on other accounts.
    const starterPassword = generateStarterPassword();
    const { error } = await supabaseAdmin.auth.admin.updateUserById(
      user_id,
      { password: starterPassword }
    );

    if (error) throw error;

    const flagError = await upsertProfile({
      id: user_id,
      organization_id: target.organization_id,
      must_change_password: true
    });
    // A member who takes a new password because the old one spread should not leave a shared sign-in
    // running behind it. For a staff login there is no such sign-in to end, and the stamp finds no row.
    const ended = await endSharedSignIns(user_id);

    if (flagError) console.warn('Could not flag the reset member for a new password:', flagError.message);

    res.status(200).json({
      starter_password: starterPassword,
      shared_signins_ended: Boolean(ended),
      message: `New password: ${starterPassword}. Pass it to them once — they choose their own the next time they sign in.`
        + (ended ? ' Their shared sign-in on every KuikAR product ended with it.' : '')
    });
  } catch (error) {
    console.error('Error resetting password:', error);
    return serverError(req, res, error);
  }
});

// First sign-in after being created or reset: the member swaps the handed-out
// password for their own. The flag is cleared here rather than in the browser,
// so skipping the screen cannot leave an account on a one-time password.
app.post('/api/set-password', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const { password } = req.body || {};
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Use at least 8 characters' });
  }

  try {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(
      caller.user.id,
      { password }
    );
    if (error) throw error;

    // The same rule as a reset: the moment a person replaces their own password, no sign-in minted
    // before it may still carry them between products (067).
    const ended = await endSharedSignIns(caller.user.id);

    const flagError = await upsertProfile({
      id: caller.user.id,
      organization_id: caller.profile.organization_id,
      must_change_password: false
    });
    if (flagError) console.warn('Could not clear the change-password flag:', flagError.message);

    res.status(200).json({
      message: ended
        ? 'Password updated, and every shared sign-in that was open before it has ended. Use the new one the next time you sign in.'
        : 'Password updated. Use it the next time you sign in.'
    });
  } catch (error) {
    console.error('Error setting password:', error);
    return serverError(req, res, error);
  }
});

// =========================================
// SUBSCRIPTION ROUTES
// =========================================

// Get subscription status
app.get('/api/subscription/:userId', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const { userId } = req.params;
  const organizationId = caller.profile.organization_id;

  if (userId !== caller.user.id) {
    if (!isManager(caller.profile)) {
      return res.status(403).json({ error: 'Not allowed' });
    }
    const { data: target } = await supabaseAdmin
      .from('profiles')
      .select('organization_id')
      .eq('id', userId)
      .single();
    if (!target || target.organization_id !== organizationId) {
      return res.status(403).json({ error: 'Not allowed' });
    }
  }

  try {
    // Billing is per business and post-paid: the app keeps running while the
    // bill accrues, and selling stops only once the grace period has passed.
    let bill = await getBill(organizationId);

    // A business that owes may have paid and closed the tab on the way back from
    // Paystack, which is the hole an unregistered webhook leaves. Ask before
    // answering, but only when there is something to settle: a tenant whose bill is
    // current or free never causes a read, and the five-minute throttle covers a
    // till that reloads repeatedly while it is blocked.
    if (bill.suspended || bill.bill.state === 'due' || bill.bill.state === 'overdue') {
      const collected = await collectPaidBills(organizationId);
      if (collected.credited) bill = await getBill(organizationId);
    }

    const { data: row } = await supabaseAdmin
      .from('subscriptions')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let latest = row;
    if (!latest) {
      const settings = await getPlatformSettings();
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + (settings.trial_days || 3));

      const { data: created } = await supabaseAdmin
        .from('subscriptions')
        .insert({
          user_id: caller.user.id,
          organization_id: organizationId,
          plan: 'trial',
          status: 'trial',
          trial_start_date: new Date().toISOString(),
          trial_end_date: trialEnd.toISOString()
        })
        .select()
        .single();
      latest = created;
    }

    res.status(200).json({
      ...(latest || {}),
      organization_id: organizationId,
      plan: 'postpaid',
      status: bill.suspended ? 'suspended' : bill.bill.state,
      is_active: !bill.suspended && bill.bill.state !== 'overdue',
      expiry_date: bill.bill.due_date,
      bill: { ...bill.bill, monthly_total: bill.monthly_total }
    });
  } catch (error) {
    console.error('Error fetching subscription:', error);
    return serverError(req, res, error);
  }
});

// The statement closes when the money does. A business that pays while its window is
// still accruing never passes through `final`, so the closing date is stamped here.
async function settleInvoice(organizationId, windowStart, reference) {
  if (!organizationId || !windowStart) return;
  const window = billDayKey(windowStart);
  const stamp = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from('kuikar_invoices')
    .update({ state: 'settled', reference: String(reference || '').slice(0, 80), settled_at: stamp })
    .eq('organization_id', organizationId)
    .eq('window_start', window)
    .neq('state', 'settled');
  if (error) console.error('Could not mark this invoice settled:', error.message);
  await supabaseAdmin
    .from('kuikar_invoices')
    .update({ finalised_at: stamp })
    .eq('organization_id', organizationId)
    .eq('window_start', window)
    .is('finalised_at', null);
}

// Paystack confirms a settlement twice (callback verify plus webhook). A settled bill
// closes the window it covers, so the next bill starts the day after; the reference check
// keeps the second confirmation from duplicating the record.
async function recordBillPayment({ userId, organizationId, metadata, reference }) {
  const existing = await supabaseAdmin
    .from('subscriptions')
    .select('id')
    .eq('paystack_reference', reference)
    .maybeSingle();
  if (existing?.id) {
    await settleInvoice(organizationId, metadata?.bill_window_start, reference);
    return new Date(metadata?.bill_coverage_end || Date.now());
  }

  const coverageEnd = new Date(metadata?.bill_coverage_end || Date.now());
  const windowStart = metadata?.bill_window_start ? new Date(metadata.bill_window_start) : coverageEnd;

  const { error } = await supabaseAdmin.from('subscriptions').insert({
    user_id: userId,
    organization_id: organizationId,
    plan: 'postpaid',
    status: 'paid',
    subscription_start_date: windowStart.toISOString(),
    subscription_end_date: coverageEnd.toISOString(),
    amount_paid: metadata?.amount || 0,
    paystack_reference: reference
  });
  if (error) throw error;
  await settleInvoice(organizationId, metadata?.bill_window_start, reference);
  // A bill settled from a phone and a closed tab used to leave the business still
  // locked out of its till, because nothing recomputed the hold. Recompute here,
  // in the one function both the callback and the webhook pass through.
  const { org } = await getBill(organizationId);
  /* The payer has the confirmation on the screen they came back to; the bell and, when a
     manager is someone else, their inbox are for the person who kept getting refused at the till. */
  const settled = metadata?.bill_window_start ? new Date(metadata.bill_window_start) : coverageEnd;
  const naira = Number(metadata?.amount) || 0;
  /* Whoever paid sees the confirmation on the screen they came back to; the bell and, when a manager is
     someone else, their inbox, are for the people who kept being refused at the till. */
  const readers = [userId, ...await billReaders(organizationId)].filter(Boolean);
  for (const to of new Set(readers)) {
    noticeBill(to, organizationId, org?.name || 'Your business', 'paid', naira,
      billWindowMonth(settled), billWindowDay(settled));
  }
  if (userId) {
    mailPerson(userId, `Payment received for ${org?.name || 'your business'}`,
      `${naira.toLocaleString('en-NG')} naira for ${billWindowMonth(settled)} is settled and the `
      + `till is open again.\n\nYour businesses: https://account.kuikar.com\n\nKuikAR`);
  }
  return coverageEnd;
}

// Pay for the business bill accrued so far
app.post('/api/paystack/initialize', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'Missing user ID' });
  if (userId !== caller.user.id) {
    return res.status(403).json({ error: 'You can only pay your own business bill' });
  }

  const organizationId = caller.profile.organization_id;

  try {
    const { org, bill } = await getBill(organizationId);
    if (!bill.amount_due) {
      return res.status(400).json({ error: 'Nothing is due yet — your bill appears once usage starts' });
    }
    const amount = bill.amount_due;

    // Initialize Paystack transaction
    const paystackResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: checkoutEmail(caller.user.email, org),
        amount: amount * 100, // Paystack expects amount in kobo
        callback_url: SUCCESS_URL,
        metadata: {
          user_id: userId,
          organization_id: organizationId,
          plan: 'postpaid',
          amount,
          bill_window_start: bill.window_start,
          bill_coverage_end: bill.coverage_end,
          duration_days: bill.days_used,
          account_email: caller.user.email,
          custom_fields: [
            { display_name: 'User ID', variable_name: 'user_id', value: userId },
            { display_name: 'Bill window', variable_name: 'bill_window', value: `${bill.window_start.slice(0, 10)} to ${bill.coverage_end.slice(0, 10)}` },
            { display_name: 'Account email', variable_name: 'account_email', value: caller.user.email || '' }
          ]
        }
      })
    });

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok) {
      // Same rule as the other two checkout routes: an upstream refusal is answered as
      // a refusal, never as "something went wrong on our side".
      return res.status(502).json({ error: `Card payment was refused: ${paystackData.message || 'Paystack did not accept this request'}` });
    }

    res.status(200).json({
      authorization_url: paystackData.data.authorization_url,
      reference: paystackData.data.reference
    });
  } catch (error) {
    console.error('Error initializing payment:', error);
    return serverError(req, res, error);
  }
});

// Verify Paystack Payment
// A signed-in caller is still held to the old rule: their own bill, or their own
// business's. A caller without a session is the success card on the apex (Paystack
// returns the payer to kuikar.com, a different origin from the till, so the session
// cannot follow); there the reference is the proof — Paystack is asked with this
// server's secret, and the bill is only closed if the amount matches, exactly as
// the webhook demands. recordBillPayment already treats a reference it has seen as
// done, so a reload or a webhook arriving too changes nothing.
app.get('/api/paystack/verify/:reference', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller && verifyRateLimited(req.ip)) {
    return res.status(429).json({ error: 'Too many checks. Try again in a few minutes.' });
  }

  const { reference } = req.params;

  try {
    const paystackResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/verify/${reference}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`
      }
    });

    const paystackData = await paystackResponse.json();

    if (!paystackResponse.ok) {
      throw new Error(paystackData.message || 'Failed to verify payment');
    }

    if (paystackData.data.status !== 'success') {
      return res.status(400).json({ error: 'Payment not successful', status: paystackData.data.status });
    }

    // Extract metadata
    const metadata = paystackData.data.metadata;
    const userId = metadata.user_id;
    const amountPaid = metadata.amount;

    const { data: buyer } = await supabaseAdmin
      .from('profiles')
      .select('organization_id')
      .eq('id', userId)
      .single();

    if (!buyer?.organization_id) {
      return res.status(400).json({ error: 'No organization found for this user' });
    }
    if (caller) {
      if (userId !== caller.user.id &&
          !(isManager(caller.profile) && buyer.organization_id === caller.profile.organization_id)) {
        return res.status(403).json({ error: 'Not allowed' });
      }
    } else if (metadata.amount && paystackData.data.amount !== Math.round(Number(metadata.amount) * 100)) {
      // The no-session path credits the bill on the reference alone, so it must at
      // least prove the charge is the one this bill asked for.
      return res.status(400).json({ error: 'Amount does not match the bill' });
    }

    const coverageEnd = await recordBillPayment({
      userId,
      organizationId: buyer.organization_id,
      metadata,
      reference
    });

    res.status(200).json({
      message: 'Bill settled. A new billing period starts tomorrow.',
      amount: amountPaid,
      paid_through: coverageEnd.toISOString()
    });
  } catch (error) {
    console.error('Error verifying payment:', error);
    return serverError(req, res, error);
  }
});

// Settling a bill
// Paystack can tell us a payment happened in two ways, and only one of them is
// something we control: it posts to a webhook URL, and this account has a single
// webhook field already given to another site. So the second way is to ask. The
// transaction list says what has landed, and everything found is put through the one
// function below, which is the same door the webhook ends at. A settlement cannot
// mean two different things depending on which path noticed it.

async function settleConfirmedPayment(reference, expectedOrganizationId) {
  // This call also sits in front of a person trying to open their till, so it gives
  // up rather than hang. A settlement that cannot be read stays unrecorded and the
  // next look finds it.
  const verifyResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { 'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`, 'Accept': 'application/json' },
    signal: AbortSignal.timeout(8000)
  });
  const verified = await verifyResponse.json().catch(() => null);
  if (!verifyResponse.ok) {
    throw new Error(verified?.message || `Paystack verify answered ${verifyResponse.status}`);
  }

  const tx = verified?.data;
  if (tx?.status !== 'success') return { credited: false, reason: 'not-confirmed' };

  const metadata = tx.metadata || {};
  const userId = metadata.user_id;
  if (!userId) return { credited: false, reason: 'unattributable' };
  /* A payer who carries the gateway fee is charged more than the bill: a ₦900 window settles as
     ₦913.71 over a bank transfer. `requested_amount` is what the checkout asked for, so that is
     the number matched; the charge only has to cover it. Comparing the charge to the bill alone
     refused payments that had gone through, which is a bill still open and a till still locked. */
  if (metadata.amount) {
    const asked = Number(tx.requested_amount ?? tx.amount);
    if (asked !== Math.round(Number(metadata.amount) * 100) || Number(tx.amount) < Math.round(Number(metadata.amount) * 100)) {
      return { credited: false, reason: 'amount-mismatch' };
    }
  }

  const { data: buyer } = await supabaseAdmin
    .from('profiles')
    .select('organization_id')
    .eq('id', userId)
    .single();
  if (!buyer?.organization_id) throw new Error(`No organization found for user ${userId}`);
  if (expectedOrganizationId && buyer.organization_id !== expectedOrganizationId) {
    return { credited: false, reason: 'other-business' };
  }

  const coverageEnd = await recordBillPayment({
    userId,
    organizationId: buyer.organization_id,
    metadata,
    reference
  });

  return { credited: true, paid_through: coverageEnd.toISOString() };
}

// A collector is a question, not a notification, so it has to be asked at a rate:
// once per business every five minutes on its own, more often when a person presses
// the button. A failed read is not an error the app needs to see — the bill stays
// exactly as it was and the next look tries again.
const COLLECT_EVERY_MS = 5 * 60 * 1000;
// A little over a year, so a settlement of last year's window is still found. The
// list arrives newest first and the walk stops at this line, which keeps the read to
// one or two pages however long the account has been taking payments.
const COLLECT_LOOKBACK_DAYS = 400;
const lastCollectedAt = new Map();

async function collectPaidBills(organizationId, { force = false } = {}) {
  if (!organizationId || !paystackReadable()) return { checked: 0, credited: 0 };
  const last = lastCollectedAt.get(organizationId) || 0;
  if (!force && Date.now() - last < COLLECT_EVERY_MS) {
    return { checked: 0, credited: 0, skipped: 'checked moments ago' };
  }
  lastCollectedAt.set(organizationId, Date.now());

  const found = await listSettledBillPayments({
    organizationId,
    since: Date.now() - COLLECT_LOOKBACK_DAYS * 86400000
  });
  if (!found.ok) {
    console.warn(`Bill collection for ${organizationId} failed: ${found.reason}`);
    return { checked: 0, credited: 0, error: found.reason };
  }

  const { data: recorded } = await supabaseAdmin
    .from('subscriptions')
    .select('paystack_reference')
    .eq('organization_id', organizationId)
    .not('paystack_reference', 'is', null);
  const known = new Set((recorded || []).map(row => row.paystack_reference).filter(Boolean));

  let credited = 0;
  const ignored = [];
  for (const tx of found.rows) {
    if (known.has(tx.reference)) continue;
    // A row on the success list is a reason to look, not a reason to credit: each one
    // is verified individually before it touches a bill.
    let settled;
    try {
      settled = await settleConfirmedPayment(tx.reference, organizationId);
    } catch (error) {
      // A till that asks for its bill must not fail because Paystack did. Anything
      // that goes wrong here leaves the bill exactly as it was and is retried later.
      console.error(`Collection could not settle ${tx.reference}:`, error && error.message);
      ignored.push(`${tx.reference}: could not be settled`);
      continue;
    }
    if (settled.credited) credited++;
    else ignored.push(`${tx.reference}: ${settled.reason}`);
  }

  if (credited || ignored.length) {
    console.log(`Bill collection for ${organizationId}: ${found.rows.length} settled, ${credited} credited, ${ignored.join(', ') || 'nothing refused'}`);
  }
  return { checked: found.rows.length, credited, ignored };
}

// Paystack Webhook (automatic confirmation)
// Paystack signs every webhook with the secret this server also holds. Without
// checking it, anyone who posts a well-shaped "charge.success" here could mark a
// business's bill as paid without paying.
function hasValidPaystackSignature(req) {
  const signature = req.headers['x-paystack-signature'];
  if (!signature || !PAYSTACK_SECRET_KEY || !req.rawBody) return false;
  const expected = crypto.createHmac('sha512', PAYSTACK_SECRET_KEY).update(req.rawBody).digest('hex');
  const received = Buffer.from(String(signature));
  const wanted = Buffer.from(expected);
  return received.length === wanted.length && crypto.timingSafeEqual(received, wanted);
}

app.post('/api/paystack/webhook', async (req, res) => {
  if (!hasValidPaystackSignature(req)) {
    console.warn('Rejected an unsigned or wrongly signed Paystack webhook');
    return res.status(401).send('Invalid signature');
  }

  const event = req.body;
  if (event.event !== 'charge.success') return res.status(200).send('Event ignored');

  const reference = event.data?.reference;
  if (!reference) return res.status(200).send('Event ignored');

  try {
    // Never trust the numbers in the notification: ask Paystack what actually
    // landed and credit the bill from their answer.
    const settled = await settleConfirmedPayment(reference);
    if (!settled.credited) {
      console.warn(`Transaction ${reference} was not credited: ${settled.reason}`);
      return res.status(200).send(`Payment not credited (${settled.reason})`);
    }
    res.status(200).send('Webhook received');
  } catch (error) {
    console.error('Webhook error:', error);
    // 5xx makes Paystack retry, which is better than losing the notification. A
    // retry of a payment already recorded is harmless: recordBillPayment answers
    // before it inserts when it has seen the reference.
    res.status(500).send('Webhook error');
  }
});

// The button behind "I paid and it has not shown". A manager can only ever collect
// for the business their own session belongs to, and the credits it writes go through
// the same verification the webhook insists on.
app.post('/api/paystack/collect', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!isManager(caller.profile)) {
    return res.status(403).json({ error: 'Only a manager or admin can check for payments' });
  }
  if (!paystackReadable()) return res.status(503).json({ error: 'Payments cannot be checked right now' });

  try {
    const out = await collectPaidBills(caller.profile.organization_id, { force: true });
    if (out.error) return res.status(502).json({ error: out.error, ...out });
    res.status(200).json(out);
  } catch (error) {
    console.error('Payment collection error:', error);
    return serverError(req, res, error);
  }
});

// Delete user with password verification
// A manager who arrived through account.kuikar.com holds a business session
// made by a one-time link, so they may never type that login's password again.
// Accept the password of the login this session belongs to, or of the personal
// KuIKAR account that owns the business — whichever they actually remember.
async function managerPasswordMatches(caller, organizationId, password) {
  const emails = [caller.user.email];
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('business_id')
    .eq('id', organizationId)
    .maybeSingle();
  if (org?.business_id) {
    const { data: business } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('owner_account_id')
      .eq('id', org.business_id)
      .maybeSingle();
    if (business?.owner_account_id) {
      const { data: account } = await supabaseAdmin
        .from('kuikar_accounts')
        .select('user_id')
        .eq('id', business.owner_account_id)
        .maybeSingle();
      if (account?.user_id) {
        const { data: owner } = await supabaseAdmin.auth.admin.getUserById(account.user_id);
        if (owner?.user?.email) emails.push(owner.user.email);
      }
    }
  }
  for (const email of emails.filter(Boolean)) {
    const { error } = await supabaseAdmin.auth.signInWithPassword({ email, password });
    if (!error) return true;
  }
  return false;
}

app.post('/api/delete-user', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!isOwner(caller.profile)) {
    return res.status(403).json({ error: 'Only the business manager can delete users' });
  }

  const { user_id, manager_password } = req.body;

  if (!user_id || !manager_password) {
    return res.status(400).json({ error: 'Missing user_id or manager_password' });
  }
  if (user_id === caller.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }

  try {
    const organizationId = caller.profile.organization_id;

    const { data: target } = await supabaseAdmin
      .from('profiles')
      .select('id, organization_id')
      .eq('id', user_id)
      .maybeSingle();

    if (target && target.organization_id !== organizationId) {
      return res.status(404).json({ error: 'User not found in your organization' });
    }

    const passwordOk = await managerPasswordMatches(caller, organizationId, manager_password);
    if (!passwordOk) {
      return res.status(401).json({ error: 'Incorrect password' });
    }

    // A retry after a half-finished delete: the profile is gone but the login
    // may still exist, or the other way round. Finish the job either way.
    const { data: authTarget, error: authLookupError } = await supabaseAdmin.auth.admin.getUserById(user_id);
    const authUser = authTarget?.user || null;
    if (authLookupError || !authUser) {
      if (target) {
        await supabaseAdmin
          .from('profiles')
          .delete()
          .eq('id', user_id)
          .eq('organization_id', organizationId);
        await recordBillShape(organizationId);
        return res.status(200).json({ message: 'User deleted successfully' });
      }
      return res.status(404).json({ error: 'User not found in your organization' });
    }

    // 1. Delete related records first (to avoid foreign key constraint errors)
    
    // Delete subscriptions
    const { error: subError } = await supabaseAdmin
      .from('subscriptions')
      .delete()
      .eq('user_id', user_id)
      .eq('organization_id', organizationId);
    
    if (subError) console.log('Note: Could not delete subscriptions:', subError.message);
    
    // Delete messages sent by user
    const { error: msgError } = await supabaseAdmin
      .from('messages')
      .delete()
      .eq('sender_id', user_id)
      .eq('organization_id', organizationId);
    
    if (msgError) console.log('Note: Could not delete messages:', msgError.message);
    
    // Delete profile
    const { error: profileError } = await supabaseAdmin
      .from('profiles')
      .delete()
      .eq('id', user_id)
      .eq('organization_id', organizationId);
    
    if (profileError) console.log('Note: Could not delete profile:', profileError.message);
    
    // 2. Now delete the auth user
    const { error } = await supabaseAdmin.auth.admin.deleteUser(user_id);

    // A retry racing the first request can find the login already gone; the
    // member's rows are cleaned up, so that is still a success.
    if (error && !/not found/i.test(error.message || '')) throw error;

    // Staff who left are recorded on the way out, so the day the team was bigger stays
    // billed as the day it was bigger rather than being rewritten by this deletion.
    await recordBillShape(organizationId);
    res.status(200).json({ message: 'User deleted successfully' });
  } catch (error) {
    console.error('Error deleting user:', error);
    return serverError(req, res, error);
  }
});

// =========================================
// PUBLIC SIGNUP
// =========================================

// Turns a typed business name or code into the login namespace
app.post('/api/resolve-org', async (req, res) => {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
  if (resolveRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  }

  const raw = String((req.body || {}).business || '').trim();
  if (!raw) return res.status(400).json({ error: 'Enter your business name or code' });

  const isCode = /^\d{4}$/.test(raw);
  const slugified = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const namePattern = raw.replace(/[%_\\]/g, '');

  try {
    let { data: org } = await supabaseAdmin
      .from('organizations')
      .select('*')
      .eq(isCode ? 'code' : 'slug', isCode ? raw : slugified)
      .maybeSingle();

    if (!org && !isCode && namePattern) {
      const { data: rows } = await supabaseAdmin
        .from('organizations')
        .select('*')
        .ilike('name', namePattern)
        .limit(1);
      org = rows && rows[0];
    }

    if (!org) return res.status(404).json({ error: 'No business found with that name or code' });

    // A business started from account.kuikar.com has one login for every tool:
    // <business>.<their username>@kuikar.com. Saying so here means the terminal's
    // sign-in keeps working without a second namespace to remember. Organizations
    // that signed up at the terminal itself answer exactly as before.
    // Staff always sign in at the till namespace, <business>.<username>@pos…,
    // even when the business itself also has a kuikar.com handle.
    res.json({
      slug: org.slug,
      code: org.code || null,
      namespace: org.business_id ? null : (org.slug === DEFAULT_ORG_SLUG ? null : org.slug),
      staff_prefix: org.slug === DEFAULT_ORG_SLUG ? null : org.slug,
      domain: org.business_id ? '@kuikar.com' : null,
      prefix: org.business_id ? org.slug : null
    });
  } catch (error) {
    console.error('Resolve org error:', error);
    res.status(500).json({ error: 'Could not look up that business' });
  }
});

// Creates an organization and its first manager
app.post('/api/signup', async (req, res) => {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
  if (signupRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many signup attempts. Try again later.' });
  }

  const { business_name, full_name, username, password, category, features } = req.body;
  const uname = (username || '').toLowerCase().replace(/\s+/g, '');
  const selectedFeatures = sanitizeFeatures(features);

  if (!business_name || !full_name || !uname || !password) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!/^[a-z0-9._-]{2,32}$/.test(uname)) {
    return res.status(400).json({ error: 'Username can only use letters, numbers, dots, dashes and underscores' });
  }
  if (String(password).length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  let orgId = null;
  let createdUserId = null;

  try {
    const baseSlug = business_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'business';
    let slug = baseSlug;
    let suffix = 1;
    while (true) {
      const { data: taken } = await supabaseAdmin
        .from('organizations')
        .select('id')
        .eq('slug', slug)
        .maybeSingle();
      if (!taken) break;
      suffix += 1;
      slug = `${baseSlug}-${suffix}`;
    }

    const { data: org, error: orgError } = await supabaseAdmin
      .from('organizations')
      .insert({ name: business_name, slug, code: await generateOrgCode(), plan: 'trial', status: 'active', enabled_features: selectedFeatures })
      .select()
      .single();
    if (orgError) throw orgError;
    orgId = org.id;
    await seedOrgOptions(orgId);

    const { data: created, error: userError } = await supabaseAdmin.auth.admin.createUser({
      email: `${orgLoginLocalPart(slug, uname)}${STAFF_EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
      user_metadata: {
        full_name,
        role: 'manager',
        category: category || 'all',
        organization_id: orgId
      }
    });
    if (userError) throw userError;
    createdUserId = created.user.id;

    const { error: profileError } = await supabaseAdmin.from('profiles').upsert({
      id: createdUserId,
      full_name,
      role: 'manager',
      category: category || 'all',
      organization_id: orgId
    }, { onConflict: 'id' });
    if (profileError) throw profileError;

    const settings = await getPlatformSettings();
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + (settings.trial_days || 3));
    const { error: subError } = await supabaseAdmin.from('subscriptions').insert({
      user_id: createdUserId,
      organization_id: orgId,
      plan: 'trial',
      status: 'trial',
      trial_start_date: new Date().toISOString(),
      trial_end_date: trialEnd.toISOString()
    });
    if (subError) throw subError;

    res.status(200).json({
      message: `Business account created. Business code: ${org.code}`,
      username: uname,
      slug,
      code: org.code
    });
  } catch (error) {
    if (createdUserId) {
      try { await supabaseAdmin.auth.admin.deleteUser(createdUserId); } catch (e) { /* ignore cleanup errors */ }
    }
    if (orgId) {
      await supabaseAdmin.from('organizations').delete().eq('id', orgId);
    }
    console.error('Signup error:', error);
    const taken = /already registered|already exists/i.test(error.message || '');
    res.status(400).json({ error: taken ? 'That username is already used in this business' : 'Could not create the account' });
  }
});

// =========================================
// PLATFORM ADMIN
// =========================================

// One gate in front of every /api/admin route: signed in, on the platform_admins
// list, and holding the section the path belongs to. The handlers below still
// check isPlatformAdmin; this is the check that knows about limited admins.
app.use('/api/admin', async (req, res, next) => {
  try {
    const caller = await getCaller(req);
    if (!caller) return res.status(401).json({ error: 'Not signed in' });
    const admin = await getPlatformAdmin(caller.user.id);
    if (!admin) return res.status(403).json({ error: 'Platform admins only' });
    req.caller = caller;
    req.platformAdmin = admin;
    const scope = adminScopeForPath(req.path);
    const allowed = Array.isArray(scope) ? scope.some((s) => adminCan(admin, s)) : adminCan(admin, scope);
    if (!allowed) {
      return res.status(403).json({ error: 'This admin account cannot open that part of the console' });
    }
    next();
  } catch (error) {
    console.error('Admin gate error:', error);
    res.status(500).json({ error: 'Could not check admin access' });
  }
});

// The console's admin manager signs people in by the email address they use, so
// the backend needs to turn an address into an auth user. At this size a page of
// users is cheap; the second pin prints nothing about anyone.
async function authUsersByIds(ids) {
  const wanted = new Set((ids || []).filter(Boolean));
  const found = new Map();
  if (!wanted.size) return found;
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    const users = data?.users || [];
    users.forEach((user) => { if (wanted.has(user.id)) found.set(user.id, user.email || null); });
    if (users.length < 1000) break;
  }
  return found;
}

async function authUserByEmail(email) {
  const needle = String(email || '').trim().toLowerCase();
  if (!needle) return null;
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users || [];
    const hit = users.find((user) => (user.email || '').toLowerCase() === needle);
    if (hit) return hit;
    if (users.length < 1000) break;
  }
  return null;
}

function cleanAdminPermissions(input) {
  const list = Array.isArray(input) ? input : [];
  const unique = [...new Set(list.map((value) => String(value)).filter((value) => ADMIN_SCOPES.includes(value)))];
  return unique.length ? unique : null;
}

async function countFullAdmins() {
  const { count } = await supabaseAdmin
    .from('platform_admins')
    .select('user_id', { count: 'exact', head: true })
    .contains('permissions', ['all']);
  return count || 0;
}

app.get('/api/admin/admins', async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('platform_admins')
      .select('user_id, permissions, added_by, created_at')
      .order('created_at', { ascending: true });
    if (error) {
      if (error.code === '42703' || /permissions/.test(error.message || '')) {
        const { data: legacy, error: legacyError } = await supabaseAdmin
          .from('platform_admins')
          .select('user_id, created_at')
          .order('created_at', { ascending: true });
        if (legacyError) throw legacyError;
        const emails = await authUsersByIds((legacy || []).map((row) => row.user_id));
        return res.json({
          admins: (legacy || []).map((row) => ({
            user_id: row.user_id,
            permissions: ['all'],
            added_by: null,
            created_at: row.created_at,
            email: emails.get(row.user_id) || null
          })),
          migration_pending: true
        });
      }
      throw error;
    }
    const emails = await authUsersByIds((data || []).map((row) => row.user_id));
    res.json({
      admins: (data || []).map((row) => ({ ...row, email: emails.get(row.user_id) || null }))
    });
  } catch (error) {
    console.error('Admin list error:', error);
    res.status(500).json({ error: 'Could not read the admins' });
  }
});

app.post('/api/admin/admins', async (req, res) => {
  const permissions = cleanAdminPermissions(req.body?.permissions);
  if (!permissions) return res.status(400).json({ error: 'Choose at least one section' });
  if (permissions.includes('all') && !req.platformAdmin.permissions.includes('all')) {
    return res.status(403).json({ error: 'Only a full admin can grant full access' });
  }

  const email = String(req.body?.email || '').trim();
  if (!email) return res.status(400).json({ error: 'Type the email they sign in with' });

  try {
    const user = await authUserByEmail(email);
    if (!user) return res.status(404).json({ error: 'No account signs in with that email' });

    const { data: existing } = await supabaseAdmin
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (existing) return res.status(409).json({ error: 'That account is already an admin' });

    const { error } = await supabaseAdmin.from('platform_admins').insert({
      user_id: user.id,
      permissions,
      added_by: req.caller.user.id
    });
    if (error) {
      if (error.code === '42703') {
        return res.status(400).json({ error: 'Paste migration 028 before adding admins' });
      }
      throw error;
    }
    res.status(201).json({ admin: { user_id: user.id, email: user.email, permissions } });
  } catch (error) {
    console.error('Admin add error:', error);
    res.status(500).json({ error: 'Could not add that admin' });
  }
});

app.post('/api/admin/admins/:userId', async (req, res) => {
  const permissions = cleanAdminPermissions(req.body?.permissions);
  if (!permissions) return res.status(400).json({ error: 'Choose at least one section' });

  try {
    const { data: target, error } = await supabaseAdmin
      .from('platform_admins')
      .select('user_id, permissions')
      .eq('user_id', req.params.userId)
      .maybeSingle();
    if (error) {
      if (error.code === '42703') {
        return res.status(400).json({ error: 'Paste migration 028 before changing admins' });
      }
      throw error;
    }
    if (!target) return res.status(404).json({ error: 'No admin by that id' });

    const callerIsFull = req.platformAdmin.permissions.includes('all');
    const targetIsFull = (target.permissions || []).includes('all');
    if ((targetIsFull || permissions.includes('all')) && !callerIsFull) {
      return res.status(403).json({ error: 'Only a full admin can change a full admin' });
    }
    if (targetIsFull && !permissions.includes('all') && (await countFullAdmins()) <= 1) {
      return res.status(400).json({ error: 'Keep at least one full admin' });
    }

    const { error: updateError } = await supabaseAdmin
      .from('platform_admins')
      .update({ permissions })
      .eq('user_id', target.user_id);
    if (updateError) throw updateError;
    res.json({ user_id: target.user_id, permissions });
  } catch (error) {
    console.error('Admin update error:', error);
    res.status(500).json({ error: 'Could not change that admin' });
  }
});

app.post('/api/admin/admins/:userId/delete', async (req, res) => {
  if (req.params.userId === req.caller.user.id) {
    return res.status(400).json({ error: 'You cannot remove your own access' });
  }
  try {
    const { data: target, error } = await supabaseAdmin
      .from('platform_admins')
      .select('user_id, permissions')
      .eq('user_id', req.params.userId)
      .maybeSingle();
    if (error) {
      if (error.code === '42703') {
        return res.status(400).json({ error: 'Paste migration 028 before removing admins' });
      }
      throw error;
    }
    if (!target) return res.status(404).json({ error: 'No admin by that id' });

    if ((target.permissions || []).includes('all') && (await countFullAdmins()) <= 1) {
      return res.status(400).json({ error: 'Keep at least one full admin' });
    }

    const { error: deleteError } = await supabaseAdmin
      .from('platform_admins')
      .delete()
      .eq('user_id', target.user_id);
    if (deleteError) throw deleteError;
    res.json({ removed: target.user_id });
  } catch (error) {
    console.error('Admin remove error:', error);
    res.status(500).json({ error: 'Could not remove that admin' });
  }
});

app.get('/api/admin/orgs', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { data: orgs, error } = await supabaseAdmin
    .from('organizations')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) return serverError(req, res, error);

  const result = [];
  for (const org of orgs) {
    const { count } = await supabaseAdmin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', org.id);

    const { data: sub } = await supabaseAdmin
      .from('subscriptions')
      .select('plan, status, trial_end_date, subscription_end_date')
      .eq('organization_id', org.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    result.push({ ...org, member_count: count ?? 0, subscription: sub || null });
  }

  res.status(200).json(result);
});

app.post('/api/admin/orgs/:id/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { status } = req.body;
  if (!['active', 'suspended'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const { error } = await supabaseAdmin
    .from('organizations')
    // Suspend closes the till now instead of waiting for that business to open the Usage page again; resume hands the date back to the bill itself.
    .update({ status, till_locked_at: status === 'suspended' ? new Date().toISOString() : null })
    .eq('id', req.params.id);

  if (error) return serverError(req, res, error);
  res.status(200).json({ message: `Organization ${status}` });
});

// =========================================
// PLATFORM PRICING, PAGES, AND TENANT BILLING
// =========================================

app.get('/api/pricing', async (req, res) => {
  try {
    const settings = await getPlatformSettings();
    res.json({
      features: FEATURES,
      default_features: DEFAULT_FEATURES,
      // The whole till price list, in the words the price pages use. billing.mjs is what
      // turns these figures into a bill, so nothing else has to repeat the arithmetic.
      rates: ratesFrom(settings),
      trial_days: settings.trial_days,
      market: {
        plans: Object.entries(MARKET_PLANS).map(([word, plan]) => ({
          word,
          name: plan.name,
          monthly: word === 'free' ? 0 : planPrice(word, settings),
          photos: plan.photos,
          videos: plan.videos
        })),
        // Kept for the words the plan page already speaks; the numbers come from the table above.
        free_photos: MARKET_PLANS.free.photos,
        regular_photos: MARKET_PLANS.regular.photos,
        pro_photos: MARKET_PLANS.pro.photos,
        promax_photos: MARKET_PLANS.promax.photos,
        video: videoFacts(),
        months: [1, 3, 6, 12],
        currency: 'NGN'
      },
      billing: {
        due_day: BILL_DUE_DAY,
        grace_days: BILL_GRACE_DAYS,
        days_per_month: ratesFrom(settings).days_per_window
      }
    });
  } catch (error) {
    return serverError(req, res, error);
  }
});

// The one sentence the market board puts above its header: a promotion, a seasonal greeting, a fact
// worth noticing once. Written at admin.kuikar.com (migration 048), read by anyone looking at the board.
const BANNER_MAX = 160;

// A banner may only open a page of our own. Root-relative and nothing else: no scheme, no "//host" that
// a browser quietly resolves to somebody else's site. null means "not a page here"; '' means "none asked
// for", which is a different answer — one is a mistake to refuse, the other is a sentence with no door.
function stripHref(value) {
  const href = String(value || '').trim();
  if (!href) return '';
  return /^\/[A-Za-z0-9/_#?.=&%-]{0,200}$/.test(href) ? href : null;
}

async function getBanner() {
  const { data, error } = await supabaseAdmin
    .from('platform_settings')
    .select('banner_on, banner_text, banner_href')
    .eq('id', 1)
    .maybeSingle();
  // Until migration 048 lands there is nothing to read, and a board with nothing to announce is the
  // same page as one whose announcement was switched off.
  if (error || !data?.banner_on) return { text: '', href: '' };
  const text = String(data.banner_text || '').replace(/\s+/g, ' ').trim().slice(0, BANNER_MAX);
  if (!text) return { text: '', href: '' };
  const href = stripHref(data.banner_href);
  return { text, href: href || '' };
}

// The landing's "Served — N clients" badge. One number and no rows: the count
// of KuikAR accounts (one per person who joined). Cached for a minute so a busy
// landing page cannot hammer the database for the same integer.
let clientCount = { at: 0, value: null };
// What the board has to announce, for the band above the market header. One small read every visitor
// makes, so the answer is held for a minute: a campaign change shows up within a minute, and a busy
// board does not put a settings read in front of every page view.
app.get('/api/board/strip', async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=60');
    res.json(await getBanner());
  } catch (error) {
    return serverError(req, res, error);
  }
});

app.get('/api/stats', async (req, res) => {
  try {
    if (clientCount.value === null || Date.now() - clientCount.at > 60 * 1000) {
      const { count, error } = await supabaseAdmin
        .from('kuikar_accounts')
        .select('id', { count: 'exact', head: true });
      if (error) throw error;
      clientCount = { at: Date.now(), value: Number.isFinite(count) ? count : 0 };
    }
    res.set('Cache-Control', 'public, max-age=60');
    res.json({ clients: clientCount.value });
  } catch (error) {
    return serverError(req, res, error);
  }
});

app.get('/api/admin/settings', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }
  res.json(await getPlatformSettings());
});

/* What the console may move, and how far. The bounds match migration 060's own checks, so
   a figure refused here would also be refused by the database — the message is the only
   difference, and a person reading a form deserves the better one. A dial may be 0 (a
   waiver, turnover switched off), which is why these are ranges rather than the
   "positive whole number" rule the plan prices are held to.
   Moving a dial changes the price of windows that open after it: every window already
   running is priced by the list in its own invoice row. */
const RATE_BOUNDS = {
  price_base_business: [100, 1000000],
  members_included: [1, 100],
  price_per_extra_member: [0, 100000],
  addon_management_monthly: [0, 1000000],
  addon_forum_monthly: [0, 1000000],
  addon_port_monthly: [0, 1000000],
  turnover_rate_pct: [0, 10],
  turnover_cap_monthly: [0, 100000000],
  trial_days: [0, 90]
};

app.post('/api/admin/settings', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const {
    price_base_business, members_included, price_per_extra_member,
    addon_management_monthly, addon_forum_monthly, addon_port_monthly,
    turnover_rate_pct, turnover_cap_monthly, trial_days,
    market_regular_monthly, market_pro_monthly, market_promax_monthly
  } = req.body;
  const values = {
    price_base_business, members_included, price_per_extra_member,
    addon_management_monthly, addon_forum_monthly, addon_port_monthly,
    turnover_rate_pct, turnover_cap_monthly, trial_days,
    market_regular_monthly, market_pro_monthly, market_promax_monthly
  };
  for (const key of Object.keys(values)) {
    if (values[key] === undefined || values[key] === null) delete values[key];
  }
  for (const [key, [min, max]] of Object.entries(RATE_BOUNDS)) {
    if (values[key] === undefined) continue;
    if (!Number.isInteger(values[key]) || values[key] < min || values[key] > max) {
      return res.status(400).json({ error: `${key.replace(/_/g, ' ')} must be a whole number between ${min} and ${max.toLocaleString('en-NG')}` });
    }
  }
  /* Promax is the one price a console may not have heard of yet: a database that has not run 056 has no column
     to write, and a pricing form opened against it has nothing to send. An absent word leaves the column alone;
     a present one is held to the same bounds as its two elders. */
  const promaxGiven = market_promax_monthly !== undefined && market_promax_monthly !== null;
  if (!promaxGiven) delete values.market_promax_monthly;
  for (const [key, word] of [['market_regular_monthly', 'Regular'], ['market_pro_monthly', 'Pro'], ['market_promax_monthly', 'Promax']]) {
    if (values[key] === undefined) continue;
    if (!Number.isInteger(values[key]) || values[key] < 100 || values[key] > 100000) {
      return res.status(400).json({ error: `The market ${word} price must be a whole number of naira between ₦100 and ₦100,000 a month` });
    }
  }
  /* The three paid plans are named in order of what they buy, so a console edit that puts Pro below Regular,
     or Promax below Pro, would sell a dearer plan for less than the cheaper one and stop the ladder meaning
     anything. Each step is checked against the one below it rather than against a fixed number, so a price
     cut stays a price cut. */
  if (values.market_pro_monthly !== undefined && values.market_regular_monthly !== undefined
    && values.market_pro_monthly <= values.market_regular_monthly) {
    return res.status(400).json({ error: 'Pro must cost more than Regular, or it is not above it' });
  }
  if (promaxGiven && values.market_pro_monthly !== undefined
    && values.market_promax_monthly <= values.market_pro_monthly) {
    return res.status(400).json({ error: 'Promax must cost more than Pro, or it is not the top plan' });
  }

  const { data, error } = await supabaseAdmin
    .from('platform_settings')
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq('id', 1)
    .select()
    .single();
  if (error) return serverError(req, res, error);
  res.json(data);
});

// The announcement the market board wears above its header. Kept apart from /api/admin/settings on
// purpose: that endpoint prices, and every figure it takes is a bounded whole number. This one holds
// prose and a link, which are the two things a database row cannot be trusted with on their own.
app.post('/api/admin/strip', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const text = String(req.body?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, BANNER_MAX);
  const href = stripHref(req.body?.href);
  if (href === null) {
    return res.status(400).json({ error: 'The link has to be a page of our own, like /start-selling' });
  }
  const wanted = req.body?.on === true || req.body?.on === 'true';
  if (wanted && !text) return res.status(400).json({ error: 'Write the sentence before switching it on' });

  try {
    const { error } = await supabaseAdmin
      .from('platform_settings')
      .update({
        banner_on: wanted && !!text,
        banner_text: text || null,
        banner_href: href || null,
        updated_at: new Date().toISOString()
      })
      .eq('id', 1);
    if (error) return serverError(req, res, error);
    res.json({ ok: true, strip: { text, href: href || '' } });
  } catch (error) {
    return serverError(req, res, error);
  }
});

app.get('/api/admin/pages', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }
  const { data, error } = await supabaseAdmin
    .from('platform_pages')
    .select('slug, title, content, in_footer, sort_order, updated_at')
    .order('sort_order')
    .order('slug');
  if (error) return serverError(req, res, error);
  res.json(data);
});

// Slugs that would collide with application routes cannot become pages.
const RESERVED_PAGE_SLUGS = [
  'login', 'signup', 'dashboard', 'pos', 'inventory', 'team',
  'settings', 'payments', 'forum', 'port', 'profile', 'device', 'admin', 'page'
];

app.post('/api/admin/pages', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const slug = String(req.body.slug || '').trim().toLowerCase();
  const title = String(req.body.title || '').trim();
  if (!/^[a-z0-9-]{2,32}$/.test(slug) || RESERVED_PAGE_SLUGS.includes(slug)) {
    return res.status(400).json({ error: 'Use 2-32 letters, numbers or dashes for the address' });
  }
  if (!title) return res.status(400).json({ error: 'Page title is required' });

  const { data: existing } = await supabaseAdmin
    .from('platform_pages')
    .select('slug')
    .eq('slug', slug)
    .maybeSingle();
  if (existing) return res.status(400).json({ error: 'A page with that address already exists' });

  const { data, error } = await supabaseAdmin
    .from('platform_pages')
    .insert({
      slug,
      title,
      content: typeof req.body.content === 'string' ? req.body.content : '',
      in_footer: req.body.in_footer !== false,
      sort_order: Number.isInteger(req.body.sort_order) ? req.body.sort_order : 100
    })
    .select()
    .single();
  if (error) return serverError(req, res, error);
  res.status(201).json(data);
});

app.post('/api/admin/pages/:slug', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { title, content, in_footer, sort_order } = req.body;
  if (!title || typeof content !== 'string') {
    return res.status(400).json({ error: 'Title and content are required' });
  }

  const updates = { title, content, updated_at: new Date().toISOString() };
  if (typeof in_footer === 'boolean') updates.in_footer = in_footer;
  if (Number.isInteger(sort_order)) updates.sort_order = sort_order;

  const { data, error } = await supabaseAdmin
    .from('platform_pages')
    .update(updates)
    .eq('slug', req.params.slug)
    .select()
    .maybeSingle();
  if (error) return serverError(req, res, error);
  if (!data) return res.status(404).json({ error: 'Page not found' });
  res.json(data);
});

// =========================================
// PLATFORM ADMIN: COMPANY MEMBERS
// =========================================

const MEMBER_ROLES = ['pos_attendant', 'admin', 'manager'];

app.get('/api/admin/orgs/:id/members', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, email, role, job_title, department, avatar_url, created_at')
    .eq('organization_id', req.params.id)
    .order('created_at', { ascending: true });
  if (error) return serverError(req, res, error);
  res.json(data || []);
});

app.post('/api/admin/orgs/:id/members', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const organizationId = req.params.id;
  const { username, full_name, role, category, job_title, department } = req.body || {};
  if (!username || !full_name || !role) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  if (!MEMBER_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid role' });
  }

  const localName = String(username).toLowerCase().replace(/\s+/g, '');
  if (!/^[a-z0-9._-]{2,32}$/.test(localName)) {
    return res.status(400).json({ error: 'Username can only use letters, numbers, dots, dashes and underscores' });
  }
  const jobTitle = typeof job_title === 'string' ? job_title.trim().slice(0, 60) || null : null;
  const dept = typeof department === 'string' ? department.trim().slice(0, 60) || null : null;

  try {
    const { data: org } = await supabaseAdmin
      .from('organizations')
      .select('slug, code')
      .eq('id', organizationId)
      .single();
    if (!org) return res.status(404).json({ error: 'Organization not found' });

    const fakeEmail = `${orgLoginLocalPart(org.slug, localName)}${STAFF_EMAIL_DOMAIN}`;

    const starterPassword = generateStarterPassword();
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: fakeEmail,
      password: starterPassword,
      email_confirm: true,
      user_metadata: {
        full_name,
        role,
        category: category || 'all',
        job_title: jobTitle,
        department: dept,
        organization_id: organizationId
      }
    });
    if (error) throw error;

    const profileError = await upsertProfile({
      id: data.user.id,
      full_name,
      role,
      category: category || 'all',
      organization_id: organizationId,
      job_title: jobTitle,
      department: dept,
      must_change_password: true
    });
    if (profileError) throw profileError;

    res.status(200).json({
      starter_password: starterPassword,
      message: `Member added. Sign in with username ${localName} and password: ${starterPassword}. This is shown once.`
    });
  } catch (error) {
    console.error('Error adding member:', error);
    const taken = /already registered|already exists/i.test(error.message || '');
    res.status(400).json({ error: taken ? 'That username is already used in this business' : error.message });
  }
});

app.post('/api/admin/members/:userId', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { full_name, role, job_title, department } = req.body || {};
  const updates = {};
  if (typeof full_name === 'string' && full_name.trim()) updates.full_name = full_name.trim().slice(0, 80);
  if (typeof role === 'string') {
    if (!MEMBER_ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
    updates.role = role;
  }
  if (typeof job_title === 'string') updates.job_title = job_title.trim().slice(0, 60) || null;
  if (typeof department === 'string') updates.department = department.trim().slice(0, 60) || null;
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nothing to update' });

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update(updates)
    .eq('id', req.params.userId)
    .select('id, full_name, role, job_title, department')
    .maybeSingle();
  if (error) return serverError(req, res, error);
  if (!data) return res.status(404).json({ error: 'Member not found' });
  res.json(data);
});

app.post('/api/admin/members/:userId/delete', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }
  if (req.params.userId === caller.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }

  const { data: target } = await supabaseAdmin
    .from('profiles')
    .select('id, full_name, role, organization_id')
    .eq('id', req.params.userId)
    .maybeSingle();
  if (!target) return res.status(404).json({ error: 'Member not found' });

  if (target.role === 'manager') {
    const { count } = await supabaseAdmin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', target.organization_id)
      .eq('role', 'manager');
    if ((count ?? 0) <= 1) {
      return res.status(400).json({ error: 'This is the only manager of the business; add another manager first' });
    }
  }

  const { error } = await supabaseAdmin.auth.admin.deleteUser(target.id);
  if (error) return serverError(req, res, error);
  res.json({ message: `Deleted ${target.full_name || 'member'}` });
});

// =========================================
// PLATFORM QUERIES (SUPPORT INBOX)
// =========================================

const queryAttempts = new Map();

function queryRateLimited(ip) {
  const now = Date.now();
  const attempts = (queryAttempts.get(ip) || []).filter(t => now - t < 60 * 60 * 1000);
  attempts.push(now);
  queryAttempts.set(ip, attempts);
  return attempts.length > 5;
}

// Migration 032 gives a query the writer's username, the business they named and a
// copy of their profile image. A backend that deploys before the SQL is pasted must
// still take the message, so the extra keys are dropped and the insert retried once
// when PostgREST says it has never heard of them.
const QUERY_IDENTITY_COLUMNS = ['username', 'company', 'avatar_url'];

function unknownColumn(error) {
  return error?.code === 'PGRST204' || error?.code === '42703'
    || /Could not find|does not exist|schema cache/i.test(error?.message || '');
}

// A signed-out writer types their business the way they would type it at the sign-in
// box, so the same three chances apply: a four-digit code, a slug, then the name.
async function organizationByText(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const isCode = /^\d{4}$/.test(text);
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const { data: direct } = await supabaseAdmin
    .from('organizations')
    .select('id, name')
    .eq(isCode ? 'code' : 'slug', isCode ? text : slug)
    .maybeSingle();
  if (direct) return direct;
  if (isCode) return null;
  const { data: byName } = await supabaseAdmin
    .from('organizations')
    .select('id, name')
    .ilike('name', text.replace(/[%_\\]/g, ''))
    .limit(1);
  return byName?.[0] || null;
}

// Public: the Support form, open whether or not the writer has any account. A session
// supplies the business and the face; without one the writer names both, and the
// message still arrives.
app.post('/api/queries', async (req, res) => {
  const ip = (req.headers['x-forwarded-for'] || req.ip || 'unknown').split(',')[0].trim();
  if (queryRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many messages. Try again later.' });
  }

  const name = String(req.body?.name || '').trim().slice(0, 120);
  const contact = String(req.body?.contact || '').trim().slice(0, 160) || null;
  const message = String(req.body?.message || '').trim().slice(0, 4000);
  if (!name || !message) {
    return res.status(400).json({ error: 'Your name and message are required' });
  }

  let username = String(req.body?.username || '').trim().slice(0, 80) || null;
  let company = String(req.body?.company || '').trim().slice(0, 160) || null;
  let organizationId = null;
  let avatarUrl = null;
  const token = getBearerToken(req);
  if (token) {
    const { data: { user } } = await supabaseAdmin.auth.getUser(token);
    if (user) {
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('organization_id, full_name, avatar_url')
        .eq('id', user.id)
        .maybeSingle();
      organizationId = profile?.organization_id || null;
      avatarUrl = profile?.avatar_url || null;
      // The login they are sitting at is the username the platform should answer to,
      // whether or not they thought to type one in the form.
      username = username || String(user.email || '').split('@')[0] || null;
    }
  }

  // A visitor with no session — because they cannot sign in, or because they have no
  // business yet — says who they are instead. The typed business is looked up so the
  // console groups the message under a company it knows; when nothing matches, what
  // they wrote is kept on the row and reads back as their own words.
  if (!organizationId && company) {
    const matched = await organizationByText(company);
    if (matched) {
      organizationId = matched.id;
      company = matched.name;
    }
  }

  const row = { organization_id: organizationId, name, contact, message };
  if (username) row.username = username;
  if (company) row.company = company;
  if (avatarUrl) row.avatar_url = avatarUrl;

  let { error } = await supabaseAdmin.from('platform_queries').insert(row);
  if (error && unknownColumn(error)) {
    for (const column of QUERY_IDENTITY_COLUMNS) delete row[column];
    ({ error } = await supabaseAdmin.from('platform_queries').insert(row));
  }
  if (error) return serverError(req, res, error);
  res.status(201).json({ message: 'Thanks! Your message has been received.' });
});

app.get('/api/admin/queries', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const select = (columns) => supabaseAdmin
    .from('platform_queries')
    .select(columns)
    .order('created_at', { ascending: false })
    .limit(200);

  let { data, error } = await select(
    'id, name, contact, username, company, avatar_url, message, created_at, read_at, organization_id, organizations(name, slug, code)'
  );
  if (error && unknownColumn(error)) {
    ({ data, error } = await select(
      'id, name, contact, message, created_at, read_at, organization_id, organizations(name, slug, code)'
    ));
    (data || []).forEach(query => QUERY_IDENTITY_COLUMNS.forEach(column => { query[column] = null; }));
  }
  if (error) return serverError(req, res, error);
  res.json(data || []);
});

app.post('/api/admin/queries/:id/read', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }
  const { error } = await supabaseAdmin
    .from('platform_queries')
    .update({ read_at: new Date().toISOString() })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);
  res.json({ message: 'Marked as read' });
});

app.post('/api/admin/queries/:id/delete', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }
  const { error } = await supabaseAdmin
    .from('platform_queries')
    .delete()
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);
  res.json({ message: 'Query deleted' });
});

// --- Direct support conversation between a business and the platform team ---
// Rows live in platform_messages; sender_role separates "platform" replies from
// "business" messages. Platform admins read every thread, members read their own.

const SUPPORT_MESSAGE_MAX = 4000;

app.get('/api/support/thread', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const admin = await isPlatformAdmin(caller.user.id);
  // Support is a manager's page in the app, so the API has to agree: an attendant
  // must not read or write the owner's conversation with us.
  if (!admin && !isManager(caller.profile)) {
    return res.status(403).json({ error: 'Only a manager or admin can use this thread' });
  }
  const orgId = admin && req.query.org ? String(req.query.org) : caller.profile.organization_id;
  if (!orgId) return res.status(400).json({ error: 'No business is linked to this account' });

  const { data: organization } = await supabaseAdmin
    .from('organizations')
    .select('id, name, code')
    .eq('id', orgId)
    .maybeSingle();

  const readThread = (columns) => supabaseAdmin
    .from('platform_messages')
    .select(columns)
    .eq('organization_id', orgId)
    .order('created_at', { ascending: true })
    .limit(200);

  let { data, error } = await readThread('id, body, created_at, sender_role, sender_name, sender_avatar_url, read_at, platform_read_at');
  if (error && unknownColumn(error)) {
    // Migration 032 not pasted yet: the conversation still opens, without faces.
    ({ data, error } = await readThread('id, body, created_at, sender_role, sender_name, read_at, platform_read_at'));
    (data || []).forEach(m => { m.sender_avatar_url = null; });
  }
  if (error) return serverError(req, res, error);

  // Mark the thread as read for whoever opened it.
  const unread = (data || []).filter(m =>
    admin ? (m.sender_role !== 'platform' && !m.platform_read_at) : (m.sender_role === 'platform' && !m.read_at)
  );
  if (unread.length) {
    await supabaseAdmin
      .from('platform_messages')
      .update({ [admin ? 'platform_read_at' : 'read_at']: new Date().toISOString() })
      .in('id', unread.map(m => m.id));
  }

  res.json({ organization: organization || null, messages: data || [], as_admin: admin });
});

app.post('/api/support/messages', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });

  const body = String(req.body?.body || '').trim().slice(0, SUPPORT_MESSAGE_MAX);
  if (!body) return res.status(400).json({ error: 'Type a message first' });

  const admin = await isPlatformAdmin(caller.user.id);
  // Support is a manager's page in the app, so the API has to agree: an attendant
  // must not read or write the owner's conversation with us.
  if (!admin && !isManager(caller.profile)) {
    return res.status(403).json({ error: 'Only a manager or admin can use this thread' });
  }
  const orgId = admin && req.body?.org ? String(req.body.org) : caller.profile.organization_id;
  if (!orgId) return res.status(400).json({ error: 'No business is linked to this account' });

  const { data: me } = await supabaseAdmin
    .from('profiles')
    .select('full_name, avatar_url')
    .eq('id', caller.user.id)
    .maybeSingle();
  const senderName = me?.full_name || caller.user.email || 'Member';

  const now = new Date().toISOString();
  const row = {
    organization_id: orgId,
    body,
    sender_role: admin ? 'platform' : 'business',
    sender_name: senderName,
    ...(me?.avatar_url ? { sender_avatar_url: me.avatar_url } : {}),
    ...(admin ? { platform_read_at: now } : {})
  };
  let { data, error } = await supabaseAdmin
    .from('platform_messages')
    .insert(row)
    .select('id, body, created_at, sender_role, sender_name, sender_avatar_url')
    .single();
  if (error && unknownColumn(error)) {
    delete row.sender_avatar_url;
    ({ data, error } = await supabaseAdmin
      .from('platform_messages')
      .insert(row)
      .select('id, body, created_at, sender_role, sender_name')
      .single());
    if (data) data.sender_avatar_url = null;
  }
  if (error) return serverError(req, res, error);
  res.status(201).json(data);
});

app.get('/api/admin/support/threads', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const listThreads = (columns) => supabaseAdmin
    .from('platform_messages')
    .select(columns)
    .order('created_at', { ascending: false })
    .limit(500);

  let { data, error } = await listThreads('id, organization_id, body, created_at, sender_role, sender_name, sender_avatar_url, platform_read_at, organizations(name, slug, code)');
  if (error && unknownColumn(error)) {
    ({ data, error } = await listThreads('id, organization_id, body, created_at, sender_role, sender_name, platform_read_at, organizations(name, slug, code)'));
    (data || []).forEach(m => { m.sender_avatar_url = null; });
  }
  if (error) return serverError(req, res, error);

  const threads = new Map();
  for (const m of data || []) {
    if (!m.organization_id) continue;
    const existing = threads.get(m.organization_id) || {
      organization_id: m.organization_id,
      name: m.organizations?.name || m.organizations?.slug || 'Business',
      code: m.organizations?.code || '',
      last_body: m.body,
      last_at: m.created_at,
      last_sender: m.sender_role,
      last_sender_name: m.sender_name,
      last_avatar_url: m.sender_avatar_url || null,
      unread: 0
    };
    if (m.sender_role !== 'platform' && !m.platform_read_at) existing.unread += 1;
    threads.set(m.organization_id, existing);
  }

  res.json([...threads.values()].sort((a, b) => new Date(b.last_at) - new Date(a.last_at)));
});

// Set a company's free trial length (from today)
app.post('/api/admin/orgs/:id/trial', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const days = Number(req.body.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    return res.status(400).json({ error: 'Trial days must be 1-365' });
  }

  const orgId = req.params.id;
  const trialEnd = new Date();
  trialEnd.setDate(trialEnd.getDate() + days);

  const { data: sub } = await supabaseAdmin
    .from('subscriptions')
    .select('id, status')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (sub) {
    const { error } = await supabaseAdmin
      .from('subscriptions')
      .update({
        trial_end_date: trialEnd.toISOString(),
        ...(sub.status === 'trial' ? {} : { status: 'trial' })
      })
      .eq('id', sub.id);
    if (error) return serverError(req, res, error);
  } else {
    const { data: manager } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('organization_id', orgId)
      .eq('role', 'manager')
      .limit(1)
      .maybeSingle();
    if (!manager) return res.status(400).json({ error: 'Organization has no manager' });

    const { error } = await supabaseAdmin.from('subscriptions').insert({
      user_id: manager.id,
      organization_id: orgId,
      plan: 'trial',
      status: 'trial',
      trial_start_date: new Date().toISOString(),
      trial_end_date: trialEnd.toISOString()
    });
    if (error) return serverError(req, res, error);
  }

  res.json({ message: `Trial set to end ${trialEnd.toLocaleDateString()}`, trial_end_date: trialEnd.toISOString() });
});

// Permanently delete a company and its logins (the KuikAR tenant is protected)
app.post('/api/admin/orgs/:id/delete', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const orgId = req.params.id;
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('slug, name')
    .eq('id', orgId)
    .single();
  if (!org) return res.status(404).json({ error: 'Organization not found' });
  if (org.slug === DEFAULT_ORG_SLUG) {
    return res.status(400).json({ error: 'The KuikAR organization cannot be deleted' });
  }

  const { data: members } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('organization_id', orgId);

  for (const member of members || []) {
    try {
      await supabaseAdmin.auth.admin.deleteUser(member.id);
    } catch (e) {
      console.error('Could not delete auth user', member.id, e.message);
    }
  }

  const { error } = await supabaseAdmin
    .from('organizations')
    .delete()
    .eq('id', orgId);
  if (error) return serverError(req, res, error);

  res.json({ message: `Deleted ${org.name || org.slug}` });
});

// =========================================
// MARKETPLACE (shop.kuikar.com)
// =========================================

// Vendor accounts live in their own namespace. Keeping them out of
// @pos.kuikar.com means a marketplace shop can never be typed into the business
// app's login and land somewhere it should not be.
const VENDOR_EMAIL_DOMAIN = '@shop.kuikar.com';

// The two rate limiters above count one action; the marketplace has three
// public endpoints worth guarding, so they share one helper.
function limited(store, ip, windowMs, max) {
  const now = Date.now();
  const hits = (store.get(ip) || []).filter(t => now - t < windowMs);
  hits.push(now);
  store.set(ip, hits);
  return hits.length > max;
}

const marketApplyAttempts = new Map();
const marketShopAttempts = new Map();
const marketViewAttempts = new Map();
const marketReportAttempts = new Map();
const marketPreviewAttempts = new Map();

function clientIp(req) {
  return (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
}

async function uniqueShopSlug(base) {
  let slug = base;
  let suffix = 1;
  while (true) {
    const { data: taken } = await supabaseAdmin
      .from('marketplace_vendors')
      .select('id')
      .eq('shop_slug', slug)
      .maybeSingle();
    if (!taken) return slug;
    suffix += 1;
    slug = `${base}-${suffix}`;
  }
}

// A vendor signs in with shop name + username + password, so the shop's slug
// is part of its login identity and is never shown as "taken" on its own.
app.post('/api/market/resolve-shop', async (req, res) => {
  const ip = clientIp(req);
  if (limited(marketShopAttempts, ip, 10 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'Too many lookups. Try again in a few minutes.' });
  }

  const given = String(req.body?.shop || '').trim().toLowerCase();
  if (!given) return res.status(400).json({ error: 'Type your shop name' });

  const bySlug = given.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  // A shop opened from account.kuikar.com is signed into with its business
  // handle, so the namespace is the business hash and the domain is the
  // account's. `*` rather than a column list so this keeps answering before
  // migration 025 adds business_id (a named missing column would error).
  const { data: bySlugRow } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('*')
    .eq('shop_slug', bySlug)
    .maybeSingle();

  let found = bySlugRow;
  if (!found) {
    // Typing the shop's display name is the natural thing to do, so accept it
    // as well as the slug the account was built from.
    const { data: rows } = await supabaseAdmin
      .from('marketplace_vendors')
      .select('*')
      .ilike('shop_name', given)
      .limit(1);
    found = rows?.[0] || null;
  }

  if (!found) return res.status(404).json({ error: 'No shop by that name' });

  if (found.business_id) {
    const { data: business } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('slug')
      .eq('id', found.business_id)
      .maybeSingle();
    if (business?.slug) {
      return res.json({ namespace: business.slug, domain: ACCOUNT_EMAIL_DOMAIN, shop_name: found.shop_name });
    }
  }
  // A shop opened under the person's own login has no handle of its own, so
  // the shop door asks for the account login instead of inventing one.
  const { data: owner } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id')
    .eq('user_id', found.user_id)
    .maybeSingle();
  if (owner) {
    return res.json({ namespace: null, domain: ACCOUNT_EMAIL_DOMAIN, shop_name: found.shop_name });
  }
  res.json({ namespace: found.shop_slug, domain: VENDOR_EMAIL_DOMAIN, shop_name: found.shop_name });
});

// Opening a shop. The account and the shop are created at once and the shop is
// live immediately, labelled a new shop. What waits for a person is the first
// listing: identity verification (027) gates that, not the shop itself.
app.post('/api/market/apply', async (req, res) => {
  const ip = clientIp(req);
  if (limited(marketApplyAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'Too many applications from this address. Try again later.' });
  }

  const { shop_name, owner_name, phone, email, state, city, category, description } = req.body || {};
  const username = String(req.body?.username || '').toLowerCase().replace(/\s+/g, '');
  const password = String(req.body?.password || '');

  // A filled hidden field is a bot, not a person. Answer as if it worked so a
  // script learns nothing.
  if (req.body?.company_website) {
    return res.json({ message: 'Application received', username, shop_name });
  }

  if (!shop_name || !owner_name || !phone || !state || !username || !password) {
    return res.status(400).json({ error: 'Shop name, your name, phone, state, username and password are all needed' });
  }
  if (String(shop_name).trim().length < 2) {
    return res.status(400).json({ error: 'That shop name is too short' });
  }
  if (!/^[0-9+()\s-]{7,24}$/.test(String(phone).trim())) {
    return res.status(400).json({ error: 'That phone number does not look right' });
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: 'Username can only use letters, numbers, dots, dashes and underscores' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email))) {
    return res.status(400).json({ error: 'That email address does not look right' });
  }

  let createdUserId = null;
  try {
    const baseSlug = String(shop_name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'shop';
    const slug = await uniqueShopSlug(baseSlug);

    const { data: created, error: userError } = await supabaseAdmin.auth.admin.createUser({
      email: `${slug}.${username}${VENDOR_EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
      user_metadata: { full_name: owner_name, shop_name, marketplace_vendor: true }
    });
    if (userError) throw userError;
    createdUserId = created.user.id;

    const { error: rowError } = await supabaseAdmin
      .from('marketplace_vendors')
      .insert({
        user_id: createdUserId,
        shop_slug: slug,
        username,
        shop_name: String(shop_name).trim(),
        owner_name: String(owner_name).trim(),
        phone: String(phone).trim(),
        email: email ? String(email).trim() : null,
        city: city ? String(city).trim() : null,
        state: String(state).trim(),
        category: category ? String(category).trim() : null,
        description: String(description || '').trim().slice(0, 1000),
        status: 'approved'
      });
    if (rowError) throw rowError;

    res.json({
      message: 'Your shop is open. Verify your identity from the dashboard to post your first listing.',
      shop_name: String(shop_name).trim(),
      username,
      shop_slug: slug
    });
  } catch (error) {
    if (createdUserId) {
      try { await supabaseAdmin.auth.admin.deleteUser(createdUserId); } catch (e) { /* ignore cleanup errors */ }
    }
    console.error('Marketplace apply error:', error);
    const taken = /already registered|already exists|duplicate/i.test(error.message || '');
    if (taken) return res.status(400).json({ error: 'That username is already used by this shop. Pick another, or sign in.' });
    res.status(500).json({ error: 'That application could not be sent. Try again.' });
  }
});

// View counts are a courtesy to the seller, so they are cheap and forgiving.
app.post('/api/market/view', async (req, res) => {
  const ip = clientIp(req);
  if (limited(marketViewAttempts, ip, 10 * 60 * 1000, 120)) return res.json({ ok: true });

  if (!isUuid(req.body?.id)) return res.status(400).json({ error: 'Bad listing id' });

  const { data: listing } = await supabaseAdmin
    .from('marketplace_listings')
    .select('id, views')
    .eq('id', req.body.id)
    .eq('status', 'live')
    .maybeSingle();
  if (!listing) return res.json({ ok: true });

  await supabaseAdmin
    .from('marketplace_listings')
    .update({ views: (listing.views || 0) + 1 })
    .eq('id', listing.id);

  res.json({ ok: true });
});

/* What a shared link shows where it lands. A board page is drawn by script and the readers WhatsApp,
   Facebook, X and Telegram run never execute it, so the Worker asks these two doors for the words it writes
   into the head of the document they do read. Public on purpose: every field is already on a page a stranger
   opens without signing in. A sample shop answers nothing, because its name, pictures and numbers were
   invented and an invented shop is not something to advertise. */
const SHARE_CARD = 'https://kuikar.com/assets/share-kuikar.png';
const SHARE_LIMIT = 160;

// A stored picture is either a full address or a file one of these hosts serves. A crawler needs the first.
function absolutePicture(value, base) {
  const raw = String(value || '').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  return raw.startsWith('/') ? `${base}${raw}` : '';
}

// One sentence, not the whole text: a preview card carries a line or two before it is cut off anyway.
function shareWords(value, fallback) {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  const chosen = (clean.split(/(?<=[.!?])\s/)[0] || clean) || fallback;
  return chosen.length > SHARE_LIMIT ? `${chosen.slice(0, SHARE_LIMIT - 1).trimEnd()}…` : chosen;
}

app.get('/api/public/shop/:slug/preview', async (req, res) => {
  const ip = clientIp(req);
  if (limited(marketPreviewAttempts, ip, 10 * 60 * 1000, 120)) {
    return res.status(429).json({ error: 'Too many lookups. Try again in a few minutes.' });
  }
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/.test(slug)) {
    return res.status(404).json({ error: 'No shop at this address' });
  }

  const { data: vendor, error } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('shop_name, description, city, state, banner_url, logo_url, app_icon_url, is_demo')
    .eq('shop_slug', slug)
    .eq('status', 'approved')
    .maybeSingle();
  if (error) return serverError(req, res, error);
  if (!vendor || vendor.is_demo) return res.status(404).json({ error: 'No shop at this address' });

  const town = [vendor.city, vendor.state].filter(Boolean).join(', ');
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    title: `${vendor.shop_name} on KuikAR Market`,
    description: shareWords(vendor.description, town
      ? `See what ${vendor.shop_name} has for sale in ${town}, and message the shop inside the board.`
      : `See what ${vendor.shop_name} has on the KuikAR board, and message the shop inside it.`),
    image: absolutePicture(vendor.banner_url, MARKET_URL)
      || absolutePicture(vendor.logo_url, MARKET_URL)
      || absolutePicture(vendor.app_icon_url, MARKET_URL)
      || SHARE_CARD,
    url: `${MARKET_URL}/shop/${slug}`
  });
});

app.get('/api/public/listing/:id/preview', async (req, res) => {
  const ip = clientIp(req);
  if (limited(marketPreviewAttempts, ip, 10 * 60 * 1000, 120)) {
    return res.status(429).json({ error: 'Too many lookups. Try again in a few minutes.' });
  }
  const id = String(req.params.id || '').trim();
  if (!isUuid(id)) return res.status(404).json({ error: 'No listing at this address' });

  const { data: item, error } = await supabaseAdmin
    .from('marketplace_listings')
    .select(`title, description, price, price_type, kind, city, state, images,
      marketplace_vendors!inner ( shop_slug, shop_name, is_demo )`)
    .eq('id', id)
    .eq('status', 'live')
    .maybeSingle();
  if (error) return serverError(req, res, error);
  const shop = item?.marketplace_vendors;
  if (!item || shop?.is_demo) return res.status(404).json({ error: 'No listing at this address' });

  const price = item.price_type === 'on_request' ? ''
    : Number(item.price) > 0 ? `₦${Number(item.price).toLocaleString('en-NG')}${item.price_type === 'negotiable' ? ' negotiable' : ''}`
      : 'Free';
  const town = [item.city, item.state].filter(Boolean).join(', ');
  res.set('Cache-Control', 'public, max-age=300');
  res.json({
    title: `${item.title} at ${shop.shop_name}`,
    description: shareWords(item.description,
      `${price || 'For sale'}${town ? ` in ${town}` : ''} — ${shop.shop_name} on KuikAR Market.`),
    image: absolutePicture((item.images || [])[0], MARKET_URL) || SHARE_CARD,
    url: `${MARKET_URL}/l/${id}`
  });
});

// A buyer telling us a shop or a listing is wrong. The /support page has named
// this door since the board opened, and until now it led nowhere.
//
// An anonymous visitor has no write door left on the board since the enquiry
// form went: they reach a shop with the number the shop published, or they join
// and chat. This route is the one exception, because a report has to arrive even
// when the reporter will not be talking to the shop again. It goes through the
// backend so a stranger cannot invent a vendor_id, so it is rate limited per
// address, and so the honeypot has somewhere to be checked. The database stays
// shut to anon.
app.post('/api/market/report', async (req, res) => {
  const ip = clientIp(req);
  if (limited(marketReportAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'You have sent several reports already. Try again later.' });
  }

  if (req.body?.company_website) return res.json({ message: 'Thank you' });

  const reasons = ['fake', 'dead', 'price', 'prohibited', 'offensive', 'other'];
  const reason = String(req.body?.reason || '');
  const note = String(req.body?.note || '').trim();
  const name = String(req.body?.name || '').trim();
  const contact = String(req.body?.contact || '').trim();
  const listingId = req.body?.listing_id;

  if (!reasons.includes(reason)) return res.status(400).json({ error: 'Pick what is wrong' });
  if (listingId && !isUuid(listingId)) return res.status(400).json({ error: 'That listing reference is not right' });
  if (note.length > 1000) return res.status(400).json({ error: 'That description is too long' });
  if (contact && (contact.length < 3 || contact.length > 120)) {
    return res.status(400).json({ error: 'That contact is too long to be a phone number or email' });
  }

  // The report is filed against a shop, so the shop comes from the row rather
  // than from the caller: a report about a shop that does not exist is dropped
  // silently, which is what a bot deserves and what a stale link needs.
  let vendorId = null;
  let shopName = null;
  if (listingId) {
    const { data: listing } = await supabaseAdmin
      .from('marketplace_listings')
      .select('id, vendor_id, marketplace_vendors ( shop_name )')
      .eq('id', listingId)
      .maybeSingle();
    if (!listing) return res.status(404).json({ error: 'That listing is not on the board' });
    vendorId = listing.vendor_id;
    shopName = listing.marketplace_vendors?.shop_name || null;
  } else {
    const shop = String(req.body?.shop || '').trim().toLowerCase();
    if (!shop) return res.status(400).json({ error: 'Say which shop you mean' });
    const { data: vendor } = await supabaseAdmin
      .from('marketplace_vendors')
      .select('id, shop_name')
      .eq('shop_slug', shop.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''))
      .maybeSingle();
    if (!vendor) return res.status(404).json({ error: 'No shop by that name' });
    vendorId = vendor.id;
    shopName = vendor.shop_name;
  }

  const { error } = await supabaseAdmin
    .from('marketplace_reports')
    .insert({
      vendor_id: vendorId,
      listing_id: listingId || null,
      reason,
      note,
      reporter_name: name.slice(0, 80) || null,
      reporter_contact: contact.slice(0, 120) || null,
      reporter_ip: ip || null
    });
  if (error) {
    console.error('Marketplace report error:', error);
    return res.status(500).json({ error: 'Your report was not sent. Try again.' });
  }

  res.json({ message: 'Thank you. Someone reads every report.', shop_name: shopName });
});

// ---------- One item, one stock: shops, orders and the POS showcase ----------

const marketOrderAttempts = new Map();

// Some doors (a shop's own orders) only need to know who holds the token, not
// which business they belong to, so this stops short of getCaller's profile.
async function tokenUser(req) {
  try {
    return await readTokenUser(req);
  } catch (error) {
    // Transient: say what failed, treat the caller as not signed in, and let the
    // client try again rather than taking every other till down with us.
    console.error('Could not read token for a request:', error && error.message);
    return null;
  }
}

async function readTokenUser(req) {
  if (req.tokenUser) return req.tokenUser;
  const token = getBearerToken(req);
  if (!token) return null;
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;
  req.tokenUser = user;
  return user;
}

async function vendorOfUser(userId) {
  try {
    return await readVendorOfUser(userId);
  } catch (error) {
    // Transient: say what failed, treat the caller as not signed in, and let the
    // client try again rather than taking every other till down with us.
    console.error('Could not read shop for a request:', error && error.message);
    return null;
  }
}

async function readVendorOfUser(userId) {
  const { data } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, user_id, business_id, shop_slug, shop_name, city, state, email, status, identity_status, created_at, plan, plan_expires_at')
    .eq('user_id', userId)
    .maybeSingle();
  return data || null;
}

async function organizationOfBusiness(businessId) {
  if (!businessId) return null;
  const { data } = await supabaseAdmin
    .from('organizations')
    .select('id, business_id')
    .eq('business_id', businessId)
    .limit(1)
    .maybeSingle();
  return data || null;
}

// The header of every product offers the same doors: the shop and the company
// this business runs, whichever login is holding the screen.
app.get('/api/pos/links', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.json({ shop: null, company: null });

  try {
    let businessId = null;
    const { data: org } = await supabaseAdmin
      .from('organizations')
      .select('business_id')
      .eq('id', caller.profile.organization_id)
      .maybeSingle();
    businessId = org?.business_id || null;

    let shop = null;
    let company = null;
    if (businessId) {
      const [shopRes, companyRes] = await Promise.all([
        supabaseAdmin
          .from('marketplace_vendors')
          .select('shop_slug, status')
          .eq('business_id', businessId)
          .maybeSingle(),
        supabaseAdmin
          .from('job_employers')
          .select('company_slug, status')
          .eq('business_id', businessId)
          .maybeSingle()
      ]);
      if (shopRes.data?.status === 'approved') shop = shopRes.data.shop_slug;
      if (companyRes.data?.status === 'approved') company = companyRes.data.company_slug;
    }
    if (!shop || !company) {
      // A login minted before businesses were linked still owns its own rows.
      const [ownShop, ownCompany] = await Promise.all([
        supabaseAdmin
          .from('marketplace_vendors')
          .select('shop_slug, status')
          .eq('user_id', caller.user.id)
          .maybeSingle(),
        supabaseAdmin
          .from('job_employers')
          .select('company_slug, status')
          .eq('user_id', caller.user.id)
          .maybeSingle()
      ]);
      if (!shop && ownShop.data?.status === 'approved') shop = ownShop.data.shop_slug;
      if (!company && ownCompany.data?.status === 'approved') company = ownCompany.data.company_slug;
    }
    res.json({ shop: shop || null, company: company || null });
  } catch (error) {
    console.error('POS links error:', error);
    res.json({ shop: null, company: null });
  }
});

/* Which KuikAR products the person holding a till screen belongs to.
   The till learns what its business runs on the other boards from /api/pos/links; what it cannot learn
   there is whether the particular member at the keyboard was added to those places, because the rosters
   live in tables a till must not read. So this door answers one question — what THIS login is on — and
   the header composes the Products panel out of the two answers.
   A back-office member runs the business, so the panel offers them every product the platform has. A
   till-only member was given the till and, at most, their name on a shop's or a company's roster, and
   that is exactly what they are offered: a product nobody added them to is not a door to show them.
   Nothing here grants anything. Each product still checks the sign-in on its own side, so a wrong row
   could point at a room but never open one. */
app.get('/api/pos/products', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.json({ runs: false, places: [], personal: false });

  const role = caller.profile?.role;
  const [{ data: places }, { data: account }] = await Promise.all([
    supabaseAdmin.rpc('kuikar_member_places_for', { p_user: caller.user.id }),
    supabaseAdmin.from('kuikar_accounts').select('id').eq('user_id', caller.user.id).maybeSingle()
  ]);

  res.json({
    runs: role === 'manager' || role === 'admin',
    // 'pos', 'market' and 'jobs' — the kinds of place this login's own name appears on.
    places: [...new Set((places || []).map(row => row.kind))],
    personal: Boolean(account)
  });
});

// The public face of KuikAR POS: the shops that also sell on the market, with
// what they sell. No sign-in and no personal data: an approved shop with at
// least one live listing is listed unless it flipped its own hide switch.
app.get('/api/pos/directory', async (req, res) => {
  const { data: vendors, error } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, shop_slug, shop_name, owner_name, city, state, category, description, logo_url, is_demo, hide_from_directory')
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .limit(120);
  if (error) {
    // The switch arrives with migration 029; before it is pasted every shop
    // is listed rather than the page returning nothing.
    const { data: legacy, error: legacyError } = await supabaseAdmin
      .from('marketplace_vendors')
      .select('id, shop_slug, shop_name, owner_name, city, state, category, description, logo_url, is_demo')
      .eq('status', 'approved')
      .order('created_at', { ascending: false })
      .limit(120);
    if (legacyError) return res.status(500).json({ error: 'The shops could not be read right now' });
    return res.json(await directoryRows(legacy || []));
  }
  res.json(await directoryRows((vendors || []).filter(v => !v.hide_from_directory)));
});

async function directoryRows(vendors) {
  const ids = vendors.map(v => v.id);
  let listings = [];
  if (ids.length) {
    const { data } = await supabaseAdmin
      .from('marketplace_listings')
      .select('id, vendor_id, title, kind, price, price_type, images, created_at')
      .in('vendor_id', ids)
      .eq('status', 'live')
      .order('created_at', { ascending: false });
    listings = data || [];
  }
  const byVendor = new Map();
  for (const row of listings) {
    if (!byVendor.has(row.vendor_id)) byVendor.set(row.vendor_id, []);
    byVendor.get(row.vendor_id).push(row);
  }
  return {
    shops: vendors
      .map(vendor => {
        const rows = byVendor.get(vendor.id) || [];
        return {
          id: vendor.id,
          slug: vendor.shop_slug,
          name: vendor.shop_name,
          owner_name: vendor.owner_name,
          city: vendor.city,
          state: vendor.state,
          category: vendor.category,
          description: vendor.description,
          logo_url: vendor.logo_url,
          is_demo: !!vendor.is_demo,
          listing_count: rows.length,
          sample_items: rows.slice(0, 3).map(row => ({
            id: row.id, title: row.title, price: row.price, price_type: row.price_type, image: (row.images || [])[0] || null
          }))
        };
      })
      // A shop that has sold out is still a shop, so nothing approved is hidden
      // here; the ones with something to buy right now simply lead the page.
      // Node's sort is stable, so the newest-first order from the database holds
      // inside each group.
      .sort((a, b) => Number(b.listing_count > 0) - Number(a.listing_count > 0))
  };
}

// Moving one add-on on one business. Two doors reach it — the till's own caller and the money
// host's sealed account — and both come through here, because the day a switch moves is the day
// its price starts or stops and a ledger written by only one of the doors would be a lie.
async function applyFeatureSwitch(organizationId, feature, add) {
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('id, enabled_features')
    .eq('id', organizationId)
    .maybeSingle();
  if (!org) return { status: 404, error: 'That business was not found' };

  const current = sanitizeFeatures(org.enabled_features);
  const has = current.includes(feature);
  // A repeated tap asks for the state the row is already in, so nothing is
  // written twice and the page still gets the live list back.
  if (add === has) return { features: current, changed: false };

  const wanted = add ? [...current, feature] : current.filter(f => f !== feature);
  const { data: saved, error } = await supabaseAdmin
    .from('organizations')
    .update({ enabled_features: sanitizeFeatures(wanted) })
    .eq('id', org.id)
    .select('enabled_features')
    .maybeSingle();
  if (error) return { status: 500, error: error.message };

  const features = sanitizeFeatures(saved?.enabled_features);
  // The day an add-on moved is the day its price starts and stops: written here so the
  // ledger holds the switch on the day it happened rather than whenever someone next
  // opens the bill.
  await countBillDay(org.id, { features });
  return { features, changed: features.includes(feature) === add };
}

// A word a person typed is not a feature key, and only an add-on may be switched here —
// the three workspace features are in every bill and have no price to move.
function addOnKey(raw) {
  const feature = String(raw || '').trim();
  return FEATURES[feature] && FEATURES[feature].group === 'addon' ? feature : '';
}

// Putting an inventory item on the global market (and taking it back off).
// The listing is the shop's, the stock is the terminal's; both point at the
// same items row so a sale on either side subtracts the same units.
app.post('/api/pos/publish', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Sign in to the business first' });
  if (!isManager(caller.profile)) {
    return res.status(403).json({ error: 'Only a manager or admin can put stock on the market' });
  }

  const itemId = req.body?.item_id;
  if (!isUuid(itemId)) return res.status(400).json({ error: 'No item in that request' });
  const sellOnline = req.body?.sell_online === true;

  const { data: item } = await supabaseAdmin
    .from('items')
    .select('id, name, price, image_url, organization_id, stock, sell_online, online_description')
    .eq('id', itemId)
    .eq('organization_id', caller.profile.organization_id)
    .maybeSingle();
  if (!item) return res.status(404).json({ error: 'That item is not in this business inventory' });

  // Stock and description are saved whether or not the listing goes live, so a
  // shop can prepare the row and publish it in one more tap.
  const stockInput = req.body?.stock;
  let stock = item.stock;
  if (stockInput === null || stockInput === '') stock = null;
  else if (stockInput !== undefined) {
    const parsed = Number(stockInput);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000000) {
      return res.status(400).json({ error: 'Stock has to be a whole number of units, or left blank' });
    }
    stock = parsed;
  }
  const description = req.body?.description !== undefined
    ? String(req.body.description || '').trim().slice(0, 4000)
    : (item.online_description || '');

  const patch = { stock, online_description: description || null };
  const { error: itemError } = await supabaseAdmin.from('items').update(patch).eq('id', item.id);
  if (itemError) return res.status(500).json({ error: itemError.message });

  const markOnline = async (on) => {
    const { error } = await supabaseAdmin.from('items').update({ sell_online: on }).eq('id', item.id);
    if (error) console.error('Sell-online flag error:', error);
  };

  const { data: listed } = await supabaseAdmin
    .from('marketplace_listings')
    .select('id, status, inventory_item_id')
    .eq('inventory_item_id', item.id)
    .maybeSingle();

  if (!sellOnline) {
    await markOnline(false);
    if (listed && listed.status === 'live') {
      await supabaseAdmin.from('marketplace_listings').update({ status: 'removed' }).eq('id', listed.id);
    }
    return res.json({ sell_online: false, listing_id: listed?.id || null, shop_slug: null });
  }

  // A shop is only required when something is actually going on the board, so
  // saving stock on an ordinary inventory row never fails for lack of a shop.
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('business_id')
    .eq('id', caller.profile.organization_id)
    .maybeSingle();
  const vendor = await vendorOfUser(caller.user.id)
    || (org?.business_id
      ? (await supabaseAdmin.from('marketplace_vendors').select('id, user_id, business_id, shop_slug, shop_name, city, state, status, identity_status').eq('business_id', org.business_id).maybeSingle()).data
      : null);
  if (!vendor) return res.status(400).json({ error: 'Open a market shop for this business first, then come back' });
  if (vendor.status !== 'approved') return res.status(400).json({ error: 'The market shop is not approved yet' });

  if (vendor.identity_status && !['verified', 'unknown'].includes(vendor.identity_status)) {
    // The item stays saved; the listing waits on the one identity check.
    return res.status(409).json({
      error: 'Finish the shop identity check before selling online. Your stock and description are saved.'
    });
  }
  if (!(Number(item.price) > 0)) {
    return res.status(400).json({ error: 'Give the item a price above zero before selling it online' });
  }

  const row = {
    vendor_id: vendor.id,
    inventory_item_id: item.id,
    title: String(item.name).slice(0, 120),
    description: description || 'Available from the shop counter.',
    kind: 'goods',
    condition: null,
    price_type: 'fixed',
    price: Number(item.price),
    city: vendor.city || null,
    state: vendor.state || null,
    images: item.image_url ? [item.image_url] : [],
    status: 'live',
    category_id: null
  };

  if (listed) {
    const { error } = await supabaseAdmin.from('marketplace_listings').update(row).eq('id', listed.id);
    if (error) return serverError(req, res, error);
    await markOnline(true);
    return res.json({ sell_online: true, listing_id: listed.id, shop_slug: vendor.shop_slug });
  }

  // A shop's 20-live cap applies here too; the message says so rather than
  // showing a database error.
  const { count } = await supabaseAdmin
    .from('marketplace_listings')
    .select('id', { count: 'exact', head: true })
    .eq('vendor_id', vendor.id)
    .eq('status', 'live');
  if ((count || 0) >= 20) {
    return res.status(400).json({ error: 'The shop already has 20 live listings. Take one down before publishing another.' });
  }

  const { data: created, error } = await supabaseAdmin
    .from('marketplace_listings')
    .insert({ ...row, views: 0 })
    .select('id')
    .single();
  if (error) return serverError(req, res, error);
  await markOnline(true);
  res.json({ sell_online: true, listing_id: created.id, shop_slug: vendor.shop_slug });
});

// Placing an order. The price and the stock are read here, never taken from
// the browser; a browser can only say which listing and how many.
app.post('/api/market/orders', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to place an order' });
  if (limited(marketOrderAttempts, user.id, 60 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'Several orders have been placed from here. Try again later.' });
  }

  const { data: account } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id, user_id, username, display_name')
    .eq('user_id', user.id)
    .maybeSingle();
  if (!account) return res.status(403).json({ error: 'A KuIKAR account is needed to place an order' });

  const requested = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!requested.length || requested.length > 20) {
    return res.status(400).json({ error: 'Add something to the order first' });
  }
  const wanted = new Map();
  for (const row of requested) {
    if (!isUuid(row?.listing_id)) return res.status(400).json({ error: 'One of the items is not a listing' });
    const quantity = Number(row.quantity || 1);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return res.status(400).json({ error: 'Each item needs a whole quantity between 1 and 99' });
    }
    wanted.set(row.listing_id, (wanted.get(row.listing_id) || 0) + quantity);
  }

  const fulfilment = req.body?.fulfilment === 'pickup' ? 'pickup' : 'delivery';
  const paymentMethod = ['on_delivery', 'transfer', 'paystack'].includes(req.body?.payment_method)
    ? req.body.payment_method
    : 'on_delivery';
  const name = String(req.body?.buyer_name || account.display_name || account.username).trim().slice(0, 80);
  // A buyer never has to leave a number: the shop answers inside KuikAR Market
  // chat. One is still stored when an older checkout page sends a usable number,
  // so a shop can call a buyer who chose to share it.
  const phone = String(req.body?.buyer_phone || '').trim().slice(0, 24);
  const address = String(req.body?.address || '').trim().slice(0, 300);
  const city = String(req.body?.city || '').trim().slice(0, 60);
  const state = String(req.body?.state || '').trim().slice(0, 60);
  const note = String(req.body?.note || '').trim().slice(0, 500);

  if (phone && !/^[0-9+()\s-]{7,24}$/.test(phone)) {
    return res.status(400).json({ error: 'That phone number does not look right' });
  }
  if (fulfilment === 'delivery' && address.length < 5) {
    return res.status(400).json({ error: 'Put the address the item should be delivered to' });
  }

  const { data: listings, error: listError } = await supabaseAdmin
    .from('marketplace_listings')
    .select('id, vendor_id, title, price, price_type, status, images, inventory_item_id, marketplace_vendors!inner ( id, user_id, shop_name, shop_slug, status, business_id )')
    .in('id', [...wanted.keys()]);
  if (listError) return res.status(500).json({ error: listError.message });

  const rows = listings || [];
  if (rows.length !== wanted.size) return res.status(404).json({ error: 'One of those listings is no longer on the board' });
  const vendor = rows[0].marketplace_vendors;
  if (!vendor || vendor.status !== 'approved') return res.status(400).json({ error: 'That shop is not taking orders' });
  if (rows.some(row => row.vendor_id !== rows[0].vendor_id)) {
    return res.status(400).json({ error: 'One order belongs to one shop. Order from the other shop separately.' });
  }
  for (const row of rows) {
    if (row.status !== 'live') return res.status(400).json({ error: `"${row.title}" is no longer available` });
    if (row.price_type !== 'fixed' || !(Number(row.price) > 0)) {
      return res.status(400).json({ error: `"${row.title}" has no fixed price to pay` });
    }
  }

  // Take the counted stock first, so two buyers cannot order the same last
  // unit; anything taken is put back if a later row or the insert fails.
  const taken = [];
  for (const row of rows) {
    if (!row.inventory_item_id) continue;
    const { data: ok, error: stockError } = await supabaseAdmin
      .rpc('market_take_stock', { p_item: row.inventory_item_id, p_qty: wanted.get(row.id) });
    if (stockError) {
      await restock(taken);
      console.error('Stock take error:', stockError);
      return res.status(500).json({ error: 'Stock could not be reserved. Try again.' });
    }
    if (!ok) {
      await restock(taken);
      return res.status(409).json({ error: `"${row.title}" does not have that many left` });
    }
    taken.push({ item_id: row.inventory_item_id, quantity: wanted.get(row.id) });
  }

  const org = await organizationOfBusiness(vendor.business_id);
  const subtotal = rows.reduce((sum, row) => sum + Number(row.price) * wanted.get(row.id), 0);
  const code = `MK-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const { data: order, error: orderError } = await supabaseAdmin
    .from('market_orders')
    .insert({
      code,
      vendor_id: vendor.id,
      organization_id: org?.id || null,
      buyer_user_id: user.id,
      buyer_name: name,
      buyer_phone: phone,
      buyer_email: user.email || null,
      fulfilment,
      address: fulfilment === 'delivery' ? address : null,
      city: city || null,
      state: state || null,
      delivery_note: note || null,
      payment_method: paymentMethod,
      payment_status: 'unpaid',
      status: 'placed',
      subtotal: Number(subtotal.toFixed(2))
    })
    .select('id, code')
    .single();
  if (orderError) {
    await restock(taken);
    console.error('Order insert error:', orderError);
    return res.status(500).json({ error: 'That order could not be saved. Try again.' });
  }

  const { error: itemsError } = await supabaseAdmin.from('market_order_items').insert(rows.map(row => ({
    order_id: order.id,
    listing_id: row.id,
    item_id: row.inventory_item_id || null,
    title: row.title,
    price: Number(row.price),
    quantity: wanted.get(row.id),
    image_url: (row.images || [])[0] || null
  })));
  if (itemsError) {
    await supabaseAdmin.from('market_orders').delete().eq('id', order.id);
    await restock(taken);
    console.error('Order items error:', itemsError);
    return res.status(500).json({ error: 'That order could not be saved. Try again.' });
  }

  /* Both rows are in, which is the first moment there is anything worth witnessing: an order
     without its lines seals almost nothing. The database takes the seal over the stored rows
     (064) and stamps the reference onto the order, so the buyer leaves this screen holding a
     code the shop can produce again a year later from its own ledger. A null means nothing was
     sealed — the order stands, and no confirmation may cite a proof that is not there. */
  const { data: sealed } = await supabaseAdmin.rpc('kuikar_seal_order', { p_order: order.id });

  /* The shop hears first. An order nobody answers is a lost sale, and a shop owner who is
     not sitting on their dashboard has no reason to know one arrived — so the bell and,
     where mail is switched on, a line in their inbox. */
  await noticeOrder(order.id, 'placed');
  mailPerson(vendor.user_id, `New order ${order.code} for ${vendor.shop_name}`,
    `${name} ordered from ${vendor.shop_name} for ₦${Number(subtotal).toLocaleString('en-NG')} (${fulfilment}).\n\n`
    + `Answer it in your shop: ${MARKET_URL}/vendor/orders\n\n`
    + `KuikAR holds no money for this order — you and the buyer settle it between you.`);

  res.json({
    order: { id: order.id, code: order.code, subtotal: Number(subtotal.toFixed(2)), proof: sealed || null },
    shop: { name: vendor.shop_name, slug: vendor.shop_slug }
  });
});

async function restock(rows) {
  for (const row of rows) {
    try {
      await supabaseAdmin.rpc('market_return_stock', { p_item: row.item_id, p_qty: row.quantity });
    } catch (error) {
      console.error('Stock return error:', error);
    }
  }
}

/* Migration 057 keeps the wording of every notice in the database, so the till, the board and
   the console cannot tell one event three different ways, and so a notice raised by a retrying
   button is one notice. Nothing in here may break the work it announces: an alert that could
   not be written is a line in the log, because the order, the payment or the approval already
   happened and the inbox is only its echo. */
async function raiseNotice(rpc, args, what) {
  try {
    const { error } = await supabaseAdmin.rpc(rpc, args);
    if (error) console.error(`Notice not raised (${what}):`, error.message);
  } catch (error) {
    console.error(`Notice not raised (${what}):`, error?.message || error);
  }
}

const noticeOrder = (id, event, actor = null) =>
  raiseNotice('market_order_notice', { p_order: id, p_event: event, p_actor: actor }, `order ${event}`);
const noticePlan = (vendorId) =>
  raiseNotice('market_plan_notice', { p_vendor: vendorId }, 'plan');
const noticeShop = (vendorId, event, note = '') =>
  raiseNotice('market_shop_notice', { p_vendor: vendorId, p_event: event, p_note: note }, `shop ${event}`);
const noticeListing = (listingId, event, note = '') =>
  raiseNotice('market_listing_notice', { p_listing: listingId, p_event: event, p_note: note }, `listing ${event}`);
const noticeCompany = (companyId, event, note = '') =>
  raiseNotice('market_company_notice', { p_company: companyId, p_event: event, p_note: note }, `company ${event}`);
const noticeApplication = (employerId, title, applicant) =>
  raiseNotice('market_application_notice',
    { p_employer: employerId, p_posting: String(title || '').slice(0, 80), p_applicant: String(applicant || '').slice(0, 60) },
    'application');
const noticeBill = (to, org, name, state, amount, period, key) =>
  raiseNotice('market_bill_notice',
    { p_to: to, p_org: org, p_name: name, p_state: state, p_amount: amount, p_period: period, p_key: key },
    `bill ${state}`);

/* A bill is computed on every till load, so "tell the owner" needs a memory or one warning
   turns into hundreds. The key is the window and the state, held for the life of the process:
   a restart can write the same line twice, and the database's own unique key absorbs that. */
const billNews = new Set();
function claimBillNews(orgId, state, windowStart) {
  if (!orgId || !windowStart) return false;
  const key = `${orgId}:${state}:${utcDay(windowStart).toISOString().slice(0, 7)}`;
  if (billNews.has(key)) return false;
  billNews.add(key);
  return true;
}
const billWindowDay = (day) => utcDay(day).toISOString().slice(0, 10);
const billWindowMonth = (day) => utcDay(day).toLocaleDateString('en-NG', { month: 'long', year: 'numeric' });

/* The bell only reaches a person who is already looking at a KuikAR page. An email is the same
   news for the shop owner checking their phone between customers, so the weighty events — money
   and a shop's standing — are mirrored. Chat is not: a buyer who sends five messages would send
   five emails, while the bell already counts them. Nothing here is awaited by the caller, and a
   mailbox KuikAR cannot find is simply no mail. */
async function mailPerson(userId, subject, text) {
  if (!userId || !mailConfigured()) return;
  try {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
    const to = data?.user?.email;
    if (!to) return;
    const sent = await sendMail({ to, subject, text });
    if (sent && sent.ok === false) console.error('Notice mail refused:', sent.error);
  } catch { /* no address, no send */ }
}

async function ordersWithItems(orders) {
  if (!orders.length) return [];
  const { data: items } = await supabaseAdmin
    .from('market_order_items')
    .select('order_id, title, price, quantity, image_url, listing_id')
    .in('order_id', orders.map(o => o.id));
  const byOrder = new Map();
  for (const row of items || []) {
    if (!byOrder.has(row.order_id)) byOrder.set(row.order_id, []);
    byOrder.get(row.order_id).push(row);
  }
  return orders.map(order => ({ ...order, items: byOrder.get(order.id) || [] }));
}

app.get('/api/market/orders', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to see your orders' });
  const { data, error } = await supabaseAdmin
    .from('market_orders')
    .select('id, code, status, payment_status, payment_method, fulfilment, subtotal, address, city, state, created_at, proof_code, vendor_id, marketplace_vendors ( shop_name, shop_slug )')
    .eq('buyer_user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) return res.status(500).json({ error: 'Your orders could not be read' });
  res.json({ orders: await ordersWithItems(data || []) });
});

app.post('/api/market/orders/:id/cancel', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in first' });
  const { data: order } = await supabaseAdmin
    .from('market_orders')
    .select('id, code, status, buyer_user_id')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!order || order.buyer_user_id !== user.id) return res.status(404).json({ error: 'No order by that number' });
  if (order.status !== 'placed') {
    return res.status(400).json({ error: 'The shop has already answered this order. Ask them directly to cancel it.' });
  }
  await cancelOrder(order, user.id);
  res.json({ message: 'Order cancelled' });
});

app.post('/api/market/orders/:id/receipt', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in first' });
  const url = String(req.body?.url || '');
  if (!/^https:\/\//.test(url) || url.length > 500) return res.status(400).json({ error: 'That receipt link is not right' });
  const { data: order } = await supabaseAdmin
    .from('market_orders')
    .select('id, buyer_user_id, payment_method, status')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!order || order.buyer_user_id !== user.id) return res.status(404).json({ error: 'No order by that number' });
  if (order.status === 'cancelled' || order.status === 'completed') {
    return res.status(400).json({ error: 'This order is already settled' });
  }
  const { error } = await supabaseAdmin
    .from('market_orders')
    .update({ transfer_receipt_url: url, payment_status: 'receipt_sent', payment_method: 'transfer', updated_at: new Date().toISOString() })
    .eq('id', order.id);
  if (error) return serverError(req, res, error);
  await noticeOrder(order.id, 'receipt');
  res.json({ message: 'Receipt sent to the shop' });
});

// Ends a placed order and returns its counted stock. Used by the buyer and by
// the shop, so the restock rule lives in one place.
async function cancelOrder(order, actor = null) {
  // Cancelling hands stock back, so it may only happen once. The row moves to
  // cancelled and only the request that wins that race restocks: a buyer and a
  // platform admin cancelling together would otherwise give back the goods twice.
  const { data: moved } = await supabaseAdmin
    .from('market_orders')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', order.id)
    .neq('status', 'cancelled')
    .select('id');
  if (!moved || !moved.length) return false;

  const { data: items } = await supabaseAdmin
    .from('market_order_items')
    .select('item_id, quantity')
    .eq('order_id', order.id);
  await restock((items || []).filter(row => row.item_id));
  // The other side loses an order they may have already prepared, and only this
  // function knows who ended it, so the notice belongs here rather than at each door.
  await noticeOrder(order.id, 'cancelled', actor);
  return true;
}

const SELLER_ACTIONS = {
  confirm: { status: 'confirmed', word: 'Order confirmed' },
  ready: { status: 'ready', word: 'Marked ready for pickup or delivery' },
  complete: { status: 'completed', word: 'Order completed' }
};

app.get('/api/market/vendor/orders', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to your shop first' });
  const vendor = await vendorOfUser(user.id);
  if (!vendor) return res.status(403).json({ error: 'This login does not run a shop' });
  const { data, error } = await supabaseAdmin
    .from('market_orders')
    .select('id, code, status, payment_status, payment_method, fulfilment, subtotal, address, city, state, delivery_note, buyer_name, buyer_phone, transfer_receipt_url, created_at, proof_code')
    .eq('vendor_id', vendor.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return res.status(500).json({ error: 'Orders could not be read' });
  res.json({ orders: await ordersWithItems(data || []), shop: { name: vendor.shop_name, slug: vendor.shop_slug } });
});

app.post('/api/market/vendor/orders/:id', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to your shop first' });
  const vendor = await vendorOfUser(user.id);
  if (!vendor) return res.status(403).json({ error: 'This login does not run a shop' });

  const { data: order } = await supabaseAdmin
    .from('market_orders')
    .select('id, code, status, payment_status, organization_id, vendor_id, subtotal, payment_method, fulfilment')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!order || order.vendor_id !== vendor.id) return res.status(404).json({ error: 'No order by that number' });

  const action = String(req.body?.action || '');
  if (action === 'cancel') {
    if (order.status === 'completed' || order.status === 'cancelled') {
      return res.status(400).json({ error: 'This order is already closed' });
    }
    await cancelOrder(order, user.id);
    return res.json({ message: 'Order cancelled and stock returned' });
  }
  if (action === 'paid') {
    if (order.status === 'cancelled') return res.status(400).json({ error: 'This order was cancelled' });
    await supabaseAdmin
      .from('market_orders')
      .update({ payment_status: 'paid', updated_at: new Date().toISOString() })
      .eq('id', order.id);
    await noticeOrder(order.id, 'paid');
    return res.json({ message: 'Marked paid' });
  }

  const step = SELLER_ACTIONS[action];
  if (!step) return res.status(400).json({ error: 'That is not something this shop can do' });
  if (order.status === 'cancelled') return res.status(400).json({ error: 'This order was cancelled' });
  if (order.status === 'completed') return res.status(400).json({ error: 'This order is already completed' });

  const { data: moved } = await supabaseAdmin
    .from('market_orders')
    .update({ status: step.status, updated_at: new Date().toISOString() })
    .eq('id', order.id)
    .eq('status', order.status)
    .select('id');

  // Two taps on "sold" arrive as two requests that both read the same status. Only
  // the one that actually moves the row may write the sale and touch stock.
  if (!moved || !moved.length) {
    return res.status(409).json({ error: 'That order had already moved on. Reload the list.' });
  }

  // The buyer is waiting on exactly this — whether the shop said yes.
  await noticeOrder(order.id, step.status);

  // A completed order is a sale in the business's own ledger, so the terminal
  // dashboard and analytics count what the market sold without a second report.
  if (step.status === 'completed' && order.organization_id) {
    const { data: lines } = await supabaseAdmin
      .from('market_order_items')
      .select('title, price, quantity')
      .eq('order_id', order.id);
    const method = order.payment_method === 'transfer' ? 'Transfer'
      : order.payment_method === 'paystack' ? 'Card' : 'Cash';
    const { error: saleError } = await supabaseAdmin.from('sales').insert([{
      attendant_name: 'KuikAR Market',
      total_amount: Number(order.subtotal),
      items: (lines || []).map(line => ({
        name: line.title,
        quantity: line.quantity,
        price: Number(line.price)
      })),
      organization_id: order.organization_id,
      payment_method: method,
      // The shop already pays a plan for this money, so the till's turnover charge must
      // be able to see it came off the board rather than the counter. Migration 060.
      source: 'market',
      payment_note: `Market order ${order.code}`
    }]);
    if (saleError) console.error('Market sale ledger error:', saleError);
  }
  res.json({ message: step.word });
});

// ---------- Market plans: prepaid months at one console-set price ----------
// A plan is bought the way a bill is settled: Paystack is asked what actually
// happened, and a unique reference makes a refreshed callback harmless. There
// is no webhook and no scheduler — expiry is a comparison, so nothing has to
// run at midnight for a shop to fall back to Free.

const planCheckouts = new Map();
const PLAN_MONTHS = [1, 3, 6, 12];

// ---------- Listing video: one signed request per read or write ----------
// Hand-rolled SigV4 because the backend has no AWS SDK and does not need one:
// a presigned URL is one canonical request and one HMAC chain. R2 speaks S3
// with region 'auto', and a presigned URL carries UNSIGNED-PAYLOAD.
function r2SignedUrl(method, key, expiresSeconds) {
  const host = `${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/auto/s3/aws4_request`;
  const path = '/' + [R2_BUCKET, ...key.split('/')].map(encodeURIComponent).join('/');

  const query = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${R2_ACCESS_KEY_ID}/${scope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSeconds)],
    ['X-Amz-SignedHeaders', 'host']
  ]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join('&');

  // The method here must be the method the browser or the proxy will send.
  const canonicalRequest = [
    method,
    path,
    query,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    crypto.createHash('sha256').update(canonicalRequest).digest('hex')
  ].join('\n');

  const hmac = (value, secret) => crypto.createHmac('sha256', secret).update(value).digest();
  const signingKey = hmac('aws4_request', hmac('s3', hmac('auto', hmac(dateStamp, `AWS4${R2_SECRET_ACCESS_KEY}`))));
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  return `https://${host}${path}?${query}&X-Amz-Signature=${signature}`;
}

// What a listing stores as its video address. Keys always begin with
// market-video/<vendor>, and that prefix is the route, not repeated in it.
function videoPublicUrl(key) {
  if (R2_PUBLIC_OK) return `${R2_PUBLIC_BASE}/${key}`;
  return `${PUBLIC_API_BASE}/market/video/${key.replace(/^market-video\//, '')}`;
}

function r2SignPut(key, expiresSeconds = 600) {
  return {
    upload_url: r2SignedUrl('PUT', key, expiresSeconds),
    public_url: videoPublicUrl(key),
    expires_in: expiresSeconds
  };
}

const videoUploads = new Map();

// Calendar months with the day clamped, so 31 January plus one month is the
// last day of February rather than a leap into March.
function addPlanMonths(base, months) {
  const start = new Date(base);
  const day = start.getDate();
  start.setDate(1);
  start.setMonth(start.getMonth() + months);
  const lastDay = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  start.setDate(Math.min(day, lastDay));
  return start;
}

// Everything a shop needs to know about its own standing, in one answer, so the plan page, the listing
// form and the pay host cannot disagree about what a tier buys. `photos` and `videos` are what this shop
// may attach right now; `tiers` is the price list it can move to.
// A Free shop posts for its first week, then once more only if it posted nothing in it. The week runs from the
// later of the day the shop opened and the day its paid months ended, so a plan that expires falls back into
// this rule with a week of its own rather than meeting a deadline it was never given. Migration 055 refuses the
// write; these figures only let the shop read the same thing first. No marks means no window said: until that
// file has run a shop is not shown a limit the database is not keeping.
function freeWindowFacts(vendor) {
  if (!vendor || !('last_post_at' in vendor)) {
    return { free_closes_at: null, free_days_left: null, free_posted: false };
  }
  const opened = Date.parse(vendor.created_at || '');
  const lapsed = Date.parse(vendor.plan_expires_at || '');
  let startsAt = Number.isFinite(opened) ? opened : null;
  if (Number.isFinite(lapsed) && lapsed < Date.now() && (!startsAt || lapsed > startsAt)) startsAt = lapsed;
  const closesAt = startsAt === null ? null : startsAt + FREE_POST_DAYS * 86400000;
  const posted = Date.parse(vendor.last_post_at || '');
  return {
    free_closes_at: closesAt ? new Date(closesAt).toISOString() : null,
    free_days_left: closesAt ? Math.max(0, Math.ceil((closesAt - Date.now()) / 86400000)) : null,
    free_posted: Number.isFinite(posted) && startsAt !== null && posted >= startsAt
  };
}

function planFacts(vendor, settings) {
  const word = effectivePlan(vendor);
  const allowance = MARKET_PLANS[word];
  return {
    plan: word,
    name: allowance.name,
    plan_bought: MARKET_PLANS[vendor?.plan] ? vendor.plan : 'free',
    active: word !== 'free',
    expires_at: vendor?.plan_expires_at || null,
    photos: allowance.photos,
    videos: allowance.videos,
    clean: !!allowance.clean,
    install: !!allowance.install,
    marketed: !!allowance.marketed,
    ...freeWindowFacts(vendor),
    tiers: Object.entries(MARKET_PLANS).map(([tier, plan]) => ({
      word: tier,
      name: plan.name,
      photos: plan.photos,
      videos: plan.videos,
      clean: !!plan.clean,
      install: !!plan.install,
      marketed: !!plan.marketed,
      monthly: tier === 'free' ? 0 : planPrice(tier, settings)
    })),
    months: PLAN_MONTHS,
    video: videoFacts(),
    currency: 'NGN'
  };
}

app.get('/api/market/plan', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to your shop first' });
  const vendor = await vendorOfUser(user.id);
  if (!vendor) return res.status(403).json({ error: 'This login does not run a shop' });

  // A payment that settled while nobody was watching is found here, so the shop is shown the plan
  // it bought rather than the plan it is still recorded on. Nothing else in the product asks.
  const collected = await collectPaidPlans(vendor).catch(() => null);
  const settings = await getPlatformSettings();
  const { data: payments, error } = await supabaseAdmin
    .from('market_plan_payments')
    .select('id, months, amount, tier, source, paid_at, reference')
    .eq('vendor_id', vendor.id)
    .order('paid_at', { ascending: false })
    .limit(8);
  if (error) return serverError(req, res, error);
  // Read apart from the shop row because until 055 has run the column is not there, and a shop must still see
  // its plan.
  const { data: marks } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('last_post_at')
    .eq('id', vendor.id)
    .maybeSingle();
  const facts = collected?.facts || planFacts(vendor, settings);
  /* The plan page is where a shop looks to ask where it stands, so it is also where the clock
     gets to answer: "ends in 3 days" and "has ended" are written the first time anyone asks
     after that day arrives, which is why nothing has to run at midnight for a shop to hear it. */
  await noticePlan(vendor.id);
  res.json({ ...facts, ...freeWindowFacts({ ...vendor, ...(marks || {}) }), payments: payments || [] });
});

app.post('/api/market/plan/initialize', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to your shop first' });
  const vendor = await vendorOfUser(user.id);
  if (!vendor) return res.status(403).json({ error: 'This login does not run a shop' });
  if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ error: 'Card payment is not switched on here yet' });

  const months = Number(req.body?.months);
  if (!Number.isInteger(months) || !PLAN_MONTHS.includes(months)) {
    return res.status(400).json({ error: 'Choose 1, 3, 6 or 12 months' });
  }
  // Free is not bought, and a word the price list does not know must not reach the gateway.
  const tier = String(req.body?.tier || 'regular');
  if (!MARKET_PRICE_COLUMN[tier]) {
    return res.status(400).json({ error: 'Choose the Regular or the Pro plan' });
  }
  if (limited(planCheckouts, vendor.id, 10 * 60 * 1000, 6)) {
    return res.status(429).json({ error: 'Too many checkout attempts. Try again in a few minutes.' });
  }

  try {
    const settings = await getPlatformSettings();
    const unitPrice = planPrice(tier, settings);
    const amount = unitPrice * months;
    // The shop's own contact address when it looks like one, otherwise the
    // login handle — Paystack prints whichever it gets on the checkout page.
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(vendor.email || '') ? vendor.email : user.email;

    const paystackResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email,
        amount: amount * 100, // Paystack counts kobo
        callback_url: `${MARKET_URL}/dashboard/plan`,
        metadata: {
          /* `market_pro` names a market plan purchase, not the Pro tier — it was written before the plan
             split in two, and a checkout that is already sitting with a payer carries this word. The tier
             travels beside it. */
          kind: 'market_pro',
          tier,
          vendor_id: vendor.id,
          months,
          unit_price: unitPrice,
          amount,
          custom_fields: [
            { display_name: 'Shop', variable_name: 'shop', value: vendor.shop_name },
            { display_name: 'Plan', variable_name: 'plan', value: MARKET_PLANS[tier].name },
            { display_name: 'Months', variable_name: 'months', value: String(months) }
          ]
        }
      })
    });

    const paystackData = await paystackResponse.json();
    if (!paystackResponse.ok) {
      // A refusal from the gateway is not our fault and not retryable, so it must not
      // wear the generic 500: the payer needs the sentence Paystack actually answered.
      return res.status(502).json({ error: `Card payment was refused: ${paystackData.message || 'Paystack did not accept this request'}` });
    }

    res.json({
      authorization_url: paystackData.data.authorization_url,
      reference: paystackData.data.reference,
      amount,
      months,
      tier
    });
  } catch (error) {
    console.error('Market plan initialize error:', error);
    return serverError(req, res, error);
  }
});

/* Credit one proven Paystack transaction to a shop's plan. Two doors use it: the payer's browser
   coming back from the checkout, and the collector that asks Paystack what settled when nobody came
   back. The unique reference on the receipt table (038) is what makes a second attempt at the same
   payment a repeat rather than a longer plan. */
async function creditPlanPurchase(vendor, tx) {
  const metadata = tx.metadata || {};
  const reference = String(tx.reference || '').trim();
  if (!reference || reference.length > 120) return { error: 'That payment reference is missing' };
  if (metadata.kind !== 'market_pro' || metadata.vendor_id !== vendor.id) {
    return { error: 'That payment is not for this shop' };
  }
  const months = Number(metadata.months);
  const amount = Number(metadata.amount);
  if (!PLAN_MONTHS.includes(months) || !Number.isInteger(amount) || amount <= 0) {
    return { error: 'That payment does not describe a plan' };
  }
  /* A checkout opened before the plan split in two carries no tier, and every one of those was the ₦900
     plan, which is now called Regular. Anything else the price list does not know is refused rather than
     guessed at. */
  const tier = metadata.tier === undefined ? 'regular' : String(metadata.tier);
  if (!MARKET_PRICE_COLUMN[tier]) return { error: 'That payment names a plan this board does not sell' };
  if (tx.currency && tx.currency !== 'NGN') return { error: 'That payment was not in naira' };
  /* The price the payer saw is the price that counts: a console change while a checkout sat open must not
     make their payment look short. And a payer who carries the gateway fee is charged MORE than the plan
     costs — a ₦900 month settled as ₦913.71 over a bank transfer — so the number the checkout asked for is
     matched against `requested_amount` and the charge only has to cover it. Comparing the charge to the
     plan refused a payment that had succeeded and left the shop free with the money sitting here. */
  const asked = Number(tx.requested_amount ?? tx.amount);
  if (asked !== amount * 100 || Number(tx.amount) < amount * 100) {
    return { error: 'The amount paid does not match the plan' };
  }

  const settings = await getPlatformSettings();
  const { error: recordError } = await supabaseAdmin
    .from('market_plan_payments')
    .insert({
      vendor_id: vendor.id,
      months,
      amount,
      tier,
      reference,
      source: 'paystack',
      paid_at: tx.paid_at || new Date().toISOString()
    });
  if (recordError && recordError.code !== '23505') return { failed: recordError };

  // Read the shop back rather than trusting the row either door came in with, because a payment
  // found by the collector can be days older than anything this request has seen.
  const { data: fresh } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, user_id, plan, plan_expires_at')
    .eq('id', vendor.id)
    .maybeSingle();
  const row = fresh || vendor;
  if (!recordError) {
    // A renewal stacks on whatever is left, never on today, so buying early loses no days.
    const held = effectivePlan(row);
    /* Months bought for a cheaper plan while a dearer one is still running do not cancel the dearer one:
       the shop keeps the higher word and the time simply gets longer. Nothing here can take away paid
       room, which is the only way a payer and a reader can agree on it. */
    const word = PLAN_RANK[tier] >= PLAN_RANK[held] ? tier : held;
    const base = held !== 'free' ? new Date(row.plan_expires_at) : new Date();
    const expiry = addPlanMonths(base, months);
    const { error: updateError } = await supabaseAdmin
      .from('marketplace_vendors')
      .update({ plan: word, plan_expires_at: expiry.toISOString() })
      .eq('id', vendor.id);
    if (updateError) {
      // The receipt cannot outlive the plan it paid for.
      await supabaseAdmin.from('market_plan_payments').delete().eq('reference', reference);
      return { failed: updateError };
    }
    /* The money only ever arrives by the payer noticing a card on their own screen, so a
       receipt nobody reads is a renewal that looks like it failed. Say it in both places. */
    await noticePlan(vendor.id);
    mailPerson(row.user_id, `${MARKET_PLANS[word].name} is on your shop until ${expiry.toDateString()}`,
      `Payment ${reference} is credited.\n\n`
      + `Plan: ${MARKET_PLANS[word].name}\nRuns to: ${expiry.toDateString()}\n`
      + `Manage it here: ${MARKET_URL}/vendor/plans\n\nKuikAR`);
    return {
      message: `${MARKET_PLANS[word].name} is on this shop until ${expiry.toDateString()}.`,
      facts: planFacts({ ...row, plan: word, plan_expires_at: expiry.toISOString() }, settings)
    };
  }

  // A reference already credited: answer with the current truth rather than extending twice.
  return {
    message: 'That payment is already on your plan.',
    facts: planFacts(row, settings),
    repeated: true
  };
}

app.post('/api/market/plan/verify', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to your shop first' });
  const vendor = await vendorOfUser(user.id);
  if (!vendor) return res.status(403).json({ error: 'This login does not run a shop' });
  if (!PAYSTACK_SECRET_KEY) return res.status(503).json({ error: 'Card payment is not switched on here yet' });

  const reference = String(req.body?.reference || '').trim();
  if (!reference || reference.length > 120) {
    return res.status(400).json({ error: 'That payment reference is missing' });
  }

  try {
    let tx;
    try {
      tx = await paystackVerifyTx(reference);
    } catch (error) {
      return res.status(400).json({ error: error.message || 'That payment could not be checked' });
    }

    if (tx?.status !== 'success') {
      return res.status(400).json({ error: 'That payment has not gone through', status: tx?.status || 'unknown' });
    }

    const result = await creditPlanPurchase(vendor, tx);
    if (result.error) return res.status(400).json({ error: result.error });
    if (result.failed) return serverError(req, res, result.failed);
    res.json({ message: result.message, ...result.facts });
  } catch (error) {
    console.error('Market plan verify error:', error);
    return serverError(req, res, error);
  }
});

// Ask Paystack itself what became of one reference. The list endpoint is a summary; this
// is the record, and nothing is credited from anything less.
async function paystackVerifyTx(reference, timeoutMs = 10000) {
  const verifyResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { 'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`, 'Accept': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const verified = await verifyResponse.json().catch(() => null);
  if (!verifyResponse.ok) {
    throw new Error(verified?.message || `Paystack verify answered ${verifyResponse.status}`);
  }
  return verified?.data;
}

/* A shop plan is collected the way a bill is, for the same reason: the payer's browser coming back
   from Paystack is one door, and a payer who pays on a phone then never opens that tab again leaves
   no door at all. The money is taken and nothing on this side knows. The list of settled
   transactions is the other door.
   It runs on the shop's own plan read, at a rate, and only ever credits what Paystack says was
   actually paid for that shop — a reference already on the receipt table is skipped, so this can
   be asked as often as the page is opened. */
const lastPlanCollectedAt = new Map();

async function collectPaidPlans(vendor) {
  if (!vendor?.id || !paystackReadable()) return null;
  const last = lastPlanCollectedAt.get(vendor.id) || 0;
  if (Date.now() - last < COLLECT_EVERY_MS) return null;
  lastPlanCollectedAt.set(vendor.id, Date.now());

  const found = await listSettled({
    match: tx => Boolean(tx?.reference)
        && tx?.metadata?.kind === 'market_pro'
        && tx.metadata.vendor_id === vendor.id,
    since: Date.now() - COLLECT_LOOKBACK_DAYS * 86400000
  });
  if (!found.ok) {
    // A read that failed leaves the plan exactly as it was and is tried again on the next look.
    console.warn(`Plan collection for ${vendor.shop_slug || vendor.id} failed: ${found.reason}`);
    return null;
  }
  if (!found.rows.length) return null;

  const { data: recorded } = await supabaseAdmin
    .from('market_plan_payments')
    .select('reference')
    .eq('vendor_id', vendor.id)
    .limit(200);
  const known = new Set((recorded || []).map(row => row.reference).filter(Boolean));

  let credited = null;
  for (const candidate of found.rows) {
    if (known.has(candidate.reference)) continue;
    let tx;
    try {
      tx = await paystackVerifyTx(candidate.reference, 8000);
    } catch (error) {
      console.error(`Plan collection could not verify ${candidate.reference}:`, error && error.message);
      continue;
    }
    if (tx?.status !== 'success') continue;
    try {
      const result = await creditPlanPurchase(vendor, tx);
      if (result.failed) console.error(`Plan collection could not credit ${candidate.reference}:`, result.failed.message);
      else if (result.error) console.warn(`Plan collection refused ${candidate.reference}: ${result.error}`);
      else credited = result;
    } catch (error) {
      console.error(`Plan collection errored on ${candidate.reference}:`, error && error.message);
    }
  }
  return credited;
}

// One signed PUT per video. The shop never names itself: the vendor is read
// from the bearer token, and only a paid plan gets a signature. The size and
// length the form promised are re-checked here, so a doctored form cannot ask for
// a bigger allowance than the product states. How many clips one listing may carry
// is not decided here — that needs the listing, and 054's trigger is where it binds.
app.post('/api/market/video/sign', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to your shop first' });
  const vendor = await vendorOfUser(user.id);
  if (!vendor) return res.status(403).json({ error: 'This login does not run a shop' });
  if (!R2_CONFIGURED) return res.status(503).json({ error: 'Listing video is not switched on here yet' });
  if (effectivePlan(vendor) === 'free') {
    return res.status(403).json({ error: 'Video comes with Regular or Pro — your plan page can turn it on.' });
  }

  const type = String(req.body?.type || '').toLowerCase();
  const ext = MARKET_VIDEO_TYPES[type];
  const size = Number(req.body?.size);
  const seconds = Math.round(Number(req.body?.seconds));

  if (!ext) return res.status(400).json({ error: 'Use an MP4, WebM or MOV video' });
  if (!Number.isFinite(size) || size <= 0 || size > MARKET_VIDEO_MAX_MB * 1024 * 1024) {
    return res.status(400).json({ error: `A video can be up to ${MARKET_VIDEO_MAX_MB} MB` });
  }
  // One second of slack for what a browser measures from metadata.
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > MARKET_VIDEO_MAX_SECONDS + 1) {
    return res.status(400).json({ error: `A video can be up to ${MARKET_VIDEO_MAX_SECONDS} seconds` });
  }
  if (limited(videoUploads, vendor.id, 60 * 1000, 6)) {
    return res.status(429).json({ error: 'Too many video uploads in a minute. Try again shortly.' });
  }

  const key = `market-video/${vendor.id}/${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
  const word = effectivePlan(vendor);
  res.json({ ...r2SignPut(key), key, seconds, videos: MARKET_PLANS[word].videos, ...videoFacts() });
});

// A listing video a buyer can actually play. Rows saved while R2_PUBLIC_BASE
// pointed at the bucket's S3 host carry an address that refuses an unsigned
// read, so playback also has this door. It answers with a short-lived signed
// redirect rather than streaming the bytes itself: the clip then comes
// straight from Cloudflare's storage edge, with Range and seeking handled
// there, and this backend is never in the path of a 30 MB download. The key is
// never reused, so each answer can be cached briefly.
const VIDEO_ROUTE_OWNER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIDEO_ROUTE_FILE = /^[a-z0-9]+-[a-f0-9]+\.(mp4|m4v|webm|mov)$/i;

app.get('/api/market/video/:vendorId/:file', (req, res) => {
  if (!R2_CONFIGURED) return res.status(503).json({ error: 'Listing video is not switched on here yet' });
  if (!VIDEO_ROUTE_OWNER.test(req.params.vendorId) || !VIDEO_ROUTE_FILE.test(req.params.file)) {
    return res.status(404).json({ error: 'No such video' });
  }
  const key = `market-video/${req.params.vendorId}/${req.params.file}`;
  // Six hours outlasts a 60-second clip many times over, even paused.
  res.setHeader('cache-control', 'public, max-age=300');
  res.redirect(302, r2SignedUrl('GET', key, 6 * 3600));
});

// A replaced or withdrawn clip should not sit in the bucket for ever. The shop
// may only delete inside its own folder: the vendor comes from the bearer
// token, never from the address.
app.delete('/api/market/video/:vendorId/:file', async (req, res) => {
  const user = await tokenUser(req);
  if (!user) return res.status(401).json({ error: 'Sign in to your shop first' });
  const vendor = await vendorOfUser(user.id);
  if (!vendor) return res.status(403).json({ error: 'This login does not run a shop' });
  if (!R2_CONFIGURED) return res.status(503).json({ error: 'Listing video is not switched on here yet' });
  if (String(vendor.id) !== String(req.params.vendorId)
      || !VIDEO_ROUTE_OWNER.test(req.params.vendorId) || !VIDEO_ROUTE_FILE.test(req.params.file)) {
    return res.status(404).json({ error: 'No such video' });
  }
  if (limited(videoUploads, vendor.id, 60 * 1000, 6)) {
    return res.status(429).json({ error: 'Too many video changes in a minute. Try again shortly.' });
  }
  const key = `market-video/${req.params.vendorId}/${req.params.file}`;
  try {
    const answer = await fetch(r2SignedUrl('DELETE', key, 120), { method: 'DELETE' });
    // Already gone is the outcome a caller wants as well.
    if (answer.status >= 400 && answer.status !== 404) {
      console.error('Market video delete refused:', answer.status);
      return res.status(502).json({ error: 'The video could not be removed' });
    }
    res.json({ removed: true });
  } catch (error) {
    console.error('Market video delete error:', error);
    res.status(502).json({ error: 'The video could not be removed' });
  }
});

// ---------- Marketplace moderation, from the platform console ----------

// Every decision the console makes about the board gets a row, because a shop
// that is taken down and put back twice has to be able to say who did it and
// why. A failed audit write must not undo the decision it describes, so this
// only logs its own trouble.
async function logMarketModeration(caller, action, targetTable, targetId, detail) {
  const { error } = await supabaseAdmin
    .from('marketplace_moderation_log')
    .insert({
      actor: caller.user.id,
      actor_email: caller.user.email || null,
      action,
      target_table: targetTable,
      target_id: String(targetId),
      detail: String(detail || '').slice(0, 500)
    });
  if (error) console.error('Marketplace moderation log error:', error);
}

app.get('/api/admin/market/vendors', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = ['pending', 'approved', 'rejected', 'suspended'].includes(req.query.status)
    ? req.query.status
    : null;

  let query = supabaseAdmin
    .from('marketplace_vendors')
    .select('id, shop_slug, shop_name, username, owner_name, phone, email, city, state, category, description, logo_url, status, is_demo, review_note, created_at, plan, plan_expires_at');
  if (status) query = query.eq('status', status);
  const { data: vendors, error } = await query.order('created_at', { ascending: false }).limit(300);
  if (error) return serverError(req, res, error);

  // Tallying in memory is enough at this size and avoids a per-row request.
  const { data: listings } = await supabaseAdmin
    .from('marketplace_listings')
    .select('vendor_id, status');
  const { data: chats } = await supabaseAdmin
    .from('marketplace_chats')
    .select('vendor_id, last_message_at, vendor_seen_at, marketplace_chat_messages(count)');
  const { data: reports } = await supabaseAdmin
    .from('marketplace_reports')
    .select('vendor_id, status');

  const tally = (rows, key, filter) => (rows || []).reduce((acc, row) => {
    if (filter && !filter(row)) return acc;
    acc[row[key]] = (acc[row[key]] || 0) + 1;
    return acc;
  }, {});

  const live = tally(listings, 'vendor_id', row => row.status === 'live');
  // A thread waits on the shop when it holds a message newer than the shop's own
  // read marker. Enquiries are not counted any more: chat is the buyer's door.
  const hasMessage = row => Number(row.marketplace_chat_messages?.count) > 0;
  const waiting = tally(chats, 'vendor_id', row => hasMessage(row) && (!row.vendor_seen_at || row.vendor_seen_at < row.last_message_at));
  const reported = tally(reports, 'vendor_id', row => row.status === 'open');

  // Read on its own so this tab keeps working before migration 027 is pasted.
  const identity = new Map();
  const { data: identityRows, error: identityError } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, identity_status');
  if (!identityError) (identityRows || []).forEach(row => identity.set(row.id, row.identity_status));

  res.json({
    vendors: (vendors || []).map(vendor => ({
      ...vendor,
      identity_status: identity.get(vendor.id) || 'none',
      live_listings: live[vendor.id] || 0,
      waiting_chats: waiting[vendor.id] || 0,
      open_reports: reported[vendor.id] || 0
    }))
  });
});

app.post('/api/admin/market/vendors/:id/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = String(req.body?.status || '');
  if (!['approved', 'rejected', 'suspended', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'That shop status is not one we know' });
  }

  const { data: before } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, user_id, shop_name, shop_slug, status')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!before) return res.status(404).json({ error: 'No shop by that id' });

  const { error } = await supabaseAdmin
    .from('marketplace_vendors')
    .update({
      status,
      review_note: String(req.body?.note || '').slice(0, 500),
      reviewed_by: caller.user.id,
      reviewed_at: new Date().toISOString()
    })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  // A shop that closes takes its board with it, so nothing keeps selling from
  // a suspended or rejected vendor.
  let takenDown = 0;
  if (status !== 'approved') {
    const { data: removed } = await supabaseAdmin
      .from('marketplace_listings')
      .update({ status: 'removed' })
      .eq('vendor_id', req.params.id)
      .eq('status', 'live')
      .select('id');
    takenDown = (removed || []).length;
  }

  await logMarketModeration(caller, `vendor.${status}`, 'vendor', req.params.id,
    `${before.shop_name} (${before.shop_slug}): ${before.status} to ${status}`
    + (takenDown ? `, ${takenDown} listing${takenDown === 1 ? '' : 's'} taken down with it` : '')
    + (req.body?.note ? ` — ${String(req.body.note).slice(0, 300)}` : ''));

  /* A shop that was closed without its owner being told is a shop that keeps trading on a
     board it is no longer on. The console's own note is the reason, so it travels with the
     news instead of staying in a log the vendor cannot read — and a suspension costs an
     inbox line too, since the seller only finds out at the next sale otherwise. */
  await noticeShop(req.params.id, status, String(req.body?.note || '').slice(0, 300));
  if (status !== 'approved' && status !== 'pending' && before.user_id) {
    mailPerson(before.user_id, `KuikAR ${status === 'suspended' ? 'suspended' : 'rejected'} your shop`,
      `${before.shop_name} is ${status} on the KuikAR board.\n\n`
      + (req.body?.note ? `Reason given: ${String(req.body.note).slice(0, 500)}\n\n` : '')
      + `Answer or ask about it here: ${SUPPORT_URL}\n\nKuikAR`);
  }

  res.json({ message: `Shop marked ${status}` });
});

// Give or extend a paid plan by hand: the console's comp switch, and the way a shop is made whole after a
// payment that could not be verified. A grant leaves the same kind of receipt a purchase does, so the shop's
// history tells one story.
app.post('/api/admin/market/vendors/:id/plan', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const months = Number(req.body?.months);
  if (!Number.isInteger(months) || months < 1 || months > 12) {
    return res.status(400).json({ error: 'Give between 1 and 12 months' });
  }
  const tier = String(req.body?.tier || 'regular');
  if (!MARKET_PRICE_COLUMN[tier]) {
    return res.status(400).json({ error: 'Grant Regular, Pro or Promax' });
  }

  const { data: vendor } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, shop_name, shop_slug, plan, plan_expires_at')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!vendor) return res.status(404).json({ error: 'No shop by that id' });

  try {
    const settings = await getPlatformSettings();
    const word = MARKET_PLANS[tier].name;
    const reference = `admin-${vendor.id}-${Date.now()}`;
    const { error: recordError } = await supabaseAdmin
      .from('market_plan_payments')
      .insert({
        vendor_id: vendor.id,
        months,
        amount: months * planPrice(tier, settings),
        tier,
        reference,
        source: 'admin',
        granted_by: caller.user.id
      });
    if (recordError) return serverError(req, res, recordError);

    const held = effectivePlan(vendor);
    const kept = PLAN_RANK[tier] >= PLAN_RANK[held] ? tier : held;
    const base = held !== 'free' ? new Date(vendor.plan_expires_at) : new Date();
    const expiry = addPlanMonths(base, months);
    const { error: updateError } = await supabaseAdmin
      .from('marketplace_vendors')
      .update({ plan: kept, plan_expires_at: expiry.toISOString() })
      .eq('id', vendor.id);
    if (updateError) {
      await supabaseAdmin.from('market_plan_payments').delete().eq('reference', reference);
      return serverError(req, res, updateError);
    }

    await logMarketModeration(caller, 'vendor.plan', 'vendor', vendor.id,
      `${vendor.shop_name}: ${months} month${months === 1 ? '' : 's'} of ${word} granted, until ${expiry.toISOString().slice(0, 10)}`);

    res.json({
      message: `${MARKET_PLANS[kept].name} granted until ${expiry.toDateString()}`,
      plan: kept,
      expires_at: expiry.toISOString()
    });
  } catch (error) {
    return serverError(req, res, error);
  }
});

app.get('/api/admin/market/listings', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = ['live', 'sold', 'removed'].includes(req.query.status) ? req.query.status : null;
  // Commas and parentheses would change the PostgREST filter, a percent would
  // act as a wildcard: both are dropped rather than escaped.
  const term = String(req.query.q || '').replace(/[,%()]/g, ' ').trim();

  let query = supabaseAdmin
    .from('marketplace_listings')
    .select('id, title, description, price, price_type, kind, condition, city, state, status, views, created_at, images, marketplace_vendors ( id, shop_name, shop_slug, status, is_demo ), marketplace_categories ( slug, name )');
  if (status) query = query.eq('status', status);
  if (term) query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%`);

  const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
  if (error) return serverError(req, res, error);
  res.json({ listings: data || [] });
});

app.post('/api/admin/market/listings/:id/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = String(req.body?.status || '');
  if (!['live', 'removed'].includes(status)) {
    return res.status(400).json({ error: 'Only live or taken down' });
  }
  // A takedown with no reason written is the hole this pass exists to close: an
  // owner is owed a sentence, and whoever comes after them needs to know what was
  // decided. Putting a listing back does not need one.
  const reason = String(req.body?.note || '').trim().slice(0, 500);
  if (status === 'removed' && !reason) {
    return res.status(400).json({ error: 'Say why before taking a listing down' });
  }

  const { data: before } = await supabaseAdmin
    .from('marketplace_listings')
    .select('id, title, status, marketplace_vendors ( shop_name, user_id )')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!before) return res.status(404).json({ error: 'No listing by that id' });

  const { error } = await supabaseAdmin
    .from('marketplace_listings')
    .update({ status })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  await logMarketModeration(caller, `listing.${status}`, 'listing', req.params.id,
    `"${before.title}" in ${before.marketplace_vendors?.shop_name || 'a shop'}: ${before.status} to ${status}${reason ? ` — ${reason}` : ''}`);

  await noticeListing(req.params.id, status === 'live' ? 'restored' : 'removed', reason);
  if (status === 'removed') {
    mailPerson(before.marketplace_vendors?.user_id, 'KuikAR took one of your listings down',
      `"${before.title}" is no longer on the board.\n\n`
      + `Reason: ${reason}\n\n`
      + `Your listings: ${MARKET_URL}/dashboard/listings\n`
      + `Disagree with this? ${SUPPORT_URL}\n\nKuikAR`);
  }

  res.json({ message: status === 'live' ? 'Listing put back' : 'Listing taken down' });
});

// ---------- The report queue and the moderation trail ----------

app.get('/api/admin/market/reports', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = ['open', 'actioned', 'dismissed'].includes(req.query.status) ? req.query.status : null;

  let query = supabaseAdmin
    .from('marketplace_reports')
    .select(`
      id, reason, note, status, resolution, reporter_name, reporter_contact, created_at,
      resolved_at, listing_id, vendor_id,
      marketplace_vendors ( shop_name, shop_slug, status, is_demo ),
      marketplace_listings ( id, title, status, price, price_type, images )
    `);
  if (status) query = query.eq('status', status);

  const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
  if (error) return serverError(req, res, error);
  res.json({ reports: data || [] });
});

// Closing a report. `remove_listing` is the reason the queue exists: the console
// reads what a buyer wrote and, if it is right, takes that thing down in the same
// press instead of switching pages and losing the thread.
app.post('/api/admin/market/reports/:id/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = String(req.body?.status || '');
  if (!['actioned', 'dismissed', 'open'].includes(status)) {
    return res.status(400).json({ error: 'That report status is not one we know' });
  }
  const resolution = String(req.body?.resolution || '').trim().slice(0, 1000);
  if (status !== 'open' && !resolution) {
    return res.status(400).json({ error: 'Write what you decided, so the next person does not redo it' });
  }

  const { data: report } = await supabaseAdmin
    .from('marketplace_reports')
    .select('id, reason, note, status, listing_id, vendor_id, marketplace_vendors ( shop_name )')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!report) return res.status(404).json({ error: 'No report by that id' });

  const { error } = await supabaseAdmin
    .from('marketplace_reports')
    .update({
      status,
      resolution,
      resolved_by: caller.user.id,
      resolved_at: new Date().toISOString()
    })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  let takenDown = 0;
  if (req.body?.remove_listing && report.listing_id && status === 'actioned') {
    const { error: downError } = await supabaseAdmin
      .from('marketplace_listings')
      .update({ status: 'removed' })
      .eq('id', report.listing_id)
      .eq('status', 'live');
    if (downError) console.error('Marketplace report takedown error:', downError);
    else {
      takenDown = 1;
      await noticeListing(report.listing_id, 'removed', resolution);
      await logMarketModeration(caller, 'listing.removed', 'listing', report.listing_id,
        `taken down from report ${report.id} (${report.reason}) — ${resolution}`);
    }
  }

  await logMarketModeration(caller, `report.${status}`, 'report', req.params.id,
    `${report.reason} against ${report.marketplace_vendors?.shop_name || 'a shop'}${takenDown ? ', listing taken down' : ''} — ${resolution}`);

  res.json({ message: takenDown ? 'Report closed and listing taken down' : 'Report updated' });
});

app.get('/api/admin/market/log', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { data, error } = await supabaseAdmin
    .from('marketplace_moderation_log')
    .select('id, actor_email, action, target_table, target_id, detail, created_at')
    .order('created_at', { ascending: false })
    .limit(150);
  if (error) return serverError(req, res, error);
  res.json({ entries: data || [] });
});

// The demo mark is the one thing on a shop the console may move on its own, so
// it has its own route rather than riding along with an approval: lifting it is
// how a sample shop becomes real, and pressing it hides a shop from nobody.
app.post('/api/admin/market/vendors/:id/demo', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const isDemo = !!req.body?.is_demo;
  const { data: vendor } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, shop_name, shop_slug, is_demo')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!vendor) return res.status(404).json({ error: 'No shop by that id' });
  if (vendor.is_demo === isDemo) {
    return res.json({ message: isDemo ? 'Already marked as an example' : 'Already a real shop' });
  }

  const { error } = await supabaseAdmin
    .from('marketplace_vendors')
    .update({ is_demo: isDemo })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  await logMarketModeration(caller, isDemo ? 'vendor.mark_demo' : 'vendor.unmark_demo', 'vendor', req.params.id,
    `${vendor.shop_name} (${vendor.shop_slug}) ${isDemo ? 'marked as an example' : 'lifted to a real shop'}`);

  res.json({ message: isDemo ? 'Marked as an example' : 'Treated as a real shop' });
});

app.get('/api/admin/market/categories', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { data, error } = await supabaseAdmin
    .from('marketplace_categories')
    .select('id, slug, name, sort_order, active')
    .order('sort_order');
  if (error) return serverError(req, res, error);
  res.json({ categories: data || [] });
});

app.post('/api/admin/market/categories', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'A category needs a name' });

  const slug = String(req.body?.slug || '').trim()
    || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  const row = {
    slug,
    name,
    sort_order: Number.isFinite(Number(req.body?.sort_order)) ? Number(req.body.sort_order) : 0,
    active: req.body?.active !== false
  };
  if (req.body?.id) row.id = Number(req.body.id);

  const { error } = await supabaseAdmin
    .from('marketplace_categories')
    .upsert(row, row.id ? { onConflict: 'id' } : { onConflict: 'slug' });
  if (error) return serverError(req, res, error);
  res.json({ message: row.id ? 'Category updated' : 'Category added' });
});

app.get('/api/admin/market/stats', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const count = async (table, filters) => {
    let query = supabaseAdmin.from(table).select('id', { count: 'exact', head: true });
    for (const [key, value] of Object.entries(filters || {})) query = query.eq(key, value);
    const { count: total } = await query;
    return total || 0;
  };

  const { count: identities, error: identityError } = await supabaseAdmin
    .from('identity_checks')
    .select('id', { count: 'exact', head: true })
    .eq('subject_type', 'shop')
    .eq('status', 'pending');

  res.json({
    pending_vendors: await count('marketplace_vendors', { status: 'pending' }),
    pending_identities: identityError ? 0 : (identities || 0),
    approved_vendors: await count('marketplace_vendors', { status: 'approved' }),
    live_listings: await count('marketplace_listings', { status: 'live' }),
    open_chats: await count('marketplace_chats'),
    open_reports: await count('marketplace_reports', { status: 'open' })
  });
});

// =========================================
// KUIKAR ACCOUNT (one person, used across the products)
// =========================================

/* A buyer's own account, opened instantly and reviewed by nobody. Nothing a
   person does as a buyer — reading the board, keeping a list — puts anyone at
   risk, so there is no reason to make them wait for a reply. The shop account
   above still waits, because that is the one that lets a stranger sell to the
   public. The address is a handle in the company's own domain and, like
   @pos.kuikar.com and @shop.kuikar.com, it never receives mail. */
const ACCOUNT_EMAIL_DOMAIN = '@kuikar.com';

// A person is not allowed to own a name that reads as the platform speaking.
const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'support', 'help', 'info', 'sales', 'team', 'root', 'system',
  'api', 'moderator', 'staff', 'kuikar', 'kuikaradmin', 'security'
]);

const accountJoinAttempts = new Map();

// Creating the account is the only step here that needs a server: it writes an
// auth user. Signing in with it is done by the browser directly, the way a shop
// signs in, so there is no second session endpoint to keep honest.
app.post('/api/account/join', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountJoinAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'Several accounts have just been opened from this address. Try again later.' });
  }

  const username = String(req.body?.username || '').toLowerCase().replace(/\s+/g, '');
  const password = String(req.body?.password || '');
  const displayName = String(req.body?.display_name || '').trim().slice(0, 60);
  const recovery = String(req.body?.recovery_contact || '').trim().slice(0, 160);

  // A filled hidden field is a script, not a person. Answer as though it worked.
  if (req.body?.company_website) {
    return res.json({ message: 'Account opened', username });
  }

  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
    return res.status(400).json({ error: 'A username is 3 to 30 characters: letters, numbers, dots, dashes, underscores — starting with a letter or number' });
  }
  if (RESERVED_USERNAMES.has(username)) {
    return res.status(400).json({ error: 'That name belongs to Kuikar. Choose another.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (recovery && recovery.includes('@') && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recovery)) {
    return res.status(400).json({ error: 'That email address does not look right' });
  }
  if (recovery && !recovery.includes('@') && !/^[0-9+()\s-]{7,24}$/.test(recovery)) {
    return res.status(400).json({ error: 'That phone number does not look right' });
  }

  const { data: taken } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id')
    .eq('username', username)
    .maybeSingle();
  if (taken) return res.status(400).json({ error: 'That username is already taken. Try another, or sign in.' });

  let createdUserId = null;
  try {
    const { data: created, error: userError } = await supabaseAdmin.auth.admin.createUser({
      email: `${username}${ACCOUNT_EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
      user_metadata: { full_name: displayName || username, kuikar_account: true }
    });
    if (userError) throw userError;
    createdUserId = created.user.id;

    const { error: rowError } = await supabaseAdmin
      .from('kuikar_accounts')
      .insert({
        user_id: createdUserId,
        username,
        display_name: displayName || null,
        recovery_contact: recovery || null
      });
    if (rowError) throw rowError;

    res.json({ message: 'Account opened', username });
  } catch (error) {
    if (createdUserId) {
      try { await supabaseAdmin.auth.admin.deleteUser(createdUserId); } catch (e) { /* ignore cleanup errors */ }
    }
    console.error('Account join error:', error);
    if (/already registered|already exists|duplicate/i.test(error.message || '')) {
      return res.status(400).json({ error: 'That username is already taken. Try another, or sign in.' });
    }
    res.status(500).json({ error: 'That account could not be opened. Try again.' });
  }
});

// =========================================
// THE KUIKAR ACCOUNT (account.kuikar.com)
// =========================================
// One page signs a person in once, then opens what that person owns: the market
// as a buyer, and every business they started, without asking for the
// business's password again. Ownership is the kuikar_accounts row; a business
// is its own auth user so it can outlive a personal password change and carry
// staff of its own. The browser proves who it is with the Supabase access
// token, which these endpoints check before trusting any id in the body.

async function accountFromRequest(req) {
  try {
    return await readAccountFromRequest(req);
  } catch (error) {
    // Transient: say what failed, treat the caller as not signed in, and let the
    // client try again rather than taking every other till down with us.
    console.error('Could not read account for a request:', error && error.message);
    return null;
  }
}

async function readAccountFromRequest(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;
  const { data: account } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id, user_id, username, display_name, recovery_contact, created_at, seal_revoked_at')
    .eq('user_id', user.id)
    .maybeSingle();
  return account || null;
}

// A product signs in as the business's own login, but preferences belong to the
// person. This resolves either identity to the one kuikar_accounts row behind a
// business, so a terminal or shop session can carry the owner's choices without
// asking for the personal password again. Staff logins map to nothing: only the
// business's own auth user is linked in kuikar_businesses.
async function ownerAccountFromRequest(req) {
  const account = await accountFromRequest(req);
  if (account) return account;

  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;

  const { data: business } = await supabaseAdmin
    .from('kuikar_businesses')
    .select('owner_account_id')
    .eq('auth_user_id', user.id)
    .maybeSingle();
  if (!business) return null;

  const { data: owner } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id, user_id, username, display_name, recovery_contact, created_at, seal_revoked_at')
    .eq('id', business.owner_account_id)
    .maybeSingle();
  return owner || null;
}

/* The moment the bearer session behind this request was opened, read from its own JWT claims. Supabase
   puts `iat` in seconds, and it is the only date a product's live session carries. */
function bearerIssuedAt(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const claims = token.split('.')[1];
  if (!claims) return null;
  try {
    const parsed = JSON.parse(Buffer.from(claims, 'base64url').toString('utf8'));
    return Number.isFinite(parsed?.iat) ? parsed.iat : null;
  } catch {
    return null;
  }
}

/* A seal is minted from a session that already exists, so an ending that only refused old seals would undo
   itself: the product tab that was open when the person pressed the button would mint a brand new one on
   its next load. Minting therefore obeys the same floor — a session opened before the ending cannot carry
   the sign-in forward. `iat` is missing on nothing Supabase issues, but a session we cannot date is
   treated as the older one, which is the direction that keeps a promise rather than a convenience. */
function mintAllowed(account, issuedAt) {
  if (!account || !account.seal_revoked_at) return true;
  return Boolean(issuedAt) && issuedAt * 1000 > new Date(account.seal_revoked_at).getTime();
}

// =========================================
// ONE SIGN-IN ACROSS THE PRODUCTS
// =========================================
// Every host keeps its own Supabase session, so signing in on the market left
// the terminal a stranger. This bridge shares one person's KuIKAR account: a
// personal login sets the cookie, a business login that belongs to an account
// signs that owner in too (the person just typed the business password), and a
// staff login clears it (a shared till must not hand the last manager's
// identity to the next person). A product with no local session exchanges the
// cookie for a one-time magic link minted for the same person; each host still
// ends up with its own refreshable session.

const SSO_COOKIE = 'kuikar_sso';
const SSO_TTL = 30 * 24 * 60 * 60 * 1000;
const ssoAttempts = new Map();

function ssoConfigured() {
  return Boolean(process.env.SSO_SECRET);
}

// The seal names its own key and has no stand-in. Deriving it from the
// service-role key made an unrelated credential a signer and would let a
// Supabase key rotation silently end every shared sign-in. With no SSO_SECRET
// the bridge answers "nobody shares a sign-in here", so each product keeps
// its own local session instead.
function ssoKey() {
  return process.env.SSO_SECRET || '';
}

function ssoSign(value) {
  return crypto.createHmac('sha256', ssoKey()).update(value).digest('base64url');
}

function ssoSeal(userId) {
  // `t` is the moment the seal was struck, and it is what makes an ending mean something: a seal
  // minted before the account's floor is refused (067). A seal minted before `t` existed carries no
  // mint time and is treated the same way once anyone has ended a sign-in.
  const now = Date.now();
  const body = Buffer.from(JSON.stringify({ u: userId, e: now + SSO_TTL, t: now })).toString('base64url');
  return `v1.${body}.${ssoSign(body)}`;
}

function ssoOpen(raw) {
  if (!ssoConfigured()) return null;
  const parts = String(raw || '').split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const expected = ssoSign(parts[1]);
  const a = Buffer.from(expected);
  const b = Buffer.from(parts[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return null; }
  if (!isUuid(payload?.u) || !Number.isFinite(payload?.e) || Date.now() > payload.e) return null;
  return { u: payload.u, t: Number.isFinite(payload.t) ? payload.t : null };
}

/* The one comparison that decides whether a seal still means anything. Kept beside the seal itself so
   no door can honour a sign-in the account has ended: Market, Jobs, Ads, the hub and the Records host
   all read the same column through this. */
function sealHonoured(opened, revokedAt) {
  if (!opened) return false;
  if (!revokedAt) return true;
  return Boolean(opened.t) && opened.t > new Date(revokedAt).getTime();
}

// End every shared sign-in minted up to this moment. 067's function takes the moment itself, so no
// caller can talk the floor backwards, and it is the only writer of the column.
async function endSharedSignIns(userId) {
  if (!userId) return null;
  const { data, error } = await supabaseAdmin.rpc('kuikar_seals_revoke', { p_user: userId });
  if (error) {
    // A failed ending must never be reported as one that happened, and must never be the reason a
    // password change or a sign-out fails: the cookie is still cleared, and the person is told.
    console.error('Could not end shared sign-ins:', error.message);
    return null;
  }
  return data || null;
}

function cookieValue(req, name) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

function ssoCookieOptions(req) {
  // The Worker forwards /api/* to Render, which would otherwise read its own
  // onrender.com hostname. x-kuikar-host is the host the browser actually
  // used, and it is what decides whether the cookie belongs to .kuikar.com.
  const host = String(req.headers['x-kuikar-host'] || req.hostname || '').toLowerCase();
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const branded = host === 'kuikar.com' || host.endsWith('.kuikar.com');
  return {
    domain: branded ? '.kuikar.com' : undefined,
    path: '/',
    httpOnly: true,
    secure: req.secure || proto === 'https' || branded,
    sameSite: 'lax',
    maxAge: SSO_TTL
  };
}

function setSsoCookie(req, res, userId) {
  if (!ssoConfigured()) return false;
  res.cookie(SSO_COOKIE, ssoSeal(userId), ssoCookieOptions(req));
  return true;
}

function clearSsoCookie(req, res) {
  const options = ssoCookieOptions(req);
  res.clearCookie(SSO_COOKIE, { domain: options.domain, path: '/' });
}

async function ssoAccount(req) {
  const opened = ssoOpen(cookieValue(req, SSO_COOKIE));
  if (!opened) return null;
  const { data } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id, user_id, username, display_name, seal_revoked_at')
    .eq('user_id', opened.u)
    .maybeSingle();
  // No account row, or an ending the seal was minted before: either way there is nobody here, and
  // the caller answers as though the cookie had never been sent.
  if (!data || !sealHonoured(opened, data.seal_revoked_at)) return null;
  return data;
}

// Supabase ends every session of a person when any one product signs out, so a
// page can be holding a token the auth server no longer recognises. That is not
// "a login with nobody to share" — the product has to be told, or it keeps a
// sign-in that answers 403 to everything.
async function bearerRefused(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return false;
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  return !!error || !user;
}

// A product calls this after any sign-in. A personal login owns the cookie; a
// business login whose owner has a KuIKAR account shares that owner's sign-in,
// so the same person is not asked for a password on the next product; a staff
// login has nobody to share and clears it.
app.post('/api/session/remember', async (req, res) => {
  if (limited(ssoAttempts, `r:${clientIp(req)}`, 10 * 60 * 1000, 600)) {
    return res.status(429).json({ error: 'Too many session requests. Try again shortly.' });
  }
  try {
    if (!ssoConfigured()) {
      // A dead local token is still worth telling the page about: that answer
      // comes from Supabase, not from this server's seal.
      if (await bearerRefused(req)) return res.json({ shared: false, ended: true });
      return res.status(503).json({ error: 'Shared sign-in is not switched on here' });
    }
    // Minting obeys the same floor as honouring (067), or an ending would undo
    // itself: the tab that was open when the person pressed the button would
    // strike a fresh seal on its next load and the sign-in would never end.
    const openedAt = bearerIssuedAt(req);
    const personal = await accountFromRequest(req);
    if (personal) {
      if (!mintAllowed(personal, openedAt)) return res.json({ shared: false, ended: true });
      setSsoCookie(req, res, personal.user_id);
      return res.json({ shared: true });
    }
    const owner = await ownerAccountFromRequest(req);
    if (owner) {
      // A till gets no `ended` flag: its own login is still good, and throwing a
      // shared terminal to the sign-in form mid-sale is a worse outcome than a
      // till that simply does not extend the owner's shared sign-in.
      if (!mintAllowed(owner, openedAt)) return res.json({ shared: false });
      setSsoCookie(req, res, owner.user_id);
      return res.json({ shared: true });
    }
    if (await bearerRefused(req)) return res.json({ shared: false, ended: true });
    clearSsoCookie(req, res);
    res.json({ shared: false });
  } catch (error) {
    console.error('Session remember error:', error);
    res.status(500).json({ error: 'Could not remember that sign-in' });
  }
});

// Handoff is what a product with no local session asks for. The cookie is
// checked against the live database, so a deleted account or a revoked cookie
// simply answers 401. `audience=admin` additionally requires a platform admin.
// The budget is per account, not per address: many members share one carrier IP.
app.post('/api/session/handoff', async (req, res) => {
  if (!ssoConfigured()) {
    return res.status(503).json({ error: 'Shared sign-in is not switched on here' });
  }
  try {
    const account = await ssoAccount(req);
    if (!account) {
      clearSsoCookie(req, res);
      return res.status(401).json({ error: 'No shared sign-in here' });
    }
    if (limited(ssoAttempts, `h:${account.id}`, 10 * 60 * 1000, 120)) {
      return res.status(429).json({ error: 'Too many sign-ins. Try again shortly.' });
    }
    if (req.query.audience === 'admin' && !(await getPlatformAdmin(account.user_id))) {
      return res.status(403).json({ error: 'Not a platform admin' });
    }
    const { data: target, error: targetError } = await supabaseAdmin.auth.admin.getUserById(account.user_id);
    if (targetError || !target?.user?.email) throw targetError || new Error('No login for that account');
    const { data: link, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: target.user.email
    });
    if (linkError || !link?.properties?.hashed_token) throw linkError || new Error('No token');
    setSsoCookie(req, res, account.user_id);
    res.json({ token_hash: link.properties.hashed_token });
  } catch (error) {
    console.error('Session handoff error:', error);
    res.status(500).json({ error: 'Could not continue that sign-in' });
  }
});

// The boot check: does a shared personal sign-in exist, and is the local
// session (if any) one that should follow it? A network failure never signs
// anybody out; the client only acts on a definite answer.
// A profile picture lives on the personal account (column added by migration
// 027). Read it on its own so a database that predates the column still answers.
async function accountAvatarUrl(accountId) {
  if (!accountId) return null;
  const { data, error } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('avatar_url')
    .eq('id', accountId)
    .maybeSingle();
  if (error) return null;
  return data?.avatar_url || null;
}

app.get('/api/session/state', async (req, res) => {
  const account = ssoConfigured() ? await ssoAccount(req) : null;
  // Read-only, and the seal already gates the database work. Count per signed
  // account rather than per address: carrier NAT puts thousands of phones on
  // one IP, and an IP budget here silently signed real members out.
  if (account && limited(ssoAttempts, `s:${account.id}`, 10 * 60 * 1000, 3000)) {
    return res.status(429).json({ error: 'Too many checks. Try again shortly.' });
  }
  let personal = null;
  if (getBearerToken(req)) {
    if (limited(ssoAttempts, `b:${clientIp(req)}`, 10 * 60 * 1000, 1200)) {
      return res.status(429).json({ error: 'Too many checks. Try again shortly.' });
    }
    personal = !!(await accountFromRequest(req));
  }
  // The owner of the shared sign-in, so a product holding an older personal
  // session can tell whether it is the same person before it follows or drops it.
  // profile is the one name and face every product paints on its bar.
  const profile = account
    ? {
        username: account.username,
        name: account.display_name || account.username,
        avatar_url: await accountAvatarUrl(account.id)
      }
    : null;
  res.json({ signedIn: !!account, personal, userId: account ? account.user_id : null, profile });
});

function firstParty(req) {
  const origin = String(req.headers.origin || '');
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === 'kuikar.com' || host.endsWith('.kuikar.com')
      || host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1';
  } catch {
    return false;
  }
}

/* Ending the shared sign-in is now a database fact, not a browser one: the seal each product holds is
   refused from this moment on, so a phone left on the counter cannot be carried into the next product by
   whoever finds it. The account is taken from the seal if there is one and from the bearer session if the
   cookie has already gone — the device that lost its cookie is exactly the device that most needs this.
   A state-changing session call must come from a KuIKAR page. Sign-out is
   the one worth guarding: a cookie can be expired by any site that can make
   the browser send this request, and a search of a foreign origin has no
   business ending somebody's sign-in. */
app.post('/api/session/forget', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  const opened = ssoOpen(cookieValue(req, SSO_COOKIE));
  const personal = opened ? { user_id: opened.u } : await accountFromRequest(req);
  const ended = await endSharedSignIns(personal ? personal.user_id : null);
  clearSsoCookie(req, res);
  /* The cookie is cleared whatever the database said, and the answer says which of the two happened, so a
     page never reports "signed out everywhere" on a database that could not be reached. */
  res.json({ shared: false, everywhere: Boolean(ended) });
});

async function accountOverview(account) {
  /* The brand columns come from migration 050. A select naming a column the database does not have fails the
     whole read, and this feeds the entire account page — so the brand is asked for first and dropped, rather
     than the page refusing to open for someone who has not applied it yet. */
  let { data: businesses, error } = await supabaseAdmin
    .from('kuikar_businesses')
    .select(`id, name, slug, created_at, ${BRAND_FIELDS.join(', ')}`)
    .eq('owner_account_id', account.id)
    .order('created_at', { ascending: true });
  if (error && /column|schema cache/i.test(error.message || '')) {
    ({ data: businesses, error } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('id, name, slug, created_at')
      .eq('owner_account_id', account.id)
      .order('created_at', { ascending: true }));
  }
  if (error) throw error;

  let orgs = [];
  const ids = (businesses || []).map(b => b.id);
  if (ids.length) {
    const { data, error: orgError } = await supabaseAdmin
      .from('organizations')
      .select('id, business_id, code, plan, status, enabled_features, name, app_name, receipt_name, address, phone, primary_color, button_color, layout, receipt_design')
      .in('business_id', ids);
    if (orgError) throw orgError;
    orgs = data || [];
  }

  // The shop and company hang off the business (migration 025). If that
  // migration has not been pasted yet the columns do not exist, so the page
  // still paints with "no shop yet" rather than failing whole.
  let shops = [];
  let companies = [];
  if (ids.length) {
    const [shopRes, companyRes] = await Promise.all([
      supabaseAdmin
        .from('marketplace_vendors')
        .select('id, business_id, shop_slug, shop_name, status, review_note')
        .in('business_id', ids),
      supabaseAdmin
        .from('job_employers')
        .select('id, business_id, company_slug, company_name, status, review_note')
        .in('business_id', ids)
    ]);
    if (shopRes.error || companyRes.error) {
      console.warn('Account overview: business links unreadable yet:', (shopRes.error || companyRes.error).message);
    } else {
      shops = shopRes.data || [];
      companies = companyRes.data || [];
    }
  }

  // A shop opened from the person's own login hangs off the account rather
  // than a business, so it is read once and painted beside the businesses.
  let ownShop = null;
  const { data: accountShop, error: ownShopError } = await supabaseAdmin
    .from('marketplace_vendors')
    .select('id, shop_slug, shop_name, status, review_note')
    .eq('user_id', account.user_id)
    .maybeSingle();
  if (ownShopError) {
    console.warn('Account overview: own shop unreadable yet:', ownShopError.message);
  } else if (accountShop) {
    ownShop = {
      id: accountShop.id,
      slug: accountShop.shop_slug,
      name: accountShop.shop_name,
      status: accountShop.status,
      note: accountShop.review_note || ''
    };
  }

  return {
    account,
    shop: ownShop,
    businesses: (businesses || []).map(b => {
      const org = orgs.find(o => o.business_id === b.id);
      const shop = shops.find(s => s.business_id === b.id);
      const company = companies.find(c => c.business_id === b.id);
      return {
        id: b.id,
        name: b.name,
        slug: b.slug,
        created_at: b.created_at,
        // Shown on the page so a manager can also sign in at the terminal
        // directly if they want to.
        login: `${b.slug}.${account.username}@kuikar.com`,
        // What the owner set once for this business; empty until 050 is applied or a picture is chosen.
        brand: {
          logo: b.logo_url || '',
          icon: b.app_icon_url || '',
          banner: b.banner_url || ''
        },
        pos: org ? {
          code: org.code,
          plan: org.plan,
          status: org.status,
          features: org.enabled_features,
          // What the till is called, how it looks and what it prints. Read here so the
          // account page can show a business's current answers instead of blanks.
          till: {
            name: org.name || '',
            app_name: org.app_name || '',
            receipt_name: org.receipt_name || '',
            address: org.address || '',
            phone: org.phone || '',
            primary_color: org.primary_color || '',
            button_color: org.button_color || '',
            layout: org.layout || 'classic',
            receipt_design: org.receipt_design || 'classic'
          }
        } : null,
        shop: shop ? {
          id: shop.id,
          slug: shop.shop_slug,
          name: shop.shop_name,
          status: shop.status,
          note: shop.review_note || ''
        } : null,
        company: company ? {
          id: company.id,
          slug: company.company_slug,
          name: company.company_name,
          status: company.status,
          note: company.review_note || ''
        } : null
      };
    })
  };
}

app.get('/api/account/overview', async (req, res) => {
  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });
  try {
    // Until migration 027 adds the column this read fails harmlessly and the
    // page simply has no picture to paint.
    const { data: avatarRow } = await supabaseAdmin
      .from('kuikar_accounts')
      .select('avatar_url')
      .eq('id', account.id)
      .maybeSingle();
    account.avatar_url = avatarRow?.avatar_url || null;
    res.json(await accountOverview(account));
  } catch (error) {
    console.error('Account overview error:', error);
    res.status(500).json({ error: 'Could not read your account' });
  }
});

// ---------- Preferences (one person, every product) ----------
// Theme, language, the money a price is read in, and the part of the country a
// buyer watches travel with the account instead of the device. The terminal and
// the shops arrive as the business's own login, which ownerAccountFromRequest
// resolves to the person who owns it; staff logins resolve to nobody and are
// simply told to sign in as the account. Values are checked against the same
// lists the frontends draw from, so a hand-made request cannot store junk.

const PREF_THEMES = new Set(['light', 'dark']);
const PREF_LANGUAGES = new Set(['en']);
const PREF_CURRENCIES = new Set(['NGN', 'USD', 'GBP', 'EUR']);
const accountPrefAttempts = new Map();

function cleanPreferences(input) {
  const clean = {};
  if (!input || typeof input !== 'object') return clean;
  if (PREF_THEMES.has(input.theme)) clean.theme = input.theme;
  if (PREF_LANGUAGES.has(input.language)) clean.language = input.language;
  if (PREF_CURRENCIES.has(input.currency)) clean.currency = input.currency;
  if (typeof input.region === 'string') {
    clean.region = input.region.trim().slice(0, 40);
  }
  return clean;
}

app.get('/api/account/prefs', async (req, res) => {
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account' });
  const { data, error } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('preferences')
    .eq('id', account.id)
    .maybeSingle();
  // Until migration 026 is pasted the column does not exist. The account still
  // works; it just has nowhere to keep preferences yet.
  if (error) return res.json({ preferences: {}, stored: false });
  res.json({ preferences: data?.preferences || {}, stored: true });
});

app.put('/api/account/prefs', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountPrefAttempts, ip, 10 * 60 * 1000, 60)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account' });

  const patch = cleanPreferences(req.body);
  const { data: current, error: readError } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('preferences')
    .eq('id', account.id)
    .maybeSingle();
  if (readError) {
    return res.status(503).json({ error: 'Preferences are not switched on yet.' });
  }

  const preferences = { ...(current?.preferences || {}), ...patch };
  const { error } = await supabaseAdmin
    .from('kuikar_accounts')
    .update({ preferences })
    .eq('id', account.id);
  if (error) {
    console.error('Account prefs error:', error);
    return res.status(503).json({ error: 'Preferences are not switched on yet.' });
  }
  res.json({ preferences });
});


// ---------- Agreements (the words, and the record that they were agreed) ----------
// A business that lets KuikAR hold information about the people it serves needs a written
// agreement with us, and a clinic in another state is not going to print, sign, scan and post
// paper to a company it has never met. So the text lives in the database (058), the hub shows
// all of it, and a signing leaves behind the name exactly as it appears on their identification,
// the document behind that name, the role they hold, the business they bind, the moment, the
// device — and the fingerprint of the precise words they were shown.
//
// The fingerprint is recomputed from the archived text on every read instead of trusted from the
// row, because "you agreed to this" is only worth something while the page can still prove the
// words underneath it have not moved.

const AGREEMENT_ID_TYPES = new Set(['national_id', 'passport', 'drivers_license', 'voter_card', 'other']);
const agreementAttempts = new Map();
const agreementLooks = new Map();

const agreementPrint = (text) => crypto.createHash('sha256')
  .update(String(text == null ? '' : text), 'utf8').digest('hex');

// A blank line is the only structure a document has. Every page escapes the text and none of
// them reads it as markup, so a document can never turn into a page.
const agreementParagraphs = (text) => String(text || '')
  .split(/\n[ \t]*\n/)
  .map((block) => block.replace(/[ \t]+\n/g, '\n').trim())
  .filter(Boolean);

// A certificate is read by strangers, so it names the signer by initial. The whole name is
// held by KuikAR and returned only to the person who signed.
const agreementInitials = (name) => String(name || '')
  .split(/[^A-Za-z]+/)
  .filter(Boolean)
  .slice(0, 3)
  .map((part) => `${part.charAt(0).toUpperCase()}.`)
  .join(' ');

// A signature is only useful if the form explains itself, so each gap is named in the words a
// person would use. The database checks the same boundaries again: this is the polite layer,
// not the guard.
function cleanAgreementSigning(input) {
  const raw = input || {};
  const text = (key, max) => (typeof raw[key] === 'string' ? raw[key].trim().slice(0, max) : '');
  const digits = (value) => String(value || '').replace(/\D/g, '').length;
  const value = {
    full_name: text('full_name', 120).toUpperCase(),
    id_type: text('id_type', 24).toLowerCase(),
    id_number: text('id_number', 60),
    role: text('role', 60),
    org_name: text('org_name', 120),
    org_rc: text('org_rc', 40),
    org_email: text('org_email', 160).toLowerCase(),
    org_phone: text('org_phone', 24),
    authority: raw.authority === true
  };
  const missing = [];
  if (value.full_name.length < 3) {
    missing.push('the name exactly as it appears on the identification document');
  } else if (/[^A-Z .'-]/.test(value.full_name)) {
    missing.push('a name built from letters, spaces, apostrophes and dashes only');
  }
  if (!AGREEMENT_ID_TYPES.has(value.id_type)) missing.push('which identification document was used');
  if (value.id_number.length < 3) missing.push('the number of that document');
  if (value.role.length < 2) missing.push('the role held in the business');
  if (value.org_name.length < 2) missing.push('the business this signature binds');
  if (value.org_email && !/^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$/.test(value.org_email)) {
    missing.push('an email address that makes sense');
  }
  if (value.org_phone && (digits(value.org_phone) < 7 || digits(value.org_phone) > 15)) {
    missing.push('a phone number that makes sense');
  }
  if (!value.authority) missing.push('the tick saying they may sign for the business');
  return { value, missing };
}

// The whole world a signing page needs: every live document with its text, and what this
// account has already agreed to. A signing whose document has been superseded still reads,
// because the archived row is what was agreed and the list only says what is asked today.
async function agreementWorld(userId) {
  const [{ data: docs }, { data: rows }] = await Promise.all([
    supabaseAdmin.from('kuikar_agreement_docs')
      .select('id, code, kind, title, blurb, body, version, signable, print_path')
      .eq('is_current', true)
      .order('kind'),
    supabaseAdmin.from('kuikar_agreement_signings')
      .select('id, code, action, ref_id, doc_id, doc_code, doc_kind, doc_title, doc_version, doc_fingerprint, full_name, id_type, id_number, role, org_name, org_rc, created_at')
      .eq('signed_by', userId)
      .order('created_at')
  ]);

  const signings = (rows || []).map((row) => ({
    ...row,
    id_number: undefined,
    text_unaffected: null
  }));
  const withdrawn = new Set((rows || []).filter((row) => row.action === 'withdraw').map((row) => row.ref_id));
  const byDoc = new Map();
  for (const row of rows || []) {
    if (row.action !== 'sign') continue;
    if (!byDoc.has(row.doc_id)) byDoc.set(row.doc_id, []);
    byDoc.get(row.doc_id).push(row);
  }

  const documents = (docs || []).map((doc) => {
    const prints = byDoc.get(doc.id) || [];
    const last = prints[prints.length - 1] || null;
    const live = last && !withdrawn.has(last.id) ? last : null;
    return {
      code: doc.code,
      kind: doc.kind,
      title: doc.title,
      blurb: doc.blurb,
      version: doc.version,
      signable: doc.signable,
      print_path: doc.print_path || '',
      paragraphs: agreementParagraphs(doc.body),
      fingerprint: agreementPrint(doc.body),
      state: live ? 'signed' : prints.length ? 'withdrawn' : 'unsigned',
      reference: live ? live.code : null,
      signed_at: live ? live.created_at : null,
      as: live ? live.full_name : ''
    };
  });

  return { documents, signings };
}

app.get('/api/account/documents', async (req, res) => {
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account' });
  const world = await agreementWorld(account.user_id);
  res.json(world);
});

app.post('/api/account/documents/sign', async (req, res) => {
  const ip = clientIp(req);
  if (limited(agreementAttempts, ip, 10 * 60 * 1000, 8)) {
    return res.status(429).json({ error: 'That is a lot of signatures. Try again in a few minutes.' });
  }
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account' });

  const code = String((req.body || {}).doc || '').trim();
  const { data: doc } = await supabaseAdmin
    .from('kuikar_agreement_docs')
    .select('id, code, kind, title, body, version')
    .eq('code', code)
    .eq('is_current', true)
    .eq('signable', true)
    .maybeSingle();
  if (!doc) return res.status(400).json({ error: 'That document cannot be signed here.' });

  const { value, missing } = cleanAgreementSigning(req.body);
  if (missing.length) {
    return res.status(400).json({ error: `Still needed: ${missing.join(', ')}.` });
  }

  // The business link is a convenience, not an assumption: it is recorded only when the
  // account actually owns that business, and the typed legal name stays what was signed.
  let organizationId = null;
  const wanted = String((req.body || {}).business_id || '').trim();
  if (wanted) {
    const { data: held } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('id')
      .eq('id', wanted)
      .eq('owner_account_id', account.id)
      .maybeSingle();
    if (held) {
      const { data: org } = await supabaseAdmin
        .from('organizations')
        .select('id')
        .eq('business_id', wanted)
        .maybeSingle();
      if (org) organizationId = org.id;
    }
  }

  const user = await tokenUser(req);
  const { data: written, error } = await supabaseAdmin.rpc('kuikar_agreement_sign', {
    p_user: account.user_id,
    p_doc: doc.id,
    p_fingerprint: agreementPrint(doc.body),
    p_full_name: value.full_name,
    p_id_type: value.id_type,
    p_id_number: value.id_number,
    p_role: value.role,
    p_org_name: value.org_name,
    p_org_rc: value.org_rc,
    p_org_email: value.org_email,
    p_org_phone: value.org_phone,
    p_organization: organizationId,
    p_authority: value.authority,
    p_email: (user && user.email) || '',
    p_ip: ip || '',
    p_agent: String(req.headers['user-agent'] || '')
  });
  if (error || !(written || []).length) {
    console.error('Agreement signing refused:', error || 'the function wrote nothing');
    return res.status(503).json({
      error: 'The signing could not be recorded, so nothing has been agreed. Try again in a moment.'
    });
  }

  const signing = written[0];
  mailPerson(account.user_id, `You signed the ${doc.title}`, [
    `You signed "${doc.title}" (version ${doc.version}) on behalf of ${value.org_name}.`,
    '',
    `Reference: ${signing.code}`,
    `Name as written: ${value.full_name}`,
    `Date: ${new Date(signing.signed_at).toUTCString()}`,
    `Fingerprint of the text you were shown: ${agreementPrint(doc.body).slice(0, 16)}`,
    '',
    'Keep this email. Anyone can check the reference without seeing your identification number,',
    `at https://kuikar.com/agreement?c=${signing.code}`,
    '',
    'The words you agreed to, exactly as they were shown:',
    '',
    doc.body
  ].join('\n'));

  res.json({
    signing: { code: signing.code, at: signing.signed_at, action: 'sign' },
    certificate: `/agreement?c=${signing.code}`,
    document: { code: doc.code, title: doc.title, version: doc.version }
  });
});

// Ending an agreement is another row rather than a change to the first one: the signing
// happened, and a record that quietly forgot it would be worth nothing in a dispute.
app.post('/api/account/documents/withdraw', async (req, res) => {
  const ip = clientIp(req);
  if (limited(agreementAttempts, ip, 10 * 60 * 1000, 8)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account' });

  const reference = String((req.body || {}).code || '').trim().toUpperCase();
  const { data: row } = await supabaseAdmin
    .from('kuikar_agreement_signings')
    .select('id, code, doc_title, full_name, org_name')
    .eq('code', reference)
    .eq('signed_by', account.user_id)
    .eq('action', 'sign')
    .maybeSingle();
  if (!row) return res.status(404).json({ error: 'No signing of yours carries that reference.' });

  const typed = String((req.body || {}).full_name || '').trim().toUpperCase();
  if (typed !== row.full_name) {
    return res.status(400).json({
      error: 'The name must be written exactly as it was when you signed, in capital letters.'
    });
  }

  const user = await tokenUser(req);
  const { data: written, error } = await supabaseAdmin.rpc('kuikar_agreement_withdraw', {
    p_user: account.user_id,
    p_ref: row.id,
    p_full_name: typed,
    p_email: (user && user.email) || '',
    p_ip: ip || '',
    p_agent: String(req.headers['user-agent'] || '')
  });
  if (error || !(written || []).length) {
    console.error('Agreement withdrawal refused:', error || 'the function wrote nothing');
    return res.status(503).json({ error: 'The withdrawal could not be recorded. Try again in a moment.' });
  }

  const ending = written[0];
  mailPerson(account.user_id, `Withdrawn: ${row.doc_title}`, [
    `You withdrew "${row.doc_title}" signed for ${row.org_name}.`,
    '',
    `New reference: ${ending.code}`,
    `Date: ${new Date(ending.signed_at).toUTCString()}`,
    '',
    'The original signing stays on the record, because it did happen. From the time above, the',
    'agreement is over — which may end the service that depended on it.'
  ].join('\n'));

  res.json({ signing: { code: ending.code, at: ending.signed_at, action: 'withdraw' } });
});

/* Read by anyone holding a reference, and by nobody else: the codes are not listed anywhere and
   the answer carries what a third party needs to settle a question — the document, its version,
   the business, the role, the moment — without the identification number, the email or the
   address the signing also holds. */
app.get('/api/agreement/verify/:code', async (req, res) => {
  const ip = clientIp(req);
  if (limited(agreementLooks, ip, 10 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'Too many looks. Try again in a few minutes.' });
  }
  const reference = String(req.params.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,24}$/.test(reference)) {
    return res.status(400).json({ error: 'That is not a KuikAR signing reference.' });
  }
  const { data: row, error } = await supabaseAdmin
    .from('kuikar_agreement_signings')
    .select('id, code, action, ref_id, doc_id, doc_code, doc_kind, doc_title, doc_version, doc_fingerprint, full_name, role, org_name, org_rc, created_at, proof_code')
    .eq('code', reference)
    .maybeSingle();
  if (error) return res.status(503).json({ error: 'The record cannot be read just now.' });
  if (!row) return res.status(404).json({ error: 'No KuikAR signing carries that reference.' });

  const isEnding = row.action === 'withdraw';
  const { data: origin } = isEnding
    ? await supabaseAdmin.from('kuikar_agreement_signings')
      .select('code, created_at').eq('id', row.ref_id).maybeSingle()
    : { data: row };
  const { data: archived } = await supabaseAdmin
    .from('kuikar_agreement_docs')
    .select('id, code, version, is_current, body')
    .eq('id', row.doc_id)
    .maybeSingle();
  const { data: ending } = await supabaseAdmin
    .from('kuikar_agreement_signings')
    .select('code, created_at')
    .eq('ref_id', row.id)
    .maybeSingle();

  res.json({
    reference: row.code,
    action: row.action,
    state: isEnding ? 'withdrawn' : ending ? 'withdrawn' : 'in force',
    document: {
      code: row.doc_code,
      kind: row.doc_kind,
      title: row.doc_title,
      version: row.doc_version,
      fingerprint: row.doc_fingerprint,
      superseded: archived ? !archived.is_current : null
    },
    // The whole point of keeping the text: this says the words on file are still the words
    // that were hashed in front of the signer.
    text_unaffected: archived ? agreementPrint(archived.body) === row.doc_fingerprint : null,
    organisation: { name: row.org_name, rc: row.org_rc },
    signed_as: row.role,
    by: agreementInitials(row.full_name),
    signed_at: origin ? origin.created_at : row.created_at,
    withdrawn_at: isEnding ? row.created_at : (ending ? ending.created_at : null),
    certificate_reference: isEnding ? origin ? origin.code : '' : row.code,
    // The signing is itself a sealed artefact (062): the archive holds a fingerprint of these
    // words, and this is the Records reference that fingerprint was written under. A certificate
    // can therefore be checked against the ledger, not only read.
    record_reference: row.proof_code || ''
  });
});

/* A template that nobody signs — the patient consent form — is published for anyone to print, so
   its words are read from the archive rather than copied into a page, where they would quietly
   drift from the record that a facility can one day point at. A document that does carry
   signatures is unreachable here: its text is shown to the person who signed it, through their own
   account, and never to a stranger. */
app.get('/api/agreement/template/:code', async (req, res) => {
  const ip = clientIp(req);
  if (limited(agreementLooks, ip, 10 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'Too many looks. Try again in a few minutes.' });
  }
  const code = String(req.params.code || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{2,39}$/.test(code)) {
    return res.status(400).json({ error: 'That is not a KuikAR document name.' });
  }
  const { data: row, error } = await supabaseAdmin
    .from('kuikar_agreement_docs')
    .select('code, kind, title, blurb, version, body, signable, is_current, created_at')
    .eq('code', code)
    .maybeSingle();
  if (error) return res.status(503).json({ error: 'The record cannot be read just now.' });
  if (!row || !row.is_current || row.signable) {
    return res.status(404).json({ error: 'No published template carries that name.' });
  }
  res.json({
    code: row.code,
    kind: row.kind,
    title: row.title,
    blurb: row.blurb,
    version: row.version,
    paragraphs: agreementParagraphs(row.body),
    fingerprint: agreementPrint(row.body),
    published_at: row.created_at
  });
});

// ---------- Records: a proof, never a copy ----------
/* A member picks a file, the browser turns it into a fingerprint, and only that
   fingerprint is sent. Nothing in this section ever receives, stores or logs file
   bytes, so the honest answer to "where are my documents?" is: on your own machine,
   where you left them, with a KuikAR reference that proves which file it was.

   Because the ledger has no free-text column at all, there is no field here that a
   patient's name could be typed into. Both doors only pass what the database
   function can already check, and the function reads the person, their role and
   their business from the profile rather than from this request. */

const recordAttempts = new Map();
const recordLooks = new Map();
const RECORD_DIGEST = /^[0-9a-f]{64}$/;
const RECORD_KIND = /^[a-z][a-z0-9_]{2,39}$/;
const RECORD_MEDIA = ['document', 'sheet', 'image', 'video', 'audio', 'archive', 'file'];
const RECORD_LONGEST = 1099511627776;              // one tebibyte
const RECORD_YEARS = 150 * 365.25 * 24 * 3600 * 1000;

app.post('/api/records/attest', async (req, res) => {
  const ip = clientIp(req);
  if (limited(recordAttempts, ip, 10 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of proofs. Try again in a few minutes.' });
  }
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Sign in to the till first.' });

  const body = req.body || {};
  const kind = String(body.kind || '').trim().toLowerCase();
  const digest = String(body.digest || '').trim().toLowerCase();
  const bytes = Number(body.bytes);
  const media = RECORD_MEDIA.includes(body.media) ? body.media : 'file';
  const happened = body.happened ? new Date(String(body.happened)) : new Date();

  if (!RECORD_KIND.test(kind)) {
    return res.status(400).json({ error: 'Choose what kind of document this is from the list.' });
  }
  if (!RECORD_DIGEST.test(digest)) {
    return res.status(400).json({ error: 'That fingerprint is not one this device could have made. Pick the file again.' });
  }
  if (!Number.isInteger(bytes) || bytes < 1 || bytes > RECORD_LONGEST) {
    return res.status(400).json({ error: 'That file size is not one we can record.' });
  }
  if (Number.isNaN(happened.getTime()) || happened.getTime() > Date.now() + 5 * 60 * 1000
      || happened.getTime() < Date.now() - RECORD_YEARS) {
    return res.status(400).json({ error: 'Give the date the document is from, not a date in the future.' });
  }

  // The kind list is the only vocabulary, so say so here rather than letting the
  // function quietly write nothing.
  const { data: listed } = await supabaseAdmin
    .from('kuikar_record_kinds')
    .select('code, automated')
    .eq('code', kind)
    .maybeSingle();
  if (!listed) return res.status(400).json({ error: 'That kind of document is not on the list.' });
  // A word the doors write themselves (062) is not vocabulary a person may pick, and the
  // attest function refuses it. Saying that here turns a silent nothing into the reason.
  if (listed.automated) {
    return res.status(400).json({
      error: 'KuikAR seals that kind of paper itself as it is written. Choose a word for a document you are keeping your own copy of.'
    });
  }

  const { data: written, error } = await supabaseAdmin.rpc('kuikar_record_attest', {
    p_user: caller.profile.id,
    p_kind: kind,
    p_digest: digest,
    p_bytes: bytes,
    p_media: media,
    p_happened: happened.toISOString(),
    p_ip: ip || '',
    p_agent: String(req.headers['user-agent'] || '').slice(0, 400)
  });
  if (error || !(written || []).length) {
    console.error('Record proof refused:', error || 'the function wrote nothing');
    return res.status(503).json({ error: 'The proof could not be recorded, so nothing has been logged. Try again in a moment.' });
  }

  const proof = written[0];
  // Read the row back rather than echoing the request: what the till shows and prints
  // after this is then exactly what the ledger holds, name and all.
  const { data: stored } = await supabaseAdmin
    .from('kuikar_record_proofs')
    .select('code, action, kind_code, kind_label, vertical, digest, byte_length, media, happened_at, created_at, attester_name, attester_role')
    .eq('id', proof.id)
    .maybeSingle();

  res.json({ proof: stored || { code: proof.code, at: proof.recorded_at, action: 'attest' } });
});

// Ending a proof is another row rather than a change to the first one: the document
// really was attested on that day, and a ledger that could forget would be worth nothing.
app.post('/api/records/void', async (req, res) => {
  const ip = clientIp(req);
  if (limited(recordAttempts, ip, 10 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Sign in to the till first.' });

  const reference = String((req.body || {}).code || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,24}$/.test(reference)) {
    return res.status(400).json({ error: 'Type the reference exactly as it appears on the proof.' });
  }
  const { data: proof } = await supabaseAdmin
    .from('kuikar_record_proofs')
    .select('id, code, kind_label, attester_name, happened_at')
    .eq('code', reference)
    .eq('attested_by', caller.profile.id)
    .eq('action', 'attest')
    .maybeSingle();
  if (!proof) return res.status(404).json({ error: 'No proof of yours carries that reference.' });

  const { data: ended } = await supabaseAdmin
    .from('kuikar_record_proofs')
    .select('code, created_at')
    .eq('ref_id', proof.id)
    .maybeSingle();
  if (ended) {
    return res.status(409).json({
      error: `That proof was already ended on ${new Date(ended.created_at).toDateString()}.`,
      reference: ended.code
    });
  }

  const typed = String((req.body || {}).full_name || '');
  if (typed.trim().toUpperCase() !== String(proof.attester_name || '').trim().toUpperCase()) {
    return res.status(400).json({
      error: 'Type your own full name exactly as the business has it on record, in capital letters.'
    });
  }

  const { data: written, error } = await supabaseAdmin.rpc('kuikar_record_void', {
    p_user: caller.profile.id,
    p_ref: proof.id,
    p_name: typed,
    p_ip: ip || '',
    p_agent: String(req.headers['user-agent'] || '').slice(0, 400)
  });
  if (error || !(written || []).length) {
    console.error('Record ending refused:', error || 'the function wrote nothing');
    return res.status(503).json({ error: 'The ending could not be recorded. Try again in a moment.' });
  }

  const ending = written[0];
  res.json({
    proof: { code: ending.code, at: ending.recorded_at, action: 'void', ref: reference },
    kind_label: proof.kind_label
  });
});

/* Which businesses a sealed account may attest as. record.kuikar.com holds no till session until a business is
   chosen, so it asks this the way the money and advertising hosts ask their own: through the shared seal, which
   only that person's browser carries. A business with no organization behind it cannot attest — every proof row
   is written against an organization — so it is reported as such rather than left out, because a business that
   quietly does not appear reads as a fault and one that explains itself reads as an answer. */
app.get('/api/records/businesses', async (req, res) => {
  const account = ssoConfigured() ? await ssoAccount(req) : null;
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account first.' });
  try {
    const { data: businesses, error } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('id, name, slug, auth_user_id')
      .eq('owner_account_id', account.id)
      .order('created_at', { ascending: true });
    if (error) throw error;

    const ids = (businesses || []).map(b => b.id);
    let orgs = [];
    if (ids.length) {
      const { data, error: orgError } = await supabaseAdmin
        .from('organizations')
        .select('business_id, code')
        .in('business_id', ids);
      if (orgError) throw orgError;
      orgs = data || [];
    }
    const byBusiness = new Map(orgs.map(o => [o.business_id, o]));

    res.json({
      businesses: (businesses || []).map(b => {
        const org = byBusiness.get(b.id);
        return {
          id: b.id,
          name: b.name,
          slug: b.slug,
          has_till: Boolean(org && b.auth_user_id),
          code: org ? org.code : '',
          login: `${b.slug}.${account.username}@kuikar.com`
        };
      })
    });
  } catch (error) {
    console.error('Record businesses read failed:', error && error.message);
    res.status(503).json({ error: 'Your businesses could not be read just now.' });
  }
});

/* Team keeps the people of a place, and a business has more than one place: the till, the shop on the market and
   the company on the job board all hang off the same business row (024, 025), and 068 gave each of them a roster
   keyed to the business's own login. So this picker says which of the three a business actually has, rather than
   only whether a till was opened for it — a business that sells on the market and has never rung a sale still has
   helpers to name. A business with no login of its own cannot be opened at all: that login is whose member rows
   the roster reads, so the page is told plainly instead of being handed an empty list. */
app.get('/api/team/businesses', async (req, res) => {
  const account = ssoConfigured() ? await ssoAccount(req) : null;
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account first.' });
  try {
    const { data: businesses, error } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('id, name, slug, auth_user_id')
      .eq('owner_account_id', account.id)
      .order('created_at', { ascending: true });
    if (error) throw error;

    const ids = (businesses || []).map(b => b.id);
    let orgs = [];
    let shops = [];
    let companies = [];
    if (ids.length) {
      const [orgRes, shopRes, companyRes] = await Promise.all([
        supabaseAdmin.from('organizations').select('business_id, code').in('business_id', ids),
        supabaseAdmin.from('marketplace_vendors').select('business_id, shop_slug').in('business_id', ids),
        supabaseAdmin.from('job_employers').select('business_id, company_slug').in('business_id', ids)
      ]);
      if (orgRes.error || shopRes.error || companyRes.error) {
        throw orgRes.error || shopRes.error || companyRes.error;
      }
      orgs = orgRes.data || [];
      shops = shopRes.data || [];
      companies = companyRes.data || [];
    }
    const first = (rows) => new Map(rows.map(r => [r.business_id, r]));
    const tillOf = first(orgs);
    const shopOf = first(shops);
    const companyOf = first(companies);

    res.json({
      businesses: (businesses || []).map(b => ({
        id: b.id,
        name: b.name,
        slug: b.slug,
        login: `${b.slug}.${account.username}@kuikar.com`,
        can_open: Boolean(b.auth_user_id),
        has_till: Boolean(tillOf.get(b.id)),
        has_shop: Boolean(shopOf.get(b.id)),
        has_company: Boolean(companyOf.get(b.id)),
        code: tillOf.get(b.id) ? tillOf.get(b.id).code : ''
      }))
    });
  } catch (error) {
    console.error('Team businesses read failed:', error && error.message);
    res.status(503).json({ error: 'Your businesses could not be read just now.' });
  }
});

/* The public door: one reference, read by whoever the business handed it to. No sign-in and no session, because
   the person settling a question about a delivery, a treatment or a contract does not hold a KuikAR account.
   What is said here is what the owner agreed a reference may say — the kind, the dates, the outline, the
   fingerprint, and the attester's own name and role. There is nothing further to leak: the ledger holds no file,
   no file name and no free text, and the address and browser columns a write kept are never read back out. */
app.get('/api/records/proof/:code', async (req, res) => {
  const ip = clientIp(req);
  if (limited(recordLooks, ip, 10 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'Too many looks. Try again in a few minutes.' });
  }
  const reference = String(req.params.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{6,24}$/.test(reference)) {
    return res.status(400).json({ error: 'That is not a KuikAR proof reference.' });
  }

  const { data: proof, error } = await supabaseAdmin
    .from('kuikar_record_proofs')
    .select('id, code, action, ref_id, kind_label, vertical, digest, byte_length, media, happened_at, created_at, attester_name, attester_role, org_name')
    .eq('code', reference)
    .maybeSingle();
  if (error) return res.status(503).json({ error: 'The record cannot be read just now.' });
  if (!proof) return res.status(404).json({ error: 'No KuikAR proof carries that reference.' });

  /* An ending points back at the proof it withdrew, and a proof points forward at its ending: either way the
     reader sees both rows, because an attestation that was later withdrawn is two dated facts rather than one
     that has become untrue. */
  let endsCode = '';
  if (proof.action === 'void' && proof.ref_id) {
    const { data: origin } = await supabaseAdmin
      .from('kuikar_record_proofs')
      .select('code')
      .eq('id', proof.ref_id)
      .maybeSingle();
    endsCode = origin ? origin.code : '';
  }
  let ending = null;
  if (proof.action === 'attest') {
    const { data: row } = await supabaseAdmin
      .from('kuikar_record_proofs')
      .select('code, created_at')
      .eq('ref_id', proof.id)
      .maybeSingle();
    ending = row;
  }

  /* A sale a manager took back keeps its own seal — 065 forbids un-witnessing paper a customer was handed — but a
     reader holding that reference must not be left with half the story. So the correction is named here, in both
     directions: a receipt that was later corrected, and a slip that is itself the correction. Only the dated shape
     is given. The reason a manager typed stays on the paper it was printed on, because a free-text field written at
     a counter is exactly where a customer's name or an illness ends up, and this door answers a stranger. */
  let correction = null;
  const correctionFields = 'action, created_at, proof_code, receipt_code, replacement_code';
  const { data: corrected, error: correctedError } = await supabaseAdmin
    .from('kuikar_sale_corrections')
    .select(correctionFields)
    .eq('receipt_code', reference)
    .maybeSingle();
  if (corrected) {
    correction = {
      about: 'receipt', action: corrected.action, at: corrected.created_at,
      code: corrected.proof_code || '', re_rung_code: corrected.replacement_code || ''
    };
  } else if (!correctedError) {
    const { data: isCorrection } = await supabaseAdmin
      .from('kuikar_sale_corrections')
      .select(correctionFields)
      .eq('proof_code', reference)
      .maybeSingle();
    if (isCorrection) {
      correction = {
        about: 'correction', action: isCorrection.action, at: isCorrection.created_at,
        code: reference, original_code: isCorrection.receipt_code || '',
        re_rung_code: isCorrection.replacement_code || ''
      };
    }
  }

  res.json({
    code: proof.code,
    action: proof.action,
    kind_label: proof.kind_label,
    vertical: proof.vertical,
    digest: proof.digest,
    byte_length: proof.byte_length,
    media: proof.media,
    happened_at: proof.happened_at,
    created_at: proof.created_at,
    attester_name: proof.attester_name,
    attester_role: proof.attester_role,
    org_name: proof.org_name,
    state: ending ? 'ended' : 'standing',
    ends_code: endsCode,
    ending_code: ending ? ending.code : '',
    ended_at: ending ? ending.created_at : '',
    correction
  });
});

// ---------- Account identity (one name and face, every product) ----------
// The personal account owns one display name and one profile picture. Every
// product reads them from here and writes them here, so a change made on the
// hub, the shop, the job board or the till lands everywhere. The till signs in
// as the business's own login, so the same name and picture are mirrored onto
// each owned business's profile row; staff logins have no personal account and
// keep their own profile row untouched.

const accountProfileAttempts = new Map();

async function accountIdentity(account) {
  return {
    username: account.username,
    display_name: account.display_name || null,
    name: account.display_name || account.username,
    avatar_url: await accountAvatarUrl(account.id)
  };
}

app.get('/api/account/identity', async (req, res) => {
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.json({ account: null });
  res.json({ account: await accountIdentity(account) });
});

/* Changing the account password from the hub. This is a backend door rather than `supabase.auth.updateUser`
   in the page because the two writes have to happen together: a person who rotates a password out of
   suspicion expects the sign-ins that password was holding to stop, and a stamp the browser could skip is
   not a rule. The account's own login is changed, every shared seal older than the change is refused, and
   this device is signed out so the new password is the one it proves it knows.

   There is no current-password field, which is how the hub has always worked: this door is reachable only
   from a live personal session, and a session Supabase has already ended answers 401. */
app.post('/api/account/password', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  const ip = clientIp(req);
  if (limited(accountProfileAttempts, `p:${ip}`, 10 * 60 * 1000, 10)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }
  // The person's own session only. ownerAccountFromRequest would also answer to a
  // business login, and a till that can set the owner's personal password — with no
  // current password asked for — is not a door anyone signing in at a counter should open.
  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account first.' });

  const password = String(req.body?.password || '');
  if (password.length < 6) return res.status(400).json({ error: 'Use at least 6 characters.' });

  try {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(account.user_id, { password });
    if (error) throw error;
  } catch (error) {
    console.error('Account password error:', error.message);
    return res.status(500).json({ error: 'That password could not be set. Try again.' });
  }
  const ended = await endSharedSignIns(account.user_id);
  res.json({
    message: ended
      ? 'Password changed. Every shared sign-in that was open before it has ended.'
      : 'Password changed.'
  });
});

app.post('/api/account/profile', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountProfileAttempts, ip, 10 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with your KuIKAR account' });

  const body = req.body || {};
  const patch = {};
  if (Object.prototype.hasOwnProperty.call(body, 'display_name')) {
    const raw = typeof body.display_name === 'string' ? body.display_name.trim() : '';
    patch.display_name = raw ? raw.slice(0, 60) : null;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'avatar_url')) {
    const raw = body.avatar_url;
    if (raw === null || raw === '') {
      patch.avatar_url = null;
    } else if (typeof raw === 'string' && raw.length <= 600 && /^https:[/][/][^ "'<>]+$/i.test(raw.trim())) {
      patch.avatar_url = raw.trim();
    } else {
      return res.status(400).json({ error: 'That profile picture link is not valid.' });
    }
  }
  if (!Object.keys(patch).length) {
    return res.json({ account: await accountIdentity(account) });
  }

  let { data: saved, error } = await supabaseAdmin
    .from('kuikar_accounts')
    .update(patch)
    .eq('id', account.id)
    .select('username, display_name')
    .maybeSingle();
  if (error && Object.prototype.hasOwnProperty.call(patch, 'avatar_url')) {
    // Until migration 027 adds the avatar column the name still saves.
    const { avatar_url, ...rest } = patch;
    if (Object.keys(rest).length) {
      const retry = await supabaseAdmin
        .from('kuikar_accounts')
        .update(rest)
        .eq('id', account.id)
        .select('username, display_name')
        .maybeSingle();
      saved = retry.data;
      error = retry.error;
    } else {
      error = null;
      saved = { username: account.username, display_name: account.display_name || null };
    }
  }
  if (error) {
    console.error('Account profile error:', error);
    return res.status(500).json({ error: 'Could not save your details' });
  }

  const identity = await accountIdentity({
    id: account.id,
    username: saved?.username || account.username,
    display_name: saved?.display_name || null
  });

  const { data: businesses } = await supabaseAdmin
    .from('kuikar_businesses')
    .select('auth_user_id')
    .eq('owner_account_id', account.id);
  const mirrors = (businesses || []).map(b => b.auth_user_id).filter(Boolean);
  if (mirrors.length) {
    const mirrorPatch = {};
    if (Object.prototype.hasOwnProperty.call(patch, 'display_name')) {
      mirrorPatch.full_name = identity.name;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'avatar_url')) {
      mirrorPatch.avatar_url = identity.avatar_url;
    }
    if (Object.keys(mirrorPatch).length) {
      const { error: mirrorError } = await supabaseAdmin
        .from('profiles')
        .update(mirrorPatch)
        .in('id', mirrors);
      if (mirrorError) console.warn('Account profile mirror skipped:', mirrorError.message);
    }
  }

  res.json({ account: identity });
});

// ---------- Recovery (a way back into a personal account) ----------
// Two paths out of a forgotten password, one table (030). The questions work
// with nothing connected; a one-time code to the saved contact needs an email
// sender (mail.js), so until one is configured the page says so rather than
// offering a button that fails.
//
// The bank is fixed here, so the page can only ever store a question KuIKAR
// wrote. Answers and codes are kept as salted digests and compared in constant
// time; the typed text is never written down. Each public route is first-party
// only, limited per address, and failures also count per account — six wrong
// answers or codes pause that account's recovery for half an hour.

const RECOVERY_QUESTIONS = [
  { id: 1, text: 'What town were you born in?' },
  { id: 2, text: 'What was the name of your primary school?' },
  { id: 3, text: "What is your mother's first name?" },
  { id: 4, text: 'What was the name of the first business or shop you worked at?' },
  { id: 5, text: 'What nickname did only your family use for you?' },
  { id: 6, text: 'What street did you grow up on?' },
  { id: 7, text: 'What was the name of your first pet?' },
  { id: 8, text: 'What was the make of your first vehicle?' }
];
const RECOVERY_QUESTION_IDS = new Map(RECOVERY_QUESTIONS.map(q => [q.id, q.text]));
const RECOVERY_MAX_ATTEMPTS = 6;
const RECOVERY_LOCK_MS = 30 * 60 * 1000;
const RECOVERY_CODE_TTL_MS = 15 * 60 * 1000;
const RECOVERY_CODE_GAP_MS = 60 * 1000;
const RECOVERY_TICKET_TTL_MS = 10 * 60 * 1000;
const RECOVERY_NOTHING = 'There is no way back into that account: it has no recovery questions and no verified contact. KuIKAR cannot prove it was yours, so it cannot open it — a new account is free.';

// The auth server is the only thing that can say a password is right, and it
// needs a client of its own: signing in on supabaseAdmin would swap that
// client's credential for the person's, and every later admin call with it
// would run as that person instead of the service role.
const passwordProbe = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
);

const recoverStartAttempts = new Map();
const recoverAnswerAttempts = new Map();
const recoveryChangeAttempts = new Map();
const recoveryTickets = new Map();

function normalizeAnswer(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

// An email is compared lowercase; a phone number ignores the spaces, dashes and
// brackets people write it with, so rewriting a saved number does not throw
// away its verified mark.
function normalizeContact(value) {
  const text = String(value || '').trim().toLowerCase();
  return text.includes('@') ? text : text.replace(/[()\s.-]/g, '');
}

// A saved contact hash has to keep matching across any change to the cookie
// signer, so it is derived from the service-role key alone. Every hash so far
// was written while SSO_SECRET was unset, and that is the same key.
function contactDigest(value) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return crypto.createHmac('sha256', key).update(`recovery-contact:${normalizeContact(value)}`).digest('hex');
}

function newSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function digestWithSalt(secret, salt) {
  return crypto.createHash('sha256').update(`${salt}:${secret}`).digest('hex');
}

// Stored as "<salt>:<sha256>"; anything not of that shape is a mismatch.
function secretMatches(secret, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2 || !parts[1]) return false;
  const expected = Buffer.from(digestWithSalt(secret, parts[0]), 'hex');
  const given = Buffer.from(parts[1], 'hex');
  return expected.length > 0 && expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

// undefined = table 030 has not been pasted yet; null = nothing saved yet.
async function recoveryRow(accountId) {
  const { data, error } = await supabaseAdmin
    .from('kuikar_account_recovery')
    .select('account_id, contact_hash, contact_verified_at, code_hash, code_expires_at, code_sent_at, questions, questions_set_at, attempts, locked_until')
    .eq('account_id', accountId)
    .maybeSingle();
  if (error) {
    console.error('Recovery read error:', error.message);
    return undefined;
  }
  return data || null;
}

async function saveRecovery(accountId, patch) {
  const { error } = await supabaseAdmin
    .from('kuikar_account_recovery')
    .upsert({ account_id: accountId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'account_id' });
  if (error) throw error;
}

function contactState(account, row) {
  const contact = String(account?.recovery_contact || '').trim();
  const kind = !contact ? null : contact.includes('@') ? 'email' : 'phone';
  const verified = Boolean(contact && row?.contact_verified_at && row.contact_hash === contactDigest(contact));
  return { contact: contact || null, kind, verified, verifiedAt: verified ? row.contact_verified_at : null };
}

function chosenQuestions(row) {
  const stored = Array.isArray(row?.questions) ? row.questions : [];
  return stored
    .map(entry => ({ id: Number(entry?.id), text: RECOVERY_QUESTION_IDS.get(Number(entry?.id)) }))
    .filter(entry => entry.text);
}

function recoveryLocked(row) {
  return Boolean(row?.locked_until && Date.now() < new Date(row.locked_until).getTime());
}

async function bumpRecoveryAttempts(accountId, row) {
  const attempts = (Number(row?.attempts) || 0) + 1;
  const lockedUntil = attempts >= RECOVERY_MAX_ATTEMPTS
    ? new Date(Date.now() + RECOVERY_LOCK_MS).toISOString()
    : null;
  try {
    await saveRecovery(accountId, { attempts, locked_until: lockedUntil });
  } catch (error) {
    console.warn('Could not record a recovery attempt:', error.message);
  }
}

function maskContact(kind, contact) {
  if (!kind || !contact) return '';
  const text = String(contact);
  if (kind === 'email') {
    const [name, domain] = text.split('@');
    return `${name.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(name.length - 1, 5)))}@${domain}`;
  }
  return `${text.slice(0, 3)}${'*'.repeat(Math.max(0, text.length - 5))}${text.slice(-2)}`;
}

// Setting or changing the way back in costs the current password: an open
// laptop must not be able to hand a stranger the key to the account.
async function passwordConfirmed(account, password) {
  if (typeof password !== 'string' || password.length < 1) return false;
  const { error } = await passwordProbe.auth.signInWithPassword({
    email: `${account.username}${ACCOUNT_EMAIL_DOMAIN}`,
    password
  });
  return !error;
}

async function accountByUsername(username) {
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(String(username || ''))) return null;
  const { data } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id, user_id, username, recovery_contact')
    .eq('username', username)
    .maybeSingle();
  return data || null;
}

function issueTicket(account) {
  const now = Date.now();
  for (const [key, value] of recoveryTickets) {
    if (value.expires < now) recoveryTickets.delete(key);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  recoveryTickets.set(ticket, { userId: account.user_id, expires: now + RECOVERY_TICKET_TTL_MS });
  return ticket;
}

// A code for the address on file. Callers report the outcome truthfully: a
// gap means one just went out, and a failed send leaves no half-used code.
async function mintCode(account, row) {
  if (row?.code_sent_at && Date.now() - new Date(row.code_sent_at).getTime() < RECOVERY_CODE_GAP_MS) {
    return { sent: false, gap: true };
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const salt = newSalt();
  await saveRecovery(account.id, {
    code_hash: `${salt}:${digestWithSalt(code, salt)}`,
    code_expires_at: new Date(Date.now() + RECOVERY_CODE_TTL_MS).toISOString(),
    code_sent_at: new Date().toISOString(),
    attempts: 0,
    locked_until: null
  });
  const delivered = await sendMail({
    to: String(account.recovery_contact).trim(),
    subject: 'Your KuikAR verification code',
    text: `Your KuikAR verification code is ${code}.
It is good for 15 minutes, once.

If you did not ask for this, ignore the email — and change your KuIKAR
password at https://account.kuikar.com.

— KuIKAR`
  });
  if (!delivered.ok) {
    console.error('Recovery code send failed:', delivered.error);
    try {
      await saveRecovery(account.id, { code_sent_at: null, code_hash: null, code_expires_at: null });
    } catch { /* the code will expire on its own */ }
    return { sent: false, gap: false };
  }
  return { sent: true };
}

app.get('/api/account/security', async (req, res) => {
  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuIKAR account' });
  const row = await recoveryRow(account.id);
  const contact = contactState(account, row);
  res.json({
    ready: row !== undefined,
    mailReady: mailConfigured(),
    contact: contact.contact,
    kind: contact.kind,
    verified: contact.verified,
    verifiedAt: contact.verifiedAt,
    questions: chosenQuestions(row),
    questionsSetAt: row?.questions_set_at || null,
    lockedUntil: recoveryLocked(row) ? row.locked_until : null,
    // When the shared sign-in was last ended (067), so the page can say what is true about the
    // devices it cannot see instead of promising something it has never done.
    sharedEndedAt: account.seal_revoked_at || null,
    bank: RECOVERY_QUESTIONS
  });
});

/* End every shared sign-in for this account without waiting for a password change: a seal that has been
   copied, a tablet handed to someone else, a phone left somewhere. The floor is the database's clock, and
   this only ever moves it forward. A tab that is already open keeps its own product session — Supabase
   holds that, not this column — but it can no longer be carried to the next product. */
app.post('/api/account/signins/end', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoveryChangeAttempts, `e:${clientIp(req)}`, 10 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again shortly.' });
  }
  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuIKAR account' });
  const ended = await endSharedSignIns(account.user_id);
  if (!ended) return res.status(503).json({ error: 'The sign-ins could not be ended just now. Try again.' });
  res.json({ endedAt: ended, shared: false });
});

app.post('/api/account/recovery/questions', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoveryChangeAttempts, clientIp(req), 10 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again shortly.' });
  }
  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuIKAR account' });
  if (!(await passwordConfirmed(account, req.body?.password))) {
    return res.status(401).json({ error: 'That password is not right' });
  }

  const entries = Array.isArray(req.body?.answers) ? req.body.answers : [];
  const clean = [];
  for (const entry of entries) {
    const id = Number(entry?.id);
    const answer = normalizeAnswer(entry?.answer);
    if (!RECOVERY_QUESTION_IDS.has(id)) return res.status(400).json({ error: 'Choose questions from the list' });
    if (answer.length < 2) return res.status(400).json({ error: 'Each answer needs at least two characters' });
    if (clean.some(item => item.id === id)) return res.status(400).json({ error: 'Choose two different questions' });
    const salt = newSalt();
    clean.push({ id, salt, hash: digestWithSalt(answer, salt) });
  }
  if (clean.length !== 2) return res.status(400).json({ error: 'Choose two questions and answer both' });

  try {
    await saveRecovery(account.id, {
      questions: clean,
      questions_set_at: new Date().toISOString(),
      attempts: 0,
      locked_until: null
    });
  } catch (error) {
    console.error('Recovery questions error:', error.message);
    return res.status(503).json({ error: 'Recovery is not switched on yet (migration 030).' });
  }
  res.json({ questions: chosenQuestions({ questions: clean }) });
});

app.post('/api/account/recovery/contact/send', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoveryChangeAttempts, clientIp(req), 10 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again shortly.' });
  }
  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuIKAR account' });
  if (!String(account.recovery_contact || '').includes('@')) {
    return res.status(400).json({ error: 'Only an email address can be verified — a phone number cannot receive a code yet. Save an email on your account first.' });
  }
  if (!mailConfigured()) {
    return res.status(503).json({ error: 'KuIKAR cannot send email yet, so a code cannot reach you. The recovery questions work without it.' });
  }
  if (!(await passwordConfirmed(account, req.body?.password))) {
    return res.status(401).json({ error: 'That password is not right' });
  }
  const row = await recoveryRow(account.id);
  if (row === undefined) return res.status(503).json({ error: 'Recovery is not switched on yet (migration 030).' });
  try {
    const outcome = await mintCode(account, row);
    if (outcome.gap) return res.status(429).json({ error: 'A code went out a moment ago. Give it a minute.' });
    if (!outcome.sent) return res.status(502).json({ error: 'The code could not be sent. Try again later.' });
  } catch (error) {
    console.error('Recovery code error:', error.message);
    return res.status(503).json({ error: 'Recovery is not switched on yet (migration 030).' });
  }
  res.json({ sent: true, hint: maskContact('email', account.recovery_contact), expiresIn: RECOVERY_CODE_TTL_MS / 1000 });
});

app.post('/api/account/recovery/contact/confirm', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoveryChangeAttempts, clientIp(req), 10 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'That is a lot of tries. Try again shortly.' });
  }
  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuIKAR account' });
  const code = String(req.body?.code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'A code is six digits' });

  const row = await recoveryRow(account.id);
  if (row === undefined) return res.status(503).json({ error: 'Recovery is not switched on yet (migration 030).' });
  if (recoveryLocked(row)) return res.status(429).json({ error: 'Too many tries. Try again in half an hour.' });
  if (!row?.code_hash) return res.status(400).json({ error: 'Ask for a code first' });
  if (Date.now() > new Date(row.code_expires_at || 0).getTime()) {
    try { await saveRecovery(account.id, { code_hash: null, code_expires_at: null }); } catch { /* it expires regardless */ }
    return res.status(410).json({ error: 'That code has expired. Ask for a new one.' });
  }
  if (!secretMatches(code, row.code_hash)) {
    await bumpRecoveryAttempts(account.id, row);
    return res.status(401).json({ error: 'That code is not right' });
  }

  const contact = String(account.recovery_contact || '').trim();
  try {
    await saveRecovery(account.id, {
      contact_hash: contactDigest(contact),
      contact_verified_at: new Date().toISOString(),
      code_hash: null,
      code_expires_at: null,
      attempts: 0,
      locked_until: null
    });
  } catch (error) {
    console.error('Recovery confirm error:', error.message);
    return res.status(503).json({ error: 'The contact could not be marked verified. Try again.' });
  }
  res.json({ verified: true });
});

// ---------- Forgot the password (nobody signed in yet) ----------

app.post('/api/recover/start', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoverStartAttempts, clientIp(req), 60 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'That is a lot of tries. Try again in a while.' });
  }
  const username = String(req.body?.username || '').toLowerCase().replace(/\s+/g, '');
  if (req.body?.company_website) return res.status(404).json({ error: RECOVERY_NOTHING });

  const account = await accountByUsername(username);
  if (!account) return res.status(404).json({ error: RECOVERY_NOTHING });
  const row = await recoveryRow(account.id);
  if (row === undefined) return res.status(503).json({ error: 'Recovery is not switched on yet.' });
  if (recoveryLocked(row)) return res.status(429).json({ error: 'Too many tries on that account. Try again in half an hour.' });

  const questions = chosenQuestions(row);
  if (questions.length >= 2) {
    return res.json({ step: 'questions', username: account.username, questions });
  }

  const contact = contactState(account, row);
  if (contact.verified && contact.kind === 'email' && mailConfigured()) {
    try {
      const outcome = await mintCode(account, row);
      if (outcome.gap) return res.status(429).json({ error: 'A code went out a moment ago. Give it a minute.' });
      if (!outcome.sent) return res.status(502).json({ error: 'The code could not be sent. Try again later.' });
    } catch (error) {
      console.error('Recovery code error:', error.message);
      return res.status(503).json({ error: 'Recovery is not switched on yet.' });
    }
    return res.json({
      step: 'code',
      username: account.username,
      hint: maskContact(contact.kind, contact.contact),
      expiresIn: RECOVERY_CODE_TTL_MS / 1000
    });
  }

  res.status(404).json({ error: RECOVERY_NOTHING });
});

app.post('/api/recover/answer', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoverAnswerAttempts, clientIp(req), 60 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of tries. Try again in a while.' });
  }
  const username = String(req.body?.username || '').toLowerCase().replace(/\s+/g, '');
  const account = await accountByUsername(username);
  if (!account) return res.status(404).json({ error: RECOVERY_NOTHING });
  const row = await recoveryRow(account.id);
  if (row === undefined) return res.status(503).json({ error: 'Recovery is not switched on yet.' });
  if (recoveryLocked(row)) return res.status(429).json({ error: 'Too many tries on that account. Try again in half an hour.' });

  const questions = chosenQuestions(row);
  if (questions.length < 2) return res.status(404).json({ error: RECOVERY_NOTHING });

  const given = Array.isArray(req.body?.answers) ? req.body.answers : [];
  let right = true;
  for (const question of questions) {
    const stored = (row.questions || []).find(item => Number(item?.id) === question.id);
    const answer = normalizeAnswer(given.find(item => Number(item?.id) === question.id)?.answer);
    if (!stored?.salt || !stored?.hash || !answer || !secretMatches(answer, `${stored.salt}:${stored.hash}`)) {
      right = false;
    }
  }
  if (!right) {
    await bumpRecoveryAttempts(account.id, row);
    return res.status(401).json({ error: 'One of those answers is not right. Try again.' });
  }

  const ticket = issueTicket(account);
  try {
    await saveRecovery(account.id, { attempts: 0, locked_until: null, code_hash: null, code_expires_at: null });
  } catch { /* the ticket stands; the counter is only a guard */ }
  res.json({ ticket, expiresIn: RECOVERY_TICKET_TTL_MS / 1000 });
});

app.post('/api/recover/code', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoverAnswerAttempts, clientIp(req), 60 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of tries. Try again in a while.' });
  }
  const username = String(req.body?.username || '').toLowerCase().replace(/\s+/g, '');
  const code = String(req.body?.code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: 'A code is six digits' });

  const account = await accountByUsername(username);
  if (!account) return res.status(404).json({ error: RECOVERY_NOTHING });
  const row = await recoveryRow(account.id);
  if (row === undefined) return res.status(503).json({ error: 'Recovery is not switched on yet.' });
  if (recoveryLocked(row)) return res.status(429).json({ error: 'Too many tries on that account. Try again in half an hour.' });
  if (!row?.code_hash) return res.status(400).json({ error: 'Ask for a code first' });
  if (Date.now() > new Date(row.code_expires_at || 0).getTime()) {
    try { await saveRecovery(account.id, { code_hash: null, code_expires_at: null }); } catch { /* it expires regardless */ }
    return res.status(410).json({ error: 'That code has expired. Start again.' });
  }
  if (!secretMatches(code, row.code_hash)) {
    await bumpRecoveryAttempts(account.id, row);
    return res.status(401).json({ error: 'That code is not right' });
  }

  const ticket = issueTicket(account);
  try {
    await saveRecovery(account.id, { attempts: 0, locked_until: null, code_hash: null, code_expires_at: null });
  } catch { /* the ticket stands */ }
  res.json({ ticket, expiresIn: RECOVERY_TICKET_TTL_MS / 1000 });
});

app.post('/api/recover/reset', async (req, res) => {
  if (!firstParty(req)) return res.status(403).json({ error: 'Not available here' });
  if (limited(recoverAnswerAttempts, clientIp(req), 60 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of tries. Try again in a while.' });
  }
  const key = String(req.body?.ticket || '');
  const ticket = recoveryTickets.get(key);
  if (!ticket || Date.now() > ticket.expires) {
    recoveryTickets.delete(key);
    return res.status(401).json({ error: 'That recovery has ended. Start again.' });
  }
  const password = String(req.body?.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

  recoveryTickets.delete(key);
  try {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(ticket.userId, { password });
    if (error) throw error;
  } catch (error) {
    console.error('Recovery reset error:', error.message);
    return res.status(500).json({ error: 'That password could not be set. Try again.' });
  }
  /* Whoever recovered this account may have recovered it because the password got out, so every shared
     sign-in minted before this moment is refused on the next page load. A product tab that is already
     open keeps its own Supabase session until that session ends — Supabase, not the seal, holds it — and
     the message says so rather than claiming the whole world was signed out. */
  const ended = await endSharedSignIns(ticket.userId);
  res.json({
    message: ended
      ? 'Password changed, and every shared sign-in that was open before it has ended. Sign in with the new one.'
      : 'Password changed. Sign in with the new one.'
  });
});

const accountBusinessAttempts = new Map();
const MAX_BUSINESSES = 5;

// Slugs that would make a confusing login handle, or collide with an address
// people expect us to own.
const RESERVED_BUSINESS_SLUGS = new Set([
  'kuikar', 'admin', 'www', 'pos', 'shop', 'jobs', 'account', 'support',
  'mail', 'smtp', 'system', 'pay', 'ads', 'ship', 'team', 'blog', 'earn'
]);

async function businessSlugFree(slug) {
  const [{ data: business }, { data: org }] = await Promise.all([
    supabaseAdmin.from('kuikar_businesses').select('id').eq('slug', slug).maybeSingle(),
    supabaseAdmin.from('organizations').select('id').eq('slug', slug).maybeSingle()
  ]);
  return !business && !org;
}

// Starting a business from the account page: one auth user for the business
// (its own password), one kuikar_businesses row recording who owns it, and the
// POS organization that identity runs. The same person can own up to five.
app.post('/api/account/business', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountBusinessAttempts, ip, 60 * 60 * 1000, 10)) {
    return res.status(429).json({ error: 'Several businesses have just been started from here. Try again later.' });
  }

  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });

  const name = String(req.body?.name || '').trim();
  const password = String(req.body?.password || '');

  if (name.length < 2 || name.length > 60) {
    return res.status(400).json({ error: 'A business name is 2 to 60 characters' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'The business password must be at least 8 characters' });
  }

  try {
    const { count } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('id', { count: 'exact', head: true })
      .eq('owner_account_id', account.id);
    if ((count || 0) >= MAX_BUSINESSES) {
      return res.status(400).json({ error: `A KuikAR account can own ${MAX_BUSINESSES} businesses for now.` });
    }

    const baseSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'business';
    let slug = '';
    for (let suffix = 1; suffix <= 100; suffix += 1) {
      const candidate = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
      if (!RESERVED_BUSINESS_SLUGS.has(candidate) && await businessSlugFree(candidate)) {
        slug = candidate;
        break;
      }
    }
    if (!slug) return res.status(400).json({ error: 'Could not find a free business name. Try a different one.' });
    if (slug.length + 1 + account.username.length > 64) {
      return res.status(400).json({ error: 'That business name is too long for a login. Choose a shorter one.' });
    }

    let authUserId = null;
    let businessId = null;
    let orgId = null;

    const { data: created, error: userError } = await supabaseAdmin.auth.admin.createUser({
      email: `${slug}.${account.username}@kuikar.com`,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: account.display_name || account.username,
        role: 'manager',
        category: 'all',
        kuikar_business: slug
      }
    });
    if (userError) throw userError;
    authUserId = created.user.id;

    const { data: business, error: businessError } = await supabaseAdmin
      .from('kuikar_businesses')
      .insert({ owner_account_id: account.id, auth_user_id: authUserId, name, slug })
      .select()
      .single();
    if (businessError) throw businessError;
    businessId = business.id;

    const { data: org, error: orgError } = await supabaseAdmin
      .from('organizations')
      .insert({
        name,
        slug,
        code: await generateOrgCode(),
        plan: 'trial',
        status: 'active',
        enabled_features: sanitizeFeatures(null),
        business_id: businessId
      })
      .select()
      .single();
    if (orgError) throw orgError;
    orgId = org.id;
    await seedOrgOptions(orgId);

    const { error: profileError } = await supabaseAdmin.from('profiles').upsert({
      id: authUserId,
      full_name: account.display_name || account.username,
      role: 'manager',
      category: 'all',
      organization_id: orgId
    }, { onConflict: 'id' });
    if (profileError) throw profileError;

    const settings = await getPlatformSettings();
    const trialEnd = new Date();
    trialEnd.setDate(trialEnd.getDate() + (settings.trial_days || 3));
    const { error: subError } = await supabaseAdmin.from('subscriptions').insert({
      user_id: authUserId,
      organization_id: orgId,
      plan: 'trial',
      status: 'trial',
      trial_start_date: new Date().toISOString(),
      trial_end_date: trialEnd.toISOString()
    });
    if (subError) throw subError;

    res.status(200).json({
      business: {
        id: businessId,
        name,
        slug,
        login: `${slug}.${account.username}@kuikar.com`,
        pos: { code: org.code }
      }
    });
  } catch (error) {
    // Put the world back as it was: no organization without its owner, no auth
    // user without a business, no half-business in the list.
    try {
      if (orgId) {
        await supabaseAdmin.from('subscriptions').delete().eq('organization_id', orgId);
        await supabaseAdmin.from('profiles').delete().eq('id', authUserId);
        await supabaseAdmin.from('organizations').delete().eq('id', orgId);
      }
    } catch { /* best effort */ }
    try { if (businessId) await supabaseAdmin.from('kuikar_businesses').delete().eq('id', businessId); } catch { /* best effort */ }
    try { if (authUserId) await supabaseAdmin.auth.admin.deleteUser(authUserId); } catch { /* best effort */ }

    console.error('Account business error:', error);
    const taken = /already registered|already exists|duplicate/i.test(error.message || '');
    res.status(400).json({
      error: taken ? 'That login is already in use. Start the business under a slightly different name.' : 'Could not start the business'
    });
  }
});

async function ownedBusiness(account, id) {
  if (!isUuid(id)) return null;
  const { data } = await supabaseAdmin
    .from('kuikar_businesses')
    .select('id, name, slug, auth_user_id')
    .eq('id', id)
    .eq('owner_account_id', account.id)
    .maybeSingle();
  return data || null;
}

const accountShopAttempts = new Map();

// A shop opened from account.kuikar.com belongs to the business, so it carries
// no login of its own: the row is attached to the business auth user and the
// business handle opens it. A person still reads it before it appears, exactly
// as for a shop that applied at the market directly.
app.post('/api/account/business/:id/shop', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountShopAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'Several shops have just been opened from here. Try again later.' });
  }

  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });

  if (req.body?.company_website) {
    return res.json({ message: 'Application received' });
  }

  const business = await ownedBusiness(account, req.params.id);
  if (!business) return res.status(404).json({ error: 'That business is not on this account' });

  const shopName = String(req.body?.shop_name || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const state = String(req.body?.state || '').trim();

  if (shopName.length < 2) return res.status(400).json({ error: 'Give the shop a name of at least two characters' });
  if (!/^[0-9+()\s-]{7,24}$/.test(phone)) return res.status(400).json({ error: 'That phone number does not look right' });
  if (!state) return res.status(400).json({ error: 'Choose the state the shop trades in' });

  try {
    const { data: existing, error: existingError } = await supabaseAdmin
      .from('marketplace_vendors')
      .select('id')
      .eq('business_id', business.id)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) return res.status(400).json({ error: 'This business already has a shop on the market' });

    const baseSlug = shopName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'shop';
    const slug = await uniqueShopSlug(baseSlug);

    const { data: shop, error: rowError } = await supabaseAdmin
      .from('marketplace_vendors')
      .insert({
        user_id: business.auth_user_id,
        business_id: business.id,
        shop_slug: slug,
        username: account.username,
        shop_name: shopName,
        owner_name: String(account.display_name || account.username),
        phone,
        email: null,
        city: req.body?.city ? String(req.body.city).trim().slice(0, 60) : null,
        state,
        category: req.body?.category ? String(req.body.category).trim().slice(0, 60) : null,
        description: String(req.body?.description || '').trim().slice(0, 1000),
        status: 'approved'
      })
      .select('id, shop_slug, shop_name, status')
      .single();
    if (rowError) throw rowError;

    // A business whose owner already set a brand on the account page wears it from the shop's first moment,
    // rather than being asked for the same logo a second time on the market's own dashboard.
    await copyBrandTo('marketplace_vendors', BRAND_FIELDS, { id: shop.id }, await businessBrand(business.id));

    res.json({ shop: { id: shop.id, slug: shop.shop_slug, name: shop.shop_name, status: shop.status } });
  } catch (error) {
    console.error('Account shop error:', error);
    const linked = /business_id/.test(error.message || '') || error.code === 'PGRST204';
    res.status(linked ? 503 : 500).json({
      error: linked ? 'Shops cannot be opened from here yet. Try again shortly.' : 'That shop could not be opened. Try again.'
    });
  }
});

// A shop can also open under the person's own login instead of a business —
// what a signed-in visitor to /start-selling gets. The account handle is the
// shop's login, and currentVendor() plus the 015 vendor policies already key
// on that user id, so no second credential is ever minted for it.
app.post('/api/account/shop', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountShopAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'Several shops have just been opened from here. Try again later.' });
  }

  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });

  if (req.body?.company_website) {
    return res.json({ message: 'Application received' });
  }

  const shopName = String(req.body?.shop_name || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const state = String(req.body?.state || '').trim();

  if (shopName.length < 2) return res.status(400).json({ error: 'Give the shop a name of at least two characters' });
  if (!/^[0-9+()\s-]{7,24}$/.test(phone)) return res.status(400).json({ error: 'That phone number does not look right' });
  if (!state) return res.status(400).json({ error: 'Choose the state the shop trades in' });

  try {
    const { data: existing, error: existingError } = await supabaseAdmin
      .from('marketplace_vendors')
      .select('id')
      .eq('user_id', account.user_id)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) return res.status(400).json({ error: 'Your account already has a shop on the market' });

    const baseSlug = shopName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'shop';
    const slug = await uniqueShopSlug(baseSlug);

    const { data: shop, error: rowError } = await supabaseAdmin
      .from('marketplace_vendors')
      .insert({
        user_id: account.user_id,
        shop_slug: slug,
        username: account.username,
        shop_name: shopName,
        owner_name: String(account.display_name || account.username),
        phone,
        email: null,
        city: req.body?.city ? String(req.body.city).trim().slice(0, 60) : null,
        state,
        category: req.body?.category ? String(req.body.category).trim().slice(0, 60) : null,
        description: String(req.body?.description || '').trim().slice(0, 1000),
        status: 'approved'
      })
      .select('id, shop_slug, shop_name, status')
      .single();
    if (rowError) throw rowError;

    res.json({ shop: { id: shop.id, slug: shop.shop_slug, name: shop.shop_name, status: shop.status } });
  } catch (error) {
    console.error('Account shop error:', error);
    const taken = /duplicate|already exists/i.test(error.message || '') || error.code === '23505';
    res.status(taken ? 400 : 500).json({
      error: taken ? 'Your account already has a shop on the market' : 'That shop could not be opened. Try again.'
    });
  }
});

const accountCompanyAttempts = new Map();

app.post('/api/account/business/:id/company', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountCompanyAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'Several applications have just been sent from here. Try again later.' });
  }

  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });

  if (req.body?.company_website_extra) {
    return res.json({ message: 'Application received' });
  }

  const business = await ownedBusiness(account, req.params.id);
  if (!business) return res.status(404).json({ error: 'That business is not on this account' });

  const companyName = String(req.body?.company_name || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const state = String(req.body?.state || '').trim();
  const website = String(req.body?.website || '').trim();

  if (companyName.length < 2) return res.status(400).json({ error: 'Give the company a name of at least two characters' });
  if (!/^[0-9+()\s-]{7,24}$/.test(phone)) return res.status(400).json({ error: 'That phone number does not look right' });
  if (!state) return res.status(400).json({ error: 'Choose the state the work is in' });
  if (website && !/^https?:\/\/.{3,}$/i.test(website)) {
    return res.status(400).json({ error: 'A website needs to start with http:// or https://' });
  }

  try {
    const { data: existing, error: existingError } = await supabaseAdmin
      .from('job_employers')
      .select('id')
      .eq('business_id', business.id)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) return res.status(400).json({ error: 'This business already hires on the job board' });

    const baseSlug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'company';
    const slug = await uniqueCompanySlug(baseSlug);

    const { data: company, error: rowError } = await supabaseAdmin
      .from('job_employers')
      .insert({
        user_id: business.auth_user_id,
        business_id: business.id,
        company_slug: slug,
        username: account.username,
        company_name: companyName,
        contact_name: String(account.display_name || account.username),
        phone,
        email: null,
        website: website ? website.slice(0, 200) : null,
        city: req.body?.city ? String(req.body.city).trim().slice(0, 60) : null,
        state,
        industry: req.body?.industry ? String(req.body.industry).trim().slice(0, 60) : null,
        about: String(req.body?.about || '').trim().slice(0, 1500),
        status: 'approved'
      })
      .select('id, company_slug, company_name, status')
      .single();
    if (rowError) throw rowError;

    // The same one picture, on the hiring page from its first moment.
    await copyBrandTo('job_employers', ['logo_url'], { id: company.id }, await businessBrand(business.id));

    res.json({ company: { id: company.id, slug: company.company_slug, name: company.company_name, status: company.status } });
  } catch (error) {
    console.error('Account company error:', error);
    const linked = /business_id/.test(error.message || '') || error.code === 'PGRST204';
    res.status(linked ? 503 : 500).json({
      error: linked ? 'Hiring cannot be set up from here yet. Try again shortly.' : 'That application could not be sent. Try again.'
    });
  }
});

const accountBrandAttempts = new Map();

const BRAND_FIELDS = ['logo_url', 'app_icon_url', 'banner_url'];

// What a business has set as its brand. An empty object covers both cases worth
// telling apart from a failure: 050 has not been applied yet, and it has but
// nobody has uploaded anything. Either way a product simply starts unpainted.
async function businessBrand(businessId) {
  const { data } = await supabaseAdmin
    .from('kuikar_businesses')
    .select(BRAND_FIELDS.join(', '))
    .eq('id', businessId)
    .maybeSingle();
  if (!data) return {};
  const brand = {};
  for (const field of BRAND_FIELDS) {
    if (data[field]) brand[field] = data[field];
  }
  return brand;
}

// Writes the brand onto one product surface. A column the table does not have
// yet costs that surface its picture and nothing more — the row being branded is
// already saved, which is the part the owner asked for.
async function copyBrandTo(table, fields, filter, brand) {
  const copy = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(brand, field)) copy[field] = brand[field];
  }
  if (!Object.keys(copy).length) return;
  let query = supabaseAdmin.from(table).update(copy);
  for (const [column, value] of Object.entries(filter)) query = query.eq(column, value);
  const { error } = await query;
  if (error) console.warn(`Brand copy to ${table} skipped:`, error.message);
}

/* The one place a business's pictures are set.

   Before this, a company with a logo had to upload it three times — at the terminal, for its shop, for its
   company on the job board — and could end up wearing three different pictures on three KuikAR surfaces. The
   business row (024) is the only thing that already links all three, so the brand lives there and this call
   copies it down. The product columns stay exactly where they are: every page still reads its own table, and
   an installed app icon on any product comes from the same file.

   A link is only accepted when it points into the owner's own brand folder in the bucket. Storage already
   lets a person write `brand/<their uid>/…` and nobody else's (050), so this is the same wall seen from the
   other side — it stops the field being used to hotlink a picture off someone else's server, which would
   otherwise appear as a company's logo, on a buyer's shop page, and inside an installed app. */
app.post('/api/account/business/:id/brand', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountBrandAttempts, ip, 10 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }

  const account = await accountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });

  const business = await ownedBusiness(account, req.params.id);
  if (!business) return res.status(404).json({ error: 'That business is not on this account' });

  const origin = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  if (!origin) return res.status(503).json({ error: 'The picture store is not reachable from the server. Try again shortly.' });
  const folder = `${origin}/storage/v1/object/public/item_images/brand/${account.user_id}/`;
  const body = req.body || {};
  const patch = {};
  for (const field of ['logo_url', 'app_icon_url', 'banner_url']) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const raw = typeof body[field] === 'string' ? body[field].trim() : '';
    if (!raw) {
      patch[field] = null;
    } else if (raw.startsWith(folder) && raw.length <= 400) {
      patch[field] = raw;
    } else {
      return res.status(400).json({ error: 'That picture link is not one this account uploaded.' });
    }
  }
  if (!Object.keys(patch).length) {
    return res.status(400).json({ error: 'Nothing to save was sent.' });
  }

  try {
    const { error: brandError } = await supabaseAdmin
      .from('kuikar_businesses')
      .update(patch)
      .eq('id', business.id);
    if (brandError) {
      // 050 not applied yet: the brand has nowhere to be kept, so nothing is copied either.
      if (/column|schema cache/i.test(brandError.message || '')) {
        return res.status(503).json({ error: 'Business branding cannot be saved here yet. Try again shortly.' });
      }
      throw brandError;
    }

    // Each product keeps its own column because each page reads its own table. A copy that fails leaves the
    // brand stored and the surface on its older picture — worth a line in the log, not worth losing the save.
    const asFilter = { business_id: business.id };
    await copyBrandTo('organizations', ['logo_url', 'app_icon_url'], asFilter, patch);
    await copyBrandTo('marketplace_vendors', BRAND_FIELDS, asFilter, patch);
    await copyBrandTo('job_employers', ['logo_url'], asFilter, patch);

    res.json({ brand: { ...business, ...patch } });
  } catch (error) {
    console.error('Account brand error:', error);
    res.status(500).json({ error: 'The brand could not be saved. Try again.' });
  }
});

/* What a till looks like and how its receipts read: the names, the two accent
   colours, the density, the receipt design and the address line. These live on the
   organization row because that is the till.

   They are written here rather than straight from the browser because the account page
   signs a person in as *themselves*, and the till's row-level rules only recognise a
   staff role on that till. Ownership of the business is the check that matters here, and
   it is the same check every other door on this page already uses. */
const TILL_TEXT = { name: 60, app_name: 40, receipt_name: 60, address: 160, phone: 40 };
const TILL_COLOURS = ['primary_color', 'button_color'];
const TILL_LAYOUTS = new Set(['classic', 'compact']);
const TILL_RECEIPTS = new Set(['classic', 'minimal']);
const accountTillAttempts = new Map();

function cleanTill(input) {
  const body = input && typeof input === 'object' ? input : {};
  const patch = {};
  for (const [field, max] of Object.entries(TILL_TEXT)) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const raw = typeof body[field] === 'string' ? body[field].trim() : '';
    patch[field] = raw.slice(0, max) || null;
  }
  for (const field of TILL_COLOURS) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const raw = String(body[field] || '').trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(raw)) return { error: 'A colour has to be a hex like #0e5d52.' };
    patch[field] = raw;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'layout')) {
    if (!TILL_LAYOUTS.has(body.layout)) return { error: 'The layout is either classic or compact.' };
    patch.layout = body.layout;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'receipt_design')) {
    if (!TILL_RECEIPTS.has(body.receipt_design)) return { error: 'The receipt is either classic or minimal.' };
    patch.receipt_design = body.receipt_design;
  }
  return { patch };
}

app.post('/api/account/business/:id/till', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountTillAttempts, ip, 10 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }
  const account = await ownerAccountFromRequest(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });
  const business = await ownedBusiness(account, req.params.id);
  if (!business) return res.status(404).json({ error: 'That business is not on this account' });

  const { patch, error: rejected } = cleanTill(req.body);
  if (rejected) return res.status(400).json({ error: rejected });
  if (!Object.keys(patch).length) return res.status(400).json({ error: 'Nothing to save was sent.' });

  const { data: org, error: readError } = await supabaseAdmin
    .from('organizations')
    .select('id')
    .eq('business_id', business.id)
    .maybeSingle();
  if (readError) {
    console.error('Account till read error:', readError);
    return res.status(500).json({ error: 'Could not read that till. Try again.' });
  }
  if (!org) return res.status(404).json({ error: 'That business has no till yet.' });

  const { error: writeError } = await supabaseAdmin.from('organizations').update(patch).eq('id', org.id);
  if (writeError) {
    console.error('Account till error:', writeError);
    return res.status(500).json({ error: 'The till settings could not be saved. Try again.' });
  }

  /* The name is the one field here that the account owns as much as the till does: the
     business is listed by it on this page and printed on a bill. Renaming only the till
     would leave the two disagreeing, so both rows take it and the sign-in handle is left
     alone — it is built from the slug, which never changes. */
  if (patch.name) {
    const { error: renameError } = await supabaseAdmin
      .from('kuikar_businesses')
      .update({ name: patch.name })
      .eq('id', business.id);
    if (renameError) console.warn('Account till rename did not reach the business row:', renameError.message);
  }

  const { data: fresh } = await supabaseAdmin
    .from('organizations')
    .select('id, name, app_name, receipt_name, address, phone, primary_color, button_color, layout, receipt_design')
    .eq('id', org.id)
    .maybeSingle();
  res.json({ till: fresh || patch, businessName: patch.name || business.name });
});

const accountOpenAttempts = new Map();
const TOOL_HOSTS = {
  market: 'https://shop.kuikar.com',
  jobs: 'https://jobs.kuikar.com',
  pos: 'https://pos.kuikar.com',
  record: 'https://record.kuikar.com',
  team: 'https://team.kuikar.com',
  ship: 'https://ship.kuikar.com'
};

// The account page does not ask for a password it already earned. The market
// opens as the person themselves, or as one of their businesses if it has a
// shop; the job board opens as a business that hires; the terminal opens the
// business. A one-time token is handed over in the address fragment, which
// never reaches a server, and the product exchanges it for its own session.
// Nothing is minted for a business the caller does not own.
app.post('/api/account/open', async (req, res) => {
  const ip = clientIp(req);
  if (limited(accountOpenAttempts, ip, 10 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of sign-ins. Try again in a few minutes.' });
  }

  // Either the person's own login or one of their businesses' logins may ask;
  // both resolve to the same account, and ownership is still checked below. A tool host
  // that keeps no Supabase session of its own arrives with the shared seal instead, which
  // is the same proof of identity its own bar is already reading.
  const account = await ownerAccountFromRequest(req) || await ssoAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in with a personal KuikAR account' });

  const tool = String(req.body?.tool || '');
  if (!TOOL_HOSTS[tool]) return res.status(400).json({ error: 'Unknown tool' });

  try {
    let targetUserId = account.user_id;
    let path = '/';

    // Records proves a document for a business, Team keeps its people and Delivery keeps its waybills, so all
   // three open exactly as the till does: as that business's own login, whose rows the roster, the ledger and the
   // board are written against.
    if (tool === 'pos' || tool === 'record' || tool === 'team' || tool === 'ship') {
      const business = await ownedBusiness(account, req.body?.business_id);
      if (!business) return res.status(404).json({ error: 'That business is not on this account' });
      targetUserId = business.auth_user_id;
    } else if (tool === 'market' || tool === 'jobs') {
      // The market door without a business is the buyer's own account.
      if (tool === 'market' && !req.body?.business_id) {
        targetUserId = account.user_id;
      } else {
        const business = await ownedBusiness(account, req.body?.business_id);
        if (!business) return res.status(404).json({ error: 'That business is not on this account' });
        const table = tool === 'market' ? 'marketplace_vendors' : 'job_employers';
        const { data: row, error: rowError } = await supabaseAdmin
          .from(table)
          .select('id')
          .eq('business_id', business.id)
          .maybeSingle();
        if (rowError) throw rowError;
        if (!row) {
          return res.status(404).json({
            error: tool === 'market' ? 'This business has no shop on the market yet' : 'This business does not hire on the job board yet'
          });
        }
        targetUserId = business.auth_user_id;
        path = '/dashboard';
      }
    }

    const { data: target, error: targetError } = await supabaseAdmin.auth.admin.getUserById(targetUserId);
    if (targetError || !target?.user?.email) throw targetError || new Error('No login for that tool');

    const { data: link, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: target.user.email
    });
    if (linkError || !link?.properties?.hashed_token) throw linkError || new Error('No token');

    res.json({ url: `${TOOL_HOSTS[tool]}${path}#sso=${link.properties.hashed_token}` });
  } catch (error) {
    console.error('Account open error:', error);
    res.status(500).json({ error: 'Could not open that tool. Try again.' });
  }
});

// =========================================
// IDENTITY (the first-listing gate)
// =========================================
//
// A shop or company opens the moment it is created and appears on its board
// labelled new. Its first listing is what waits: the owner sends a legal name,
// a NIN, driver's licence or international passport, a photo of the identity
// document and a selfie. A NIN goes to Dojah with the selfie; a licence or
// passport goes with the document photo, which Dojah matches against the face.
// No bank number is asked for. When the keys are absent the check is parked for
// a person in the console instead. The document and selfie sit in the private
// identity_docs bucket, and are deleted as soon as a decision is recorded.
//
// identity_checks has RLS on and no policies, so only the service role reads
// the number and the pictures; the public vendor/company row carries only the
// identity_status word.

const identityAttempts = new Map();

const IDENTITY_SUBJECTS = {
  shop:    { table: 'marketplace_vendors', label: 'shop' },
  company: { table: 'job_employers',       label: 'company' }
};

const ID_RULES = {
  nin:      { label: 'NIN',                pattern: /^\d{11}$/,          hint: '11 digits' },
  dl:       { label: "driver's licence",   pattern: /^[A-Za-z0-9]{6,20}$/, hint: 'the number printed on the licence' },
  passport: { label: 'international passport', pattern: /^[A-Za-z0-9]{6,12}$/, hint: 'the number printed on the passport' }
};

// These two are checked by matching the selfie against the photograph on the
// document itself; only a NIN is matched against a national record.
const ID_TYPES_WITH_DOCUMENT = new Set(['dl', 'passport']);

async function authUserFromRequest(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;
  return user;
}

async function identitySubjectFor(userId, subjectType) {
  const type = IDENTITY_SUBJECTS[subjectType] || IDENTITY_SUBJECTS.shop;
  const { data, error } = await supabaseAdmin
    .from(type.table)
    .select('id, status, identity_status, user_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data ? { ...data, type } : null;
}

async function deleteIdentityDocs(paths) {
  const real = paths.filter(Boolean);
  if (!real.length) return;
  try {
    await supabaseAdmin.storage.from('identity_docs').remove(real);
  } catch (error) {
    console.error('Identity doc cleanup error:', error);
  }
}

app.get('/api/identity/status', async (req, res) => {
  const user = await authUserFromRequest(req);
  if (!user) return res.status(401).json({ error: 'Sign in first' });

  const subjectType = req.query.subject_type === 'company' ? 'company' : 'shop';
  try {
    const subject = await identitySubjectFor(user.id, subjectType);
    if (!subject) return res.status(404).json({ error: `This login has no ${IDENTITY_SUBJECTS[subjectType].label}` });

    const { data: latest } = await supabaseAdmin
      .from('identity_checks')
      .select('status, note, created_at, decided_at')
      .eq('subject_type', subjectType)
      .eq('subject_id', subject.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    res.json({
      configured: kycConfigured(),
      status: subject.identity_status || 'none',
      subject_status: subject.status,
      latest: latest || null
    });
  } catch (error) {
    console.error('Identity status error:', error);
    res.status(503).json({ error: 'Identity checks are not switched on yet' });
  }
});

app.post('/api/identity/submit', async (req, res) => {
  const ip = clientIp(req);
  if (limited(identityAttempts, ip, 60 * 60 * 1000, 10)) {
    return res.status(429).json({ error: 'That is several attempts. Try again later.' });
  }

  const user = await authUserFromRequest(req);
  if (!user) return res.status(401).json({ error: 'Sign in first' });

  const subjectType = req.body?.subject_type === 'company' ? 'company' : 'shop';
  const subjectLabel = IDENTITY_SUBJECTS[subjectType].label;

  const legalName = String(req.body?.legal_name || '').trim().slice(0, 120);
  const idType = String(req.body?.id_type || '').toLowerCase();
  const idNumber = String(req.body?.id_number || '').replace(/\s+/g, '').toUpperCase();
  const documentPath = String(req.body?.document_path || '').trim();
  const selfiePath = String(req.body?.selfie_path || '').trim();

  if (req.body?.consent !== true) {
    return res.status(400).json({ error: 'Agree to the identity check before sending it' });
  }
  if (legalName.length < 2) {
    return res.status(400).json({ error: 'Give the full name on the identity document' });
  }
  const rule = ID_RULES[idType];
  if (!rule) return res.status(400).json({ error: "Choose NIN, driver's licence or international passport" });
  if (!rule.pattern.test(idNumber)) {
    return res.status(400).json({ error: `A ${rule.label} is ${rule.hint}` });
  }

  // Files were uploaded from this browser straight to the private bucket under
  // its own account folder; anything outside that folder is refused here as
  // well as by the storage policy.
  const prefix = `${user.id}/`;
  if (!documentPath.startsWith(prefix) || !selfiePath.startsWith(prefix)) {
    return res.status(400).json({ error: 'Those pictures did not come from this account' });
  }

  try {
    const subject = await identitySubjectFor(user.id, subjectType);
    if (!subject) return res.status(404).json({ error: `This login has no ${subjectLabel}` });
    if (subject.status !== 'approved') {
      return res.status(400).json({ error: `That ${subjectLabel} is not active` });
    }
    if (subject.identity_status === 'verified') {
      return res.json({ status: 'verified', message: 'This account is already verified.' });
    }

    const { data: live } = await supabaseAdmin
      .from('identity_checks')
      .select('id')
      .eq('subject_type', subjectType)
      .eq('subject_id', subject.id)
      .in('status', ['pending', 'verified'])
      .maybeSingle();
    if (live) {
      return res.status(409).json({ error: 'A check is already with us. Wait for its answer before sending another.' });
    }

    let result = { outcome: 'unknown', reason: 'not_configured' };
    if (kycConfigured()) {
      try {
        const download = async (path, label, limit) => {
          const { data: blob, error: downloadError } = await supabaseAdmin
            .storage.from('identity_docs').download(path);
          if (downloadError || !blob) throw downloadError || new Error(`No ${label} file`);
          const buffer = Buffer.from(await blob.arrayBuffer());
          if (buffer.length > limit) throw new Error(`${label} too large`);
          return buffer.toString('base64');
        };

        const selfieBase64 = await download(selfiePath, 'selfie', 6 * 1024 * 1024);
        const documentBase64 = ID_TYPES_WITH_DOCUMENT.has(idType)
          ? await download(documentPath, 'document', 10 * 1024 * 1024)
          : null;
        result = await verifyNigeriaId({ idType, idNumber, selfieBase64, documentBase64 });
      } catch (error) {
        console.error('Identity provider error:', error);
        result = { outcome: 'unknown', reason: 'provider_error' };
      }
    }

    const status = result.outcome === 'verified' ? 'verified'
      : result.outcome === 'rejected' ? 'rejected'
      : 'pending';

    const note = status === 'pending'
      ? 'Waiting for a person to review the identity'
      : result.outcome === 'rejected'
        ? 'The identity check did not match'
        : '';

    const { data: check, error: insertError } = await supabaseAdmin
      .from('identity_checks')
      .insert({
        subject_type: subjectType,
        subject_id: subject.id,
        account_user_id: user.id,
        legal_name: legalName,
        id_type: idType,
        id_number: idNumber,
        id_tail: idNumber.slice(-4),
        document_path: documentPath,
        selfie_path: selfiePath,
        status,
        provider: kycConfigured() ? 'dojah' : 'manual',
        provider_result: result.raw || null,
        note
      })
      .select('id, status')
      .single();
    if (insertError) throw insertError;

    const { error: subjectError } = await supabaseAdmin
      .from(subject.type.table)
      .update({ identity_status: status })
      .eq('id', subject.id);
    if (subjectError) throw subjectError;

    if (status !== 'pending') {
      await deleteIdentityDocs([documentPath, selfiePath]);
    }

    const messages = {
      verified: 'Identity verified. You can post your first listing now.',
      rejected: 'The identity check did not match. Try again with the exact details on the document.',
      pending: 'Received. A person will check it and the dashboard will show the answer.'
    };
    res.json({ status, check_id: check.id, message: messages[status] });
  } catch (error) {
    console.error('Identity submit error:', error);
    if (error.code === '23505') {
      return res.status(409).json({ error: 'A check is already with us. Wait for its answer before sending another.' });
    }
    res.status(500).json({ error: 'The identity check could not be sent. Try again.' });
  }
});

// ---------- The console's side ----------

app.get('/api/admin/identity', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Not allowed' });

  const status = ['pending', 'verified', 'rejected'].includes(req.query.status)
    ? req.query.status
    : 'pending';

  try {
    const { data: checks, error } = await supabaseAdmin
      .from('identity_checks')
      .select('id, subject_type, subject_id, legal_name, id_type, id_tail, status, provider, note, created_at, decided_at')
      .eq('status', status)
      .order('created_at', { ascending: true })
      .limit(200);
    if (error) throw error;

    const shopIds = checks.filter((c) => c.subject_type === 'shop').map((c) => c.subject_id);
    const companyIds = checks.filter((c) => c.subject_type === 'company').map((c) => c.subject_id);

    const [{ data: shops }, { data: companies }] = await Promise.all([
      shopIds.length
        ? supabaseAdmin.from('marketplace_vendors').select('id, shop_name, shop_slug, status, identity_status, is_demo').in('id', shopIds)
        : Promise.resolve({ data: [] }),
      companyIds.length
        ? supabaseAdmin.from('job_employers').select('id, company_name, company_slug, status, identity_status, is_demo').in('id', companyIds)
        : Promise.resolve({ data: [] })
    ]);

    const subjects = new Map();
    (shops || []).forEach((row) => subjects.set(row.id, { name: row.shop_name, slug: row.shop_slug, status: row.status, identity_status: row.identity_status, is_demo: row.is_demo }));
    (companies || []).forEach((row) => subjects.set(row.id, { name: row.company_name, slug: row.company_slug, status: row.status, identity_status: row.identity_status, is_demo: row.is_demo }));

    res.json({
      checks: checks.map((check) => ({ ...check, subject: subjects.get(check.subject_id) || null }))
    });
  } catch (error) {
    console.error('Admin identity list error:', error);
    res.status(500).json({ error: 'Could not read the identity queue' });
  }
});

// verified = give the mark; none = take it away. Any submission still pending
// is decided in the same write, and its photographs are deleted, so the seller
// is never left looking at a check that can no longer be answered.
app.post('/api/admin/identity/subjects/:type/:id', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Not allowed' });

  const subjectType = String(req.params.type || '');
  if (!IDENTITY_SUBJECTS[subjectType]) return res.status(400).json({ error: 'That is not a shop or a company' });
  const decision = req.body?.decision === 'verified' ? 'verified'
    : req.body?.decision === 'none' ? 'none'
    : null;
  if (!decision) return res.status(400).json({ error: 'Choose verified or none' });

  const table = IDENTITY_SUBJECTS[subjectType].table;
  const nameColumn = subjectType === 'shop' ? 'shop_name' : 'company_name';
  const slugColumn = subjectType === 'shop' ? 'shop_slug' : 'company_slug';
  const note = String(req.body?.note || '').trim().slice(0, 500);

  try {
    const { data: subject, error } = await supabaseAdmin
      .from(table)
      .select(`id, ${nameColumn}, ${slugColumn}, status, identity_status`)
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!subject) return res.status(404).json({ error: 'No business by that id' });

    const { data: live } = await supabaseAdmin
      .from('identity_checks')
      .select('id, status, document_path, selfie_path')
      .eq('subject_type', subjectType)
      .eq('subject_id', subject.id)
      .in('status', ['pending', 'verified'])
      .maybeSingle();

    let closedPaths = null;
    if (live && (decision === 'none' || live.status === 'pending')) {
      const { error: checkError } = await supabaseAdmin
        .from('identity_checks')
        .update({
          status: decision === 'verified' ? 'verified' : 'rejected',
          note: note || (decision === 'verified'
            ? 'Verified by KuikAR by hand'
            : live.status === 'pending' ? 'Withdrawn by KuikAR before review' : 'Verification withdrawn by KuikAR'),
          decided_by: caller.user.id,
          decided_at: new Date().toISOString()
        })
        .eq('id', live.id);
      if (checkError) throw checkError;
      closedPaths = [live.document_path, live.selfie_path];
    }

    const { error: subjectError } = await supabaseAdmin
      .from(table)
      .update({ identity_status: decision })
      .eq('id', subject.id);
    if (subjectError) throw subjectError;

    if (closedPaths) await deleteIdentityDocs(closedPaths);

    const detail = `${subject[nameColumn]} (${subject[slugColumn]}): identity ${subject.identity_status || 'none'} to ${decision} by hand`;
    if (subjectType === 'shop') {
      await logMarketModeration(caller, `identity.${decision}`, 'vendor', subject.id, detail);
    } else {
      await logJobModeration(caller, `identity.${decision}`, 'employer', subject.id, detail);
    }

    res.json({ status: decision });
  } catch (error) {
    console.error('Admin identity subject decide error:', error);
    res.status(500).json({ error: 'Could not record that decision' });
  }
});

app.get('/api/admin/identity/:id/docs', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Not allowed' });

  const column = req.query.kind === 'selfie' ? 'selfie_path' : 'document_path';
  const { data: check, error } = await supabaseAdmin
    .from('identity_checks')
    .select('id, document_path, selfie_path')
    .eq('id', req.params.id)
    .maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not read that check' });
  if (!check) return res.status(404).json({ error: 'No such check' });

  const path = check[column];
  if (!path) return res.status(404).json({ error: 'That picture is no longer kept' });

  const { data: signed, error: signError } = await supabaseAdmin
    .storage.from('identity_docs').createSignedUrl(path, 300);
  if (signError || !signed?.signedUrl) {
    return res.status(404).json({ error: 'That picture is no longer kept' });
  }
  res.json({ url: signed.signedUrl, expires_in: 300 });
});

app.post('/api/admin/identity/:id/decide', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Not allowed' });

  const decision = req.body?.decision === 'verified' ? 'verified'
    : req.body?.decision === 'rejected' ? 'rejected'
    : null;
  if (!decision) return res.status(400).json({ error: 'Choose verified or rejected' });
  const note = String(req.body?.note || '').trim().slice(0, 500);

  try {
    const { data: check, error } = await supabaseAdmin
      .from('identity_checks')
      .select('id, subject_type, subject_id, status, document_path, selfie_path')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!check) return res.status(404).json({ error: 'No such check' });

    const { error: updateError } = await supabaseAdmin
      .from('identity_checks')
      .update({
        status: decision,
        note: note || (decision === 'verified' ? 'Checked by KuikAR' : 'Not accepted by KuikAR'),
        decided_by: caller.user.id,
        decided_at: new Date().toISOString()
      })
      .eq('id', check.id);
    if (updateError) throw updateError;

    const table = check.subject_type === 'company' ? 'job_employers' : 'marketplace_vendors';
    const { error: subjectError } = await supabaseAdmin
      .from(table)
      .update({ identity_status: decision })
      .eq('id', check.subject_id);
    if (subjectError) throw subjectError;

    await deleteIdentityDocs([check.document_path, check.selfie_path]);

    /* A check that came back either way is news somebody is waiting on, and a refusal they
       never read leaves them thinking the board is simply not answering. Only a market shop
       has a bell of its own here; a Jobs company is told the way it always was. */
    if (table === 'marketplace_vendors') {
      const event = decision === 'verified' ? 'verified' : 'identity_rejected';
      await noticeShop(check.subject_id, event, note);
      if (decision !== 'verified') {
        const { data: shop } = await supabaseAdmin
          .from('marketplace_vendors')
          .select('id, user_id, shop_name')
          .eq('id', check.subject_id)
          .maybeSingle();
        mailPerson(shop?.user_id, 'KuikAR could not accept your identity check',
          `${shop?.shop_name || 'Your shop'} is still on the board, but the tick needs documents `
          + `KuikAR can read.\n\n`
          + (note ? `What was wrong: ${note}\n\n` : '')
          + `Ask about it here: ${SUPPORT_URL}\n\nKuikAR`);
      }
    } else {
      const { data: company } = await supabaseAdmin
        .from('job_employers')
        .select('id, user_id, company_name')
        .eq('id', check.subject_id)
        .maybeSingle();
      await noticeCompany(check.subject_id, decision === 'verified' ? 'verified' : 'identity_rejected', note);
      if (decision !== 'verified') {
        mailPerson(company?.user_id, 'KuikAR could not accept your identity check',
          `${company?.company_name || 'Your company'} can still be seen on KuikAR Jobs, but the tick `
          + `needs documents KuikAR can read.\n\n`
          + (note ? `What was wrong: ${note}\n\n` : '')
          + `Ask about it here: https://jobs.kuikar.com/dashboard/verify\n\nKuikAR`);
      }
    }

    res.json({ id: check.id, status: decision });
  } catch (error) {
    console.error('Admin identity decide error:', error);
    res.status(500).json({ error: 'Could not record that decision' });
  }
});

// =========================================
// ADS (ads.kuikar.com)
// =========================================

// Short links: shorten.kuikar.com is the one page that makes them. Each link
// then lives on one of three short hosts (s./l./sl.kuikar.com/<word>), which
// are separate namespaces — the same word on two hosts is two different links —
// and each host shows one ad before handing the visitor to the real page. The
// tables (043, 044, 045) are service-role only; every rule below is the API's,
// because a browser never touches ads_links or ads_creatives.
//
// A signed-in KuIKAR account is read from the shared sign-in cookie — the same
// seal every product uses — so a member owns their links with no second login.
// Signed-out visitors can still shorten, but only with a random code.

// The three hosts a short link can live on; each is its own namespace and the
// host is chosen at random when the link is made, then stored on its row.
const AD_SHORT_HOSTS = ['s.kuikar.com', 'l.kuikar.com', 'sl.kuikar.com'];
const AD_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]$/;
const AD_WORD_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,22}[A-Za-z0-9]$/;
const AD_LINK_CAP = 50;
const AD_REPORT_REASONS = ['adult', 'malware', 'phishing', 'spam', 'other'];

// Words the platform itself answers for, so no short link can imitate a door.
const AD_WORDS_RESERVED = new Set([
  'www', 'api', 'admin', 'pos', 'shop', 'market', 'jobs', 'ads', 'mail',
  'shorten', 'links', 's', 'support', 'account', 'login', 'signin', 'signup',
  'auth', 'status', 'help', 'docs', 'legal', 'terms', 'privacy', 'contact',
  'bin', 'restore', 'report', 'about', 'home', 'assets', 'landing', 'static',
  'cdn', 'blog', 'pay', 'team', 'earn', 'ship', 'app', 'dashboard', 'my',
  'new', 'edit', 'delete', 'settings', 'kuikar', 'official', 'security', 'abuse'
]);

const adsLinkAttempts = new Map();
const adsResolveAttempts = new Map();
const adsClickAttempts = new Map();
const adsReportAttempts = new Map();
const adsEditAttempts = new Map();

// The signed-in account behind a request, or null. Ads has no login of its
// own: a member is whoever holds the sealed shared cookie.
async function adSignedIn(req) {
  const opened = ssoOpen(cookieValue(req, SSO_COOKIE));
  if (!opened) return null;
  const { data } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('user_id, seal_revoked_at')
    .eq('user_id', opened.u)
    .maybeSingle();
  return data && sealHonoured(opened, data.seal_revoked_at) ? opened.u : null;
}

// Letters and digits in both cases, without the characters people misread
// (0/O/o, 1/l/I). Five of these is 550 million combinations; repetition is
// allowed on purpose (a code may repeat a letter), and collisions are still
// checked, not assumed. Codes are case-sensitive: Dt2D3 is not dt2d3.
const AD_SLUG_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
// The characters people misread, which a signed-out visitor's code leans on.
const AD_SLUG_CONFUSING = '0Oo1lI';
// A guest code is five characters with at most two clean ones. Picking a tier
// by its size makes one draw uniform over the whole 7,144,416-code pool:
// 0 clean = 6^5 = 7,776 · 1 clean = 5·56·6^4 = 362,880 · 2 clean = 10·56^2·6^3 = 6,773,760.
const AD_GUEST_TIERS = [0, 1, 2].map((clean) => ({
  clean,
  size: [1, 5, 10][clean] * AD_SLUG_ALPHABET.length ** clean * AD_SLUG_CONFUSING.length ** (5 - clean)
}));
const AD_GUEST_POOL = AD_GUEST_TIERS.reduce((n, tier) => n + tier.size, 0);

function newAdSlug() {
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    out += AD_SLUG_ALPHABET[crypto.randomInt(0, AD_SLUG_ALPHABET.length)];
  }
  return out;
}

function newAdGuestSlug() {
  let roll = crypto.randomInt(0, AD_GUEST_POOL);
  let clean = 2;
  for (const tier of AD_GUEST_TIERS) {
    if (roll < tier.size) { clean = tier.clean; break; }
    roll -= tier.size;
  }
  const spots = [0, 1, 2, 3, 4];
  for (let i = spots.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  const used = new Set(spots.slice(0, clean));
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    const pool = used.has(i) ? AD_SLUG_ALPHABET : AD_SLUG_CONFUSING;
    out += pool[crypto.randomInt(0, pool.length)];
  }
  return out;
}

// The host is part of the link: l., s. and sl. are three namespaces, so the
// host is chosen at random per link and stored on the row (045).
function newAdShortHost() {
  return AD_SHORT_HOSTS[crypto.randomInt(0, AD_SHORT_HOSTS.length)];
}

function adShortUrl(host, slug) {
  return `https://${host}/${slug}`;
}

// The short host a request names, or null when it is missing or not ours.
function adHostParam(req) {
  const host = String(req.query?.host || req.body?.host || '').trim().toLowerCase();
  return AD_SHORT_HOSTS.includes(host) ? host : null;
}

function adSlugValid(slug) {
  return AD_SLUG_RE.test(String(slug || ''));
}

// A custom word keeps the case the member typed; one word is still one link,
function adWordProblem(raw) {
  const word = String(raw || '').trim();
  if (!AD_WORD_RE.test(word)) {
    return 'Words are 3–24 characters: letters, numbers or hyphens, and start and end with a letter or number.';
  }
  if (AD_WORDS_RESERVED.has(word.toLowerCase())) return 'That word is kept for KuikAR. Try another.';
  return null;
}

// Why a typed address cannot become a short link — or null when it can.
function adTargetProblem(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return 'That does not look like a web address.';
  }
  const host = url.hostname.toLowerCase();
  if (!/^https?:$/.test(url.protocol)) return 'Short links go to http or https pages.';
  if (url.username || url.password) return 'Remove the login from the address first.';
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return 'That address is not public.';
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[') || host.includes(':')) {
    return 'Use the site name, not the numbers behind it.';
  }
  if (!host.includes('.')) return 'That address is missing its ending.';
  if (host === 'ads.kuikar.com' || host === 'shorten.kuikar.com' || host === 'earn.kuikar.com' || AD_SHORT_HOSTS.includes(host)) {
    return 'A short link cannot point at itself.';
  }
  if (url.href.length > 2000) return 'That address is too long.';
  return null;
}

// ---------------------------------------------------------------------------
// Destination screening
//
// Every new or edited destination is checked before the link is saved:
//   1. the name must resolve to a public address (no localhost / private ranges)
//   2. Cloudflare's 1.1.1.3 family resolver must not return its block page
//      (malware + adult blocklists; free, no key)
//   3. Google Safe Browsing when SAFE_BROWSING_KEY is set (optional, free)
//   4. the page itself is opened and its title/meta/text scanned for adult
//      words; redirects are followed a few hops and re-checked each hop
// Clean/unchecked is saved; flagged refuses the link with the reason. This is
// a best-effort gate, not a guarantee — visitors can also report a link and a
// platform admin can block it from the console.
// ---------------------------------------------------------------------------

const AD_PAGE_LIMIT = 65536;
const AD_SCREEN_UA = 'KuikAR-LinkCheck/1.0 (+https://kuikar.com)';

// Adult words screened on the destination page. Deliberately no bare "sex" or
// "adult": those are ordinary news and health words.
const AD_ADULT_RE = /\b(porn\w*|porno\w*|xxx+|x-rated|nudes?|nudity|naked|erotic\w*|hentai|rule34|onlyfans|camgirls?|camwhores?|blowjobs?|handjobs?|milfs?|bdsm|fetish\w*|prostitut\w*|escorts?|hookups?|nsfw|puss(?:y|ies)|dildos?|orgasm\w*|masturbat\w*|sexcam\w*|sexting|strippers?|stripclub\w*|brothel\w*|incest|bestiality|sexvideos?|sexmovies?|sextoys?|adultvideos?|adultmovies?|pornography|hardcoreporn|softcore|brazzers|pornhub|xvideos|xhamster|redtube|xnxx|chaturbate|stripchat)\b/i;

function adPrivateAddress(address) {
  const a = String(address || '').toLowerCase();
  if (a.includes(':')) {
    if (a === '::' || a === '::1') return true;
    if (a.startsWith('fe80') || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('ff')) return true;
    const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return adPrivateAddress(mapped[1]);
    return false;
  }
  const parts = a.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [p1, p2] = parts;
  if (p1 === 0 || p1 === 10 || p1 === 127) return true;
  if (p1 === 169 && p2 === 254) return true;
  if (p1 === 172 && p2 >= 16 && p2 <= 31) return true;
  if (p1 === 192 && p2 === 168) return true;
  if (p1 === 100 && p2 >= 64 && p2 <= 127) return true;
  if (p1 === 198 && (p2 === 18 || p2 === 19)) return true;
  if (p1 >= 224) return true;
  return false;
}

// True only when the name resolves AND every answer is a public address.
async function adHostResolvesPublic(host) {
  if (!host || host.startsWith('[')) return false;
  let addresses;
  try {
    addresses = await dnsLookup(host, { all: true });
  } catch {
    return false;
  }
  if (!addresses || !addresses.length) return false;
  return !addresses.some(a => adPrivateAddress(a.address));
}

// Cloudflare's family resolver (1.1.1.3) answers 0.0.0.0 for names on its
// malware or adult blocklists. A failed lookup fails open: DNS above already
// proved the name resolves, and a resolver outage is not the link's fault.
async function adFamilyFiltered(host) {
  try {
    const response = await fetch(
      `https://family.cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
      { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) }
    );
    if (!response.ok) return false;
    const data = await response.json();
    const answers = Array.isArray(data?.Answer) ? data.Answer : [];
    return answers.some(a => a && a.type === 1 && (a.data === '0.0.0.0' || a.data === '::'));
  } catch {
    return false;
  }
}

async function adSafeBrowsingHit(href) {
  const key = process.env.SAFE_BROWSING_KEY;
  if (!key) return false;
  try {
    const response = await fetch(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({
          client: { clientId: 'kuikar-ads', clientVersion: '1.0' },
          threatInfo: {
            threatTypes: ['MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION'],
            platformTypes: ['ANY_PLATFORM'],
            threatEntryTypes: ['URL'],
            threatEntries: [{ url: href }]
          }
        })
      }
    );
    if (!response.ok) return false;
    const data = await response.json();
    return Array.isArray(data?.matches) && data.matches.length > 0;
  } catch {
    return false;
  }
}

// Opens the destination (following redirects by hand, re-checking each hop)
// and reads the first 64 KB for adult words. Returns { adult } | { stopped }
// (a hop led somewhere private) | { clean } | { unreachable }.
async function adPageLooksAdult(startHref) {
  let current = startHref;
  for (let hop = 0; hop < 4; hop += 1) {
    if (adTargetProblem(current)) return { stopped: true };
    const host = new URL(current).hostname.toLowerCase();
    if (!(await adHostResolvesPublic(host))) return { stopped: true };

    let response;
    try {
      response = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: {
          'user-agent': AD_SCREEN_UA,
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5'
        }
      });
    } catch {
      return { unreachable: true };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      try { if (response.body) await response.body.cancel(); } catch { /* nothing to free */ }
      if (!location) return { unreachable: true };
      try {
        current = new URL(location, current).href;
      } catch {
        return { unreachable: true };
      }
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      try { if (response.body) await response.body.cancel(); } catch { /* nothing to free */ }
      return { unreachable: true };
    }

    const type = String(response.headers.get('content-type') || '').toLowerCase();
    if (type && !type.includes('html') && !type.includes('text/plain')) {
      try { if (response.body) await response.body.cancel(); } catch { /* nothing to free */ }
      return { clean: true };
    }

    let html = '';
    try {
      const reader = response.body?.getReader();
      if (!reader) {
        html = (await response.text()).slice(0, AD_PAGE_LIMIT);
      } else {
        const chunks = [];
        let total = 0;
        while (total < AD_PAGE_LIMIT) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(Buffer.from(value));
          total += value.length;
        }
        try { await reader.cancel(); } catch { /* already done */ }
        html = Buffer.concat(chunks).toString('utf8').slice(0, AD_PAGE_LIMIT);
      }
    } catch {
      return { unreachable: true };
    }

    const title = (html.match(/<title[^>]*>([\s\S]{0,300}?)<\/title>/i) || [])[1] || '';
    const metas = [...html.matchAll(/<meta[^>]+content\s*=\s*["']([^"']{0,400})["']/gi)]
      .map(m => m[1])
      .join(' ');
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&[a-z#0-9]+;/gi, ' ');
    if (AD_ADULT_RE.test(`${title} ${metas} ${text}`)) return { adult: true };
    return { clean: true };
  }
  return { unreachable: true };
}

// { result: 'clean' | 'unchecked' | 'flagged', message? }
async function screenAdTarget(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return { result: 'flagged', message: 'That does not look like a web address.' };
  }
  const host = url.hostname.toLowerCase();

  let addresses;
  try {
    addresses = await dnsLookup(host, { all: true });
  } catch {
    return { result: 'flagged', message: 'That site could not be found. Check the address.' };
  }
  if (!addresses || !addresses.length) {
    return { result: 'flagged', message: 'That site could not be found. Check the address.' };
  }
  if (addresses.some(a => adPrivateAddress(a.address))) {
    return { result: 'flagged', message: 'That address is not public.' };
  }
  if (await adFamilyFiltered(host)) {
    return { result: 'flagged', message: 'That site is on a blocklist for harmful or adult content.' };
  }
  if (await adSafeBrowsingHit(href)) {
    return { result: 'flagged', message: 'That site is on a known unsafe list.' };
  }

  const page = await adPageLooksAdult(href);
  if (page.adult) {
    return { result: 'flagged', message: 'That page looks like adult content. KuikAR links only open safe pages.' };
  }
  if (page.stopped) {
    return { result: 'flagged', message: 'That page redirects to a private address.' };
  }
  if (page.unreachable) return { result: 'unchecked' };
  return { result: 'clean' };
}

// The shape sent to the owner's /links page.
function adLinkView(row) {
  let host = '';
  try { host = new URL(row.target_url).hostname; } catch { /* keep '' */ }
  const shortHost = AD_SHORT_HOSTS.includes(row.host) ? row.host : AD_SHORT_HOSTS[0];
  const view = {
    slug: row.slug,
    short_host: shortHost,
    short_url: adShortUrl(shortHost, row.slug),
    target: row.target_url,
    host,
    clicks: row.clicks || 0,
    custom: Boolean(row.custom),
    screen: row.screen_result || 'unchecked',
    created_at: row.created_at,
    last_opened_at: row.last_opened_at,
    last_click_at: row.last_click_at
  };
  if (row.status === 'binned') {
    view.binned_at = row.binned_at;
    const ends = new Date(row.binned_at).getTime() + 30 * 24 * 60 * 60 * 1000;
    view.days_left = Math.max(0, Math.ceil((ends - Date.now()) / (24 * 60 * 60 * 1000)));
  }
  return view;
}

// One of the caller's own links, swept first. Sends the response and returns
// null when the link is missing, not theirs, or the tables are not ready.
async function adOwnLink(req, res, userId, rawSlug) {
  const slug = String(rawSlug || '');
  const host = adHostParam(req);
  if (!adSlugValid(slug) || !host) {
    res.status(404).json({ error: 'That link is not here.' });
    return null;
  }
  await supabaseAdmin.rpc('ads_links_sweep');
  const { data, error } = await supabaseAdmin
    .from('ads_links')
    .select('id, host, slug, target_url, status, owner_user_id, custom, clicks, binned_at')
    .eq('host', host)
    .eq('slug', slug)
    .maybeSingle();
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      res.status(503).json({ error: 'Short links are not switched on yet.' });
      return null;
    }
    serverError(req, res, error);
    return null;
  }
  if (!data || data.owner_user_id !== userId) {
    res.status(404).json({ error: 'That link is not here.' });
    return null;
  }
  return data;
}

app.post('/api/ads/links', async (req, res) => {
  const ip = clientIp(req);
  const userId = await adSignedIn(req);

  const rawWord = String(req.body?.word || '').trim();
  if (rawWord && !userId) {
    return res.status(403).json({ error: 'Sign in to choose your own word.' });
  }

  if (userId) {
    if (limited(adsLinkAttempts, `u:${userId}`, 60 * 60 * 1000, 60)) {
      return res.status(429).json({ error: 'Sixty links an hour is the limit. Try again later.' });
    }
  } else if (limited(adsLinkAttempts, ip, 60 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'Twenty links an hour is the limit. Sign in for more.' });
  }

  const raw = String(req.body?.url || '').trim();
  if (!raw) return res.status(400).json({ error: 'Paste a link to shorten.' });
  const problem = adTargetProblem(raw);
  if (problem) return res.status(400).json({ error: problem });
  const href = new URL(raw).href;

  let word = null;
  if (rawWord) {
    const wordProblem = adWordProblem(rawWord);
    if (wordProblem) return res.status(400).json({ error: wordProblem });
    word = rawWord;
  }

  if (userId) {
    const { count, error: countError } = await supabaseAdmin
      .from('ads_links')
      .select('id', { count: 'exact', head: true })
      .eq('owner_user_id', userId)
      .in('status', ['live', 'binned']);
    if (countError) {
      if (countError.code === '42P01' || countError.code === 'PGRST205') {
        return res.status(503).json({ error: 'Short links are not switched on yet.' });
      }
      return serverError(req, res, countError);
    }
    if ((count || 0) >= AD_LINK_CAP) {
      return res.status(400).json({ error: "Fifty links is one account's limit. Delete one first." });
    }
  }

  const screen = await screenAdTarget(href);
  if (screen.result === 'flagged') return res.status(400).json({ error: screen.message });

  const screenedAt = new Date().toISOString();
  const host = newAdShortHost();
  const insertLink = (slug) => supabaseAdmin
    .from('ads_links')
    .insert({
      host,
      slug,
      target_url: href,
      owner_user_id: userId,
      custom: Boolean(word),
      screen_result: screen.result,
      screened_at: screenedAt
    });

  if (word) {
    const { error } = await insertLink(word);
    if (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'That word is already taken. Try another.' });
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return res.status(503).json({ error: 'Short links are not switched on yet.' });
      }
      return serverError(req, res, error);
    }
    res.set('cache-control', 'no-store');
    return res.json({
      slug: word,
      host,
      short_url: adShortUrl(host, word),
      custom: true,
      signed_in: true,
      screen: screen.result
    });
  }

  // A signed-out visitor gets five tries from the lookalike-heavy pool, then
  // five from the clean one; a signed-in member always gets the clean pool.
  const tries = userId ? 5 : 10;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const slug = !userId && attempt < 5 ? newAdGuestSlug() : newAdSlug();
    const { error } = await insertLink(slug);
    if (!error) {
      res.set('cache-control', 'no-store');
      return res.json({
        slug,
        host,
        short_url: adShortUrl(host, slug),
        custom: false,
        signed_in: Boolean(userId),
        screen: screen.result
      });
    }
    // 23505 = a collision (or an old database without the table, which the
    // next line turns into an honest refusal rather than a retry loop).
    if (error.code !== '23505') {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return res.status(503).json({ error: 'Short links are not switched on yet.' });
      }
      return serverError(req, res, error);
    }
  }
  return res.status(503).json({ error: 'Could not pick a name. Try once more.' });
});

app.get('/api/ads/links', async (req, res) => {
  const userId = await adSignedIn(req);
  if (!userId) return res.status(401).json({ error: 'Sign in to see your links.' });

  const { error: sweepError } = await supabaseAdmin.rpc('ads_links_sweep');
  if (sweepError && ['42P01', 'PGRST205', '42883'].includes(sweepError.code)) {
    return res.status(503).json({ error: 'Short links are not switched on yet.' });
  }

  const { data, error } = await supabaseAdmin
    .from('ads_links')
    .select('host, slug, target_url, clicks, status, custom, screen_result, created_at, last_opened_at, last_click_at, binned_at')
    .eq('owner_user_id', userId)
    .in('status', ['live', 'binned'])
    .order('created_at', { ascending: false });
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      return res.status(503).json({ error: 'Short links are not switched on yet.' });
    }
    return serverError(req, res, error);
  }
  const rows = data || [];
  res.set('cache-control', 'no-store');
  res.json({
    links: rows.filter(r => r.status === 'live').map(adLinkView),
    bin: rows.filter(r => r.status === 'binned').map(adLinkView),
    cap: AD_LINK_CAP
  });
});

app.patch('/api/ads/links/:slug', async (req, res) => {
  const userId = await adSignedIn(req);
  if (!userId) return res.status(401).json({ error: 'Sign in to change your links.' });
  if (limited(adsEditAttempts, `u:${userId}`, 60 * 60 * 1000, 120)) {
    return res.status(429).json({ error: 'Too many changes in an hour. Try again later.' });
  }

  const row = await adOwnLink(req, res, userId, req.params.slug);
  if (!row) return;
  if (row.status === 'blocked') {
    return res.status(409).json({ error: 'KuikAR has taken this link down. It cannot be changed.' });
  }
  if (row.status !== 'live') {
    return res.status(409).json({ error: 'Restore this link from the bin before changing where it goes.' });
  }

  const raw = String(req.body?.url || '').trim();
  if (!raw) return res.status(400).json({ error: 'Paste the new address.' });
  const problem = adTargetProblem(raw);
  if (problem) return res.status(400).json({ error: problem });
  const href = new URL(raw).href;

  if (href === row.target_url) {
    res.set('cache-control', 'no-store');
    return res.json(adLinkView(row));
  }

  const screen = await screenAdTarget(href);
  if (screen.result === 'flagged') return res.status(400).json({ error: screen.message });

  const now = new Date().toISOString();
  const { data: updated, error } = await supabaseAdmin
    .from('ads_links')
    .update({ target_url: href, screen_result: screen.result, screened_at: now, last_opened_at: now })
    .eq('id', row.id)
    .eq('status', 'live')
    .select('host, slug, target_url, clicks, status, custom, screen_result, created_at, last_opened_at, last_click_at, binned_at')
    .maybeSingle();
  if (error) return serverError(req, res, error);
  if (!updated) return res.status(409).json({ error: 'That link changed meanwhile. Reload and try again.' });
  res.set('cache-control', 'no-store');
  res.json(adLinkView(updated));
});

app.delete('/api/ads/links/:slug', async (req, res) => {
  const userId = await adSignedIn(req);
  if (!userId) return res.status(401).json({ error: 'Sign in to remove your links.' });

  const row = await adOwnLink(req, res, userId, req.params.slug);
  if (!row) return;
  if (row.status === 'blocked') {
    return res.status(409).json({ error: 'KuikAR has taken this link down. It cannot be restored.' });
  }

  if (row.status === 'live') {
    const { error } = await supabaseAdmin
      .from('ads_links')
      .update({ status: 'binned', binned_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('status', 'live');
    if (error) return serverError(req, res, error);
    res.set('cache-control', 'no-store');
    return res.json({ slug: row.slug, binned: true });
  }

  // Already in the bin: deleting again removes it for good.
  const { error } = await supabaseAdmin.from('ads_links').delete().eq('id', row.id);
  if (error) return serverError(req, res, error);
  res.set('cache-control', 'no-store');
  res.json({ slug: row.slug, deleted: true });
});

app.post('/api/ads/links/:slug/restore', async (req, res) => {
  const userId = await adSignedIn(req);
  if (!userId) return res.status(401).json({ error: 'Sign in to restore your links.' });

  const row = await adOwnLink(req, res, userId, req.params.slug);
  if (!row) return;
  if (row.status === 'blocked') {
    return res.status(409).json({ error: 'KuikAR has taken this link down. It cannot be restored.' });
  }
  if (row.status !== 'binned') {
    return res.status(409).json({ error: 'That link is already live.' });
  }

  const { error } = await supabaseAdmin
    .from('ads_links')
    .update({ status: 'live', binned_at: null, last_opened_at: new Date().toISOString() })
    .eq('id', row.id)
    .eq('status', 'binned');
  if (error) return serverError(req, res, error);
  res.set('cache-control', 'no-store');
  res.json({ slug: row.slug, host: row.host, restored: true, short_url: adShortUrl(row.host, row.slug) });
});

app.get('/api/ads/link/:slug', async (req, res) => {
  const ip = clientIp(req);
  if (limited(adsResolveAttempts, ip, 60 * 60 * 1000, 600)) {
    return res.status(429).json({ error: 'Too many openings. Try again in a while.' });
  }

  const slug = String(req.params.slug || '');
  const host = adHostParam(req);
  if (!adSlugValid(slug) || !host) {
    return res.status(404).json({ error: 'That link is not here.' });
  }

  // One call sweeps the clock, refuses blocked/binned/expired links and stamps
  // the opening, so a link's life is decided in exactly one place (044/045).
  const { data: target, error } = await supabaseAdmin.rpc('ads_link_open', { p_host: host, p_slug: slug });
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || error.code === '42883') {
      return res.status(503).json({ error: 'Short links are not switched on yet.' });
    }
    return serverError(req, res, error);
  }
  if (!target) return res.status(404).json({ error: 'That link is not here.' });

  // An intercepted door is a surface somebody can buy (051). When a sponsor holds it,
  // their ad shows and the painted door is the view they are billed for; when nobody
  // does, or advertising is not switched on, the platform's own creative runs instead.
  const sponsor = await adSpotCreative('intercept_door', adVisitorKey(req));

  let creative = sponsor ? sponsor.creative : null;
  if (!creative) {
    const { data: ads } = await supabaseAdmin
      .from('ads_creatives')
      .select('brand, headline, body, cta, href, tone')
      .eq('active', true);
    creative = ads && ads.length ? ads[crypto.randomInt(0, ads.length)] : null;
  }

  // The destination is shown as its site name, not its path: the visitor is
  // told where the door leads before the ad is counted, and a scraper cannot
  // harvest targets without clicking through the same door as a person.
  res.set('cache-control', 'no-store');
  res.json({
    slug,
    destination: new URL(target).hostname,
    creative,
    // The door page beacons the click to the campaign as well, so the advertiser's
    // count of people who went through matches the one they are billed from.
    campaign: sponsor ? sponsor.slug : null
  });
});

app.post('/api/ads/link/:slug/click', async (req, res) => {
  const ip = clientIp(req);
  if (limited(adsClickAttempts, ip, 60 * 60 * 1000, 600)) {
    return res.status(429).json({ error: 'Too many openings. Try again in a while.' });
  }

  const slug = String(req.params.slug || '');
  const host = adHostParam(req);
  if (!adSlugValid(slug) || !host) {
    return res.status(404).json({ error: 'That link is not here.' });
  }

  // One call writes the row and moves the counter, so the number a partner is
  // paid from cannot disagree with the history behind it (043).
  const { data: target, error } = await supabaseAdmin
    .rpc('ads_link_click', {
      p_host: host,
      p_slug: slug,
      p_ua: String(req.headers['user-agent'] || ''),
      p_ref: String(req.body?.referrer || req.headers.referer || '')
    });
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || error.code === '42883') {
      return res.status(503).json({ error: 'Short links are not switched on yet.' });
    }
    return serverError(req, res, error);
  }
  if (!target) return res.status(404).json({ error: 'That link is not here.' });

  res.set('cache-control', 'no-store');
  res.json({ url: target });
});

app.post('/api/ads/link/:slug/report', async (req, res) => {
  const ip = clientIp(req);
  if (limited(adsReportAttempts, ip, 60 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'Too many reports. Try again later.' });
  }

  const slug = String(req.params.slug || '');
  const host = adHostParam(req);
  if (!adSlugValid(slug) || !host) {
    return res.status(404).json({ error: 'That link is not here.' });
  }
  const reason = AD_REPORT_REASONS.includes(String(req.body?.reason || ''))
    ? String(req.body.reason)
    : 'other';

  const { data: link, error } = await supabaseAdmin
    .from('ads_links')
    .select('id')
    .eq('host', host)
    .eq('slug', slug)
    .maybeSingle();
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      return res.status(503).json({ error: 'Short links are not switched on yet.' });
    }
    return serverError(req, res, error);
  }
  if (!link) return res.status(404).json({ error: 'That link is not here.' });

  const { error: insertError } = await supabaseAdmin
    .from('ads_link_reports')
    .insert({ link_id: link.id, reason });
  if (insertError) {
    if (insertError.code === '42P01' || insertError.code === 'PGRST205') {
      return res.status(503).json({ error: 'Short links are not switched on yet.' });
    }
    return serverError(req, res, insertError);
  }

  res.set('cache-control', 'no-store');
  res.json({ reported: true });
});

// =========================================
// CAMPAIGNS: buying eyes on an ad
// =========================================
// Migration 051. The brief was: a member brings a creative and a budget, the domain is
// checked, and they are handed a short link that shows the ad as it will look. Two
// families came out of that, and they differ in one thing only — whose surface the ad
// sits on:
//
//   popup   — the advertiser's OWN short link. Its door shows their creative, and every
//     door painted is a view they bought.
//   sponsor — somebody else's surface: an intercepted short-link door, a market carousel
//     slide, or a partner's page. One advertiser holds a placement at a time.
//
// Nothing here holds money. There is no balance, no card and nothing to refund, because
// spend rides the business's one post-paid bill and a campaign can only be charged for
// doors that were actually painted — up to the number the advertiser typed themselves.
// ads_campaign_bill() writes the view, its naira and its day row together, so the number
// an advertiser is billed from cannot disagree with the history behind it.

const AD_FAMILIES = new Set(['popup', 'sponsor']);
const AD_TONES = new Set(['amber', 'teal', 'ink', 'purple']);
// A family may only be sold a surface it is allowed to occupy, so nobody can buy
// "pop-up" and end up on a stranger's door.
const AD_PLACEMENTS = {
  popup: ['own_door'],
  sponsor: ['intercept_door', 'market_carousel', 'partner_site']
};
const AD_PLACEMENT_NAMES = {
  own_door: 'your own short link',
  intercept_door: 'the short-link doors',
  market_carousel: 'the market carousel',
  partner_site: 'partner sites'
};
const AD_CAMPAIGN_COLUMNS = 'id, organization_id, owner_user_id, name, slug, target_url, family, placement, brand, headline, body, cta, tone, image_url, rate_per_mille, budget_naira, cost_naira, founding, partner_share_pct, views, clicks, state, screen_result, screened_at, reject_reason, starts_at, ends_at, created_at, updated_at';
const AD_DOOR_CREATIVE = 'id, slug, name, brand, headline, body, cta, tone, image_url, target_url';
const AD_CAMPAIGN_CAP = 10;

const adCampaignAttempts = new Map();
const adDoorAttempts = new Map();
const adSpotAttempts = new Map();
const adCampaignClickAttempts = new Map();
// Looking and uploading are counted apart from changing, so a dozen previews never use up the hour's
// allowance for making a campaign.
const adLookAttempts = new Map();
const adPictureAttempts = new Map();

// Drawn once per process and never stored. Its only job is to keep one visitor's hour
// stable so a refresh is not billed twice: the table holds a digest, not a name, no
// cookie is set, and the privacy page needs no new clause. A deploy resets it, which can
// cost an advertiser at most one duplicate view and can never mislabel a person.
const AD_VISIT_SALT = crypto.randomBytes(32).toString('hex');

// 64 hex characters, which is the widest value ads_seen accepts.
function adVisitorKey(req) {
  const day = new Date().toISOString().slice(0, 10);
  const agent = String(req.headers['user-agent'] || '').slice(0, 200);
  return crypto.createHash('sha256')
    .update(`${AD_VISIT_SALT}|${day}|${clientIp(req)}|${agent}`)
    .digest('hex');
}

// The published price list, with 051's own numbers as the defaults so a database that has
// not been migrated yet still quotes a price rather than undefined.
function adPriceList(settings) {
  return {
    currency: 'NGN',
    popup_per_mille: settings.ads_popup_per_mille,
    sponsor_per_mille: settings.ads_sponsor_per_mille,
    min_budget: settings.ads_min_budget,
    week_minimum: settings.ads_week_minimum,
    partner_share_pct: settings.ads_partner_share,
    founding_seats_left: settings.ads_founding_left,
    founding_rate_pct: settings.ads_founding_rate_pct,
    families: { popup: AD_PLACEMENTS.popup, sponsor: AD_PLACEMENTS.sponsor },
    placements: AD_PLACEMENT_NAMES,
    cap: AD_CAMPAIGN_CAP
  };
}

function adRateFor(settings, family, founding) {
  const base = family === 'sponsor' ? settings.ads_sponsor_per_mille : settings.ads_popup_per_mille;
  if (!founding) return base;
  return Math.max(1, Math.round(base * settings.ads_founding_rate_pct / 100));
}

// A budget is the advertiser's own ceiling, so it is only ever checked against the floor
// for its family: a pop-up needs enough to be worth counting, a sponsorship needs to be
// worth holding a surface out of everybody else's hands for a week.
function adBudgetProblem(family, budget, settings) {
  if (!Number.isInteger(budget)) return 'A budget must be a whole number of naira.';
  const floor = family === 'sponsor' ? settings.ads_week_minimum : settings.ads_min_budget;
  if (budget < floor) {
    return family === 'sponsor'
      ? `A sponsorship starts at ₦${floor.toLocaleString()}, which is a week of holding the spot.`
      : `The smallest campaign is ₦${floor.toLocaleString()}.`;
  }
  if (budget > 10000000) return 'Talk to us about a budget above ₦10,000,000.';
  return null;
}

// Copy is clipped to what the columns take rather than refused, so a long headline typed
// in good faith still saves. The name and the door word are chosen deliberately, so those
// are validated instead.
function adClip(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// An ad KuikAR itself renders must not depend on a picture kept on somebody else's host,
// which could go down or change under a visitor. Only the advertiser's own folder in the
// platform's public bucket is accepted — the folder POST /api/ads/campaign/picture writes
// to, and the only place a file can come from that is genuinely theirs.
function adImageRoot(account) {
  const origin = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  return `${origin}/storage/v1/object/public/item_images/ads/${account.sealed}/`;
}

function adImageProblem(value, account) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (raw.length > 400) return 'That picture address is too long.';
  if (raw.startsWith(adImageRoot(account))) return null;
  return 'Upload the picture here, rather than pointing at one kept somewhere else.';
}

// A campaign that swaps its picture leaves the old file behind in our own bucket, and a
// folder of pictures nobody can reach is not storage, it is a bill. Best effort: a failed
// delete must not turn a saved campaign into an error the advertiser cannot explain.
async function adImagePrune(value, account) {
  const raw = String(value || '');
  const root = adImageRoot(account);
  if (!raw.startsWith(root)) return;
  const file = raw.slice(root.length);
  if (!file || file.includes('/') || file.includes('\\')) return;
  await supabaseAdmin.storage
    .from('item_images')
    .remove([`ads/${account.sealed}/${file}`]);
}

function adSiteName(href) {
  try { return new URL(href).hostname; } catch { return ''; }
}

function adCampaignView(row) {
  const budget = row.budget_naira || 0;
  const spent = row.cost_naira || 0;
  const left = Math.max(0, budget - spent);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    url: row.target_url,
    site: adSiteName(row.target_url),
    family: row.family,
    placement: row.placement,
    placement_name: AD_PLACEMENT_NAMES[row.placement] || row.placement,
    state: row.state,
    creative: {
      brand: row.brand,
      headline: row.headline,
      body: row.body,
      cta: row.cta,
      tone: AD_TONES.has(row.tone) ? row.tone : 'amber',
      image_url: row.image_url || ''
    },
    rate_per_mille: row.rate_per_mille,
    budget_naira: budget,
    cost_naira: spent,
    naira_left: left,
    views: row.views || 0,
    clicks: row.clicks || 0,
    views_left: row.rate_per_mille > 0 ? Math.floor((left / row.rate_per_mille) * 1000) : 0,
    founding: Boolean(row.founding),
    partner_share_pct: row.partner_share_pct || 0,
    screen: row.screen_result || 'unchecked',
    screened_at: row.screened_at,
    reject_reason: row.reject_reason || '',
    door_url: `https://ads.kuikar.com/c/${row.slug}`,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// A database without 051 applied is an advertising product that is not switched on yet,
// said plainly rather than as a 500. PGRST202/42883 are the two ways Postgres answers
// "that function is not there", 42P01/PGRST205 the two ways it answers "that table is not
// there". Every other error goes through serverError so the raw upstream message never
// reaches a browser.
function adCampaignUnavailable(req, res, error) {
  if (['42P01', 'PGRST205', '42883', 'PGRST202'].includes(error.code)) {
    res.status(503).json({ error: 'Advertising is not switched on yet.' });
    return;
  }
  serverError(req, res, error);
}

// Ads sign in with the shared seal, like short links do (no second password). The seal
// carries the auth user id; the account row behind it is what owns businesses, so it is
// looked up once per request and carried through the campaign routes.
async function adAccount(req) {
  const userId = await adSignedIn(req);
  if (!userId) return null;
  const { data } = await supabaseAdmin
    .from('kuikar_accounts')
    .select('id, user_id, username, display_name')
    .eq('user_id', userId)
    .maybeSingle();
  return data ? { ...data, sealed: userId } : null;
}

// Which of a person's businesses can carry a bill. A campaign is billed to an
// organization because that is the row the post-paid bill is written against; a business
// with no organization behind it has nothing to bill, so it is reported as such instead of
// being quietly swapped for another. A read that failed is answered as a failure, because
// "you have no businesses" would send an advertiser to create a second one.
async function adBillableBusinesses(account) {
  const { data: businesses, error } = await supabaseAdmin
    .from('kuikar_businesses')
    .select('id, name, slug')
    .eq('owner_account_id', account.id)
    .order('created_at', { ascending: true });
  if (error) return { error };

  const { data: orgs, error: orgsError } = await supabaseAdmin
    .from('organizations')
    .select('id, business_id, name, slug, code, status')
    .in('business_id', (businesses || []).map(b => b.id));
  if (orgsError) return { error: orgsError };
  const byBusiness = new Map((orgs || []).map(o => [o.business_id, o]));

  return {
    businesses: (businesses || []).map(b => {
      const org = byBusiness.get(b.id) || null;
      return {
        business_id: b.id,
        name: b.name,
        slug: b.slug,
        organization_id: org ? org.id : null,
        organization_code: org ? org.code : null,
        billable: Boolean(org)
      };
    })
  };
}

// One of the caller's campaigns, found by its word — which is what they are shown
// everywhere — or null with the response already sent.
async function adOwnCampaign(req, res, account, rawSlug) {
  const slug = String(rawSlug || '');
  if (!adSlugValid(slug)) {
    res.status(404).json({ error: 'That campaign is not here.' });
    return null;
  }
  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .select(AD_CAMPAIGN_COLUMNS)
    .eq('slug', slug)
    .maybeSingle();
  if (error) {
    adCampaignUnavailable(req, res, error);
    return null;
  }
  if (!data || data.owner_user_id !== account.sealed) {
    res.status(404).json({ error: 'That campaign is not here.' });
    return null;
  }
  return data;
}

// The three things every campaign change needs — the person, a throttle and a campaign
// they own — gathered once so no route forgets one.
async function adCampaignOwned(req, res, hourly) {
  const account = await adAccount(req);
  if (!account) {
    res.status(401).json({ error: 'Sign in to change your ads.' });
    return null;
  }
  if (limited(adCampaignAttempts, `u:${account.sealed}`, 60 * 60 * 1000, hourly)) {
    res.status(429).json({ error: 'Too many changes in an hour. Try again later.' });
    return null;
  }
  return adOwnCampaign(req, res, account, req.params.slug);
}

// What an ad costs is public: nobody should be asked for a budget before they can read the
// price, and the landing page quotes the same numbers from the same place.
app.get('/api/ads/rates', async (req, res) => {
  const settings = await getPlatformSettings();
  res.set('cache-control', 'public, max-age=300');
  res.json(adPriceList(settings));
});

app.get('/api/ads/businesses', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to see your businesses.' });
  const owned = await adBillableBusinesses(account);
  if (owned.error) return adCampaignUnavailable(req, res, owned.error);
  const businesses = owned.businesses;
  res.set('cache-control', 'no-store');
  res.json({
    businesses,
    needs_business: !businesses.some(b => b.billable),
    hub_url: 'https://account.kuikar.com'
  });
});

app.get('/api/ads/campaigns', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to see your campaigns.' });

  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .select(AD_CAMPAIGN_COLUMNS)
    .eq('owner_user_id', account.sealed)
    .order('created_at', { ascending: false });
  if (error) return adCampaignUnavailable(req, res, error);

  const rows = data || [];
  res.set('cache-control', 'no-store');
  res.json({
    running: rows.filter(r => r.state === 'live').map(adCampaignView),
    resting: rows.filter(r => ['draft', 'paused', 'spent', 'ended', 'rejected'].includes(r.state)).map(adCampaignView),
    bin: rows.filter(r => r.state === 'binned').map(adCampaignView),
    cap: AD_CAMPAIGN_CAP
  });
});

// Creating one does not spend anything: it makes a draft the advertiser can look at, and
// publish is the door money walks through. That split is what lets the app show a preview
// link before a naira is owed.
app.post('/api/ads/campaigns', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to run an ad.' });
  if (limited(adCampaignAttempts, `u:${account.sealed}`, 60 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'Too many campaigns in an hour. Try again later.' });
  }

  const settings = await getPlatformSettings();
  const family = String(req.body?.family || '');
  if (!AD_FAMILIES.has(family)) return res.status(400).json({ error: 'Choose a pop-up or a sponsorship.' });
  const placement = String(req.body?.placement || '');
  if (!AD_PLACEMENTS[family].includes(placement)) {
    return res.status(400).json({ error: 'That surface is not part of the ad type you chose.' });
  }

  const name = adClip(req.body?.name, 60);
  if (name.length < 2) return res.status(400).json({ error: 'Give the campaign a name of at least two characters.' });

  const raw = String(req.body?.url || '').trim();
  const urlProblem = adTargetProblem(raw);
  if (urlProblem) return res.status(400).json({ error: urlProblem });
  const href = new URL(raw).href;

  const budget = Number(req.body?.budget_naira);
  const budgetProblem = adBudgetProblem(family, budget, settings);
  if (budgetProblem) return res.status(400).json({ error: budgetProblem });

  const image = String(req.body?.image_url || '').trim();
  if (image) {
    const imageProblem = adImageProblem(image, account);
    if (imageProblem) return res.status(400).json({ error: imageProblem });
  }

  // The word for their door is optional, and the same rules a link word obeys apply, so no
  // campaign can name itself after a path the platform answers for.
  const word = String(req.body?.slug || '').trim();
  if (word) {
    const wordProblem = adWordProblem(word);
    if (wordProblem) return res.status(400).json({ error: wordProblem });
  }

  // Whichever business carries the bill is settled before the campaign count is read: an
  // account with nothing to bill is told that, which is more useful than a database message.
  const owned = await adBillableBusinesses(account);
  if (owned.error) return adCampaignUnavailable(req, res, owned.error);
  const businesses = owned.businesses.filter(b => b.billable);
  const wanted = String(req.body?.business_id || '');
  if (wanted && !businesses.some(b => b.business_id === wanted)) {
    return res.status(400).json({ error: 'That business is not on this account, or has no terminal to bill yet.' });
  }
  if (!businesses.length) {
    return res.status(400).json({
      error: 'Advertising is billed to a business, and this account has none yet.',
      hub_url: 'https://account.kuikar.com'
    });
  }
  const chosen = businesses.find(b => b.business_id === wanted) || businesses[0];

  const { count, error: countError } = await supabaseAdmin
    .from('ads_campaigns')
    .select('id', { count: 'exact', head: true })
    .eq('owner_user_id', account.sealed)
    .neq('state', 'binned');
  if (countError) return adCampaignUnavailable(req, res, countError);
  if ((count || 0) >= AD_CAMPAIGN_CAP) {
    return res.status(400).json({ error: `${AD_CAMPAIGN_CAP} campaigns is one account's limit. Bin one first.` });
  }

  const standard = adRateFor(settings, family, false);
  const foundingRate = adRateFor(settings, family, true);

  let lastError = null;
  for (let attempt = 0; attempt < (word ? 1 : 6); attempt += 1) {
    const slug = word || newAdSlug();
    const { data, error } = await supabaseAdmin
      .from('ads_campaigns')
      .insert({
        organization_id: chosen.organization_id,
        owner_user_id: account.sealed,
        name,
        slug,
        target_url: href,
        family,
        placement,
        brand: adClip(req.body?.brand, 60) || 'KuikAR advertiser',
        headline: adClip(req.body?.headline, 90) || name,
        body: adClip(req.body?.body, 160),
        cta: adClip(req.body?.cta, 24) || 'Open',
        tone: AD_TONES.has(req.body?.tone) ? req.body.tone : 'amber',
        image_url: image || null,
        budget_naira: budget,
        rate_per_mille: standard
      })
      .select(AD_CAMPAIGN_COLUMNS)
      .single();
    if (!error) {
      res.set('cache-control', 'no-store');
      return res.json({
        campaign: adCampaignView(data),
        business: chosen.name,
        // Quoted, not promised: a launch seat is only won when the campaign goes live, so
        // the two prices are shown now rather than one being discovered later.
        quote: {
          standard,
          founding: foundingRate,
          seats_left: settings.ads_founding_left,
          note: settings.ads_founding_left > 0
            ? `₦${foundingRate.toLocaleString()} per 1,000 while ${settings.ads_founding_left} launch seat${settings.ads_founding_left === 1 ? '' : 's'} last${settings.ads_founding_left === 1 ? 's' : ''}.`
            : 'The launch price has been taken up.'
        }
      });
    }
    if (error.code === '23505') {
      lastError = error;
      if (word) return res.status(409).json({ error: 'That word is already an ad. Try another.' });
      continue;
    }
    return adCampaignUnavailable(req, res, error);
  }
  return res.status(lastError ? 409 : 503).json({ error: 'Could not name the campaign. Try once more.' });
});

app.patch('/api/ads/campaigns/:slug', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to change your ads.' });
  if (limited(adCampaignAttempts, `u:${account.sealed}`, 60 * 60 * 1000, 120)) {
    return res.status(429).json({ error: 'Too many changes in an hour. Try again later.' });
  }

  const row = await adOwnCampaign(req, res, account, req.params.slug);
  if (!row) return null;

  const settings = await getPlatformSettings();
  const patch = {};

  if (req.body?.name !== undefined) {
    const name = adClip(req.body.name, 60);
    if (name.length < 2) return res.status(400).json({ error: 'Give the campaign a name of at least two characters.' });
    patch.name = name;
  }

  // A bought placement is a bought placement. Family and surface move only while the
  // campaign is still a draft, so what somebody paid for cannot drift afterwards.
  if (req.body?.placement !== undefined || req.body?.family !== undefined) {
    if (row.state !== 'draft') {
      return res.status(400).json({ error: 'The ad type and its surface are fixed once a campaign has run. Start a new one.' });
    }
    const family = req.body?.family === undefined ? row.family : String(req.body.family);
    const placement = req.body?.placement === undefined ? row.placement : String(req.body.placement);
    if (!AD_FAMILIES.has(family) || !AD_PLACEMENTS[family]?.includes(placement)) {
      return res.status(400).json({ error: 'That surface is not part of the ad type you chose.' });
    }
    patch.family = family;
    patch.placement = placement;
    if (family !== row.family) patch.rate_per_mille = adRateFor(settings, family, Boolean(row.founding));
  }

  if (req.body?.url !== undefined) {
    const raw = String(req.body.url || '').trim();
    const problem = adTargetProblem(raw);
    if (problem) return res.status(400).json({ error: problem });
    const href = new URL(raw).href;
    if (href !== row.target_url) {
      // Where the money goes is the one thing that must never quietly differ from what
      // was approved, so a new destination is screened before the row is touched.
      const screen = await screenAdTarget(href);
      if (screen.result === 'flagged') return res.status(400).json({ error: screen.message });
      patch.target_url = href;
      patch.screen_result = screen.result;
      patch.screened_at = new Date().toISOString();
      patch.reject_reason = screen.message || null;
    }
  }

  if (req.body?.budget_naira !== undefined) {
    const budget = Number(req.body.budget_naira);
    const problem = adBudgetProblem(patch.family || row.family, budget, settings);
    if (problem) return res.status(400).json({ error: problem });
    if (budget < (row.cost_naira || 0)) {
      return res.status(400).json({ error: `You cannot set it below the ₦${(row.cost_naira || 0).toLocaleString()} already spent.` });
    }
    patch.budget_naira = budget;
  }

  for (const [key, max] of [['brand', 60], ['headline', 90], ['body', 160], ['cta', 24]]) {
    if (req.body?.[key] !== undefined) patch[key] = adClip(req.body[key], max);
  }
  if (req.body?.tone !== undefined) {
    if (!AD_TONES.has(req.body.tone)) return res.status(400).json({ error: 'Choose one of the four colours.' });
    patch.tone = req.body.tone;
  }
  if (req.body?.image_url !== undefined) {
    const problem = adImageProblem(req.body.image_url, account);
    if (problem) return res.status(400).json({ error: problem });
    patch.image_url = String(req.body.image_url || '').trim() || null;
  }

  if (req.body?.ends_at !== undefined) {
    if (req.body.ends_at === null || req.body.ends_at === '') patch.ends_at = null;
    else {
      const when = new Date(req.body.ends_at);
      if (Number.isNaN(when.getTime())) return res.status(400).json({ error: 'That end date could not be read.' });
      patch.ends_at = when.toISOString();
    }
  }

  if (!Object.keys(patch).length) return res.status(400).json({ error: 'Nothing to change.' });
  patch.updated_at = new Date().toISOString();

  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .update(patch)
    .eq('id', row.id)
    .select(AD_CAMPAIGN_COLUMNS)
    .single();
  if (error) return adCampaignUnavailable(req, res, error);
  if (patch.image_url !== undefined && (row.image_url || '') !== (patch.image_url || '')) {
    await adImagePrune(row.image_url, account);
  }
  res.set('cache-control', 'no-store');
  res.json({ campaign: adCampaignView(data) });
});

// An ad's picture comes through here rather than straight at Storage, because this host
// signs people in with the shared seal and has no Supabase session of its own to carry a
// storage token. Three formats, three megabytes, and the bytes are read before the bucket
// sees them: a file served from KuikAR's own storage address must not be a page wearing a
// picture's name.
const AD_IMAGE_MAX = 3 * 1024 * 1024;
const AD_IMAGE_KINDS = new Map([
  ['image/jpeg', { mime: 'image/jpeg', ext: 'jpg', sniff: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff }],
  ['image/png', { mime: 'image/png', ext: 'png', sniff: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 }],
  ['image/webp', { mime: 'image/webp', ext: 'webp', sniff: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' }]
]);

app.post('/api/ads/campaign/picture',
  express.raw({ type: [...AD_IMAGE_KINDS.keys()], limit: AD_IMAGE_MAX }),
  async (req, res) => {
    const account = await adAccount(req);
    if (!account) return res.status(401).json({ error: 'Sign in to upload a picture.' });
    if (limited(adPictureAttempts, `u:${account.sealed}`, 60 * 60 * 1000, 40)) {
      return res.status(429).json({ error: 'Too many uploads in an hour. Try again later.' });
    }

    const claimed = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const kind = AD_IMAGE_KINDS.get(claimed);
    const bytes = Buffer.isBuffer(req.body) ? req.body : null;
    if (!kind || !bytes || !bytes.length) {
      return res.status(400).json({ error: 'Send the picture itself, as a JPEG, PNG or WebP.' });
    }
    if (!kind.sniff(bytes)) return res.status(400).json({ error: 'That file is not the picture it says it is.' });

    const file = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${kind.ext}`;
    const { error } = await supabaseAdmin.storage
      .from('item_images')
      .upload(`ads/${account.sealed}/${file}`, bytes, { contentType: kind.mime, upsert: false });
    if (error) {
      console.error('Could not store an ad picture:', error.message);
      return res.status(502).json({ error: 'The picture could not be stored. Try again.' });
    }

    res.set('cache-control', 'no-store');
    res.json({ image_url: `${adImageRoot(account)}${file}`, bytes: bytes.length });
  });

// Publish is the only moment money can start, so it is where the three promises are kept:
// the destination was checked and came back clean, the rate is one the advertiser was
// shown, and the surface is still free.
app.post('/api/ads/campaigns/:slug/publish', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to run an ad.' });
  if (limited(adCampaignAttempts, `u:${account.sealed}`, 60 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'Too many attempts in an hour. Try again later.' });
  }

  const row = await adOwnCampaign(req, res, account, req.params.slug);
  if (!row) return null;
  if (row.state === 'live') return res.json({ campaign: adCampaignView(row), already: true });
  if (['binned', 'spent', 'ended'].includes(row.state)) {
    return res.status(400).json({ error: 'That campaign has finished. Start a new one.' });
  }
  if ((row.cost_naira || 0) >= row.budget_naira) {
    return res.status(400).json({ error: 'The budget is already spent. Raise it, or start a new campaign.' });
  }

  const settings = await getPlatformSettings();
  const budgetProblem = adBudgetProblem(row.family, row.budget_naira, settings);
  if (budgetProblem) return res.status(400).json({ error: budgetProblem });

  // Rule 5 of 051: only a clean destination may go live, and a paid placement gets the
  // whole check rather than the best effort a free short link settles for. "unchecked"
  // here means the check never finished, so it is run again on the spot.
  const screen = row.screen_result === 'clean' ? { result: 'clean' } : await screenAdTarget(row.target_url);
  if (screen.result === 'flagged') {
    await supabaseAdmin
      .from('ads_campaigns')
      .update({ screen_result: 'flagged', screened_at: new Date().toISOString(), reject_reason: screen.message || 'refused' })
      .eq('id', row.id);
    return res.status(400).json({ error: screen.message || 'That destination failed our check.' });
  }
  if (screen.result !== 'clean') {
    return res.status(409).json({ error: 'We could not finish checking that site. Try once more in a minute.' });
  }

  const payload = {
    state: 'live',
    screen_result: 'clean',
    screened_at: new Date().toISOString(),
    reject_reason: null,
    starts_at: row.starts_at || new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  // The launch price is for a fixed number of advertisers, once each. The seat is taken
  // with one conditional statement inside the database (ads_founding_claim), so twenty
  // people reaching the last seat at once leaves exactly one of them with it.
  const { data: alreadyFounded } = await supabaseAdmin
    .from('ads_campaigns')
    .select('id')
    .eq('owner_user_id', account.sealed)
    .eq('founding', true)
    .limit(1);
  if (!(alreadyFounded || []).length) {
    const { data: seat, error: seatError } = await supabaseAdmin.rpc('ads_founding_claim');
    if (!seatError && seat === true) {
      payload.founding = true;
      payload.rate_per_mille = adRateFor(settings, row.family, true);
    }
  }

  if (row.placement === 'partner_site') payload.partner_share_pct = settings.ads_partner_share;

  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .update(payload)
    .eq('id', row.id)
    .select(AD_CAMPAIGN_COLUMNS)
    .single();
  // 23505 here is the partial unique index from 051: that surface has a sponsor already.
  if (error && error.code === '23505') {
    return res.status(409).json({ error: `Somebody is sponsoring ${AD_PLACEMENT_NAMES[row.placement] || 'that surface'} right now. Try again when it turns over.` });
  }
  if (error) return adCampaignUnavailable(req, res, error);

  res.set('cache-control', 'no-store');
  res.json({
    campaign: adCampaignView(data),
    rate_note: `₦${data.rate_per_mille.toLocaleString()} per 1,000 views${data.founding ? ' — launch price' : ''}.`
  });
});

app.post('/api/ads/campaigns/:slug/pause', async (req, res) => {
  const row = await adCampaignOwned(req, res, 60);
  if (!row) return null;
  if (row.state !== 'live') return res.status(400).json({ error: 'That campaign is not running.' });

  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .update({ state: 'paused', updated_at: new Date().toISOString() })
    .eq('id', row.id)
    .select(AD_CAMPAIGN_COLUMNS)
    .single();
  if (error) return adCampaignUnavailable(req, res, error);
  res.set('cache-control', 'no-store');
  res.json({ campaign: adCampaignView(data) });
});

// Resuming is a publish in all but name, so the destination is checked again: a site that
// was safe last month is not promised to be safe now.
app.post('/api/ads/campaigns/:slug/start', async (req, res) => {
  const row = await adCampaignOwned(req, res, 60);
  if (!row) return null;
  if (!['paused', 'rejected', 'binned', 'draft'].includes(row.state)) {
    return res.status(400).json({ error: 'That campaign is already running.' });
  }
  if ((row.cost_naira || 0) >= row.budget_naira) {
    return res.status(400).json({ error: 'That campaign has spent its budget. Raise it or start a new one.' });
  }

  const screen = await screenAdTarget(row.target_url);
  if (screen.result !== 'clean') {
    return res.status(409).json({ error: screen.message || 'That destination no longer passes our check.' });
  }

  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .update({ state: 'live', screen_result: 'clean', screened_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', row.id)
    .select(AD_CAMPAIGN_COLUMNS)
    .single();
  if (error && error.code === '23505') {
    return res.status(409).json({ error: `That spot has a sponsor now. Choose a different surface.` });
  }
  if (error) return adCampaignUnavailable(req, res, error);
  res.set('cache-control', 'no-store');
  res.json({ campaign: adCampaignView(data) });
});

// Deleting never touches what has already been spent: the row goes to the bin with its
// counts, because a bill has to be able to explain itself a month later.
app.delete('/api/ads/campaigns/:slug', async (req, res) => {
  const row = await adCampaignOwned(req, res, 60);
  if (!row) return null;
  if (row.state === 'binned') return res.status(400).json({ error: 'That campaign is already in the Bin.' });

  const { error } = await supabaseAdmin
    .from('ads_campaigns')
    .update({ state: 'binned', updated_at: new Date().toISOString() })
    .eq('id', row.id);
  if (error) return adCampaignUnavailable(req, res, error);
  res.set('cache-control', 'no-store');
  res.json({ binned: true, spent_naira: row.cost_naira || 0 });
});

app.post('/api/ads/campaigns/:slug/restore', async (req, res) => {
  const row = await adCampaignOwned(req, res, 60);
  if (!row) return null;
  if (row.state !== 'binned') return res.status(400).json({ error: 'Only a binned campaign can be restored.' });

  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .update({ state: 'draft', updated_at: new Date().toISOString() })
    .eq('id', row.id)
    .select(AD_CAMPAIGN_COLUMNS)
    .single();
  if (error) return adCampaignUnavailable(req, res, error);
  res.set('cache-control', 'no-store');
  res.json({ campaign: adCampaignView(data), note: 'It comes back as a draft, so you see it before anyone else does.' });
});

// The shape ads_creatives already answers with, so the door page renders one object
// whether the ad is the platform's own or a member's bought campaign.
function adDoorCreative(row) {
  return {
    brand: adClip(row.brand, 60) || 'KuikAR advertiser',
    headline: adClip(row.headline, 90) || adClip(row.name, 60),
    body: adClip(row.body, 160),
    cta: adClip(row.cta, 24) || 'Open',
    href: row.target_url,
    tone: AD_TONES.has(row.tone) ? row.tone : 'amber',
    image_url: row.image_url || ''
  };
}

// The advertiser's own door: ads.kuikar.com/c/<word>. One call sweeps the clock, decides
// whether the campaign is still serving, dedupes the visitor and bills the view, so
// nothing about what is charged depends on what a browser says.
app.get('/api/ads/campaign/:slug', async (req, res) => {
  const slug = String(req.params.slug || '');
  if (!adSlugValid(slug)) return res.status(404).json({ error: 'That ad is not here.' });
  if (limited(adDoorAttempts, clientIp(req), 60 * 60 * 1000, 600)) {
    return res.status(429).json({ error: 'Too many openings. Try again in a while.' });
  }

  const { data: served, error } = await supabaseAdmin.rpc('ads_campaign_open', { p_slug: slug, p_visitor: adVisitorKey(req) });
  if (error) return adCampaignUnavailable(req, res, error);
  if (!served || !served.length) return res.status(404).json({ error: 'That ad has stopped.' });

  const { data: row, error: readError } = await supabaseAdmin
    .from('ads_campaigns')
    .select(AD_DOOR_CREATIVE)
    .eq('id', served[0].out_campaign)
    .maybeSingle();
  if (readError) return adCampaignUnavailable(req, res, readError);
  if (!row) return res.status(404).json({ error: 'That ad has stopped.' });

  res.set('cache-control', 'no-store');
  res.json({
    slug: row.slug,
    destination: adSiteName(row.target_url),
    creative: adDoorCreative(row),
    billed: Boolean(served[0].out_billed)
  });
});

// Looking at your own ad must not cost you a view. The billed door above is for visitors;
// this is for the advertiser, answers only for a campaign the sealed sign-in owns, and never
// touches the counters — so a preview can be opened as often as they like.
app.get('/api/ads/campaign/:slug/look', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to preview your ad.' });
  if (limited(adLookAttempts, `u:${account.sealed}`, 60 * 60 * 1000, 600)) {
    return res.status(429).json({ error: 'Too many previews in an hour.' });
  }
  const row = await adOwnCampaign(req, res, account, req.params.slug);
  if (!row) return null;
  res.set('cache-control', 'no-store');
  res.json({
    slug: row.slug,
    state: row.state,
    owner: true,
    destination: adSiteName(row.target_url),
    creative: adDoorCreative(row)
  });
});

// A sponsored surface, asked for by the page that hosts it. Null means "nobody is
// holding this spot", which also covers a database without 051 — a short link and a
// market board must still open when advertising is switched off.
async function adPaidSpot(placement, visitor) {
  const { data: served, error } = await supabaseAdmin.rpc('ads_campaign_spot', { p_placement: placement, p_visitor: visitor });
  if (error) {
    if (!['42P01', 'PGRST205', '42883', 'PGRST202'].includes(error.code)) console.error('Could not read the sponsored spot:', error.message);
    return null;
  }
  if (!served || !served.length) return null;

  const { data: row } = await supabaseAdmin
    .from('ads_campaigns')
    .select(AD_DOOR_CREATIVE)
    .eq('id', served[0].out_campaign)
    .maybeSingle();
  if (!row) return null;
  return { kind: 'campaign', slug: row.slug, billed: Boolean(served[0].out_billed), creative: adDoorCreative(row) };
}

/* The shops that buy reach with their plan rather than with a campaign. Migration 056 hands the surfaces
   advertising sells to a Promax shop for as long as the plan holds: no campaign to open, no budget to spend,
   nothing to mark. A spot somebody paid for is still served first — money before perk — and no view of these
   is ever billed, since the month the shop paid is the whole payment. */
const PROMAX_SLOTS = { market_carousel: 1, partner_site: 3 };

function adPromaxSpot(row) {
  const media = Array.isArray(row.images) ? row.images : [];
  const clip = /\.(mp4|m4v|webm|mov)(\?|#|$)/i;
  const picture = media.find(url => url && !clip.test(url)) || row.app_icon_url || row.logo_url || '';
  const town = [row.city, row.state].filter(Boolean).join(', ');
  return {
    /* The listing is what is marketed, and a Promax listing page opens on the shop rather than on the board,
       so the link stays inside the shop's own walls the way the plan promises. */
    href: `${MARKET_URL}/l/${row.listing_id}`,
    shop: row.shop_name,
    shop_href: `${MARKET_URL}/shop/${row.shop_slug}`,
    title: adClip(row.title, 90),
    price: row.price_type === 'on_request' || !(Number(row.price) > 0) ? '' : `₦${Number(row.price).toLocaleString('en-NG')}`,
    town,
    image: absolutePicture(picture, MARKET_URL),
    brand: adClip(row.shop_name, 60) || 'KuikAR Market',
    headline: adClip(row.title, 90),
    body: adClip(town ? `For sale in ${town}` : 'On the board now', 160),
    cta: 'Open the shop',
    tone: 'amber'
  };
}

async function adPromaxSpots(placement, visitor) {
  const count = PROMAX_SLOTS[placement];
  if (!count) return null;
  const spots = await promaxSpots(visitor, count);
  if (!spots.length) return null;
  /* `creative` is the shape a partner door already knows how to paint, so a shop carried by its plan fills an
     unsold spot without every partner having to learn a second response. `spots` is the same news told properly,
     for a page that wants more than one shop. */
  const first = spots[0];
  return {
    kind: 'promax',
    spots,
    creative: {
      brand: first.brand,
      headline: first.headline,
      body: first.body,
      cta: first.cta,
      href: first.href,
      tone: first.tone,
      image_url: first.image
    }
  };
}

// The shops themselves, rotated by who is asking and by the day. Null rows are not a fault: a plan with no
// shops on it is the ordinary state of a board that has only just started selling the plan.
async function promaxSpots(visitor, count) {
  const { data, error } = await supabaseAdmin.rpc('market_promax_spots', { p_visitor: visitor, p_count: count });
  if (error) {
    if (!['42P01', 'PGRST205', '42883', 'PGRST202'].includes(error.code)) console.error('Could not read the shops marketed by their plan:', error.message);
    return [];
  }
  return (data || []).map(adPromaxSpot).filter(spot => spot.title);
}

/* The board's own question: which shops is KuikAR carrying today because their plan buys it. Kept apart from
   /api/ads/spot on purpose — there a campaign that somebody paid for holds the spot and every view of it is
   billed against their budget. A market board must never spend an advertiser's money by looking at it, and a
   shop on Promax has already paid for the month, so nothing here bills anything. */
app.get('/api/market/marketed', async (req, res) => {
  const count = Math.min(Math.max(Number(req.query?.count) || 1, 1), 6);
  if (limited(adSpotAttempts, clientIp(req), 60 * 60 * 1000, 1200)) {
    return res.status(429).json({ error: 'Too many requests. Try again in a while.' });
  }
  const spots = await promaxSpots(adVisitorKey(req), count);
  res.set('cache-control', 'no-store');
  res.json({ spots });
});

// Which ever of the two holds the spot: the campaign bought for it, or a shop whose plan carries it.
async function adSpotCreative(placement, visitor) {
  return await adPaidSpot(placement, visitor) || await adPromaxSpots(placement, visitor);
}

// A sponsored surface. shop.kuikar.com asks for its carousel slide and a partner page asks
// for what to carry; the billing door is the same one, reached by placement instead of word.
app.get('/api/ads/spot/:placement', async (req, res) => {
  const placement = String(req.params.placement || '');
  if (!AD_PLACEMENTS.sponsor.includes(placement)) {
    return res.status(404).json({ error: 'Nothing is sponsored there.' });
  }
  if (limited(adSpotAttempts, clientIp(req), 60 * 60 * 1000, 1200)) {
    return res.status(429).json({ error: 'Too many requests. Try again in a while.' });
  }

  // Whichever of the two holds it: the campaign paid for the spot, or a shop on the plan that buys reach.
  const spot = await adSpotCreative(placement, adVisitorKey(req));
  if (!spot) return res.status(404).json({ error: 'This spot is open.' });

  res.set('cache-control', 'no-store');
  res.json({ placement, ...spot });
});

// A click proves the ad worked. It is recorded and never billed: a click can be made by
// anyone with a script, while a painted door can only be caused by a real visitor.
app.post('/api/ads/campaign/:slug/click', async (req, res) => {
  const slug = String(req.params.slug || '');
  if (!adSlugValid(slug)) return res.status(404).json({ error: 'That ad is not here.' });
  if (limited(adCampaignClickAttempts, clientIp(req), 60 * 60 * 1000, 600)) {
    return res.status(429).json({ error: 'Too many openings. Try again in a while.' });
  }

  const { error } = await supabaseAdmin.rpc('ads_campaign_click', { p_slug: slug });
  if (error) return adCampaignUnavailable(req, res, error);
  res.set('cache-control', 'no-store');
  res.json({ counted: true });
});

// The console's view of what is running and what it has cost.
app.get('/api/admin/ads/campaigns', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Platform admins only' });

  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .select(`${AD_CAMPAIGN_COLUMNS}, organizations(name, slug, code)`)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) return adCampaignUnavailable(req, res, error);

  res.set('cache-control', 'no-store');
  res.json({
    campaigns: (data || []).map(row => ({
      ...adCampaignView(row),
      business: row.organizations?.name || row.organizations?.slug || '',
      organization_code: row.organizations?.code || null
    }))
  });
});

// Taking an ad down. screen_result goes to 'off' as well, so the CHECK from 051 keeps the
// campaign un-startable until a person has looked at it again.
app.post('/api/admin/ads/campaigns/:slug/block', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Platform admins only' });

  const slug = String(req.params.slug || '');
  if (!adSlugValid(slug)) return res.status(404).json({ error: 'That campaign is not here.' });

  const reason = adClip(req.body?.reason, 240) || 'Taken down by KuikAR.';
  const { data, error } = await supabaseAdmin
    .from('ads_campaigns')
    .update({ state: 'rejected', screen_result: 'off', reject_reason: reason, updated_at: new Date().toISOString() })
    .eq('slug', slug)
    .select(AD_CAMPAIGN_COLUMNS)
    .maybeSingle();
  if (error) return adCampaignUnavailable(req, res, error);
  if (!data) return res.status(404).json({ error: 'That campaign is not here.' });

  res.set('cache-control', 'no-store');
  res.json({ campaign: adCampaignView(data) });
});

// What ads cost, edited here rather than in a migration — the same reason 012 and 038 put
// their prices on this row. The bounds are the database's too, so a typo cannot sell a
// thousand views for one naira.
app.post('/api/admin/ads/prices', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Platform admins only' });

  const keys = ['ads_popup_per_mille', 'ads_sponsor_per_mille', 'ads_min_budget', 'ads_week_minimum', 'ads_partner_share', 'ads_founding_left', 'ads_founding_rate_pct'];
  const values = {};
  for (const key of keys) {
    if (req.body?.[key] === undefined) continue;
    const value = Number(req.body[key]);
    if (!Number.isInteger(value) || value < 0) {
      return res.status(400).json({ error: `${key.replace('ads_', '')} must be a whole number.` });
    }
    values[key] = value;
  }
  if (!Object.keys(values).length) return res.status(400).json({ error: 'Nothing to change.' });
  for (const key of ['ads_popup_per_mille', 'ads_sponsor_per_mille']) {
    if (values[key] !== undefined && (values[key] < 100 || values[key] > 100000)) {
      return res.status(400).json({ error: 'A per-thousand price must be between ₦100 and ₦100,000.' });
    }
  }
  if (values.ads_partner_share !== undefined && values.ads_partner_share > 100) {
    return res.status(400).json({ error: 'A partner share is a percentage.' });
  }
  if (values.ads_founding_rate_pct !== undefined && (values.ads_founding_rate_pct < 1 || values.ads_founding_rate_pct > 100)) {
    return res.status(400).json({ error: 'The launch rate must be between 1% and 100% of the price.' });
  }

  const { error } = await supabaseAdmin
    .from('platform_settings')
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq('id', 1);
  if (error) return serverError(req, res, error);

  const settings = await getPlatformSettings();
  res.set('cache-control', 'no-store');
  res.json({ prices: adPriceList(settings) });
});

// Admin console: every link with where it points, who owns it, its screening
// result and any visitor reports — so a bad destination is visible, not hidden.
app.get('/api/admin/ads/links', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  await supabaseAdmin.rpc('ads_links_sweep');

  const { data: rows, error } = await supabaseAdmin
    .from('ads_links')
    .select('id, host, slug, target_url, clicks, status, custom, screen_result, screened_at, created_at, last_opened_at, last_click_at, binned_at, blocked_at, owner_user_id')
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      return res.status(503).json({ error: 'Short links are not switched on yet.' });
    }
    return serverError(req, res, error);
  }
  const links = rows || [];

  const { data: reportRows } = await supabaseAdmin
    .from('ads_link_reports')
    .select('link_id, reason, created_at')
    .order('created_at', { ascending: false })
    .limit(2000);
  const reports = {};
  for (const r of reportRows || []) {
    if (!reports[r.link_id]) reports[r.link_id] = { count: 0, reasons: {}, last_at: r.created_at };
    reports[r.link_id].count += 1;
    reports[r.link_id].reasons[r.reason] = (reports[r.link_id].reasons[r.reason] || 0) + 1;
  }

  const ownerIds = [...new Set(links.map(l => l.owner_user_id).filter(Boolean))];
  const owners = {};
  if (ownerIds.length) {
    const { data: accounts } = await supabaseAdmin
      .from('kuikar_accounts')
      .select('user_id, username, display_name')
      .in('user_id', ownerIds);
    for (const a of accounts || []) {
      owners[a.user_id] = a.display_name || a.username || 'Member';
    }
  }

  res.set('cache-control', 'no-store');
  res.json({
    links: links.map(l => ({
      id: l.id,
      host: l.host,
      slug: l.slug,
      short_host: l.host,
      short_url: adShortUrl(l.host, l.slug),
      target: l.target_url,
      clicks: l.clicks || 0,
      status: l.status,
      custom: Boolean(l.custom),
      screen: l.screen_result,
      screened_at: l.screened_at,
      created_at: l.created_at,
      last_opened_at: l.last_opened_at,
      last_click_at: l.last_click_at,
      binned_at: l.binned_at,
      blocked_at: l.blocked_at,
      owner: l.owner_user_id ? (owners[l.owner_user_id] || 'Member') : null,
      reports: reports[l.id] || { count: 0, reasons: {} }
    }))
  });
});

app.post('/api/admin/ads/links/:slug/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const slug = String(req.params.slug || '');
  const host = adHostParam(req);
  if (!host) return res.status(400).json({ error: 'host is required' });
  const want = String(req.body?.status || '');
  if (!['blocked', 'live'].includes(want)) {
    return res.status(400).json({ error: 'status must be blocked or live' });
  }
  const patch = want === 'blocked'
    ? { status: 'blocked', blocked_at: new Date().toISOString(), binned_at: null }
    : { status: 'live', blocked_at: null, binned_at: null, last_opened_at: new Date().toISOString() };

  const { data, error } = await supabaseAdmin
    .from('ads_links')
    .update(patch)
    .eq('host', host)
    .eq('slug', slug)
    .select('host, slug, status')
    .maybeSingle();
  if (error) return serverError(req, res, error);
  if (!data) return res.status(404).json({ error: 'Link not found' });
  res.set('cache-control', 'no-store');
  res.json({ host: data.host, slug: data.slug, status: data.status });
});

app.delete('/api/admin/ads/links/:slug', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const slug = String(req.params.slug || '');
  const host = adHostParam(req);
  if (!host) return res.status(400).json({ error: 'host is required' });
  const { data, error } = await supabaseAdmin
    .from('ads_links')
    .delete()
    .eq('host', host)
    .eq('slug', slug)
    .select('host, slug')
    .maybeSingle();
  if (error) return serverError(req, res, error);
  if (!data) return res.status(404).json({ error: 'Link not found' });
  res.set('cache-control', 'no-store');
  res.json({ host: data.host, slug: data.slug, deleted: true });
});

// =========================================
// EARN HOST (earn.kuikar.com) — the partner ledger's doors
// =========================================
//
// Migration 077 holds the rules: what a share is, when it becomes owed, and how a view is
// counted exactly once. What follows is only the reaching of those rules — the document a
// partner's page carries as an iframe, the door that turns a click into a number and then
// hands the visitor to the advertiser, the doors that answer to the sealed sign-in for the
// person who owns the site, and the doors that answer to a platform admin for the decisions.
//
// The frame answers with HTML rather than JSON because a partner should paste one line and
// nothing else: no script of ours left running on their page, no key of theirs in a request
// they build, no CORS preflight in the middle of an ad impression. worker.js already forwards
// /api/* for every host, so an iframe pointed at kuikar.com works from a page on any host
// today, and a view is then simply an iframe load caused by the visitor's own browser on the
// partner's page. No frame policy is set on this response — being inside somebody else's page
// is what it is for.

const EARN_AD_DOOR = 'https://ads.kuikar.com';
const EMBED_FRAME_URL = 'https://kuikar.com/api/ads/embed/frame';
const EMBED_CLICK_URL = 'https://kuikar.com/api/ads/embed/click';
// A person may run a site, a newsletter and a channel. An aisle of them is somebody farming
// the share, so the count is checked against this number rather than trusted.
const AD_PARTNER_CAP = 5;
// The chart's span. Longer and the bars become a smear; shorter and one quiet week reads as
// a broken counter. Anything earned before it still counts, in the lifetime figures.
const EARN_WINDOW_DAYS = 90;

const embedFrameAttempts = new Map();
const embedClickAttempts = new Map();
const partnerReadAttempts = new Map();
const partnerWriteAttempts = new Map();

// The embed key as 077 defines it. An anything-goes key would turn this door into a probe
// for somebody else's token, so a value that is not sixteen hex characters never reaches SQL.
function adEmbedToken(value) {
    const token = String(value || '').trim().toLowerCase();
    return /^[0-9a-f]{16}$/.test(token) ? token : '';
}

// The words of an ad are somebody else's, and they are written into a document that runs on
// third-party pages. Everything goes through here before it reaches the markup, including the
// quotes, because these values also land inside attributes — a creative that could break out
// of one would be inline script on every site that carries it.
function adEmbedEsc(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/* Where a click on a partner's ad may go: our own campaign door, and nothing else. The frame
   is generated by us, so this is not there to catch the frame — it is there because the click
   door takes its destination from a query string, and a door that follows any query string is
   an open redirect wearing our domain. */
function adEmbedTarget(value) {
    const raw = String(value || '');
    const match = /^https:\/\/ads\.kuikar\.com\/c\/([A-Za-z0-9_-]{3,24})$/.exec(raw);
    return match && adSlugValid(match[1]) ? raw : '';
}

// The one line a partner pastes. A fixed frame keeps their layout stable whether or not there
// is a campaign to show, and the border lives here rather than on their stylesheet.
function adEmbedCode(token) {
    return `<iframe src="${EMBED_FRAME_URL}?t=${token}" width="320" height="132" `
        + 'title="Advertisement" loading="lazy" style="border:0;max-width:100%;display:block"></iframe>';
}

// A slot with nothing to show, a key that is not ours, or an hour's worth of traffic from one
// address: the partner's page must survive all three without a hole in it, so the answer is a
// real document that occupies no space rather than an error page inside their column.
function adEmbedBlank(res, reason) {
    res.set('cache-control', 'no-store');
    res.type('html').send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Advertisement</title>`
        + `<style>html,body{margin:0;padding:0;height:0;overflow:hidden;background:transparent}</style>`
        + `</head><body><!-- ${reason} --></body></html>`);
}

/* The whole ad, in one self-contained document: no stylesheet, no font and no script of ours,
   so a partner page cannot break it and a visitor with scripting off still sees the ad and can
   still click it. It reads the visitor's own light-or-dark preference because it is painted
   inside their page, not inside ours. */
function adEmbedFrame(slot, token) {
    const tones = { amber: '#c8791a', teal: '#0f7a6b', ink: '#2b2b33', purple: '#6b3fa0' };
    const accent = tones[slot.out_tone] || tones.amber;
    const brand = adEmbedEsc(adClip(slot.out_brand, 60) || 'KuikAR');
    const headline = adEmbedEsc(adClip(slot.out_headline, 90));
    const body = adEmbedEsc(adClip(slot.out_body, 160));
    const cta = adEmbedEsc(adClip(slot.out_cta, 28) || 'See it');
    const target = adEmbedTarget(slot.out_target) || `${EARN_AD_DOOR}/`;
    const click = `${EMBED_CLICK_URL}?t=${token}&to=${encodeURIComponent(target)}`;
    const picture = /^https:\/\//.test(String(slot.out_image || '')) ? String(slot.out_image) : '';

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Advertisement</title>
<style>
:root{color-scheme:light dark;--paper:#fff;--ink:#1c1c22;--quiet:#5d5d68;--line:#e4ddd4;--accent:${accent}}
@media (prefers-color-scheme:dark){:root{--paper:#1b1b21;--ink:#efe9e1;--quiet:#a29a90;--line:#33333d}}
*{box-sizing:border-box}
html,body{margin:0;padding:0;height:100%;background:transparent;overflow:hidden}
body{font:400 13px/1.35 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:var(--ink)}
.ad{display:flex;gap:9px;height:100%;padding:9px;background:var(--paper);border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:10px}
.pic{flex:0 0 auto;width:56px;height:56px;border-radius:8px;object-fit:cover;background:var(--line)}
.mid{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}
a{color:inherit;text-decoration:none}
.link{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.kind{margin:0;font-size:9px;letter-spacing:.12em;text-transform:uppercase;color:var(--quiet)}
.head{margin:2px 0 0;font-size:14px;font-weight:650;line-height:1.22;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.copy{margin:3px 0 0;font-size:11.5px;color:var(--quiet);overflow:hidden;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical}
.row{margin-top:auto;padding-top:6px}
.go{display:inline-block;padding:4px 10px;border-radius:999px;background:var(--accent);color:#2a1700;font-size:11.5px;font-weight:650}
.foot{margin:5px 0 0;font-size:9.5px;color:var(--quiet);overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
</style>
</head>
<body>
<div class="ad">
${picture ? `<img class="pic" src="${adEmbedEsc(picture)}" alt="" loading="lazy">` : ''}
<div class="mid">
<a class="link" href="${click}" target="_top" rel="noopener"><p class="kind">Advertisement</p>
<p class="head">${headline}</p>
${body ? `<p class="copy">${body}</p>` : ''}
<div class="row"><span class="go">${cta} →</span></div></a>
<p class="foot">${brand} · Ads by KuikAR</p>
</div>
</div>
</body>
</html>`;
}

/* What a partner's page loads. Reaching this door is the whole of a partner's integration and
   the whole of a visitor's part in it: the naira moves inside ads_partner_slot(), which prices
   the view through 051's ads_campaign_bill() and keeps the campaign's share for the site that
   painted it. Nothing is decided here, and nothing is stored about the visitor — the same
   salted daily digest the rest of advertising uses is what makes a refresh not a second sale. */
app.get('/api/ads/embed/frame', async (req, res) => {
    const token = adEmbedToken(req.query?.t);
    if (!token) return adEmbedBlank(res, 'no key');
    // Generous, because one address can be one office behind one proxy and a busy site can
    // legitimately ask thousands of times an hour. It exists to stop a script hammering it.
    if (limited(embedFrameAttempts, clientIp(req), 60 * 60 * 1000, 4000)) {
        return adEmbedBlank(res, 'busy');
    }

    const { data, error } = await supabaseAdmin
        .rpc('ads_partner_slot', { p_token: token, p_visitor: adVisitorKey(req) });
    if (error) return adEmbedBlank(res, 'closed');

    const slot = (data || [])[0];
    if (!slot || !slot.out_headline) return adEmbedBlank(res, 'no campaign');
    res.type('html').send(adEmbedFrame(slot, token));
});

/* The send-on is a document, not a 302. The Worker that carries /api/* follows a redirect with its
   own subrequest, so a 302 to ads.kuikar.com would be fetched by Cloudflare instead of by the
   visitor, loop back into the same Worker and answer 522. A page is handed over untouched and the
   browser does the navigating; the meta refresh is there for the visitor with scripting off. */
function adEmbedGo(url) {
    const href = adEmbedEsc(url);
    const jump = JSON.stringify(url).replace(/</g, '\\u003c');
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>KuikAR</title>`
        + `<meta http-equiv="refresh" content="0;url=${href}">`
        + `<script>location.replace(${jump});</script></head>`
        + `<body style="margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">`
        + `<p style="padding:24px;color:#5d5d68">Opening the ad. <a href="${href}">Continue</a>.</p>`
        + `</body></html>`;
}

// A click is recorded, never priced — 051's rule for a number anyone with a script can cause.
// The visitor is sent on either way, because a person mid-click must never land on an error.
async function adEmbedClick(req, res) {
    const token = adEmbedToken(req.query?.t);
    const target = adEmbedTarget(req.query?.to);
    if (token && target && !limited(embedClickAttempts, clientIp(req), 60 * 60 * 1000, 600)) {
        const { error } = await supabaseAdmin.rpc('ads_partner_click', { p_token: token });
        if (error && !['42P01', 'PGRST205', '42883', 'PGRST202'].includes(error.code)) {
            console.error('Could not count a partner click:', error.message);
        }
    }
    res.set('cache-control', 'no-store');
    res.type('html').send(adEmbedGo(target || `${EARN_AD_DOOR}/`));
}
app.get('/api/ads/embed/click', adEmbedClick);
app.post('/api/ads/embed/click', adEmbedClick);

// -----------------------------------------
// The partner's own doors (earn.kuikar.com)
// -----------------------------------------

const AD_PARTNER_COLUMNS = 'id, user_id, label, site, audience, token, state, note, payout_rail, '
    + 'payout_bank, payout_account, payout_name, applied_naira, created_at, updated_at, approved_at';

function adPartnerSite(row) {
    return {
        id: row.id,
        label: row.label,
        site: row.site,
        audience: row.audience || '',
        state: row.state,
        note: row.note || '',
        created_at: row.created_at,
        approved_at: row.approved_at,
        payout: {
            rail: row.payout_rail,
            bank: row.payout_bank || '',
            account: row.payout_account || '',
            name: row.payout_name || ''
        },
        applied_naira: row.applied_naira || 0,
        // The key is in the partner's own markup anyway, and the snippet cannot be shown
        // without it. It counts views and nothing else, which is why it may be on the page.
        token: row.token,
        frame_url: `${EMBED_FRAME_URL}?t=${row.token}`,
        embed_code: row.state === 'approved' ? adEmbedCode(row.token) : ''
    };
}

function adPartnerStatement(row, items) {
    return {
        id: row.id,
        starts_on: row.starts_on,
        ends_on: row.ends_on,
        views: row.views || 0,
        gross_naira: row.gross_naira || 0,
        share_naira: row.share_naira || 0,
        state: row.state,
        rail: row.rail || '',
        reference: row.reference || '',
        created_at: row.created_at,
        agreed_at: row.agreed_at,
        paid_at: row.paid_at,
        items: items || []
    };
}

const USAGE_FIELDS = ['views', 'clicks', 'gross_naira', 'share_naira'];

// One row's four counters into one bucket. Summing stored naira is bookkeeping, not pricing:
// every figure a partner sees is a sum of columns ads_partner_slot already wrote, which is the
// difference between reporting a ledger and inventing one. getBill() stays the only place a bill
// is worked out, and nothing here touches a bill.
function tally(buckets, key, row) {
    const bucket = buckets[key] || (buckets[key] = { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 });
    for (const field of USAGE_FIELDS) bucket[field] += Number(row[field]) || 0;
    return bucket;
}

/* Reading one person's earnings: the sites they offer, the days that earned, what the naira came
   from, and every report they have been shown. */
async function adPartnerRead(userId) {
    const { data: siteRows, error } = await supabaseAdmin
        .from('ads_partners')
        .select(AD_PARTNER_COLUMNS)
        .eq('user_id', userId)
        .order('created_at');
    if (error) throw error;

    const sites = (siteRows || []).map(adPartnerSite);
    const empty = { sites, series: [], sources: [], places: [], statements: [],
        totals: { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 },
        lifetime: { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 },
        window_days: EARN_WINDOW_DAYS };
    if (!sites.length) return empty;

    const ids = sites.map(site => site.id);
    const [usageRes, statementRes] = await Promise.all([
        supabaseAdmin.from('ads_partner_usage')
            .select('partner_id, campaign_id, day, views, clicks, gross_naira, share_naira')
            .in('partner_id', ids)
            .order('day')
            .limit(5000),
        supabaseAdmin.from('ads_partner_statements')
            .select('id, partner_id, starts_on, ends_on, views, gross_naira, share_naira, state, rail, reference, created_at, agreed_at, paid_at')
            .in('partner_id', ids)
            .order('created_at', { ascending: false })
            .limit(30)
    ]);
    if (usageRes.error) throw usageRes.error;
    if (statementRes.error) throw statementRes.error;

    const usage = usageRes.data || [];
    const windowStart = new Date(Date.now() - (EARN_WINDOW_DAYS - 1) * 86400000).toISOString().slice(0, 10);
    const byCampaign = {};
    const bySite = {};
    const byDay = {};
    const lifetime = { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 };
    const totals = { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 };
    const inWindow = row => String(row.day) >= windowStart;

    for (const row of usage) {
        for (const field of USAGE_FIELDS) lifetime[field] += Number(row[field]) || 0;
        if (!inWindow(row)) continue;
        for (const field of USAGE_FIELDS) totals[field] += Number(row[field]) || 0;
        tally(byCampaign, row.campaign_id, row);
        tally(bySite, row.partner_id, row);
        tally(byDay, String(row.day).slice(0, 10), row);
    }

    // Names are read, not guessed: a chart has to be able to say which campaign a bar came from.
    const campaignIds = [...new Set(usage.map(row => row.campaign_id).filter(Boolean))];
    const names = new Map();
    if (campaignIds.length) {
        const { data: campaigns } = await supabaseAdmin
            .from('ads_campaigns')
            .select('id, name, slug, partner_share_pct, state')
            .in('id', campaignIds);
        for (const row of campaigns || []) names.set(row.id, row);
    }
    const siteLabels = new Map(sites.map(site => [site.id, site.label]));

    const sources = Object.entries(byCampaign).map(([id, sums]) => {
        const campaign = names.get(id);
        return {
            campaign_id: id,
            name: campaign?.name || 'A campaign that has ended',
            slug: campaign?.slug || '',
            state: campaign?.state || '',
            share_pct: campaign?.partner_share_pct || 0,
            views: sums.views,
            clicks: sums.clicks,
            gross_naira: sums.gross_naira,
            share_naira: sums.share_naira
        };
    }).sort((a, b) => b.share_naira - a.share_naira);

    const places = Object.entries(bySite).map(([id, sums]) => ({
        partner_id: id,
        label: siteLabels.get(id) || 'A site',
        views: sums.views,
        clicks: sums.clicks,
        gross_naira: sums.gross_naira,
        share_naira: sums.share_naira
    })).sort((a, b) => b.share_naira - a.share_naira);

    // Gaps are filled with zeros so a chart draws days that were quiet instead of hiding them;
    // a chart that only draws the good days is a chart that lies about the flat ones.
    const series = [];
    for (let i = EARN_WINDOW_DAYS - 1; i >= 0; i--) {
        const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
        const sums = byDay[day] || { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 };
        series.push({ day, ...sums });
    }

    const statementRows = statementRes.data || [];
    let items = [];
    if (statementRows.length) {
        const { data: itemRows } = await supabaseAdmin
            .from('ads_partner_statement_items')
            .select('statement_id, campaign_id, campaign_name, views, gross_naira, share_pct, share_naira')
            .in('statement_id', statementRows.map(row => row.id))
            .limit(2000);
        items = itemRows || [];
    }
    const statements = statementRows.map(row => adPartnerStatement(
        row,
        items.filter(item => item.statement_id === row.id)
    ));

    return { sites, series, sources, places, statements, totals, lifetime, window_days: EARN_WINDOW_DAYS };
}

app.get('/api/ads/partner', async (req, res) => {
    const userId = await adSignedIn(req);
    if (!userId) return res.status(401).json({ error: 'Sign in with your KuikAR account to see your earnings.' });
    if (limited(partnerReadAttempts, clientIp(req), 60 * 60 * 1000, 900)) {
        return res.status(429).json({ error: 'Too many reloads. Try again in a while.' });
    }

    try {
        const read = await adPartnerRead(userId);
        const settings = await getPlatformSettings();
        res.set('cache-control', 'no-store');
        res.json({ ...read, rates: adPriceList(settings), cap: AD_PARTNER_CAP });
    } catch (error) {
        return adCampaignUnavailable(req, res, error);
    }
});

// What a partner may change about their own row. The state field is deliberately absent: an
// approved site is KuikAR's decision, because an ad served from this page vouches for it.
function adPartnerPatch(body) {
    const patch = {};
    if (body?.label !== undefined) {
        const label = adClip(body.label, 60);
        if (label.length < 2) return { problem: 'A site needs a name of at least two characters.' };
        patch.label = label;
    }
    if (body?.site !== undefined) {
        const site = adClip(body.site, 200);
        if (site.length < 4) return { problem: 'Which site? Give its address or channel name.' };
        patch.site = site;
    }
    if (body?.audience !== undefined) patch.audience = adClip(body.audience, 1200) || null;
    if (body?.payout_rail !== undefined) {
        if (!['credit', 'bank', 'paystack'].includes(body.payout_rail)) {
            return { problem: 'Choose credit against your bill, a bank transfer, or a Paystack transfer.' };
        }
        patch.payout_rail = body.payout_rail;
    }
    if (body?.payout_bank !== undefined) patch.payout_bank = adClip(body.payout_bank, 60) || null;
    if (body?.payout_name !== undefined) patch.payout_name = adClip(body.payout_name, 60) || null;
    if (body?.payout_account !== undefined) {
        const account = String(body.payout_account).replace(/[\s-]/g, '');
        if (account) {
            // A transfer that will not bounce needs a real number. Credit needs none at all,
            // so an empty value stays allowed and only a filled-in one is held to the rule.
            if (!/^\d{10}$/.test(account)) {
                return { problem: 'A bank account number is the 10 digits your bank gave you.' };
            }
            patch.payout_account = account;
        } else {
            patch.payout_account = null;
        }
    }
    patch.updated_at = new Date().toISOString();
    return { patch };
}

app.post('/api/ads/partner/site', async (req, res) => {
    const userId = await adSignedIn(req);
    if (!userId) return res.status(401).json({ error: 'Sign in with your KuikAR account first.' });
    if (limited(partnerWriteAttempts, clientIp(req), 60 * 60 * 1000, 20)) {
        return res.status(429).json({ error: 'Too many attempts in an hour. Try again later.' });
    }

    const label = adClip(req.body?.label, 60);
    const site = adClip(req.body?.site, 200);
    if (label.length < 2) return res.status(400).json({ error: 'Give the site a name.' });
    if (site.length < 4) return res.status(400).json({ error: 'Which site is it? Give its address or channel name.' });

    try {
        const { count } = await supabaseAdmin
            .from('ads_partners')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', userId);
        if ((count || 0) >= AD_PARTNER_CAP) {
            return res.status(409).json({ error: `A person can carry ${AD_PARTNER_CAP} sites. Retire one first.` });
        }

        const { data, error } = await supabaseAdmin
            .from('ads_partners')
            .insert({
                user_id: userId,
                label,
                site,
                audience: adClip(req.body?.audience, 1200) || null,
                // Generated here and never typed: it is the only part of this row a stranger
                // ever sees, and it is the only thing that can move a count.
                token: crypto.randomBytes(8).toString('hex'),
                state: 'pending'
            })
            .select(AD_PARTNER_COLUMNS)
            .maybeSingle();
        if (error) return adCampaignUnavailable(req, res, error);
        if (!data) return serverError(req, res, new Error('partner row not returned'));

        res.set('cache-control', 'no-store');
        res.json({ site: adPartnerSite(data), note: 'It goes into the queue for a person to look at. Nothing runs until then.' });
    } catch (error) {
        return serverError(req, res, error);
    }
});

async function adOwnPartnerSite(req, res) {
    const userId = await adSignedIn(req);
    if (!userId) {
        res.status(401).json({ error: 'Sign in with your KuikAR account first.' });
        return null;
    }
    if (limited(partnerWriteAttempts, clientIp(req), 60 * 60 * 1000, 40)) {
        res.status(429).json({ error: 'Too many changes in an hour. Try again later.' });
        return null;
    }
    const id = String(req.params.id || '');
    if (!isUuid(id)) {
        res.status(404).json({ error: 'That site is not here.' });
        return null;
    }
    // Ownership is proved by the row, never taken from the form.
    const { data: owned, error } = await supabaseAdmin
        .from('ads_partners')
        .select('id, state')
        .eq('id', id)
        .eq('user_id', userId)
        .maybeSingle();
    if (error) {
        adCampaignUnavailable(req, res, error);
        return null;
    }
    if (!owned) {
        res.status(404).json({ error: 'That site is not here.' });
        return null;
    }
    return { userId, row: owned };
}

app.patch('/api/ads/partner/site/:id', async (req, res) => {
    const mine = await adOwnPartnerSite(req, res);
    if (!mine) return;

    const { patch, problem } = adPartnerPatch(req.body || {});
    if (problem) return res.status(400).json({ error: problem });
    if (Object.keys(patch).length <= 1) return res.status(400).json({ error: 'Nothing to change.' });

    const { data, error } = await supabaseAdmin
        .from('ads_partners')
        .update(patch)
        .eq('id', mine.row.id)
        .select(AD_PARTNER_COLUMNS)
        .maybeSingle();
    if (error) return adCampaignUnavailable(req, res, error);
    res.set('cache-control', 'no-store');
    res.json({ site: adPartnerSite(data) });
});

// Stepping back is theirs to do: taking an approved site out of rotation, or offering a paused
// one again. Approving is not here — that belongs to the console doors below.
app.post('/api/ads/partner/site/:id/state', async (req, res) => {
    const mine = await adOwnPartnerSite(req, res);
    if (!mine) return;
    const want = String(req.body?.state || '');
    if (!['paused', 'pending'].includes(want)) {
        return res.status(400).json({ error: 'You can pause a site or offer it again.' });
    }
    if (want === 'pending' && mine.row.state === 'refused') {
        return res.status(409).json({ error: 'Talk to us before offering this site again.' });
    }

    const { data, error } = await supabaseAdmin
        .from('ads_partners')
        .update({ state: want, updated_at: new Date().toISOString() })
        .eq('id', mine.row.id)
        .select(AD_PARTNER_COLUMNS)
        .maybeSingle();
    if (error) return adCampaignUnavailable(req, res, error);
    res.set('cache-control', 'no-store');
    res.json({ site: adPartnerSite(data) });
});

// A key that has been seen by the world gets replaced, not apologised for. The old line stops
// counting the moment this answers, which is the whole point of rotating it.
app.post('/api/ads/partner/site/:id/token', async (req, res) => {
    const mine = await adOwnPartnerSite(req, res);
    if (!mine) return;

    const { data, error } = await supabaseAdmin
        .from('ads_partners')
        .update({ token: crypto.randomBytes(8).toString('hex'), updated_at: new Date().toISOString() })
        .eq('id', mine.row.id)
        .select(AD_PARTNER_COLUMNS)
        .maybeSingle();
    if (error) return adCampaignUnavailable(req, res, error);
    const site = adPartnerSite(data);
    res.set('cache-control', 'no-store');
    res.json({ site, note: 'The old line stops counting now, so replace it on your page.' });
});

/* A partner agreeing a report is the moment a figure becomes owed — 077 rule 7. The report is
   checked against their own sites before the function is called, because agreeing somebody
   else's statement would be accepting a debt on their behalf. */
app.post('/api/ads/partner/statement/:id/agree', async (req, res) => {
    const userId = await adSignedIn(req);
    if (!userId) return res.status(401).json({ error: 'Sign in with your KuikAR account first.' });
    if (limited(partnerWriteAttempts, clientIp(req), 60 * 60 * 1000, 40)) {
        return res.status(429).json({ error: 'Too many changes in an hour. Try again later.' });
    }

    const id = String(req.params.id || '');
    if (!isUuid(id)) return res.status(404).json({ error: 'That report is not here.' });
    const { data: row, error } = await supabaseAdmin
        .from('ads_partner_statements')
        .select('id, partner_id, state, share_naira, ads_partners(user_id, payout_rail)')
        .eq('id', id)
        .maybeSingle();
    if (error) return adCampaignUnavailable(req, res, error);
    if (!row || row.ads_partners?.user_id !== userId) return res.status(404).json({ error: 'That report is not here.' });
    if (row.state !== 'open') {
        return res.status(409).json({ error: 'This report has already been answered.' });
    }

    const { data: agreed, error: agreeError } = await supabaseAdmin
        .rpc('ads_partner_statement_agree', { p_statement: id });
    if (agreeError) return adCampaignUnavailable(req, res, agreeError);
    if (!agreed) return res.status(409).json({ error: 'This report has already been answered.' });

    const { data: paid } = await supabaseAdmin
        .from('ads_partner_statements')
        .select('id, starts_on, ends_on, views, gross_naira, share_naira, state, rail, reference, created_at, agreed_at, paid_at')
        .eq('id', id)
        .maybeSingle();
    res.set('cache-control', 'no-store');
    const rail = row.ads_partners?.payout_rail;
    res.json({
        statement: adPartnerStatement(paid || row, []),
        // What happens next is a person's act, so the page says who does it rather than
        // implying the money is already moving.
        note: `Agreed. ₦${(row.share_naira || 0).toLocaleString('en-NG')} is owed to you, to be paid by ${
            rail === 'credit' ? 'credit against your KuikAR bill'
                : rail === 'paystack' ? 'a Paystack transfer'
                    : 'a bank transfer'
        }.`
    });
});

// ------------------------------------------
// The console's doors (admin.kuikar.com)
// ------------------------------------------

app.get('/api/admin/ads/partners', async (req, res) => {
    const caller = await getCaller(req);
    if (!caller) return res.status(401).json({ error: 'Not signed in' });
    if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Platform admins only' });

    try {
        const { data: siteRows, error } = await supabaseAdmin
            .from('ads_partners')
            .select(AD_PARTNER_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(500);
        if (error) throw error;

        // Who owns each site, read apart rather than embedded: ads_partners points at the
        // sign-in itself, and the handle a console shows lives one table away on the account.
        const owners = new Map();
        const ownerIds = [...new Set((siteRows || []).map(row => row.user_id).filter(Boolean))];
        if (ownerIds.length) {
            const { data: accounts } = await supabaseAdmin
                .from('kuikar_accounts')
                .select('user_id, username, display_name')
                .in('user_id', ownerIds);
            for (const row of accounts || []) {
                owners.set(row.user_id, row.display_name ? `${row.display_name} (@${row.username})` : `@${row.username}`);
            }
        }

        const { data: usage } = await supabaseAdmin
            .from('ads_partner_usage')
            .select('partner_id, views, clicks, gross_naira, share_naira')
            .limit(20000);
        const earned = {};
        for (const row of usage || []) {
            const bucket = earned[row.partner_id] || (earned[row.partner_id] = { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 });
            bucket.views += Number(row.views) || 0;
            bucket.clicks += Number(row.clicks) || 0;
            bucket.gross_naira += Number(row.gross_naira) || 0;
            bucket.share_naira += Number(row.share_naira) || 0;
        }

        const { data: statements } = await supabaseAdmin
            .from('ads_partner_statements')
            .select('id, partner_id, starts_on, ends_on, views, gross_naira, share_naira, state, rail, reference, created_at, agreed_at, paid_at')
            .order('created_at', { ascending: false })
            .limit(500);

        res.set('cache-control', 'no-store');
        res.json({
            sites: (siteRows || []).map(row => ({
                ...adPartnerSite(row),
                owner: owners.get(row.user_id) || 'An account',
                earned: earned[row.id] || { views: 0, clicks: 0, gross_naira: 0, share_naira: 0 }
            })),
            statements: (statements || []).map(row => adPartnerStatement(row, []))
        });
    } catch (error) {
        return adCampaignUnavailable(req, res, error);
    }
});

// The decision 077 rule 1 says belongs to a person: an ad served from somebody's page vouches
// for that page, so an address is approved by looking at it, and the note says why.
app.post('/api/admin/ads/partner/:id/state', async (req, res) => {
    const caller = await getCaller(req);
    if (!caller) return res.status(401).json({ error: 'Not signed in' });
    if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Platform admins only' });

    const id = String(req.params.id || '');
    if (!isUuid(id)) return res.status(404).json({ error: 'That site is not here.' });
    const want = String(req.body?.state || '');
    if (!['approved', 'paused', 'refused', 'pending'].includes(want)) {
        return res.status(400).json({ error: 'state must be approved, paused, refused or pending.' });
    }

    const patch = { state: want, note: adClip(req.body?.note, 400) || null, updated_at: new Date().toISOString() };
    if (want === 'approved') patch.approved_at = new Date().toISOString();
    const { data, error } = await supabaseAdmin
        .from('ads_partners')
        .update(patch)
        .eq('id', id)
        .select(AD_PARTNER_COLUMNS)
        .maybeSingle();
    if (error) return adCampaignUnavailable(req, res, error);
    if (!data) return res.status(404).json({ error: 'That site is not here.' });

    res.set('cache-control', 'no-store');
    res.json({ site: adPartnerSite(data) });
});

// Closing a period is KuikAR's arithmetic; agreeing it (the partner's door above) is what makes
// it owed. Nothing to say yet is a real answer, so it says that rather than filing an empty
// report that a partner then has to agree to ₦0.
app.post('/api/admin/ads/partner/:id/close', async (req, res) => {
    const caller = await getCaller(req);
    if (!caller) return res.status(401).json({ error: 'Not signed in' });
    if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Platform admins only' });

    const id = String(req.params.id || '');
    if (!isUuid(id)) return res.status(404).json({ error: 'That site is not here.' });
    const until = String(req.body?.until || new Date().toISOString().slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) return res.status(400).json({ error: 'until must be a date like 2027-01-31.' });

    const { data: statementId, error } = await supabaseAdmin
        .rpc('ads_partner_statement_close', { p_partner: id, p_until: until });
    if (error) return adCampaignUnavailable(req, res, error);
    if (!statementId) return res.status(409).json({ error: 'Nothing to close yet — no counted naira since the last report.' });

    const { data: statement } = await supabaseAdmin
        .from('ads_partner_statements')
        .select('id, partner_id, starts_on, ends_on, views, gross_naira, share_naira, state, rail, reference, created_at, agreed_at, paid_at')
        .eq('id', statementId)
        .maybeSingle();
    const { data: items } = await supabaseAdmin
        .from('ads_partner_statement_items')
        .select('statement_id, campaign_id, campaign_name, views, gross_naira, share_pct, share_naira')
        .eq('statement_id', statementId);

    res.set('cache-control', 'no-store');
    res.json({ statement: adPartnerStatement(statement, items || []) });
});

/* Paying a report. The rail is recorded, and recording it is where this door stops: crediting a
   partner's own bill means changing what getBill() asks them for, and a Paystack transfer moves
   real money through keys that belong to the platform owner. Both are follow-ups with their own
   proofs to pass, so a payment is marked here by a person who has actually moved the money —
   which is why a reference is asked for on the two rails that leave a trace. */
app.post('/api/admin/ads/partner/statement/:id/pay', async (req, res) => {
    const caller = await getCaller(req);
    if (!caller) return res.status(401).json({ error: 'Not signed in' });
    if (!(await isPlatformAdmin(caller.user.id))) return res.status(403).json({ error: 'Platform admins only' });

    const id = String(req.params.id || '');
    if (!isUuid(id)) return res.status(404).json({ error: 'That report is not here.' });
    const rail = String(req.body?.rail || '');
    if (!['credit', 'bank', 'paystack'].includes(rail)) {
        return res.status(400).json({ error: 'rail must be credit, bank or paystack.' });
    }
    const reference = adClip(req.body?.reference, 120);
    if (rail !== 'credit' && !reference) {
        return res.status(400).json({ error: 'A transfer needs its reference, so the payment can be traced later.' });
    }

    const { data: paid, error } = await supabaseAdmin
        .rpc('ads_partner_statement_pay', { p_statement: id, p_rail: rail, p_reference: reference || null });
    if (error) return adCampaignUnavailable(req, res, error);
    if (!paid) return res.status(409).json({ error: 'Only a report the partner has agreed can be paid.' });

    const { data: statement } = await supabaseAdmin
        .from('ads_partner_statements')
        .select('id, partner_id, starts_on, ends_on, views, gross_naira, share_naira, state, rail, reference, created_at, agreed_at, paid_at')
        .eq('id', id)
        .maybeSingle();
    res.set('cache-control', 'no-store');
    res.json({ statement: adPartnerStatement(statement, []) });
});

// =========================================
// PAYMENTS HOST (pay.kuikar.com)
// =========================================
//
// One page where a person sees what every business of theirs owes and pays it. No second billing
// system is added: the figures come from getBill(), which is the same computation the till's own
// Payments page reads, and a payment settles through recordBillPayment() and the collector. A bill
// paid here closes the very same window and releases the very same overdue hold as one paid from
// pos.kuikar.com — there is only one answer to "what do I owe", and two doors to it.
//
// What differs is who is asking. The till answers to one staff session, so it can only ever bill
// its own organization. This answers to the sealed personal account, so every route names a
// business and proves the signer-in owns it before a number is read or a charge is made. An
// organization id is never taken on trust from the browser.
//
// A shop's paid plan is listed here and bought on the board. Its checkout, its confirmation and the triggers
// that lift a shop's caps all answer to a shop session, and a second door that credited a
// plan would be a second way for the same month to be bought. So this page shows the price and the
// expiry and hands the click to the shop's own plan page.

const payReadAttempts = new Map();
const payWriteAttempts = new Map();

// Paystack returns the payer to the page the charge started from, because that is the page that has
// to show the bill as settled. The apex card stays for payments begun at the till.
const PAY_RETURN_URL = 'https://pay.kuikar.com';

// subscriptions.user_id points at a profile, and the settlement looks the payer's organization up
// from that row, so a bill paid from the account hub is still written against someone inside the
// business — its manager. Nothing about who clicked is invented here; the reference is what the
// console reads.
async function payPayer(organizationId) {
  const { data } = await supabaseAdmin
    .from('profiles')
    .select('id, email')
    .eq('organization_id', organizationId)
    .eq('role', 'manager')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  return data || null;
}

/* Everyone who should hear about this business's money. The manager login is who the POS knows, but the
   personal KuIKAR account that owns the business is who actually pays and who carries a bell on both boards,
   so a bill is addressed to both when they are two people. A duplicate costs nothing: the notice's own key
   is per person, so one address never receives the same sentence twice from one call. */
async function billReaders(organizationId) {
  const ids = [];
  const payer = await payPayer(organizationId);
  if (payer?.id) ids.push(payer.id);
  const { data: org } = await supabaseAdmin
    .from('organizations')
    .select('business_id')
    .eq('id', organizationId)
    .maybeSingle();
  const { data: business } = org?.business_id
    ? await supabaseAdmin.from('kuikar_businesses').select('owner_account_id').eq('id', org.business_id).maybeSingle()
    : {};
  const { data: account } = business?.owner_account_id
    ? await supabaseAdmin.from('kuikar_accounts').select('user_id').eq('id', business.owner_account_id).maybeSingle()
    : {};
  if (account?.user_id && !ids.includes(account.user_id)) ids.push(account.user_id);
  return ids;
}

// Each business this person owns, with the bill it is carrying right now. getBill writes the
// overdue hold as it reads, which is the same side effect the till page already has, so a bill seen
// here is as true as one seen there. A business with no organization behind it is reported as such
// rather than quietly skipped: it has nothing to bill, and saying so beats sending the owner to
// create a second business.
async function payBills(account) {
  const owned = await adBillableBusinesses(account);
  if (owned.error) return owned;

  const businesses = [];
  for (const row of owned.businesses) {
    if (!row.billable) {
      businesses.push({ ...row, has_pos: false, bill: null });
      continue;
    }
    const { org, bill, features, ...money } = await getBill(row.organization_id);
    businesses.push({
      business_id: row.business_id,
      name: row.name,
      slug: row.slug,
      organization_id: row.organization_id,
      organization_code: row.organization_code,
      has_pos: true,
      suspended: money.suspended,
      member_count: money.member_count,
      feature_keys: features,
      feature_count: money.feature_count,
      addon_count: money.addon_count,
      monthly_total: money.monthly_total,
      base_naira: money.base_naira,
      members_naira: money.members_naira,
      addons_naira: money.addons_naira,
      turnover_naira: money.turnover_naira,
      turnover_fee: money.turnover_fee,
      days_recorded: money.days_recorded,
      bill
    });
  }
  return { businesses };
}

// The shops whose paid plan falls to this person, whether the shop hangs off one of their businesses
// or was opened by the account directly.
async function payPlans(account, businesses) {
  const settings = await getPlatformSettings();
  const ids = businesses.map(b => b.business_id).filter(Boolean);
  const query = supabaseAdmin
    .from('marketplace_vendors')
    .select('id, shop_name, shop_slug, plan, plan_expires_at, user_id, business_id');
  const { data } = await (ids.length
    ? query.or(`user_id.eq.${account.user_id},business_id.in.(${ids.join(',')})`)
    : query.eq('user_id', account.user_id));

  return (data || []).map((shop) => {
    const word = effectivePlan(shop);
    // A Free shop is quoted the plan it would move to first, so the money page never shows ₦0.
    const offer = word === 'free' ? 'regular' : word;
    return {
      vendor_id: shop.id,
      shop_name: shop.shop_name,
      shop_slug: shop.shop_slug,
      plan: word,
      name: MARKET_PLANS[word].name,
      expires_at: shop.plan_expires_at || null,
      price_monthly: planPrice(offer, settings),
      // The word this price belongs to: a Free shop is quoted the plan it moves into, so
      // the money page can say it without reading a number back into a tier.
      offer_name: MARKET_PLANS[offer].name,
      months: PLAN_MONTHS,
      renew_url: `${MARKET_URL}/dashboard/plan`
    };
  });
}

app.get('/api/pay/summary', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to see what you owe.' });
  if (limited(payReadAttempts, `u:${account.sealed}`, 60 * 60 * 1000, 240)) {
    return res.status(429).json({ error: 'That is enough refreshing for one hour. Try again shortly.' });
  }

  try {
    const settings = await getPlatformSettings();
    const bills = await payBills(account);
    if (bills.error) return serverError(req, res, bills.error);
    const plans = await payPlans(account, bills.businesses);
    const total = bills.businesses.reduce((sum, b) => sum + (b.bill?.amount_due || 0), 0);

    res.set('cache-control', 'no-store');
    res.json({
      signed_in: true,
      username: account.username,
      currency: 'NGN',
      total_due: total,
      // A card that cannot reach Paystack is shown as such, because a person who cannot pay is
      // entitled to know that before they hunt for the button.
      card_open: paystackReadable(),
      rates: {
        // The till's whole price list, so the money page states a figure it did not
        // invent. billing.mjs is still the only thing that turns them into a bill.
        ...ratesFrom(settings),
        // The free days a new business runs before its first window opens. The money page is the only
        // place a bill is now read in full, so it has to state the grace the till used to state.
        trial_days: Number(settings.trial_days ?? 3),
        market_regular_monthly: planPrice('regular', settings),
        market_pro_monthly: planPrice('pro', settings),
        market_promax_monthly: planPrice('promax', settings),
        due_day: BILL_DUE_DAY,
        grace_days: BILL_GRACE_DAYS
      },
      businesses: bills.businesses,
      // The optional three, named by the same table that prices them. The money page lists what a
      // business may switch, and never has to remember a feature word a browser invented.
      add_ons: Object.entries(FEATURES)
        .filter(([, meta]) => meta.group === 'addon')
        .map(([key, meta]) => ({ key, label: meta.label, rate_key: `addon_${key}_monthly` })),
      plans
    });
  } catch (error) {
    return serverError(req, res, error);
  }
});

// The same switch the till's own Usage page used to own, now on the money page. The seal names the
// account, the account must own the business, and the business must be one KuikAR can bill — a
// business with no organization behind it has no features to price.
app.post('/api/pay/features', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to change what a business pays for.' });
  if (limited(payWriteAttempts, `f:${account.sealed}`, 60 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is enough switching for one hour. Try again shortly.' });
  }

  const feature = addOnKey(req.body?.feature);
  if (!feature) return res.status(400).json({ error: 'That add-on is not on the price list' });
  const businessId = String(req.body?.business_id || '');

  const owned = await adBillableBusinesses(account);
  if (owned.error) return serverError(req, res, owned.error);
  const target = owned.businesses.find(b => b.business_id === businessId && b.billable);
  if (!target) return res.status(404).json({ error: 'That business is not on your account.' });

  const out = await applyFeatureSwitch(target.organization_id, feature, req.body?.add === true);
  if (out.error) return res.status(out.status).json({ error: out.error });
  return res.json({ features: out.features, changed: out.changed, business: target.name });
});

// Everything paid for, in one list: bills from every business of theirs and the prepaid months from
// every shop. Two ledgers merged newest first, because they are two products that people buy
// separately and remember as one money story.
app.get('/api/pay/history', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to see your payments.' });
  if (limited(payReadAttempts, `u:${account.sealed}`, 60 * 60 * 1000, 240)) {
    return res.status(429).json({ error: 'That is enough refreshing for one hour. Try again shortly.' });
  }

  try {
    const owned = await adBillableBusinesses(account);
    if (owned.error) return serverError(req, res, owned.error);
    const billable = owned.businesses.filter(b => b.billable);
    const orgNames = new Map(billable.map(b => [b.organization_id, b.name]));

    const { data: tillRows, error: tillError } = billable.length
      ? await supabaseAdmin
        .from('subscriptions')
        .select('organization_id, amount_paid, created_at, subscription_end_date, paystack_reference')
        .in('organization_id', billable.map(b => b.organization_id))
        .eq('status', 'paid')
        .order('created_at', { ascending: false })
        .limit(30)
      : { data: [], error: null };
    if (tillError) return serverError(req, res, tillError);

    const plans = await payPlans(account, owned.businesses);
    const shopNames = new Map(plans.map(p => [p.vendor_id, p.shop_name]));
    const vendorIds = plans.map(p => p.vendor_id);
    const { data: planRows, error: planError } = vendorIds.length
      ? await supabaseAdmin
        .from('market_plan_payments')
        .select('vendor_id, months, amount, tier, source, paid_at, reference')
        .in('vendor_id', vendorIds)
        .order('paid_at', { ascending: false })
        .limit(30)
      : { data: [], error: null };
    if (planError) return serverError(req, res, planError);

    const payments = [
      ...(tillRows || []).map(row => ({
        kind: 'till',
        what: orgNames.get(row.organization_id) || 'Business',
        detail: 'Till and add-ons',
        at: row.created_at,
        amount: row.amount_paid || 0,
        through: row.subscription_end_date || null
      })),
      ...(planRows || []).map(row => {
        // The receipt says which plan it bought. A row written before the split carries the column
        // default, which is Regular — the only plan ₦900 ever bought.
        const word = (MARKET_PLANS[row.tier] || MARKET_PLANS.regular).name;
        return {
          kind: 'plan',
          what: shopNames.get(row.vendor_id) || 'Shop',
          detail: row.source === 'admin'
            ? `${word}, included by KuikAR`
            : `${word} for ${row.months} ${row.months === 1 ? 'month' : 'months'}`,
          at: row.paid_at,
          amount: row.source === 'admin' ? 0 : (row.amount || 0),
          through: null
        };
      })
    ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 30);

    res.set('cache-control', 'no-store');
    res.json({ payments, currency: 'NGN' });
  } catch (error) {
    return serverError(req, res, error);
  }
});

// Start a card payment for one named business. The body carries a business id and nothing else:
// whose business it is, what it owes and what window closes are all read from the database here,
// so the amount a payer is charged cannot be typed by the payer.
app.post('/api/pay/bill/initialize', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to pay a bill.' });
  if (!paystackReadable()) {
    return res.status(503).json({ error: 'Card payment is not switched on here yet.' });
  }
  if (limited(payWriteAttempts, `u:${account.sealed}`, 10 * 60 * 1000, 6)) {
    return res.status(429).json({ error: 'Too many checkout attempts. Try again in a few minutes.' });
  }

  const wanted = String(req.body?.business_id || '');
  try {
    const bills = await payBills(account);
    if (bills.error) return serverError(req, res, bills.error);
    const business = bills.businesses.find(b => b.has_pos && b.business_id === wanted);
    if (!business) return res.status(404).json({ error: 'That is not one of your businesses.' });
    if (!business.bill.amount_due) {
      return res.status(400).json({ error: 'Nothing is due for that business yet.' });
    }

    const payer = await payPayer(business.organization_id);
    if (!payer) {
      return res.status(409).json({
        error: 'Open this business in the till once, then come back — a bill is written against its manager.'
      });
    }

    const amount = business.bill.amount_due;
    const paystackResponse = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${PAYSTACK_SECRET_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: checkoutEmail(payer.email, {
          id: business.organization_id,
          slug: business.slug,
          name: business.name,
          code: business.organization_code
        }),
        amount: amount * 100,
        callback_url: PAY_RETURN_URL,
        metadata: {
          user_id: payer.id,
          organization_id: business.organization_id,
          plan: 'postpaid',
          amount,
          bill_window_start: business.bill.window_start,
          bill_coverage_end: business.bill.coverage_end,
          duration_days: business.bill.days_used,
          account_email: payer.email,
          paid_from: 'pay.kuikar.com',
          custom_fields: [
            { display_name: 'Business', variable_name: 'business', value: business.name },
            { display_name: 'Bill window', variable_name: 'bill_window', value: `${business.bill.window_start.slice(0, 10)} to ${business.bill.coverage_end.slice(0, 10)}` }
          ]
        }
      })
    });

    const paystackData = await paystackResponse.json();
    if (!paystackResponse.ok) {
      // A refusal from the gateway is not our fault and not retryable, so it must not
      // wear the generic 500: the payer needs the sentence Paystack actually answered.
      return res.status(502).json({ error: `Card payment was refused: ${paystackData.message || 'Paystack did not accept this request'}` });
    }

    res.set('cache-control', 'no-store');
    res.json({
      authorization_url: paystackData.data.authorization_url,
      reference: paystackData.data.reference,
      amount,
      business: { business_id: business.business_id, name: business.name }
    });
  } catch (error) {
    console.error('Pay host bill initialize error:', error);
    return serverError(req, res, error);
  }
});

// "I paid and it still shows here." The same collector the till's button runs, asked for a business
// this account owns, followed by a fresh read so the page answers with the settled figure rather
// than the one it started with.
app.post('/api/pay/bill/collect', async (req, res) => {
  const account = await adAccount(req);
  if (!account) return res.status(401).json({ error: 'Sign in to check a payment.' });
  if (!paystackReadable()) {
    return res.status(503).json({ error: 'Payments cannot be checked right now.' });
  }
  if (limited(payWriteAttempts, `u:${account.sealed}`, 10 * 60 * 1000, 12)) {
    return res.status(429).json({ error: 'Too many checks in a few minutes. Try again shortly.' });
  }

  const wanted = String(req.body?.business_id || '');
  try {
    const owned = await adBillableBusinesses(account);
    if (owned.error) return serverError(req, res, owned.error);
    const business = owned.businesses.find(b => b.billable && b.business_id === wanted);
    if (!business) return res.status(404).json({ error: 'That is not one of your businesses.' });

    const found = await collectPaidBills(business.organization_id, { force: true });
    const { bill } = await getBill(business.organization_id);
    res.set('cache-control', 'no-store');
    res.json({ ...found, bill });
  } catch (error) {
    return serverError(req, res, error);
  }
});

// =========================================
// JOB BOARD (jobs.kuikar.com)
// =========================================

// Company accounts live in their own namespace for the same reason vendor
// accounts do: a company login must never be typed into the business app's
// sign-in and land somewhere it should not be.
const EMPLOYER_EMAIL_DOMAIN = '@jobs.kuikar.com';

const jobRegisterAttempts = new Map();
const jobCompanyAttempts = new Map();
const jobApplyAttempts = new Map();
const jobViewAttempts = new Map();
const jobReportAttempts = new Map();

async function uniqueCompanySlug(base) {
  let slug = base;
  let suffix = 1;
  while (true) {
    const { data: taken } = await supabaseAdmin
      .from('job_employers')
      .select('id')
      .eq('company_slug', slug)
      .maybeSingle();
    if (!taken) return slug;
    suffix += 1;
    slug = `${base}-${suffix}`;
  }
}

// An employer signs in with company name + username + password, so the company's
// slug is part of its login identity and is never shown as "taken" on its own.
app.post('/api/jobs/resolve-company', async (req, res) => {
  const ip = clientIp(req);
  if (limited(jobCompanyAttempts, ip, 10 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'Too many lookups. Try again in a few minutes.' });
  }

  const given = String(req.body?.company || '').trim().toLowerCase();
  if (!given) return res.status(400).json({ error: 'Type your company name' });

  const bySlug = given.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  // A company registered from account.kuikar.com signs in with its business
  // handle; `*` keeps this answering before migration 025 adds business_id.
  const { data: bySlugRow } = await supabaseAdmin
    .from('job_employers')
    .select('*')
    .eq('company_slug', bySlug)
    .maybeSingle();

  let found = bySlugRow;
  if (!found) {
    const { data: rows } = await supabaseAdmin
      .from('job_employers')
      .select('*')
      .ilike('company_name', given)
      .limit(1);
    found = rows?.[0] || null;
  }

  if (!found) return res.status(404).json({ error: 'No company by that name' });

  if (found.business_id) {
    const { data: business } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('slug')
      .eq('id', found.business_id)
      .maybeSingle();
    if (business?.slug) {
      return res.json({ namespace: business.slug, domain: ACCOUNT_EMAIL_DOMAIN, company_name: found.company_name });
    }
  }
  res.json({ namespace: found.company_slug, domain: EMPLOYER_EMAIL_DOMAIN, company_name: found.company_name });
});

// Opening a company. The account exists straight away, but nothing the employer
// posts reaches the board until a platform admin approves them.
app.post('/api/jobs/register', async (req, res) => {
  const ip = clientIp(req);
  if (limited(jobRegisterAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'Too many applications from this address. Try again later.' });
  }

  const { company_name, contact_name, phone, email, website, state, city, industry, about } = req.body || {};
  const username = String(req.body?.username || '').toLowerCase().replace(/\s+/g, '');
  const password = String(req.body?.password || '');

  if (req.body?.company_website_extra) {
    return res.json({ message: 'Application received', username, company_name });
  }

  if (!company_name || !contact_name || !phone || !state || !username || !password) {
    return res.status(400).json({ error: 'Company name, your name, phone, state, username and password are all needed' });
  }
  if (String(company_name).trim().length < 2) {
    return res.status(400).json({ error: 'That company name is too short' });
  }
  if (!/^[0-9+()\s-]{7,24}$/.test(String(phone).trim())) {
    return res.status(400).json({ error: 'That phone number does not look right' });
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: 'Username can only use letters, numbers, dots, dashes and underscores' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email))) {
    return res.status(400).json({ error: 'That email address does not look right' });
  }
  if (website && !/^https?:\/\/.{3,}$/i.test(String(website).trim())) {
    return res.status(400).json({ error: 'A website needs to start with http:// or https://' });
  }

  let createdUserId = null;
  try {
    const baseSlug = String(company_name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'company';
    const slug = await uniqueCompanySlug(baseSlug);

    const { data: created, error: userError } = await supabaseAdmin.auth.admin.createUser({
      email: `${slug}.${username}${EMPLOYER_EMAIL_DOMAIN}`,
      password,
      email_confirm: true,
      user_metadata: { full_name: contact_name, company_name, job_employer: true }
    });
    if (userError) throw userError;
    createdUserId = created.user.id;

    const { error: rowError } = await supabaseAdmin
      .from('job_employers')
      .insert({
        user_id: createdUserId,
        company_slug: slug,
        username,
        company_name: String(company_name).trim(),
        contact_name: String(contact_name).trim(),
        phone: String(phone).trim(),
        email: email ? String(email).trim() : null,
        website: website ? String(website).trim().slice(0, 200) : null,
        city: city ? String(city).trim() : null,
        state: String(state).trim(),
        industry: industry ? String(industry).trim() : null,
        about: String(about || '').trim().slice(0, 1500),
        status: 'approved'
      });
    if (rowError) throw rowError;

    res.json({
      message: 'Your company is on the board. Verify your identity from the dashboard to post your first vacancy.',
      company_name: String(company_name).trim(),
      username,
      company_slug: slug
    });
  } catch (error) {
    if (createdUserId) {
      try { await supabaseAdmin.auth.admin.deleteUser(createdUserId); } catch (e) { /* ignore cleanup errors */ }
    }
    console.error('Job board register error:', error);
    const taken = /already registered|already exists|duplicate/i.test(error.message || '');
    if (taken) return res.status(400).json({ error: 'That username is already used by this company. Pick another, or sign in.' });
    res.status(500).json({ error: 'That application could not be sent. Try again.' });
  }
});

// The one thing a stranger may write to the job tables: an application. It comes
// through here so a bot cannot invent an employer_id, so it is rate limited per
// address, and so the honeypot has somewhere to be checked. The cv_link is a URL
// the candidate hosts elsewhere — Kuikar stores no file and opens none.
app.post('/api/jobs/apply', async (req, res) => {
  const ip = clientIp(req);
  if (limited(jobApplyAttempts, ip, 60 * 60 * 1000, 20)) {
    return res.status(429).json({ error: 'You have sent several applications already. Try again later.' });
  }

  const { posting_id, name, contact, cv_link, note } = req.body || {};
  if (req.body?.company_website) return res.json({ message: 'Sent' });

  const applicantName = String(name || '').trim();
  const applicantContact = String(contact || '').trim();
  const message = String(note || '').trim();
  // Most people paste a link without the scheme. Adding it is kinder than
  // rejecting it, and it keeps what lands in the column a real URL.
  let cv = String(cv_link || '').trim();
  if (cv && !/^https?:\/\//i.test(cv)) cv = `https://${cv}`;

  if (!isUuid(posting_id)) return res.status(400).json({ error: 'That vacancy reference is not right' });
  if (!applicantName || applicantName.length > 80) return res.status(400).json({ error: 'Leave your name' });
  if (applicantContact.length < 3 || applicantContact.length > 120) {
    return res.status(400).json({ error: 'Leave a phone number or email the company can answer' });
  }
  if (cv && !/^https?:\/\/[^\s]{4,}$/i.test(cv)) {
    return res.status(400).json({ error: 'That résumé link does not look like a web address' });
  }
  if (cv && cv.length > 300) return res.status(400).json({ error: 'That résumé link is too long' });
  if (message.length > 2000) return res.status(400).json({ error: 'That message is too long' });

  const { data: posting } = await supabaseAdmin
    .from('job_postings')
    .select('id, title, status, employer_id, job_employers ( company_name, status )')
    .eq('id', posting_id)
    .maybeSingle();

  if (!posting || posting.status !== 'live') {
    return res.status(404).json({ error: 'That vacancy is no longer on the board' });
  }
  if (posting.job_employers?.status !== 'approved') {
    return res.status(404).json({ error: 'That company is not hiring right now' });
  }

  const { error } = await supabaseAdmin
    .from('job_applications')
    .insert({
      posting_id: posting.id,
      employer_id: posting.employer_id,
      applicant_name: applicantName,
      applicant_contact: applicantContact,
      cv_link: cv || null,
      note: message
    });
  if (error) {
    console.error('Job board application error:', error);
    return res.status(500).json({ error: 'Your application was not sent. Try again.' });
  }

  /* The candidate has the confirmation on their screen; the company is the one who does not
     know yet. An application nobody sees is a person who stopped waiting for an answer. */
  await noticeApplication(posting.employer_id, posting.title, applicantName);

  res.json({ message: 'Sent', company_name: posting.job_employers.company_name, posting_title: posting.title });
});

app.post('/api/jobs/view', async (req, res) => {
  const ip = clientIp(req);
  if (limited(jobViewAttempts, ip, 10 * 60 * 1000, 120)) return res.json({ ok: true });

  if (!isUuid(req.body?.id)) return res.status(400).json({ error: 'Bad vacancy id' });

  const { data: posting } = await supabaseAdmin
    .from('job_postings')
    .select('id, views')
    .eq('id', req.body.id)
    .eq('status', 'live')
    .maybeSingle();
  if (!posting) return res.json({ ok: true });

  await supabaseAdmin
    .from('job_postings')
    .update({ views: (posting.views || 0) + 1 })
    .eq('id', posting.id);

  res.json({ ok: true });
});

// Someone telling us a company or a vacancy is wrong. `fee` is why this queue
// matters most on a job board: an opening that asks for money before an interview
// is the standard scam here, and a report about it should reach a person rather
// than an inbox nobody reads.
app.post('/api/jobs/report', async (req, res) => {
  const ip = clientIp(req);
  if (limited(jobReportAttempts, ip, 60 * 60 * 1000, 5)) {
    return res.status(429).json({ error: 'You have sent several reports already. Try again later.' });
  }

  if (req.body?.company_website) return res.json({ message: 'Thank you' });

  const reasons = ['fake', 'fee', 'dead', 'offensive', 'prohibited', 'other'];
  const reason = String(req.body?.reason || '');
  const note = String(req.body?.note || '').trim();
  const name = String(req.body?.name || '').trim();
  const contact = String(req.body?.contact || '').trim();
  const postingId = req.body?.posting_id;

  if (!reasons.includes(reason)) return res.status(400).json({ error: 'Pick what is wrong' });
  if (postingId && !isUuid(postingId)) return res.status(400).json({ error: 'That vacancy reference is not right' });
  if (note.length > 1000) return res.status(400).json({ error: 'That description is too long' });
  if (contact && (contact.length < 3 || contact.length > 120)) {
    return res.status(400).json({ error: 'That contact is too long to be a phone number or email' });
  }

  // The report is filed against a company, so the company comes from the row and
  // never from the caller. A report about something that does not exist is
  // dropped with a plain 404, which is what a bot deserves and a stale link needs.
  let employerId = null;
  let companyName = null;
  if (postingId) {
    const { data: posting } = await supabaseAdmin
      .from('job_postings')
      .select('id, employer_id, job_employers ( company_name )')
      .eq('id', postingId)
      .maybeSingle();
    if (!posting) return res.status(404).json({ error: 'That vacancy is not on the board' });
    employerId = posting.employer_id;
    companyName = posting.job_employers?.company_name || null;
  } else {
    const company = String(req.body?.company || '').trim().toLowerCase();
    if (!company) return res.status(400).json({ error: 'Say which company you mean' });
    const { data: employer } = await supabaseAdmin
      .from('job_employers')
      .select('id, company_name')
      .eq('company_slug', company.replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, ''))
      .maybeSingle();
    if (!employer) return res.status(404).json({ error: 'No company by that name' });
    employerId = employer.id;
    companyName = employer.company_name;
  }

  const { error } = await supabaseAdmin
    .from('job_reports')
    .insert({
      employer_id: employerId,
      posting_id: postingId || null,
      reason,
      note,
      reporter_name: name.slice(0, 80) || null,
      reporter_contact: contact.slice(0, 120) || null,
      reporter_ip: ip || null
    });
  if (error) {
    console.error('Job board report error:', error);
    return res.status(500).json({ error: 'Your report was not sent. Try again.' });
  }

  res.json({ message: 'Thank you. Someone reads every report.', company_name: companyName });
});

// ---------- Job board moderation, from the platform console ----------

async function logJobModeration(caller, action, targetTable, targetId, detail) {
  const { error } = await supabaseAdmin
    .from('job_moderation_log')
    .insert({
      actor: caller.user.id,
      actor_email: caller.user.email || null,
      action,
      target_table: targetTable,
      target_id: String(targetId),
      detail: String(detail || '').slice(0, 500)
    });
  if (error) console.error('Job board moderation log error:', error);
}

app.get('/api/admin/jobs/companies', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = ['pending', 'approved', 'rejected', 'suspended'].includes(req.query.status)
    ? req.query.status
    : null;

  let query = supabaseAdmin
    .from('job_employers')
    .select('id, company_slug, company_name, username, contact_name, phone, email, website, city, state, industry, about, logo_url, status, is_demo, review_note, created_at');
  if (status) query = query.eq('status', status);
  const { data: companies, error } = await query.order('created_at', { ascending: false }).limit(300);
  if (error) return serverError(req, res, error);

  const { data: postings } = await supabaseAdmin
    .from('job_postings')
    .select('employer_id, status');
  const { data: applications } = await supabaseAdmin
    .from('job_applications')
    .select('employer_id, status');
  const { data: reports } = await supabaseAdmin
    .from('job_reports')
    .select('employer_id, status');

  const tally = (rows, key, filter) => (rows || []).reduce((acc, row) => {
    if (filter && !filter(row)) return acc;
    acc[row[key]] = (acc[row[key]] || 0) + 1;
    return acc;
  }, {});

  const live = tally(postings, 'employer_id', row => row.status === 'live');
  const unread = tally(applications, 'employer_id', row => row.status === 'new');
  const reported = tally(reports, 'employer_id', row => row.status === 'open');

  const identity = new Map();
  const { data: identityRows, error: identityError } = await supabaseAdmin
    .from('job_employers')
    .select('id, identity_status');
  if (!identityError) (identityRows || []).forEach(row => identity.set(row.id, row.identity_status));

  res.json({
    companies: (companies || []).map(company => ({
      ...company,
      identity_status: identity.get(company.id) || 'none',
      live_postings: live[company.id] || 0,
      new_applications: unread[company.id] || 0,
      open_reports: reported[company.id] || 0
    }))
  });
});

app.post('/api/admin/jobs/companies/:id/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = String(req.body?.status || '');
  if (!['approved', 'rejected', 'suspended', 'pending'].includes(status)) {
    return res.status(400).json({ error: 'That company status is not one we know' });
  }

  const { data: before } = await supabaseAdmin
    .from('job_employers')
    .select('id, user_id, company_name, company_slug, status')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!before) return res.status(404).json({ error: 'No company by that id' });

  const { error } = await supabaseAdmin
    .from('job_employers')
    .update({
      status,
      review_note: String(req.body?.note || '').slice(0, 500),
      reviewed_by: caller.user.id,
      reviewed_at: new Date().toISOString()
    })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  // A company that closes takes its vacancies with it: nobody should be able to
  // apply to a firm that is no longer allowed on the board.
  let closed = 0;
  if (status !== 'approved') {
    const { data: removed } = await supabaseAdmin
      .from('job_postings')
      .update({ status: 'removed' })
      .eq('employer_id', req.params.id)
      .eq('status', 'live')
      .select('id');
    closed = (removed || []).length;
  }

  await logJobModeration(caller, `company.${status}`, 'employer', req.params.id,
    `${before.company_name} (${before.company_slug}): ${before.status} to ${status}`
    + (closed ? `, ${closed} posting${closed === 1 ? '' : 's'} taken down with it` : '')
    + (req.body?.note ? ` — ${String(req.body.note).slice(0, 300)}` : ''));

  await noticeCompany(req.params.id, status, String(req.body?.note || '').slice(0, 300));
  if (status !== 'approved' && status !== 'pending' && before.user_id) {
    mailPerson(before.user_id,
      status === 'rejected' ? `KuikAR could not approve ${before.company_name}`
        : status === 'suspended' ? `${before.company_name} is on hold on KuikAR Jobs`
        : `${before.company_name} is approved on KuikAR Jobs`,
      `${before.company_name} is now ${status} on KuikAR Jobs.`
      + (closed ? `\n${closed} vacancy${closed === 1 ? '' : 's'} went off the board with it.` : '')
      + `\n\n`
      + (req.body?.note ? `Reason given: ${String(req.body.note).slice(0, 500)}\n\n` : '')
      + `Open your dashboard: https://jobs.kuikar.com/dashboard\n\nKuikAR`);
  }

  res.json({ message: `Company marked ${status}` });
});

app.get('/api/admin/jobs/postings', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = ['live', 'closed', 'removed'].includes(req.query.status) ? req.query.status : null;
  const term = String(req.query.q || '').replace(/[,%()]/g, ' ').trim();

  let query = supabaseAdmin
    .from('job_postings')
    .select('id, title, description, employment_type, work_mode, experience_years, salary, salary_type, salary_period, openings, city, state, closes_at, status, views, created_at, job_employers ( id, company_name, company_slug, status, is_demo ), job_categories ( slug, name )');
  if (status) query = query.eq('status', status);
  if (term) query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%`);

  const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
  if (error) return serverError(req, res, error);
  res.json({ postings: data || [] });
});

app.post('/api/admin/jobs/postings/:id/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = String(req.body?.status || '');
  if (!['live', 'removed'].includes(status)) {
    return res.status(400).json({ error: 'Only live or taken down' });
  }
  const reason = String(req.body?.note || '').trim().slice(0, 500);
  if (status === 'removed' && !reason) {
    return res.status(400).json({ error: 'Say why before taking a vacancy down' });
  }

  const { data: before } = await supabaseAdmin
    .from('job_postings')
    .select('id, title, status, job_employers ( company_name )')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!before) return res.status(404).json({ error: 'No vacancy by that id' });

  const { error } = await supabaseAdmin
    .from('job_postings')
    .update({ status })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  await logJobModeration(caller, `posting.${status}`, 'posting', req.params.id,
    `"${before.title}" at ${before.job_employers?.company_name || 'a company'}: ${before.status} to ${status}${reason ? ` — ${reason}` : ''}`);

  res.json({ message: status === 'live' ? 'Vacancy put back' : 'Vacancy taken down' });
});

app.get('/api/admin/jobs/reports', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = ['open', 'actioned', 'dismissed'].includes(req.query.status) ? req.query.status : null;

  let query = supabaseAdmin
    .from('job_reports')
    .select(`
      id, reason, note, status, resolution, reporter_name, reporter_contact, created_at,
      resolved_at, posting_id, employer_id,
      job_employers ( company_name, company_slug, status, is_demo ),
      job_postings ( id, title, status, salary, salary_type, salary_period )
    `);
  if (status) query = query.eq('status', status);

  const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
  if (error) return serverError(req, res, error);
  res.json({ reports: data || [] });
});

app.post('/api/admin/jobs/reports/:id/status', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const status = String(req.body?.status || '');
  if (!['actioned', 'dismissed', 'open'].includes(status)) {
    return res.status(400).json({ error: 'That report status is not one we know' });
  }
  const resolution = String(req.body?.resolution || '').trim().slice(0, 1000);
  if (status !== 'open' && !resolution) {
    return res.status(400).json({ error: 'Write what you decided, so the next person does not redo it' });
  }

  const { data: report } = await supabaseAdmin
    .from('job_reports')
    .select('id, reason, note, status, posting_id, employer_id, job_employers ( company_name )')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!report) return res.status(404).json({ error: 'No report by that id' });

  const { error } = await supabaseAdmin
    .from('job_reports')
    .update({
      status,
      resolution,
      resolved_by: caller.user.id,
      resolved_at: new Date().toISOString()
    })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  let takenDown = 0;
  if (req.body?.remove_posting && report.posting_id && status === 'actioned') {
    const { error: downError } = await supabaseAdmin
      .from('job_postings')
      .update({ status: 'removed' })
      .eq('id', report.posting_id)
      .eq('status', 'live');
    if (downError) console.error('Job board report takedown error:', downError);
    else {
      takenDown = 1;
      await logJobModeration(caller, 'posting.removed', 'posting', report.posting_id,
        `taken down from report ${report.id} (${report.reason}) — ${resolution}`);
    }
  }

  await logJobModeration(caller, `report.${status}`, 'report', req.params.id,
    `${report.reason} against ${report.job_employers?.company_name || 'a company'}${takenDown ? ', vacancy taken down' : ''} — ${resolution}`);

  res.json({ message: takenDown ? 'Report closed and vacancy taken down' : 'Report updated' });
});

app.get('/api/admin/jobs/log', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { data, error } = await supabaseAdmin
    .from('job_moderation_log')
    .select('id, actor_email, action, target_table, target_id, detail, created_at')
    .order('created_at', { ascending: false })
    .limit(150);
  if (error) return serverError(req, res, error);
  res.json({ entries: data || [] });
});

app.post('/api/admin/jobs/companies/:id/demo', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const isDemo = !!req.body?.is_demo;
  const { data: company } = await supabaseAdmin
    .from('job_employers')
    .select('id, company_name, company_slug, is_demo')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!company) return res.status(404).json({ error: 'No company by that id' });
  if (company.is_demo === isDemo) {
    return res.json({ message: isDemo ? 'Already marked as an example' : 'Already a real company' });
  }

  const { error } = await supabaseAdmin
    .from('job_employers')
    .update({ is_demo: isDemo })
    .eq('id', req.params.id);
  if (error) return serverError(req, res, error);

  await logJobModeration(caller, isDemo ? 'company.mark_demo' : 'company.unmark_demo', 'employer', req.params.id,
    `${company.company_name} (${company.company_slug}) ${isDemo ? 'marked as an example' : 'lifted to a real company'}`);

  res.json({ message: isDemo ? 'Marked as an example' : 'Treated as a real company' });
});

app.get('/api/admin/jobs/categories', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const { data, error } = await supabaseAdmin
    .from('job_categories')
    .select('id, slug, name, sort_order, active')
    .order('sort_order');
  if (error) return serverError(req, res, error);
  res.json({ categories: data || [] });
});

app.post('/api/admin/jobs/categories', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'A category needs a name' });

  const slug = String(req.body?.slug || '').trim()
    || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  const row = {
    slug,
    name,
    sort_order: Number.isFinite(Number(req.body?.sort_order)) ? Number(req.body.sort_order) : 0,
    active: req.body?.active !== false
  };
  if (req.body?.id) row.id = Number(req.body.id);

  const { error } = await supabaseAdmin
    .from('job_categories')
    .upsert(row, row.id ? { onConflict: 'id' } : { onConflict: 'slug' });
  if (error) return serverError(req, res, error);
  res.json({ message: row.id ? 'Category updated' : 'Category added' });
});

app.get('/api/admin/jobs/stats', async (req, res) => {
  const caller = await getCaller(req);
  if (!caller) return res.status(401).json({ error: 'Not signed in' });
  if (!(await isPlatformAdmin(caller.user.id))) {
    return res.status(403).json({ error: 'Platform admins only' });
  }

  const count = async (table, filters) => {
    let query = supabaseAdmin.from(table).select('id', { count: 'exact', head: true });
    for (const [key, value] of Object.entries(filters || {})) query = query.eq(key, value);
    const { count: total } = await query;
    return total || 0;
  };

  const { count: identities, error: identityError } = await supabaseAdmin
    .from('identity_checks')
    .select('id', { count: 'exact', head: true })
    .eq('subject_type', 'company')
    .eq('status', 'pending');

  res.json({
    pending_companies: await count('job_employers', { status: 'pending' }),
    pending_identities: identityError ? 0 : (identities || 0),
    approved_companies: await count('job_employers', { status: 'approved' }),
    live_postings: await count('job_postings', { status: 'live' }),
    new_applications: await count('job_applications', { status: 'new' }),
    open_reports: await count('job_reports', { status: 'open' })
  });
});

// =========================================
// KUIKAR BLOG (blog.kuikar.com)
// =========================================
//
// One page, written by KuikAR: what shipped, what is new, what is happening. The owner's word on
// 2026-12-30 took the publishing product away — businesses do not publish here — and 076 dropped the
// schema that held their words. What stands here is the platform's own table and five doors: two that
// answer a reader, three that answer the console.
//
// The reader is not signed in and is not asked to be. A footer link on every product leads here, so the
// page has to work for somebody who has never heard of KuikAR. It gets a fixed field list from
// /api/blog rather than a row, which is the same reason the tracking door hands out fields instead of a
// waybill: 076 grants both browser roles nothing, so what a stranger may read is decided by these doors.
//
// Nothing here is screened, reviewed or moderated, and that is deliberate. A takedown queue and a
// per-business cap exist to hold strangers accountable, and the only author left is the platform. The
// console keeps a draft state for a different reason: an entry half-written at midnight should not go
// out because somebody closed the tab.

const BLOG_TITLE_MAX = 140;
const BLOG_STAND_MAX = 240;
const BLOG_BODY_MAX = 40000;
// Two words, because the page is two kinds of thing and a third kind is invented by whoever types it.
const BLOG_KINDS = new Set(['update', 'news']);

const blogReadAttempts = new Map();
const blogWriteAttempts = new Map();

// Lowercase, hyphenated, 3 to 60 characters — the shape 076 checks. A headline becomes an address by
// taking its first words; a title too short to make words gets one the admin typed instead.
function blogSlugFrom(raw) {
  const base = String(raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return base.length >= 3 && /^[a-z0-9][a-z0-9-]+[a-z0-9]$/.test(base) ? base : '';
}

// Addresses are cheap and a shared one is a wrong page, so a collision walks forward rather than
// answering 23505 with a message about a database index.
async function blogFreeSlug(base) {
  for (let n = 1; n <= 20; n += 1) {
    const word = n === 1 ? base : `${base.slice(0, 57)}-${n}`;
    const { data } = await supabaseAdmin
      .from('kuikar_blog').select('id').eq('slug', word).maybeSingle();
    if (!data) return word;
  }
  return `${base.slice(0, 44)}-${Date.now().toString(36)}`.slice(0, 60);
}

// Paragraphs, not markdown and not HTML. The list, the entry page and the console's preview all split on
// a blank line and the page escapes what comes back, so three renderers cannot disagree about what an
// apostrophe or a '#' meant. That is the rule the publishing product ran on, kept because it was a rule.
function blogParagraphs(body) {
  return String(body || '')
    .split(/\n\s*\n/)
    .map((para) => para.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

// What a reader may see about an entry. The byline is words the entry carries, not an account: a public
// page prints no identity a stranger could go and use.
function blogEntry(row, withBody) {
  const paras = withBody ? blogParagraphs(row.body) : [];
  // The stored standfirst and the first line of the body are kept apart: a list may print the opening when
  // nobody wrote a standfirst, but the console must not read that fallback back as authored text.
  const opening = blogParagraphs(row.body)[0] || '';
  return {
    slug: row.slug,
    kind: row.kind,
    title: row.title,
    standfirst: String(row.standfirst || '').trim(),
    opening: opening.slice(0, 200) + (opening.length > 200 ? '\u2026' : ''),
    author: row.author_name || 'The KuikAR team',
    date: row.published_at || row.created_at,
    url: `https://blog.kuikar.com/${row.slug}`,
    ...(withBody ? { paragraphs: paras } : {})
  };
}

// The byline a new entry takes: whoever is writing, by name, or the platform. Never an email address —
// this string is printed on a public page.
async function blogByline(userId) {
  const { data } = await supabaseAdmin
    .from('kuikar_accounts').select('display_name').eq('user_id', userId).maybeSingle();
  const name = String(data?.display_name || '').trim().slice(0, 60);
  return name.length >= 2 ? name : 'The KuikAR team';
}

// 076 not applied yet is a different answer from a database having a bad minute: the first means the
// product is not released, the second means try again. Printing "no entries" for either would tell a
// reader something untrue about a page that may simply be unreachable.
function blogUnavailable(req, res, error) {
  console.error('Blog read failed:', error.code, error.message);
  if (error.code === '42P01') {
    res.set('cache-control', 'no-store');
    return res.status(503).json({ error: 'The blog is not open yet.' });
  }
  return serverError(req, res, error);
}

// Everything that is out, newest first. `no-store` on purpose: a page whose whole claim is that
// something is new must not answer from a cache the morning after it changes.
app.get('/api/blog', async (req, res) => {
  const ip = clientIp(req);
  if (limited(blogReadAttempts, ip, 10 * 60 * 1000, 240)) {
    res.set('cache-control', 'no-store');
    return res.json({ error: 'Slow down for a moment, then try again.' });
  }

  const { data: rows, error } = await supabaseAdmin
    .from('kuikar_blog')
    .select('slug, kind, title, standfirst, body, author_name, published_at, created_at')
    .eq('published', true)
    .order('published_at', { ascending: false })
    .limit(30);
  if (error) return blogUnavailable(req, res, error);

  res.set('cache-control', 'no-store');
  res.json({ entries: (rows || []).map((row) => blogEntry(row, false)) });
});

// One entry. The address is the entry's own word, so this door answers the whole of blog.kuikar.com/<word>.
app.get('/api/blog/:word', async (req, res) => {
  const ip = clientIp(req);
  if (limited(blogReadAttempts, ip, 10 * 60 * 1000, 480)) {
    res.set('cache-control', 'no-store');
    return res.json({ error: 'Slow down for a moment, then try again.' });
  }

  const word = String(req.params.word || '').toLowerCase().slice(0, 60);
  if (!/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/.test(word)) {
    return res.status(404).json({ error: 'Nothing is written at that address.' });
  }

  const { data: row, error } = await supabaseAdmin
    .from('kuikar_blog')
    .select('*')
    .eq('slug', word)
    .maybeSingle();
  if (error) return blogUnavailable(req, res, error);
  if (!row || !row.published) {
    return res.status(404).json({ error: 'Nothing is published at that address.' });
  }

  res.set('cache-control', 'no-store');
  res.json({ entry: blogEntry(row, true) });
});

// The console's desk: every entry, drafts first in the list's own order.
app.get('/api/admin/blog/posts', async (req, res) => {
  const { data: rows, error } = await supabaseAdmin
    .from('kuikar_blog')
    .select('id, slug, kind, title, standfirst, body, author_name, published, published_at, created_at, updated_at')
    .order('updated_at', { ascending: false })
    .limit(100);
  if (error) return blogUnavailable(req, res, error);

  res.set('cache-control', 'no-store');
  res.json({
    entries: (rows || []).map((row) => ({
      ...blogEntry(row, true),
      id: row.id,
      published: row.published,
      edited_at: row.updated_at
    }))
  });
});

// Write one entry. A new one takes its address from the headline unless the console supplies one; an
// entry already written keeps its address whatever its title becomes, because a link someone shared is
// that address and not the words around it.
app.post('/api/admin/blog/save', async (req, res) => {
  const caller = req.caller;
  const ip = clientIp(req);
  if (limited(blogWriteAttempts, ip, 10 * 60 * 1000, 80)) {
    return res.status(429).json({ error: 'That is enough writing for a few minutes.' });
  }

  const title = String(req.body?.title || '').trim().slice(0, BLOG_TITLE_MAX);
  const standfirst = String(req.body?.standfirst || '').trim().slice(0, BLOG_STAND_MAX);
  const body = String(req.body?.body || '').trim().slice(0, BLOG_BODY_MAX);
  const kind = BLOG_KINDS.has(req.body?.kind) ? req.body.kind : 'update';
  if (title.length < 4) return res.status(400).json({ error: 'Give it a headline of at least a few words.' });

  const id = String(req.body?.id || '');
  if (id && !isUuid(id)) return res.status(400).json({ error: 'That entry is not one we can find.' });

  const wrote = { title, standfirst, body, kind, updated_at: new Date().toISOString() };

  if (id) {
    const { data: fresh, error } = await supabaseAdmin
      .from('kuikar_blog')
      .update(wrote)
      .eq('id', id)
      .select()
      .maybeSingle();
    if (error) return blogUnavailable(req, res, error);
    if (!fresh) return res.status(404).json({ error: 'That entry is not here any more.' });
    return res.json({ entry: { ...blogEntry(fresh, true), id: fresh.id, published: fresh.published } });
  }

  const asked = blogSlugFrom(req.body?.slug);
  const slug = await blogFreeSlug(asked || blogSlugFrom(title) || `entry-${Date.now().toString(36)}`.slice(0, 60));
  const { data: fresh, error } = await supabaseAdmin
    .from('kuikar_blog')
    .insert([{ ...wrote, slug, author_name: String(req.body?.author || '').trim().slice(0, 60)
        || await blogByline(caller?.user?.id) }])
    .select()
    .maybeSingle();
  if (error) return blogUnavailable(req, res, error);
  res.status(201).json({ entry: { ...blogEntry(fresh, true), id: fresh.id, published: fresh.published } });
});

// Out, or back to a draft. Publishing is where the two database guards matter — an entry needs something
// to read, and it cannot go out undated — so the stamp is made here rather than typed, and it survives
// going back to draft: the day an entry first appeared stays a fact.
app.post('/api/admin/blog/publish', async (req, res) => {
  const id = String(req.body?.id || '');
  if (!isUuid(id)) return res.status(400).json({ error: 'Say which entry.' });
  const on = req.body?.published !== false;

  const { data: prior } = await supabaseAdmin
    .from('kuikar_blog').select('id, title, body, published, published_at').eq('id', id).maybeSingle();
  if (!prior) return res.status(404).json({ error: 'That entry is not here.' });

  if (on && blogParagraphs(prior.body).join(' ').trim().length < 40) {
    return res.status(400).json({ error: 'Write a paragraph before anyone can read it.' });
  }

  const wrote = on
    ? { published: true, published_at: prior.published_at || new Date().toISOString(), updated_at: new Date().toISOString() }
    : { published: false, updated_at: new Date().toISOString() };

  const { data: fresh, error } = await supabaseAdmin
    .from('kuikar_blog')
    .update(wrote)
    .eq('id', id)
    .select()
    .maybeSingle();
  if (error) {
    if (error.code === '23514') {
      return res.status(400).json({ error: 'That entry is not ready to be read: it needs a headline, a paragraph and a date.' });
    }
    return blogUnavailable(req, res, error);
  }
  res.json({ entry: { ...blogEntry(fresh, true), id: fresh.id, published: fresh.published } });
});

// Gone. An entry about the platform is not somebody's business record, so there is nothing to keep when
// the owner takes it down — unlike a sale, a delivery or a proof, none of which live in this table.
app.post('/api/admin/blog/delete', async (req, res) => {
  const id = String(req.body?.id || '');
  if (!isUuid(id)) return res.status(400).json({ error: 'Say which entry.' });

  const { data: gone, error } = await supabaseAdmin
    .from('kuikar_blog')
    .delete()
    .eq('id', id)
    .select('slug')
    .maybeSingle();
  if (error) return blogUnavailable(req, res, error);
  if (!gone) return res.status(404).json({ error: 'That entry is not here.' });
  res.json({ removed: gone.slug });
});


// =========================================
// NAV (nav.kuikar.com)
// =========================================

/*  Nav draws OpenStreetMap tiles, and turns words into a position and a position into a
    route with two of OSM's public services. Both carry a courtesy rather than a contract:

      nominatim.openstreetmap.org - one request per second per installation, a stated
        User-Agent, and no systematic collection of the answers.
      router.project-osrm.org     - a demo box that routes one profile. Measured from here
        on 2026-12-30, driving, foot and bike returned the SAME line for the same pair of
        points (127,509.6 m and 6,668.4 s all three), so this door answers one mode and
        labels it. A walk/drive switch would have been a toggle redrawing one route.

    So the two services are called from the backend and never from a browser: one process,
    one queue per upstream, one spacing, and answers held long enough that ten people
    looking for Wuse II cost one lookup. Tiles are the exception on purpose - a map is a
    grid of images and routing them through here would only add a hop to every tile - so
    the page loads those itself and carries the attribution the tiles require.

    Searches are narrowed to Nigeria (countrycodes=ng). That is the product: directions for
    everyday journeys in the area. It also stops the door becoming a world geocoder for
    whoever finds the address, which is the way a free service gets blocked for everyone.

    None of these doors writes. A shop's pin is saved as an ordinary profile column by the
    shop's own login (marketplace_vendors.latitude, ...), under the row policy the shop
    already edits its city by, and the shape is refused in the database rather than here:
    071's check constraint keeps a latitude and a longitude together or lets both stay
    null. */

const NAV_UA = 'KuikAR-Nav/1.0 (+https://kuikar.com)';
const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const OSRM_BASE = 'https://router.project-osrm.org';
/* The public demo router carries one graph only. Asked for foot or bike over the same two points it returns
   the driving figures unchanged - measured 2026-12-30: 402.8 s over 5,666.5 m for driving, foot and bike alike.
   A walking time read off it would be a car journey wearing another word, so the two modes that leave the
   road network go to the FOSSGIS routers, which are built on the pedestrian and cycle graphs and do answer
   differently for that same pair (foot 3,554 s over 4,440 m, bike 1,007 s over 4,178 m). Same courtesy the
   spacing above already keeps: one request per second, one stated user agent. */
const OSRM_OFF_ROAD = 'https://routing.openstreetmap.de';
const VALHALLA_BASE = 'https://valhalla1.openstreetmap.de';
const NAV_MODES = {
  driving: { engine: 'osrm', base: OSRM_BASE, profile: 'driving' },
  // Each graph on that server is mounted under its own prefix, and the host alone answers 404.
  walking: { engine: 'osrm', base: `${OSRM_OFF_ROAD}/routed-foot`, profile: 'foot' },
  cycling: { engine: 'osrm', base: `${OSRM_OFF_ROAD}/routed-bike`, profile: 'bike' },
  /* A motorcycle is not a slow car and not a fast bicycle: it is allowed onto roads a bicycle may not use and
     turned away from ones a car may. Only Valhalla costs for it among the free routers, so that is where this
     mode goes, and its answer is translated below into the shape the page already draws. Measured 2026-12-30
     over one Abuja pair: car 5.67 km / 403 s, motorcycle 5.68 km / 945 s - the same roads, twice the minutes,
     which is the difference a rider actually feels. */
  motorcycle: { engine: 'valhalla', costing: 'motorcycle' },
};
const NAV_SPACING_MS = 1100;   // one per second upstream, with room for the round trip
const NAV_MAX_KM = 200;        // a demo router is not a national journey planner
const NAV_LINE_MAX = 900;      // points of road a drawn line is allowed to carry
const NAV_CACHE_KEEP = 400;    // answers held before the oldest are dropped
const NAV_TTL_MS = {
  places: 5 * 60 * 1000,       // the board's own pins, cheap to re-read
  find: 24 * 60 * 60 * 1000,   // an address does not move
  route: 6 * 60 * 60 * 1000    // the demo has no traffic, so a route is a road fact
};

const navCache = new Map();    // key -> { until, value, promise }
const navLanes = new Map();    // upstream name -> { tail, lastAt }
const navFindLooks = new Map();
const navBackLooks = new Map();
const navRouteLooks = new Map();
const navPlaceLooks = new Map();

// One lane per upstream: a caller waits behind the last request to that service, so the
// one-per-second courtesy is a property of this process rather than of whoever is asking.
// A failed call must not strand the lane, which is why the tail swallows its reason.
function navSlot(upstream, task) {
  const lane = navLanes.get(upstream) || { tail: Promise.resolve(), lastAt: 0 };
  const run = async () => {
    const wait = lane.lastAt + NAV_SPACING_MS - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lane.lastAt = Date.now();
    return task();
  };
  const result = lane.tail.then(run, run);
  lane.tail = result.then(() => {}, () => {});
  navLanes.set(upstream, lane);
  return result;
}

// The cache also collapses a crowd: whoever arrives while a question is in the air joins
// the same promise instead of queueing a second call behind it. A null upstream means the
// answer came from our own database, which needs no courtesy spacing.
function navAsk(key, ttlMs, upstream, produce) {
  const held = navCache.get(key);
  if (held && held.promise) return held.promise;
  if (held && held.until > Date.now()) return Promise.resolve(held.value);

  const entry = { until: 0, value: null, promise: null };
  navCache.set(key, entry);
  entry.promise = (upstream ? navSlot(upstream, produce) : produce()).then(value => {
    entry.value = value;
    entry.until = Date.now() + ttlMs;
    entry.promise = null;
    navTrimCache();
    return value;
  }, error => {
    navCache.delete(key);
    throw error;
  });
  return entry.promise;
}

// Kept to spare the upstream, not to build a place database of our own: it dies with the
// process and is bounded, so a search storm cannot grow it without limit.
function navTrimCache() {
  if (navCache.size <= NAV_CACHE_KEEP) return;
  const now = Date.now();
  for (const [key, entry] of navCache) {
    if (!entry.promise && entry.until <= now) navCache.delete(key);
  }
  while (navCache.size > NAV_CACHE_KEEP) navCache.delete(navCache.keys().next().value);
}

async function navJson(url, timeoutMs) {
  const response = await fetch(url, {
    headers: { 'user-agent': NAV_UA, accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) {
    let detail = '';
    try { detail = String(await response.text()).slice(0, 120); } catch { /* nothing to read */ }
    const error = new Error(`upstream ${response.status}${detail ? `: ${detail}` : ''}`);
    error.upstreamStatus = response.status;
    throw error;
  }
  return response.json();
}

function navRefused(req, res, error) {
  console.error(`Nav ${req.path} upstream failed:`, error && error.message);
  return res.status(503).json({
    error: 'The map service did not answer. Try once more in a moment - Nav asks it no more than once a second, so a busy minute clears itself.'
  });
}

// "latitude,longitude" as typed or as a marker moved it. Six decimals is about ten
// centimetres, which is finer than any pin a person sets by hand.
function navPoint(raw) {
  const parts = String(raw || '').split(',').map(part => Number(part.trim()));
  if (parts.length !== 2 || parts.some(n => !Number.isFinite(n))) return null;
  const [lat, lng] = parts;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat: +lat.toFixed(6), lng: +lng.toFixed(6) };
}

function navDistanceKm(a, b) {
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const half = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(half)));
}

/* The board's own places, from the 071 view: an approved shop or company that has been
   given a pin. Read once every few minutes for every door below, because the answer is the
   same handful of rows whoever asks. A till is not in it - organizations has no anonymous
   read policy, and Nav is a public map, so a business's address stays its own until it
   chooses to appear here. */
async function navOwnPlaces() {
  return navAsk('places:all', NAV_TTL_MS.places, null, async () => {
    const { data, error } = await supabaseAdmin
      .from('kuikar_nav_places')
      .select('kind, place_id, name, slug, city, state, pin_note, latitude, longitude, logo_url, board_url');
    if (error) throw error;
    return (data || [])
      .filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
      .map(p => ({
        source: 'kuikar',
        kind: p.kind,
        place_id: p.place_id,
        slug: String(p.slug || '').toLowerCase(),
        name: String(p.name || '').slice(0, 120),
        note: String(p.pin_note || '').slice(0, 160),
        city: String(p.city || '').slice(0, 80),
        state: String(p.state || '').slice(0, 80),
        address: [p.pin_note, p.city, p.state].filter(Boolean).join(', ').slice(0, 240),
        latitude: +Number(p.latitude).toFixed(6),
        longitude: +Number(p.longitude).toFixed(6),
        logo_url: p.logo_url || '',
        url: p.board_url || ''
      }));
  });
}

/* 074's other layer: places KuikAR itself put on the map, kept in its own function and its own cache key because
   the two kinds mean different things to a reader. A shop's mark is that owner's claim about their own door; a
   landmark is a statement KuikAR signs its name to, and a person deciding where to turn off a road needs to know
   which of the two they are looking at. Shaped like a board place so the map builds one kind of marker from two
   sources, with `source` left different and no `slug` or `url` because a landmark sells nothing and has no page. */
async function navLandmarks() {
  return navAsk('places:landmarks', NAV_TTL_MS.places, null, async () => {
    const { data, error } = await supabaseAdmin
      .from('nav_landmarks')
      .select('id, name, kind, note, town, state, latitude, longitude');
    if (error) throw error;
    return (data || [])
      .filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
      .map(p => ({
        source: 'landmark',
        kind: String(p.kind || 'landmark').slice(0, 40),
        place_id: `landmark:${p.id}`,
        slug: '',
        name: String(p.name || '').slice(0, 120),
        note: String(p.note || '').slice(0, 200),
        city: String(p.town || '').slice(0, 80),
        state: String(p.state || '').slice(0, 80),
        address: [p.note, p.town, p.state].filter(Boolean).join(', ').slice(0, 240),
        latitude: +Number(p.latitude).toFixed(6),
        longitude: +Number(p.longitude).toFixed(6),
        logo_url: '',
        url: ''
      }));
  });
}

// A seed that takes five minutes to appear on the map reads as a seed that failed, so the console's own write
// doors drop both answers and the next look is the truth. Only these two keys hold the layers.
function navPlacesStale() {
  navCache.delete('places:all');
  navCache.delete('places:landmarks');
}

// Every word must appear somewhere in the place's own name, city or state. Deliberately
// dumb: Nav is not trying to out-geocode Nominatim, only to put its own shops in front of
// the person looking for the street they are on.
function navMatchOwn(places, terms) {
  if (!terms.length) return places.slice(0, 40);
  const scored = places
    .map(p => {
      const hay = `${p.name} ${p.city} ${p.state} ${p.note}`.toLowerCase();
      const hit = terms.every(t => hay.includes(t));
      return hit ? { place: p, rank: p.name.toLowerCase().startsWith(terms[0]) ? 0 : 1 } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank || a.place.name.localeCompare(b.place.name));
  return scored.map(s => s.place).slice(0, 6);
}

// The map's own layer: everything pinned on the board, or everything inside a box.
// Bounded on purpose - a visitor dragging the map across the country gets the whole short
// list back rather than a page of results, and the day it grows is a paging decision.
app.get('/api/nav/places', async (req, res) => {
  const ip = clientIp(req);
  if (limited(navPlaceLooks, ip, 10 * 60 * 1000, 60)) {
    return res.status(429).json({ error: 'Too many looks from here. Try again in a few minutes.' });
  }
  let places;
  try {
    places = await navOwnPlaces();
  } catch (error) {
    console.error('Nav places read failed:', error && error.message);
    return res.status(503).json({ error: 'The pinned places could not be read just now.' });
  }

  const only = String(req.query.slug || '').trim().toLowerCase();
  if (only) {
    places = places.filter(p => p.slug === only);
  } else {
    // 074's landmarks ride along, but only on a general look: a place page asks for one business by its slug and a
    // landmark belongs to nobody. A failed landmark read costs the extra layer and not the map, which is the same
    // bargain the shop layer already strikes with the map's own answers.
    try {
      places = [...places, ...(await navLandmarks())];
    } catch (error) {
      console.error('Nav landmarks skipped:', error && error.message);
    }
  }

  const sw = navPoint(req.query.south_west);
  const ne = navPoint(req.query.north_east);
  if (req.query.south_west || req.query.north_east) {
    if (!sw || !ne) return res.status(400).json({ error: 'A box needs two corners, each as latitude,longitude.' });
    places = places.filter(p => p.latitude >= sw.lat && p.latitude <= ne.lat
      && p.longitude >= sw.lng && p.longitude <= ne.lng);
  }

  res.set('cache-control', 'public, max-age=300');
  res.json({ places, count: places.length, attribution: 'Places © OpenStreetMap contributors, ODbL 1.0' });
});

/* 074's seeding doors. They live under /api/admin because the single gate in front of that prefix already insists
   on a signed-in platform admin and hands '/nav' its own section: a limited moderator who can pull a shop off the
   board cannot put a place on the map until somebody names them for it. The table itself has no write policy at all
   — 074 left it readable from a browser and writable by nobody — so the service key is the only way in, which is
   the point of keeping a public layer and an editable record apart. */
const NAV_LANDMARK_KINDS = ['bank', 'fuel', 'market', 'hospital', 'clinic', 'school', 'pharmacy',
  'estate', 'landmark', 'government', 'transport'];

// 074's own box, checked here so the console says "that is not a place in Nigeria" instead of handing back a
// constraint name. Typing 9.0 where 90.0 was meant is the mistake a hand actually makes, and a bank floating in the
// Gulf of Guinea is exactly the kind of thing that would cost the layer its credibility.
function navLandmarkPoint(lat, lng) {
  const point = navPoint(`${lat},${lng}`);
  if (!point) return null;
  if (point.lat < 3.5 || point.lat > 14.0 || point.lng < 2.5 || point.lng > 15.0) return null;
  return point;
}

function navLandmarkBody(body) {
  const clean = (value, max) => String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  const name = clean(body?.name, 120);
  const kind = clean(body?.kind, 40).toLowerCase() || 'landmark';
  const out = {
    name,
    kind,
    note: clean(body?.note, 200),
    town: clean(body?.town, 80),
    state: clean(body?.state, 80),
    point: navLandmarkPoint(body?.latitude, body?.longitude),
    errors: []
  };
  if (name.length < 2) out.errors.push('Give the place a name a rider would recognise.');
  if (!NAV_LANDMARK_KINDS.includes(kind)) {
    out.errors.push(`What kind of place it is must be one of: ${NAV_LANDMARK_KINDS.join(', ')}.`);
  }
  if (!out.point) out.errors.push('A landmark needs a real point inside Nigeria — put it on the map, do not type it.');
  return out;
}

app.get('/api/admin/nav/landmarks', async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('nav_landmarks')
    .select('id, name, kind, note, town, state, latitude, longitude, seeded_by, created_at, updated_at')
    .order('name', { ascending: true });
  if (error) return res.status(502).json({ error: `The landmark shelf could not be read: ${error.message}` });
  res.json({ landmarks: data || [], kinds: NAV_LANDMARK_KINDS });
});

app.post('/api/admin/nav/landmarks', async (req, res) => {
  const draft = navLandmarkBody(req.body);
  if (draft.errors.length) return res.status(400).json({ error: draft.errors.join(' ') });
  const { data, error } = await supabaseAdmin.from('nav_landmarks').insert({
    name: draft.name,
    kind: draft.kind,
    note: draft.note || null,
    town: draft.town || null,
    state: draft.state || null,
    latitude: draft.point.lat,
    longitude: draft.point.lng,
    seeded_by: req.caller?.user?.id || null
  }).select('id, name, kind, latitude, longitude').single();
  if (error) {
    // The unique point-per-name guard is the one worth naming: it means the seeder already placed this place, and
    // "it is already there" is a better answer than a constraint name.
    if (error.code === '23505') {
      return res.status(409).json({ error: 'That name is already pinned at that exact spot.' });
    }
    return res.status(502).json({ error: `The landmark could not be saved: ${error.message}` });
  }
  navPlacesStale();
  res.json({ landmark: data });
});

app.post('/api/admin/nav/landmarks/:id', async (req, res) => {
  const draft = navLandmarkBody(req.body);
  if (draft.errors.length) return res.status(400).json({ error: draft.errors.join(' ') });
  const { data, error } = await supabaseAdmin.from('nav_landmarks').update({
    name: draft.name,
    kind: draft.kind,
    note: draft.note || null,
    town: draft.town || null,
    state: draft.state || null,
    latitude: draft.point.lat,
    longitude: draft.point.lng,
    updated_at: new Date().toISOString()
  }).eq('id', String(req.params.id || '').trim()).select('id, name, kind, latitude, longitude').single();
  if (error) return res.status(502).json({ error: `The landmark could not be changed: ${error.message}` });
  if (!data) return res.status(404).json({ error: 'No landmark carries that id.' });
  navPlacesStale();
  res.json({ landmark: data });
});

app.post('/api/admin/nav/landmarks/:id/delete', async (req, res) => {
  const { data, error } = await supabaseAdmin.from('nav_landmarks')
    .delete().eq('id', String(req.params.id || '').trim()).select('id');
  if (error) return res.status(502).json({ error: `The landmark could not be removed: ${error.message}` });
  if (!data?.length) return res.status(404).json({ error: 'No landmark carries that id.' });
  navPlacesStale();
  res.json({ removed: data[0].id });
});

// Words in, places out: the board's own first, then the map's.
app.get('/api/nav/search', async (req, res) => {
  const ip = clientIp(req);
  if (limited(navFindLooks, ip, 10 * 60 * 1000, 60)) {
    return res.status(429).json({ error: 'Too many searches from here. Try again in a few minutes.' });
  }
  const words = String(req.query.q || '').trim().replace(/\s+/g, ' ');
  if (words.length < 3) {
    return res.status(400).json({ error: 'Type at least three letters, like Wuse or 3rd Avenue.' });
  }
  if (words.length > 90) return res.status(400).json({ error: 'That is too much to search for at once.' });

  const terms = words.toLowerCase().split(' ').filter(Boolean);
  /* The box the map is showing, when the page knows it. `bounded` is deliberately left off: somebody searching for a
     place in another city must still get that place, and a viewbox only says which of several matches to put first.
     Measured 2026-12-30 — "chicken republic mpape" answers with nothing at all while "chicken republic" answers with
     the branches, because the trailing word is read as part of an address rather than as the area being looked at. */
  const sw = navPoint(req.query.south_west);
  const ne = navPoint(req.query.north_east);
  const near = sw && ne ? { viewbox: `${sw.lng},${ne.lat},${ne.lng},${sw.lat}` } : {};
  /* A remembered answer is only fair if it was looked up from the same neighbourhood, and the words alone cannot
     say that. The box is folded to a cell of its centre, about five kilometres wide, so a viewer in Abuja never
     inherits the answer a viewer in Lagos cached an hour ago while two people reading the same city still share
     one look. Raw corners would turn every pan of the map into a fresh question to the map's own server. */
  const cell = (v) => Math.round(v * 20);
  const boxKey = sw && ne ? `@${cell((sw.lat + ne.lat) / 2)},${cell((sw.lng + ne.lng) / 2)}` : '';
  let own = [];
  try {
    own = navMatchOwn([...(await navOwnPlaces()), ...(await navLandmarks())], terms);
  } catch (error) {
    // KuikAR's own layer is a bonus on top of the map's answer, so a database hiccup
    // costs the pins and nothing else.
    console.error('Nav own places skipped:', error && error.message);
  }

  let hits;
  try {
    hits = await navAsk(`find:${terms.join(' ')}${boxKey}`, NAV_TTL_MS.find, 'nominatim', () => navJson(
      `${NOMINATIM_BASE}/search?${new URLSearchParams({
        q: words,
        format: 'jsonv2',
        limit: '8',
        countrycodes: 'ng',
        'accept-language': 'en',
        ...near
      })}`,
      9000
    ));
  } catch (error) {
    return navRefused(req, res, error);
  }

  // "Gwarinpa, Abuja" and "Gwarinpa" are not the same question to Nominatim. Measured 2026-12-30: the
  // first returns one office several kilometres from the district and does not return the district at
  // all, so no amount of reordering here could surface it. When the seeker names a city after a comma,
  // the words before that comma are asked as a place of their own and both answers are offered together
  // - one extra upstream look per comma search, kept in the same day as the first, and the score below
  // is what decides which of the two reaches the top.
  const head = words.includes(',') ? words.split(',')[0].trim() : '';
  let headHits = [];
  if (head.length >= 3) {
    try {
      headHits = await navAsk(`find:${head}${boxKey}`, NAV_TTL_MS.find, 'nominatim', () => navJson(
        `${NOMINATIM_BASE}/search?${new URLSearchParams({
          q: head,
          format: 'jsonv2',
          limit: '8',
          countrycodes: 'ng',
          'accept-language': 'en',
          ...near
        })}`,
        9000
      ));
    } catch (error) {
      // The first answer already arrived, so a second look failing quietly costs the extra places and
      // not the search.
      console.error('Nav comma retry skipped:', error && error.message);
    }
  }

  const key = (h) => (h?.place_id ? String(h.place_id) : `${h?.lat},${h?.lon},${h?.name}`);
  let raw = [...(Array.isArray(hits) ? hits : []), ...(Array.isArray(headHits) ? headHits : [])]
    .filter((h, i, all) => all.findIndex(o => key(o) === key(h)) === i);

  /* The words said together found nothing, so try them with the last one dropped. A place is usually said brand
     first and area last — "first bank wuse", "chicken republic mpape" — and it is the area that turns Nominatim's
     address matcher away, because Mpape is not a street name it knows. One extra look, only on an empty answer, and
     only when there is an area to remove; the viewbox above is what picks which of the surviving matches leads.
     Nothing here invents a place: every point still comes back from the map itself. */
  if (!raw.length && terms.length > 1) {
    const fewer = words.split(' ').slice(0, -1).join(' ').trim();
    if (fewer.length >= 3) {
      try {
        const fewerHits = await navAsk(`find:${fewer}~${terms.length}${boxKey}`, NAV_TTL_MS.find, 'nominatim', () => navJson(
          `${NOMINATIM_BASE}/search?${new URLSearchParams({
            q: fewer,
            format: 'jsonv2',
            limit: '8',
            countrycodes: 'ng',
            'accept-language': 'en',
            ...near
          })}`,
          9000
        ));
        raw = [...raw, ...(Array.isArray(fewerHits) ? fewerHits : [])]
          .filter((h, i, all) => all.findIndex(o => key(o) === key(h)) === i);
      } catch (error) {
        // The first answer was already empty, so a second look failing quietly leaves the search saying what it
        // would have said anyway rather than reporting a fault on top of nothing.
        console.error('Nav shortened look skipped:', error && error.message);
      }
    }
  }

  const samePlace = new Set();
  const found = raw
    .map(h => ({
      source: 'osm',
      kind: String(h?.addresstype || h?.category || '').slice(0, 40),
      name: String(h?.name || '').slice(0, 120),
      address: String(h?.display_name || '').slice(0, 240),
      latitude: Number.isFinite(Number(h?.lat)) ? +Number(h.lat).toFixed(6) : null,
      longitude: Number.isFinite(Number(h?.lon)) ? +Number(h.lon).toFixed(6) : null
    }))
    // A result with no label of its own is a boundary or a postcode, which is not somewhere
    // to drop a pin, and a place without coordinates cannot be drawn at all.
    .filter(p => p.name && p.latitude !== null && p.longitude !== null)
    // Two answers a reader cannot tell apart are one answer. Measured 2026-12-30: "Wuse, Abuja" and
    // "Wuse" both return the suburb, under two place ids, at the same coordinate - so the merge above
    // keeps both and the list reads as a fault. The name and the point together are the place.
    .filter((p) => {
      const spoken = `${p.name.toLowerCase()}|${p.latitude},${p.longitude}`;
      if (samePlace.has(spoken)) return false;
      samePlace.add(spoken);
      return true;
    });

  // Measured against Nominatim on 2026-12-30: the single word "Gwarinpa" returns the district, while
  // "Gwarinpa, Abuja" returns exactly one hit, an office called NCDC some kilometres away. Adding the
  // city sends the matcher hunting for a numbered address and it drops the place the words are about.
  // No place is invented here: the only change is whose turn it is at the front. A result is scored by
  // how many of the typed words are its own name, the sort is stable so a tie keeps upstream order,
  // and the office is still listed - it just no longer wins for being the sole thing returned.
  const said = words.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 2);
  const spoken = (p) => {
    const onTheLabel = new Set(p.name.toLowerCase().split(/[^a-z0-9]+/));
    return said.filter(t => onTheLabel.has(t)).length;
  };
  const picked = found
    .map((p, at) => ({ p, at, score: spoken(p) }))
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, 6)
    .map(row => row.p);

  // A KuikAR shop that pinned its own door is also in OpenStreetMap, and the seeker would then read
  // the same place twice. The shop's own record keeps the seat: it carries the shop's words and its
  // own link, which the map's bare coordinate does not.
  const seat = new Set(own.map(p => `${p.latitude},${p.longitude}`));
  res.set('cache-control', 'public, max-age=600');
  res.json({
    query: words,
    places: [...own, ...picked.filter(p => !seat.has(`${p.latitude},${p.longitude}`))]
  });
});

// A point in, its street name out - what the pin editor shows while it is being dragged.
app.get('/api/nav/reverse', async (req, res) => {
  const ip = clientIp(req);
  if (limited(navBackLooks, ip, 10 * 60 * 1000, 60)) {
    return res.status(429).json({ error: 'Too many looks from here. Try again in a few minutes.' });
  }
  const point = navPoint(`${req.query.latitude},${req.query.longitude}`);
  if (!point) return res.status(400).json({ error: 'A point is latitude,longitude in that order.' });

  let hit;
  try {
    hit = await navAsk(`back:${point.lat},${point.lng}`, NAV_TTL_MS.find, 'nominatim', () => navJson(
      `${NOMINATIM_BASE}/reverse?${new URLSearchParams({
        lat: String(point.lat),
        lon: String(point.lng),
        format: 'jsonv2',
        zoom: '17',
        'accept-language': 'en'
      })}`,
      9000
    ));
  } catch (error) {
    // 404 is Nominatim for "nothing is mapped here", which the page should say rather than
    // report as a failure it can retry.
    if (error.upstreamStatus === 404) {
      return res.status(404).json({ error: 'Nothing is named at that spot on the map yet.' });
    }
    return navRefused(req, res, error);
  }

  if (!hit || !Number.isFinite(Number(hit.lat))) {
    return res.status(404).json({ error: 'Nothing is named at that spot on the map yet.' });
  }
  res.set('cache-control', 'public, max-age=600');
  res.json({
    name: String(hit.name || hit.addresstype || '').slice(0, 120),
    kind: String(hit.addresstype || hit.category || '').slice(0, 40),
    address: String(hit.display_name || '').slice(0, 240),
    city: String(hit.address?.city || hit.address?.town || hit.address?.village || '').slice(0, 80),
    state: String(hit.address?.state || '').slice(0, 80),
    latitude: +Number(hit.lat).toFixed(6),
    longitude: +Number(hit.lon).toFixed(6)
  });
});

/* A road route between two points, as a line and a short list of turns.

   The geometry arrives as [longitude,latitude] and the whole payload carries a per-step
   polyline and intersection list: measured at 8,163 bytes for a 3 km trip. Both go. The rider
   needs one point and one label per turn, so the answer is the route's own numbers plus a
   thinned line - the same journey comes back at a tenth of that, which matters on a phone.

   The line is asked for in full and thinned here, not asked for simplified. Measured 2026-12-30
   on a 7.9 km Abuja trip: `overview=simplified` returned 22 points and the drawn line cut in a
   straight diagonal across blocks, while `full` returned 162 and followed the streets. A page whose
   promise is the road from here to there cannot draw a rumour of it, so full is fetched and then
   thinned to NAV_LINE_MAX points - both ends always kept - so that a 200 km journey stays a
   response a phone can read instead of a megabyte of coordinates. */
/* Valhalla names a bend with one number; the page builds its sentence and its arrow from an action and a
   modifier, which is how OSRM arrives. This is that translation, and the names are Valhalla's own enum
   (kSlightRight = 9 and so on), read off their published route API reference rather than guessed. Anything the
   table does not name lands as a plain continue, which the page can say honestly. */
const VALHALLA_TURN = {
  1: ['depart', ''], 2: ['depart', ''], 3: ['depart', ''],
  4: ['arrive', ''], 5: ['arrive', ''], 6: ['arrive', ''],
  7: ['new name', ''], 8: ['new name', 'straight'],
  9: ['turn', 'slight right'], 10: ['turn', 'right'], 11: ['turn', 'sharp right'],
  12: ['u-turn', ''], 13: ['u-turn', ''],
  14: ['turn', 'sharp left'], 15: ['turn', 'left'], 16: ['turn', 'slight left'],
  17: ['merge', 'straight'], 18: ['merge', 'right'], 19: ['merge', 'left'],
  20: ['fork', 'right'], 21: ['fork', 'left'],
  22: ['new name', 'straight'], 23: ['fork', 'right'], 24: ['fork', 'left'],
  25: ['merge', 'straight'], 26: ['roundabout', ''], 27: ['new name', ''],
  28: ['ferry', ''], 29: ['new name', ''],
  37: ['merge', 'right'], 38: ['merge', 'left']
};

// Google's encoded polyline, at the six decimals Valhalla writes ("polyline6"). The leg arrives as this string
// and nothing else, so the line the seeker sees has to be read out of it here.
function valhallaShape(text) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const step = () => {
    let result = 0;
    let shift = 0;
    let byte = 0x20;
    while (byte >= 0x20 && index < text.length) {
      byte = text.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    }
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < text.length) {
    lat += step();
    lng += step();
    points.push([lng / 1e6, lat / 1e6]);
  }
  return points;
}

/* Dressed as an OSRM answer on purpose: everything below the call - the drift guard, the thinning, the step
   list the page renders - then holds for both engines instead of being written twice and kept in step by hope. */
function valhallaAsOsrm(json) {
  const trip = json?.trip;
  const leg = trip?.legs?.[0];
  if (!trip || !leg) return { code: 'NoRoute' };
  const shape = valhallaShape(leg.shape || '');
  return {
    code: 'Ok',
    routes: [{
      distance: (trip.summary?.length ?? leg.summary?.length ?? 0) * 1000,
      duration: trip.summary?.time ?? leg.summary?.time ?? 0,
      geometry: { coordinates: shape },
      legs: [{
        steps: (leg.maneuvers || []).map(turn => {
          const [action, detail] = VALHALLA_TURN[turn.type] || ['new name', ''];
          return {
            name: (turn.street_names || [])[0] || '',
            distance: (turn.length ?? 0) * 1000,
            duration: turn.time ?? 0,
            maneuver: { location: shape[turn.begin_shape_index] || shape[0] || [], type: action, modifier: detail }
          };
        })
      }]
    }]
  };
}

app.get('/api/nav/route', async (req, res) => {
  const ip = clientIp(req);
  if (limited(navRouteLooks, ip, 10 * 60 * 1000, 30)) {
    return res.status(429).json({ error: 'Too many routes from here. Try again in a few minutes.' });
  }
  /* A mode nobody asked for is not an error: an old link still means the road a car would take. */
  const asked = String(req.query.mode || 'driving');
  const router = NAV_MODES[asked] || NAV_MODES.driving;
  const from = navPoint(req.query.from);
  const to = navPoint(req.query.to);
  if (!from || !to) return res.status(400).json({ error: 'Two points are needed, each as latitude,longitude.' });

  const straight = navDistanceKm(from, to);
  if (straight < 0.05) return res.status(400).json({ error: 'Those are the same place.' });
  if (straight > NAV_MAX_KM) {
    return res.status(400).json({ error: `Nav plans a journey under ${NAV_MAX_KM} km. For a longer trip, hand it to your phone's maps instead.` });
  }

  const cacheKey = `route:${asked}:${from.lat},${from.lng}:${to.lat},${to.lng}`;
  const valhallaAsk = () => navJson(
    `${VALHALLA_BASE}/route?json=${encodeURIComponent(JSON.stringify({
      locations: [{ lat: from.lat, lon: from.lng }, { lat: to.lat, lon: to.lng }],
      costing: router.costing,
      // Without this Valhalla measures in miles, and every number under here is metric.
      units: 'kilometers'
    }))}`,
    12000
  ).then(valhallaAsOsrm);
  const osrmAsk = () => navJson(
    `${router.base}/route/v1/${router.profile}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`,
    12000
  );

  let answer;
  try {
    answer = await navAsk(cacheKey, NAV_TTL_MS.route, router.engine, router.engine === 'valhalla' ? valhallaAsk : osrmAsk);
  } catch (error) {
    return navRefused(req, res, error);
  }

  const route = answer?.code === 'Ok' ? answer.routes?.[0] : null;
  if (!route) {
    return res.status(404).json({ error: 'There is no road between those two places that Nav can follow.' });
  }

  const line = (route.geometry?.coordinates || []).map(([lng, lat]) => [+lat.toFixed(6), +lng.toFixed(6)]);
  /* The router is a road router: it moves a point that is not on the network onto the
     nearest one and says nothing about it. Asked offshore it returned a route whose first
     point was 80 km away, which would have been drawn as if the pin were there. A pin
     dragged into a lagoon or onto a rooftop is a thing people do, so the snap is measured
     rather than trusted - two kilometres is far more than any hand-dropped pin can be from
     the road a person meant. */
  const first = line[0];
  const last = line[line.length - 1];
  const drift = first && last
    ? Math.max(navDistanceKm(from, { lat: first[0], lng: first[1] }),
               navDistanceKm(to, { lat: last[0], lng: last[1] }))
    : Infinity;
  if (drift > 2) {
    return res.status(404).json({ error: 'One of those spots is not on the mapped road network. Move the pin onto a street.' });
  }

  // Thinning keeps the shape of the road without carrying every bend of every estate road. The ends
  // are held because the drift guard above measured them against the pins the seeker actually chose.
  const stride = line.length > NAV_LINE_MAX ? Math.ceil(line.length / NAV_LINE_MAX) : 0;
  const drawn = stride
    ? line.filter((_, i) => i % stride === 0 || i === line.length - 1)
    : line;

  res.set('cache-control', 'public, max-age=300');
  res.json({
    mode: asked,
    distance_m: Math.round(route.distance),
    duration_s: Math.round(route.duration),
    geometry: drawn,
    steps: (route.legs?.[0]?.steps || []).slice(0, 80).map(step => ({
      at: [ +Number(step.maneuver?.location?.[1] ?? 0).toFixed(6), +Number(step.maneuver?.location?.[0] ?? 0).toFixed(6) ],
      action: String(step.maneuver?.type || ''),
      detail: String(step.maneuver?.modifier || ''),
      road: String(step.name || '').slice(0, 120),
      distance_m: Math.round(step.distance || 0),
      duration_s: Math.round(step.duration || 0)
    }))
  });
});

// Express 4 never sees a rejection from an async handler, and Node exits over an
// unhandled one — so a single unanswered database call used to be enough to drop
// the whole API for every business at once. Log it and stay up: a request that
// fails this way is one the app retries, not an outage.
// ─── DELIVERY (ship.kuikar.com) ──────────────────────────────────────────────────
/*
   The shop's own delivery desk. A waybill, whose rider it is on, and a trail of where it got to — the three clauses
   kuikar.com/delivery has been promising ("book a rider, follow the drop, keep it on record"), and nothing more than
   those three. KuikAR owns no bike and hires no rider, so no door here prices a trip, promises an hour, accepts a GPS
   position or moves the cash a rider collects. Distance and time, when the desk shows them, come from Nav's own door
   on the client; this file does no arithmetic at all, because `getBill()` is the only place KuikAR computes money and
   a second one is how a shop gets charged twice.
*/

const SHIP_KINDS = ['bike', 'van', 'truck', 'other'];
const SHIP_STATUSES = ['booked', 'assigned', 'picked_up', 'arrived', 'delivered', 'failed', 'cancelled'];
const SHIP_EVENTS = [...SHIP_STATUSES, 'note'];
const SHIP_CLOSED = ['delivered', 'failed', 'cancelled'];
// One word per event, held here so the board, the customer's page and the ledger's `kind` cannot drift into saying
// three different things about the same tap.
const SHIP_WORDS = {
  booked: 'Booked',
  assigned: 'Rider assigned',
  picked_up: 'Picked up',
  arrived: 'At the door',
  delivered: 'Delivered',
  failed: 'Could not deliver',
  cancelled: 'Cancelled',
  note: 'Note'
};
const SHIP_CODE = /^SD-[0-9A-F]{8}$/;
const SHIP_PHONE = /^\+?[0-9][0-9 ()\-]{6,19}$/;
const SHIP_NUMBER_RUN = /[0-9]{7,}/;
const shipLooks = new Map();

/* Which place a login runs. A delivery is filed against a business when the person sending it keeps a till, and
   against a shop on the board when that is all they have — those are the two kinds of place 075 allows, and a desk
   with a book in each is one desk a shopkeeper can read. Never taken from the browser: it is derived from who is
   asking, the same way the shop's own order doors do. */
async function shipPlaces(req) {
  const caller = await getCaller(req);
  const user = caller?.user || await tokenUser(req);
  if (!user) return null;

  const places = { userId: user.id, orgId: null, orgName: '', vendorId: null, shopName: '' };
  if (caller?.profile?.organization_id) {
    places.orgId = caller.profile.organization_id;
    const { data: org } = await supabaseAdmin
      .from('organizations').select('name').eq('id', places.orgId).maybeSingle();
    places.orgName = String(org?.name || '').slice(0, 80);
  }
  const vendor = await vendorOfUser(user.id);
  if (vendor) {
    places.vendorId = vendor.id;
    places.shopName = String(vendor.shop_name || vendor.shop_slug || '').slice(0, 80);
  }
  if (!places.orgId && !places.vendorId) return null;
  places.where = places.orgId ? { org_id: places.orgId } : { vendor_id: places.vendorId };
  places.name = places.orgName || places.shopName;
  return places;
}

function shipText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function shipCoord(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 3.5 && n <= 14.0 ? n : null;
}
function shipLng(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 2.5 && n <= 15.0 ? n : null;
}

// Which businesses a sealed account may send parcels as. ship.kuikar.com holds no till session until a business is
// chosen, so this list comes from the account's own businesses and the shared seal its browser already carries  the
// same answer Records and Team hand their pickers, shaped the same way on purpose. A business with no login of its own
// cannot be opened here: that login is the name a waybill is written under.
app.get('/api/ship/businesses', async (req, res) => {
  const account = ssoConfigured() ? await ssoAccount(req) : null;
  if (!account) return res.status(401).json({ error: 'Sign in with your KuikAR account first.' });
  try {
    const { data: businesses, error } = await supabaseAdmin
      .from('kuikar_businesses')
      .select('id, name, slug, auth_user_id')
      .eq('owner_account_id', account.id)
      .order('created_at', { ascending: true });
    if (error) throw error;

    const ids = (businesses || []).map(b => b.id);
    let orgs = [];
    if (ids.length) {
      const { data, error: orgError } = await supabaseAdmin
        .from('organizations')
        .select('business_id, code')
        .in('business_id', ids);
      if (orgError) throw orgError;
      orgs = data || [];
    }
    const byBusiness = new Map(orgs.map(o => [o.business_id, o]));

    res.json({
      businesses: (businesses || []).map(b => {
        const org = byBusiness.get(b.id);
        return {
          id: b.id,
          name: b.name,
          slug: b.slug,
          has_till: Boolean(org && b.auth_user_id),
          code: org ? org.code : '',
          login: `${b.slug}.${account.username}@kuikar.com`
        };
      })
    });
  } catch (error) {
    console.error('Delivery businesses read failed:', error && error.message);
    res.status(503).json({ error: 'Your businesses could not be read just now.' });
  }
});

// sd- + eight hex digits, the shape 075 pins. randomBytes rather than a counter: a code is read out over the phone,
// not typed into a form twice, so it needs no pattern a person has to remember.
function shipMintCode() {
  return `SD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

// The desk: the riders, the board, and the tallies a shopkeeper reads before they scroll.
app.get('/api/ship/desk', async (req, res) => {
  const places = await shipPlaces(req);
  if (!places) return res.status(401).json({ error: 'Sign in to your till or your shop first.' });

  const { data: riders, error: riderError } = await supabaseAdmin
    .from('ship_riders')
    .select('id, name, phone, kind, note, active, created_at')
    .match(places.where)
    .order('name', { ascending: true })
    .limit(100);
  if (riderError) return res.status(500).json({ error: 'Your riders could not be read. Try again in a moment.' });

  const { data: recent, error: wayError } = await supabaseAdmin
    .from('ship_waybills')
    .select('id, code, goods, pieces, pickup_place, drop_place, drop_note, status, status_at, collect_amount, rider_name, rider_kind, receiver_name, market_order_id, created_at')
    .match(places.where)
    .order('created_at', { ascending: false })
    .limit(60);
  if (wayError) return res.status(500).json({ error: 'Your deliveries could not be read. Try again in a moment.' });

  // Every trail in one read, grouped here. One query per card would turn a busy board into sixty round trips.
  const ids = (recent || []).map(w => w.id);
  let events = [];
  if (ids.length) {
    const { data, error: eventError } = await supabaseAdmin
      .from('ship_waybill_events')
      .select('waybill_id, kind, place, created_at')
      .in('waybill_id', ids)
      .order('created_at', { ascending: true })
      .limit(2000);
    if (eventError) return res.status(500).json({ error: 'The delivery trails could not be read.' });
    events = data || [];
  }
  const trails = new Map();
  events.forEach(event => {
    const list = trails.get(event.waybill_id);
    if (list) list.push(event);
    else trails.set(event.waybill_id, [event]);
  });

  /* The numbers above the board are counted from the rows themselves, not from the 60 cards in hand — a shop that has
     sent 200 parcels must not be told it has 4 open because the list stopped at 60. */
  const { count: openCount } = await supabaseAdmin
    .from('ship_waybills')
    .select('id', { count: 'exact', head: true })
    .match(places.where)
    .not('status', 'in', `(${SHIP_CLOSED.join(',')})`);
  let owed = 0;
  const { data: openRows } = await supabaseAdmin
    .from('ship_waybills')
    .select('collect_amount')
    .match(places.where)
    .not('status', 'in', `(${SHIP_CLOSED.join(',')})`)
    .limit(500);
  (openRows || []).forEach(row => { owed += Number(row.collect_amount) || 0; });
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const { count: deliveredCount } = await supabaseAdmin
    .from('ship_waybills')
    .select('id', { count: 'exact', head: true })
    .match(places.where)
    .eq('status', 'delivered')
    .gte('status_at', weekAgo);

  res.json({
    place: { name: places.name, kind: places.orgId ? 'business' : 'shop' },
    riders: riders || [],
    waybills: (recent || []).map(w => ({
      ...w,
      status_word: SHIP_WORDS[w.status] || w.status,
      closed: SHIP_CLOSED.includes(w.status),
      trail: (trails.get(w.id) || []).map(e => ({ kind: e.kind, word: SHIP_WORDS[e.kind], place: e.place, at: e.created_at }))
    })),
    tallies: { open: openCount || 0, owed, delivered_week: deliveredCount || 0 }
  });
});

// Book a delivery. The desk names the goods, the two doors and who is receiving; nothing here is priced, and a rider
// is optional because a great many parcels go out with the shopkeeper's own brother on a bike they never wrote down.
app.post('/api/ship/waybills', async (req, res) => {
  const ip = clientIp(req);
  if (limited(shipLooks, ip, 10 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of deliveries. Try again in a few minutes.' });
  }
  const places = await shipPlaces(req);
  if (!places) return res.status(401).json({ error: 'Sign in to your till or your shop first.' });

  const body = req.body || {};
  const goods = shipText(body.goods, 160);
  const pieces = body.pieces === undefined || body.pieces === null || body.pieces === '' ? 1 : Number(body.pieces);
  const pickupPlace = shipText(body.pickup_place, 160);
  const dropPlace = shipText(body.drop_place, 160);
  const dropNote = shipText(body.drop_note, 200);
  const receiverName = shipText(body.receiver_name, 80);
  const receiverPhone = shipText(body.receiver_phone, 20);
  const pickupLat = shipCoord(body.pickup_latitude);
  const pickupLng = shipLng(body.pickup_longitude);
  const dropLat = shipCoord(body.drop_latitude);
  const dropLng = shipLng(body.drop_longitude);

  if (goods.length < 2) return res.status(400).json({ error: 'Say what is in the parcel, so the rider knows what they are carrying.' });
  if (!Number.isInteger(pieces) || pieces < 1 || pieces > 99) {
    return res.status(400).json({ error: 'How many pieces? A number between 1 and 99.' });
  }
  if (pickupPlace.length < 2 || dropPlace.length < 2) {
    return res.status(400).json({ error: 'Name both doors — where it leaves from and where it is going.' });
  }
  if (pickupLat === null || pickupLng === null || dropLat === null || dropLng === null) {
    return res.status(400).json({ error: 'Put both pins on the map. KuikAR does not guess a place from the words typed for it.' });
  }
  if (pickupLat === dropLat && pickupLng === dropLng) {
    return res.status(400).json({ error: 'Those are the same pin. Move one to the door the parcel is going to.' });
  }
  if (receiverName.length < 2) return res.status(400).json({ error: 'Who is receiving it?' });
  if (!SHIP_PHONE.test(receiverPhone)) {
    return res.status(400).json({ error: 'Give a phone number the rider can actually dial.' });
  }
  // 075 refuses these too; saying it here is what turns a database refusal into a sentence.
  if (SHIP_NUMBER_RUN.test(goods) || SHIP_NUMBER_RUN.test(pickupPlace) || SHIP_NUMBER_RUN.test(dropPlace)) {
    return res.status(400).json({ error: 'A goods line or a place name cannot hold a long number — that is what the contact field is for.' });
  }

  let collect = null;
  if (body.collect_amount !== undefined && body.collect_amount !== null && String(body.collect_amount).trim() !== '') {
    collect = Number(String(body.collect_amount).replace(/[, ]/g, ''));
    if (!Number.isFinite(collect) || collect < 0 || collect >= 100000000) {
      return res.status(400).json({ error: 'What should the rider bring back? A naira amount, or leave it empty.' });
    }
  }

  // A parcel can come out of an order on the board. It has to be one of that shop's own orders, and if it is, the
  // order keeps its own sealed handover record — the desk does not make a second one for the same fact.
  let orderId = null;
  const askedOrder = shipText(body.market_order_id, 40);
  if (askedOrder) {
    const { data: order } = await supabaseAdmin
      .from('market_orders')
      .select('id, vendor_id, organization_id')
      .eq('id', askedOrder)
      .maybeSingle();
    const mine = order && (order.organization_id === places.orgId || order.vendor_id === places.vendorId);
    if (!mine) return res.status(404).json({ error: 'No order of yours by that number.' });
    orderId = order.id;
  }

  let rider = null;
  const askedRider = shipText(body.rider_id, 40);
  if (askedRider) {
    const { data: row } = await supabaseAdmin
      .from('ship_riders').select('id, name, kind').match(places.where).eq('id', askedRider).maybeSingle();
    if (!row) return res.status(404).json({ error: 'That rider is not on your list.' });
    rider = row;
  }

  const row = {
    code: shipMintCode(),
    ...places.where,
    market_order_id: orderId,
    goods,
    pieces,
    pickup_place: pickupPlace,
    pickup_latitude: pickupLat,
    pickup_longitude: pickupLng,
    drop_place: dropPlace,
    drop_latitude: dropLat,
    drop_longitude: dropLng,
    drop_note: dropNote || null,
    receiver_name: receiverName,
    receiver_phone: receiverPhone,
    rider_id: rider ? rider.id : null,
    rider_name: rider ? rider.name : null,
    rider_kind: rider ? rider.kind : null,
    status: rider ? 'assigned' : 'booked',
    status_at: new Date().toISOString(),
    collect_amount: collect,
    created_by: places.userId,
    created_at: new Date().toISOString()
  };

  // One code, one insert — the same shape an order code already takes. `code` is unique, so the worst a collision
  // can do is refuse this booking rather than quietly share a code with somebody else's parcel.
  const { data: written, error: writeError } = await supabaseAdmin
    .from('ship_waybills')
    .insert(row)
    .select('id')
    .maybeSingle();
  if (writeError || !written) {
    console.error('Delivery could not be booked:', writeError && writeError.message);
    return res.status(500).json({ error: 'The delivery could not be booked. Nothing has been saved.' });
  }

  // The trail starts at the booking even when a rider was chosen at the same moment, so the first thing a customer
  // sees is the hour the parcel was asked for rather than the hour somebody picked it up.
  const opens = [{ waybill_id: written.id, kind: 'booked', place: pickupPlace, actor_user_id: places.userId }];
  if (rider) {
    opens.push({
      waybill_id: written.id,
      kind: 'assigned',
      place: pickupPlace,
      note: `Sent with ${rider.name}`.slice(0, 200),
      actor_user_id: places.userId
    });
  }
  const { error: eventError } = await supabaseAdmin.from('ship_waybill_events').insert(opens);
  if (eventError) console.error('Delivery booked but its trail did not open:', eventError.message);

  const { data: stored } = await supabaseAdmin
    .from('ship_waybills')
    .select('id, code, goods, pieces, pickup_place, drop_place, status, status_at, collect_amount, rider_name, rider_kind, created_at')
    .eq('id', written.id)
    .maybeSingle();
  res.json({ waybill: stored, trail: opens.map(e => ({ kind: e.kind, word: SHIP_WORDS[e.kind], place: e.place, at: row.status_at })) });
});

// Say what happened to a parcel. A status is a person speaking, so it is appended to the trail and the card's status
// is the newest word — never the other way round.
app.post('/api/ship/waybills/:code/trail', async (req, res) => {
  const ip = clientIp(req);
  if (limited(shipLooks, ip, 10 * 60 * 1000, 120)) {
    return res.status(429).json({ error: 'That is a lot of taps. Try again in a few minutes.' });
  }
  const places = await shipPlaces(req);
  if (!places) return res.status(401).json({ error: 'Sign in to your till or your shop first.' });

  const code = shipText(req.params.code, 20).toUpperCase();
  if (!SHIP_CODE.test(code)) return res.status(404).json({ error: 'No delivery by that code.' });

  const { data: found } = await supabaseAdmin
    .from('ship_waybills')
    .select('id, code, status, status_at, market_order_id')
    .match(places.where)
    .eq('code', code)
    .maybeSingle();
  if (!found) return res.status(404).json({ error: 'No delivery of yours by that code.' });

  const body = req.body || {};
  const kind = shipText(body.kind, 20).toLowerCase();
  if (!SHIP_EVENTS.includes(kind)) return res.status(400).json({ error: 'Choose what happened from the list.' });
  const place = shipText(body.place, 120);
  const note = shipText(body.note, 200);
  if (SHIP_NUMBER_RUN.test(place)) {
    return res.status(400).json({ error: 'A place on the trail cannot hold a phone number — the customer sees that list.' });
  }

  const at = new Date().toISOString();
  // Move the card first, then append. The other order leaves a trail the card never caught up with, which is the
  // failure a shopkeeper cannot see; this one rolls back on itself instead.
  if (kind !== 'note' && kind !== found.status) {
    const { error: moveError } = await supabaseAdmin
      .from('ship_waybills').update({ status: kind, status_at: at, updated_at: at }).eq('id', found.id);
    if (moveError) return res.status(500).json({ error: 'The card could not be moved. Nothing has been recorded.' });
    const { error } = await supabaseAdmin.from('ship_waybill_events').insert({
      waybill_id: found.id, kind, place: place || null, note: note || null, actor_user_id: places.userId
    });
    if (error) {
      await supabaseAdmin.from('ship_waybills')
        .update({ status: found.status, status_at: found.status_at, updated_at: at }).eq('id', found.id);
      console.error('Trail row refused:', error.message);
      return res.status(503).json({ error: 'That could not be recorded, so the delivery is back where it was. Try again in a moment.' });
    }
  } else {
    const { error } = await supabaseAdmin.from('ship_waybill_events').insert({
      waybill_id: found.id, kind, place: place || null, note: note || null, actor_user_id: places.userId
    });
    if (error) {
      console.error('Trail row refused:', error.message);
      return res.status(503).json({ error: 'That could not be recorded. Try again in a moment.' });
    }
  }

  const { data: fresh } = await supabaseAdmin
    .from('ship_waybills').select('id, code, status, status_at').eq('id', found.id).maybeSingle();
  res.json({ waybill: fresh, event: { kind, word: SHIP_WORDS[kind], place: place || null, at } });
});

// Add or correct a rider. Editing is the same door: the desk shows the list, a tap on a name opens it, and a rider
// who has stopped coming back is switched off rather than deleted so the parcels that name them keep their words.
app.post('/api/ship/riders', async (req, res) => {
  const ip = clientIp(req);
  if (limited(shipLooks, ip, 10 * 60 * 1000, 40)) {
    return res.status(429).json({ error: 'That is a lot of changes. Try again in a few minutes.' });
  }
  const places = await shipPlaces(req);
  if (!places) return res.status(401).json({ error: 'Sign in to your till or your shop first.' });

  const body = req.body || {};
  const name = shipText(body.name, 80);
  const phone = shipText(body.phone, 20);
  const kind = SHIP_KINDS.includes(body.kind) ? body.kind : 'bike';
  const note = shipText(body.note, 200);
  const active = body.active === undefined ? true : Boolean(body.active);

  if (name.length < 2) return res.status(400).json({ error: 'What is the rider called?' });
  if (phone && !SHIP_PHONE.test(phone)) return res.status(400).json({ error: 'That number cannot be dialled. Leave it empty if there is no number yet.' });

  const row = { name, phone: phone || null, kind, note: note || null, active };
  const askedId = shipText(body.id, 40);
  if (askedId) {
    const { data: mine } = await supabaseAdmin
      .from('ship_riders').select('id').match(places.where).eq('id', askedId).maybeSingle();
    if (!mine) return res.status(404).json({ error: 'That rider is not on your list.' });
    const { error } = await supabaseAdmin.from('ship_riders').update({ ...row, updated_at: new Date().toISOString() }).eq('id', askedId);
    if (error) {
      if (/one_person/.test(String(error.message || ''))) {
        return res.status(400).json({ error: 'You already have a rider with that name and number.' });
      }
      return res.status(500).json({ error: 'The rider could not be changed.' });
    }
  } else {
    const { error } = await supabaseAdmin
      .from('ship_riders').insert({ ...row, ...places.where, created_by: places.userId });
    if (error) {
      if (/one_person/.test(String(error.message || ''))) {
        return res.status(400).json({ error: 'You already have a rider with that name and number.' });
      }
      return res.status(500).json({ error: 'The rider could not be added.' });
    }
  }

  const { data: riders } = await supabaseAdmin
    .from('ship_riders').select('id, name, phone, kind, note, active, created_at')
    .match(places.where).order('name', { ascending: true }).limit(100);
  res.json({ riders: riders || [] });
});

/* Where a parcel got to, for anyone holding the code. No sign-in — that is the whole point of a tracking page, and a
   customer will not make an account to ask where their carton is. So the field list below is the entire answer, and
   what it holds back matters as much: the receiver's number is never printed, their name is cut to what a rider
   would say out loud, and the trail gives kinds and place names rather than the shop's own notes. Nothing here is a
   select the browser makes; 075 gives both browser roles no read on these tables at all.

   The limit is deliberately generous for one shared address. A Nigerian mobile network puts thousands of customers
   behind one exit IP, so a tight per-IP cap would lock out real people checking one parcel each — this counts
   glances per ten minutes, and the code itself is four billion shapes deep. */
app.get('/api/ship/track/:code', async (req, res) => {
  const ip = clientIp(req);
  if (limited(shipLooks, ip, 10 * 60 * 1000, 120)) {
    return res.status(429).json({ error: 'Too many lookups from here. Try again in a few minutes.' });
  }
  const code = shipText(req.params.code, 20).toUpperCase();
  if (!SHIP_CODE.test(code)) {
    return res.status(404).json({ error: 'That is not a delivery code. They look like SD-1A2B3C4D.' });
  }

  const { data: waybill } = await supabaseAdmin
    .from('ship_waybills')
    .select('id, code, goods, pieces, pickup_place, drop_place, drop_note, status, status_at, collect_amount, rider_name, rider_kind, receiver_name, org_id, vendor_id, created_at')
    .eq('code', code)
    .maybeSingle();
  if (!waybill) {
    return res.status(404).json({ error: 'No delivery by that code. Check it against the message you were sent.' });
  }

  const { data: trail } = await supabaseAdmin
    .from('ship_waybill_events')
    .select('kind, place, created_at')
    .eq('waybill_id', waybill.id)
    .order('created_at', { ascending: true })
    .limit(40);

  let from = '';
  if (waybill.org_id) {
    const { data: org } = await supabaseAdmin.from('organizations').select('name').eq('id', waybill.org_id).maybeSingle();
    from = String(org?.name || '').slice(0, 80);
  } else {
    const { data: vendor } = await supabaseAdmin
      .from('marketplace_vendors').select('shop_name, shop_slug').eq('id', waybill.vendor_id).maybeSingle();
    from = String(vendor?.shop_name || vendor?.shop_slug || '').slice(0, 80);
  }

  res.json({
    code: waybill.code,
    sent_by: from,
    status: waybill.status,
    status_word: SHIP_WORDS[waybill.status] || waybill.status,
    status_at: waybill.status_at,
    closed: SHIP_CLOSED.includes(waybill.status),
    goods: waybill.goods,
    pieces: waybill.pieces,
    from_place: waybill.pickup_place,
    to_place: waybill.drop_place,
    arrival_note: waybill.drop_note,
    to_first_name: waybill.receiver_name ? shipText(waybill.receiver_name, 80).split(' ')[0] : '',
    rider: waybill.rider_name ? { name: waybill.rider_name, kind: waybill.rider_kind } : null,
    collect_amount: waybill.collect_amount,
    booked_at: waybill.created_at,
    trail: (trail || []).map(event => ({
      kind: event.kind,
      word: SHIP_WORDS[event.kind] || event.kind,
      place: event.place,
      at: event.created_at
    }))
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason && reason.message ? reason.message : reason);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error && error.message ? error.message : error);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  // The shared sign-in seal is signed with its own key and fails closed. A
  // missing Render variable shows up here instead of quietly borrowing the
  // Supabase service-role key.
  if (!ssoConfigured()) {
    console.warn('SSO_SECRET is not set: cross-product sign-in is switched off');
  }
});
