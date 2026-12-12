-- 027 Returns, trials (sale-or-return), credit notes, deposits and refunds: tables, rules and read views.
-- Step 1 of 5. Additive: no function is added here (the RPCs arrive in steps 2 to 4) and invoice_solo_order is untouched.
-- Spec: Obsidian Vault/Technical/Returns-trials-refunds-build-prompt.md. Not applied to any database until the owner approves a rolled-back dry run.
-- Quantities are half packs and money is USD, as in orders. Rows are written only by owner RPCs; nothing here is writable directly.
begin;
set local lock_timeout='5s';

-- ---------- Trials: stock left at a shop on sale-or-return. No invoice, no revenue until settled. ----------
create table public.trials (
  id uuid primary key,                                  -- the leave_trial operation id
  outlet_id uuid not null references public.outlets(id),
  visit_id uuid references public.visits(id),
  status text not null default 'open' check (status in ('open','settled','cancelled')),
  start_date date not null,
  due_date date not null,
  parent_trial_id uuid references public.trials(id),    -- the trial whose returned stock this one passes on
  settled_order_id uuid unique references public.orders(id),  -- null when nothing was kept
  note text,
  created_by uuid not null references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  check (due_date>=start_date),
  check ((status='open')=(settled_at is null)),
  check (settled_order_id is null or status='settled')
);
create index trials_outlet_idx on public.trials(outlet_id,created_at desc);
create index trials_due_idx on public.trials(due_date) where status='open';
create index trials_parent_idx on public.trials(parent_trial_id) where parent_trial_id is not null;

create table public.trial_lines (
  id uuid primary key,
  trial_id uuid not null references public.trials(id),
  product_id uuid not null references public.products(id),
  qty_left integer not null check (qty_left>0),
  unit_price numeric(14,2) not null check (unit_price>=0),
  unit_cost numeric(14,2),                              -- locked with the price, for the invoice's gross profit
  product_snapshot jsonb,
  qty_kept integer check (qty_kept>=0),                 -- both written once, at settlement
  qty_returned_sealed integer check (qty_returned_sealed>=0),
  unique (trial_id,product_id),
  check ((qty_kept is null)=(qty_returned_sealed is null)),
  check (qty_kept is null or qty_kept+qty_returned_sealed=qty_left)
);
create index trial_lines_product_idx on public.trial_lines(product_id);

-- A trial only moves open -> settled|cancelled. A line is filled once, while its trial is open. Nothing is deleted.
create function wsd_private.trial_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'Trials are never deleted' using errcode='55000'; end if;
  if tg_table_name='trial_lines' then
    if (select status from public.trials where id=new.trial_id)<>'open' then
      raise exception 'This trial is already closed' using errcode='55000'; end if;
    if tg_op='INSERT' then return new; end if;
    if old.qty_kept is not null or new.qty_kept is null
       or (new.id,new.trial_id,new.product_id,new.qty_left,new.unit_price,new.unit_cost,new.product_snapshot)
          is distinct from (old.id,old.trial_id,old.product_id,old.qty_left,old.unit_price,old.unit_cost,old.product_snapshot) then
      raise exception 'A trial line is filled once, at settlement' using errcode='55000'; end if;
    return new;
  end if;
  if old.status<>'open' or new.status not in ('settled','cancelled')
     or (new.id,new.outlet_id,new.visit_id,new.start_date,new.due_date,new.parent_trial_id,new.note,new.created_by,new.created_at)
        is distinct from (old.id,old.outlet_id,old.visit_id,old.start_date,old.due_date,old.parent_trial_id,old.note,old.created_by,old.created_at) then
    raise exception 'A trial can only move from open to settled or cancelled' using errcode='55000'; end if;
  return new;
end;
$$;
create trigger trials_guard before update or delete on public.trials
  for each row execute function wsd_private.trial_guard();
create trigger trial_lines_guard before insert or update or delete on public.trial_lines
  for each row execute function wsd_private.trial_guard();

