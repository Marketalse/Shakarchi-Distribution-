-- Check script for migration 027 (trials, returns, credit). Run it AFTER applying 027. Everything is rolled back.
-- Result: NOTICE "ALL 8 CHECKS PASSED", or an error that names the failing check.
-- It creates no invoice, so no invoice number is used up. Credit and knock-off arithmetic is covered by solo-integration.mjs.
begin;
do $$
declare owner uuid; outlet uuid; prod uuid; t uuid:=gen_random_uuid(); l uuid:=gen_random_uuid(); n int; before_orders int; bad int; failed boolean;
begin
  select id into owner from public.profiles where role='owner' and active order by created_at limit 1;
  select id into outlet from public.outlets limit 1;
  select id into prod from public.products where active limit 1;
  if owner is null or outlet is null or prod is null then raise exception 'SETUP: need an owner, an outlet and a product'; end if;
  select count(*) into before_orders from public.orders;

  -- 1 every new table is row-protected and every view exists
  select count(*) into n from pg_class c join pg_namespace s on s.oid=c.relnamespace
    where s.nspname='public' and c.relname in ('trials','trial_lines','return_requests','return_request_lines','credit_notes','credit_note_lines','payment_clearances','allocations') and c.relrowsecurity;
  if n<>8 then raise exception 'CHECK 1 failed: % of 8 new tables have row security',n; end if;
  perform 1 from public.v_customer_balance limit 1; perform 1 from public.v_customer_unused_credit limit 1;
  perform 1 from public.v_trials_due limit 1; perform 1 from public.v_trial_sell_through limit 1;

  -- 2 with no credit applied, existing invoice balances follow the old rule exactly
  select count(*) into bad from public.solo_invoice_balances b
    where not exists(select 1 from public.allocations a where a.order_id=b.id)
      and (b.outstanding<>greatest(b.total-b.collected,0) or b.overpayment<>greatest(b.collected-b.total,0));
  if bad>0 then raise exception 'CHECK 2 failed: % invoice balances changed',bad; end if;

  -- 3 a trial creates no invoice and no receivable
  insert into public.trials(id,outlet_id,start_date,due_date,created_by) values(t,outlet,current_date,current_date+4,owner);
  insert into public.trial_lines(id,trial_id,product_id,qty_left,unit_price) values(l,t,prod,15,10);
  if (select count(*) from public.orders)<>before_orders then raise exception 'CHECK 3 failed: a trial created an invoice'; end if;

  -- 4 kept plus returned must equal left
  failed:=false;
  begin update public.trial_lines set qty_kept=3,qty_returned_sealed=3 where id=l; exception when check_violation then failed:=true; end;
  if not failed then raise exception 'CHECK 4 failed: kept+returned<>left was accepted'; end if;

  -- 5 a settled trial is closed for good
  update public.trial_lines set qty_kept=10,qty_returned_sealed=5 where id=l;
  update public.trials set status='settled',settled_at=now() where id=t;
  failed:=false;
  begin update public.trials set status='open',settled_at=null where id=t; exception when sqlstate '55000' then failed:=true; end;
  if not failed then raise exception 'CHECK 5 failed: a settled trial was reopened'; end if;

  -- 6 a deposit cannot be negative or tied to an invoice
  failed:=false;
  begin insert into public.payments(id,outlet_id,amount,method,collected_at,collected_by,entry_type,operation_id)
    values(gen_random_uuid(),outlet,-5,'cash',now(),owner,'deposit',gen_random_uuid()); exception when check_violation then failed:=true; end;
  if not failed then raise exception 'CHECK 6 failed: a negative deposit was accepted'; end if;

  -- 7 a refund of unused credit needs a source and a note
  failed:=false;
  begin insert into public.payments(id,outlet_id,amount,method,note,collected_at,collected_by,entry_type,operation_id)
    values(gen_random_uuid(),outlet,-5,'cash','x',now(),owner,'refund',gen_random_uuid()); exception when check_violation then failed:=true; end;
  if not failed then raise exception 'CHECK 7 failed: a refund with no source was accepted'; end if;

  -- 8 net = owed - unused credit for every shop
  select count(*) into bad from public.v_customer_balance where net<>owed-unused_credit;
  if bad>0 then raise exception 'CHECK 8 failed: % shops with a wrong net',bad; end if;
  raise notice 'ALL 8 CHECKS PASSED';
end
$$;
rollback;
