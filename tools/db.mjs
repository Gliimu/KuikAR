#!/usr/bin/env node
/* node tools/db.mjs status       — list migrations not yet applied
   node tools/db.mjs adopt <NNN>  — record files up to NNN as applied, WITHOUT
                                    running them (one-time bootstrap for a
                                    database that was migrated by hand)
   node tools/db.mjs apply        — run every pending migration, one at a time
   node tools/db.mjs verify        — for every numbered file, check the objects it
                                     creates are actually in the live database
   node tools/db.mjs exec <file>  — run one .sql file as-is (scratch work)

   Two ways to reach the database, tried in this order, both read from the
   gitignored system/backend/.env so nothing here ever prints a secret:
     SUPABASE_DB_URL     — Direct or Session-pooler URI, used with node-postgres.
     SUPABASE_ACCESS_TOKEN — a Supabase personal access token, used with the
                           hosted Management API. Slower, and it cannot take
                           parameters, but it needs no password and no IP
                           allowlist, which is what a fresh machine usually has.
   The project id comes from SUPABASE_PROJECT_REF, or from the URL the frontend
   already ships with. Each file is recorded in public.kuikar_migrations with a
   sha256, so apply never repeats one and a changed file shows up as drift
   instead of being silently skipped. */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const DIR = resolve(ROOT, 'system/docs/migrations');

async function loadEnv() {
    try {
        const raw = await readFile(resolve(ROOT, 'system/backend/.env'), 'utf8');
        const env = {};
        for (const line of raw.split(/\r?\n/)) {
            const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
            if (!m || /^\s*#/.test(line)) continue;
            const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
            if (value) env[m[1]] = value;
        }
        return env;
    } catch { /* no env file yet */ }
    return {};
}

// The frontend has to know the project url to work at all, so reading it from
// there keeps this tool from carrying a second copy that can go stale.
async function projectRef(env) {
    if (env.SUPABASE_PROJECT_REF) return env.SUPABASE_PROJECT_REF;
    const fromUrl = /^https?:\/\/([a-z0-9]+)\.supabase\.co$/i.exec(env.SUPABASE_URL || '');
    if (fromUrl) return fromUrl[1];
    const client = await readFile(resolve(ROOT, 'system/frontend/js/config/supabaseClient.js'), 'utf8');
    const shipped = /https:\/\/([a-z0-9]+)\.supabase\.co/.exec(client);
    return shipped ? shipped[1] : '';
}

async function migrations() {
    const names = (await readdir(DIR))
        .filter((name) => /^\d{3}_.+\.sql$/.test(name))
        .sort();
    const files = [];
    for (const name of names) {
        const sql = await readFile(resolve(DIR, name), 'utf8');
        files.push({ name, sql, sha: createHash('sha256').update(sql).digest('hex') });
    }
    return files;
}

async function connect() {
    const env = { ...(await loadEnv()), ...process.env };
    if (env.SUPABASE_DB_URL) {
        const { default: pg } = await import('pg');
        const client = new pg.Client({
            connectionString: env.SUPABASE_DB_URL,
            ssl: /sslmode=/.test(env.SUPABASE_DB_URL) ? undefined : { rejectUnauthorized: false },
            application_name: 'kuikar-db-tool'
        });
        await client.connect();
        return {
            kind: 'direct',
            run: async (sql) => {
                const result = await client.query(sql);
                return (Array.isArray(result) ? result.at(-1) : result)?.rows ?? [];
            },
            end: () => client.end()
        };
    }
    if (env.SUPABASE_ACCESS_TOKEN) {
        const ref = await projectRef(env);
        if (!ref) {
            console.error('Found a Supabase access token but no project id. Add SUPABASE_PROJECT_REF=xxxx to system/backend/.env.');
            process.exit(1);
        }
        // The hosted query endpoint runs the whole text in one session and
        // answers with the rows of the last statement, which is all this tool
        // needs; it does not accept bind parameters, so values are inlined.
        const run = async (sql) => {
            const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: sql })
            });
            const body = await res.text();
            if (!res.ok) {
                let detail = body;
                try { detail = JSON.parse(body)?.error || JSON.parse(body)?.message || body; } catch { /* plain text */ }
                throw new Error(String(detail).slice(0, 400));
            }
            try { const parsed = JSON.parse(body); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
        };
        return { kind: 'management-api', run, end: async () => {} };
    }
    console.error('Nothing to connect with. Put one line in system/backend/.env (gitignored):');
    console.error('  SUPABASE_DB_URL=postgresql://...        (dashboard → Connect → URI, Session pooler)');
    console.error('  SUPABASE_ACCESS_TOKEN=sbp_...           (supabase.com/dashboard/account/tokens)');
    process.exit(1);
}

const literal = (value) => `'${String(value).replace(/'/g, "''")}'`;

