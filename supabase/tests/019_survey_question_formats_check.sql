-- Check script for migration 019 (Multiple Choice and Scale). Run AFTER applying 019. Everything is rolled back.
-- Result: a NOTICE "ALL 8 CHECKS PASSED", or an error naming the failing check.
begin;
do $$
declare
  owner uuid; outlet uuid; cbrand uuid; tpl uuid; v1 uuid; visit uuid; failed boolean;
  def jsonb:='{"title":"Formats","elements":[
    {"type":"radiogroup","name":"size","title":"Pack size","isRequired":true,"choices":["Small","Medium","Large"]},
    {"type":"rating","name":"visibility","title":"Shelf visibility","isRequired":true,"rateCount":5,"minRateDescription":"Poor","maxRateDescription":"Great"},
    {"type":"boolean","name":"promo","title":"Promotion?","isRequired":true},
    {"type":"dropdown","name":"flavour","title":"Flavour","choices":["Mint","Berry"]}]}';
  function_ok boolean;
begin
  select id into owner from public.profiles order by created_at limit 1;
  select id into outlet from public.outlets limit 1;
  select id into cbrand from public.survey_brands where not is_own and active order by name limit 1;
  if owner is null or outlet is null or cbrand is null then raise exception 'SETUP: need a profile, an outlet and an active competitor brand'; end if;
  perform set_config('request.jwt.claim.sub',owner::text,true);
  perform set_config('request.jwt.claims',json_build_object('sub',owner,'role','authenticated')::text,true);

  -- 1 a survey using the new formats saves and publishes
  tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Formats','definition',def))->>'template_id')::uuid;
  v1:=gen_random_uuid();
  perform public.publish_solo_survey_draft(v1,jsonb_build_object('template_id',tpl));
  -- 2 the stored question list has the scale with its range and labels
  if not exists(select 1 from public.survey_versions sv, jsonb_array_elements(sv.questions) q
    where sv.id=v1 and q->>'type'='scale' and (q->>'max')::int=5 and q->>'max_label'='Great') then raise exception 'CHECK 2 failed: scale not stored'; end if;
  -- 3 a valid answer is stored
  visit:=gen_random_uuid();
  perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,
    'answers','{"size":"Medium","visibility":4,"promo":true}'::jsonb));
  -- 4 scale out of range refused
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,
    'answers','{"size":"Medium","visibility":6,"promo":true}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 4 failed: scale 6 of 5 accepted'; end if;
  -- 5 scale decimal / text refused
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,
    'answers','{"size":"Medium","visibility":2.5,"promo":true}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 5 failed: decimal scale accepted'; end if;
  -- 6 a multiple choice answer that is not offered is refused
  failed:=false; begin perform public.submit_solo_survey_v2(gen_random_uuid(),jsonb_build_object('version_id',v1,'outlet_id',outlet,'visit_id',visit,'brand_id',cbrand,
    'answers','{"size":"Huge","visibility":3,"promo":true}'::jsonb)); exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 6 failed: unknown choice accepted'; end if;
  -- 7 a scale with 7 steps is refused at save-and-publish time
  failed:=false; begin
    tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Bad','definition','{"elements":[{"type":"rating","name":"r","title":"R","rateCount":7}]}'::jsonb))->>'template_id')::uuid;
    perform public.publish_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 7 failed: 7-step scale published'; end if;
  -- 8 multiple choice with one choice is refused
  failed:=false; begin
    tpl:=(public.save_solo_survey_draft(gen_random_uuid(),jsonb_build_object('title','Bad2','definition','{"elements":[{"type":"radiogroup","name":"r","title":"R","choices":["Only"]}]}'::jsonb))->>'template_id')::uuid;
    perform public.publish_solo_survey_draft(gen_random_uuid(),jsonb_build_object('template_id',tpl));
  exception when others then failed:=true; end;
  if not failed then raise exception 'CHECK 8 failed: one-choice question published'; end if;
  raise notice 'ALL 8 CHECKS PASSED';
end
$$;
rollback;
