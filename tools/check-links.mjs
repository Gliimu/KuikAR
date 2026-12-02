#!/usr/bin/env node
/* Link audit: every relative href/src in the frontend must exist on disk.
   node tools/check-links.mjs
   Paths without a file extension are routes, not files — the Worker sends those
   to the app shell, so they are skipped rather than reported as missing. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../pos-system/frontend');
const EXTERNAL = /^(https?:|mailto:|tel:|data:|blob:|#|\/\/)/i;

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === '.git') continue;
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full, out);
        else if (/\.(html|js)$/.test(name)) out.push(full);
    }
    return out;
}

let broken = 0;
for (const file of walk(ROOT)) {
    for (const match of readFileSync(file, 'utf8').matchAll(/(?:href|src)="([^"${]+)"/g)) {
        const url = match[1];
        if (EXTERNAL.test(url)) continue;
        const path = url.split('#')[0].split('?')[0];
        if (!/\.[a-z0-9]{1,8}$/i.test(path)) continue;
        const target = path.startsWith('/') ? resolve(ROOT, '.' + path) : resolve(dirname(file), path);
        if (!existsSync(target)) {
            console.log(`BROKEN  ${file.replace(ROOT, '.')}  ->  ${url}`);
            broken++;
        }
    }
}

console.log(broken ? `\n${broken} broken link(s)` : '\nAll file links resolve.');
process.exit(broken ? 1 : 0);
