import {uploadPhoto} from './attachments'
import {offlineOwner,QueuedLocally} from './offline'
import {verifySyncOwner} from './sync-access'
import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './db'
import { sendCommand } from './commands'
import type { LeaveRequest, SettleRequest } from './trials'

/** Decimal strings preserve PostgreSQL numeric precision across the API boundary. */
export type Usd = string
export type Operation<T> = Readonly<{ id: string; request: T }>
export type IssueRequest = {
  contract_version: 2
  currency: 'USD'
  outlet_id: string
  visit_id?: string
  terms_days: number
  next_visit?: string
  items: { sku_id: string; quantity: number; price: Usd; uom: 'pack'; items_per_half_pack: number; packs_per_box: number }[]
  initial_amount: Usd
  method: 'cash' | 'transfer'
}
export type SubmitOrderRequest = Omit<IssueRequest,'terms_days'|'initial_amount'|'method'>
export type CollectionRequest = {
  currency: 'USD'
  settlement_currency?: 'USD' | 'IQD'
  source_amount?: string
  rate_version_id?: string
  order_id: string
  outlet_id: string
  kind: 'receipt' | 'refund' | 'correction'
  amount?: Usd
  method: 'cash' | 'transfer'
  receipt_id?: string
  reason?: string
}

export type RefundRequest = {
  currency: 'USD'; outlet_id: string; amount: Usd; method: 'cash' | 'transfer'; note: string
  settlement_currency: 'USD' | 'IQD'; rate_version_id?: string
}

/** Persist this operation before sending. Retry the same object after transport errors. */
export function operation<T>(request: T): Operation<T> {
  return { id: crypto.randomUUID(), request: structuredClone(request) }
}

export function soloApi(client: SupabaseClient) {
  async function call<T>(name: string, command: Operation<unknown>): Promise<T> {
    const ownerId=await offlineOwner(db)
    return await sendCommand(db, ownerId, name, command.id, command.request, async (rpc, id, request) => {
      if(!navigator.onLine)throw new QueuedLocally()
      if (rpc === 'update_solo_client' && await db.outbox.where('table').equals('outlets').filter(row => row.row_id === (request as {outlet_id?:string}).outlet_id).count()) throw Error('Client edit is saved locally. Sync the new client first.')
      await verifySyncOwner(client,ownerId,db)
      await uploadPhoto(db,client,ownerId,id)
      const { data, error } = await client.rpc(rpc, { p_operation: id, p_request: request })
      if (error) throw Object.assign(new Error(error.message), { code: error.code })
      return data
    }) as T
  }
  return {
    setServiceArea: (command: Operation<{id:string;active:boolean;expected_version:number}>) => call<Record<string,unknown>>('set_solo_service_area', command),
    updateClient: (command: Operation<Record<string, unknown>>) => call<{ outlet_id: string }>('update_solo_client', command),
    submitObservation: (command: Operation<Record<string, unknown>>) => call<{ observation_id: string }>('submit_solo_observation', command),
    correctLocation: (command: Operation<Record<string, unknown>>) => call<{ outlet_id: string }>('correct_solo_client_location', command),
    finishVisit: (command: Operation<{ visit_id: string; outcome?: string }>) => call<{ visit_id: string }>('finish_solo_visit', command),
    issueInvoice: (command: Operation<IssueRequest>) =>
      call<{ order_id: string; invoice_no: number }>('issue_solo_invoice_v2', command),
    submitOrder: (command: Operation<SubmitOrderRequest>) =>
      call<{ solo_order_id: string; order_no: number; total: number }>('submit_solo_order', command),
    invoiceOrder: (command: Operation<{ solo_order_id: string; terms_days: number }>) =>
      call<{ order_id: string; invoice_no: number; solo_order_id: string }>('invoice_solo_order', command),
    leaveTrial: (command: Operation<LeaveRequest>) => call<{ trial_id: string }>('leave_trial', command),
    settleTrial: (command: Operation<SettleRequest>) => call<{ trial_id: string; order_id: string | null }>('settle_trial', command),
    cancelTrial: (command: Operation<{ trial_id: string }>) => call<{ trial_id: string }>('cancel_trial', command),
    createRefund: (command: Operation<RefundRequest>) => call<{ amount: number; local_amount: number | null }>('create_refund', command),
    markPaymentCleared: (command: Operation<{ payment_id: string }>) => call<{ payment_id: string }>('mark_payment_cleared', command),
    postCollection: (command: Operation<CollectionRequest>) =>
      call<{ order_id: string; entry_id: string | null }>('post_solo_collection', command),
    rescheduleReminder: (command: Operation<{ order_id: string; scheduled_at: string }>) =>
      call<{ order_id: string; scheduled_at: string }>('reschedule_solo_reminder', command),
    publishSurvey: (command: Operation<{
      title: string
      questions: { id: string; label: string; type: 'text' | 'number' | 'boolean' | 'choice'; required: boolean; options?: string[] }[]
    }>) => call<{ version_id: string }>('publish_solo_survey', command),
    submitSurvey: (command: Operation<{
      version_id: string; outlet_id: string; visit_id: string; brand_id: string; product_id?: string
      answers: Record<string, string | number | boolean>
    }>) => call<{ run_id: string }>('submit_solo_survey', command),
    saveSurveyDraft: (command: Operation<Record<string, unknown>>) => call<{ template_id: string }>('save_solo_survey_draft', command),
    publishSurveyDraft: (command: Operation<{ template_id: string }>) => call<{ version_id: string; version_no: number; template_id: string }>('publish_solo_survey_draft', command),
    archiveSurvey: (command: Operation<{ template_id: string; archived: boolean }>) => call<{ template_id: string; archived: boolean }>('archive_solo_survey', command),
    submitSurveyV2: (command: Operation<Record<string, unknown>>) => call<{ run_id: string }>('submit_solo_survey_v2', command),
    publishRate: (command: Operation<{ exchange_rate_used: string; rate_source: string; valid_until: string }>) =>
      call<{ rate_version_id: string }>('publish_solo_fx_rate', command),
    updateProduct: (command: Operation<Record<string, unknown>>) =>
      call<{ product_id: string }>('update_solo_product_v2', command),
    importData: (command: Operation<{
      currency?: 'USD'
      kind: 'brands' | 'products' | 'observations'; rows: Record<string, unknown>[]
    }>) => call<{ imported: number }>('import_solo_data_v2', command),
  }
}

/** The database rejects a refund or correction without a reason, and a queued request cannot be edited. Catch it before it is queued. */
export function collectionReasonProblem(kind: string, reason: string): string | undefined {
  return kind !== 'receipt' && !reason.trim() ? 'Enter a reason for a refund or correction.' : undefined
}
