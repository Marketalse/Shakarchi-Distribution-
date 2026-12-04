import { useEffect, useRef, useState } from 'react'
import { db } from '../lib/db'
import { removeSurveyPhoto, stageSurveyPhoto } from '../lib/attachments'

/** Optional shelf photo for one survey response. The file stays on this device until the response syncs. */
export function SurveyPhoto({ draftId, ownerId, disabled, onError }: { draftId: string; ownerId: string; disabled?: boolean; onError: (message: string) => void }) {
  const [url, setUrl] = useState('')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let made = ''
    let active = true
    void db.attachments.get(draftId).then(p => { if (active && p) { made = URL.createObjectURL(p.blob); setUrl(made) } })
    return () => { active = false; if (made) URL.revokeObjectURL(made) }
  }, [draftId])
  async function pick(file?: File) {
    if (!file) return
    try {
      await stageSurveyPhoto(db, ownerId, draftId, file)
      setUrl(old => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(file) })
      onError('')
    } catch (failure) { onError(failure instanceof Error ? failure.message : String(failure)) }
    if (input.current) input.current.value = ''
  }
  async function remove() {
    await removeSurveyPhoto(db, draftId)
    setUrl(old => { if (old) URL.revokeObjectURL(old); return '' })
  }
  return <div className="survey-photo">
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={e => void pick(e.target.files?.[0])} />
    {url ? <><img src={url} alt="Shelf photo preview" />
      <div className="survey-photo-actions"><button type="button" disabled={disabled} onClick={() => input.current?.click()}>Retake photo</button><button type="button" disabled={disabled} onClick={() => void remove()}>Remove photo</button></div></>
      : <button type="button" disabled={disabled} onClick={() => input.current?.click()}>Add shelf photo (optional)</button>}
  </div>
}
