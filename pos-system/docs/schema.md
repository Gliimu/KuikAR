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

Storage bucket `item_images` is public and currently **not** org-scoped (paths are flat).
Uploads are written by authenticated users; scoping to `org/{org_id}/...` is pending.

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
2. App code pass — frontend and backend start sending `organization_id` explicitly.
3. `migrations/002_*` — drop the temporary defaults, tighten to `NOT NULL` without
   default, and re-run verification queries.

## Known gaps

- `POST /api/create-user`, `/api/reset-password`, `/api/delete-user` are unauthenticated;
  the backend must verify the caller's Supabase JWT and derive the org from it.
- One shared default password for all new users; replace with per-user invitations.
- Paystack callback URL comes from `FRONTEND_URL`; update the Render env var when the
  frontend moves to Cloudflare Pages.