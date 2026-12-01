import '../back-button.css'
/** One round back button for the retail pages (the owner's supplied design, in the app palette).
 *  Hover on a desktop shows the label; on a phone the arrow is enough and the label is read by screen readers. */
export function BackButton({label,onClick}:{label:string;onClick:()=>void}){
 return <button type="button" className="back-btn" aria-label={label} title={label} data-label={label} onClick={onClick}>
  <svg viewBox="0 0 384 512" aria-hidden="true"><path d="M214.6 41.4c-12.5-12.5-32.8-12.5-45.3 0l-160 160c-12.5 12.5-12.5 32.8 0 45.3s32.8 12.5 45.3 0L160 141.2V448c0 17.7 14.3 32 32 32s32-14.3 32-32V141.2L329.4 246.6c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3l-160-160z"/></svg>
 </button>
}
