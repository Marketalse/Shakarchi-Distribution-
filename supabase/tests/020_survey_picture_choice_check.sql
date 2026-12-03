-- Check script for migration 020 (Picture choice). Run AFTER applying 020. Everything is rolled back.
-- Result: NOTICE "ALL 7 CHECKS PASSED", or an error naming the failing check.
begin;
do $$
declare
  owner uuid; outlet uuid; cbrand uuid; tpl uuid; v1 uuid; visit uuid; failed boolean;
  p1 text; p2 text; p3 text; ghost text; foreign_path text; def jsonb; many jsonb:='[]'::jsonb; i int;
begin
  select id into owner from public.profiles order by created_at limit 1;
  select id into outlet from public.outlets limit 1;
  select id into cbrand from public.survey_brands where not is_own and active order by name limit 1;
  if owner is null or outlet is null or cbrand is null then raise exception 'SETUP: need a profile, an outlet and an active competitor brand'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
  p1:=owner||'/'||gen_random_uuid()||'.webp'; p2:=owner||'/'||gen_random_uuid()||'.webp'; p3:=owner||'/'||gen_random_uuid()||'.webp';
  ghost:=owner||'/'||gen_random_uuid()||'.webp'; foreign_path:=gen_random_uuid()||'/'||gen_random_uuid()||'.webp';
  insert into storage.objects(bucket_id,name) values('survey-images',p1),('survey-images',p2),('survey-images',p3),('survey-images',foreign_path);
  def:=jsonb_build_object('title','Pictures','elements',jsonb_build_array(jsonb_build_object('type','imagepicker','name','pack','title','Which pack?','isRequired',true,
    'choices',jsonb_build_array(jsonb_build_object('value','Red','imageLink',p1),jsonb_build_object('value','Blue','imageLink',p2),jsonb_build_object('value','Green','imageLink',p3)))));
  -- 1 a picture question with uploaded pictures publishes and is stored as a choice with the labels
  tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Pictures','definition',def))->>'template_id')::uuid;
  v1:=gen_random_uuid();
  perform public.publish_solo_survey_draft(v1,jsonb_build_object('template_id',tpl));
  if not exists(select 1 from public.survey_versions sv, jsonb_array_elements(sv.questions) q
    where sv.id=v1 and q->>'type'='choice' and q->'options'='["Red","Blue","Green"]'::jsonb) then raise exception 'CHECK 1 failed: labels not stored'; end if;
  -- 2 answering with a label is stored
  visit:=gen_random_uuid();
  perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"pack":"Blue"}'::jsonb));
  -- 3 a label that is not offered is refused
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'answers','{"pack":"Purple"}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 3 failed: unknown label accepted'; end if;
  -- 4 one option is refused
  failed:=false; begin
    tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','One','definition',jsonb_build_object('elements',jsonb_build_array(jsonb_build_object('type','imagepicker','name','a','title','A','choices',jsonb_build_array(jsonb_build_object('value','Only','imageLink',p1))))))) ->>'template_id')::uuid;
    perform public.publish_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 4 failed: one picture published'; end if;
  -- 5 nine options are refused
  for i in 1..9 loop many:=many||jsonb_build_array(jsonb_build_object('value','L'||i,'imageLink',p1)); end loop;
  failed:=false; begin
    tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Nine','definition',jsonb_build_object('elements',jsonb_build_array(jsonb_build_object('type','imagepicker','name','a','title','A','choices',many)))))->>'template_id')::uuid;
    perform public.publish_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 5 failed: nine pictures published'; end if;
  -- 6 a picture that was never uploaded is refused
  failed:=false; begin
    tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Ghost','definition',jsonb_build_object('elements',jsonb_build_array(jsonb_build_object('type','imagepicker','name','a','title','A','choices',jsonb_build_array(jsonb_build_object('value','X','imageLink',p1),jsonb_build_object('value','Y','imageLink',ghost))))))) ->>'template_id')::uuid;
    perform public.publish_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 6 failed: missing picture published'; end if;
  -- 7 a picture in someone else's folder is refused
  failed:=false; begin
    tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Foreign','definition',jsonb_build_object('elements',jsonb_build_array(jsonb_build_object('type','imagepicker','name','a','title','A','choices',jsonb_build_array(jsonb_build_object('value','X','imageLink',p1),jsonb_build_object('value','Y','imageLink',foreign_path))))))) ->>'template_id')::uuid;
    perform public.publish_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 7 failed: foreign picture published'; end if;
  raise notice 'ALL 7 CHECKS PASSED';
end
$$;
rollback;
