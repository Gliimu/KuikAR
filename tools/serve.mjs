#!/usr/bin/env node
/* Local preview: node tools/serve.mjs [--shop|--jobs|--landing|--apex|--ads|--shorten|--short|--earn|--pay|--account|--blog|--record|--team|--nav|--ship] [port]  →  http://127.0.0.1:4173
   Dev only. Mirrors worker.js closely enough to catch the two things that are
   invisible when opening files in a browser: a wrong Content-Type on a module,
   and a path that the Worker would have sent to a shell instead of a file. */
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../system/frontend');
const args = process.argv.slice(2);
const SHELLS = {
    '--shop': '/market/home.html',
    '--jobs': '/jobs/home.html',
    '--landing': '/landing/home.html',
    '--apex': '/landing/home.html',
    '--ads': '/ads/home.html',
    '--shorten': '/ads/shorten.html',
    '--short': '/ads/s.html',
    '--earn': '/earn/home.html',
    '--pay': '/pay/home.html',
    '--account': '/account/home.html',
    '--blog': '/blog/home.html',
    '--record': '/record/home.html',
    '--team': '/team/home.html',
    '--nav': '/nav/home.html',
    '--ship': '/ship/home.html'
};
/* kuikar.com owns three extensionless documents of its own.
   preview answers the landing page for /terms, so a link check passes for the
   wrong reason. The account hub is not in it: the apex only forwards that path
   to account.kuikar.com now, and the preview mirrors the forward below. Neither
   are the built products: their brochure is deleted, and the apex forwards
   each path to the host that answers it, as BUILT_PRODUCTS says. So does the blog, which
   is a document but lives on its own host. */
const APEX_DOCS = {
    '/terms': '/legal/terms.html',
    '/privacy': '/legal/privacy.html',
    '/contact': '/legal/contact.html',
    '/support': '/legal/support.html',
};
// Copied from worker.js — the preview that disagrees with the Worker is worse than no preview.
const BUILT_PRODUCTS = {
    '/market': 'https://shop.kuikar.com/',
    '/pos': 'https://pos.kuikar.com/',
    '/shorten': 'https://shorten.kuikar.com/',
    '/jobs': 'https://jobs.kuikar.com/',
    '/ads': 'https://ads.kuikar.com/',
    '/earn': 'https://earn.kuikar.com/',
    '/payments': 'https://pay.kuikar.com/',
    '/record': 'https://record.kuikar.com/',
    '/team': 'https://team.kuikar.com/',
    '/nav': 'https://nav.kuikar.com/',
    '/delivery': 'https://ship.kuikar.com/',
    '/blog': 'https://blog.kuikar.com/'
};
/* A deleted brochure's own file name moves with it: here a missing file is a 404, but the
   Worker's asset layer answers a miss with index.html, and the preview has to model the
   redirect the Worker makes rather than the 404 this server can afford to give. */
const brochureMoved = (pathname) => {
    const name = /^\/products\/([a-z]+)(?:\.html?)?$/.exec(pathname)?.[1];
    return name ? BUILT_PRODUCTS['/' + name] : '';
};
/* The ads product mirrors worker.js: --ads is the ad seller (its old /shorten and
   /links move to shorten.kuikar.com, and /c/<word> is a campaign's own ad page),
   --shorten is the one shortener page plus /links, --short is a door host (every non-file
   path shows the ad door), --earn is the earnings page and --pay the money page. */
// Copied from worker.js: on blog.kuikar.com a bare word is one blog entry.
const BLOG_ENTRY = /^\/[a-z0-9][a-z0-9-]{1,58}[a-z0-9]\/?$/i;
const MODE = args.find((arg) => arg in SHELLS) || '';
const shell = SHELLS[MODE] || '/index.html';
const PORT = Number(args.find((arg) => !(arg in SHELLS))) || 4173;

const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
    '.ico': 'image/x-icon'
};

