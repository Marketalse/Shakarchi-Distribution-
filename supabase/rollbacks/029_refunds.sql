-- Rollback for 029. Refund and clearance rows stay; only the functions and the source view go, and 027's credit view returns.
begin;
drop function public.create_refund(uuid,jsonb);
drop function public.mark_payment_cleared(uuid,jsonb);
create or replace view public.v_customer_unused_credit with (security_invoker=true) as
select s.outlet_id,
  sum(s.amount)::numeric(14,2) as unused_credit,
  greatest(sum(s.amount)-coalesce(h.held,0),0)::numeric(14,2) as refundable_credit
from (
  select outlet_id,amount from public.payments
    where order_id is null and entry_type in ('deposit','refund','reversal')
  union all select outlet_id,amount from public.credit_notes
  union all select i.outlet_id,-a.amount from public.allocations a join public.orders i on i.id=a.order_id
) s
left join (select p.outlet_id,sum(p.amount) as held from public.payments p
  where p.entry_type='deposit' and p.method='transfer'
    and not exists(select 1 from public.payment_clearances c where c.payment_id=p.id) group by p.outlet_id) h on h.outlet_id=s.outlet_id
group by s.outlet_id,h.held;
drop view public.v_credit_sources;
notify pgrst,'reload schema';
commit;
