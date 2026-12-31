// worker.js
// One Worker serves every KuikAR host from one set of static files: the business app at
// pos.kuikar.com (and admin.kuikar.com), the company site at kuikar.com — its landing page plus
// the terms, privacy and contact documents — the marketplace at shop.kuikar.com, the job board
// at jobs.kuikar.com, the ad seller at ads.kuikar.com, the one shortener page
// at shorten.kuikar.com, earnings at earn.kuikar.com, the money page at pay.kuikar.com,
// the account hub at account.kuikar.com, the roster at team.kuikar.com, the map at
// nav.kuikar.com, and the short-link doors on s./l./sl.kuikar.com.
// Static files always win; a host's other paths fall back to that host's own entry page.

const LANDING_HOSTS = new Set(['kuikar.com', 'www.kuikar.com']);
const MARKET_HOSTS = new Set(['shop.kuikar.com']);
// The one page holding everything a person sets about themselves and their
// businesses, so no product needs a settings page of its own. It is a sign-in,
// so nothing on it is worth indexing; the apex keeps answering its old path only
// to move readers here.
const ACCOUNT_HOSTS = new Set(['account.kuikar.com']);
const ACCOUNT_ORIGIN = 'https://account.kuikar.com';
// What every business on an account owes, when it is due and what has been paid:
// one page, one door to Paystack. Like the hub, it only ever speaks about the
// reader's own money, so there is nothing here for an index to hold.
const PAY_HOSTS = new Set(['pay.kuikar.com']);
// The ads product's hosts, each with one job:
//   ads.kuikar.com      the ad seller: the campaign form, the member's ads, and /c/<word> ad pages
//   shorten.kuikar.com  the ONE page where short links are made, plus My links
//   earn.kuikar.com     earnings tracking and the modes people sell under
//   s./l./sl.kuikar.com the short-link doors; each is its own namespace (045)
const ADS_HOSTS = new Set(['ads.kuikar.com']);
const SHORT_HOSTS = new Set(['s.kuikar.com', 'l.kuikar.com', 'sl.kuikar.com']);
const SHORTEN_HOSTS = new Set(['shorten.kuikar.com']);
const EARN_HOSTS = new Set(['earn.kuikar.com']);
const SHORTEN_ORIGIN = 'https://shorten.kuikar.com';
/* blog.kuikar.com is KuikAR's own news page: what the platform shipped, what changed, what is coming,
   written by a platform admin in the console. It stays on this host because the name already says what the
   page is, and because a per-business address was printed on cards and in notes — the word keeps its meaning,
   only the author changed. It answers two documents from one address shape:
     /          the list, newest first
     /<word>    one entry, addressed by a word that never changes when its headline does
   Everything else on the host is its own stylesheet, module or mark, served at the path the page asked for. */
const BLOG_HOSTS = new Set(['blog.kuikar.com']);
/* record.kuikar.com is Records without the till, and it answers two different documents from one address shape:
   /                   the ledger — sign in as a business, prove a document, read what was proved
   /RP-XXXXXXXX       one proof, opened by whoever the business handed the reference to
   The second is why the host exists in public at all: a customer, a clinic or a bank holds a line of capitals on
   a slip and has to read the answer without creating an account first. */
const RECORD_HOSTS = new Set(['record.kuikar.com']);
const PROOF_PATH = /^\/RP-[0-9A-Fa-f]{8}\/?$/;
/* team.kuikar.com is the roster: one page listing who works at a till, a shop or a company, and what role
   they hold there. It has no reader-facing address of its own — a person signed in as a business sees their
   own list, and nobody else can reach it — so the host answers one document at every path, like the hub. */
const TEAM_HOSTS = new Set(['team.kuikar.com']);
const TEAM_PAGE = '/team/home';
/* nav.kuikar.com is the map, and like Records it answers two documents from one address shape:
     /                the board — search a place, see the KuikAR pins, ask for the road between two points
     /go/<slug>       one shop's or company's directions sheet, which is the address its card links to
   The sheet is why the host needs a path rule at all: a shop prints nav.kuikar.com/go/its-name on a receipt,
   and the edge must hand that address to the sheet without running script to learn which page it wants. */
