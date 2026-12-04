-- Check script for migration 022 (survey photo evidence). Run AFTER applying 022. Everything is rolled back.
-- Result: NOTICE "ALL 6 CHECKS PASSED", or an error naming the failing check.
begin;
do $$
declare
  owner uuid; outlet uuid; cbrand uuid; tpl uuid; v1 uuid; visit uuid; failed boolean; rid uuid; good text; run_photo text;
begin
  select id into owner from public.profiles order by created_at limit 1;
  select id into outlet from public.outlets limit 1;
  select id into cbrand from public.survey_brands where not is_own and active order by name limit 1;
  if owner is null or outlet is null or cbrand is null then raise exception 'SETUP: need a profile, an outlet and an active competitor brand'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
  tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Photo check','definition',
    jsonb_build_object('elements',jsonb_build_array(jsonb_build_object('type','text','name','note','title','Note')))))->>'template_id')::uuid;
  v1:=gen_random_uuid();
  perform public.publish_solo_survey_draft(v1,jsonb_build_object('template_id',tpl));
  visit:=gen_random_uuid();
  -- 1 a response without a photo still works and has no photo path
  rid:=gen_random_uuid();
  perform public.submit_solo_survey_v2(rid,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"note":"a"}'::jsonb));
  if (select photo_path from public.survey_runs where id=rid) is not null then raise exception 'CHECK 1 failed: photo path set without a photo'; end if;
  -- 2 a photo path that was never uploaded is refused
  rid:=gen_random_uuid(); good:=owner||'/'||rid;
  failed:=false; begin
    perform public.submit_solo_survey_v2(rid,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"note":"b"}'::jsonb,'photo_path',good));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 2 failed: missing photo accepted'; end if;
  -- 3 an uploaded photo in the user's folder named after the response is stored
  insert into storage.objects(bucket_id,name) values('market-surveys',good);
  perform public.submit_solo_survey_v2(rid,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"note":"b"}'::jsonb,'photo_path',good));
  select photo_path into run_photo from public.survey_runs where id=rid;
  if run_photo is distinct from good then raise exception 'CHECK 3 failed: photo path not stored'; end if;
  -- 4 sending the same response again returns the first result and keeps one row
  perform public.submit_solo_survey_v2(rid,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"note":"b"}'::jsonb,'photo_path',good));
  if (select count(*) from public.survey_runs where id=rid)<>1 then raise exception 'CHECK 4 failed: duplicate response'; end if;
  -- 5 a photo in another user's folder, or named after another response, is refused
  failed:=false; begin
    rid:=gen_random_uuid(); insert into storage.objects(bucket_id,name) values('market-surveys',gen_random_uuid()||'/'||rid);
    perform public.submit_solo_survey_v2(rid,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"note":"c"}'::jsonb,'photo_path',(select name from storage.objects where name like '%/'||rid limit 1)));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 5a failed: foreign folder accepted'; end if;
  failed:=false; begin
    rid:=gen_random_uuid(); insert into storage.objects(bucket_id,name) values('market-surveys',owner||'/'||gen_random_uuid());
    perform public.submit_solo_survey_v2(rid,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"note":"d"}'::jsonb,'photo_path',(select name from storage.objects where name like owner||'/%' order by created_at desc limit 1)));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 5b failed: photo named after another response accepted'; end if;
  -- 6 the table refuses a photo path that does not end with the response id
  failed:=false; begin
    insert into public.survey_runs(id,version_id,outlet_id,visit_id,answers,photo_path) values(gen_random_uuid(),v1,outlet,visit,'{}'::jsonb,owner||'/'||gen_random_uuid());
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 6 failed: table accepted a mismatched photo path'; end if;
  raise notice 'ALL 6 CHECKS PASSED';
end
$$;
rollback;