-- ---------- Returns of invoiced goods ----------
create table public.return_requests (
  id uuid primary key,
  outlet_id uuid not null references public.outlets(id),
  visit_id uuid references public.visits(id),
  order_id uuid not null references public.orders(id),  -- the invoice the goods came from
  reason text not null check (reason in ('defect','expired','unsold','wrong_item')),
  photo_path text,
  note text,
  status text not null default 'requested' check (status in ('requested','rejected','credited')),
  created_by uuid not null references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((status='requested')=(decided_at is null))
);
create index return_requests_outlet_idx on public.return_requests(outlet_id,created_at desc);
create index return_requests_order_idx on public.return_requests(order_id);

create table public.return_request_lines (
  id uuid primary key,
  return_request_id uuid not null references public.return_requests(id),
  product_id uuid not null references public.products(id),
  qty integer not null check (qty>0),
  opened boolean not null default false,
  unique (return_request_id,product_id)
);
create index return_request_lines_product_idx on public.return_request_lines(product_id);

create function wsd_private.return_request_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'Return requests are never deleted' using errcode='55000'; end if;
  if old.status<>'requested' or new.status not in ('rejected','credited')
     or (new.id,new.outlet_id,new.visit_id,new.order_id,new.reason,new.photo_path,new.note,new.created_by,new.created_at)
        is distinct from (old.id,old.outlet_id,old.visit_id,old.order_id,old.reason,old.photo_path,old.note,old.created_by,old.created_at) then
    raise exception 'A return request can only move from requested to rejected or credited' using errcode='55000'; end if;
  return new;
end;
$$;
create trigger return_requests_guard before update or delete on public.return_requests
  for each row execute function wsd_private.return_request_guard();
create trigger return_request_lines_append_only before update or delete on public.return_request_lines
  for each row execute function public.forbid_change();

-- ---------- Credit notes: owner-issued, one per return request, never edited ----------
create table public.credit_notes (
  id uuid primary key,
  credit_no bigint generated always as identity unique,
  return_request_id uuid not null unique references public.return_requests(id),
  outlet_id uuid not null references public.outlets(id),
  order_id uuid not null references public.orders(id),
  amount numeric(14,2) not null check (amount>0),
  note text,
  created_by uuid not null references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index credit_notes_outlet_idx on public.credit_notes(outlet_id,created_at desc);
create index credit_notes_order_idx on public.credit_notes(order_id);

create table public.credit_note_lines (
  id uuid primary key,
  credit_note_id uuid not null references public.credit_notes(id),
  product_id uuid not null references public.products(id),
  qty integer not null check (qty>0),
  unit_price numeric(14,2) not null check (unit_price>=0),
  product_snapshot jsonb,
  unique (credit_note_id,product_id)
);
create index credit_note_lines_product_idx on public.credit_note_lines(product_id);
create trigger credit_notes_append_only before update or delete on public.credit_notes
  for each row execute function public.forbid_change();
create trigger credit_note_lines_append_only before update or delete on public.credit_note_lines
  for each row execute function public.forbid_change();

-- ---------- Payments: deposits, and refunds of unused credit. Same append-only table, no second ledger. ----------
alter table public.payments
  add column trial_id uuid references public.trials(id),
  add column credit_note_id uuid references public.credit_notes(id);
alter table public.payments drop constraint payments_entry_type_check;
alter table public.payments add constraint payments_entry_type_check
  check (entry_type in ('legacy','receipt','refund','reversal','deposit'));
-- A deposit is money held for a shop: positive, tied to no invoice.
alter table public.payments add constraint payments_deposit_shape
  check (entry_type<>'deposit' or (order_id is null and amount>0));
-- A refund of unused credit (no invoice) is negative, has a note, and points to exactly one source: a deposit or a credit note.
alter table public.payments add constraint payments_credit_refund_shape
  check (not (entry_type='refund' and order_id is null)
    or (amount<0 and note is not null and ((original_receipt_id is not null)<>(credit_note_id is not null))));
create index payments_trial_idx on public.payments(trial_id) where trial_id is not null;
create index payments_credit_note_idx on public.payments(credit_note_id) where credit_note_id is not null;

-- A transfer deposit is "held" until the owner marks it cleared. Cash is cleared on receipt. The payment row itself never changes.
create table public.payment_clearances (
  payment_id uuid primary key references public.payments(id),
  cleared_at timestamptz not null default now(),
  created_by uuid not null references public.profiles(id) default auth.uid()
);
create function wsd_private.clearance_guard() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from public.payments where id=new.payment_id and method='transfer' and amount>0) then
    raise exception 'Only a received transfer needs clearing' using errcode='55000'; end if;
  return new;
