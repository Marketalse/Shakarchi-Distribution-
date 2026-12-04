import {useCallback,useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {db} from '../lib/db'
import {supabase} from '../lib/supabase'
import {soloApi} from '../lib/solo-api'
import {CREDIT_DAYS} from '../lib/checkout'
import {formatUsd} from '../lib/money'
import {InvoicePdfActions} from './InvoicePdfActions'
import {DispatchNoteButton} from './DispatchNoteButton'
import type {Outlet} from '../lib/types'

/** Stage 3. Cash due today is first and preselected. No cash is recorded here: payments use the existing Record payment step. */
export function CreateOrderInvoice({soloOrderId,total,onCreated,payPath='/orders?invoice='}:{soloOrderId:string;total?:string|number;onCreated?:()=>void;payPath?:string}){
 const [terms,setTerms]=useState('0'),[busy,setBusy]=useState(false),[error,setError]=useState(''),[made,setMade]=useState<{order_id:string;invoice_no:number}>()
 async function create(){
  if(!supabase||busy)return
  setBusy(true);setError('')
  try{
   // One operation id per order, so a retry after a lost connection can never create a second invoice.
   const key='invoice-op:'+soloOrderId
   const saved=await db.local_meta.get(key)
   const id=saved?.value??crypto.randomUUID()
   if(!saved)await db.local_meta.put({key,value:id})
   const result=await soloApi(supabase).invoiceOrder({id,request:{solo_order_id:soloOrderId,terms_days:Number(terms)}})
   setMade(result);onCreated?.()
  }catch(e){
   const name=(e as Error).name
   setError(name==='QueuedLocally'?'Saved on this device. The invoice is created when you are online.':(e as Error).message||String(e))
  }finally{setBusy(false)}
 }
 if(made)return <section className="card order-invoice"><p role="status" className="order-invoice-done">✓ Invoice #{made.invoice_no} created.</p><InvoicePdfActions invoiceId={made.order_id}/><Link className="button order-invoice-next" to={payPath+made.order_id}>Record payment</Link></section>
 return <section className="card order-invoice"><h3>Create invoice</h3>{total!==undefined&&<p className="order-invoice-total">Order total <strong>{formatUsd(total)}</strong></p>}
  <label>Payment terms<select value={terms} onChange={e=>setTerms(e.target.value)}>
   <option value="0">Cash — due today</option>
   {CREDIT_DAYS.map(days=><option key={days} value={days}>Credit — {days} days</option>)}
  </select></label>
  <p className="muted order-invoice-note">The due date counts from today. No cash is recorded here.</p>
  <button type="button" className="primary" disabled={busy} onClick={()=>void create()}>{busy?'Creating invoice…':'Create invoice'}</button>
  {error&&<p className={/Saved on this device/.test(error)?'muted':'error'} role="alert">{error}</p>}
 </section>
}

type Awaiting={id:string;order_no:number;total:string;submitted_at:string}
/** Orders taken for this store that have no invoice yet. Reads the server list; orders are not sales. */
export function AwaitingInvoices({retail,revision=0}:{retail:Outlet;revision?:number}){
 const [rows,setRows]=useState<Awaiting[]>([]),[open,setOpen]=useState(''),[error,setError]=useState('')
 const load=useCallback(async()=>{
  if(!supabase||!navigator.onLine)return
  const r=await supabase.from('solo_order_summary').select('id,order_no,total,submitted_at').eq('outlet_id',retail.id).eq('status','submitted').order('submitted_at')
  if(r.error){setError(r.error.message);return}
  setError('');setRows(r.data as Awaiting[])
 },[retail.id])
 useEffect(()=>{void load()},[load,revision])
 if(!rows.length&&!error)return null
 return <section className="card awaiting-invoices"><h3>Awaiting invoice</h3>
  {error&&<p className="error" role="alert">{error}</p>}
  <ul>{rows.map(row=><li key={row.id}><div className="awaiting-head"><strong>Order #{row.order_no}</strong><span>{formatUsd(row.total)}</span></div>
   <div className="awaiting-actions"><button type="button" className="primary" onClick={()=>setOpen(open===row.id?'':row.id)}>{open===row.id?'Close':'Create invoice'}</button><DispatchNoteButton orderId={row.id} retail={retail} submitted/></div>
   {open===row.id&&<CreateOrderInvoice soloOrderId={row.id} total={row.total}/>}
  </li>)}</ul></section>
}
