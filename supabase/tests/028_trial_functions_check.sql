-- Check script for migration 028 (trial functions). Run it AFTER applying 027 and 028. Everything is rolled back.
-- Result: NOTICE "ALL 7 CHECKS PASSED", or an error that names the failing check.
-- It settles with nothing kept, so no invoice number is used up. Money paths are covered by solo-integration.mjs.
begin;
do $$
declare owner uuid; outlet uuid; prod public.products; t uuid:=gen_random_uuid(); t2 uuid:=gen_random_uuid(); req jsonb; res jsonb; invoices int; failed boolean;
begin
  select p.id into owner from public.profiles p join wsd_private.solo_owner s on s.profile_id=p.id;
  select id into outlet from public.outlets where archived_at is null limit 1;
  select * into prod from public.products where active and currency='USD' and selling_price is not null and items_per_half_pack is not null limit 1;
  if owner is null or outlet is null or prod.id is null then raise exception 'SETUP: need the owner, an outlet and a priced product'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
  select count(*) into invoices from public.orders;
  req:=jsonb_build_object('currency','USD','outlet_id',outlet,'items',jsonb_build_array(jsonb_build_object(
    'sku_id',prod.id,'half_packs',3,'price',prod.selling_price,'items_per_half_pack',prod.items_per_half_pack)));

  -- 1 leaving stock creates a trial and no invoice
  res:=public.leave_trial(t,req);
  if (select count(*) from public.trial_lines where trial_id=t)<>1 or (select count(*) from public.orders)<>invoices then
    raise exception 'CHECK 1 failed: trial not recorded, or it invoiced'; end if;
  -- 2 the same request again changes nothing
  if public.leave_trial(t,req)<>res or (select count(*) from public.trials where id=t)<>1 then raise exception 'CHECK 2 failed: replay'; end if;
  -- 3 keeping more than was left is refused
  failed:=false;
  begin perform public.settle_trial(gen_random_uuid(),jsonb_build_object('currency','USD','trial_id',t,'lines',jsonb_build_array(jsonb_build_object('sku_id',prod.id,'kept',4))));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 3 failed: kept above left accepted'; end if;
  -- 4 nothing kept: settled with no invoice, all returned
  res:=public.settle_trial(gen_random_uuid(),jsonb_build_object('currency','USD','trial_id',t,'lines',jsonb_build_array(jsonb_build_object('sku_id',prod.id,'kept',0))));
  if res->>'order_id' is not null or (select qty_returned_sealed from public.trial_lines where trial_id=t)<>3 or (select count(*) from public.orders)<>invoices then
    raise exception 'CHECK 4 failed: zero-kept settlement %',res; end if;
  -- 5 a settled trial cannot be settled again
  failed:=false;
  begin perform public.settle_trial(gen_random_uuid(),jsonb_build_object('currency','USD','trial_id',t,'lines',jsonb_build_array(jsonb_build_object('sku_id',prod.id,'kept',0))));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 5 failed: settled twice'; end if;
  -- 6 passed-on stock is capped at what came back, and a mistake can be cancelled
  failed:=false;
  begin perform public.leave_trial(gen_random_uuid(),jsonb_set(req,'{items,0,half_packs}','4')||jsonb_build_object('parent_trial_id',t));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 6 failed: passed on more than returned'; end if;
  perform public.leave_trial(t2,req||jsonb_build_object('parent_trial_id',t));
  perform public.cancel_trial(gen_random_uuid(),jsonb_build_object('trial_id',t2));
  if (select status from public.trials where id=t2)<>'cancelled' then raise exception 'CHECK 6 failed: cancel'; end if;
  -- 7 signed-out callers have no access
  if has_function_privilege('anon','public.leave_trial(uuid,jsonb)','execute') or has_function_privilege('anon','public.settle_trial(uuid,jsonb)','execute')
     or has_function_privilege('anon','public.cancel_trial(uuid,jsonb)','execute') then raise exception 'CHECK 7 failed: anon can execute'; end if;
  raise notice 'ALL 7 CHECKS PASSED';
end
$$;
rollback;