/* A path ending in a file name is a file; anything else is a route. The width
   matches worker.js, so a `.webmanifest` is not mistaken for a route here. */
const FILE_PATH = /\.[a-z0-9]{1,12}$/i;

// Same shape as PROOF_PATH in worker.js: a reference is the public door, not a file.
const PROOF_PATH = /^\/RP-[0-9A-Fa-f]{8}\/?$/;
// Same shape as NAV_SHEET in worker.js: a shop's directions sheet is one word, not a file.
const NAV_SHEET = /^\/go\/[a-z0-9][a-z0-9-]{1,79}\/?$/;
// Same shape as SHIP_WAYBILL in worker.js: a delivery code is the public tracking door, not a file, and
// a phone types it lowercase, so the shape is read without regard to case.
const WAYBILL_PATH = /^\/sd-[0-9a-f]{8}\/?$/i;
// Same shape as worker.js: the hub's old apex page path forwards to its own host.
const HUB_PAGE = /^\/account(\/home(\.html)?)?\/?$/;

createServer((req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    let doc = MODE === '--apex' ? APEX_DOCS[path.replace(/\/+$/, '') || '/'] : undefined;
    if (MODE === '--apex' && HUB_PAGE.test(path)) {
        res.writeHead(301, { Location: `https://account.kuikar.com/${query}` });
        res.end();
        return;
    }
    if (MODE === '--ads' && (path === '/shorten' || path === '/links')) {
        res.writeHead(301, { Location: `https://shorten.kuikar.com${path}${query}` });
        res.end();
        return;
    }
    const built = MODE === '--apex' ? (BUILT_PRODUCTS[path.replace(/\/+$/, '')] || brochureMoved(path)) : '';
    if (built) {
        res.writeHead(301, { Location: built + query });
        res.end();
        return;
    }
    // Same rule as CAMPAIGN_PATH in worker.js: the campaign page is one route, not a file.
    if (MODE === '--ads' && /^\/c\/[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]\/?$/.test(path)) doc = '/ads/c.html';
    if (MODE === '--shorten' && path === '/links') doc = '/ads/links.html';
    // KuikAR's own news page: blog.kuikar.com is the list, one word below it is one entry. The list is the
    // shell above, so only the entry needs naming here. Only --blog wears that host; on the apex a word is
    // not an entry, it is a path that moves to the host below.
    if (MODE === '--blog' && BLOG_ENTRY.test(path)) doc = '/blog/post.html';
    if (MODE === '--apex' && path.startsWith('/blog/')) {
        res.writeHead(301, { Location: 'https://blog.kuikar.com/' + path.slice(6) + query });
        res.end();
        return;
    }
    if (MODE === '--record' && PROOF_PATH.test(path)) doc = '/record/proof.html';
    if (MODE === '--nav' && NAV_SHEET.test(path)) doc = '/nav/place.html';
    if (MODE === '--ship' && WAYBILL_PATH.test(path)) doc = '/ship/track.html';
    const target = resolve(ROOT, '.' + (doc || path));
    // Anything outside the frontend folder is a miss, never a read.
    const inside = target === ROOT || target.startsWith(ROOT + sep);
    const wantsFile = FILE_PATH.test(path) || !!doc;
    if (inside && wantsFile && existsSync(target) && statSync(target).isFile()) {
        res.writeHead(200, {
            'Content-Type': TYPES[extname(target)] || 'application/octet-stream',
            'Cache-Control': 'no-store'
        });
        createReadStream(target).pipe(res);
        return;
    }
    if (wantsFile) {
        /* A missing asset answers 404 rather than with the shell. Cloudflare would
           fall back to HTML here, which is exactly the silent failure that makes a
           module import look like working code. */
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(`404 ${path}`);
        console.log(`MISS ${path}`);
        return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    createReadStream(resolve(ROOT, '.' + shell)).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
    console.log(`serving ${ROOT} as ${shell} → http://127.0.0.1:${PORT}`);
});
