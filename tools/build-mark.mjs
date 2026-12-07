// SHARP_MODULE_DIR=/path/to/node_modules node tools/build-mark.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FRONTEND = resolve(fileURLToPath(import.meta.url), '../../pos-system/frontend');
const landing = readFileSync(resolve(FRONTEND, 'landing/home.html'), 'utf8');
const styles = readFileSync(resolve(FRONTEND, 'landing/landing.css'), 'utf8');
const resolver = createRequire(import.meta.url);
const paths = process.env.SHARP_MODULE_DIR ? [process.env.SHARP_MODULE_DIR] : undefined;
const entry = paths ? resolver.resolve('sharp', { paths }) : resolver.resolve('sharp');
const sharp = (await import(pathToFileURL(entry).href)).default;

const angle = 145 * Math.PI / 180;
const dx = Math.sin(angle);
const dy = -Math.cos(angle);
const length = 64 * (Math.abs(dx) + Math.abs(dy));
const gradient = `x1="${32 - dx * length / 2}" y1="${32 - dy * length / 2}" x2="${32 + dx * length / 2}" y2="${32 + dy * length / 2}" gradientUnits="userSpaceOnUse"`;

// The bare glyph, worn by a product's own header and sign-in card in place of the tile. One ink per
// platform, picked so the drawing clears 3:1 against both a white board and the near-black one, since
// the bar flips with the theme and an image cannot follow a CSS colour.
const GLYPH_INK = { market: '#c9760a', pos: '#1c7f6f', jobs: '#e2735a' };

// pos and jobs wear an app badge on the landing — a white tile with the mark above and the word set
// in a band at the foot — so their tile is that whole drawing, not a gradient wrapper, and their bar
// glyph falls back to the bare brand arrows (a 30px badge would only smear its word).
const BADGE_INK = { pos: '#1c7f6f', jobs: '#e2735a' };
const BRAND_MARK = '<path d="M4.5 5.5L11 12l-6.5 6.5"></path><path d="M12.5 5.5L19 12l-6.5 6.5"></path>';

for (const product of ['market', 'pos', 'jobs']) {
    const card = landing.match(new RegExp(`<div class="card-icon icon-${product}"[^>]*>\\s*(<svg[\\s\\S]*?<\\/svg>)`))?.[1];
    assert.ok(card, `Missing landing logo for ${product}`);
    const stem = resolve(FRONTEND, 'assets', `platform-${product}`);
    let svg, glyph;
    if (BADGE_INK[product]) {
        svg = card.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" ');
        glyph = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="${BADGE_INK[product]}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">${BRAND_MARK}</svg>\n`;
    } else {
        const colours = styles.match(new RegExp(`\\.icon-${product}\\s*\\{[^}]*linear-gradient\\((?:145deg,\\s*)?(#[a-f0-9]{6}),\\s*(#[a-f0-9]{6})\\)`, 'i'));
        assert.ok(colours, `Missing landing gradient for ${product}`);
        svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" color="#ffffff">
  <defs><linearGradient id="tile" ${gradient}><stop stop-color="${colours[1]}"/><stop offset="1" stop-color="${colours[2]}"/></linearGradient></defs>
  <rect width="64" height="64" rx="16" fill="url(#tile)"/>
  ${card.replace('<svg ', '<svg x="10" y="10" width="44" height="44" ')}
</svg>
`;
        glyph = card
            .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" ')
            .replace('stroke="currentColor"', `stroke="${GLYPH_INK[product]}"`) + '\n';
    }
    writeFileSync(`${stem}.svg`, svg);
    writeFileSync(`${stem}-glyph.svg`, glyph);
    const outputs = [['favicon', 64, false], ['touch', 180, true]];
    if (product === 'pos') outputs.push(['192', 192, false], ['512', 512, false], ['maskable', 512, true]);
    for (const [name, size, fullBleed] of outputs) {
        const drawing = fullBleed ? svg.split('rx="5.6"').join('rx="0"').replace('rx="16"', 'rx="0"') : svg;
        await sharp(Buffer.from(drawing), { density: Math.max(288, size * 72 / 64) })
            .resize(size, size).png({ compressionLevel: 9 }).toFile(`${stem}-${name}.png`);
    }
    console.log(`platform-${product}: landing SVG + ${outputs.length} PNG sizes`);
}
