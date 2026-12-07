import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../lib/db'
import { dueDate, NEXT_VISIT_CHOICES } from '../lib/follow-up'
import { baghdadDay } from '../lib/reporting'
import { openReminders, queueReminder, type FollowUp, type ReminderAction } from '../lib/visit-reminders'

const day = (date: string) => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const message = (e: unknown) => e instanceof Error ? e.message : String(e)

/** Pop-up after a visit with no sale: adjust the new reminder, or decide what to do the second time. */
export function NextVisitCard({ followUp, owner, onClose, at = new Date() }: { followUp: FollowUp; owner: string; onClose: () => void; at?: Date }) {
  const [due, setDue] = useState(followUp.kind === 'set' ? followUp.due : '')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const today = baghdadDay(at)
  async function send(action: ReminderAction, date?: string) {
    try { await queueReminder(db, owner, followUp.outletId, action, date); setError(''); if (date) setDue(date); return true }
    catch (e) { setError(message(e)); return false }
  }
  async function setDate() {
    if (!typed || typed < today) return setError('Pick today or a later date.')
    await send('schedule', typed)
  }
  return <div className="survey-prompt-backdrop"><section className="card survey-prompt next-visit" role="dialog" aria-modal="true" aria-labelledby="next-visit-title">
    <h2 id="next-visit-title">{followUp.kind === 'set' ? 'Next visit' : 'No sale again'}</h2>
    {followUp.kind === 'set'
      ? <><p role="status">Reminder set for <strong>{day(due)}</strong>.</p>
        <div className="next-visit-choices">{NEXT_VISIT_CHOICES.map(days => <button key={days} type="button" aria-pressed={due === dueDate(at, days)} onClick={() => void send('schedule', dueDate(at, days))}>{days} days</button>)}</div></>
      : <p>{due ? <>Reminder set for <strong>{day(due)}</strong>.</> : 'Second visit with no sale. What next?'}</p>}
    <label>Another date<input type="date" min={today} value={typed} onChange={e => setTyped(e.target.value)} /></label>
    <button type="button" onClick={() => void setDate()}>Set date</button>
    {error && <p className="error" role="alert">{error}</p>}
    {followUp.kind === 'ask' && !due
      ? <><button type="button" onClick={onClose}>Keep open</button><button type="button" onClick={() => void send('lost').then(ok => { if (ok) onClose() })}>Close as lost</button></>
      : <button type="button" className="primary" onClick={onClose}>OK</button>}
  </section></div>
}

/** Always on the client page: see, set, move or close the next visit without finishing a visit first. */
export function NextVisitSection({ outletId, owner }: { outletId: string; owner: string }) {
  const [due, setDue] = useState<string>()
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    const live = liveQuery(() => openReminders(db, owner)).subscribe({ next: open => setDue(open.get(outletId)), error: e => setError(message(e)) })
    return () => live.unsubscribe()
  }, [outletId, owner])
  const today = baghdadDay(new Date())
  async function send(action: ReminderAction, date?: string) {
    try { await queueReminder(db, owner, outletId, action, date); setError(''); setTyped('') }
    catch (e) { setError(message(e)) }
  }
  return <section className="card next-visit" aria-label="Next visit">
    <h2>Next visit</h2>
    <p role="status">{due ? <>{due < today ? 'Overdue: ' : 'Reminder set for '}<strong>{day(due)}</strong></> : 'No reminder set.'}</p>
    <div className="next-visit-choices">{NEXT_VISIT_CHOICES.map(days => <button key={days} type="button" aria-pressed={due === dueDate(new Date(), days)} onClick={() => void send('schedule', dueDate(new Date(), days))}>In {days} days</button>)}</div>
    <label>Another date<input type="date" min={today} value={typed} onChange={e => setTyped(e.target.value)} /></label>
    <button type="button" onClick={() => typed && typed >= today ? void send('schedule', typed) : setError('Pick today or a later date.')}>Set date</button>
    {due && <div className="next-visit-choices next-visit-close"><button type="button" onClick={() => void send('done')}>Done</button><button type="button" onClick={() => void send('dismiss')}>Remove</button></div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}

export type DueVisit = { outletId: string; name: string; due: string }

export function VisitsDue({ visits, onClose }: { visits: DueVisit[]; onClose: (outletId: string, action: 'done' | 'dismiss') => void }) {
  const today = baghdadDay(new Date())
  if (!visits.length) return null
  return <section className="card visits-due" aria-label="Visits to make">
    <h2>Visits to make</h2>
    <ul>{[...visits].sort((a, b) => a.due.localeCompare(b.due)).map(v => <li key={v.outletId}>
      <Link to={'/retails/' + v.outletId}><strong>{v.name}</strong><span className={'visit-badge' + (v.due <= today ? ' due' : '')}>{v.due < today ? 'Overdue · ' + day(v.due) : v.due === today ? 'Due today' : day(v.due)}</span></Link>
      <button type="button" onClick={() => onClose(v.outletId, 'done')}>Done</button>
      <button type="button" aria-label={'Dismiss reminder for ' + v.name} onClick={() => onClose(v.outletId, 'dismiss')}>✕</button>
    </li>)}</ul>
  </section>
}
