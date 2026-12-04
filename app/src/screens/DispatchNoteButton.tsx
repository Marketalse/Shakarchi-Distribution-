import {useState} from 'react'
import {db} from '../lib/db'
import {supabase} from '../lib/supabase'
import {fieldTable,offlineOwner} from '../lib/offline'
import {dispatchNote} from '../lib/invoice-display'
import type {Outlet} from '../lib/types'
type Line={quantity:number;product_snapshot:any}
/** Warehouse note for an order that already exists. Reads its saved lines on tap; saves nothing and creates no invoice. */
export function DispatchNoteButton({orderId,retail,submitted=false}:{orderId:string;retail:Outlet;submitted?:boolean}){
 const [msg,setMsg]=useState('')
 async function share(){
  setMsg('')
  try{
   await offlineOwner(db)
   let lines:Line[]=[]
   if(navigator.onLine&&supabase){const r=await supabase.from(submitted?'solo_order_lines':'order_lines').select('quantity,product_snapshot').eq(submitted?'solo_order_id':'order_id',orderId).order('id');if(r.error)throw r.error;lines=r.data as Line[]}
   else if(!submitted)lines=(await fieldTable<Line&{order_id:string}>(db,'order_lines'))?.filter(l=>l.order_id===orderId)??[]
   if(!lines.length)throw Error('Order items are not on this phone yet. Sync and try again.')
   const hasPoint=Number.isFinite(retail.lat)&&Number.isFinite(retail.lng)
   const text=dispatchNote({store:retail.retail_name,phone:retail.owner_phone||retail.shop_phone||'—',location:hasPoint?`https://www.google.com/maps?q=${retail.lat},${retail.lng}`:[retail.area,retail.province].filter(Boolean).join(', ')||'—'},lines)
   if(navigator.share)await navigator.share({text});else{await navigator.clipboard.writeText(text);setMsg('Dispatch note copied.')}
  }catch(e){if((e as Error).name!=='AbortError')setMsg('Could not share the dispatch note: '+((e as Error).message||String(e)))}
 }
 return <><button type="button" onClick={()=>void share()}>Dispatch note</button>{msg&&<p className="muted" role="status">{msg}</p>}</>
}

type CartItem={brand:string;product_line:string;flavour:string;packs:number}
/** Warehouse note from the order being taken, before anything is submitted, so preparing can start while the rep is still at the store. Saves nothing. */
export function CartDispatchNoteButton({retail,items}:{retail:Outlet;items:CartItem[]}){
 const [msg,setMsg]=useState('')
 async function share(){
  setMsg('')
  try{
   if(!items.length)throw Error('Add at least one item first.')
   const lines:Line[]=items.map(i=>({quantity:Math.round(i.packs*2),product_snapshot:{flavour:i.flavour,brand:i.brand,product_line:i.product_line,contract_version:2,base_uom:'half_pack'}}))
   const hasPoint=Number.isFinite(retail.lat)&&Number.isFinite(retail.lng)
   const text=dispatchNote({store:retail.retail_name,phone:retail.owner_phone||retail.shop_phone||'—',location:hasPoint?`https://www.google.com/maps?q=${retail.lat},${retail.lng}`:[retail.area,retail.province].filter(Boolean).join(', ')||'—'},lines)
   if(navigator.share)await navigator.share({text});else{await navigator.clipboard.writeText(text);setMsg('Dispatch note copied.')}
  }catch(e){if((e as Error).name!=='AbortError')setMsg('Could not share the dispatch note: '+((e as Error).message||String(e)))}
 }
 return <div className="dispatch-note-row"><button type="button" className="dispatch-note-button" onClick={()=>void share()}>Send dispatch note to warehouse</button>{msg&&<p className="muted" role="status">{msg}</p>}</div>
}
