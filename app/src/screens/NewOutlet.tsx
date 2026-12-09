import { useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../lib/db'
import { createOutlet } from '../lib/outlet'
import { getPosition, type Position } from '../lib/geo'
import { findExistingClient } from '../lib/duplicate-check'
import { supabase } from '../lib/supabase'
import { CLIENT_FOLLOWUP, DUPLICATE_RADIUS_M, OUTLET_TYPES } from '../lib/config'
import { instagramHandle } from '../lib/follow-up'
import { useServiceAreas } from '../lib/useServiceAreas'
import { areaChoices } from '../lib/service-areas'
import { PHONE_LENGTH, PHONE_PLACEHOLDER, cleanPhone, phoneProblem } from '../lib/phone'
import type { Relationship } from '../lib/types'
import { AreaInput } from './AreaInput'
import { MOSUL_AREAS } from '../lib/mosul-areas'
import { en as t } from '../i18n/en'

export function NewOutlet({ repId, onSaved, adminMode=false }: { repId: string; onSaved: () => void; adminMode?:boolean }) {
  const navigate = useNavigate()
  const {areas}=useServiceAreas()
  const [f, setF] = useState({
    retail_name: '', owner_name: '', owner_phone: '', shop_phone: '', staff_name: '', staff_phone: '',
    province: '', area: '', address: '', outlet_type: '', instagram: '',
    relationship: 'prospect' as Relationship,
  })
  const [optionalContact, setOptionalContact] = useState(false)
  const [pos, setPos] = useState<Position | null>(null)
  const [gpsBusy, setGpsBusy] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const savingNow = useRef(false)
  const [existing, setExisting] = useState<{ id: string; name: string } | null>(null)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  async function locate() {
    setGpsBusy(true)
    setError(''); setPos(null)
    try { setPos(await getPosition()) } catch (e) { setError((e as Error).message) }
    setGpsBusy(false)
  }

  async function save() {
    setExisting(null)
    const phoneError = phoneProblem(f.owner_phone) ?? phoneProblem(f.staff_phone)
    if (phoneError) return setError(phoneError)
    if (!MOSUL_AREAS.includes(f.area)) return setError('Pick the area from the list.')
    if (!pos) return setError('Capture the store location before saving.')
    let instagram = ''
    try { instagram = instagramHandle(f.instagram) } catch (e) { return setError((e as Error).message) }
    const match = await findExistingClient(
      db,
      supabase,
      { retail_name: f.retail_name, owner_phone: f.owner_phone || undefined, staff_phone: f.staff_phone || undefined, lat: pos.lat, lng: pos.lng },
      DUPLICATE_RADIUS_M,
    )
    if (match) return setExisting({ id: match.id, name: match.retail_name })
    try {
      const { instagram: _typed, ...typed } = f
      const outlet = await createOutlet(db, {
        ...typed, ...(instagram ? { instagram } : {}),
        owner_name: f.owner_name || undefined, owner_phone: f.owner_phone || undefined,
        shop_phone: f.shop_phone || undefined, staff_name: f.staff_name || undefined,
        staff_phone: f.staff_phone || undefined, address: f.address || undefined,
        lat: pos.lat, lng: pos.lng, assigned_rep: repId,
        location_accuracy: pos.accuracy_m, location_captured_at: pos.captured_at, location_source: 'device_gps',
      })
      onSaved()
      navigate(`${adminMode?'/admin/clients':'/retails'}/${outlet.id}`, { replace: true })
    } catch (e) { setError((e as Error).message) }
  }

  // A second tap while the first save is still running is ignored, so one tap makes one client.
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (savingNow.current) return
    savingNow.current = true; setSaving(true)
    try { await save() } finally { savingNow.current = false; setSaving(false) }
  }

  return (
    <main>
      {!adminMode&&<h1>{t.newOutlet}</h1>}
      <form onSubmit={submit} className="form">
        <label>{t.form.name}<input required value={f.retail_name} onChange={set('retail_name')} /></label>
        <label>{t.form.type}
          <select required value={f.outlet_type} onChange={set('outlet_type')}><option value="">Choose outlet type</option>{OUTLET_TYPES.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        <label>Service area
          <select required value={f.province} onChange={set('province')}><option value="">Choose area</option>{areaChoices(areas).map(x => <option key={x.value} value={x.value}>{x.label}</option>)}</select>
        </label>
        <label>{t.form.area}<AreaInput value={f.area} onChange={v => setF({ ...f, area: v })} /></label>
        <label>{t.form.owner}<input value={f.owner_name} onChange={set('owner_name')} /></label>
        <label>{t.form.ownerPhone}<input type="tel" inputMode="numeric" autoComplete="off" maxLength={PHONE_LENGTH} placeholder={PHONE_PLACEHOLDER} value={f.owner_phone} onChange={(e) => setF({ ...f, owner_phone: cleanPhone(e.target.value) })} /></label>
        <button type="button" className="link optional-contact" aria-expanded={optionalContact} aria-controls="new-staff-contact" onClick={() => setOptionalContact(value => !value)}>{optionalContact ? 'Hide optional contact' : '+ Optional contact'}</button>
        {optionalContact && <div id="new-staff-contact" className="form">
          <label>Staff name<input autoComplete="off" value={f.staff_name} onChange={set('staff_name')} /></label>
          <label>Staff phone<input type="tel" inputMode="numeric" autoComplete="off" maxLength={PHONE_LENGTH} placeholder={PHONE_PLACEHOLDER} value={f.staff_phone} onChange={(e) => setF({ ...f, staff_phone: cleanPhone(e.target.value) })} /></label>
        </div>}
        <label>{t.form.address}<input value={f.address} onChange={set('address')} /></label>
        {CLIENT_FOLLOWUP && <label>Instagram (optional)<input autoComplete="off" autoCapitalize="none" placeholder="@shopname or instagram.com/shopname" value={f.instagram} onChange={set('instagram')} /></label>}
        <div>
          <span className="label">{t.form.gps}</span>
          <button type="button" className="wide" onClick={() => void locate()} disabled={gpsBusy}>
            {gpsBusy ? 'Capturing…' : pos ? 'Recapture location' : 'Capture at store'}
          </button>
        </div>
        {pos && <section className="card">
          <p role="status">Location captured</p>
          {pos.accuracy_m > 50 && <p className="warn-text">Location is approximate. Move outside and try again.</p>}
        </section>}
        {error && <p className="error" role="alert">{error}</p>}
        {existing && <p className="error" role="alert">
          This client is already recorded: <strong>{existing.name}</strong>.{' '}
          <button type="button" className="link" onClick={() => navigate(`${adminMode ? '/admin/clients' : '/retails'}/${existing.id}`)}>Open it</button>
        </p>}
        <div className="row">
          <button type="button" onClick={() => navigate(-1)}>{t.form.cancel}</button>
          <button className="primary" disabled={saving}>{saving ? 'Saving…' : t.form.save}</button>
        </div>
      </form>
    </main>
  )
}
