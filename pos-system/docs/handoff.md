# Moving this project to another computer

This file exists so that a fresh machine — or a fresh assistant on any machine — can pick the project
up without someone having to explain it again. **Read `deploy.md` in this folder first**: it is the
handbook for the product itself, what each screen is and why it was built that way. This file is only
about the working arrangement around it.

The repository is **public**. Everything in it is world-readable, so nothing secret belongs here — and
nothing here should be treated as private just because it is a small project. Making the repository
private is the owner's decision to make in GitHub settings.

## On the new machine, in order

1. Install Qoder (or any editor), `git`, and Node (on Windows, `winget install OpenJS.NodeJS.LTS`).
2. `git clone https://github.com/Gliimu/KuikAR.git` and open the folder as the project.
3. Sign in to GitHub once so pushes work, and sign in to Supabase / Cloudflare / Render / Paystack in
   the browser for the dashboards.
4. Recreate `pos-system/backend/.env` — see "What is deliberately not in git" below.
5. Before changing anything, read `pos-system/docs/deploy.md` and `pos-system/docs/schema.md`, then run
   `node tools/check-links.mjs`, `node tools/check-order.mjs` and `node tools/check-tokens.mjs`. Those
   three pass on a correct checkout; if one fails, it is telling you something real.

## What is deliberately not in git

- **`pos-system/backend/.env`** — the Supabase URL and service-role key, the Paystack secret key. It is
  untracked on purpose and stays that way. On a new machine the owner types the values in. **Never try
  to recover them** from chat history, log files, a browser profile or anywhere else: either ask, or
  choose a path that does not need the credential at all.
- **Database changes.** Schema and data edits are applied by the owner pasting SQL into the Supabase SQL
  Editor. The migration files in `pos-system/docs/migrations/` are the scripts to paste; an agent does
  not run them against production by any other route, and does not assume one has run until it is
  verified against the live schema.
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

Every shipped pass bumps **one** version token, `?v=N`, across `pos-system/frontend/**` and `tools/*.mjs`.
It is what forces phones and the Worker to drop old files, and all four hosts must agree on the number.

When checking a deploy from the outside, three things have fooled people here:

- On `shop.kuikar.com` the marketplace assets are served under a `/market/` prefix. Ask for
  `/market/market.css` and `/market/js/main.js`; the short forms answer `200` with the *POS* document,
  which looks exactly like a stale deploy.
- Always print `http_code` and `size_download` before trusting a hash — and know that
  `e3b0c44298fc2c6f…` is the hash of an **empty body**, on either side of the comparison.
- Compare against `git cat-file blob HEAD:<path>` printed once, outside the loop.

## How the owner wants to be worked with

Not a programmer. Plain language, no jargon, no wall of steps for something that can simply be done.
Do the work and report what changed; only ask for the parts that genuinely require their hands —
secrets, payments, and anything that touches production dashboards. Prefer free tiers and name the quota
before recommending a paid service. SMS is not to be spent on; email and in-app messaging are enough.

## Open items as of 2026-12-04

- The POS frontend still points at the original backend host; the switch to the renamed Render service is
  pending, not forgotten.
- Starter passwords for members and Paystack webhook verification both wait on one migration, and the
  webhook URL still has to be entered in the Paystack dashboard.
- The Paystack account still needs its live domain and the backend's `FRONTEND_URL`.
- `job.kuikar.com` needs its Worker route rule.
- `support@kuikar.com` has no MX record, so mail sent there goes nowhere.
- Two seeded test shops (and their sample listings) exist for verification and must be removed before
  the board is opened to the public.
