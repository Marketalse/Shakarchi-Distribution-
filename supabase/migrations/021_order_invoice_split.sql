-- DRAFT 021 - Order-to-cash split (owner approved design D1-D8 on 1 Dec 2026, Option A on 4 Dec 2026).
-- NOT applied to any database. Apply only after the owner approves and a rolled-back dry run passes.
-- An order is taken first (no invoice, no money); the invoice is created later from it.
-- Additive only: the old one-step issue_solo_invoice_v2 stays unchanged for old phones.
-- Existing invoices, numbers, payments and reminders are not touched.
begin;
set local lock_timeout='5s';

create table public.solo_orders (
  id uuid primary key,                                   -- the submit operation id, like orders.id
  order_no bigint generated always as identity unique,   -- D1: separate from the invoice number
  outlet_id uuid not null references public.outlets(id),
  rep_id uuid not null references public.profiles(id) default auth.uid(),
  visit_id uuid unique references public.visits(id),
  next_visit date,
  recipient_snapshot jsonb,
  status text not null default 'submitted' check (status in ('submitted','invoiced')),
  invoice_order_id uuid unique references public.orders(id),
  submitted_at timestamptz not null default now(),
  invoiced_at timestamptz,
  check ((status='submitted' and invoice_order_id is null and invoiced_at is null)
      or (status='invoiced' and invoice_order_id is not null and invoiced_at is not null))
);
create index solo_orders_outlet_idx on public.solo_orders(outlet_id,submitted_at desc);
create index solo_orders_awaiting_idx on public.solo_orders(submitted_at) where status='submitted';

create table public.solo_order_lines (
  id uuid primary key,
  solo_order_id uuid not null references public.solo_orders(id),
  product_id uuid not null references public.products(id),
  quantity integer not null check (quantity>0),          -- half-packs, same unit as order_lines (contract 2)
  unit_price numeric(14,2) not null check (unit_price>=0),
  unit_cost numeric(14,2),
  product_snapshot jsonb
);
create index solo_order_lines_order_idx on public.solo_order_lines(solo_order_id);

-- Lines never change. An order never changes except the one move submitted -> invoiced. Nothing is deleted.
create function wsd_private.solo_order_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'Orders are never deleted' using errcode='55000'; end if;
  if tg_table_name='solo_order_lines' then raise exception 'Order lines never change' using errcode='55000'; end if;
  if old.status<>'submitted' or new.status<>'invoiced'
     or (new.id,new.order_no,new.outlet_id,new.rep_id,new.visit_id,new.next_visit,new.recipient_snapshot,new.submitted_at)
        is distinct from (old.id,old.order_no,old.outlet_id,old.rep_id,old.visit_id,old.next_visit,old.recipient_snapshot,old.submitted_at) then
    raise exception 'An order can only move from submitted to invoiced' using errcode='55000';
  end if;
  return new;
end;
$$;
create trigger solo_orders_guard before update or delete on public.solo_orders
  for each row execute function wsd_private.solo_order_guard();
create trigger solo_order_lines_guard before update or delete on public.solo_order_lines
  for each row execute function wsd_private.solo_order_guard();

alter table public.solo_orders enable row level security;
alter table public.solo_order_lines enable row level security;
create policy solo_read on public.solo_orders for select to authenticated using ((select wsd_private.is_solo_owner()));
create policy solo_read on public.solo_order_lines for select to authenticated using ((select wsd_private.is_solo_owner()));
revoke all on public.solo_orders, public.solo_order_lines from public, anon, authenticated;
grant select on public.solo_orders, public.solo_order_lines to authenticated;

-- Read model for the "Awaiting invoice" list. Orders are not sales: no report reads this view.
create view public.solo_order_summary with (security_invoker=true) as
select o.id,o.order_no,o.outlet_id,o.visit_id,o.status,o.submitted_at,o.invoiced_at,
  o.invoice_order_id,inv.invoice_no,
  coalesce(sum(l.quantity*l.unit_price),0)::numeric(14,2) as total
from public.solo_orders o
join public.solo_order_lines l on l.solo_order_id=o.id
left join public.orders inv on inv.id=o.invoice_order_id
group by o.id,inv.invoice_no;
grant select on public.solo_order_summary to authenticated;

