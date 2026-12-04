-- Check script for migration 024 (duplicate shelf answers). Run AFTER applying 024. Everything is rolled back.
-- Result: NOTICE "ALL 5 CHECKS PASSED", or an error naming the failing check.
begin;
do $$
declare owner uuid; outlet uuid; cbrand uuid; prod uuid; tpl uuid; v1 uuid; visit uuid; visit2 uuid; r1 uuid; r2 uuid; res jsonb; n int;
begin
  select id into owner from public.profiles order by created_at limit 1;
  select id into outlet from public.outlets limit 1;
  select b.id,(select p.id from public.products p where p.brand_id=b.id limit 1) into cbrand,prod
    from public.survey_brands b where not b.is_own and b.active and exists(select 1 from public.products p where p.brand_id=b.id) order by b.name limit 1;
  if owner is null or outlet is null or prod is null then raise exception 'SETUP: need a profile, an outlet and a competitor product'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);
  tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Dup check','definition',
    jsonb_build_object('elements',jsonb_build_array(jsonb_build_object('type','text','name','note','title','Note')))))->>'template_id')::uuid;
  v1:=gen_random_uuid(); perform public.publish_solo_survey_draft(v1,jsonb_build_object('template_id',tpl));
  visit:=gen_random_uuid(); visit2:=gen_random_uuid(); r1:=gen_random_uuid(); r2:=gen_random_uuid();
  -- 1 the first answer for a product is saved
  perform public.submit_solo_survey_v2(r1,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"note":"a"}'::jsonb));
  if (select count(*) from public.survey_runs where id=r1)<>1 then raise exception 'CHECK 1 failed: first answer not saved'; end if;
  -- 2 the identical answer sent again under a new id returns the first response and saves nothing new
  res:=public.submit_solo_survey_v2(r2,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"note":"a"}'::jsonb));
  if (select count(*) from public.survey_runs where visit_id=visit and product_id=prod)<>1 then raise exception 'CHECK 2 failed: duplicate saved'; end if;
  if (res->>'run_id')::uuid is distinct from r1 then raise exception 'CHECK 3 failed: duplicate did not return the first response'; end if;
  -- 4 a different answer in the same visit (a correction) is still saved
  r2:=gen_random_uuid();
  perform public.submit_solo_survey_v2(r2,jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"note":"b"}'::jsonb));
  select count(*) into n from public.survey_runs where visit_id=visit and product_id=prod;
  if n<>2 then raise exception 'CHECK 4 failed: correction not saved (rows=%)',n; end if;
  -- 5 the same answer in a different visit is saved
  perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit2,'brand_id',cbrand,'product_id',prod,'answers','{"note":"a"}'::jsonb));
  if (select count(*) from public.survey_runs where visit_id=visit2 and product_id=prod)<>1 then raise exception 'CHECK 5 failed: same answer in another visit not saved'; end if;
  raise notice 'ALL 5 CHECKS PASSED';
end
$$;
rollback;
