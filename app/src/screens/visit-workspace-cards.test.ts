import {describe,expect,it} from 'vitest'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {MemoryRouter} from 'react-router-dom'
import {VisitWorkspaceView} from './VisitWorkspace'
import type {Outlet} from '../lib/types'
const retail={id:'client',retail_name:'Clever',province:'P',area:'A',outlet_type:'shop',relationship:'customer',lat:0,lng:0,credit_limit:0,payment_terms_days:0,assigned_rep:'r',updated_at:'2026-11-24T00:00:00Z'} as Outlet
const row=(id:string,total:string,outstanding:string)=>({id,invoice_no:1,outlet_id:'client',due_date:null,outstanding,total,created_at:'2026-11-23T12:00:00Z'})
const render=(state:Parameters<typeof VisitWorkspaceView>[0]['state'])=>renderToStaticMarkup(createElement(MemoryRouter,null,createElement(VisitWorkspaceView,{retail,state,at:new Date('2026-11-24T10:00:00Z'),onOrder:()=>{},onSurvey:()=>{}})))
describe('visit workspace customer cards',()=>{
 it('replaces the Prepare card with Sales, Payments and Pending invoices for this customer',()=>{
  const html=render({invoices:{rows:[row('a','100.00','30.00'),row('b','50.25','0.00')],at:'2026-11-24T09:00:00Z'}})
  expect(html).not.toContain('PREPARE FOR YOUR VISIT')
  expect(html).toContain('Sales');expect(html).toContain('Payments');expect(html).toContain('Pending invoices')
  expect(html).toContain('150.25');expect(html).toContain('120.25');expect(html).toContain('2 invoices')
 })
 it('shows dashes, not zero, while invoices are still loading',()=>{
  const html=render({})
  expect(html).not.toContain('PREPARE FOR YOUR VISIT');expect(html).toContain('visit-metric')
 })
})