end;
$$;
create trigger payment_clearances_guard before insert on public.payment_clearances
  for each row execute function wsd_private.clearance_guard();
create trigger payment_clearances_append_only before update or delete on public.payment_clearances
  for each row execute function public.forbid_change();

-- ---------- Allocations (knock-off): a deposit or credit note applied to an invoice ----------
create table public.allocations (
  id uuid primary key,
  deposit_id uuid references public.payments(id),
  credit_note_id uuid references public.credit_notes(id),
  order_id uuid not null references public.orders(id),
  amount numeric(14,2) not null check (amount<>0),
  note text,
  created_by uuid not null references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check ((deposit_id is not null)<>(credit_note_id is not null)),
  check (amount>0 or note is not null)                  -- a correction is a negative row with a note
);
create index allocations_order_idx on public.allocations(order_id);
create index allocations_deposit_idx on public.allocations(deposit_id) where deposit_id is not null;
create index allocations_credit_note_idx on public.allocations(credit_note_id) where credit_note_id is not null;

-- The caps live in the database: a source is never over-used and an invoice is never over-applied.
create function wsd_private.allocation_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare inv public.orders; src_outlet uuid; src_amount numeric; used numeric; pair numeric; due numeric;
begin
  select * into strict inv from public.orders where id=new.order_id for update;
  if new.deposit_id is not null then
    select outlet_id,amount into strict src_outlet,src_amount from public.payments
      where id=new.deposit_id and entry_type='deposit' for update;
  else
    select outlet_id,amount into strict src_outlet,src_amount from public.credit_notes where id=new.credit_note_id for update;
  end if;
  if src_outlet<>inv.outlet_id then raise exception 'Credit can only be applied to the same shop''s invoice' using errcode='55000'; end if;
  select coalesce(sum(amount),0) into used from public.allocations
    where deposit_id is not distinct from new.deposit_id and credit_note_id is not distinct from new.credit_note_id;
  select coalesce(sum(amount),0) into pair from public.allocations
    where deposit_id is not distinct from new.deposit_id and credit_note_id is not distinct from new.credit_note_id and order_id=new.order_id;
  if used+new.amount>src_amount then raise exception 'Allocation exceeds the credit available' using errcode='55000'; end if;
  if pair+new.amount<0 then raise exception 'Correction exceeds what was applied to this invoice' using errcode='55000'; end if;
  if new.amount>0 then
    select outstanding into due from public.solo_invoice_balances where id=new.order_id;
    if due is null or new.amount>due then raise exception 'Allocation exceeds the invoice outstanding' using errcode='55000'; end if;
  end if;
  return new;
end;
$$;
create trigger allocations_guard before insert on public.allocations
  for each row execute function wsd_private.allocation_guard();
create trigger allocations_append_only before update or delete on public.allocations
  for each row execute function public.forbid_change();

