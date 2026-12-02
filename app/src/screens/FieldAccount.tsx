import {useEffect,useState} from 'react'
import {liveQuery} from 'dexie'
import {db} from '../lib/db'
import { supabase } from '../lib/supabase'
import { MobileIcon } from './MobileIcon'

export function FieldAccount() {
  const [who,setWho]=useState<{name?:string;email?:string}>({}),[cache,setCache]=useState<string>(),[worker,setWorker]=useState(Boolean(navigator.serviceWorker?.controller))
  // Who is signed in: the saved session gives the email even offline; the name is read when online.
  useEffect(()=>{let live=true;void supabase?.auth.getSession().then(async({data})=>{const user=data.session?.user;if(!user||!live)return;setWho({email:user.email});const{data:row}=await supabase!.from('profiles').select('full_name').eq('id',user.id).maybeSingle();if(live&&row?.full_name)setWho({email:user.email,name:row.full_name})}).catch(()=>{});return()=>{live=false}},[])
  useEffect(()=>{const sub=liveQuery(()=>db.local_meta.get('offline-data-ready')).subscribe(row=>setCache(row?.value));const ready=()=>setWorker(Boolean(navigator.serviceWorker?.controller));navigator.serviceWorker?.addEventListener('controllerchange',ready);return()=>{sub.unsubscribe();navigator.serviceWorker?.removeEventListener('controllerchange',ready)}},[])

  return <main><section className="card account-card"><span className="account-avatar"><MobileIcon name="user" /></span><div><h2>{who.name||who.email||'Field workspace'}</h2><p className="muted">{who.name&&who.email?who.email:'Client, order and survey capture'}</p></div></section>
    <section className="card"><h2>{!cache?'Preparing offline data':worker?'Offline data ready':'Offline data downloaded'}</h2><p>{cache?'Catalog and invoice history downloaded '+new Date(cache).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',hour12:true})+'.':'Open online and let Sync finish once to download reference data.'}</p><p className="muted">Saved submissions upload automatically on reconnect or when this app resumes. Browser storage is local to this device.</p></section>
    <button onClick={() => {void db.local_meta.put({key:'offline-access-disabled',value:'true'}).then(()=>supabase?.auth.signOut({scope:'local'}))}}>Sign out</button>
  </main>
}
