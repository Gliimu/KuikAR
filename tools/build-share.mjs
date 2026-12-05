/* Rasterises tools/share/kuikar-share.svg into the 1200x630 picture a link preview needs.
   The card has to be a flat image: the crawler that builds a WhatsApp or X preview reads
   og:image from its own server and never runs this page, so none of the clay CSS applies.
   The logo is inlined as a data URI so the svg stays a readable drawing rather than a file
   holding megabytes of base64. The PNG is committed — the deploy has no build step — so this
   script only needs to run when the drawing changes.

   sharp is not a dependency of this repo, so it is read from wherever it happens to be
   installed:

     SHARP_MODULE_DIR=/path/to/node_modules node tools/build-share.mjs

   Re-run after editing the svg.  */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
const SVG = resolve(HERE, '../share/kuikar-share.svg');
const LOGO = resolve(HERE, '../../pos-system/frontend/assets/logo.png');
const OUT = resolve(HERE, '../../pos-system/frontend/assets/share-kuikar.png');

/* Resolved as CommonJS because a bare directory is not a valid ESM specifier — this finds the
   package's own entry point wherever sharp happens to live. */
const resolver = createRequire(import.meta.url);

async function loadSharp() {
    const paths = process.env.SHARP_MODULE_DIR ? [process.env.SHARP_MODULE_DIR] : undefined;
    const entry = paths ? resolver.resolve('sharp', { paths }) : resolver.resolve('sharp');
    return (await import(pathToFileURL(entry).href)).default;
}

const sharp = await loadSharp();
const svg = readFileSync(SVG, 'utf8').replace(
    '{{LOGO}}',
    `data:image/png;base64,${readFileSync(LOGO).toString('base64')}`
);
if (!svg.includes('data:image/png;base64,')) throw new Error(`${SVG}: no {{LOGO}} placeholder`);

const png = await sharp(Buffer.from(svg), { density: 96 })
    .resize(1200, 630, { fit: 'cover' })
    .flatten({ background: '#fbf3ea' })
    .png({ compressionLevel: 9 })
    .toBuffer();

writeFileSync(OUT, png);
console.log(`${OUT} — ${png.length} bytes`);
