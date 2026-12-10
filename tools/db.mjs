#!/usr/bin/env node
/* node tools/db.mjs status       — list migrations not yet applied
   node tools/db.mjs adopt <NNN>  — record files up to NNN as applied, WITHOUT
                                    running them (one-time bootstrap for a
                                    database that was migrated by hand)
   node tools/db.mjs apply        — run every pending migration, one at a time
   node tools/db.mjs exec <file>  — run one .sql file as-is (scratch work)

   The connection string lives in system/backend/.env as SUPABASE_DB_URL
   (Direct or Session-pooler URI from the Supabase dashboard's Connect panel),
   which is gitignored. Nothing here ever prints the URL. Each file is recorded
   in public.kuikar_migrations with a sha256, so apply never repeats one and a
   changed file shows up as drift instead of being silently skipped. */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const DIR = resolve(ROOT, 'system/docs/migrations');

async function loadUrl() {
    if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL;
    try {
        const env = await readFile(resolve(ROOT, 'system/backend/.env'), 'utf8');
        for (const line of env.split(/\r?\n/)) {
            const m = /^\s*SUPABASE_DB_URL\s*=\s*(.*)\s*$/.exec(line);
            if (m) {
                const value = m[1].replace(/^(['"])(.*)\1$/, '$2');
                if (value) return value;
            }
        }
    } catch { /* no env file yet */ }
    return '';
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
    const url = await loadUrl();
    if (!url) {
        console.error('No connection string. Put one line in system/backend/.env (gitignored):');
        console.error('  SUPABASE_DB_URL=postgresql://...');
        console.error('Supabase dashboard → Connect → Connection string → URI (Session pooler).');
        process.exit(1);
    }
    const client = new pg.Client({
        connectionString: url,
        ssl: /sslmode=/.test(url) ? undefined : { rejectUnauthorized: false },
        application_name: 'kuikar-db-tool'
    });
    await client.connect();
    return client;
}

async function appliedMap(client) {
    const reg = await client.query("select to_regclass('public.kuikar_migrations') as reg");
    if (!reg.rows[0].reg) return null;
    const rows = await client.query('select name, checksum from public.kuikar_migrations');
    return new Map(rows.rows.map((r) => [r.name, r.checksum]));
}

const command = process.argv[2] || 'status';
const files = await migrations();

if (command === 'status') {
    const client = await connect();
    try {
        const applied = await appliedMap(client);
        if (!applied) {
            console.log(`No ledger yet — ${files.length} migrations look unapplied.`);
            console.log('If this database was migrated by hand, run: node tools/db.mjs adopt 030');
            console.log('(that records them as applied without executing anything).');
        } else {
            const pending = files.filter((f) => !applied.has(f.name));
            const drift = files.filter((f) => applied.has(f.name) && applied.get(f.name) !== f.sha);
            console.log(`${applied.size} applied, ${pending.length} pending.`);
            pending.forEach((f) => console.log(`  pending ${f.name}`));
            drift.forEach((f) => console.log(`  changed since applied: ${f.name} — review before re-running by hand`));
        }
    } finally {
        await client.end();
    }
} else if (command === 'adopt') {
    const through = String(process.argv[3] || '');
    if (!/^\d{3}$/.test(through)) {
        console.error('Usage: node tools/db.mjs adopt 030   (records 001–030 as applied, runs nothing)');
        process.exit(1);
    }
    const client = await connect();
    try {
        await client.query(`create table if not exists public.kuikar_migrations (
            name text primary key,
            checksum text not null,
            applied_at timestamptz not null default now()
        )`);
        const adopted = files.filter((f) => f.name.slice(0, 3) <= through);
        for (const file of adopted) {
            await client.query(
                'insert into public.kuikar_migrations (name, checksum) values ($1, $2) on conflict (name) do nothing',
                [file.name, file.sha]
            );
            console.log(`adopted ${file.name}`);
        }
        console.log(`${adopted.length} recorded as already applied; nothing executed.`);
    } finally {
        await client.end();
    }
} else if (command === 'apply') {
    const client = await connect();
    try {
        await client.query(`create table if not exists public.kuikar_migrations (
            name text primary key,
            checksum text not null,
            applied_at timestamptz not null default now()
        )`);
        const applied = await appliedMap(client);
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
                if (wrapped) await client.query('begin');
                try {
                    await client.query(file.sql);
                    if (wrapped) await client.query('commit');
                } catch (error) {
                    if (wrapped) await client.query('rollback').catch(() => {});
                    throw error;
                }
                await client.query(
                    'insert into public.kuikar_migrations (name, checksum) values ($1, $2) on conflict (name) do update set checksum = excluded.checksum, applied_at = now()',
                    [file.name, file.sha]
                );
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
        await client.end();
    }
} else if (command === 'exec') {
    const path = process.argv[3];
    if (!path) {
        console.error('Usage: node tools/db.mjs exec <file.sql>');
        process.exit(1);
    }
    const sql = await readFile(resolve(process.cwd(), path), 'utf8');
    const client = await connect();
    try {
        const result = await client.query(sql);
        const rows = Array.isArray(result) ? result.at(-1)?.rows : result.rows;
        console.log(JSON.stringify(rows ?? [], null, 2));
    } finally {
        await client.end();
    }
} else {
    console.error(`Unknown command "${command}". Use status, apply or exec.`);
    process.exit(1);
}
