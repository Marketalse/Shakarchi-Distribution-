import 'fake-indexeddb/auto'
import {afterEach,describe,expect,it,vi} from 'vitest'
import {LocalDb} from './db'
import {bindWorkspaceOwner,openCaptureSession,newSurveyDraft,saveSurveyDraft} from './capture-store'
import {visitPayments,visitTotals,lastCompletedVisit,visitRows,localVisitWork,type VisitInvoice} from './visit-workspace'
const at=new Date('2026-11-24T10:00:00Z')
const invoice=(id:string,due_date:string|null,outstanding='10.10',outlet_id='client'):VisitInvoice=>({id,invoice_no:1,outlet_id,due_date,outstanding,total:'10.10',created_at:'2026-11-23T12:00:00Z'})
const dbs:LocalDb[]=[]
async function setup(){const db=new LocalDb('visit-prep-'+crypto.randomUUID());dbs.push(db);await bindWorkspaceOwner(db,'owner');return db}
afterEach(async()=>{vi.unstubAllGlobals();for(const db of dbs.splice(0))await db.delete()})
describe('read-only visit preparation',()=>{
 it('includes every unpaid invoice but keeps due today and unknown dates out of overdue',()=>{const rows=[invoice('old','2026-11-23'),invoice('today','2026-11-24'),invoice('unknown',null),invoice('paid','2026-11-20','0.00'),invoice('other','2026-11-20','100.00','other')];const r=visitPayments(rows,'client',at);expect(r.pending).toHaveLength(3);expect(r.outstanding).toBe('30.30');expect(r.overdue).toBe('10.10');expect(r.unknown).toBe(1)})
 it('rejects duplicate financial identities rather than doubling a balance',()=>{expect(()=>visitPayments([invoice('same',null),invoice('same',null)],'client',at)).toThrow('Duplicate invoice')})
 it('chooses only the customer’s latest completed visit, excluding unfinished stops',()=>{expect(lastCompletedVisit([{id:'open',outlet_id:'client',checked_in_at:'2026-11-24T09:00:00Z',checked_out_at:null},{id:'done',outlet_id:'client',checked_in_at:'2026-11-23T09:00:00Z',checked_out_at:'2026-11-23T10:00:00Z'},{id:'other',outlet_id:'other',checked_in_at:'2026-11-24T09:00:00Z',checked_out_at:'2026-11-24T10:00:00Z'}],'client')?.id).toBe('done')})
 it('rejects invalid visit chronology',()=>{expect(()=>lastCompletedVisit([{id:'bad',outlet_id:'client',checked_in_at:'2026-11-24T10:00:00Z',checked_out_at:'2026-11-24T09:00:00Z'}],'client')).toThrow('Visit dates')})
 it('uses owner-bound cached rows offline without starting a visit',async()=>{const db=await setup();vi.stubGlobal('navigator',{onLine:false});await db.local_meta.put({key:'field-table:owner:solo_invoice_balances',value:JSON.stringify({at:'2026-11-23T12:00:00Z',rows:[invoice('one',null),invoice('other',null,'50.00','other')]})});const result=await visitRows<VisitInvoice>(db,null,'owner','client','solo_invoice_balances','*');expect(result.rows.map(r=>r.id)).toEqual(['one']);expect(result.at).toBe('2026-11-23T12:00:00Z');expect(await db.capture_sessions.count()).toBe(0);expect(await db.commands.count()).toBe(0)})
 it('does not fabricate an empty history when an offline source is unavailable',async()=>{const db=await setup();vi.stubGlobal('navigator',{onLine:false});await expect(visitRows(db,null,'owner','client','visits','*')).rejects.toThrow('Not available offline yet')})
 it('rejects another owner before returning cached records',async()=>{const db=await setup();await expect(visitRows(db,null,'other','client','visits','*')).rejects.toThrow('owner mismatch')})
 it('finds local unfinished work without changing session or frozen draft state',async()=>{const db=await setup();const session=await openCaptureSession(db,'owner','client');const draft={...newSurveyDraft(session),version_id:'version',brand_id:'brand',raw_answers:{answer:'saved'}};await saveSurveyDraft(db,draft);await db.local_meta.put({key:'order-draft:owner:client',value:JSON.stringify({lines:{sku:0.5}})});const before=await db.capture_drafts.toArray();const result=await localVisitWork(db,'owner','client');expect(result.hasOrder).toBe(true);expect(result.session?.id).toBe(session.id);expect(result.drafts).toHaveLength(1);expect(result.forms).toBeUndefined();expect(await db.capture_drafts.toArray()).toEqual(before);expect(await db.capture_sessions.count()).toBe(1);expect(await db.commands.count()).toBe(0)})
})

