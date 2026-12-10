-- Rollback for 027. Refuses if any trial, credit, deposit or allocation exists: those are business records, so fix forward instead.
-- Other invoices, receipts and refunds of invoice receipts are never touched.
begin;
do $$ begin
  if exists(select 1 from public.trials) or exists(select 1 from public.return_requests)
     or exists(select 1 from public.credit_notes) or exists(select 1 from public.allocations)
     or exists(select 1 from public.payments where entry_type='deposit' or trial_id is not null or credit_note_id is not null) then
    raise exception 'Trial or credit records exist: keep the tables and fix forward with a new migration.';
  end if;
end $$;

-- Same columns as before 027, so create or replace works. This is the 004 definition.
create or replace view public.solo_invoice_balances with (security_invoker=true) as
select o.id, o.invoice_no, o.outlet_id, o.created_at, o.due_date, o.recipient_snapshot,
  s.total, coalesce(p.collected,0) as collected,
  greatest(s.total-coalesce(p.collected,0),0) as outstanding,
  greatest(coalesce(p.collected,0)-s.total,0) as overpayment,
  case when coalesce(p.collected,0)>=s.total then 'Paid'
    when coalesce(p.collected,0)>0 then 'Partially paid' else 'Unpaid' end as payment_status,
  s.snapshot_complete
from public.orders o
join (select order_id, sum(line_total) as total,
  bool_and(product_snapshot is not null) as snapshot_complete from public.order_lines group by order_id) s on s.order_id=o.id
left join (select order_id,sum(amount) as collected from public.payments
  where order_id is not null group by order_id) p on p.order_id=o.id;

drop view public.v_trial_sell_through;
drop view public.v_trials_due;
drop view public.v_customer_balance;
drop view public.v_customer_unused_credit;

drop table public.allocations;
drop table public.payment_clearances;
alter table public.payments drop constraint payments_credit_refund_shape;
alter table public.payments drop constraint payments_deposit_shape;
alter table public.payments drop constraint payments_entry_type_check;
alter table public.payments add constraint payments_entry_type_check
  check (entry_type in ('legacy','receipt','refund','reversal'));
drop index public.payments_trial_idx;
drop index public.payments_credit_note_idx;
alter table public.payments drop column trial_id, drop column credit_note_id;
drop table public.credit_note_lines;
drop table public.credit_notes;
drop table public.return_request_lines;
drop table public.return_requests;
drop table public.trial_lines;
drop table public.trials;
drop function wsd_private.allocation_guard();
drop function wsd_private.clearance_guard();
drop function wsd_private.return_request_guard();
drop function wsd_private.trial_guard();
notify pgrst,'reload schema';
commit;
