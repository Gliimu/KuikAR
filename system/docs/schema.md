# KuikAR schema

Supabase project: `ertymkcoktyxgixgecjk`. Auth is username-based: the login form takes a
business name or 4-digit business code plus a username and maps it to a namespaced
`@pos.kuikar.com` address. That address is a handle, not a mailbox — the hostname has no MX
record, so nothing can be sent to it and no real email account is ever shadowed. Migration 016
moved the accounts that were built under `@ramsypos.app`.

This document names the tables a screen reads, not every object in the database. What exists **today** is
`node tools/db.mjs status`: it reads the checksummed ledger `public.kuikar_migrations` and reports applied, pending
and drift, and the DDL itself is the files in `system/docs/migrations/`. Nothing here is evidence that a migration
ran — a table this document describes can still be missing from a database, and one it does not name can exist.

## Tables

| Table | Key columns | Notes |
|---|---|---|
| `organizations` | id, name, slug, code, app_name, receipt_name, logo_url, app_icon_url, primary_color, button_color, layout, receipt_design, address, phone, enabled_features (text[]), till_locked_at, plan, status | Tenant record + branding + feature selection. `code` is a unique 4-digit business ID. `receipt_name` (migration 018) is the name printed across the top of a slip; empty means print `name`. `app_icon_url` (migration 019) is the 512×512 square cut from the logo, used for an installed desktop app and a phone home screen; empty means the KuikAR icon. `till_locked_at` (migration 037) is the instant this business's till writes stop — the bill's verdict, written by `getBill()` through the service role and unreadable-by-nothing but unwritable-by-a-browser; null means no bill has been computed, which means open. Every org defaults to KuikAR branding and the default feature set. |
| `profiles` | id (= auth user id), full_name, role (`manager`/`admin`/`pos_attendant`), job_title, department, category, avatar_url, organization_id, must_change_password | One row per user. `job_title`/`department` are labels copied from `org_options`. `must_change_password` (migration 014) holds a member on `#set-password` until they replace the password their manager handed out. |
| `items` | id, name, price, category, image_url, barcode, organization_id | Inventory. `barcode` is unique per org and drives POS scanning. |
| `sales` | id, attendant_name, total_amount, items (jsonb), payment_method, payment_note, organization_id, created_at, attendant_id (migration 035, **applied 2026-12-11**), source (migration 060) | Insert-only from the app; dashboard reads. `payment_method` is Transfer/Cash/Card/Others; `payment_note` explains "Others" and what came from the board — a Market order is filed under `attendant_name = 'KuikAR Market'`. A POS line counts `qty`, a Market line counts `quantity`, and Analytics reads both. `attendant_id` is stamped by a trigger from the signed-in member, so Analytics filters on the person and a rename cannot split their history; a row from before 035 has no id, so the page still falls back to `attendant_name` for those. `source` is written by the door that makes the row — `market` for a board order, `till` (the default) for a POS sale — and is what stops a turnover charge billing the same money twice, because a shop already pays a plan. |
| `subscriptions` | id, user_id, plan, status, trial_*/subscription_*_date, amount_paid, paystack_reference, organization_id | Written only by the backend. Post-paid bill payments land here as `plan = 'postpaid'` with `subscription_end_date` = the day the paid bill covers up to. |
| `messages` | id, sender_id, sender_name, content, mentions, organization_id, created_at | Team forum. |
| `platform_admins` | user_id | Platform-level operators; `permissions text[]` (migration `028`, default `{all}`) limits which console sections each may open, `added_by` names who granted it. Enforced per request in `backend/server.js`. |
| `platform_settings` | id (always 1), the till's rate list (`price_base_business`, `members_included`, `price_per_extra_member`, `addon_management_monthly`, `addon_forum_monthly`, `addon_port_monthly`, `turnover_rate_pct`, `turnover_cap_monthly`, `days_per_window` — migration 060), trial_days, market_* plan prices, ads_* rates, banner_* (`price_per_feature_member`, `price_per_addon_member` and `min_monthly` are retired, unread) | Billing + trial defaults. No RLS policies: backend-only via service role. A dial edited here prices only the windows that open after the edit. |
| `kuikar_bill_days` | id, organization_id, day, members, features (text[]), turnover_naira, sales_count, counted_at | The daily ledger a bill is built from (migration 060), written on the day itself by migration 061's triggers from the till and by the backend at the doors that change a shape. `members` and `features` only ever move upward for a day already written. RLS on, no policies: service role only. |
| `kuikar_invoices` | id, code, organization_id, org_name, window_start, due_date, grace_end, rates (jsonb), lines (jsonb), days_billed, the naira columns, state (`open`/`final`/`settled`/`waived`), opened_at, finalised_at, settled_at, reference, waived_for | One statement per business per window (migration 060). `rates` is the frozen price list the window opened with; `lines` is the statement as printed. The `kuikar_invoice_guard` trigger refuses to let a closed row's numbers move or its state go backwards, so "immutable" is a constraint rather than an intention. `waived_for` is an enum, never prose. RLS on, no policies — a business sees its closed rows only through `getBill()` (`bill.statements`), which is what the Usage page's Statements table prints. |
| `platform_pages` | slug (terms/privacy/support/training), title, content, updated_at | Admin-editable footer pages; world-readable for signed-out visitors. Its `blog` row goes with 076: KuikAR's news is `kuikar_blog`, not a page an owner writes. |
| `kuikar_blog` | id, slug, kind (`update`/`news`), title, standfirst, body, published, published_at, author_name, created_at, updated_at | KuikAR's own news, written in the console and read at `blog.kuikar.com` (migration 076). RLS on with a service-role-only policy, so a reader gets only the field list `GET /api/blog` hands back. |
| `platform_messages` | id, organization_id, body, created_at, read_at, sender_role, sender_name, sender_avatar_url | The support conversation between a business and KuikAR, read and written through `/api/support/*`. |
| `org_options` | id, organization_id, kind (`role`/`department`/`category`), name, access_level | Company-defined roles (with app permission level), departments and item categories; seeded defaults per org. `020_role_gating.sql` kept writing these to the manager alone; `034_admin_item_categories.sql`, **applied 2026-12-11**, widened the insert and delete policies to `('manager','admin')` so an admin can file the category an enlistment needs. |
| `device_sessions` | id, organization_id, profile_id, device_label, scanned_at, expires_at, ended_at | One row per phone/tablet signed in from the Port page (migration 011). `expires_at` null = never; `ended_at` set when access is ended. |
| `marketplace_categories` | id, slug, name, sort_order, active | What the board is chopped into. Seeded with 14 categories; read-only to anybody, edited from the console. |
| `marketplace_vendors` | id, user_id, shop_slug, username, shop_name, owner_name, phone, email, city, state, category, logo_url, status (`pending`/`approved`/`rejected`/`suspended`), is_demo, review_note, reviewed_by, identity_status (`none`/`pending`/`verified`/`rejected`) | One shop per person. Approval belongs to KuikAR alone: a trigger blocks a vendor from changing their own `status`, `is_demo`, `user_id` or `shop_slug`, and (from 027) `identity_status`. |
| `marketplace_listings` | id, vendor_id, category_id, title, description, kind (`goods`/`service`), condition, price_type (`fixed`/`negotiable`/`on_request`), price, city, state, images (jsonb), status (`live`/`sold`/`removed`), views | The board itself. Only an approved shop may post, and from 027 only one whose identity check has passed; live listings are world-readable, the rest only to their vendor. A trigger caps a signed-in shop at 20 `live` rows at a time. |
| `marketplace_enquiries` | id, listing_id, vendor_id, buyer_name, buyer_contact, message, status (`new`/`read`/`closed`), vendor_reply | Buyer → shop messages. **No INSERT policy**: the only way in is `POST /api/market/enquiry`, so a bot cannot invent a `vendor_id`. |
| `marketplace_reports` | id, vendor_id, listing_id, reason (`fake`/`dead`/`price`/`prohibited`/`offensive`/`other`), note, reporter_name, reporter_contact, reporter_ip, status (`open`/`actioned`/`dismissed`), resolution, resolved_by, resolved_at | What a buyer says is wrong about a shop or one of its listings. RLS is enabled with **zero policies**: anon and the shop itself read nothing, so a seller cannot see who reported them. The only way in is `POST /api/market/report`; the only way out is the console. |
| `marketplace_moderation_log` | id, actor, actor_email, action (`vendor.approved`, `listing.removed`, `report.actioned`, …), target_table, target_id, detail, created_at | Every decision the console makes about the board, appended, never overwritten. Also **zero policies** — readable only through `GET /api/admin/market/log`. |

