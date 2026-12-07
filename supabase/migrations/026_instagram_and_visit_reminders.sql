-- 026: optional client Instagram name, and next-visit reminders after a visit with no sale.
-- Applied to production on 7 Dec 2026 (owner approved, after backup and rolled-back dry run). Adds only; no existing row is changed.
begin;

alter table public.outlets add column if not exists instagram text
  check (instagram ~ '^[a-z0-9._]{1,30}$');
grant update(instagram) on public.outlets to authenticated;

create table if not exists public.visit_reminders (
  id         uuid primary key default gen_random_uuid(),
  outlet_id  uuid not null references public.outlets(id),
  due_date   date,
  status     text not null default 'open' check (status in ('open','done','dismissed','lost')),
  created_at timestamptz not null default now(),
  closed_at  timestamptz,
  check (status<>'open' or due_date is not null)
);
-- The database itself refuses a second open reminder for a client.
create unique index if not exists visit_reminders_one_open on public.visit_reminders(outlet_id) where status='open';
alter table public.visit_reminders enable row level security;
revoke all on public.visit_reminders from public,anon,authenticated;
grant select on public.visit_reminders to authenticated;
drop policy if exists solo_read on public.visit_reminders;
create policy solo_read on public.visit_reminders for select to authenticated using ((select wsd_private.is_solo_owner()));

-- Actions: create (keeps an existing open one), schedule (sets or moves the date), done, dismiss, lost.
create or replace function public.set_solo_visit_reminder(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; outlet uuid; act text; due date;
begin
 prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','visit_reminder','payload',p_request));
 if prior is not null then return prior; end if;
 act:=p_request->>'action'; due:=(p_request->>'due_date')::date;
 select id into strict outlet from public.outlets where id=(p_request->>'outlet_id')::uuid and archived_at is null for update;
 if act is null or act not in ('create','schedule','done','dismiss','lost') then
  raise exception 'Unknown reminder action' using errcode='22023'; end if;
 if act in ('create','schedule') then
  if due is null then raise exception 'Next visit date required' using errcode='22023'; end if;
  if act='create' then
   insert into public.visit_reminders(outlet_id,due_date) values(outlet,due) on conflict (outlet_id) where status='open' do nothing;
  else
   insert into public.visit_reminders(outlet_id,due_date) values(outlet,due)
    on conflict (outlet_id) where status='open' do update set due_date=excluded.due_date;
  end if;
 else
  update public.visit_reminders set status=case act when 'done' then 'done' when 'dismiss' then 'dismissed' else 'lost' end,
   closed_at=now() where outlet_id=outlet and status='open';
  if act='lost' and not found then
   insert into public.visit_reminders(outlet_id,status,closed_at) values(outlet,'lost',now()); end if;
 end if;
 return wsd_private.finish_operation(p_operation,jsonb_build_object('outlet_id',outlet));
end;
$$;
revoke all on function public.set_solo_visit_reminder(uuid,jsonb) from public,anon;
grant execute on function public.set_solo_visit_reminder(uuid,jsonb) to authenticated;

-- Same as migration 012, with 'instagram' added to the editable fields.
create or replace function public.update_solo_client(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; current public.outlets; changed public.outlets; fields jsonb; key text;
begin
 prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','update_client','payload',p_request));
 if prior is not null then return prior; end if;
 select * into strict current from public.outlets where id=(p_request->>'outlet_id')::uuid and archived_at is null for update;
 if (p_request->>'expected_updated_at')::timestamptz is distinct from current.updated_at then
  raise exception 'Client changed. Reload before editing.' using errcode='22023'; end if;
 fields:=p_request->'fields';
 if jsonb_typeof(fields) is distinct from 'object' then raise exception 'Client fields required' using errcode='22023'; end if;
 for key in select jsonb_object_keys(fields) loop
  if key not in ('retail_name','owner_name','owner_phone','shop_phone','staff_name','staff_phone','address','province','area','outlet_type','relationship','instagram') then
   raise exception 'Unsupported client field' using errcode='22023'; end if;
 end loop;
 changed:=jsonb_populate_record(current,fields);
 if nullif(trim(changed.retail_name),'') is null or nullif(trim(changed.province),'') is null
  or nullif(trim(changed.area),'') is null or nullif(trim(changed.outlet_type),'') is null or changed.relationship is null then
  raise exception 'Client name, province, area, type and relationship required' using errcode='22023'; end if;
 update public.outlets set retail_name=trim(changed.retail_name),owner_name=changed.owner_name,owner_phone=changed.owner_phone,
  shop_phone=changed.shop_phone,staff_name=changed.staff_name,staff_phone=changed.staff_phone,address=changed.address,
  province=trim(changed.province),area=trim(changed.area),outlet_type=trim(changed.outlet_type),relationship=changed.relationship,
  instagram=changed.instagram
 where id=current.id;
 return wsd_private.finish_operation(p_operation,jsonb_build_object('outlet_id',current.id));
end;
$$;
revoke all on function public.update_solo_client(uuid,jsonb) from public,anon;
grant execute on function public.update_solo_client(uuid,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
