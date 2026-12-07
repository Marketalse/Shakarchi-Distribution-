// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { db } from '../lib/db'
import { openReminders } from '../lib/visit-reminders'
import type { Outlet } from '../lib/types'
import { NextVisitCard } from './NextVisit'
import { Outlets } from './Outlets'
import { NewOutlet } from './NewOutlet'
import { ClientEdit } from './CaptureForms'

vi.mock('../lib/config', async original => ({ ...await original<object>(), CLIENT_FOLLOWUP: true }))
// The edit is checked as it is queued on the phone; the fake client never accepts the upload.
vi.mock('../lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'me' } } } }) } } }))
vi.mock('../lib/duplicate-check', () => ({ findExistingClient: async () => undefined }))
vi.mock('../lib/geo', () => ({ getPosition: async () => ({ lat: 36, lng: 44, accuracy_m: 5, captured_at: new Date().toISOString() }) }))
vi.mock('../lib/useServiceAreas', () => ({ useServiceAreas: () => ({ areas: [{ id: 'mosul', label: 'Mosul', province: 'Nineveh', active: true, version: 1 }] }) }))

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLElement
beforeEach(async () => {
  document.body.innerHTML = ''
  host = document.body.appendChild(document.createElement('div'))
  await Promise.all([db.outlets.clear(), db.commands.clear(), db.outbox.clear(), db.local_meta.clear()])
  await db.local_meta.put({ key: 'workspace-owner', value: 'me' })
})
const settle = () => act(() => new Promise(done => setTimeout(done, 60)))
const render = async (element: ReturnType<typeof h>) => { await act(async () => { createRoot(host).render(h(MemoryRouter, null, element)) }); await settle() }
const press = async (label: string) => {
  const button = [...host.querySelectorAll('button')].find(b => b.textContent!.trim().startsWith(label))
  if (!button) throw Error('No button ' + label)
  await act(async () => button.click()); await settle()
}
const type = async (input: Element, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
})
const requests = async () => (await db.commands.orderBy('queued_at').toArray()).map(c => c.request)
const shop = (id: string, retail_name: string): Outlet => ({ id, retail_name, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), area: 'Area', province: 'Erbil', outlet_type: 'Retail', lat: 36, lng: 44, relationship: 'prospect', credit_limit: 0, payment_terms_days: 0, assigned_rep: 'me' })

it('lets the rep change the new reminder to 4 days or a typed date', async () => {
  await render(h(NextVisitCard, { followUp: { kind: 'set', outletId: 'a', due: '2026-12-10' }, owner: 'me', onClose: () => {}, at: new Date('2026-12-07T09:00:00Z') }))
  expect(host.textContent).toContain('Next visit')
  await press('4 days')
  expect(await requests()).toEqual([{ outlet_id: 'a', action: 'schedule', due_date: '2026-12-11' }])
  await type(host.querySelector('input[type=date]')!, '2026-12-30')
  await press('Set date')
  expect((await requests()).at(-1)).toEqual({ outlet_id: 'a', action: 'schedule', due_date: '2026-12-30' })
})

it('offers lost, keep open or a date after the second visit with no sale', async () => {
  let closed = 0
  await render(h(NextVisitCard, { followUp: { kind: 'ask', outletId: 'a' }, owner: 'me', onClose: () => closed++ }))
  expect(host.textContent).toContain('No sale again')
  expect(host.querySelector('input[type=date]')).not.toBeNull()
  await press('Keep open')
  expect(await requests()).toEqual([])
  expect(closed).toBe(1)
  await press('Close as lost')
  expect(await requests()).toEqual([{ outlet_id: 'a', action: 'lost' }])
})

it('lists follow-ups under a day title in the Follow up tab, and completes one with a tap', async () => {
  await db.outlets.bulkAdd([shop('1', 'Due Shop'), shop('2', 'Quiet Shop')])
  await db.local_meta.put({ key: 'field-table:me:visit_reminders', value: JSON.stringify({ rows: [{ outlet_id: '1', status: 'open', due_date: '2020-01-01' }] }) })
  await render(h(Outlets, { version: 0 }))
  expect(host.querySelector('.visits-due')).toBeNull()
  await press('Follow up')
  expect(host.querySelector('.visits-due h2')!.textContent).toBe('Overdue · Wed 1 Jan')
  expect([...host.querySelectorAll('.visits-due li strong')].map(e => e.textContent)).toEqual(['Due Shop'])
  await press('Done')
  expect(host.querySelector('.visits-due')).toBeNull()
  expect(await openReminders(db, 'me')).toEqual(new Map())
})

it('saves a client with no Instagram, and refuses a badly typed one with a clear message', async () => {
  await render(h(NewOutlet, { repId: 'me', onSaved: () => {} }))
  const field = (text: string) => [...host.querySelectorAll('label')].find(l => l.textContent!.startsWith(text))!.querySelector('input,select')!
  await type(field('Shop name'), 'New Shop')
  await type(field('Outlet type'), 'Retail')
  const area = host.querySelector('input[list=mosul-areas]')!
  await type(area, host.querySelector('#mosul-areas option')!.getAttribute('value')!)
  const service = field('Service area') as HTMLSelectElement
  await type(service, service.options[1].value)
  await press('Capture at store')
  const save = async () => { await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await settle() }
  await type(field('Instagram'), 'not a name!')
  await save()
  expect(host.querySelector('[role=alert]')!.textContent).toContain('Enter the Instagram name like @shopname')
  expect(await db.outlets.count()).toBe(0)
  await type(field('Instagram'), '')
  await save()
  expect(await db.outlets.count()).toBe(1)
  expect((await db.outbox.toArray())[0].payload).not.toHaveProperty('instagram')
})

it('adds Instagram later from the profile edit, and refuses a badly typed one', async () => {
  await render(h(ClientEdit, { retail: shop('1', 'Old Shop'), onSaved: () => {} }))
  const input = host.querySelector('input[name=instagram]')!
  const save = async () => { await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }); await settle() }
  await type(input, 'https://facebook.com/shop')
  await save()
  expect(host.querySelector('[role=alert]')!.textContent).toContain('Enter the Instagram name')
  expect(await requests()).toEqual([])
  await type(input, 'https://www.instagram.com/Old.Shop/?hl=en')
  await save()
  expect(await requests()).toMatchObject([{ outlet_id: '1', fields: { instagram: 'old.shop' } }])
})
