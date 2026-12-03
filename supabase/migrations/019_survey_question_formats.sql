-- Migration 019: Survey Build Lab question formats. Additive and safe to re-run.
-- Adds Multiple Choice (radiogroup, 2 to 10 choices, one answer) and Scale (rating, 3/5/10 steps) to the checks;
-- Yes/No and Dropdown are unchanged. Existing surveys, versions and responses are not touched.
-- Replaces two function bodies with the same signatures (grants are kept by CREATE OR REPLACE).
begin;
create or replace function wsd_private.survey_questions(p_definition jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare el jsonb; rc integer;  result jsonb:='[]'::jsonb; seen text[]:='{}'; nm text; ttl text; t text; it text; c jsonb; req boolean;
begin
  if jsonb_typeof(p_definition->'elements') is distinct from 'array'
    or jsonb_array_length(p_definition->'elements') not between 1 and 50 then
    raise exception 'Survey needs 1 to 50 questions' using errcode='22023'; end if;
  for el in select * from jsonb_array_elements(p_definition->'elements') loop
    if jsonb_typeof(el)<>'object' then raise exception 'Invalid question' using errcode='22023'; end if;
    nm:=nullif(trim(el->>'name'),''); ttl:=nullif(trim(el->>'title'),''); t:=el->>'type';
    if nm is null or ttl is null or nm=any(seen) then
      raise exception 'Each question needs a unique name and a title' using errcode='22023'; end if;
    if el ? 'isRequired' and jsonb_typeof(el->'isRequired')<>'boolean' then
      raise exception 'Required must be true or false' using errcode='22023'; end if;
    req:=coalesce((el->>'isRequired')::boolean,false);
    seen:=array_append(seen,nm);
    if t='text' then
      it:=coalesce(nullif(el->>'inputType',''),'text');
      if it not in ('text','number','date') then raise exception 'Unsupported text input type' using errcode='22023'; end if;
      result:=result||jsonb_build_array(jsonb_build_object('id',nm,'label',ttl,'type',it,'required',req));
    elsif t='boolean' then
      result:=result||jsonb_build_array(jsonb_build_object('id',nm,'label',ttl,'type','boolean','required',req));
    elsif t='radiogroup' then
      c:=el->'choices';
      if jsonb_typeof(c) is distinct from 'array' or jsonb_array_length(c) not between 2 and 10
        or exists(select 1 from jsonb_array_elements(c) x where jsonb_typeof(x)<>'string' or length(trim(x#>>'{}'))=0)
        or (select count(distinct x#>>'{}') from jsonb_array_elements(c) x)<>jsonb_array_length(c) then
        raise exception 'Multiple choice needs 2 to 10 different, nonempty choices' using errcode='22023'; end if;
      result:=result||jsonb_build_array(jsonb_build_object('id',nm,'label',ttl,'type','choice','required',req,'options',c));
    elsif t='rating' then
      rc:=coalesce((el->>'rateCount')::integer,5);
      if rc not in (3,5,10) then raise exception 'Scale must have 3, 5 or 10 steps' using errcode='22023'; end if;
      if length(coalesce(el->>'minRateDescription',''))>40 or length(coalesce(el->>'maxRateDescription',''))>40 then
        raise exception 'Scale end labels must be 40 characters or fewer' using errcode='22023'; end if;
      result:=result||jsonb_build_array(jsonb_build_object('id',nm,'label',ttl,'type','scale','required',req,'max',rc,
        'min_label',coalesce(el->>'minRateDescription',''),'max_label',coalesce(el->>'maxRateDescription','')));
    elsif t='dropdown' then
      c:=el->'choices';
      if jsonb_typeof(c) is distinct from 'array' or jsonb_array_length(c)=0
        or exists(select 1 from jsonb_array_elements(c) x where jsonb_typeof(x)<>'string' or length(trim(x#>>'{}'))=0)
        or (select count(distinct x#>>'{}') from jsonb_array_elements(c) x)<>jsonb_array_length(c) then
        raise exception 'Dropdown needs nonempty, different choices' using errcode='22023'; end if;
      result:=result||jsonb_build_array(jsonb_build_object('id',nm,'label',ttl,'type','choice','required',req,'options',c));
    else
      raise exception 'Unsupported question type' using errcode='22023';
    end if;
  end loop;
  return result;
end;
$$;

create or replace function public.submit_solo_survey_v2(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; version public.survey_versions; tpl public.survey_templates; q jsonb; answer jsonb; answers jsonb; key text;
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
  insert into public.survey_runs(id,version_id,outlet_id,visit_id,answers,brand_id,product_id)
  values(p_operation,version.id,(p_request->>'outlet_id')::uuid,(p_request->>'visit_id')::uuid,answers,
    (p_request->>'brand_id')::uuid,(p_request->>'product_id')::uuid);
  return wsd_private.finish_operation(p_operation,jsonb_build_object('run_id',p_operation));
end;
$$;

commit;
