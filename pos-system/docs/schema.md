# KuikAR schema

Supabase project: `ertymkcoktyxgixgecjk`. Auth is username-based: the login form takes a
business name or 4-digit business code plus a username and maps it to a namespaced
`@ramsypos.app` address (internal-only domain, so existing users keep working).

## Tables

| Table | Key columns | Notes |
|---|---|---|
| `organizations` | id, name, slug, code, app_name, logo_url, primary_color, button_color, layout, receipt_design, address, phone, enabled_features (text[]), plan, status | Tenant record + branding + feature selection. `code` is a unique 4-digit business ID. Every org defaults to KuikAR branding and the default feature set. |
| `profiles` | id (= auth user id), full_name, role (`manager`/`admin`/`pos_attendant`), job_title, department, category, avatar_url, organization_id | One row per user. `job_title`/`department` are labels copied from `org_options`. |
| `items` | id, name, price, category, image_url, barcode, organization_id | Inventory. `barcode` is unique per org and drives POS scanning. |
| `sales` | id, attendant_name, total_amount, items (jsonb), payment_method, payment_note, organization_id, created_at | Insert-only from the app; dashboard reads. `payment_method` is Transfer/Cash/Card/Others; `payment_note` explains "Others". |
| `subscriptions` | id, user_id, plan, status, trial_*/subscription_*_date, amount_paid, paystack_reference, organization_id | Written only by the backend. |
| `messages` | id, sender_id, sender_name, content, mentions, organization_id, created_at | Team forum. |
| `platform_admins` | user_id | Platform-level operators (you); manages orgs via `#admin`. |
| `platform_settings` | id (always 1), price_per_feature_member, min_monthly, trial_days | Billing + trial defaults. No RLS policies: backend-only via service role. |
| `platform_pages` | slug (terms/privacy/support/blog/training), title, content, updated_at | Admin-editable footer pages; world-readable for signed-out visitors. |
| `platform_messages` | id, organization_id, body, created_at, read_at | Operator → manager notices, shown on the Usage page. |
| `org_options` | id, organization_id, kind (`role`/`department`), name, access_level | Company-defined roles (with app permission level) and departments; seeded defaults per org. |
| `device_sessions` | id, organization_id, profile_id, device_label, scanned_at, expires_at, ended_at | One row per phone/tablet signed in from the Port page (migration 011). `expires_at` null = never; `ended_at` set when access is ended. |

Storage bucket `item_images` is public; uploads must live under `org/{organization_id}/...`
and storage RLS enforces it (migration 003). Older objects at the bucket root remain
readable and are left untouched.

## Logins

Usernames are unique per business, not globally. Accounts are stored as
`<business-slug>.<username>@ramsypos.app` (e.g. `gliimu-stores.tunde@ramsypos.app`);
the default KuikAR tenant keeps the plain `<username>@ramsypos.app` form so existing
accounts sign in unchanged. The sign-in form requires a business name or code;
`POST /api/resolve-org` resolves it (exact name, slug, or 4-digit code) into the
namespace. Every business gets a unique 4-digit `code` at signup; it is shown after
signup, in Settings, and in the manager's "user created" message, and stands in as the
displayed business name until the owner enters a real one.

## Branding

Settings → Business Branding (managers/admins) edits name, app name, logo, brand color,
button color, layout preset (classic/compact), receipt design (classic/minimal), and
receipt address/phone. The logo is uploaded to `item_images` under `org/{id}/brand_*`.
The app applies the app name, logo, `--primary` (brand) and `--button-bg` (buttons) on
load; receipts are rendered per tenant instead of using KuikAR's hardcoded details.

## Features and tabs

`organizations.enabled_features` stores only the add-ons on top of the mandatory
workspace. Workspace — Analytics, Point of Sale and Inventory — is included in every
business, cannot be switched off, and counts as 3 features in billing. Add-ons:
Management (team page) and Forum. New businesses start with the workspace only and
signup takes the manager straight to Usage, where each add-on is listed with a short
explanation and a button to add or remove it. The Usage page also shows the workspace
as included and the current add-ons.
CSV export ships with Analytics and barcode scanning with Point of Sale, so neither is
a separate feature. The sidebar groups tabs as Workspace / Add-ons / Platform (Support,
Usage, Settings); the router redirects away from Management or Forum when that add-on
is off.

## Billing

Monthly bill = number of billable features (the 3 workspace features plus each
chosen add-on) × number of members ×
`price_per_feature_member`, floored at `min_monthly` (defaults ₦1,000/feature/member
and ₦5,000 minimum; both editable in `#admin` → Pricing Settings). Plan amounts for
30/182/365 days are computed server-side (`GET /api/usage`); the frontend never
hardcodes prices. Default free trial length is `trial_days` (3), overridable per
company from the admin console.

A purchased 6- or 12-month plan locks its monthly rate for the whole term: members or
features added mid-term only count at renewal. `/api/usage` returns this as `lock`
(monthly rate + end date) and the Usage page shows it as the current charge. Renewal
prices always use the live bill.

## Scanning

Items can carry a barcode (unique per org). On the POS page the scan box takes
keyboard-wedge USB/Bluetooth scanners (type + Enter adds the matching item to the
cart). Browsers with the `BarcodeDetector` API also get a camera scan button that reads
EAN/UPC/Code 128/QR codes. Unknown codes show an error and leave the cart untouched.

## Roles and departments

`org_options` holds each business's roles and departments, seeded with Manager, Admin,
POS Attendant, Receptionist and Gym, Bar, Restaurant, Saloon, General. Managers and
admins add or remove them in Management (Team page). Adding a member picks a role —
whose `access_level` becomes `profiles.role` — and a department, copied to
`profiles.job_title` / `profiles.department`. Changing a role option later does not
rewrite existing members.

## Platform admin console (`#admin`)

Visible to rows in `platform_admins`. Can: pause/activate a company, set a company's
trial length, message its managers (shown on their Usage page, marked read), delete a
company with all members/items/sales/messages (the `kuikar` tenant is protected), edit
pricing settings, and edit the terms, privacy, support, blog, and training pages.
Footer (terms/privacy/support/blog/training + copyright) appears on every in-app page.

## Profile pictures

Anyone can upload a picture in Settings → My Profile (`org/{id}/avatars/{user}_*` in
`item_images`, stored as `profiles.avatar_url`). Avatars show beside forum messages and
in the Management team list so actions are attributable at a glance.

## Tenant isolation

Every table above carries `organization_id`. Row Level Security policies restrict all
reads/writes to the caller's org via two helpers:

- `current_org_id()` — the caller's `profiles.organization_id`
- `current_user_role()` — the caller's `profiles.role`

Both are `SECURITY DEFINER` (owned by postgres) so they bypass profiles' own RLS and
cannot recurse. The backend uses the `service_role` key, which bypasses RLS entirely —
that is why backend writes must set `organization_id` in code.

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

## Known gaps

- One shared default password for all new users; replace with per-user invitations.
- The Paystack webhook signature check is still disabled.
- Run migration 003 to org-scope `item_images`; until then uploads are not tenant-isolated.
- Some JS still hardcodes the old gold `#b8860b` (the toast/confirm buttons and older
  inline styles). The shared button styles use `--button-bg`.