const NAV_HOSTS = new Set(['nav.kuikar.com']);
const NAV_SHEET = /^\/go\/[a-z0-9][a-z0-9-]{1,79}\/?$/;
// Reserved before the page exists and before the hostname is attached in Cloudflare:
// a job board is a fourth host on this same Worker, and the day it is attached this
// file should already know what to do with it.
const JOBS_HOSTS = new Set(['jobs.kuikar.com']);
// Reserved before each hostname is attached in Cloudflare, like jobs above: a
// product that is not open yet still answers on its future host with the same
// explaining landing page the Products menu links to. Payments is not in it: it
// opened on its own host, so its brochure moved with the rest (BUILT_PRODUCTS).
// Records left it too — its own host is built, and the day Cloudflare attaches the
// address below is the day that page becomes the product. Team left the same way:
// team.kuikar.com was already in this map as a brochure, so nothing about that address
// changes when it starts answering with the roster instead. Nav left the same way again, and Delivery left
// the same way after it: nothing is queued here any more, because every product KuikAR has built now starts
// on an address of its own rather than on a card describing it.
const PRODUCT_PAGE_HOSTS = new Map([]);
// The console is a staff tool behind a login. Nothing here is secret — the sign-in
// page is the same shell as the app — but a search result that says "KuikAR Admin"
// is an invitation to try passwords on it.
const ADMIN_HOSTS = new Set(['admin.kuikar.com']);
const LANDING_PAGE = '/landing/home';
const ACCOUNT_PAGE = '/account/home';
const MARKET_PAGE = '/market/home';
const JOBS_PAGE = '/jobs/home';
const ADS_PAGE = '/ads/home';
const PAY_PAGE = '/pay/home';
const EARN_PAGE = '/earn/home';
const BLOG_LIST = '/blog/home';
const BLOG_POST = '/blog/post';
// One path segment of lowercase letters, digits and hyphens is an entry's own word. A name with a dot in it
// is never one, which is why a file at the root of the host still reaches the asset layer.
const BLOG_ENTRY = /^\/[a-z0-9][a-z0-9-]{1,58}[a-z0-9]\/?$/i;
const RECORD_PAGE = '/record/home';
const RECORD_PROOF = '/record/proof';
const NAV_PAGE = '/nav/home';
const NAV_PLACE = '/nav/place';
/* ship.kuikar.com is a shop's own desk: the waybills it sent out, at the root, and one parcel at the code
   its message carries. KuikAR carries nothing here — no fleet, no fee, no promise of an hour — so the host
   is paper and a trail, which is what the shop was already keeping in its head. */
const SHIP_HOSTS = new Set(['ship.kuikar.com']);
const SHIP_PAGE = '/ship/home';
const SHIP_TRACK = '/ship/track';
// The same shape as SHIP_CODE in server.js: SD- and eight hex digits, made by the door that sends the
// parcel out. A code reaches a reader from a chat message, and a phone types lowercase, so both cases open.
const SHIP_WAYBILL = /^\/sd-[0-9a-f]{8}\/?$/i;
// s.kuikar.com/<word> (or l./sl.) is a short link's public address: one path
// segment of case-sensitive letters, digits and hyphens. /s/<word> is the same
// door from the first release and keeps opening it on the short hosts.
const ADS_LINK_PATH = /^\/[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]\/?$/;
// ads.kuikar.com/c/<word> is the same shape one route deeper: a campaign's own ad page, which is
// the link an advertiser gets when they save one. Same characters, because the API validates the
// word the same way in both cases.
const CAMPAIGN_PATH = /^\/c\/[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]\/?$/;

/* The rules are written once, at the apex, so every product can share one set instead of each
   carrying its own copy. Three paths mean documents rather than the brochure — without this map,
   kuikar.com/terms would answer with the landing page and a crawler would file it as a soft 404
   while a customer reads marketing where they came for terms. */
