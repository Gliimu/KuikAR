# Deploying KuikAR

The frontend is static files served by a Cloudflare Worker; the backend stays on Render
and Supabase stays where it is. Nothing here needs a build step.

For the working arrangement around this product — how a machine change is done, what is deliberately
never committed, how commits and pushes are handled, and what the owner wants — see
[`handoff.md`](handoff.md) beside this file.

## Frontend

Several looks live in this folder, deliberately:

- `system/frontend/landing/` is the **claymorphism** marketing page at `kuikar.com` —
  soft, rounded, lit from one corner.
- `system/frontend/market/` is the **marketplace** at `shop.kuikar.com` — hairline rules,
  one amber accent, soft 6/10/14px corners (`--r-sm`/`--r`/`--r-2`), no shadows, gradients
  or grain. The accent is **two tokens, not one**: `--accent` is the marigold fill (`#f5a623`)
  and `--accent-ink` is the readable amber (`#b45309`, lighter at night) for anything a person has
  to read — a word, a border, an outline. White on `#f5a623` measures 2.03:1, so a single accent
  token forces either an unreadable button or an unreadable label. `--on-accent` is the near-black
  ink that sits on the fill. `--warn` was pulled redder (`#9b3220`) at the same time so a warning
  still reads as something other than the brand. The one surface that is not flat paper is the **top bar**,
  which is **the opposite paper to the board, held as glass**: `--head-bg` is
  `rgba(14, 17, 16, .82)` by day under `backdrop-filter: blur(18px) saturate(1.4)` and
  `rgba(255, 255, 255, .82)` at night under `saturate(1.6)`, so the board scrolls away behind it, and an
  `@supports` block drops the bar to the opaque `--head-tint` (`#0e1110` / `#ffffff`) where a browser
  cannot blur. The `--head-*` tokens carry it —
  `--head-tint`, `--head-bg`, `--head-blur`, `--head-ink`, `--head-ink-2`, `--head-line`,
  `--head-sep`, `--head-accent` and nothing else: there is no field and no bordered control on the bar —
  the two switches it carries (`Categories`, `Filter`) are frameless like everything else up there, and the
  only fill is the `.btn-count` badge the filter wears when filters are in force. **The night block
  redeclares all eight**, because a bar
  that inverts has to say so twice. (It spent one pass as a fixed amber band in both themes on the argument
  that a header which changes hue with a switch is a different brand twice a day; the user asked for the
  inversion back, so treat *the bar flips against the page* as the standing rule and re-measure both sides
  whenever a control moves onto it. On a phone the bar is a bottom nav and the blur is gone — see the
  `headFind()` passage — so both bands are the solid `--head-tint`, which is the darkest/lightest surface
  the ratios above were already measured against a step further.) Day ink is `--head-ink` `#f4f2ec`, measured on the lightest the glass
  ever gets (82% of `#0e1110` over a white photograph, composite `#393c3b`): **9.96:1**, with
  `--head-ink-2` at 6.05:1 and the bar's amber at 5.50:1. Night ink is `#191d1c` on 82% white over the night
  card (composite `#d6d6d6`): **11.71:1**, quieter ink 4.65:1, and because the page's `--accent-ink` is only
  3.46:1 there, `--head-accent` — the colour a control turns when you arrive on it — is its own token:
  **`#f5a623` by day, `#96400a` by night**. White on the amber fill is 2.03:1, which is why the fill never
  carries white text anywhere on the board. The mark keeps the
  treatment: `.topbar .mark-tile` takes `--head-ink` and `.topbar .mark-arrow` takes `--head-tint`, so
  it is a warm-white tile with dark chevrons by day and the reverse at night. `home.html`'s
  `meta name=theme-color` starts at the day value and `setTheme()` publishes `--head-tint`, read from the
  token rather than repeated, because a phone's own chrome cannot be translucent.
  Source Serif 4 sets headings and prices; the interface itself runs on the system
  sans stack. It also has a **night mode**: a Day/Night pair inside the account panel writes
  `data-theme` on `<html>`, and `market.css` answers with a second set of the same colour tokens.
  The switch used to sit on the bar as its own glyph; it moved into the panel because the bar's controls
  are all named now, and one more icon there was one more thing to explain. Because of that,
  **every colour in `market.css` must be a `var(--…)`** — one hard-coded hex and the style is
  wrong in one of the two modes. `home.html` sets the theme from storage in a small inline script
  before the stylesheet loads, so a night reader never sees a white flash. (The campaign tones are the
  one sanctioned exception: `slide-amber`/`slide-teal`/`slide-ink` are literals because the JPEG they
  frame cannot change with the theme, and the panel that carries them is painted the same colour.)
  The bar is **one row**. `.head-row` reads left to right **mark + "KuikAR", then a `.head-find` group of
  `Categories` and `Filter`, then a `.head-nav` group pushed to the end of the row with `margin-left: auto`:
  `Search`, the shortlist bookmark (a phone only — see below) and the account disc**. The two switches came
  back to the bar from under the banner because they are the board's standing furniture rather than part of
  any one list, and they divide themselves with a 1px hairline painted on `* + *::before` (not a border: a
  border would sit against the neighbour's own border and read as a thick edge, and the first item would
  draw a line in front of the group). The hairline uses a token of its own, `--head-sep`, stronger than
  `--head-line`, because the bar's edge colour divides nothing you can press — the same device the phone
  group uses between its glyphs. The word is `--fs-20` at weight 700 in `--font-display`, and it is **the
  one thing on the bar that answers no hover**: `.brand:hover` restates `--head-ink` rather than the accent,
  because it is the way home and not a control, and a name that turns amber every time a mouse crosses it
  makes the whole row look pressable.
  `show-search` opens `findModal()` as a **dialog in the middle of the page**: a scrim
  over the board and, centred in it, the field with its labelled `Search` button (`.search-go`) and
  the trending row (`.find-hot`, the five busiest departments from `getPopularCategories()`). It used
  to slide down as a row attached to the bar, which put the only thing a buyer types into inside a
  blurred strip and made the bar two rows tall on every page. The field **keeps its radius at every
  state** — it was square while focused for one pass, and that read as a different object in the
  middle of a board that is rounded everywhere rather than as an invitation to type. Like the other
  two panels it is painted into a host appended to
  `document.body`, never into the bar, for the same containing-block reason as `.region-host`.
  The always-visible search row and the `Sell` chip were both removed from the bar on purpose: a sticky
  bar that is two rows tall on every page buys height nobody uses, and a shop cannot be opened from the
  bar of a board whose sign-in path already says so — "Open a shop" now sits in the account panel.
  `Account` is **a face and a caret, with no word at all**: `.avatar-btn` is a transparent flex row
  holding `.avatar-disc` — a 38px circle on a phone, 34px above it, in `--head-ink` wearing the shop's
  initials (or the person glyph before a shop exists) in `--head-tint`, the same pair the mark wears — and
  `.avatar-caret`, a
  15px chevron beside it, which is what tells you a menu is coming rather than a page. The whole button
  is 52px wide where the labelled version needed up to 12rem, which is what leaves room for the name and
  the other two glyphs in the phone's bottom nav. The shop's full name went to `aria-label` and `title`, which is
  where a name like "Mama Nkechi Natural Hair & Beauty Supplies" always belonged; three letters of it say
  the same thing as the whole name did in half the room. Nothing on the board moves, so an open menu is
  marked with a 2px ring around the disc rather than a flipped caret.
  Below **760px** the bar changes ends. `.topbar` becomes `position: fixed; bottom: 0` and keeps only the
  name and the three glyphs — the group's `.btn-label` words are hidden there, because four captions under
  four icons is how a bottom nav reads as furniture rather than as a sentence, and each control keeps its
  `aria-label` (and the bookmark keeps its `title`) for anyone who needs the word. `backdrop-filter` is
  switched off at this width for a hard reason rather than a taste one: a blurred ancestor is the
  containing block a fixed panel is measured against, and the switches have to be pinned to the
  viewport's **top** edge, which they cannot be from inside a bar that blurs. So both bands take the solid
  `--head-tint` — the same colour the `@supports` fallback already uses, and a step *further* from the ink
  than the glass, so every ratio above improves — and `headFind()`'s `.head-find` becomes
  `position: fixed; top: 0`, full width, centred, with its own `--head-line` edge and both of its words.
  `measureHead()` in `js/main.js` observes **both** bands with one `ResizeObserver` and writes them to
  `--head-h` (the nav) and `--find-h` (the strip); `body` is padded by the strip at the top and by the nav
  at the bottom so nothing is permanently behind either, and `.wrap [id]` scroll-margin clears the strip.
  The shell deliberately does **not** ask for `viewport-fit=cover`, so a phone keeps its home-indicator
  strip outside the viewport and `bottom: 0` already lands above it — which is also why no
  `env(safe-area-inset-*)` appears anywhere in the bar. Adding cover to buy a full-bleed nav would push
  every overlay (drawer, sheet, modal, panel) under the notch, which is a worse trade for one band.
  `.acct` flips to `bottom: calc(100% + 8px)` and opens upward, `max-height: min(58vh, 380px)`, because the
  only direction the screen has left for it is up. `.cart-fab` is `display: none` here and the bookmark in
  the nav is `display: none` above it — one door each, so no destination is ever walked through twice in one
  tab order, and the count badge rides whichever one is showing. Controls take `height: 44px` and the disc
  38px, which is a real box rather than a `::after` hit area, and at **≤360px** only the mark and the word
  give anything (the disc keeps its size, because a thumb does not shrink with the screen). Measured: the
  nav's bottom edge on the viewport's bottom edge and the strip's top edge on the viewport's top edge at
  320, 390 and 504 with `0` page overflow at all three, and both bands still solid white with `#191d1c`
  ink at night.
  The account panel is a **sibling** of the group, positioned by the bar rather than by the button that
  opens it, because a panel anchored to a control that has scrolled out of sight is a panel off-screen.
  Its `Lights` row (Day / Night, `aria-pressed`) repaints the page, the `theme-color` meta and the
  favicon without closing the panel — and the bar itself is the most visible thing that changes, because
  it flips to the other paper underneath the new mode.
  `headFind()` in `js/views/parts.js` paints **the two switches that change what the board is showing**, as
  the `.head-find` group inside the bar: `Categories` first (it opens the department drawer, so it keeps the
  first place in reading order), then `Filter`, both frameless `icon-btn` in the bar's own ink and both
  `flex: none`, with the `--head-sep` hairline between them. There is **no search field here or under the
  banner any more**: the bar's `Search` switch and the modal it opens are the one way in. `setOpen()`
  resolves its toggle with `root.querySelector()` where `root` spans the page container rather than the
  bar, so a switch opens its panel wherever it has been put — which is also why a switch must exist
  **exactly once**: only the first node it finds gets `aria-expanded` written, so the pair is moved between
  the bar and the phone's top strip with CSS rather than duplicated.
  Because they are in the bar, they are now on **every** route, including a shop's own page and a listing,
  whose listings come from `getShop()` and honour no filter parameters. That is paid for rather than
  pretended away: `setParam()` sends a non-board page to `/search` the moment a filter is chosen, exactly as
  tapping a location on Jiji does, so a switch on `/shop/…` is a door to the results rather than a control
  that does nothing. `Filter` carries a `.btn-count` badge with the number of filters the page is honouring —
  the one fill on the bar (`--on-accent` on the amber is 8.46:1, and the fill holds its own edge against
  either paper). `/` opens the dialog and puts the caret in the field. A `?q=`
  in the address no longer opens it — a shared search link should show the results, not a box.
  Both bands are measured, not guessed, and `--head-h` — which everything pinned beneath the bar clears
  itself by — is written by a `ResizeObserver` rather than measured once.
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
  - **`show-account`** paints `accountMenu()`, a single-column panel holding the shop's own
    work — or, for a visitor, the two doors to a shop — and whose foot is
    one quiet line reading `region · English · ₦`: a summary of where you are, not a door. Support is
    not listed here; the footer already carries it. It is the last
    child of `.head-row`, right after the button that opens it, so a keyboard reaches it in order, but
    positioned by the bar and opened below it, on `--paper` rather than glass because it holds sentences.
    Only things this board really does are listed: there is no order to track and nothing to refund.
    Two rows that were pure duplication have been dropped: `Browse everything on the board` (the bar's
    Search switch already is that door) and `Your shortlist` (the round
    bookmark tab is on every page, including this one's own `/shortlist`). The filter sheet left the
    panel a while ago: a buyer who has just opened the account panel is thinking about their own
    business, not about narrowing the board, so `Categories` and `Filter` stay on the bar instead.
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
  cards, the device settings, an FAQ and a report-a-shop route, reached from the account panel's Help
  column and from the page footer. The round button that used to float bottom-right was that Support
  link; it is now **`cartFab()`**, the shortlist, and since the panel's own shortlist row went, it is
  the only way there.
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
  The front page **carousel** is a printed campaign banner and nothing else: one picture per slide, with
  the words already inside the artwork. `board()` emits a whole-panel `<a class="slide-link">` wrapping a
  `<picture>` — there is no text layer, so nothing has to be re-laid out at a new measure. What it does
  carry is **two files per slide**: a 3:1 `carousel-<tone>.jpg` and a 2:1 `carousel-<tone>-m.jpg` behind
  a `(max-width: 760px)` source. That is the one honest way to make the strip taller on a phone: the
  headline sits at the left edge of the art, so a 2:1 window cut from a 3:1 file with `object-fit: cover`
  discards the outer quarter of each side and the campaign's first word with it. Both files are flat
  colour behind the type, so the extra height costs nothing to draw. `js/views/home.js` keeps `tone`,
  `href`, `img`, `imgM` and `alt` in `SLIDES`, and the `tone` class (`slide-amber` /
  `slide-teal` / `slide-ink`) supplies the single `--slide-a` the panel is painted with while the image
  carries its own flat end. `alt` names both the offer and the picture, since the words are now
  unreachable to a reader who cannot see them. `.slide-art` is `width: 100%; height: auto` with
  `aspect-ratio: 2 / 1` restated under that query, because the `width`/`height` attributes the markup has
  to carry for the picture that is *not* showing would otherwise hold the box at 3:1 and stretch the
  taller file into it.
  The desktop files are **1600×533**; the mobile ones are **1400×700**. The type is baked with sharp,
  drawing SVG `<text>` in the interface sans (`Segoe UI`, weight 800, tracking −0.02em) over the flat end
  of each artwork, and the size is solved per file rather than guessed: a line is rendered at 100px and
  its ink width measured, then scaled so the longest line lands inside the flat zone at 98%. Desktop
  zones are 44%, 54% and 53% of the width, giving 90, 112 and 89 art pixels; the mobile files keep the
  same two groups of words in zones of 611, 708 and 743px, giving 76, 97 and 76. Either way, at a 360px
  viewport the headline scales to about 18 CSS px — the size the page itself uses for a heading — so the
  strip needs no mobile typographic special case. It also fixes the copy: only a short two-group line
  reaches that size inside a flat zone, which is why the slides read as posters ("Rent space free on the
  board") rather than as paragraphs. Contrast is checked on the flattened JPEG, not assumed: 7.9:1 amber,
  7.4:1 teal, 17.2:1 charcoal against their own backgrounds.
  The result, measured in a browser: at 390px the band is **348×174** where the 3:1 file made it 348×116
  — exactly half as deep again — and at 1280px it is still 1028×342 from the wide file, with
  `naturalWidth` proving which of the two the browser picked. `.carousel-nav` lifts one pixel under that
  query because the art now runs to the panel's own bottom edge. The dots ride a dark pill centred under
  the panel — the current one stretched to a 20px capsule in `--accent`, the others white at 55% — and
  there are no arrows: the track moves by whole slides through scroll-snap and the dots already say how
  many there are. No slide promises a discount or a price, because none can: no money moves through the
  board.
  The listing
  cards read `images` from the row, and a seller's pictures go to the `item_images` bucket under
  `market/<vendor id>/` through `js/upload.js`. **2026-12-18: the board stopped being padded out.**
  The two shops KuikAR fabricated for it — 14 listings, the two shortlist rows pointing at them,
  and the two `@shop.kuikar.com` logins they were created with — were deleted from the
  live database, and the baked photos those listings used were removed from the repo along with the
  folder that held them, `market/img/listings/`. `migrations/017_demo_listing_photos.sql` stays in
  `migrations/` unread: that folder is history, and rewriting an applied file would break the
  checksum ledger `tools/db.mjs` keeps, so the file was deliberately left alone.
  **`marketplace_vendors.is_demo` (migration 021) is still the flag**, because the job board seeds
  example companies too and `jobs/js/api.js` reads the same column off `job_employers`. Where a row
  carries it, the approval pill becomes *Example shop*, the listing flag *Example*, and a listing's
  enquiry form is swapped for a card that says nobody is selling. The word is `Example`, not
  `Demo`: a buyer who cannot guess what made the row amber will not trust the next row either. On a
  listing page the report door is a quiet text button in `.listing-actions` — same family as
  `.share-btn`, and deliberately not a `.btn ghost`, which in the card body has to read as "nothing
  is for sale here" — and one delegated listener in `main.js` builds the sheet lazily and keeps it
  between routes, since it has no data of its own to fetch. The sheet is the tall kind: its foot is
  `position: sticky` inside the panel, which needs the form to be a flex column, because a grid
  traps each item in its own cell and a stuck footer would have nowhere to travel. A board read that
  fails goes through `readError()` in `views/parts.js`, which swaps a Postgres sentence
  ("column marketplace_vendors_1.is_demo does not exist") for the plain one and logs the real text to
  the console: a stranger on the board is told the listings could not be loaded, not which column is
  missing.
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
- `system/frontend/jobs/` is the **job board** (`jobs.kuikar.com` — the code is complete, the
  hostname is not yet attached). It is deliberately *not* a fourth design system: `home.html` loads
  `../market/fonts.css` and `../market/market.css` before its own `jobs.css`, and its modules import
  `/market/js/format.js`, `prefs.js`, `icons.js`, `shortlist.js`, `nav.js` and `views/parts.js` by
  absolute path. Because the Worker serves one tree, that URL is the same module instance on both
  hosts, so a bookmark, a currency preference or an error sentence is written once and cannot drift.
  **`jobs.css` therefore adds only what a vacancy needs and nothing else**: `.jp-row` (a list line
  rather than a product card — a job has no photograph to lead with), `.jobs-hero` (set in type, since
  a picture of a stranger on a board whose whole promise is that the companies were read by a person
  would be a lie), and `.head-tag`. It introduces no colour token of its own; a `var(--…)` that
  `market.css` does not define is a bug, which is why `tools/check-tokens.mjs` audits both trees
  together and `tools/check-order.mjs` lists the market sheet as a dependency of the jobs sheet — a
  collision between the two is a real override, not a typo.
  Two things a reused component does *not* absorb: **storage is per origin**, so the theme key is
  `jobs-theme` rather than the market's `market-prefs` (a reader who runs a dark board and a light shop
  is not confused), and an overlay's open state still lives on `<html>` as
  `show-drawer`/`show-account`/`show-region`/`show-search`/`show-report`, because the panels are painted
  on the body and positioned against the viewport. The shared report sheet is one implementation in
  `market/js/views/parts.js` with a subject slot, so the jobs page passes a posting rather than a
  listing into it. On the data side, every write goes through the rate-limited, honeypot-guarded
  `/api/jobs/*` routes in `server.js` rather than to PostgREST directly: `job_applications` has **no
  INSERT policy at all**, so an applicant cannot be written by anyone but the backend. The board's own
  query has since been run against the live schema (migration `022_job_board.sql` applied, verified
  2026-12-07): the 14 categories read back and the four seeded vacancies return with the `job_employers`
  embed, the `is_demo` flag and a `salary_period` on each, so the shapes the fixtures copied were the
  right ones. **The views themselves are still unrendered against real rows** — `jobs.kuikar.com` has no
  DNS record or certificate yet, so nothing can open the page. That is the Cloudflare row below.
- `system/frontend/legal/` is **the one copy of the company's rules**: `terms.html`, `privacy.html` and
  `contact.html`, served at `kuikar.com/terms`, `/privacy` and `/contact`. They are plain HTML with one
  stylesheet (`legal.css`) and no framework, because a legal page has to open on a phone with a dead session,
  a slow connection and a reader who is not signed in to anything. `terms.html` and `privacy.html` carry no
  script at all. `contact.html` loads `legal.js`, the only module in the folder, and it exists for one job:
  post the form to the same rate-limited `/api/queries` endpoint the marketplace's help page uses, so a
  message from a person with no account lands in the same console queue as a message from a shop owner.
  The two long documents share the skeleton — a kicker, a one-line summary of who the document speaks to,
  a wrapping row of `#anchor` chips, then `section[id]` blocks — and the chips wrap rather than scroll
  because thirteen of them cannot fit one line at 360px and a sideways strip on a legal page reads as an ad.

Do not "unify" them. A board of other people's goods has to read as a ledger, not a toy, so
`market.css` shares no class names or tokens with the landing page's clay styles. The business
app (`js/`, `css/`) keeps the clay vocabulary it was built with. The jobs board is the exception by
design: it is the same ledger, for other people's vacancies, and re-deriving it would mean two places
to fix every trust sentence.

### One copy of the rules

Six products cannot each hold their own terms, or the company ends up with six documents that disagree. So the
rules are **documents at the apex, not pages inside an app**, and every product links to them:

- `worker.js` maps `/terms`, `/privacy` and `/contact` to the `/legal/…` files, but only on `kuikar.com`
  (`LANDING_DOCS`). On every other host those two legal paths answer a **301 to the apex** (`MOVED_TO_APEX`),
  because a `terms` URL that lands on a shell with nothing in it is a dead end for the person who most needs
  to read it.
- `js/router.js` keeps the same two names in `CANONICAL_PAGES` and redirects before it looks at a session, so a
  hash bookmark (`pos.kuikar.com/#terms`) still arrives at the current wording. `js/layouts/footer.js` prints the
  two links itself, ahead of whatever pages the console holds, so the app's footer cannot lose them and cannot
  gain a second copy: a console row still titled *Terms of Usage* changes nothing a customer reads.
- `#terms` and `#privacy` are gone from the app's route table, and the old `billingCard()` is gone from
  `js/views/pages.js` with them. **A page a role may not open is refused by `js/utils/access.js`, and a
  document at kuikar.com is not a route at all** — that is the cheaper answer for text nobody edits from a phone.
- The split is by how often a line changes. The **figures** a bill is made of are read from `/api/pricing` and
  printed on the Usage page (`ratesCard()` in `js/views/payments.js`) because the owner sets them in the console
  and they move; the **rules** those figures run on are written in `legal/terms.html` under `#pricing`, which
  sends the reader back to the Usage page for amounts. Each side says so, and neither repeats the other.
- Nothing in the app or on any board advertises `support@kuikar.com` any more. That address has no MX record,
  so a page pointing at it invites a customer to send a message into nothing. The intake is the form at
  `kuikar.com/contact`; the mailbox stays on the owner's list in *Things that remember the old address* until
  Email Routing exists, and only then should an address be printed anywhere.

### Who may open what

`js/utils/access.js` holds one table — `PAGE_ROLES` — of which of the three roles
(`manager`, `admin`, `pos_attendant`) may open a page. Two things read it:
`getSidebar()` builds its links from it, and the router refuses a page that is not in
it for the signed-in role. That pair is the point: a page a role is not shown is a page
that role cannot reach by typing the address, so the menu is a summary of the rule rather
than the rule itself. An unlisted page (`#terms`, `#support`, `#profile`, anything a
business has not bought) is open to everyone signed in, and a platform admin is exempt
from the whole table — they answer to no business role.

The current split, and why:

| Page | manager | admin | attendant |
| --- | --- | --- | --- |
| Analytics, Inventory, Usage | yes | yes | no |
| Management | yes | **no** | no |
| POS, Forum, Port, Settings | yes | yes | yes |
| Support | yes | yes | **no** |

**Support is the manager's and the admin's desk.** An attendant with a problem takes it to
the person who runs the business, who sees the whole conversation in the console. The page
is still open to somebody with no session at all — the router only asks `PAGE_ROLES` for a
role it has, so a visitor at `/support` reaches the "send us a message" form exactly as
before. That form is also on the sign-in card and at `kuikar.com/contact`, and because a
signed-out writer has no session to read an identity from, it asks for the username and the
business by name; `POST /api/queries` matches a four-digit code, a slug or a name against
`organizations` and files the message under that business, keeping what was typed when
nothing matches. Migration `032` stores those two answers and a copy of the sender's profile
picture, which the console reads back as the sender's face.

The top bar's own menu follows the same split: Profile and Settings and Sign out for
everyone, and the doors to the other boards — this business's shop, its job board, Market,
Jobs, the shops directory — only for the roles that run the business. A signed-out visitor
keeps them, since for them those doors are the way out of the terminal.

**Management is the manager's.** The roster, the named roles, the departments and the item
categories are the owner's decisions, not a senior cashier's, so `#team` is gated to
`manager` in the table, the member endpoints in `backend/server.js` check `isOwner()`
(`role === 'manager'`) instead of `isManager()` (which also admits an admin), and
migration `020` narrows `org_options` writes and other people's `profiles` rows to the
manager. `isManager()` still governs billing lookups — an admin may read whose bill is
open, they may not change who is on the team.

Migration `020` is what makes the rest of the table true rather than cosmetic: items may
be read by anyone in the business (the till cannot sell a list it cannot read) but only a
manager or an admin may add, reprice or delete one, and the sales ledger is readable by
those two roles only. A sale is still *written* by whoever stands at the till.

One consequence is worth knowing: while a bill is unpaid the till, Port and the Forum
close, and the router sends a manager or admin to Usage to settle it but an attendant to
their Profile page with the reason — the bill is not theirs to look at, and bouncing them
into a page they cannot use would only invite a redirect loop.

### One account across every tool

A person's `<username>@kuikar.com` login (the buyer account, with its row in
`kuikar_accounts`) now opens every product:

