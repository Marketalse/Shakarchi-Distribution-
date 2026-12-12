# Database dictionary
Source: [initial migration](../../supabase/migrations/001_initial_schema.sql). This describes the checked-in draft, not a live database. Business client profile, survey types, and their relationships are open design decisions described in the [form workflows](../Product/Form-workflows.md); these entities are not present in the initial migration. FK = foreign key.

| Table | Identity and relationships | Main attributes and rules |
|---|---|---|
| profiles | id → auth.users | full_name, owner/rep, active, created_at |
| outlets | client UUID; unique server code; assigned_rep and created_by → profiles | retail name, contacts, lat/lng, address, province/area/type, customer/prospect, credit limit, payment terms days, timestamps |
| products | UUID; unique product_line + flavour | puffs, carton units, cost/wholesale/retail prices, currency (IQD default), own-brand, active; standalone SKU field absent |
| survey_brands | UUID; unique name | own-brand and active flags |
| visits | client UUID; outlet and rep FKs | check-in/out, lat/lng, outcome, note, photo_path, synced_at |
| survey_answers | client UUID; unique visit + brand | presence, facings, shelf price, out-of-stock flag, estimated weekly sales |
| orders | client UUID; unique invoice number and visit FK; outlet/rep FKs | cash/credit, due date, created_at; one order per visit |
| order_lines | client UUID; order and product FKs | sale/return, positive quantity, nonnegative unit price; signed calculated line total |
| payments | client UUID; outlet, optional visit/order and collector FKs | nonzero amount, cash/transfer, note required for negative amount, collection and sync timestamps |

Outlet 1→many visits/orders/payments; visit 1→many answers, 0→1 order and 0→many payments; order 1→many lines and 0→many payments. `outlet_balances` aggregates signed sales and net amounts collected; `overdue_invoices` reports past-due orders with positive outstanding after linked payments. Paid/partial/unpaid are derived business states to reconcile, not a status column in this draft.

RLS is enabled on all nine tables. Triggers block update/delete for orders, lines and payments. Review authenticated product cost exposure, record consistency across payment/order/visit, inactive users, assignment changes, read access to reports and the nearby-outlets function’s cross-assignment disclosure. Resolve SKU identity and payment allocation/reversal policy before importing records or using the outputs for finance.

## Verified completion — 20 November 2026

- Live/source migrations are now 001–012. Migration 012 adds owner-only client update and idempotent competitor-observation functions, preserving identity, saved coordinates, history and classification. Its live synthetic checks rolled back all fixtures.
- Client editing, published survey forms, question builder and readable survey answers are deployed via PR #31; #25 is complete.
- Current USD balances, all-time signed cash, overdue balances and due in-app reminders use existing views/ledger/RPCs via PR #32; #26 is complete. No additional finance tables or automated FX service were added.
- Capture-once GPS is deployed. #29 remains open for phone permission/accuracy and native navigation acceptance. Multi-session finance concurrency remains a pilot check.
- Separate physical catalog/competitor tables remain a proposal, not an approved replacement for the classified shared registry.

## Migration 027 — trials, returns, credit and deposits (10 December 2026, not applied)

Draft with passing disposable tests; live dry run and owner approval pending. Spec: [Returns-trials-refunds-build-prompt](Returns-trials-refunds-build-prompt.md).

- New tables, owner-read only, written only by owner RPCs (added in steps 2–4): `trials`, `trial_lines`, `return_requests`, `return_request_lines`, `credit_notes`, `credit_note_lines`, `payment_clearances`, `allocations`. Quantities are half packs, money is USD.
- `payments` gains `trial_id` and `credit_note_id` and a `deposit` entry type. A deposit has no invoice and is positive. A refund of unused credit is negative, has a note and points to exactly one source (a deposit or a credit note). Payments stay append-only; a held transfer is cleared by a `payment_clearances` row, never by editing the payment.
- `allocations` apply a deposit or credit note to an invoice. A trigger stops a source being over-used or an invoice being over-applied. A correction is a negative row with a note.
- `solo_invoice_balances` keeps its columns; `outstanding`, `overpayment` and `payment_status` now count applied credit as well as cash. With no allocations the numbers are identical (tested).
- New views: `v_customer_unused_credit` (unused and refundable credit; held transfers are not refundable), `v_customer_balance` (invoiced, collected, owed, unused credit, net), `v_trials_due` (Baghdad date), `v_trial_sell_through`.
- Tests: `supabase/tests/solo-integration.mjs` (PGlite) and the rolled-back live script `supabase/tests/027_returns_trials_refunds_check.sql`; rollback `supabase/rollbacks/027_returns_trials_refunds.sql`; live runner `Work/live-027.sh dry`.

## Migration 028 — trial functions (12 December 2026, not applied)

- `leave_trial`, `settle_trial`, `cancel_trial`: owner-only, idempotent by operation id. A trial's id is its operation id. Leaving stock creates no invoice; settlement invoices only what was kept, applies the trial's deposits and records any cash in one transaction. It never pays money out.
- `invoice_solo_order` now shares `wsd_private.create_invoice` with settlement; behaviour unchanged.
- 027 (still unapplied) gained `trial_lines.unit_cost`.
- Phone: Trial tab and "Trials due today" Home card behind `VITE_TRIALS=true`; keep it off until 027 and 028 are live. Queued trial requests are shown from the offline queue; no new local table.
- Tests: `supabase/tests/solo-integration.mjs`, `supabase/tests/028_trial_functions_check.sql`, `app/src/lib/trials.test.ts`; rollback `supabase/rollbacks/028_trial_functions.sql`; live runner `Work/live-028.sh dry`.

## Migration 029 — refunds (12 December 2026, not applied)

- `create_refund` (owner only, idempotent): up to the shop's cleared unused credit, oldest source first, one negative payment row per source, note required. Dinar refunds use the deposit's own rate and must fit within one source.
- `mark_payment_cleared`: a transfer deposit becomes refundable. `v_credit_sources` shows what is unused per deposit or credit note; a deposit securing an open trial is held.
- `v_customer_unused_credit` keeps its columns and now holds back only the unused part of held sources.
- Admin "Refunds" page behind `VITE_TRIALS=true`. Recording a refund moves no money. Step 4 note: the credit-note knock-off must subtract refunds, because `allocation_guard` caps allocations only.
- Tests: `supabase/tests/solo-integration.mjs`, `029_refunds_check.sql`; rollback `supabase/rollbacks/029_refunds.sql`; live runner `Work/live-029.sh dry` (after 028).
