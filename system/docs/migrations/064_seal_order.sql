-- ============================================================================
-- 064_seal_order.sql
-- The board seals an order the way the till seals a receipt.
--
-- 062 wrote the words (`kuikar_order_words`) and said plainly that an order gets no trigger:
-- its items land after it, and a seal over an order without the lines it was placed for would
-- witness almost nothing. This is the missing half — the one statement that runs after both
-- rows exist, so the route that takes an order can hand the buyer a reference in the same
-- response.
--
-- The function reads everything it hashes back out of the database rather than taking it as
-- arguments, which is what makes a seal a witness instead of a claim:
--
--   * A caller cannot feed it words. 062 revoked `kuikar_record_seal` from every browser role
--     for exactly this reason; if a client could pass `p_words` it could choose what the
--     witness says it saw.
--   * The same order id produces the same words forever. The lines are re-read from
--     `market_order_items` in a fixed order (by the item row's own id, not by insertion), and
--     every column the words use is written once and never edited — no `status`, no
--     `payment_status`, no delivery date a vendor moves. So a shop asked a year from now
--     whether a dispute matches what was ordered runs this same function and gets either the
--     same fingerprint, or the answer "the paper you are holding is not the order that was
--     placed".
--
-- The reference is stamped onto the order row, not only returned, because the buyer's copy
-- gets thrown away and the shop's dashboard must still be able to say which order a proof
-- belongs to. Like the till's seal, it stores a fingerprint and a byte count of a document
-- nobody uploaded — so it consumes no storage and, on a meter of bytes held, costs nothing.
--
-- And like the till's, it can never hold up the work it is announcing: every failure path
-- returns null, the order stands, and the gap stays countable with
-- `select count(*) from market_orders where proof_code is null`.
-- ============================================================================

begin;

create or replace function public.kuikar_seal_order(p_order uuid) returns text
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_order public.market_orders;
  v_items jsonb;
  v_name  text;
  v_code  text;
begin
  begin
    select * into v_order from public.market_orders where market_orders.id = p_order;
    if not found then
      return null;
    end if;
    -- A retry returns the witness that is already on the row. The digest is keyed on the
    -- order too, so this is speed and a stable answer rather than a second ledger entry.
    if v_order.proof_code is not null then
      return v_order.proof_code;
    end if;

    -- The lines, in the order the seal knows them. Numbers come back from a numeric column
    -- with their scale ("750.00") and from an integer without ("2"); kuikar_amount() puts a
    -- fixed two decimals on both, so the text never depends on how a driver chose to send it.
    select coalesce(jsonb_agg(
             jsonb_build_object('title', title, 'price', price, 'quantity', quantity)
             order by id), '[]'::jsonb)
      into v_items
      from public.market_order_items
      where order_id = p_order;

    select name into v_name from public.organizations
      where organizations.id = v_order.organization_id;

    v_code := public.kuikar_record_seal(
      'order_handover',
      public.kuikar_order_words(v_order, v_items),
      v_order.organization_id,
      coalesce(v_name, ''),
      v_order.buyer_user_id,
      v_order.created_at
    );

    if v_code is not null then
      update public.market_orders
         set proof_code = v_code
       where market_orders.id = p_order;
    end if;
    return v_code;
  exception when others then
    return null;
  end;
end;
$fn$;

comment on function public.kuikar_seal_order(uuid) is
  'seals a placed order from the rows already stored — order and lines both re-read here, so nothing a caller can compose becomes the witness (064). Returns the RP reference, or null when nothing was sealed.';

comment on column public.market_orders.proof_code is
  'the Records reference sealed over this order and its lines when it was placed (064). Null means no proof was written. The buyer''s confirmation may quote it and the shop re-derives it from this row.';

-- Only the board's own route calls this, with the service key. A buyer must not be able to ask
-- for a seal over an order that is not theirs, and an attester named on a witness has to be the
-- person who actually placed it — which is a column on the row, not an argument.
grant execute on function public.kuikar_seal_order(uuid) to service_role;
revoke all on function public.kuikar_seal_order(uuid) from anon, authenticated, public;

commit;

-- Verification:
--   select p.proname, e.rolname, has_function_privilege(e.rolname, 'kuikar_seal_order(uuid)', 'execute')
--     from pg_proc p join lateral (select 'anon'::text rolname union select 'authenticated' union select 'service_role') e on true
--     where p.proname = 'kuikar_seal_order';                    -- only service_role is true
--   select id, code, proof_code from public.market_orders order by created_at desc limit 5;
--   -- re-derivation: running the function twice on one order answers with the same code and
--   -- leaves one ledger row:
--   --   select public.kuikar_seal_order('<order uuid>'), public.kuikar_seal_order('<order uuid>');
--   --   select count(*) from public.kuikar_record_proofs where kind_code = 'order_handover';
--
-- Rollback:
--   drop function if exists public.kuikar_seal_order(uuid);
--   alter table public.market_orders drop column if exists proof_code;
--   -- and 062's footer removes the kind and the ledger rows it wrote
