// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { db } from '../lib/db'
import type { Outlet } from '../lib/types'
import { Outlets } from './Outlets'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const shop = (id: string, retail_name: string, daysAgo: number): Outlet => {
  const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString()
  return { id, retail_name, created_at: at, updated_at: at, area: 'Area', province: 'Erbil', outlet_type: 'Retail', lat: 36, lng: 44, relationship: 'prospect', credit_limit: 0, payment_terms_days: 0, assigned_rep: 'me' }
}

it('opens recent-first, and the Recent filter works together with search', async () => {
  await db.local_meta.put({ key: 'workspace-owner', value: 'me' })
  await db.outlets.bulkAdd([shop('1', 'Aaa Old', 200), shop('2', 'Bbb New', 1), shop('3', 'Ccc Visited', 100)])
  await db.local_meta.put({ key: 'field-table:me:visits', value: JSON.stringify({ rows: [{ outlet_id: '3', checked_in_at: new Date().toISOString() }] }) })
  const host = document.body.appendChild(document.createElement('div'))
  const names = () => [...host.querySelectorAll('li strong')].map(e => e.textContent)
  await act(async () => { createRoot(host).render(h(MemoryRouter, null, h(Outlets, { version: 0 }))) })
  await act(() => new Promise(done => setTimeout(done, 50)))
  expect(names()).toEqual(['Ccc Visited', 'Bbb New', 'Aaa Old'])
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent!.startsWith('Recent'))!.click())
  expect(names()).toEqual(['Ccc Visited', 'Bbb New'])
  const search = host.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'bbb')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(names()).toEqual(['Bbb New'])
})
