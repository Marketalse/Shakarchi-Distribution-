-- Check script for migration 029 (refunds). Run it AFTER 027, 028 and 029. Everything is rolled back, and no invoice is made.
-- Result: NOTICE "ALL 6 CHECKS PASSED", or an error that names the failing check.
begin;
do $$
declare owner uuid; shop uuid; prod public.products; t uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); req jsonb; res jsonb; base numeric; failed boolean;
begin
  select p.id into owner from public.profiles p join wsd_private.solo_owner s on s.profile_id=p.id;
  select id into shop from public.outlets o where o.archived_at is null
    and not exists(select 1 from public.payments p where p.outlet_id=o.id and p.entry_type='deposit') limit 1;
  select * into prod from public.products where active and currency='USD' and selling_price is not null and items_per_half_pack is not null limit 1;
  if owner is null or shop is null or prod.id is null then raise exception 'SETUP: need the owner, a client without deposits and a priced product'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
  select coalesce(sum(refundable_credit),0) into base from public.v_customer_unused_credit where outlet_id=shop;
  perform public.leave_trial(t,jsonb_build_object('currency','USD','outlet_id',shop,'deposit',jsonb_build_object('amount','10','method','transfer'),
    'items',jsonb_build_array(jsonb_build_object('sku_id',prod.id,'half_packs',1,'price',prod.selling_price,'items_per_half_pack',prod.items_per_half_pack))));
  req:=jsonb_build_object('currency','USD','outlet_id',shop,'amount',(base+4)::text,'method','cash','note','check');

  -- 1 a deposit securing an open trial cannot be refunded
  failed:=false; begin perform public.create_refund(gen_random_uuid(),req); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 1 failed: refunded an open trial deposit'; end if;
  perform public.cancel_trial(gen_random_uuid(),jsonb_build_object('trial_id',t));
  -- 2 nor can a transfer that has not cleared
  failed:=false; begin perform public.create_refund(gen_random_uuid(),req); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 2 failed: refunded an uncleared transfer'; end if;
  perform public.mark_payment_cleared(gen_random_uuid(),jsonb_build_object('payment_id',(select id from public.payments where trial_id=t)));
  -- 3 more than the credit is refused
  failed:=false; begin perform public.create_refund(gen_random_uuid(),req||jsonb_build_object('amount',(base+11)::text)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 3 failed: refunded more than the credit'; end if;
  -- 4 a refund lowers the credit
  res:=public.create_refund(op,req);
  if (select refundable_credit from public.v_customer_unused_credit where outlet_id=shop)<>6 then raise exception 'CHECK 4 failed'; end if;
  -- 5 the same request again records nothing new
  if public.create_refund(op,req)<>res or (select refundable_credit from public.v_customer_unused_credit where outlet_id=shop)<>6 then raise exception 'CHECK 5 failed: replay'; end if;
  -- 6 signed-out callers have no access
  if has_function_privilege('anon','public.create_refund(uuid,jsonb)','execute') or has_function_privilege('anon','public.mark_payment_cleared(uuid,jsonb)','execute')
     or has_table_privilege('anon','public.v_credit_sources','select') then raise exception 'CHECK 6 failed: anon access'; end if;
  raise notice 'ALL 6 CHECKS PASSED';
end
$$;
rollback;
