# Deploying KuikAR

The frontend is static files served by a Cloudflare Worker; the backend stays on Render
and Supabase stays where it is. Nothing here needs a build step.

## Frontend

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

## Hostnames

Custom domains need an **exact** hostname match (no wildcards), and Cloudflare creates the
DNS record and certificate when you add one. Both of these point at the same Worker, which
is what lets `utils/env.js` decide by hostname whether the app or the platform console is
being served:

- `pos.kuikar.com` — the business app (live since 2026-12-02).
- `admin.kuikar.com` — the KuikAR owner's console. Without this record the console only
  opens on localhost and the topbar "Platform console" link goes nowhere.

`kuikar.com` itself serves nothing yet; a redirect rule to `pos.kuikar.com` is the cheap
answer, since a custom domain would need its own exact match.

Dashboard: **Workers & Pages → kuikar → Settings → Domains & Routes → Add → Custom Domain**,
once per hostname.

## Things that remember the old address

| Where | Setting | Why it matters |
|---|---|---|
| Render → `kuikarpos-backend` | `FRONTEND_URL = https://pos.kuikar.com` (code default is the dead `kuikar.pages.dev`) | Paystack `callback_url` sends the payer back here |
| Paystack → Settings → Domains | add `pos.kuikar.com` | live-mode checkout refuses unverified domains |
| Paystack → Webhooks | `https://<backend host>/api/paystack/webhook`, with the signing secret the same value as Render's `PAYSTACK_SECRET_KEY` | bills settle even if the browser never returns; the endpoint now answers **401** to anything whose HMAC it cannot match |
| Supabase → Authentication → URL Configuration | Site URL `https://pos.kuikar.com` | sign-in is password-based, so this only affects mail links |
| Supabase → SQL Editor | run `migrations/014_first_login_password_change.sql` | until it runs, created members keep their handed-out password instead of being sent to `#set-password` |

The backend host is written once, in `frontend/js/config/backend.js`. Renaming the Render
service means editing that line — but only after the new `*.onrender.com` hostname actually
answers: a renamed service keeps serving its old hostname until its next successful deploy.

## After each deploy

1. Hard refresh (Ctrl+F5) — `?v=N` covers module imports, but the tab can still hold an old
   `index.html`.
2. `https://pos.kuikar.com` signs in, `#payments` shows a bill, `#terms` shows the rate table.
3. `https://admin.kuikar.com` signs a platform admin into the console and signs out anybody else.
4. Test-mode Paystack payment lands a `subscriptions` row and the badge goes current.
