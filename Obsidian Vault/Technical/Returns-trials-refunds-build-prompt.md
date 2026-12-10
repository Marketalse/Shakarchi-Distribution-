# Returns, Trials and Refunds: build prompt (adapted to our schema)

Owner exception, 10 Dec 2026: this feature is in scope despite the enhancement-only phase because it is necessary for the app. Rewritten from the generic prompt so it fits migrations 001–026, the solo-owner access model, USD with a manual IQD rate, and the offline command queue. Nothing here is built yet. Step 1 starts only after the owner confirms the "Decisions to confirm" list.

## How to work (anti-slop rules, apply to every step)

1. Reuse before writing. Use `wsd_private.begin_operation`/`finish_operation`, `forbid_change()`, `wsd_private.is_solo_owner()`, `wsd_private.refresh_reminder`, `resolve_manual_rate`, `payment_fx_snapshots`, `post_solo_collection`'s receipt logic, `sendCommand`, `lib/money.ts`, the i18n file, and the existing admin list/CSV patterns (`AdminAwaiting.tsx`). Do not add a second way to do something that already has one.
2. No new dependency, no generic "ledger/engine/service" layer, no config for fixed values, no helper used once. If code is not needed by a test or a screen in this build, do not write it.
3. One migration (027) and one rollback file. Additive only: never edit applied migrations; do not touch the duplicate 025 files.
4. Every RPC has the same shape as the others: `(p_operation uuid, p_request jsonb) returns jsonb`, security definer, `search_path=''`, `begin_operation` first, `finish_operation` last, `revoke ... from public, anon`, `grant ... to authenticated`.
5. Money rows are append-only (`forbid_change` trigger). A correction is a new negative row with a required note. Nothing is updated or deleted.
6. The database calculates, the app only reads. The phone may show a labelled preview (one pure function in `lib/`), but the stored result comes from the RPC.
7. Plan, then wait. Before each step, post a short plan (files, tables, tests). Write code only after the owner says OK. A step is done only when its tests ran and passed on the PGlite harness and the owner tried it on a phone. Never write test rows to live data; rehearse on a disposable database or a rolled-back transaction, as for 021.
8. Per `Project/AGENTS.md`: link a GitHub issue per step, use a branch, record acceptance evidence, request owner review for finance/access/sync/data-model changes, and update the Delivery Tracker. Commit locally on `local/integration`; no per-step push; one combined release PR later.
9. After each step, update the matching Notion hub task and add a line to its Updates log, and update the Obsidian vault notes (`Database.md`, this note).

## Business flows (unchanged from the owner's brief)

- **A. Trial (sale-or-return).** Leave half packs with a shop for 4 days. No invoice, no revenue. At settlement invoice only the kept half packs, apply any deposit, then collect the rest. Sealed returned half packs can start a new trial at another shop.
- **B. Return of invoiced goods.** Log a request, owner approves and issues a credit note. The credit note is knocked off the shop's open invoices first, oldest first. Anything left is unused credit.
- **C. Customer refund.** Cash or transfer back to a shop, only up to the shop's unused credit.

## What our schema already gives us (do not rebuild)

| Need | Already exists | Use it like this |
|---|---|---|
| Who can write | One owner, `wsd_private.is_solo_owner()`. All tables are owner-only; writes go through RPCs | New tables: owner-only read, no direct write grants, writes only in RPCs. No rep/admin role split in this build |
| Idempotent offline writes | `wsd_private.operations` via `begin_operation`; phone queue `commands.ts` with a `supported` RPC list | Operation id = the new row's id. Add each new RPC name to `supported` in `commands.ts` |
| Currency | USD canonical; IQD only as settlement evidence in `payment_fx_snapshots`; `resolve_manual_rate` rejects stale/expired rates | Store USD. Deposits and refunds paid in IQD get a snapshot with the current rate. A refund of an IQD deposit reuses that deposit's snapshot rate so the USD returned equals the USD received |
| Quantity unit | Half packs (contract 2): `quantity` in half packs, `unit_price` per half pack from `selling_price * items_per_half_pack`, locked in `product_snapshot` | `trial_lines` use the same unit and the same price lock as `submit_solo_order` |
| Payments | `payments` has `entry_type` (`legacy`,`receipt`,`refund`,`reversal`), `original_receipt_id`, `operation_id`, signed `amount`, method `cash`/`transfer` | Extend `entry_type` with `deposit`; add nullable `trial_id`; add `cleared boolean`. Do not create a second payments table |
| Refund of an invoice receipt | `post_solo_collection` kind `refund` | Leave as is. New `create_refund` covers refunds of unused credit (deposit or credit note), not of invoice receipts |
| Invoice creation | `invoice_solo_order` inserts `orders` + `order_lines` + `refresh_reminder` | Move that insert into one `wsd_private.create_invoice(...)` helper used by both `invoice_solo_order` and `settle_trial`; prove with tests that `invoice_solo_order` behaves exactly as before |
| Invoice terms | Cash due today, or credit 4 to 10 days (016) | `settle_trial` takes the same `terms_days` and the same check |
| Balance view | `solo_invoice_balances` = total, collected (cash), outstanding | Keep `collected` as cash only. Append column `applied` (allocations) and make `outstanding = total - collected - applied`. Finance-view change: owner review plus regression of existing reports |
| Admin patterns | `AdminAwaiting.tsx` queue, CSV export on Customers/Invoices/Collections | Copy that pattern for the trials board, returns queue and statement |
| Test harness | `supabase/tests/solo-integration.mjs` (PGlite) plus `NNN_*_check.sql` files and `supabase/rollbacks/` | Add `027_returns_trials_refunds_check.sql`, extend the harness, add `027` rollback |
| Language | `app/src/i18n/en.ts` single file; RTL must not break | All new text goes there; check each screen in RTL |

