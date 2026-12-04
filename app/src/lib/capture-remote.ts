import type { SupabaseClient } from '@supabase/supabase-js'
import type { CaptureRemote } from './capture-store'
import { db } from './db'
import { uploadPhoto } from './attachments'
const failure=(error:{message:string;code?:string})=>Object.assign(Error(error.message),{code:error.code})
export function captureRemote(client: SupabaseClient): CaptureRemote {
 return {
  async openVisit(id,outlet,source='survey') {
   const {data,error}=await client.rpc('open_solo_visit_v2',{p_id:id,p_outlet:outlet,p_source:source})
   if(error)throw failure(error)
   return String(data)
  },
  async submit(id,request) {
   const {data,error}=await client.rpc(request.contract===2?'submit_solo_survey_v2':'submit_solo_survey',{p_operation:id,p_request:request})
   if(error)throw failure(error.message === 'Cannot start or resume this visit' ? {code:error.code,message:'The original visit has ended. Your saved answers are retained for review; do not move an uncertain submission to another visit.'} : error)
   return data
  },
  async uploadPhoto(id,owner) { await uploadPhoto(db,client,owner,id) },
  async finish(id,visit) {
   const {data,error}=await client.rpc('finish_solo_visit',{p_operation:id,p_request:{visit_id:visit}})
   if(error)throw failure(error)
   return data
  },
 }
}
