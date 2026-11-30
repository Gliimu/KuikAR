# KuikAR schema

Supabase project: `ertymkcoktyxgixgecjk`. Auth is username-based: the login form takes a
business name or 4-digit business code plus a username and maps it to a namespaced
`@ramsypos.app` address (internal-only domain, so existing users keep working).

## Tables

| Table | Key columns | Notes |
|---|---|---|
| `organizations` | id, name, slug, code, app_name, logo_url, primary_color, layout, receipt_design, address, phone, plan, status | Tenant record + branding. `code` is a unique 4-digit business ID. Every org defaults to KuikAR branding. |
| `profiles` | id (= auth user id), full_name, role (`manager`/`admin`/`pos_attendant`), category, organization_id | One row per user. |
| `items` | id, name, price, category, image_url, organization_id | Inventory. |
| `sales` | id, attendant_name, total_amount, items (jsonb), organization_id, created_at | Insert-only from the app; dashboard reads. |
| `subscriptions` | id, user_id, plan, status, trial_*/subscription_*_date, amount_paid, paystack_reference, organization_id | Written only by the backend. |
| `messages` | id, sender_id, sender_name, content, mentions, organization_id, created_at | Team forum. |
| `platform_admins` | user_id | Platform-level operators (you); manages orgs via `#admin`. |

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
layout preset (classic/compact), receipt design (classic/minimal), and receipt
address/phone. The logo is uploaded to `item_images` under `org/{id}/brand_*`. The app
applies the app name, logo, and `--primary` color on load; receipts are rendered per
tenant instead of using KuikAR's hardcoded details.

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

## Known gaps

- One shared default password for all new users; replace with per-user invitations.
- Paystack webhook signature check is still disabled.
- Run migration 003 to org-scope `item_images`; until then uploads are not tenant-isolated.
- Brand color reaches CSS via `--primary`, but some JS still hardcodes the old gold
  `#b8860b` (finish with the KuikAR logo/font branding pass).