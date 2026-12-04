-- 025: drop the 17 indexes that had zero scans on 4 Dec 2026 (owner decision, against the keep-all recommendation).
-- Only indexes are dropped; no table, column, row or policy changes. Each index can be recreated from the definitions below.
-- Index definitions (for the rollback):
--   create index outlets_area_idx ON public.outlets USING btree (province, area);
--   create index outlets_assigned_rep_idx ON public.outlets USING btree (assigned_rep);
--   create index payment_fx_snapshots_rate_idx ON public.payment_fx_snapshots USING btree (rate_version_id);
--   create index payments_original_receipt_idx ON public.payments USING btree (original_receipt_id) WHERE (original_receipt_id IS NOT NULL);
--   create index payments_visit_idx ON public.payments USING btree (visit_id) WHERE (visit_id IS NOT NULL);
--   create index products_product_line_idx ON public.products USING btree (product_line_id);
--   create index reminder_history_order_idx ON public.reminder_history USING btree (order_id, created_at DESC);
--   create index solo_order_lines_product_idx ON public.solo_order_lines USING btree (product_id);
--   create index solo_orders_outlet_idx ON public.solo_orders USING btree (outlet_id, submitted_at DESC);
--   create index solo_orders_rep_idx ON public.solo_orders USING btree (rep_id, submitted_at DESC);
--   create index survey_runs_brand_idx ON public.survey_runs USING btree (brand_id) WHERE (brand_id IS NOT NULL);
--   create index survey_runs_created_idx ON public.survey_runs USING btree (created_at DESC);
--   create index survey_runs_outlet_created_idx ON public.survey_runs USING btree (outlet_id, created_at DESC);
--   create index survey_runs_product_idx ON public.survey_runs USING btree (product_id) WHERE (product_id IS NOT NULL);
--   create index survey_runs_version_idx ON public.survey_runs USING btree (version_id);
--   create index survey_runs_visit_idx ON public.survey_runs USING btree (visit_id);
--   create index visits_rep_idx ON public.visits USING btree (rep_id, checked_in_at DESC);
begin;
drop index if exists public.outlets_area_idx;
drop index if exists public.outlets_assigned_rep_idx;
drop index if exists public.payment_fx_snapshots_rate_idx;
drop index if exists public.payments_original_receipt_idx;
drop index if exists public.payments_visit_idx;
drop index if exists public.products_product_line_idx;
drop index if exists public.reminder_history_order_idx;
drop index if exists public.solo_order_lines_product_idx;
drop index if exists public.solo_orders_outlet_idx;
drop index if exists public.solo_orders_rep_idx;
drop index if exists public.survey_runs_brand_idx;
drop index if exists public.survey_runs_created_idx;
drop index if exists public.survey_runs_outlet_created_idx;
drop index if exists public.survey_runs_product_idx;
drop index if exists public.survey_runs_version_idx;
drop index if exists public.survey_runs_visit_idx;
drop index if exists public.visits_rep_idx;
commit;
