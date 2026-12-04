-- Rollback for DRAFT 021. Refuses if any order was taken, because those rows are business records.
-- Invoices created from orders live in public.orders and are never touched here.
begin;
do $$ begin
  if exists(select 1 from public.solo_orders) then raise exception 'Orders exist: keep the tables and fix forward with a new migration.'; end if;
end $$;
create or replace function public.finish_solo_visit(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; visit public.visits; result public.visit_outcome;
begin
 prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','finish_visit','payload',p_request));
 if prior is not null then return prior; end if;
 select * into strict visit from public.visits where id=(p_request->>'visit_id')::uuid and rep_id=auth.uid() for update;
 if visit.checked_out_at is null then
  result:=case when exists(select 1 from public.orders where visit_id=visit.id) then 'order_taken'::public.visit_outcome
    else coalesce((p_request->>'outcome')::public.visit_outcome,'survey_only'::public.visit_outcome) end;
  update public.visits set checked_out_at=clock_timestamp(),outcome=result where id=visit.id;
 end if;
 return wsd_private.finish_operation(p_operation,jsonb_build_object('visit_id',visit.id));
end;
$$;
drop function public.submit_solo_order(uuid,jsonb);
drop function public.invoice_solo_order(uuid,jsonb);
drop view public.solo_order_summary;
drop table public.solo_order_lines;
drop table public.solo_orders;
drop function wsd_private.solo_order_guard();
notify pgrst,'reload schema';
commit;
