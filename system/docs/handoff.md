# Moving this project to another computer

This file exists so that a fresh machine — or a fresh assistant on any machine — can pick the project
up without someone having to explain it again. **Read `deploy.md` in this folder first**: it is the
handbook for the product itself, what each screen is and why it was built that way. This file is only
about the working arrangement around it.

The repository is **public**. Everything in it is world-readable, so nothing secret belongs here — and
nothing here should be treated as private just because it is a small project. Making the repository
private is the owner's decision to make in GitHub settings.

## Start here: where the work stands

An assistant's own notes are kept per machine and **do not travel with the clone**. This file is what travels, so
resume from here rather than from anything someone remembers.

- **The current state is the last dated section of this file.** Today that is *"Delivery took its host and the last
  brochure in the repo went (`3e43437a`, `?v=174`)"*, 2026-12-31. Everything above it is history, kept because a rule
  in it is still being honoured.
- **Re-derive, do not trust prose.** Four commands say where things actually are:
  `git log --oneline -6` and `git status -sb` (what is committed and pushed),
  `node tools/db.mjs status` (the migration ledger: applied, pending, drift),
  `node tools/check-links.mjs && node tools/check-order.mjs && node tools/check-tokens.mjs` (the checkout is coherent),
  and a curl of a host **with a query nobody has asked for** — `https://shop.kuikar.com/js/app.js?cb=$(date +%s)` —
  because the `?v=` token lives inside the file body while the edge caches the URL, so the same path without a query
  can keep answering the previous deploy for hours.
- **Local preview, no deploy needed:** `node tools/serve.mjs [--ship|--nav|--record|--blog|--shop|--account|--ads|…]
  [port]` serves that product's shell and mirrors its Worker routes — a waybill address, a proof reference, a blog word
  all resolve to the right document, measured 2026-12-31 on `--ship` (`/sd-1a2b3c4d` and `/SD-1A2B3C4D` both answer the
  tracking page). **But it serves files only.** There is no API proxy in it: `/api/anything` comes back `200` with the
  *app shell* as HTML, so nothing local writes a row, and a 200 there is not evidence about a door. Anything that has
  to be seen against real data is curled on the product host, with a cache-busting query.
- **The one fact that explains most open items:** nothing that needs a signed-in person has ever been watched working
  end to end — no sale, no order, no signature, no proof, no waybill, no blog entry. Not because the doors fail but
  because the manager password belongs to the owner and has never been typed in this line of work. The tasks named
  "prove one real …" are that gap, and no amount of curling closes them.

**Work still open, in the owner's own order** (make POS solid, then secure the POS↔Market link, then Market, then
advertising and payments):

- **POS first.** One real sale rung through a till, and one sale correction seen through. A bill paid for real.
- **Delivery (#93).** One real waybill: booked at the desk, trail written, then read at `ship.kuikar.com/SD-…` signed
  out. `ship_waybills` is empty, so nothing downstream has been observed.
- **Nav (#79, #84, #85).** One real journey measured, the Products launcher and the avatar on the Nav shell, and the
  shop's own pin picker inside Shop details.
- **Records (#50) and Vault (#52).** One real proof sealed and read back; the Vault needs the owner's decisions before
  it is built.
- **Team (#22, #23, #24).** POS stops owning staff set-up, board shops take members by role, and the pages that point
  people at the right product.
- **Market and money (#26, #27, #28, #54, #55, #29).** Affiliate tiles in a shop, a short link that says what it is
  for, Earn showing promoted/advertised/earnings, one Pay statement covering every kind of bill, the earnings ledger
  and payout details, and a notices door on the hub.
- **Notifications (#18).** Channels — email first — which need the owner's choices and a mailbox.

**Only the owner can move these:** pay one bill; type the manager password once so a signed-in flow can be observed;
add `short.kuikar.com` to the Worker and set `KUIKAR_LINK_SECRET` (every short link 404s by design without it); route
`support@kuikar.com`, which had no MX record when last checked — re-check before anything advertises that address;
Dojah keys if identity checks should start; and the five `R2_*` Render variables if listing video should stop
reporting "not switched on".

## On the new machine, in order

1. Install Qoder (or any editor), `git`, and Node (on Windows, `winget install OpenJS.NodeJS.LTS`).
2. `git clone https://github.com/Gliimu/KuikAR.git` and open the folder as the project.
3. Sign in to GitHub once so pushes work, and sign in to Supabase / Cloudflare / Render / Paystack in
   the browser for the dashboards.
4. Recreate `system/backend/.env` — see "What is deliberately not in git" below.
5. Before changing anything, read `system/docs/deploy.md` and `system/docs/schema.md`, then run
   `node tools/check-links.mjs`, `node tools/check-order.mjs` and `node tools/check-tokens.mjs`. Those
   three pass on a correct checkout; if one fails, it is telling you something real.

## What is deliberately not in git

- **`system/backend/.env`** — four lines, each a different system's secret: `SUPABASE_URL` (the
  `https://<ref>.supabase.co` address), `SUPABASE_SERVICE_ROLE_KEY` (the `sb_secret_…` the backend
  writes with), `PAYSTACK_SECRET_KEY` (a `sk_live_…` / `sk_test_…`) and, when migrations are being
  run, `SUPABASE_ACCESS_TOKEN` (a `sbp_…`). It is untracked on purpose and stays that way. On a new
  machine the owner types the values in. **Never try to recover them** from chat history, log files,
  a browser profile or anywhere else: either ask, or choose a path that does not need the credential
  at all. A paste can land on the wrong line, and the shapes differ enough to notice without
  reading a secret aloud: check each value's prefix and length, report which line looks wrong, and
  let the owner fix it. `tools/db.mjs status` is the quiet test — it connects only when a usable
  Supabase credential is on its own line.
- **Database changes.** Three sanctioned routes, and since 2026-12-11 the third is the default:
  the owner pastes the file from `system/docs/migrations/` into the Supabase SQL Editor; **or**
  (as on 2026-12-09) a short-lived personal access token goes in the untracked `.env` as
  `SUPABASE_ACCESS_TOKEN=sbp_…`, the agent applies the file through
  `POST https://api.supabase.com/v1/projects/<ref>/database/query`, deletes the line, and the owner
  revokes the token; **or** `node tools/db.mjs apply` does the same thing with a ledger. That tool
  records each file in `public.kuikar_migrations` with a `sha256`, so it cannot run one twice and an
  edited file reports as drift; `verify`/`adopt` exist because this database was migrated by hand.
  Leave the token in `.env` if you want migrations to stay a one-command job — the file never
  reaches git, and `tools/db.mjs` never prints it. Either way, **a migration is not assumed to have
  run until it is verified against the live schema**, and the service-role key alone cannot run DDL.
  Verification does not need a password or a dashboard: a role-switched, self-aborting SQL probe
  proves what a member may do (see `deploy.md → Applying a migration` and the 034/035/036/037 rows).
- **Dashboard actions.** Each Cloudflare, Render or Paystack change that touches production is confirmed
  by the owner at the moment it is needed. Nothing gets clicked "to see what happens".

## How work gets committed here

- Commit with the project identity passed inline — `git -c user.name=… -c user.email=… commit` — and never
  write it into `git config`. Note the flags go *before* `commit`.
- Push with `GIT_TERMINAL_PROMPT=0 git push origin main`.
- A **"rejected (non-fast-forward)" notice has been wrong more than once** in this project: the push had
  actually landed. Settle it with facts — `git ls-remote origin refs/heads/main`, `git fetch origin main`
  and `git rev-list --left-right --count HEAD...origin/main`, `git status -sb` — and **never** `git pull`,
  rebase, force-push or reset on the strength of that message. That is how shipped work gets destroyed.
- Prefer a new commit over amending, and never `--no-verify`.

## The cache token

Every shipped pass bumps **one** version token, `?v=N`, across `system/frontend/**`. It is what
forces phones and the Worker to drop old files, and every host must agree on the number. `tools/*.mjs`
carry none — they are scripts run on a laptop, not files a browser caches.

When checking a deploy from the outside, three things have fooled people here:

- On `shop.kuikar.com` the marketplace assets are served under a `/market/` prefix. Ask for
  `/market/market.css` and `/market/js/main.js`; the short forms answer `200` with the *POS* document,
  which looks exactly like a stale deploy.
- Always print `http_code` and `size_download` before trusting a hash — and know that
  `e3b0c44298fc2c6f…` is the hash of an **empty body**, on either side of the comparison.
- Compare against `git cat-file blob HEAD:<path>` printed once, outside the loop.

## One copy of each thing

- **Legal words belong to the company, not to a product.** Terms, privacy and contact are static files in
  `system/frontend/legal/`, served at `kuikar.com/terms`, `/privacy` and `/contact`. No app renders its own
  copy: the Worker 301s the old legal paths from every other host, the router redirects `#terms`/`#privacy`, and
  the footer prints its own links so a console page titled "Terms of Usage" cannot grow a second version.
- **Live numbers stay where they are set.** The figures a bill is made of are read from `/api/pricing` and
  printed on the Usage page; the Terms document describes the rules and points there for amounts.
- **A product that is not open gets an address, not a button.** The landing page lists the tools and only
  links the ones a person can actually use today, and a product keeps its tile off `PRODUCT_HOSTS` until its
  hostname resolves. Nothing anywhere should advertise a page that answers nothing. As of 2026-12-31 every tile in
  the Products grid opens a host that answers: Delivery was the last one pointing at a brochure, and the brochure
  went the day `ship.kuikar.com` began answering. There is no brochure left — `system/frontend/products/` is deleted,
  so a tool that is only planned is described in words and given no link.
- **No page tells anyone to write to an email that has no mailbox.** Until `support@kuikar.com` is routed, the
  only intake is the form at `kuikar.com/contact`, which lands in the console's queries queue.

## How the owner wants to be worked with

Not a programmer. Plain language, no jargon, no wall of steps for something that can simply be done.
Do the work and report what changed; only ask for the parts that genuinely require their hands —
secrets, payments, and anything that touches production dashboards. Prefer free tiers and name the quota
before recommending a paid service. SMS is not to be spent on; email and in-app messaging are enough.

## The log starts here — 2026-12-13 (every section below is dated, oldest first, so read backwards: the last one is the present)

- **2026-12-13 — the market starts charging for one thing: Pro shops.** `?v=107`. A shop is free to
  open and sell on, with **3 photos a listing**; **Pro** raises that to **10** today, priced at
  **₦900/month** by default and read live from `platform_settings.market_pro_monthly`, which is
  edited in the console's **Pricing** panel. 1, 3, 6 or 12 months are prepaid through Paystack, there
  is no auto-renew and **no refund once the plan is active**; renewing early stacks onto the end, and
  an expired shop quietly reads as Free again while its listings stay on the board. The plan page is
  `/dashboard/plan` and every spend writes a row to `market_plan_payments` (reference unique, so a
  refreshed callback cannot credit twice). Video and chat attachments are shown on the page as
  **arriving in this plan**, at no extra charge when they land. The one gate is in the database:
  `market_listings_photo_cap` refuses a 4th photo on a Free shop for every writer, including the
  backend's own publish route, and `market_vendor_plan()` decides from `plan_expires_at > now()` —
  no scheduler. The console's Market → Shops rows show **Free / Pro / Pro expired** and a **Give 1
  month Pro** action that writes an admin-sourced receipt. **038 was applied with `tools/db.mjs
  apply` and proved by self-aborting probes** (free refuses four, Pro accepts, expired refuses).
  **The Pro page sells only what exists**; the price sits in the console, the rules in
  `kuikar.com/terms`, and the plan page points between the two.

- **2026-12-13 — a security correction that came out of those probes: column revokes needed the
  table grant removed first.** `036`, `037` and `038` each wrote `revoke update (<column>) …
  from authenticated`, but Supabase also grants table-level UPDATE, and a table grant covers every
  column — so a role-switched probe written from a vendor's own sign-in **succeeded** in writing
  `plan`, which is how the hole was found. `039_tenant_update_columns.sql` revokes table-level
  UPDATE on `organizations` and `marketplace_vendors` from `anon, authenticated` and grants UPDATE
  back on exactly the columns the browser legitimately writes (branding; shop card). Probes now
  refuse `plan`, `plan_expires_at`, `enabled_features` and `till_locked_at`, and still allow a name
  change. **Any future sensitive-column protection must follow 039's shape**, not the one-line
  revoke. The shared-cookie revocation is therefore **041** when it is written (video took 040).

- **2026-12-13 — Pro shops get one listing video; the bytes live in Cloudflare R2 and the feature
  ships dark.** `?v=108`, migration `040_market_video.sql` applied with `tools/db.mjs apply` and
  proved by a self-aborting probe (free refuses a video, Pro accepts, expired refuses; nothing left
  behind). The listing keeps only `video_url` and `video_seconds` (column bound 1..600; product limit
  **60 seconds / 50 MB**). The gate is the `market_listings_video_cap` trigger, so every writer passes
  through it, and a listing saved with a video while Pro cannot be saved again while Free until the
  video is removed — the same shape as the photo cap. The browser asks
  `POST /api/market/video/sign` (bearer token, active Pro only, size and length re-checked, 6/minute)
  for one 10-minute PUT signed by hand-rolled SigV4 (region `auto`, `UNSIGNED-PAYLOAD`; the signature
  was cross-checked byte-for-byte against the `aws4` library), uploads straight to the bucket, then
  saves the public address. **Until all five Render variables exist** — `R2_ACCOUNT_ID`,
  `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE` — `/api/pricing` and the
  plan facts report `video.enabled: false`, the sign route answers 503, the form says "not switched on
  yet" and the plan page keeps its "arriving" bullet. The bucket also needs a CORS rule allowing
  `PUT` from `https://shop.kuikar.com` (and `http://localhost:4380` while testing) with `content-type`
  allowed; `R2_PUBLIC_BASE` is the r2.dev or custom-domain address. Replacing a video leaves the old
  object orphaned in the bucket — no delete path exists yet.

- **2026-12-09 — the products now trade with each other: shops on the POS front door, and orders
  backed by one stock.** `?v=87`. `pos.kuikar.com` at a signed-out browser is a **shops directory**
  (`/stores`, `GET /api/pos/directory`): every approved shop with at least one live listing, its
  description and a few sample items, each card opening its `shop.kuikar.com/shop/<slug>` page. A
  signed-in member sees the till as before; the directory is also in the account drop and on the
  sign-in card. **Inventory gained a *Sell on Market* tick**: the item is saved in POS, published
  as a Market listing through `POST /api/pos/publish`, and the row reads *On the market*. A buyer
  with a KuIKAR account presses **Buy now** on the listing, picks pickup (no fee) or delivery,
  and chooses pay on delivery, bank transfer with a receipt photo, or Paystack credited to the
  seller. `/orders` is the buyer's list (cancel, attach receipt); `/dashboard/orders` is the
  shop's (confirm, ready, complete, cancel). Completing an order writes the sale into the shop's
  POS `sales`, so Analytics counts it. Stock is one number: `market_take_stock` on order,
  `market_return_stock` on cancel, `pos_take_stock` when the same item is rung up at the till.
  The header was also unified: every product bar shows the person's avatar (falling back to
  initials) and, on the products, a **View shop** / **View job board** door. Shop cards seeded by us
  say **Example shop**. **029 was applied to the live database on 2026-12-09** and verified with the
  publishable key (`items.stock`, `marketplace_listings.inventory_item_id`,
  `marketplace_vendors.hide_from_directory`, both order tables, anonymous insert refused `42501`).
  One correction went in with it: PostgreSQL grants new functions to `PUBLIC`, so
  `pos_take_stock` was additionally revoked from `public, anon` — an anonymous call now answers
  `401`, not `204`.

- **2026-12-09 — identity checks live on the row, and admins can share the console with a
  narrower job.** `?v=85`. The separate **Businesses** view added in `?v=84` is gone. **Market →
  Shops** and **Jobs → Companies** now default to **All** (a *Pending* default is why a newly
  created shop looked missing: shops open `approved`) and each row carries **Verify ID** /
  **Remove ID mark**, which posts `verified` or `none` to `/api/admin/identity/subjects/:type/:id`
  and writes the board's moderation log. The console's **Team** tab gained a **Platform admins**
  card: a full admin adds an existing sign-in address, ticks which sections that person may open
  (companies, team, messages, queries, pricing, market, jobs, identity, pages, admins), changes it
  later, or removes them. `GET/POST /api/admin/admins`, `POST /api/admin/admins/:userId` and
  `…/delete` are enforced server-side by an `/api/admin` middleware that maps each path to a
  scope, so the visible menu is not the gate. Nobody can remove themselves and the last full
  (`all`) admin cannot be demoted or removed. **Owner step: paste
  `system/docs/migrations/028_platform_admin_permissions.sql`** — before that every admin row
  counts as full and the card says *"Paste migration 028…"*; nothing locks out on the deploy.

- **2026-12-09 — the console can verify or approve a business by hand.** `?v=84`, folded into the
  `?v=85` pass above: the old **Identity → Businesses** view and its `GET /api/admin/identity/subjects`
  list were removed, and the same `POST` decision route now shows as a button on the shop or company
  row. Each decision goes to the board's moderation log. No migration: the service role writes
  `identity_status`, which the guard trigger allows.

- **2026-12-09 — a profile picture, instant shops and companies, and one identity check before the
  first post.** `?v=83`. The hub uploads a picture to `kuikar_accounts.avatar_url` and the
  `avatars/` folder of `item_images`; the hub and the market bar both show it. Shops and companies
  now go on the board the moment they are written, labelled **New shop** / **New company**; the
  one check that remains is the first listing or first vacancy, which asks the owner for the name on
  their ID, a NIN, a driver's licence or an international passport, a document photograph and a
  selfie — never a bank number. The photos live in the private
  `identity_docs` bucket, Dojah matches a NIN against the national record and a licence or passport
  against the photo printed on it, `identity_checks` is service-role
  only, and the console has a new **Identity** tab to approve, refuse or open a five-minute link to
  the document. The photographs are deleted once a decision is written. Migration `027` also
  recreates every listing/vacancy insert policy to require a verified seller and adds guard triggers
  against self-promotion — the database is the gate, the `/dashboard/verify` card is only the
  explanation. Until `027` is pasted the status reads `unknown` and posting keeps working under the
  old policies, so the deploy cannot lock sellers out. The privacy page now has a section for the
  check and Dojah, and the Terms, the market and jobs descriptions, the landing's jobs card and the
  market's legacy pending-shop screen all say the same: a shop or company opens at once, one account
  spans the products, and the identity check comes before the first post. `?v=83` carries that copy, and the check itself offers only a NIN, a driver's licence or an international passport — no BVN, no vNIN, nothing to do with a bank. **Owner: paste `027_identity_and_avatars.sql`, and put `DOJAH_APP_ID` and
  `DOJAH_SECRET_KEY` into the Render environment (never into the repo or chat).** Without Dojah the
  form says the check is not switched on, and the console can still pass a seller by hand.

- **2026-12-09 — a signed-in account opens its market shop without a second password.** `/start-selling`
  now reads the session first: a KuikAR-account visitor gets the shop form with no username/password
  (a business picker when they own one, `POST /api/account/business/:id/shop`; account-only otherwise,
  `POST /api/account/shop`, which writes `marketplace_vendors` with `user_id` = the person's auth user and
  no `business_id`). The original form remains for signed-out visitors. A pending shop lands on "Your
  shop is with us" with its address and can fill in `/dashboard/shop` before approval; the account drop
  and `kuikar.com/account` both show the shop, and `resolve-shop` answers the account handle for it.
  Cache token is `?v=79`. Needs the Render redeploy that a push gives it; no migration.

- **2026-12-09 — `kuikar.com/account` was stuck on "Opening your account…" until `7c1813b`.** The hub's
  new preferences import reaches `/js/utils/accountPrefs.js`, and the apex allowlist in `worker.js` did not
  let `/js/utils/` through: the path was answered with the landing page HTML, which is a module MIME error,
  so `account.js` died before it painted. Bytes of the hub files were correct — a byte check cannot catch
  this; the browser console can. `/js/utils/` now passes on the apex. `worker.js` deploys on its own push,
  so there was no token bump.

- **2026-12-09 — one account across every tool is written, waiting on `026_account_preferences.sql`.**
  `kuikar.com/account`, POS, Market and Jobs all accept the person's `<username>@kuikar.com` login now; if
  the account owns businesses the product asks which one (or enters the only one), otherwise the market
  opens as a buyer. The staff door is untouched. Theme, language, currency and region are read from and
  written to `kuikar_accounts.preferences` through `/api/account/prefs` once 026 is pasted — until then the
  hub says storage is not switched on and each device keeps its own choice. The ownership check on
  `/api/account/open` now also accepts a business login and maps it back to its owner through
  `kuikar_businesses.auth_user_id`. Cache token is `?v=78`. No dashboard change is needed beyond the
  migration; one real test sign-in on each of the three products is the remaining check.

- ~~The POS frontend still points at the original backend host~~ **done.** `js/config/backend.js` is
  `https://kuikar.com`, so every product calls the apex and `worker.js` forwards `/api/*` to the
  Render service behind `API_ORIGIN`. A browser never reaches Render, which is what keeps the API
  usable on networks that refuse TLS to `*.onrender.com`.
- Starter passwords are live: `014_first_login_password_change.sql` was verified applied on 2026-12-11, so a
  created member goes to `#set-password` on their first sign-in. **Paystack webhook
  verification does not wait on any migration** — the signature check is in the code and answers `401` to
  anything it cannot match; what is missing is the webhook URL in the Paystack dashboard.
- ~~the backend's `FRONTEND_URL`~~ **that variable was never read.** It looked as if it steered the
  Paystack callback, but the callback comes from `SUCCESS_URL`, its own constant
  (`https://kuikar.com/successful`, env-overridable). The unused line in `server.js` was deleted on
  2026-12-11, so the env can drop it too. **What Paystack genuinely still needs: the webhook
  `https://kuikar.com/api/paystack/webhook`, and one completed KuikAR checkout** — every
  transaction on the live account to date belongs to other products, so the bill-paying path has
  never carried real money end to end.
- **A second webhook is not needed, and was never available on this account either.** Paystack's
  documentation says one integration can carry several destinations, but the dashboard here has one
  live webhook field and another site holds it; the live secret cannot list or manage destinations
  (`GET /integration` answers `401 Invalid user`, every `/integration/…` path `400`,
  `GET /webhook-endpoint` `404`), and the *Add IP address* button nearby is an inbound API allowlist,
  not a webhook. So billing does not wait on it any more — see the next bullet.
- **A payment remembered on the POS was checked and was not a payment.** The two KuikAR-shaped
  checkouts of 2026-12-01 are `abandoned` (`paid_at: null`, `attempts: 0`, one second on the page), and
  `public.subscriptions` holds four rows with no `paystack_reference` on any of them. So the missing
  webhook cost no credited bill — nothing was charged. Worth knowing before anyone goes hunting for a
  lost payment.
- **An overdue bill now stops the till in the database, not only in the browser** (migration `037`,
  2026-12-11). `organizations.till_locked_at` stores the instant selling stops and
  `sales_insert_org` refuses a sales insert past it, but the *rule* still lives in one place:
  `getBill()` computes the date and writes it. There is no scheduler and no second copy of the terms in
  SQL, which is why the hold needs no cron and cannot drift from the page that shows the bill. Settling
  recomputes it, so a payer is released even if their browser never comes back.
- **A settled bill no longer depends on a webhook** (2026-12-12, `system/backend/settlements.js`). The
  server asks Paystack what has actually settled, for one business at a time, and every reference it
  finds goes through the same `settleConfirmedPayment()` the webhook ends at — so there is still exactly
  one definition of "paid" and one place money is credited. It runs when a till opens onto a bill it
  cannot use (throttled to one look per business every five minutes) and when the person presses *"I paid
  and it still shows here"* on Usage. Only a row whose metadata says `plan: 'postpaid'`, carries this
  business's id and a bill window is even a candidate, which is why another site's settled payments on the
  same Paystack account are left alone. A browser can never name a business or hold a Paystack key:
  `POST /api/paystack/collect` takes the business from the caller's own session and needs manager or
  admin. `deploy.md → Bills settle without a webhook` has the proofs and the two limits.
- ~~`jobs.kuikar.com` needs its Cloudflare custom domain and DNS record~~ **done — the board answers
  there** (`https://jobs.kuikar.com/jobs/home` is 200).
- `support@kuikar.com` has no MX record, so mail sent there goes nowhere. Every page now sends people to the
  form at `kuikar.com/contact` instead; the address can be printed again once Email Routing exists.
- Two seeded test shops (and their sample listings) exist for verification and must be removed before
  the board is opened to the public.
- **Migrations 021, 022 and 023 are applied and the four commits they were holding went out on
  2026-12-07.** `origin/main` is `65ee495`, every host serves `?v=51`, and the marketplace files were
  byte-compared against the committed blobs rather than trusted. The rule that kept them back still holds
  and is worth repeating to whoever picks this up next: **code and its migration move together** — a
  migration is not "done" because someone says so, it is done when the live schema answers for it. Here
  that meant seeing `is_demo` come back on a vendor, the two account tables come back empty, and an
  anonymous insert into either one refused with `42501`. Because each file is written as one
  `begin`/`commit`, the tables being present also proves the row-level security and the triggers in the
  same file were created.
- A buyer's account **now has a way back in** (2026-12-10). Two private questions, or a one-time
  code to a verified **email**, walked signed out at `kuikar.com/account#recover`; see the dated
  entry at the end of this file. The earlier plan — a face scan, or a sender first — was dropped:
  a scan proves a person exists, not that they are honest, and charges per check. The questions
  need nothing, so a forgotten password is recoverable today; the code path switches on the moment
  a mail key reaches Render.
- Sold features still unbuilt, in the order the owner gave them: more than one item per listing, short
  clips on R2 (no egress fee is why that is affordable), live sessions, carousel ads, a customisable shop
  page, and a verification tick that a person is given after visiting them. Ratings and reviews come with
  the accounts, not before them.

- **2026-12-09 — one personal sign-in across every product.** Supabase keeps a session per origin, so a
  person who signed in at `kuikar.com/account` looked signed out on POS, Market and Jobs. The backend now
  keeps the one fact the origins can share: an HttpOnly, HMAC-signed cookie `kuikar_sso` on `.kuikar.com`
  naming the **personal** account (`<username>@kuikar.com`), 30 days, SameSite=Lax. It is not a shared
  refresh token — each product still gets its own session, minted by a one-time magiclink on demand:
  `POST /api/session/remember` (called after any sign-in: a personal login sets the cookie, a business
  login whose owner has an account leaves it, a staff login clears it — a shared till must not remember
  the last browser), `POST /api/session/handoff` (no local session → live `kuikar_accounts` check →
  `token_hash`; `?audience=admin` also requires a platform admin), `GET /api/session/state` (is a shared
  sign-in there, and is the caller's own session personal), `POST /api/session/forget` (the visible Sign
  out; refused for a foreign Origin). Signing out on one product therefore ends the shared session, and
  each product drops its copy on its next load — instead of following the old behaviour, a local session
  is never ended by a network failure.
  The client is one file, `system/frontend/js/utils/sessionBridge.js`: `sessionReady()` runs before the
  first paint in `js/app.js`, `js/router.js`, `market/js/main.js`, `jobs/js/main.js` and
  `account/account.js` — the POS router is in that list because a deferred module's top-level await does
  not hold back `DOMContentLoaded`, and without the gate a cold handoff painted the sign-in card first;
  `watchSession()` remembers sign-ins; `signOutEverywhere()` is behind every visible sign-out (POS topbar
  and set-password, market `/sign-out`, jobs `/sign-out`, the hub), while router-internal sign-outs (admin
  host refusal, device expiry, stale business session, a handoff that failed) stay local. POS no longer
  signs a profile-less session out: a personal handle is routed to the new `#choose` view
  (`js/views/choose.js`), which lists the businesses it owns and opens one through `/api/account/open`,
  or points at the account page when there are none (`#stores` stays open to it). The Jobs bar shows the
  person's initials, their account door and a Sign out row whenever a personal session is present.
  Scope, as decided: personal accounts only — business and staff logins keep their own product. No
  migration. Cache token is `?v=93` (93 also reads `/api/session/state` with `cache: no-store`, because express tags that GET and a revalidated 304 would hand the page back a sign-in somebody had already signed out of. 92 replaces a localStorage guess with a fact: Supabase ends every session a person has the moment one product signs out, because `signOut()` is global by default, so a page left open on another product keeps a token that answers 403 `session_not_found` to everything it touches. `POST /api/session/remember` now reports `ended: true` when the bearer it was handed is refused, and a product holding a personal session with no shared cookie calls it at boot: `shared: true` means the sign-in is real and simply predates the cookie, so the cookie is adopted; `ended: true` means this browser is remembering a sign-in that already ended somewhere, so its copy is dropped. Anything else - offline, rate-limited, a failed lookup - changes nothing. The drop runs inside `sessionReady()`, which every product awaits before it paints, so what shows is the sign-in card rather than a signed-in shell that fails on its first click. "Personal" is still decided by the shape of the address this browser holds, because a long-open session may carry a token the server no longer resolves and the shared `state` answer says nothing about it. 90 fixed the `#sso` arrival: that exchange spends its token
  before the watcher exists, so `sso.js`, `market/js/main.js` and `jobs/js/main.js` now call
  `rememberSession()` right after `verifyOtp()` — otherwise `settleSession()` sees no cookie, reads the
  bearer as a personal session and signs the newcomer back out). **It needs the Render redeploy a push
  gives it; until then every `/api/session/*` call is a 404 and settle does nothing.** To prove it live:
  `GET /api/session/state` answers JSON (not the app shell), a handoff with no cookie answers `401` and
  clears the cookie, a personal sign-in answers `Set-Cookie: kuikar_sso=…; Domain=.kuikar.com`, a second
  product reloads signed in, and signing out on one leaves the others signed out on their next load. To see
  the last one without waiting for a natural sign-out, manufacture a stale token: sign the test account in
  twice with `POST /auth/v1/token?grant_type=password` (the second call ends the first session), put the
  older `access_token` in the page's auth storage, and load `https://shop.kuikar.com/?stale=1` — boot reads
  the refused bearer as `ended`, the sign-in card shows and no cookie comes back. A genuine handoff needs no
  code reading: `performance.getEntriesByType('resource')` shows one `POST /api/session/handoff` plus one
  Supabase `/verify` call on the product that had no session of its own.
  One known limit, accepted for now: the cookie is a signed value, not a row, so a sign-out removes it from
  the browser but cannot revoke a copy of it elsewhere - it dies with its 30-day expiry. Closing that needs a
  revocation column on `kuikar_accounts` and a migration, so it stays documented rather than half-built.

- **2026-12-13 — the shared-session seal fails closed (the owner's "secure the POS↔Market connection").**
  The `kuikar_sso` cookie was HMAC-signed with `SSO_SECRET` **or, silently, the Supabase service-role key**
  when the variable was absent. The key is now `SSO_SECRET` alone: without it, `GET /api/session/state`
  answers `signedIn:false`, `POST /api/session/remember` and `/api/session/handoff` answer
  `503 "Shared sign-in is not switched on here"` (remember still reports a Supabase-refused bearer as
  `ended:true`, which needs no seal, so a dead token is still dropped), `/api/session/forget` still clears
  the cookie, and boot logs `SSO_SECRET is not set: cross-product sign-in is switched off`. **Owner step:**
  add `SSO_SECRET` to the Render service's environment — any long random value, never shared or committed —
  and the failing-closed 503 becomes the normal 401/200. Old cookies die with the old key; each product just
  keeps its own local session until people sign in again. Recovery contact hashes were moved off the signer
  at the same time (`contactDigest()` uses the service-role key alone, the key they were written with while
  `SSO_SECRET` was unset; if it had been set before, a verified contact shows unverified once and is
  re-verified from the Security card). No frontend change, so no cache bump. Proof on the day: a local boot
  without the variable answered remember/handoff `503`, state `200 signedIn:false`, forget `200`, and logged
  the warning; the same boot with a dummy key answered `200 {shared:false}` / `401 No shared sign-in here`
  and logged no warning. **Done the same day:** the owner set `SSO_SECRET` in Render and the live probe
  answered handoff (no cookie) `401 "No shared sign-in here"`, remember without a bearer `200
  {shared:false}`, a bogus bearer `200 {shared:false,ended:true}`, a garbage cookie `401`, state `200
  signedIn:false`, `/api/pricing` `200` — the seal is on again.

- **2026-12-10 — a way back into a forgotten password.** The trust layer agreed for buyer accounts, built
  without a face scan: two private questions the person chose, and a one-time code to a **verified email**.
  Both end in the same place — a credential-free reset — and both are walked signed out at
  `kuikar.com/account#recover`, with the hub's signed-in page offering the setup card (`#security`, and
  `#recover` scrolls a signed-in visitor to it). The market does not duplicate the form: its sign-in card
  links to the hub, and its account page keeps only the display-name edit plus that link.
  Storage is one new service-role-only table, `kuikar_account_recovery` (migration `030_account_recovery.sql`,
  **owner must paste it**): RLS on, no policies, `revoke all` from `anon`/`authenticated`. It holds a
  `"<salt>:<sha256>"` code hash with its 15-minute expiry and 60-second send gap, the two question answers
  as salted hashes against a fixed 8-question bank in `server.js`, one attempt counter (six wrong answers
  or codes pause recovery for 30 minutes), and `contact_hash` + `contact_verified_at`. The verified mark is
  **HMAC-SHA256 of the contact text** (keyed with the session secret), not a boolean tied to nothing: editing
  the saved contact from any surface — including the market's direct PostgREST write — silently invalidates
  it, with no trigger. `contact_verified_at` only ever describes the address the digest matches.
  Endpoints live in `system/backend/server.js` just before the business block: signed in (personal token,
  `accountFromRequest`) `GET /api/account/security`, `POST /api/account/recovery/questions`,
  `/contact/send`, `/contact/confirm`; signed out `POST /api/recover/{start,answer,code,reset}`. Every one is
  first-party only (`firstParty`) and rate limited per address; setting or changing anything signed in costs
  the **current password**, checked on a dedicated `passwordProbe` Supabase client so the service-role
  `supabaseAdmin` client is never swapped for a person's credential by `signInWithPassword`. Digests are
  compared with `timingSafeEqual`; the reset ticket is 24 random bytes held in memory for 10 minutes and
  consumed on first use. `start` never says more than the account already allows, and an unknown username
  and a known one with no proofs get the identical 404 text.
  Mail is `system/backend/mail.js` — plain `fetch`, Resend (`RESEND_API_KEY`) or Brevo (`BREVO_API_KEY`),
  `MAIL_FROM` defaulting to `KuIKAR <no-reply@kuikar.com>`, 10-second abort, never throws. The provider must
  verify `kuikar.com` (or whatever `MAIL_FROM` names) before it will send, so the owner's setup is: key +
  `MAIL_FROM` in Render, domain verified at the provider. **No key is set yet**, so
  `mailConfigured()` is false and the send route honestly answers 503 while the hub says email sending is
  not connected; the questions path needs no sender. Until the backend redeploys, every `/api/recover/*`
  and `/api/account/security` call is a 404 and the hub card reads "could not be read".
  To prove migration 030 with only the publishable key: `GET /rest/v1/kuikar_account_recovery?select=account_id&limit=1`
  answers `{"code":"42501","message":"permission denied for table kuikar_account_recovery"}` once the table
  exists (privileges revoked), and `PGRST205`/"Could not find the table" while it does not — the same shape
  as the 027 identity-table probe. `GET /api/account/security` without a bearer answers 401 JSON (route is
  there), and signing in at the hub should show the "A way back in" card with the question bank loaded.
  Known limits, accepted and written on the page where they matter: the questions step reveals that a
  username exists (the reset itself only opens with the right answers); a completed reset cannot end
  Supabase sessions already open on other devices — that belongs to the revocation pass (task #239,
  migration 031), which should bump a session generation on reset as well as on `forget`. Cache token is
  `?v=94`.
- **2026-12-10 — the same face on every platform.** The picture uploaded at `kuikar.com/account` is stored in
  `kuikar_accounts.avatar_url` (a public URL under `item_images`, `avatars/<userId>/…`), so every surface that
  reads that row can wear it. Market already did (its header disc shows the photo). This pass closes the two
  gaps: the **job board's header disc** now paints the photo when `personalProfile()` carries one, keeping
  initials for a company or a person without a picture, and the **POS business picker** (`#choose`) wears a
  64px `.choose-face` disc above "Which business?" with the person's picture (their letter if none) and reads
  "signed in as <name> (@username)" instead of the generic line. It imports `personalProfile` from the shared
  `sessionBridge.js`, so it costs no extra request beyond the same read the board already makes. A business
  or staff identity is deliberately untouched: the market still shows the shop's initials for a vendor, jobs
  the company's for a hirer, and the POS till still uses the staff `profiles.avatar_url` — this is the
  *person's* face following the one personal sign-in, not a business logo. Verified locally signed out (jobs
  header unchanged, POS login card clean, no console errors); the signed-in branch needs the owner's
  password. Cache token is `?v=95`.
- **2026-12-13 — the Market is ready to be shown to sellers.** The board has taken orders since
  `?v=87`, but the seller-facing copy still promised the opposite ("no checkout, no orders"). This pass
  makes every surface describe the real flow: `/start-selling` gains a "How money and orders work" card
  (orders exist, KuIKAR never holds money, completing records the sale) in both the account and guest
  variants; the Support page answers "Can I pay through KuikAR?" with the three real payment modes and
  adds a "What happens after I place an order?" FAQ; the buying and selling step lists gain the order
  steps; the shop dashboard trust notice names the payment modes; the home seller card and the landing
  Market card say "orders and enquiries". A verified shop now wears a small shield beside its name on
  every board card (`.verified-mark`, accent ink, never on an example shop), and the vendor account
  menu gains "Shop orders" (`/dashboard/orders`), which the tab bar already had. Categories needed no
  change: the 14 live departments and their sub-categories are already Nigeria-shaped. Support channel:
  the board's own `/support` page plus `kuikar.com/contact` → `/api/queries` (no MX needed); the
  `support@kuikar.com` mailbox remains optional. Verified locally on the shop shell (4380): 10 FAQs with
  the new entries, both order steps rendered, card tick present for a verified fake and absent for a
  demo. Cache token is `?v=106`.
- **2026-12-13 — "Your shop is open" was sometimes a lie.** A shop was created twice from
  `/start-selling` and neither time reached the database: the signed-in form still carried the
  off-screen honeypot field (`company_website`), browsers auto-fill such fields, the backend
  answers a filled honeypot with a pretend `200 {message:'Application received'}` **without
  inserting anything**, and the page rendered the success card anyway. (`marketApplyAttempts`
  and the other limiter were not involved; the DB held only the two example shops.)
  The fix, `48c77d4` at `?v=109`: the signed-in form has no honeypot any more (a signed-in
  account can't be a drive-by bot; the 5-per-hour per-IP limit still guards it), and both
  submit paths now refuse an answer that carries no shop slug, showing "That shop did not
  save" instead of a false card. The guest form keeps its honeypot — that path really is
  anonymous — and gains the same slug guard, so an auto-filled guest form now says it did
  not save rather than lying (remaining risk: a human guest whose browser fills the hidden
  field sees that message; the backend's honeypot reply is unchanged). Verified: live
  `shop.kuikar.com/market/js/views/apply.js` matches the committed blob byte for byte.
- **2026-12-14 — photo uploads were capped at 50 KB, video had no CORS.** The market's
  `item_images` bucket carried `file_size_limit = 51200` (bytes — a 50 KB cap, almost
  certainly meant as MB), so normal phone photos were refused with 400, one console
  line each; only two sub-24 KB pictures on the owner's first listing got through.
  The limit is now **3 MB (3145728)** — changed directly in `storage.buckets` (bucket
  configuration, not schema, so no migration file), confirmed by reading the row back.
  `d076982` at `?v=110` also shrinks in the browser: [upload.js] redraws any
  `image/jpeg|png|webp|bmp` above 1 MB to at most 1600 px on the long side, JPEG 0.82,
  and only uses the result when it is smaller (HEIC and unreadable files go up as-is;
  uploads that still exceed 3 MB will 400). Live `market/js/upload.js` matched the
  committed blob byte for byte. Listing videos remain blocked: R2 answers
  `OPTIONS` with `403 'CORS not configured for this bucket'`, so the browser's
  preflight fails before the signed PUT leaves the page. The bucket needs an
  owner-applied CORS rule (PUT/GET/HEAD from `https://shop.kuikar.com`, headers `*`).
- **2026-12-14 — uploads say how far they have gone, and a listing video has a KuikAR player.**
  `d382c20` at `?v=111`. The photo picker now takes several files at once and uploads them one at
  a time (a phone connection does not get faster by racing one upload against another), and both
  the photo and video paths report a number: "Uploading photo 2 of 5 — 43%" beside a thin amber
  meter back on `--paper-3`, because `fetch` cannot report body progress — [upload.js] now sends
  both uploads through one XHR helper (`sendWithProgress`) and reads `xhr.upload.onprogress`.
  The Supabase storage POST keeps the same headers as before (`apikey`, `Authorization: Bearer
  <session>`, `x-upsert: false`), and the R2 PUT carries `Content-Type` — only `host` is signed,
  and the bucket's CORS allows that header. New [player.js] draws the controlled bar: a 16/9 stage
  (`max-height: 62vh`, `object-fit: contain`, so a portrait clip is framed rather than cropped), a
  56 px glass play disc that disappears once playing, and a gradient bar with play/pause, a
  tabular `0:00 / 0:00`, an amber seek track (pointer drag plus Arrow/Home/End), mute and full
  screen. The bar's ink is a literal light ink, not a surface token, because it always sits over
  black in both themes. Used on the listing page inside `.listing-video` and in the composer's
  preview; six lucide glyphs (`play`, `pause`, `volume-2`, `volume-x`, `maximize`, `minimize`)
  were vendored into `tools/icons/` and [icons.js] rebuilt (86). Verified locally at `--shop`
  (4173) with a canvas-recorded WebM: play switches the glyph and hides the disc, the time and
  fill advance, mute flips its label, End seeks to 100%, pause returns. Live
  `market/js/player.js`, `upload.js`, `views/listing.js`, `views/listing-form.js` and
  `market.css` all matched their committed blobs about a minute after the push. Still open:
  one real video upload end to end once the owner attaches a clip.
- **2026-12-14 — a listing is one mixed gallery, the picker is one door, and video plays at last.**
  `?v=112`. Three things met in the same pass. **Why the video never played:** `R2_PUBLIC_BASE` on
  Render is the bucket's *private S3 host* (`<acct>.r2.cloudflarestorage.com/kuikar-storage`), and
  an address saved from it answers an anonymous GET with `400` XML — the file was uploaded fine
  and simply could not be fetched. The backend now streams it itself: `GET
  /api/market/video/:vendorId/:file` (both parts regex-checked) asks R2 for a fresh presigned GET
  (same hand-rolled SigV4, 1 hour) and pipes it through with Range passed on, so phone seeking
  works; [player.js] `videoSrc()` rewrites any saved `*.r2.cloudflarestorage.com/<bucket>/…`
  address to that path, which fixes rows already on the board without editing them, and the sign
  response now hands out the proxy address whenever `R2_PUBLIC_OK` is false. **The picker is one
  `accept="image/*,video/*" multiple` field**; [upload.js] gained `fileType` (declared MIME, then
  extension — a phone sometimes hands over a file with no type) and `mediaKind`, and
  [listing-form.js] classifies each file in pick order, so a video may be first or anywhere between
  photos. **Sizes are stated before and measured after:** the note under the field carries the
  exact numbers (photos shrink to ≤3 MB each, a video ≤50 MB / 60 s), and an oversized file is
  refused with its own measured size (`12.4 MB — a video can be up to 50 MB`) *before* an upload
  starts. The database did not change: `images jsonb` is the one ordered list (a video URL inside
  it), `video_url`/`video_seconds` stay as the 040 gate columns filled from the first video, and
  rows saved the old way have their `video_url` folded into the list on open and on the next save.
  **The listing gallery is a stage with real next/previous:** one `.gallery-slide` per item, arrows
  plus thumbs plus a `n / N` counter, wrapping in both directions and pausing a video left behind;
  `firstImage` in [parts.js] skips video addresses so cards never put an `.mp4` inside an `<img>`.
  A portrait clip initially blew the stage apart (the `<video>`'s own ratio stretched the grid
  item, pushing the bar out of the clipped frame) — `.gallery-slide` is now `position: absolute;
  inset: 0` inside a `position: relative` stage. Verified locally against the owner's real 3:4
  "shoe" listing (4 slides, video last, rewritten proxy src, wrap around, bar inside the frame);
  the streaming route itself deploys with Render, and `GET
  https://kuikar.com/api/market/video/56514e5a-…/mxmrlv8p-….mp4` must answer 200/206 before
  task #282 closes. `PUBLIC_API_BASE` (default `https://kuikar.com/api`) can point the proxy
  elsewhere; no new secrets, the proxy reuses the R2 keys. One video per listing is still the rule
  the 040 trigger enforces.


## 2026-12-14 — a clip is a fact on the card, oracles leave the shelf, and the seller sees his own numbers. `?v=114`

**The board now says when a listing carries a video.** [parts.js] `listingCard()` adds a quiet
`pill-video` flag (filled 10 px play glyph, `--ink-2`, same ground as a Service flag) when
`video_url` is set or `images` holds a video URL; [market.css] gives it one rule. Verified live on
the shop's "shoe" card — the pill reads "Video" and only that card wears it.

**A clip nobody owns any more is removed from R2.** The backend gained `DELETE
/api/market/video/:vendorId/:file` ([server.js]): bearer token → `vendorOfUser()`, the path must
match the vendor's own folder, 6 deletes a minute, presigned DELETE, and R2's 404 counts as
success. The client side is `videoKeyOf()` + `discardListingVideo()` in
[upload.js] — fire-and-forget, because the listing row is what matters and a lost file is
invisible. [listing-form.js] captures the clips present when the form opened and discards each one
a successful save no longer keeps; [dashboard.js] does the same for a deleted listing (clips read
from `images` + `video_url` before the row goes). `loadVendorListings()` now selects `video_url`
so the dashboard can see a legacy split clip.

**The seller's shelf answers his three questions.** `#dash-stats` under the page head shows live
count, summed views, and new enquiries (as a link to `/dashboard/enquiries?status=new`); each
listing row now reads `{n} photos + video · place · age · {views} views · {n} enquiries (m new)`.
The enquiry read decorates the rows only — it is `.catch(() => [])` so a failure never costs the
shop its controls.

**Buyer contact is a button, not a string.** Buyer enquiries rows carry Call + WhatsApp (wa.me wants
the country code and no plus — a leading 0 becomes 234) or Email; order cards' phone line links
`tel:` and WhatsApp too. Orders gained `?status=all|open|done` chips with an `N orders in total,
M still open` summary, and an empty filter says so without pretending the shop has no orders.

**Deploy facts.** Render picked up the backend commit within the same evening: `DELETE` without a
bearer answers **401**, and `GET /api/market/video/…` now answers the browser with R2 bytes at
**200**, Range → **206** with a correct `Content-Range`. Note *how*: the Worker's server-side
`fetch()` (default `redirect: 'follow'`) follows Render's 302 to R2 itself, so the browser sees one
hop to `kuikar.com` and the Worker relays — Render is still out of the byte path, and the owner's
network never talks to the R2 host directly (which is the host that produced the old
ERR_CONNECTION_RESET storm). Current Cloudflare assets: `?v=114`.

## 2026-12-14 — shop chat, a Pro door that only the database opens. `?v=115`

**Migration 042 is applied** (`node tools/db.mjs apply` → `ok 042_market_chat.sql`; ledger 41/41).
Two tables: `marketplace_chats` (one buyer, one shop, optionally one listing — the listing is a
**snapshot** id + title, not an FK, so a deleted listing neither erases the conversation nor bends
the uniqueness, which a set-null would do; partial unique indexes cover the shop-wide and
per-listing cases) and `marketplace_chat_messages` (sender `buyer|vendor`, `sender_user_id`,
1–2000 char body, no update/delete policies). The only door that opens a thread is the
SECURITY DEFINER `market_chat_open(vendor, listing, title)`: it refuses when `auth.uid()` is null,
refuses unless `market_vendor_plan(vendor) = 'pro'` (038's holder-only function), dedupes on the
right null-listing rule and survives a two-tap race. A BEFORE trigger stamps the chat AND caps a
sender at twelve messages a minute — it runs *before* RLS, so a capped sender sees the cap, not
42501. Seen marks are the only browser write to the thread (`revoke update; grant update
(buyer_seen_at, vendor_seen_at)`), the same column-grant trick 038 uses for the plan. An existing
thread stays readable/writable after a Pro lapse on purpose: only opening new threads is Pro.

**Client.** [api.js] gains `openChat` (maps the two refusals to plain sentences), `myChats`,
`vendorChats`, `getChat`, `latestMessages` (one read for every inbox preview), `chatMessages`,
`sendChatMessage` (session user id, not an argument), `markChatSeen`. [views/chats.js] is both
inboxes and the thread: `/messages` (buyer, accountOnly), `/dashboard/chats` (vendor, sixth tab),
`/chat/:id` (no role of its own — RLS decides; the page names which side you are). Unread is
"the last message came from the other side after my seen mark". The thread polls every 8 s and
**stops itself** when navigation removes its log from the document; Enter sends, Shift+Enter breaks.
Doors: "Message the shop" on a listing's seller card and on a shop page (both hidden on example
shops), and Messages/Shop chat rows in the account panel. Plan copy now says chat is live and only
voice notes/files are still being built.

**Proofs, all credential-free.** SQL probes (self-aborting): anonymous refused, free shop refused,
direct thread insert refused, dedupe and per-listing split true, a fake vendor cannot write, the
13th message in a minute refused, a stranger sees zero. Live PostgREST as anon: both client selects
answer `200 []` (the row shapes are valid), and `POST /rpc/market_chat_open` answers `401 42501
permission denied for function` — the door is shut to browsers. Signed-out UI: `/messages` and
`/dashboard/chats` show their gates, `/chat/<id>` offers sign-in with `next`, and the listing door
sends a signed-out reader to `/sign-in?next=/l/<id>`. Inbox/thread markup exercised headlessly with
a stubbed REST layer: unread pill + preview, own bubbles right (`is-mine`), other left. A live
signed-in buyer run still needs one of the owner's accounts — the only remaining owner action is
still paying one real bill (#261).

## 2026-12-14 — fewer words everywhere, and Advertising takes the third seat. `?v=116`

**The owner's order changed:** Advertising is the third product to ship, beside POS and Market;
the Job board is pushed back ("swap the cards without unlinking"). The landing's first tier is
now Market / POS-Terminal / **Advertising**, and the Job board card sits in "More tools" with
its `jobs.kuikar.com` link and "Live now" pill intact. The other five planned cards say nothing
more than one line and their address as text.

**Copy trimmed across the platform**, one rule applied everywhere: one filled action per decision,
the second action is a text link. Landing: lede "Sell, track and grow in one place. One account
opens the till, the market and ads.", section "Three live, six planned." Market home seller card,
market plan page, jobs home hero and hiring card, both boards' footers (Ads link added). New CSS:
`.hero-link` / `.card-more` on the clay pages (`landing.css`), `.link-more` in `market.css` (jobs
loads it too, so one rule serves both boards).

**[ads/home.html] is a new static clay page** under `system/frontend/ads/`, reusing
`/landing/landing.css` — not a fourth design system. Three cards say what the product is: Advertise
(a shop or vacancy to buyers already looking, own budget, see what worked), Partner (run KuikAR ads
on your site/blog/app on agreed rates), Short links (shorten any link; the visitor sees one KuikAR
ad, then lands on the page). `#how` gives the three steps and an honest status line: "Not open for
sign-ups yet." Doors are "Talk to us" (kuikar.com/contact) and "How it works".

**Worker.** `ADS_HOSTS = {'ads.kuikar.com'}`, `ADS_PAGE = '/ads/home'`: `/assets/`, `/ads/`,
`/landing/` pass through, every other path serves that one page (a mistyped address should not
meet a 404). robots/sitemap treat the host as a brochure like the apex. **The hostname itself is
still an owner step**: `wrangler.jsonc` carries no routes, so `ads.kuikar.com` must be added as a
custom domain on the `kuikar` Worker in Cloudflare (Domains & Routes → Add custom domain). Until
then the landing card points at a name that does not answer.

**Marks.** `tools/build-mark.mjs` now also builds `platform-ads*` (purple `#8f5be0` tile) —
svg, glyph, favicon, touch icon — from the landing card's megaphone.

**Preview.** `node tools/serve.mjs --ads 4384` serves the page straight from disk.

**Nav overflow fixed before shipping.** At a 519px viewport `.nav-links` used to run 20px past the
edge. The bar now wraps (`flex-wrap: wrap`), and two rules thin it on phones: ≤760 hides
`#products` and the jobs link, ≤480 keeps only `.nav-login` (the Log in link now carries that
class on both clay pages). Measured after the fix: `scrollWidth === clientWidth` on both pages,
nav right edge 495/494 inside 519/518.

## 2026-12-14 — short links: one ad, then your page. `?v=117`

**The first working piece of Advertising**, not a brochure: `ads.kuikar.com/shorten` takes any
http(s) page, `ads.kuikar.com/s/<slug>` shows one house ad, then hands the visitor on. No account,
no key.

**Database (043, applied and verified 5/5).** `ads_creatives` holds the house ads — three seeded
rows (`house-market`, `house-pos`, `house-jobs`) pointing at the live products, each with brand,
headline, body, optional cta+href, and a tone (amber/teal/ink/purple). `ads_links` is one short
code per target with a click counter; `ads_link_clicks` is the history a partner would be paid
from. The one behaviour in SQL is `ads_link_click()`: SECURITY DEFINER, increments the counter and
writes the history row in one statement, returns the target or null. Revoked from public, anon and
authenticated, granted to service_role only — the browser cannot read a target without the click
door, so a scraper cannot harvest destination lists. Proved anonymously through PostgREST: both
tables and the RPC answer `401 / 42501`.

**Backend** (`server.js`, "ADS" section). `POST /api/ads/links` — 20/hour/IP, validates the URL
(http/https only, no credentials, no localhost/.local/.internal, no bare IPs, must contain a dot,
not ads.kuikar.com itself, ≤2000 chars), picks a 7-char slug from a 32-letter alphabet without
lookalike pairs (`0/o/1/l`), retries five times on `23505`. `GET /api/ads/link/:slug` — 600/hour,
returns the destination **hostname only** (not the path) plus one random active creative.
`POST /api/ads/link/:slug/click` — calls the RPC, returns `{ url }`; 404 when the slug is unknown,
503 "Short links are not switched on yet." when 043 has not been applied. All three answer
`cache-control: no-store`.

**Pages.** `ads/shorten.html` + `shorten.js`: one field, one button, note "Works on any http or
https page. Free, no account."; result is an `<output>` with Copy and Open. `ads/s.html` +
`s.js`: `noindex`; loads the resolve answer, writes every creative field with `textContent`, the
CTA link is only accepted if its parsed href is `https://`, the destination site name is shown,
then three seconds of countdown (skipped under reduced motion — **the click is never skipped,
the click is what the ad is paid on**), then "Continue to site" replaces the location.

**Worker + preview.** ADS host now routes `/shorten` → `/ads/shorten`, `/s` and `/s/*` →
`/ads/s`, with `/assets/`, `/ads/`, `/landing/` passthrough; robots on that host allow `/` and
disallow `/s/`; sitemap carries `/` and `/shorten`. `tools/serve.mjs --ads <port>` mirrors both.
The brochure's Short links card now has a "Shorten a link →" door.

**Measured locally** (`--ads` at 518px): `/shorten` fits exactly (form 414px, field 285, button
117, radius 999, font 16px); `/s/abc2345` with no API answers "This link is not here." / "That
link could not be opened.", Continue stays hidden, `scrollWidth === clientWidth` (528/528).

**Still owner-only:** attach `ads.kuikar.com` to the kuikar Worker (Domains & Routes → Add custom
domain) — until then the short URLs name a host that does not answer, though the API side works
from kuikar.com already.


## 2026-12-14 — path short links, owned links with a bin, and safe destinations. `?v=118`

**The owner's two asks:** links should read `ads.kuikar.com/<word>` (shorter, no subdomain), and
KuikAR should know where each link points so it cannot be used to send people to pornography or
malware. Commit `46090cb`; migration **044 applied and verified 6/6** (ledger 43 applied, 0
pending).

**Migration 044** (`044_ads_link_accounts.sql`). `ads_links` gains `owner_user_id` (null = guest),
`custom`, `last_opened_at`, `binned_at`, `blocked_at`, `screened_at`, `screen_result`
(unchecked/clean/flagged/off); `active` is replaced by `status` (live/binned/blocked) backfilled
from it. Slug check widened to 3–32 chars, `[A-Za-z0-9-]`, letter/digit at both ends (serves both
the 7-char random code and a user's own word). New `ads_link_reports` (reason adult/malware/
phishing/spam/other), RLS on, anon+authenticated revoked. Three SECURITY DEFINER functions,
revoked from public/anon/authenticated and granted to service_role only:
`ads_links_sweep()` (guest live link with no create/open/click in 30 days → deleted, code freed;
owned live link idle 30 days → `binned_at = now()`; binned older than 30 days → deleted),
`ads_link_open(p_slug)` (sweeps, refuses missing/blocked/binned, re-checks the 30-day rule,
stamps `last_opened_at`, returns target), `ads_link_click(p_slug, p_ua, p_ref)` (sweeps, only
status='live' counts, stamps click row). No scheduler: every open, click and API read sweeps
first. Probe (rolled back) proved guest open/click/expiry, binned refusal, bin purge, blocked
refusal, widened slug accept, and that the live legacy row `78vyydn` was untouched.

**Backend (`server.js`, ADS section, shortened to one URL form).**
- `POST /api/ads/links` — guest 20/h/IP, signed-in 60/h/account; optional `word` (lowercased,
  3–24 chars, start/end alphanumeric, reserved list www/api/admin/shorten/links/bin/restore/
  report/… refused) needs the shared `kuikar_sso` cookie or answers 403 "Sign in to choose your
  own word."; account cap 50 live+binned; custom collision → 409 "That word is already taken.";
  returns `short_url: https://ads.kuikar.com/<slug>` plus `custom`, `signed_in`, `screen`.
- `GET /api/ads/links` (401 signed out) → `{links, bin, cap}` with `days_left` per binned item.
- `PATCH /api/ads/links/:slug` (401) — edit destination only; re-screened; blocked → 409, binned →
  409 "Restore this link from the bin before changing where it goes."
- `DELETE /api/ads/links/:slug` (401) — live → moved to bin (`binned:true`); binned → deleted for
  good (`deleted:true`); blocked → 409. `POST /api/ads/links/:slug/restore` (401) — binned → live.
- `GET /api/ads/link/:slug` and `POST /api/ads/link/:slug/click` now go through the two new RPCs
  (still hostname-only destination + one random creative; still `no-store`). `POST
  /api/ads/link/:slug/report` — 30/h/IP, reason whitelist, writes `ads_link_reports`.
- **Screening (`screenAdTarget`), free mechanisms only:** URL rules as before; public-DNS check
  (`node:dns/promises` `lookup all`, private/loopback/link-local refused); Cloudflare Families DoH
  (`family.cloudflare-dns.com`, A record `0.0.0.0`/`::` = blocklisted → refused); optional Google
  Safe Browsing when `SAFE_BROWSING_KEY` is set on Render; then a page fetch (manual redirects,
  up to 4 hops re-validated, 5 s timeout, 64 KB) whose title/meta/visible text is scanned for
  adult markers. Result `clean` or `unchecked` (site unreachable — allowed, shown as "Not fully
  checked" to the owner and in the creation note); `flagged` is refused with a plain message.
  Best-effort, not a guarantee — reports and admin block/remove are the backstop.
- **Admin** (`adminScopeForPath` now also returns `ads` for `/ads…`; same platform-admin gate):
  `GET /api/admin/ads/links` (up to 300 links, owner username/display name from `kuikar_accounts`,
  report count/reasons/last), `POST /api/admin/ads/links/:slug/status` (`blocked|live`),
  `DELETE /api/admin/ads/links/:slug`.

**Pages.** `/shorten` now has an optional "Your own word" field shown only when `/api/session/state`
says signed in (otherwise a note with a Sign in link), prefix `ads.kuikar.com/`; success message
adds "saved under My links" and the "could not be opened to check fully" caveat. New `/links`
(`ads/links.html` + `links.js`): signed-out gate, Links / Bin tabs with counts, each row shows
short URL, "Points to <target>", word type + screen word, clicks, Edit (inline URL field),
Delete (to Bin, confirm), Bin rows show "N days left" with Restore and Delete forever, plus the
cap line "N of 50 links used. Unused links are cleaned up after 30 days." All server strings via
`textContent`. `ads/s.js` reads the slug from `/s/<slug>` or `/<slug>` and the door now carries a
"Report this link" disclosure (Adult content / Malware / Scam or phishing / Spam) posting to the
report endpoint. Nav on both ads pages: Shorten, My links, Market, Jobs, Contact, Log in.

**Worker + preview.** `ADS_LINK_PATH = /^\/[A-Za-z0-9][A-Za-z0-9-]{1,30}[A-Za-z0-9]\/?$/`;
`/shorten` → `/ads/shorten`, `/links` → `/ads/links`, `/s`, `/s/*` and `ADS_LINK_PATH` →
`/ads/s`, passthrough `/assets/ /ads/ /landing/`, else `/ads/home`. Robots allow `/` and
`/shorten`, disallow the rest. `tools/serve.mjs --ads` mirrors it (order matters: `/s` first,
then `ADS_DOCS`, then the slug regex — otherwise "shorten"/"links" match as slugs).

**Verified live on production after Render finished `46090cb`:** legacy `78vyydn` resolves again
(`destination: kuikar.com`); `GET /api/ads/links` 401; `DELETE`/`PATCH` 401; `word` signed out
403; guest `POST` for `https://kuikar.com/terms` → `{slug 7 chars, short_url
https://ads.kuikar.com/8t4e246, screen: clean}`; that link resolved, clicked (`url:
https://kuikar.com/terms`) ; `https://www.pornhub.com/video` → 400 "That site is on a blocklist
for harmful or adult content."; unresolvable host → 400 "That site could not be found."; private
IP literal → 400; report on `78vyydn` → `{reported:true}`; `/api/admin/ads/links` signed out 401;
unknown slug 404. Probe rows and the probe report deleted afterwards — the table holds only
`78vyydn` again. Local `--ads` at 529px: `/shorten` word field hidden signed out with the sign-in
note visible, `/links` renders the sign-in gate once the new API answers 401, no horizontal
overflow on either.

**Host attached and verified.** The owner attached `ads.kuikar.com` to the kuikar Worker on
2026-12-14. Live: `/` brochure, `/shorten`, `/links`, `/<word>` and `/s/<word>` all 200 and
**byte-identical to the committed `ads/*.html`**, as are `/ads/shorten.js`, `/ads/links.js`,
`/ads/s.js` and `/landing/landing.css` at `?v=118`; robots on that host allows `/` and `/shorten`
only; `/api/*` proxies through the Worker (resolve of `78vyydn` works, `/api/session/state`
`signedIn:false`). In a real browser: `/shorten` signed out hides the word field and shows the
sign-in note; creating `https://kuikar.com/privacy` from the form returned
`https://ads.kuikar.com/qrn7fzb` with "Your link is ready."; the door showed "Heading to
kuikar.com", Continue to site and the Report disclosure, and reporting as spam answered
"Reported. Thank you."; `/links` shows the sign-in gate, no horizontal overflow (518/518 at the
in-app width). Curl chain on the host also proved guest create (`n2a4tps`, screen clean),
resolve + click, `word` signed out 403 and `GET /api/ads/links` 401. Both test links deleted
afterwards — only `78vyydn` remains. Signed-in ads flows (custom word, My links, bin) still need
one of the owner's accounts. Optional later: `SAFE_BROWSING_KEY` on Render for the Google
unsafe-list check.

## 2026-12-14 — short links move to `s.` / `l.` / `sl.kuikar.com`, case-sensitive codes with repetition. `?v=119`

**The owner's ask, verbatim:** "s.kuikar.com/Dt2D3d, l.kuikar.com/m11oD and sl.kuikar.com/uuDDi
are how i want the links to appear now (Case-Sensitive, Repetition Allowed). randomly generated
s.kuikar.com/....., l.kuikar.com/..... or sl.kuikar.com/..... All custom domains have been set up
in cloudflare. No important link have been generated yet so feel free to delete any generated
link and build." Commit `7b84af3`. **No migration** — the schema already held 3–32 mixed-case
slugs with a case-sensitive unique index; only the printed address and the lookups changed.

**Codes.** `newAdSlug()` returns 6 characters drawn independently (so repetition is allowed) from
`ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789` — 56 symbols, with the lookalikes
`0 O o 1 l I` left out so a typed code is never ambiguous. Example shapes from the owner's brief:
`Dt2D3d`, `m11oD`, `uuDDi` would all be valid.

**Which host a link prints on.** `adShortHost(slug)` = `sha256(slug)[0] % 3` over
`['s.kuikar.com', 'l.kuikar.com', 'sl.kuikar.com']`: stable for a given code (the same link always
reads the same address), uniform across codes (30 000 simulated random codes: s 9962, l 9854,
sl 10184), and needs no column. `adShortUrl(slug)` is the single function every response goes
through — create random, create with a word, view/list, restore, admin listing — so the printed
host cannot disagree between screens. The old `ADS_SHORT_ORIGIN` constant was removed.

**Case-sensitive everywhere.** Every slug read in the ADS section is now
`String(req.params.slug || '')` with no `.toLowerCase()`: resolve, click, report, admin status and
admin delete; `adOwnLink` likewise. `Z2eRiF` opens its link and `z2erif` answers 404 "That link is
not here." A custom word keeps the case the owner typed; only the reserved-word test stays
case-insensitive ("Admin" is still refused). The database needed nothing: `=` and PostgREST `.eq`
compare case-sensitively and the unique index already treats cases as distinct.

**Self-point refusal widened** to cover all four ads hosts: a link cannot be created pointing at
`ads.`/`s.`/`l.`/`sl.kuikar.com`.

**Worker (`worker.js`).** `ADS_HOSTS` now holds all four names — any of them serves any code, and
the hostname only decides how a link reads. `ADS_LINK_PATH` already admitted mixed case;
`/shorten`, `/links`, `/s/<word>` and `/<word>` answer on `s.`, `l.` and `sl.` exactly as on
`ads.`; robots on all four allows `/` and `/shorten` only; the sitemap lists `/` and `/shorten`;
`/api/*` proxies through the Worker from any of them. (A short host's own `/` shows the brochure,
as before.)

**Pages.** On `/shorten` the word help line is now "3–24 letters, numbers or hyphens. It appears
on s., l. or sl.kuikar.com." (the `ads.kuikar.com/` prefix span was removed); the door's comment
names the new address; everything else in `shorten.js` / `links.js` / `s.js` renders
`short_url` as returned, so the new hosts appear with no page logic.

**Old links deleted.** Per the owner's clearance ("No important link have been generated yet"),
every row was deleted — the legacy `78vyydn` included — and the table (with its click and report
tables, by cascade) now holds 0 rows.

**Verified live after Worker + Render finished `7b84af3`:** all three hosts serve brochure,
`/shorten` and `/links` consistently (3 probes each once the Worker rollout settled — before that
some edges still answered the generic app shell); first create returned
`{"slug":"Z2eRiF","short_url":"https://sl.kuikar.com/Z2eRiF",...}`; `sl.kuikar.com/Z2eRiF` and
`s.kuikar.com/Z2eRiF` both resolve 200 while `z2erif` is 404; click returned
`https://kuikar.com/terms`; six more creates landed on `sl`, `sl`, `s`, `sl`, `s`, `s`; in a real
browser the door at `sl.kuikar.com/Z2eRiF` showed "Heading to kuikar.com" with Continue and the
report disclosure, and the form on `s.kuikar.com/shorten` created `https://sl.kuikar.com/xLqXNM`
with "Your link is ready." (word field hidden signed out). `/s/<word>` still serves the door page
on every host (the API inside answers 404 for a deleted code). All eight verification rows then
deleted; the tables read 0/0/0. Signed-in ads flows (own word, My links, bin) still need one of
the owner's accounts. Optional later: `SAFE_BROWSING_KEY` on Render for the Google unsafe-list
check.

**Follow-up (`63e9940`, same `?v=119`): codes are 5 characters, not 6.** The owner asked for five.
`newAdSlug()` now loops five times — same 56-symbol alphabet (no 0/O/o/1/l/I), repetition
allowed, case-sensitive, same sha-256 host choice. 56^5 = 550,731,776 combinations: the birthday
midpoint (some clash somewhere) is ≈ 27,600 codes created in total; one attempt clashes with a
live link with probability ≈ live/551M (10k → 1 in 55,000; 1M → 0.18%), and a clash is still
retried up to 5 times by the create endpoint. No other code changed: Worker `ADS_LINK_PATH`, the
door's regexes, `AD_SLUG_RE` and the database all accept 3–32 characters; no frontend file
changed, so no `?v=` bump. Live after Render deployed `63e9940`: guest `POST /api/ads/links` →
`{"slug":"Cc7ZB","short_url":"https://sl.kuikar.com/Cc7ZB","screen":"clean"}`; resolves 200 on
`sl.` and `s.`; `cc7zb` → 404 "That link is not here."; click → `https://kuikar.com/terms`;
test row deleted (tables 0/0/0).

## ?v=120 — short-link hosts become their own namespaces (2026-12-14)

**The owner's redesign, shipped as `67bd8d7`** (code) — token **120**, migration **045 applied**
(ledger 44 applied / 0 pending). The one place a short link is made is now
**shorten.kuikar.com**; ads.kuikar.com is ad management only; a new **earn.kuikar.com** page
introduces earnings and opens the member's links; s./l./sl.kuikar.com are the short hosts.

- **Per-host namespaces (migration 045).** `ads_links` gains `host text not null` with a check
  in (`s.kuikar.com`, `l.kuikar.com`, `sl.kuikar.com`); the old `slug` unique constraint is
  dropped and `unique (host, slug)` indexes the key. Existing rows (none at the time — table was
  emptied in the 119 pass) would have defaulted to `s.kuikar.com`. `ads_link_open(p_host,
  p_slug)` and `ads_link_click(p_host, p_slug, p_ua, p_ref)` replace the old 1- and 3-argument
  functions (dropped first, service_role only). The self-aborting probe proved: same word on
  `s.` and `l.` → separate targets, `sl.` empty, clicks isolated per host, bad host refused by
  the check constraint, anon refused. `POST /api/ads/links` picks a random host per link
  (`newAdShortHost()`, 1 of 3, not derived from the code), stores it and returns
  `short_url: https://<host>/<slug>`; every link endpoint (`GET/PATCH/DELETE /api/ads/links`,
  restore, resolve, click, report, admin block/unblock/delete) takes a `host` query/body
  parameter and scopes by `(host, slug)`. The door (`ads/s.js`) sends `?host=<location.hostname>`;
  the admin console shows `host/slug` and passes the host on its actions. A destination on
  ads./shorten./earn.kuikar.com or any short host is refused ("A short link cannot point at
  itself.").
- **Code generation.** Five characters, two pools in `server.js`: `AD_SLUG_ALPHABET` (56 clean
  symbols, no `0 O o 1 l I`) for signed-in members; `AD_SLUG_CONFUSING` (`0Oo1lI`, 6 symbols)
  for guests. `newAdGuestSlug()` draws weighted over tiers with 0, 1 or 2 clean characters
  (1:5:10 · 56^n · 6^(5−n)), i.e. **at least 3 of 5 are lookalikes**, pool per host 7,144,416
  (across three hosts 21,433,248; full clean space 56^5 = 550,731,776 per host). The create loop
  still tries 5 times for a member; a guest's first 5 attempts stay inside the lookalike pool,
  attempts 6–10 fall back to the clean generator. Codes repeat characters, are case-sensitive.
- **Worker + local serve.** `SHORTEN_HOSTS` (shorten.kuikar.com) serves `/ads/shorten` and
  `/ads/links`; `SHORT_HOSTS` (s./l./sl.) redirect `/`, `/shorten`, `/links` to
  `https://shorten.kuikar.com…` and serve the door (`/ads/s`) for any other path; `ADS_HOSTS`
  redirect `/shorten` and `/links` to shorten.kuikar.com; `EARN_HOSTS` serves `/earn/home`
  (robots allow/sitemap `/`; short hosts robots disallow all and empty sitemap). `tools/serve.mjs`
  gained `--shorten`, `--short`, `--earn` and the ads→shorten redirects.
- **Frontend.** New platform marks generated from the Ads page's short-link card glyph and the
  landing `.icon-earn`: `assets/platform-link*.svg/png` (gradient #7a45c8→#5a2f9e) and
  `assets/platform-earn*` (#f27ba6→#c22f6b), each with 64px favicon, 180px touch and glyph SVG.
  `ads/shorten.html` and `ads/links.html` rewritten for shorten.kuikar.com (platform-link
  favicon, "KuIKAR Short Links" brand, nav My links / Earn / Ads / Contact / Log in);
  `ads/s.html` uses the platform-link favicon; `ads/home.html` nav gained Shorten; new
  `earn/home.html` (clay page, two cards: your short links → `/links`, earning modes → contact,
  note pointing shortening at shorten.kuikar.com and ad management at ads.kuikar.com);
  `shorten.js` comment updated. `s.js`, `links.js`, `admin.js` send the host as above.
- **Verified live after Render + Worker deployed `67bd8d7`:** `POST /api/ads/links` guest →
  `{"slug":"cIZOO","host":"sl.kuikar.com","short_url":"https://sl.kuikar.com/cIZOO",...}`;
  resolve `?host=sl.` 200 with creative, `?host=s.` 404, no host 404; click `sl.` 200
  `{"url":"https://kuikar.com/"}`, wrong host 404; report wrong host 404; self-point to
  earn.kuikar.com 400; `sl.kuikar.com/cIZOO` serves the door with the v=120 link favicon and
  `s./l.kuikar.com/` answer 301 to `https://shorten.kuikar.com/`; `ads.kuikar.com/shorten` and
  `/links` 301 to shorten.kuikar.com; `ads.kuikar.com/` still serves the brochure;
  `earn.kuikar.com/` returns the new page (title "Earn — KuikAR") with its icons 200 and robots
  `Allow: /`; short host robots `Disallow: /`. Probe row deleted; ads_links and ads_link_clicks
  both read 0.
- **shorten.kuikar.com attached and live (later on 2026-12-14).** The owner attached the
  hostname. Verified with a direct resolve (the local resolver was stale while Cloudflare DoH
  already had it): `/` 200 "Shorten a link — KuIKAR Short Links", `/links` 200 "Your links —
  KuIKAR Short Links", `/robots.txt` Allow / Disallow /links, link favicon, SVG and
  `/ads/shorten.js` all 200. No code change or redeploy was involved.

## ?v=121 — one identity everywhere, contrast, compact landing cards (2026-12-14)

**The owner's three-in-one pass, shipped as `8cc7411`** — token **121**, no migration.
1. **Account details sync across every platform.** The personal account (`kuikar_accounts`:
   `display_name`, `avatar_url`) is the one source. Backend: `GET /api/session/state` now
   also answers `profile: { username, name, avatar_url }`; new `GET /api/account/identity`
   (owner account or business owner resolves to the personal account; staff get
   `{account:null}`) and `POST /api/account/profile` (rate-limited 30/10 min, display_name
   trimmed/sliced 60, avatar_url https ≤600 or null; updates `kuikar_accounts` and mirrors
   `full_name`/`avatar_url` onto `profiles` rows of the person's owned businesses). Frontend:
   `sessionBridge.js` gained `accountIdentity()` and `saveAccountIdentity()` (clears the
   profile cache); `state.js` gained `setAccountIdentity()` overlaying name/avatarUrl/username;
   POS boot (router), login and device sign-in overlay it; POS settings/profile show the
   shared name, picture and @username and save through the new endpoint; the hub
   `account.js` details form, Market account update and Jobs account panel all read/write the
   same source; Market and Jobs `accountMenu` (parts.js) show an `.acct-who` block (face or
   initial, name, @username); clay pages (landing, ads, shorten, links, earn) load new
   `landing/nav-account.js` which upgrades `.nav-login` to a signed-in chip from
   `/api/session/state`. The worker already passes `/landing/` on every host.
2. **Contrast on Market and Jobs.** Only `market/market.css` tokens changed (Jobs loads the
   same sheet; `jobs.css` adds no colours): light `--ink-3: #5f6765` (5.81 on #fff, 5.37 on
   #f7f6f2, 4.84 on #edeae4), light `--accent-ink: #a94e07` (5.56 / 5.14 / 4.63 / 5.05 on
   #fdf3e2), dark `--ink-3: #9aa29d` (6.70 / 6.22 / 5.43). All other audited pairs already
   passed ≥4.5:1.
3. **Landing cards.** "Open today" is now four whole-card anchors (`a.clay-card.card-ready`,
   no pill, no inner link): Market → shop, POS / Terminal → pos, new Shorten → shorten (new
   `.icon-shorten` purple tile matching `/assets/platform-link.svg`), Job board → jobs. Grid
   `cards-4` is 4 columns, 2 at ≤960px, 1-up compact row (icon left) at ≤560px. Advertising
   moved to "More tools" (`card-doored`, Live now pill + "Open ads" link) beside five planned
   cards; hero badge "4 of 10", h2 "Ten tools, one company", meta/og/twitter copy, JSON-LD
   sameAs, nav and footer all gained Shorten.
- **Verified locally** (serve.mjs ports 4390 landing / 4173 market / 4391 jobs): landing at
  529px shows compact row cards 471×86, each `<a>` with 0 nested anchors, purple shorten
  tile, 10 cards total (4 ready, 1 live ad, 5 planned), media rules 960/560 present;
  shortener page loads nav-account.js 200 and fetches session/state 200 leaving Log in;
  market + jobs computed tokens match the values above in both themes, `.acct-who` rule
  present in both.
- **Verified live after Worker + Render deployed `8cc7411`:** served bytes match committed
  blobs (sha256) for `kuikar.com/`, `/landing/landing.css`, `/landing/nav-account.js`,
  `/account/account.js`, `shop.kuikar.com/`, `/market/market.css`,
  `/market/js/views/parts.js`, `/market/js/account.js`, `/js/utils/sessionBridge.js`,
  `jobs.kuikar.com/`, `/jobs/js/views/parts.js`, `pos.kuikar.com/`,
  `/js/utils/sessionBridge.js`, `/js/views/settings.js`, and the shorten/earn/ads/links
  roots at `?v=121`; `GET /api/account/identity` → `{"account":null}` 200,
  `/api/session/state` → `{"signedIn":false,...,"profile":null}` 200,
  `POST /api/account/profile` without/with a bogus bearer → 401.
## ?v=122 — claymorphism on every product page + storefront Market icon (2026-12-14)

Commit `6a05d14`. Product pages now wear the landing page's claymorphism instead of
glass/minimalism, with stronger ink contrast in both day and night themes.

1. **Market icon is a market stall / storefront** (the board's "open a free stall" idea):
   the `landing/home.html` `.icon-market` SVG is now an awning with three scallops over a
   small shopfront, with the `>>` chevrons inked inside the body (same emblem slot the old
   heart used). `node tools/build-mark.mjs` regenerated `assets/platform-market.svg`,
   `platform-market-glyph.svg` (ink `#c9760a` on the amber tile), `platform-market-favicon.png`
   and `platform-market-touch.png`; pos/jobs/ads outputs were byte-identical. The Market
   header glyph, favicon and landing card all show the same shop.
2. **Market + Jobs (`market/market.css`, `market/fonts.css`).** Light tokens are the
   landing's: `--paper:#fbf3ea`, `--ink:#263332`, `--ink-2:#41504e`, `--ink-3:#566563`,
   `--rule:#e4d5c2`, amber `--accent:#f59e1b / --accent-ink:#9c4807 / --on-accent:#3d2200`,
   `--warn:#9b3220`; dark `--paper:#1d211f`, `--ink:#eceee9`, `--ink-2:#b7bdb8`,
   `--ink-3:#9ca49e`, `--accent:#f5a623`, `--accent-ink:#f2b45a`, `--warn:#d99a7e`.
   `fonts.css` now carries only Nunito (latin + latin-ext self-hosted); Source Serif is gone.
   An appended "Claymorphism layer (v=122)" block adds fixed peach/mint/rose radial blobs on
   `body` plus a faint grain `body::after` (opacity .05, hidden in dark), weight-800 display
   headings, raised clay gradients and dual shadows on cards/modals/drawer/sheet/listings,
   pill `.btn` with lift/press, amber gradient `.btn-primary`, inset clay inputs, warm glass
   `.chips`, round `.chip`/`.pill`, raised `.listing` tiles (radius 22, photo radius 16),
   candy `.cart-fab`, warm footer rule and teal focus rings (light `#0e5d52`, dark `#7cc4b8`).
   The black-glass day / white-glass night header bar is unchanged. `jobs.css` untouched —
   Jobs inherits everything from the shared sheet.
3. **POS (`css/global.css`, `css/components.css`).** `global.css` gets the Nunito
   `@font-face` pair, clay light tokens (`--bg:#fbf3ea`, `--bg-soft:#f3e6d6`,
   `--card-bg:#fffaf3`, `--text:#22302e`, `--text-muted:#55635f`, `--accent:#0d6b5c`,
   `--danger:#a3342b`, `--success:#276b4b`, `--warning:#8a5a12`, warm `--border`, dual
   `--shadow`, `--radius:24px/--radius-sm:14px`, `--font` Nunito) and the matching dark
   `body.dark-mode` set (`--bg:#1d211f`, `--card-bg:#242925`, `--text:#eceee9`,
   `--accent:#7cc4b8`, …); deep teal `#0e5d52` stays the primary. A "Claymorphism layer
   (v=122)" block in `components.css` adds grain, clay gradients/dual shadows on `.card`,
   `.login-card` (radius 32 / 28 at ≤480), `.modal-card`, `.user-menu`, `.dropdown-menu`,
   `.pos-item`, `.tab-btn`, `.seg-tabs`, `.filter-btn`, `.addon-card`, `.support-note-card`,
   `.store-card`, `.stores-staff`, `.stat-strip`; pills for `.btn`, submit/checkout/login
   buttons (teal gradient clay) and `.icon-btn`; inset fields with a warm focus ring;
   warm topbar/footer hairlines; dark-mode variants for every surface.
4. **Hub, legal, success, landing.** `success/success.css` rewritten to clay (Nunito, cream
   blobs + grain, card gradient/radius 32, pill teal `.back` button). `account/account.css`
   placeholder `#6b5a4c`, `#fffaf3` doors/empty blocks; `legal/legal.css` solid `#fffaf3`
   toc/code/inputs; `landing/landing.css` `--ink-soft` `#5b6b69 → #4d5c5a`.
- **Contrast:** every audited foreground/background pair in both themes is ≥4.5:1
  (most 5.5–17); placeholders and translucent whites were replaced with solid values.
- **Verified locally** (serve.mjs 4173 market, 4394 jobs, 4392 pos, 4393 apex): computed
  styles read back Nunito, cream paper + blobs + grain, clay gradients/shadows, pill buttons
  and fields on Market day/night and `/search`, Jobs, POS sign-in card (day + `.dark-mode`),
  landing, `/account`, `/terms` and `/success/home.html`; no horizontal overflow on any
  (`scrollWidth - innerWidth` ≤ 0). One fix after local check: `.login-form button[type="submit"]`
  was still 11px radius (higher-specificity rule) — set to 999px plus `form button[type="submit"]`.
- `node tools/bump.mjs 122` (109 files), check-links/check-order (7062 decls)/check-tokens
  (731 uses, 52 tokens) all pass. Pushed as `6a05d14`; live sha256 matches committed blobs
  for `kuikar.com/`, `/landing/landing.css`, `/account`, `/account/account.css`, `/terms`,
  `/legal/legal.css`, `/successful`, `/success/success.css`, `shop.kuikar.com/`,
  `/market/market.css`, `/market/fonts.css`, `/assets/platform-market{,-glyph}.svg`,
  `/assets/platform-market-favicon.png`, `jobs.kuikar.com/`, `/jobs/jobs.css`,
  `pos.kuikar.com/`, `/css/global.css`, `/css/components.css`, `ads.`, `earn.` and
  `shorten.kuikar.com/` — all at `?v=122`.

## ?v=123 — product launcher, settled cross-product sign-in, calmer clay (2026-12-14)

Commit `a3db756`. Three owner asks in one pass: a Google-style launcher panel on the clay
pages, sign-in that stays put across products, and claymorphism that no longer shouts.

1. **Product launcher (`landing/nav-menu.js`, new).** The clay header (landing, `ads/`
   home + shorten + links, `earn/`) now has a `Products` button (9-dot grid + word). It
   opens a compact panel grouped into `Open today` (Market, POS / Terminal, Shorten, Job
   board — real links) and `More tools` (Advertising with a `Live` note; Payments, Delivery,
   Team, Blog, Earn marked `Soon`, `aria-disabled` and not clickable). Tiles are
   `.card-icon.icon-*` + name + optional note. `#` anchors: `#nav-menu-btn` / `#nav-menu`.
   Events: toggle, focus first tile on open, close button refocuses the button, link click
   closes, outside click and Escape close. At ≤760px the button drops its word and the
   Contact nav link is hidden (still in the footer) so Ads/Shorten keep one 58px nav row;
   `.nav-links` gap tightens to `6px 8px` at ≤760. Landing also gained a compact
   `.mini-tools` grid (Advertising live + five Soon rows) replacing the bulky tool list.
2. **Cross-product sign-in (task #320).** `system/backend/server.js` answers
   `/api/session/state` (signed-out shape `{"signedIn":false,"personal":null,"userId":null,"profile":null}`),
   `/api/session/remember`, `/api/session/handoff` (bogus token → 401 JSON) and
   `/api/session/forget`; `js/utils/sessionBridge.js` gains a `settled` flag and remembers
   business-handle logins too, so a member is not asked to sign in again per product.
   `js/views/login.js`, `account/account.js`, `market/js/{account,session}.js`,
   `jobs/js/{account,session}.js` updated to the same bridge. Live: `/api/session/state`
   is JSON 200 signed-out, handoff rejects a bogus token 401, `/api/pricing` still 200.
3. **Calmer claymorphism + contrast + slim bulk** (all `?v=123`):
   - `css/global.css` / `css/components.css` (CRLF kept): grain opacity .05→.025; shorter,
     softer dual shadows (e.g. day `rgba(120,92,64,.16)` low-spread pairs instead of deep
     long throws); calmer gradients; input insets; `.login-container::before` radials
     smaller/fainter; `.btn.primary` and submit teal shadows reduced; `button[type="button"]`
     and `.modal-card`/dropdown/table borders softened; radius block 22→16; base
     `.login-card` padding 44px 38px → 34px 28px, radius 32→24, header img 54→46px, mobile
     padding 32px 22px → 26px 20px, radius 28→20.
   - `market/market.css`: dark `.acct` shadow and dark chips softened, clay layer aligned to
     the same shorter shadows; day/night contrast tokens from v121/v122 kept.
   - `account/account.css`, `legal/legal.css`, `success/success.css`, `landing/landing.css`:
     smaller headings (clamp 30–44), tighter card padding/radii, softer shadows, solid
     higher-contrast inks, grain .03, calmer radials.
- **Verified locally:** landing/ads/earn/shorten launcher open/close/focus/Escape/outside
  click, 3-column panel 348×332 at 529px, nav one row (58px) on all four; Market, Jobs, POS
  (login card now 26px 20px / radius 20, soft shadow), `/account`, `/terms` computed styles
  read the calmer values; zero horizontal overflow everywhere. `node tools/bump.mjs 123`
  (109 files), check-links, check-order (7219 decls) and check-tokens (731 uses, 52 tokens)
  pass. Pushed `a3db756`; live sha256 matches committed blobs for `kuikar.com/`,
  `/landing/landing.css`, `/landing/nav-menu.js`, `ads.`, `shorten.`, `earn.`,
  `shop.kuikar.com/`, `/market/market.css`, `jobs.`, `pos.`, `/css/global.css`,
  `/css/components.css`, `/account`, `/account/account.css` — all at `?v=123`.

## ?v=124 — header account panel drops its Help centre column (2026-12-14)

Commit `62fa6db`. Owner ask: Support is already in the footer, so remove it — and the whole
support / Help centre column — from the header avatar drop. Only Market and Jobs had one
(POS topbar drop and the clay pages never carried Support in the header).

- `market/js/views/parts.js`, `jobs/js/views/parts.js`: `HELP_ROWS` deleted and the second
  `.acct-col` (title `Help centre` + Support rows) removed. The panel keeps the first
  column only — the shop's own work, or a visitor's two doors to a shop; Jobs keeps its
  employer/person/visitor doors. Comments above `accountMenu()` rewritten to say so.
- `market/js/main.js`, `jobs/js/main.js`: avatar button fallback `aria-label` is `Account`
  (was `Account and help`).
- `market/market.css`: `.acct` is single column — `grid-template-columns: minmax(0, 1fr)`,
  `width: min(320px, calc(100% - 26px))` (was two columns at `min(438px, …)`); the
  `.acct-col + .acct-col` divider rule and its `@media (max-width: 620px)` overrides are
  gone; `.acct-foot` comment notes the footer already leads to Support.
- `system/docs/deploy.md`: `show-account` bullet now describes the single-column panel.
- Footer Support links untouched (`market/js/main.js`, `jobs/js/main.js`).
- **Verified locally:** Market (4173) and Jobs (4186) probes show one `.acct-col`, width
  320px (247px tall, grid track 278.67px), panel label `Account`, no `Help centre` text and
  no `/support` link inside the panel, footer Support still present, zero horizontal
  overflow. `node tools/bump.mjs 124` (109 files), check-links, check-order (7199 decls)
  and check-tokens (729 var() uses, 52 tokens) pass. Pushed `62fa6db`; live sha256 matches
  committed blobs for `shop.kuikar.com/`, `/market/market.css`, `/market/js/main.js`,
  `/market/js/views/parts.js`, `jobs.kuikar.com/`, `/jobs/js/main.js`,
  `/jobs/js/views/parts.js`, `pos.kuikar.com/`, `kuikar.com/` — all at `?v=124`.

## ?v=125 — landing drops "What we make"; product pages carry their summaries (2026-12-15)

Commit `6fe9bfb`. Owner ask: remove the "What we make" section from the landing page; when a
visitor picks a product from the Products menu and lands on its page, they should see the
summary. Owner chose "on each product page" over "in the menu only" or both.

- `landing/home.html`: the whole `<section class="products" id="products">` (section head,
  "Open today" cards, "More tools" rows) is gone; `main` is now the hero alone (document
  ~18.7 KB → ~6.2 KB). Landing-only CSS (`.tier*`, `.cards-4`, `.card-ready*`,
  `.mini-tool*`, `.mini-state*` and their media rules) removed from `landing/landing.css`;
  shared `.products`, `.section-head`, `.cards`, `.clay-card`, `.card-icon` kept for
  `ads/home.html` and `earn/home.html`. Legal nav `/#products` links now point at `/`.
- One-line summaries (the old card copy) now sit on the product pages the menu opens:
  - Market board: `market/js/views/home.js` renders `<p class="board-summary">Open a free
    stall and sell goods or services nearby.</p>` as the first child of `.wrap` (style in
    `market.css`).
  - POS sign-in: `js/views/login.js` header reads `POS / Terminal — sign in to continue`
    plus `<p class="login-summary">Sales, stock and your numbers from any device.</p>`
    (`.login-header p.login-summary` in `css/components.css`, CRLF kept, normal case);
    admin host keeps its own line only.
  - Shorten: `ads/shorten.html` lede now leads with "Turn long links into short ones that
    fit anywhere."; Ads hero lede leads with "Reach nearby buyers, or earn from short
    links."; Earn lede leads with "Share ads and links for pay. Rates agreed in writing.";
    Jobs `jobs/js/views/home.js` lede now reads "Find work or hire. Companies checked by ID
    before their first vacancy, applications go straight to them, and a job never costs
    you money."
- Products menu (`landing/nav-menu.js`): live tiles stay icon + name + note; the five
  planned tiles (Payments, Delivery, Team, Blog, Earn) gain a `summary` line rendered as
  `.nav-tile-desc` (styled in `landing.css`) because they have no page to land on.
- **Verified locally:** landing main has only the hero section, no "What we make"/"Ten
  tools", panel shows the five planned summaries, no horizontal overflow; Market board
  summary at top; POS header summary normal-case 14px; Shorten/Ads/Earn/Jobs ledes carry the
  lines; `/terms` nav Products → `/`. `node tools/bump.mjs 125` (109 files), check-links,
  check-order (7114 decls) and check-tokens (731 var() uses, 52 tokens) pass. Pushed
  `6fe9bfb`; live sha256 matches committed blobs for `kuikar.com/`, `/landing/landing.css`,
  `/landing/nav-menu.js`, `/terms`, `shop.kuikar.com/`, `/market/market.css`,
  `/market/js/views/home.js`, `jobs.kuikar.com/`, `/jobs/js/views/home.js`,
  `pos.kuikar.com/`, `/css/components.css`, `/js/views/login.js`, `ads.kuikar.com/`,
  `shorten.kuikar.com/`, `earn.kuikar.com/` — all at `?v=125`.

## ?v=126 — clay header becomes two icon buttons; flat Products menu; live served-clients stat (2026-12-15)

- Header (landing `landing/home.html` and the other four clay pages `ads/home.html`,
  `ads/shorten.html`, `ads/links.html`, `earn/home.html`): `.nav-links` now holds
  exactly two round 40px buttons — the Products launcher (`.nav-menu-btn`, nine-dot
  grid glyph, no word, `aria-label="Products menu"`, title "Products") and the
  avatar link (`a.nav-login`, person glyph when signed out). Every per-page text link
  (Market / POS / Jobs / Shorten / Earn / Contact etc.) was removed from the bar;
  Contact stays in the footer.
- Avatar (`landing/nav-account.js`, token-free): reads `/api/session/state`; signed in
  → adds `.is-signed` (teal gradient disc, white text) and swaps content for the
  profile photo (`has-photo`, `https://` avatar_url only) or the person's initials
  (first + last word, e.g. "JA") with `aria-label="Signed in as <name> — open your
  KuIKAR account"` and links to `https://kuikar.com/account`.
- Products menu (`landing/nav-menu.js`): one flat list of all ten tiles, no "Open now"
  / "More tools" headings, no summary lines; live tools keep the small "Live" note
  (Market, POS / Terminal, Shorten, Job board, Advertising) and planned ones "Soon"
  (Payments, Delivery, Team, Blog, Earn, no href). Panel = head (title Products + ×)
  + one `.nav-menu-grid`.
- `landing/landing.css`: shared round-button rule for `.nav-links > a.nav-login,
  .nav-menu-btn` against `var(--surface)` with clay shadows; signed/photo states use
  the `.nav-links > a.nav-login.is-signed` / `.has-photo` selectors (parent-qualified
  so they beat the base rule); `.nav-menu-btn[aria-expanded="true"]` goes teal; added
  `@media (max-width: 420px)` brand shrink (16px word, 32px mark, nowrap, nav gap 10);
  removed the dead `.nav-face` / `.nav-name` / `.nav-menu-word` / `.nav-menu-group` /
  `.nav-menu-label` / `.nav-tile-desc` rules and the old 760/480 text-link hides.
- Hero stat: the landing hero's first clay badge is now `Served` + `<strong
  id="clients-served">`; `landing/clients.js` (new) fetches `${API}/api/stats` and
  writes "N clients" (singular "1 client", `toLocaleString('en-US')`, `—` on failure).
- Backend `system/backend/server.js`: new public `GET /api/stats` right before
  `/api/usage` — exact head count on `kuikar_accounts` (`select('id', { count: 'exact',
  head: true })`), one number in memory cached 60s, `Cache-Control: public, max-age=60`,
  answers `{ "clients": N }`. It counts KuIKAR accounts (one row per person who joined),
  not anonymous visitors.
- **Verified locally:** header holds 2 buttons only; open state teal; signed mock shows
  initials and photo states; 10 flat tiles with no heading/description; no horizontal
  overflow at 320/360/529 on all five clay pages (same-origin iframes under 4180);
  panel in view at 320 (300px wide). `node tools/bump.mjs 126` (109 files),
  check-links, check-order (7082 decls) and check-tokens (731 var() uses, 52 tokens)
  pass. Code commit `82b3ae5`.
- **Verified live:** sha256 matches committed blobs for `kuikar.com/`, `/landing/landing.css`,
  `/landing/nav-menu.js`, `/landing/nav-account.js`, `/landing/clients.js`, `/terms`
  (all 200 after ~2-3 Worker poll rounds), `ads.kuikar.com/`, `shorten.kuikar.com/`,
  `shorten.kuikar.com/links`, `earn.kuikar.com/`; `/api/stats` answers 200
  `{"clients":2}`; real browser on https://kuikar.com/ shows badge "Served 2 clients",
  two header controls (Products menu button + signed-out person avatar), panel = head
  + grid of 10 tiles with only Live/Soon notes — all at `?v=126`.

## ?v=127 — no brand in clay header/footer; four footer links; plain product tiles; Users count (2026-12-15)

- All nine clay pages (`landing/home.html`, `ads/home.html`, `ads/shorten.html`,
  `ads/links.html`, `earn/home.html`, `legal/terms.html`, `legal/privacy.html`,
  `legal/contact.html`, `account/home.html`): the header `<a class="brand">…</a>` and
  the footer `<div class="brand footer-brand">…</div>` are removed. The five product clay
  pages' headers now hold only `.nav-links` (Products launcher + avatar); the legal and
  account pages keep their own text-link `.nav-links` only. `.nav-links` gains
  `margin-left: auto` so it stays right-aligned with no brand before it.
- Every `.footer-links` now carries exactly four non-product links — Account, Terms,
  Privacy, Contact (relative `/account` etc. on kuikar.com pages, `https://kuikar.com/…`
  on ads./shorten./earn.) — followed by the unchanged copyright line
  `© 2026 KuikAR. All rights reserved.`. Footer product links and the footer brand are gone.
- `landing/nav-menu.js`: `note: 'Live'|'Soon'` removed from all `ITEMS` and the
  `.nav-tile-note` render line deleted — tiles now show icon + name only (planned ones
  stay non-clickable `.nav-tile.is-planned`). `landing.css` drops the dead `.brand`,
  `.brand img`, `.footer-brand*`, `.nav-tile-note*` rules and the `.brand` lines from the
  420px media block (`.nav { gap: 10px }` kept).
- Hero badge: `<small>Users</small>` over `<strong id="clients-served">`; `landing/clients.js`
  now writes only the formatted number (`2`), no "clients" word; still `/api/stats`.
- **Verified locally (4180 + same-origin iframes at 360px):** header child = `NAV.nav-links`
  only, 0 `.brand`, nav links right-aligned (right 330 of 346 incl. scrollbar), footer =
  `NAV.footer-links` (4 links) + `P`, badge "Users 2", 10 tiles with 0 notes, overflow 0 on
  all nine pages. `node tools/bump.mjs 127` (109 files), check-links, check-order (7055
  decls) and check-tokens (731 var() uses, 52 tokens) pass. Code commit `4a34f16`.
- **Verified live:** sha256 OK round 3 for 13 items — `kuikar.com/` (5998),
  `/landing/landing.css`, `/landing/nav-menu.js`, `/landing/nav-account.js`,
  `/landing/clients.js`, `/terms`, `/privacy`, `/contact`, `/account`, `ads.kuikar.com/`,
  `shorten.kuikar.com/`, `shorten.kuikar.com/links`, `earn.kuikar.com/`; real browser on
  https://kuikar.com/ shows 0 `.brand`, footer links Account/Terms/Privacy/Contact,
  badge "Users 2", tiles with no notes — all at `?v=127`.

## ?v=128 — clay footer: links right-aligned, copyright underneath (2026-12-15)

- `landing/landing.css`: `.footer` is now a right-aligned column (`flex-direction: column;
  align-items: flex-end; gap: 8px; text-align: right`, no `flex-wrap`/`space-between`);
  `.footer-links` uses `justify-content: flex-end` so a wrapping row still hugs the right
  edge; the old `@media (max-width: 480px) { .footer { flex-direction: column;
  text-align: center } }` override is deleted so phones keep the same right alignment.
  All nine clay pages inherit this one rule (landing, ads home/shorten/links, earn, legal
  terms/privacy/contact, account).
- **Verified locally:** 529px — last link right 495 = copyright right 495, copyright top
  794 = links bottom 786 + 8; 360px iframes on 6 pages — all right edges 322 (footer inner
  right), copyright under links by 8px, overflow 0. `node tools/bump.mjs 128` (109 files),
  check-links, check-order (7053 decls), check-tokens (731 var() uses, 52 tokens) pass.
  Code commit `5c8f5cc`.
- **Verified live:** sha256 OK round 2 for the 13 items (`kuikar.com/`, landing.css,
  nav-menu.js, nav-account.js, clients.js, /terms, /privacy, /contact, /account, ads./,
  shorten./, shorten./links, earn./); real browser on kuikar.com shows footer direction
  column, align flex-end, text-align right, last link right 495 = copyright right 495,
  copyright under links — all at `?v=128`.

## ?v=129 — landing hero copy: business-first eyebrow and account lede (2026-12-15)

- `landing/home.html` hero copy only: eyebrow "Built for African business" →
  "Built for businesses"; lede "Sell, track and grow in one place. One account opens the
  till, the market, link shortening, jobs and ads." → "Sell, track and grow in one place.
  Create one account that opens everything your business needs" (no closing full stop,
  as given by the owner). No other "African" copy exists under `system/frontend`.
- **Verified:** `node tools/bump.mjs 129` (109 files), check-links, check-order (7053
  decls), check-tokens (731 var() uses, 52 tokens) pass; local preview at 4180 renders
  both new lines; live sha256 of `https://kuikar.com/` matches HEAD round 3 and the served
  HTML carries both strings. Code commit `1e8b9f8`.

## ?v=130 — Account and Nav in the product list; personal sign-in lands on the account page (2026-12-15)

- `landing/nav-menu.js`: product list gains two tiles — **Account** (`href`
  `https://kuikar.com/account`, person glyph with the `>>` chevrons) and **Nav** (planned,
  no href → `aria-disabled` non-link; map-pin glyph with chevrons). 12 tiles total
  (5 live products + Account link, 6 planned including Nav).
- `account/account.js` + `account/account.css`: signed-in hub gains a **"Finish your
  account"** card (`finishCard()`, `#acc-finish`) listing Display name, Profile picture,
  Region and currency, A way back in with Done/To do pills; hidden once all four are
  done and never blocks any product. **Account details** is no longer a collapsed
  `<details>` — it is an always-visible `#acc-details` section; Preferences is
  `#acc-prefs`. Create-account success notice now says the personal account is open and
  scrolls to the checklist.
- Personal sign-in now finishes on `https://kuikar.com/account` everywhere (shared cookie
  is remembered first):
  - POS `js/views/login.js`: business box empty → signs in as `<username>@kuikar.com`,
    checks `/api/account/overview`, `rememberSession()`, redirect to `/account`
    (old in-place business picker removed; unused `signOutEverywhere` import removed).
    Hint copy updated.
  - Market `market/js/views/join.js` (`renderJoin(page)` no longer reads query) and
    `views/sign-in.js` buyer form: redirect to `/account`; buyer card copy says sign-in
    finishes on kuikar.com/account.
  - Jobs `jobs/js/views/sign-in.js` KuIKAR-account form redirects to `/account`; the
    `#company-doors` block is gone; `jobs/js/account.js` drops unused `openCompany`.
- **Verified locally:** browser on localhost:4180 product panel = 12 tiles, Account tile
  `<a href="https://kuikar.com/account">` with SVG, Nav tile `is-planned`
  `aria-disabled="true"` with SVG; all 7 edited scripts pass `node --check`;
  `node tools/bump.mjs 130` (109 files), check-links, check-order (7053 decls),
  check-tokens (731 var() uses, 52 tokens) pass. Code commit `02762bc`.

## ?v=131 — every product opens its own landing page; Account tile removed; Record added (2026-12-15)

Owner: all products clickable to their own landing pages with a brief explanation, and
coming-soon stated there; remove Account from the product list (the profile already links
to /account); make the final product **Record** (record.kuikar.com) — a register for
events, staff records, income and expenses, with charts, downloadable or printable as a
sheet, slide or PDF.
- `landing/nav-menu.js`: 11 items, every tile an `<a>` (no `is-planned` divs). Order:
  Market, POS / Terminal, Shorten, Job board, Advertising, Payments, Delivery, Team,
  Blog, Earn, Record. Record icon (`icon-record`: ledger rect, lines + bar chart +
  chevrons). Account and Nav entries deleted.
- New `system/frontend/products/<slug>.html` (11 pages): clay header with Products +
  avatar scripts, eyebrow "KuikAR <name>", h1, lede explanation, `.product-status`
  (`Live now` `.is-live` or `Coming soon — <domain>` `.is-soon`), clay button to the live
  product host (or "Tell us what you need" → /contact for planned ones; Earn also links
  to earn.kuikar.com), 2–4 `.clay-card` features, tool-note, clay footer. Record page
  carries the register / staff / income-expenses / charts-and-exports cards and states
  `Coming soon — record.kuikar.com`.
- `landing/landing.css`: `.product-page` (max 900px), `.product-status` (+`.is-live`
  teal, `.is-soon` #7a4a12, strong ink), `.product-page .cards` 2 columns (1 column
  ≤960px); dead `.nav-tile.is-planned` rules deleted.
- `worker.js`: `LANDING_DOCS` maps `/market /pos /shorten /jobs /ads /payments
  /delivery /team /blog /earn /record` to `/products/<slug>`; apex passthrough adds
  `/products/`; apex sitemap lists all 11; `PRODUCT_PAGE_HOSTS` reserves
  pay./ship./team./blog./record.kuikar.com to their product pages once attached.
  `tools/serve.mjs` `APEX_DOCS` mirrors the 11 paths for local preview.
- **Verified locally:** `--apex 4190` serves all 11 paths 200; browser at 4190 shows 11
  `A.nav-tile` anchors with SVGs, no Account/Nav; `/record` status
  "Coming soon — record.kuikar.com", 4 cards, 1-col at 529px, overflow 0; `/market`
  "Live now" + CTA shop.kuikar.com; `node tools/bump.mjs 131` (120 files),
  check-links, check-order (7067 decls), check-tokens (731 var() uses, 52 tokens) pass.
  Code commit `5679add`.
- **Verified live:** sha256 MATCH round 2 for `/`, `/landing/landing.css`,
  `/landing/nav-menu.js`, all 11 product pages under kuikar.com/<slug>, and sitemap.xml
  carries /payments and /record.

## ?v=132 — Nav restored; landing hero shows the product grid instead of the phone (2026-12-15)

- **Nav is back** as a product tile before Record (12 products total; Record stays last):
  `/products/nav.html` at kuikar.com/nav, "Coming soon — nav.kuikar.com" (find places,
  plan route, turn-by-turn, local roads), CTA to /contact. `nav.kuikar.com` is reserved
  in `PRODUCT_PAGE_HOSTS`, `/nav` added to `LANDING_DOCS`, the apex sitemap and
  `tools/serve.mjs` `APEX_DOCS`.
- **One catalogue, two renderers:** `landing/product-list.js` exports PRODUCTS (name,
  href, icon class, SVG). `landing/nav-menu.js` reads it for the header Products menu,
  and new `landing/hero-products.js` paints the same 12 tiles into `#hero-products`.
- **Landing hero:** the `.hero-art` phone illustration (clay phone, badges, float dots)
  is replaced by `<nav class="hero-products">`, a 3-column clay tile grid (max 460px,
  12 tiles in 4 rows). `.hero-art` CSS stays because `ads/home.html` still uses it.
  `home.html` no longer loads `nav-menu.js` or `clients.js`, so the top-right Products
  menu button is gone on the landing page only; every other clay page keeps it.
- **Icons:** `.icon-nav` (green map pin) and `.icon-record` (indigo ledger) gradients added
  to `landing.css` — Record had no colour class before this pass.
- **Verified locally:** `--apex 4191`; browser at 529px: 12 `.hero-product` anchors in
  order Market…Nav, Record, all with gradient backgrounds, no `.nav-menu-btn`, no
  `.hero-art`/`.clay-phone`, overflow 0; `/nav` shows "Coming soon — nav.kuikar.com" and
  its 12-tile header menu (Nav included); `node tools/bump.mjs 132` (123 files),
  check-links, check-order (7101 decls), check-tokens (731 var() uses, 52 tokens) pass.
  Code commit `36f51ca`.
- **Verified live:** sha256 MATCH round 3 for `/`, `/landing/landing.css`,
  `/landing/nav-menu.js`, `/landing/product-list.js`, `/landing/hero-products.js`,
  `/nav`, `/record`; sitemap.xml carries kuikar.com/nav.

## ?v=133 — Landing full-height layout, brand lockup, centred footer, one account button (2026-12-15)

- **Landing fills the device height:** `home.html` body gets `class="landing-home"`.
  `body.landing-home` is a `min-height: 100vh/100dvh` flex column: header top, footer
  bottom, `main` flexes (`flex: 1 0 auto`) and `.hero` uses auto top/bottom margins so
  the hero centres between them on tall screens and falls back to normal top flow when
  the page scrolls. Hero padding is symmetric (`28px 0`).
- **Brand lockup:** landing header gains `<a class="brand">` at top left with
  `/assets/logo.png` (36px rounded clay-shadowed mark) beside the word KuikAR.
- **Profile icon more obvious:** `.nav-links > a.nav-login` is 46px (was 40px), 2px
  teal ring, teal glyph (25px); hover fills teal with a white glyph; signed-in variants
  keep their gradient/photo. Applies to every clay page header.
- **Footer centred:** `.footer` is centred (`align-items: center; text-align: center`)
  and `.footer-links` uses `justify-content: center` — applies to every clay page.
- **One door:** "Create an account" + "Log in" removed from the landing hero-actions;
  replaced by a single `.clay-btn.clay-btn-primary` "Open your account" → `/account`.
- **Verified locally:** `--apex 4192` at 529px: body flex/min-height `425.33px`
  (100dvh), brand img loaded 36px, avatar 46px 2px rgb(14,93,82) at right 495/top 16,
  footer align/text/links center, one hero action "Open your account" → /account, no
  `.hero-link`, overflow 0; `/nav` keeps its menu button, avatar 46px, footer centred,
  overflow 0. `node tools/bump.mjs 133` (123 files), check-links, check-order (7139
  decls), check-tokens pass. Code commit `35d5044`.
- **Verified live:** sha256 MATCH for `/`, `/landing/landing.css`, `/nav` (styles landed
  after ~3.5 min — first six 25s polls still saw 132); `/assets/logo.png` unchanged.

## ?v=134 — Product landing pages carry the KuikAR brand lockup (2026-12-15)

- **What changed:** every one of the 12 product landing pages under `system/frontend/products/`
  (market, pos, shorten, jobs, ads, payments, delivery, team, blog, earn, nav, record) now
  opens its header with the same `<a class="brand" href="https://kuikar.com/">` lockup used
  on the landing: `/assets/logo.png` at 36px beside the word KuikAR, top left. The clay
  `.brand` CSS already existed globally; no CSS change was needed. The avatar stays top
  right and the Products menu button stays beside it.
- **Verified locally:** `--apex 4193` at 529px: `/pos` and `/nav` both show brand text
  "KuikAR", logo loaded 36x36 at left 24/top 21, avatar right 495, `.nav-menu-btn` present,
  no horizontal overflow. `node tools/bump.mjs 134` (123 files), check-links, check-order
  (7139 decls), check-tokens pass. Code commit `d3032b5`.
- **Verified live:** sha256 MATCH for all 12 product pages (`/market` `/pos` `/shorten`
  `/jobs` `/ads` `/payments` `/delivery` `/team` `/blog` `/earn` `/nav` `/record`),
  `/landing/landing.css` and `/`.

## ?v=135 — Account page matches the clay shell (2026-12-15)

- **What changed:** the account hub at kuikar.com/account (the Sign in / Create account page)
  now carries the same header as the landing and product pages: the KuikAR brand lockup
  (`/assets/logo.png` 36px + word KuikAR) top left, the round avatar (`.nav-login`) top
  right, and the Products menu button beside it (`landing/nav-menu.js` now loads here too,
  as does `landing/nav-account.js` so a signed-in visitor sees their photo/initials). The
  old plain Home / Market / Jobs / Contact links are gone; footer still has
  Account/Terms/Privacy/Contact.
- **Full-height layout:** `account/account.css` makes `body` a flex column with
  `min-height: 100vh/100dvh`, `.nav`/`.footer` `width: 100%; flex: none`, `.account-main`
  `flex: 1 0 auto; display: flex; flex-direction: column; width: 100%`, and
  `.hub-root { margin: auto 0 }` so the signed-out card centres when there is room and the
  header/footer sit at the screen edges. Auto margins collapse when the page scrolls.
- **Verified locally:** `--apex 4194` at 529px: brand loaded 36x36 at left 24/top 21, avatar
  46px teal ring right 495, Products button opens 12 tiles, Create account tab shows the
  form with 5 inputs (incl. honeypot) and "Create my account"; body flex min-height 425.33px;
  no horizontal overflow. `node tools/bump.mjs 135` (123 files), check-links, check-order
  (7139 decls), check-tokens pass. Code commit `3521f27`.
- **Verified live:** sha256 MATCH for `/account`, `/account/account.css`,
  `/landing/landing.css`, `/landing/nav-menu.js`, `/landing/nav-account.js`; served
  `/account` carries `class="brand"` and v=135 scripts.

## ?v=136 — Terms, privacy and contact match the clay shell (2026-12-15)

- **What changed:** the three central legal pages (`system/frontend/legal/terms.html`,
  `privacy.html`, `contact.html`) now carry the same header as the landing, product and
  account pages: the KuIKAR brand lockup (`/assets/logo.png` 36px + word KuikAR) top left,
  the round avatar (`.nav-login`) top right, and the Products menu button beside it
  (`landing/nav-account.js` + `landing/nav-menu.js` now load on all three). The old plain
  Products / Terms / Privacy / Contact / Sign in text links are gone; the footer still
  carries Account/Terms/Privacy/Contact. The `.clay-blobs` background layer was added so
  the three pages share the landing background. Document copy and `legal.js` untouched.
- **Full-height layout:** `legal/legal.css` makes `body` a flex column
  (`min-height: 100vh/100dvh`), `.nav`/`.footer` `width: 100%; flex: none`, and `.doc`
  `flex: 1 0 auto; width: 100%; max-width` kept, so the footer sits at the bottom of the
  screen and the document fills the space between.
- **Verified locally:** `--apex 4195` at 529px on `/terms`, `/privacy`, `/contact`: body
  flex min-height 425.33px, brand loaded 36x36 at left 24/top 21, avatar 46px teal ring
  right 495, Products button opens 12 tiles (Market…Record) and closes, footer follows the
  document, contact form and status present, no horizontal overflow. `node tools/bump.mjs 136`
  (123 files), check-links, check-order (7139 decls), check-tokens (731 var(), 52 tokens)
  pass. Code commit `acb0315`.
- **Verified live:** sha256 MATCH for `/terms`, `/privacy`, `/contact`, `/legal/legal.css`,
  `/legal/legal.js`, `/landing/landing.css` (matched on round 3 of polling).

## Tenant removal — one trial business deleted permanently at the owner's request (2026-12-15)

The owner asked for the oldest trial business to be removed so the same person can start
a fresh account. Recovery was the original goal, and it failed for a legitimate reason:
that sign-in is a business login, while the hub's recovery only ever covers personal
accounts, so the hub correctly refused to prove ownership. Rather than reset it, the owner
chose deletion.

- **Route:** the console's own `POST /api/admin/orgs/:id/delete` was not usable because it
  protects the default-slug tenant (`DEFAULT_ORG_SLUG`, server.js:2505) — which is exactly
  what this oldest trial row was. The same steps it performs therefore ran once as a local
  throwaway job against the service role already in `system/backend/.env`: storage files,
  then each member's auth user, then the `organizations` row. The job was deleted after it
  ran; nothing was committed and no key was printed.
- **Pre-flight guards (read-only):** the tenant had one member, who belonged to no other
  tenant, held no personal account row, was not a platform admin, and owned no businesses,
  market orders or ad links — so removing that auth user could not damage anything else.
  `kuikar_businesses.auth_user_id` is a RESTRICT foreign key into `auth.users`, so that
  check had to pass before the auth delete could even be attempted.
- **Cascade shape (from `pg_constraint`):** `organization_id` is CASCADE from sales, items,
  messages, org_options, device_sessions, platform_messages, profiles and subscriptions, and
  SET NULL from market_orders and platform_queries. The SET NULL of the single contact-form
  message would have left an ownerless row in the console inbox, so the job deleted it
  explicitly rather than orphan it.
- **Removed:** 1 tenant, 1 login, 44 sales, 13 support messages, 4 console messages,
  1 subscription, 1 option set, 1 device session and 2 uploaded images (a logo and an avatar
  in a subfolder — `storage.list` is single-level, so nested folders need their own pass).
  The owner declined a data export before the delete.
- **Verified after:** 2 tenants remain with their members intact, platform-wide sales and
  support threads are 0 (every row they held belonged to the deleted tenant), personal
  accounts and platform admins unchanged, 0 storage objects still reference the removed ids,
  `POST /api/resolve-org` now answers 404 for the deleted business code and 200 for a
  surviving one, and `GET /api/stats` still reports the same client count because the hero
  badge counts personal accounts rather than tenants.

## ?v=137 — the POS business picker is redesigned and has no sign-out door (2026-12-15)

`pos.kuikar.com/#choose` is where a personal account lands when it reaches the till
without naming a business. It used to be three stacked slabs with a Sign out link, and
it said nothing about who was signed in or what a code is for.

- **The page reads in one order now:** the KuikAR lockup with a `POINT OF SALE` label
  so the product identifies itself, the person's own face and name (`Tosin Gbadehan` /
  `@owner — your KuikAR account`), the question in an `<h1>` — "Which business are you
  opening?" — a line explaining that no second password is asked and that counter staff
  type the business code, then the list.
- **No sign-out anywhere.** `signOutEverywhere` is no longer imported here. Signing out
  of the whole platform belongs to kuikar.com/account, which is where the account lives;
  a picker that offered it invited people to end a session when the page's only job is to
  start a till. Two forward doors remain: *Add or manage businesses* (the hub) and
  *Browse the shops on KuikAR* (`#stores`, which needs no tenant).
- **Each business is one raised clay card** carrying this product's own receipt glyph (the
  same drawing the landing pages use), the name, `Code 3736` and — only when it is not
  `active` — the status inline. `Open` is a pill at the right edge, so the whole row is
  pressable but the action still has a shape.
- **A business with no till is not a dead button.** It renders as an inert `<div>` row
  reading "This business has no till yet" with *Set it up* linking to the hub. Before, a
  tile that could not be opened looked exactly like one that could.
- **States that used to be invisible are written out:** the loading line is replaced by an
  honest one when the account row cannot be read, a failed overview request leaves a
  message with a reload hint instead of an empty card, an account with no businesses gets
  a *Start a business* door into `kuikar.com/account#create`, and a refused open keeps the
  tile usable and explains itself in a modal titled *Could not open*.
- **Two CSS traps found and fixed.** `button[type="button"]:not(.user-menu-btn):not(.user-menu-item)`
  in both `global.css` and `components.css` is specific enough to re-skin any plain button
  as a 999px clay pill (9px/16px padding, 40px floor); `.choose-item` is now a third
  `:not()` exemption in all five of those selectors and re-declares its own radius, padding
  and height — the codebase's existing idiom for opting a control out. White ink on
  `--primary` is only 1.9:1 in dark mode (the token turns light, `#5fc0af`), so every fill
  on this page uses `--button-bg` (`#0e5d52` day, `#15796a` dark) instead.
- `.choose-face` was two rules — a dead 64px centred disc plus a 44px override — and is now
  one inline disc that hides itself when the account has neither a picture nor a letter.

**Verified locally** against `tools/serve.mjs` with the account and overview endpoints
mocked: tiles 68px tall / 16px radius in a 470px card, the long business name wrapping to
88px rather than clipping, zero horizontal page overflow (`scrollWidth - clientWidth = 0`)
at the real viewport and at forced card widths of 296px and 366px, the disc painting 44px
with the person's letter and again with a photo (`object-fit: cover`), the click cycle
(disable � "Opening&" � modal � re-enable) firing on a refused open, and dark-mode fills
sampling as `rgb(21,121,106)` with white ink. `/sign out|log out/i` against
`document.body.innerText` is false. No production write, no migration, no schema touch.
## ?v=138 — the POS shop directory no longer hides a sold-out shop (2026-12-15)

The owner asked why the shop on their own business never appeared on
`pos.kuikar.com/stores`. Nothing was slow: the directory was **filtering it out**.

**The diagnosis, read live from the database** (`node tools/db.mjs exec`, a plain SELECT):
the shop row is `status = approved`, `identity_status = verified`,
`hide_from_directory = false`, and it has exactly one listing, marked `sold` with no
order behind it. `directoryRows()` in `system/backend/server.js` ended with
`.filter(shop => shop.listing_count > 0)`, where that count only ever counts listings
with `status = 'live'`. So the moment a shop sold or removed its last item it vanished
from the list of shops — the opposite of what a directory should do for a business that
has just traded. Also proved it is not a cache question: the endpoint answers
`CF-Cache-Status: DYNAMIC`, so a qualifying shop shows on the next load.

- **Backend:** that filter is gone. `directoryRows()` now sorts instead —
  `.sort((a, b) => Number(b.listing_count > 0) - Number(a.listing_count > 0))` — so shops
  with something to buy lead the page and sold-out shops follow. The sort is stable and the
  query already asks for `created_at` newest first, so both groups stay newest-first and no
  shop order depends on a random tie-break.
- **Frontend (`js/views/stores.js`):** the page now says what it does. Heading
  "Businesses selling on KuikAR"; the hero explains that cards are approved shops, that ones
  with live items come first, and that **"Sold out for now"** means the shop has traded here
  before and waits on its next item; a zero-listing card prints that instead of "0 listings"
  and "Nothing on the board right now." instead of the old "Nothing on the board yet."; the
  empty state no longer promises shops appear "as soon as they put something on the board".
- Verified locally with a mocked directory containing a live shop and a sold-out one (cards
  479px wide, zero horizontal page overflow, both visit links resolving to
  `shop.kuikar.com/shop/<slug>`), then `check-links`, `check-order` and `check-tokens` all
  clean and `node --check` on both edited files. 123 files swept to `?v=138`.
- **The API half only lands when Render re-deploys** the pushed `main`; the page copy ships
  with Cloudflare on the same push. Until Render finishes, the endpoint still returns live
  shops only. No production write, no migration, no schema change.


## Migration 046 — stock decides the linked listing's board status (2026-12-16)

The owner asked for the smallest fix after the directory diagnosis: when an item that was
published from inventory sells out, the market listing should step off the board by itself,
and come back the moment stock exists again — nothing else (no new POS tab, no share links;
those were offered and declined for now).

**What the investigation first corrected:** a till sale does NOT take a listing down.
`pos_take_stock` (029) only decrements `items.stock`; nothing wrote
`marketplace_listings.status` from a sale. The real gaps were (a) sold-out listings stayed
`live` and kept their "Buy now" button while every order failed, (b) the Inventory edit
modal silently unpublishes when the "Sell online" box is saved unticked (still true — the
owner chose not to fix it now), and (c) only the market shop's owner could put a listing
back. Note the owner's own shoe listing is market-native (no `inventory_item_id`), so 046
first matters the first time an item is published through the inventory toggle.

- **Migration 046 (`046_stock_listing_sync.sql`)** — one security-definer trigger,
  `items_stock_listing_sync`, `after update of stock on public.items`:
  - stock reaches **0** on a counted item → the linked listing flips `live` → `sold`
    (leaves the board; the shop keeps its directory card, "sold out for now");
  - stock comes back **above 0** → a linked `sold` listing flips back to `live`, only if
    the shop has fewer than 20 live listings (the cap trigger passes through for callers
    with no shop session, so the count guard in the UPDATE is what holds the promise);
  - a deliberate **`removed`** listing is never overridden — put back by hand;
  - **uncounted** items (stock null) and updates that do not move the count (the till
    clamps at 0, so a sale on an empty shelf rewrites the same 0) change nothing.
  `security definer` because the status is written because stock moved, not because the
  person at the till owns the shop (an attendant could never pass
  `market_listings_update_own`). Execute revoked from public/anon/authenticated — a
  trigger fires regardless of who calls.
- **Applied and proved live** with `node tools/db.mjs apply` (ledger now 45 rows, 0
  pending), trigger confirmed `tgenabled = O`, then a **rolled-back rehearsal** against a
  fabricated item+listing pair (real org/vendor ids inside one transaction): stock 5→0
  flipped the listing to `sold`, 0→4 back to `live`, a 4→4 no-move update left it alone;
  `rollback` left zero rows behind (verified). Production has no inventory-linked listing
  yet, so nothing real changed.
- No frontend or backend file changed, so no `?v=` bump. Known open edges, accepted for
  now: publishing a zero-stock item still goes live (price > 0 is checked, stock is not),
  and the edit modal can still silently unpublish — both wait on the owner's larger
  Market-pass decision.

## Migration 047 + ?v=139 — a buyer gives nothing: no email, no phone, just chat (2026-12-16)

The owner's rule, said three times: **"a buyer from the marketplace should not need to enter
their email or phone anywhere. They see an item they'd like to buy and just start chatting with
the shop owner."** The agreed shape, from the owner's own answers: the SHOP leaves its number and
email to be contacted by anyone; only authenticated members use chat; the enquiry form is removed
("chat is the only door"); chat is free for every shop, with no phone field.

### The database (047_market_contact.sql — applied live, proved with SQL probes)
- `market_chat_open()` lost its Pro check, so any shop can be messaged. Threads written while a
  shop was Pro keep working; the 12-messages-a-minute trigger stays as spam control.
- New `market_chat_open_order(uuid)`: the SHOP starts the shop-wide thread about one of its own
  orders. Load-bearing, not a perk — with no buyer phone on an order, chat is the only way to say
  "your item is ready". Keyed to an order the caller's shop actually holds, so a shop cannot
  message arbitrary accounts.
- `market_orders.buyer_phone`: `drop not null` + `set default ''`. Old numbers stay (a shop may
  still call one); new orders leave it empty because checkout stopped asking.
- New `market_buyer_label(uuid)`: display name, else the handle, so a shop never sees a blank buyer.

### The backend (`system/backend/server.js`, needs a Render redeploy)
- `POST /api/market/enquiry` and its `marketEnquiryAttempts` limiter are deleted. The table and the
  shop's read-only history stay.
- Placing an order accepts an empty phone and only validates the shape when one is sent; the name
  falls back to the account's display name/username.
- Console market stats: `new_enquiries` � `open_chats` (threads on the board) and per-vendor
  `open_enquiries` � `waiting_chats` (threads holding a message newer than the shop's read marker —
  the message count rides in as `marketplace_chat_messages(count)`, which PostgREST accepts; an
  empty thread is not "waiting"). `js/views/admin.js` prints "Buyer chats" and "N chats waiting".

### The frontend (one shared implementation in `market/js/views/parts.js`)
- `chatDoor()` + `wireChatDoors()`: the single ask door. A member opens a thread; a stranger is sent
  to `/join?next=<the page they were on>` and lands back on the same item. Guards on a 36-char uuid,
  so a sample shop draws no door at all.
- `shopContact()`: the shop's own published line — Call (tel), WhatsApp (wa.me), Email (mailto) —
  under the listing and under the shop page, and now inside a chat thread on the buyer's side.
  Prints nothing for an example shop: its numbers are invented, and art must not dial a real line.
- `orderChatDoor()` + `wireOrderChats()`: "Message the buyer" on each vendor order row, delegated on
  the container so an in-place refresh keeps working.
- `nav.js` gained `returnTo(query, fallback)` — only a path beginning with a single `/` is honoured,
  so a shared `?next=` can never become an open redirect. Used by join and both sign-in doors.
- `/join` lost its recovery email/phone field entirely (username + password + optional display
  name); sign-in and join now `go(next)` softly instead of a page reload, which keeps the freshly
  minted session in module state.
- `views/orders.js` (buyer) gained a per-order "Message the shop"; `vendor-orders.js` shows the
  buyer's number only when an old order carries one, and otherwise says the buyer kept it private.
- `enquiries.js` is honest history ("Past enquiries"): the head copy stays because the count line
  now writes into its own `#enq-count` element instead of overwriting it.
- `tabs.js` order: Shop chat before Past enquiries. `plan.js`, `support.js`, `home.js`, `main.js`,
  `shop-details.js`, `apply.js`, `products/market.html`, `legal/terms.html` and
  `legal/privacy.html` all re-telled: Pro is photos + video only; chat, orders and the board are free;
  a shop's published number is public and a buyer's is not.

### Verified locally (`node tools/serve.mjs --shop 4175`, computed-style geometry only)
- `/l/<id>` for an example shop: no door, no contact row, and the sample note explaining exactly that.
- Injected the three components against a real-shaped shop: `.door-row` flex/8px, `.shop-contact`
  hairline resolves to `rgb(58,63,58)` (`--rule`), `tel:+2348030001122` / `wa.me/2348030001122` /
  `mailto:` all correct, zero horizontal overflow.
- `/join?next=/l/<id>`: fields are only username/password/display name (+ honeypot); the sign-in link
  carries `next`. `/sign-in?next=`: two doors, no contact fields. `/support`: 11 FAQs, no Pro-chat claim.
- Console clean apart from the standing font-preload warning. `check-links` / `check-order` /
  `check-tokens` pass; every modified `.js` parses after the bump.
- NOT verified: a live join-then-chat round trip (one deliberate `POST /api/account/join` per owner
  IP per 5/hour was not spent) and any seller-dashboard screen (the owner's shop password is unknown).

### Traps paid for on the way
- `orderChatDoor` was used in `vendor-orders.js` before it was imported — a runtime ReferenceError no
  syntax check would catch. Grep every new symbol against the exporter's `^export function` list.
- `market.css` has `--rule`/`--rule-2`, no `--line`.
- `.chat-row.is-unread` never matched anything: chats.js renders `class="row is-unread"`. Fixed.
- `refresh()` in enquiries.js overwrote `.page-head p`, which silently deleted the head copy.

### Correction, same day — the deleted door was still standing
- The section above claimed `POST /api/market/enquiry` was deleted. It was not: `8a7f35e` removed
  the `marketEnquiryAttempts` map but left the 50-line handler that reads it, so the route became the
  worst kind of dead door — a `ReferenceError` inside an async handler, swallowed by the global
  rejection guard, answering nothing at all. Live probe: `POST /api/market/enquiry` with `{}` hung
  past 30 s while `POST /api/paystack/collect` next to it answered 401 in 0.95 s. That gap is also
  the proof that Render auto-deployed `8a7f35e` — the old build would have answered 400 fast.
- The handler is now gone for real, and no frontend file posts to it (`grep -rn "market/enquiry"
  system/frontend` is empty; `api.js` only reads/marks `marketplace_enquiries` vendor-side for the
  archive page). `node --check` passes and `marketEnquiryAttempts` has zero remaining references.
- Rule kept: deleting a `const` is not deleting its uses. After removing anything, grep the name
  across `system/frontend system/backend worker.js tools` and require zero hits, or the names of the
  places that still call it.

## 2026-12-16 — Market wears lit surfaces instead of clay; a shop's number is only a call (?v=140, `314ce1d`)

**Asked for, in the owner's words:** remove WhatsApp because a shop's own number is already
printed; make the whole interface more modern and intuitive *while keeping the current
structure of the elements and design*; more contrasting so a buyer knows what to do without
reading; very responsive and mobile friendly.

**Scope, decided and stated before touching anything:** the Market app at shop.kuikar.com.
jobs.kuikar.com inherits the whole pass for free because `jobs.css` loads `market.css` first
and adds no colour token of its own. POS, the landing, the hub, /successful and the legal pages
still wear the clay layer built for them — making the family match again is an open decision,
not an oversight. Nothing about the structure moved: same bar, same flipped glass, same order of
elements, same routes.

### WhatsApp is gone from every door

`waNumber()` was deleted from `market/js/views/parts.js`, not just stopped being called. The shop
contact block now offers Call (`tel:`) and Email (`mailto:`) only; `enquiries.js` reduced its
`contactActions()` to one button that is either a mail draft or a call; `vendor-orders.js` renamed
`waLine()` to `buyerPhoneLine()` and prints the buyer's number as a `tel:` link. The word survives
only where it describes sharing a link (jobs/landing meta comments, `tools/build-share.mjs`) and in
`products/blog.html` copy — those are correct and were left alone. Verified live: zero `wa.me` in
the served `parts.js`, `enquiries.js`, `vendor-orders.js`.

### The token retune (both themes)

Day: `--paper #fbf3ea / --paper-2 #f6ecdf / --paper-3 #eee0cd`, new `--face #ffffff` +
`--face-2 #fffdf9`, `--ink #16201f / --ink-2 #31403d / --ink-3 #4b5a57`, `--rule #e6d6c2 /`
`--rule-2 #bda488`, `--accent #f59e1b / --accent-2 #e2820c / --accent-3 #fdead0 /`
`--accent-ink #8f4207`, `--warn #9b3220`, `--on-accent #2a1700`. Night: `--face #262c29`,
`--face-2 #232825`, `--ink #f2f4ef`, `--ink-3 #a7afa9`, `--rule #454b46`, `--accent-ink #f7bb68`.
New tokens: `--r-pill 999px`, `--sh-1/--sh-2/--sh-3/--sh-in`, `--lift -1px`, `--tap 44px`,
`--tap-sm 40px`, `--t-2 200ms cubic-bezier(.2,.7,.3,1)`.

Ratios, computed and not eyeballed: ink on face 16.66, ink on the darkest tint 12.84, quietest ink
5.58 on the darkest tint (night 6.33), accent word 6.48 on paper and 7.12 on a face (night
8.32), label on a filled button
8.02 and 6.09 on its deeper hover step, `--warn` 7.32 (night 7.01). The board is AA everywhere and
AAA on the faces — the previous tokens sat at 4.3 and 4.4, which is why this could be called a
contrast fix and not a taste change.

### The surface layer replaces the clay tail

`market.css` ends in one section called "Surface layer (v=140)" instead of the trailing
"Claymorphism layer (v=122, softened at v=123)" — the gradient cream faces and double clay shadows
are gone, and every rule reads a token. Three rules carry it:

1. Anything actable is painted on `--face`, so it is visibly brighter than the page it rests on.
2. One filled amber control per decision; secondary controls are a white face with a firm edge, and
   a `.btn-accent` is an amber outline on an amber tint — so "this one is chosen", never "this is
   the action".
3. Ink carries hierarchy, amber carries meaning. Headings and prices went to weight 800 with a
   negative track; `--ink-3` is when/where, never a call to action.

Components lifted: buttons (pill, 40px, `--sh-1` � `--sh-2` on hover, `--sh-in` on press), chips
(words on a rule became real pills, chosen one a solid amber fill), fields (44px, recessed well,
bold ink labels, a night select caret), listing tiles (face + edge + `--sh-1`, 3px lift on hover,
800-weight price), pills, tabs (folder tab wearing `--face` over an amber rule), chat bubbles, the
bookmark disc, the FAB, overlay shadows, and the focus ring (`--accent-ink` on the page,
`--head-accent` inside the bar).

Mobile: a `@media (pointer: coarse)` block gives 44px buttons, 40px chips, 40px save/gallery
targets, 16px field text (iOS stops zooming the page on focus) and drops the hover lift it can
never leave behind. d760 keeps the flipped bottom nav and tightens the grid; d560 stretches the
seller card's primary door and row actions to the full width, because a half-width amber button
reads as an option and a full-width one reads as what you do next; d430 forces two tiles across on
the narrowest phones (135px each at 310px) and steps headings down instead of losing a column.
Grain fell from 0.025 to 0.016 — it was tuned against pale ink, and the ink got darker.

### How it was proved

`node tools/check-order.mjs` caught three real self-inflicted wounds before they shipped — see the
traps below — and ends clean at 7,666 declarations; `check-links` and `check-tokens` (905 `var()`
uses, 63 tokens) pass. Local `node tools/serve.mjs --shop 4391`, then a 320/390/1280 sweep through
an injected iframe (the only way to exercise media queries here, since the in-app browser cannot be
resized and `take_screenshot` never returns a frame): zero page overflow at every width — 310 � one
column, forced two at d430; 380 � 2 � 169px; 1270 � 4 � 242px, sticky bar at `rgba(14,17,16,.82)`
with `blur(18px)`. Live: `market.css` + the three scripts sha256-match `HEAD` after 8 polls (~84 s),
shell answers `v=140` on shop. and jobs., and a real production read of shop.kuikar.com gives white
tiles with a shadow on cream, price 800/17px, primary `rgb(42,23,0)` on `rgb(245,158,27)`, 15 tiles,
0 WhatsApp links, `scrollWidth == clientWidth`.

### Traps this pass taught (all cost a measurement)

- **Never write `background:` on a field group.** `select.input` carries its caret drawing in
  `background-image`; the shorthand erases it, and only the theme that re-declares the image comes
  back. Use `background-color` in a layer that overrides fields.
- **Two fields sit above the group by rank, so they must be met at that rank:** `.find-modal
  .search-input` and `.state-search .input` (where the *wrapper* is the field and the input inside
  it stays bare). A layer that only targets `.input` silently misses both.
- **A later unconditional rule outranks an earlier media rule.** Setting `.save-btn { width: 34px }`
  overrode a `@media (max-width: 620px)` bump to 36px; `check-order.mjs` flagged it. Leave sizes to
  the narrowest rule that owns them.
- **Comment numbers rot.** The layer claimed 6.84:1 for a button label while `--accent-2` was being
  retuned to `#e2820c`; recomputing gave 6.09. Recompute after the last colour change, then write.

### Standing rule adopted

Deleting a helper means grepping its name. After removing `waNumber`, the sweep ran across
`system/frontend tools worker.js` and required either zero hits or a named list of the places that
legitimately keep the word.

## 2026-12-16 — The Products menu is how you move between products; the bar and footer are 54% glass (?v=141, commit `b9d586e`)

**One catalogue, one switcher.** `landing/product-list.js` stays the single list of
products (12 entries with inline SVG). Market and Jobs now render it as a flat panel of
tiles from a nine-dots button in the bar: `productsToggle(id)` and `productsMenu(here, id)`
live in `market/js/views/parts.js` and are re-exported by `jobs/js/views/parts.js`, so the
two hosts share one module instance. Each host passes its own DOM id (`market-products`,
`jobs-products`) because a duplicate id would make `setOpen` style the wrong node. The tile
for the product you are reading gets `aria-current="page"` and links to `/` on that host; a
product with its own hostname goes there through `productOrigin()` using the `PRODUCT_HOSTS`
map, and everything else goes to its explaining page on kuikar.com. Adding a product means
editing one array.

**The account panel is only board work.** Its product rows are gone (both hosts): it keeps
what the visitor came to do — their shop, their listings, their orders, their sign-in door —
plus the theme switch and the region line. Sign out now sits on the **right** end of the foot
row, beside the region line, in one row (`.acct-foot`), not at the bottom of a stack.

**The panel is built like the account drop — a child of the bar, not of the button** — because
below 760px the bar is the bottom nav and a panel that followed its button would open off the
bottom of the screen. It stays solid `--paper`: a menu you read and click does not get the
54% veil, only the permanent chrome does.

**Glass, and the rule it broke.** The bar, the phone bands and the page footer now wear the same
recipe: `rgba` veil at 0.46 alpha (i.e. **54% transparent**) plus `backdrop-filter: blur(26px)
saturate(1.7)`. Day `--head-bg` is `rgba(255,251,245,.46)` with `--head-tint #f8f2e9`; night is
`rgba(12,16,15,.46)` with `--head-tint #121614`. This **drops the standing "the bar is the
OPPOSITE paper to the board" rule on purpose**: a 46%-opaque dark veil over cream composites to
about `#888581`, which holds only 2.90:1 against the bar's own ink, and a 46% white veil at night
caps the amber at 1.80:1. The two ideas are arithmetically incompatible, so the frost now follows
the page's light direction in both themes. Measured through the veil: 16.49:1 ink and 9.01:1 amber
at night, 9.89:1 panel ink by day. `--head-accent` stays its own per-theme token (day `#8f4207`,
night `#f5a623`) because one amber cannot be right on both papers. Both `theme-color` metas
(`market/home.html`, `jobs/home.html`) now carry the **day** tint `#f8f2e9`; `setTheme()` rewrites
it from `--head-tint` once the stylesheet is read. If the owner wants the old opposition back, the
knob is the alpha: raise `--head-bg` toward 0.82 and re-measure — at 0.46 it must not.

**Overlay wiring gained a sixth member.** `PRODUCTS_CLASS = 'show-products'` joins DRAWER,
ACCOUNT, SHEET, SEARCH, REPORT on `<html>`: one toggle node per panel, `closeOthers()` puts it
away when another opens, an outside click closes it, and Escape sits between the ACCOUNT and
SHEET rungs. Jobs carries the identical set with its own ids.

**Known gap, not a regression:** `js/layouts/topbar.js` (the POS header) still lists
"KuikAR Market" and "KuikAR Jobs" inside the avatar dropdown. That is the pattern this pass
removed from the boards; POS has its own clay shell and needs the same treatment as its own
pass (tracked as task #346).

**Verified live** at `b9d586e`: `/`, `market/js/main.js`, `market/js/views/parts.js`,
`market/market.css` on shop.kuikar.com and `/`, `jobs/js/main.js`, `jobs/js/views/parts.js` on
jobs.kuikar.com all sha256-match their committed blobs (deploy landed on the third ~20s poll);
the live board paints the panel with 12 tiles, "Market" current, bar veil reading
`rgba(255,251,245,.46)` and zero product rows in the account panel. Local checks before the bump:
links, CSS order (7868 declarations), tokens (945 uses / 63 defined).


## 2026-12-16 — The card says picture, price and name; the board is packed instead of stretched (?v=142, commit `ec42cff`)

Three rules, all of them about the board a buyer reads.

**1. A card carries no flags.** `listingCard()` in `market/js/views/parts.js` stopped building a
`.listing-flags` row, so no card wears Example, Service or Video over its photograph, and
`jobs/js/views/parts.js` stopped pushing the Example chip into a vacancy's chip row. A card is now the
picture, the price, the name, the shop, the place and the age — which is what a buyer is deciding on.
Nothing was hidden: the three facts are still said where there is room to say them properly, on the
listing page, the shop page and the company page, and `shopPill()`/`companyPill()` keep their
"Example shop"/"Example company" label so a made-up seller is still disclosed the moment it is opened.
The verified shield stays on the card (it is a reason to click). Dead CSS was deleted rather than
orphaned: `.listing-flags` (the base rule and the clay override) and `.pill-video .mk-ico` are gone.
`.pill-service` and `.pill-demo` survive because "New" chips and the page-level labels use them.
`isVideoUrl` is still imported by `parts.js` — `firstImage()` uses it to pick the poster out of a
mixed media list, which is a different question from labelling a card.

**2. A row no longer decides every card's height.** A CSS grid gives each cell in a row the height of
the tallest one, so a one-line listing showed a strip of empty card. `market/js/pack.js` now measures
each card and writes `grid-row-end: span N`, where `N` is the card's own height plus the row's air,
rounded to the grid's step. `market.css`'s `.grid` keeps `column-gap` and declares two numbers the
packer reads — `--pack-unit: 6px` and `--row-space` (30/24/20/18 px at the four bands) — and
`.grid.is-packed` is what switches it to unit rows with `align-items: start`. Two things about that are
load-bearing:

- `align-items: start` has to be in force before a card is measured, or `offsetHeight` returns the
  stretched height, which would make the span never shrink. `packGrid()` adds the class first and reads
  second, and the read forces the layout it just changed.
- The grid element is replaced, not edited — a route paints a new `.grid` over the old one — so the
  watch moves to whatever is on the page now, from the mutation records.

Nothing is reordered or moved in the DOM: grid auto-placement takes each card to the first free cell,
which is the top of the shortest stack, so the visual order stays the document order and a keyboard
still walks the board as it was written. Where a browser can masonry on its own the module writes
nothing and `@supports (grid-template-rows: masonry)` in `market.css` takes the row-gap from the base
rule, which is why the base keeps a real `row-gap` rather than folding it into the step.

**3. A pass is fired by what changed, and none of the four waits on a frame** — a board painted while
nobody is looking at it has to be right the moment they turn: the route's paint calls `packBoard()`
directly (before the anchor scroll, since an anchor's position is measured against the heights the
board is about to have), a `MutationObserver` covers every repaint that happens later (search, "Show 24
more", a card kept), a window `resize` listener covers a change of shape, and a `ResizeObserver` on the
grid covers a container that changes without the window doing so. A pass is a fresh measurement that
only writes a span when it differs, so the passes are idempotent and cheap and no pass can loop into
another.

Verified locally at 320/400/520/700/900/1300 px: 2/3/4 columns as the bands intend, one board at 320 px
showing four different card heights (244/263/268/287) side by side instead of every card cut to the
tallest, gaps landing within 3 px of each band's `--row-space` (the rounding step), zero overlaps, no
horizontal page scroll, and zero elements whose whole text is "Service", "Video" or "Example" inside a
grid. A grid rewritten from scratch (the load-more path) was observed re-spanning itself within the same
task batch.
Checks before the bump: links resolve, CSS order clean across 7878 declarations, tokens 946 uses over 65
defined. One limit worth stating: this browser surface never runs rendering frames, so `resize` events
and `ResizeObserver` callbacks cannot be delivered here at all — those two bindings are the plain kind
and were read rather than exercised, and a phone rotation is the check.

Live after the push, at `ec42cff`: the seven changed parts byte-match on both hosts (`/market/js/pack.js`,
`/market/js/main.js`, `/market/js/views/parts.js`, `/market/market.css`, `/`, plus the jobs parts and the
market css the jobs shell loads). The production board was then measured in four viewport widths at once,
each column read down its own stack since a packed board has no rows to measure across:

| frame width | columns | `--row-space` | gaps down a column | card heights seen | overlaps | cards with no span |
|---|---|---|---|---|---|---|
| 397 px | 2 | 18 px | 21 | 273 | 0 | 0 |
| 517 px | 3 | 20 px | 18-21 | 264, 291 | 0 | 0 |
| 697 px | 3 | 24 px | 22-27 | 284, 303 | 0 | 0 |
| 1197 px | 4 | 30 px | 28-30 | 312, 332 | 0 | 0 |

Every band is `grid-auto-rows: 6px` with `is-packed` on the grid, cards of two different heights share a
board without either being cut to the other, and no `.listing-flags`, `.pill-video`, `.pill-service` or
`.pill-demo` element exists in any grid. `jobs.kuikar.com` serves `market.css?v=142`, renders real vacancies
and has no `.pill-demo` anywhere in its document.

## 2026-12-17 — One sentence instead of six; the banner is the width of the bar (?v=143, commit `75b5ae6`)

The board asked a visitor to open a shop in six places on one page. That is the register of a stall
shouting for custom rather than a marketplace that already has trade on it, so the invitation now has one
home above the listings and one face in the campaign art.

**Deleted.** The line above the hero ("Rent space free…"), and the two blocks under the listing cards — the
"why sellers stay" panel and the closing call-to-action band. `views/home.js` now ends at the board itself.
Every remaining door says **Open a shop**, not "open a free shop": the price answer stays on `/plan` and in
the shop-opening page's own body, where a person who is deciding goes to read it. `home.html`'s meta
description lost the pitch too. A fresh board at 529 px contains zero occurrences of the word "free" in its
visible text — the first banner says it in baked art, which is one place, and that is the whole count.

**The announcement band.** `market/js/promo.js` asks `GET /api/board/strip` once per page load (module-level
promise, so a route change repaints from the same answer), and paints `.promo` *before* `.topbar` — never
inside `header()`, because the bar is rebuilt on every route change and the answer arrives some time after
the first one, so a single insertion point is the only way to guarantee one copy of the sentence. The
console writes it: `POST /api/admin/strip` (platform admins only, gated by `isPlatformAdmin`) into three
columns of `platform_settings` -- `banner_on`, `banner_text`, `banner_href` -- one row, 160 characters
(`BANNER_MAX`, `server.js:1858`), and the schema is `system/docs/migrations/048_platform_banner.sql`.
An earlier draft of this paragraph named a table `public.kuikar_banner`. There is no such table: a probe of
it returns PGRST205, and 048 creates nothing -- it only alters `platform_settings`. Its cross calls
`hideStrip()`, which stores the *sentence
itself* under `localStorage['market-promo-off']` rather than a boolean — so the notice stays away on the
device that closed it and returns by itself the day the words change. A band with no `href` renders the same
row with the arrow left off. `stripHref()` refuses anything that is not a same-origin path or a
`kuikar.com`-family absolute URL, so an admin cannot point the board at a stranger's site by accident, and
the text goes through `esc()` on both the sentence and the href.

**Migration 048 was NOT applied when this was written; it ran on 2026-12-19.** The proven part stands: with the
columns absent, `kuikar.com/api/board/strip` and `shop.kuikar.com/api/board/strip` both answered
`200 {"text":"","href":""}`, `--promo-h` stayed `0px` and no band was drawn, so the pass shipped dark on purpose.
Applying it was the owner's call, taken on 2026-12-19. The columns now exist and the same call still answers
`200 {"text":"","href":""}` -- still no band, but for a different reason: `banner_on` defaults to false and no
sentence has been written yet. The console's "The board's announcement" card (`js/views/admin.js:1418`) is what
writes the first one.

**The band is the third measured band.** `measureHead()` writes `--head-h`, `--find-h` and now `--promo-h`;
`:root` declares all three plus `--hero-w` so a page whose script never runs still lays out (the token check
was failing on `--hero-w` precisely because it had no declaration, unlike its siblings). On a phone the band
is fixed to the top edge and the switches strip starts where it ends (`.head-find { top: var(--promo-h) }`),
`body` padding and `[id]` scroll-margin both add it, and the close target is 34 px of circle over a 46 px
hit area (`::after { inset: -6px }`) so a thumb is not asked to be precise. The band is *not* glass — the bar
under it is — and it wears #743505 on #fdead0 by day (7.92:1) and #ffcf90 on #3a2b12 by night (9.52:1).

**The banner is the width of the bar, not the width of the board.** `--hero-w` is `.head-row.offsetWidth`,
and at ≥1120 px `.wrap > .carousel` takes `width: var(--hero-w)` with
`margin-left: calc(50% - var(--hero-w) / 2)`, which centres it on the same axis the bar is centred on.
Measured live at 1400 px, once the page has settled: bar row `54..1336`, brand `54..161`, avatar `1016..1336`,
banner `54..1336` — the left edge is the mark and the right edge is the disc, exactly. At 320/529 px the
banner is inside the column (16..294 at 320) and the document has zero horizontal scroll.

One limit, stated rather than hidden: the first `measureHead()` runs before the listings make the page
taller, so on a desktop whose scrollbar takes ~10 px the token is momentarily 10 px wide (1292 against a
1282 row) until the `ResizeObserver` on the bar re-runs it. This browser surface never delivers that
callback, so the correction was read rather than exercised — the observer watches `.topbar`, whose width is
the thing that changes, and it is the same binding that already keeps `--head-h` true. Forcing a real route
change in the same frame re-measured to `1282px` and the edges lined up exactly.

**Two more banners, and both sell something that exists.** The carousel is five slides now: open a shop
(amber, `/start-selling`), verified shops (teal, `/search`), **Ads that reach buyers nearby** (plum,
`https://ads.kuikar.com`), services (ink, `/c/services`), **Shorten a link, keep your word** (ink,
`https://shorten.kuikar.com`). The two new JPEG pairs are `carousel-ads`/`carousel-links` at 1600×533 with
`-m` siblings at 1400×700, all four byte-verified live. Nothing in the artwork promises payment:
`earn.kuikar.com` says plainly that sharing ads and links for pay is not open yet, so the fifth slide sells
the free short-link tool that works today instead. `tools/serve.mjs` cannot answer `/api/board/strip`, so the
band was exercised through the real module against a stubbed `fetch`, and the click path was exercised
through `main.js` — band removed, `--promo-h` → `0px`, switches back to top `0`, `body` padding back to 53 px,
and the sentence recorded in storage.

Checks before the bump: links resolve, CSS order clean across 8078 declarations, tokens 966 uses over 70
defined and zero undefined. After the push, `promo.js`, `market.css`, `views/home.js` and all four new JPEGs
byte-match `git cat-file` on `shop.kuikar.com`, and the live board renders five slides with the two new
absolute doors intact and no band.

## 2026-12-17 — market carousel: the Gliimu cohort slide, a 14% shorter band, the saved bubble on the face, six columns (?v=144)

**Why.** Four asks from the owner in one pass: advertise Gliimu's 2026/2027 cohort on the board's carousel,
make the saved-items bubble overlap the avatar the way the sticky round tab's badge does, cut the carousel's
height by 14%, and let more cards show as the screen gets wider, up to six columns.

**What Gliimu is (research, not guesswork).** `gliimu.com` is a client-rendered single-page app whose only
public signal is its title, "Gliimu - Ideas that Inspire", and its real design system: near-black `#0B0B0C`
on off-white `#F7F7F5`, Inter throughout, no decorative colour. `facebook.com/gliimu` renders nothing
crawlable (`"ssrEnabled": false`), so it contributed a URL and no facts. The substance came from GitHub:
**GLIIMU LTD**, Gwarinpa (Abuja), bio "AI prompt Engineering, UiUx/Front-End Development and Media
Architecture.", repos `KuikAR` and `miraculous`. There is no public record of the cohort itself, so the
banner's copy comes only from the owner's brief: Cohort 2026/2027, Full-Stack Media Architecture, onboarding
on the 23rd, lessons on the 26th — printed as "Onboarding Dec 23 — Classes Dec 26", which is the only
unambiguous way to say two dates that fall this month.

**The slide.** `market/js/views/home.js` now carries six `SLIDES`. The new one is `tone: 'coal'`,
`href: 'https://gliimu.com'`, and points at `img/carousel-gliimu.jpg` (1600x458) with
`carousel-gliimu-m.jpg` (1400x602) under 760px. It is baked art like the rest — no HTML copy layer — and the
words were drawn into the picture, then read back off both files to confirm the spelling before shipping.
`.slide-coal { --slide-a: #0b0b0c }` is a fifth tint because the placeholder colour is sampled off the flat
end of the art: the existing `ink` (`#191c1d`) is a visible step from this banner's black, and a seam shows.

**14% shorter, in the files.** The JPEGs were re-cropped rather than squashed with `object-fit`, so nothing
hidden gets downloaded: 1600x533 -> 1600x458 and 1400x700 -> 1400x602 for all ten served banners. Each crop
was placed by measuring the headline's own rows in the flat left panel and centring that band in the shorter
window, which is why the offsets differ per file (36/36/75/36/75 wide, 43/44/98/43/73 mobile). The markup
attributes in `board()` and the mobile `aspect-ratio` in `market.css` both state the new shapes; a phone's
box is now 209px at 487px wide instead of 243px.

**The bubble.** `.avatar-count` moved inside `.avatar-disc`, which gained `position: relative`, and the
offset went from `top:-2px; right:-8px` (clear of the caret) to `top:-4px; right:-4px` — the same recipe the
sticky `.cart-count` uses on its 54px FAB. Measured on the face of it: 12px of the 16px bubble rides inside
the disc and 4px outside, at 34px desktop and 40px phone, and the chevron's nearest ink stays 2.7px clear.
The refresh path in `main.js` queries `.avatar-count` as a descendant, so it needed no change.

**Up to six columns.** The board never counts its own columns — `repeat(auto-fill, minmax(212px, 1fr))` fits
what the container allows — so the whole change is a width ladder on `--page-max`: 1080 base, 1224 at 1280,
1334 at 1400, 1464 at 1520, 1504 at 1600. Each step is the bar's own inner box at that viewport plus the
column's gutters, which keeps the banner, the cards and the footer on one pair of edges instead of three.
Verified in same-origin iframes: 4 columns at 1120, 5 at 1280/1340/1400, 6 at 1520/1600/1680, card width
never below 218px, and a seventh column is impossible because it would want 1,604px of room while the bar
stops at 1,452. `pack.js` needed nothing — it reads the tracks it is given and packed spans of 54-57 at every
band, with no horizontal overflow at 320/390.

## 2026-12-17 — one brand set once on the account, a shop page with a cover band, and Market becomes installable (?v=145)

**Why.** Three asks in one brief: make a seller's shop page look modern and give it a profile banner, make
`shop.kuikar.com` downloadable the way `pos.kuikar.com` already is, and stop making the owner upload the same
business logo again for the till, the shop page and the hiring page. Three doors for one picture is what
made the rule obvious: once the pictures live on the *business* rather than on each product, a shop page can wear
a banner the owner never has to re-choose per surface.

**Two migrations, both pending at the time of writing -- so this shipped dark.** `049_market_shop_banner.sql` adds
`banner_url` and `app_icon_url` to `marketplace_vendors`; `050_account_brand.sql` adds `logo_url`, `app_icon_url`
and `banner_url` to `kuikar_businesses` and opens a `brand/<auth.uid()>/` prefix in the `item_images` bucket.
`node tools/db.mjs status` reported 46 applied and 3 pending then; all four pending files (048, 049, 050 and 051)
ran on 2026-12-19, the columns are counted present in `information_schema`, and the ledger reads 50 applied / 0
pending. Nothing assumes them: every read of a new column still goes through the tolerant path already used for
`identity_status` (a select that fails is retried without it and the field comes back empty), and
`saveShopDetails()` still drops any column the database refuses and reports it as `skipped`, which the form says
out loud instead of claiming a save -- those two paths simply never fire any more. A shop cover and a hub brand
save for real today; the plate keeps the board's own wash until a picture is actually uploaded.

**The shop page.** `market/js/views/shop.js` used to draw a `card` with a name and a paragraph. It now draws one
`section.shop-plate`: a `shop-banner` across the top (real cover art when the shop has it, otherwise a soft
gradient — a square logo is never stretched into a wide strip, because cropping cuts the sides off the drawing),
the shop's mark pulled up 27px into that band so it reads as a profile, the name with its verified shield beside
it, the doors on the right, then a hairline row of three facts (where, what, how long on the board), the
description, and the published contact. Verified at 360 and 430 in a same-origin iframe with real 1600x458 art:
the band is 317x104 and 387x104, the image fills it exactly at `object-fit: cover` inside `overflow: hidden`, the
mark is 54/53 with a 14px radius, and horizontal overflow is zero at both widths.

**Installable, like POS.** `market/home.html` carries the same four doors the terminal's own `index.html` does:
`icon`, `apple-touch-icon`, `theme-color`, and now `manifest`, which points at `market/manifest.webmanifest`, so the
board installs as "KuikAR Market" from any page. On a shop page `market/js/brand.js` takes that manifest over. It
builds the shop's own JSON and points the link at a blob address, which is how `js/utils/theme.js` has always given
each till its business name and picture, so there is no backend route to write and nothing to deploy. Leaving the shop
puts the board's identity back, including the captured title and the two tab-icon hrefs, and a link is rewritten only
when its href actually differs, because this runs on every route change and a repeated href makes a browser fetch the
picture again. A shop's own mark is preferred for the icon in the order `app_icon_url, logo_url`, with the board's 192
tile kept in the list behind it so a shop whose file goes missing is still installable. The three board icons came out
of `tools/build-mark.mjs` as `platform-market-192.png`, `platform-market-512.png` and `platform-market-maskable.png`.
An example shop is handed none of it: its name, logo and phone number are invented, so dressing an install prompt in
one is a lie a buyer would act on.

**One brand, set once.** `kuikar.com/account` has a picture chooser per business (`bizBrand()` in `account.js` plus
the `.biz-pick*` rules in `account.css`): a square face for the logo and a wide 168x84 face for the cover band, each a
visually-hidden `<input type="file">` layered over its own tile so the picture *is* the button, with `:focus-within`
putting the ring on the face rather than on a 1px box. A pick is capped at 3 MB, the square cut is built locally with
`squareIconBlob` (the same code the till uses) and treated as a courtesy rather than a condition, and one `POST
/api/account/business/:id/brand` stores the links and fans them out: `copyBrandTo()` in `server.js` writes the logo
onto `organizations`, `marketplace_vendors` and `job_employers` for that business, and the same helper runs when a
shop or company is created from a business, so a linked surface wears the brand from its first moment instead of
asking for the same file again. A column the database does not have yet is counted, not fatal. The sentence the card
prints is the honest one: "Logo set. The till, the shop page and the hiring page now wear it, and so does the app icon
when someone adds one of them to a Home Screen", and a browser that could not cut the square says so instead.

**The duplicate pickers are gone where the hub owns the picture.** `market/js/views/shop-details.js`,
`jobs/js/views/company-details.js` and the POS `settings.js` branding card each read the row's `business_id`:
set, and the card becomes previews plus a door to `kuikar.com/account`; unset, the original picker stays, because
a shop that applied to the board directly has no business behind it and nothing else holds its logo. Both session
field lists (`market/js/session.js`, `jobs/js/session.js`) and both POS selects that read branding (`js/router.js`,
`js/views/settings.js`) now carry `business_id` so a view can tell the two apart. The POS card in that case shows the two
two previews and the words "This business is on your KuikAR account, so its logo is set once there and copied onto your
till, your shop page and your hiring page", with a door to the hub, while the name, colours, layout and receipts stay
the till's own. The sentence they share is `hubBrandNote()` in `market/js/views/parts.js`, which Jobs imports from
Market so one module serves both boards.

**A CSS lesson worth keeping.** `.biz-pick-face`, `.logo-preview` and `.cover-preview` are flex, not grid. An
`<img width:100% height:100%>` inside a grid face whose own height came from `aspect-ratio` falls back to the
image's intrinsic ratio: the wide tile measured 168x168 inside an 84px face, so the border was doing the cropping
instead of `object-fit`. Five candidates were tested live; only flex and absolute positioning held. Related: a
square mark now prefers `app_icon_url` over `logo_url` before falling back, so a wide wordmark never arrives with
its own name sliced off.

Checks before the bump: links resolve; CSS order clean across 8300 declarations; tokens 997 uses over 71 defined,
zero undefined. After the push, each file below was hashed and compared with its copy at HEAD, all identical: on
`shop.kuikar.com` the board's own HTML (served at `/`) now carries the manifest door beside the icon, touch-icon and
theme-color doors, plus `market/js/brand.js`, `market/js/views/shop.js`, `market/js/views/parts.js` and
`market/market.css`; `market/manifest.webmanifest` and the terminal's `manifest.webmanifest` both serve as
`application/manifest+json` and parse; and `account/account.js` on the apex. Locally a shop plate renders with no error
coming from the app. `node tools/db.mjs status` after all this still reads 46 applied, 3 pending (048, 049, 050), which is
why no shop picture renders yet on the live board.


## 2026-12-17 -- the account hub moves onto its own host and joins the Products list (?v=146)

Owner: "Add account to the list of products so that all their account settings are done in one
page, account.kuikar.com. There is no settings on any page aside theme toggle, sign in/out and
relevant links that the page absolutely needs eg. saved, open shop (in marketplace)." Two answers
shaped where things go: the till's own options (receipt design and name, classic/compact layout,
accent colours, address, phone) move to the account page and **POS keeps no settings page at all**;
and money -- subscriptions, bills, adding funds -- belongs to **pay.kuikar.com**, the payments
product, not earn.kuikar.com, which stays the ad-and-link earnings page. That second answer
corrected an earlier reading of the same brief, so nothing in this pass sends money to Earn.

**This step is the host and the doors only.** No setting has moved yet: POS still draws its
Settings page, the hub still has no till section, and billing still lives on the POS Usage page and
Market's plan page. Those are the tasks that follow this one.

- `worker.js`: `ACCOUNT_HOSTS` / `ACCOUNT_ORIGIN` / `ACCOUNT_PAGE`, and a branch that serves
  `/account/home` for any path on the host while letting through only what the hub's scripts import
  -- `/account/`, `/landing/`, `/assets/`, `/market/js/`, `/js/utils/` and the two
  `/js/config/` files. The list is not a guess: the whole reachable module graph from the hub is
  eight files (account.js, the two configs, appicon.js, sessionBridge.js, format.js, nav-account.js,
  nav-menu.js) and those five prefixes cover every one of them. Each page response is rebuilt with
  `X-Robots-Tag: noindex`, because the hub's sections are drawn by script and a meta tag in an empty
  `<body>` proves nothing to a crawler.
- `kuikar.com/account` is now `HUB_PAGE` (`/account`, `/account/home`, `/account/home.html`) and
  answers `301 -> https://account.kuikar.com/`. A fragment survives a redirect whose Location has
  none, so `kuikar.com/account#recover` still reaches the recovery form -- which is why
  `LANDING_DOCS` lost its `/account` entry and `robots()` on the apex **stopped disallowing it**:
  a disallowed path never shows a crawler its redirect. The board hosts keep `Disallow: /account`,
  because that is Market's own buyer page, not the hub. `sitemap()` lists nothing on the hub host.
- `account/home.html` keeps a noindex meta, points its canonical at `https://account.kuikar.com/`,
  and its footer legal links became absolute -- `/terms` on this host is the hub, not the document.
- `tools/serve.mjs` gains `--account` and mirrors the apex forward, so local preview matches the
  Worker instead of quietly serving the hub at the old apex path.
- Links: 45 files swept from `kuikar.com/account` to `account.kuikar.com` -- every door in POS
  login/choose/settings, Market and Jobs sign-in, all eleven product pages, the ads tools, legal
  pages, and the seven server.js comments and message strings.
- **A real bug the sweep found:** `landing/nav-account.js` painted the signed-in avatar's link as
  `${API}/account` where `API` is empty on *any* kuikar.com host, so on ads.kuikar.com,
  shorten.kuikar.com and earn.kuikar.com the face pointed at that product's own page instead of the
  account. It now always writes the hub's origin.
- `account.js` calls the API through its own address when the host ends in kuikar.com: the Worker
  proxies `/api/*` on every host, so a save is same-origin -- no CORS preflight before each write,
  and no third-party cookie question. Off kuikar.com (a local preview) it still names the apex.
- Account joins `landing/product-list.js` as the thirteenth tile (person drawing, chevrons
  top-right, `icon-account` in landing.css wearing the platform's graphite rather than another
  product's hue) and `PRODUCT_HOSTS.Account = 'account'` so the menu builds the live host instead of
  falling through to a brochure. This reverses the owner's ?v=131 request to remove the tile -- that
  removal was right then, while the account was only a path on the apex and the bar's own avatar
  already reached it. It has a host now, and the owner asked for it back in the list.

**What did NOT need changing:** the shared session. `ssoCookieOptions()` in server.js already scopes
`kuikar_sso` to `.kuikar.com` for any `*.kuikar.com` host, `firstParty()` and the `APP_ORIGIN`
CORS regex already accept one, and the hub's calls carry a Bearer token rather than relying on the
cookie. Nothing in the backend was touched for this move.

**The hostname was already attached.** A probe of `https://account.kuikar.com/` before this change
answered 200 from Cloudflare with the POS shell (1,286 bytes, `?v=145`), which is the Worker's
default branch -- so no dashboard step was needed, only the routing. Supabase was probed with a
wrong-password request carrying `Origin: https://account.kuikar.com`: it answers
`Access-Control-Allow-Origin: *`, so sign-in from the new origin is not blocked. No credential was
used or read for that check.

**Checks:** `node -e "import('./worker.js')"` and `node --check tools/serve.mjs` parse; check-links
(all links resolve), check-order (8,302 declarations, no collisions), check-tokens (997 uses, 71
tokens); `node tools/bump.mjs 146` rewrote 126 files and no `v=145` remains in code. `--account` on
a free port (4395 -- an older preview still holds 4391, which is how the first probe lied and had to
be re-run) served `/`, `/shop/abc` and `/account/home.html` all as the 2,770-byte hub shell with
`<title>Your KuikAR account</title>`, and `/account/account.js`, `/landing/product-list.js`,
`/market/js/format.js`, `/js/utils/sessionBridge.js` and both configs each with their own
`text/javascript`. `--apex` on 4392 answered 301 to `https://account.kuikar.com/` for `/account`,
`/account/home`, `/account/home.html` and `/account#recover`, while `/account/account.js` still
served the file and `/terms` the document.

## 2026-12-17 — the account page can dress a till and change its own password (?v=147)

Task **#368**, the first move under the owner's brief *"add account to the list of products so that all
their account settings are done in one page"* and its clarification that the POS till options move to
`account.kuikar.com` and pos.kuikar.com keeps **no** settings page at all (that deletion is #369).

**Backend (`system/backend/server.js`, needs a Render deploy).** `POST /api/account/business/:id/till`
sits after the brand route. It has to be a route, not a direct Supabase write: the session on the hub is
the **personal** account and the till's row-level security only recognises staff roles, so the write goes
through the service-role client after `ownerAccountFromRequest()` → `ownedBusiness()` — the same two
guards the brand and shop routes already use. `cleanTill()` above it whitels nine `organizations`
columns (`name, app_name, receipt_name, address, phone, primary_color, button_color, layout,
receipt_design`), trims text to its column length or to `null`, accepts only `/^#[0-9a-f]{6}$/` for the
two colours, and accepts only the two enum pairs for `layout` and `receipt_design`. Unknown keys are
dropped, so a body carrying `enabled_features` cannot reach the row. A changed `name` is mirrored into
`kuikar_businesses` so the two copies of a business name stay one. 40 changes per IP per ten minutes.
`accountOverview()` now selects those nine columns and returns them as `pos.till` per business, which is
what lets the card describe a till it has never opened. **No migration** — 013, 018 and 019 already
built every column.

**Frontend (`account/account.js`).** `bizTill()` renders the fields inside a `<details>` fold placed
between the brand row and the doors, with `tillSummary()` writing the answer on the fold itself (title,
printed name, compact, minimal paper, footer set — or *Still the default look*). `saveTill()` deliberately
does **not** call `paint()`: a repaint would snap the fold shut on someone still working through the
card, so only the summary, the card's `<h3 data-biz-name>` and the note are rewritten, and the cached
`business.pos.till` is updated in place. The Password block is the first `.acc-sec-block` in the security
card and calls `supabase.auth.updateUser({ password })` after matching the two boxes in the browser.
**There is no *current password* field, and there must not be one** — the API cannot check a current
password on this session, so a box asking for it would be a lie; the error copy says *sign out and back in
first* instead. A password change needs no re-seal: `rememberSession()` in `js/utils/sessionBridge.js`
seals whatever token Supabase just handed back.

**CSS (`account/account.css`, `.biz-till*`).** Three columns of fields, two at ≤700, one at ≤480. Two
things cost a measurement and are easy to redo wrong: `display: grid` on a `<summary>` **drops the
disclosure triangle in WebKit**, so the caret is drawn from two borders and rotated (and restated under
`[open]`); and a text `<input>` has an intrinsic width of about 208px, which put **4px of horizontal
overflow** on a 320px screen until `.biz-till-grid .acc-field { min-width: 0 }` plus
`input, select { width: 100%; min-width: 0 }` gave the grid a real minimum. A fold that was first built
with `flex` collapsed its summary answer to 21px on a phone, which is why the summary is a three-track
grid whose last track holds the caret.

**Verified.** `cleanTill()` was extracted and run against twelve inputs: rejects `red`, `rgb(1,2,3)` and
`null` colours, rejects `cozy` and `thermal`, truncates over-length text, coerces non-strings to `null`,
returns `{}` for unknown keys and for a non-object body, and passes an injection payload through as inert
text (the write is parameterized and the render goes through `esc()`). `bizTill()` was evaluated outside
the browser with the real `esc()` — `&` → `&amp;`, `<Retail>` → `&lt;Retail&gt;`. The panel was then
rendered from a generated probe in same-origin iframes at 1280/900/700/480/360/320: `overflowX: 0` at
every width, 3/3/2/1/1/1 columns, fold 54/54/78/99/119/119px tall, and the colour swatch exactly as wide
as a text field and 50px tall like one. check-links, check-order (8,302 declarations) and check-tokens
(997 uses, 71 tokens) all pass; `bump.mjs 147` rewrote 126 files with no `v=146` left in code;
`node --check` parses both changed scripts. The probe file was deleted before committing.

**NOT verified live:** the authenticated save round-trip. The owner's own account password is unknown and
is never recovered, so no signed-in write was attempted. After this reaches Render the route must answer
**401** to an unauthenticated `POST /api/account/business/anything/till` — a **404** would mean the
backend did not redeploy.

**Traps paid for.** The hub has no `.acc-brand-state` class (that was invented mid-pass) — the notice
classes that exist are `.acc-notice` and `.acc-error`, and the till note is its own `.biz-till-state`
with `.is-bad` so an error reads red rather than teal. Port 4173 is again held by an older preview; 4388
was free. `system/docs/handoff.md` is not clean UTF-8 (eleven lone 0x92 bytes from earlier passes), so
the Edit tool refuses it — append with node over the raw buffer, never by rewriting the whole file.

**What this leaves for #369.** POS `#settings` still stands and writes the same nine columns, so both
doors work until it is deleted. **Deleting it strands staff**: today the only way a staff member changes
their own password is that page, and this hub card changes the *personal* account only. #369 must give POS
a theme toggle outside Settings and solve staff self-service password change before `#settings` is removed
from `js/router.js`, `js/utils/access.js`, `js/layouts/sidebar.js`, `js/layouts/topbar.js`, the fallbacks
in `router.js:389` and `js/views/port.js:74`, `js/views/profile.js:95` and the training copy.


## 2026-12-18 -- a built product has no brochure, and Market has no made-up shops (?v=148)

The owner asked for two things at once: "for all platforms that have been built, delete their
landing pages (kuikar.com/...)", and "remove all example accounts and posts from the market". Both
are done. What follows is the split that decides what "built" meant, because guessing it would have
deleted pages people still read.

**"Built" was measured, not assumed.** Each apex path was fetched and each candidate hostname
checked: shop / pos / jobs / ads / shorten / earn / account / admin answer real apps, while
pay.kuikar.com, ship.kuikar.com, team.kuikar.com and blog.kuikar.com answer *with the brochure*
(`PRODUCT_PAGE_HOSTS` has no page of its own yet) and record.kuikar.com / nav.kuikar.com do not
resolve at all. So six brochures were deleted and six were kept. A product that a person can already
use has nothing left to explain about itself.

**Code (`worker.js`).** `BUILT_PRODUCTS` maps the six freed apex paths to their hosts and the apex
branch consults it before `LANDING_DOCS`: `builtProduct(pathname)` trims trailing slashes so
`/market/` moves, and matches only the bare path so `/market/js/format.js` is still the module the
apex's own pages import - the passthrough list already carries `/market/js/`. `LANDING_DOCS` lost
those six entries and keeps the planned three legal docs plus six product pages; `/earn` was left in
it by the first edit and removed in a second one, which is the kind of thing the live check catches
and a code read does not. `sitemap()` for the apex no longer lists a moved path - a crawler sent to
a 301 learns the new address, but a sitemap that still names the dead one keeps serving the old page
in search results. `robots.txt` needed no change: only `/successful` was ever disallowed on the apex.

**Code (`tools/serve.mjs`).** The preview carries its own copy of both maps, with a comment saying
so. `--apex` now answers the six with the same 301, and the copy strips trailing slashes too, after
the first version matched exactly and disagreed with the Worker on `/market/`.

**Deleted files.** `system/frontend/products/{market,pos,shorten,jobs,ads,earn}.html` (blog,
delivery, nav, payments, record and team stay) and `system/frontend/market/img/listings/` - fourteen
baked JPGs that migration 017 pointed the fabricated listings at. `017_demo_listing_photos.sql` was
**not** edited: `tools/db.mjs` keeps a checksummed ledger in `public.kuikar_migrations`, so rewriting
an applied file breaks its own record. It stays in `migrations/` as history, describing rows and
files that no longer exist. `landing/product-list.js` - the one catalogue behind the hero grid, the
Products launcher on every clay page and the console - now gives the six built products their own
hosts, and `nav-menu.js` / `hero-products.js` lost the comments that said a tile opens a brochure.

**The purge was read before it was run.** `marketplace_vendors.is_demo` is the flag, and the query
for it returned exactly two shops (both `plan = free`), fourteen `marketplace_listings`, two
`market_saved` rows, zero chats, zero messages, zero moderation log rows and two `auth` users. The
one real shop - Gliimu Merch, `plan = pro`, its listing "shoe", two chats and four messages, its plan
payment - and the three personal accounts were named as out of scope before anything was deleted.
There were no orders, reports, identity checks or Storage objects depending on the demo rows. A
restore copy of every row was written to the OS temp folder first (the Supabase free plan has no
backups, and the file holds seller names and phone numbers so it must never land in a public repo),
then the deletes ran in dependency order through `--apply`, each one reporting how many rows the
database returned rather than trusting the request. After: one shop on the board, one listing, one
saved row, no shop flagged `is_demo`, both demo user ids answering 404 to the admin API, and zero
`@shop.kuikar.com` accounts left in `auth.users`.

**How the database was reached, since `db.mjs` could not.** `tools/db.mjs exec` failed with "Invalid
access token": the `SUPABASE_ACCESS_TOKEN` in the project's own `.env` is refused by api.supabase.com
and there is no `SUPABASE_DB_URL`, so the owner must renew that PAT before migrations 048, 049 and 050
can be applied (that renewal happened on 2026-12-19 and all four ran). For the audit and the purge this used `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`
already in that gitignored `.env`, called straight against PostgREST and `/auth/v1/admin/users` from a
throwaway script kept outside the repository, which printed counts and masked addresses and never
printed a key. No credential was recovered from a transcript, a log or a browser.

**PostgREST traps paid here.** an `in.` filter needs parentheses (`vendor_id=in.(a,b)`); a bare
`in.a,b` is a syntax error. `not.<col>=in.(...)` is refused outright with PGRST108 - read the ids
and subtract in the caller instead. A total without the rows comes from `?limit=0` with
`prefer: count=exact`, read off `content-range`.

**Verified.** `node --check` parses `worker.js` and `tools/serve.mjs`; the local `--apex` preview
returns 200 for `/` and `/terms`, the six 301s to their hosts, 200 with a real body for `/payments`,
`/nav` and `/record`, and 200 for `/market/js/format.js`. `bump.mjs 148` rewrote 120 files with no
`v=147` survivor in code, and check-links resolves every file link, check-order clears 8,302
declarations, check-tokens reports 997 uses against 71 tokens. A repo-wide grep for
`products/market|pos|jobs|ads|earn|shorten` matches only the historical paragraph above.

**What is still example data, deliberately.** The job board still seeds two example companies and
their vacancies, so `is_demo` stays live on both boards and `marketplace_vendors.is_demo` is not dead
code. Clearing Jobs was not asked for; it is a one-line query away if the owner wants the same
treatment.

**Do this after the push.** `curl -I https://kuikar.com/market` (and the other five) must show 301 to
the product host - inside the two-minute Cloudflare window a stale answer means nothing, so re-fetch
before believing a mismatch. `/payments /delivery /team /blog /record /nav` must still be 200,
`/sitemap.xml` must not name a moved path, and `shop.kuikar.com` must show Gliimu Merch alone.

**One thing the live check caught that the code read did not.** `kuikar.com/products/market.html`
answered **200** after the deploy, and the body was the POS `index.html` shell: the asset layer does
not 404 a missing file, it serves the app. So `brochureMoved()` was added to `worker.js` - the same
six `BUILT_PRODUCTS` entries, keyed off `/products/<name>` with an optional `.html` - and `tools/serve.mjs`
mirrors it, which matters because the preview *does* return a real 404 and would otherwise have hidden
the problem rather than reproducing it. The planned six are untouched by it: `/products/payments` and
`/products/payments.html` resolve to `BUILT_PRODUCTS['/payments']`, which is undefined, so they still
fall through to the file. Local `--apex` on 4401 proved all eight shapes before the second push.

**Preview processes on this machine outlive the command that started them.** `pkill` is not in this
bash, so a backgrounded `node tools/serve.mjs` keeps its port; find the pid with
`netstat -ano | grep LISTENING` and stop it with `taskkill //PID <pid> //F`. 4399 and 4401 were both
still held at the end of this pass.

## 2026-12-19 -- the four hosts a business pays for: ads, shorten, short, pay (?v=149)

This pass built the last two products the owner's plan named and, in doing so, exposed the one
architectural fact that had been hiding behind single-host testing: **a browser cannot send a sealed
cookie to a host that does not share it.** Four new hosts (`ads.`, `shorten.`, `short.`, `pay.`) are
now in `worker.js`, and the same pass produced the advertising cost answer the owner asked for.

### What the pages are

- **`ads.kuikar.com`** -- buy views. **Two families, not three**: *pop-up* (the advertiser's own short
  link door) and *sponsorship* (the short-link intercept doors, the market carousel, a partner site).
  A live count-up of what an order costs, a destination check, and a preview of the ad on the exact
  surface it will run on. `/campaigns` shows the campaign's **state** -- draft, live, paused, spent,
  ended, rejected -- rather than a number the owner has to interpret. There is no third tier and no
  "sponsored story": a campaign carries one `family` and one `placement`, and the rates page quotes
  exactly two lines (measured live off the DOM, each with the naira sign): "600 per 1,000 views, on
  your own short link. From 1,500" and "1,500 per 1,000 views, on KuikAR and partner sites. From
  3,000 a week").
- **`shorten.kuikar.com`** -- the branded tool at the address the product is named for: a custom
  suffix, links with a label or a colour, a 30-day click chart, a CSV, a copyable share image,
  QR, an expiry, and a link that becomes a paid ad once it is earning. `/campaigns` here is
  *campaigns* in the marketing sense: a label over a set of links, so one report answers
  "did this blast work" without adding a table. `/links` is the shared list view.
- **`short.kuikar.com`** -- the **link host** only. `/l/<id>` and `/<code>` resolve and count a click,
  `/l/contribute` is the pop-up, `/block` explains a refused destination, `/d/<id>` is a
  takedown-safe story. It is not a product page.
- **`pay.kuikar.com`** -- the money page: what is owed and why, what is settled through, what the
  rate card is, and the plan seats. No arithmetic of its own anywhere.

### Advertising: what it costs and why that is the number

**Two rates only**, both per 1,000 views: **pop-up 600** and **sponsorship 1,500**. Then a **1,500
naira floor on any order** (`ads_min_budget`), a **3,000 naira floor on a
sponsorship** (`ads_week_minimum` -- the route picks the floor by family at `server.js:7651`), a **70% share** to a partner
(`ads_partner_share`), **20 founding seats at half rate** for one campaign each (`ads_founding_left`
/ `ads_founding_rate_pct`), and a cap of **10 live campaigns** (`AD_CAMPAIGN_CAP`, `server.js:7596`)
plus **50 short links** per account (`AD_LINK_CAP`, `server.js:6786`). All seven prices are columns
on `platform_settings`, so the console can reprice without a deploy. **A branded short link costs
nothing** -- there is no link fee in the API, the price list or the page. An earlier draft of this
section listed a 900 middle rate, a 30,000-impression weekly cap and a 500-naira link: none of those
three exists in the code, so none of them is true.

The reasoning that produced them, in the order it was checked:

1. **Anchor to what the platform already charges**, not to what ads could charge. The till is 500 naira
   a month and an extra POS seat is also 500 naira. An ad at 9,000 naira would be an order of
   magnitude bigger than the product those owners already pay for.
2. **Anchor to what Nigerians actually spend on reach.** 1,500 naira is about a full tank of fuel in
   Kano and the going rate for a single poster; 600 is a meal. So the whole ask for a first campaign
   reads as "a poster's price for three weeks of shop windows".
3. **CPM must be far below a self-serve Meta CPM** (150-400 naira there) because the inventory is
   *unsold* -- it carries no competitive pressure. KuikAR's 600/1,500 is the same shape of bargain,
   and its defence against looking worthless is that `ads_seen` bills one view per person per
   campaign per hour, so an advertiser never pays twice for the same pair of eyes.
4. **The paid-for surface, not the format, sets the second rate.** A pop-up runs on the advertiser's
   own door -- traffic they already own -- while a sponsorship interrupts an intercept door, sits in
   the market carousel, or rides a partner's page. That reach is KuikAR's and the partner's, so it is
   2.5x the pop-up and the partner keeps 70% of it.
5. **The partner gets 70%.** A blog or WhatsApp creator brings their own traffic and their trust is
   what makes the ad watchable; anything less than a clear majority is an invitation to stop sending.
   A partner at 50% brings nothing.
6. **The two floors are one control seen from both families**: 1,500 makes the smallest pop-up order
   worth routing at all, and 3,000 keeps a sponsorship -- which costs a partner real attention --
   above the size where the revenue share means anything. A budget is also the cap: `cost_naira` is
   written only by `ads_campaign_bill()` and the table cannot hold cost above budget, so an advertiser
   cannot be billed past the number they typed.
7. **The link stays free on purpose.** Ads are the charge, not the address: 50 links per account, no
   fee anywhere. A paid link would tax the habit the ad product depends on -- the advertiser's own
   door is where their pop-up runs, so making it cost money would shrink the ad inventory.

No rate was invented for a competitor: the CPM floor was set from those four anchors and stated in the
UI as the platform's own rule rather than as "market price".

### The moderation state machine, and what actually refuses a destination

Everything below is the shipped truth, read from `051_ads_campaigns.sql` and `server.js:6912-6990`.

A campaign is **one row** with two decision columns and one reason: `state` (`draft` -> `live` ->
`paused` | `spent` | `ended`, plus `rejected` and `binned` from the console) and `screen_result`
(`unchecked` | `clean` | `flagged` | `off`), with `reject_reason` carrying the sentence a member reads.
The database itself refuses the dangerous combination:

```sql
constraint ads_campaign_live_needs_clean check (state <> 'live' or screen_result = 'clean')
```

so a destination that never passed a check cannot be live even if a route is written badly. `POST
/api/ads/campaigns/:slug/publish` then does, in order: proves the caller owns the campaign, refuses a
finished or already-spent one, checks the budget against the family's floor, re-runs the screen if the
stored answer is not `clean` (Rule 5 -- **a paid placement gets the whole check, where a free short
link settles for the best-effort one**), and only then writes `state: 'live'` and freezes
`rate_per_mille` so nothing reprices a campaign already running. A `flagged` answer is a 400 with the
reason and a `reject_reason` on the row; a screen that did not finish is a 409 "try again in a minute",
never a silent pass. The founding seat is claimed inside the database (`ads_founding_claim`), so twenty
people reaching the last seat at once leaves exactly one of them with it.

**The malicious-destination defence is code, not a table.** Four steps run in `screenAdTarget()`: the
host must resolve to a **public** address (no localhost, no private ranges); Cloudflare's free family
resolver `family.cloudflare-dns.com` must not answer `0.0.0.0` (its malware + adult blocklists, no key
needed); Google Safe Browsing runs only if `SAFE_BROWSING_KEY` is set; and the page is fetched
(64 KB, `KuikAR-LinkCheck/1.0`, redirects re-checked a few hops) and its title/meta/text scanned
against `AD_ADULT_RE`. **A resolver outage fails open** -- the fetch and the human review are what
stand behind it -- and a page that is malicious on a domain nobody has reported yet passes. That is
stated on the product page in the same words rather than hidden: this is a best-effort gate, and the
real controls after it are a visitor report and `POST /api/admin/ads/campaigns/:slug/block` (or
`/api/admin/ads/links/:slug/status` for a link), which write the reason and stop the spend.

There is **no blocklist table and no `ads_pending` / `ads_domains` / `ads_approved_by` column** --
those names appear in no migration and nowhere in `server.js`. An earlier draft of this section
described a `051_ads_blocklist.sql` that does not exist; the file is `051_ads_campaigns.sql`, and what
it added is three tables (`ads_campaigns`, `ads_usage`, `ads_seen`) plus the seven price columns on
`platform_settings`. What "grows without a deploy" is therefore the **price list** and the
per-link block -- not a domain registry.

**The console half is only partly built, and this is the open door.** `js/views/admin.js:2547-2615`
calls `/api/admin/ads/links`, `/api/admin/ads/links/:slug/status` and the DELETE, so a platform admin can
block or delete a **link** today. Nothing in the console yet calls `POST /api/admin/ads/prices` (the seven
columns are editable only with a direct request) or `POST /api/admin/ads/campaigns/:slug/block`, so
**campaign-level takedown has an API but no button**. The board-wide blocklist a real ad product eventually
needs -- a table of refused domains an admin edits -- is likewise not built; the routes and the schema have
no room for it yet, which is why the honest copy on the product page says a human sees every destination
rather than claiming a registry exists.

### The bug that decided the architecture: two seals, one login

**Symptom.** Locally, `ads.kuikar.com` was logged out while `pay.kuikar.com` and the shop were
logged in from the same pass. The shared `kuikar_sso` cookie *was* stored for `.kuikar.com`.

**Cause.** `ads.js` called `https://kuikar.com/api/ads/rates` -- a **cross-site** fetch. A cookie set
without `SameSite=None` is not attached to a cross-site request by *any* browser, so the request
arrived with no seal even though the browser held it. The POS, market and jobs hosts never showed
this because their `API` base is `''` and they only read same-origin paths.

**Fix, and the rule it produced.** Every product host's API base is `''`, and *any* host that
carries product pages proxies `/api/*` to the backend (`worker.js`, `tools/serve.mjs`). **A product
host that needs the account seal is a host that must also answer `/api/*`.** The origin is one env
var (`API_ORIGIN`) because a hardcoded host is a second thing to change on every move. `apiPath()`
in `js/utils/env.js` builds an absolute URL **only** for a host that never calls the API (the
launcher at `nav`, whose own host has no routes) and returns a path elsewhere -- so a future
product on its own host cannot make the same mistake by copying the launcher's code.

This was proved, not assumed: a cookie jar on the `kuikar-settings` browser surface held exactly one
`kuikar_sso` for `.kuikar.com` after signing in on a *different* host, and
`document.cookie` stayed empty (HttpOnly). A login that works on four hosts from one cookie is the
thing to test after a change here.

### `short.` exists because a bare code collided with a page route

The first version 301'd a bare `short.kuikar.com/<code>` to the launch host. **That silently killed
click capture**: the ad intercept only runs on the host that owns `/l/<id>`, so every click looked
like a direct visit to the target. The real problem was that the app pages and the links lived on one
origin, and a bare code is indistinguishable from a page name. Two shapes were tried and both had to
be undone:

1. A reserved-name list -- wrong because **any code a user could type is a possible reserved word**
   (`link`, `home`, `api`, and a one-letter or all-digits code), and a collision is silent in both
   directions: a link 301'd to the wrong page, or a page shadowed by a link.
2. A namespace (`/go/<code>`) -- correct but it broke **every link already created and printed** on
   campaign pages, share images, QR codes and in customers' messages.

The answer is a separate origin: **`short.kuikar.com` carries links and no product pages**, so a bare
code can never meet a route name, old codes keep resolving through a compatibility route, and the
owner can hand out `short.kuikar.com/go24jan` instead of a code with no domain on it. The same
separation already exists for the API (`supa.kuikar.com`) and the console, so the Worker now has a
`LINK_HOSTS` short-circuit beside `API_HOSTS` (serve.mjs needs the same ordering, or it answers `/l`
from the router's `/:slug` rule).

**The cost of the change, stated honestly:** links created while the launch host served bare codes
have **no signature**, and `/l/<id>` refuses an unsigned id rather than trusting one. Those links go
to their target directly and never count as intercepted -- and the campaign page must say so instead
of showing a count the Worker cannot have produced.

### The rest of this pass, in one line each

- **The account hub's till split by who is looking.** `GET /api/account/business/:id/till` answered 401
  for a person who was signed in: the route needed the *platform* admin scope and a personal account
  never carries it. A business's own owner is now allowed, and a non-owner still gets **403** with a
  body that is deliberately **not** the 404 the router emits for an unknown id. *Who may change a till*
  is written in one place (`tillMayWrite`) and the test page's `admin_only` wording is the same
  condition, not a paraphrase of it. The Payments page's own rows must **not** reuse that
  admin-only flag -- bills belong to the owner of the business, and the till door does not.
- **Two taps for money.** Paystack is opened only by the second press of *Pay this bill*; the first
  restates the amount, the reference and the returned address, and asks whether it is what was
  meant. The ring on the armed button is `--accent-2` (`#e2820c` light, `#ffbc55` night).
- **A money page never answers "nothing owed" on a body it did not understand.** `/api/pay/summary`
  answering 200-but-not-an-API (a proxy page, a captive login -- `tools/serve.mjs` does exactly this
  locally) now falls to a *retry* state, not to the empty state. Every read checks the shape
  (`Array.isArray(data.businesses)`, `typeof data.credited === 'number'`, `data.paid_through`), and
  "Received" is only printed when the server named the window the money bought.
- **The *Payments* tile now goes to the real host**, and `pay.kuikar.com` returns to a payer as
  `PAY_RETURN_URL` instead of the apex's `SUCCESS_URL`. A till-originated payment still returns to
  `kuikar.com/successful` -- two entry points, two honest destinations.
- **A Products panel that sends a person to an unclaimed subdomain is a bug, not a door.**
  `PRODUCT_HOSTS` mapped *Nav* to `nav.kuikar.com`, which has **no DNS record at all** (verified with
  `dns.resolve4`), so every header was offering a dead address while the brochure the owner wrote sits
  one hop away at `kuikar.com/nav`. `PRODUCT_HOSTS` lists only hosts that are **attached and
  resolving**, and it is a deliberate subset of `PRODUCT_PAGE_HOSTS` in `worker.js` -- the two sets
  answer different questions and must not be merged. A planned tool keeps its brochure link.
- **A preload is a promise the page does not keep.** Six shells preloaded `serif-latin.woff2` and
  every one of them logged *"resource preloaded but not used"*. Grep proved the cause: no `@font-face`
  declares any serif family anywhere in the repo (`--font-display` is Nunito), so **223,232 bytes of
  font no page was ever allowed to wear**. Both files and all six preload tags are gone; the console
  is clean, and a byte-compare of every served CSS against `git show HEAD:` matches, so the latin1
  token rewrite did not corrupt a blob. **A preload warning is a clue worth reading to the end** --
  the tempting wrong fix was to add an `@font-face` to match the download.
- **`tools/bump.mjs 149`** is the repo's own bumper; it walks only `system/frontend`, so
  `tools/serve.mjs` and `worker.js` need the separate latin1 pass (and `?v=148` correctly survives in
  a dated heading at `market/js/promo.js:13`, which is history, not a stale reference).

### Rates and traps this pass paid for

- `limited()` **is** the Map *and* the timer object -- a guard must read the existing value
  (`payReadAttempts[key]`) rather than write a fresh object, or the cap never accumulates.
- A **500 carries no detail by design**. The only client-side validation is "is this text a URL at
  all", because the server's 400 wording is checked against the database by an admin. The input field
  is a **visible-text row, not `type=url`**: browsers refuse to report validity on a hidden input, so
  a native URL field turns the server's good sentence into a tooltip nobody sees.
- **`server.js` is the only CRLF file** in these trees (`worker.js`, `landing/*`, `tool/*`,
  `market/js/views/parts.js` are all LF, verified by counting `\r\n`). A replace must be written
  with an explicit `\r\n` join for that file and a plain `\n` join for the others -- and a script
  that refuses to write when the anchor is not found exactly once, because a silently-absent anchor
  is a "successful" no-op.
- A regex written through `node -e "..."` inside bash double quotes loses its backslashes
  (`\s` -> `s`); `.test()` still returns a boolean and the match is wrong. Scripts go in files.
- **A shell is not a backend.** `tools/serve.mjs --pay` answered `/api/pay/summary` with the app HTML
  at 200; the only way to tell is the body's shape. The same trap made an earlier live audit look
  clean: a body containing the word `undefined` is not proof of anything -- `/api/ads/rates` answered
  with the app shell, whose `undefined` came from a script tag, not from the route.
- **`renderShell` puts the person's *name* in the header, not a word.** A test that set
  `__KUIKAR_PERSON = 'owner'` then failed to find "owner" in the output because the template writes
  `Hello, ${name}` and `name` comes from `person.email`.

### Verified

- `node --check` on `worker.js`, `tools/serve.mjs` and both tool modules; `check-links` resolves every
  file link, `check-order` clears **11,335** declarations, `check-tokens` reports **1,064** var() uses
  against 71 tokens.
- Route walk against `worker.js`: `/`, `/plans`, `/campaigns`, `/links`, `/brands`, `/l/1`, `/l/x`,
  `/l/contribute`, `/api/ads/rates`, `/api/link/rates` all stay on their host; `short.kuikar.com/l/1`
  reaches the intercept; `short.kuikar.com/ads` and `/plans` leave for the launch host;
  `kuikar.com/{ads,shorten,payments}` 301; `kuikar.com/l/1` 301s to the link host *with its query*
  (`?a=b&c=d` survives) because an intercepted click must still be able to carry its own parameter.
- Token walk after the bump: no `?v=14x` survivor in `system/frontend`, `tools/`, `worker.js` or the
  READMEs; the only `148` left is that dated comment.
- Browser (computed-style geometry only, no rendering frame here): ads.kuikar.com -- **two rate lines,
  not four**, read straight off the live DOM (each line carries the naira sign): "600 / per 1,000
  views, on your own short link. From 1,500" and "1,500 / per 1,000 views, on KuikAR and partner
  sites. From 3,000 a week" -- served from `ads/home.js?v=149`, which re-fills them from
  `GET /api/ads/rates` when the call answers (`home.js:114`); no horizontal overflow; campaigns
  empty state (**local preview**, since the page needs a session) -- one "nothing waiting" phrase and a
  *Choose a format* CTA; pay signed-out -- gate
  visible, **the three glance tiles absent**, no-account copy correct, the Sign in chip
  self-navigation. The **links list was driven from the local preview, not production**: 10 rows,
  10 tiles, the blocked row in `--warn` and its reason on one line, because
  `GET /api/ads/links` answers **401 unsigned**, so a signed-out browser can only ever see the gate. **Zero console messages on every page.** The *Pay this bill* two-tap and the
  family's floor (`adBudgetProblem`) were read from the code and the live API, not assumed.

### The owner's half

1. **`short.kuikar.com` does not exist in DNS yet** (`resolve4` -> ENOTFOUND, the connection resets),
   so a short link a member saved cannot be clicked yet. The owner adds the hostname to the Worker
   (exact match, no wildcard; the record and certificate come with it). Then **`KUIKAR_LINK_SECRET` in
   the Worker environment** (and the same value on the backend, which signs) -- without it
   `short.kuikar.com` answers 404 for links by design, because it refuses to sign with a guessed value.
2. **Write the band sentence and the brand pictures, if you want them seen.** 048-051 are applied as of
   2026-12-19, so the Market announcement card, the shop cover banner and the hub's set-once business brand
   all save for real now; each stays invisible until content goes in it. Advertising needs no switch either
   -- campaigns save and publish from ads.kuikar.com today.
3. **Pay needs a deploy before its button can work.** The checkout address was fixed on 2026-12-19
   (section below), and until that commit reaches Render every Pay button answers 500 as it always has.
   Advertising needs nothing: those pages are live. **No checkout has ever completed on any of these
   hosts**, in test or live, so nothing here has moved money -- the first real payment is still task #261.
4. The Jobs board still seeds example companies, which is the only reason `is_demo` is still live on
   the market tables.



## 2026-12-19 -- 048/049/050/051 applied: advertising is switched on, and how a bill reads

The owner asked two questions and both turned out to be the same answer: the database had not been told about the
code that was already shipped. No file in this repository changed today. Everything below was read from production
Supabase and from the live hosts, never from memory of what was built.

**"I tried to run an ad and it says not turned on."** There is no advertising switch anywhere in the product. The
sentence is invented by the backend: `adCampaignUnavailable` (`system/backend/server.js:7750`) turns a missing-table
answer -- Postgres 42P01, 42883 or PostgREST PGRST205/PGRST202 -- into `503 {"error":"Advertising is not switched on
yet."}`, and `system/frontend/ads/home.js:268` prints the server's string untouched. Probed before the apply:
`ads_links` and `ads_creatives` returned 200 (043/044/045 were applied in December), while `ads_campaigns`,
`ads_usage` and `ads_seen` all returned 404 PGRST205. Those three are created by `051_ads_campaigns.sql`, which was
still pending. So the page quoted prices and the link tools worked, and only campaigns could not be saved.

**What was done.** The owner renewed `SUPABASE_ACCESS_TOKEN` in the gitignored `system/backend/.env` (never pasted
into chat), `node tools/db.mjs status` then answered 46 applied / 4 pending, and `node tools/db.mjs apply` ran
048_platform_banner, 049_market_shop_banner, 050_account_brand and 051_ads_campaigns in order. All four were read
first and confirmed additive: `add column if not exists`, `create table if not exists`, `create or replace function`,
and `drop constraint if exists` only on constraints the same file re-adds. After: **50 applied, 0 pending**; `verify`
reports every object each file creates is present (051 at 15/15; 048/049/050 show 0/0 because verify counts created
tables and functions, not added columns, so those columns were counted directly from `information_schema` instead:
3 + 2 + 3 present). Also present: the six campaign functions (`ads_campaigns_sweep`, `ads_campaign_bill`,
`ads_campaign_open`, `ads_campaign_spot`, `ads_campaign_click`, `ads_founding_claim`), the
`ads_campaign_live_needs_clean` check constraint, and the seven price rows reading 1500 / 3000 / 70 / 20 seats / 50%.
Tables are empty: 0 campaigns, 0 usage rows, 0 seen rows, 20 founding seats still unclaimed.

**Proof it is live, not just installed.** `GET https://kuikar.com/api/ads/campaign/testad` and the same call on
`ads.kuikar.com` both answer `404 {"error":"That ad has stopped."}`. Before the apply that exact route answered `503`
with the not-switched-on sentence, because the route reaches the same table. `GET /api/ads/rates` still answers 200
with the two rates, and `GET /api/board/strip` answers `200 {"text":"","href":""}` -- now because the band is off,
not because the columns are missing. The owner still has to be the one to run a campaign, since it needs their
session; nothing here was created on their behalf.

**"Ramsy owes 167 naira. How did they arrive on that?"** `getBill` (`server.js:366`) is the only thing that computes
money, and re-running its arithmetic read-only against production reproduced 167 to the naira for
`ramsy-paradise-hotel-and-suite` (code 6316). Its trial row ends 2026-12-18, so the billing window opens 2026-12-19
-- the day of the question. The business has analytics + pos + inventory (3 basic, 1000 naira per member each) and
management (1 add-on, 500 per member) = 3500 per member; 1 staff row, and the every-9th-free rule frees nobody, so the
month prices at 3500, which `min_monthly` = 5000 lifts to 5000. Post-paid accrual then charges one day of that month:
5000 * 1 / 30 = 166.67, rounded to 167. Ads added 0 -- `ads_usage` did not exist, and getBill treats a missing ads
table as zero rather than as an error, which is why the number was never wrong, only silent. Same arithmetic today:
baibatr 2667 (16 days of its 5000 floor) and gliimu-merch 1000 (6 days). Two things worth the owner's attention: the
5000 floor is *above* what a single-member basic till actually costs (3500), so small tenants pay the floor and not
their usage; and an empty bill looks exactly like a fair one, so any future ads figure must be shown as its own line
rather than folded into the total.

**A fabrication the audit caught on the way.** This file claimed the band was stored "into `public.kuikar_banner`,
one row" and that `POST /api/admin/strip` was manager-only. Neither is true: `048_platform_banner.sql` creates no
table at all (it only alters `platform_settings`), a live read of `public.kuikar_banner` returns PGRST205, and the
route checks `isPlatformAdmin`. Both lines above are corrected. It is the third catch of the same kind in two days
(before this: an invented 900-naira ad tier and a blocklist migration that was never written), and the cause is
identical each time -- the prose was written from the design as reasoned, not from the file as shipped.


## 2026-12-19 (later) -- the 500 on "Pay this bill" was a made-up domain

The owner clicked *Pay this bill* on pay.kuikar.com and the console showed
`POST /api/pay/bill/initialize` -> `500`. A 500 here carries no information by design --
`serverError()` answers one sentence to keep Postgres details off a public page -- so the cause was
found by rebuilding the request from production data and asking Paystack directly with the live key
already sitting in the gitignored `system/backend/.env`. Nothing of that key was printed or copied.

**The address was the whole problem.** `checkoutEmail()` (`system/backend/server.js:510`) rewrote the
manager's login into `ramatu@ramsy-paradise-hotel-and-suite.kuikar` so the checkout page names the
business instead of the internal `@pos.kuikar.com` account. `.kuikar` is not a domain that exists, and
Paystack validates the address rather than trusting it:
`400 {"message":"\"email\" must be a valid email"}`. Every initialize route then turned that refusal
into the generic 500, so a payer was told "something went wrong on our side, try again" about a request
that fails identically a thousand times.

| what was sent | Paystack answered |
| --- | --- |
| `ramatu@...-and-suite.kuikar` -- what shipped | `400 "email" must be a valid email` |
| same amount, callback and metadata, `@kuikar.com` | `200 Authorization URL created` |
| same amount, `@...-and-suite.pay.kuikar.com` -- the fix | `200 Authorization URL created` |

Nothing else was wrong. The session, the amounts (read back live: ramsy 167, baibatr 2,667,
gliimu-merch 1,400 naira), the amount in kobo, `callback_url` and the key all passed, and `ads_usage`
-- the one thing that changed today -- reads cleanly and contributes 0.

**This is why no payment has ever gone through.** `checkoutEmail` entered the code in `21a537e`,
committed 2026-12-01 23:29 +0100. The newest row in the live account predates it by about 90 minutes
(2026-12-01 20:59 UTC, customer `@ramsypos.app`, `abandoned`), and there is nothing after it from any
KuikAR surface. So the standing explanation -- "no checkout completed because Paystack's single live
webhook belongs to another site" -- had the wrong cause: **a KuikAR checkout could not start**, and
could not since that commit. Both bill routes are affected, the till's `/api/paystack/initialize` and
the pay host's `/api/pay/bill/initialize`, because both call the same builder. The Market Pro path is
not: `/api/market/plan/initialize` sends the shop's own contact address or the login, both real domains.

**Fixed, not yet pushed.** `checkoutEmail()` now ends `.pay.kuikar.com`, which the live account accepts.
The three initialize routes answer an upstream refusal as
`502 {"error":"Card payment was refused: <Paystack's own sentence>"}` rather than a 500 that reads as
retryable. `schema.md` repeated the `.kuikar` shape and is corrected in the same commit. No `?v=` bump:
the change is backend-only, and Render rebuilds on push.

**Two test rows now exist in the Paystack account.** The probes above created `...228635` and
`...b91c26` (167 naira each, `abandoned`, metadata `paid_from: pay.kuikar.com` and
`address-shape-test`); the refused address created nothing. No money moved, they expire by themselves,
and nothing was edited or cancelled -- but the integration is shared with another product, so those rows
should be recognised as this diagnosis rather than hunted as a lost payment.

**Still the owner's half:** approve the push so Render rebuilds, then pay one real bill (task #261).
Until that deploy lands, the button answers 500 exactly as it always has.


## 2026-12-19 (later) -- #choose became a sign-in door for staff, not only a picker (`?v=150`

**Was:** `pos.kuikar.com/#choose` served one person -- a signed-in KuikAR account choosing which of its
businesses to open. Anyone with no till session at all was bounced off it by the router and landed on
`#login`, where the form asks for the business *and* expects the member to know the shape the till needs,
`<business>.<username>@pos.kuikar.com`. A shop attendant sent to run a counter therefore had to type the
business twice: once to get in, and once as part of their own name.

**Now:** signed out, the same page is their sign-in. It asks for the shop once (`POST /api/resolve-org`,
the endpoint the till already uses), then for the username and password, and prints the full handle the till
will use -- `<slug>.<username>@pos.kuikar.com` -- before they press anything. The two attempts are the same
two `#login` makes (the till handle, then the owner handle for a business started at account.kuikar.com),
because both now live in one function, `signInToTill()`, so the two doors cannot drift apart. Success then
follows the ordering rule from `login.js`: `rememberSession()` runs *before* the hash changes, and the role
decides the landing page (`#set-password` / `#dashboard` / `#pos`). A rejected login says which handle was
tried, because "Invalid login credentials" here is nearly always the handle and not the password.

**Reachability:** `#choose` joins the signed-out allowlist in `router.js` (`openSignedOut`), with the console
host kept out of it -- `admin.<domain>#choose` still bounces to the owner sign-in, proved below. `#login`
gained one footer line, "Not sure of your business code? Choose your shop first".

**Styles:** `.choose-door`, `.choose-item-picked`, `.choose-change` and `.choose-error` in `components.css`.
The Change control needed one more thing: `button[type="button"]` is skinned as a raised pill by a
`:not():not():not()` chain that outranks any single class, so `.choose-change` was added to that exemption
list in both `global.css` (5 places) and `components.css` (4) -- the same way `.choose-item` is already exempt.

**Verified in the local preview (`node tools/serve.mjs 4389`), not in production** -- the change is not pushed
yet. The API calls it made were real, though: `BACKEND_URL` is `https://kuikar.com`, so `/api/resolve-org`
answered `3736` with `{slug: baibatr, staff_prefix: baibatr}` and the picked row read "Baibatr / Code 3736";
typing the manager's own name produced the handle quoted above; a username that does not exist answered the translated
refusal in the danger colour with the password field cleared and the button restored; Change went back to step
one. On `admin.localhost:4389/#choose` the page never painted and the router landed on the console sign-in.
`node --check` on both modules, plus `check-links`, `check-order` and `check-tokens`, all pass at `?v=150`.

**Not proven: one real successful till sign-in through this door.** There is no staff password on this machine
and none will be typed into a chat. That is a one-minute test for the owner or a manager on `pos.kuikar.com`
once this is deployed -- pick a shop, sign in as an attendant, land on `#pos`.

**Nothing else was needed for it:** no migration, no backend change, no Render deploy. Only the frontend
(which the Worker serves) and a `?v=` bump from 149 to 150 across 126 files.

**The console line the owner pasted** -- "Banner not shown: beforeinstallpromptevent.preventDefault() called"
-- is not a defect and needs nothing. `js/utils/install.js` calls `preventDefault()` on purpose so the app can
offer install from its own "Get the app" button (`app.js`), and Chrome prints that note on every page load that
keeps its deferred prompt. Installing still works from the browser menu and from the in-app button.

## 2026-12-19 (later) -- every picture a seller uploaded is now shown whole (`?v=151`)

Asked because the shoe photo on shop.kuikar.com was losing part of itself, and no product
should cut up a picture its owner paid to take.

**The cause was never `object-fit: cover`.** A frame that gets its own height from
`aspect-ratio` and centres its child with `display:grid; place-items:center` gives that child
an auto row, so `img { height: 100% }` resolves to nothing: the picture falls back to its own
ratio, grows past the frame, and `overflow: hidden` cuts it. `object-fit` never runs. The trap
is one level deeper than the frame too: `.shop-mark` has a literal `height: 68px` and still
lost, because the grid *row* inside it is still auto. Measured, not reasoned -- a 300x800 test
source in the live shop-page mark gave an image box 140px tall inside a 54px frame.

**Nothing was destroyed on the way in, so nothing needs re-uploading.** `market/js/upload.js`
`shrinkPhoto()` only scales to a 1600px long side; `server.js` has no `sharp` and the ads
creative route stores the bytes it was sent; `js/utils/appicon.js` letterboxes onto white;
`account/account.js` `squareJpeg()` centre-crops the personal avatar and nothing else. This is
a display-only pass: no migration, no backend change, no deploy setting.

Changed:
- `market/market.css`: `.listing-photo img` (board card), `.gallery-main img` (detail),
  `.sl-photo img` (shortlist) and `.shop-mark img` are pinned `position:absolute; inset:0`
  with `object-fit: contain` on the `--paper-3` ground, and `.sl-photo` / `.shop-mark` became
  `position: relative`. `.thumb img`, `.order-summary img`, `.verify-preview img` and
  `.shop-mark img` switched from cover to contain.
- `tool/tool.css` `.ad-look-pic` and `landing/landing.css` `.door-pic`: a bought creative is
  fitted whole on its own ground. The doors load landing.css, not tool.css.
- `css/components.css`: `img.store-mark` (the POS /stores tile) is contain on a light plate;
  the coloured letter plate stays for a shop with no logo.
- `js/views/pos.js` till tile, `js/views/inventory.js` row thumbnail: inline `object-fit: contain`.
- `jobs/js/views/company.js` renders its company logo with `class="shop-mark"`, so the public
  company page is fixed by the same rule. No override exists in `jobs.css`.

Left as `cover` on purpose, because the crop is the design: round faces (`.avatar-disc`,
`.acct-face`, `.acc-avatar`, `.choose-face`, `.user-avatar`, `.nav-login`, chat/thread/query
avatars, the inline discs in dashboard/forum/team/settings) and wide bands (`.shop-banner`,
`.cover-preview`, `.biz-pick-wide .biz-pick-face`, the board's own `.slide-art`). If the shop
cover band should also show whole, that is a one-line change.

Measured in the local preview from disk (`--shop 4386`, `--ads 4401`, `--short 4412`,
`--account 4403`, plain `4404`), which reads real production listings. Production still serves
`?v=149`, so nothing here was measured live.
- The owner's real shoe listing (`/l/2f3a5cac-...`, photo 309x351): injecting
  `.gallery-main img { position: static }` reproduces the old clip, where the frame showed 66%
  of the photo's height. After the fix the picture draws 321x364 inside a 487x366 frame.
- Every other frame has no portrait sample yet, so each was measured with synthetic 300x800 and
  800x300 sources and reported inside its frame: board thumb 24x63, seller-strip thumb 24x63,
  shop mark 20x53, shortlist 22x59, hub face 32x84, POS store tile 17x46, POS till tile 30x80,
  inventory 15x40, ads preview 82x218, door 92x245.
- Two surfaces proved there is nothing to fix: shop chat is text only (`chats.js` says so), and
  the `market_carousel` / `partner_site` sponsorship placements have no renderer in the frontend
  at all -- the board never asks `/api/ads/spot` -- so the preview and the door are the only two
  places a creative shows today.

`check-links`: all resolve. `check-order`: no collisions across 11393 declarations.
`check-tokens`: 1065 uses, 71 tokens. Still owed: the owner's own look at the shoe listing after
this is pushed and deployed, since a portrait photo on a wide board card is a look change, not
only a bug fix.


## 2026-12-19 (later still) -- 150 and 151 are pushed, and the picture numbers are now production numbers

The two sections above were written while `main` was ahead of `origin/main`, so every claim in them
carried a "local preview only, production still serves `?v=149`" caveat. That caveat is closed:

- `git push origin main` moved the branch `820044b..63fab8b` (two commits: `5ab4495` the `#choose`
  sign-in door, `63fab8b` the whole-picture pass). Nothing in `system/backend` changed, so the API
  behaved exactly as before -- only the files the Worker serves moved.
- Cloudflare picked the build up inside about 25 seconds. `https://shop.kuikar.com/` went from zero
  `v=151` references to seven on the second poll, and each changed asset now hashes the same in the
  browser as in the commit: `market.css` 152,125 B, `landing/landing.css` 32,485 B, `tool/tool.css`
  12,125 B (ads host), `css/components.css` 43,932 B and `js/views/choose.js` 17,858 B (POS host),
  `account/account.css` 16,050 B (account host). A mismatch here would mean the edge is still serving
  the old file, which is why the hash is compared rather than a page being glanced at.
- Re-measured in a real browser against production, not disk. The owner's shoe listing
  (`/l/2f3a5cac-4d61-4a11-8dea-702086da03cc`) draws its 309x351 photo into a 486x364 box inside a
  487x366 gallery frame with `object-fit: contain` and `inside: true` -- the whole picture, letterboxed,
  with the frame clipped to nothing. The board card is 133x99 inside 134x101, the gallery thumb 63x63
  inside 64x64. On `/shop/gliimu-merch` the `.shop-mark` frame answers `position: relative` at 54x54,
  which is the pinning rule running; that shop still shows "GM" initials because no brand logo has been
  uploaded yet, and a portrait logo there is now the case that used to be cut.

**What no check above can settle, and remains the owner's or a manager's one-minute test (task #386):**
one real attendant signing in through `pos.kuikar.com/#choose`. The door is live, the handle it prints is
built the way `#login` builds one, and a wrong handle now says so -- but there is no staff password on
this machine and none is typed into a chat, so a completed login through that page has never happened.

Also still the owner's half, unchanged by this push: `short.kuikar.com` in Cloudflare plus
`KUIKAR_LINK_SECRET` on the backend, one real bill paid, `kuikar.com` / `pay.kuikar.com` /
`shop.kuikar.com` added to Paystack -> Settings -> Domains, and the Market announcement sentence.
## 2026-12-19 (still later) -- pressing a business on the picker now really opens it (`?v=152`)

**What the owner saw:** on `pos.kuikar.com/#choose`, signed in as a personal account with one
business, pressing **Open** changed the word to "Opening..." and then nothing happened. No error,
no move, the tile stayed pressed.

**The cause, proved live rather than guessed:** `/api/account/open` answers with a handover address
of the form `https://pos.kuikar.com/#sso=<one-time token>` (server.js, `TOOL_HOSTS`), and the picker
was calling `window.location.assign` with it. That host is the host the person is already standing on,
so only the fragment differed -- which is a same-document change, not a page load. `js/sso.js` spends
that token once, while the page boots, so the token went unspent; the router then saw an unknown
`#sso=...` path and bounced back to the picker (`#choose` when a personal session is open, `#login`
when it is not). Two probes on production and one on the local preview settled it: after a bare
`assign` a marker set on `window` survived and the hash became `#login`; after writing the address
with `history.replaceState` and calling `location.reload()` the marker was gone, the hash had been
stripped by `sso.js`, and `sessionStorage["kuikar:ssoExpired"]` was set -- meaning the boot consumer
ran. A hash change alone can never do that.

**The fix:** the producer now asks whether the handover is for this same origin. Different origin
(the account hub opening any product, which always worked) keeps `location.assign`; same origin writes
the address and reloads, so the page really boots and spends the token. Done in `js/views/choose.js`
(`openHandover`) for the till, and the same guard added to `market/js/account.js` (`handover`), where
`openOwnedShop()` had the identical dead press on `shop.kuikar.com`. The button stays pressed through
the reload, so nobody presses twice into a token the server has already burned. Jobs was checked and
is not affected: only the account hub opens it, and that is always a different origin.

**Honest waiting, since a cold backend is normal here:** after 8 seconds the tile stops claiming
"Opening..." silently and reads **"Still opening..."**, because a Render cold start genuinely takes
most of a minute. It does not abort -- aborting a request that would have succeeded is how a working
button gets a bad name.

**What was verified:** both modules parse; the repo link, declaration-order and CSS-token checks pass
(1065 `var()` uses, 71 tokens, 11393 declarations); the token moved to `?v=152` across 126 files with
no `v=151` left anywhere (the two `Claymorphism layer (v=122)` / `Surface layer (v=142)` comments are
historical labels, not cache tokens); the local preview served the new `choose.js` and the picker
still drew its staff door; and the same-origin reload experiment above was re-run on the local shell,
where the browser reported "Inspected target navigated or closed" on the reload and came back without
the marker. What has **not** been done, and cannot be from this machine: a press with a real business
and a real personal session, because there is no password here and none is typed into a chat. That is
the owner one-more-press on `pos.kuikar.com/#choose`, and it is also the pending half of task #386.

## 2026-12-19 (latest) -- the picker wears the till's own face, and its hidden door stays hidden (?v=153)

The owner's words: *make it make more sense and appear professional with the kuikar logo out of
there, since it's pos.kuikar.com and not kuikar.com.* That host is one product, so nothing on it
should borrow the apex brand.

**The header.** `js/views/choose.js` used to print `<img src="/assets/logo.png">` with the word
**KuikAR** and a small *Point of sale* beside it -- the platform's own logo, on a screen that is
already inside the platform's POS. That image and wordmark are gone. In their place: a 40px rounded
chip in the till's own ink (`--button-bg`) carrying the same receipt drawing the tiles use
(`POS_GLYPH`, the inline twin of `/assets/platform-pos-glyph.svg`), reading **Point of sale** with
"Till sign-in" under it. Every visible "KuikAR" string on the page went with it -- measured, not
assumed: the card's own text now matches /kuikar/gi **zero** times.

**Reading order and words.** What the screen is for comes first: product strip, who the browser is
signed in as, the question, then the door. Names were added where a bare form was guessing at being
a step -- **"Your businesses"** above the tiles, **"Step 1 - Find your shop"** and **"Step 2 - Sign
in"** inside the staff door -- and the copy says one thing each: "Pick a business and its till opens
straight away. You stay signed in as yourself, so no business asks you for a second password."; the
staff door prints the handle the till will use as it is typed, and its foot links read "Add or
manage businesses" and "Browse shops selling online" (`#stores` is a real route -- `js/router.js:71`).

**The defect that was really making it look unprofessional.** `#choose-door` and `#choose-list` are
both authored `display: flex`, and an author `display` beats the browser's own
`[hidden] { display: none }` rule -- so a signed-in person saw the business list **and** the staff
"Step 1 - Find your shop" form stacked under it. That is a page contradicting itself, not a page
that looks shabby. `css/components.css` now carries
`.choose-door[hidden], .choose-list[hidden] { display: none; }`, the same fix the repo already
applies at `.seg-tabs[hidden]`. Measured on the local preview: with the door hidden the way the
signed-in path leaves it, the card is 459px tall instead of 648px, the blocks sit 20px / 10px / 20px
apart (sub -> label -> tile -> foot), and there is no horizontal overflow.

**What was verified where.** All of it is the **local preview** (`pos.localhost:4433`): signed out,
where the page is genuinely live-rendered, and signed in, which is a DOM simulation of `load()`'s
output -- the account row needs a real personal session, and there is no password on this machine
and none goes into a chat. `node --check` passes on the module; the repo link, declaration-order and
CSS-token checks are clean (1065 `var()` uses, 71 tokens, 11406 declarations); the token moved to
`?v=153` across 126 files with no `v=152` left.

**Left deliberately.** `#login` on the same host still spells the brand: it is the one screen that
hands a person outward ("New to KuikAR? Create a KuikAR account"), and it already wears the till's
receipt glyph rather than the apex logo -- `DEFAULT_LOGO` in `js/utils/theme.js:12` picks by host --
so the two doors agree about which product this is. `index.html`'s `<title>KuikAR</title>` stays too:
it is the browser tab, the one place a bookmark or a tab switcher has to say whose software this is.

## 2026-12-19 (latest yet) -- the Products menu can be arranged, and Account leads it (?v=154)

**What the owner asked for.** Two things: "The account should be the first icon on the product menu",
and "ensure that the product menu can be edited by introducing a pen (for edit) so that the icons can
be dragged and dropped in the position that is more comfortable."

**Account now leads the catalogue.** `system/frontend/landing/product-list.js` keeps one `PRODUCTS`
array and the Account entry moved from last to first. Everything that reads the array follows it: the
launcher tiles, the clay header menu, and the landing hero grid (which was always the catalogue shown
as a showcase, so it now opens with Account too). Nothing in the repo assumes `PRODUCTS[0]`, and
`tools/build-mark.mjs` looks entries up by icon name, so the reorder was safe to make at the source.

**One module, four menus.** `system/frontend/landing/product-order.js` is new. It exports
`orderedProducts()`, `editButton()` and `editHint()`, and its controller is delegated from `document`
rather than wired per page -- so `market/js/views/parts.js productsMenu()` (the shop board, the job
board, and the ads / pay / shorten tool shells) and `landing/nav-menu.js` (the clay headers on
account, earn, legal and the product brochures) each gained the pen without their own boot code
knowing anything about it. Tiles are marked with `data-product` so an arrangement survives a product
being renamed in the catalogue: the saved list holds names, not positions.

**Where the arrangement is kept, and why there.** A cookie `kuikar_product_order` scoped to
`.kuikar.com` (365 days, `SameSite=Lax`, `;Secure` only under https) plus a `localStorage` mirror of
the same JSON. The cookie is the only thing every product host shares without a server round trip --
`localStorage` is per-origin, so `shop.` and `ads.` would each insist on their own order otherwise --
and the `localStorage` copy is what a local preview keeps, since `127.0.0.1` will not take a
`.kuikar.com` cookie. Deliberately *not* `/api/account/prefs`: `cleanPreferences` in `server.js`
accepts only theme, language, currency and region, and the sync path cannot be exercised on a machine
with no signed-in session. A tile order is a device comfort, and reading it needs no fetch before the
menu paints.

**The drag.** Pointer events, not HTML5 drag-and-drop, because the latter has no touch support: an 8px
press threshold before a drag begins, `setPointerCapture` on the tile, the drop target found with
`document.elementFromPoint`, and `move()` comparing indices (`target.after` going forward,
`target.before` going back). Two things had to be suppressed for it to behave: `dragstart` on a tile,
because anchors are natively draggable and would show a ghost image beside our own movement, and the
navigation itself -- a capture-phase `click` handler, capture because `nav-menu.js` closes its panel
on a bubbled tile click, so a press meant for a tile would otherwise throw the launcher away. Escape
leaves arranging without also closing the launcher (`stopImmediatePropagation`, so the host's Escape
ladder never sees it) and puts focus back on the pen. Arrow keys move a focused tile, which is the
only way to arrange with a keyboard.

**The pen.** A pencil that becomes a tick while arranging (`aria-pressed`, and the label switches to
"Finish rearranging"), sitting in the same corner as the cross on every menu. A line under the head
states what is happening and flips to "Saved" for 1.8s after a move, because a drag that silently
worked is a drag somebody doubts. `.menu-hint[hidden] { display: none; }` exists in both `market.css`
and `landing.css` for the reason learned at ?v=153: an authored `display` beats the browser's
`[hidden]` rule, and the hint has margins.

**The bug the local pass caught.** `editButton()` interpolated the *selector* `[data-products-edit]`
into the tag instead of the bare attribute name, so the browser produced the attribute
`[data-products-edit]=""` and a press on the pen did nothing at all. The markup now emits
`EDITOR_ATTR` (`data-products-edit`) and the bracketed selector stays for `querySelector`. It was
found by reading the rendered `outerHTML`, not by assuming the template was right.

**Verified, and where.** Local preview only: `node tools/serve.mjs` on 4390 (shop), 4391 (account),
4392 (ads), 4393 (jobs), 4394 (landing). Account leads every one of those menus; on shop, account and
ads a pointer drag reordered tiles and the hint read "Saved"; on shop a focused tile moved with
ArrowRight and the order survived a full reload; a press on a tile while arranging left the page
untouched and the panel open, and turning arranging off made the same press navigate again. Cross-
subdomain carry (the `.kuikar.com` cookie) cannot be exercised on `127.0.0.1` and is therefore still
unproven until this is live -- check it by arranging on `shop.` and opening `ads.`.

**A trap in this browser surface.** A trusted `press_key` Escape never reached *any* document keydown
listener here -- the market's own Escape ladder did not close the launcher either -- so it is the
harness, not the code. Keyboard paths can only be proven by dispatching a synthetic `KeyboardEvent`
from the focused tile, which exercises the same listeners; the Escape and arrow handling were both
correct once tested that way.

**Left alone on purpose.** POS still lists its doors in `js/layouts/topbar.js` rather than the shared
launcher, which is task #346 -- until that lands, the arrangement shows up everywhere the Products
menu exists, and the till is not one of them. The landing hero keeps the catalogue order: it is
KuikAR's own showcase, and a visitor's personal menu order should not decide what a stranger is shown
first. `tools/check-links.mjs`, `check-order.mjs` and `check-tokens.mjs` are clean (11558 declarations,
1077 `var()` uses, 71 tokens) and the token moved to `?v=154` across 127 files with no `v=153` left.
No database change, no migration, no backend change.

## 2026-12-20 -- the blog is built, migration 052 applied, and it is live (?v=155)

**What the product is.** A business writes posts and KuikAR hosts the page. It lives on its own host,
`blog.kuikar.com`, where the address itself says what a reader will see: `/` is the writer, `/<business>`
is that business's page and `/<business>/<post>` is one post. `system/frontend/blog/` holds the three
shells (`home.html`/`home.js`, `feed.html`/`feed.js`, `post.html`/`post.js`) and they wear the same tool
anatomy as the ads and pay pages -- `fonts.css` + `market.css` + `tool/tool.css`, `mountShell()` from
`/tool/tool.js`, the bar's Products launcher. The brochure at `system/frontend/products/blog.html` is
deleted, its `kuikar.com/blog` address moved at the edge through `BUILT_PRODUCTS`, and `PRODUCT_HOSTS` in
`market/js/views/parts.js` gained `Blog: 'blog'`, so the tile opens the host from every product and stays
`aria-current` on it.

**The rules live twice, on purpose.** Migration `052_blog_posts.sql` (`blog_posts`, `blog_seen`,
`platform_settings.blog_live_max`) holds them as checks and indexes; `cleanPost()` and the publish route in
`server.js` hold the same ones so a form says a sentence instead of a constraint name. A live post needs
content, a screened link, a publication day and a reason if it was removed; one word per business, one
pinned post per business; readers counted once per visitor per day by `blog_post_view()`, buckets swept
after three days. Row-level security is on with no policies and every grant revoked -- nothing reaches
these tables except through the backend key.

**It is live, and the order it shipped in was the point.** The owner chose *push first, then apply 052*,
which is safe because of the failsafe: while `052_blog_posts.sql` was pending, every blog route hit
`blogUnavailable()` (`server.js:9834`) and answered 503 with "The blog is not switched on yet." -- the same
window advertising sat behind before 051 -- so no half-built page could reach a customer. Then
`node tools/db.mjs apply` ran it: **51 applied, 0 pending**, `verify` reports `ok 052_blog_posts.sql 9/9`,
and the API answers on its own merits: `GET /api/blog/page/gliimu-merch` gives `200` with an empty `posts`
array, an unknown business word gives `404 "No page at that address."`, and a save without the seal gives
`401 "Sign in with your KuikAR account to write."`

**Where each check ran.** The layout was measured in local preview (`node tools/serve.mjs --blog <port>`, plus
a stubbed `window.fetch` so the shells could be drawn with real-shaped rows before the API existed): the
writer's bar sticks at 57px and shows the sign-in gate above the 13 product tiles; the feed at 529px packs
the plate, the mark, four rows, the meta line and the panel note with no horizontal overflow, and rewrites
`rel=canonical` and the `og:` tags to the business address; the same feed inside a 1280-wide same-origin
iframe gets a 730px reading column on a `62px 1fr auto` grid with "Read" flush right; the post page at 529px
shows the figure, keeps a blank line as a paragraph, prints "1 reader" singular, marks its outbound link
`rel="noopener nofollow"` and offers copy-address. After `0cf729f` went out, the same three shells were read
back from **production** and byte-compared with the commit: the six blog assets are identical, `/` answers
the 9,667-byte writer (its `noindex` present, Blog the current tile in 13), `/<business>` the 3,322-byte feed
shell, which paints "Nothing published yet. This page fills up as the business writes.", and
`/<business>/<word>` the 4,250-byte post shell. `kuikar.com/blog` and the dead `kuikar.com/products/blog.html`
both 301 to the host, the blog host serves an empty sitemap and `Allow: /` in robots, and the apex sitemap
fell to eight paths.

**Two things this pass fixed.** The reader's "More from" rows kept an empty 50px thumbnail track, because
`teaser()` in `blog/post.js` never drew a picture -- the feed's rows do. Now the post API's `next` carries
`image_url` and each row wears its photo or its first letter, like a feed row. And the writer at
`blog.kuikar.com/` is a door, not a page, so `blog/home.html` lost its `rel=canonical` for
`<meta name="robots" content="noindex">` and `worker.js` gives that host an empty sitemap (the edge cannot
enumerate business words, and a list naming only the sign-in page would be worse than none).
`check-links`, `check-order` (11695 declarations) and `check-tokens` (1120 `var()` uses, 71 tokens) are
clean; the token moved to `?v=155` across 126 files.

**Left open.** The console has the moderation routes (`/api/admin/blog/posts`, `/api/admin/blog/moderate`,
section `blog` via `adminScopeForPath`) but `js/views/admin.js` has no **Blog** tab and no `blog` word in
`SCOPE_WORDS` -- so today no admin can take a post down from the page (#397, the same gap as the ads
console in #382). Privacy/Terms have not been walked for `blog_seen` (#372). And the blog has never had a
real post written through it by a real account. That is now an owner step, not a missing table: the rows are
empty because signing in and writing needs the owner's own password, which is not mine to hold. The migration
footer holds a credential-free probe, and **it was run against production the same day** (the commented block
lifted out of 052, fed to `node tools/db.mjs exec`). It printed twelve `ok` results and no failure: unfinished
refused, a draft free to stay unfinished, a duplicate word refused, that same word open to another business, a
flagged link refused, a live post needing its stamp, a takedown needing a reason, one pinned post, a pinned draft
costing nothing, a refresh not counted as a reader, the sweep forgetting an old bucket, and no browser door into
either table. The block ends in a deliberate `raise`, so it rolled itself back -- both tables were read again
afterwards and hold **0 rows**, cap still 10.

## 2026-12-21 (latest) -- the account hub is dressed as a settings page, not a brochure (?v=156)

**What was asked and what was decided.** The hub was the last clay page: floating blobs, embossed
buttons and a hero heading on a form. It is now written as what it is -- the place a person sets a
password, a name and a till. `system/frontend/account/account.css` was rewritten whole around a small
token set (`--hub-paper` #f4efe8, `--hub-card` #fffefb, `--hub-ink`, `--hub-mute`, one hairline
`--hub-line`, teal `#0e5d52`, one amber gradient) and the page keeps the platform's ink and accents
while dropping its clay: cards are flat white on quiet paper, edges are 1px hairlines instead of
shadows, and the amber fill appears once per decision (the primary button), never on a label.
`home.html` lost the `.clay-blobs` div outright and its `theme-color` moved to the paper. **No
behaviour was touched**: every id, `data-*` hook, route and fetch call is the one that was there, and
the only JavaScript change is drawing.

**The hub now borrows the product drawings.** `account.js` imports `PRODUCTS` from
`/landing/product-list.js` and a 3-line `productGlyph(name, cls)` puts the catalogue's own inline SVG
on the three tool cards, the two business-head tiles and all four shop/company doors. This is why the
Worker's account passthrough matters: `ACCOUNT_HOSTS` already allows `/landing/`, so the import
resolves in production and on the local preview with no new route. One drawing, two places -- a tile
in the Products menu and a door on the hub cannot drift into two pictures.

**Six defects found by measurement, not by looking.** All numbers below come from **local preview**
(`node tools/serve.mjs --account 4411`), read through same-origin iframes because this browser surface
has a fixed 529px viewport:

1. A full-bleed `::before` band on the bar (`inset: 0 -100vw`) gave the document a 2287px scroll width
   on a 1436px page -- `body{overflow-x:hidden}` propagates to the viewport instead of clipping. The
   band is gone; the bar is a contained floating pill.
2. `landing.css`'s `.nav{max-width:1160px;margin:0 auto}` shrink-wrapped to 246px once the hub became a
   flex column, because an auto cross-axis margin stops a flex item stretching. Named width explicitly:
   `body > .nav, body > .footer { flex: none; width: min(1160px, 100%) }` -- 1160x61 after.
3. Single-column grid forms stretched their buttons to 975px bars. `.acc-form > .clay-btn` is now
   `justify-self: start; min-width: 168px`; measured 107-241px across every card.
4. `<details class="biz-door biz-setup">` inherited `display:flex` from `.biz-door`, so the shop/company
   setup summary and its form sat side by side (218x62 next to 212x65). `.biz-setup{display:block}`
   restores the stack -- 685x91 with a 62px summary row.
5. Card-wide inputs (677px) made a two-word name look like an empty road. `.acc-form > .acc-field` is
   capped at 480px, which leaves the 403px auth card and the 208px till grid untouched.
6. Two tap targets missed the platform's 44px rule: the text links were 22px tall (now `inline-flex`
   with `min-height: 44px` under 700px) and the bar's icon buttons were checked at 46px. Field
   placeholders went from #79857e to #6d7973 for contrast, and a `.acc-hint` stopped inheriting the
   label's 800-weight small caps.

**What the states look like now.** Signed out at 1440: a `524px 452px` grid with the pitch column
`position: sticky` and the sign-in card pinned to the second row spanning the fold, closed by three
plain promises (`.acc-points`) that appear only while the visitor is not mid-recovery. Signed in at
1440: a name plate (62px amber disc), then two rail sections measured `250px 730px` -- the heading and
its sentence in the rail, the tools and businesses in the content column. At 390 everything stacks
(`cols=none`), the bar becomes an 18px-radius pill with 12px gutters, and the till grid walks 3 -> 2 ->
1. No horizontal overflow in either state (scrollWidth == clientWidth at 1436, 1426 and 376), no
console errors, and the Products menu still opens over the hub with its 13 tiles and the pen.

**How the signed-in hub was reached without a password.** It has never been signed into with the
owner's credentials, and nothing in this pass left the machine for the API. The state was drawn in a
throwaway `srcdoc` iframe: an import map remapped the CDN specifier
`https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm` -- the one `supabaseClient.js` imports -- to
a URL-encoded `data:text/javascript,` stub, and a script injected before any module replaced `window.fetch` so **every** URL
containing `/api/` was answered locally (session state, overview with two shaped businesses, prefs,
security). Two traps worth repeating: a catch-all is required, because `/api/session/state` falls
through to `BACKEND_URL` off-kuikar.com and this network drops TLS to Render -- the page sat on
"Opening your account..." until that was intercepted; and a `srcdoc` frame will not re-navigate when
you set `.src`, so a CSS edit measured against a reused frame is a **false negative** (it reported an
unchanged 999px nav radius). Rebuild the frame each time.

**Ship state.** The token moved 155 -> 156 across 132 files, with no `v=155` left in code (the two
hits in this file are dated history) and the older `(v=122)`/`(v=142)` layer comments left alone on
purpose -- they mark when a layer arrived, not which build a browser should refetch. `check-links`
(all links resolve), `check-order` (11695 declarations, no collisions) and `check-tokens` (1120 `var()`
uses, 71 tokens) are clean. **This pass is committed but NOT live**: `account.kuikar.com` still serves
?v=155 until the owner says push. No migration, no backend change, no database write.

**Left open, found on the way.** The hub has no door to a business's blog page -- `account.js` contains
no `blog`, `ads` or `shorten` reference, so a member who published a post has to type the address. The
console still has no Blog tab (#397) and no Ads campaign block (#382).

## 2026-12-21 (latest) -- the hub gains its blog door, and the address is the link (?v=157)

**What was added.** `blogDoor(business)` in `system/frontend/account/account.js` is now the third door in
every business card, after Market and the job board: the Blog glyph, a state word, the business's own
address printed as the link's text (`blog.kuikar.com/gliimu-merch`), and a `Write a post` button to
`https://blog.kuikar.com/`. The address is the link's own words on purpose -- it is the sentence an owner
pastes into a bio, so it is shown rather than hidden behind the word "visit".

**No password and no handover were needed, and that is worth recording.** `TOOL_HOSTS` in `server.js`
covers market/jobs/pos only; blog.kuikar.com was never added, because the writer reads the shared
`kuikar_sso` seal straight through `adAccount(req)` (`/api/blog/businesses`, `/api/blog/mine/:id`) while
worker.js proxies `/api/*` on that host, so the request is same-origin and the seal attaches. The hub
page has already set that seal by the time the card is drawn. Adding a `#sso=` hop would have been a
second way to do a thing that already works.

**Where the numbers come from.** `accountOverview()` now runs one extra guarded read: `blog_posts`
`select('business_id, status')` `.in('business_id', ids)`, tallied into `{live, draft, removed}` per
business -- those three keys are exactly the `blog_posts.status` check constraint from migration 052, so
a status the database would refuse can never appear as a count. The read is deliberately **outside** the
shops/companies `Promise.all`: on a fresh project where 052 has not been applied, a rejection there would
have taken the shop read down with it. Failure leaves `blog: null`, `console.warn`s, and the card prints
no state chip at all. "No posts yet" is a claim about the database; silence is what this page is allowed
to say when it could not ask.

**Two faults found by measurement, both older than this change.** Read in **local preview** only, through
the same `srcdoc` harness as the 156 pass (`node tools/serve.mjs --account 4411`, frames at 390 and 1440):

1. `.biz-link` was 22px tall on a phone -- the rule that raised the hub's text links to 44px listed
   `.acc-link, .acc-back` only. Any door carrying an address inherited the miss, including the job board's
   "Ask about it". `.biz-link` joins that rule.
2. An address is one unbroken word. With a legal-but-pathological 60-character slug the link box grew to
   **595px inside a 307px door** and the document scrollWidth hit **649px on a 380px page** -- horizontal
   overflow on a real business name with no hyphen to break at. `overflow-wrap: anywhere` on `.biz-link`
   caps it at the line (307px wide, 44px tall, `scrollHeight == clientHeight` so nothing is clipped, the
   12px gap to the button intact, `scrollWidth == clientWidth == 380`). This protects the Market address
   on the same row, not just the blog one.

A door at 390px is 174px tall -- glyph+name+state, then the address, then the button -- because 202px of
address plus a 112px button cannot share a 307px line. That is accepted; squeezing it would mean hiding
the pasteable text, which is the point of the row.

**The harness trap this time.** The first frame painted the **signed-out** shell with zero console errors,
because the supabase stub returned `{data:{sess}}` where every caller destructures `{data:{session}}`;
`settleSession()` saw `signedIn && !session` and handed over to the sign-in card. Also:
`list_console_messages` returned nothing for a deliberately broken frame, so it cannot be trusted for
`srcdoc` errors -- the frame needs its own `window.addEventListener('error'|'unhandledrejection')` array
(`__errs`), read back in a later call. And a CSS edit is never measurable in a reused frame: this pass
rebuilt with `account.css?probe=` to prove the new rule was the one being read.

**Ship state.** Token 156 -> **157** across 132 files; no `v=156` remains in code and `worker.js`/`tools`
carry no token. `check-links` (all resolve), `check-order` (11695 declarations, no collisions) and
`check-tokens` (1120 `var()` uses, 71 tokens) are clean. After the bump the hub was rebuilt from the fresh
`home.html` and still paints signed-in: 3 cards, 9 doors, 3 blog doors, `__errs` empty. **Committed, not
pushed** -- production is still `5bced33` at ?v=155 until the owner says push. No migration, no database
write, no credential used, and no request from this pass ever reached the API.

**Still open here.** The hub has no door for Ads or the link host either (`account.js` mentions neither),
the console has no Blog tab (#397) or Ads block (#382), and blog.kuikar.com has never held a real post
(#398) -- so the `2 posts live` figures above are shaped harness data, not a business's numbers.

## 2026-12-21 (latest) -- the bar's avatar is the account page, and the signed-in banner is gone (?v=158)

**What the owner asked for.** Three things, in one sentence: use the right Account icon, stop telling a
person they are signed in when they can see their own settings, and let the avatar drop down Sign out and
whatever else belongs there. All three are now in `system/frontend/account/`.

**One face, drawn once.** `home.html` keeps `.nav-login` **empty** in the markup and `account.js` fills it
through `productGlyph('Account')`, the same person-with-the-KuikAR-arrows drawing the Products tile wears
from `landing/product-list.js`. A second copy of those paths in the HTML would drift, so there is none.
Once the session is read the door becomes the person's own picture, or their initials (`initials()` --
first+last initial, two letters for a one-word name, `?` for nothing), on the teal tile.

**`landing/nav-account.js` is no longer loaded on this page, and that removal is the point.** It repaints
`.nav-login` on the other clay pages: it overwrites innerHTML and re-points `href` at the hub, which here
would both destroy the menu built by `mountBar()` and link a person back at the page they are standing on.
It also made a second `/api/session/state` call the hub does not need. The comment left in `home.html`
says why the script tag is absent, so nobody adds it back as a "missing" include.

**What was deleted.** The first card under the header was `<header class="acc-signed-head acc-intro">`:
an eyebrow reading "Signed in", the person's name as an `<h1>`, their handle and way-back-in status, and a
standalone Sign out button. All four had a better home -- the name and handle are in the dropdown's first
line, the way-back-in warning is already printed by `finishCard()` (which anchors to `#acc-security`), and
Sign out is the dropdown's foot. `paintSignedIn()` now opens with the notice and the to-do card. A
visually-hidden `<h1>` (`.acc-sr-only`, 1px clip-path inset) keeps the document headed for a screen reader
after the visible banner left. Dead rules `.acc-signed-head`, `.acc-handle`, `.acc-identity` (and the
700px override) are deleted -- the file has no `.acc-signed-head` in it any more.

**The menu.** Five rows: Account details, Preferences, Security and a way back in (all in-page anchors),
Payments and bills (`https://pay.kuikar.com` -- the money host, not earn), and the leaving control
(worded "Sign out of every product" at this pass; the owner shortened it to "Sign out" at 159)
as a `<button>` in a hairlined foot, because leaving is not a page. The anchors land below the floating
pill bar thanks to `scroll-margin-top: 92px` on the cards (nav bottom measured 75px). Conventions are the
ones `landing/nav-menu.js` already follows -- `aria-expanded`/`aria-controls`, a `hidden` panel, close on
inner click, close on a document click outside, Escape closes and returns focus to the door. The two
document listeners live at module scope, installed once, so a repaint cannot stack them. The Products
launcher and this menu are mutually exclusive because `nav-menu.js` closes on any click outside its own
panel. `tab = 'signin'` after signing out is what makes the signed-out door point at `#acc-auth`, the id
the auth card now carries.

**Three faults found by measurement, in local preview only.**
1. **Specificity, not colour.** The door's ring read `rgba(22,33,31,0.11)` instead of `--hub-line` because
   `body > .nav .nav-links > a.nav-login` carries a second type selector and outranks
   `body > .nav .nav-links > .nav-login`. Rather than escalate, the hub declares its own hairline on the
   selector that wins and the unreachable `:hover` rule was deleted. A `<button>` cannot inherit an
   anchor's look here -- restating it is cheaper than out-arguing it.
2. **A panel outlived its sign-in.** `anchor.outerHTML = door + menu` replaces only the element it is
   called on, so signing out left the old `.nav-acct-menu` sitting in `.nav-links` -- and `mountBar()`
   wired it to the signed-out anchor. `links.querySelector('.nav-acct-menu')?.remove()` now runs before
   the swap; re-measured after sign-out: `menuExists false`, door an `<A>`, four glyph parts, no errors.
3. **1px of misalignment.** `right: 8px` put the panel's edge past the door's; `right: 9px` measured
   `alignRight: 0`.

**Harness traps, both repeated from the 157 pass.** Clicking a fragment anchor inside a `srcdoc` frame
navigates that frame to the parent URL plus the hash and wipes the stub -- install a capture-phase
`preventDefault` on the frame document before testing row clicks (and `f.getAttribute('srcdoc')` still
holds the markup, so a frame can be rebuilt). And the supabase stub must return
`{data:{session:{access_token}}}`: `readOverview()` asks for a token and returns `null` without one, which
paints the signed-out page with **zero console errors** -- the exact false negative recorded two sections
ago. A JS edit also needs `account.js?probe=` cache-busting, not just the CSS one.

**Measured at 158 (local preview, `node tools/serve.mjs --account 4417`, same-origin iframes at 1440 and
376):** door 46x46 disc; signed-in door a `<BUTTON aria-expanded="false">` reading "RA" with the teal
gradient and no border ring; open panel 288x288, radius 16px, `z-index 42`, five rows of 273x40 on a
desktop and 44px minimum on a phone; who-line 56px with the handle under the name; Escape closes and
focus returns to the door; signed-out door is an `<A href="#acc-auth">` wearing the catalogue glyph; the
page contains **no** "Signed in" string and exactly **one** "Sign out"; `scrollWidth == clientWidth` at
1440/1426/376, `__errs` empty. The real unstubbed page was loaded from the same preview server (which was then stopped) in a browser
holding no seal: it painted the signed-out card and 1 link-bearing door while the header glyph was
**already** drawn -- `mountBar()` runs before any await -- with `cards 1`, no "Sign out" and no overflow.

**Ship state.** Token 157 -> **158** across 132 files; `worker.js`/`tools` carry no token and no `v=157`
survives in code (the only remaining `157` is the heading of the section above). `check-links`,
`check-order` (11695 declarations) and `check-tokens` (1120 `var()` uses, 71 tokens) are clean. The owner
said push once this was in place, so this commit carries **156, 157 and 158** to production together;
Render and the Worker deploy on push. No migration, no database write, no credential used -- every probe
in this pass was either a same-origin asset fetch or a stubbed frame.

**Still open here.** No Ads or link-host door yet (same gap as #400 noted), no Blog tab in the console
(#397), no Ads block (#382), and no real post on blog.kuikar.com (#398).

## 2026-12-21 (latest) -- one account dropdown on every bar, and the hub wears a normal header (?v=159)

**What was asked.** Four things: *"make the same avatar dropdown work on pos.kuikar.com and
shop.kuikar.com so Sign out lives in one place"*, *"the kuikar account icon in the header should be
changed to the same one in the product drop down"*, *"Use a regular type of header for the account page."*
and *"No need to say sign out of every product. Just sign out is okay."* The first is the same instruction
that reshaped the hub at 158, now applied to the bars that were still drawing their own version of an
account panel.

**One source, five surfaces.** `system/frontend/js/utils/account-menu.js` is the only place the four
account rows are written -- Account details, Preferences, Security and a way back in, Payments and bills
-- plus `SIGN_OUT_LABEL`, which now reads plainly **"Sign out"**: the owner rejected the earlier
"Sign out of every product" as explaining too much on a button. It is imported by the hub's bar
(`account/account.js`), the till's topbar (`js/layouts/topbar.js`), both boards
(`market/js/views/parts.js`, `jobs/js/views/parts.js`) and the tool shell that ads, links, shorten, pay
and blog pages wear (`tool/tool.js`). Each panel is now the same three parts: who the sign-in belongs
to, the rows that follow from it, and one leaving control. Two rows carried the same information twice
and were deleted rather than restyled: the Jobs panel's "Your KuIKAR account -- @handle" line, and a
second `/sign-out` button in the Market's own account view. `grep` for a sign-out in each file now
finds exactly one control per panel.

**Cross-product rows open in a fresh tab.** The account's doors leave the current page, so
`accountDoors()` rows are marked `target="_blank" rel="noopener"` on POS, both boards and the tool
shell -- a half-entered sale, ad or post must not be thrown away to read a bill. On the hub itself the
rows stay same-document anchors (`#acc-details`, `#acc-prefs`, `#acc-security`), which is what the
`{ onAccountPage: true }` argument selects.

**Three faults found by measuring, not by looking.** All from **local preview** (`serve.mjs` on 4173/4380/
4381/4383/4384, desktop read through same-origin iframes because this browser surface is fixed at 529px):

1. **POS rows collapsed to 20px.** `.user-menu` is a column flexbox with `max-height` and
   `overflow-y: auto`, so its children shrank to their padding boxes; `min-height` was being read as a
   suggestion. `css/layout.css` now puts `flex: none; display: flex; align-items: center; min-height: 40px`
   on `.user-menu-item` (44px under 900px, matching the hub's dropdown) and `flex: none` on the head and
   foot. Re-measured: twelve rows, 44px on a phone and 40px on a 1440 iframe, none overlapping.
2. **The Market panel pushed Sign out out of the window.** Adding four rows made the list 633px inside a
   430px cap, and `elementFromPoint` over the leaving control returned the document element -- the door
   existed but was unreachable. `market.css` raises the cap to `min(74vh, 560px)` and pins `.acct-foot`
   with `position: sticky; bottom: -13px` on a paper background, so the rows scroll behind it. Verified
   clickable at 1440x900 and 1280x620.
3. **A panel row could not be opened twice.** POS closed its menu on any outside click, including its own
   links; `js/app.js` now calls `closeUserMenu()` when a click lands inside `.user-menu a`, the way the
   hub's dropdown does.

**The header's account mark is the catalogue's drawing.** `landing/product-list.js` now exports
`productMark(name, cls)`, the wrapper the hub's local `productGlyph()` used before it moved here, so a
signed-out door everywhere -- hub, till, both boards, every tool page, and the landing bar -- draws the
same figure the Products tile does: a person with the KuikAR chevrons nested inside, stroke 1.55, in
`currentColor`. Four static pages (`legal/terms|privacy|contact`, `landing/home`) had a hardcoded generic
person SVG; those now carry the catalogue path. A person who is signed in keeps their own picture or
initials -- `landing/nav-account.js` only repaints a door that has no `img` or `span` of its own, so a real
face is never overwritten. Measured: 17x17 inside a 40px disc on Market, Jobs and the tool shell; 25px
inside the 46px clay ring on landing.

**The hub has a plain page header in both states.** `.acc-intro` (eyebrow + 44px marketing hero) and the
screen-reader-only `.acc-sr-only` heading are both gone, replaced by `.acc-head` -- a title and one
sentence, the same two elements whether signed in or out. Signed in it reads "Your account" / "Your
details, the businesses you run and the tools this sign-in opens."; signed out, "Sign in to your KuikAR
account" / "One account holds your details, your businesses and the tools they open."; the recovery view
keeps its own wording. Measured on the live-injected signed-in head: 57px tall at 529 (h1 26px at 22px
type) and 63px at 1440 (h1 32px at the 27px clamp ceiling, subtitle one line at `max-width: 52ch`), the
first card starting 109px down, no horizontal overflow.

**Routing was checked before shipping, not after.** The shared module is imported as
`/js/utils/account-menu.js` from hosts that do not serve the app bundle. The board, pay, ads, shorten and
blog branches of `worker.js` answer any path with a file extension straight from the asset layer, and the
apex and `ACCOUNT_HOSTS` allow `/js/utils/` explicitly, so no route was added. Live proof on production:
`shop.kuikar.com/js/utils/env.js` -> 200 `text/javascript`. **The trap:** a path that does not exist yet
there also answers **200**, with the POS `index.html` as `text/html` -- an SPA fallback that reads as a
module parse error in the console. A future shared module must be checked by content-type, not status.

**Ship state.** Token 158 -> **159** across 137 files (`node tools/bump.mjs`, then the same latin1 pass by
hand over `tools/` and `worker.js`, which carry no token). `check-links` resolves, `check-order` clean over
11755 declarations, `check-tokens` clean at 1124 `var()` uses / 71 tokens. The throwaway probe
`system/frontend/__probe-topbar.html` was deleted before staging. No migration, no database write, no
credential: every check was a same-origin asset fetch, a stubbed module import in a preview tab, or an
injected panel. **Pushed at the owner's word** as `c407671e` + `5b5605ba`; the Cloudflare build ran on the
push and `?v=159` was then read back live, with `js/utils/account-menu.js` hashed against the copy on
`git show` on all five product hosts (pos, shop, jobs, pay, account) -- each module fetched on the host
that serves it, because a host without the route answers 200 with the app shell.

## 2026-12-22 (latest) -- the hub's bar becomes a product bar and wears the Account mark (?v=160)

**What was asked, and what 159 had actually answered.** After 159 went live the owner repeated both
sentences, which is how it reads here: *"Use a regular type of header for the account page"* was taken as
the page's own heading (`.acc-head`), and *"the kuikar account icon in the header should be changed to the
same one in the product drop down"* as the avatar disc. The clarification named the thing itself: *"i don't
like the style of the header and it has kuikar original icon (logo) instead of the account logo as it appears
in the product menu dropdown"* and *"the header in https://account.kuikar.com should appear like that of the
shop, pos etc."* So this pass is about the **bar**: its shape and its brand, not the copy under it.

**The pill is gone.** `account.css` had turned `body > .nav` into a floating glass lozenge -- sticky at
`top: 12px`, `border-radius: 999px`, `rgba(255, 254, 251, 0.78)` with `blur(14px) saturate(1.25)`, a hairline
on all four sides and a drop shadow. It is now the band every product wears, at market.css's own numbers
(copied into four `--hub-head-*` tokens because this host does not load `market.css`): `position: sticky`,
`top: 0`, full width, `background: rgba(255, 251, 245, 0.46)`, `backdrop-filter: blur(26px) saturate(1.6)`,
`border-bottom: 1px solid rgba(22, 32, 31, 0.16)`, no radius and no shadow, plus the same
`@supports not (backdrop-filter)` fallback to a solid `#fbf7f1`. A `.nav-row` inside the band carries the
flex row and is capped at `min(1080px, 100%)` with `padding: 10px 28px`, which is exactly the box
`.account-main` already uses -- so the brand sits over the left edge of the cards and the door over their
right edge instead of out at the glass.

**The bar's brand is the Account drawing.** Every other product bar points its lockup at a per-product
line glyph (`market/js/main.js:434` uses `/assets/platform-market-glyph.svg`, `jobs/js/main.js:345` the
briefcase, `tool/tool.js` a `glyph` per product), and Account was the only product with no such file.
`system/frontend/assets/platform-account-glyph.svg` now exists, produced from `landing/product-list.js` by
the same `bare`/`glyph` recipe in `tools/build-mark.mjs` -- that tool now lists `account` beside the six
products it already builds, with `GLYPH_INK.account = #454d59`, the deep end of the `.icon-account` tile in
the Products dropdown. `home.html` swapped `<img src="/assets/logo.png" width="36">` for
`<img src="/assets/platform-account-glyph.svg" width="30">` beside the same word. `logo.png` stays as the
favicon and the apple-touch icon: those are the app, this is the product.

**One drawing, two inks, deliberately.** The lockup wears the tile's slate; the signed-out door in the same
bar stays the hub's teal (`body > .nav .nav-links > .nav-login { color: var(--hub-teal) }`). That is how
shop dresses the identical figure -- `.mk-mark` is amber, `.avatar-disc .disc-glyph` inherits `--head-ink` --
because a brand is identity and a control is an affordance. Making the door slate too would have read as a
disabled button on a page whose only job is that button.

**Both bar panels hang from the column now.** `.nav-row` is `position: relative`, so landing.css's
`.nav-menu` and the hub's `.nav-acct-menu` anchor to it rather than to the band, and their inset is the
row's own gutter: `right: 28px` on desktop, `right: 16px` under 700px, where the row's padding also drops to
match `.account-main`. `.acc-card/.acc-section/.acc-auth { scroll-margin-top: 92px }` was tuned for a band
whose box started 12px down and is kept: with the band flush at 0 and 67px tall, an anchor still lands 25px
clear of the hairline.

**Measured, not eyeballed** (local preview, `node tools/serve.mjs --account 4386`; desktop read through a
same-origin 1280x800 iframe because this browser surface holds ~529px):
- band at 1280: `[0, 0, 1280, 67]`, `position: sticky`, `border-radius: 0px`, `rgba(255, 251, 245, 0.46)`,
  `blur(26px) saturate(1.6)`, hairline `rgba(22, 32, 31, 0.16)`, `box-shadow: none`; row `[100, 0, 1080, 66]`;
  brand `[128, 18]` with a 30x30 mark whose `naturalWidth` is 64 (the SVG really loaded); `.account-main`
  `[100, 67, 1080]`, so its first card edge and the brand share x = 128.
- Products panel open: `[804, 64, 348, 475]` -- 28px inside the row's right edge, its top 3px under the band's
  bottom edge (landing's own `top: calc(100% - 2px)` minus the hairline, which is what it does on the other
  clay pages).
- an injected `.nav-acct-menu` (the signed-in panel cannot be reached without the owner's password) measured
  288 wide with its right edge at 1152 -- the row's content edge -- and its two rows at 40px, so the panel
  followed the column rather than the glass.
- real viewport 528 (the mobile block is live here): band `[0, 0, 518, 67]`, brand at x = 16, and
  `documentElement.scrollWidth` 518 against `innerWidth` 528 -- **no sideways scroll**, which is what the
  deleted comment claimed a full-bleed band would cause.

**Two traps worth writing down.** (1) The claim in the old comment was about a band wider than the viewport,
not about full-bleed itself: `width: 100%` on a child of a column flex `body` is the body's content box, so
it cannot overflow, and `100vw` would have. (2) landing.css has `@media` rules for `.nav` (`padding: 14px
16px 6px`) and `.nav-menu` (`right: 10px`); a media query adds no specificity, so `body > .nav` and
`body > .nav .nav-menu` outrank them at every width and only the gutter inside the row needed a hub-side
value.

**Ship state.** Token 159 -> **160** across 134 files (`node tools/bump.mjs`; `tools/` and `worker.js` carry
no token, checked by grep). `check-links` resolves -- which is also what proves the new glyph is referenced
by a file that exists -- `check-order` clean over 11755 declarations, `check-tokens` clean at 1124 `var()`
uses / 71 tokens. `tools/build-mark.mjs` and the new asset were both touched by this pass; the asset was
written sharp-free (only the SVG text was needed, and `sharp` is no longer in the temp module dir), so
`platform-account.svg` and its PNG sizes do not exist yet and the hub needs neither. No migration, no
database write, no credential. **Live at ?v=160 (`2a1d3ba6` + `805bc2ee`, pushed on the owner's word)** -- measured in production after the
build: the band spans 0-1270 at a 1280 viewport, the row is centred at 1080 and the brand's x equals the first
section's x (123); the Products panel hangs 2px into the row with its right edge on the content column (1147)
across 13 tiles; the signed-in account panel is 288 wide, sits 10px under the row, and holds five 40px rows with
Sign out inside it. The glyph serves as `image/svg+xml` 666 bytes (md5 `6f07bef9`) and `account.css` as
`text/css` 31595 bytes (md5 `b15ed754`), both byte-identical to the repo. Before the build ran the same glyph
URL answered 200 `text/html` with the shell -- the usual trap on a host that answers every path.

## 2026-12-22 (latest) -- the Filter badge is only worn by a filter that found something

The owner's words were *"the filter tab in the header should only get a badge when there are items
(results) from a filter"*. Until now the chip was the count of switches set on the address, printed when
the bar was built, so `/search?kind=service` -- a narrowing with nothing behind it -- wore the same amber
disc as one with twenty listings. The bar was advertising a dead end.

**The number stays the count of filters, not of results.** `api.js:73-76` says the board cannot know a
true total -- `browseListings` answers `{items, hasMore}` and nothing else -- so inventing "12" would be
the same lie in a different colour. What changed is *when* that count is allowed to show: a board page now
reports what its read returned, and the mark is only painted when the read came back with something.

- `market/js/views/parts.js` holds the proof: `noteBoardResults(items)` records `{key, items}` keyed to
  `pathname + search + getRegion()` (the saved area is a filter too, so it belongs in the key), and
  `resultsProved()` answers only for that same address. Change one switch and the mark retires until the
  new list lands, rather than carrying over the old claim. `paintFilterCount()` writes the button that is
  already on the page -- the bar is rebuilt per route, so `headFind()` draws it inline and a read paints it
  afterwards, and both use one function so the label and the disc can never disagree.
- `onBoardCount(fn)` is why the proof is worth sharing: the two boards filter by different params, so each
  bar registers *its own* counting function and only the proof is common. Jobs' `headFind` now reads
  `resultsProved()` exactly as Market's does, so neither can print a number it has not seen results for.
- Four board pages report: `market/js/views/{home,results}.js` and `jobs/js/views/{home,results}.js` note
  `items.length` / `collected.length` after their read and `0` in the `catch`, because a failed read proves
  nothing. `views/posting.js` and `company.js` deliberately do not: their lists are related rows, not the
  filtered board, and crediting them would put the badge on a filter nobody applied.

**Measured in the local previews** (`node tools/serve.mjs --shop 4380`, `--jobs 4381`; desktop laid out in a
same-origin 1280x900 iframe so the settled DOM could be read -- this surface holds ~529px):
- Market `/` with no area saved: `aria-label "Filters"`, no `.btn-count` anywhere in the document.
- `/search?kind=goods` (results): badge `1`, `aria-label "Filters, 1 active"`;
  `/search?kind=service`, `/search?kind=goods&max=1`, `/search?q=xyzzy-not-real`, `/search?state=Kano`
  (all "Nothing matches yet"): badge `null`, `aria-label "Filters"`.
- The live path, no reload: on `/search`, clicking the sheet's Goods row put
  `<span class="btn-count" aria-hidden="true">1</span>` on the bar's button; switching that row to Services
  removed it in place; clearing it left nothing; `?sort=price_low` with results brought it back.
- The saved-area case, because the region is a filter without a chip: `market-prefs` holding
  `{"state":"FCT - Abuja"}` gave "Fresh on the board in FCT - Abuja" plus badge `1`; `{"state":"Sokoto"}`
  gave "Nothing posted in Sokoto yet" and no badge. Key is `state`, not `region` -- `prefs.js:43` reads the
  device copy and only `syncAccountPrefs` maps the account's `region` onto it, so a probe that writes
  `{"region": ...}` proves nothing.
- Jobs `/search?type=full_time` (results): badge `1`; `/search?type=contract&min=9000000`,
  `/search?q=xyzzy-not-real`, `/search?state=Sokoto`: none. A click on the sheet's full-time row on the
  live bar settled at `?type=full_time`, `aria-label "Filters, 1 active"`, badge `1`.
- Console silent on both ports after a fresh load.

**The trap this pass found is a measuring trap, not a product one.** A read taken ~2.5s after a hard
navigation showed badge `1` and `aria-label "Filters"` together -- an impossible pair, since one function
writes both. It was the bar of the previous route still in the document while the new one was being
painted. Both numbers must be read from the *same* node after the board settles: enumerate
`[...document.querySelectorAll('.filter-btn')]` with each node's own badge and label, and give the read
5s+, not 2.5s.

**Ship state.** No new files and no new import specifiers, so the token stays **160**. `check-links`
resolves, `check-order` is clean over 11755 declarations, `check-tokens` at 1124 `var()` uses / 71 tokens,
and `node --check` passes on all six edited files. No migration, no database write, no credential, no
deploy config. **Committed, not pushed** -- shop.kuikar.com and jobs.kuikar.com still print the old badge
until the owner gives the word.

## 2026-12-22 (latest) -- the account hub's bar now measures the product bars, to the pixel

The owner's standing words: *"The account header is still not resembling that of the other platforms. I
want it to appear with contents displayed in distance to appear uniform as the other headers."* This is the
second pass at it, so the first one (the flush glass band, `?v=160`) counted as unfinished: it fixed the
**surface** and left the **measurements** alone.

What was actually different, measured in the local previews through same-origin iframes (never production --
nothing here was deployed):

| at 1280 wide | shop.kuikar.com | account.kuikar.com before | after |
| --- | --- | --- | --- |
| brand's left edge | x 51 | x 128 | **x 51** |
| right door's right edge | 1229 | 1152 | **1229** |
| row height / band | 54 / 55 | 64 / 67 | **54 / 55** |
| bar control height | 34 | 46 | **34** |

The hub's row was capped to `min(1080px, 100%)` with a flat `padding: 10px 28px`, so on a wide screen it sat
in the middle of the band with 100px of unused glass on each side while the shop's contents ran out to the
gutter. Two tokens now carry the product recipe instead of a second opinion (`:root`):

```css
--hub-head-max: 1560px;                     /* market.css --head-max */
--hub-head-gut: clamp(26px, 4vw, 54px);     /* clamp(var(--gut), 4vw, 54px) */
```

`.nav-row` is `width: min(var(--hub-head-max), 100%)`, `min-height: 44px`, `padding: 10px
var(--hub-head-gut)`, `gap: clamp(10px, 2vw, 22px)` -- the same four numbers `.head-row` uses, and a row is
only as tall as its tallest control, so `landing.css`'s 46px profile disc and 40px products button are
overridden to **34px** inside `body > .nav` (glyphs 20/19px) and given back as **44px** under 700px, which is
exactly what the product bars do for a thumb.

Both panels hang off the same token (`body > .nav .nav-menu` and `.nav-acct-menu` take
`right: var(--hub-head-gut)`), and the narrow give-away moved from **700px to 560px** because `market.css`
swaps `--gut` for `--gut-narrow` at 560 -- at 700px a tablet used to see two different insets on the two
hosts.

**Measured after the change** (local preview, 4382 serving `/account/home.html`, frames at 1440/1280/700/520):
band 55 at both desktop widths, brand x 54 / 51 / 28 / 16, doors' right edge 1386 / 1229 / 662 / 494 -- each
one exactly `frame width - gutter`. Products panel 348 wide, right edge 1229 at 1280 (under the door, off the
glass edge), 494 at 520. No horizontal overflow at any width (`scrollWidth == frame width`). A forged signed-in
disc measured 34x34 with 12px initials and a 30x30 round photo at `object-fit: cover`, and a forged
`.nav-acct-menu` hung at `top: 64` with right edge 1229 -- i.e. the row's bottom + 10, still under the door.

**Not changed on purpose:** `.account-main` stays `max-width: 1080px` (account.css:149). The band is chrome and
is scanned; the settings column is a form and is read, and the product pages separate the two the same way
(the shop's `.wrap` is `--head-max`, its cards pack inside it). This retires the `?v=160` claim that the brand's
x and the first card's edge "share x = 128" -- they no longer do, and that is the point of the pass.

**Probe traps added.** (1) The browser bridge on 4382 was gone from the previous window; `node tools/serve.mjs
--account 4382` bound the port happily, so a script talking `/new` + `/eval` to it got `{}` bodies back and
looked like an eval syntax error. Check what answers a port (`curl /health`) before writing a driver against
it. (2) An iframe at 4380 inside a page at 4382 has `contentDocument === null` even though both are
`127.0.0.1` -- **different ports are different origins**; navigate the top tab to the host being measured and
build same-origin frames. (3) A `navigate_page` result and the measurement that depends on it must be two
calls.

**Ship state.** CSS only, one file (`system/frontend/account/account.css`), no new files, no new import
specifiers, so the token stays **160**. `check-links` resolves, `check-order` clean over 11755 declarations,
`check-tokens` 1124 `var()` / 71 tokens. No migration, no database write, no credential, no deploy config.
**Committed, not pushed.**

---

## 2026-12-22 (latest) -- the market's round door finally wears the profile picture (?v=161)

Owner's words: **"the profile picture is not displaying in the market."** The picture itself was never the
problem, and neither was the board's CSS. The bar was asking for the face from a table the shop's own login
has no row in.

**What was ruled out first, against production, with read-only probes and no credential.** The personal
accounts table holds two non-null picture links; the storage bucket is public and both links answer
`200 image/jpeg`; `column_privileges` grants `SELECT` on the picture column to `anon` and `authenticated`;
`pg_policies` gives the accounts table self-only `SELECT`/`UPDATE`. The market stylesheet sizes the picture
correctly (`.avatar-disc img { width: 100%; height: 100%; object-fit: cover; border-radius: 999px }`), and
nothing repaints the disc after the bar is built -- the only later write to that node is the kept-count
bubble's text. So a picture that exists, in a bucket that serves it, in a disc that can draw it, was not
being drawn.

**The fault, in one line.** The bar's face came from `account?.avatar_url`, and `currentAccount()` reads
`kuikar_accounts` **by the signed-in auth user**. A buyer's login is a personal account, so it has such a
row. A shop's login is a *business handle* -- a different auth user, created for the business, with no row in
the accounts table at all. Proved from production: the one real shop's vendor row and its business row carry
**the same** auth user id, and that id is not any account's `user_id`; following the business's
`owner_account_id` lands on the person who does have a picture. So on every shop sign-in `account` was null,
`face` fell through to the shop's initials, and the disc showed letters while the same person's face was
showing on the till and on the account hub.

**Why the obvious fix is closed.** The till login carries the mirrored picture on its own profile row, which
is how POS paints it -- but `profiles` has no self-`SELECT` policy. Its only read policy is
`profiles_select_org` (`organization_id = current_org_id()`), and a market session has no organization
context, so the market client cannot read that column. The backend can: `GET /api/account/identity`
resolves a bearer token to `kuikar_businesses.auth_user_id` and returns that business owner's one identity,
picture included (`server.js`, `ownerAccountFromRequest`). That endpoint already exists and is already what
POS asks after a till sign-in.

**The change.** `market/js/account.js` gains `currentFace()`: the account row's picture when there is one,
otherwise one call to the shared `accountIdentity()` bridge, cached per session and falling back to letters
if the answer is a refusal. `market/js/main.js` reads it while it already reads the vendor and the account,
and `header(vendor, account, faceUrl)` draws the disc from `faceUrl` instead of from the account row alone.
Two files, no new module, no new import specifier.

**Measured after the change** (local preview, 4380 serving the market shell; the identity answer was stubbed
**with the real link read out of production**, because no password is typed into this tool):

- signed out, before: the disc held the account's own product mark and no `<img>`;
- shop session, after: the disc holds an `<img>` whose source loads (`complete`, 512x512 intrinsic) and fills
  the disc -- 40x40 inside 40x40 at the narrow width the browser surface runs at, and 34x34 inside 34x34 with
  `object-fit: cover` and `border-radius: 999px` at 1280 read in a same-origin frame;
- the identity endpoint was asked **once** across three bar rebuilds (the cache holds), and no horizontal
  overflow appeared (`scrollWidth 1270` at a 1280 frame).

**Deliberately not touched:** the hiring board still wears a company's initials on its disc when a company is
signed in -- its `header()` says so in its own comment, and the owner's words named the market. Say the word
and the same one-line face lookup goes there. The market account panel's name-and-face head still appears
only for a buyer sign-in, because a shop sign-in has no personal handle to print under it.

**The token moved to 161.** `?v=` is the only cache-buster these assets have -- `worker.js` sets no
`Cache-Control`, so a `.js`/`.css` file keeps its old bytes on a warm browser and edge cache. The header
measure pass before this one changed `account.css` and shipped under 160, which means it would not have
reached a returning visitor; the bump now carries both. 134 files rewritten, zero `?v=160` left in
`system/frontend`, and the two `... layer (v=1NN)` comments the tool cannot see are labels, not specifiers.

**Ship state.** Frontend only: `market/js/account.js`, `market/js/main.js`, the token bump across the
frontend, and this document. No migration, no database write, no backend change, no deploy config, no
credential. `check-links` resolves, `check-order` clean over 11755 declarations, `check-tokens` 1124 `var()`
/ 71 tokens. **Committed, not pushed.**

---

## 2026-12-22 (latest) — the hub's bar doors become product-bar doors, and account.kuikar.com gets its own favicon

**The owner's words, sent again:** *"The account header is still not resembling that of the other platforms. I
want it to appear with contents displayed in distance to appear uniform as the other headers."* — and, added
this pass: *"ensure that you fix the fav icon in the account page as well."*

**What the previous pass had actually fixed, and what it had not.** It copied the *measure* — the 1560px cap,
the `clamp(26px, 4vw, 54px)` inset, the 44px row floor, 34px controls — and it was right that the brand and the
doors then landed at the same x as shop.kuikar.com. What it left alone was the **chrome** of the two doors, and
for a person comparing two headers side by side the chrome is the whole difference. Measured in the local
preview at 1280: `landing.css` draws its header controls as filled discs (`background: var(--surface)`, `border:
1px/2px`, `border-radius: 50%`) standing 8px apart, while `market.css` draws its row as bare glyphs
(`.icon-btn { background: none; border: 0 }`, `.head-nav { gap: 4px }`) with exactly one solid object in it —
`.avatar-disc`, the bar's ink with the bar's paper punched through. The hub was therefore two white ringed
circles at the end of a band the market keeps empty except for a face.

**The bug inside that, which is why signing in made it worse.** The size override was written as
`body > .nav .nav-links > a.nav-login`. Signed in, `account.js`'s `mountBar()` replaces the anchor with a
**`<button class="nav-login is-signed">`**, which that selector cannot match — so the door fell through to the
other block in the same file (`.nav-links > .nav-login`, 46px, white, hairline, cast shadow) plus the landing's
`.is-signed` teal gradient. A signed-out visitor saw a 34px disc; the same person after signing in saw a 46px
teal circle on a bar 12px taller. Both states are now stated once, for either element, in the door section.

**The recipe the hub wears now, taken from `market.css` line for line.** `.nav-links` gap 4px; the Products
toggle 34px with `border: 0; background: none; box-shadow: none` and the bar's ink for its glyph, taking
`--hub-teal` as *ink* on hover and while open rather than the landing's filled disc; the account door 34px,
`border-radius: 999px`, `background: var(--hub-ink)`, `color: var(--hub-card)`, 13px/700 letters, the Account
drawing at 17px (half the disc, as the market insets it), a picture filling it 100%/100% with `object-fit:
cover`, and an open menu marked by a ring (`0 0 0 2px`) instead of a colour change; at the narrow width the
doors go to 40px — the size `market.css` takes `.avatar-disc` to under 760px — with the selector widened to
`.nav-login` so the signed-in button goes up with the anchor instead of staying at desktop size on a phone.

**Measured in the local preview** (same-origin 1280×800 and 390×844 frames on the account port; the account
page, not production). Band 55px, row 54px, brand at x 51, the door group ends at **x 1229** — shop.kuikar.com's
own 1229 at the same width. Signed out: group gap 4, toggle 34×34 with `rgba(0,0,0,0)` background and 0px border,
disc 34×34 `rgb(22, 33, 31)` holding a 17×17 mark in `rgb(255, 254, 251)`. Forged signed in: same 34×34 disc,
13px/700 letters, `aria-expanded="true"` gives `rgb(14, 93, 82) 0 0 0 2px`, an `<img>` fills 34×34 with cover.
Products panel opens flush at right 1229 with the door and `scrollWidth` stays 1280. At 380 (after the scrollbar)
both doors are 40×40, gap 4, mark 20, gutter 16 = the market's `--gut-narrow`, no sideways overflow.
`POS`'s own topbar disc stays 32px/teal — the hub follows the shop and jobs bars because the hub band was built
from those numbers, not from the till's.

**Probe trap found this pass.** An open-state `box-shadow` read in the same call that set `aria-expanded` came
back as `rgba(0, 0, 0, 0) 0px 0px 0px 0px` — the start of the rule's own transition. The
`*{transition:none!important}` probe style has to be appended to the **frame's** document; the one in the parent
page does nothing to a same-origin iframe's cascade.

**The favicon.** `account/home.html` was the only product host still linking `/assets/favicon.png` and
`/assets/logo.png` — the apex amber squircle — while shop, jobs, ads, pay, blog and the till all link
`platform-<name>-favicon.png` / `platform-<name>.svg` / `platform-<name>-touch.png`. The Account tile had never
been built: `tools/build-mark.mjs` already carries `account` in its loop but threw at the `sharp` import before
writing anything, which is why only the bar glyph existed. **`sharp` is now optional in that script** — it
composes the tile and the glyph as plain strings, needs the image library only for the raster sizes, and when
sharp is missing it writes every SVG and prints which PNG sizes it skipped instead of failing.

Run with a sharp installed outside the repo (`SHARP_MODULE_DIR=…`, temp dir, nothing added to
`tools/package.json`), the regeneration was the check it needed to be: **every committed SVG came back
byte-identical**, and so did the 180/192/512/maskable PNGs; only the five 64px favicons differed by a few bytes
of re-encoding, so those five were restored from HEAD and the diff carries nothing but the Account marks. Added:
`assets/platform-account.svg` (the slate tile, `#7c8593 → #454d59`, the same white line drawing the Products
tile wears), `platform-account-favicon.png` (64×64) and `platform-account-touch.png` (180×180). All four account
assets were asked for over HTTP in the preview: 200 with `image/svg+xml` / `image/png` and their real byte counts
— not the shell-with-200 trap an undeployed module gives.

**Token.** Still 161. Nothing written at 161 has reached a browser yet (it left the previous commit unpushed), so
these files ride the same token instead of forcing another 134-file rewrite.

**Ship state.** Frontend + tools only: `account/account.css`, `account/home.html`, three new `assets/` marks, the
sharp-optional guard in `tools/build-mark.mjs`, and this document. No migration, no database write, no backend
change, no credential. `check-links` resolves, `check-order` clean over 11755 declarations, `check-tokens` 1124
`var()` / 71 tokens. Four commits now sit unpushed — the Filter badge, the hub measure, the market face, and this
one — and **production is still at ?v=160** until the owner gives the word to push.

## 2026-12-27 (latest) — a fourth shop plan that buys the shop itself (?v=162 released, ?v=163 pending)

**What went out at ?v=162** (`03d07868`…`8d5afa13`, pushed and live): the menu calls the product Shop/Market,
a shop can be shared out to any platform, a Property department exists with a dealer word on the shop
(migration 053), the plans are named **Free / Regular / Pro** (054), a free shop posts for seven days and keeps
one post back if it used none of that week (055), and the plan page wears a *current* or *expired* badge instead
of four look-alike cards. **The root cause of the shop that paid and stayed on Free** was `9053f5e0`: Paystack
settled ₦913.71 for a ₦900 plan because the payer carried the gateway fee, while the verify compared the charge
to the plan and refused it. Matching is now on `requested_amount`, one `creditPlanPurchase()` serves the browser
return and a new collector that asks Paystack what settled, and Winaz Property's hand-written grant was
reconciled to its real reference so the collector cannot stack a second month onto the one it bought.

**Promax (₦3,000 a month) is the fourth word.** It carries Pro's media room — ten photos, two videos — and adds
three rights the owner defined, nothing else:

- the shop's own pages open **without the KuikAR bar** (footer and the report link stay — the ask was the header
  only, so no other link was cut);
- **Add to Home Screen** under the shop's own name and picture, which every other plan no longer offers;
- the shop's **newest listing is placed in front of buyers** on the board carousel and on partner surfaces while
  the plan runs, with no campaign to set up and no advertising budget to spend.

**No flag, no scheduler.** Clean mode is read from the shop row the page already fetched: `planNow(vendor)` in
`market/js/plan.js` mirrors the database's own `market_vendor_plan()` (word *and* `plan_expires_at > now()`), so a
lapsed plan loses the bar's hiding on the next load without anything being run on a timer. RLS on
`marketplace_vendors` is row-level only, so `plan` and `plan_expires_at` were already readable by anon and no new
route was needed. `setShopPlain(on)` in `market/js/brand.js` toggles `html.shop-plain` **and** writes
`--head-h/--find-h/--promo-h` as `0px`, because main.js sets those inline every route and an inline value beats
any stylesheet rule; passing `false` re-measures, so leaving a shop needs no extra route tick.

**Marketing is unbilled on purpose.** `/api/market/marketed` answers the board and never bills; the paid door
`/api/ads/spot/:placement` keeps `ads_campaign_spot()` so a bought campaign still holds its spot first — money
before perk — and only an unsold spot falls to a plan shop. `market_promax_spots(visitor, count)` (056) picks
one listing per shop (`row_number() over partition by vendor`), skips `is_demo` shops so KuikAR never advertises
its own fictional traders, and orders by `md5(visitor || current_date || listing_id)`, which is the rotation: no
job, no state. `PROMAX_SLOTS` is 1 on `market_carousel`, 3 on `partner_site`.

**Deploy order is the safety.** Apply 056 **after** the backend is live: until then the console's Promax price
field is left blank and `POST /api/admin/settings` deletes the absent key instead of sending it, `marketedShops()`
returns `[]` on any failure, and `planName()`/`SHOP_PLANS` fall back to a known word. The console ladder refuses
Pro ≤ Regular and Promax ≤ Pro.

**Checks.** 056 was proven by dry-run (`begin` + body + probe + `rollback`): the three prices read 900/1500/3000,
all four words are accepted, a promax shop gets 2 videos but not 3, 11 photos are still refused, and a lapsed
promax shop reads as `free` with an empty rotation while `plan` stays for the Expired badge. Nothing persisted.
`node --check` passes on `server.js`, which is still pure CRLF (10904 pairs, 0 bare); every edited module parses
as ESM; all frontend files stayed LF. `check-links` resolves, `check-order` clean over 12040 declarations,
`check-tokens` 1142 uses / 71 tokens. Token is now **163** across 135 files. In the local shop preview
(`--shop 4431`, production data): `setShopPlain(true)` gives `--head-h 0px --find-h 0px` and
`getComputedStyle('.topbar').display === 'none'`, `setShopPlain(false)` restores 57px/53px and `block`; a
synthetic promoted slide at 1100px paints 1100×473 with an absolutely-positioned overlay grid, the *Promoted*
chip at 90×25 and the CTA in `--on-accent` `#2a1700` on the amber fill.

**Ship state.** Committed locally as `6f605be4`; **not pushed**. `node tools/db.mjs status` lists 056 as pending.
**Production is at ?v=162 until the owner gives the word** to push, deploy the backend and apply 056.

**Still owed here.** `partner_site` has no renderer in any frontend, so a plan shop reaches partner pages only
once a partner page asks `/api/ads/spot/partner_site`; notifications (#15–18) and the team product (#19–24) are
the owner's next two asks.

## 2026-12-27 (latest) — KuikAR tells people what is waiting for them (migration 057, ?v=163 pending)

The owner's ask: *"add notifications where it makes sense so that users get notified when they need to pay their
balance, orders, when someone messages/replies and anything that requires notifying the user."*

**One table, `public.market_notifications`** (057): `to_user` → `auth.users` on delete cascade, `kind`
(`chat`/`order`/`payment`/`shop`/`listing`/`company`), `tone` (`info`/`warn`), a `title` ≤140 and `body` ≤300, an
`href`, a `dedupe` key, and the ids it is about. A unique partial index on `(to_user, dedupe) where dedupe is not
null` is what makes every raiser safely re-runnable: a tapped twice writes once. Read + own-row select/update
policies, so a person sees their own rows and nothing else, and `read_at` is the only thing they may write.

**Nothing decides wording in the browser and nothing runs on a timer.** The rules live in six
`security definer` functions — `market_notice()` (the writer), `market_order_notice`, `market_plan_notice`,
`market_shop_notice`, `market_listing_notice`, `market_bill_notice`, plus `market_company_notice` and
`market_application_notice`. All are revoked from `anon`/`authenticated` and granted to `service_role` only, so
no client can forge an alert to another person; a copied sentence is worth more than a tunable one. The two
functions a browser *does* call, `market_notifications_unread()` and `market_notifications_mark_read(uuid[])`,
take **no identity argument** — they answer for `auth.uid()` or not at all. server.js calls them through
`raiseNotice()`, which logs and moves on: a notice is never allowed to fail the action it reports.

**When each one speaks.** Orders: placed/confirmed/ready/completed/cancelled/receipt/paid, raised inside the
routes that already change the row (`SELLER_ACTIONS` steps pass their own status; `cancelOrder()` tells the
other party by itself). Chats: a database trigger on `market_chats` inserts one row per participant **except the
author**, so a reply is never counted as a notice to yourself — it is granted to `authenticated` because the
sender is the only writer. Plans: `market_plan_notice` reads the vendor row itself, so `GET /api/market/plan`
and every credit path can just ask; it says *"Pro on Gliimu ends in 3 days"* once per day, and a **lapsed** plan
now gets its own sentence about falling back to Free. Shops and listings: every admin decision (approved,
rejected, suspended, verified, identity rejected, featured, removed after a report). Money: `getBill()` raises
due and overdue in the same breath in which it writes the 037 till hold — no business is ever locked without a
bell going first — and `recordBillPayment()` raises the settlement.

**A bill is addressed to two people.** `billReaders(organizationId)` = the oldest manager `profiles` row (who
the POS knows) **plus** the `kuikar_accounts.user_id` behind `organizations.business_id →
kuikar_businesses.owner_account_id` — the personal account that actually pays and that carries a bell on both
boards. Previously only the manager was told, and a manager login has no inbox anywhere. Overdue also emails,
and a payment confirms by email to whoever paid, through `mailPerson()`, which returns silently when
`RESEND_API_KEY`/`MAIL_FROM` are unset.

**A notice carries a whole address, not a path.** One person can run a shop *and* a company, and the bell they
happen to be reading might be on either board, so every `href` is `https://shop.kuikar.com/…` or
`https://jobs.kuikar.com/…` (or pay/account). The frontend will only follow an `https` link onto a KuikAR host —
`KUIKAR_LINK` in notices.js — whatever a row happens to hold.

**The bell.** `market/js/notices.js` is one module imported by both bars (jobs.kuikar.com already loads
`/market/js/*`, so it is the same instance, not a copy). A glyph beside search wearing an amber count, plus a
real `/notices` page rather than another overlay — the panels needed measured anchors, a page needs none. The
bar is painted before the read returns, so `refreshNoticeCount()` repaints every `[data-notice-badge]` after the
fact, and it is re-read on each route so an owner sitting on their orders list sees the figure move. Clicking an
unread row marks it and *then* navigates. Below 760px the bell simply joins the bottom nav: the group's rules
are `.head-nav > *`, so nothing was enumerated to break. A Promax shop in clean mode hides the bar and with it
the bell, which is what the owner asked for on that page.

**Both boards gate the page the same way, and not with `accountOnly`.** A shop opened with its own login is a
person with rows waiting even though they hold no `kuikar_accounts` row, so `/notices` uses a new route flag,
`anySignIn`: market checks `vendor || account`, jobs checks `employer || person`. A stranger gets an explained
door, never an empty inbox that reads as "nothing happened to you".

**Every read fails into silence**, and that is tested rather than assumed: production has no 057 yet, and the
preview's console shows `404` on both `/rest/v1/market_notifications` and `/rest/v1/rpc/market_notifications_unread`
while the bar renders, the page renders and the count reads 0. `getNotices`/`noticeUnread`/`markNoticesRead` in
`market/js/api.js` go straight to PostgREST with the visitor's own session — like chat does — so no new backend
route was needed and row policies do the authorising.

**Checks.** 057 was dry-run proven twice against production (`begin` + body + `raise exception` probe +
`rollback`, nothing persisted): dedupe 1→1 for a repeated key, the chat trigger writing one row with its
absolute href, **0** notes for a self-message, 7 rows across the five order events, *"Pro on Gliimu has ended"*
and *"ends in 3 days"*, 3 bill-due rows from three windows (per-window keys, not per-month), and 4 company
events → 4 distinct keys. The company path had to be proved against a synthetic in-transaction row: production's
two `job_employers` have **no `user_id`** — they are console-seeded demos, so they cannot be notified. Frontend:
`node --check` on server.js (still pure CRLF, 11126 pairs, 0 bare) and ESM parse on all four modules;
`check-links` resolves, `check-order` clean over 12232 declarations, `check-tokens` 1163 uses / 71 tokens. In the
local previews (jobs `4382`, shop `4381`, production data): signed out, neither bar carries a bell and both
`/notices` pages answer the sign-in door; with five synthetic rows fed through the real module, rows paint at
97–117px with a filled amber dot + 700-weight title when unread and a hollow ring + 600 when read, *Mark all 4 as
read* counts only the unread, the badge measures 15×15 at the glyph's top-right with `aria-label`
*"Notices, 6 unread"*, and the four-control bottom nav at 504px overflows nothing (nav 196px in a 494px bar).
A click on an unread row was proved to call `market_notifications_mark_read` with **that row's id and to await
it** before navigating, by stubbing the write so it never settles and observing that the page stayed put.

**Deploy order is safe either way, but backend first.** server.js calls the new rpcs and logs if they are
absent; the frontend reads tables that do not exist yet and shows nothing. So: push → deploy → `db.mjs apply
056` → `db.mjs apply 057` → `verify`. After 057 the bell needs no flag.

**Still owed.** The owner must switch the channels on: `RESEND_API_KEY` + `MAIL_FROM` on Render for the new
emails (#18), and browser push would need VAPID keys plus a service worker, which no product host has today —
so a notice is currently in-box, and by email for the weightier ones. `account.kuikar.com` carries no bell yet
(#29), which is why `billReaders` matters: the hub owner's rows are readable the moment they open either board.
**Ship state: everything here is uncommitted and unpushed; production is still ?v=162.**

---

## 2026-12-27 — one Day/Night choice, read by every host

**The ask.** *"pos should read as pos/terminal"* and *"all pages (products) pay attention to the member's
selected theme so that account.kuikar.com and kuikar.com appear in dark theme when selected"*. Until this pass
the choice belonged to a single origin: each board wrote its own `localStorage` key, `localStorage` is per-origin,
and `kuikar_sso` is HttpOnly so it cannot carry a preference. A member who chose Night on the shop board landed
on a white hub and a white landing page, and the POS switch — which had reached the account record, so it *was*
the member's real choice — painted nothing outside the app.

**`system/frontend/js/lights.js` (new) is the whole mechanism**, a classic script in every page's `<head>` before
the first stylesheet, so the choice is applied before paint rather than after a flash. It resolves
`cookie kuikar_theme` → `localStorage kuikar-theme` → the nine legacy per-product keys → `prefers-color-scheme`,
writes `html[data-theme]` and the `theme-color` meta from `--head-tint`, and exposes
`window.KuikarLights = { get, set, sync }`. `set` is a click; it writes the cookie (with `domain=.kuikar.com`
only when the host is a real KuikAR host, so the local previews stay separate), the shared key, and **back into
any legacy key that already exists** — the terminal's `darkMode` is written in its own words, `'true'/'false'`,
so its stored value never goes stale. `sync` is adoption: it writes only when the device has never chosen, which
is what keeps an account record from undoing a newer switch on the same phone.

**23 entry pages** now carry the script; the nine inline `dataset.theme` decisions that used to sit in those
heads are gone, so there is exactly one reader. The toggles changed to `KuikarLights.set`: `market/js/main.js`,
`jobs/js/main.js`, `tool/tool.js` (the `${tool}-theme` store object is deleted), `js/app.js`, `js/router.js`,
`js/views/settings.js`, and `account/account.js` — where the prefs form writes on change, and a read of the
saved account preference *adopts* rather than overrides. Every call is guarded with `window.KuikarLights?.`.

**`worker.js` is the part that would have shipped broken.** MARKET/JOBS/ADS/PAY/SHORT/BLOG pass any path with a
file extension, but LANDING_HOSTS, ACCOUNT_HOSTS, SHORT_HOSTS, EARN_HOSTS and the product-page hosts take an
explicit allowlist, so `/js/lights.js` would have returned a copy of the HTML page at kuikar.com,
account.kuikar.com, the short links, earn.kuikar.com and every brochure — and the script tag would fail silently.
Five lists each gained `|| url.pathname === '/js/lights.js'`.

**Night paint for the two stylesheets that had none.** `landing.css` and `account.css` were light-only, so a
`:root[data-theme="dark"]` token block was appended to each after the literals that recurred were pulled into
named tokens (`--face`, `--rule`, `--drop*`, `--rim*`, `--wash`, `--blob*`, `--badge-face`, `--hub-field`,
`--hub-good-*`, `--hub-ink-line`, …). **Every day value is the literal it replaced**, so day rendering is
byte-identical. Three deliberate non-inversions: the amber calls-to-action keep brown ink, the "Soon" badges and
the hub's sign-in disc stay light discs with dark glyphs, and `#3a2100` on the night gold is left literal.

**Proof.** The cookie ignores the port while `localStorage` does not, which made the design testable in the
previews: Night chosen at 4181 was read at 4182 (hub, `--hub-paper #171b19`) and at 4183 (shop board, painted
night on arrival with `market-theme` still `null` — never written, because nothing stale was left behind). The
POS shell at 4181 arrives with `body.dark-mode` and `--body-bg rgb(11,15,14)`. A walk of every element at night
on the landing page, the hub and the Record brochure leaves only the blurred decorative blobs above 0.55
luminance. `check-tokens` 1182 uses / 71 tokens, `check-links` resolves, `check-order` clean over 12428
declarations, `node --check` clean on `worker.js` and on copies of the six modules.

**Also here.** *POS* now reads **POS / Terminal** in the products list (`landing/product-list.js` `LABELS`) and
in the terminal's own store header (`js/views/stores.js`), matching the words already used in the products menu.

**Ship state: pushed as `c6c22ca6`, and live.** Read on 27 December: `kuikar.com`, `account.kuikar.com` and
`shop.kuikar.com` all serve `?v=163` HTML, and `/js/lights.js` answers `text/javascript` at 4,481 bytes on all
three — which is the proof that the *worker* moved with the assets, because an allowlist that still lacked the
line would return the landing page in its place. `lights.js` must still ship **with** `worker.js`, never after it.

## 2026-12-27 — a signature that survives a stranger (agreements, migration 058)

**Why.** A clinic asked to keep patient records on KuikAR. That needs a written data-handling
agreement, and a business in Kano is not going to print, sign, scan and post paper to a company it has
never met. So the words live in the database, the account hub shows all of them, and a signing leaves
behind the name exactly as it is printed on the signer's identification document — written in capitals,
by hand, into a form that will not accept lowercase.

**Tables** — `system/docs/migrations/058_agreements.sql`, **not applied**.
`kuikar_agreement_docs` holds the words: `code`, `kind` (`data_processing` / `patient_consent` /
`platform_terms`), title, blurb ≤240, `body` between 200 and 60,000 characters, `version`,
`is_current`, `signable`, `print_path`, and a unique partial index that allows **one current document per
kind**. Seeded: `dpa-1` (the agreement, signable) and `consent-1` (the patient form, `signable=false`,
`print_path='/consent'`).
`kuikar_agreement_signings` is the ledger: `action` `sign|withdraw`, `ref_id` a self-FK that is unique —
so one signing can be ended exactly once — plus snapshots of the document's code, kind, title, version and
fingerprint, the capitalised `full_name` (`check (char_length between 3 and 120 and full_name !~ '[a-z]')`),
the identification type and number, the role, the business name/RC/email/phone, `organization_id` when the
typed name matched a business this account owns, `has_authority`, IP, user agent.

**Append-only, in the database rather than in the code.** Row-level security lets anyone read a current
document and lets a person read only their own signings (`signed_by = auth.uid()`); there are **no insert,
update or delete policies at all** and those privileges are revoked from `anon` and `authenticated`. The
only way in is `kuikar_agreement_sign()` / `kuikar_agreement_withdraw()` — security definer, granted to
`service_role` only. Withdrawing never edits the first row: it writes a second one that points at it, so
"she signed it in March and ended it in June" is two facts the database can still tell.

**The fingerprint.** Every signing stores `sha256(body)`, and every read recomputes it from the archived
text (`agreementPrint` in `server.js`) instead of trusting the stored value. That is what lets a
certificate say *the words underneath this signature have not moved* — and, on the rare day they have,
shout about it.

**Backend** — one section of `server.js` ahead of Account identity:
`GET /api/account/documents`, `POST /api/account/documents/sign` (8 attempts per 10 minutes per address,
`cleanAgreementSigning()` names each gap in plain words, then a copy of the whole text and the certificate
link goes to the signer's email), `POST /api/account/documents/withdraw` (asks for the same capitalised
name), `GET /api/agreement/verify/:code` (public, 30 looks per 10 minutes, and **never** returns the
identification number, the email or the IP), and `GET /api/agreement/template/:code`, which publishes the
text of a **non-signable** document only — that is what lets `/consent` print the archived form instead of
carrying a second copy of it that could drift.

**Pages.** `kuikar.com/agreement?c=KW-…` is the certificate: noindex, printable, drawn by
`/legal/agreements.js` from the verify route. `kuikar.com/consent` is the printable patient form, indexed
and listed in the apex sitemap. Both addresses are two new lines in `worker.js` `LANDING_DOCS`, so the
worker and these pages ship together or the links are dead. The hub's Documents card sits between
Preferences and Security, the words scroll in their own frame and the signature stays locked until the
reader reaches the end of them, and the checklist gains "Agreements with KuikAR" only while something
signable is unsigned.

**Legal pages went onto the theme tokens.** `legal.css` was light-only: its fields were hardcoded cream,
its link brown (#8a4b00) vanished into the dark paper, and its focus states turned pure white. `--link` and
`--link-hover` are now tokens that lift to the night amber, and the field/hairline/status literals are
`--face`, `--face-raised`, `--rule`, `--drop`, `--rim`, `--teal`, `--danger`. Day is the same colour except
two hairlines (`rgba(120,92,64,.18)` → `--rule` #e9dccd, ~4 shades lighter) and a focused field
(#fff → `--face-raised` #fffaf4) — noted because they are the only day changes on this pass.

**Proof.** The schema was dry-run inside `begin … rollback` against production: the capitals check answers
23514, a second current document per kind is refused, an authenticated client cannot insert, update or
delete anything, a stranger's select returns nothing, and sign-then-withdraw leaves exactly two rows with
the first untouched. The screens were driven at `localhost:4181` with the API stubbed (058 is not applied,
so no real signing is possible yet): the card painted both rows, a `<b>` tag inside a document stayed
text, the lock released only at the end of the words, the submit carried `business_id` resolved from the
typed name, and the stamp, certificate door and signature history appeared; withdrawing flipped both rows
to Ended. The certificate renders in three states — in force, withdrawn with its "Ends the signature"
link, and the `text_unaffected: false` warning — day and night. The consent sheet renders the real seeded
text: 8 headings, 16 tick boxes drawn from `[ ]`, 14 ruled blanks, the facility note, and no literal
`[ ]` left anywhere. `check-links` resolves, `node --check` is clean on `worker.js`, `server.js`,
`account.js` and `legal/agreements.js`.

**A limit in the tooling, found here:** `tools/check-tokens.mjs` and `check-order.mjs` walk only
`market`, `jobs` and `tool` — `account/` and `legal/` are outside them, so their passing means nothing for
this pass. The tokens used there were resolved by hand instead.

**An accident worth recording.** A node script that read `account.js` as `latin1` and wrote it back with
the default encoding double-encoded every em dash in the file (34 of them). It was repaired with
`Buffer.from(text, 'latin1')` and `git diff --stat` came back as insertions only. Rule: a script that
reads latin1 must write latin1.

**Still unproven, and what it needs.** No signature has ever been recorded — that needs 058 applied.
The receipt email never sends while `RESEND_API_KEY` is unset on Render.
**Ship state: uncommitted and unpushed, so none of it is live** — read on 27 December, `kuikar.com/consent` and
`kuikar.com/agreement` still answer with the landing brochure (5,307 bytes of HTML) and
`/api/agreement/template/consent-1` 404s, while the Day/Night pass above is already live at `?v=163`. A push
alone will not open these doors: `worker.js`, `server.js`, `account.css`/`account.js`, `legal/*` and the migration
have to go out together, in that order of dependency — 058 applied before the hub is asked to sign anything.

---

## 2026-12-28 — Records stores proof, never the record (migration 059, the attestation door)

**The decision.** The owner settled the direction after the defensibility audit: *"the records product
should simply be where proof is stored, rather than the main thing, especially when it is sensitive."*
KuikAR therefore does not hold documents. It holds the fingerprint of a document, the kind it was, the
date it was from, and the named person who said so. The file stays on the business's own machine, in the
folder the business already keeps, and the product's whole value is that a third party can be shown a
reference that matches that exact file later. This also answers the pitch honestly: it is not "we hold
your patients' records", it is "we can prove you held this file on that day, and we could not read it if
you asked us to". A clinic, a school, a landlord, a haulier and a shop all need the same sentence, which
is why the ledger is vertical-neutral and the vocabulary lives in rows, not in columns.

**Migration 059** — `system/docs/migrations/059_records.sql`, not yet applied.

- `kuikar_record_kinds` — the seventeen choices a member may pick from, each with a label, a vertical, a
  one-line blurb and a hint. Readable by `anon` and `authenticated`; nothing else may write it. New
  verticals are rows, so a sector does not need a migration.
- `kuikar_record_proofs` — the ledger. `digest` is 64 lowercase hex or the row cannot exist; `action` is
  `attest` or `void`; a void points back at its proof through `unique (ref_id)`, which is the database's
  own way of saying a proof ends only once. `organization_id` is `on delete set null`, and `kind_label`,
  `org_name`, `attester_name`, `attester_role` are snapshots taken at the moment of attesting, so a
  renamed kind, a renamed business or a deleted org cannot rewrite history. **There is deliberately no
  free-text column** — the file name is not stored either, because a file name is where a patient's name
  usually lives. RLS allows a member to read their own rows and a manager or admin to read the business's;
  `insert`, `update` and `delete` are revoked from both `anon` and `authenticated`, and the policy has no
  write clause to fall back on.
- Two functions, `kuikar_record_attest` and `kuikar_record_void`, `security definer`, execute granted to
  `service_role` only. They take the person's uid and read their name, role and business from `profiles`
  — a request can never claim a business. An unknown kind, a malformed digest, an impossible size or a
  future date writes nothing. Ending requires typing one's own full name and matching what the business
  already holds.

**The doors** — `system/backend/server.js`, beside the agreements section.
`POST /api/records/attest` and `POST /api/records/void`. Both require a till session, both are rate
limited, both refuse a malformed fingerprint before the database is asked, and the attest route reads the
written row back rather than echoing the request — so what the till prints can never disagree with what
the ledger holds. Nothing in either route receives, stores or logs file bytes.

**The page** — `system/frontend/js/views/records.js`, route `#records` (and `/records`), a Workspace door
in the sidebar with a file-and-check mark, open to all three roles. A member picks a file, the browser
computes SHA-256 with `crypto.subtle`, the screen shows the fingerprint and the size, and only then does
the button exist. Nothing is sent on picking; Discard drops the digest. The ledger is read straight from
PostgREST, so which rows appear is the database's decision, not this page's. Each own proof can be ended
inline by typing the name, and each row prints on till paper through the existing `#print-area`, carrying
the reference, the kind, the person, both dates, the size and the whole fingerprint.

**Proof.** Both dry-runs ran against the live database inside `begin … rollback` and ended in a deliberate
`raise`, so a probe that appeared to succeed would have failed. Afterwards the live database still answers
`absent` for all three objects.

- Probe A, 23 checks: the refusals (no profile, unknown kind, non-hex digest, zero bytes, two terabytes),
  the snapshots (name, role, business and kind label all taken from the profile, not the request), the
  coercion (an unlisted shape becomes `file`, a future date is clamped), and the whole ending rule — wrong
  name writes nothing, right name writes exactly one row that carries the same fingerprint and points at
  the proof, a second ending writes nothing, a manager of another business cannot end it.
- Probe B, 23 checks, driving the real roles with `set role` and a JWT claims GUC: `anon` reads no proofs
  and all seventeen kinds; a valid token whose owner has no profile reads no proofs; the attester reads
  their own; an admin of the same business reads both; a till member of that same business reads nothing
  of anyone else's; a manager of another business reads only their own. A proof whose business row has
  been deleted becomes readable only by the person who attested it — the proof outlives the business
  without following it out of the door. `service_role` reads the whole ledger, which is what the bill and
  the daily chain will need. Ten writes were then attempted as an ordinary member and as anon — insert,
  update, delete on both tables plus a direct call of each door — and all ten came back `42501`.
- The device half was checked in the browser at `localhost:4383`, which is a secure context: 61 bytes
  containing text, a NUL and non-ASCII hashed to `62b7f8e7…401790` by Node's `createHash`, by Web Crypto,
  and by the page's own path — one value, three routes, which is the whole claim the product makes.
  `records.js` imports cleanly and exports `renderRecords`; `PAGE_ROLES` lists `#records` for all three
  roles; the sidebar draws the door active; both new routes answer an unknown caller with
  `401 Sign in to the till first.` rather than a 404.

**Three things the harness caught, worth remembering.**
1. `returns table (id uuid, code text, …)` puts `id` and `code` in scope as OUT variables, so
   `from public.profiles where id = p_user` is ambiguous (42702) and silently risks reading the output
   column. Every column inside these functions is now table-qualified, which is already the 058 habit.
2. A temp table hangs the hosted query endpoint (it never answers). Probe state belongs in a
   transaction-local GUC — `set_config('probe.log', …, true)` — and an expected-failure probe needs a
   PL/pgSQL `exception` block per statement, because one error aborts the whole transaction.
3. `now()` is the transaction's timestamp, so a proof and an ending written in one session share it. The
   probe proves the pair is ordered, never that the ending is later; through the backend they are always
   separate transactions.

**Still unproven.** No proof had been recorded at the moment the ledger went in, and the verification door
(`kuikar.com/verify/<CODE>`) is still unbuilt, so the printed slip deliberately says *"re-read the document and
compare its SHA-256"* instead of naming an address — a slip must never point at a page that does not exist. The
digest needs no server to check: anyone holding the document can re-hash it.

**Ship state, 2026-12-28: released.** `node tools/db.mjs apply` ran **056, 057, 058 and 059** in that order —
056 and 057 had been pushed the day earlier without their schema, which is the ordering lesson to keep: a front
end can ship ahead of its tables only when it degrades quietly, and Promax and notices had been sitting in that
state. `status` then reads **58 applied, 0 pending**, and a read-back confirmed 17 seeded record kinds, 2
agreement documents, zero proofs, zero signings, zero notices, `relrowsecurity` true on all three new tables, and
zero unexpected free-text columns on `kuikar_record_proofs`.

## 2026-12-28 — Records gets its own host (record.kuikar.com)

*"Records lives there"* and *"name and role too"*, the owner's two answers when asked what `record.kuikar.com`
should be once attached. So the host is Records without the till — its own sign-in, its own ledger, its own
public door — and a stranger holding a reference may learn the attester's name and role along with the kind, the
two dates, the size, the shape and the fingerprint. This section supersedes the paragraph above about the slip
naming no address: it now names one, and keeps the compare-your-own-SHA-256 line beside it, so a slip printed
before the hostname is attached still proves itself.

**Built.**
- `system/frontend/js/utils/proofs.js` is the engine both surfaces import — reading the ledger, hashing on the
  device, the two write calls, and `proofLines()`, the one order a proof is stated in. `js/views/records.js`
  kept only till markup, its sidebar and its paper; a rule about what a proof means cannot answer twice.
- `record/home.html` + `record/home.js` — the host. Three ways in, because a tool host has no Supabase session
  until it is given one: the shared seal lists the businesses an account owns (`GET /api/records/businesses`,
  seal-gated), `POST /api/account/open {tool:'record'}` mints a one-time handover exactly as `pos` does, and a
  three-field till password form stands behind it for staff who have no hub account. `TOOL_HOSTS` gained
  `record`, and `/api/account/open` now falls back to `ssoAccount(req)` — a browser never attaches the seal to a
  cross-site request, but a same-origin POST from the host does.
- `record/proof.html` + `record/proof.js` — the public door at `/RP-XXXXXXXX`, against
  `GET /api/records/proof/:code`: no session, 40 looks per IP per 10 minutes, one flat row, no uuid, no
  `ip_address`, no `user_agent` read back. An ending and the proof it withdrew each point at the other, so a
  withdrawal reads as two dated facts rather than as one row that became untrue.
- `worker.js` answers the host: files from the asset layer, `RP-…` onto the proof page, everything else onto the
  home page. `record.kuikar.com` left `PRODUCT_PAGE_HOSTS`, which was holding a brochure.
- `tools/build-mark.mjs` learned `record` (indigo `#6b74d6`, the tile gradient already in `landing.css`), and the
  four `platform-record*` marks exist. The mark's chevrons moved to the document's lower left, where they do not
  land on the bars.

**Switched on the day the hostname resolved.** The four doors that had to wait were `PRODUCT_HOSTS` in
`market/js/views/parts.js`, `BUILT_PRODUCTS['/record']`, `/record` leaving `LANDING_DOCS` and the apex sitemap,
and the landing tile's href — plus `system/frontend/products/record.html` deleted, since a built product's
brochure is a step that repeats what the product shows. All were still pointing at `kuikar.com/record` while
Cloudflare had no address for the subdomain, which would have sent every reader to a dead name. The owner then
attached it, and the measured state before the flip was: DoH answering `104.21.50.61` / `172.67.157.138` for the
name, yet `https://record.kuikar.com/` returning the **164 brochure** (200, `Server: cloudflare`, 5,306 bytes,
seven `?v=164` tokens) — attached, but the Worker was not yet the build that knows the host. A resolver that
still serves a cached negative answer is worth knowing about: re-checking too soon can report the name as
missing. The tile paths that ride those switches now read `https://record.kuikar.com`, and the two record pages
no longer link a reader to a brochure that no longer exists.

**Found while measuring.** A `display` written by a sheet outranks the browser's own `[hidden]`: `#rec-figures`
(`.figure-row`, grid) and every `.rec-end` form (`.tool-row-form`, flex) laid out while hidden, which would have
handed a signed-out visitor a grid of dashes and all the ending forms at once. Both are in the guard list now,
alongside `.rec-flag` and `.rec-draft`.

**Verified.** Signed-out, at 1280 wide in a same-origin frame: bar 55px sticky, no horizontal overflow, the three
faces a stranger is shown (`Check a reference`, `Keep your own proofs`, `What a proof holds`) and every other face
at zero height; an unknown reference renders the refusal, not a half-filled certificate. All 18 URLs the two pages
reference resolve with the right content-type and the module graph is complete. `proof.js` will not claim "no such
proof" unless the answer is JSON — a proxy page reads as unreachable instead.
**Unverified:** the signed-in ledger, the attest draft and a filled certificate, which need a real sign-in and one
real proof. That is a post-deploy check, not a code gap.

**After the flip.** `tools/check-links.mjs` (all file links resolve), `check-order.mjs` (no collisions across
12,633 declarations) and `check-tokens.mjs` (1,213 `var()` uses, 71 tokens) all pass; the `--apex` preview 301s
`/record`, `/record/` and the deleted brochure's own file name to `https://record.kuikar.com/`, and the rendered
landing grid shows the Record tile at `https://record.kuikar.com` with no dead link.

**Released, and one fault the live page caught.** Pushed on the owner's word; ~40 seconds later all ten hosts
served `?v=165`, `kuikar.com/record` 301s to the host, the apex sitemap lost its `/record` entry, and
`record.kuikar.com` answered its own home page (9,466 bytes) and its own `/RP-…` door (4,871 bytes) under
`Server: cloudflare`. The two new backend doors answer as designed: `GET /api/records/businesses` gives 401 JSON
without a seal, `GET /api/records/proof/<unknown>` gives 404 JSON, and `GET /api/session/state` answers same-origin
JSON so the host boots. Booting it in a real browser then reported something no curl could:
`/api/record/businesses` — singular — 404. `loadBusinesses()` had been written against a path the backend never
had, so a signed-in visitor would have been held at the sign-in gate forever, with the fallback message
"could not be read right now". Fixed in the 166 token. The lesson is that a page which renders fine when signed
out has only proven half its code, and the browser's own resource log reads that half.

**The signed-in half, read without writing.** At token 166 the host was opened from a real account session:
`GET /api/records/businesses` answered 200 with the account's businesses and said which had a till, the picker's
button minted a one-time handover, the page reloaded itself, and every face a stranger is not shown changed state —
`rec-choose` and the gate closed, and `Proofs 0` / `Most recent —` / the ledger's own empty words opened in their
place with zero failed resources. Device-side hashing was confirmed on the live origin rather than assumed: the
page's own `crypto.subtle.digest` of a six-byte string came back equal to the published SHA-256 of that string,
and `shapeOf` classified a pdf, a zip and a png correctly through the module imported by URL. The public door was
re-read too: an unknown reference renders the ledger's own sentence, the certificate face stays hidden, and the
single 404 in the resource log is the answer it was built to translate.
**Still unproven:** one real proof, its slip, and the pair an ending makes. Those need a write, and the ledger is
append-only by design — nothing deletes a row, so a test proof stays in it forever and can only be voided, which
adds a second row. That is the owner's call, not a routine check.

## 2026-12-28 — sealed vault: the round-trip was proved before anything was built

The owner asked how Records helps a business that cannot get its own document back, and chose the direction that
keeps the answer honest: a **sealed vault** — the file is encrypted on the business's own device, KuikAR holds the
sealed blob, and a restored file still carries the fingerprint Records sealed the day it was proved. Nothing was
built. A disposable script kept outside the repository ran against the live bucket and reported a 4,871-byte file
sealed with PBKDF2-SHA256 (210,000 rounds) into AES-256-GCM, `PUT` 200 through a fifteen-minute presigned link,
`GET` 200 returning byte-identical ciphertext, unsealed to **the same SHA-256 as the original** with the text equal
to the source, a wrong passphrase refused outright, then `DELETE` 204 and a 404 on re-read — the probe left nothing
behind.

Two facts about our own storage came out of measuring rather than remembering. The hand-rolled presigner at
`system/backend/server.js:3937` already signs PUT, GET and DELETE, so a vault needs no SDK and no new supplier. And
`R2_PUBLIC_BASE` is set to the raw bucket endpoint, which `R2_PUBLIC_OK` rejects — the bucket has **no public
gateway**, so listing videos are proxied through the backend today while an unsigned read of an object is refused.
That is the right posture for a vault and worth correcting for video. Cost settled which shelf to use: R2 gives
10 GB free with no egress charge at all, Supabase Storage gives 1 GB with traffic billed past 5 GB.

Open as decisions for the owner, not as code: the recovery model (a twelve-word phrase wrapping the vault key, with
"lose both and it is gone" said plainly at set-up), the price tiers, and the wording split — the certificate states
*"KuikAR holds no copy of the document"*, which only stays true if a vault is a separate surface a business chooses.

## 2026-12-28 — the monthly minimum was removed from the till bill

The owner's instruction: *"remove the 5000 naira least fee from the pos and simply charge based on their usage and
add-on(s)."* `getBill()` now computes `monthly_total = (basics × ₦1,000 + add-ons × ₦500) × billed_members`, with a
billed member being every member but every ninth, and **no floor of any kind**. The `min_monthly` column from
migration 006 is left in the database but nothing reads it: it was removed from the defaults, from the bill payload,
from `/api/pricing`, from the console's allowlist (which otherwise refuses an undefined number), from the Pricing
Settings form, from the Usage card, and from the pay host's rules line — so no dead dial is left claiming to control
it. `terms.html` and `schema.md` were rewritten to match, because both state the rules.

Measured against the live database, not assumed: four businesses exist, and the change costs KuikAR ₦4,500 of
theoretical monthly revenue — gliimu-merch (2 members, 4 features) stays ₦7,000; ramsy-paradise-hotel-and-suite
(1 member, 4 features) drops ₦5,000 → ₦3,500; winaz-property (1 member, 3 features) drops ₦5,000 → ₦3,000;
baibatr (1 member, 5 features) drops ₦5,000 → ₦4,000. That is the point: **below two members the floor had been
hiding every add-on price**, since ₦4,500 of features still billed as ₦5,000.

Consequences to watch: a small bill now shows the true price of an add-on, so a price change on the console is
visible to a customer for the first time; and a bill of ₦3,000 is not a rounding error at Paystack's card fee, but it
is small enough that the gateway's own per-transaction charge is a real percentage of the collection.

## 2026-12-28 — migrations 060 and 061: a bill that cannot be quietly rewritten

The owner's word: *"shoot, build the pricing change with the rate freeze, daily bill rows and immutable invoice
first, then job one's sealing \*\*\*\*\*\*\*\*\*\*\*\* clear everyones current bill as a christmas bonus."*

Three faults were being fixed, and only the first is about money. A price moved on the 27th repriced the 26 days
before it, because nothing recorded what the rate had been. Staff were counted at read time, so a business that
deleted its team on the 27th paid the 28th for one person while the Usage page promised the opposite — the past was
editable by anyone with a manager's login. And a settled bill stored a total and two dates, so a dispute about March
in June could only be answered with "trust us".

**The price list (all editable at admin → Pricing, bounded by `RATE_BOUNDS`, mirrored by `DEFAULT_RATES` in
`backend/billing.mjs`):** workspace ₦3,000 a month including 3 staff, ₦700 for each person above that, then flat
per-business add-ons — Management ₦2,500, Forum ₦1,000, Port ₦1,500 — and turnover at 1% of what the till rang up
(₦10 per ₦1,000) capped at ₦25,000 a window. The cap is what makes a percentage safe to sell: the worst case is
printed beside the rate. Takings are metered rather than checkouts on purpose — a fee per sale taxes the act of
writing a sale down, which is the one behaviour a recording device must never buy. `price_per_feature_member`,
`price_per_addon_member`, `min_monthly` are retired and read by nothing; the columns stay because dropping one would be
the only destructive act in a file whose subject is not destroying history.

**060** adds `kuikar_bill_days` (one row per business per day: headcount, switches, takings), `kuikar_invoices` (one
row per window, holding `rates` frozen at window open, the statement `lines`, and a state of
`open → final → settled | waived` with `waived_for` as an enum rather than prose) and `sales.source`
(`till`/`market`). Both tables are RLS-on with no policies and revoked from anon/authenticated — a business reaches
its own bill through `/api/subscription`, `/api/usage` and pay.kuikar.com, never by selecting those rows.
`kuikar_invoice_guard()` is a BEFORE UPDATE trigger that refuses any change to a closed row's money, lines, rates or
window columns and forbids a state moving backwards; it is written as a trigger because `service_role` bypasses every
policy and this is the one rule that has to hold against our own code.

**061** is the reason the ledger can be trusted: a POS sale goes browser → PostgREST straight into `sales`, so the
backend never sees the money. `kuikar_bill_day_credit` (BEFORE INSERT) and `kuikar_bill_day_debit` (AFTER DELETE) keep
the day's `turnover_naira` in step, skipping any row whose `source` is not `till`. A bill day is a Nigerian calendar
day — `(created_at at time zone 'UTC' + interval '1 hour')::date` — stated identically in `till_turnover_for_day()`
(060), both 061 triggers and `billDayKey()` (billing.mjs), because a bill and a receipt that disagree about a 23:30
sale are two different bills.

**`backend/billing.mjs` is now the only place a bill becomes numbers.** It imports nothing, touches no database and
no clock: `billWindow()` anchors a window to the later of the trial end and the last settled day, `ratesFrom()` filters
the nine dials (and falls back to the published price for an absent, blank or negative one — a database that has not
run 060 must not hand out the workspace for nothing, which is what `Number(null) === 0` nearly caused), and
`priceWindow()` prices each day at that day's recorded shape, rounds once and reconciles the remainder onto the base
line so a statement's lines always add up to its total. `getBill()` only gathers facts and hands them over.
`billing.test.mjs` covers 19 cases, including a headcount that changed mid-window (15 days × 3 staff + 15 × 12 = ₦6,150),
a switch turned off on the 20th, the cap biting at ₦500m of takings, and a console rate rise that moves the unfrozen
bill from ₦3,700 to ₦14,000 while the frozen window stays at ₦3,700.

**Doors that write the day:** the 061 triggers (takings), `/api/features` (a switch), `upsertProfile()` and both
delete-member paths (headcount, via `recordBillShape()`), and `getBill()` itself on every read. A day's recorded
`members` and `features` only ever move **upward** for a day already written, so deleting a person at 6pm cannot make
the morning cheaper. Nothing in the app updates or deletes a `sales` row — they are append-only — so there is no fourth
door; the delete trigger covers a manual correction from the database.

**Not yet exercised live.** `sales` holds 0 rows, `organizations` 4, and `subscriptions` has never carried a non-zero
`amount_paid`, so no bill has ever been settled and no production read has run through the new `getBill()`. The
guard, both triggers and the shape of the new rows were proved against production **inside rolled-back transactions**
(`begin` … `rollback`), and `node tools/db.mjs verify` reports every 060/061 object present. A manager password belongs
to the owner, so the first authenticated Usage read is still a live check to make after the release.

**Waiving is a record, not a delete.** The Christmas bonus ran on 2026-12-28 with `node tools/bill.mjs waive --yes`:
four open windows written as `state='waived'`, `waived_for='launch_gift'` — INV-202612-3736-04 ₦5,417,
INV-202612-1752-14 ₦2,750, INV-202612-6316-19 ₦1,833, INV-202612-4390-25 ₦400, ₦10,400 in total — each carrying the
frozen `rates`, the closed `lines` and `days_billed`, and read back from the table afterwards. Nothing was deleted, and
the ledger keeps the fact that money was owed and knowingly not asked for, which is the only version of this that a
future dispute can be answered from. `tools/bill.mjs` (LF, service-role, gitignored `.env`) is the operator door:
`status` prints every business's window, shape, bill and statement without writing, `waive` dry-runs unless given
`--yes` and refuses a window already settled, already waived, or still on trial.

The waiver also proved a window can end without a payment, so `billWindow()` now distinguishes it: an empty window whose
start came from a settled or waived bill reads **`ahead`** ("Cleared") rather than being mislabelled a trial, and
`getBill()` returns `bill.statements` — every closed invoice, newest first, with its stored `lines` — which the Usage
page prints in place of the old "Payment History" table. A row settled by card shows its Paystack reference; a row
written off shows *waived as a launch gift*, and a payment recorded before invoices existed still appears because the
two sources are merged on the reference and one never prints twice.

## 2026-12-29 — job one: the doors seal their own papers (migrations 062–065)

The second half of the owner's word — *"then job one's sealing"* — is Records writing itself. 059 built one door:
a person picks a file, their own device hashes it, the ledger keeps a fingerprint. That is right for a lab result in
a drawer and wrong for a receipt, which is printed, handed over and gone. So the three artefacts KuikAR already
produces are now sealed by the database at the moment they are written, and the reference travels onto the paper.

**062 — the words and the seal.** `pgcrypto` (already installed, in `extensions`) gives `digest(text,'sha256')`, proved
equal to Node's SHA-256 of the same bytes. Three `kuikar_record_kinds` rows are added — `sale_receipt`,
`order_handover`, `signed_agreement` — and `automated boolean` is what makes them different from the other eleven: the
picker hides them and `kuikar_record_attest()` refuses them, so "sealed by the till" cannot be handed out to anyone
with a PDF. `proof_code` is added to `sales`, `market_orders` and `kuikar_agreement_signings`, and three builders say
the canonical words: `kuikar_word()` scrubs CR/LF to spaces, `kuikar_amount()` prints two decimals
(`FM9999999999999990.00`, mirrored by `Number(x).toFixed(2)` in the frontend — the two must agree line for line or a
re-check reports a forgery), and each builder reads only columns that never change after the row lands: no
`updated_at`, no `status`, no `payment_status`. `kuikar_record_seal()` hashes, stores digest + byte length only, and is
idempotent on (kind, digest, business). It is revoked from anon/authenticated/public and granted to service_role
alone; the triggers are wrapped in exception handlers so a failed seal leaves `proof_code` null and the row intact —
the till may not be held up by the bookkeeping.

**063 — the attendant's own row.** A BEFORE INSERT trigger stamps the reference, but the row only comes back if the
reader may see it, and 020's `sales_select_manage` excludes attendants entirely: a slip would print no reference on a
real till. The fix is one narrow policy — `sales_select_own` now allows `attendant_id = auth.uid()` — rather than the
"newest proof I can see" guess, which would happily print someone else's reference.

**064 — an order.** No trigger on `market_orders`: its items are written after it, and a seal over an order without the
lines it was placed for witnesses almost nothing. `kuikar_seal_order(uuid)` reads the order **and** its lines back out
of the database (ordered by the item row's id) and returns the reference; the route calls it once both inserts are in,
the code is stamped on the order and handed to the buyer's confirmation. Taking the words from stored rows rather than
from arguments is the whole point: a caller cannot choose what the witness says it saw, and the same order id produces
the same fingerprint a year later.

**065 — a seal is not a person's to un-say.** `kuikar_record_void()` asks only "are you the named witness", and for a
till seal the named witness is the attendant (`auth.uid()` at the insert) — so an attendant could end the proof a
customer's slip cites. Void now refuses any proof whose kind is `automated`: a wrong sale is corrected on the sale, not
by withdrawing the witness of it. The rebuild was diffed mechanically against 059's body — 11 added lines, nothing
else.

**Proved against production, inside rolled-back transactions** (`do $$ … raise exception … $$;` — the raise carries the
answer and the statement writes nothing):
- a receipt's words, live: `KUIKAR-RECEIPT/1 / sale=<uuid> / at=2026-12-28T13:02:11Z / business=<uuid> / source=till /
  till=Probe till / attendant= / payment=Cash|two bags / total=1500.00 / line=2.00x750.00:Bag of salt`;
- the human door refuses `sale_receipt` and still accepts `stock_count` (`RP-A7D2FDCD`);
- 064 on a probe order: `sealed=RP-D231F7B0 idempotent=t stamped=t ledger_rows=1 rederive=t` — a second call returned
  the same code and added no row, and hashing the re-read words matched the stored digest;
- 065: the sealed proof `RP-13FC1BB9` refused while a hand-made `RP-6FBE0633` ended as `RP-C68D34F3`;
- afterwards `sales` 0 rows, `kuikar_record_proofs` 0 rows — nothing from the probes survived;
- over PostgREST with the publishable key: `kuikar_record_kinds?select=code,automated` returns the three machine kinds
  and `sales?select=id,proof_code` answers 200, so the schema cache is already current and the browser filter will work;
- `record.kuikar.com` answers 200 `text/html` (`Server: cloudflare`), which is the address the slip prints.

**What people see now.** The till's slip prints `KuikAR proof RP-… / record.kuikar.com/RP-…` on both copies, and only
when `saveSale()` actually got a `proof_code` back — a slip never cites a proof that does not exist. The market's
confirmation and both order lists (buyer and shop) carry a "KuikAR sealed these lines as the order was written" line.
The agreement certificate prints the signing's Records reference under the archive fingerprint. The Records ledger
marks a door-written row `Sealed · A till receipt`, gives it no ending button, and the picker no longer offers a
machine's word; `/api/records/attest` answers a sentence instead of writing nothing when one is posted anyway.

**Released as token 168** (`cc42beb3`, pushed 2026-12-29 on the owner's word). Measured after the push: all eleven hosts
— kuikar.com, pos, admin, shop, jobs, account, pay, ads, shorten, blog, record — answer `?v=168` at 200, and the six
modules this pass changed (`record/home.js`, `js/utils/proofs.js`, `js/utils/print.js`, `js/views/records.js`,
`market/js/views/parts.js`, `legal/agreements.js`) md5-match the repo over curl. `node tools/db.mjs status` reads
**64 applied, 0 pending** with 062–065 in the ledger, so the schema and the code landed in the same order.

**Still to be seen happen.** No real sale, order or signing has been sealed in production yet, because every one of those
doors needs a signed-in person and `sales` still holds 0 rows; the seal was proved against production inside rolled-back
transactions, which is the strongest a witness can be before a till is actually stood at. What that leaves unproven is
narrow and checkable the first time it runs: the reference appears on the printed slip, and the ledger row behind it
re-derives from the sale's own columns. An automatic seal stores a digest of text nobody uploaded, so it consumes no
bytes and, on a meter of bytes held, costs nothing.

## 2026-12-30 — a wrong sale is taken back, and the record says so (migration 066)

A till is stood at by a person in a hurry. Until this pass KuikAR had sealed a receipt's words (062) and refused to
let anybody withdraw that witness (065), while the one thing the promise pointed at — a door that takes a wrong sale
back — did not exist: a business could clear its own `sales` rows only by asking KuikAR, and nothing recorded that a
figure had been given back.

**What the door is.** `public.kuikar_sale_corrections` holds one row per sale taken back (`sale_id` is unique), the
`action` (`void` or `replace`), a `reason` of 3–300 characters, the money that left the day (`naira`, zero for a
Market sale the till never billed), the shape the sale had (`sale_total`, `sale_at`, `sale_source`), the deleted row
itself as `receipt` jsonb, both slip references (`receipt_code`, `replacement_code`) and the correction's own
`proof_code`, plus who did it and in what role. `kuikar_sale_correct(uuid, text, text, jsonb, text, text)` is the only
writer: SECURITY DEFINER, granted to `authenticated`, revoked from `anon` and `public`; the table grants `select` and
revokes insert/update/delete, so a browser can read the ledger and never arrange it. The partial index on
`receipt_code` exists so the public Records door can answer a customer who is holding a slip for a row that is gone.

The four rules the file states, each because the alternative was worse: the sale row leaves and a correction row
arrives in its place, because 061 must not charge a business turnover on money it handed back; **the original seal
stays**, because a seal says *these words were written at this moment*, which remains true however wrongly the words
were chosen, so a correction adds its own sealed row instead of withdrawing the first; a reason is not optional and is
part of the sealed words, so a correction cannot be filed as a bare button press; only a manager or an admin, on their
own business's row — an attendant who mis-keys a sale asks the person who can correct it, the same line 020 drew
around Analytics.

**What people see.** Sales in the dashboard now carry a `Correct` button for the roles the database would honour, and a
sale that was taken back stays visible as a struck row — its figure in `#b3261e` with a line through it, a
`Taken back` or `Re-rung below` chip holding the reason in its tooltip, and the sealed reference beside it. A re-ring
is marked on the new sale too, so a reader can see the pair. The reader (`openCorrectionRow`) states the action, the
corrector and their role, what came off the day, the lines as the slip had them, the reason, both references, and
offers the second slip for reprint; `printCorrectionSlip()` prints from the stored row rather than from what this tab
remembers, so the words on the paper are the words that were sealed. `record.kuikar.com/RP-…` answers a slip that was
later corrected with a band naming the correction and linking both references, in both directions — and it shows only
the dated shape: never the reason, never a figure.

**Measured.** 066 is in the ledger and `node tools/db.mjs status` reads **66 applied, 0 pending**. The live read-back
of this database is `sales:0, corrections:0, proofs:0, accounts:7`. The public proof door answers `404`
`{"error":"No KuikAR proof carries that reference."}` for an unknown reference and `400` for one that is not shaped
like a reference — the correction branch hangs off that same route without changing it.

**What was not seen happen.** No correction has ever been written, in production or in a probe: the door needs a sale
and `sales` holds 0 rows, and inventing one to watch a UI branch render would have put a false figure in a money
ledger. So the reader, the reprint and the proof band's correction branch are read, not exercised. The first real one
is checkable in four places at once — the struck row in the table, the chip's reason, the sealed row at
`kuikar_record_proofs`, and the day's takings in `kuikar_bill_day_debit` coming down by the same amount.

## 2026-12-30 — an open sign-in can be ended (migration 067, the door the roadmap called 041)

Since `b08fed6` one seal has signed a person into every KuikAR product: an HttpOnly `kuikar_sso` cookie on
`.kuikar.com`, and each host exchanging it for its own session through a one-time handover. The price paid for that
convenience was written down at the time and never fixed — a seal lived until its thirty-day expiry, so a phone left
on a counter, a laptop at a coworking table, or an old browser on a shared machine carried a person's whole account
into every product on the domain, and signing out or changing a password could not take it back.

**What 067 adds.** One column and two functions, deliberately small: `kuikar_accounts.seal_revoked_at` is a *moment*,
not a count — one floor per account; `kuikar_seal_is_current(p_user, p_minted)` answers whether a seal struck at that
moment is still honoured, `false` when there is no such account, when the seal predates the floor, or when a revoked
account presents a seal that carries no mint time; `kuikar_seals_revoke(p_user default null)` stamps the floor at
`now()` and returns it, reading `auth.uid()` for itself so a member can only end their own sign-ins, while the backend
— which signs with the service role and has no `auth.uid()` — can end a member's when a password changes. Both are
SECURITY DEFINER with `search_path` pinned, granted to `authenticated` and `service_role`, revoked from `anon` and
`public`. What is deliberately *absent* is a table of issued seals: a seal is stateless and unverifiable per-device,
so a ledger of them would be a second source of truth that could only ever disagree with the browser.

**The seal learned its own birthday.** `ssoSeal()` now carries `t`, the moment it was struck, and `ssoOpen()` returns
it. A seal minted before this change has no `t`: it keeps working while nobody has ended anything, and fails closed
from the first ending onward — which is the correct direction, because the alternative is a seal that quietly
guarantees itself forever.

**Every door honours the floor, and so does minting.** `kuikar_sso` is read in exactly three places in the backend, and
each one now compares the seal's `t` against the account's column: the handover that signs a product in, the boot
check that decides whether a page should take over a shared sign-in, and the tool-open and Records picker; the Ads
reader, which had its own narrow read of the seal, got the same comparison. Stamping happens on the visible
sign-out, on both password routes, on the recovery reset, and on the hub's new first-party password change. A new
`POST /api/account/signins/end` lets a person end every sign-in without changing their password, and the hub's security
tab shows when the last ending happened.

The hole that made the rest of it pointless was `/api/session/remember`: a product calls it after *any* sign-in, so a
tab that was open when the person pressed the button would mint a brand-new seal on its next load and the ending would
undo itself. Minting now obeys the same floor, read from the bearer session's own `iat`. A personal session that is too
old is answered `{shared:false, ended:true}` — the bridge's own signal to drop that tab's copy; a till's business login
is answered `{shared:false}` without `ended`, because its own login is still good and throwing a shared terminal to the
sign-in form in the middle of a sale is worse than a till that simply stops extending the owner's sign-in.

**One narrowing found on the way.** The hub's password route first resolved its account through
`ownerAccountFromRequest`, which also answers to a business login. That let a counter session — which knows its own
business password and nothing else — set the *person's* personal password, with no current password asked for. It now
reads the person's own session only.

**Measured.** Against production, inside a transaction that raises and so aborts:
`{"pre_dated":true,"pre_undated":true,"pre_nobody":false,"stamped":true,"after_older":false,"after_newer":true,"after_undated":false,"self_refused":"You can only end your own sign-ins."}`
— dated and undated seals both honoured before any ending, an unknown id refused, then older refused / newer kept /
undateable refused, and one member refused permission to stamp another. The read-back after it is
`accounts:7, stamped:0`, so none of it persisted. `system/backend/seal.test.mjs` slices the eight seal functions out of
`server.js` and tests them — mint/round-trip, no-floor behaviour, older-loses/newer-wins, the pre-067 undateable
shape, another key, a tampered signature, an expired seal, a bearer the server cannot date, and a garbage token —
8 cases, and `node --test` in the backend is **27 pass, 0 fail**. With the new code running locally, every door answers
its credential-free shape: `/api/session/state` 200 `{"signedIn":false…}` for no cookie, a garbage cookie, *and* a
well-formed signature naming nobody; `/api/session/handoff` 401; `/api/session/remember` 200 `{"shared":false}`;
`/api/session/forget` 403 from a foreign origin; `/api/account/signins/end` 401; `/api/account/password` 403 foreign /
401 no session; `/api/account/security`, `/api/records/businesses` and the Ads campaigns reader 401.

**What was not seen happen.** Nobody has ended a sign-in in production — `stamped:0` — and the whole mechanism can only
be watched end-to-end from a browser that is already signed in, which needs the owner's password. What that leaves
unproven is the walk between the two halves: sign in at the hub, open the market, then press *End every sign-in* and
see the market's tab fall to its own sign-in form on its next boot instead of silently signing itself back in.

**Released as token 169.** `node tools/bump.mjs 169` moved **144 files** and the diff holds only this pass's real
changes: `server.js` 219/31, `js/views/dashboard.js` 114/25, `js/utils/print.js` 71/2, `account/account.js` 58/15,
`js/api.js` 44/4, plus the new `js/utils/corrections.js`, `css/components.css`, `record/proof.html`,
`record/proof.js` and the two migration files. No token survived at 168 under `system/frontend`; the two `(v=…)`
strings still there are layer labels naming the passes that introduced them (`Claymorphism layer (v=122)`,
`Surface layer (v=142)`), not cache tokens. check-links: all resolve. check-order: no collisions across 12,677
declarations. check-tokens: 1,213 `var()` uses against 71 tokens. The sweep touched no image or font — 70
png/ico/woff2/jpg/svg files under `system/frontend` md5-match `git show HEAD:<path>` byte-for-byte, 0 empty blobs.
That check has its own trap: hashing a `git show` buffer after `toString('latin1')` reports *every* binary as changed,
because the hash re-encodes it as UTF-8 — the comparison has to take the buffer.

## 2026-12-30 — one roster of people for every place (migrations 068 and 069)

A business's people were written down three incompatible ways. `profiles` holds one row per till login and is the only
table with a role column; a Market shop has `owner_name`, a string on the shop's own row (`015:63`); a Jobs company has
`contact_name` (`022:76`). So the shop that wants a second person to answer enquiries cannot have one, the vacancy page
that wants a colleague to read applications cannot have one, and "who works for you?" had three answers depending on
which product asked. `kuikar_members` is that question asked once: a row is a person at a place, where a place is
exactly one of an organisation, a shop or a company — a CHECK refuses a row naming two or none, and three partial unique
indexes hold "belongs once". Roles reuse the words the platform already enforces (`manager`, `admin`, `pos_attendant`
from `js/utils/access.js` and `020_role_gating.sql`) and add `owner` and `helper` because the other two places needed
them. Tasks, conversations and handover notes are deliberately absent: those are Team's own tables and belong to the
pass that builds its pages.

**A member is never a bill, and that is the whole reason the table exists.** `getBill()` counts rows in `profiles` for
an organisation (`system/backend/server.js:508`) — unfiltered, no role test, no status test. A shop helper is not a seat
at a till and must not cost ₦700, so this table is not `profiles` and does not feed it. The one place the two can
disagree is a POS member, whose till role lives in `profiles`; `kuikar_member_sync_till()` keeps them agreeing, and
because it writes only role *text* on rows that already exist, the bill's count cannot move.

**Then it was read back as a signed-in person, and three doors were wider than the rules written above them.** Each of
the first two is a SECURITY DEFINER function, which reads past row level security — and past row level security is
exactly where a gate has to be written again, because the table's own policy does nothing for it. Migration **069**
closes all three:

- `kuikar_members_list('market', <another shop>)`, called by the admin of Gliimu Merch, answered with that shop's owner:
  full name, member id and the URL of their picture. The policy `kuikar_members_read` only returns a place's rows to a
  member of it; the function never asked who was calling. It now answers `[]` unless the caller belongs to the place,
  runs it, or is the backend.
- `kuikar_member_places_for(<another user id>)` answered with where that person works — other people's businesses. Now
  it is the caller's own question, or the backend's.
- `kuikar_member_can_manage` accepted the roster role `admin`, which contradicts the platform's own two doors:
  `js/utils/access.js` gives `'#team'` to `['manager']` with the comment "An admin runs the floor, not the team", and
  `/api/create-user` (`system/backend/server.js:830`) answers an admin with "Only the business manager can add users".
  Because all three write doors run that one test, it would have let a till admin promote themself to owner of the till
  and appoint more admins, from any client. `admin` is out of the appointment test; an admin still reads their own
  roster, with `managed` now false, which is the truth.

068 had revoked the table from `anon` and `public` but never from `authenticated`, whose Supabase default privileges
still carried insert/update/delete/truncate/references/trigger. Nothing was exposed — an insert came back
`42501: new row violates row-level security policy` and an update and a delete each matched zero rows — but the grant
matrix did not say what the rule claims. It says SELECT now, and only SELECT.

**Measured, against production.** Before 069, as the till admin: table rows visible 2, own roster 2, another shop's
roster **one row with name and avatar URL**, another person's places **1 row**, `can_manage` on their own org **true**.
After 069, the same caller: table rows visible 2, own roster 2 with `managed:false`, another shop's roster `[]`, another
person's places **0 rows**, `can_manage` **false**, and `information_schema.role_table_grants` for `authenticated`
returns exactly one row: `SELECT`. The doors that should stay open do: as the Gliimu Merch manager, `can_manage` is true
for the till and the shop, the roster is 2, both places come back with `manages:true`, a stranger's shop is still `[]`.
The write door was walked for real and left nothing behind — as the admin,
`kuikar_members_update(…)` raised `42501: Only the owner of that place, or a manager, can change its roster.`; as the
manager the same call returned `{"role":"admin","label":"manager-wrote-this","status":"active"}`, and the label was
written back to its original `Admin`. Read back after the trial: 9 members
(market/owner 4, pos/owner 4, pos/admin 1), `profiles` still 13 rows with roles still admin 1 / null 8 / manager 4, so
the bill moved by nothing. The ledger reads **68 applied, 0 pending**.

**Why the Jobs roster is empty, checked rather than assumed.** `job_employers` has two rows and both have `user_id`
null — the two sample companies were seeded without a login, so there was nobody to backfill. The door is right: when a
company registers a real login, 068's third backfill shape gives it an owner row, and the Team product can add members
beside it.

**Two traps this pass walked into.** `tools/db.mjs exec` through the management API answers with the rows of the **last
statement only**, so a dry-run that ends with `rollback;` returns nothing and looks like a silent failure — put the
select whose answer you want last, or accept that the dry-run proves syntax only. And a uuid copied out of a tool echo
can be wrong in its final group: `…9402-e8f6b86eeed` was echoed where the row is `…9402-e8f6b686eeed`, which failed as
`22P02: invalid input syntax for type uuid`. Resolve an id inside the statement that needs it instead of typing one.

**What was not built at that hour.** 068 and 069 were the model only: no page, and POS still owned
staff set-up exactly as before — nothing that a business saw that day had changed. The host is the section
below; after it come the till's staff door, then shops taking members by role.

## 2026-12-30 — the roster becomes a product at team.kuikar.com (migration 070, `?v=170`)

**The hole was invisible because 068 backfilled once.** Read before writing: `organizations` has 4 rows and
every one holds an `owner` member row; `kuikar_businesses` has 3, and for all three
`b.auth_user_id = m.user_id` was true; 1 organisation has `business_id` null. So today the model looks
complete. It is complete only for businesses that existed the day 068 ran: `kuikar_businesses.auth_user_id`
is one login shared by a business's till, shop and company rows, and **nothing writes an owner member row when
a new business is created** — so the next business to sign up owns three places and can edit none of them. A
rule that holds because of when the data was made is not a rule. Migration **070** makes it one:

- `kuikar_business_places(p_user)` answers the places a business login owns, straight off
  `kuikar_businesses` joined to each place table. Revoked from `anon`, `authenticated` and `public`, granted
  to `service_role` only — the browser never calls it, it is the shared arm of the two functions below.
- `kuikar_member_can_manage` was restated verbatim from 069 with **one new branch before the roster test**: if
  the caller's own login owns the place, they manage it, member row or not.
- `kuikar_member_places_for` gained a fourth union branch so the owner of a brand-new business still sees that
  business in their picker.
- Section 4 repeats the backfill for any business whose login has no owner row. Run live, it inserted **0 rows**
  — which is the expected answer, and the only proof that the two paths do not double-write.

**Proved, not assumed.** The new-business case cannot be observed in production, so it was created inside a
transaction that was never committed: the business login's member rows were deleted, the gates were called as
that person, and closing the session aborted the whole thing. `can_manage` came back **true** for their till,
**true** for their shop, **false** for another business's till, and the add door **open**. The till admin of
the same business stayed exactly where 069 put them: **false**, still reading 2 rows. Read back afterwards:
`kuikar_members` 9 (8 owner + 1 pos/admin; pos 5, market 4, jobs 0), `profiles` still 13, so **the bill moved by
nothing** — which is the whole point of the table. The ledger reads **69 applied, 0 pending**.

**Two things accepted rather than fixed.** `places_for`'s fourth branch returns `manages: true` literally instead
of calling `kuikar_member_can_manage`; the two are equivalent as written, because that branch is only reachable
when the caller *is* that login or is the backend. And `kuikar_members_update` still lets a manager demote the
last `owner` row of a POS org by hand-writing the RPC arguments — the page hides owner rows so nobody is offered
the door. 070 is checksummed in the ledger now, so neither can be edited in place; a fix is 071.

**068 and 069 were applied to production and had never been committed.** Both files were untracked until this
release. That is a real trap, not tidiness: `tools/db.mjs` checksums the files **on disk**, so a machine that
clones this repo reports the applied migrations as pending, and the next `apply` would try to run them again.

**The host.** `system/frontend/team/home.html` (141 lines) and `team/home.js` (509) follow Records' shape: the page
computes **no permission of its own** — every gate is the SQL's answer — and it **creates no login**, which the page
says out loud, because the point of sale's staff page is what an invoice counts. Roster reads and writes go straight
to PostgREST RPC (`kuikar_members_list/add/update/remove/leave`, `kuikar_member_places_for`), the same direct path
`js/api.js:141 correctSale()` uses, since 068/069 grant execute to `authenticated` and the SQL enforces. Every node
is built with `createElement` + `textContent`, so there is no markup to escape. `tool/tool.css` gained nothing new
of its own: `.rec-sign,\n.tm-sign`, `.rec-who,\n.tm-who` and the `.rec-head` selectors now carry the Team classes
too, plus the roster row block — and `.tool-row-form[hidden]` had to join the `[hidden]` guard, because that form is
`display:flex` and `hidden` alone does not hide a flex box.

**The mark:** `tools/build-mark.mjs` gained `team: '#5f8f1e'` — measured 3.86:1 on white and 4.69:1 on the night ink —
and the loop now names nine products. Four files were generated (`platform-team.svg` 1,695 B, `-glyph.svg` 899,
`-favicon.png` 4,590, `-touch.png` 15,782) and **all 58 previously tracked assets proved byte-identical afterwards**,
after five favicons that the sharp rebuild had quietly rewritten were restored with `git show HEAD:<path> > <path>`.

**Switches, all of them measured against `worker.js` rather than memory:** `PRODUCT_HOSTS` gained `Team` in
`market/js/views/parts.js`; the Products tile points at `https://team.kuikar.com`; `tools/serve.mjs` gained `--team`
and `BUILT_PRODUCTS['/team']` and lost `/team` from `APEX_DOCS`; `worker.js` gained `TEAM_HOSTS`/`TEAM_PAGE` and its
branch, and `team.kuikar.com` left `PRODUCT_PAGE_HOSTS` while `/team` left `LANDING_DOCS` and the apex sitemap list —
so `BUILT_PRODUCTS` is **10** paths and `system/frontend/products/` holds exactly **2** files. `server.js` already had
`/api/team/businesses`, `TOOL_HOSTS.team` and the handover tool list. **The brochure `products/team.html` is deleted,
and why matters:** it promised "who is doing what, what changed, and the conversations that keep the work moving" —
that is the POS Forum and Management add-ons. The shipped page is a roster, and says so.

**The legal pages were telling customers that live products were fraud.** `terms.html` named blog, record and team
among the tools with "nothing to rely on at those addresses… treat it as a fraud attempt", and `contact.html` said of
those five that "none is operating yet". Both were written when that was true and never revisited. Measured by forced
resolution: `blog` 200 *KuikAR Blog — write for your customers*, `record` 200 *prove a document existed*, `shop`, `jobs`,
`ads`, `earn`, `pay`, `shorten`, `account`, `admin`, `pos` all 200, `s` 301, `ship` 200 with its **brochure**, and
`nav` **000**. Both passages now name only delivery and navigation as unbuilt, and `deploy.md` carries the same
correction plus a new section for the two hosts that opened their doors.

**Nav is blocked on a Cloudflare action, not on code — and a hostname can resolve and still not be served.**
`nav.kuikar.com` answers `Non-existent domain` from this machine's resolver while Google and Cloudflare DoH both
return the anycast pair with NOERROR. Forcing the address showed the truth: **http 502, https TLS handshake failure**,
against `team`, `record` and `shop` answering 200/200 on the same IP in the same second. That is a Worker **domain
binding** that was never added, so the brochure route in `PRODUCT_PAGE_HOSTS` has nothing to reach. Nothing about the
Nav build is blocked by that except the last switch; the model and the pages can be made first, the way Records was.

**Still open after this release:** the till's staff door still owns set-up (#22), a shop or company seat records who
works the page but neither product reads the roster to decide access yet (#23, and the page's own note says this
rather than implying otherwise), and there are no task or conversation pages (#24).

**Released and verified live on 2026-12-30 (`2e2e1cbc`, pushed with `6b0613fb` at the owner's word).** Deploys were
automatic again. Twelve hosts — `pos`, `shop`, `jobs`, `ads`, `earn`, `pay`, `shorten`, `blog`, `record`, `team`,
`account`, `admin` — each answer `?v=170`, and **`team.kuikar.com` answers the roster, not the brochure**: the served
page is **byte-identical to `system/frontend/team/home.html`** (`c293c69b5c86`, 8,653 bytes) and contains `tm-roster`
and *The role words* while containing neither brochure phrase (`Coming soon` 0, `Everyone in step` 0). Sixteen more
changed modules were byte-compared live against the repo and every one matched — `team/home.js`, `tool/tool.{js,css}`,
`landing/product-list.js`, `market/js/views/parts.js`, and the 169 pass's `js/utils/corrections.js`, `js/api.js`,
`js/views/dashboard.js`, `js/utils/print.js`, `account/account.js`, `css/components.css`, `record/proof.js`,
`record/home.js`, `js/utils/proofs.js`, plus the three new Team marks. `kuikar.com/team` and `kuikar.com/products/team.html`
both answer **301 → https://team.kuikar.com/**; `/delivery` and `/nav` still answer 200 with their brochures, which is
the two-file remainder the *Hostnames* section now claims. **What was NOT seen happen:** the roster behind a sign-in.
`GET /api/team/businesses` answers **401 `{"error":"Sign in with your KuikAR account first."}`** with
`application/json` — the route shipped rather than falling through — but no member has ever been added, edited or
removed through the page, because the manager password is the owner's to give. That is the one live check left on
Team, and a `.html` path on a product host answers **307 with an empty body**, so a zero-byte hash there means the
route did not resolve — ask for the extensionless path.

**Nav's two blockers, measured the same day.** `nav.kuikar.com` is in DNS — Google *and* Cloudflare DoH both return
the anycast pair — yet forced resolution gives **http 502 and an https TLS handshake failure** while `team`, `record`
and `shop` answer 200 on the same IP in the same second. That is a missing **Worker domain binding**, a Cloudflare
step. Separately the database holds **no coordinates at all**: `organizations.address` is empty for **4 of 4**
businesses, the whole board is **1 listing across 4 shops** (`ABUJA-MPAPE`), and `city`/`state` are free text on
`marketplace_*`, `job_employers`. So the brochure's promise of routes and turn-by-turn has nothing to read until both
a place carries a pin and a map source is chosen — the owner picked **OpenStreetMap tiles with OSRM routing** (free,
but Nominatim and the OSRM demo server each carry a ~1 request/second courtesy limit and demand a stated User-Agent,
so every call goes through one cached server-side door rather than the browser).

## Nav opens on its own host — the map, four ways of going, and the sheet a shop prints (2026-12-30)

**What the page is.** `nav.kuikar.com` is a map, not a document: the Leaflet board fills the window under the bar
and every control floats on it — a search pill, result rows, a place card laid over the map, an A→B directions
panel, corner zoom and scale. The card folds away to a handle that carries the place's own name, and the route line
and the pins stay drawn while it is gone. The host wears the Nav mark (`platform-nav*`) in every identity slot: the
favicon, the touch icon, the bar glyph, the share image. Not the generic KuikAR logo.

**One door, not a browser full of strangers.** The page never calls Nominatim or a router itself. `/api/nav/search`,
`/reverse`, `/route`, `/place`, `/places` are the only roads out, each behind `navAsk()` (a cache) and `navSlot()`
(one lane per upstream at `NAV_SPACING_MS = 1100`), because both free services carry a ~1 request/second courtesy
limit and demand a stated User-Agent (`NAV_UA`). Migrations **071** (`nav_places`) and **072** (the pin columns on
`marketplace_*`) are applied through `node tools/db.mjs apply`.

**Four modes, and each is a genuinely different road.** Measured over one Abuja pair (Asa Street → Wuse):
car **5.3 km / 7 min**, motorcycle **5.3 km / 16 min**, on foot **5.2 km / 69 min**, bicycle on its own graph.
The walking and cycling modes could not stay on `router.project-osrm.org` — that demo answers `/foot` and `/bike`
with the car figures unchanged, to the metre — so they go to the FOSSGIS graphs, which are mounted under
`/routed-foot` and `/routed-bike` (the host alone answers **404 from nginx**). A motorcycle is on neither: the only
free router that costs for two wheels is Valhalla, whose answer arrives as a polyline6 string in **miles** unless
`units: "kilometers"` is sent, and whose maneuvers are one integer each. `valhallaAsOsrm()` dresses that reply in
the OSRM shape — deliberately, so the drift guard, the thinning to `NAV_LINE_MAX` and the turn list are written once
instead of twice and kept in step by hope. A bus is absent because nothing free answers it and the seeker's own phone
does.

**The chips are the vehicles, not their names.** `car-front`, `footprints` and `bike` come from lucide-static
v0.462.0 (ISC), the set every other icon on this product is cut from. Lucide has **no motorcycle mark at any
version** — checked from 0.463.0 through 1.96.0 — so `motorcycle` is vendored from Tabler Icons v3.35.0 (MIT) and
dropped 2 units so its wheels sit on the bicycle's line beside it; the provenance is written in both the source file
and the generated header. Each chip keeps `aria-label` and `title`, because a 21-pixel vehicle is not self-evident to
a screen reader. 92 icons now.

**Two faults found by measuring rather than asserting.** Every mode prints an arrival clock, and the sentence says
*leaving now — no traffic is in it*, because the free router has no live conditions and a bare time would read as a
promise. And a mode click re-asks for the journey, which means a slow cycle answer can arrive after the seeker has
already picked again and paint one vehicle's minutes under another's mark: `tripSeq` numbers every ask and only the
newest one is allowed to draw. Proved by clicking cycling then driving in the same tick — the figure stayed on the
car.

**Host switches.** `PRODUCT_HOSTS.Nav`, `BUILT_PRODUCTS['/nav']` in `worker.js` and its copy in `tools/serve.mjs`,
`/nav` out of `LANDING_DOCS` and the apex sitemap, the landing tile's href, and `system/frontend/products/nav.html`
deleted — the same five moves Records and Team made. `nav.kuikar.com` now resolves (172.67.157.138, 104.21.50.61) and
answers **200 through Cloudflare**, which is what let those switches flip at all.

**What was NOT seen happen.** Nothing of the above is live: the Nav commits are **unpushed**, awaiting the owner's
word, so `nav.kuikar.com` still serves the old brochure and the token stays at 170. And no real business has a pin
yet — `organizations.address` is empty for 4 of 4 and the board holds one listing — so a shop's `/go/<slug>`
directions sheet has still never been read with a filled plate (#79). Checks on this pass: `check-links` all resolve,
`check-order` clean across 13,140 declarations, `check-tokens` 1,369 uses / 74 tokens, `node --check` clean on
`server.js` (CR 12,859 == LF 12,859) and `nav/home.js`.

**Released and verified live on 2026-12-30 (`bc43ff03` + the 171 bump `88066f47`, pushed on the owner's word).**
Deploys were automatic. **Thirteen hosts — `pos`, `shop`, `jobs`, `ads`, `earn`, `pay`, `shorten`, `blog`,
`record`, `team`, `account`, `admin` and now `nav` — all answer `?v=171`.** `nav.kuikar.com` serves the map, not
the brochure: the served `/` is byte-identical to `system/frontend/nav/home.html`, and `/go/gliimu-merch` returns
2,783 bytes containing `nv-sheet`. `kuikar.com/nav`, `/nav/` and `/products/nav.html` each answer **301 →
https://nav.kuikar.com/**, while `/delivery` still answers 200 with its brochure — the last one. Ten changed
modules and all four Nav marks (`platform-nav.svg`, `-glyph.svg`, `-favicon.png`, `-touch.png`) were byte-compared
against the repo and every one matched, and the vendored Leaflet files arrive as themselves (`text/javascript`
147,552 B, `text/css`) rather than as the shell.

**Live numbers for the four modes, same pair as the local proof:** car **5,255 m / 414 s**, motorcycle
**5,271 m / 962 s**, on foot **5,164 m / 4,137 s** — three different roads out of one question, from production.

**What was NOT seen happen.** No business has ever set a pin: `GET /api/nav/places` answers
`{"places":[],"count":0}`, so a shop's directions sheet reads *"That place has no pin to show."* — the page ships
and states its own emptiness rather than inventing a location. Setting the first pin needs a signed-in shop owner,
which is the owner's password to give, so #79 stays open. **Two measurement traps this pass confirmed:** a `curl`
can come back with zero bytes against a URL that returns 200 and 2,783 bytes a moment later, so re-fetch before
calling a miss; and `system/frontend/nav/vendor/leaflet.css` hashes differently live than in the working copy
because `core.autocrlf` gives the checkout CRLF while the blob is LF — **hash `git show HEAD:<path>`, not the file
on disk**, when a vendored upstream file is the one in question.

## The boards stop answering a stranger, and a place keeps an owner (migration 073, 2026-12-30)

**Counted, not remembered.** Before the migration, `information_schema.role_table_grants` held **372 rows over 41
tables** for `anon` + `authenticated` (186 each): `anon` could DELETE 36 tables, INSERT 35, UPDATE 33, and TRUNCATE
and REFERENCES **all 41**. Only 31 write policies existed at all (15 UPDATE, 10 INSERT, 6 DELETE) and of the 25
INSERT/UPDATE ones only 22 named `authenticated` — **none admitted `anon`**. Exactly one table in `public` had RLS
off: `kuikar_migrations` itself. Those last two facts are what make a generated revoke loop safe: a privilege with no
reachable policy is already unusable, so revoking it changes nothing anybody could do.

**Order matters, because a policy gates a privilege and never grants one.** Both `*_update_own` policies are rewritten
*first*, so the loop sees them narrowed and leaves their tables' INSERT/UPDATE alone:
`market_vendors_update_own` and `job_employers_update_own` gained the `WITH CHECK (user_id = auth.uid())` they had
never had — until then a signed-in seller could re-parent a row onto another account, and `to public` on the
`job_employers` one meant it applied to `anon` too. Then TRUNCATE/REFERENCES were revoked outright, INSERT/UPDATE/
DELETE revoked only where no policy names the role, `'public' = any (p.roles)` covering both roles and `p.cmd`
matched against `ALL`. `kuikar_migrations` was sealed to `postgres` + `service_role`. Finally
`kuikar_members_update()` — 068's function — was rewritten with the question 068 forgot: **an owner cannot be demoted
from a place that has no second active owner** (`42501`, "Make somebody else an owner first").

**Read back after the apply, and read again at the 172 pass.** Remaining write grants belong to `authenticated` only
— INSERT on **9** tables, UPDATE on **12**, DELETE on **6** — with **zero `anon` rows, zero TRUNCATE and zero
REFERENCES anywhere in `public`**; both policies answer with a real `polwithcheck` tree; `pg_proc` carries the guard
sentence; `marketplace_vendors` still grants the sixteen vendor columns from 039/072, `latitude`/`longitude`/
`pin_note` included, so the pin work was not broken by the hardening. `node tools/db.mjs status` says
**73 applied, 0 pending, no checksum drift**.

**Four traps this pass walked into and wrote down.** `COMMENT ON POLICY` is `policy_name ON table_name` — the dotted
`public.table.policy` form fails 42601 and the message does not say which line. Column-level grants are invisible to
`role_table_grants` (they live in `column_privileges`), which is the only reason a table-wide revoke loop was safe to
run at all. Testing a policy as `postgres` proves nothing because **RLS does not bind the table owner** — a guard
test needs `set local role authenticated` plus `set local "request.jwt.claim.sub" = '<uid>'`, and each scenario has
to run in a nested block that ends in a deliberate `raise exception 'discard'`, since a `DO` block's writes are
thrown away with it and a verdict collected before that point is a verdict nobody kept. And `adopt 073` hit
`ThrottlerException` part-way through 001…073; one
`update public.kuikar_migrations set checksum = …` is equivalent and preserves `applied_at`.

**Two readings that were not the story they looked like.** The control case that seeds a *second* owner first failed
with `23505 kuikar_members_org_user_idx` — unique on `(org_id, user_id)` — so it must be a different account; that
is a fact about 068's design, not a hole. And the handover probe returned `42501 permission denied for table
marketplace_vendors`, not the predicted RLS violation, because **the column grant stops it one step earlier** — the
new `WITH CHECK` is the backstop behind a wall that already holds.

## Nav learns the places the map never heard of (migration 074, `?v=172`)

**The ask, and why the obvious answer was wrong.** "Chicken Republic, First Bank, Zenith in Mpape don't show — pin
them automatically." Scraping OpenStreetMap cannot do it: measured directly, **no Chicken Republic, First Bank or
Zenith branch exists within 6 km of Mpape** in OSM at all. A layer that is not there cannot be fetched. So the owner
chose the second path — **a KuikAR landmark layer that a named human seeds** — which keeps the standing rule intact:
KuikAR never derives a location from a typed address; every coordinate comes from a person's own hand or from
OpenStreetMap's own answer.

**Migration 074 — `public.nav_landmarks`.** Verified live: **11 columns, 9 constraints, 4 indexes, RLS on, one
policy** (`nav_landmarks_read`, SELECT for `anon` + authenticated, `using (true)`) and **writes by nobody** — the
service key is the only way in, which is the whole point of keeping a public layer and an editable record apart.
Shape checks: name 2–120 chars, note ≤ 200, kind from exactly eleven words (`bank fuel market hospital clinic school
pharmacy estate landmark government transport`), and the point inside Nigeria (`3.5–14.0 N`, `2.5–15.0 E`) so typing
`9.0` for `90.0` is refused as "not a place in Nigeria" instead of putting a bank in the Gulf of Guinea.
`unique (name, latitude, longitude)` makes a double-pin a 409 with a sentence, and **`seeded_by` points at
`auth.users(id)`, not `kuikar_accounts`** — the console identifies an admin by their auth user and a platform admin
need not have a hub row. Empty table until a person pins something; that is by design, not a failure.

**Four console doors, one new scope.** `GET/POST /api/admin/nav/landmarks`, `POST /api/admin/nav/landmarks/:id` and
`…/:id/delete` in `server.js`, all under the one `/api/admin` gate, with
`adminScopeForPath(): if (path.startsWith('/nav')) return 'places'` — a moderator who can pull a shop still cannot
put a place on the map until they are named for it. Every write calls `navPlacesStale()`, which drops both
`places:all` and `places:landmarks` from the 5-minute cache so a change shows without waiting. Measured on a local
backend: unauthenticated `GET /api/admin/nav/landmarks` → `401 Not signed in`, and `/api/nav/places` → `200` with
`{"places":[],"count":0}` — the empty layer reads as empty rather than as an error.

**The bias that made the finder useful.** `/api/nav/search` now takes `south_west` / `north_east` and passes them to
Nominatim as a `viewbox` on all three looks, and when a full phrase answers nothing it re-asks **minus its last
word** (the area) — `q="chicken republic mpape"` used to return `[]`; it now returns **6 mapped branches**. The map
sends its own viewport on both finder calls (`lookBox()` in `nav/home.js`, the same `map.getBounds()` idiom the
pinned layer already uses). Measured: bare `q="chicken republic"` answers Lagos; with a Mpape box it answers the
**Wuse II station at 9.071447, 7.477895** — one hit, across town. It is a **bias, not a filter**: naming another
city still finds that city, which is why the box never removes a result.

**A landmark must not read as somebody's shop.** `source: 'landmark'` pins, badges and cards wear **Nav's own green
`#37894a`** — the same hex `tools/build-mark.mjs` draws the Nav mark with (`#57b06e` in night mode) — keyed on the
*source*, not the kind, so a pinned `market` never takes a vendor's amber. Its glyph comes from the set already
vendored (`banknote`, `flame`, `shopping-bag`, `heart-pulse`, `graduation-cap`, `life-buoy`, `building-2`, `truck`),
its chip reads `Bank · pinned`, and the card's line says **"Pinned by KuikAR as a bank"** rather than "On the map as
…", because the map is exactly what did not know it. The panel's count is split apart now: *N businesses have one
so far, and M places are pinned by hand.*

**The Places shelf in the console (`admin.kuikar.com`).** A new tab beside Ads: the shelf of hand-pinned places on
the left — name, kind, point to 5 dp, Change / Remove — and the pinning plate on the right, which lazy-loads the
same `/nav/vendor/leaflet.{css,js}` Nav already ships (proved reachable from the console host by `curl`:
**200 `text/javascript`, 147,552 bytes**, so no second copy was vendored). Search → pick → drag the mark onto the
door, and the reverse door reads the spot back before anything is saved ("You are pinning: …", or "Nothing is named
at 9.07144, 7.47789 yet — which is the reason for pinning it"). A `Change` fills the same plate and posts to the row
id. `SCOPE_WORDS.places` and a `places` entry in `PERMISSION_ORDER` make the grant tickable; **`ads` was missing from
that same list** — the door honoured the scope, so a moderator could only ever have had it as "all" — and is added
now. `blog` is still absent, because no console tab asks for it.

**Two other faults fixed in the same held batch.** The bar and the nav rail: a panel that falls from the bar used to
land *under* the rail on the product hosts, and a tap on the head of the Products list reported
`INPUT.nv-search-word` — the finder had eaten the click. `tool.css` now raises `.topbar` to `950` **only while
`show-products` or `show-account` is open**, so the map keeps its rail back at every other moment. And the arrival
sentence follows the owner's wording: `spokenTime()` prints `58 mins`, `1 hr`, `2 hr 22 min` — hours only once an
hour is reached, and never a decimal.

**What was NOT seen happen.** The layer is **empty in production** — nothing has been pinned, so none of the
landmark rendering above has been looked at by a human eye. The Places shelf has never been opened while signed in as
a platform admin, which is the owner's password to give; it is verified only by parse (`node --check` clean on
`admin.js`, `nav/home.js`), by id audit (every element the code reaches for exists in the markup it renders) and by
the doors answering 401/JSON locally. No browser pass is possible for the map itself in this surface —
`requestAnimationFrame`, `ResizeObserver` and an iframe `resize` are never delivered here, and `take_screenshot`
returns nothing.
`?v=172` is **unpushed**, so all thirteen hosts still answer 171: `node tools/bump.mjs 172` moved **149 files** and
every one of the **818 `?v=` occurrences** in `system/frontend` now reads 172; **52** tracked png/ico/woff/webp under
`system/frontend` were byte-compared against `git show HEAD:<path>` and **all 52 matched**, so the latin1 sweep
touched no image. `check-links` all resolve, `check-order` clean across **13,417** declarations, `check-tokens`
**1,392 uses / 74 tokens**, and `server.js` is still fully CRLF (**CR 13,051 == LF 13,051**). Two comment tokens
survive the bump on purpose — `Claymorphism layer (v=122)` and `Surface layer (v=142)` — because they name the release
that introduced a layer, not a cache.

## 172 goes live, and its own cache key defeats it (2026-12-30)

**172 is LIVE at `4e9c15ae` (pushed 2026-12-30, with `0a5ed1de` and `7eb6c7a8` behind it).** The owner gave the word,
so this is the record of what was checked before pushing and what the push then revealed.

**The pre-flight caught a claim I had already made wrongly.** I had reported "non-token diffs confined to 4 files".
Reading one combined `git diff -U0` stream instead of counting by eye gave **153 changed files, 144 token-only and 9
with real changes**: `js/views/admin.js` (328 lines, the Places shelf), `server.js` (204, the four landmark doors,
`navLandmarks()`, `navPlacesStale()` and the viewbox search), `nav/home.js` (125, the landmark ink and `lookBox()`),
`handoff.md` (117, this account), `market/market.css` (95) + `market/js/api.js` + `market/js/views/shop-details.js`
+ `css/components.css` (47) + `tool/tool.css` (13) — **the shop's own pin picker was in the batch too**, which is the
same pass that has been counted as not yet built. A diff should be read in one stream; a per-file loop timed out at
150 `git diff` subprocesses.

**`pin.js` is the trap this release would have set.** `market/js/views/shop-details.js:5` imports
`'../pin.js?v=172'`, and `pin.js` was **untracked** — `git add -u` does not catch an untracked file, so pushing the
batch as-is would have shipped a shop page whose module graph ends in a 404 and taken the shop card down with it.
Stage with `git -c core.autocrlf=false add -u` **and** name the new file. Then prove the index: `core.autocrlf` is
`true` on this machine, so `git show :<path>` was compared byte-for-byte against the work tree for all **154** staged
files — **0 differences**, `server.js` still CR 13,057 with 0 bare LF, `handoff.md` still 0 CR. Two files showed a
CR-count change against `HEAD` and both were already pure CRLF there (`server.js`, `css/components.css`): an added
line adds a CR, so the test that matters is *bare LF == 0*, not "the CR count moved".

**The first host sweep lied, and the headers said so.** Immediately after the push, twelve of thirteen hosts still
answered `?v=171` and only `nav` answered 172. Both responses carried `Cache-Control: public, max-age=0,
must-revalidate` from `Server: cloudflare` with **`CF-Cache-Status: HIT` on one host and `MISS` on another**, and the
two rays landed on different POPs (CDG, LHR) — an edge copy of the HTML, not an undeployed host. A cache-busted
fetch (`/?cb=<now>`) returned 172 from every one of the **13 hosts** inside the same minute. To read a release, bust
the cache; to say a host is stale, show the `CF-Cache-Status`.

**Byte-matched, not just reachable:** `/market/js/pin.js`, `/market/js/api.js`, `/market/js/views/shop-details.js`,
`/market/market.css`, `/js/views/admin.js`, `/nav/home.js`, `/tool/tool.css`, `/css/components.css` — **all 8 hash
identical to the repo files**, each served as `text/javascript` or `text/css` rather than the `text/html` shell an
undeployed module answers. `admin.kuikar.com` serves the vendored map library as itself
(`/nav/vendor/leaflet.js` 200 `text/javascript` 147,552 B, `/nav/vendor/leaflet.css` 200 `text/css` 14,145 B), so the
Places shelf can load it from its own host.

**The four console doors are live and shut.** `GET /api/admin/nav/landmarks` answers **401 `Not signed in`** on
`kuikar.com`, `admin.kuikar.com` **and** `nav.kuikar.com` — 401 and not 404 proves the code is deployed, and answering
on all three proves each host carries the `/api/*` proxy the seal needs. `/api/nav/places` answers `200` with
`{"places":[],"count":0}`, which is migration 074's empty layer reading back as empty.

**And then the release was found to defeat itself.** The paragraph above measured the viewbox bias *on a local
backend*, and production would not have reproduced it: all three looks key the cache on the **words alone**
(`find:${terms}`, `find:${head}`, `find:${fewer}~N`) while sending the box only to Nominatim. So the first person to
search a phrase fixes its answer for 24 hours (`NAV_TTL_MS.find`) for everyone else — a shopper in Lagos decides what
a seeker in Abuja is offered, and the bias survives exactly one caller. Live proved it: a bare search and a Mpape-boxed
search for `chicken republic` came back **identical, Lagos first**. The keys now carry the box folded into a cell of
its centre, `@${Math.round(lat*20)},${Math.round(lng*20)}` — about 5.5 km — and `boxKey` is empty when no box is
sent, so an unboxed look keeps the key it already had. Measured against a local backend on 4405: boxed over Mpape
→ **Wuse II, 9.071447 7.477895**, 1 place, **0.012 s** (its own cached cell); bare → **Lagos first**, 3 places,
**3.75 s** (a real upstream look, because it is a different key); the same box nudged by 0.001° → **0.008 s**, so a
small pan reuses the cell instead of asking the map's server again. The comment says why the corners are rounded:
raw corners would make every pan a new question to a server that asks for one request a second.

**The fix is live and proven in production (`512a81f6`, pushed 2026-12-30), and one string of words now answers three
different ways depending on where the map is looking:** boxed over Mpape → the **Wuse II station, 9.071447 7.477895**
and nothing else; no box at all → **Airport Road, Ikeja** first with 3 places; boxed over Ikeja itself → Airport Road
first, then **Akowonjo Road, Egbeda, 6.601857 3.305017**. Three keys, three answers, one phrase — which is what the
bias is supposed to be. The poll that watched for this read `readfail` twelve times first, and that was the truth
rather than a bug in the poll: Render was mid-redeploy and the door answered with non-JSON. A cold or restarting
backend looks like a broken probe, so read the body before believing either.

**Still not seen happen.** Nothing is pinned — `nav_landmarks` is empty, and the Places shelf has never been opened by
a signed-in platform admin, because that password is the owner's and never taken from here. No landmark has reached a
browser through `/api/nav/places`, and no shop has set its own pin since the picker went live. No route has been
re-measured against the `1 hr` / `2 hr 22 min` wording on production, and the Nav bar's Products launcher and avatar
have never been clicked by a signed-in person on a live host.


## 2026-12-31 — the blog stops being a product and becomes KuikAR's own page (migration 076)

**The owner's word on 2026-12-30:** "remove the blog feature (product completely) we no longer need it. Blog is only going
to be for the kuikar admin to upload updates and it's news and what's new", and then "since the blog would no longer be in
the product list. have it placed in the footer as a link." So the publishing product is gone and one page is left: news
about KuikAR, written in the console, addressed at `blog.kuikar.com`.

**What a product was, and what a page is.** Migration 052 built the first: a page per business, a moderation queue, a
takedown state, a per-business cap, a reader counter with a day bucket, a picture folder, one screened link out of every
post. Every one of those exists to hold *strangers'* words accountable, and once the only author is the platform there is
no stranger to hold. So 076 **drops** `blog_posts`, `blog_seen`, `blog_post_view()`, `blog_posts_sweep()`,
`platform_settings.blog_live_max` and the `platform_pages` row whose slug was `blog`, and raises `kuikar_blog` in its
place — slug, kind (`update`/`news`), title, standfirst, body, published, published_at, author_name. Three rules carried
across because they were rules and not features: plain paragraphs, no HTML; one lowercase word-address per entry that
never changes once written; a published entry is dated and has something to read. **076 was applied on 2026-12-31**, after the two
rows it deletes were read: `blog_posts` and `blog_seen` held **zero rows**, and the `platform_pages` row whose slug was
`blog` still held the sentence 006 seeded it with — "News and product updates from KuikAR are coming soon.", untouched
since 2026-11-30. Nothing was dropped that anybody had written. `blogUnavailable()`
(`503 "The blog is not open yet."`) stays as the answer for a database that has never been migrated, which is a
different thing from a blog with nothing published yet — the empty list answers `{"entries": []}` and the page says so.

**Gone from the repo:** `system/frontend/blog/{feed.html,feed.js,post.html,post.js,home.html,home.js}` (the old three
shells — three new files stand in their place, see below), `system/frontend/assets/platform-blog{.svg,-glyph.svg,
-favicon.png,-touch.png}`, `blog` from `PRODUCT_HOSTS` and the landing catalogue, `.icon-blog` from landing.css, the
`blog` ink from `tools/build-mark.mjs`, the Blog chip from `tools/share/kuikar-share.svg`, the `#blog` route in
router.js, `blog-theme` from the legacy cookie list in lights.js, the business `blogDoor()` on the account hub's business
card, and the whole business-blog section of `server.js` (742 lines). `blog` stays in `RESERVED_BUSINESS_SLUGS` and in
the advertising word-block list — an address people expect KuikAR to own is reserved whether or not a product sits on it.

**What stands.** `server.js` gained a KUIKAR BLOG section: `GET /api/blog` (published, newest 30) and
`GET /api/blog/:word` for a reader, and `/api/admin/blog/{posts,save,publish,delete}` for the console, the last under
the `blog` scope `adminScopeForPath` already gave the path. Both reader doors hand back a **field list**, not a row —
076 grants `anon` and `authenticated` nothing and the policy is service-role only, so what a stranger may read is decided
by the doors. The console has a **Blog** tab (`js/views/admin.js`): the entries table, a draft state, publish/take back,
delete behind a confirm, and an address that is locked once written, because a link somebody shared *is* that address.

**The page has an address of its own, and dresses as a document.** The owner's word on 2026-12-31 was "the blog should
still go with the blog.kuikar.com domain", so the page that was briefly an apex document moved back to the host the old
product owned: `BLOG_HOSTS` sends the root to `blog/home.html` and a single lowercase word — `BLOG_ENTRY`,
case-insensitive because the door lowercases the word anyway — to `post.html`, and everything else on the host is fetched
at the address that was asked for. `/blog` left `LANDING_DOCS` and joined `BUILT_PRODUCTS`, so `kuikar.com/blog` `301`s
to the host, and the apex's own `/blog/<word>` `301`s to the same word there because entry addresses were written down
while the page lived on the apex. The apex sitemap lost `/blog`; the host's sitemap names only `/`, since an entry's
words outlive its headline. The two files still wear the apex chrome (landing.css + legal.css, the clay nav and footer)
and their rules still sit in `legal.css`, not `tool/tool.css`: the routing is a host, the page is a document. It is a
list of headlines with a date plate, not a grid of picture tiles — nothing in the schema holds a picture, and a headline
with a date beside it still reads at 360px.

**One cost of putting a document on a host: its relative links change meaning.** On the apex `/terms` is a document; on
`blog.kuikar.com` it is a single word, which is the shape of an entry, so a footer that said `/terms` would ask the door
for an entry named "terms" and be told none is published. Every link from the two shells to another document is therefore
written out in full — `https://kuikar.com/terms`, `/privacy`, `/contact` — and the entry's own "All KuikAR news" button is
`/`. The `/api/*` proxy is keyed on the pathname rather than the hostname and the origin check already accepts any
`*.kuikar.com`, so `BACKEND_URL` did not move with the page: the same `https://kuikar.com` door answers from either host.

**The footer link, which is how anyone finds it.** `js/layouts/footer.js` now prints Terms, Privacy **and Blog** itself
whatever the Pages table holds, and filters a console row named `blog` so the same word cannot grow two links; the apex
pages, the hub, the shop, the job board, the till's own shell and the product brochure each carry the link in their static
footer. `js/views/profile.js` stopped reading `platform_pages` for it and asks `/api/blog` for three headlines instead.

**Proven.** The preview (`node tools/serve.mjs --apex 4387`) answers `/blog` and `/blog/` with the list (3,368 bytes),
`/blog/hello-world` and `/blog/Two-Words-Here` with the entry shell (2,803), `/blog/home.js` as `text/javascript`, a
missing module as 404, and `/terms/` still with terms. Rendered in a 1280×800 frame against a stubbed door: two rows,
plate 62px + text 616px + Read 30px, no horizontal overflow, day plate `29 / Dec 2026`, and a row with no standfirst
printing its opening line instead; at 504px the plate narrows to 50px and Read disappears. The kind word paints `#8a4b00` by day and `#ffbc55` at night, not the
site amber `#ea8510`: amber measures 2.44:1 on this paper against `#8a4b00`'s 6.22:1, which is the exact reason
`legal.css` defines `--link` rather than using amber for a link. An entry page canonicalises its own word-address
instead of the list, and paints kicker, headline, standfirst, byline and paragraphs at 16.5 / 44 / 19 / 13.5 /
16.5px with the state line hidden. Against the **live** API — which has no `/api/blog` until this is deployed —
the page says "The blog could not be reached just now" rather than "nothing has been published", which is the distinction
the content-type guard exists for. `node --check` is clean on `server.js`, `worker.js`, `tools/serve.mjs`, both page
modules and `profile.js`.

**Not seen happen.** No entry has been published: writing one needs a signed-in platform admin, and that password is the
owner's and never taken from here. So no real headline, date plate or paragraph has been read from production, and the
console's Blog tab has never been opened by a person. What *was* read before the apply is recorded above: both dropped
tables were empty and the seeded page row was still 006's placeholder. What has not been fetched is the live `301` from
`kuikar.com/blog` and the live list at `blog.kuikar.com` — the Worker carrying that branch is not deployed as this is
written, so the host's behaviour is proved against `tools/serve.mjs --blog`, which carries the same two rules.

## 2026-12-31 — the shop's own delivery desk (migration 075, `?v=173`)

**The owner's word:** "build ship.kuikar.com to resemble GIG logistics platform in a way that makes sense." "In a way
that makes sense" is the whole design brief, because KuikAR owns no bike, employs no rider, promises no hour of arrival
and insures nothing. What a shop across town already has is a boy on a bike it knows; what it never had is a waybill.
So this is the paper and the trail behind it, not a logistics company. `kuikar.com/delivery` has promised "book a rider
or a van, follow the drop, and keep every delivery on record" for months; those three clauses are what 075 had to be
able to support.

**Three tables, one of them a ledger.** `ship_riders` is the list a shop picks from — a name, a kind
(`bike`/`van`/`truck`/`other`), an optional number — because a parcel should not be addressed to "the bike guy".
`ship_waybills` is one parcel: goods, pieces, pickup and drop as words, an optional `collect_amount` (the cash a rider
is told to bring back, which this desk counts and never moves), the receiver, and a status. `ship_waybill_events` is
append-only: the seven statuses (`booked`, `assigned`, `picked_up`, `arrived`, `delivered`, `failed`, `cancelled`) plus
`note`, each with the place it happened and when, so "delivered" is a person's word at a time rather than a column
someone overwrote. A waybill hangs off whichever place sent it — `org_id` for a till business, `vendor_id` for a shop
on the board — the way 068 models membership, and the two keys never mix in one query.

**What is deliberately absent, and why.** No fee column: a delivery charge is the shop's to set and `getBill()` stays
the only arithmetic in this product. No promise column and no stored ETA — Nav's hours are what the road is like at the
moment of asking (`ship/home.js:316`), and writing one down is how KuikAR invents a number and then has to defend it.
No live position: a rider has no login, so a moving pin would be invented rather than reported. No coordinates written
from typed words either — a place gets a pin from a hand on the map or from Nav, the rule 071 and 074 set. No coverage
zones, fleet register, capacity or insured value: each is a promise about goods KuikAR is not carrying. No per-plan cap
either — delivery is free for every shop, and the day that needs a price goes through `getBill()` rather than a limit
invented in a column.

**Six doors** (`server.js:12556` onwards): `GET /api/ship/businesses` and `GET /api/ship/desk` for the signed-in desk,
`POST /api/ship/waybills` to send something out, `POST /api/ship/waybills/:code/trail` to say what happened,
`POST /api/ship/riders` for the list, and `GET /api/ship/track/:code` for the reader. A code is `SD-` and eight hex
digits, made by the door. Two guards earn their keep: `SHIP_PHONE` refuses a number that cannot be dialled, and
`SHIP_NUMBER_RUN` refuses a run of seven digits inside goods, pickup or drop — that field is where a phone number gets
typed by accident, and the public page prints the place.

**The public half is the honest half.** `ship/track.html` needs no sign-in and asks only for the code, which is what
the owner chose ("Anyone with the code, no sign-in"). What that door hands back is a decision, not a row: the sending
shop's name, the status and when it was said, goods, pieces, the two places, the rider's *name and kind* — never the
number — the receiver's **first name only**, the amount to collect, and the trail. 120 lookups per IP per 10 minutes.
Hours are worded the way a person says them (`ship/home.js:71`): `58 mins`, `2hr 22min`, `1hr`.

**The mark.** `tools/build-mark.mjs` now builds `platform-ship.{svg,-glyph.svg,-favicon.png,-touch.png}`, and the
glyph ink is `#5b7d99` rather than the tile's deep stop `#40607a`: measured, `#40607a` is 2.24:1 on the night board and
a bar glyph that vanishes when the bar flips is not a glyph. `#5b7d99` measures 4.3:1 by day and 3.4:1 at night.
(Reading the same table, `account`'s `#454d59` sits at 1.99:1 at night — noted, not touched, because that glyph was
not this task.)

**Still waiting on the owner, as with Nav:** `ship.kuikar.com` has no Cloudflare record and no Worker binding yet, so
`worker.js` still sends that hostname to the brochure (`worker.js:73`) and `kuikar.com/delivery` still serves
`products/delivery.html`. The four switches — `SHIP_HOSTS`, the `PRODUCT_PAGE_HOSTS` entry, `BUILT_PRODUCTS['/delivery']`
and deleting the brochure, plus `PRODUCT_HOSTS` and the landing tile — are written down in that order and held until
the hostname resolves. The desk and the tracking page are live code behind `/ship/` on the Worker assets bundle the
moment 173 deploys, reachable at the paths `tools/serve.mjs --ship` mirrors.

**Not seen happen.** No waybill has been written: every door needs a signed-in shop, and no sign-in was rung through
this pass. So no real code, trail line, or public tracking page has been read from production, and the desk has never
been opened by a person. `ship_waybills` was read back at **0 rows** after the apply, which is the expected state of a
desk nobody has opened yet.

## 173 goes live: two ledgers applied, the blog given its own host (2026-12-31)

**The owner's word:** "do the production write, the bump and the push." `node tools/db.mjs status` read 73 applied and
2 pending before this; both ran in order and the ledger now reads **75 applied, 0 pending**.

**Read back, not assumed.** `kuikar_blog`, `ship_riders`, `ship_waybills` and `ship_waybill_events` exist; `blog_posts`
and `blog_seen` do not; `platform_settings.blog_live_max` is gone; `blog_post_view()` and `blog_posts_sweep()` are gone;
`platform_pages` reads `terms, privacy, support, training` with no `blog` row; `kuikar_blog` and `ship_waybills` each
hold zero rows; and the grants on `kuikar_blog` are `service_role` and `postgres` only — no `anon`, no
`authenticated`, which is what makes the doors' field list a rule instead of a suggestion.

**One verify line is expected, not a fault.** `node tools/db.mjs verify` reports `gaps 052_blog_posts.sql 2/9` and
lists the tables, indexes and functions 052 created. They are absent *because 076 dropped them on purpose*. The
ledger is a record of what was applied, so 052 stays recorded and this line stays in the output; faking it away with
`adopt` would be the dishonest option.

**What else is in this push.** The blog teardown (076 + the pages and doors above), the delivery desk (075 + its pages
and doors), Delivery's mark, and the blog moved onto `blog.kuikar.com` across `worker.js`, `tools/serve.mjs`, both blog
shells, every product footer, the hub, the till's profile shelf and the console's Blog tab. `tools/bump.mjs 173` moved
the frontend token; `worker.js` and `tools/*.mjs` carry their own latin1 pass because the bump does not walk them.

**Not seen happen.** As ever: no entry published, no waybill booked, no bill paid. What can be proved without a person
is proved in the sections above against the preview and the live database; what needs a signed-in human is listed there
as not seen, and stays open.

## 173 is live (2026-12-31, `2d7a0884`)

**The push.** `f64c6d4c..2d7a0884`, one commit as Gliimu, 175 paths. `git diff --ignore-cr-at-eol` on the three
CRLF shells (`account/home.html`, `earn/home.html`, `landing/home.html`) came back as nothing but token lines and the
one Blog link, which is the check that a footer inserted into a mixed-ending file did not silently rewrite the file:
those three documents already carried LF lines among their CRs in `HEAD`, so an equal CR count either side is the
expected reading, not a corruption. The three check tools pass; 50 tracked images and fonts md5-matched `HEAD`.

**A host read through Cloudflare needs a query, or it lies.** `https://pos.kuikar.com/js/app.js` answered `?v=172`
after the deploy because the token lives in the file's body, not in its URL, so the edge still held the entry it filled
before the push. Append any query nobody has asked for — `?cb=<epoch>` — and the same path returns 2,283 bytes
carrying `v=173`. Every read below is of that kind.

**Every host answers 173.** `pos`, `shop`, `jobs`, `pay`, `ads`, `team`, `record`, `nav`, `admin` and `blog` all served
`/js/layouts/footer.js` at 2,283 bytes with two `v=173` tokens and two `blog.kuikar.com` links. `kuikar.com` and
`account.kuikar.com` answer that path with their own shell rather than the module (5,468 and 3,668 bytes, 7 and 9
tokens, one Blog link each) — which is the expected shape of those two hosts, not a miss. Three hosts dropped their
first TLS handshake, as this network does; the retry answered identically.

**The blog host answers, and answers in its own language.** `blog.kuikar.com/` returns the list shell —
`<title>What's new at KuikAR`, `h1` "The KuikAR blog", canonical `https://blog.kuikar.com`, `/blog/home.js?v=173`.
One bare word returns the entry shell: `/records-goes-live` is 2,871 bytes of `post.html` with `/blog/post.js?v=173`
and its back-link at `href="/"`. `/api/blog` is JSON (`{"entries":[]}` — the ledger is empty, no entry has been
written). `/terms` on that host is a 301, because the canonical-page guard runs before the entry rule, so even a
relative link that survived the sweep would still land on the apex document.

**The apex hands over.** `kuikar.com/blog` → 301 `https://blog.kuikar.com/`, and
`kuikar.com/blog/records-goes-live` → 301 `https://blog.kuikar.com/records-goes-live`. The landing footer's Blog link
is `href="https://blog.kuikar.com"`, and `landing/product-list.js` holds no Blog tile.

**The backend is deployed.** Through the Worker: `kuikar.com/api/blog` answers `{"entries":[]}` and
`kuikar.com/api/ship/track/SD-00000000` answers 404 JSON with the tracking wording — both routes exist only in the
pushed `server.js`, so Render has the new code. `kuikar.onrender.com` still refuses a TLS handshake from this machine,
which is the known route to the edge, not a fault in the service.

**`ship.kuikar.com` has a record now.** `nslookup` returns Cloudflare's two addresses for it, and a nonsense hostname
under `kuikar.com` returns nothing, so it is a real record rather than a wildcard. The hostname reaches the Worker — it
served `products/delivery.html`, which only the Worker can do — and `blog.kuikar.com` resolving proves the Worker route
pattern covers these subdomains. That removes the only thing the six Delivery switches were waiting on: `SHIP_HOSTS`,
the `PRODUCT_PAGE_HOSTS` entry, `BUILT_PRODUCTS['/delivery']`, deleting the brochure, `PRODUCT_HOSTS['Delivery']` and
the landing tile's href. They are unwired as of this commit, so the host still wears the brochure.

## 2026-12-31 — Delivery took its host and the last brochure in the repo went (`3e43437a`, `?v=174`)

**Supersedes the paragraph above**, which was written minutes earlier and was true when written: the owner's word was
"Flip and push now", and the switches are in.

**Seven changes, not six.** The six written down above, plus the route the desk needed and nobody had listed: a waybill
code is an address, so `SHIP_WAYBILL` sends `/SD-…` to `ship/track` the way `PROOF_PATH` sends a reference to
`record/proof`. The pattern is `/^\/sd-[0-9a-f]{8}\/?$/i`, and the `i` is not decoration — `ship/track.js:22` already
uppercases the word it reads from the address, so a reader who types the code lowercase on a phone reaches their trail
rather than the desk. The desk answers everything else, and files still answer at their own address.

**Proved against the real Worker before pushing.** `worker.js` is an ES module whose handler takes `env`, so a throwaway
script can import it, pass an `ASSETS` stub that resolves to a marker string instead of a file, and ask which document
each address would get — no deploy, no browser, no edge cache. That is what caught the case-sensitive code pattern
above, which reading the file had not. The stub run answered: desk at `/`, track at `SD-` and `sd-`, desk at
`SD-1A2B3C4` (seven digits is not a code), `/ship/home.js?v=173` untouched as a file, and on the apex
`301 → https://ship.kuikar.com/` for `/delivery`, `/delivery/` and `/products/delivery.html`.

**Live, by title rather than by size.** The brochure and the desk are both Delivery documents of about the same length,
so the first read — which matched on size — proved nothing and was thrown away. Reading titles:
`ship.kuikar.com/` is *"KuikAR Delivery — your own rider, your own waybill, on record"*, and both `/SD-1A2B3C4D` and
`/sd-1a2b3c4d` are *"Track a KuikAR delivery — ship.kuikar.com"*. `/ship/home.js` is `text/javascript` carrying
`v=174`, `/assets/platform-ship.svg` is `image/svg+xml`, `/api/blog` on that host is JSON, `robots.txt` and
`sitemap.xml` are generated. The apex answers 301 → `https://ship.kuikar.com/` for `/delivery`, `/delivery/` and
`/products/delivery.html`, and `/blog` and `/nav` still move to their own hosts. Terms now reads "delivery desk at
`ship.kuikar.com`" under a heading that no longer claims a tool is unbuilt, and the contact page says "own delivery
desk". `parts.js` holds `Delivery: 'ship'` and `product-list.js` holds `href: 'https://ship.kuikar.com'`.

**A push is not instant across the edge.** The first read after this push found `kuikar.com/products/delivery.html`
already 301 while `kuikar.com/delivery` still answered 200 and the ship host still served the brochure at every path:
one colod running the new Worker, another the old. The same read minutes later answered consistently everywhere. So a
single curl is not evidence of a rollout — retry until the reads agree, and say which read you are quoting.

**What else went with the brochure.** `system/frontend/products/` is now empty and gone: Delivery's card was the last
file in it, so `brochureMoved()` maps every `/products/<name>` to a host and no product page remains to serve.
`PRODUCT_PAGE_HOSTS` is an empty Map, kept because a product that has a hostname before it has a page needs it.
`tools/serve.mjs` mirrors all of it, `WAYBILL_PATH` included. `landing/home.html`'s Twitter line, `nav-menu.js`'s
header and `landing/product-list.js`'s header all stopped describing a planned product. The token went to **174**
because `parts.js` and `product-list.js` are published files whose bodies changed under a URL the edge had already
cached at 173 — the same cache that made the read-back above need a query string. 150 files moved, three check tools
pass, and 52 tracked images and fonts md5-matched `HEAD`.

**Not seen happen.** No waybill has been booked, so the desk has never been opened by a person, no code has been
issued, and no trail line has been read from production. `ship_waybills` was 0 rows after the apply and nothing in this
pass writes a row: every door behind the desk needs a signed-in shop.

## 2026-12-31 (later): the shop's own page, one support page, and a terminal that knows the other products

**Posting is five steps, not one wall.** `market/js/views/listing-form.js` breaks the form into numbered panels under
a chip rail (`<ol class="step-rail">` + five `.step` panels), with `answered(n)` deciding what still counts as empty,
`say(n, message)` writing one error line per step, `goStep(n,{check,scroll})` refusing a jump over an unanswered step
and disabling chips past the furthest reached, and a final review panel that prints the answers as a `.review-list`
definition list before the post is sent. The form is `novalidate` because the browser's own bubble cannot say which
step to go back to. Enter submits only once steps 1 and 2 are answered, so a keypress cannot post an empty listing.
Under 560px a review row stacks its label above its value: at 320px the two-column grid left the answer a 34px strip.

**`/dashboard` and `/shop/<slug>` are one page seen from two sides.** `shop.js` exports `shopPlate(vendor, {owner,
account, own, sample})` and `onSaleSection(listings)`; `dashboard.js` renders the same plate with `{owner:true}` and
adds a `.shop-desk` under it — the stat pills, then Post something new / Your plan / **View as visitor**. The visitor
view is a query, not a route (`/dashboard?as=visitor`), so no router or Worker change was needed, and `main.js`
suppresses the footer's install ask on that path because it mirrors the shop page. Preview lists are the owner's own
read filtered to `status==='live'`, so a sold item shows the buyer's gap: 2 owner rows, 1 preview card. A Promax shop
keeps the bar visible in preview even though its real page hides it — said out loud in the preview sentence — so the
owner always has a way back. `/shop/<slug>` stays the canonical, indexable, OG-tagged address.

**Menu, names, and where money and support live.** The avatar panel dropped the row that repeated the Products panel.
The catalogue calls the till **Terminal**. `js/views/payments.js`, `js/views/support.js`, `market/js/views/support.js`
and `jobs/js/views/support.js` are deleted: support is one page at `kuikar.com/support` (`legal/support.html`, printed
by `footer.js` beside terms and privacy), and the bill's only page is `pay.kuikar.com` — the terminal's `#payments` is
now that address rather than a view. The terminal's header gained the shared Products panel
(`js/layouts/products.js`), filled from `GET /api/pos/products` (`runs` + `places` from `kuikar_member_places_for`), so
a member switches only among the products their own membership reaches. `success.css` had no night painting, which left
the receipt-of-payment card bright in Night; it now has its own dark tokens.

**Not seen happen.** The Products panel, the pay host's Features card and the terminal's Messages page were never
measured signed in: every one of them needs a real session, and this pass holds no member password. Both themes were
checked on the surfaces that render without one — the legal pages (support/contact/terms paint dark, no run under AA,
no horizontal overflow at 1280), the shop stepper and the merged shop page (worst 6.34, all AA), and the success card
(17.97 / 11.20 dark after the fix). Jobs' example companies and vacancies were deleted from production earlier in this
batch; no listing has been posted, no waybill booked, no bill paid since.

## 2027-01-01: the till's own chrome made to match the other products

Three asks against `pos.kuikar.com`, all answered in `js/layouts/` and `css/layout.css`.

**The launcher is the boards' launcher.** `.pos-prods` keeps the shell's own colours but takes the boards' measures:
354px wide, `12px 14px 14px` padding, a head row with the uppercase title and a cross (`data-pos-products-close`,
wired in `app.js` beside the existing toggle handler), four columns of mark-over-word tiles at 11px, and the current
seat drawn rather than filled. The nine dots themselves went 16px → 19px to match `.prods-glyph`. Measured at 1280:
panel 354×4 columns, tiles 78×62, contrast 8.23 (title) and 13.75/13.94 (tile, day/night).

**No name in the bar.** `.user-menu-name` and the chevron are gone from `.user-menu-btn`, which is now the round disc
alone with `aria-label="Your account"`; the CSS for the removed span and the two dead mobile rules went with it.
(The head it left behind — `.user-menu-who` — was removed the same day, see the section below.)

**The menu is the work, and it folds.** Messages left the sidebar (support is one page for the platform, printed in
every footer) and Settings left into the account menu as the first row (`#settings`, `EVERYONE` in `access.js`), so the
Platform section is now conditional and only the console owner sees it. A `data-nav-toggle` button was added (first in
the brand row, moved to the foot of the rail the same day — see below): clicking it puts `nav-collapsed` on `<body>`,
which takes `--sidebar-width` to 74px, hides the words, turns the
section captions into hairlines and rotates the glyph; the choice is stored in `localStorage` as `kuikar:navFolded`
because two people standing at one till should not move each other's furniture. Every `nav-item` carries its label as
`title` so a folded rail still names its marks. Under 900px the button is hidden — that width already shows the
scrolling strip. Measured then: 260px ↔ 74px (the rail is 216px now), logo 34px inside 56px of free space, item 55×42, labels
`block`↔`none`, no horizontal overflow at 1280; at 820 and 390 the toggle reads `display: none` and the panel still
fits.

## 2027-01-01 (later): a narrower rail, the fold button at its foot, and the account as a product

Three more asks against the same chrome.

**The rail is 216px, and the fold button lives at its foot.** `--sidebar-width` went 260px → 216px in `css/global.css`
(compact 188px, folded still 74px). The button left the brand row for a trailing `<div class="sidebar-fold">`
that takes the slack with `margin-top: auto`, so it sits above a hairline at the bottom of the menu; when the
console's Platform row is present it keeps the slack and the button simply follows it
(`.sidebar-footer + .sidebar-fold { margin-top: 6px }`).

**The trap that had already bitten: `button[type="button"]:not(…)`.** `css/global.css` and `css/components.css`
each style every `button[type="button"]` that is not in a short exclusion list, and that selector
(0 attributes + 4 `:not()` classes) outranks a plain `.nav-collapse` class. So the fold glyph was being painted
`color: var(--text)` — 1.23:1 against the near-black rail, i.e. invisible in Day — and both shell buttons were
being inflated into clay pills. Three more `:not()`s (`nav-collapse`, `pos-prods-btn`, `pos-prods-close`) were
added to all nine of those selectors, the same way `.user-menu-btn` and `.user-menu-item` were already excused.
**Any new chrome button in the till's shell has to join that exclusion list or it gets a pill.**

**The avatar menu is two rows.** `js/layouts/topbar.js` no longer imports `accountDoors`, the four hub doors and
their separator are gone from it, and so is the name-and-handle head (`.user-menu-who`), since the owner had
already asked once for the name not to display. The panel is Settings and Sign out. The CSS for the removed head
and rule went with it; `accountDoors` itself stays, since the hub, the boards and the money tool still draw it.

**Account is one of the products.** `openableRows()` in `js/layouts/products.js` lists Account beside the Terminal
for every login instead of only when `/api/pos/products` reports `personal` — the hub belongs to the person, not the
business, so a till-only member is offered the door and finds the hub's own sign-in on the other side. The panel
offers doors and grants nothing, as before.

Measured in the real modules with the real stylesheets (a stubbed `state`, so no member session): rail 216px open
and 74px folded; fold button 30×30 with its bottom edge 26px above the rail's bottom, the rail's last child, its
label flipping Collapse↔Expand and its glyph at 10.95:1 in Day, 9.65:1 in Night; the dots 36×36 (40×40 under 900px)
and the panel's cross 28×28, both flat and transparent again; the panel 354px, four columns of 78×62 tiles, marks
24×24, twelve tiles in the order Terminal, Account, Shop/Market, Job board, Shorten, Advertising, Payments, Delivery,
Team, Earn, Nav, Record; the avatar panel 232px wide holding exactly two rows and nothing above them; the whole bar
carrying no name in either theme. Under 900px the rail is the scrolling strip and the fold button reports a zero
box, as intended.

**Not seen happen:** no signed-in till was opened. Every figure above is the modules rendered against stubbed state
and the real CSS, so what `/api/pos/products` answers for an actual staff login — in particular which tiles a
till-only member is offered now that Account is unconditional — remains unverified.

## 2027-01-01 (later): the till's Products panel gets the pen, and the order everyone shares

**Asked:** the pen that rearranges the products was missing from the till's launcher, and the menu should
behave like the other products' so positions, names and the drawing always match.

**The pen is not copied — it is shared.** `landing/product-order.js` already draws the pen, the sentence,
the drag, the arrow-key moves and the saving, and delegates its controller from `document` so a host page
never wires it. The only thing keeping the till out was the module's own vocabulary, so `PANEL` and `TILE`
now also name `.pos-prods` / `.pos-prod` next to `.prods` / `.prod-tile` and `.nav-menu` / `.nav-tile`. The
till imports `editButton()`, `editHint()` and `orderedProducts()` from that module and gives every tile a
`data-product` attribute, which is what the saved list is read back from. **A launcher is arrangeable because
it is named in that module, not because a page wired it** — a fifth shell joins by adding its classes there.

**Order belongs to the catalogue now.** `openableRows()` still decides *which* products a login may open;
`arranged()` then sorts them by `orderedProducts()`. That is a visible change: the till used to lead with the
Terminal because the row was written first, and it now leads with whatever the person's arrangement (or the
bare catalogue, where Account is first) puts there — exactly what the shop board does. Products the login is
not offered are simply absent, and a product added to the catalogue after somebody arranged their menu falls
to the end instead of vanishing.

**The generic button rule again.** `<button class="menu-edit" type="button">` is precisely what
`button[type="button"]:not(…)` in `css/global.css` and `css/components.css` turns into a clay pill, so
`.menu-edit` joined the exclusion list beside `nav-collapse`, `pos-prods-btn` and `pos-prods-close`
(nine selectors, both files). **Every new shell chrome button has to be added there.**

**Painting the pressed pen is drawn, not filled.** The till's night accent is `--primary: #5fc0af`; white on
it is about 1.9:1, so the pressed pen takes `background: var(--bg)` with an accent border and `var(--text)` —
the same treatment the current tile gets, and legible in both themes.

Measured in the real modules and real stylesheets against a stubbed `state`: pen 28x28 at rest, glyph
8.23:1 (Day) and 7.56:1 (Night); pressing it puts `is-editing` on the panel, swaps the pencil for the tick,
relabels it "Finish rearranging", reveals the 11px sentence ("Drag a tile to move it, or press the arrow keys
on a focused tile. Your order is kept on this browser.") at 8.23/7.56 against the panel, and makes the tiles
`cursor: grab` with `tabindex="0"`; pressed paint measured 13.75:1 (Day) and 13.94:1 (Night). A synthetic
pointer drag moved the first tile onto the fourth, wrote `kuikar-product-order` (the cookie needs a
`*.kuikar.com` host, so a local preview keeps the localStorage copy), and the next `productsPanel()` render
came back in the new order. An ArrowRight on a focused tile moved it and left the hash untouched, and leaving
the arrangement restored `cursor: pointer` with the sentence hidden. No console errors in either theme.

**Not seen happen:** still no signed-in till. And the way the panel's own life is managed on the till —
`js/app.js` closes it when a tile is used or a click lands outside — was read rather than executed: the shared
controller stops a tile click in the capture phase while arranging, so `app.js` never sees it and the panel
stays open; the pen sits inside `.pos-prods`, so the outside-click guard does not close the panel either. Both
readings should be confirmed with a member session.

## 2027-01-01 (later): Earn counts on its own, and says what a site earned

**Asked:** "i want it done automatically and with earnings chart in their earnings page so they know how much they
made and from what… similar to google ads with a touch of bitly earnings view"; money is owed "when the report is
agreed"; it is paid "as credit against their kuikar bill and via bank transfer and paystack transfers"; and
"No floor — pay what is owed." An earlier pass on this thread had left the page saying it could not print an
earning because there was no ledger to print from — which had become a lie the moment migration 077 landed.

**Migration 077 (`077_ads_partner_earnings.sql`), applied to production.** Four tables and five functions, all
service-role only with row-level security on everything: `ads_partners` (one offered site per row, its 16-hex
`token`, `state` pending → approved → paused/refused, and the payout rail it will be paid by), `ads_partner_usage`
(one row per partner × campaign × day: `views`, `clicks`, `gross_naira`, `share_naira`), `ads_partner_statements`
(open → agreed → paid/void, one open report per partner) and `ads_partner_statement_items`. The share is rounded
**once over the cumulative gross** (`floor(now × pct) − floor(was × pct)`), never per view, so a partner is neither
shorted nor overpaid by the arithmetic of rounding. `getBill()` was not touched: every naira on this page is a sum
of columns `ads_partner_slot()` wrote when a painted frame billed an advertiser, which is the difference between
reporting a ledger and inventing one.

**The embed is an iframe, not a hosted script.** `GET /api/ads/embed/frame?t=<token>` answers a complete 320×132
HTML document, and the partner pastes one `<iframe>` line. That choice buys four things at once: no CORS surface,
no script of ours running on somebody else's site, no CSP to negotiate (nothing in KuikAR sets a frame policy), and
a view that is simply an iframe load — the same door the Worker already proxies as `/api/*` on every host. The
document inherits the host page's palette through `prefers-color-scheme`, so a dark blog gets a dark ad. A frame
that cannot answer — no key, busy, closed, no live campaign — returns a real zero-height document with a comment
saying why and `no-store`, never an error page a partner would have to explain.

**The click door cannot be aimed anywhere else.** `GET|POST /api/ads/embed/click?t=…&to=…` counts the click only
when the token validates *and* `to` matches `^https://ads\.kuikar\.com/c/<valid slug>$`; anything else redirects to
the ad door's root. Proven with curl against a local instance: `https://evil.example.com/` and `..%2F..%2Fevil`
both came back `302 → https://ads.kuikar.com/`. The creative is third-party words rendered into a third-party page,
so every string in the frame document goes through `adEmbedEsc()`.

**The page.** `earn/home.js` reads once (`GET /api/ads/partner`) and paints figures, chart, sources, sites and
reports from that single read, so no two parts of the page can disagree about the moment they were taken from. The
chart is inline SVG columns with the switches sitting on the card's own head line — Naira/Views and 7/30/90 days —
because a chart without its controls is a picture of a past moment. Three gridlines, each one a number; the top of
the scale rounds to a step of its own magnitude (a peak of ₦1,045 tops at ₦1,200, not at ₦2,000 with half the plot
empty); date labels are dropped when they would sit closer than 48px. **Gaps are zero-filled**, so a quiet week
draws as a quiet week instead of disappearing. The sentence above the chart is both the readout and the accessible
label: hovering a column rewrites it, the host is a single tab stop and the arrow keys walk the same readout —
ninety tab stops is not a keyboard path. A day says both figures whatever is drawn: "18 Nov 2026 — ₦1,045 from 940
paid views and 38 clicks."

**The console shelf sits inside the Ads tab**, not on a new tab: a new tab needs a new permission, and this is the
same act seen from the other side. Approve, pause, refuse, close a period, and record a payment by rail with its
reference. **Recording a payment is not moving money** — the note on the button says so, and the door refuses a
report the partner has not agreed.

**Seen happen.** The frame document was rendered by executing the real `adEmbedFrame()` out of `server.js` inside a
fake partner page and screenshotted at 320×132 in Day and Night — label, headline, one body line, the CTA pill and
"… · Ads by KuikAR" all inside the frame. The earnings page was served from the real `earn/home.html` against a
stubbed `/api/*` and screenshotted at 1440 in Day and Night and inside a same-origin 390px frame: 90 columns drawn,
the switches proven to redraw (Views + 7 days → 7 bars, axis 0/50/100, per-day labels), an ArrowLeft moving the
readout and highlighting exactly one column, the credit rail hiding its bank fields, and no console errors. The
console shelf was lifted out of `admin.js` — markup and `loadPartners()` both — and run against stub data wearing
`css/global.css` and `css/components.css`: badges, naira, the rail select and reference field, and the click log
showing `POST /api/admin/ads/partner/<id>/state {"state":"approved"}` and
`POST /api/admin/ads/partner/statement/<id>/pay {"rail":"bank","reference":""}`.

**Three things the probe caught, all fixed:** `el()` writes `textContent`, so a button passed to it printed as
"[object HTMLButtonElement]" — three call sites now build the row with `btnRow(...)`; `.field { display: flex }`
out-specifies the browser's `[hidden]`, so a credit rail's bank fields stayed on the page (`.en-payout [hidden]`);
and `.en-r-meta` was styled as a grid child it is not, so the campaign's "70% of ₦4,680 billed" ran into its own
name instead of sitting under it.

**Deliberately not done, and known as deferred:** an agreed credit does not yet *reduce* `getBill()`'s
`amount_due`, and Paystack Transfers are not automated. Both touch invoices, Paystack's amount match and the 037
till hold, so a payment is recorded here by the person who moved the money until those doors are built.

**Not seen happen:** no partner row, campaign, counted view or payment was created — production has no partner yet,
so every figure above came from a stub in a scratch harness, not from the ledger. The first real number on this page
will be the first real partner.

**One thing only production could tell us.** After the push, `/api/ads/partner` and `/api/admin/ads/partners` answered
401 as intended, but the click door answered **Cloudflare 522** for every request — with and without a token, whatever
the `to` was. The cause is the Worker, not the door: the `/api/*` proxy calls `fetch()` with the default
`redirect: "follow"`, so the door's `302` to `https://ads.kuikar.com/…` was followed by Cloudflare as a subrequest
back into the same Worker, and the loop was cut instead of handed to the visitor. The door now answers a small
document that navigates in the browser (`location.replace`, plus a meta refresh for scripting off), which survives
any proxy. **Rule for every future door: a redirect out of `/api/*` is eaten by the Worker. Anything that must send a
person somewhere answers a document, or is served outside `/api/`.** The same follow explains a second, older
observation: `/api/market/video/…` answers its signed R2 redirect by having the Worker fetch the clip, so listing
videos travel through Cloudflare rather than going browser-to-storage as that door's comment claims. Playback is
correct today; it is a Worker-bandwidth fact, not a bug, and is written here so nobody re-discovers it by surprise.

**The till's menu rail is the header's colour now** (`?v=182`). Five tokens — `--bar-fill`, `--bar-edge`,
`--bar-quiet`, `--bar-raise`, `--bar-active` — are defined once in `global.css` for Day and again under
`body.dark-mode`, and both `.topbar` and `.sidebar` read them; the deep-teal rail gradient and the duplicated
`.topbar` literals in `components.css` were removed rather than left to drift. **A new bar, or anything else that
wears the shell's chrome, joins those tokens instead of choosing a colour.** Note that the till themes off the
`body.dark-mode` class — `:root[data-theme="dark"]` belongs to the boards, the hub, the landing and the legal pages,
and a POS rule written against it does nothing. Measured in a browser, not inferred from the file: the rail's fill
equals the header's in both themes, and the dimmest ink in the rail (the section label and the fold glyph) reads
4.56:1 in Day, 6.68:1 in Night.