## Cut from the generic prompt (not in this build)

- Rep vs admin role split and rep-scoped RLS (we have one owner). Re-add when a second user exists.
- Stock locations and van stock. We have no stock tables, and van stock is out of scope. Trial quantities live only in `trial_lines`; the pass-on limit is the parent trial's returned-sealed units, not a van balance. "Good units back to stock, defects to damaged stock" becomes a note on the credit note.
- Write-offs and the cash-only outlet flag (a separate feature; not required by flows A–C).
- Promo free-unit take-back (no promo concept exists in the schema).
- Journal tables. There is no general ledger (accounting expansion is a later phase). The four journal mappings stay as comments on the views for a future export.
- Return request status `received` and a separate approve step: one owner, so `requested -> credited` or `rejected`.
- Cheque method (see decisions). `cleared` applies to `transfer`.
- Routes, predictions, van optimisation.

## Data model (migration 027)

All tables: client-generated uuid primary key (= operation id), `created_by uuid default auth.uid()`, `created_at`, owner-only select, `forbid_change` on update/delete except where a single allowed status move is stated. Quantities are half packs. Money is USD `numeric(14,2)`.

- `trials`: `outlet_id`, `visit_id` nullable, `status` (`open`,`settled`,`cancelled`), `start_date`, `due_date` (default start + 4 days, Baghdad date), `parent_trial_id` nullable, `settled_order_id` nullable (the invoice), `note`. Only move: `open -> settled|cancelled`.
- `trial_lines`: `trial_id`, `product_id`, `qty_left`, `unit_price`, `product_snapshot`, `qty_kept`, `qty_returned_sealed`. Kept and returned are written once at settlement; `qty_kept + qty_returned_sealed = qty_left` enforced by check.
- `payments`: add `trial_id uuid`, `cleared boolean not null default true`, allow `entry_type='deposit'`. A deposit has `order_id` null. A deposit by transfer is stored with `cleared=false` until marked cleared by an append-only `payment_clearances` row (or a single allowed `false -> true` move; choose the smaller in the plan).
- `allocations`: `source_kind` (`deposit`,`credit_note`), `source_id`, `order_id` (invoice), `amount > 0`. Trigger: the sum per source never exceeds the source amount; the sum per invoice never exceeds its total minus cash collected.
- `return_requests`: `outlet_id`, `visit_id` nullable, `order_id` (the invoice), `reason` (`defect`,`expired`,`unsold`,`wrong_item`), `photo_path`, `status` (`requested`,`rejected`,`credited`). Only moves from `requested`.
- `return_request_lines`: `product_id`, `qty`, `opened boolean`.
- `credit_notes` (one per return request) and `credit_note_lines`: amount computed in the RPC from the invoice line prices. A defect is replaced unit for unit: the line is marked `replace` and creates no credit.
- Views: `v_customer_unused_credit` (cleared deposits + credit notes − allocations − refunds), `v_customer_balance` (per outlet: invoices − cash − applied − unused credit adjustments, defined in the plan with hand-worked numbers), `v_trials_due` (open trials with `due_date <= today` in Asia/Baghdad), `v_trial_sell_through` (kept / left per flavour and per outlet).
- Credit and refund are tied to the outlet, not to a single invoice, except where `allocations` apply them.

## Functions

