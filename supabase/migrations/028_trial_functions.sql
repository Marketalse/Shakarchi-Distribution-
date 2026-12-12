-- 028 Trial functions (step 2 of returns/trials): leave_trial, settle_trial, cancel_trial. Needs 027.
-- invoice_solo_order keeps its behaviour; only its invoice header insert moved into wsd_private.create_invoice so a settlement can share it.
begin;
set local lock_timeout='5s';

-- The one place an invoice header is made from an order or a settlement. Callers add the lines, then refresh the reminder.
create function wsd_private.create_invoice(p_id uuid,p_outlet uuid,p_visit uuid,p_days numeric,p_next_visit date,p_recipient jsonb)
returns public.orders language plpgsql security definer set search_path='' as $$
declare invoice public.orders;
begin
  if p_days is null or p_days<>trunc(p_days) or not(p_days=0 or p_days between 4 and 10) then
    raise exception 'Choose Cash due today or credit from 4 to 10 days.' using errcode='55000'; end if;
  insert into public.orders(id,outlet_id,rep_id,visit_id,payment_type,due_date,next_visit,recipient_snapshot)
  values(p_id,p_outlet,auth.uid(),p_visit,
    case when p_days=0 then 'cash'::public.payment_type else 'credit'::public.payment_type end,
    (now() at time zone 'Asia/Baghdad')::date+p_days::integer,p_next_visit,p_recipient)
  returning * into invoice;
  return invoice;
end;
$$;
revoke all on function wsd_private.create_invoice(uuid,uuid,uuid,numeric,date,jsonb) from public,anon,authenticated;

