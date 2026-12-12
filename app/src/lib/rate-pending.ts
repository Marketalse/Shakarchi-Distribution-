import type {LocalDb} from './db'
import type {Operation} from './solo-api'
import {scaledAmount} from './money'
const rpc='publish_solo_fx_rate'
const rateValidationError='Enter a positive IQD-per-USD rate, source and future expiry'
export type RatePendingState='pending'|'rejected'|'acknowledged'
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)

/** Only a definitive rate-validation rejection permits correction, never a lost response. */
export async function inspectPendingRate(db:LocalDb,owner:string,command:Operation<unknown>):Promise<RatePendingState>{
 const ack=await db.local_meta.get('command-result:'+command.id)
 if(ack){
  const value=JSON.parse(ack.value)
  if(value.owner_id===owner&&value.rpc===rpc&&equal(value.request,command.request))return 'acknowledged'
  throw Error('Saved submission belongs to different details. It has been retained.')
 }
 const row=await db.commands.get(command.id)
 if(row&&(row.owner_id!==owner||row.rpc!==rpc||!equal(row.request,command.request)))throw Error('Saved submission belongs to different details. It has been retained.')
 return row?.rejected&&row.last_error===rateValidationError?'rejected':'pending'
}

/** Preserve the rejected request as local evidence; no remote write or rate removal. */
export async function archiveRejectedRate(db:LocalDb,owner:string,command:Operation<unknown>){
 await db.transaction('rw',[db.commands,db.local_meta],async()=>{
  if(await inspectPendingRate(db,owner,command)!=='rejected')throw Error('Retry the original submission to confirm its result before editing.')
  const row=await db.commands.get(command.id)
  await db.local_meta.put({key:'rejected-rate:'+owner+':'+command.id,value:JSON.stringify({command:row,archived_at:new Date().toISOString()})})
  await db.commands.delete(command.id)
 })
}

/** Owner rule (12 Dec 2026): a rate stays in force until a new one is saved. The database needs an end time, so it gets a far one. */
export const RATE_NO_EXPIRY='2099-12-31T20:59:00.000Z'
export function manualRateRequest(rate:string){
 if(scaledAmount(rate,8)<=0n)throw Error('Enter an IQD-per-USD rate above zero.')
 return {exchange_rate_used:rate,rate_source:'Manual admin entry',valid_until:RATE_NO_EXPIRY}
}

/** An acknowledgment in one tab must not remove a newer tab's pending pointer. */
export function clearMatchingRatePointer(storage:Pick<Storage,'getItem'|'removeItem'>,id:string){
 try{
  const value=JSON.parse(storage.getItem('wsd-owner-pending-operation')??'null')
  if(value?.command?.id===id)storage.removeItem('wsd-owner-pending-operation')
 }catch{/* Preserve unreadable storage for review. */}
}
