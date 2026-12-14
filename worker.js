// worker.js
// One Worker serves every KuikAR host from one set of static files: the business app at
// pos.kuikar.com (and admin.kuikar.com), the company site at kuikar.com — its landing page plus
// the terms, privacy and contact documents — the marketplace at shop.kuikar.com, the job board
// at jobs.kuikar.com, and the ads brochure, shortener and ad doors at ads.kuikar.com. Static files
// always win; a host's other paths fall back to that host's own entry page.

const LANDING_HOSTS = new Set(['kuikar.com', 'www.kuikar.com']);
const MARKET_HOSTS = new Set(['shop.kuikar.com']);
// The ads product owns four hostnames: the brochure and tools at ads.kuikar.com,
// and the three addresses short links are printed on. Any of the four serves any
// code — the hostname only decides how the link reads.
const ADS_HOSTS = new Set(['ads.kuikar.com', 's.kuikar.com', 'l.kuikar.com', 'sl.kuikar.com']);
// Reserved before the page exists and before the hostname is attached in Cloudflare:
// a job board is a fourth host on this same Worker, and the day it is attached this
// file should already know what to do with it.
const JOBS_HOSTS = new Set(['jobs.kuikar.com']);
// The console is a staff tool behind a login. Nothing here is secret — the sign-in
// page is the same shell as the app — but a search result that says "KuikAR Admin"
// is an invitation to try passwords on it.
const ADMIN_HOSTS = new Set(['admin.kuikar.com']);
const LANDING_PAGE = '/landing/home';
const MARKET_PAGE = '/market/home';
const JOBS_PAGE = '/jobs/home';
const ADS_PAGE = '/ads/home';
// s.kuikar.com/<word> (or l./sl.) is a short link's public address: one path
// segment of case-sensitive letters, digits and hyphens. /s/<word> is the same
// door from the first release and keeps opening it.
const ADS_LINK_PATH = /^\/[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]\/?$/;

/* The rules are written once, at the apex, so nine products can share one set instead of each
   carrying its own copy. Three paths mean documents rather than the brochure — without this map,
   kuikar.com/terms would answer with the landing page and a crawler would file it as a soft 404
   while a customer reads marketing where they came for terms. */
const LANDING_DOCS = {
    '/terms': '/legal/terms',
    '/privacy': '/legal/privacy',
    '/contact': '/legal/contact',
    // One sign-in for every tool, and the businesses the person owns. It is a
    // document rather than the brochure, like the three above, but its own
    // noindex page: a search result that says "Your KuikAR account" is a door
    // into a page that only ever shows one person their own list.
    '/account': '/account/home',
    // Where Paystack returns a payer. It is the apex's own card rather than a path
    // on the till so the address a payer keeps is kuikar.com's, and it carries the
    // look itself because the till's stylesheet is not served here.
    '/successful': '/success/home'
};

/* The terminal used to draw its own terms and privacy pages. A link still in somebody's notes, a
   bookmark, or an older build of another product is moved at the edge instead of waiting for
   script to notice: a legal URL that lands on a page the app no longer renders is a dead end. */
const MOVED_TO_APEX = { '/terms': 'https://kuikar.com/terms', '/privacy': 'https://kuikar.com/privacy' };

// Every marketplace route is extensionless (/search, /l/<id>, /shop/<slug>,
// /dashboard/enquiries), so a path ending in a file name is one of the market's
// own modules or a shared image and goes straight to the asset layer. Twelve
// characters so a longer suffix such as `.webmanifest` still counts as a file.
const FILE_PATH = /\.[a-z0-9]{1,12}$/i;

/* The two crawler files cannot come from the asset layer, because on every host an
   unmatched path deliberately returns a page: the landing page on kuikar.com, the
   market shell on shop.kuikar.com, the app shell elsewhere. So a request for
   /robots.txt would be answered with an HTML document and a 200 — a crawler reads
   that as a site with no rules, and Google calls it a soft 404. */
const text = (body, type = 'text/plain; charset=utf-8') =>
    new Response(body, { headers: { 'content-type': type } });

/* The API is an Express app on a Render service. Some networks — one was seen on
   2026-12-08 — refuse TLS to Render's edge outright: the connection is accepted and
   then closed with no certificate, so a browser reports ERR_CONNECTION_CLOSED while
   the service itself is healthy. Handing /api/* to the service from Cloudflare's side
   makes every product call https://kuikar.com/api/* and talk only to Cloudflare; the
   Render hostname then lives here alone and can change without touching a product. */
const API_ORIGIN = 'https://kuikar.onrender.com';

/* www and the apex are the same document, so only the canonical host is ever named
   back to a crawler. */
const originOf = (host) => (LANDING_HOSTS.has(host) ? 'https://kuikar.com' : `https://${host}`);

function robots(host) {
    if (ADMIN_HOSTS.has(host)) return text('User-agent: *\nDisallow: /\n');
    const board = MARKET_HOSTS.has(host) || JOBS_HOSTS.has(host);
    const lines = ['User-agent: *'];
    // A vendor's own dashboard is not a page worth indexing; the board above it is.
    // Neither is a buyer's account page, which only ever shows one person their own list.
    if (board) lines.push('Allow: /', 'Disallow: /dashboard', 'Disallow: /account');
    else if (LANDING_HOSTS.has(host)) lines.push('Allow: /', 'Disallow: /account', 'Disallow: /successful');
    else if (ADS_HOSTS.has(host)) lines.push('Allow: /$', 'Allow: /shorten', 'Disallow: /');
    else lines.push('Allow: /');
    lines.push('', `Sitemap: ${originOf(host)}/sitemap.xml`);
    return text(`${lines.join('\n')}\n`);
}

