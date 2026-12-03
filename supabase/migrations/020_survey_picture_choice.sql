-- Migration 020: Survey Build Lab Picture choice. Additive and safe to re-run.
-- New private bucket survey-images (owner only, WebP up to 512 KB, files are never changed or deleted).
-- Replaces the survey check function so a Picture choice question (SurveyJS imagepicker, 2 to 8 labelled pictures)
-- is accepted when every picture is an uploaded file in the owner's folder. Answers stay as the label text.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('survey-images','survey-images',false,524288,array['image/webp'])
 on conflict (id) do nothing;
drop policy if exists survey_image_read on storage.objects;
create policy survey_image_read on storage.objects for select to authenticated
 using(bucket_id='survey-images' and wsd_private.is_solo_owner() and split_part(name,'/',1)=auth.uid()::text);
drop policy if exists survey_image_add on storage.objects;
create policy survey_image_add on storage.objects for insert to authenticated
 with check(bucket_id='survey-images' and wsd_private.is_solo_owner() and split_part(name,'/',1)=auth.uid()::text
 and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$');
-- No update or delete policy: pictures are permanent so published versions and old responses stay correct.
create or replace function wsd_private.survey_questions(p_definition jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare el jsonb; rc integer; img text;  result jsonb:='[]'::jsonb; seen text[]:='{}'; nm text; ttl text; t text; it text; c jsonb; req boolean;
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
    elsif t='imagepicker' then
      c:=el->'choices';
      if jsonb_typeof(c) is distinct from 'array' or jsonb_array_length(c) not between 2 and 8
        or exists(select 1 from jsonb_array_elements(c) x where jsonb_typeof(x)<>'object'
          or jsonb_typeof(x->'value')<>'string' or length(trim(x->>'value'))=0 or length(x->>'value')>60)
        or (select count(distinct x->>'value') from jsonb_array_elements(c) x)<>jsonb_array_length(c) then
        raise exception 'Picture choice needs 2 to 8 different labels' using errcode='22023'; end if;
      for img in select x->>'imageLink' from jsonb_array_elements(c) x loop
        if img is null or img !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
          or split_part(img,'/',1)<>auth.uid()::text
          or not exists(select 1 from storage.objects where bucket_id='survey-images' and name=img) then
          raise exception 'Every picture choice needs an uploaded picture' using errcode='22023'; end if;
      end loop;
      result:=result||jsonb_build_array(jsonb_build_object('id',nm,'label',ttl,'type','choice','required',req,
        'options',(select jsonb_agg(x->>'value') from jsonb_array_elements(c) x)));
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

commit;