create or replace function public.invoice_solo_order(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; ord public.solo_orders; outlet public.outlets; invoice public.orders; days numeric;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','invoice_order','payload',p_request));
  if prior is not null then return prior; end if;
  days:=coalesce((p_request->>'terms_days')::numeric,0);  -- cash due today is the default and always comes first
  select * into strict ord from public.solo_orders where id=(p_request->>'solo_order_id')::uuid for update;
  if ord.status<>'submitted' then raise exception 'This order already has an invoice' using errcode='55000'; end if;
  select * into strict outlet from public.outlets where id=ord.outlet_id and archived_at is null;
  invoice:=wsd_private.create_invoice(p_operation,ord.outlet_id,ord.visit_id,days,ord.next_visit,ord.recipient_snapshot);
  insert into public.order_lines(id,order_id,product_id,quantity,unit_price,unit_cost,product_snapshot)
  select gen_random_uuid(),invoice.id,product_id,quantity,unit_price,unit_cost,product_snapshot
  from public.solo_order_lines where solo_order_id=ord.id;
  update public.solo_orders set status='invoiced',invoice_order_id=invoice.id,invoiced_at=now() where id=ord.id;
  perform wsd_private.refresh_reminder(invoice.id,p_operation,'issued');
  return wsd_private.finish_operation(p_operation,jsonb_build_object('order_id',invoice.id,'invoice_no',invoice.invoice_no,'solo_order_id',ord.id));
end;
$$;

-- Money taken with a trial: a deposit (no invoice) or cash collected at settlement. USD, or IQD at the current manual rate
-- with a settlement snapshot, exactly as post_solo_collection records local cash (that function is left untouched).
create function wsd_private.trial_money(p_operation uuid,p_outlet uuid,p_order uuid,p_trial uuid,p_money jsonb,p_type text)
returns numeric language plpgsql security definer set search_path='' as $$
declare amount numeric(14,2); local numeric(18,2); currency text; rate public.fx_rate_versions;
  method public.payment_method; payment uuid:=gen_random_uuid(); settled timestamptz:=clock_timestamp();
begin
  currency:=coalesce(p_money->>'settlement_currency','USD');
  if currency not in ('USD','IQD') then raise exception 'Unsupported settlement currency'; end if;
  if currency='IQD' then
    local:=(p_money->>'source_amount')::numeric;
    if local is null or local<=0 or local='NaN'::numeric or local<>(p_money->>'source_amount')::numeric then
      raise exception 'Valid local cash amount required'; end if;
    rate:=wsd_private.resolve_manual_rate((p_money->>'rate_version_id')::uuid);
    amount:=round(local/rate.exchange_rate_used,2);
    if nullif(p_money->>'amount','') is not null and amount<>(p_money->>'amount')::numeric then
      raise exception 'USD amount differs from the locked settlement conversion'; end if;
  else
    amount:=(p_money->>'amount')::numeric;
    if amount is null or amount<>(p_money->>'amount')::numeric then raise exception 'Valid amount required'; end if;
  end if;
  method:=(p_money->>'method')::public.payment_method;
  if amount is null or amount<=0 or amount='NaN'::numeric or method is null then raise exception 'Valid amount and method required'; end if;
  insert into public.payments(id,outlet_id,order_id,trial_id,amount,method,collected_at,entry_type,operation_id)
  values(payment,p_outlet,p_order,p_trial,amount,method,settled,p_type,p_operation);
  if currency='IQD' then
    insert into public.payment_fx_snapshots(operation_id,payment_id,source_amount,source_currency,usd_amount,
      rate_version_id,exchange_rate_used,rate_timestamp,rate_source,settled_at,policy_version)
    values(p_operation,payment,local,'IQD',amount,rate.id,rate.exchange_rate_used,rate.rate_timestamp,rate.rate_source,settled,1);
  end if;
  return amount;
end;
$$;
revoke all on function wsd_private.trial_money(uuid,uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;

-- Leave half packs at a shop on sale-or-return. No invoice, no revenue. Optional deposit. parent_trial_id passes returned stock on.
create function public.leave_trial(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; outlet public.outlets; product public.products; parent public.trials; item jsonb; item_count integer;
  qty integer; visit uuid; today date:=(now() at time zone 'Asia/Baghdad')::date; deposit numeric(14,2):=0; available integer;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','leave_trial','payload',p_request));
  if prior is not null then return prior; end if;
  if p_request->>'currency' is distinct from 'USD' then raise exception 'USD currency confirmation required. Refresh the app.' using errcode='22023'; end if;
  select * into strict outlet from public.outlets where id=(p_request->>'outlet_id')::uuid and archived_at is null for update;
  visit:=(p_request->>'visit_id')::uuid;
  if visit is not null then perform public.start_solo_visit(visit,outlet.id,'order'); end if;
  if nullif(p_request->>'parent_trial_id','') is not null then
    select * into strict parent from public.trials where id=(p_request->>'parent_trial_id')::uuid for update;
    if parent.status<>'settled' then raise exception 'Only a settled trial has returned stock to pass on' using errcode='55000'; end if;
  end if;
  if jsonb_typeof(p_request->'items') is distinct from 'array' then raise exception 'Items required'; end if;
  item_count:=jsonb_array_length(p_request->'items');
  if item_count not between 1 and 100 then raise exception 'Use 1 to 100 items'; end if;
  if (select count(distinct x->>'sku_id') from jsonb_array_elements(p_request->'items') x)<>item_count then raise exception 'Duplicate SKU'; end if;
  insert into public.trials(id,outlet_id,visit_id,start_date,due_date,parent_trial_id,note)
  values(p_operation,outlet.id,visit,today,today+4,parent.id,nullif(trim(p_request->>'note'),''));
  for item in select * from jsonb_array_elements(p_request->'items') loop
    select * into strict product from public.products where id=(item->>'sku_id')::uuid and active and currency='USD' for share;
    qty:=(item->>'half_packs')::integer;
    if qty is null or qty<=0 or qty::numeric<>(item->>'half_packs')::numeric or qty>200000
      or (item->>'items_per_half_pack')::numeric is distinct from product.items_per_half_pack::numeric
      or product.selling_price is null or (item->>'price')::numeric is distinct from product.selling_price then
      raise exception 'SKU price or quantity changed. Reload and review.'; end if;
    if parent.id is not null then
      select coalesce((select qty_returned_sealed from public.trial_lines where trial_id=parent.id and product_id=product.id),0)
        - coalesce((select sum(l.qty_left) from public.trial_lines l join public.trials t on t.id=l.trial_id
            where t.parent_trial_id=parent.id and t.status<>'cancelled' and l.product_id=product.id and t.id<>p_operation),0)
        into available;
      if qty>available then raise exception 'More than the % returned half packs left to pass on',greatest(available,0) using errcode='55000'; end if;
    end if;
    insert into public.trial_lines(id,trial_id,product_id,qty_left,unit_price,unit_cost,product_snapshot)
    values(gen_random_uuid(),p_operation,product.id,qty,product.selling_price*product.items_per_half_pack,product.cost_price*product.items_per_half_pack,
      jsonb_build_object('sku',product.sku,'product_line',product.product_line,'flavour',product.flavour,'brand',product.brand,'currency','USD','contract_version',2,'base_uom','half_pack','selected_uom','pack','selected_quantity',qty/2.0,'items_per_half_pack',product.items_per_half_pack,'packs_per_box',product.packs_per_box,'item_selling_price',product.selling_price,'product_line_id',product.product_line_id,'brand_id',product.brand_id));
  end loop;
  if jsonb_typeof(p_request->'deposit')='object' then
    deposit:=wsd_private.trial_money(p_operation,outlet.id,null,p_operation,p_request->'deposit','deposit');
  end if;
  return wsd_private.finish_operation(p_operation,jsonb_build_object('trial_id',p_operation,'due_date',today+4,'deposit',deposit));
end;
$$;

-- Settle: invoice only what was kept, apply this trial's deposits, take any cash, close the trial. One transaction.
-- returned = left - kept, so kept + returned always equals left. Money is never paid out here: excess deposit stays as unused credit.
create function public.settle_trial(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; trial public.trials; invoice public.orders; line public.trial_lines; item jsonb; dep public.payments;
  visit uuid; days numeric; kept numeric; kept_total integer:=0; due numeric; free numeric; part numeric;
  applied numeric(14,2):=0; collected numeric(14,2):=0; total numeric(14,2):=0;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','settle_trial','payload',p_request));
  if prior is not null then return prior; end if;
  if p_request->>'currency' is distinct from 'USD' then raise exception 'USD currency confirmation required. Refresh the app.' using errcode='22023'; end if;
  select * into strict trial from public.trials where id=(p_request->>'trial_id')::uuid for update;
  if trial.status<>'open' then raise exception 'This trial is already closed' using errcode='55000'; end if;
  perform 1 from public.outlets where id=trial.outlet_id and archived_at is null for update;
  if not found then raise exception 'This client is archived' using errcode='55000'; end if;
  visit:=(p_request->>'visit_id')::uuid;
  if visit is not null then perform public.start_solo_visit(visit,trial.outlet_id,'order'); end if;
  days:=coalesce((p_request->>'terms_days')::numeric,0);
  if jsonb_typeof(p_request->'lines') is distinct from 'array'
     or jsonb_array_length(p_request->'lines')<>(select count(*) from public.trial_lines where trial_id=trial.id)
     or (select count(distinct x->>'sku_id') from jsonb_array_elements(p_request->'lines') x)<>jsonb_array_length(p_request->'lines') then
    raise exception 'Count every product left on this trial' using errcode='22023'; end if;
  for item in select * from jsonb_array_elements(p_request->'lines') loop
    select * into strict line from public.trial_lines where trial_id=trial.id and product_id=(item->>'sku_id')::uuid;
    kept:=(item->>'kept')::numeric;
    if kept is null or kept<>trunc(kept) or kept<0 or kept>line.qty_left then
      raise exception 'Kept must be from 0 to the % half packs left',line.qty_left using errcode='22023'; end if;
    update public.trial_lines set qty_kept=kept,qty_returned_sealed=line.qty_left-kept where id=line.id;
    kept_total:=kept_total+kept;
  end loop;
  if kept_total>0 then
    invoice:=wsd_private.create_invoice(p_operation,trial.outlet_id,null,days,(p_request->>'next_visit')::date,
      (select jsonb_build_object('name',o.retail_name,'code',o.code,'address',o.address,'province',o.province,'area',o.area,
        'owner_name',o.owner_name,'owner_phone',o.owner_phone) from public.outlets o where o.id=trial.outlet_id));
    -- visit_id stays null: a visit carries one invoice, and the trial links to this one.
    insert into public.order_lines(id,order_id,product_id,quantity,unit_price,unit_cost,product_snapshot)
    select gen_random_uuid(),invoice.id,product_id,qty_kept,unit_price,unit_cost,
      product_snapshot||jsonb_build_object('selected_quantity',qty_kept/2.0)
    from public.trial_lines where trial_id=trial.id and qty_kept>0;
    select total_due.total into total from public.solo_invoice_balances total_due where total_due.id=invoice.id;
    for dep in select * from public.payments where trial_id=trial.id and entry_type='deposit' order by collected_at,id loop
      select dep.amount
        - coalesce((select sum(a.amount) from public.allocations a where a.deposit_id=dep.id),0)
        + coalesce((select sum(p.amount) from public.payments p where p.original_receipt_id=dep.id and p.order_id is null),0) into free;
      select outstanding into due from public.solo_invoice_balances where id=invoice.id;
      part:=least(free,due);
      if part>0 then
        insert into public.allocations(id,deposit_id,order_id,amount) values(gen_random_uuid(),dep.id,invoice.id,part);
        applied:=applied+part;
      end if;
    end loop;
  end if;
  if jsonb_typeof(p_request->'collect')='object' then
    if invoice.id is null then raise exception 'Nothing was kept, so there is nothing to collect' using errcode='55000'; end if;
    collected:=wsd_private.trial_money(p_operation,trial.outlet_id,invoice.id,trial.id,p_request->'collect','receipt');
    select total-applied into due;
    if collected>due then raise exception 'Receipt exceeds outstanding balance' using errcode='55000'; end if;
  end if;
  update public.trials set status='settled',settled_order_id=invoice.id,settled_at=now() where id=trial.id;
  if invoice.id is not null then perform wsd_private.refresh_reminder(invoice.id,p_operation,'issued'); end if;
  return wsd_private.finish_operation(p_operation,jsonb_build_object('trial_id',trial.id,'order_id',invoice.id,'invoice_no',invoice.invoice_no,
    'invoice_total',total,'deposit_applied',applied,'collected',collected,'still_owed',total-applied-collected,
    'unused_credit',coalesce((select unused_credit from public.v_customer_unused_credit where outlet_id=trial.outlet_id),0)));
end;
$$;

-- A wrong entry is cancelled and re-entered; lines are never edited. A deposit on a cancelled trial stays as unused credit.
create function public.cancel_trial(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; trial public.trials;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','cancel_trial','payload',p_request));
  if prior is not null then return prior; end if;
  select * into strict trial from public.trials where id=(p_request->>'trial_id')::uuid for update;
  if trial.status<>'open' then raise exception 'This trial is already closed' using errcode='55000'; end if;
  update public.trials set status='cancelled',settled_at=now() where id=trial.id;
  return wsd_private.finish_operation(p_operation,jsonb_build_object('trial_id',trial.id));
end;
$$;

revoke all on function public.leave_trial(uuid,jsonb),public.settle_trial(uuid,jsonb),public.cancel_trial(uuid,jsonb),public.invoice_solo_order(uuid,jsonb) from public,anon;
grant execute on function public.leave_trial(uuid,jsonb),public.settle_trial(uuid,jsonb),public.cancel_trial(uuid,jsonb),public.invoice_solo_order(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