const LANDING_DOCS = {
    '/terms': '/legal/terms',
    '/privacy': '/legal/privacy',
    '/support': '/legal/support',
    '/contact': '/legal/contact',
    /* The public halves of a signing: an address a reference can be pasted into, and the consent
       form a facility prints. Both read the same archive the account hub signs against, so neither
       has a copy of the words that could drift from the record. */
    '/agreement': '/legal/agreement',
    '/consent': '/legal/consent',
    // Where Paystack returns a payer. It is the apex's own card rather than a path
    // on the till so the address a payer keeps is kuikar.com's, and it carries the
    // look itself because the till's stylesheet is not served here.
    '/successful': '/success/home',
    // One landing page per product that is still only planned, each saying what the
    // product will be, so every tile in the Products menu lands on an explanation
    // rather than a dead end. A product that answers on its own host is not here:
    // it is opened there, see BUILT_PRODUCTS below. Delivery was the last card on this
    // list, and the desk opening took it off, so nothing here is a product page any more.
};

/* A product that answers on its own host has no business also holding a brochure at the apex, so the
   brochure for them is a step that only repeats what the product already shows. The files are
   gone; the addresses stay, moved at the edge, because they were indexed, printed
   on cards and written into other people's notes while the product was being made. */
const BUILT_PRODUCTS = {
    '/market': 'https://shop.kuikar.com/',
    '/pos': 'https://pos.kuikar.com/',
    '/shorten': 'https://shorten.kuikar.com/',
    '/jobs': 'https://jobs.kuikar.com/',
    '/ads': 'https://ads.kuikar.com/',
    '/earn': 'https://earn.kuikar.com/',
    // The apex's brochure said what a payments page would be; pay.kuikar.com now is it.
    '/payments': 'https://pay.kuikar.com/',
    // Its brochure said what Records would be; record.kuikar.com now is it.
    '/record': 'https://record.kuikar.com/',
    // Team was the same kind of page — a card describing a tool that did not exist. The roster
    // exists now, and a business keeps its people there.
    '/team': 'https://team.kuikar.com/',
    // Nav was that card too. The map is open now, and a shop's directions sheet lives on it.
    '/nav': 'https://nav.kuikar.com/',
    // Delivery promised "book a rider, follow the drop, keep it on record" for months. The shop's own desk
    // at ship.kuikar.com does those three things, so the apex keeps the address and stops writing the page.
    '/delivery': 'https://ship.kuikar.com/',
    // Not a product tile — the blog is nowhere in the Products menu — but the same fact: the words live on
    // their own host, so the apex keeps the address and gives up the page.
    '/blog': 'https://blog.kuikar.com/'
};
// Only the bare path moves: kuikar.com/market/js/format.js is still an asset.
const builtProduct = (pathname) => BUILT_PRODUCTS[pathname.replace(/\/+$/, '')] || '';

/* A brochure used to be reachable at its own file name too, and a file that is gone
   is not a 404 here: the asset layer answers a miss with index.html at 200, so
   kuikar.com/products/market.html is now the till's shell wearing a page's address.
   The same move is applied to those names, and only to the ones whose product answers on its own
   host. Delivery's card was the last brochure still written as a file, so every name in that map is now
   a redirect: there is no product page left to serve under /products/. */
const brochureMoved = (pathname) => {
    const name = /^\/products\/([a-z]+)(?:\.html?)?$/.exec(pathname)?.[1];
    return name ? BUILT_PRODUCTS['/' + name] : '';
};

/* The terminal used to draw its own terms and privacy pages. A link still in somebody's notes, a
   bookmark, or an older build of another product is moved at the edge instead of waiting for
   script to notice: a legal URL that lands on a page the app no longer renders is a dead end. */
const MOVED_TO_APEX = {
    '/terms': 'https://kuikar.com/terms',
    '/privacy': 'https://kuikar.com/privacy',
    /* Support was a page each board drew for itself. One page is written at the apex now, and a product's
       old address is moved at the edge rather than left to a shell that no longer renders it — the
       addresses were printed on cards and written into other people's notes. */
    '/support': 'https://kuikar.com/support'
};

