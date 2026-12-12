-- Rollback for 028. Safe at any time: trial rows, invoices and payments stay. It only removes the functions and restores invoice_solo_order (021).
begin;
create or replace function public.invoice_solo_order(p_operation uuid,p_request jsonb) returns jsonb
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
drop function public.leave_trial(uuid,jsonb);
drop function public.settle_trial(uuid,jsonb);
drop function public.cancel_trial(uuid,jsonb);
drop function wsd_private.trial_money(uuid,uuid,uuid,uuid,jsonb,text);
drop function wsd_private.create_invoice(uuid,uuid,uuid,numeric,date,jsonb);
notify pgrst,'reload schema';
commit;
