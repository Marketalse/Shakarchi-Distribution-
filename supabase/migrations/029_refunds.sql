-- 029 Refunds (step 3 of returns/trials): create_refund, mark_payment_cleared and the credit they read. Needs 027 and 028.
begin;
set local lock_timeout='5s';

-- Each deposit or credit note and what is still unused on it. held = not refundable yet:
-- a transfer that has not cleared, or a deposit securing a trial that is still open.
create view public.v_credit_sources with (security_invoker=true) as
select d.id as deposit_id, null::uuid as credit_note_id, d.outlet_id, d.collected_at as created_at,
  (d.amount-coalesce((select sum(a.amount) from public.allocations a where a.deposit_id=d.id),0)
    +coalesce((select sum(r.amount) from public.payments r where r.original_receipt_id=d.id and r.order_id is null),0))::numeric(14,2) as free,
  ((d.method='transfer' and not exists(select 1 from public.payment_clearances c where c.payment_id=d.id))
    or exists(select 1 from public.trials t where t.id=d.trial_id and t.status='open')) as held
from public.payments d where d.entry_type='deposit'
union all
select null, n.id, n.outlet_id, n.created_at,
  (n.amount-coalesce((select sum(a.amount) from public.allocations a where a.credit_note_id=n.id),0)
    +coalesce((select sum(r.amount) from public.payments r where r.credit_note_id=n.id and r.order_id is null),0))::numeric(14,2), false
from public.credit_notes n;
revoke all on public.v_credit_sources from public,anon,authenticated;
grant select on public.v_credit_sources to authenticated;

-- Same columns as 027. It now holds back only what is unused on a held source, not that source's full amount.
create or replace view public.v_customer_unused_credit with (security_invoker=true) as
select outlet_id, sum(free)::numeric(14,2) as unused_credit,
  coalesce(sum(free) filter (where not held),0)::numeric(14,2) as refundable_credit
from public.v_credit_sources group by outlet_id;

-- Record money given back to a shop. Oldest credit is used first, one negative payment row per source.
-- This records the refund; the owner hands over or transfers the money.
create function public.create_refund(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; shop uuid; want numeric(14,2); remaining numeric(14,2); part numeric(14,2); method public.payment_method;
  note text; pay text; src record; refund uuid; snap public.payment_fx_snapshots; rate public.fx_rate_versions; local numeric(18,2);
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','refund_credit','payload',p_request));
  if prior is not null then return prior; end if;
  if p_request->>'currency' is distinct from 'USD' then raise exception 'USD currency confirmation required. Refresh the app.' using errcode='22023'; end if;
  select id into shop from public.outlets where id=(p_request->>'outlet_id')::uuid for update;
  if shop is null then raise exception 'Choose a client' using errcode='22023'; end if;
  want:=(p_request->>'amount')::numeric;
  if want is null or want<=0 or want='NaN'::numeric or want<>(p_request->>'amount')::numeric then raise exception 'Enter a refund amount' using errcode='22023'; end if;
  method:=(p_request->>'method')::public.payment_method;
  note:=nullif(trim(p_request->>'note'),'');
  if method is null or note is null then raise exception 'Method and note are required' using errcode='22023'; end if;
  pay:=coalesce(p_request->>'settlement_currency','USD');
  if pay not in ('USD','IQD') then raise exception 'Unsupported settlement currency' using errcode='22023'; end if;
  if want>coalesce((select sum(free) from public.v_credit_sources where outlet_id=shop and not held),0) then
    raise exception 'Refund exceeds the cleared unused credit' using errcode='55000'; end if;
  remaining:=want;
  for src in select * from public.v_credit_sources where outlet_id=shop and not held and free>0
      order by created_at, coalesce(deposit_id,credit_note_id) loop
    part:=least(src.free,remaining);
    -- One dinar record per refund, at one rate.
    if pay='IQD' and part<want then raise exception 'Refund at most % USD in dinar at a time',src.free using errcode='55000'; end if;
    refund:=gen_random_uuid();
    insert into public.payments(id,outlet_id,order_id,amount,method,note,collected_at,entry_type,original_receipt_id,credit_note_id,operation_id)
    values(refund,shop,null,-part,method,note,now(),'refund',src.deposit_id,src.credit_note_id,p_operation);
    if pay='IQD' then
      -- A dinar deposit goes back at the rate it came in at; anything else at today's rate.
      select * into snap from public.payment_fx_snapshots where payment_id=src.deposit_id;
      if not found then
        rate:=wsd_private.resolve_manual_rate((p_request->>'rate_version_id')::uuid);
        snap.rate_version_id:=rate.id; snap.exchange_rate_used:=rate.exchange_rate_used;
        snap.rate_timestamp:=rate.rate_timestamp; snap.rate_source:=rate.rate_source;
      end if;
      local:=round(part*snap.exchange_rate_used,2);
      insert into public.payment_fx_snapshots(operation_id,payment_id,source_amount,source_currency,usd_amount,
        rate_version_id,exchange_rate_used,rate_timestamp,rate_source,settled_at,policy_version)
      values(p_operation,refund,local,'IQD',part,snap.rate_version_id,snap.exchange_rate_used,snap.rate_timestamp,snap.rate_source,clock_timestamp(),1);
    end if;
    remaining:=remaining-part;
    exit when remaining=0;
  end loop;
  return wsd_private.finish_operation(p_operation,jsonb_build_object('outlet_id',shop,'amount',want,'local_amount',local));
end;
$$;

create function public.mark_payment_cleared(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; payment uuid;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','mark_cleared','payload',p_request));
  if prior is not null then return prior; end if;
  payment:=(p_request->>'payment_id')::uuid;
  if exists(select 1 from public.payment_clearances where payment_id=payment) then
    raise exception 'Already marked cleared' using errcode='55000'; end if;
  insert into public.payment_clearances(payment_id) values(payment);  -- the 027 trigger refuses anything but a transfer received
  return wsd_private.finish_operation(p_operation,jsonb_build_object('payment_id',payment));
end;
$$;

revoke all on function public.create_refund(uuid,jsonb),public.mark_payment_cleared(uuid,jsonb) from public,anon;
grant execute on function public.create_refund(uuid,jsonb),public.mark_payment_cleared(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
