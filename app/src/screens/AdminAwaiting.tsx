import {useCallback,useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {supabase} from '../lib/supabase'
import {formatUsd} from '../lib/money'
import {CreateOrderInvoice} from './OrderInvoice'

type Row={id:string;order_no:number;outlet_id:string;total:string;submitted_at:string}
/** Admin list of orders taken but not yet invoiced. Orders are not sales: only an invoice counts in reports. */
export function AdminAwaiting(){
 const [rows,setRows]=useState<Row[]>([]),[names,setNames]=useState<Record<string,string>>({}),[open,setOpen]=useState(''),[error,setError]=useState(''),[loaded,setLoaded]=useState(false)
 const load=useCallback(async()=>{
  if(!supabase)return
  const r=await supabase.from('solo_order_summary').select('id,order_no,outlet_id,total,submitted_at').eq('status','submitted').order('submitted_at')
  if(r.error){setError(r.error.message);return}
  const list=r.data as Row[]
  const o=list.length?await supabase.from('outlets').select('id,retail_name').in('id',[...new Set(list.map(x=>x.outlet_id))]):{data:[]}
  setNames(Object.fromEntries((o.data??[]).map((x:{id:string;retail_name:string})=>[x.id,x.retail_name])))
  setError('');setRows(list);setLoaded(true)
 },[])
 useEffect(()=>{void load()},[load])
 return <div className="admin-panel"><div className="admin-panel-heading"><h2>Awaiting invoice</h2></div>
  <p className="muted">Orders taken in the field that have no invoice yet. They are not counted as sales until invoiced.</p>
  {error&&<p className="error" role="alert">{error}</p>}
  {loaded&&!rows.length&&<p className="admin-empty">No orders are waiting for an invoice.</p>}
  <ul className="admin-awaiting">{rows.map(row=><li key={row.id}>
   <div className="admin-awaiting-head"><strong>Order #{row.order_no}</strong><Link to={'/admin/clients/'+row.outlet_id}>{names[row.outlet_id]??'Client'}</Link><span>{new Date(row.submitted_at).toLocaleDateString()}</span><span>{formatUsd(row.total)}</span></div>
   <button type="button" className="primary" onClick={()=>setOpen(open===row.id?'':row.id)}>{open===row.id?'Close':'Create invoice'}</button>
   {open===row.id&&<CreateOrderInvoice soloOrderId={row.id} total={row.total} payPath="/admin/collections?invoice=" onCreated={()=>void load()}/>}
  </li>)}</ul></div>
}
