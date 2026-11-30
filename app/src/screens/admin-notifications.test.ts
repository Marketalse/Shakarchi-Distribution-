// @vitest-environment jsdom
import {act,createElement as h} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {MemoryRouter} from 'react-router-dom'
import {afterEach,beforeEach,describe,expect,it} from 'vitest'
import {AdminNotifications,type FollowUp} from './AdminNotifications'
;(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true
const items:FollowUp[]=[
 {order_id:'o1',scheduled_at:'2026-11-25T09:21:00Z',invoice:{invoice_no:7,outstanding:'40.00',recipient_snapshot:{name:'Clever'}}},
 {order_id:'o2',scheduled_at:null,invoice:{invoice_no:12,outstanding:'1007.50',recipient_snapshot:null}},
]
let host:HTMLDivElement,root:Root
const mount=async(list:FollowUp[]|undefined)=>{await act(async()=>{root.render(h(MemoryRouter,null,h('main',null,h(AdminNotifications,{items:list,icon:h('i',null,'bell')}),h('p',{id:'elsewhere'},'page content'))))})}
const bell=()=>host.querySelector('button.admin-notification') as HTMLButtonElement
const panel=()=>host.querySelector('.admin-notification-panel')
beforeEach(()=>{host=document.createElement('div');document.body.append(host);root=createRoot(host)})
afterEach(async()=>{await act(async()=>root.unmount());host.remove()})
describe('admin notification bell',()=>{
 it('shows the count and stays closed until clicked',async()=>{
  await mount(items)
  expect(bell().getAttribute('aria-expanded')).toBe('false');expect(panel()).toBeNull()
  expect(bell().textContent).toContain('2');expect(bell().getAttribute('aria-label')).toBe('Collection follow-ups, 2 due')
 })
 it('opens a floating list with each follow-up linked to its own invoice',async()=>{
  await mount(items);await act(async()=>bell().click())
  expect(bell().getAttribute('aria-expanded')).toBe('true');expect(panel()).not.toBeNull()
  const links=[...panel()!.querySelectorAll('li a')] as HTMLAnchorElement[]
  expect(links.map(a=>a.getAttribute('href'))).toEqual(['/admin/collections?invoice=o1','/admin/collections?invoice=o2'])
  expect(links[0].textContent).toContain('Clever');expect(links[0].textContent).toContain('INV-0007');expect(links[0].textContent).toContain('$40.00')
  expect(links[1].textContent).toContain('Client name unavailable');expect(links[1].textContent).toContain('time unavailable');expect(links[1].textContent).toContain('$1,007.50')
  expect(panel()!.textContent).toContain('Open all collections');expect(host.querySelector('#elsewhere')).not.toBeNull()
 })
 it('closes with Escape and returns focus to the bell',async()=>{
  await mount(items);await act(async()=>bell().click())
  await act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))})
  expect(panel()).toBeNull();expect(document.activeElement).toBe(bell())
 })
 it('closes on a click outside, but not on a click inside the list',async()=>{
  await mount(items);await act(async()=>bell().click())
  await act(async()=>{panel()!.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))});expect(panel()).not.toBeNull()
  await act(async()=>{host.querySelector('#elsewhere')!.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))});expect(panel()).toBeNull()
 })
 it('closes when a follow-up is chosen and toggles with the bell',async()=>{
  await mount(items);await act(async()=>bell().click())
  await act(async()=>(panel()!.querySelector('li a') as HTMLAnchorElement).click());expect(panel()).toBeNull()
  await act(async()=>bell().click());expect(panel()).not.toBeNull();await act(async()=>bell().click());expect(panel()).toBeNull()
 })
 it('says so when nothing is due or data has not loaded',async()=>{
  await mount([]);await act(async()=>bell().click());expect(panel()!.textContent).toContain('No follow-ups due right now.')
  await act(async()=>bell().click());await mount(undefined);await act(async()=>bell().click())
  expect(panel()!.textContent).toContain('Follow-ups load with your admin data.');expect(bell().textContent).not.toMatch(/\d/)
 })
})
