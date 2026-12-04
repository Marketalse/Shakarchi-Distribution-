-- Check script for migration 025. Run AFTER applying it. Read-only.
-- Result: NOTICE "ALL 17 INDEXES GONE", or an error.
do $$
declare gone text[]:=array['outlets_area_idx','outlets_assigned_rep_idx','payment_fx_snapshots_rate_idx','payments_original_receipt_idx','payments_visit_idx','products_product_line_idx','reminder_history_order_idx','solo_order_lines_product_idx','solo_orders_outlet_idx','solo_orders_rep_idx','survey_runs_brand_idx','survey_runs_created_idx','survey_runs_outlet_created_idx','survey_runs_product_idx','survey_runs_version_idx','survey_runs_visit_idx','visits_rep_idx']; n int; remaining int;
begin
  select count(*) into n from pg_indexes where schemaname='public' and indexname=any(gone);
  if n<>0 then raise exception '% of the 17 indexes still exist',n; end if;
  select count(*) into remaining from pg_indexes where schemaname='public';
  raise notice 'ALL 17 INDEXES GONE, % REMAIN',remaining;
end $$;