describe('customer sales and payments (approved metric contract)',()=>{
 const sale=(id:string,total:string,created_at:string,outlet_id='client'):VisitInvoice=>({...invoice(id,null,total,outlet_id),total,created_at})
 const pay=(id:string,order_id:string|null,amount:string,collected_at:string)=>({id,order_id,outlet_id:'client',amount,collected_at})
 const rows=[sale('a','100.00','2026-11-20T09:00:00Z'),sale('b','50.25','2026-11-24T09:00:00Z'),sale('c','9.00','2026-11-24T09:00:00Z','other')]
 it('sales is this customer\'s issued invoices; payments is the net allocated ledger, so a refund lowers payments and never sales',()=>{
  const ledger=[pay('1','a','60.00','2026-11-21T09:00:00Z'),pay('2','a','-10.00','2026-11-24T08:00:00Z'),pay('3','b','50.25','2026-11-24T09:30:00Z'),pay('4','c','9.00','2026-11-24T09:30:00Z')]
  expect(visitTotals(rows,ledger,'client','all',at)).toEqual({invoices:2,sales:'150.25',payments:'100.25'})
 })
 it('an overpaid invoice shows the full cash received, not the invoice total',()=>{
  expect(visitTotals([sale('a','80.00','2026-11-24T09:00:00Z')],[pay('1','a','100.00','2026-11-24T09:00:00Z')],'client','all',at).payments).toBe('100.00')
 })
 it('excludes cash that is not allocated to one of this customer\'s invoices',()=>{
  const ledger=[pay('1',null,'25.00','2026-11-24T09:00:00Z'),pay('2','zzz','5.00','2026-11-24T09:00:00Z'),pay('3','a','1.00','2026-11-24T09:00:00Z')]
  expect(visitTotals(rows,ledger,'client','all',at).payments).toBe('1.00')
 })
 it('cohorts sales by invoice time and payments by payment time at the Baghdad day boundary',()=>{
  const dayAt=new Date('2026-11-24T10:00:00Z')
  const edge=[sale('early','10.00','2026-11-23T20:59:59Z'),sale('late','20.00','2026-11-23T21:00:00Z')]
  expect(visitTotals(edge,[pay('1','early','10.00','2026-11-23T21:00:00Z'),pay('2','late','5.00','2026-11-23T20:59:59Z')],'client','today',dayAt)).toEqual({invoices:1,sales:'20.00',payments:'10.00'})
 })
 it('reports unavailable payments as null, not zero, and an empty customer as exact zero',()=>{
  expect(visitTotals(rows,undefined,'client','all',at).payments).toBeNull()
  expect(visitTotals(rows,[],'nobody','all',at)).toEqual({invoices:0,sales:'0.00',payments:'0.00'})
 })
 it('rejects duplicate invoice or payment identities rather than doubling a total',()=>{
  expect(()=>visitTotals([invoice('same',null),invoice('same',null)],[],'client','all',at)).toThrow('Duplicate invoice')
  expect(()=>visitTotals(rows,[pay('x','a','1.00','2026-11-24T09:00:00Z'),pay('x','a','1.00','2026-11-24T09:00:00Z')],'client','all',at)).toThrow('Duplicate payment')
 })
})
