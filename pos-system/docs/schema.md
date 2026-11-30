# KuikAR schema

Supabase project: `ertymkcoktyxgixgecjk`. Auth is username-based: the login form turns
`username` into `<username>@ramsypos.app` (kept as an internal-only domain so existing
users keep working).

## Tables

| Table | Key columns | Notes |
|---|---|---|
| `organizations` | id, name, slug, app_name, logo_url, primary_color, plan, status | Tenant record. Every org defaults to KuikAR branding. |
| `profiles` | id (= auth user id), full_name, role (`manager`/`admin`/`pos_attendant`), category, organization_id | One row per user. |
| `items` | id, name, price, category, image_url, organization_id | Inventory. |
| `sales` | id, attendant_name, total_amount, items (jsonb), organization_id, created_at | Insert-only from the app; dashboard reads. |
| `subscriptions` | id, user_id, plan, status, trial_*/subscription_*_date, amount_paid, paystack_reference, organization_id | Written only by the backend. |
| `messages` | id, sender_id, sender_name, content, mentions, organization_id, created_at | Team forum. |
| `platform_admins` | user_id | Platform-level operators (you); manages orgs via `#admin`. |

Storage bucket `item_images` is public; uploads must live under `org/{organization_id}/...`
and storage RLS enforces it (migration 003). Older objects at the bucket root remain
readable and are left untouched.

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

## Known gaps

- User-admin endpoints now require a manager/admin JWT and operate only inside the
  caller's organization (done 2026-11-30).
- One shared default password for all new users; replace with per-user invitations.
- Paystack webhook signature check is still disabled.
- Storage bucket `item_images` is not org-scoped yet.