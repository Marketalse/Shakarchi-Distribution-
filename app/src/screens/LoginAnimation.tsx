import {useEffect,useRef} from 'react'
import {MobileIcon} from './MobileIcon'
/** Login animation: a first-party Lottie file served from this app (public/animations), no remote assets or tracking. */
export function LoginAnimation(){
 const host=useRef<HTMLDivElement>(null)
 useEffect(()=>{
  let active=true,animation:import('lottie-web').AnimationItem|undefined,remove=()=>{}
  void import('lottie-web/build/player/lottie_light').then(({default:lottie})=>{
   if(!active||!host.current)return
   const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
   animation=lottie.loadAnimation({container:host.current,renderer:'svg',loop:true,autoplay:!reduced.matches,path:'/animations/pin-code-login.json'})
   const change=()=>{if(reduced.matches)animation?.goToAndStop(0,true);else animation?.play()}
   reduced.addEventListener('change',change)
   remove=()=>reduced.removeEventListener('change',change)
  }).catch(()=>{/* The lock icon remains as a static fallback. */})
  return()=>{active=false;remove();animation?.destroy()}
 },[])
 return <div className="login-animation" aria-hidden="true"><MobileIcon name="lock" size={48}/><div ref={host}/></div>
}
