#!/usr/bin/env node
/* node tools/bump.mjs [new-token]
   One number has to match across every shell, stylesheet and import, or a browser
   keeps half of an update on the old cached copy. Rewrites `?v=NN` in place.
   latin1, because a utf8 pass re-encodes the binary blobs under assets/ and a
   regex replace would drop the CRLF the css files are stored with. */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const next = process.argv[2];
if (!/^\d{1,4}$/.test(next || '')) {
    console.log('usage: node tools/bump.mjs <number>');
    process.exit(1);
}

const files = [];
const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else files.push(path);
    }
};
walk(join(ROOT, 'system', 'frontend'));

const seen = new Set();
let touched = 0;
for (const file of files) {
    const text = readFileSync(file, 'latin1');
    for (const match of text.matchAll(/\?v=(\d+)/g)) seen.add(match[1]);
    const rewritten = text.replace(/\?v=\d+/g, `?v=${next}`);
    if (rewritten !== text) {
        writeFileSync(file, rewritten, 'latin1');
        touched++;
    }
}
console.log(`token ${[...seen].join(', ')} -> ${next} across ${touched} files`);
