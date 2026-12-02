// worker.js
// One Worker serves two sites from one set of static files: the business app
// at pos.kuikar.com (and admin.kuikar.com) and the company landing page at
// kuikar.com. Static files always win; only the bare apex host is redirected
// to the landing page.

const LANDING_HOSTS = new Set(['kuikar.com', 'www.kuikar.com']);
// Deliberately not named index.html: the asset layer answers a request for a
// directory index with a redirect to the directory, which would turn a visit to
// kuikar.com into kuikar.com/landing/.
const LANDING_PAGE = '/landing/home.html';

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
