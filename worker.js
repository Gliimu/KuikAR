// worker.js
// One Worker serves three sites from one set of static files: the business app
// at pos.kuikar.com (and admin.kuikar.com), the company landing page at
// kuikar.com and the marketplace at shop.kuikar.com. Static files always win;
// a host's other paths fall back to that host's own entry page.

const LANDING_HOSTS = new Set(['kuikar.com', 'www.kuikar.com']);
const MARKET_HOSTS = new Set(['shop.kuikar.com']);
// The clean page key, not `landing/home.html`: the asset layer answers a request
// for a `.html` file or a directory index with a redirect to its canonical URL,
// which would move the address bar off kuikar.com. The extensionless key returns
// the same file with a 200.
const LANDING_PAGE = '/landing/home';
const MARKET_PAGE = '/market/home';

// Every marketplace route is extensionless (/search, /l/<id>, /shop/<slug>,
// /dashboard/enquiries), so a path ending in a file name is one of the market's
// own modules or a shared image and goes straight to the asset layer. Twelve
// characters so a longer suffix such as `.webmanifest` still counts as a file.
const FILE_PATH = /\.[a-z0-9]{1,12}$/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (LANDING_HOSTS.has(url.hostname)) {
      // The landing page's own files keep their addresses; everything else on
      // the apex shows the landing page.
      const passthrough = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/landing/');
      if (passthrough) return env.ASSETS.fetch(request);
      return env.ASSETS.fetch(new Request(new URL(LANDING_PAGE, url), request));
    }

    if (MARKET_HOSTS.has(url.hostname)) {
      if (FILE_PATH.test(url.pathname)) return env.ASSETS.fetch(request);
      return env.ASSETS.fetch(new Request(new URL(MARKET_PAGE, url), request));
    }

    // Assets are served as-is; any other path falls back to index.html, which
    // is what lets /terms and the other clean page paths load the app.
    return env.ASSETS.fetch(request);
  }
};