/* The hub used to be a path on the apex. Every product still carries links to that
   address, and people have it written down, so the old page path is moved at the edge
   rather than waiting for script. A fragment survives a redirect whose Location has
   none, so kuikar.com/account#recover still lands on the recovery form. */
const HUB_PAGE = /^\/account(\/home(\.html)?)?\/?$/;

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
    // The console is a staff door, the hub is a sign-in and the money page only ever speaks one
    // person's own figures: none of them is a result a stranger could use.
    if (ADMIN_HOSTS.has(host) || ACCOUNT_HOSTS.has(host) || PAY_HOSTS.has(host)) {
        return text('User-agent: *\nDisallow: /\n');
    }
    const board = MARKET_HOSTS.has(host) || JOBS_HOSTS.has(host);
    const lines = ['User-agent: *'];
    // A vendor's own dashboard is not a page worth indexing; the board above it is.
    // Neither is a buyer's account page, which only ever shows one person their own list.
    if (board) lines.push('Allow: /', 'Disallow: /dashboard', 'Disallow: /account');
    // The apex's old /account path is deliberately crawlable: it is where a bookmark or
    // an old link learns the hub has moved. A disallowed path never shows its redirect.
    else if (LANDING_HOSTS.has(host)) lines.push('Allow: /', 'Disallow: /successful');
    else if (SHORTEN_HOSTS.has(host)) lines.push('Allow: /', 'Disallow: /links');
    // The seller page is worth finding; an ad page a campaign bought is a paid landing, not a result.
    else if (ADS_HOSTS.has(host)) lines.push('Allow: /', 'Disallow: /c/');
    else lines.push('Allow: /');
    if (SHORT_HOSTS.has(host)) return text('User-agent: *\nDisallow: /\n');
    lines.push('', `Sitemap: ${originOf(host)}/sitemap.xml`);
    return text(`${lines.join('\n')}\n`);
}

function sitemap(host) {
    const origin = originOf(host);
    // A buyer's account page belongs on the board's list and nowhere else: the job
    // board has its own sign-up, and neither the console, the account hub nor the money
    // page — each behind a login, each about one reader — is in any index at all.
    const paths = LANDING_HOSTS.has(host)
        ? ['/', '/terms', '/privacy', '/support', '/contact', '/consent']
        : MARKET_HOSTS.has(host)
            ? ['/', '/search', '/join']
            : JOBS_HOSTS.has(host)
                ? ['/', '/search']
                : BLOG_HOSTS.has(host)
                    /* The list is the page worth finding. The entries under it change their headlines without
                       changing their address, which is a thing a crawler works out for itself — the edge cannot
                       enumerate a platform's own news, so it does not pretend to. */
                    ? ['/']
                    : SHORT_HOSTS.has(host) || ACCOUNT_HOSTS.has(host) || PAY_HOSTS.has(host)
                    ? []
                    : ['/'];
    const urls = paths.map((path) => `  <url><loc>${origin}${path}</loc></url>`).join('\n');
    return text(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
        'application/xml; charset=utf-8'
    );
}

/* A shop's page is drawn by script, and the readers that build a link preview never run it: WhatsApp,
   Facebook, X and Telegram only read the head of the document. Left alone, every shop a vendor shares
   travels as "KuikAR Market — buy and sell across Nigeria", which advertises the board rather than the
   shop. So when one of those readers asks for a shop or a listing, the shell's own head is rewritten with
   that page's words before it is handed back. A person gets the shell untouched. */
const PREVIEW_UA = /(facebookexternalhit|Facebot|Twitterbot|WhatsApp|TelegramBot|LinkedInBot|Slackbot|Discordbot|SkypeUriPreview|Viber|Magic Bot)/i;
const SHOP_PATH = /^\/shop\/([A-Za-z0-9][A-Za-z0-9-]{1,58}[A-Za-z0-9])$/;
const LISTING_PATH = /^\/l\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const quoted = (value) => String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// A card that is missing, refused or slow is no reason to hand back less than the page: the caller serves
// the plain shell and the link still opens. The timeout matters here more than in a browser, because the
// API sleeps when nobody has used it for a while and a crawler gives up long before it wakes.
async function previewCard(request, url) {
    if (!PREVIEW_UA.test(request.headers.get('user-agent') || '')) return null;
    const shop = SHOP_PATH.exec(url.pathname);
    const listing = LISTING_PATH.exec(url.pathname);
    const path = shop ? `shop/${shop[1]}` : listing ? `listing/${listing[1]}` : '';
    if (!path) return null;
    try {
        const res = await fetch(`${API_ORIGIN}/api/public/${path}/preview`, {
            signal: AbortSignal.timeout(2500),
            headers: { 'x-kuikar-host': url.hostname }
        });
        if (!res.ok) return null;
        const card = await res.json();
        return card?.url ? card : null;
    } catch {
        return null;
    }
}

