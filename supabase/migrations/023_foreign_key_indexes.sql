-- Migration 023: indexes on foreign-key and date columns that had none (speed only).
-- Additive and safe to re-run: no table, column, row, function or policy changes. Each index is small at today's size.
-- Survey responses grow fastest (the shelf check saves one row per flavor), so they get the most.
begin;
create index if not exists survey_runs_outlet_created_idx on public.survey_runs (outlet_id, created_at desc);
create index if not exists survey_runs_created_idx on public.survey_runs (created_at desc);
create index if not exists survey_runs_version_idx on public.survey_runs (version_id);
create index if not exists survey_runs_brand_idx on public.survey_runs (brand_id) where brand_id is not null;
create index if not exists survey_runs_product_idx on public.survey_runs (product_id) where product_id is not null;
create index if not exists survey_runs_visit_idx on public.survey_runs (visit_id);
create index if not exists products_brand_idx on public.products (brand_id);
create index if not exists products_product_line_idx on public.products (product_line_id);
create index if not exists payments_visit_idx on public.payments (visit_id) where visit_id is not null;
create index if not exists payments_original_receipt_idx on public.payments (original_receipt_id) where original_receipt_id is not null;
create index if not exists reminder_history_order_idx on public.reminder_history (order_id, created_at desc);
create index if not exists solo_orders_rep_idx on public.solo_orders (rep_id, submitted_at desc);
create index if not exists solo_order_lines_product_idx on public.solo_order_lines (product_id);
create index if not exists payment_fx_snapshots_rate_idx on public.payment_fx_snapshots (rate_version_id);
commit;
