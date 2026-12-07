import {toEnglishDigits} from '../lib/digits'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { db } from '../lib/db'
import { offlineOwner } from '../lib/offline'
import { recentFirst, isRecent, visitDates, RECENT_DAYS } from '../lib/client-list'
import type { Outlet } from '../lib/types'
import { MobileIcon } from './MobileIcon'
import { StoreNavigation } from './StoreNavigation'
import { CLIENT_FOLLOWUP } from '../lib/config'
import { openReminders, queueReminder } from '../lib/visit-reminders'
import { VisitsDue } from './NextVisit'
import { en as t } from '../i18n/en'

export function Outlets({ version }: { version: number }) {
  const [params]=useSearchParams()
  const creatingOrder=params.get('action')==='order'
  const startingSurvey=params.get('action')==='survey'
  const [outlets, setOutlets] = useState<Outlet[]>([])
  const [queued, setQueued] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [visits, setVisits] = useState<Map<string, number>>(new Map())
  const [filter, setFilter] = useState<'all' | 'recent' | 'followup'>(CLIENT_FOLLOWUP && params.get('filter') === 'followup' ? 'followup' : 'all')
  const [reminders, setReminders] = useState<Map<string, string>>(new Map())
  const [reminderError, setReminderError] = useState('')
  const loadReminders = () => offlineOwner(db).then(owner => openReminders(db, owner ?? '')).then(setReminders, () => setReminders(new Map()))

  useEffect(() => {
    void db.outlets.toArray().then(setOutlets)
    // Without saved visit history the list still works, ordered by date added.
    void offlineOwner(db).then(owner => visitDates(db, owner ?? '')).then(setVisits, () => setVisits(new Map()))
    if (CLIENT_FOLLOWUP) void loadReminders()
    void db.outbox.where('table').equals('outlets').toArray().then((items) => setQueued(new Set(items.map((i) => i.row_id))))
  }, [version])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const sorted = recentFirst(outlets, visits)
    const rows = filter === 'recent' ? sorted.filter((o) => isRecent(o, visits, new Date())) : filter === 'followup' ? sorted.filter((o) => reminders.has(o.id)) : sorted
    if (!q) return rows
    return rows.filter((o) => o.retail_name.toLowerCase().includes(q) || o.area.toLowerCase().includes(q) || toEnglishDigits(o.owner_phone ?? '').includes(toEnglishDigits(q)))
  }, [outlets, query, visits, filter, reminders])

  async function closeReminder(outletId: string, action: 'done' | 'dismiss') {
    try {
      const owner = await offlineOwner(db)
      if (!owner) throw Error('Open and verify this owner workspace online first.')
      await queueReminder(db, owner, outletId, action)
      setReminderError('')
      await loadReminders()
    } catch (e) { setReminderError(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <main>
      <div className="row">
        <h1>{creatingOrder?'Choose customer':startingSurvey?'Choose customer for survey':'Your clients'}</h1>
        <div className="outlet-primary-actions"><Link className="button primary" to="/outlets/new"><MobileIcon name="plus" size={20} />New client</Link><Link className="button primary" to="/?action=survey"><MobileIcon name="check" size={20} />Start survey</Link></div>
      </div>
      {reminderError && <p className="error" role="alert">{reminderError}</p>}
      <label className="mobile-search"><MobileIcon name="search" size={21} /><input type="search" placeholder={t.search} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t.search} /></label>
      <div className="period-toggle client-filter" role="group" aria-label="Filter clients">
        {([['all', 'All'], ['recent', `${RECENT_DAYS} Day`], ...(CLIENT_FOLLOWUP ? [['followup', 'Follow up'] as const] : [])] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label}</button>)}
      </div>
      <p className="client-count">{shown.length} {shown.length === 1 ? 'client' : 'clients'}</p>
      {outlets.length === 0 ? (
        <div className="empty"><img src="/mobile-assets/shop.svg" alt="" /><h2>Your client list starts here</h2><p>Add your first client to take orders and collect market data.</p></div>
      ) : shown.length === 0 ? (
        <p className="muted">{filter === 'followup' && !query.trim() ? 'No follow-ups.' : t.noMatch}</p>
      ) : filter === 'followup' && !creatingOrder && !startingSurvey ? (
        <VisitsDue visits={shown.map((o) => ({ outletId: o.id, name: o.retail_name, due: reminders.get(o.id)! }))} onClose={(id, action) => void closeReminder(id, action)} />
      ) : (
        <ul className="list">
          {shown.map((o) => (
            <li key={o.id} className="retail-row">
              <Link to={`/retails/${o.id}${creatingOrder?'?action=order':startingSurvey?'?action=survey':''}`} className="client-identity">
                <span className="client-avatar" aria-hidden="true">{o.retail_name.split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('')}</span>
                <span>
                  <strong>{o.retail_name}</strong>
                  <br />
                  <span className="muted">{o.area}</span>
                  {reminders.has(o.id) && <span className="visit-badge"> Follow-up</span>}
                </span>
                <span className="tags">
                  {queued.has(o.id) && <span className="tag warn">{t.waitingUpload}</span>}
                </span>
              </Link>
              <StoreNavigation retail={o} compact disclosure/>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
