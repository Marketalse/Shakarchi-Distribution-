import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '../lib/db'
import { fieldTable } from '../lib/offline'
import type { FxVersion } from '../lib/money'
import { supabase } from '../lib/supabase'
import { operation, soloApi } from '../lib/solo-api'
import { RATE_NO_EXPIRY } from '../lib/rate-pending'

/** Owner-only: enter a manual IQD-per-USD rate. The database rejects non-owner requests. */
export function RateUpdate({ onSaved }: { onSaved: () => void }) {
  const navigate = useNavigate()
  const [rate, setRate] = useState('')
  const [source, setSource] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    void fieldTable<FxVersion & { rate_source?: string }>(db, 'fx_rate_versions').then((rows) => {
      if (!active) return
      if (!rows?.length) return
      const latest = [...rows].sort((a, b) => Number(b.version) - Number(a.version))[0]
      setRate(String(latest.exchange_rate_used))
      setSource(latest.rate_source ?? '')
    })
    return () => { active = false }
  }, [])

  async function save() {
    setError(''); setNotice('')
    const value = rate.trim()
    if (!/^\d+(\.\d{1,8})?$/.test(value) || Number(value) <= 0) return setError('Enter a rate above 0 (IQD per $1).')
    if (!source.trim()) return setError('Enter the rate source.')
    if (!supabase) return setError('Connect to the internet to update the rate.')
    setBusy(true)
    try {
      await soloApi(supabase).publishRate(operation({
        exchange_rate_used: value,
        rate_source: source.trim(),
        valid_until: RATE_NO_EXPIRY,
      }))
      setNotice('Rate saved.')
      onSaved()
      navigate('/dashboard', { replace: true })
    } catch (failure) {
      const code = (failure as Error & { code?: string }).code
      setError(code === 'P0001' ? 'Enter a rate above 0 and its source.' : (failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <main className="mobile-overview">
    <h2>Update exchange rate</h2>
    <p className="muted">Owner only. Saves the rate for all invoices and payments until you save a new one.</p>
    <form className="form" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <label>IQD per $1<input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} required /></label>
      <label>Source<input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Parallel-market source or dealer" required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button className="primary wide" disabled={busy}>{busy ? 'Saving…' : 'Save rate'}</button>
    </form>
    <p><Link to="/dashboard">Cancel</Link></p>
  </main>
}
