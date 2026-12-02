-- Check script for migration 018 (Survey Build Lab). Run it in the Supabase SQL editor AFTER applying 018.
-- It creates test data inside ONE transaction and ends with ROLLBACK, so nothing is saved.
-- Result: a NOTICE "ALL 10 CHECKS PASSED", or an error that names the failing check.
-- Needs at least one outlet and one active competitor brand. A competitor product is used when one exists (production has none yet).
begin;
do $$
declare
  owner uuid; outlet uuid; cbrand uuid; prod uuid; own_brand uuid;
  tpl uuid; v1 uuid; v2 uuid; visit uuid; run uuid; n int;
  def jsonb:='{"title":"Check","elements":[
    {"type":"text","name":"price","title":"Price","isRequired":true,"inputType":"number"},
    {"type":"boolean","name":"available","title":"Available?","isRequired":true},
    {"type":"dropdown","name":"size","title":"Size","choices":["S","L"]},
    {"type":"text","name":"seen","title":"Seen on","inputType":"date"}]}';
  failed boolean;
begin
  select id into owner from public.profiles order by created_at limit 1;
  select id into outlet from public.outlets limit 1;
  select id into cbrand from public.survey_brands where not is_own and active order by name limit 1;
  select id into prod from public.products where brand_id=cbrand and not is_own_brand and active limit 1; -- may be null until the competitor catalog is imported
  select id into own_brand from public.survey_brands where is_own limit 1;
  if owner is null or outlet is null or cbrand is null then raise exception 'SETUP: need a profile, an outlet and an active competitor brand'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);

  -- 1 save a draft (creates the survey)
  tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Check','description','d','definition',def))->>'template_id')::uuid;
  if tpl is null then raise exception 'CHECK 1 failed: draft not saved'; end if;
  -- 2 publish creates version 1
  v1:=gen_random_uuid();
  if (public.publish_solo_survey_draft(v1,jsonb_build_object('template_id',tpl))->>'version_no')::int<>1 then raise exception 'CHECK 2 failed: version 1'; end if;
  -- 3 publishing again without a draft is refused
  failed:=false; begin perform public.publish_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 3 failed: publish without draft allowed'; end if;
  -- 4 a published version cannot be changed
  failed:=false; begin update public.survey_versions set title='x' where id=v1; exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 4 failed: published version was editable'; end if;
  -- 5 editing makes a new draft; publishing makes version 2
  perform public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl,'base_version_id',v1,'title','Check','definition',def));
  v2:=gen_random_uuid();
  if (public.publish_solo_survey_draft(v2,jsonb_build_object('template_id',tpl))->>'version_no')::int<>2 then raise exception 'CHECK 5 failed: version 2'; end if;
  -- 6 answering the old version is refused (archived)
  visit:=gen_random_uuid();
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"price":5,"available":true}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 6 failed: archived version accepted'; end if;
  -- 7 a valid answer on the current version is stored with its version, competitor, product and user
  run:=gen_random_uuid();
  perform public.submit_solo_survey_v2(run,jsonb_build_object('version_id',v2,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"price":5.5,"available":true,"size":"L","seen":"2026-12-01"}'::jsonb));
  select count(*) into n from public.survey_runs where id=run and version_id=v2 and brand_id=cbrand and product_id is not distinct from prod and created_by=owner and status='submitted';
  if n<>1 then raise exception 'CHECK 7 failed: response not stored correctly'; end if;
  -- 8 a missing required answer is refused
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v2,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"available":true}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 8 failed: missing required answer accepted'; end if;
  -- 9 a choice that is not offered and a bad date are refused
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v2,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"price":5,"available":true,"size":"XL"}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 9a failed: wrong choice accepted'; end if;
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v2,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,'product_id',prod,'answers','{"price":5,"available":true,"seen":"2026-13-40"}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 9b failed: bad date accepted'; end if;
  -- 10 our own brand is refused as a survey target
  if own_brand is not null then
    failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v2,'outlet_id',outlet,'visit_id',visit,'brand_id',own_brand,'answers','{"price":5,"available":true}'::jsonb)); exception when others then failed:=true; end;
    if not failed then raise exception 'CHECK 10 failed: own brand accepted'; end if;
  end if;
  raise notice 'ALL 10 CHECKS PASSED';
end
$$;
rollback;