-- ---------- Access: owner reads; every write goes through an owner RPC ----------
do $$
declare t text;
begin
  foreach t in array array['trials','trial_lines','return_requests','return_request_lines','credit_notes','credit_note_lines','payment_clearances','allocations'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy solo_read on public.%I for select to authenticated using ((select wsd_private.is_solo_owner()))',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop;
end;
$$;

-- ---------- Views: the database calculates, the app only reads ----------
-- An invoice is settled by cash AND by credit applied to it. Same columns as before, so every report that reads outstanding stays correct.
-- Journal mapping for a future export: credit note = Dr Sales returns / Cr Receivable; deposit = Dr Cash / Cr Customer deposits;
-- deposit applied = Dr Customer deposits / Cr Receivable; refund = Dr Customer deposits (or Receivable) / Cr Cash or Bank.
create or replace view public.solo_invoice_balances with (security_invoker=true) as
select o.id, o.invoice_no, o.outlet_id, o.created_at, o.due_date, o.recipient_snapshot,
  s.total, coalesce(p.collected,0) as collected,
  greatest(s.total-coalesce(p.collected,0)-coalesce(a.applied,0),0) as outstanding,
  greatest(coalesce(p.collected,0)+coalesce(a.applied,0)-s.total,0) as overpayment,
  case when coalesce(p.collected,0)+coalesce(a.applied,0)>=s.total then 'Paid'
    when coalesce(p.collected,0)+coalesce(a.applied,0)>0 then 'Partially paid' else 'Unpaid' end as payment_status,
  s.snapshot_complete
from public.orders o
join (select order_id, sum(line_total) as total,
  bool_and(product_snapshot is not null) as snapshot_complete from public.order_lines group by order_id) s on s.order_id=o.id
left join (select order_id,sum(amount) as collected from public.payments
  where order_id is not null group by order_id) p on p.order_id=o.id
left join (select order_id,sum(amount) as applied from public.allocations group by order_id) a on a.order_id=o.id;

-- Credit a shop holds with us: deposits, credit notes, less what was applied or refunded.
-- refundable_credit leaves out transfer deposits not yet cleared (conservative: assumes the held money is spent last).
create view public.v_customer_unused_credit with (security_invoker=true) as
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

-- Per shop: what is invoiced, what is still owed, the credit held, and the net (owed minus credit; negative means we owe the shop).
create view public.v_customer_balance with (security_invoker=true) as
select o.id as outlet_id,
  coalesce(i.invoiced,0)::numeric(14,2) as invoiced,
  coalesce(i.collected,0)::numeric(14,2) as collected,
  coalesce(i.owed,0)::numeric(14,2) as owed,
  coalesce(u.unused_credit,0)::numeric(14,2) as unused_credit,
  (coalesce(i.owed,0)-coalesce(u.unused_credit,0))::numeric(14,2) as net
from public.outlets o
left join (select outlet_id,sum(total) as invoiced,sum(collected) as collected,sum(outstanding) as owed
  from public.solo_invoice_balances group by outlet_id) i on i.outlet_id=o.id
left join public.v_customer_unused_credit u on u.outlet_id=o.id;

-- Open trials that are due today or late (Baghdad date): the rep reminder and the owner queue.
create view public.v_trials_due with (security_invoker=true) as
select t.id,t.outlet_id,t.start_date,t.due_date,t.parent_trial_id,
  ((now() at time zone 'Asia/Baghdad')::date-t.due_date) as days_overdue
from public.trials t
where t.status='open' and t.due_date<=(now() at time zone 'Asia/Baghdad')::date;

-- Sell-through of settled trials, per shop and product (group by product for a flavour total).
create view public.v_trial_sell_through with (security_invoker=true) as
select t.outlet_id,l.product_id,
  sum(l.qty_left)::integer as qty_left,sum(l.qty_kept)::integer as qty_kept,sum(l.qty_returned_sealed)::integer as qty_returned_sealed,
  round(100.0*sum(l.qty_kept)/sum(l.qty_left),1) as sell_through_pct
from public.trials t join public.trial_lines l on l.trial_id=t.id
where t.status='settled'
group by t.outlet_id,l.product_id;
grant select on public.v_customer_unused_credit,public.v_customer_balance,public.v_trials_due,public.v_trial_sell_through to authenticated;

notify pgrst,'reload schema';
commit;
