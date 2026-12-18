/* Fails if the marketplace styles ask for a custom property that nothing defines.
   `font-size: var(--fs-18)` with no such token is not a warning — an invalid var() makes the whole
   declaration fail, so the property silently inherits and the type comes out the wrong size with no
   error anywhere. A fallback (`var(--x, 14px)`) is the author saying "I know", so it is allowed.
   Re-run after editing the styles:  node tools/check-tokens.mjs  */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = resolve(fileURLToPath(import.meta.url), '../../system/frontend');
/* The job board loads the marketplace's stylesheet, so its tokens are one system: audit both trees
   together, or a `var(--head-ink)` written in jobs/js is mistaken for a typo. */
const ROOTS = [join(FRONTEND, 'market'), join(FRONTEND, 'jobs'), join(FRONTEND, 'tool')];

const files = [];
const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(css|js)$/.test(entry)) files.push(path);
    }
};
ROOTS.forEach(walk);

const defined = new Set();
const used = [];
for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(--[a-z0-9-]+)\s*:/gi)) defined.add(match[1]);
    for (const match of text.matchAll(/var\((--[a-z0-9-]+)\s*\)/gi)) {
        used.push({ file, token: match[1], line: text.slice(0, match.index).split('\n').length });
    }
}

const missing = used.filter((u) => !defined.has(u.token));
for (const m of missing) {
    console.log(`${m.file.slice(FRONTEND.length + 1)}:${m.line}  var(${m.token}) is never defined`);
}
console.log(missing.length
    ? `${missing.length} undefined token${missing.length > 1 ? 's' : ''} used`
    : `ok — ${used.length} var() uses, ${defined.size} tokens defined`);
process.exit(missing.length ? 1 : 0);
