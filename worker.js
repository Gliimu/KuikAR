// worker.js
// One Worker serves three sites from one set of static files: the business app
// at pos.kuikar.com (and admin.kuikar.com), the company landing page at
// kuikar.com and the marketplace at shop.kuikar.com. Static files always win;
// a host's other paths fall back to that host's own entry page.

const LANDING_HOSTS = new Set(['kuikar.com', 'www.kuikar.com']);
const MARKET_HOSTS = new Set(['shop.kuikar.com']);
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

/* www and the apex are the same document, so only the canonical host is ever named
   back to a crawler. */
const originOf = (host) => (LANDING_HOSTS.has(host) ? 'https://kuikar.com' : `https://${host}`);

function robots(host) {
    if (ADMIN_HOSTS.has(host)) return text('User-agent: *\nDisallow: /\n');
    const board = MARKET_HOSTS.has(host) || JOBS_HOSTS.has(host);
    const lines = ['User-agent: *'];
    // A vendor's own dashboard is not a page worth indexing; the board above it is.
    if (board) lines.push('Allow: /', 'Disallow: /dashboard/');
    else lines.push('Allow: /');
    lines.push('', `Sitemap: ${originOf(host)}/sitemap.xml`);
    return text(`${lines.join('\n')}\n`);
}

function sitemap(host) {
    const origin = originOf(host);
    const paths = LANDING_HOSTS.has(host)
        ? ['/']
        : MARKET_HOSTS.has(host) || JOBS_HOSTS.has(host)
            ? ['/', '/search']
            : ['/', '/terms', '/privacy', '/support'];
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

        if (LANDING_HOSTS.has(url.hostname)) {
            // The landing page's own files keep their addresses; everything else on
            // the apex shows the landing page.
            const passthrough = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/landing/');
            if (passthrough) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(LANDING_PAGE, url), request));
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
