-- Check script for migration 023. Run AFTER applying it. Read-only.
-- Result: NOTICE "ALL 14 INDEXES PRESENT AND VALID", or an error naming the missing index.
do $$
declare n text; missing text:=''; names text[]:=array['survey_runs_outlet_created_idx','survey_runs_created_idx','survey_runs_version_idx',
 'survey_runs_brand_idx','survey_runs_product_idx','survey_runs_visit_idx','products_brand_idx','products_product_line_idx','payments_visit_idx',
 'payments_original_receipt_idx','reminder_history_order_idx','solo_orders_rep_idx','solo_order_lines_product_idx','payment_fx_snapshots_rate_idx'];
begin
  foreach n in array names loop
    if not exists(select 1 from pg_class c join pg_index i on i.indexrelid=c.oid join pg_namespace s on s.oid=c.relnamespace
      where s.nspname='public' and c.relname=n and i.indisvalid) then missing:=missing||' '||n; end if;
  end loop;
  if missing<>'' then raise exception 'Missing or invalid:%',missing; end if;
  raise notice 'ALL 14 INDEXES PRESENT AND VALID';
end $$;
