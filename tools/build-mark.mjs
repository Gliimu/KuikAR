// SHARP_MODULE_DIR=/path/to/node_modules node tools/build-mark.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FRONTEND = resolve(fileURLToPath(import.meta.url), '../../system/frontend');
const styles = readFileSync(resolve(FRONTEND, 'landing/landing.css'), 'utf8');
/* The drawings come from the product catalogue itself rather than from a scrape of the landing page:
   the hero grid, the Products menu on every clay page and these tiles are meant to be the same picture,
   and reading the module is the only way that stays true when the landing markup moves. */
const { PRODUCTS } = await import(pathToFileURL(resolve(FRONTEND, 'landing/product-list.js')).href);
const resolver = createRequire(import.meta.url);
const paths = process.env.SHARP_MODULE_DIR ? [process.env.SHARP_MODULE_DIR] : undefined;
/* Only the raster sizes need sharp — the tile and the bar glyph are plain string composition. A machine
   that has lost the image library is not a machine that has to edit logos by hand, so the drawings still
   build here and the script says which PNG sizes it could not render. */
let sharp = null;
try {
    const entry = paths ? resolver.resolve('sharp', { paths }) : resolver.resolve('sharp');
    sharp = (await import(pathToFileURL(entry).href)).default;
} catch {
    console.log('sharp is unavailable — writing the SVG files only');
}

// The tile every product wears is composed here: a 64px squircle in the product's own vertical
// gradient with a white sheen across the crown and a shade along the foot, and the landing card's
// white drawing inset at 48/64 with a soft shadow under it. The bar glyph is that same drawing in a
// single ink, lifted by the same shadow. The inks clear 3:1 against both a white board and the
// near-black one, since the bar flips with the theme and an image cannot follow a CSS colour.
const GLYPH_INK = { market: '#c9760a', pos: '#1c7f6f', jobs: '#e2735a', ads: '#8f5be0', pay: '#3f78e8', nav: '#37894a', record: '#6b74d6', team: '#5f8f1e', account: '#454d59',
    // Not the tile's deep stop (#40607a): that measures 2.2:1 on the night board, and a glyph that disappears when
    // the bar flips is not a glyph. This is the same family one step lighter, 4.3:1 by day and 3.4:1 at night.
    ship: '#5b7d99' };
const RIM = '<rect x="1" y="1" width="62" height="62" rx="15" fill="none" stroke="#ffffff" stroke-opacity=".35" stroke-width="1.2"/>';

for (const product of ['market', 'pos', 'jobs', 'ads', 'pay', 'nav', 'record', 'team', 'account', 'ship']) {
    const card = PRODUCTS.find(item => item.icon === `icon-${product}`)?.svg;
    assert.ok(card, `Missing catalogue logo for ${product}`);
    const colours = styles.match(new RegExp(`\\.icon-${product}\\s*\\{[^}]*linear-gradient\\((#[a-f0-9]{6}),\\s*(#[a-f0-9]{6})\\)`, 'i'));
    assert.ok(colours, `Missing landing gradient for ${product}`);
    const stem = resolve(FRONTEND, 'assets', `platform-${product}`);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" color="#ffffff">
  <defs>
    <linearGradient id="tile" x1="32" y1="0" x2="32" y2="64" gradientUnits="userSpaceOnUse"><stop stop-color="${colours[1]}"/><stop offset="1" stop-color="${colours[2]}"/></linearGradient>
    <linearGradient id="light" x1="32" y1="0" x2="32" y2="64" gradientUnits="userSpaceOnUse"><stop stop-color="#ffffff" stop-opacity=".22"/><stop offset=".34" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#000000" stop-opacity=".1"/></linearGradient>
    <filter id="lift" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="1.4" stdDeviation="1.2" flood-color="#000000" flood-opacity=".35"/></filter>
  </defs>
  <rect width="64" height="64" rx="16" fill="url(#tile)"/>
  <rect width="64" height="64" rx="16" fill="url(#light)"/>
  ${RIM}
  <g filter="url(#lift)">${card.replace('<svg ', '<svg x="8" y="8" width="48" height="48" ')}</g>
</svg>
`;
    const bare = card.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" ').replace('stroke="currentColor"', `stroke="${GLYPH_INK[product]}"`);
    const open = bare.indexOf('>') + 1;
    const glyph = `${bare.slice(0, open)}<defs><filter id="lift" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy=".8" stdDeviation=".8" flood-color="#000000" flood-opacity=".3"/></filter></defs><g filter="url(#lift)">${bare.slice(open, bare.lastIndexOf('</svg>'))}</g></svg>\n`;
    writeFileSync(`${stem}.svg`, svg);
    writeFileSync(`${stem}-glyph.svg`, glyph);
    const outputs = [['favicon', 64, false], ['touch', 180, true]];
    // The three sizes a manifest asks for. The point of sale has always needed them, and the market
    // needs them now that shop.kuikar.com can be installed: a launcher wants 192 and 512, and
    // `maskable` is the version that survives being cropped to a circle with nothing cut off.
    if (['pos', 'market'].includes(product)) outputs.push(['192', 192, false], ['512', 512, false], ['maskable', 512, true]);
    for (const [name, size, fullBleed] of outputs) {
        if (!sharp) {
            console.log(`platform-${product}-${name}.png skipped (${size}px, needs sharp)`);
            continue;
        }
        const drawing = fullBleed ? svg.replaceAll('rx="16"', 'rx="0"').replace(RIM, '') : svg;
        await sharp(Buffer.from(drawing), { density: Math.max(288, size * 72 / 64) })
            .resize(size, size).png({ compressionLevel: 9 }).toFile(`${stem}-${name}.png`);
    }
    console.log(`platform-${product}: landing SVG + glyph${sharp ? ` + ${outputs.length} PNG sizes` : ''}`);
}
