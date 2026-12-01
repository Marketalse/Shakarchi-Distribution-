import {useEffect,useState} from 'react'
import '../back-to-top.css'
/** Floating "Back to top" button. Appears after the page is scrolled; hover shows its label on devices with a pointer. */
export function BackToTop(){
 const [show,setShow]=useState(false)
 useEffect(()=>{
  const update=()=>setShow(window.scrollY>400)
  update()
  window.addEventListener('scroll',update,{passive:true})
  return()=>window.removeEventListener('scroll',update)
 },[])
 if(!show)return null
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches
 return <button type="button" className="back-to-top" aria-label="Back to top" onClick={()=>window.scrollTo({top:0,behavior:reduced?'auto':'smooth'})}>
  <svg viewBox="0 0 384 512" aria-hidden="true"><path d="M214.6 41.4c-12.5-12.5-32.8-12.5-45.3 0l-160 160c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L160 141.2V448c0 17.7 14.3 32 32 32s32-14.3 32-32V141.2L329.4 246.6c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3l-160-160z"/></svg>
 </button>
}