Storage bucket `item_images` is public; uploads must live under `org/{organization_id}/...`
and storage RLS enforces it (migration 003); since 027 a person's own avatar may also live under
`avatars/<their uid>/`. Older objects at the bucket root remain readable and are left untouched.
`identity_docs` is a **private** bucket created in 027: insert-only for the owner's own uid folder,
readable only by the service role, and a photograph is deleted once the console writes its decision.

## Logins

Usernames are unique per business, not globally. Accounts are stored as
`<business-slug>.<username>@pos.kuikar.com` (e.g. `gliimu-stores.tunde@pos.kuikar.com`);
the default KuikAR tenant keeps the plain `<username>@pos.kuikar.com` form so existing
accounts sign in unchanged. The sign-in form requires a business name or code;
`POST /api/resolve-org` resolves it (exact name, slug, or 4-digit code) into the
namespace. Every business gets a unique 4-digit `code` at signup; it is shown after
signup, in Settings, and in the manager's "user created" message, and stands in as the
displayed business name until the owner enters a real one.

New and reset members do not share a starting password. `create-user`, the admin
console's add-member route and `reset-password` each generate a random one-time
password (`generateStarterPassword()`, lowercase letters and digits with the
look-alike characters removed), return it once in the response, and set
`profiles.must_change_password`. That account lands on `#set-password` — rendered
instead of the app by the router, and by `login.js` right after sign-in — until
`POST /api/set-password` replaces the password and clears the flag server-side. A
phone signed in from a Port QR code is exempt so a till is never stopped mid-shift.
`loadSignInProfile()` selects the new column and falls back to the old list if
migration 014 has not been run, so sign-in never depends on it. Self-signup
business owners choose their own password and are never flagged.

## Branding

Settings → Business Branding is the manager's page: it edits name, app name, logo, brand
color, button color, layout preset (classic/compact), receipt design (classic/minimal),
and receipt address/phone. A staff `admin` keeps every other right but sees no branding
card, and `migrations/013_manager_only_branding.sql` enforces the same rule in the
database (a trigger rejects a branding-column change made by role `admin`, while
`platform_admins` and the service-role backend pass through). The logo is uploaded to
`item_images` under `org/{id}/brand_*`.
The app applies the app name, logo, `--primary` (brand) and `--button-bg` (buttons) on
load; receipts are rendered per tenant instead of using KuikAR's hardcoded details.
KuikAR's own mark is `assets/logo.png` (256 px squircle with the white double-chevron) in
the sidebar, login, modals and as `assets/favicon.png` (64 px) in the tab. A tenant that
uploads a logo also replaces the tab icon: `applyBranding` rewrites `link[rel=icon]` and
`link[rel=apple-touch-icon]` to that logo, so a branded business never shows KuikAR's mark
in the tab. `manifest.webmanifest` (+ `assets/icon-192.png`, `assets/icon-512.png`) makes
the app installable; the footer's **Get the app** link triggers the browser prompt, or the
manual Home Screen steps when the browser offers no prompt (iOS).

## Buttons

One hover everywhere: `global.css` styles `button[type="submit"]`, `button[type="button"]`,
`.btn`, `.btn.primary/.ghost/.danger`, `.icon-btn` and `.checkout-btn`; `components.css`
only resizes `form button[type="submit"]` (no colour, no ID selectors) so the shared hover
still wins. Buttons built inline — modal OK/Cancel/Confirm, the delete and bill notices —
carry `.dialog-btn` (`.dialog-btn--ghost` when transparent) and close icons `.dialog-close`.
The Forum send button is `class="btn primary send-btn"` instead of its own colours.

## Features and tabs

`organizations.enabled_features` stores only the add-ons on top of the mandatory
workspace. Workspace — Analytics, Point of Sale and Inventory — is included in every
business, cannot be switched off, and counts as 3 features in billing. Add-ons:
Management (team page), Forum and Port (showing items on a phone or tablet away from
the counter). New businesses start with the workspace only and
signup leaves the manager on their own till. Add-ons are listed with a short
explanation and a switch on `pay.kuikar.com`, which is also where the workspace is shown as
included and the current add-ons counted — the terminal no longer holds a page about money.
CSV export ships with Analytics and barcode scanning with Point of Sale, so neither is
a separate feature. The sidebar lists the work only — Analytics, the till, Inventory, Records, then any add-on — and
folds to a rail of marks with the button at its foot (`nav-collapsed` on `<body>`, remembered per device as
`kuikar:navFolded`); the avatar opens two rows — Settings and Sign out — because the account is one of the
products rather than a shelf of links, and Messages is not a till page at all since support became one page
for the platform. The
Products panel in the top bar lists the account hub alongside every other KuikAR product this person may enter.
The pen in its corner arranges the tiles, and it is the same pen every other product wears: the order lives in
one cookie (`kuikar_product_order` on `.kuikar.com`, `landing/product-order.js`), so a menu tidied on the shop
board opens at the till in that order too, and so do the names the catalogue gives each product.
The list is the
backend's answer, not the page's guess (`GET /api/pos/products` → `runs` plus `places`, from
`kuikar_member_places_for`), so a business's owner sees all of them and a member sees only the
businesses and products their own membership was added to. The sidebar lists
an add-on tab only while that add-on is switched on — an org
row with no stored add-ons shows the workspace alone. The router redirects away from
Management, Forum or Port when that add-on is off.

## Billing

Billing is post-paid: a business pays at the end of each period for the days it actually
used, never upfront. Migration 060 replaced the old per-member-per-feature rate with a price
list a business can argue with: `price_base_business` (₦3,000) covers the workspace and the
first `members_included` (3) staff, `price_per_extra_member` (₦700) bills each person above
that, and an add-on is a flat monthly price per business — `addon_management_monthly` ₦2,500,
`addon_forum_monthly` ₦1,000, `addon_port_monthly` ₦1,500 — because a page two people open
should not cost what a page twenty people open costs. Turnover is the only percentage on a
bill: `turnover_rate_pct` (1%) of what the till rang up, i.e. ₦10 per ₦1,000, capped at
`turnover_cap_monthly` (₦25,000) per window so the worst case is a published figure rather
than a meter to trust; rows written with `sales.source = 'market'` are excluded because the
shop's plan already bills that money. There is **no minimum on a bill**. The dials are editable
in `#admin` → Pricing Settings and validated against `RATE_BOUNDS` server-side; the frontend
never hardcodes them. `price_per_feature_member`, `price_per_addon_member` and `min_monthly`
are retired — nothing reads them, and the console has no box for them.

Two rules keep a bill readable after the fact. A window is priced by `kuikar_invoices.rates`,
the copy of the price list taken when that window opened, so a dial moved in the console
changes bills that start after it and never one already accruing. Each day inside the window is
priced by its own `kuikar_bill_days` row — the headcount and the switches the business showed
that day, and the takings migration 061's triggers recorded from the till itself — so deleting
the team on the 27th cannot cheapen the 26 days before it. A day older than the ledger falls
back to the current shape, which is all anyone can honestly say about it. `billing.mjs` holds
both the calendar and the arithmetic and is tested by `billing.test.mjs`; `getBill()` gathers
the facts and hands them over, so no page computes a price of its own.

A bill window opens the day after the trial ends, or the day after the last paid bill was
covered, and closes on the next 28th (`BILL_DUE_DAY`). The total is the sum of the days in it,
each at its own shape and its own fraction of the month (`days_per_window`), plus the capped
turnover charge and any advertising; the accrual stops counting at due date + 3 grace days
because selling is blocked past that point — after which the invoice row is closed to `final`
by the same reading, and `kuikar_invoice_guard()` refuses any later change to its numbers.
Paying records coverage up to the window end, so the
next count starts fresh the following day, deduped on `paystack_reference`. Every path that
credits a bill confirms the money actually moved, and they all end at one function,
`settleConfirmedPayment()`: the browser return calls `GET /api/paystack/verify/:ref`;
`POST /api/paystack/webhook` first checks Paystack's `x-paystack-signature` (HMAC-SHA512 over the raw
request body, compared in constant time) and then re-verifies the reference with Paystack; and
`POST /api/paystack/collect` — also run automatically when a till opens onto a bill it cannot use —
lists what Paystack marks `success` for that business and verifies each reference it has not already
recorded. All of them credit the bill from Paystack's own metadata and reject a paid amount that does
not match the bill, and an unsigned or wrongly signed post is refused with 401, so a hand-made
"charge.success" cannot mark a business paid. `GET /api/usage` and `GET /api/subscription/:userId` both return
the live `bill` object (window, due date, grace end, days used, amount due, state =
`trial`/`current`/`due`/`overdue`).

