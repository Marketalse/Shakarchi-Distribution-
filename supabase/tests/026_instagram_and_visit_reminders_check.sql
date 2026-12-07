-- Check script for migration 026. Run AFTER applying 026. Everything is rolled back.
-- Result: NOTICE "ALL 8 CHECKS PASSED", or an error naming the failing check.
begin;
do $$
declare owner uuid; shop public.outlets; d date := current_date + 3;
begin
  select id into owner from public.profiles where role='owner' and active order by created_at limit 1;
  select * into shop from public.outlets where archived_at is null limit 1;
  if owner is null or shop.id is null then raise exception 'SETUP: need an owner and a client'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
  delete from public.visit_reminders where outlet_id=shop.id;
  -- 1 an Instagram name can be added to a client
  perform public.update_solo_client(gen_random_uuid(),jsonb_build_object('outlet_id',shop.id,'expected_updated_at',shop.updated_at,'fields','{"instagram":"shop.name_1"}'::jsonb));
  if (select instagram from public.outlets where id=shop.id)<>'shop.name_1' then raise exception 'CHECK 1 failed: Instagram not saved'; end if;
  -- 2 a badly formed name is refused by the database
  begin
    update public.outlets set instagram='Not A Handle' where id=shop.id;
    raise exception 'CHECK 2 failed: bad Instagram accepted';
  exception when check_violation then null;
  end;
  -- 3 one reminder is created, and a second request does not add or move it
  perform public.set_solo_visit_reminder(gen_random_uuid(),jsonb_build_object('outlet_id',shop.id,'action','create','due_date',d));
  perform public.set_solo_visit_reminder(gen_random_uuid(),jsonb_build_object('outlet_id',shop.id,'action','create','due_date',d+1));
  if (select count(*) from public.visit_reminders where outlet_id=shop.id and status='open' and due_date=d)<>1
    or (select count(*) from public.visit_reminders where outlet_id=shop.id)<>1 then raise exception 'CHECK 3 failed: duplicate or moved reminder'; end if;
  -- 4 schedule moves the open reminder
  perform public.set_solo_visit_reminder(gen_random_uuid(),jsonb_build_object('outlet_id',shop.id,'action','schedule','due_date',d+9));
  if (select due_date from public.visit_reminders where outlet_id=shop.id and status='open')<>d+9 then raise exception 'CHECK 4 failed: date not moved'; end if;
  -- 5 done closes it
  perform public.set_solo_visit_reminder(gen_random_uuid(),jsonb_build_object('outlet_id',shop.id,'action','done'));
  if exists(select 1 from public.visit_reminders where outlet_id=shop.id and status='open') then raise exception 'CHECK 5 failed: still open'; end if;
  -- 6 lost is recorded even with nothing open
  perform public.set_solo_visit_reminder(gen_random_uuid(),jsonb_build_object('outlet_id',shop.id,'action','lost'));
  if (select count(*) from public.visit_reminders where outlet_id=shop.id and status='lost')<>1 then raise exception 'CHECK 6 failed: lost not recorded'; end if;
  -- 7 the app can read reminders but not write the table directly
  if has_table_privilege('authenticated','public.visit_reminders','insert,update,delete')
    or has_table_privilege('anon','public.visit_reminders','select') then raise exception 'CHECK 7 failed: table too open'; end if;
  -- 8 a new client can be uploaded with an Instagram name
  if not has_column_privilege('authenticated','public.outlets','instagram','insert') then raise exception 'CHECK 8 failed: new client cannot save Instagram'; end if;
  raise notice 'ALL 8 CHECKS PASSED';
end
$$;
rollback;
