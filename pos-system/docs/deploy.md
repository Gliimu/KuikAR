# Deploying KuikAR

The frontend is static files served by a Cloudflare Worker; the backend stays on Render
and Supabase stays where it is. Nothing here needs a build step.

## Frontend

Two looks live in this folder, deliberately:

- `pos-system/frontend/landing/` is the **claymorphism** marketing page at `kuikar.com` —
  soft, rounded, lit from one corner.
- `pos-system/frontend/market/` is the **marketplace** at `shop.kuikar.com` — hairline rules,
  one amber accent, soft 6/10/14px corners (`--r-sm`/`--r`/`--r-2`), no shadows, gradients
  or grain. The accent is **two tokens, not one**: `--accent` is the marigold fill (`#f5a623`)
  and `--accent-ink` is the readable amber (`#b45309`, lighter at night) for anything a person has
  to read — a word, a border, an outline. White on `#f5a623` measures 2.03:1, so a single accent
  token forces either an unreadable button or an unreadable label. `--on-accent` is the near-black
  ink that sits on the fill. `--warn` was pulled redder (`#9b3220`) at the same time so a warning
  still reads as something other than the brand. The one surface that is not flat paper is the **top bar**, which is **neutral
  translucent glass in the opposite colour to the board it sits on**: `--head-bg` is
  `rgba(14, 17, 16, .82)` by day and `rgba(255, 255, 255, .82)` at night, under
  `backdrop-filter: blur(18px) saturate(1.4)` and `saturate(1.6)` respectively, so the
  board scrolls away behind it, and an `@supports` block drops the bar to the opaque
  `--head-tint` (`#0e1110` / `#ffffff`) where a browser cannot blur. The `--head-*` tokens
  (`--head-tint`, `--head-bg`, `--head-blur`, `--head-ink`, `--head-ink-2`, `--head-wash`,
  `--head-line`, `--head-field`, `--head-field-ink`, `--head-field-line`, `--head-chip`,
  `--head-chip-2`, `--head-accent`) carry it.
  The bar was green, and amber before that, and both cost the same thing: every control had to
  be re-tinted to survive sitting on a colour, `--accent` could not be used in the bar at all,
  and the contrast arithmetic had to be redone whenever a surface changed. Glass in the opposite
  colour to the board ends that: **near-black over the light page, white over the dark one**, so the
  header always has an edge against what it is stuck to. Because the bar flips while the page does
  not, the amber a control turns on hover cannot be the page's `--accent-ink` — dark amber on black
  glass is 2.2:1 — so the bar owns `--head-accent`, which is bright marigold `#f5a623` on the day
  bar (5.50:1) and burnt amber `#96400a` on the night bar (4.76:1). The chips and the field are
  5–18% washes of whichever ink the bar is written in (`--head-field`, `--head-chip`), so they read
  as cuts into the glass in both modes. The mark inverts with the surface —
  `.topbar .mark-tile` takes `--head-ink` and `.topbar .mark-arrow` takes `--head-tint`, so it is
  a warm-white tile with dark chevrons by day and a near-black tile with light chevrons at night.
  `home.html`'s `meta name=theme-color` and `setTheme()` publish `--head-tint`, read from the token
  rather than repeated, because a phone's own chrome cannot be translucent.
  Source Serif 4 sets headings and prices; the interface itself runs on the system
  sans stack. It also has a **night mode**: a Day/Night pair inside the account panel writes
  `data-theme` on `<html>`, and `market.css` answers with a second set of the same colour tokens.
  The switch used to sit on the bar as its own glyph; it moved into the panel because the bar's four
  controls are now named, and a fifth icon there was one more thing to explain. Because of that,
  **every colour in `market.css` must be a `var(--…)`** — one hard-coded hex and the style is
  wrong in one of the two modes. `home.html` sets the theme from storage in a small inline script
  before the stylesheet loads, so a night reader never sees a white flash. (The campaign tones are the
  one sanctioned exception: `slide-amber`/`slide-teal`/`slide-ink` are literals because the JPEG they
  frame cannot change with the theme, and the panel that carries them is painted the same colour.)
  The bar is **one row plus a row that opens**. `.head-row` reads left to right **mark + "Kuikar",
  then a `.head-nav` group of `Categories`, `Filter`, search, `Account`** — the four ways into the
  board, held together in one element so a phone can run them sideways instead of dropping their
  words. `show-search` opens `findModal()` as a **dialog in the middle of the page**: a scrim
  over the board and, centred in it, the field with its labelled `Search` button (`.search-go`) and
  the trending row (`.find-hot`, the five busiest departments from `getPopularCategories()`). It used
  to slide down as a row attached to the bar, which put the only thing a buyer types into inside a
  blurred strip and made the bar two rows tall on every page. The field **keeps its radius at every
  state** — it was square while focused for one pass, and that read as a different object in the
  middle of a board that is rounded everywhere rather than as an invitation to type. Like the other
  two panels it is painted into a host appended to
  `document.body`, never into the bar, for the same containing-block reason as `.region-host`.
  The always-visible search row and the `Sell` chip were both removed on purpose: a sticky bar that
  is two rows tall on every page buys height nobody uses, and a shop cannot be opened from the bar
  of a board whose sign-in path already says so — "Open a shop" now sits in the account panel.
  `Account` is **drawn rather than filled**: no background, a hairline of `--head-field-line`, so the
  bar stays one flat surface and the button reads as the edge of a door. It is the last thing on the
  row, which is enough of a difference to carry a primary action without a colour behind it; the
  shop's own name replaces the word once signed in.
  Below **760px** the `.head-nav` group becomes the row: `flex: 1 1 auto`, `min-width: 0`,
  `overflow-x: auto` with its scrollbar hidden, `overscroll-behavior-x: contain` so a swipe inside it
  cannot drag the page. **Every control keeps its word** — nothing is demoted to an icon any more — and
  each pair is divided by a 1px hairline painted on `* + *::before` (not a border: a border would sit
  against the neighbour's own border and read as a thick edge, and the first item would draw a line in
  front of the group). The hairline uses a token of its own, `--head-sep`, stronger than `--head-line`,
  because the bar's edge colour divides nothing you can press. At **≤420px** the controls take
  `height: 40px` rather than a `::after` hit area, because the row is a scroll container and clips
  anything drawn outside it — the 8px gap between two controls is the only spare room a thumb gets. The
  row is `overflow: auto` on the group only, so the page itself never scrolls sideways: measured `0`
  page overflow at 320, 360, 390 and 414, with the group's own `scrollWidth` at 373 of 211 visible.
  The account panel is a **sibling** of the group, positioned by the bar rather than by the button that
  opens it, because a panel anchored to a control that has scrolled out of sight is a panel off-screen.
  Its `Lights` row (Day / Night, `aria-pressed`, `--accent-ink` on the chosen one) repaints the bar, the
  `theme-color` meta and the favicon without closing the panel.
  `Filter` carries a `.btn-count` badge with the number of filters the page is honouring, since a
  buyer cannot see them from the list. `/` opens the dialog and puts the caret in the field. A `?q=`
  in the address no longer opens it — a shared search link should show the results, not a box.
  Because the field left the bar, the bar is a constant height again, and `--head-h` — which
  everything pinned beneath it clears itself by — is written by a `ResizeObserver` rather than
  measured once.
  The categories are an off-canvas panel on the left edge (`drawer()` in `js/views/parts.js`,
  opened by `show-drawer` on `<html>`), and outside the bar the brand mark is inline SVG coloured
  only by `--mark-fill` and `--mark-line`. Each department row carries a second, narrower door:
  `SUB_CATEGORIES` lists four to six plain words per department and `subPanel()` turns them into
  `/c/<slug>?q=<word>` links, opened by hovering the row, by focus, or by pressing the
  row's own chevron (`[data-sub-toggle]`, `aria-expanded`). They **fly out to the right of the row**
  rather than expanding below it: the list stays put and the sub-departments arrive beside the door
  they belong to. `.drawer-list` scrolls, and a scrolling column clips whatever tries to leave its
  edge, so the panel cannot live inside the drawer — `showSub()` paints it into a `.sub-host` on
  `document.body` and places it from the row's own `getBoundingClientRect()`, clamped back into the
  window through `--sub-left`/`--sub-top` (on a phone there is never room to the right, so it covers
  the drawer's own edge instead of going off screen). Moving the pointer away, scrolling the list,
  Escape, or opening another overlay clears it, and a touch pointer never triggers it — a tap has no
  hover to leave. A department is a wide door — a buyer after
  a phone charger should not have to read fourteen listings in Phones and Gadgets — but the
  categories are database rows with no parent column, so these words live here, not in the table;
  a department a platform admin adds later simply gets no sub-list, which is the honest answer.
  The tab icon follows the theme the same way:
  `home.html` keeps `data-light`/`data-dark` on each `link[rel=icon]` and `setTheme()` rewrites the
  `href`.
  Three overlays belong to the bar rather than to any page — `show-drawer`, `show-account`,
  `show-region` — and the search dialog (`show-search`) is a fourth. Opening any one puts the others
  away, and Escape answers the smallest thing open — a department's sub-list, then search, then the
  account panel, then the sheet, then the drawer — handing focus back to the switch that opened it:
  - **`show-account`** paints `accountMenu()`, a two-column panel (your shop, or your way in, beside
    a Help centre column) with a foot line reading `region · English · ₦` and the button into
    `/support`. It is written inside `.head-actions` so a keyboard reaches it in order, but positioned by
    the bar and opened below it, on `--paper` rather than glass because it holds sentences. Only
    things this board really does are listed: there is no order to track and nothing to refund.
    The foot button used to be the filter sheet; a buyer who has just opened the account panel is
    thinking about their own business, not about narrowing the board, so `Support` lives there now
    and `Filter` stays where it is — in the bar, next to Categories.
  - **`show-region`** slides `regionSheet()` in from the **left**, under the categories drawer's own
    edge: both of the panels you read a board with open on the same side, and the right edge stays
    clear for the account panel. It is the **filter sheet** now, and
    the only place a buyer narrows the board: what they are looking for (goods / services), a
    searchable list of the 37 states, a highest price, and the order — above country (one, and it
    says so), language (English, with the others named as unwritten) and the money prices are read
    in. Every filter row is a `[data-param]` button, and `setParam()` writes it into the address
    rather than into a form, so a filtered board is still a link that can be sent to somebody; the
    same `data-param` switch is what the removable `.now-chip` rows on the results page use, so the
    sheet and the page can never disagree. Choosing a filter repaints the board underneath through
    `render(true)`, which keeps the overlays open — a buyer narrowing six times should not have to
    reopen the sheet six times. There is deliberately no `Show listings` button at the foot: the
    board is already repainted behind the sheet, so a button that closes the panel says it does
    something the address bar did two seconds ago. The foot carries `Clear all filters` when
    something is filtered and the plain note "Nothing is filtered right now." when it is not, which
    is the answer the button was pretending to give. `[data-region-max]`
    posts on `change` rather than on each keystroke, since a price typed one digit at a time would
    otherwise reload the list five times.
    It is painted into a host appended to `document.body`, not into
    the bar, because the bar's own `backdrop-filter` would make it the containing block for a
    `position: fixed` panel. `js/prefs.js` owns the region, language and currency choices: they are
    stored per device, not
    per shop, and a non-naira amount is always indicative, fetched rather than hard-coded, with the
    naira figure one hover away (`moneyNote()` in the field's `title` and `.price-alt` on the
    listing page).
  Help itself lives at **`/support`** (`js/views/support.js`), not inside the bar: four how-to
  cards, the device settings, an FAQ and a report-a-shop route, reached from the account panel's
  foot. The round button that used to float bottom-right was that Support link; it is now
  **`cartFab()`**, the shortlist.
  It wears the platform's own `bookmark` glyph, the same one a card's keep button
  wears, because that is exactly what it opens — a basket would promise a checkout this board does not
  have, and `shopping-cart` was removed from `tools/icons/` rather than left as a lie:
  `js/shortlist.js` keeps
  `{ id, title }` rows in `localStorage['market-shortlist']`, newest first and capped at 60, and
  `/shortlist` (`js/views/shortlist.js`) reads them back through `getListings()` so a listing the
  shop took down is named as gone rather than dropped. `js/views/parts.js` gives the two controls —
  `saveButton()` is the disc on a card and `keepRow()` the button on the listing page. A card is a
  wrapper with a stretched `.listing-hit` anchor so that button can sit above a whole-card link
  without nesting an interactive element in another.
  The front page **carousel** is a campaign banner, not a photograph with a caption laid over it. Each
  slide is a flat panel of colour carrying the message on the left and the goods and people on the right
  — the shape a Jumia or Temu hero strip uses — and the words are HTML rather than pixels, so they stay
  editable, translatable and contrast-checked. `js/views/home.js` holds the copy in `SLIDES`
  (`tone`, `kicker`, `title`, `line`, `pill`, `cta`), and the `tone` class (`slide-amber` / `slide-teal`
  / `slide-ink`) is the only thing that supplies `--slide-a`, `--slide-ink`, `--slide-ink-2`,
  `--slide-pill-*` and `--slide-cta-*`, so no slide ever carries a `style` attribute. The headline needs
  its own `color` because `h1, h2, h3` paints every heading the page ink, and it is set in the interface
  sans at weight 800 because a serif here reads as an article about the offer instead of the offer.
  `.carousel-slide` is `aspect-ratio: 3 / 1`, which is the 1600/727 band this was with 27% of its height
  taken off — the taller strip read as a page section rather than as a banner — and the artwork is
  re-cropped to that shape rather than left to be trimmed by `object-fit`, because a flat message zone
  cannot be cropped sideways the way a photograph can without the words walking off the edge of the
  panel. At the full 1080px measure that is a 1028×343 band with the copy in a `min(430px, 36%)` column
  ending at 40% of the panel — clear of the colour divide in all three pictures. The 34px headline waits
  until `min-width: 1080px`, since the column is a share of the width and a bigger headline in a narrower
  column is only the same sentence in more lines. From **761 to 1079px** the band is 233–313px tall and
  the column still cannot widen, so the sentence sits that range out and the headline drops to 20px; the
  measured clearance to the dot rail is 8px at the tightest point, 48px at the loosest. Below **760px**
  the panel stops cropping and starts swapping: `board()` wraps the art in a `<picture>` whose
  `(max-width: 760px)` source is `slide.imgM`, a second 1400×700 file per slide that is the same scene at
  2:1 with its top and bottom kept. The 3:1 file sliced to a phone's band is what left only the
  appliances in view, and a flat message zone cannot be trimmed the way a photograph can, so the phone
  gets its own whole picture rather than a slice of the wide one. It bleeds to the panel's edges with
  `width: 100%; height: auto; aspect-ratio: 2 / 1` and there is no seam to hide, because the tone class
  is painted from the flat end of that very file (`#f7a214` measured at 248,163,21) — the words sit
  underneath on the same colour, and the panel measures 348×325 at a 390px viewport. Three of the four
  lines go at that width — `slide-kicker`, `slide-line`, `slide-pill` are `display: none` — because the
  headline is the offer there and the strip has to stay the wider thing on the panel. `.slide-copy`
  becomes `position: relative` with `inset: auto` (the base rule's `top: 50%` is what pushed it off the
  panel the first time this was tried) so it still rides above the whole-panel `.slide-hit`: tapping the
  picture goes where the button goes, and the button keeps its own 44px row for a thumb. The copy's
  bottom padding is 38px because the dot pill is 21px tall sitting 13px off the panel, so that is its
  height plus four pixels of air; measured clearance from the button to the pill is 4px at 320 and 390.
  The three artworks are `market/img/carousel-*.jpg` with their `-m` siblings (generated at 1792×1024,
  then cropped to 1600×533 through a per-picture window — `top` 160, 110 and 90 — picked by looking at
  each one so no face is cut by the shorter band; the mobile pair keeps the full height of the same
  window. Deliberately containing no text, and their flat left zones — 44%, 54% and 53% of the width,
  measured off the pixels — are what the copy column is sized against.) The dots ride a dark pill centred under the panel — the
  current one stretched to a 20px capsule in `--accent`, the others white at 55% — and there are no
  arrows: the track moves by whole slides through scroll-snap and the dots already say how many there
  are. No slide promises a discount or a price, because none can: no money moves through the board.
  The listing
  cards read `images` from the row. A real seller's pictures go to the `item_images` bucket under
  `market/<vendor id>/` through `js/upload.js`; the two demo shops' photos are static files in
  `market/img/listings/` instead, wired in by `migrations/017_demo_listing_photos.sql`, because
  those rows were created as data and have no seller session behind them.
  **Hover is one rule: the word or glyph turns `--accent-ink`.** No grey wash arriving under a row, no
  border gaining weight, no underline appearing, no card lifting. Controls that are already an amber
  fill deepen to `--accent-2` and keep their `--on-accent` ink, since amber on amber cannot be read.
  Two things break the rule on purpose: **signing out** turns `--warn` (the one destructive action on
  the board should not be decorative), and `.sub-fly-all` stays a filled button because it is the
  panel's own primary door. Note the specificity trap when extending this: `.listing-price` and
  `.listing-meta` carry their **own** `color`, so an inherited hover cannot move them — those two are
  named explicitly (`.listing:hover .listing-price`) and each needs its own `transition: color`.
  Every scrollable surface on the platform draws **the same scrollbar**: 10px wide, a transparent
  track, and a fully round thumb built from a 3px transparent border plus `background-clip:
  content-box`, so the visible bar is thin but the hit area is not. It is set once per stylesheet —
  `market.css` on `--rule-2`, `css/global.css` on a new `--scroll-thumb` (which flips with
  `.dark-mode`), `landing/landing.css` on the clay shadow — because a token per surface is the only
  way a dark theme keeps a dark gutter. The thumb takes the accent on hover. `.carousel-track`,
  `.find-hot` and the category tabs hide theirs: those swipe, they do not scroll a document.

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

Five scripts in the repo root's `tools/` folder, run with plain `node` (no install step). They
catch the mistakes that are invisible when you open a file in a browser.

| Command | What it answers |
|---|---|
| `node tools/check-links.mjs` | does every `href`/`src` in the HTML and JS point at a file that exists |
| `node tools/check-order.mjs` | does any CSS rule silently override an earlier one it should not |
| `node tools/check-tokens.mjs` | does every `var(--x)` name a custom property that is defined somewhere |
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
| Supabase → SQL Editor | run `migrations/017_demo_listing_photos.sql` **after** this batch deploys | the two demo shops' listings point at `/market/img/listings/*.jpg`, which only exists once the files are served; run early and the cards simply show the shop's initials |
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