function sitemap(host) {
    const origin = originOf(host);
    // A buyer's account page belongs on the board's list and nowhere else: the job
    // board has its own sign-up, and the console is not in any index at all.
    const paths = LANDING_HOSTS.has(host)
        ? ['/', '/terms', '/privacy', '/contact']
        : MARKET_HOSTS.has(host)
            ? ['/', '/search', '/join']
            : JOBS_HOSTS.has(host)
                ? ['/', '/search']
                : ADS_HOSTS.has(host)
                    ? ['/', '/shorten']
                    : ['/', '/support'];
    const urls = paths.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join('\n');
    return text(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
        'application/xml; charset=utf-8'
    );
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname === '/robots.txt') return robots(url.hostname);
        if (url.pathname === '/sitemap.xml') return sitemap(url.hostname);

        if (url.pathname.startsWith('/api/')) {
            const target = new URL(url.pathname + url.search, API_ORIGIN);
            /* The API rates some doors per address (five sign-ups an hour), and a
               subrequest arrives at Render from Cloudflare, not from the visitor.
               Hand the visitor's own address over in the header the API already
               reads, or every visitor would share one budget. */
            const headers = new Headers(request.headers);
            const clientIp = headers.get('cf-connecting-ip');
            if (clientIp) headers.set('x-forwarded-for', clientIp);
            /* The shared-session cookie is scoped to .kuikar.com, and the API
               decides that scope from the host the browser used. Render sees
               its own onrender.com hostname, so the Worker names the real one. */
            headers.set('x-kuikar-host', url.hostname);
            try {
                return await fetch(target, {
                    method: request.method,
                    headers,
                    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body
                });
            } catch {
                return new Response(
                    JSON.stringify({ error: 'The API did not answer. Try again in a moment.' }),
                    { status: 502, headers: { 'content-type': 'application/json; charset=utf-8' } }
                );
            }
        }

        // The apex owns these two documents, so every other host that used to draw its own copy
        // hands the visitor there rather than serving a shell with no page in it.
        const moved = MOVED_TO_APEX[url.pathname];
        if (moved && !LANDING_HOSTS.has(url.hostname)) return Response.redirect(moved + url.search, 301);

        if (LANDING_HOSTS.has(url.hostname)) {
            const doc = LANDING_DOCS[url.pathname];
            if (doc) return env.ASSETS.fetch(new Request(new URL(doc, url), request));
            /* The landing page's own files keep their addresses; everything else on
               the apex shows the landing page. /js/config/backend.js is allowed through on
               its own — the contact form needs the backend hostname and must not repeat it,
               while opening the whole /js tree would hand the apex the app bundle and turn a
               mistyped path into a script instead of the page a visitor expected. The
               account page imports the market's shared formatter, which in turn imports the
               preferences module, so that one subtree is let through — a missing module
               there fails the whole page with a text/html MIME error. */
            const passthrough = url.pathname.startsWith('/assets/')
                || url.pathname.startsWith('/landing/')
                || url.pathname.startsWith('/legal/')
                || url.pathname.startsWith('/account/')
                || url.pathname.startsWith('/success/')
                || url.pathname.startsWith('/market/js/')
                || url.pathname.startsWith('/js/utils/')
                || url.pathname === '/js/config/backend.js'
                || url.pathname === '/js/config/supabaseClient.js';
            if (passthrough) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(LANDING_PAGE, url), request));
        }

        if (ADS_HOSTS.has(url.hostname)) {
            /* The ads host has four faces: the brochure, the shortener, the
               member's own links page, and the ad door every short link opens
               (/<word>, with /s/<word> kept for old links). Its own folder and
               the shared assets keep their addresses; anything else is the
               brochure, because a prospect who mistypes an address should not
               meet a 404. */
            if (url.pathname === '/shorten') {
                return env.ASSETS.fetch(new Request(new URL('/ads/shorten', url), request));
            }
            if (url.pathname === '/links') {
                return env.ASSETS.fetch(new Request(new URL('/ads/links', url), request));
            }
            if (url.pathname === '/s' || url.pathname.startsWith('/s/') || ADS_LINK_PATH.test(url.pathname)) {
                return env.ASSETS.fetch(new Request(new URL('/ads/s', url), request));
            }
            const passthrough = url.pathname.startsWith('/assets/')
                || url.pathname.startsWith('/ads/')
                || url.pathname.startsWith('/landing/');
            if (passthrough) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(ADS_PAGE, url), request));
        }

        if (MARKET_HOSTS.has(url.hostname) || JOBS_HOSTS.has(url.hostname)) {
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            const page = MARKET_HOSTS.has(url.hostname) ? MARKET_PAGE : JOBS_PAGE;
            return env.ASSETS.fetch(new Request(new URL(page, url), request));
        }

        // Assets are served as-is; any other path falls back to index.html, which
        // is what lets /terms and the other clean page paths load the app.
        const asset = await env.ASSETS.fetch(request);
        if (!ADMIN_HOSTS.has(url.hostname)) return asset;
        // Rebuilt rather than patched, because the response the asset layer hands back
        // has immutable headers. A meta tag cannot do this job: the console's pages are
        // drawn by script, and the header has to be on the file a crawler reads first.
        const hidden = new Response(asset.body, asset);
        hidden.headers.set('x-robots-tag', 'noindex');
        return hidden;
    }
};
