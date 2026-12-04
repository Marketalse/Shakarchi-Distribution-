-- 022: optional shelf photo on a survey response (issue #10). Additive only.
-- Reuses the private bucket market-surveys (5 MB, JPEG/PNG/WebP, a user writes only to their own folder).
-- A response stores the file path; the path must be <user id>/<response id>, and the file must exist when the response is saved.
begin;

alter table public.survey_runs add column photo_path text;
alter table public.survey_runs add constraint survey_runs_photo_path_check
  check (photo_path is null or right(photo_path,37)='/'||id::text);

-- The owner can open photos that a survey response points to; a referenced photo cannot be deleted.
alter policy market_photo_read on storage.objects using (bucket_id='market-surveys' and (
  (storage.foldername(name))[1]=auth.uid()::text
  or exists(select 1 from public.market_observations where photo_path=name)
  or exists(select 1 from public.survey_runs where photo_path=name)));
alter policy market_photo_delete on storage.objects using (bucket_id='market-surveys' and (storage.foldername(name))[1]=auth.uid()::text
  and not exists(select 1 from public.market_observations where photo_path=name)
  and not exists(select 1 from public.survey_runs where photo_path=name));

create or replace function public.submit_solo_survey_v2(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare photo text; prior jsonb; version public.survey_versions; tpl public.survey_templates; q jsonb; answer jsonb; answers jsonb; key text;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','survey_run_v2','payload',p_request));
  if prior is not null then return prior; end if;
  select * into version from public.survey_versions where id=(p_request->>'version_id')::uuid;
  if not found or version.template_id is null then raise exception 'Choose a published survey' using errcode='22023'; end if;
  select * into tpl from public.survey_templates where id=version.template_id;
  if tpl.status<>'active' or version.version_no<>(select max(version_no) from public.survey_versions where template_id=tpl.id) then
    raise exception 'This survey version is archived. Reload the survey.' using errcode='22023'; end if;
  perform public.start_solo_visit((p_request->>'visit_id')::uuid,(p_request->>'outlet_id')::uuid,'survey');
  answers:=p_request->'answers';
  if jsonb_typeof(answers) is distinct from 'object' then raise exception 'Answer object required' using errcode='22023'; end if;
  for key in select jsonb_object_keys(answers) loop
    if not exists(select 1 from jsonb_array_elements(version.questions) x where x->>'id'=key) then
      raise exception 'Unknown question' using errcode='22023'; end if;
  end loop;
  for q in select * from jsonb_array_elements(version.questions) loop
    answer:=answers->(q->>'id');
    if answer is null or answer='null'::jsonb or answer='""'::jsonb then
      if (q->>'required')::boolean then raise exception 'Required answer missing' using errcode='22023'; end if;
      continue;
    end if;
    if (q->>'type'='text' and jsonb_typeof(answer)<>'string')
      or (q->>'type'='number' and jsonb_typeof(answer)<>'number')
      or (q->>'type'='boolean' and jsonb_typeof(answer)<>'boolean')
      or (q->>'type'='scale' and (jsonb_typeof(answer)<>'number' or (answer#>>'{}')!~'^\d+$' or (answer#>>'{}')::integer not between 1 and (q->>'max')::integer))
      or (q->>'type'='choice' and not (q->'options' @> jsonb_build_array(answer)))
      or (q->>'type'='date' and (jsonb_typeof(answer)<>'string' or (answer#>>'{}')!~'^\d{4}-\d{2}-\d{2}$')) then
      raise exception 'Invalid answer type or choice' using errcode='22023'; end if;
    if q->>'type'='date' then
      begin perform (answer#>>'{}')::date;
      exception when others then raise exception 'Invalid date' using errcode='22023'; end;
    end if;
  end loop;
  -- Optional shelf photo: the file must already be uploaded to the private bucket, in this user's folder, named after this response.
  photo:=nullif(p_request->>'photo_path','');
  if photo is not null then
    if photo<>auth.uid()::text||'/'||p_operation::text then raise exception 'Invalid photo' using errcode='22023'; end if;
    if not exists(select 1 from storage.objects where bucket_id='market-surveys' and name=photo) then
      raise exception 'Photo is not uploaded yet' using errcode='55000'; end if;
  end if;
  insert into public.survey_runs(id,version_id,outlet_id,visit_id,answers,brand_id,product_id,photo_path)
  values(p_operation,version.id,(p_request->>'outlet_id')::uuid,(p_request->>'visit_id')::uuid,answers,
    (p_request->>'brand_id')::uuid,(p_request->>'product_id')::uuid,photo);
  return wsd_private.finish_operation(p_operation,jsonb_build_object('run_id',p_operation));
end;
$$;

commit;
