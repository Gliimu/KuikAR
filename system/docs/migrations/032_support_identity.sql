-- 032: Who wrote to KuikAR, and which face to show beside it.
--
-- The Support page is deliberately open to somebody with no account: a business can
-- be stuck at sign-in and still need to reach the platform. Such a message has no
-- session to read a name from, so the form carries the two things a session would
-- have supplied — the username being signed in with, and the business it belongs to.
-- Both stay free text on the row: the backend links a business when the typed name,
-- slug or code matches one it knows, and keeps what was written either way, so a
-- spelling that matches nothing is still readable in the console instead of dropped.
--
-- platform_messages has stored the sender's name on the row since 009. The avatar
-- joins it for the same reason a name did: a console thread can then show the face
-- the business sees in its own top bar without looking profiles up per message. An
-- older row keeps its name and shows an initial, so nothing in the history moves.
--
-- Both tables are written and read by the backend service role only (migration 008
-- left them with no anon policies), so this adds columns and no grants.

begin;

alter table public.platform_queries
    add column if not exists username text,
    add column if not exists company text,
    add column if not exists avatar_url text;

alter table public.platform_messages
    add column if not exists sender_avatar_url text;

commit;
