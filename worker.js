// worker.js
// One Worker serves two sites from one set of static files: the business app
// at pos.kuikar.com (and admin.kuikar.com) and the company landing page at
// kuikar.com. Static files always win; only the bare apex host is redirected
// to the landing page.

const LANDING_HOSTS = new Set(['kuikar.com', 'www.kuikar.com']);
// The clean page key, not `landing/home.html`: the asset layer answers a request
// for a `.html` file or a directory index with a redirect to its canonical URL,
// which would move the address bar off kuikar.com. The extensionless key returns
// the same file with a 200.
const LANDING_PAGE = '/landing/home';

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

    // Assets are served as-is; any other path falls back to index.html, which
    // is what lets /terms and the other clean page paths load the app.
    return env.ASSETS.fetch(request);
  }
};