async function markApplied(db, file) {
    if (!/^[0-9]{3}_[A-Za-z0-9_]+\.sql$/.test(file.name) || !/^[a-f0-9]{64}$/.test(file.sha)) {
        throw new Error(`refusing to record ${file.name}`);
    }
    await db.run(`create table if not exists public.kuikar_migrations (
        name text primary key,
        checksum text not null,
        applied_at timestamptz not null default now()
    )`);
    await db.run(
        `insert into public.kuikar_migrations (name, checksum) values (${literal(file.name)}, ${literal(file.sha)})
         on conflict (name) do update set checksum = excluded.checksum, applied_at = now()`
    );
}

async function appliedMap(db) {
    const reg = await db.run("select to_regclass('public.kuikar_migrations') as reg");
    if (!reg[0]?.reg) return null;
    const rows = await db.run('select name, checksum from public.kuikar_migrations');
    return new Map(rows.map((r) => [r.name, r.checksum]));
}

// Object names a file is expected to have left behind. Comments are stripped so
// an example in the verification footer is not read as a statement, and a policy
// that a later statement drops is not counted as one that should exist.
function statements(sql) {
    // Comments go first, then the inside of every string literal: a DO block that
    // builds SQL with format() would otherwise be read as a statement the file ran.
    return sql
        .split(/\r?\n/)
        .map((line) => line.replace(/--.*$/, ''))
        .join('\n')
        .replace(/'(?:[^']|'')*'/g, "''")
        .toLowerCase();
}

// Names a file removes, in the same `table.column` / `table.policy` shape that
// markers() reports, so verify can tell a rename from a migration that failed.
function drops(sql) {
    const body = statements(sql);
    const out = new Set();
    for (const m of body.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?>/g)) out.add(`tables.${m[1]}`);
    for (const m of body.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s+drop\s+column\s+(?:if\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?>/g)) out.add(`columns.${m[1]}.${m[2]}`);
    for (const m of body.matchAll(/drop\s+policy\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)\s+on\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?/g)) out.add(`policies.${m[2]}.${m[1]}`);
    for (const m of body.matchAll(/drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/g)) out.add(`functions.${m[1]}`);
    for (const m of body.matchAll(/drop\s+trigger\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)\s+on\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?/g)) out.add(`triggers.${m[1]}`);
    for (const m of body.matchAll(/drop\s+(?:unique\s+)?index\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/g)) out.add(`indexes.${m[1]}`);
    return out;
}

// One number per file: how many objects it creates, so the report can say 13/18.
const total = (marks) => Object.values(marks).reduce((n, list) => n + list.length, 0);

function markers(sql) {
    const body = statements(sql);
    const out = { tables: [], columns: [], policies: [], functions: [], triggers: [], indexes: [] };
    const add = (kind, ...parts) => {
        const name = parts.join('.');
        if (name && !out[kind].includes(name)) out[kind].push(name);
    };
    for (const m of body.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?/g)) add('tables', m[1]);
    for (const m of body.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s+add\s+column\s+(?:if\s+not\s+exists\s+)?"?([a-z_][a-z0-9_]*)"?>/g)) add('columns', m[1], m[2]);
    for (const m of body.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?/g)) add('functions', m[1]);
    for (const m of body.matchAll(/create\s+trigger\s+([a-z_][a-z0-9_]*)/g)) add('triggers', m[1]);
    for (const m of body.matchAll(/create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)\s+on\s/g)) add('indexes', m[1]);
    const policy = new Map();
    for (const m of body.matchAll(/(create|drop)\s+policy\s+(?:if\s+(?:not\s+exists|exists)\s+)?([a-z_][a-z0-9_]*)\s+on\s+(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s/g)) {
        policy.set(`${m[3]}.${m[2]}`, m[1] === 'create');
    }
    out.policies = [...policy].filter(([, keep]) => keep).map(([key]) => key);
    return out;
}

const command = process.argv[2] || 'status';
const files = await migrations();