- `leave_trial(p_operation, p_request)`: lines from the current catalog with locked prices, optional deposit `{amount, method, iqd?}`. Creates trial, lines, and the deposit payment (with FX snapshot when paid in IQD). If `parent_trial_id` is given: the lines must not exceed that parent's returned-sealed units not yet passed on.
- `settle_trial(p_operation, p_request)`: one transaction. Validate `kept + returned = left` per line. Create the invoice for kept units with `create_invoice`. Apply the trial's deposits through `allocations`. Take `collect {amount, method}` as a receipt (same as the cash box on `issue_solo_invoice_v2`), capped by the outstanding. Set the trial `settled` and `settled_order_id`. If the deposit exceeds the invoice, the excess simply stays as unused credit; settlement never moves money out. Return `invoice_total`, `deposit_applied`, `collect_due`, `unused_credit`.
- `submit_return_request(p_operation, p_request)`: checks 7-day window (Baghdad date from the invoice date, waived for `defect`), opened packs refused unless `defect`, quantity ≤ invoiced minus previously returned. The phone runs the same checks for fast feedback; the database is the authority.
- `issue_credit_note(p_operation, p_request)`: owner only. Builds the note, sets the request `credited`, allocates to the oldest open invoices first, remainder is unused credit.
- `create_refund(p_operation, p_request)`: owner only. Amount ≤ unused credit. If the source was an uncleared transfer, the refund row is written with `cleared=false` and the unused credit does not count it as paid out until cleared. Method `cash`/`transfer`; IQD cash refund uses the current manual rate (or the deposit's own rate, see model). Needs a note and, from the phone, a photo path.
- `mark_payment_cleared(p_operation, p_request)`: owner only.

## Screens

Mobile (inside the existing visit flow in `VisitWorkspace.tsx`, offline-first, taps and defaults):

1. Leave trial: product tiles and quantity steppers, optional deposit (amount, cash/transfer), Save. Due date shows +4 days with no typing.
2. Settle trial: shows when a trial at this client is due. One stepper per product: kept (returned is calculated). Shows the preview (invoice total, deposit, result) labelled as preview. Cash box and terms use the existing component patterns. Save.
3. Pass on: after settlement, one button starts a new trial at another client from the returned units.
4. Return request: pick invoice, product, quantity, opened yes/no, reason, one photo (same capture path as the survey photo). Same checks as the database.
5. Home: "Trials due today" list next to the existing visit-due alert.

Admin portal: trials board (open, due, overdue, sell-through), returns queue (issue credit note or reject), refund screen (client, method, amount capped at unused credit), client statement (invoices, deposits, receipts, credit notes, refunds, allocations, running balance, all from the views, with CSV export like the other pages).

## Tests that must pass

Add to the PGlite harness and `027_returns_trials_refunds_check.sql`. Synthetic fixtures only. Use a fixture rate of 1,000 IQD per USD so the owner's examples read as USD 10.00 per half pack.

- 15 left, 10 kept, 10.00 each: no deposit -> invoice 100.00, collect 100.00; deposit 75.00 -> collect 25.00; deposit 150.00 -> collect 0, unused credit 50.00 and balance matches by hand.
- `kept + returned <> left` is rejected. A trial alone creates no invoice and no revenue; reports read zero until settlement.
- Refund above unused credit is rejected. A refund funded by an uncleared transfer deposit stays on hold.
- Direct insert/update/delete on any new table or on payments is blocked for authenticated users. Update/delete on payments, order lines, credit notes, allocations is blocked by the trigger. A correction is a negative row with a note.
- Credit note 35.00 against open balance 20.00 -> 20.00 knocked off (oldest invoice first), 15.00 unused credit.
- Return outside 7 days is rejected; with reason `defect` it is accepted. Opened non-defect is rejected. Quantity above invoiced is rejected.
- Pass-on cannot exceed the parent's returned-sealed units.
- `invoice_solo_order` results are identical before and after the `create_invoice` extraction (existing tests stay green).
- Existing report outputs unchanged for data without allocations (`outstanding` regression).
- Offline: queue leave, settle and pass-on without network, flush twice -> no duplicate rows (operation replay returns the first result).
- `v_customer_balance` equals hand-worked numbers for every case above.

## Build order

1. Migration 027 (tables, triggers, RLS, views, `create_invoice` extraction, rollback) and database tests. Owner reviews the finance-view change.
2. `leave_trial`, `settle_trial`, mobile leave/settle/pass-on, `commands.ts` list, offline test. Phone test.
3. Deposit clearing, `create_refund`, admin refund screen, refund from the phone with photo. Phone test.
4. Return request (phone), `issue_credit_note` and knock-off (admin).
5. Admin trials board and client statement.

## Decisions to confirm before step 1 (defaults chosen)

1. **Cheque**: not added (enum is cash/transfer). `cleared` applies to transfer. Add cheque only if shops really pay by cheque.
2. **Settlement invoice and the visit**: `orders.visit_id` is unique, so a visit with an invoice cannot carry a second one. Default: the settlement invoice leaves `visit_id` null and the trial links to it through `settled_order_id`.
3. **Trials at prospects**: default allowed (new flavour to a new shop). A trial leaves the shop as a prospect until a real invoice exists.
4. **Credit note is its own table**, not negative `order_lines` (`kind='return'` exists but would shrink invoice totals and revenue reports). Default: own table.
5. **Refund approval**: one owner, so no separate approval screen. The phone can pay out a refund with a photo and the shop's confirmation.
6. **Migration 021 status**: its header says "not applied" but later files exist. Confirm it is live (`supabase migration list`) before 027 depends on `solo_orders`.
