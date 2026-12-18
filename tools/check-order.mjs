#!/usr/bin/env node
/* CSS order audit: node tools/check-order.mjs
   A media query adds no specificity, so the same property written later at the
   base level silently overrides the value the query was there to change. That is
   how the old patch layers broke the app's mobile layout. Walks each stylesheet
   group in the order the browser loads it and reports every such collision. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const GROUPS = {
    'system/frontend/css': ['global.css', 'layout.css', 'components.css', 'print.css'],
    'system/frontend/landing': ['landing.css'],
    'system/frontend/market': ['fonts.css', 'market.css'],
    /* The job board loads the marketplace's sheet first, so a collision between the two is a real
       override rather than a typo — which is exactly what this tool exists to catch. */
    'system/frontend/jobs': ['../market/fonts.css', '../market/market.css', 'jobs.css'],
    /* A tool page is the marketplace's sheet plus the few rules that pull the board's mobile bar back to
       the top, so the same collision rule applies: whatever tool.css repeats must be the thing that wins. */
    'system/frontend/tool': ['../market/fonts.css', '../market/market.css', 'tool.css']
};

const QUERY = /^@(media|supports)/;

function declarations(src) {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const out = [];
    const stack = [];
    let buf = '';
    let line = 1;
    for (const ch of code) {
        if (ch === '\n') line++;
        if (ch === '{') {
            stack.push({ head: buf.trim(), line });
            buf = '';
        } else if (ch === '}') {
            const done = stack.pop();
            const body = buf.trim();
            buf = '';
            if (!done || (done.head.startsWith('@') && !QUERY.test(done.head))) continue;
            const media = stack.find((open) => QUERY.test(open.head));
            const selector = done.head.split(',').map((part) => part.trim()).filter(Boolean).join(', ');
            for (const match of body.matchAll(/([a-z-]+)\s*:/gi)) {
                out.push({ line: done.line, file: null, selector, prop: match[1].toLowerCase(), media: media ? media.head : null });
            }
        } else {
            buf += ch;
        }
    }
    return out;
}

let hits = 0;
let total = 0;
for (const [dir, files] of Object.entries(GROUPS)) {
    const seen = new Map();
    for (const name of files) {
        const file = `system/frontend/${dir.split('/').pop()}/${name}`;
        const src = readFileSync(resolve(ROOT, dir, name), 'utf8');
        for (const entry of declarations(src)) {
            entry.file = file;
            total++;
            const key = `${entry.selector}|${entry.prop}`;
            const history = seen.get(key) || [];
            if (!entry.media) {
                const shadowed = history.filter((past) => past.media).pop();
                if (shadowed) {
                    hits++;
                    console.log(`CHECK ${file}:${entry.line}  ${entry.selector} { ${entry.prop} }`);
                    console.log(`      written after ${shadowed.file}:${shadowed.line} inside ${shadowed.media}`);
                }
            }
            history.push(entry);
            seen.set(key, history);
        }
    }
}

console.log(hits ? `\n${hits} order collision(s) across ${total} declarations.` : `\nNo order collisions across ${total} declarations.`);
process.exit(hits ? 1 : 0);