if (command === 'status') {
    const db = await connect();
    try {
        console.log(`connected via the ${db.kind} transport`);
        const applied = await appliedMap(db);
        if (!applied) {
            console.log(`No ledger yet — ${files.length} migrations look unapplied.`);
            console.log('This database was migrated by hand, so run: node tools/db.mjs verify');
            console.log('then node tools/db.mjs adopt 033 to record the finished ones WITHOUT running them.');
        } else {
            const pending = files.filter((f) => !applied.has(f.name));
            const drift = files.filter((f) => applied.has(f.name) && applied.get(f.name) !== f.sha);
            console.log(`${applied.size} applied, ${pending.length} pending.`);
            pending.forEach((f) => console.log(`  pending ${f.name}`));
            drift.forEach((f) => console.log(`  changed since applied: ${f.name} — review before re-running by hand`));
        }
    } finally {
        await db.end();
    }
} else if (command === 'verify') {
    // Every numbered file is read for the objects it creates, and each name is
    // looked up in the live database. This is how a hand-migrated database gets a
    // truthful ledger: adopt records a file as applied, so it should only cover
    // files this reports as ok.
    const db = await connect();
    try {
        const [row] = await db.run(`select json_build_object(
            'tables', (select coalesce(json_agg(table_name), '[]') from information_schema.tables where table_schema = 'public'),
            'columns', (select coalesce(json_agg(table_name || '.' || column_name), '[]') from information_schema.columns where table_schema = 'public'),
            'policies', (select coalesce(json_agg(tablename || '.' || policyname), '[]') from pg_policies where schemaname = 'public'),
            'functions', (select coalesce(json_agg(distinct p.proname), '[]') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'),
            'triggers', (select coalesce(json_agg(t.tgname), '[]') from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal),
            'indexes', (select coalesce(json_agg(indexname), '[]') from pg_indexes where schemaname = 'public')
        ) as snap`);
        const have = row.snap;
        // A name a LATER file removes was deliberately renamed away, so its absence
        // is history rather than a failed migration. Without this, 001 reports five
        // "missing" policies that 020 and 034 replaced under new names.
        const droppedLater = [];
        let suffix = new Set();
        for (let i = files.length - 1; i >= 0; i--) {
            droppedLater[i] = suffix;
            suffix = new Set([...suffix, ...drops(files[i].sql)]);
        }
        let gaps = 0;
        for (const [i, file] of files.entries()) {
            const marks = markers(file.sql);
            const gone = droppedLater[i] || new Set();
            const entries = Object.entries(marks).flatMap(([kind, list]) =>
                list.filter((name) => !have[kind].includes(name)).map((name) => ({ key: `${kind}.${name}`, label: `${kind} ${name}` })));
            const missing = entries.filter((e) => !gone.has(e.key)).map((e) => e.label);
            const renamed = entries.filter((e) => gone.has(e.key)).map((e) => e.label);
            if (missing.length) gaps++;
            console.log(
                `${missing.length ? 'gaps' : 'ok  '} ${file.name}  ${total(marks) - missing.length}/${total(marks)}` +
                (missing.length ? `  missing: ${missing.join(', ')}` : '') +
                (renamed.length ? `  superseded by a later file: ${renamed.join(', ')}` : '')
            );
        }
        console.log(gaps ? `${gaps} file(s) have objects not in the live database — read them before adopting.` : 'Every object any file creates is present.');
    } finally {
        await db.end();
    }
} else if (command === 'adopt') {
    const through = String(process.argv[3] || '');
    if (!/^\d{3}$/.test(through)) {
        console.error('Usage: node tools/db.mjs adopt 033   (records 001–033 as applied, runs nothing)');
        process.exit(1);
    }
    const db = await connect();
    try {
        const adopted = files.filter((f) => f.name.slice(0, 3) <= through);
        for (const file of adopted) {
            await markApplied(db, file);
            console.log(`adopted ${file.name}`);
        }
        console.log(`${adopted.length} recorded as already applied; nothing executed.`);
    } finally {
        await db.end();
    }
} else if (command === 'apply') {
    const db = await connect();
    try {
        const applied = await appliedMap(db);
        if (!applied) {
            console.error('There is no ledger yet, so every file looks pending. Run verify, then adopt the ones already applied');
            console.error('by hand, before apply — otherwise it would re-run migrations that are already in.');
            process.exit(1);
        }
        const pending = files.filter((f) => !applied.has(f.name));
        if (!pending.length) {
            console.log('Nothing to do — every migration on disk is already applied.');
            process.exit(0);
        }
        let failed = 0;
        for (const file of pending) {
            try {
                // The file carries its own begin/commit when it wants atomicity;
                // otherwise wrap it so a half-finished policy never lands.
                const wrapped = !/\bcommit\s*;/i.test(file.sql);
                if (wrapped) await db.run('begin');
                try {
                    await db.run(file.sql);
                    if (wrapped) await db.run('commit');
                } catch (error) {
                    if (wrapped) await db.run('rollback').catch(() => {});
                    throw error;
                }
                await markApplied(db, file);
                console.log(`ok   ${file.name}`);
            } catch (error) {
                failed++;
                console.error(`FAIL ${file.name}`);
                console.error(`     ${String(error.message).split('\n')[0]}`);
                break;
            }
        }
        if (failed) process.exit(1);
    } finally {
        await db.end();
    }
} else if (command === 'exec') {
    const path = process.argv[3];
    if (!path) {
        console.error('Usage: node tools/db.mjs exec <file.sql>');
        process.exit(1);
    }
    const sql = await readFile(resolve(process.cwd(), path), 'utf8');
    const db = await connect();
    try {
        console.log(JSON.stringify(await db.run(sql), null, 2));
    } finally {
        await db.end();
    }
} else {
    console.error(`Unknown command "${command}". Use status, verify, adopt, apply or exec.`);
    process.exit(1);
}