function withPreview(html, card) {
    const swap = (body, tag, value) => value
        ? body.replace(tag, (match) => match.replace(/content="[^"]*"/, `content="${quoted(value)}"`))
        : body;
    let out = html;
    for (const [pattern, value] of [
        [/<meta property="og:title"[^>]*>/, card.title],
        [/<meta property="og:description"[^>]*>/, card.description],
        [/<meta property="og:image"[^>]*>/, card.image],
        [/<meta name="twitter:title"[^>]*>/, card.title],
        [/<meta name="twitter:description"[^>]*>/, card.description],
        [/<meta name="twitter:image"[^>]*>/, card.image],
        [/<meta name="description"[^>]*>/, card.description]
    ]) out = swap(out, pattern, value);
    return out.replace(/<title>[^<]*<\/title>/, `<title>${quoted(card.title || '')}</title>`);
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
        if (LANDING_HOSTS.has(url.hostname) && HUB_PAGE.test(url.pathname)) {
            return Response.redirect(ACCOUNT_ORIGIN + '/' + url.search, 301);
        }

        if (LANDING_HOSTS.has(url.hostname)) {
            const product = builtProduct(url.pathname) || brochureMoved(url.pathname);
            if (product) return Response.redirect(product + url.search, 301);
            // A trailing slash is the same address: kuikar.com/terms/ is the page, not a missing file that
            // quietly falls back to the brochure. BUILT_PRODUCTS already reads addresses this way.
            const doc = LANDING_DOCS[url.pathname.replace(/\/+$/, '') || '/'];
            if (doc) return env.ASSETS.fetch(new Request(new URL(doc, url), request));
            /* The bare /blog moves through BUILT_PRODUCTS above. This catches the deeper ones, which is what an
               entry address looked like while the page briefly lived here: an old bookmark should open the same
               entry on the host rather than land on the landing page. */
            if (url.pathname.startsWith('/blog/')) {
                return Response.redirect('https://blog.kuikar.com/' + url.pathname.slice(6) + url.search, 301);
            }
            /* The landing page's own files keep their addresses; everything else on
               the apex shows the landing page. /js/config/backend.js is allowed through on
               its own — the contact form needs the backend hostname and must not repeat it,
               while opening the whole /js tree would hand the apex the app bundle and turn a
               mistyped path into a script instead of the page a visitor expected. The head
               script that paints the member's Day/Night choice is opened the same way, on its
               own name: it must answer before the first stylesheet on every host, and a copy
               of the landing page in its place would paint the wrong theme. The hub's
               own folder stays reachable here so a stale link to one of its modules gets the
               file rather than the brochure wearing a .js address. */
            const passthrough = url.pathname.startsWith('/assets/')
                || url.pathname.startsWith('/landing/')
                || url.pathname.startsWith('/legal/')
                || url.pathname.startsWith('/account/')
                || url.pathname.startsWith('/products/')
                || url.pathname.startsWith('/success/')
                || url.pathname.startsWith('/market/js/')
                || url.pathname.startsWith('/js/utils/')
                || url.pathname === '/js/lights.js'
                || url.pathname === '/js/config/backend.js'
                || url.pathname === '/js/config/supabaseClient.js';
            if (passthrough) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(LANDING_PAGE, url), request));
        }

        if (ACCOUNT_HOSTS.has(url.hostname)) {
            /* The hub is one page plus its own modules, and those reach into the shared
               look (landing.css, the Products menu), the two config files, the utils the
               session bridge needs, the head script that paints the theme and the market's
               text formatter. Anything else on this
               host is the hub, so a mistyped path lands on a sign-in instead of a blank
               tab — the same rule the apex follows for its own page. */
            const passthrough = url.pathname.startsWith('/assets/')
                || url.pathname.startsWith('/account/')
                || url.pathname.startsWith('/landing/')
                || url.pathname.startsWith('/market/js/')
                || url.pathname.startsWith('/js/utils/')
                || url.pathname === '/js/lights.js'
                || url.pathname === '/js/config/backend.js'
                || url.pathname === '/js/config/supabaseClient.js';
            if (passthrough) return env.ASSETS.fetch(request);
            const page = await env.ASSETS.fetch(new Request(new URL(ACCOUNT_PAGE, url), request));
            /* The page has its own meta tag, but the document is what a crawler reads
               first and every section of the hub is drawn by script, so the header is the
               only noindex that actually applies here. Rebuilt rather than patched: the
               asset layer hands back immutable headers. */
            const hidden = new Response(page.body, page);
            hidden.headers.set('x-robots-tag', 'noindex');
            return hidden;
        }

        if (PAY_HOSTS.has(url.hostname)) {
            /* pay.kuikar.com is one page: what every business on the account owes, what is
               subscribed, and the door to Paystack. Its own files are served, everything else
               shows the page, and the document stays out of indexes as the hub does — there is
               nothing on it that is not one reader's own money. */
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            const page = await env.ASSETS.fetch(new Request(new URL(PAY_PAGE, url), request));
            const hidden = new Response(page.body, page);
            hidden.headers.set('x-robots-tag', 'noindex');
            return hidden;
        }

        if (ADS_HOSTS.has(url.hostname)) {
            /* ads.kuikar.com is the ad seller: the form that buys views, the member's own campaigns, and
               the ad page a campaign's link opens. Links are not shortened here — those paths move to
               shorten.kuikar.com. The page wears the marketplace's bar and the tool shell, so its
               stylesheets and modules are files of their own and any path with an extension is served,
               exactly as on the shortener; /c/<word> is the one route. */
            if (url.pathname === '/shorten' || url.pathname === '/links') {
                return Response.redirect(SHORTEN_ORIGIN + url.pathname + url.search, 301);
            }
            if (CAMPAIGN_PATH.test(url.pathname)) {
                return env.ASSETS.fetch(new Request(new URL('/ads/c', url), request));
            }
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(ADS_PAGE, url), request));
        }

        if (SHORT_HOSTS.has(url.hostname)) {
            /* The three short hosts are doors only: /<word> (and the older
               /s/<word>) shows the ad and continues. Nothing is shortened here,
               so the root and the old tool paths move to shorten.kuikar.com. */
            if (url.pathname === '/' || url.pathname === '/shorten' || url.pathname === '/links') {
                return Response.redirect(SHORTEN_ORIGIN + url.pathname + url.search, 301);
            }
            const passthrough = url.pathname.startsWith('/assets/')
                || url.pathname.startsWith('/ads/')
                || url.pathname.startsWith('/landing/')
                || url.pathname === '/js/lights.js';
            if (passthrough) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL('/ads/s', url), request));
        }

        if (SHORTEN_HOSTS.has(url.hostname)) {
            /* shorten.kuikar.com is the one page where links are made, and My
               links lives beside it. The page wears the marketplace's bar, so the
               shared stylesheet, the shell module and the fonts are files of
               their own — anything with an extension is served, as on the two
               boards, and everything else is the shortener. */
            if (url.pathname === '/links') {
                return env.ASSETS.fetch(new Request(new URL('/ads/links', url), request));
            }
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL('/ads/shorten', url), request));
        }

        if (EARN_HOSTS.has(url.hostname)) {
            /* The page wears the tool shell, so the shared stylesheet, the shell module and the fonts are files of
               its own rather than something to fold back into the page: every address with an extension is served
               at that address, as on the desk and the money page, and everything else is Earn. */
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(EARN_PAGE, url), request));
        }

        if (SHIP_HOSTS.has(url.hostname)) {
            /* The desk at the root, one parcel at its code, and every file at the address it was asked for.
               A code is not hidden from the index by a rule: it is eight digits the door made, so a crawler
               has nothing to stumble into — the same reasoning the proof ledger runs on, written down there
               rather than duplicated as a second policy. */
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            if (SHIP_WAYBILL.test(url.pathname)) {
                return env.ASSETS.fetch(new Request(new URL(SHIP_TRACK, url), request));
            }
            return env.ASSETS.fetch(new Request(new URL(SHIP_PAGE, url), request));
        }

        if (BLOG_HOSTS.has(url.hostname)) {
            // The list at the root, one entry at a word, and anything else — a stylesheet, a module, the mark —
            // at the exact address the page asked for.
            const here = url.pathname.replace(/\/+$/, '') || '/';
            if (here === '/') return env.ASSETS.fetch(new Request(new URL(BLOG_LIST, url), request));
            if (BLOG_ENTRY.test(here)) return env.ASSETS.fetch(new Request(new URL(BLOG_POST, url), request));
            return env.ASSETS.fetch(request);
        }

        if (RECORD_HOSTS.has(url.hostname)) {
            /* The reference is in the address, so the edge picks the document without running script: one word of
               the shape RP-… opens a single proof for a stranger, and everything else is the ledger a business
               signs into. Neither is indexed away — the home page is the product's own explanation, and a proof
               cannot be reached except by the reference it names, so an index would hold nothing a search could
               usefully return. */
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            if (PROOF_PATH.test(url.pathname)) {
                return env.ASSETS.fetch(new Request(new URL(RECORD_PROOF, url), request));
            }
            return env.ASSETS.fetch(new Request(new URL(RECORD_PAGE, url), request));
        }

        if (TEAM_HOSTS.has(url.hostname)) {
            /* One document, at every path, because the answer on it depends on who is asking and not on where
               they came from: a business's roster has no address a stranger could be given. An unknown path
               still gets the page rather than a miss, and the script on it reads the address and says so. */
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(TEAM_PAGE, url), request));
        }

        if (NAV_HOSTS.has(url.hostname)) {
            /* Two documents, chosen by the address the same way Records chooses between a ledger and a proof.
               Every other path — including one the sheet's own script will later call "no such place" — gets the
               board, because the board is the product and a stranger who mistypes a shop's name still deserves
               the map rather than an empty tab. */
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            if (NAV_SHEET.test(url.pathname)) {
                return env.ASSETS.fetch(new Request(new URL(NAV_PLACE, url), request));
            }
            return env.ASSETS.fetch(new Request(new URL(NAV_PAGE, url), request));
        }

        if (PRODUCT_PAGE_HOSTS.has(url.hostname)) {
            const passthrough = url.pathname.startsWith('/assets/')
                || url.pathname.startsWith('/products/')
                || url.pathname.startsWith('/landing/')
                || url.pathname === '/js/lights.js';
            if (passthrough) return env.ASSETS.fetch(request);
            return env.ASSETS.fetch(new Request(new URL(PRODUCT_PAGE_HOSTS.get(url.hostname), url), request));
        }

        if (MARKET_HOSTS.has(url.hostname) || JOBS_HOSTS.has(url.hostname)) {
            if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
            const page = MARKET_HOSTS.has(url.hostname) ? MARKET_PAGE : JOBS_PAGE;
            const shell = new Request(new URL(page, url), request);
            if (MARKET_HOSTS.has(url.hostname)) {
                const card = await previewCard(request, url);
                if (card) {
                    // Rebuilt rather than patched: the asset layer hands back immutable headers, and the
                    // body has changed anyway. Short life, because a vendor can edit a shop at any hour.
                    const base = await env.ASSETS.fetch(shell);
                    return new Response(withPreview(await base.text(), card), {
                        headers: {
                            'content-type': 'text/html; charset=utf-8',
                            'cache-control': 'public, max-age=60, s-maxage=600'
                        }
                    });
                }
            }
            return env.ASSETS.fetch(shell);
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