Unpaid past the 3-day grace blocks selling only: POS, Port and the Forum send the member to
`pay.kuikar.com` (the terminal's `#payments` is that address, not a page of its own), while
Analytics, Inventory, Management and Settings stay open. `/api/subscription`
derives `is_active` from that state, so the old prepaid date check is gone. That redirect is
no longer the whole of it: since `037` the same calculation also stores the instant behind it
on the business row (`organizations.till_locked_at`), and the `sales` insert policy reads that,
so the hold survives a tab that was already open when the grace days ran out. The default free
trial length is `trial_days` (3), overridable per company from the admin console.

One model, one door: the bill is computed in exactly one place, `getBill()` in
`backend/server.js`, and every page that quotes a number reads it from there — Usage's hero,
the sidebar's dimmed tabs and the console's business row. Nothing else decides what is owed,
and the database does not decide it either: it stores the answer `getBill()` reached rather than
keeping its own copy of the due day and the grace count. The 6-/12-month pre-pay option that used
to sit beside it is gone from the page and from the terms, because paying in advance is not how
KuikAR works.

Which add-ons a business has is one write, and since 2026-12-11 it is a backend write. A manager or
staff admin used to update `organizations.enabled_features` directly (`006` granted the column to
`authenticated` on top of `001`'s manager-or-admin row policy, and `013` deliberately leaves add-ons
open to an admin), so the paid switch was only as real as the button that hid it. The Usage page
posts to `POST /api/features`, where the sign-in, the role and the business are checked before
anything changes, and `036_paid_features_stop_direct_write.sql` then revoked the column from
`authenticated` — so a browser can read which features a business is billed for and cannot extend
them. That revoke went in after the route was live, which is the only order that was ever safe, and
the page's fallback direct write has since been deleted.

Paystack never sees a member's real login address. `checkoutEmail()` rewrites it as
`<user>@<business-slug>.pay.kuikar.com` (e.g. `tosin@ramsy-stores.pay.kuikar.com`) so the checkout
page names the business rather than the internal `@pos.kuikar.com` account. That suffix has to be a
domain that really exists: Paystack answers 400 `"email" must be a valid email` for an invented TLD,
and while the address ended in a bare `.kuikar` every bill payment was refused — from the till's Pay
button and from `pay.kuikar.com` alike, because both call the same builder. Nothing receives mail at
`kuikar.com` yet, so a receipt sent there still goes nowhere until the owner turns on mail routing.

The money host (`pay.kuikar.com`) shows only what is owed right now — amount, badge, window,
due date and the Pay-now button — plus the add-on picker and the closed statements. The rate table and the billing rules
live on the Terms of Usage page instead, built from the public `GET /api/pricing`, which
returns the prices, the feature catalog with its `basic`/`addon` groups and a `billing`
block (`due_day`, `grace_days`, `days_per_month`, `free_member_every`); `views/pages.js`
falls back to the shipped defaults when the cold backend does not answer. Add-on cards sit
in one row: three columns on a desktop, and on phones and tablets (under 900 px) a
horizontally scrollable, snap-aligned row rather than a tall stack.

## Scanning

There is one search box at the till. While you type it filters the item tiles by name or
barcode; pressing Enter (what a barcode gun does after typing the code) adds whatever the
text points at — an exact `items.barcode` match first, then an exact item name if only one
item has it. A code with no match, or a name shared by several items, leaves the cart
untouched and says so under the box, so a mis-scan cannot silently add the wrong item.
Browsers with the `BarcodeDetector` API also get a camera button beside the box that reads
EAN/UPC/Code 128/Code 39/QR codes from the phone or webcam. Barcodes are unique per org and
are entered in Inventory; without one, an item is still sellable by tapping it.

## Roles, departments and categories

`org_options` holds each business's roles, departments and item categories, seeded with
Manager, Admin, POS Attendant, Receptionist and Gym, Bar, Restaurant, Saloon, General for
the first two kinds and food, drinks, services for categories. Managers and
admins add or remove all three in Management (Team page). Adding a member picks a role —
whose `access_level` becomes `profiles.role` — and a department, copied to
`profiles.job_title` / `profiles.department`. Changing a role option later does not
rewrite existing members. Categories drive the POS filter menu and the category pickers in
Inventory; the POS list and Inventory selects compare them case-insensitively, and an item
whose category was since removed still shows in its edit form.

## Platform admin console (`#admin`)

Visible to rows in `platform_admins`, narrowed by each row's `permissions` (an `all` row
sees everything; otherwise only the tabs it names). Can: pause/activate a company, set a
company's trial length, delete a
company with all members/items/sales/messages (the `kuikar` tenant is protected), edit
pricing settings, and edit the terms, privacy, support and training pages. The **Blog** tab is different from those:
it writes `kuikar_blog`, KuikAR's own news, and no business has a row there. The
**Team** tab holds a **Platform admins** card where a full admin grants, narrows or removes
another admin's scopes; **Market → Shops** and **Jobs → Companies** rows carry **Verify ID** /
**Remove ID mark** for the identity mark.
Footer (terms/privacy/support + copyright) appears on every in-app page. Terms, Privacy, Support and Blog are printed
by `js/layouts/footer.js` whatever the Pages table holds, at their `kuikar.com` addresses — support included since the
product copies of the page were deleted, so one document answers for nine products; a row the console wrote for any of
those slugs is dropped rather than printed twice. The Support page is the chat card (or the signed-out message form)
with the admin's page
text rendered as a separate card underneath it — contacts plus "Response time: within
24 hours. / Support hours: Monday - Friday, 9am - 6pm WAT." — so there is no intro card
above the chat and the hours stay editable from the pages editor.

The console is reached at **`admin.kuikar.com`**, beside the app at `pos.kuikar.com`
(`utils/env.js`). On that host the sign-in card is labelled "platform console", the business
field is prefilled with `kuikar` and the signup link is hidden; after signing in the router
sends every hash to `#admin`, and anyone who is not in `platform_admins` is signed out with
a message. The console has its own sidebar (`getConsoleSidebar`) listing only Companies,
Team, Messages, Queries, Pricing, Marketplace and Pages & Footer — no business tabs, no
Profile menu item — and the old tab strip stays in the DOM but hidden because it drives
panel switching. Marketplace is three panels of its own — Shops (approve, reject, suspend,
with the reason the vendor sees), Listings (search, take down, put back) and Categories
(hide, show, reorder, add) — under a strip of counts for what is waiting and what is live.
On a
business host `#admin` redirects to `#dashboard`, and the topbar link reads "Platform
console" and points at `adminOrigin()`, which drops the app's own label so
`pos.kuikar.com` links to `admin.kuikar.com` rather than `admin.pos.kuikar.com`. Local
development (`localhost`, `127.0.0.1`) has no subdomains, so `#admin` keeps working there;
`admin.localhost` also resolves for testing the console host.

## Profile pictures

Anyone can upload a picture in Settings → My Profile (`org/{id}/avatars/{user}_*` in
`item_images`, stored as `profiles.avatar_url`). Avatars show beside forum messages and
in the Management team list so actions are attributable at a glance.

## Marketplace (`shop.kuikar.com`)

A separate audience from the POS tenants: shops rent space on the board and deal with their
buyers directly. Space is free — there is no market price column and no billing hook.

Checkout exists without Kuikar holding money. A buyer with a KuIKAR account orders one listing
at a time; the shop is paid on delivery, by bank transfer with a photographed receipt, or by
Paystack credited to the seller. Payment status is recorded, never processed: `market_orders`
and `market_order_items` (migration 029) are the record, and a completed order also writes a
`sales` row into the shop's POS ledger so its analytics count what the market sold.

The same board holds two kinds of stock. A shop-owned listing is written by the vendor as
before. An inventory-backed listing is an `items` row the shop ticked **Sell on Market**: the
listing carries `inventory_item_id`, `sell_online` keeps it published, and `stock` moves on
both sides — an online order calls `market_take_stock`, a cancellation `market_return_stock`,
and a till sale calls `pos_take_stock`. One item, one stock.

