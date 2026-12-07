// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { db } from '../lib/db'
import { RetailDetail } from './BasicRetail'

vi.mock('../lib/config', async original => ({ ...await original<object>(), CLIENT_FOLLOWUP: true }))
// A client that never answers: the screen works from what is saved on the phone.
vi.mock('../lib/supabase', () => {
  const never: object = new Proxy(function () {}, { get: (_t, key) => key === 'then' ? () => {} : never, apply: () => never })
  return { supabase: never }
})

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('creates the reminder and shows it when a visit with no sale is finished', async () => {
  await db.local_meta.put({ key: 'workspace-owner', value: 'me' })
  await db.outlets.add({ id: 'a', retail_name: 'Shop', instagram: 'shop.name', updated_at: new Date().toISOString(), area: 'Area', province: 'Erbil', outlet_type: 'Retail', lat: 36, lng: 44, relationship: 'prospect', credit_limit: 0, payment_terms_days: 0, assigned_rep: 'me' })
  const host = document.body.appendChild(document.createElement('div'))
  const settle = () => act(() => new Promise(done => setTimeout(done, 100)))
  await act(async () => { createRoot(host).render(h(MemoryRouter, { initialEntries: ['/retails/a?action=order'] }, h(Routes, null,
    h(Route, { path: '/retails/:outletId', element: h(RetailDetail, { version: 0, ownerId: 'me', onCaptureChanged: () => {}, onSyncRequested: async () => {} }) })))) })
  await settle()
  expect(host.querySelector('a.instagram-link')!.getAttribute('href')).toBe('https://www.instagram.com/shop.name/')
  const finish = [...host.querySelectorAll('button')].find(b => b.textContent === 'Finish this visit')!
  await act(async () => finish.click())
  await settle()
  expect(host.querySelector('.next-visit')!.textContent).toContain('Reminder set for')
  expect((await db.commands.toArray()).map(c => c.rpc)).toEqual(['set_solo_visit_reminder'])
})
