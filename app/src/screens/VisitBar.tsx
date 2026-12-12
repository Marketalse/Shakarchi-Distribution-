import {liveQuery} from 'dexie'
import {useEffect,useState} from 'react'
import {db} from '../lib/db'
import type {CaptureSession} from '../lib/capture-store'

/** Always says whether a visit is running for this shop, with the one button that starts or ends it. */
export function VisitBar({owner,outlet,busy,error,onStart,onFinish}:{owner:string;outlet:string;busy:boolean;error:string;onStart:()=>void;onFinish:(sessionId:string)=>void}){
  const [rows,setRows]=useState<CaptureSession[]>()
  const [failed,setFailed]=useState('')
  useEffect(()=>{
    const sub=liveQuery(()=>db.capture_sessions.where('[owner_id+outlet_id]').equals([owner,outlet]).filter(s=>!s.finished_at).sortBy('opened_at')).subscribe({next:setRows,error:e=>setFailed(String((e as Error).message))})
    return ()=>sub.unsubscribe()
  },[owner,outlet])
  if(!rows)return failed?<p className="error" role="alert">{failed}</p>:null
  const open=rows.find(s=>!s.finish_requested)
  const since=open&&new Date(open.opened_at)
  return <section className={open?'card visit-bar running':'card visit-bar'} aria-label="Visit">
    <p role="status"><strong>{open?'Visit in progress':'No visit in progress'}</strong>
      <span className="muted">{since?'Started '+since.toLocaleDateString('en-GB',{day:'numeric',month:'short'})+', '+since.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):rows.length?'Last visit finished, waiting to sync':'Starts by itself when you take an order or a survey'}</span></p>
    {open?<button type="button" disabled={busy} onClick={()=>onFinish(open.id)}>Finish visit</button>:<button type="button" className="primary" disabled={busy} onClick={onStart}>Start visit</button>}
    {error&&<p className="error" role="alert">{error}</p>}
  </section>
}
