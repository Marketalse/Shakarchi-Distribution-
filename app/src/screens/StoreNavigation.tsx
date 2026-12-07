import { useState } from 'react'
import { googleMapsNavigation, locationShareText, wazeNavigation } from '../lib/navigation'
import type { Outlet } from '../lib/types'

/** Navigation uses the saved store pin; never requests device GPS. The disclosure link opens directions from the phone's own position. */
export function StoreNavigation({retail,compact=false,disclosure=false}:{compact?:boolean;disclosure?:boolean;retail:Pick<Outlet,'lat'|'lng'|'retail_name'|'address'>}) {
 const google=googleMapsNavigation(retail.lat,retail.lng),text=locationShareText(retail.retail_name,retail.address,retail.lat,retail.lng)
 const [notice,setNotice]=useState('')
 async function share(){
  if(!text)return;setNotice('')
  try{if(navigator.share)await navigator.share({text});else{await navigator.clipboard.writeText(text);setNotice('Location copied.')}}
  catch(e){if((e as Error).name!=='AbortError')setNotice('Could not share the location.')}
 }
 const shareButton=<button type="button" onClick={()=>void share()} aria-label={'Share location of '+retail.retail_name}>Share location</button>
 if(!google)return <span className="muted">Location unavailable</span>
 if(disclosure&&!compact)return <span className="directions-pair"><a className="share-location-button" href={google} target="_blank" rel="noopener noreferrer" aria-label={'Google Maps directions to '+retail.retail_name}>Google Maps</a><a className="share-location-button" href={wazeNavigation(retail.retail_name,retail.lat,retail.lng)!} target="_blank" rel="noopener noreferrer" aria-label={'Waze directions to '+retail.retail_name}>Waze</a></span>
 if(disclosure)return <a className={'share-location'+(compact?' compact-map':'')+' share-location-button'} href={google} target="_blank" rel="noopener noreferrer" aria-label={'Get directions to '+retail.retail_name}>{compact?<img className="route-pins" src="/mobile-assets/route-pins.png" alt="" width="26" height="26" />:'Directions'}</a>
 return <div className={'store-navigation'+(compact?' compact':'')} role="group" aria-label={'Navigate to '+retail.retail_name}>
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
  <a className="button" href={google} target="_blank" rel="noopener noreferrer" aria-label={'Open Google Maps for '+retail.retail_name}>{compact?'Maps':'Google Maps'}</a>
  {shareButton}{notice&&<span role="status" className="muted">{notice}</span>}
 </div>
}