`pos.kuikar.com` shows the shops directory (`GET /api/pos/directory`): approved shops with at
least one live listing and `hide_from_directory` false, each card linking to its
`shop.kuikar.com/shop/<slug>` page. A shop turns that off in Shop details.

Sign-in is the same trick as the business login, in its own namespace so the two can never
collide: a shop account is `<shop-slug>.<username>@shop.kuikar.com`, and the sign-in form
takes the shop name (resolved by `POST /api/market/resolve-shop`, exact slug first, then a
case-insensitive name match) plus the username and password chosen on the application form.
A marketplace account has no `profiles` row, so `current_org_id()` returns null for it and it
cannot see a business's data; a business account has no `marketplace_vendors` row, so
`current_market_vendor_id()` returns null for it and it cannot moderate the board.

Five routes are public and go through the backend, each rate limited per IP and each with the
`company_website` honeypot: `apply` (5/hour, creates the auth user and a `pending` shop, and
deletes the auth user again if the row insert fails), `resolve-shop` (20/10 min),
`enquiry` (10/hour), `report` (5/hour) and `view` (120/10 min, read-then-write because the bundled
postgrest-js has no `.increment()`). Everything else — browsing, searching, a shop's own
listings and enquiries — reads and writes Postgres straight through PostgREST under RLS, the
same way the business app does.

**What the board is allowed to claim.** `is_demo` is what a shop page shows instead of the
approval tick: a marked shop wears *Example* and its listings carry the same word, because the
shops seeded to prove the board work were written by us and nobody is selling from them.
"Lifted to a real shop" is a console press of its own (`POST /api/admin/market/vendors/:id/demo`),
not something that rides along with an approval. A report reaches a queue, never the shop, and the
copy on `/support` and the application page says that plainly — Kuikar is not in the payment path
and cannot refund a transfer made to a seller.

Suspension is not just a badge: marking a shop `rejected` or `suspended` from the console also
sets its `live` listings to `removed`, so a closed shop cannot keep selling from an old link.
Both that and a single listing takedown now require a sentence explaining why, and write a row to
`marketplace_moderation_log` (migration 021).

Storage shares the public `item_images` bucket under `market/{vendor_id}/...`, with its own
insert/delete policies (section 8 of migration 015). The business path `org/{id}/...` and its
policies are untouched.

## Job board (`jobs.kuikar.com`)

The third board on the same database and the same Worker (migration `022_job_board.sql`). It is
deliberately a copy of the marketplace's shape rather than a new system: companies rent nothing,
candidates pay nothing, and Kuikar is not in any payment path — it only reads an application and
hands it to the company.

Six tables: `job_employers` (the company, and the account's owner), `job_categories` (the fields,
`active` and `sort_order`, seeded once), `job_postings` (a vacancy; `status` is `live`, `closed` or
`removed`), `job_applications` (one per candidate per vacancy), `job_reports`, and
`job_moderation_log` — the same two queues the marketplace got in migration 021, in their own
namespace so a job report cannot appear in a shop's queue. Since 027 a company goes on the board as `approved`
with `identity_status = 'none'` (a **New company** label) and waits only on the identity check before its
first vacancy, which the recreated insert policy and `guard_job_employer()` enforce.

Sign-in is the third instance of the same trick: a company account is
`<company-slug>.<username>@jobs.kuikar.com`, and no `profiles` row exists for it, so it cannot see a
business's data and a business account cannot moderate the board. The three namespaces mean one
username can be used on all three boards without a collision.

Five public routes go through the backend, each rate limited per IP and each behind the
`company_website` honeypot: `register` (5/hour — it creates the auth user and a `pending` company,
and deletes the auth user again if the row insert fails), `resolve-company` (20/10 min),
`apply` (20/hour), `report` (5/hour) and `view` (120/10 min, read-then-write). Browsing, searching,
a company's own vacancies and its applicant list all go straight to Postgres through PostgREST under
RLS. `job_applications` has **no insert policy at all**: an application can only arrive through the
backend, which is what keeps a candidate's `contact` from being written by anyone else's form.

Three rules the board enforces twice — once in the database, once in the page:

- **Fifteen live vacancies per company** (`guard_job_posting_cap`). The form says so before the
  sixteenth is refused.
- **A company cannot edit its own standing** (`guard_job_employer`): `status`, `is_demo`, `user_id`
  and `company_slug` are stripped from the update, and the profile form never sends them.
- **A salary without a period is a lie** (`salary_period` is required unless the price is "say at
  interview"), which is also what the posting form's own check does before it sends.

`is_demo` means the same thing here as on the marketplace: the company is ours, written to show what
a page looks like, and an application sent to it goes nowhere — so the page shows *Example* and no
form at all.

**Hosting.** The board is live: `jobs.kuikar.com` was attached to the kuikar Worker on 2026-12-05, and
its `JOBS_HOSTS` branch answers every extensionless path with `/jobs/home.html` — re-checked
2026-12-20, the host answers `200` with the shell (3,877 bytes). `system/frontend/jobs/` borrows the
marketplace's stylesheet, icons and shortlist module by absolute URL, so one module instance serves
both boards. The console has a **Jobs** tab (`js/views/admin.js`, grant word "Job board moderation",
shipped `53288d7` at `?v=54`) against the `/api/admin/jobs/*` routes above, and the Products menu maps
the tile straight to the host (`PRODUCT_HOSTS` in `market/js/views/parts.js`).

## Kuikar accounts (`<username>@kuikar.com`)

The fourth login namespace, and the only one a person opens without anyone reviewing it. It is the
buyer's own account on the marketplace: one username, no shop, no application, no approval (migration
`023_buyer_accounts.sql`).

Two tables. `kuikar_accounts` is the person — `user_id` into `auth.users`, a unique lowercase
`username`, an optional `display_name`, an optional `recovery_contact`, the `preferences` jsonb added
in 026 (theme, language, currency, region), and `avatar_url` from 027 (one picture, uploaded to
`item_images/avatars/<uid>/`). `market_saved` is the list
they keep: `account_id`, `listing_id`, the title as it was when it was saved, capped at 200 rows by
`guard_market_saved_cap`.

The table is named for the human and not for the board on purpose. When the other Kuikar products
start accepting one login, nothing has to be renamed or moved — a POS staff member and a shop owner
are still separate accounts with their own namespaces, and this row is what a *person* has.

A `kuikar_accounts` user has no `profiles` row, so it cannot read a business's data; the row is also
not a vendor, so it cannot post a listing. RLS lets the owner read and update their own account, and
read/insert/delete their own saved rows. There is **no insert policy on `kuikar_accounts`**: opening
an account goes through `POST /api/account/join`, which is the only place that can rate limit it per
address (5/hour), refuse a filled-in honeypot, check the username is free, and delete the auth user
again if the row insert fails.

The address `<username>@kuikar.com` is a handle, not a mailbox — it never receives anything. The way
back into a forgotten password is therefore never mail sent to the handle: it is the recovery proofs
the person sets on `kuikar.com/account` (below), checked by the backend and ended with a one-time
in-memory ticket.

### The way back in (`kuikar_account_recovery`, migration 030)

`migrations/030_account_recovery.sql` adds one service-role-only table, `kuikar_account_recovery`,
keyed by `account_id → kuikar_accounts(id) on delete cascade`. RLS is on with **no policies** and
`revoke all` from `anon` and `authenticated` — the browser reaches it only through the backend,
exactly like `identity_checks` in 027. It holds:

- `contact_hash` / `contact_verified_at` — HMAC-SHA256 (keyed with the session secret) of
  `recovery_contact` as it stood when a code was passed, and the time. The verified mark is a digest
  of the address, not a flag, so editing the contact silently counts as unverified until a new code
  passes — even if the edit came from the market's direct PostgREST write.
- `code_hash` (`"<salt>:<sha256>"`), `code_expires_at`, `code_sent_at` — one live 6-digit code per
  account, 15 minutes and 60 seconds between sends.
- `questions` jsonb (max 3 entries; the UI stores exactly 2) of `{id, salt, hash}` against a fixed
  8-question bank in `server.js`, plus `questions_set_at`.
- `attempts` and `locked_until` — one counter for both paths; six wrong answers or codes pause that
  account's recovery for 30 minutes. Changing the questions resets both.

Endpoints, all first-party only and rate limited per address:

