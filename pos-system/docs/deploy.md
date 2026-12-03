# Deploying KuikAR

The frontend is static files served by a Cloudflare Worker; the backend stays on Render
and Supabase stays where it is. Nothing here needs a build step.

## Frontend

Two looks live in this folder, deliberately:

- `pos-system/frontend/landing/` is the **claymorphism** marketing page at `kuikar.com` —
  soft, rounded, lit from one corner.
- `pos-system/frontend/market/` is the **marketplace** at `shop.kuikar.com` — hairline rules,
  one teal accent, soft 6/10/14px corners (`--r-sm`/`--r`/`--r-2`), no shadows, gradients
  or grain. The one coloured surface is the **top bar**, which wears the house green as
  **translucent glass**: `--head-bg` is `rgba(14, 93, 82, .85)` under
  `backdrop-filter: blur(16px) saturate(1.5)`, so the board scrolls away behind it, and an
  `@supports` block drops both the bar and the search sheet to the opaque `--head-tint` where a
  browser cannot blur. The `--head-*` tokens (`--head-tint`, `--head-bg`, `--head-blur`,
  `--head-ink`, `--head-ink-2`, `--head-wash`, `--head-line`, `--head-field`,
  `--head-field-ink`, `--head-field-line`, `--head-chip`, `--head-chip-2`) carry it, day being
  `#0e5d52` with **white** content and night a deeper `#0b3b34` with warm-white content. White
  is affordable on green where it never was on amber: `#0e5d52` at 0.85 over paper composites to
  `#32756c`, which still gives white labels **5.37:1** (7.76:1 solid), while the same glass over
  `#f5a623` scored 2.03:1 and failed. A chip knocked into the glass is **darker** than the bar
  (`--head-chip`) rather than a white wash, because lightening the surface steals contrast from
  the white word inside it; only `Sign in` is a solid light chip with the bar's green through its
  letters. The mark keeps its shape — a light tile with `--head-tint` chevrons
  (`.topbar .mark-tile` / `.topbar .mark-arrow`) — and no control in the bar introduces a third
  colour, so none of them uses `--accent`. `home.html`'s `meta name=theme-color` and `setTheme()`
  publish `--head-tint`, read from the token rather than repeated: a phone's own chrome cannot be
  translucent, so it takes the opaque version of the same green.
  Source Serif 4 sets headings and prices; the interface itself runs on the system
  sans stack. It also has a **night mode**: the moon/sun button in the bar writes `data-theme` on
  `<html>`, and `market.css` answers with a second set of the same colour tokens. Because of that,
  **every colour in `market.css` must be a `var(--…)`** — one hard-coded hex and the style is
  wrong in one of the two modes. `home.html` sets the theme from storage in a small inline script
  before the stylesheet loads, so a night reader never sees a white flash. The bar reads, left to
  right: **mark + "Kuikar", categories drawer button, then search / theme / account** — one line at
  every width, because the search no longer takes room in it. `[data-search-toggle]` puts
  `show-search` on `<html>` and a second sheet of the same glass (`.head-search`, absolutely
  positioned over the row) slides across, focusing the box and selecting whatever term the address
  already carries; the icon keeps `aria-pressed` while a query is live, since the page itself prints
  "Results for …". Escape steps the caret out of the box first and hides the sheet only on the
  second press, a click outside the bar closes it, `/` opens it from anywhere, and `render()` always
  closes it. Opening one of the two overlays puts the other away. The sheet travels in from the
  left deliberately: a hidden box pushed a bar's width past the page still counts as content, and
  the board would grow a sideways scrollbar for a field nobody can see.
  The categories are an off-canvas panel on the left edge (`drawer()` in `js/views/parts.js`, painted
  into `document.body` so a route change repaints rather than rebuilds it, opened by the class
  `show-drawer` on `<html>`), and outside the bar the brand mark is inline SVG coloured only by
  `--mark-fill` and `--mark-line`, so it turns over to a black tile with a white line at night.
  The tab icon follows
  the same switch: `home.html` keeps `data-light`/`data-dark` on each `link[rel=icon]` and
  `setTheme()` rewrites the `href`.

