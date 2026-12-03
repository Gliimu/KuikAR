/* Rasterises the Kuikar mark into the PNGs a browser tab still needs: an <svg> icon is
   ignored by Safari, and a home-screen tile cannot be an <svg> at all. Rather than trace
   the drawing by hand a second time, this renders the same geometry — the tile, its line,
   the two arrows — and writes the result as plain RGBA PNGs with no image library, since
   the deploy has no build step and nothing here should need one.

   Re-run after changing the geometry:  node tools/build-mark.mjs
   The hand-written vectors beside the output must be kept in step with the constants. */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(fileURLToPath(import.meta.url), '../../pos-system/frontend/market/img');

/* ---- The drawing, on the 64 grid the SVG files use ---- */

const GRID = 64;
const TILE = { x: 4, y: 4, w: 56, h: 56, r: 15, line: 3 };
const ARROWS = {
    line: 8,
    paths: [
        [[19, 21], [29, 32], [19, 43]],
        [[35, 21], [45, 32], [35, 43]]
    ]
};

/* By day a white tile with a black line; at night the same tile black with a white line. */
const VARIANTS = {
    light: { fill: [255, 255, 255], line: [0, 0, 0] },
    dark: { fill: [0, 0, 0], line: [255, 255, 255] }
};

/* Distance to the edge of the rounded square: negative inside, zero on the path. */
function sdTile(px, py) {
    const hx = TILE.w / 2 - TILE.r;
    const hy = TILE.h / 2 - TILE.r;
    const dx = Math.abs(px - (TILE.x + TILE.w / 2)) - hx;
    const dy = Math.abs(py - (TILE.y + TILE.h / 2)) - hy;
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - TILE.r;
}

function distToSegment(px, py, [ax, ay], [bx, by]) {
    const vx = bx - ax;
    const vy = by - ay;
    const len = vx * vx + vy * vy;
    const t = len ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len)) : 0;
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/* 0 = nothing, 1 = the tile, 2 = ink: the line of the tile or one of the arrows. */
function sample(px, py) {
    for (const path of ARROWS.paths) {
        for (let i = 0; i < path.length - 1; i += 1) {
            if (distToSegment(px, py, path[i], path[i + 1]) <= ARROWS.line / 2) return 2;
        }
    }
    const d = sdTile(px, py);
    if (Math.abs(d) <= TILE.line / 2) return 2;
    return d < 0 ? 1 : 0;
}

/* Four samples across and down, so an edge lands on a grey value instead of a staircase. */
const SUBSAMPLES = 4;

function render(size, variant) {
    const rgba = Buffer.alloc(size * size * 4);
    const total = SUBSAMPLES * SUBSAMPLES;
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            let r = 0;
            let g = 0;
            let b = 0;
            let hits = 0;
            for (let sy = 0; sy < SUBSAMPLES; sy += 1) {
                for (let sx = 0; sx < SUBSAMPLES; sx += 1) {
                    const px = ((x + (sx + 0.5) / SUBSAMPLES) / size) * GRID;
                    const py = ((y + (sy + 0.5) / SUBSAMPLES) / size) * GRID;
                    const kind = sample(px, py);
                    if (!kind) continue;
                    const rgb = kind === 1 ? variant.fill : variant.line;
                    r += rgb[0];
                    g += rgb[1];
                    b += rgb[2];
                    hits += 1;
                }
            }
            const i = (y * size + x) * 4;
            rgba[i] = hits ? Math.round(r / hits) : 0;
            rgba[i + 1] = hits ? Math.round(g / hits) : 0;
            rgba[i + 2] = hits ? Math.round(b / hits) : 0;
            rgba[i + 3] = Math.round((hits / total) * 255);
        }
    }
    return rgba;
}

/* ---- PNG, written by hand: signature, three chunks, no dependencies ---- */

const CRC_TABLE = (() => {
    const table = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let bit = 0; bit < 8; bit += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c;
    }
    return table;
})();

function crc32(buf) {
    let c = ~0;
    for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return ~c >>> 0;
}

function chunk(type, data) {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const name = Buffer.from(type, 'ascii');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(Buffer.concat([name, data])));
    return Buffer.concat([head, name, data, tail]);
}

function png(size, rgba) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0);
    header.writeUInt32BE(size, 4);
    header[8] = 8;   /* bit depth */
    header[9] = 6;   /* colour type: RGBA */
    const stride = size * 4;
    const raw = Buffer.alloc((stride + 1) * size);
    for (let y = 0; y < size; y += 1) {
        raw[y * (stride + 1)] = 0;   /* no filter: the rows are written as they are */
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0))
    ]);
}

mkdirSync(OUT, { recursive: true });

const FILES = [
    ['favicon-light.png', 64, 'light'],
    ['favicon-dark.png', 64, 'dark'],
    /* The tile a phone puts on its home screen: the day drawing, because the operating
       system asks the page for neither of the two themes. */
    ['apple-touch-icon.png', 180, 'light']
];

for (const [name, size, variant] of FILES) {
    writeFileSync(resolve(OUT, name), png(size, render(size, VARIANTS[variant])));
    console.log(`market/img/${name} ← ${size}×${size} ${variant}`);
}