- Signed in (personal token): `GET /api/account/security`; `POST /api/account/recovery/questions`
  (two distinct bank ids, ≥2-character answers, current password required);
  `POST /api/account/recovery/contact/send` and `/confirm` (email only, password required to send).
- Signed out: `POST /api/recover/start` (answers *questions* or *code*, never says more than the
  account already allows), `/answer`, `/code`, and `/reset` (a single-use ticket, 10 minutes, new
  password ≥8 characters via `auth.admin.updateUserById`). A missing account and an account with no
  proofs get the same 404 text.

Mail leaves through `system/backend/mail.js`, a plain `fetch` to Resend (`RESEND_API_KEY`) or Brevo
(`BREVO_API_KEY`) with `MAIL_FROM`; without a key it is inert and the send route answers 503 with a
truthful message. The questions path needs no sender at all. A completed reset cannot end Supabase
sessions already open on other devices — the page says so, and closing them is the job of the shared
cookie's revocation pass (migration 031).

`/sign-in` asks a visitor which of the two they are — *I am buying* (this namespace) or *I am selling*
(`<slug>.<user>@shop.kuikar.com`). Both go through the same Supabase session, so a browser is one
identity at a time; the device's own shortlist stays underneath and returns on sign-out.

### The account page and the businesses it owns

`kuikar.com/account` is the account's home (added 2026-12-08). It signs a person in once and
lists what that one identity opens: the market as a buyer, and every business they started. The
Worker answers `/account` with `account/home` and passes `/account/`, `/js/config/backend.js` and
`/js/config/supabaseClient.js` through; the page itself is `noindex` and the apex robots file
disallows it.

A business is deliberately **not** the personal account. It is its own `auth.users` row with its
own password, handle `<slug>.<username>@kuikar.com`, recorded in `kuikar_businesses`
(`owner_account_id` → `kuikar_accounts`, unique `auth_user_id`, unique `slug`) and linked to its
POS `organizations` row by `organizations.business_id` (migration `024_kuikar_businesses.sql`).
The reason is that a business carries staff and must survive a personal password change; what
ownership adds is the right to open it without being asked for that password again.

Backend endpoints, all requiring the personal account's Supabase access token as a bearer:

- `GET /api/account/overview` — the account and its businesses, each with the POS code/plan if
  one is linked and the shop (`marketplace_vendors`) or company (`job_employers`) started from
  that business. Both link tables are read tolerantly: before migration 025 adds the
  `business_id` columns the overview warns in the log and reports "no shop yet" instead of
  failing.
- `POST /api/account/business` — starts a business: one auth user, one `kuikar_businesses` row,
  one organization (trial, default features, seeded options), the manager profile and the trial
  subscription. Five per account, ten an hour per address. The slug is reserved across
  `kuikar_businesses` and `organizations`, and a typed word list (`kuikar`, `admin`, `shop`, …)
  is refused so no business handle looks like an address of ours.
- `POST /api/account/business/:id/shop` and `…/company` — open a shop or a company for a business
  this account owns. The row is inserted with `user_id = business.auth_user_id` **and**
  `business_id`, so every existing vendor/employer policy in 015/022 (which match on `user_id`)
  grants the business full powers without a single policy rewrite. Five attempts an hour per
  address, honeypot field, and one row per business (the unique partial indexes in 025). If 025
  is not pasted yet the endpoint answers 503 with a plain "not from here yet" message.
- `POST /api/account/open` — `{tool: 'market'}` signs the person's own account in at
  shop.kuikar.com (the browse board); `{tool: 'pos', business_id}` signs in a business only if
  this account owns it; `{tool: 'market'|'jobs', business_id}` signs the business in and lands on
  that board's `/dashboard`, but only if the business already has a shop/company row — otherwise
  404 with "no shop on the market yet". Every open mints a Supabase magic-link `hashed_token`,
  returned in the URL fragment (`#sso=…`) so it never reaches a server. POS (`js/sso.js`,
  evaluated before the router), the market (`market/js/main.js`) and the job board
  (`jobs/js/main.js`) exchange it with `verifyOtp`, clear the address and carry on; an expired
  token falls back to that product's sign-in page.

`POST /api/resolve-org` answers `domain: '@kuikar.com'` and `prefix: <slug>` for an organization
with a `business_id`, so the terminal's own sign-in accepts the business name, the owner's
username and the business password. Members always sign in at the till namespace:
`staff_prefix` is the business slug (null for the default tenant), and the form tries
`<staff_prefix>.<username>@pos.kuikar.com` first, falling back once to the business handle.
`POST /api/resolve-shop` and `/resolve-company` answer the
same way for a linked shop/company: the namespace becomes the business slug and the domain
`@kuikar.com`, so market and jobs sign-in pages accept one handle everywhere
(`<business>.<user>@kuikar.com`). A shop or company with `business_id` null keeps its
`@shop.kuikar.com` / `@jobs.kuikar.com` namespace, unchanged. Organizations created at the
terminal itself also keep `business_id` null and their existing namespaces.

## The KuikAR blog (`blog.kuikar.com`)

The blog stopped being a product on 2026-12-30, when the owner took the publishing feature away — "Blog is only going to be
for the kuikar admin to upload updates and it's news and what's new." Migration `076_kuikar_blog.sql` **drops** what 052
built: `blog_posts`, `blog_seen`, `blog_post_view()`, `blog_posts_sweep()`, `platform_settings.blog_live_max`, and the
`platform_pages` row whose slug was `blog`. Those existed to hold strangers' words accountable — a moderation queue, a
takedown state, a per-business cap, a reader counter — and once only KuikAR writes, there is no stranger to hold. Dropping
them is the honest end of a feature; leaving them dark would leave a schema nobody reads. **Applied on 2026-12-31**, and
read back: `blog_posts` and `blog_seen` held zero rows when they went, the `platform_pages` row that went with them was
still the sentence 006 seeded it with, and `kuikar_blog` is empty — so the doors answer an empty list rather than a 503,
which is what `blogUnavailable()` (`503 "The blog is not open yet."`) is kept for: a database that has never been
migrated, not a blog with nothing published yet.

One table, `kuikar_blog`: `slug` (lowercase words, `^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$`, unique, and it never changes once
written, because a link somebody shared *is* that address and not the words around it), `kind` (`update` or `news`),
`title` 4–140, `standfirst` d240, `body` d40000 of plain paragraphs, `published`, `published_at`, `author_name` 2–60 —
words the entry carries, never an email address, since a public page prints no identity a stranger could use — and the two
timestamps. Two constraints do the product's promising: a published entry is dated, and a published entry has something to
read (e40 characters of body). One index, `(published, published_at desc)`, is the list.

**There is no browser door.** Both roles are revoked everything and RLS is on with a service-role-only policy, so what a
stranger may read is exactly what the doors hand back as a field list: `GET /api/blog` (published, newest 30, 240 reads per
10 min per IP) and `GET /api/blog/:word` (one published entry, 480 per 10 min). Writing belongs to the console —
`/api/admin/blog/{posts,save,publish,delete}` behind the admin gate and the `blog` scope `adminScopeForPath` already gave
that path — with the **Blog** tab in `js/views/admin.js` as the only writer. A draft is a state, not a review: an entry
half-written at midnight should not go out because somebody closed the tab.

The page answers on `blog.kuikar.com`: `worker.js` sends the host's root to `system/frontend/blog/home.html` and a
single lowercase word — `BLOG_ENTRY` — to `post.html`, and fetches anything else at the address asked for. It wears the
apex chrome (landing.css + legal.css, the clay nav and footer) and the rules it needs live in `legal.css` with the other
documents, because the routing is a product host and the page itself is a document. Every product's footer links to it,
and it is out of the Products grid, the share card and the marks. `kuikar.com/blog` and any `kuikar.com/blog/<word>`
`301` to the host instead: per-business addresses were printed on cards and written into other people's notes, and an
entry's words survive the move. Because a single word on this host *is* an entry, the two shells write every link to
another document in full — `https://kuikar.com/terms` and not `/terms` — or a footer link would be read as a word and
answered with an entry that does not exist.

## Delivery (`ship.kuikar.com`)

Migration `075_ship_waybills.sql`, **applied 2026-12-31**. Three tables, and the line they hold is that KuikAR
*records* a delivery and never performs one: there is no fee column, no arrival-promise column, no position column and
nothing that moves cash. A delivery charge is the shop's to set, and `getBill()` in `system/backend/server.js` stays
the only arithmetic in the product.

