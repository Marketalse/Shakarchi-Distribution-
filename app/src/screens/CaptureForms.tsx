import { CLIENT_FOLLOWUP } from '../lib/config'
import { instagramHandle } from '../lib/follow-up'
import {toEnglishDigits} from '../lib/digits'
import { AreaInput } from './AreaInput'
import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react'
import { MobileIcon } from './MobileIcon'
import type { Outlet } from '../lib/types'
import { db } from '../lib/db'
import { supabase } from '../lib/supabase'
import { soloApi } from '../lib/solo-api'
import { captureOperation } from '../lib/capture'
import { openCaptureSession, newSurveyDraft, saveSurveyDraft, queueSurveyDraft, requestCaptureFinish, type CaptureSession, type CaptureDraft, type CaptureReference } from '../lib/capture-store'
import { cacheCaptureReference } from '../lib/capture-reference'
import { useRef } from 'react'
import { useServiceAreas } from '../lib/useServiceAreas'
import { areaChoices } from '../lib/service-areas'
import { OUTLET_TYPES } from '../lib/config'
import { liveQuery } from 'dexie'
import { answersFromSurvey, rawFromSurvey, surveyDataFromRaw } from '../lib/survey-fill'
import { shelfVersion } from '../lib/shelf-check'
import { ShelfCheck } from './ShelfCheck'
import { BrandCensus } from './BrandCensus'
import { censusVersion, isPlaceholderBrand, savedCensusKeys } from '../lib/census'

/** The survey renderer is a large library, so it loads only when a Survey Build Lab survey is opened. */
const SurveyFill = lazy(() => import('./SurveyFill'))
import { SurveyPhoto } from './SurveyPhoto'

