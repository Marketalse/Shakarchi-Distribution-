import type {LocalDb} from './db'
import type {SupabaseClient} from '@supabase/supabase-js'
import {CLIENT_FOLLOWUP,TRIALS} from './config'
import {allRows,TRIAL_TABLES} from './trials'
/** Read-only field snapshots; no HTTP response cache for authenticated API traffic. */
export async function warmFieldHistory(db:LocalDb,owner:string,client:SupabaseClient){
 const tables:Record<string,string>={visits:'id,outlet_id,checked_in_at,checked_out_at,outcome',fx_rate_versions:'id,version,exchange_rate_used,rate_source,rate_timestamp,valid_until',solo_invoice_balances:'id,invoice_no,outlet_id,total,collected,outstanding,overpayment,due_date,payment_status,created_at,recipient_snapshot',order_lines:'id,order_id,quantity,unit_price,line_total,product_snapshot',basic_invoice_totals:'id,outlet_id,next_visit,total,payment_status',survey_brands:'id,name,is_own,active',solo_competitor_catalog:'id,brand_id,product_line,flavour',...(CLIENT_FOLLOWUP?{visit_reminders:'id,outlet_id,due_date,status'}:{}),...(TRIALS?TRIAL_TABLES:{})}
 for(const [table,columns] of Object.entries(tables)){
  const rows=await allRows<Record<string,unknown>>(client,table,columns)
  await db.local_meta.put({key:`field-table:${owner}:${table}`,value:JSON.stringify({at:new Date().toISOString(),rows})})
 }
 await db.local_meta.put({key:'offline-data-ready',value:new Date().toISOString()})
}
