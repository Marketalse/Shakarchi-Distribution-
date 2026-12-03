import type { SupabaseClient } from '@supabase/supabase-js'
import type { LocalDb } from './db'
import type { SurveyVersion, CompetitorProduct } from './capture-store'
import { assertWorkspaceOwner } from './capture-store'
import type { SurveyBrand } from './types'
import { imagePaths } from './survey-definition'
import { loadSurveyImages } from './survey-images'

export async function cacheCaptureReference(db:LocalDb,ownerId:string,client:SupabaseClient) {
 await assertWorkspaceOwner(db,ownerId)
 async function all<T>(table:string,columns:string,filter?:boolean):Promise<T[]> {
  const result:T[]=[]
  for(let offset=0;;offset+=500){
   let query=client.from(table).select(columns).order('id').range(offset,offset+499)
   if(filter)query=query.eq('is_own',false).eq('active',true)
   const {data,error}=await query
   if(error)throw Error(error.message)
   result.push(...data as T[])
   if(data.length<500)return result
  }
 }
 const [allVersions,templates,brands,products]=await Promise.all([
  all<SurveyVersion>('survey_versions','id,title,questions,definition,template_id,version_no'),
  all<{id:string;status:string}>('survey_templates','id,status'),
  all<SurveyBrand>('survey_brands','id,name,is_own,active',true),
  all<CompetitorProduct>('solo_competitor_catalog','id,brand_id,product_line,flavour'),
 ])
 // Phones get only the latest published version of each active survey (older versions are archived); versions made before the Survey Build Lab have no survey and stay as they were.
 const active=new Set(templates.filter(t=>t.status==='active').map(t=>t.id))
 const newest=new Map<string,number>()
 for(const v of allVersions)if(v.template_id)newest.set(v.template_id,Math.max(newest.get(v.template_id)??0,v.version_no??0))
 const latest=allVersions.filter(v=>v.template_id&&(active.has(v.template_id)&&v.version_no===newest.get(v.template_id)))
 // Picture choice pictures are kept on the phone. A survey whose pictures could not be loaded is not offered until the next sync.
 const prior=await db.capture_reference.get(ownerId)
 const images=await loadSurveyImages(client,ownerId,latest.flatMap(v=>v.definition?imagePaths(v.definition):[]),prior?.images??{})
 const versions=latest.filter(v=>!v.definition||imagePaths(v.definition).every(path=>images[path]))
 const reference={owner_id:ownerId,versions,brands,products,images,cached_at:new Date().toISOString()}
 await db.capture_reference.put(reference)
 return reference
}