Do not "unify" them. A board of other people's goods has to read as a ledger, not a toy, so
`market.css` shares no class names or tokens with the landing page's clay styles. The business
app (`js/`, `css/`) keeps the clay vocabulary it was built with.

One command, from the **repository root** (config: `wrangler.jsonc`, assets:
`pos-system/frontend/`):

```
npx --yes wrangler login     # once, opens the browser to authorise this machine
npx --yes wrangler deploy    # every batch afterwards
```

`name` in `wrangler.jsonc` must equal the Worker's name in the dashboard — if the Worker
was created under another name, rename it there or change that line.

Pushing to `main` also deploys, through the Cloudflare build connected to this repository.
That build must have **no build command** (there is nothing to compile) and runs
`npx wrangler deploy` from the repo root, which is why `wrangler.jsonc` lives at the root
and points down into `pos-system/frontend` rather than sitting beside the frontend.

**If a push does not deploy**, the Cloudflare GitHub App probably cannot see this repository.
It is limited to selected repositories, and a new repo is not added automatically — check
[the installation](https://github.com/settings/installations/180228042) lists `Gliimu/KuikAR`.
The symptom is exact: the Worker's Settings → Builds says *"This project is disconnected from
your Git account"*, GitHub shows no check run on the commit, and the site keeps serving the
last published version. Adding the repository clears it within a minute; nothing else about
the build (root `/`, deploy command, branch `main`) needs changing.

## Hostnames

Custom domains need an **exact** hostname match (no wildcards), and Cloudflare creates the
DNS record and certificate when you add one. Both of these point at the same Worker, which
is what lets `utils/env.js` decide by hostname whether the app or the platform console is
being served:

- `pos.kuikar.com` — the business app (live since 2026-12-02).
- `admin.kuikar.com` — the KuikAR owner's console (attached 2026-12-02). Until this record
  existed the console only opened on localhost, the topbar "Platform console" link went
  nowhere, and the hostname had no certificate, so the browser stopped at a TLS error.

`kuikar.com` and `www.kuikar.com` show the claymorphism landing page
(`pos-system/frontend/landing/home.html`). `worker.js` recognises those two hostnames and
answers every request with the landing page, except `/assets/` and `/landing/`, which it lets
through so the page can load its own files. It asks the asset layer for **`/landing/home`**,
the extensionless page key, because a request for `landing/home.html` or a directory index
returns a canonicalizing redirect and would move the address bar off `kuikar.com`. Every
reference inside the page is root-absolute, so it renders correctly at the bare apex.

Dashboard: **Workers & Pages → kuikar → Settings → Domains & Routes → Add → Custom Domain**,
once per hostname.

`shop.kuikar.com` is the marketplace (`pos-system/frontend/market/home.html`), attached
2026-12-03 and verified: every extensionless route answers the shell and every file answers its
own content type. Same trick as the landing page: every extensionless path gets the `/market/home`
shell, and a path with a file extension goes to the asset layer, which is how `/market/market.css`
and `/market/js/*.js` load. Marketplace routes never contain a dot, so the rule cannot swallow one.

Because `run_worker_first` is on, **every** request now runs the Worker before the files are
served — including each CSS, JS and image fetch. The Workers free plan covers 100,000 requests
a day, which is far more than this app makes, but it is the reason the plan is no longer pure
static hosting.

## Checking the work before you push

Four scripts in the repo root's `tools/` folder, run with plain `node` (no install step). They
catch the mistakes that are invisible when you open a file in a browser.

| Command | What it answers |
|---|---|
| `node tools/check-links.mjs` | does every `href`/`src` in the HTML and JS point at a file that exists |
| `node tools/check-order.mjs` | does any CSS rule silently override an earlier one it should not |
| `node tools/serve.mjs --shop 4173` | serve the marketplace locally, routing paths the way the Worker does |
| `node tools/probe.mjs --shop 4173` | after that server is up: ask it for every asset and route, and print any wrong content type |

`--shop` serves the marketplace, `--landing` the kuikar.com page, and no flag the business app.
A missing file with an extension answers **404** here rather than falling back to the app shell
the way Cloudflare does, because a module that quietly returns HTML is the hardest thing to
notice in a browser.

Icons are not hand-written. `tools/icons/` holds the SVG sources (lucide, ISC) and
`node tools/build-icons.mjs` regenerates `frontend/market/js/icons.js` from them. Add a file
there and re-run; do not edit the generated module. `node tools/build-mark.mjs` is the same idea
for the brand: it rasterises the mark geometry in `market/js/main.js` into the PNG favicons in
`market/img/` (Safari ignores SVG favicons) using a hand-written PNG encoder, so no image library
or `node_modules` is involved. Re-run it after changing the tile radius or the chevrons.

## Things that remember the old address

| Where | Setting | Why it matters |
|---|---|---|
| Render → `kuikarpos-backend` | `FRONTEND_URL = https://pos.kuikar.com` (code default is the dead `kuikar.pages.dev`) | Paystack `callback_url` sends the payer back here |
| Paystack → Settings → Domains | add `pos.kuikar.com` | live-mode checkout refuses unverified domains |
| Paystack → Webhooks | `https://<backend host>/api/paystack/webhook`, with the signing secret the same value as Render's `PAYSTACK_SECRET_KEY` | bills settle even if the browser never returns; the endpoint now answers **401** to anything whose HMAC it cannot match |
| Supabase → Authentication → URL Configuration | Site URL `https://pos.kuikar.com` | sign-in is password-based, so this only affects mail links |
| Supabase → SQL Editor | run `migrations/014_first_login_password_change.sql` | until it runs, created members keep their handed-out password instead of being sent to `#set-password` |
| Supabase → SQL Editor | run `migrations/015_marketplace.sql` | until it runs, every marketplace page answers "Could not find the table 'public.marketplace_listings' in the schema cache" and applications cannot be saved |
| Supabase → SQL Editor | run `migrations/016_email_namespaces.sql` **right after** this batch deploys | login handles move from `@ramsypos.app` / `@kuikarvendor.app` to `@pos.kuikar.com` / `@shop.kuikar.com`. Code and data have to move together: a browser on the new domain cannot open an account still stored on the old one. Sessions already open are unaffected |
| Cloudflare → kuikar.com → Email → Email Routing | `support@kuikar.com` → a mailbox you actually read | the Terms, Privacy and Support pages tell buyers and staff to write there, and **nothing receives it today**: `kuikar.com` has no MX record at all. Routing is free on the plan this zone already uses |

The backend host is written once, in `frontend/js/config/backend.js`. Renaming the Render
service means editing that line — but only after the new `*.onrender.com` hostname actually
answers: a renamed service keeps serving its old hostname until its next successful deploy.

## After each deploy

1. Hard refresh (Ctrl+F5) — `?v=N` covers module imports, but the tab can still hold an old
   `index.html`.
2. `https://pos.kuikar.com` signs in, `/payments` shows a bill, `/terms` shows the rate table.
   Content pages open at their own path (`/terms`, `/about-kuikar`), never `/#terms`.
3. `https://kuikar.com` shows the landing page, not the sign-in screen.
4. `https://admin.kuikar.com` signs a platform admin into the console and signs out anybody else.
   The console's **Marketplace** section lists applications, listings and categories.
5. `https://shop.kuikar.com` shows the marketplace board, `/start-selling` takes an application,
   and a signed-in shop sees its own dashboard.
6. Test-mode Paystack payment lands a `subscriptions` row and the badge goes current.
7. On a phone: the sidebar is a scrollable strip of names at the top (no hamburger), the footer
   offers **Get the app**, and a tenant with an uploaded logo shows that logo in the tab.