-- Stage 1: take the order. Same checks and price lock as issue_solo_invoice_v2; no terms, no cash, no invoice number.
create function public.submit_solo_order(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; outlet public.outlets; ord public.solo_orders; product public.products;
  item jsonb; item_count integer; total numeric(14,2):=0; qty integer; visit uuid; half_price numeric(14,2); half_cost numeric(14,2);
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','submit_order','payload',p_request));
  if prior is not null then return prior; end if;
  if p_request->>'contract_version' is distinct from '2' then raise exception 'Order contract version 2 required' using errcode='22023'; end if;
  if p_request->>'currency' is distinct from 'USD' then raise exception 'USD currency confirmation required. Refresh the app.' using errcode='22023'; end if;
  select * into strict outlet from public.outlets where id=(p_request->>'outlet_id')::uuid and archived_at is null for update;
  visit:=(p_request->>'visit_id')::uuid;
  if visit is not null then
    perform public.start_solo_visit(visit,outlet.id,'order');
    if exists(select 1 from public.orders where visit_id=visit) then raise exception 'This visit already has an invoice' using errcode='55000'; end if;
  end if;
  if jsonb_typeof(p_request->'items') is distinct from 'array' then raise exception 'Items required'; end if;
  item_count:=jsonb_array_length(p_request->'items');
  if item_count not between 1 and 100 then raise exception 'Use 1 to 100 items'; end if;
  if (select count(distinct x->>'sku_id') from jsonb_array_elements(p_request->'items') x)<>item_count then
    raise exception 'Duplicate SKU'; end if;
  insert into public.solo_orders(id,outlet_id,rep_id,visit_id,next_visit,recipient_snapshot)
  values(p_operation,outlet.id,auth.uid(),visit,(p_request->>'next_visit')::date,
    jsonb_build_object('name',outlet.retail_name,'code',outlet.code,'address',outlet.address,
      'province',outlet.province,'area',outlet.area,'owner_name',outlet.owner_name,'owner_phone',outlet.owner_phone))
  returning * into ord;
  for item in select * from jsonb_array_elements(p_request->'items') loop
    select * into strict product from public.products where id=(item->>'sku_id')::uuid and active and currency='USD' for share;
    qty:=((item->>'quantity')::numeric*2)::integer;
    half_price:=product.selling_price*product.items_per_half_pack;
    half_cost:=product.cost_price*product.items_per_half_pack;
    if qty is null or qty<=0 or qty::numeric<>(item->>'quantity')::numeric*2 or qty>200000 or item->>'uom' is distinct from 'pack'
      or (item->>'items_per_half_pack')::numeric is distinct from product.items_per_half_pack::numeric
      or (item->>'packs_per_box')::numeric is distinct from product.packs_per_box::numeric
      or product.selling_price is null or (item->>'price')::numeric is distinct from product.selling_price then
      raise exception 'SKU price or quantity changed. Reload and review.'; end if;
    total:=total+qty*half_price;
    insert into public.solo_order_lines(id,solo_order_id,product_id,quantity,unit_price,unit_cost,product_snapshot)
    values(gen_random_uuid(),ord.id,product.id,qty,half_price,half_cost,
      jsonb_build_object('sku',product.sku,'product_line',product.product_line,'flavour',product.flavour,'brand',product.brand,'currency','USD','contract_version',2,'base_uom','half_pack','selected_uom','pack','selected_quantity',(item->>'quantity')::numeric,'items_per_half_pack',product.items_per_half_pack,'packs_per_box',product.packs_per_box,'item_selling_price',product.selling_price,'product_line_id',product.product_line_id,'brand_id',product.brand_id));
  end loop;
  if total<=0 then raise exception 'Order has no value'; end if;
  return wsd_private.finish_operation(p_operation,jsonb_build_object('solo_order_id',ord.id,'order_no',ord.order_no,'total',total));
end;
$$;

-- Stage 3: create the invoice from a submitted order. Prices and quantities are copied as locked at the order (D2).
-- Terms and due date count from today (D4). No cash here (D6): cash goes through post_solo_collection.
create function public.invoice_solo_order(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; ord public.solo_orders; outlet public.outlets; invoice public.orders; days numeric;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','invoice_order','payload',p_request));
  if prior is not null then return prior; end if;
  days:=coalesce((p_request->>'terms_days')::numeric,0);  -- cash due today is the default and always comes first
  if days<>trunc(days) or not(days=0 or days between 4 and 10) then
    raise exception 'Choose Cash due today or credit from 4 to 10 days.' using errcode='55000'; end if;
  select * into strict ord from public.solo_orders where id=(p_request->>'solo_order_id')::uuid for update;
  if ord.status<>'submitted' then raise exception 'This order already has an invoice' using errcode='55000'; end if;
  select * into strict outlet from public.outlets where id=ord.outlet_id and archived_at is null;
  insert into public.orders(id,outlet_id,rep_id,visit_id,payment_type,due_date,next_visit,recipient_snapshot)
  values(p_operation,ord.outlet_id,auth.uid(),ord.visit_id,
    case when days=0 then 'cash'::public.payment_type else 'credit'::public.payment_type end,
    (now() at time zone 'Asia/Baghdad')::date+days::integer,ord.next_visit,ord.recipient_snapshot)
  returning * into invoice;
  insert into public.order_lines(id,order_id,product_id,quantity,unit_price,unit_cost,product_snapshot)
  select gen_random_uuid(),invoice.id,product_id,quantity,unit_price,unit_cost,product_snapshot
  from public.solo_order_lines where solo_order_id=ord.id;
  update public.solo_orders set status='invoiced',invoice_order_id=invoice.id,invoiced_at=now() where id=ord.id;
  perform wsd_private.refresh_reminder(invoice.id,p_operation,'issued');
  return wsd_private.finish_operation(p_operation,jsonb_build_object('order_id',invoice.id,'invoice_no',invoice.invoice_no,'solo_order_id',ord.id));
end;
$$;

-- D8: a visit with a submitted order counts as "order taken", as before. Only the order check changes.
create or replace function public.finish_solo_visit(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; visit public.visits; result public.visit_outcome;
begin
 prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','finish_visit','payload',p_request));
 if prior is not null then return prior; end if;
 select * into strict visit from public.visits where id=(p_request->>'visit_id')::uuid and rep_id=auth.uid() for update;
 if visit.checked_out_at is null then
  result:=case when exists(select 1 from public.orders where visit_id=visit.id)
      or exists(select 1 from public.solo_orders where visit_id=visit.id) then 'order_taken'::public.visit_outcome
    else coalesce((p_request->>'outcome')::public.visit_outcome,'survey_only'::public.visit_outcome) end;
  update public.visits set checked_out_at=clock_timestamp(),outcome=result where id=visit.id;
 end if;
 return wsd_private.finish_operation(p_operation,jsonb_build_object('visit_id',visit.id));
end;
$$;

revoke all on function public.submit_solo_order(uuid,jsonb),public.invoice_solo_order(uuid,jsonb) from public,anon;
grant execute on function public.submit_solo_order(uuid,jsonb),public.invoice_solo_order(uuid,jsonb) to authenticated;
revoke all on function public.finish_solo_visit(uuid,jsonb) from public,anon;
grant execute on function public.finish_solo_visit(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
