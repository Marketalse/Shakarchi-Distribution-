import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { formatUsd } from '../lib/money'

export type FollowUp = {
  order_id: string
  scheduled_at: string | null
  invoice: { invoice_no: number; outstanding: string | number; recipient_snapshot?: { name?: string } | null }
}
const when = (value: string | null) => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'time unavailable'
const invoiceLabel = (number: number) => 'INV-' + String(number).padStart(4, '0')

/** The bell: a count badge that opens a floating list of due collection follow-ups, without leaving the current page. */
export function AdminNotifications({ items, icon }: { items: FollowUp[] | undefined; icon: ReactNode }) {
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  const bell = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  useEffect(() => {
    if (!open) return
    const outside = (event: MouseEvent) => { if (wrapper.current && !wrapper.current.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); bell.current?.focus() } }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', escape) }
  }, [open])
  const count = items?.length
  const close = () => setOpen(false)
  return <div className="admin-notifications" ref={wrapper}>
    <button ref={bell} type="button" className="admin-notification" aria-haspopup="true" aria-expanded={open} aria-controls={panelId}
      aria-label={count === undefined ? 'Collection follow-ups' : `Collection follow-ups, ${count} due`} onClick={() => setOpen(value => !value)}>
      {icon}{count !== undefined && <span>{count}</span>}
    </button>
    {open && <section id={panelId} className="admin-notification-panel" aria-label="Collection follow-ups">
      <header><strong>Collection follow-ups</strong>{count ? <small>{count} due</small> : null}</header>
      {items === undefined ? <p role="status">Follow-ups load with your admin data.</p>
        : !items.length ? <p>No follow-ups due right now.</p>
        : <ul>{items.map(item => <li key={item.order_id}>
          <Link to={'/admin/collections?invoice=' + item.order_id} onClick={close}>
            <span><strong>{item.invoice.recipient_snapshot?.name || 'Client name unavailable'}</strong><small>{invoiceLabel(item.invoice.invoice_no)} · due {when(item.scheduled_at)}</small></span>
            <b>{formatUsd(item.invoice.outstanding)}</b>
          </Link>
        </li>)}</ul>}
      <footer><Link to="/admin/collections" onClick={close}>Open all collections</Link></footer>
    </section>}
  </div>
}