`ship_riders` is the list a shop picks from — `name`, `phone`, `kind` (`bike`/`van`/`truck`/`other`), `note`,
`active`. No login, no plate, no capacity: a rider is a person the shop already knows, and the phone is stored for one
reason (to call them), which is why the public tracking page never prints it.

`ship_waybills` is the paper: `code` (unique, `^SD-[0-9A-F]{8}$`, so the code a shop writes on a bag is also an
address), `goods`, `pieces` (1–99), a pickup place with `pickup_latitude`/`pickup_longitude`, a drop place with its own
coordinates plus `drop_note`, `receiver_name`/`receiver_phone`, the rider frozen onto the row as `rider_id` +
`rider_name` + `rider_kind`, `status` + `status_at`, and `collect_amount` — cash the rider is told to bring back, which
this desk counts and never moves. Coordinates follow the rule 071 and 074 set: a hand on the map or Nav's own answer,
never a suburb guessed out of typed words. `status` is `booked` → `assigned` → `picked_up` → `arrived` →
`delivered`/`failed`/`cancelled`, and `booked` may not carry a rider. A waybill hangs off `org_id` **or** `vendor_id` —
a till business and a board shop are different rows and neither has to be the other, exactly as 068 models
membership — so every read the desk makes stays inside one place. The `ship_waybill_content_freeze` trigger refuses to
let the goods/pieces/places/receiver/amount change once the parcel is `delivered`, `failed` or `cancelled`: a trail
that can be edited after the fact is not a trail.

`ship_waybill_events` is the trail: `kind` (the seven statuses plus `note`), `place`, `note`, `actor_user_id`,
`created_at`. Insert-only even for the service role (`revoke update, delete … from service_role`), and its FK to the
waybill is `RESTRICT`, which — because every waybill gets a `booked` event the moment it exists — is what makes a
booked delivery impossible to erase. A shop cancels one; it does not delete one.

