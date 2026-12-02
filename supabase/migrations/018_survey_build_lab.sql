-- Survey Build Lab: draft, publish and archive for survey definitions kept as SurveyJS JSON.
-- Additive only: new tables, nullable columns and new functions. Existing functions, data, triggers
-- and policies are untouched. survey_runs already links outlet, competitor brand and product, and the
-- existing trigger survey_run_competitor already refuses a non-competitor brand or a product that does
-- not belong to that competitor; the new submit function relies on it. market_observations is NOT written
-- here (the owner-approved price-ledger design keeps competitor prices out of the legacy table).
begin;
set local lock_timeout='5s';

-- The identity of a survey. Versions point to it; it can be archived (hidden from phones).
create table public.survey_templates(
  id uuid primary key,
  title text not null check(length(trim(title))>0),
  description text,
  status text not null default 'active' check(status in ('active','archived')),
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The only mutable survey table: one working draft per survey. Published versions stay immutable.
create table public.survey_drafts(
  id uuid primary key,
  template_id uuid not null unique references public.survey_templates(id),
  base_version_id uuid references public.survey_versions(id),
  title text not null check(length(trim(title))>0),
  description text,
  definition jsonb not null check(jsonb_typeof(definition)='object'),
  updated_at timestamptz not null default now()
);

-- Published versions (append-only trigger already blocks UPDATE and DELETE). New nullable columns only.
-- "Archived" is derived: a version is archived when a newer version of its survey exists or the survey is archived.
alter table public.survey_versions
  add column template_id uuid references public.survey_templates(id),
  add column version_no integer check(version_no>0),
  add column description text,
  add column definition jsonb check(definition is null or jsonb_typeof(definition)='object'),
  add constraint survey_versions_template_shape check((template_id is null)=(version_no is null));
create unique index survey_versions_template_no_key on public.survey_versions(template_id,version_no) where template_id is not null;

alter table public.survey_runs
  add column created_by uuid default auth.uid() references public.profiles(id),
  add column status text not null default 'submitted' check(status in ('submitted'));

alter table public.survey_templates enable row level security;
alter table public.survey_drafts enable row level security;
create policy solo_read on public.survey_templates for select to authenticated using((select wsd_private.is_solo_owner()));
create policy solo_read on public.survey_drafts for select to authenticated using((select wsd_private.is_solo_owner()));
revoke all on public.survey_templates,public.survey_drafts from public,anon,authenticated;
grant select on public.survey_templates,public.survey_drafts to authenticated;

-- Validate a SurveyJS definition (supported types only) and derive the flat question list that existing
-- screens and the answer checks use: {id,label,type text|number|date|boolean|choice,required,options?}.
create function wsd_private.survey_questions(p_definition jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare el jsonb; result jsonb:='[]'::jsonb; seen text[]:='{}'; nm text; ttl text; t text; it text; c jsonb; req boolean;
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
revoke all on function wsd_private.survey_questions(jsonb) from public,anon,authenticated;

-- Create a survey or update its draft. Works on drafts only; nothing published changes.
create function public.save_solo_survey_draft(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; tpl public.survey_templates; tid uuid; ttl text; descr text; def jsonb; base uuid;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','save_survey_draft','payload',p_request));
  if prior is not null then return prior; end if;
  ttl:=nullif(trim(p_request->>'title'),''); descr:=nullif(trim(p_request->>'description'),''); def:=p_request->'definition';
  if ttl is null or jsonb_typeof(def) is distinct from 'object' or jsonb_typeof(def->'elements') is distinct from 'array'
    or jsonb_array_length(def->'elements')>50 then
    raise exception 'A title and at most 50 questions are required' using errcode='22023'; end if;
  tid:=coalesce((p_request->>'template_id')::uuid,p_operation);
  base:=(p_request->>'base_version_id')::uuid;
  if base is not null and not exists(select 1 from public.survey_versions where id=base and template_id=tid) then
    raise exception 'Base version does not belong to this survey' using errcode='22023'; end if;
  select * into tpl from public.survey_templates where id=tid for update;
  if not found then
    insert into public.survey_templates(id,title,description) values(tid,ttl,descr);
  else
    if tpl.status<>'active' then raise exception 'Archived surveys cannot be edited' using errcode='22023'; end if;
    update public.survey_templates set title=ttl,description=descr,updated_at=now() where id=tid;
  end if;
  insert into public.survey_drafts(id,template_id,base_version_id,title,description,definition)
  values(p_operation,tid,base,ttl,descr,def)
  on conflict (template_id) do update set title=excluded.title,description=excluded.description,
    definition=excluded.definition,base_version_id=coalesce(excluded.base_version_id,public.survey_drafts.base_version_id),updated_at=now();
  return wsd_private.finish_operation(p_operation,jsonb_build_object('template_id',tid));
end;
$$;

-- Publish the draft as the next immutable version. The previous version becomes archived (derived).
create function public.publish_solo_survey_draft(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; tpl public.survey_templates; draft public.survey_drafts; q jsonb; n integer;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','publish_survey_draft','payload',p_request));
  if prior is not null then return prior; end if;
  select * into tpl from public.survey_templates where id=(p_request->>'template_id')::uuid for update;
  if not found then raise exception 'Survey not found' using errcode='22023'; end if;
  if tpl.status<>'active' then raise exception 'Archived surveys cannot be published' using errcode='22023'; end if;
  select * into draft from public.survey_drafts where template_id=tpl.id for update;
  if not found then raise exception 'There is no draft to publish' using errcode='22023'; end if;
  q:=wsd_private.survey_questions(draft.definition);
  select coalesce(max(version_no),0)+1 into n from public.survey_versions where template_id=tpl.id;
  insert into public.survey_versions(id,title,questions,template_id,version_no,description,definition)
  values(p_operation,draft.title,q,tpl.id,n,draft.description,draft.definition);
  delete from public.survey_drafts where id=draft.id;
  return wsd_private.finish_operation(p_operation,jsonb_build_object('version_id',p_operation,'version_no',n,'template_id',tpl.id));
end;
$$;

-- Archive (hide from phones) or restore a survey. Versions and responses are never touched.
create function public.archive_solo_survey(p_operation uuid,p_request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare prior jsonb; archived boolean;
begin
  prior:=wsd_private.begin_operation(p_operation,jsonb_build_object('action','archive_survey','payload',p_request));
  if prior is not null then return prior; end if;
  if jsonb_typeof(p_request->'archived') is distinct from 'boolean' then
    raise exception 'archived must be true or false' using errcode='22023'; end if;
  archived:=(p_request->>'archived')::boolean;
  update public.survey_templates set status=case when archived then 'archived' else 'active' end,updated_at=now()
  where id=(p_request->>'template_id')::uuid;
  if not found then raise exception 'Survey not found' using errcode='22023'; end if;
  return wsd_private.finish_operation(p_operation,jsonb_build_object('template_id',p_request->>'template_id','archived',archived));
end;
$$;

-- Answer the latest published version of an active survey. The existing survey_run_competitor trigger
-- checks the competitor brand and product; the visit rules are the same as the existing submit function.
create function public.submit_solo_survey_v2(p_operation uuid,p_request jsonb) returns jsonb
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

revoke all on function public.save_solo_survey_draft(uuid,jsonb),public.publish_solo_survey_draft(uuid,jsonb),
  public.archive_solo_survey(uuid,jsonb),public.submit_solo_survey_v2(uuid,jsonb) from public,anon;
grant execute on function public.save_solo_survey_draft(uuid,jsonb),public.publish_solo_survey_draft(uuid,jsonb),
  public.archive_solo_survey(uuid,jsonb),public.submit_solo_survey_v2(uuid,jsonb) to authenticated;

notify pgrst,'reload schema';
commit;
