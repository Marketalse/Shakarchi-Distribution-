-- 025: record every change to a product's selling price, cost price or active flag (owner-approved 6 Dec 2026).
-- NOT APPLIED. Needs a rolled-back dry run first, then a separate live approval.
-- Adds one table, one trigger, and replaces update_solo_product_v2 (015 body plus a required reason when price, cost or active changes).
begin;

create table public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  field text not null check (field in ('selling_price','cost_price','active')),
  old_value text,
  new_value text,
  reason text,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
create index product_price_history_product_idx on public.product_price_history(product_id, changed_at desc);
alter table public.product_price_history enable row level security;
create policy price_history_read on public.product_price_history for select to authenticated using (wsd_private.is_solo_owner());
revoke all on public.product_price_history from public, anon, authenticated;
grant select on public.product_price_history to authenticated;

create function wsd_private.log_product_price_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare why text := nullif(trim(coalesce(current_setting('wsd.price_reason', true), '')), '');
begin
  if tg_op = 'INSERT' then
    insert into public.product_price_history(product_id, field, old_value, new_value, reason)
    values (new.id,'selling_price',null,new.selling_price::text,coalesce(why,'Product created')),
           (new.id,'cost_price',null,new.cost_price::text,coalesce(why,'Product created')),
           (new.id,'active',null,new.active::text,coalesce(why,'Product created'));
    return new;
  end if;
  if new.selling_price is distinct from old.selling_price then
    insert into public.product_price_history(product_id, field, old_value, new_value, reason) values (new.id,'selling_price',old.selling_price::text,new.selling_price::text,why); end if;
  if new.cost_price is distinct from old.cost_price then
    insert into public.product_price_history(product_id, field, old_value, new_value, reason) values (new.id,'cost_price',old.cost_price::text,new.cost_price::text,why); end if;
  if new.active is distinct from old.active then
    insert into public.product_price_history(product_id, field, old_value, new_value, reason) values (new.id,'active',old.active::text,new.active::text,why); end if;
  return new;
end;
$$;
revoke all on function wsd_private.log_product_price_change() from public, anon, authenticated;
create trigger products_price_history after insert or update of selling_price, cost_price, active on public.products
  for each row execute function wsd_private.log_product_price_change();

create or replace function public.update_solo_product_v2(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; product public.products; brand public.survey_brands;
  price numeric(14,2); cost numeric(14,2); why text; new_active boolean;
begin
 prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','update_product_v2','payload',p_request));
 if prior is not null then return prior; end if;
 if p_request->>'currency' is distinct from 'USD' then raise exception 'USD currency confirmation required. Refresh the app.' using errcode='22023'; end if;
 perform wsd_private.check_product_metadata_v2(p_request);
 select * into strict product from public.products where id=(p_request->>'id')::uuid for update;
 select * into strict brand from public.survey_brands where id=(p_request->>'brand_id')::uuid for share;
 if nullif(trim(p_request->>'sku'),'') is null or nullif(trim(p_request->>'product_line'),'') is null
   or nullif(trim(p_request->>'flavour'),'') is null then raise exception 'SKU, product line and variant required'; end if;
 if brand.is_own then
   price:=(p_request->>'selling_price')::numeric; cost:=(p_request->>'cost_price')::numeric;
   if (price is null and coalesce((p_request->>'active')::boolean,product.active)) or price<0 or price='NaN'::numeric or price<>(p_request->>'selling_price')::numeric
     or (cost is not null and (cost<0 or cost='NaN'::numeric or cost<>(p_request->>'cost_price')::numeric)) then
     raise exception 'USD prices must be nonnegative amounts with at most two decimal places';
   end if;
 end if;
 new_active:=coalesce((p_request->>'active')::boolean,product.active);
 why:=nullif(trim(coalesce(p_request->>'reason','')),'');
 if (price is distinct from product.selling_price or cost is distinct from product.cost_price or new_active is distinct from product.active)
   and (why is null or length(why)<3) then
   raise exception 'A reason is required when a price, cost or active status changes' using errcode='22023';
 end if;
 perform set_config('wsd.price_reason', coalesce(why,''), true);
 update public.products set sku=trim(p_request->>'sku'),product_line=trim(p_request->>'product_line'),
   flavour=trim(p_request->>'flavour'),brand_id=brand.id,brand=brand.name,is_own_brand=brand.is_own,
   selling_price=price,cost_price=cost,
   puffs=case when p_request ? 'puffs' then (p_request->>'puffs')::integer else product.puffs end,
   units_per_carton=case when p_request ? 'units_per_carton' then (p_request->>'units_per_carton')::integer else product.units_per_carton end,active=new_active,currency='USD'
 ,items_per_half_pack=coalesce((p_request->>'items_per_half_pack')::integer,product.items_per_half_pack),packs_per_box=coalesce((p_request->>'packs_per_box')::integer,product.packs_per_box) where id=product.id;
 return wsd_private.finish_operation(p_operation,jsonb_build_object('product_id',product.id));
end;
$$;

commit;