export function ClientEdit({ retail, onSaved, hideHeading=false }: { retail: Outlet; onSaved: () => void; hideHeading?:boolean }) {
  const {areas}=useServiceAreas()
  const [optionalContact, setOptionalContact] = useState(Boolean(retail.staff_name || retail.staff_phone))
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || busy) return
    const values = new FormData(event.currentTarget)
    const fields = Object.fromEntries([...values.entries()].map(([key, value]) => [key, String(value).trim() || null]))
    for (const key of ['owner_phone', 'shop_phone', 'staff_phone']) if (fields[key]) fields[key] = toEnglishDigits(fields[key]!)
    if (CLIENT_FOLLOWUP) try { fields.instagram = instagramHandle(fields.instagram ?? '') || null }
    catch (failure) { setNotice(''); setError((failure as Error).message); return }
    setBusy(true); setError(''); setNotice('')
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw Error('Sign in before editing.')
      const command = await captureOperation(db, session.user.id, 'update_solo_client', { outlet_id: retail.id, expected_updated_at: retail.updated_at, fields })
      await soloApi(supabase).updateClient(command)
      const { data, error } = await supabase.from('outlets').select('*').eq('id', retail.id).single()
      if (error) throw error
      await db.outlets.put(data as Outlet)
      setNotice('Client updated.'); onSaved()
    } catch (failure) {
      const queued=await db.commands.toArray()
      if (queued.some(c=>c.rpc==='update_solo_client' && (c.request as {outlet_id?:string}).outlet_id===retail.id)) setNotice('Client edit saved on this device. Sync when connected.')
      else setError(failure instanceof Error ? failure.message : String(failure))
    }
    finally { setBusy(false) }
  }
  return <form className="form" onSubmit={event => void save(event)} key={retail.updated_at}>
    {!hideHeading&&<h2>Client profile</h2>}
    {(['retail_name', 'owner_name', 'owner_phone', 'area', 'outlet_type', 'address'] as const).map(key =>
      key === 'outlet_type'
        ? <label key={key}>Outlet type<select name="outlet_type" defaultValue={retail.outlet_type ?? ''} required><option value="" disabled>Choose outlet type</option>{[...OUTLET_TYPES, ...(retail.outlet_type && !(OUTLET_TYPES as readonly string[]).includes(retail.outlet_type) ? [retail.outlet_type] : [])].map(x => <option key={x}>{x}</option>)}</select></label>
        : key === 'area' ? <label key={key}>Area<AreaInput name="area" defaultValue={retail.area ?? ''} /></label>
        : <label key={key}>{key.replaceAll('_', ' ').replace(/^./,letter=>letter.toUpperCase())}<input name={key} defaultValue={key === 'owner_phone' ? toEnglishDigits(retail.owner_phone ?? '') : retail[key] ?? ''} required={['retail_name', 'province', 'area', 'outlet_type'].includes(key)} /></label>)}
    {CLIENT_FOLLOWUP&&<label>Instagram (optional)<input name="instagram" autoComplete="off" autoCapitalize="none" placeholder="@shopname or instagram.com/shopname" defaultValue={retail.instagram ? '@' + retail.instagram : ''} /></label>}
    <label>Service area<select name="province" defaultValue={retail.province} required>{areaChoices(areas,retail.province).map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>
    <button type="button" className="link optional-contact" aria-expanded={optionalContact} aria-controls="edit-staff-contact" onClick={() => setOptionalContact(value => !value)}>{optionalContact ? 'Hide optional contact' : '+ Optional contact'}</button>
    <div id="edit-staff-contact" className="form" hidden={!optionalContact}>
      <label>Staff name<input name="staff_name" defaultValue={retail.staff_name ?? ''} /></label>
      <label>Staff phone<input name="staff_phone" type="tel" defaultValue={toEnglishDigits(retail.staff_phone ?? '')} /></label>
    </div>
    <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save client'}</button>
    {error && <p className="error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </form>
}

export function DynamicSurvey({ outletId, ownerId, onChanged, onSyncRequested, onFinished }: { outletId: string; ownerId: string; onChanged: () => void; onSyncRequested: () => Promise<void>; onFinished?: (sessionId: string) => void }) {
  const [reference,setReference]=useState<CaptureReference>()
  const [session,setSession]=useState<CaptureSession>()
  const [draft,setDraft]=useState<CaptureDraft>()
  const draftRef=useRef<CaptureDraft | undefined>(undefined)
  const writes=useRef(Promise.resolve())
  const [saved,setSaved]=useState<CaptureDraft[]>([])
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false)
  const [shelf,setShelf]=useState(false)
  const [census,setCensus]=useState(false)
  const busyRef=useRef(false)
  const version=reference?.versions.find(v=>v.id===draft?.version_id)

  useEffect(()=>{
    let active=true
    async function load() {
      const current=await openCaptureSession(db,ownerId,outletId)
      const records=await db.capture_drafts.where('session_id').equals(current.id).toArray()
      const edit=records.find(d=>d.status==='editing') ?? newSurveyDraft(current)
      let cache=await db.capture_reference.get(ownerId)
      if(active){setSession(current);setSaved(records);draftRef.current=edit;setDraft(edit);setReference(cache);onChanged()}
      if(navigator.onLine && supabase){
        try {cache=await cacheCaptureReference(db,ownerId,supabase);if(active)setReference(cache)}
        catch(failure){if(active && !cache)setError(String((failure as Error).message))}
      }
    }
    void load().catch(failure=>{if(active)setError(String(failure.message))})
    return()=>{active=false}
  },[ownerId,outletId])

  useEffect(()=>{
    if(!session?.id)return
    const subscription=liveQuery(async()=>({
      session:await db.capture_sessions.get(session.id),
      drafts:await db.capture_drafts.where('session_id').equals(session.id).toArray(),
      reference:await db.capture_reference.get(ownerId),
    })).subscribe({next:value=>{if(value.session)setSession(value.session);setSaved(value.drafts);if(value.reference)setReference(value.reference)},error:failure=>setError(String(failure))})
    return()=>subscription.unsubscribe()
  },[session?.id,ownerId])

  function change(fields:Partial<CaptureDraft>) {
    if(!draftRef.current || busyRef.current)return
    const next={...draftRef.current,...fields,updated_at:new Date().toISOString()}
    draftRef.current=next;setDraft(next);setNotice('Saving draft…')
    writes.current=writes.current.catch(()=>{}).then(()=>saveSurveyDraft(db,next)).then(()=>{setNotice('Draft saved on this device.')}).catch(failure=>{setError('Could not save draft: '+String(failure.message));throw failure})
    void writes.current.catch(()=>{})
  }
  async function refreshSaved() {
    if(!session)return
    setSaved(await db.capture_drafts.where('session_id').equals(session.id).toArray())
    onChanged()
  }
  async function submitWith(getAnswers:()=>NonNullable<CaptureDraft['answers']>) {
    if(!draftRef.current || !version || !session || busyRef.current)return
    busyRef.current=true;setBusy(true);setError('')
    try {
      await writes.current.catch(()=>{})
      await saveSurveyDraft(db,draftRef.current)
      if(!reference?.brands.some(b=>b.id===draftRef.current!.brand_id && !b.is_own && b.active))throw Error('Choose an approved competitor.')
      const answers=getAnswers()
      const submittedId=draftRef.current.id
      await queueSurveyDraft(db,draftRef.current,answers)
      const next=newSurveyDraft(session);draftRef.current=next;setDraft(next);setNotice('Survey saved on this device. Waiting to sync.')
      await refreshSaved()
      if(navigator.onLine && supabase){
        await onSyncRequested()
        const submitted=await db.capture_drafts.get(submittedId)
        setNotice(submitted?.status==='synced'?'Survey synced.':'Saved on this device. Review its status below or retry Sync.')
        await refreshSaved()
      }
    }catch(failure){setError(String((failure as Error).message))}
    finally{busyRef.current=false;setBusy(false)}
  }
  async function retry() {
    if(!supabase || busyRef.current)return
    busyRef.current=true;setBusy(true);setError('')
    try{await writes.current.catch(()=>{});await onSyncRequested();await refreshSaved();setNotice('Sync checked. See each saved survey status below.')}
    catch(failure){setError(String((failure as Error).message));await refreshSaved()}
    finally{busyRef.current=false;setBusy(false)}
  }
  async function finish() {
    if(!session || busyRef.current)return
    busyRef.current=true;setBusy(true);setError('')
    try{
      await writes.current;await requestCaptureFinish(db,ownerId,session.id)
      setNotice('Visit finish saved. It will sync after its surveys.')
      setSession({...session,finish_requested:true});onChanged();onFinished?.(session.id)
      if(navigator.onLine && supabase){await onSyncRequested();const finished=await db.capture_sessions.get(session.id);if(finished?.finished_at)setNotice('Visit finished.')}
    }catch(failure){setError(String((failure as Error).message))}
    finally{busyRef.current=false;setBusy(false)}
  }
  async function shelfSaved(count:number) {
    setShelf(false);setError('')
    setNotice(count+(count===1?' answer':' answers')+' saved on this device. Waiting to sync.')
    await refreshSaved()
    if(navigator.onLine && supabase){
      try{await onSyncRequested();setNotice('Shelf check saved and synced.')}
      catch{setNotice('Saved on this device. Review its status below or retry Sync.')}
      await refreshSaved()
    }
  }
  async function censusSaved(count:number) {
    setCensus(false);setError('')
    setNotice(count+(count===1?' answer':' answers')+' saved on this device. Waiting to sync.')
    await refreshSaved()
    if(navigator.onLine && supabase){
      try{await onSyncRequested();setNotice('Brand census saved and synced.')}
      catch{setNotice('Saved on this device. Review its status below or retry Sync.')}
      await refreshSaved()
    }
  }
  async function review(row:CaptureDraft) {
    if(!session || busyRef.current)return
    if(draft?.version_id || draft?.brand_id || Object.values(draft?.raw_answers ?? {}).some(Boolean)){setError('Submit your current draft before opening another.');return}
    const next={...newSurveyDraft(session),version_id:row.version_id,brand_id:row.brand_id,product_id:row.product_id,contract:row.contract,raw_answers:row.raw_answers,supersedes:row.id}
    try{await saveSurveyDraft(db,next);draftRef.current=next;setDraft(next);setError('');setNotice('Correct the rejected answers and submit again. The original is retained.')}
    catch(failure){setError(String((failure as Error).message))}
  }
  async function startNextVisit(){
    if(busyRef.current)return
    try{const next=await openCaptureSession(db,ownerId,outletId);const edit=newSurveyDraft(next);setSession(next);draftRef.current=edit;setDraft(edit);setNotice('New survey visit started.');onChanged()}
    catch(failure){setError(String((failure as Error).message))}
  }
  // Owner rule (3 Dec 2026): when the shelf check is available it replaces the one-brand price forms; they stay published only as its backing form.
  const censusOn=Boolean(reference && censusVersion(reference.versions))
  const shelfOnly=(reference?.products?.length ?? 0)>0 && Boolean(reference && shelfVersion(reference.versions))
  return <section>
    <h2>Survey forms</h2>
    {session?.finish_requested && <p role="status">{session.finished_at?'Visit finished.':'Visit finish is waiting to sync.'}</p>}
    {session?.finished_at && <button onClick={()=>void startNextVisit()}>Start new survey visit</button>}
    {reference && <p className="muted">Forms saved {new Intl.DateTimeFormat('en-GB',{dateStyle:'medium'}).format(new Date(reference.cached_at))}</p>}
    {!reference && <p>Connect and Sync once to save published forms for offline use. Your survey templates have not been created for you.</p>}
    {reference && !reference.versions.length && <p>No published survey yet. Your templates can be added in owner tools when ready.</p>}
    {draft && reference && !session?.finish_requested && <>
      {census && session ? <BrandCensus reference={reference} session={session} saved={(()=>{const f=censusVersion(reference.versions);return f?savedCensusKeys(saved,f.version,f.ids):new Set<string>()})()} onCancel={()=>setCensus(false)} onSaved={count=>void censusSaved(count)} />
      : shelf && session ? <ShelfCheck reference={reference} session={session} onCancel={()=>setShelf(false)} onSaved={count=>void shelfSaved(count)} />
      : !version && reference.versions.length>0 ? <section className="survey-type-menu" aria-labelledby="survey-type-title">
        <h3 id="survey-type-title">Choose a survey type</h3>
        <p className="muted">Only published templates synced to this device are listed.</p>
        <div>{reference.versions.filter(v=>(!shelfOnly||!shelfVersion([v])) && !(censusOn && censusVersion([v]))).map(v=><button type="button" key={v.id} disabled={busy} className="survey-type-option" onClick={()=>change({version_id:v.id,brand_id:'',product_id:'',contract:v.definition?2:undefined,raw_answers:{}})}><MobileIcon name="check" size={20}/><span>{v.title}</span><span aria-hidden="true">›</span></button>)}
          {censusOn && <button type="button" disabled={busy} className="survey-type-option" onClick={()=>{setError('');setCensus(true)}}><MobileIcon name="check" size={20}/><span>Brand census (which brands are here)</span><span aria-hidden="true">›</span></button>}
          {(reference.products?.length ?? 0)>0 && shelfVersion(reference.versions) && <button type="button" disabled={busy} className="survey-type-option" onClick={()=>{setError('');setShelf(true)}}><MobileIcon name="check" size={20}/><span>Competitor shelf check (price and flavors)</span><span aria-hidden="true">›</span></button>}</div>
      </section> : version ? <>
        <div className="survey-selected-type"><strong>{version.title}</strong><button type="button" className="link" disabled={busy} onClick={()=>change({version_id:'',brand_id:'',product_id:'',contract:undefined,raw_answers:{}})}>Change survey type</button></div>
        {version.definition ? <div className="form">
          <fieldset disabled={busy} className="retail-fields form">
            <label>Competitor brand<select required value={draft.brand_id} onChange={e=>{setError('');change({brand_id:e.target.value,product_id:''})}}><option value="">Choose competitor</option>{reference.brands.filter(b=>!isPlaceholderBrand(b)).map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            {(reference.products??[]).some(p=>p.brand_id===draft.brand_id) && <label>Product (optional)<select value={draft.product_id??''} onChange={e=>change({product_id:e.target.value})}><option value="">Not listed</option>{(reference.products??[]).filter(p=>p.brand_id===draft.brand_id).map(p=><option key={p.id} value={p.id}>{p.product_line} · {p.flavour}</option>)}</select></label>}
          </fieldset>
          <SurveyPhoto key={draft.id} draftId={draft.id} ownerId={ownerId} disabled={busy} onError={setError} />
          <Suspense fallback={<p role="status">Loading survey…</p>}>
            <SurveyFill key={draft.id} definition={version.definition} images={reference.images} initialData={surveyDataFromRaw(version.questions,draft.raw_answers)}
              onChange={data=>change({raw_answers:rawFromSurvey(data)})} onComplete={data=>void submitWith(()=>answersFromSurvey(version.questions,data))}
              block={()=>draftRef.current?.brand_id?'':'Choose a competitor first.'} onBlocked={setError} />
          </Suspense>
        </div> : null}</> : null}
    </>}
    {saved.some(d=>!['editing','superseded','cancelled'].includes(d.status)) && <section aria-label="Saved survey status"><h3>Saved surveys</h3><ul className="plain">{savedGroups(saved,reference).map(g=><li key={g.key}>
      <strong>{g.title}{g.count>1?' × '+g.count:''}</strong> · {g.status==='synced'?'Synced':g.status==='rejected'?'Needs review':'Waiting to sync'}
      {g.draft.last_error && <p className="error">{g.draft.last_error}</p>}{g.status==='rejected' && <button disabled={busy} onClick={()=>void review(g.draft)}>Review answers</button>}
    </li>)}</ul></section>}
    <div className="row"><button disabled={busy || !navigator.onLine} onClick={()=>void retry()}>Sync saved surveys</button>{session && !session.finish_requested && <button disabled={busy} onClick={()=>void finish()}>Finish survey visit</button>}</div>
    {error && <p className="error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </section>
}

/** Saved drafts listed as one line per survey and status (a shelf check saves one answer per flavor); a rejected draft always stays on its own line so it can be reviewed. */
function savedGroups(saved:CaptureDraft[],reference?:CaptureReference){
  const groups:{key:string;title:string;status:CaptureDraft['status'];count:number;draft:CaptureDraft}[]=[]
  for(const d of saved.filter(d=>!['editing','superseded','cancelled'].includes(d.status))){
    const title=reference?.versions.find(v=>v.id===d.version_id)?.title??'Saved form'
    const key=d.status==='rejected'?d.id:title+'|'+d.status
    const hit=groups.find(g=>g.key===key)
    if(hit)hit.count++
    else groups.push({key,title,status:d.status,count:1,draft:d})
  }
  return groups
}