- **The hub** is `kuikar.com/account`. It lists the market as a buyer and every business
  the person owns, starts new businesses, and carries the Preferences card.
- **POS** — the business field on `#login` may be left empty; the form then signs in as
  the personal account, reads `GET /api/account/overview`, and either enters the only
  business straight away or shows a "Which business?" picker.
- **Market** — the sign-in sheet has the account door; the account drop lists each owned
  shop as *Open &lt;shop&gt;*. A signed-in visitor to `/start-selling` opens a shop with
  that same login and is never asked for a username and password again:
  `POST /api/account/shop` creates an account-owned shop (`marketplace_vendors.user_id` is
  the person's auth user, `business_id` is null), `POST /api/account/business/:id/shop`
  attaches one to a chosen owned business, and `currentVendor()` plus the 015 vendor
  policies read both under the personal session. The original username/password form
  stays for visitors who are not signed in. A pending shop sees "Your shop is with us"
  with its address and may fill in `/dashboard/shop` (details and logo) before approval;
  listings unlock when the shop is approved. `resolve-shop` answers the account handle
  (`@kuikar.com`) for these shops, so the "I am selling" door works with it too.
- **Jobs** — the sign-in page keeps the company door and adds "Or use your KuikAR
  account", which lists each owned company.

None of these swaps the session by hand. `POST /api/account/open` checks ownership with
the caller's token and answers a one-time magic link
(`https://{pos|shop|jobs}.kuikar.com…/#sso=<hashed_token>`); the product redeems it with
`verifyOtp` before its router runs, so the product's session still belongs to the
business's own login. The staff door is unchanged: a member without a personal account
types the business handle and username exactly as before, and `@pos.kuikar.com` handles
never appear in any picker.

**Preferences.** Theme, language, currency and region are stored on the account row in
`kuikar_accounts.preferences` (migration `026`). `GET`/`PUT /api/account/prefs` accept
either the person's own token or a business login, which is mapped back to its owner
through `kuikar_businesses.auth_user_id` — so a POS session can read and write the same
choices the hub shows. Writes are limited to 60 per 10 minutes per address. Until `026`
is pasted the GET answers `{stored:false}`, the PUT answers `503`, and every product
keeps its existing device-local key: the account choice is an overlay on top of
`darkMode`, `market-prefs` and `jobs-theme`, never a replacement.

### A shop opens at once; the first post needs an identity check

`kuikar_accounts.avatar_url` (`027`) is the one picture a person uploads on
`kuikar.com/account`; it is stored in the `avatars` folder of the `item_images`
bucket under `avatars/<uid>/`, written straight from the browser, and the hub shows it
beside the name the moment it is saved. The market bar wears the same picture in place
of the initials.

Neither a shop nor a company waits for approval any more. All five creation paths write
`status: 'approved'`, and the board shows the result with a `New shop` / `New company`
label (`identity_status` is `none`) until a check passes. The check is asked for exactly
once, at the first listing or the first vacancy: `/dashboard/verify` on either board
takes the legal name, a NIN, a driver's licence or an international passport, a
document photograph and a selfie taken in the browser. A NIN goes to the national
record (`POST /api/v1/kyc/nin/verify`); a licence or passport goes to the photo-ID
endpoint (`POST /api/v1/kyc/photoid/verify`), which compares the selfie with the photo
printed on the document. No bank number — no BVN, no card, no PIN — is ever asked for.
The backend holds the photographs in the private `identity_docs` bucket, calls Dojah
with the `AppId` and secret-key headers, and writes `identity_checks` — a table with
RLS on and no policies, so only
the service role reads it. A pass sets `identity_status = 'verified'` and the badge;
a refusal sets `rejected`; an unclear answer leaves `pending` for the console's
**Identity** tab, where a person approves or refuses and can open five-minute signed
links to the document. The hand controls sit on rows the console already had rather than
on an approval page of their own: **Market → Shops** and **Jobs → Companies** list every
business with **All** selected by default, and each row carries **Verify ID** (give the
mark without a submission) or **Remove ID mark** (take it back and decide any live check
as withdrawn), both through `POST /api/admin/identity/subjects/:type/:id` with
`decision: 'verified'` or `'none'`. Every hand decision is written to that board's
moderation log. The document and selfie are deleted from storage once a decision is
written. Because a shop or company now opens `approved`, the default filter has to be
*All* — a *Pending* default is what made a freshly created shop look missing.

The database, not the screen, is the gate: `027` recreates every listing and vacancy
insert policy to require the verified helper, and adds guard triggers so a browser
cannot set `identity_status` on its own row. The frontend card in `/dashboard/new` is
only the explanation. Both session readers (`market/js/session.js`,
`jobs/js/session.js`) keep `identity_status` out of the main select and fall back to
`'unknown'` when the column is absent, so before `027` is pasted the boards still post
under the old policies instead of locking every seller out; once the column exists the
gate is live without another deploy.

`DOJAH_APP_ID` and `DOJAH_SECRET_KEY` belong in the Render environment, typed by the
owner — never in the repo or in chat. Without them the verify form answers "the check is
not switched on yet", and the console's manual pass still works.

### Platform admins share the console without sharing everything

`admin.<domain>` has one gate and now eleven scopes. `platform_admins.permissions`
(migration `028`) is a `text[]` defaulting to `{all}`; `getPlatformAdmin()`,
`adminCan()` and `adminScopeForPath()` in `backend/server.js` read it once per request
through `app.use('/api/admin', …)` and answer `403` for any path whose scope the row
does not hold. The scope is decided from the URL, so a hidden button is never the gate:
`/market*` needs `market`, `/jobs*` needs `jobs`, `/identity*` needs `identity`,
`/queries*` needs `queries`, `/support*` and `/messages*` need `messages`, `/pages*`
needs `pages`, `/settings*` and `/pricing*` need `pricing`, `/members*` needs `team`,
`/orgs*` needs `companies`, `/admins*` needs `admins`, and anything else needs `all`.
An `all` row passes every check. One path takes a list: `/identity/subjects*` — the hand
decision behind the row buttons — accepts `identity`, `market` or `jobs`, so a moderator
of one board can use its own row without the Identity tab.

The only screen is the **Team** tab's **Platform admins** card — no new page. A full
admin types an existing sign-in address, ticks the sections the person may open, and
`POST /api/admin/admins` looks the address up through `auth.admin.listUsers`, inserts the
row with `added_by`, and answers `404`/`409` for an unknown or already-admin address.
`POST /api/admin/admins/:userId` rewrites the tick list; `POST /api/admin/admins/:userId/delete`
removes it. Three rules hold the door open for the owner: nobody may remove themselves,
the last row holding `all` cannot be demoted or removed, and only an `all` admin may grant
`all` or alter another `all` row. The panel's "Change access" and "Remove" buttons are
conveniences over those endpoints, not the rule.

Before `028` is pasted, every read falls back to the old shape (a row with no
`permissions` counts as `all`), so nobody is locked out by deploying first; the card
instead answers *"Paste migration 028 before adding admins."* Every existing admin stays
a full admin until the owner narrows one by hand.

### The till: who authorises a sale, and whose name is on the slip

`js/views/pos.js` runs one rule at the counter: **nothing is written until the person selling
proves the account is theirs.** `Check out` settles the form first (an empty cart, and the note
that `Others` demands), then opens a password dialog and calls
`supabase.auth.signInWithPassword` with the address of the session already in use — the same call
the sign-in page makes, so no second copy of a password is stored or sent anywhere. A rejected
attempt is only a rejected sign-in: the session, the cart and the total are all still there, so
the attendant corrects the word and continues. `checkout()` returns without saving or printing on
anything other than a match, which is the whole point — a `sales` row cannot appear without someone
having keyed their own password for it. `Cancel`, the backdrop and `Escape` all close it without
selling; the two error wordings a shop actually hits are mapped to plain sentences (*"That is not
your password. Try again."*, and a rate-limit message), and a session that has already expired gets
*"Your sign-in has ended. Please sign in again before selling."* instead of a password box it could
never satisfy.

Two consequences worth knowing before this is touched:

- **Every sale is now also a sign-in.** Supabase has a per-IP ceiling on password sign-ins that a
  project owner can switch on; at a busy counter, one till doing sixty sales an hour is sixty
  sign-ins from one address. If sales start failing with the rate-limit sentence, the ceiling is the
  first thing to check in Supabase → Authentication → Providers → Email → rate limits, and the fix
  belongs there rather than in a remembered "recently verified" window in the browser — a grace
  period is exactly what the requirement rules out.
- **This gate is a confirmation, not a wall.** The attendant's own session can already write to
  `sales` directly, so a person determined to skip the dialog still could. What the check stops is
  the ordinary thing: a till left unlocked, or a sale rung up under a colleague's name.

The name across the top of the slip is its own setting. `js/utils/theme.js` resolves
`brandingOf().receiptName` as **`receipt_name` → `name` → `app_name`**, and `js/utils/print.js` prints
that in both copies; the tab title and sidebar keep `app_name`, and sign-in and the bills keep
`name`. Managers type it on Settings → Branding → *Name printed on receipts* — and on the account
page's **Till and receipts** fold, which writes the same column — beside the address and
phone that already belong to the receipt, and leaving it empty means "print my business name" — which
is what every business did before the column existed, so nothing has to be backfilled.
`receipt_name` arrives with `migrations/018_receipt_name.sql`, and it was added to the 013 branding
guard so a staff admin still cannot change it. Until that migration is applied the column is simply
absent and every receipt prints the business name. Note that the attendant's name is typed on the
Profile page by that member: every value interpolated into the receipt goes through `esc()`,
`attendant_name` and the item names included, because that markup is injected straight into
`#print-area` and then handed to the printer.

One command, from the **repository root** (config: `wrangler.jsonc`, assets:
`system/frontend/`):

```
npx --yes wrangler login     # once, opens the browser to authorise this machine
npx --yes wrangler deploy    # every batch afterwards
```

`name` in `wrangler.jsonc` must equal the Worker's name in the dashboard — if the Worker
was created under another name, rename it there or change that line.

Pushing to `main` also deploys, through the Cloudflare build connected to this repository.
That build must have **no build command** (there is nothing to compile) and runs
`npx wrangler deploy` from the repo root, which is why `wrangler.jsonc` lives at the root
and points down into `system/frontend` rather than sitting beside the frontend.

**If a push does not deploy**, the Cloudflare GitHub App probably cannot see this repository.
It is limited to selected repositories, and a new repo is not added automatically — check
[the installation](https://github.com/settings/installations/180228042) lists `Gliimu/KuikAR`.
The symptom is exact: the Worker's Settings → Builds says *"This project is disconnected from
your Git account"*, GitHub shows no check run on the commit, and the site keeps serving the
last published version. Adding the repository clears it within a minute; nothing else about
the build (root `/`, deploy command, branch `main`) needs changing.

### The installed app: whose icon and name the browser offers

A business's own logo is used in three places, and only two of them were automatic. The tab icon
and the receipt header already follow `logo_url`. The **installed** app — what Chrome shows in its
address bar for *Install …*, and what Windows pins to the taskbar and the Start menu — took its name
and picture from `manifest.webmanifest`, one static KuikAR file shared by every tenant.

`js/utils/theme.js` now builds that manifest per business in `applyBranding()` and points
`<link rel="manifest">` at it, so the app name, the brand colour and the icon all come from the
tenant's row. Three details in there are load-bearing:

- **The blob URL cannot hold relative paths.** A `blob:` address has no folder, so `start_url` and
    `scope` are written out in full from `location.origin` — with the same values the static file
    resolves to, which matters because a browser keys the installed app on them. Give them different
    values and every existing install becomes a *second* app.
- **The stock 192 icon stays in the list** even when a tenant icon exists. If that tenant file ever
    goes missing, the site is still installable instead of quietly dropping out of the browser menu.
- **It only swaps once per change.** `applyBranding` runs on every navigation; the JSON is compared
    first so the link is not rewritten on each one.

`js/utils/appicon.js` is the other half. A company logo is usually a wide banner, and a launcher
crops an app icon to a circle or squircle, so uploading a logo also draws it centred on a 512×512
white square with the artwork kept inside the middle 84% and uploads that as
`org/<id>/app_icon_<timestamp>.png`, stored in `organizations.app_icon_url` (migration **019**).
Settings previews both: the logo as it prints, and the square as Windows will show it.

Two limits to expect, neither of which the code can work around:

- **The sign-in page is still KuikAR.** The business is only known after someone signs in, and
    nothing caches the tenant locally, so the browser has already read the shared manifest by then.
    Branding applies to a signed-in session.
- **A computer that installed the app earlier keeps the icon it grabbed at install time.** Chrome
    re-reads the manifest but does not repaint an existing shortcut; a re-install picks up the
    company's own. New installs get it immediately.

A logo the browser cannot decode (an SVG or HEIC) is not a failure: the logo still saves and prints,
the square is simply skipped, the preview says so, and the desktop keeps the icon it had.

### The till's words, colours and layout are set on the account page (2026-12-17)

`account.kuikar.com` now writes the same `organizations` fields the POS Settings page writes, so a
business can be dressed for its first sale without ever signing into a till. Each business card whose
POS door is open carries a **Till and receipts** fold (`bizTill()` in `account/account.js`) with nine
fields — `name`, `app_name`, `receipt_name`, `address`, `phone`, `primary_color`, `button_color`,
`layout`, `receipt_design` — and the fold's own line reads back what is currently set, so nothing has
to be opened to see it. Saving does not repaint the page: a fold would snap shut on someone still
working through the card, so only the summary, the card's title and the note are rewritten.

The write goes to `POST /api/account/business/:id/till` (`system/backend/server.js`). It has to be a
backend route rather than a direct Supabase update because the session on the hub is the **personal**
account, and the till's row-level security only recognises staff roles on the business. The route
authorises with `ownerAccountFromRequest()` then `ownedBusiness()` (both already there for the brand
and shop routes), drops any key that is not one of those nine columns, and mirrors a changed `name`
into `kuikar_businesses` so the two copies of the name stay one name. `cleanTill()` rejects a colour
that is not `#rrggbb`, rejects a `layout` other than classic/compact and a `receipt_design` other than
classic/minimal, and clamps the text fields to their column lengths; the route allows 40 changes per IP
per ten minutes. No migration is needed — all nine columns already exist (013, 018, 019).

The same page changed the **account password** (`#acc-password-form`), which the hub could not do
before: two new-password boxes, matched in the browser, then `supabase.auth.updateUser`. There is
deliberately no *current password* field because the API call cannot check one — a person who can
already open this page has already signed in. Changing it here does not disturb a till: each business
signs in with its own `<slug>.<user>@pos.kuikar.com` credential.

**Known gap until the POS Settings page goes away:** a **staff** member can only change their own
password from POS Settings, so that page cannot be deleted before the hub (or POS's profile) offers
staff a door of their own. That is task **#369**.

### The paid products opened their own doors (2026-12-19)

Four hosts were given routes in one pass: **`ads.kuikar.com`** (buy views), **`shorten.kuikar.com`**
(the branded tool), **`short.kuikar.com`** (the *link* host) and **`pay.kuikar.com`** (the money page).
The apex addresses already printed in the legal pages (`/ads`, `/shorten`, `/payments`) 301 to their
hosts, so nothing that was quoted had to be re-quoted.

**Checked live at `?v=149` (`fe7a719`), the same hour as the push.** Both deploys are automatic —
Cloudflare built the Worker and Render rebuilt the backend from the push. `ads.`, `shorten.` and `pay.`
resolve and serve their own shells; `kuikar.com/api/ads/rates` answers the real price list, and
`/api/pay/summary`, `/api/pay/history`, `/api/ads/links`, `/api/ads/businesses` each answer
**API-shaped JSON with a 401 sign-in sentence** rather than the app shell — which is the only proof
that a route shipped instead of falling through.

**One host is still missing, and it is a Cloudflare step, not a code one.** `short.kuikar.com` has
**no DNS record at all** (`resolve4` → `ENOTFOUND`, the connection resets), so the links the branded
tool hands out cannot be clicked yet. Three things have to be true before that host is pointed at, in
this order:

1. **Add the hostname to the Worker** in Cloudflare (exact match, no wildcard) — the record and the
   certificate come with it.
2. **`KUIKAR_LINK_SECRET` must exist in the Worker environment** (and, for signing, on the backend).
   `/l/<id>` and `/<code>` are resolved with a *stateless* HMAC signature and no database read — that
   is the only reason a click stays fast — so the key *is* the mechanism. Without it
   `adsIntercepted()` **answers 404 for every short link** rather than signing with a guessed value.
3. **The same value on both edges.** A secret that differs between the Worker and Render is a link that
   one edge signs and the other refuses.

The `SSO_SECRET` rule bites here too: Ads and Pay read the bill through the shared seal, and if the
Worker's value and Render's value differ a handover answers **503** rather than letting anyone through.
That is the failure to look for if a signed-in hub still shows an ad or pay page as signed out.

**A purchase has never been completed on any of these hosts**, in production or test, so nothing here
has moved money; the first real payment is still the owner's verification step (task #261).

Nothing on the links product is priced today: a short link and a branded name both cost nothing to make, and no
backend route charges for one — the owner's decision is that a branded name will be billed **per month** when it is
built, so the figure is written once at the same moment the charge is. The Paystack reference prefix is what separates
kinds of charge — `bil` a bill, `sub` a plan — so a future purchase must get its own prefix rather than
reuse one, because the verification path already reads that prefix back off the transaction.

### Two more products opened their own doors (2026-12-28 and 2026-12-30)

`record.kuikar.com` and `team.kuikar.com` both went from *a brochure at that address* to *the product
itself*, and the two cases are worth keeping apart because only one of them needed Cloudflare.

**Records (2026-12-28, `?v=166`)** was a new hostname: it needed a Worker domain binding first, and the
five switches — `PRODUCT_HOSTS` in `market/js/views/parts.js`, `BUILT_PRODUCTS['/record']`, the two
`LANDING_DOCS`/sitemap removals, and the tile `href` in `landing/product-list.js` — were held until the
DNS existed. **A resolver can lie while a host is genuinely live:** Google's resolver served a cached
`NXDOMAIN` (`Status: 3`) after Cloudflare had already answered the A records, and the address still
served the old brochure. That combination means *attached, awaiting push* — not broken — and the check
that settles it is a forced resolution plus a `server:` header, not one lookup.

**Team (2026-12-30, `?v=170`)** needed no Cloudflare step at all: `team.kuikar.com` was *already* bound to
this Worker, because it was in `PRODUCT_PAGE_HOSTS` as a brochure host. So the release is purely a routing
change inside `worker.js` — a `TEAM_HOSTS` branch that answers a file-less path with `/team/home`, the
hostname removed from `PRODUCT_PAGE_HOSTS`, `/team` added to `BUILT_PRODUCTS`, and `/team` dropped from
`LANDING_DOCS` and the apex sitemap list — plus the same four catalogue switches Records used. **A hostname
that already answers makes it easy to believe a deploy happened: check the byte length or a marker string of
the served page, because the brochure and the roster are both 200s at the same URL.**

The old `system/frontend/products/team.html` is deleted, and the reason is recorded here so nobody restores
it: it described *who is doing what, what changed, and the conversations that keep the work moving*, which is
the POS Forum and Management add-ons, not this. What ships at `team.kuikar.com` is one roster of the people
who work at a business's till, shop and job page, with the role words the products already obey (migration
068, read gates 069, business-login rule 070). It creates no login and bills no member — an invoice counts
`profiles`, and nothing on this table touches that.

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
(`system/frontend/landing/home.html`). `worker.js` recognises those two hostnames and
answers every request with the landing page, except `/assets/` and `/landing/`, which it lets
through so the page can load its own files. It asks the asset layer for **`/landing/home`**,
the extensionless page key, because a request for `landing/home.html` or a directory index
returns a canonicalizing redirect and would move the address bar off `kuikar.com`. Every
reference inside the page is root-absolute, so it renders correctly at the bare apex. **Three paths on the apex are
**not** the landing page: `/terms`, `/privacy` and `/contact` come from `frontend/legal/` (`LANDING_DOCS`), and
`/legal/` and `/assets/` are the folders those documents load their own files from.

**A product that answers on its own host has no brochure at the apex.** On 2026-12-18 the six
`system/frontend/products/*.html` pages written while Market, POS, the shortener, Jobs, Ads and Earn
were still being built were deleted, and every Products tile — the landing hero grid, the clay
header's launcher, the console — now links straight to the host a person would work on. The addresses
themselves were kept and moved at the edge: `BUILT_PRODUCTS` in `worker.js` answers
`kuikar.com/market`, `/pos`, `/shorten`, `/jobs`, `/ads` and `/earn` with a **301 to the product**,
because those URLs are in Google's index, were printed on cards and are written in other people's
notes; a 404 there would be a dead end dressed up as a deleted file. Only the bare path moves
(`builtProduct` trims trailing slashes), so `kuikar.com/market/js/format.js` is still the asset the
apex's own pages import. **A deleted file's own name moves with it** — `brochureMoved()` redirects
`/products/market` and `/products/market.html` to the same host, because the asset layer answers a
missing file with **`index.html` at 200** rather than a 404, and without that the deleted brochure's
address would serve the till's shell under a page's name. `tools/serve.mjs` carries the same map, with a comment
saying so — the preview returns a real 404 for a miss, so it must model the Worker's redirect.
`--apex` answers the ten with the same 301, and the copy strips trailing slashes too, after
the first version matched exactly and disagreed with the Worker on `/market/`. `kuikar.com/robots.txt` and
`/sitemap.xml` are generated by the Worker, so they cannot show a stale list: the sitemap now names
only the apex's own seven paths, and a crawler sent to a 301 learns the new address on its own. One product
is still only *planned* and keeps its brochure (`/delivery`), since that page is the only place it is
explained; `ship.kuikar.com` serves it today. Nav left that list on 2026-12-30: `nav.kuikar.com` resolves and
answers through the Worker, so `/nav` moves to the map like the others and the brochure
`system/frontend/products/nav.html` is deleted with it. Hosts leave that list as a product opens on
them: `pay.kuikar.com` (see the payments section below), `blog.kuikar.com` (see the blog section below),
and `record.kuikar.com`, `team.kuikar.com` and `nav.kuikar.com` (see *Two more products opened their own doors*
above), whose brochure `system/frontend/products/team.html` is deleted on 2026-12-30 — every one of those
files is gone from the repo, which is exactly why `brochureMoved()` exists.

Dashboard: **Workers & Pages → kuikar → Settings → Domains & Routes → Add → Custom Domain**,
once per hostname.

`shop.kuikar.com` is the marketplace (`system/frontend/market/home.html`), attached
2026-12-03 and verified: every extensionless route answers the shell and every file answers its
own content type. Same trick as the landing page: every extensionless path gets the `/market/home`
shell, and a path with a file extension goes to the asset layer, which is how `/market/market.css`
and `/market/js/*.js` load. Marketplace routes never contain a dot, so the rule cannot swallow one.

`jobs.kuikar.com` is the job board (`system/frontend/jobs/home.html`). `JOBS_HOSTS` sends every
extensionless path to the `/jobs/home` shell, the same rule the marketplace uses, and the hostname was
attached and verified live on 2026-12-05.

`account.kuikar.com` is the account hub (`system/frontend/account/home.html`) — the one page holding a
person's own details, every business they own and every setting that belongs to the account rather than
to a product. `ACCOUNT_HOSTS` serves the hub for any path on it, letting through only the folders its
scripts import (`/account/`, `/landing/`, `/assets/`, `/market/js/`, `/js/utils/` and the two
`/js/config/` files), and every response carries `X-Robots-Tag: noindex` on top of the page's own meta
tag because the sections are drawn by script. `kuikar.com/account` is no longer the page: it answers
`301 → https://account.kuikar.com/`, and a fragment survives that redirect, so an old bookmark of
`kuikar.com/account#recover` still reaches the recovery form. The apex's `robots.txt` therefore no
longer disallows `/account` — a disallowed path never shows its redirect. The sign-in itself needed no
new setting anywhere: the shared cookie is scoped to `.kuikar.com`, the API's origin check already
accepts any `*.kuikar.com` host, and Supabase answers with `Access-Control-Allow-Origin: *`, which was
probed against the new hostname before the move.

`pay.kuikar.com` is the money page (`system/frontend/pay/home.html`) — every business on the signed-in
person's account, what each owes, when it is due, the shop plan and what has been paid. It is private in the
same three ways the hub is: `PAY_HOSTS` disallows it in `robots.txt`, answers any non-file path with the shell
carrying `X-Robots-Tag: noindex`, and keeps it out of the sitemap, because a page only ever speaks about its
own reader's money. `kuikar.com/payments` now `301`s to it through `BUILT_PRODUCTS`, like the six brochures
deleted before it. **No Cloudflare step is needed**: the hostname was already attached to this Worker while it
served the brochure, so the new routing goes live with the Worker deploy alone.

`blog.kuikar.com` is one host doing two jobs, and the address itself says which: the root is the writer
(`system/frontend/blog/home.html`), one word is that business's page as its customers read it
(`feed.html`), two words are one post on it (`post.html`). `BLOG_HOSTS` picks the shell from the word count
before anything else, and a path with a file extension still goes to the asset layer, which is how
`/blog/feed.js`, `/market/market.css` and `/assets/platform-blog.png` load. The edge chooses the document
from the URL alone so a customer following `blog.kuikar.com/gliimu-merch/price-list` gets the right shell
before any script runs — which is the whole reason the product has a host instead of a path on the hub.
**No Cloudflare step is needed here either:** the hostname was attached to this Worker while it served the
brochure, so deleting its `PRODUCT_PAGE_HOSTS` entry and adding the new branch went live with a Worker deploy
alone. Both sides of that were measured: **before** the push the host answered `200` with the 4,065-byte
brochure and `kuikar.com/api/blog/page/gliimu-merch` answered Express's `Cannot GET`; **after** `0cf729f` the
root answers `200` with the 9,667-byte writer, `/<business>` with the 3,322-byte feed shell and
`/<business>/<word>` with the 4,250-byte post shell, and the API returns real JSON from the new tables.
`kuikar.com/blog` and `kuikar.com/products/blog.html` both `301` to the host, and the apex sitemap fell to
eight paths.

Crawling on this host is deliberately uneven. The writer is a door, so `blog/home.html` carries
`<meta name="robots" content="noindex">` instead of a canonical, and the host's sitemap names nothing — the
Worker cannot know which business words exist, and a list holding only the sign-in page is worse than an
empty one. `robots.txt` still says `Allow: /` for it (the fall-through arm), because a reader's page is the
thing worth finding and a crawler has to be able to reach the writer to read its own `noindex`. Each reader's
shell then rewrites `rel=canonical`, `og:url`, `og:title`, `og:description` and `og:image` once the word is
resolved (`blog/feed.js:91`, `blog/post.js:111`), so three files serve an unlimited number of addresses
without three pages ever claiming to be the same one.

**`/robots.txt` and `/sitemap.xml` are answered by the Worker, not by files in `frontend/`.** They
cannot be files, because on every host an unmatched path deliberately returns a *page* — so a
crawler asking for robots.txt would be handed an HTML document with a 200, which reads as a site
with no rules and gets reported as a soft 404. `admin.kuikar.com` is disallowed in both files and
every response from it carries `X-Robots-Tag: noindex`: the console's sign-in screen is the same
public shell as the app, and a search result that names it is an invitation to try passwords
against it. `www.kuikar.com` is served but never named — the sitemap and the page's own
`rel=canonical` both speak of the apex, so the two hosts do not compete as duplicate content.

Because `run_worker_first` is on, **every** request now runs the Worker before the files are
served — including each CSS, JS and image fetch. The Workers free plan covers 100,000 requests
a day, which is far more than this app makes, but it is the reason the plan is no longer pure
static hosting.

## Checking the work before you push

The scripts in the repo root's `tools/` folder, run with plain `node` (no install step). They
catch the mistakes that are invisible when you open a file in a browser.

| Command | What it answers |
|---|---|
| `node tools/check-links.mjs` | does every `href`/`src` in the HTML and JS point at a file that exists |
| `node tools/check-order.mjs` | does any CSS rule silently override an earlier one it should not |
| `node tools/check-tokens.mjs` | does every `var(--x)` name a custom property that is defined somewhere |
| `node tools/bump.mjs 98` | rewrite the shared `?v=` cache token in every frontend file at once |
| `node tools/serve.mjs --shop 4173` | serve the marketplace locally, routing paths the way the Worker does |
| `node tools/serve.mjs --jobs 4173` | serve the job board locally — same files, different shell |
| `node tools/serve.mjs --apex 4173` | serve kuikar.com locally, including the three `/legal/` documents at their clean paths |
| `node tools/probe.mjs --shop 4173` | after that server is up: ask it for every asset and route, and print any wrong content type |

`--shop` serves the marketplace, `--jobs` the job board, `--landing` the kuikar.com page, `--apex` the same page
plus the legal documents, and no flag the business app. The flag changes only which page answers an extensionless
path — every file under
`frontend/` is reachable on every instance, which is what lets the job board import `/market/js/*` locally
exactly as it will on the live host. `serve.mjs` carries `APEX_DOCS` for the same reason `worker.js` carries
`LANDING_DOCS`: without it, `kuikar.com/terms` in preview answers the landing page and a link check passes for
the wrong reason.
A missing file with an extension answers **404** here rather than falling back to the app shell
the way Cloudflare does, because a module that quietly returns HTML is the hardest thing to
notice in a browser.

Icons are not hand-written. `tools/icons/` holds the SVG sources (lucide, ISC) and
`node tools/build-icons.mjs` regenerates `frontend/market/js/icons.js` from them. Add a file
there and re-run; do not edit the generated module. `node tools/build-mark.mjs` is the same idea
for the brand: it rasterises the mark geometry in `market/js/main.js` into the PNG favicons in
`market/img/` (Safari ignores SVG favicons) using a hand-written PNG encoder, so no image library
or `node_modules` is involved. Re-run it after changing the tile radius or the chevrons.
`node tools/build-share.mjs` is the third generator: it rasterises `tools/share/kuikar-share.svg`
into the 1200×630 picture that `og:image` points at, because the crawler that draws a WhatsApp
preview reads that file from its own server and never runs the page. Unlike the other two it does
need sharp, which is deliberately not a dependency of this repo — point `SHARP_MODULE_DIR` at a
folder that has it, or leave the committed PNG as it is.

## Applying a migration

The database part of the checklist below no longer needs the SQL Editor. `tools/db.mjs` reads
`system/backend/.env` (gitignored — nothing there prints a secret) and runs the numbered files the
live schema has not yet seen:

```bash
node tools/db.mjs status      # what is pending, and whether an applied file has been edited since
node tools/db.mjs verify      # for every 0NN_*.sql, look for its tables, columns, policies,
                              # functions, triggers and indexes in the live database
node tools/db.mjs adopt 033   # record 001-033 as applied WITHOUT running anything
node tools/db.mjs apply       # run every pending file, one transaction each, and record it
node tools/db.mjs exec f.sql  # run one file as-is, for scratch work
```

Two transports, tried in that order: `SUPABASE_DB_URL`, a Direct or Session-pooler URI used with
node-postgres, is the faster path; `SUPABASE_ACCESS_TOKEN`, a personal access token from
supabase.com/dashboard/account/tokens, goes through the hosted Management API and needs no
database password and no IP allowlist, which is what a fresh machine usually has. The project id
comes from `SUPABASE_PROJECT_REF`, else `SUPABASE_URL`, else the URL that
`js/config/supabaseClient.js` already ships, so the tool carries no second copy of it to go stale.
The Management API cannot take bind parameters, so the tool inlines literals — and refuses a file
whose name is not exactly `NNN_word.sql`, with a 64-character checksum, before it does.

The reason `verify` and `adopt` exist is that this database was migrated by hand, so the first 33
files have no ledger entry and `apply` alone would replay all of them into production. Every file
that goes in is recorded in `public.kuikar_migrations` with a `sha256` of its text, so `apply` can
never repeat one and an edited file shows up as `changed since applied` rather than being skipped.
**`apply` refuses to run while there is no ledger at all**, and a `gaps` line from `verify` means
an object that file creates is missing from the live database, so it was never really applied —
read it before adopting anything. A policy or column that a *later* file renames is reported as
`superseded by a later file` instead, which is why `001` and `007` still read `ok`: 020 and 034
recreated those five policies under new names. On 2026-12-11 the ledger was built this way and
filled to 37 rows, and `verify` reports every file `ok`, which is how 034, 035, 036 and 037 landed
with nobody pasting SQL.

A migration that is live in the database but has no row in `kuikar_migrations` still counts as
pending, so after any hand-paste run `verify` and `adopt` through that number before writing the
next file. New numbered files stay plain SQL: the tool feeds them verbatim and wraps one in
`begin`/`commit` only when it has no `commit;` of its own, so a half-finished policy never lands.

## Things that remember the old address

| Where | Setting | Why it matters |
|---|---|---|
| Render → the backend service, named `kuikar` → `https://kuikar.onrender.com` (live 2026-12-08) | Root Directory `system/backend`, Build `npm install`, Start `node server.js`, plus `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PAYSTACK_SECRET_KEY` and (since 2026-12-13) **`SSO_SECRET`** — the shared sign-in cookie's own signing key, which fails closed when absent (see the section below). **`FRONTEND_URL` is no longer read by anything** — it used to sit here as if it steered the Paystack callback, but `SUCCESS_URL` is its own constant, so the variable and the line in `server.js` were removed on 2026-12-11 | Paystack `callback_url` is **`https://kuikar.com/successful`** (constant `SUCCESS_URL` in `server.js`, env-overridable): a congratulations card the Worker serves from `system/frontend/success/` on the apex, so the address a payer keeps is kuikar.com's. Paystack cannot know which page the manager started from, so `router.js` records every real page in `sessionStorage` **and** in a `kuikar_last_page` cookie on the shared `kuikar.com` domain (sessionStorage cannot cross origins), and the card's back arrow returns there, defaulting to `#payments`. The card has no till session, so `GET /api/paystack/verify/:reference` also answers without a token there — Paystack is asked server-side with its secret, the bill is only closed when the amount matches the bill (as the webhook demands), and `recordBillPayment` ignores a reference it has seen, so a reload is harmless. The older `#thanks` card on the POS host stays for links already in flight. Until the backend on this service redeploys, checkouts still return to `/#payments`. Nothing in a product names Render any more: every product calls `https://kuikar.com/api/*` and `worker.js` forwards it to the service (`API_ORIGIN`). The service that served before this one, `ramsypos-backend`, was retired the same day: **a rename never moves the `onrender.com` address** — the subdomain is fixed at creation, so it was replaced by a new service rather than renamed (renaming it to `Kuikarpos-backend`, then `Kuikar`, and deploying both times left `kuikarpos-backend.onrender.com` and `kuikar.onrender.com` at 404 while the old name kept serving). Reading Render status: a **404** on an `*.onrender.com` name means the name does not exist (the wildcard edge answers 404 for any unknown name, over TLS); a **503** with the Render boot screen means it is waking; a 502 with an empty body over plain HTTP is what the edge says for *every* name and proves nothing. The repo folder was renamed `pos-system/` → `system/` on 2026-12-08 (`a6c8948`), and a Render build whose Root Directory does not exist fails before anything starts |
| Paystack → Settings → Domains | add `kuikar.com`, `pay.kuikar.com` and `shop.kuikar.com` — an earlier note here named only `pos.kuikar.com`, which no bill returns anyone to any more | live-mode checkout refuses unverified domains, and these are the three addresses a payment is sent back to: `SUCCESS_URL` (`https://kuikar.com/successful`, the till), `PAY_RETURN_URL` (`https://pay.kuikar.com`, the pay host) and `MARKET_URL` (`https://shop.kuikar.com/dashboard/plan`, a Pro month). This row cannot be proved from the API: `initialize` answers 200 for an unverified host because Paystack only objects when it redirects the payer, and `GET /integration` answers 401 "Invalid user" to this secret (re-checked 2026-12-19). It is a dashboard check |
| Paystack → Settings → Add Webhook (dashboard, **not needed any more since 2026-12-12 — see "Bills settle without a webhook" below**) | `https://kuikar.com/api/paystack/webhook`, with the signing secret set to the same value as Render's `PAYSTACK_SECRET_KEY`. Paystack's own documentation says one integration can carry several destinations, each choosing its own events, **but the dashboard on this account has a single live webhook field and it is already filled by another site**, so there is nowhere to add KuikAR beside it. The API cannot help: this secret answers 401 "Invalid user" to `GET /integration`, 400 to every `/integration/…` path and 404 to `GET /webhook-endpoint`. A second Paystack account was never the answer. The **Add IP address** button nearby is not a substitute either — that is an inbound allowlist for API calls, and filling it with Render's addresses would break the app the day Render moves them | bills would settle even if the browser never returned; the proxy passes the body through untouched, so the HMAC still verifies, and the endpoint answers **401** to anything it cannot match. What a missing webhook used to cost — a payer who closes the tab mid-return and is never credited — is now closed by asking Paystack directly, so registering an endpoint is a convenience rather than a dependency. Related finding, same day: **the payment remembered on the POS was not a payment.** The two KuikAR-shaped checkouts of 2026-12-01 are `abandoned` — `paid_at: null`, `attempts: 0`, one second on the page — and the only successful transactions on this integration belong to another product's top-ups, while `public.subscriptions` holds four rows and not one of them carries a `paystack_reference`. So the missing webhook lost no money; nothing was charged. The live account is still owed its first sale, which is what the paragraph above is for |
| Supabase → Authentication → URL Configuration | Site URL `https://pos.kuikar.com` | sign-in is password-based, so this only affects mail links |
| Supabase → SQL Editor | ~~run `migrations/014_first_login_password_change.sql`~~ **done, verified 2026-12-11** | `must_change_password` reads back on `profiles` for the `authenticated` role, so a created member is sent to `#set-password` on their first sign-in |
| Supabase → SQL Editor | ~~run `migrations/015_marketplace.sql`~~ **done** | the board has served real listings since 2026-12-03, which is only possible with these tables present |
| Supabase → SQL Editor | ~~run `migrations/016_email_namespaces.sql`~~ **done** | every live sign-in handle is `@pos.kuikar.com` or `@shop.kuikar.com`, which is what this file rewrites. Sessions that were already open were unaffected |
| Supabase → SQL Editor | ~~run `migrations/017_demo_listing_photos.sql`~~ **done, verified 2026-12-04; obsolete since 2026-12-18** | it stamped an `images` path onto the 14 fabricated listings so their cards showed photographs. Those shops and listings were deleted from the live database on 2026-12-18 and the `market/img/listings/` folder was removed from the repo, so the file now describes rows that no longer exist. It is kept unread: `tools/db.mjs` checksums every applied migration, so editing an applied file would break its own ledger |
| Supabase → SQL Editor | ~~run `migrations/021_market_trust.sql`~~ **done, verified 2026-12-07** | `is_demo` answers on `marketplace_vendors` and both shops read back `true`, and `marketplace_reports` / `marketplace_moderation_log` return empty rather than 404. Before it ran, every board page died with 42703 because `api.js` selects the column in the shop embed |
| Supabase → SQL Editor | ~~run `migrations/022_job_board.sql`~~ **done, verified 2026-12-07** | all six tables answer (`job_categories`, `job_employers`, `job_postings`, `job_applications`, `job_reports`, `job_moderation_log`) and the 14 seeded categories are in. `jobs/js/api.js` reads `job_postings` and the `job_employers` embed. The board has been live at `jobs.kuikar.com` since 2026-12-05 |
| Supabase → SQL Editor | ~~run `migrations/023_buyer_accounts.sql`~~ **done, verified 2026-12-07** | `kuikar_accounts` and `market_saved` exist, `current_kuikar_account_id()` answers `null` for a signed-out caller, and an anonymous insert into either table is refused with `42501` — so the row-level security is live, not merely declared. Because each file is one `begin`/`commit`, the tables and policies being present proves the whole file ran, including the 200-item trigger |
| Supabase → SQL Editor | ~~run `migrations/024_kuikar_businesses.sql`~~ **done 2026-12-08** | `kuikar_businesses` and `organizations.business_id` exist (the table is empty, which is the fresh state) |
| Supabase → SQL Editor | ~~run `migrations/025_kuikar_business_links.sql`~~ **done 2026-12-08, after 024** | `business_id` reads back on `marketplace_vendors` and `job_employers`, null on the existing rows — the guards and partial unique indexes are live with it |
| Supabase → SQL Editor | ~~run `migrations/026_account_preferences.sql`~~ **done, verified 2026-12-11** | `preferences` reads back on `kuikar_accounts` for the `authenticated` role, so the hub's Preferences card syncs across devices instead of staying device-local |
| Supabase → SQL Editor | ~~run `migrations/027_identity_and_avatars.sql`~~ **done, verified 2026-12-11** | profile photos upload and appear on support threads, shops and job boards, and a new shop opens without waiting. The identity *check* still needs the two Dojah keys on the Render service — that is a dashboard setting, not a migration |
| Supabase → SQL Editor | ~~run `migrations/028_platform_admin_permissions.sql`~~ **done, verified 2026-12-09** | per-section console admins |
| Supabase → SQL Editor | ~~run `migrations/030_account_recovery.sql`~~ **done, verified 2026-12-11** | the table answers `42501` to a publishable-key read, which proves it exists and is closed to the browser |
| Supabase → SQL Editor | ~~run `migrations/032_support_identity.sql`~~ **done, verified 2026-12-10** | the four identity columns answer `200` empty, and an anonymous insert into `platform_queries` is refused |
| Supabase → SQL Editor | ~~run `migrations/033_drop_usage_notices.sql`~~ **done, 2026-12-11** | the Usage-page notices are gone; the two-way support threads were keyed on `sender_name` and were not touched |
| `node tools/db.mjs apply` | `migrations/034_admin_item_categories.sql` | **done — applied and verified 2026-12-11.** An admin can now add and delete product categories, so the market enlistment never needs a manager for a category nobody has filed before (before this, `020_role_gating.sql` left `org_options` manager-only and a new category was refused quietly). Verified by performing an insert and a delete as a spoofed admin role inside a transaction that was then thrown away: both worked, and the same insert as a member of another business was invisible to it |
| `node tools/db.mjs apply` | `migrations/035_sale_attendant_id.sql` | **done — applied and verified 2026-12-11.** Every sale now carries the id of whoever was signed in, so Analytics stops merging two people who share a display name and a person who renames themselves keeps their history. Proved in the same throwaway transaction: a sale inserted with a deliberately wrong attendant id came back stamped with the spoofed signer instead, a sale written by a server-side key (a Market order completed at the till) kept its empty field, and **the backfill attached 21 of the 44 sales already in the database** by unique name — the rest are left null rather than guessed. The page worked before this and works after: it filters on the id when a row has one and on the name when it does not, and the dropdown already carries the sign-in handle beside each name |
| `node tools/db.mjs apply` | `migrations/036_paid_features_stop_direct_write.sql` | **done — applied and verified 2026-12-11, and this is the file that stops a member changing what they are billed for.** `POST /api/features` shipped first (`3d24ce8`, live, answering `401 Sign in to the business first` to an unauthenticated POST), so the switch had somewhere to go before the door behind it closed; the Usage page's fallback write has since been deleted from `js/views/payments.js`, leaving one path. Verified as a spoofed manager: `update organizations set enabled_features = …` now fails with `42501`, while `select enabled_features` still returns the row — the app can read which tabs a business has and cannot extend them. Rollback is the one `grant` statement written at the bottom of the file |
| `node tools/db.mjs apply` | `migrations/037_overdue_till_hold.sql` | **done — applied and verified 2026-12-11, and this is the file that makes an unpaid bill real.** `organizations.till_locked_at` holds the instant selling stops, `public.till_is_open()` reads it as the row owner, and `sales_insert_org` is 001's rule with that gate added. The instant is written by `getBill()` — the one place the due day and the grace count exist — every time a bill is computed, so nothing has to be scheduled and no second copy of the rules lives in SQL. `recordBillPayment` asks for the bill again, which is how a settlement releases the till even after the payer's browser is gone; the console's suspend button writes the lock on the spot and resume hands it back. Proved on the live database with role-switched probes that abort on purpose so they leave nothing behind: no date computed → a member's sale is accepted; the instant an hour in the past → the same insert is refused `42501`; a day in the future → accepted; an authenticated `update organizations set till_locked_at = null` on their own row → refused `42501`, exactly like `enabled_features` in 036. The refusal reaches the counter as a sentence rather than a code, because `describeSaleError()` in `js/api.js` translates it into *"this business is past its grace days, so the till stays closed until the bill is settled"* — and only when the bill the router fetched says `overdue` or `suspended`, so a `42501` from any other cause is still shown as what it is. Rollback is written at the foot of that file |
| `node tools/db.mjs apply` | `migrations/048_platform_banner.sql` | **done — applied 2026-12-19.** Three columns on `platform_settings` (`banner_on`, `banner_text`, `banner_href`) carry the board's announcement band. The file creates **no table**: an older note here claimed the band lived in `public.kuikar_banner`, which does not exist and was never created. After applying, `GET /api/board/strip` still answers `200 {"text":"","href":""}` — that is `banner_on` defaulting to false, not a missing column, and the console's *The board's announcement* card (`js/views/admin.js:1418`) is what writes the first sentence. |
| `node tools/db.mjs apply` | `migrations/049_market_shop_banner.sql` | **done — applied 2026-12-19.** `banner_url` and `app_icon_url` on `marketplace_vendors`, so a shop plate can wear its own cover instead of the board's wash. |
| `node tools/db.mjs apply` | `migrations/050_account_brand.sql` | **done — applied 2026-12-19.** `logo_url`, `app_icon_url` and `banner_url` on `kuikar_businesses`, plus the `brand/<auth.uid()>/` policies in the `item_images` bucket — the hub's set-once business brand now saves for real and fans out to POS, Market and Jobs. |
| `node tools/db.mjs apply` | `migrations/051_ads_campaigns.sql` | **done — applied 2026-12-19, and this is what switched advertising on.** There is no application-level ad toggle: while `ads_campaigns` / `ads_usage` / `ads_seen` were absent, every campaign route hit `adCampaignUnavailable()` in `server.js` and answered `503 "Advertising is not switched on yet."` The pages still quoted prices because `/api/ads/rates` reads `platform_settings`, which 051 seeds with the seven price columns. After: **50 applied / 0 pending**, `verify` reports 051 at 15/15 with `ads_campaign_live_needs_clean` present, and `GET /api/ads/campaign/testad` answers `404 "That ad has stopped."` on both `kuikar.com` and `ads.kuikar.com` — proof the missing-table branch is gone. Tables are empty (0 campaigns, 0 usage, 0 seen, all 20 founding seats unclaimed), and no campaign was created on anyone's behalf. |
| `node tools/db.mjs apply` | `migrations/052_blog_posts.sql` | **done — applied and verified 2026-12-20, at the owner's go-ahead, and this is what switched the blog on.** Before it ran, every blog route hit `blogUnavailable()` in `server.js` and answered `503 "The blog is not switched on yet."` — the same failsafe advertising sat behind before 051, which is why the code could be pushed first without any page ever showing a customer an error. After: **51 applied / 0 pending**, `verify` reports 052 at **9/9**, and the live API answers on its own merits — `GET /api/blog/page/gliimu-merch` → `200 {"business":{…},"posts":[]}`, `GET /api/blog/page/no-such-shop-xyz` → `404 {"error":"No page at that address."}`, `GET /api/blog/businesses` and an unsealed `POST /api/blog/save` → `401 {"error":"Sign in with your KuikAR account to write."}`. Tables are empty: **no post has ever been written**, because that needs a real account sign-in and the owner's password is not mine to hold. The file's own footer holds a credential-free probe, and it was **run against production that same day** with `node tools/db.mjs exec`: twelve `ok` results and no failure -- an unfinished post refused, a draft allowed to stay unfinished, a duplicate word refused, that same word free for a second business, a flagged link refused, a live post needing its stamp, a takedown needing a reason, one pinned post, a pinned draft costing nothing, a refresh not counting as a reader, the sweep forgetting an old bucket, and no browser door into either table. Because the block ends in a deliberate `raise`, it rolled itself back: read afterwards, `blog_posts` and `blog_seen` still hold **0 rows** and `blog_live_max` is still 10. |
| Cloudflare → Workers & Pages → kuikar → Settings → Domains & Routes | ~~add `jobs.kuikar.com`~~ **done 2026-12-05** | the board answers there today. `jobs.kuikar.com/jobs/home` is also what `worker.js` reserves in its own router, so the route can be re-added without a code change |
| Cloudflare → kuikar.com → Email → Email Routing | `support@kuikar.com` → a mailbox you actually read | **nothing in the product asks anyone to use that address today** — every page sends the reader to the form at `kuikar.com/contact` instead, because `kuikar.com` has no MX record and mail sent there goes nowhere. Routing is free on the plan this zone already uses; switch it on, then an address can be printed |
| Supabase → SQL Editor (optional tidy) | `delete from platform_pages where slug in ('terms','privacy');` | those two rows still hold the old short wording from before the documents moved to `frontend/legal/`, and the console still offers them for editing. Nothing renders them: the router redirects both names to kuikar.com and the footer builds its links from the same table. Delete them only if you want the console to stop offering text nobody reads — the footer keeps Terms and Privacy either way |

The API's public address is the apex. Every product calls `https://kuikar.com/api/*` through one
constant (`frontend/js/config/backend.js`), and `worker.js` forwards those paths to the Render
service named in its `API_ORIGIN` — only Cloudflare talks to Render, and the visitor's address
continues over in `x-forwarded-for`, which is what the sign-up budgets are keyed on. Moving the
service is one constant in `worker.js`; do not test a service by pointing a browser at
`*.onrender.com` — on 2026-12-08 this network accepted the connection to Render's edge and then
closed it with no certificate (`ERR_CONNECTION_CLOSED`; openssl read 0 bytes) while the service
was healthy and serving through the apex.

## Bills settle without a webhook

A bill has one computation (`getBill()` in `system/backend/server.js`) and now has one door through
which a payment is believed: `settleConfirmedPayment(reference, expectedOrganizationId)`. It asks
Paystack for the transaction rather than taking a notification's word, refuses anything not marked
`success`, refuses a row with no `user_id` in its metadata, refuses a payment whose amount is not the
one the bill asked for, refuses a payer who turns out to belong to a different business, and only
then calls `recordBillPayment` — which is the function that closes the window, writes the payment row
with its `paystack_reference` and asks `getBill()` again so the till hold lifts. Both doors end there,
so "settled" cannot mean one thing to the webhook and another thing to the collector. The webhook
keeps its signature check and answers 401 to anything unsigned; when Paystack itself cannot be reached
it now answers 5xx so Paystack retries, where it used to answer 200 and drop the notification.

The reading side is `system/backend/settlements.js`, a small adapter in the same style as `kyc.js` and
`mail.js`: it reads `GET https://api.paystack.co/transaction?status=success`, newest first, stops at
the first row older than its lookback (400 days) and at five pages of a hundred, gives each call six
seconds and never throws over a failure — it answers `{ ok: false, reason }`. A row counts as a KuikAR
bill payment only when its metadata carries `plan: 'postpaid'`, the `organization_id` of the business
being collected for and a `bill_coverage_end`, which are exactly the fields
`POST /api/paystack/initialize` attaches. That is what keeps another site's money out of a KuikAR bill:
the same account has three settled transactions from another product and a collection for a KuikAR
business finds none of them.

`collectPaidBills(organizationId)` in `server.js` is the caller. It keeps an in-memory stamp per
business and asks at most once every five minutes unless forced, drops every reference already recorded
in `subscriptions`, and verifies what is left one at a time, so a repeat costs nothing and a payment
found twice is credited once. It runs in two places. `GET /api/subscription/:userId` calls it when the
bill it just computed says `due` or `overdue`, or when the business is suspended — a till that opens,
finds itself held and asks Paystack whether the money arrived before it tells anyone, while a tenant
whose bill is merely accruing never causes a read. `POST /api/paystack/collect` is the on-demand
version: manager/admin only (the same `isManager` the add-on switch uses), taking the business from the
caller's own session so nobody can name someone else's, answering 401 unsigned, 403 to an attendant and
502 when Paystack could not be read. The Usage page puts that route under the Pay button as
*"I paid and it still shows here"*, shown only while a bill is due, overdue or held; it reports what it
found and reloads the figures.

Proved on 2026-12-12 without spending money or writing a row. Live reads: the account answers 19
transactions, 3 of them `success` and none carrying KuikAR metadata, so a collection selected 0 rows for
each of the three businesses while the account was demonstrably not empty. Shape, against a real
settled row with KuikAR metadata pasted on locally: right business selected; wrong business, no
business, the older `plan: 'monthly'` checkout, no bill window, no reference and no metadata all
refused. A `since` of *now* stopped the walk at the newest row, and with no key, no business, or a
`fetch` that throws, the module returned a reason instead of an exception. Then the doors, read against
a local boot of the backend: `POST /api/paystack/collect` answers 401 with no token and 401 with a
token this Supabase project does not recognise, `/api/subscription/…` still answers 401 unsigned,
`/api/pricing` still answers 200, and an unsigned webhook is refused 401 again. That last one is the
reason the boot matters: the splice that added the collector had carried the signing helper away with
it, and a `ReferenceError` that only happens when a request arrives is invisible to a syntax check.

What this still cannot do: notice a payment inside the five minutes between looks, and find a payment
made through a *different* Paystack account. Registering the endpoint remains worthwhile if the
dashboard ever offers a second field, but nothing waits on it. The owner's one remaining step is
unchanged — pay one real bill end to end.

That section proved the **reading** side only, because the starting side could not run at all. On 2026-12-19
`POST /api/pay/bill/initialize` was found answering **500 on every attempt**: `checkoutEmail()` handed Paystack
a made-up address — `<name>@<business-slug>.kuikar`, where `.kuikar` is a login namespace, not a domain that
resolves — and the gateway's `400 {"message":"\"email\" must be a valid email"}` was turned into the generic
500. Both bill doors call that one helper (`/api/paystack/initialize` for the till, `/api/pay/bill/initialize`
for the pay host), which is the real reason no checkout of any shape has started since it landed in `21a537e`
on 2026-12-01; the Market Pro route was never affected, since it sends a shop's own contact address. The address
now ends `.pay.kuikar.com`, which the live account accepts, and the three initialize routes answer an upstream
refusal as `502 {"error":"Card payment was refused: …"}` — Paystack's own sentence, not an error that reads as
worth retrying. **A backend change: it does nothing until this commit is deployed to Render**, and until then
every Pay button answers 500 exactly as before. The probes, and the two `abandoned` rows they left on the
integration, are recorded in `system/docs/handoff.md`.

## The shared sign-in seal has its own key (2026-12-13)

The one personal sign-in across products is a cookie this backend signs itself (`kuikar_sso`). It used to be
signed with `SSO_SECRET` **or, silently, the Supabase service-role key** when that variable was missing — an
unrelated credential acting as a signer, and a Supabase key rotation would have ended every shared sign-in.

Since 2026-12-13 the key is `SSO_SECRET` alone, and the bridge **fails closed without it**:

- `GET /api/session/state` answers `{ signedIn: false, … }` — no shared sign-in exists as far as a product can tell.
- `POST /api/session/remember` and `POST /api/session/handoff` answer `503 "Shared sign-in is not switched on here"`.
  (`remember` still reports a bearer Supabase itself refuses as `ended: true`, because that answer needs no seal,
  so a page holding a dead token is still signed out.)
- `POST /api/session/forget` still clears the cookie.
- Boot logs `SSO_SECRET is not set: cross-product sign-in is switched off`.

**Owner step:** Render → the `kuikar` service → Environment → add `SSO_SECRET` with any long random value
(e.g. 40+ random characters, generated once). Never share it, never commit it, and don't reuse the
service-role key. Each product keeps working with its own local session until the variable is set; nothing
breaks, cross-product sign-in is simply off.

**Live check after the Render redeploy:** `POST https://kuikar.com/api/session/handoff` with no cookie —
`503` means the variable is still missing, `401 "No shared sign-in here"` means it is set and the seal is on.

**Status 2026-12-13:** set on the `kuikar` service. The live check answered `401 "No shared sign-in here"`,
remember without a bearer `200 {"shared":false}`, a bogus bearer `200 {"shared":false,"ended":true}`, a
garbage `kuikar_sso` cookie `401`, `state` `200 signedIn:false`, `/api/pricing` `200`.

Old cookies were signed with the old key and are now ignored; people sign in once per product until the
shared cookie is re-established. Recovery contact hashes no longer follow the signer: `contactDigest()` is
derived from `SUPABASE_SERVICE_ROLE_KEY` alone, which is the key every hash was written with while `SSO_SECRET`
sat unset. If `SSO_SECRET` had been set before this change, a previously verified contact shows unverified
once and is re-verified from the Security card. No frontend file changed and no cache token moved — the client
already treats any non-OK answer here as "do nothing".

## After each deploy

1. Hard refresh (Ctrl+F5) — `?v=N` covers module imports, but the tab can still hold an old
   `index.html`.
2. `https://pos.kuikar.com` at a signed-out browser shows the shops directory, not the sign-in
   screen; `/stores` is that page at its own path, `/login` still signs a member in, and the
   footer's *Browse the shops* and *Shops directory* links reach it. Signed in,
   `/payments` shows a bill and `/terms` shows the rate table.
   Content pages open at their own path (`/terms`, `/about-kuikar`), never `/#terms`.
3. `https://kuikar.com` shows the landing page, not the sign-in screen. `https://kuikar.com/robots.txt`
   answers plain text (an HTML body here means the Worker did not run), `admin.kuikar.com` answers
   `X-Robots-Tag: noindex`, and pasting the kuikar.com address into WhatsApp produces a card with
   the share picture on it. Each built product's old apex address must still move rather than 404:
   `curl -I` on each key of `BUILT_PRODUCTS` — `/market`, `/pos`, `/shorten`, `/jobs`, `/ads`, `/earn`,
   `/payments`, `/blog`, `/record` and `/team` — gives **301 → that product's own host**, while only the two
   still-planned ones — `/delivery` and `/nav`, the last two files in `system/frontend/products/` — answer 200
   with their brochures, and `/market/js/format.js` is still the file rather than a redirect.
   `/products/market.html` must answer 301 as well — **a 200 there means the Worker is not running the
   new router**, because the asset layer would be serving `index.html` for a file that was deleted.
   `kuikar.com/sitemap.xml` names only the apex's own pages — a moved path stays out, or a crawler
   would keep filing the brochure that was deleted.
4. `https://admin.kuikar.com` signs a platform admin into the console and signs out anybody else.
   The console's **Marketplace** section has five subtabs — Shops, Listings, Reports, Categories,
   History. A shop row shows an `example` badge and an open-report count; taking a listing down
   refuses to run without a reason; closing a report refuses to run without a decision written down.
   Anything that happened to the board but has no line in **History** was not done from here.
5. `https://shop.kuikar.com` shows the marketplace board, `/start-selling` takes an application,
   and a signed-in shop sees its own dashboard. **No row on the board is ours any more** — the shops
   KuikAR seeded to prove the layout were deleted on 2026-12-18, so every shop there belongs to
   someone who applied and a real listing wears its own approval state. The *Example* labelling is
   still wired (it reads `is_demo` off the shop row, which is what the job board's example companies
   still use), and every listing card and shop page ends with a **Report**
   line that posts to `/api/market/report` and appears in the console's Reports tab within a second.
   A buyer's own door is on the same host: the avatar disc opens *Create an account — free*, `/join`
   opens the account in the browser without waiting for anyone, and `/sign-in` asks which of the two
   you are before it asks for a password. Sign in as that buyer on a second device and the shortlist
   is the same list; sign out and the device's own list is still there underneath it.
6. `https://jobs.kuikar.com` once that hostname exists: the board opens, `/c/<field>` and
   `/search?q=` filter through the address, a vacancy page applies with `/api/jobs/apply`, and the
   console gains a **Jobs** section with Companies, Postings, Reports, Fields and History. Before the
   DNS record is added there is nothing to check here — the app is reachable on the Worker but no
   hostname asks for it.
7. Test-mode Paystack payment lands a `subscriptions` row and the badge goes current. The payer
   comes back to **https://kuikar.com/successful**: the card settles the reference itself, and its
   back arrow returns to the page they left, not to the top of the till. `kuikar.com/robots.txt`
   disallows `/successful`, and the page carries `noindex`.
   A bill opened on `pay.kuikar.com` settles the same way but returns to **https://pay.kuikar.com**, and the
   checkout address it sends is now `<name>@<business>.pay.kuikar.com`. Before 2026-12-19 it sent
   `<name>@<business>.kuikar`, which Paystack refused, so neither door could start a payment at all.
8. On a phone: the sidebar is a scrollable strip of names at the top (no hamburger), the footer
   offers **Get the app**, and a tenant with an uploaded logo shows that logo in the tab.
9. One account: sign in at `kuikar.com/account` with a personal username, open a business (or the
   market) with one click, and leave the sign-in form's business field empty on `pos.` to prove the
   personal door. Change the theme in the hub's Preferences card and reload the market: it follows.
   Before migration `026` the card says preferences are not switched on and the theme stays on the
   device — that sentence is the honest state, not a failure.
10. One item, one stock (needs migration `029`): in POS **Inventory**, add an item with a stock
    count and tick **Sell on Market** — `/api/pos/publish` answers with a `listing_id`, the row
    reads *On the market*, and the listing appears on `shop.kuikar.com` linked to `#l/<id>`.
    A signed-in buyer presses **Buy now**, chooses pickup or delivery, and lands on `/orders`
    with a code like `MK-XXXXXXXX`; the same order is in the shop's `/dashboard/orders`. Cancel it
    and the stock returns; complete it and the shop's `/analytics` gains the sale. Ring the same
    item up at the till and its stock drops again. `pos.kuikar.com/stores` lists the shop with
    its sample items; **Shop details → Keep my shop out of the public shops list** removes it.
    Before `029`, the tick fails with a schema error and `/stores` is empty — nothing else breaks.
11. `https://account.kuikar.com`, signed in: a business with a POS door shows a **Till and receipts**
    fold whose one-line answer describes the current look. Open it, change the name across the top and
    the till colour, press *Save till settings* — the fold must say the new title without the card
    repainting, and `pos.kuikar.com` opened from the same account must wear that colour and title the
    next time it loads. An unauthenticated `POST /api/account/business/anything/till` answers
    **401**, not 404 (a 404 means the route did not ship). The Password block under *Security* changes
    the personal account only; a till keeps its own sign-in.
12. `https://pay.kuikar.com`: signed out, the gate offers *See what I owe* and the three glance tiles
    are **absent** from the page (they appear only with the figures that fill them — three dashes over
    a sign-in form reads as a broken page). The no-account copy must say *businesses on your account*
    and the *Sign in* chip must leave you on this page. Signed in with a bill, the *Check for a
    payment* button needs **two presses**, the second ringed in `--accent-2` (visible on both themes —
    the pale `--accent-3` tint disappears into the paper by day). Pay a bill and the row must read
    *Paid through* with the window the money bought. `robots.txt` disallows this host entirely and
    `/sitemap.xml` is empty.
13. `https://ads.kuikar.com`: the *Buy views* page reads its prices from `/api/ads/rates` and a live
    **404** there means the backend has not been deployed — the page must then say *the numbers you
    see are the published ones, not an estimate* rather than invent a figure. **There is no
    `/api/ads/review` route** — a 2026-12-19 probe of it returns Express's `Cannot GET` 404 page, so
    never write a check against that path. The queue the owner actually reads is
    `GET /api/ads/campaigns` (unsigned → **401** "Sign in to see your campaigns") and the admin one is
    `GET /api/admin/ads/campaigns` (unsigned → **401**, signed in but not a platform admin → **403**).
    **Neither has a console button yet**: the Ads console tab moderates *links* only
    (`js/views/admin.js:2547-2615`), so a campaign takedown — `POST /api/admin/ads/campaigns/:slug/block`
    — and a price change — `POST /api/admin/ads/prices` — are direct requests for now. Approving a bill
    needs a second press and an on-screen reason.
    Migrations 048-051 went in on 2026-12-19, so `Advertising is not switched on yet.` — which was a missing-table
    message, never a setting — should not be reachable from any campaign route; if it reappears, check
    `node tools/db.mjs status` before touching code.
14. `https://shorten.kuikar.com` and `https://short.kuikar.com`: the first is the tool, the second is
    the link host — and as of 2026-12-19 **`short.kuikar.com` has no DNS record**, so nothing a member
    has saved as a short link can resolve yet. Attaching it is the owner's step; only after that does
    the next rule matter. With `KUIKAR_LINK_SECRET` unset, a short link answers **404** — that is
    correct and must be written in the release notes rather than presented as a working redirect. Every
    link created before that key existed has no signature, so it can only ever go to the original
    destination and the campaign page must say so instead of showing a number of intercepted clicks
    that the Worker cannot have counted.
15. The Products panel on any host must send every **built** product to its own subdomain — including
    Advertising, Shorten, Payments and Account, whose brochure at `kuikar.com/products/<name>.html`
    was deleted precisely so nobody reads a plan as a product. A planned tool (Delivery) keeps its
    brochure link. The rule is that a tile points at a host that **answers**: `nav.kuikar.com` waited out
    of `PRODUCT_HOSTS` while its DNS name resolved to nothing, and joined the panel on 2026-12-30 the day
    the address began serving the map. A tile pointing at an address with no record behind it is a bug,
    not a door.
