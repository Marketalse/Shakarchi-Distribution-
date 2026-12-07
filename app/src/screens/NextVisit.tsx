import { useState } from 'react'
import { Link } from 'react-router-dom'
import { db } from '../lib/db'
import { dueDate, NEXT_VISIT_CHOICES } from '../lib/follow-up'
import { baghdadDay } from '../lib/reporting'
import { queueReminder, type FollowUp, type ReminderAction } from '../lib/visit-reminders'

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

export type DueVisit = { outletId: string; name: string; due: string }

/** The Follow up tab: one heading per visit day, oldest first. */
export function VisitsDue({ visits, onClose }: { visits: DueVisit[]; onClose: (outletId: string, action: 'done' | 'dismiss') => void }) {
  const today = baghdadDay(new Date())
  const tomorrow = baghdadDay(new Date(Date.now() + 86_400_000))
  const title = (due: string) => due < today ? 'Overdue · ' + day(due) : due === today ? 'Today · ' + day(due) : due === tomorrow ? 'Tomorrow · ' + day(due) : day(due)
  return <div className="visits-due">{[...new Set(visits.map(v => v.due))].sort().map(due => <section key={due} className="card">
    <h2 className={due <= today ? 'due' : ''}>{title(due)}</h2>
    <ul>{visits.filter(v => v.due === due).map(v => <li key={v.outletId}>
      <Link to={'/retails/' + v.outletId}><strong>{v.name}</strong></Link>
      <button type="button" onClick={() => onClose(v.outletId, 'done')}>Done</button>
      <button type="button" aria-label={'Dismiss reminder for ' + v.name} onClick={() => onClose(v.outletId, 'dismiss')}>✕</button>
    </li>)}</ul>
  </section>)}</div>
}
