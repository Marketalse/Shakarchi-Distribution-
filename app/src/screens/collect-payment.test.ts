// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import {act,createElement as h} from 'react'
import {createRoot,type Root} from 'react-dom/client'
import {MemoryRouter,Routes,Route} from 'react-router-dom'
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest'
import {db} from '../lib/db'
import {QueuedLocally} from '../lib/offline'
import {paymentProblem} from '../lib/collect-payment'
const mock=vi.hoisted(()=>({post:vi.fn(),invoice:{id:'inv-1',invoice_no:9,outlet_id:'out-1',total:'4207.00',collected:'2400.00',outstanding:'1807.00',payment_status:'Partially paid',recipient_snapshot:{name:'Fixture client'}}}))
vi.mock('../lib/supabase',()=>({supabase:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:mock.invoice,error:null})})})})}}))
vi.mock('../lib/solo-api',async()=>{const real=await vi.importActual<typeof import('../lib/solo-api')>('../lib/solo-api');return{...real,soloApi:()=>({postCollection:mock.post})}})
import {CollectPayment} from './CollectPayment'

describe('paymentProblem',()=>{
  it('accepts an amount up to the remaining balance',()=>{
    expect(paymentProblem('500','1807.00')).toBeUndefined()
    expect(paymentProblem('1807.00','1807.00')).toBeUndefined()
  })
  it('refuses empty, zero, too many decimals and more than the balance',()=>{
    expect(paymentProblem('','10')).toMatch(/Enter an amount/)
    expect(paymentProblem('0','10')).toMatch(/above 0/)
    expect(paymentProblem('1.234','10')).toMatch(/two decimal/)
    expect(paymentProblem('10.01','10')).toMatch(/more than the remaining/)
  })
})

let host:HTMLDivElement,root:Root
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true})
const tick=async()=>{await act(async()=>{await new Promise(r=>setTimeout(r,30))})}
const render=()=>h(MemoryRouter,{initialEntries:['/collect/inv-1']},h(Routes,null,h(Route,{path:'/collect/:invoiceId',element:h(CollectPayment,{onSaved:()=>{}})})))
async function typeInto(input:HTMLInputElement,value:string){await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}))});await tick()}
const button=(text:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent?.trim()===text) as HTMLButtonElement
async function click(el:HTMLElement){await act(async()=>el.click());await tick()}
const amountInput=()=>host.querySelector('input[type="number"]') as HTMLInputElement
beforeEach(async()=>{await db.delete();await db.open();mock.post.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(render()));await tick();await tick()})
afterEach(async()=>{await act(async()=>root.unmount());host.remove();await db.delete()})

describe('CollectPayment screen',()=>{
  it('reads the invoice from the database and fills the full balance',async()=>{
    expect(host.textContent).toContain('Invoice #9')
    expect(host.textContent).toContain('$1,807.00')
    expect(host.textContent).toContain('Read from the database just now.')
    await click(button('Full balance'))
    expect(amountInput().value).toBe('1807.00')
  })
  it('blocks more than the remaining balance and saves nothing',async()=>{
    await typeInto(amountInput(),'2000')
    await click(button('Save payment'))
    expect(host.textContent).toContain('more than the remaining balance')
    expect(mock.post).not.toHaveBeenCalled()
  })
  it('posts a cash receipt for the invoice once and confirms it',async()=>{
    mock.post.mockResolvedValue({order_id:'inv-1',entry_id:'e1'})
    await typeInto(amountInput(),'500')
    await click(button('Save payment'))
    expect(mock.post).toHaveBeenCalledTimes(1)
    const command=mock.post.mock.calls[0][0]
    expect(command.request).toEqual({currency:'USD',settlement_currency:'USD',kind:'receipt',method:'cash',order_id:'inv-1',outlet_id:'out-1',amount:'500'})
    expect(typeof command.id).toBe('string')
    expect(host.textContent).toContain('Payment saved')
    expect(host.textContent).toContain('$500.00')
  })
  it('uses transfer when chosen',async()=>{
    mock.post.mockResolvedValue({order_id:'inv-1',entry_id:'e1'})
    await click(button('Transfer'))
    await typeInto(amountInput(),'100')
    await click(button('Save payment'))
    expect(mock.post.mock.calls[0][0].request.method).toBe('transfer')
  })
  it('says the payment is saved on the phone when offline, and does not claim it was recorded',async()=>{
    mock.post.mockRejectedValue(new QueuedLocally())
    await typeInto(amountInput(),'300')
    await click(button('Save payment'))
    expect(host.textContent).toContain('Saved on this phone')
    expect(host.textContent).not.toContain('Payment saved')
  })
  it('keeps the same operation id when the same payment is retried after a refusal',async()=>{
    mock.post.mockRejectedValueOnce(Object.assign(new Error('Owner access required'),{code:'42501'})).mockResolvedValue({order_id:'inv-1',entry_id:'e1'})
    await typeInto(amountInput(),'200')
    await click(button('Save payment'))
    expect(host.textContent).toContain('Owner access required')
    await click(button('Save payment'))
    expect(mock.post.mock.calls[0][0].id).toBe(mock.post.mock.calls[1][0].id)
  })
})
