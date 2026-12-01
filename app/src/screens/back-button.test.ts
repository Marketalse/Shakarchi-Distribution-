// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import {act,createElement as h} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {MemoryRouter,Routes,Route} from 'react-router-dom'
import {beforeEach,afterEach,it,expect,vi} from 'vitest'
import {db} from '../lib/db'
import {bindWorkspaceOwner} from '../lib/capture-store'
vi.mock('../lib/supabase',()=>({supabase:{}}))
vi.mock('../lib/solo-api',()=>({soloApi:()=>({issueInvoice:vi.fn()})}))
vi.mock('../lib/catalog',()=>({fieldCatalog:async()=>[{id:'sku-1',brand:'TEST',product_line:'Test DTL',flavour:'Fixture product',selling_price:6.4,items_per_half_pack:5,packs_per_box:10}]}))
vi.mock('./InvoicePdfActions',()=>({InvoicePdfActions:()=>h('span',null,'PDF actions')}))
vi.mock('./CaptureForms',()=>({DynamicSurvey:()=>h('div',null,'Survey handoff')}))
import {RetailDetail} from './BasicRetail'
const owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',outlet='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
let host:HTMLDivElement,root:Root
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
const tick=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,25))})}
const render=()=>h(MemoryRouter,{initialEntries:[`/retails/${outlet}?action=order`]},h(Routes,null,h(Route,{path:'/retails/:outletId',element:h(RetailDetail,{version:0,ownerId:owner,onCaptureChanged:()=>{},onSyncRequested:async()=>{}})}),h(Route,{path:'/',element:h('div',null,'All stores page')})))
async function click(element:Element){await act(async()=>(element as HTMLElement).click());await tick()}
const back=()=>host.querySelector('.back-btn') as HTMLElement
beforeEach(async()=>{await db.delete();await db.open();await bindWorkspaceOwner(db,owner);await db.outlets.put({id:outlet,retail_name:'Fixture client',assigned_rep:owner,area:'Fixture',province:'Test',outlet_type:'test',lat:33,lng:44}as never);host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(render()));await tick();await tick()})
afterEach(async()=>{await act(async()=>root.unmount());host.remove();await db.delete()})

it('has one back button that always goes one step back',async()=>{
  expect(host.querySelectorAll('.back-btn').length).toBe(1)
  expect(host.textContent).not.toContain('All stores')
  expect(back().getAttribute('aria-label')).toBe('Back to retail details')
  await click(host.querySelector('[aria-label="Increase Fixture product"]')!)
  await click([...host.querySelectorAll('button')].find(b=>b.textContent?.includes('View Cart'))!)
  expect(host.textContent).toContain('Review order')
  expect(host.textContent).not.toContain('Dispatch note') // the dispatch note exists only after an order is made
  expect(host.querySelectorAll('.back-btn').length).toBe(1)
  expect(host.textContent).not.toContain('Back to products')
  expect(back().getAttribute('aria-label')).toBe('Back to products')
  await click(back())
  expect(host.textContent).not.toContain('Review order')
  expect(back().getAttribute('aria-label')).toBe('Back to retail details')
  await click(back())
  expect(back().getAttribute('aria-label')).toBe('Back to all stores')
  await click(back())
  expect(host.textContent).toContain('All stores page')
})
