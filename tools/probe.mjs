#!/usr/bin/env node
/* node tools/probe.mjs [--shop|--jobs|--landing|--apex] [port]
   Asks the preview server for every asset the shells reference, so a wrong path
   or a missing file shows up as a line of text instead of a blank icon in the
   browser. Pairs with tools/check-links.mjs, which does the same job from the
   filesystem; this one checks what the server actually answers. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../system/frontend');
const args = process.argv.slice(2);
const SHELLS = {
    '--shop': '/market/home.html',
    '--jobs': '/jobs/home.html',
    '--landing': '/landing/home.html',
    '--apex': '/landing/home.html'
};
/* The extensionless routes each host is supposed to answer. worker.js owns the real mapping and
   serve.mjs copies it, so a route added to one belongs in the other two — a list left behind here
   is a route nobody checks. */
const ROUTES = {
    '--shop': ['/', '/search', '/c/provisions', '/dashboard', '/dashboard/enquiries', '/dashboard/shop',
        '/dashboard/new', '/start-selling', '/sign-in', '/sign-out', '/l/00000000-0000-4000-8000-000000000000',
        '/shop/baibatr'],
    '--jobs': ['/', '/search'],
    '--landing': ['/', '/terms', '/privacy', '/support', '/contact'],
    '--apex': ['/', '/terms', '/privacy', '/support', '/contact']
};
const MODE = args.find((a) => a in SHELLS) || '';
const shellPath = SHELLS[MODE] || '/index.html';
const port = Number(args.find((a) => !(a in SHELLS))) || 4173;
const base = `http://127.0.0.1:${port}`;

const shell = await readFile(resolve(ROOT, '.' + shellPath), 'utf8');
/* Only the links a browser fetches on its own; module imports inside js/ are
   covered by check-links, and the '#' routes are all supposed to answer 200. */
const refs = [...shell.matchAll(/(?:href|src)="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => u.startsWith('/') && !u.includes('${'));

const routes = ROUTES[MODE] || ['/'];

let bad = 0;
const seen = new Set();
for (const url of [...refs, ...routes]) {
    if (seen.has(url)) continue;
    seen.add(url);
    const wantsFile = /\.[a-z0-9]+$/.test(url.split('?')[0]);
    try {
        const res = await fetch(base + url);
        const type = res.headers.get('content-type') || '';
        const ok = res.status === 200 && (wantsFile ? !type.includes('text/html') : type.includes('text/html'));
        if (!ok) bad++;
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${String(res.status).padEnd(4)} ${url} → ${type}`);
    } catch (error) {
        bad++;
        console.log(`FAIL ---- ${url} → ${error.message}`);
    }
}
console.log(bad ? `\n${bad} of ${seen.size} requests wrong.` : `\nAll ${seen.size} requests answered correctly.`);
process.exit(bad ? 1 : 0);