All three are revoked from `anon`, `authenticated` and `public`, RLS is on with a service-role-only policy, so the
browser touches none of them directly. The doors are `GET /api/ship/businesses` and `GET /api/ship/desk` (the signed-in
shop's own board), `POST /api/ship/waybills` and `POST /api/ship/waybills/:code/trail` (a person at the shop),
`POST /api/ship/riders`, and the one anonymous door `GET /api/ship/track/:code`. That last door uppercases the code it
is given — a lowercase code typed on a phone is the same delivery — is limited to 120 lookups per 10 minutes per
address, and answers a *field list* rather than a row: who sent it, the status and its word and time, goods, pieces,
the two places, the receiver's **first name only**, the rider's name and vehicle kind, and the trail as
kind/place/time capped at 40. Nobody's phone number is in it. Anyone holding a code may read it, which is exactly why
it hands back so little.


## Advertising partners (`earn.kuikar.com`)

Migration `077_ads_partner_earnings.sql`, **applied 2027-01-01**. A partner is a person who shows KuikAR ads on a page
they already own and is paid a share of the naira those views billed an advertiser. Four tables, every one under row-level
security and reachable only through the service role; the doors that write are SQL functions, so no board token can put a
figure in the ledger.

`ads_partners` is the offer: `user_id` (the sign-in that owns it), `label`, `site`, `audience`, `state`
(`pending` → `approved` → `paused` / `refused`), a `note` from KuikAR saying why, a unique 16-hex `token` (the only thing
a partner's page has to know), and `payout_rail` (`credit` / `bank` / `paystack`) with `payout_bank` / `payout_account` /
`payout_name` and `applied_naira`. **An address is approved by a person looking at it** — an ad served from that page
reads as KuikAR vouching for it — and a refused site cannot re-offer itself.

`ads_partner_usage` is the count: primary key (`partner_id`, `campaign_id`, `day`), holding `views`, `clicks`,
`gross_naira` and `share_naira`. Written only by `ads_partner_slot(p_token, p_visitor)`, which is called when a frame is
painted, and `ads_partner_click(p_token)`. The share is rounded **once over the cumulative gross**
(`floor(now × pct) − floor(was × pct)`), never per view. Nothing on the Earn page does arithmetic of its own: it sums
these columns.

`ads_partner_statements` is the report: `starts_on`, `ends_on`, the same four sums, and `state`
`open` → `agreed` → `paid` / `void`, with `rail` and `reference` recorded when a payment is marked. One open report per
partner. `ads_partner_statement_items` freezes which campaign each line came from, with the percentage in force then.
**A report becomes owed when the partner agrees it**, and `ads_partner_statement_close()` returns nothing — rather than
filing an empty report — when no naira has been counted since the last one.

The embed is one `<iframe>` line, not a script: `GET /api/ads/embed/frame?t=…` answers a whole 320×132 document and
`GET|POST /api/ads/embed/click?t=…&to=…` counts the click and redirects. `to` is accepted only as
`https://ads.kuikar.com/c/<slug>`, so the door cannot be used as an open redirect. `system/backend/server.js` stays the
only place a bill is worked out: an agreed credit is *recorded* here, and reducing `amount_due` by it is a later door.

## Tenant isolation

Every business table above carries `organization_id`. Row Level Security policies restrict all
reads/writes to the caller's org via two helpers:

- `current_org_id()` — the caller's `profiles.organization_id`
- `current_user_role()` — the caller's `profiles.role`

Both are `SECURITY DEFINER` (owned by postgres) so they bypass profiles' own RLS and
cannot recurse. The backend uses the `service_role` key, which bypasses RLS entirely —
that is why backend writes must set `organization_id` in code.

Inside an org, `current_user_role()` also gates *who* (migration `020_role_gating.sql`):
an item may be read by any member — the till needs the list — but only a manager or an
admin may add, reprice or delete one; the sales ledger is readable by those two roles only,
though anyone at the till may write a sale; and `org_options` (named roles, departments,
item categories) plus another member's `profiles` row answer to the manager alone. Categories were
the exception, and `034_admin_item_categories.sql`, applied 2026-12-11, moved them in line with the
items an admin may already file: roles and departments stay manager-only, and so do the Team page
and the brand settings. The
frontend reads the same rules from `js/utils/access.js`, so a page missing from a role's
sidebar is refused by the router and refused again by the database.

## Rollout

1. `migrations/001_multi_tenant_orgs.sql` — orgs table, `organization_id` columns with a
   temporary default of org #1, RLS policies. Safe to run on the live database; the
   existing app keeps writing because inserts fall back to the default org.
2. App code pass (done 2026-11-30) — frontend sends `organization_id` on inserts and
   stores it at login; backend verifies the caller's Supabase JWT and derives the org.
3. `migrations/002_org_defaults_removed.sql` — **run only after the new frontend and
   backend are deployed**; drops the temporary defaults (profiles stays nullable because
   the auth trigger runs before the backend can attach the org).
4. `migrations/003_org_storage.sql` — org-only storage writes; run after the org-aware
   frontend is deployed.
5. `migrations/004_platform_admins.sql` — platform admin table; seed your own user with
   the SQL snippet inside the file. Managers can only edit branding columns on their org.
6. `migrations/005_org_branding_and_code.sql` — 4-digit business codes, layout/receipt
   presets, receipt address/phone; business name becomes nullable (code is the fallback
   display name). Safe to run before deploy; existing orgs get random codes.
7. `migrations/006_platform_control_and_features.sql` — feature selection, button color,
   avatar column, platform settings/pages/messages tables. Safe to run before deploy;
   existing orgs keep all five original features. The new backend routes and pages
   require it, so run it before redeploying the backend.
8. `migrations/007_org_structure_and_barcodes.sql` — barcodes on items, `org_options`
   (roles/departments, seeded for existing orgs), and `job_title`/`department` on
   profiles. Run before deploying this batch; the team page falls back to defaults
   until it is applied.
9. `migrations/008_admin_footer_and_queries.sql` — footer ordering flags on
   `platform_pages` and the `platform_queries` table for the admin inbox.
10. `migrations/009_support_chat_and_teal_brand.sql` — two-way support chat columns on
    `platform_messages` and the teal brand colors for old rows.
11. `migrations/010_sale_payment_details.sql` — `sales.payment_method` and
    `sales.payment_note`; until it runs the POS still saves sales without them.
12. `migrations/011_device_sessions.sql` — `device_sessions` (one row per phone/tablet
    signed in from the Port page) with RLS: org members read, users insert their own,
    managers/admins update expiry or end a device. Port scanning works without it, but
    the connected-devices list needs this migration.
13. `migrations/012_categories_and_postpaid_pricing.sql` — lets `org_options.kind` hold
    `category` (and restricts `access_level` to roles), seeds food/drinks/services as
    categories for every org, adds `price_per_addon_member` to `platform_settings`, sets
    the post-paid prices (₦1,000 basic / ₦500 add-on per billed member, ₦5,000 floor) and
    rewrites the support page text. Run before deploying this batch: without it the
    Management page cannot add categories (the app falls back to the three defaults) and
    the Usage page has no add-on price.
14. `migrations/013_manager_only_branding.sql` — `org_branding_guard` trigger on
    `organizations`: a staff `admin` updating a branding column fails with "Only the
    business manager can change brand settings". Add-ons (`enabled_features`) are not
    blocked, so an admin can still buy or remove one. Nothing breaks before it runs — the
    Settings page already hides the card from admins. *(Later: `036`, applied 2026-12-11, took the
    column away from every browser write, so that toggle now goes through `POST /api/features`.)*
15. `migrations/014_first_login_password_change.sql` — `profiles.must_change_password`.
    Safe to run at any time and safe to leave: existing accounts keep `false`, and the
    frontend falls back to selecting without the column, so nobody is locked out either way.
    Run it to switch on the one-time starter passwords.
16. `migrations/015_marketplace.sql` — the four `marketplace_*` tables, the 14 seeded
    categories, `current_market_vendor_id()` / `current_market_vendor_approved()`, the
    `market_vendor_guard` trigger, RLS for the board and `market/{vendor_id}/` storage.
    Nothing in the business app depends on it, so it cannot break the POS; until it runs,
    every marketplace page reports that the table is missing and applications cannot be
    saved. Run it before `shop.kuikar.com` is advertised anywhere.
17. `migrations/016_email_namespaces.sql` — renames the synthetic login domains: staff
    `@ramsypos.app` → `@pos.kuikar.com`, shops `@kuikarvendor.app` → `@shop.kuikar.com`, and the
    support address in the seeded page copy → `support@kuikar.com`. **Deploy the code and this
    migration together**: a browser that builds `@pos.kuikar.com` cannot sign in to an account
    still stored as `@ramsypos.app`. Open sessions are unaffected (tokens carry the user id), so
    run it right after the deploy lands, when nobody is mid-sign-in.
18. `migrations/017_demo_listing_photos.sql` — points the seeded listings at their pictures.
    Applied and verified 2026-12-04.
19. `migrations/018_receipt_name.sql` — `organizations.receipt_name`. Until it runs the Settings
    page cannot save a receipt name; the slip falls back to the business name.
20. `migrations/019_app_icon.sql` — `organizations.app_icon_url` for the installable-app icon.
21. `migrations/020_role_gating.sql` — the manager/admin/attendant split written into row-level
    security, matching `js/utils/access.js`.
22. `migrations/021_market_trust.sql` — `is_demo` on `marketplace_vendors`, the
    `marketplace_reports` and `marketplace_moderation_log` tables (both with RLS on and no
    policies), the 20-live-listing cap, and the vendor guard restated to include `is_demo`.
    **Deploy the code and this migration together**: `js/api.js` selects `is_demo` on every board
    page, so a board without the column answers 42703 for every visitor. Until it runs, the only
    marketplace page that works is `/support`, which needs no data.
    **Applied and verified 2026-12-07**: `is_demo` reads back `true` on both sample shops and the report and
    moderation tables answer empty rather than 404.
23. `migrations/022_job_board.sql` — the six `job_*` tables, the seeded fields,
    `current_job_employer_id()`, the 15-live-vacancy cap, the employer guard and the salary check,
    with RLS on all of them and no insert policy on `job_applications`. It adds tables and touches no
    existing column, so it cannot break the POS, the console or the marketplace, and the job board
    has no hostname yet — nothing links to it. Until it runs every `jobs.kuikar.com` page answers
    "these vacancies could not be loaded", which is what was seen when the frontend was built; the
    pages that need no table (`/support`, `/start-hiring`, `/sign-in`) render.
    **Applied and verified 2026-12-07**: all six tables exist, the 14 seeded categories and the four sample
    vacancies come back through the board's own query, so the job board waits on a hostname, not on SQL.
24. `migrations/023_buyer_accounts.sql` — `kuikar_accounts` and `market_saved`, `current_kuikar_account_id()`,
    the 200-item cap, RLS for a buyer's own rows, and **no insert policy** on `kuikar_accounts` so an account
    can only be opened through `/api/account/join`. It adds tables and touches nothing existing, so it cannot
    break the POS, the console, the marketplace or the job board. Until it runs, `/join` answers *"That account
    could not be opened"* and a buyer keeps their list on the device as before — which is the behaviour that
    shipped on every earlier pass, so nothing is broken by a delay.
    **Applied and verified 2026-12-07**: both tables exist, `current_kuikar_account_id()` returns null for a
    signed-out caller, and an anonymous insert into either one is refused with `42501` — so the row-level
    security is enforced, not merely declared, and the buyer doors on `shop.kuikar.com` open.
25. `migrations/024_kuikar_businesses.sql` — `kuikar_businesses` (owner account, unique business auth
    user, unique slug) and a nullable `organizations.business_id` with a unique index. It adds one table
    and one column and backfills nothing, so every existing business keeps signing in exactly as before
    (its `business_id` is null). Until it runs, `kuikar.com/account` still signs a person in and the
    market door still works, but the business list answers *"Could not read your account"* and starting
    a business fails — no other product is affected.
26. `migrations/025_kuikar_business_links.sql` — a nullable `business_id` on `marketplace_vendors` and
    `job_employers`, each with a unique partial index (`where business_id is not null`) so one business
    owns at most one shop and one company, plus comments. It also **redefines** `guard_market_vendor()`
    and `guard_job_employer()` to refuse a change of `business_id` from a signed-in vendor/employer
    (`42501`), the same shape as 015 §6 and 022 §8 — the backend and console are untouched because the
    early return only fires when the caller is a vendor. Nothing is backfilled: every existing shop and
    company keeps `business_id` null and its `@shop`/`@jobs` handle. Until it runs, the hub's shop and
    company buttons answer 503, opening a linked shop/company answers 404, and everything else works.
    Undo is not a plain drop: restore the two guard functions from 015/022 **before** dropping the
    columns, or every update to either table fails on a missing `new.business_id`.
27. `migrations/026_account_preferences.sql` — a `preferences` jsonb on `kuikar_accounts`
    (theme, language, currency, region), constrained to the same keys the products write.
    The hub and all three products read it through `/api/account/prefs`; until it is
    pasted that endpoint answers `{stored:false}`, the PUT answers `503`, and each device
    keeps its own choice exactly as before. Nothing else depends on it.
28. `migrations/027_identity_and_avatars.sql` — `avatar_url` on `kuikar_accounts` with the
    `avatars/<uid>/` insert policy on `item_images`; `identity_status` on
    `marketplace_vendors` and `job_employers` (existing rows grandfathered to `verified`);
    the `identity_checks` table (RLS on, **no policies**; `id_type` accepts only `nin`,
    `dl` or `passport` — never a bank number); the private `identity_docs`
    bucket with insert-only access to the owner's folder; helper functions
    `current_market_vendor_verified()` / `current_job_employer_verified()`; every listing and
    vacancy insert policy recreated to require the helper; and guard triggers extended so
    a signed-in shop or company cannot promote its own `identity_status`. Until it runs,
    both session readers see the column missing, report `unknown`, and posting keeps
    working under the pre-027 policies — the identity gate simply has not started. The
    `identity_checks` table has no policy, so even after it exists the document path, the
    number and the answer are readable only through the backend and the console.
29. `migrations/029_market_orders.sql` — one item, one stock, plus orders. It adds
    `items.stock` (null = not counted), `items.sell_online`, `items.online_description`,
    `marketplace_listings.inventory_item_id` (unique, one listing per item),
    `marketplace_vendors.hide_from_directory`, the `market_orders` / `market_order_items`
    tables with buyer-read, vendor-read and vendor-update policies, the service-role only
    `market_take_stock` / `market_return_stock`, the authenticated `pos_take_stock` for the
    till, and the `market-receipts/<uid>/` insert policy on `item_images`. **Until it runs**,
    the inventory form still saves (the new columns are dropped from the insert when Postgres
    reports them missing), the Sell on Market tick answers *"Open a market shop first"* or a
    schema error, `/stores` renders an empty directory, and checkout fails when it posts.
    Nothing already working depends on it. The POS writes the order's sale into `sales` at
    completion, so the analytics page shows market revenue once this is applied.
30. `migrations/030_account_recovery.sql` — `kuikar_account_recovery` (RLS on, no policies,
    `revoke all`), the verified-contact digest, the one-live-code fields, the hashed question
    answers and the shared attempt counter. Until it is pasted, `GET /api/account/security`
    reports the table missing, the questions/send/confirm routes answer 503, and `/api/recover/*`
    answers 503 — the hub's card says recovery storage is not switched on. Nothing else depends
    on it. A verified mark is a digest of the contact text, so changing the contact from any
    surface (including the market's direct update) invalidates it without a trigger.
31. `migrations/031_profile_organization_repair.sql` — `handle_new_user()` reads
    `raw_user_meta_data->>'organization_id'`, and existing `@pos.kuikar.com` profiles are
    backfilled from the business in their own handle. Until it is pasted, a member created by an
    older backend keeps a profile with no business, which row-level security hides from that
    member: the app answers 406 on its own profile read and every `/api` route 401s.
32. `migrations/032_support_identity.sql` — **applied 2026-12-10**. `platform_queries.username`/`.company`/`.avatar_url`
    and `platform_messages.sender_avatar_url`. A message from somebody who cannot sign in carries
    the two things a session would have supplied, and a conversation carries the sender's face.
    Until it is pasted the backend drops those keys and retries, so the form still files the
    message; the console simply shows no username, company or picture for the new rows.
33. `migrations/033_drop_usage_notices.sql` — **applied 2026-12-11**. Deletes the notices the console
    used to write onto a business's Usage page. That button is gone from the code, so nothing new can
    be filed this way; the file only cleared what was already stored. A reply written from the support
    **Messages** tab always carries a `sender_name`, so the delete could not empty a conversation.
34. `migrations/034_admin_item_categories.sql` — **applied and verified 2026-12-11**.
    `org_options_insert_owner` and `org_options_delete_owner` are recreated against
    `current_user_role() in ('manager','admin')` instead of the manager alone, so a staff admin can
    file the item category an enlistment needs. Row policies are permissive, so 006's manager-only
    `organizations_update_self` never blocked this; `Identity > People` stays manager-only by design.
35. `migrations/035_sale_attendant_id.sql` — **applied and verified 2026-12-11**. Adds
    `sales.attendant_id` (uuid, indexed with `sales_org_attendant_idx`) and the security-definer
    trigger `sale_attendant_stamp` (`before insert`) that fills an empty field from `auth.uid()`, so
    the person on the record is whoever was signed in rather than whatever the browser sent. A row
    written without a browser session — a Market order completed at the till — keeps its null.
    Historical sales were matched only where `attendant_name` names exactly one member: **21 of the
    44 rows that had no attendant at all**, the rest stay unattributed rather than guessed.
36. `migrations/036_paid_features_stop_direct_write.sql` — **applied and verified 2026-12-11**.
    `revoke update (enabled_features) on organizations from authenticated`, which is what makes the
    paid switch real: a business admin can no longer write the column the bill is computed from.
    Reading it is untouched, so the app still knows which tabs a business has. `POST /api/features`
    shipped first (`3d24ce8`), and the Usage page's fallback direct write has since been deleted, so
    one path remains. If the toggle ever fails in the field, the recovery is the single `grant`
    written at the foot of that file.
37. `migrations/037_overdue_till_hold.sql` — **applied and verified 2026-12-11**. Moves the bill's
    verdict out of the browser. `organizations.till_locked_at` is the instant new sales stop being
    accepted; `public.till_is_open()` reads it as the row owner (security definer, so an attendant
    who cannot read `organizations` still gets an answer), and `sales_insert_org` is 001's rule with
    that gate added. The date is written by `getBill()` and nowhere else, so the policy asks about a
    stored result instead of repeating "the 28th plus three days" in SQL — one billing system, not
    two. An instant rather than a flag is what makes it bind with nothing scheduled: it is written
    while the bill is still current, so it fires on its own even if that business never opens the app
    again. `recordBillPayment` recomputes it, which is how a payer is released without a browser;
    suspending a business in the console writes the lock on the spot and resuming clears it.
    `authenticated` has no column privilege on it, exactly as with `enabled_features` in 036, so a
    tenant cannot lift their own hold. Proved on the live database with role-switched probes that
    aborted on purpose: nothing computed → sale accepted; instant in the past → `42501`; a day away →
    accepted; the member clearing their own hold → `42501`. Only a `sales` insert is gated, because
    that is the act of selling: stock, categories and the roster stay editable and the ledger stays
    readable while a bill is unpaid, so the hold stops new debt rather than locking anyone out of
    their own records.

## Known gaps

- No migration file on disk is unapplied: `node tools/db.mjs status` reports 001–037 in the ledger,
  and 034, 035, 036 and 037 were each run and then probed as the roles they affect on 2026-12-11 (see
  `deploy.md → Applying a migration` for the tool and the order it enforces). One decision is still
  unwritten as a file: revoking a sealed `kuikar_sso` cookie the moment its personal account signs
  out needs its own table of revoked ids, which would be `038`.
- An overdue bill used to pause only the visitor's browser. `037` closed that: the verdict
  `getBill()` reaches is stored on the business row and the insert policy reads it, so a member with a
  tab opened last month cannot write a sale after the grace days. What is still a browser rule by
  design is which *tabs* a business sees — an unselected add-on is hidden by the sidebar and refused by
  the router, not by row-level security, because the ledger rows behind those tabs belong to the
  business and nothing is being created that the platform has to stop.
- Two `platform_pages` rows are now dead text. Read through PostgREST on 2026-12-05, the live table holds
  `terms`, `privacy`, `support`, `blog` and `training`, and the `privacy` row's seeded copy still names
  `support@kuikar.com` — an address with no mailbox behind it. Neither legal row renders anywhere: the router
  sends both names to kuikar.com and the footer prints its own links. Rewriting or deleting them is a console
  tidy-up, not a dependency of anything.
- Existing accounts created before 014 may still sit on the old shared password; nothing in
  the database can tell which, so a manager who suspects one uses Reset password, which now
  issues a random one and flags it.
- Migrations 008–012 are applied on the live database (verified 2026-12-02 by reading the
  new columns and tables through PostgREST: `platform_pages.in_footer`/`sort_order`,
  `platform_queries`, `platform_messages.sender_role`/`sender_name`/`platform_read_at`,
  `sales.payment_method`/`payment_note`, `device_sessions`,
  `platform_settings.price_per_addon_member`). `GET /api/pricing` returns the post-paid
  rates, so 012 landed too. Migration 013 cannot be checked this way — confirm with
  `select tgname from pg_trigger where tgname = 'org_branding_guard';` in the SQL Editor.
- All four hostnames are attached to the one Worker and live: `pos.kuikar.com` (the app),
  `admin.kuikar.com` (the platform console), `kuikar.com` and `www.kuikar.com` (the landing
  page). A push to `main` deploys automatically — if one ever stops, see the GitHub-App note
  in `docs/deploy.md`.
- Content pages answer at one-segment clean paths (`/terms`, `/about-kuikar`); the Worker
  falls back to `index.html` and `router.js` maps the name back onto a hash route, so old
  `/#terms` links still work. `index.html` and every logo/favicon reference are root-absolute,
  so the app boots from any path; `pathRoute()` still only recognises a single segment, so a
  longer URL lands on sign-in rather than on a half-built page, and `assets`, `css`, `js` and
  `landing` are reserved because those are real folders.
- On a phone the sidebar is a sticky, horizontally scrollable strip of names under the
  brand row. The hamburger drawer is gone: it only ever opened a copy of the same links.
- Bills accrue per calendar window, and since migration 060 each day inside a window is
  priced by its own `kuikar_bill_days` row rather than by the counts on the day the page was
  opened. A window keeps the rates in its own `kuikar_invoices.rates` copy for its whole
  length, so a console change moves the bills that start after it.
- Post-paid ignores older prepaid rows except their `subscription_end_date`, so a business
  that paid for a 6- or 12-month plan is billed again once that term ends rather than
  showing a locked rate.