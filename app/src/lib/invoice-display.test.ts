import {describe,it,expect} from 'vitest'
import {invoiceItem,clientDebt,dispatchNote,clientPaymentStatus,type ProductSnapshot} from './invoice-display'
import {baghdadDay} from './reporting'

describe('customer invoice presentation and debt',()=>{
 it('uses the stored variant rather than a tracking SKU and separates model/brand',()=>{
  expect(invoiceItem({flavour:'Blueberry Razz',brand:'Example',product_line:'Example MTL',sku:'INTERNAL-HASH-ABC123'})).toEqual({name:'Blueberry Razz',brand:'Example',mode:'MTL'})
  expect(invoiceItem({flavour:'Coffee',product_line:'Pantry'}).mode).toBe('Pantry')
  expect(invoiceItem({sku:'PRIVATE-ID'}).name).toBe('Item details unavailable')
  expect(invoiceItem(null).name).toBe('Item details unavailable')
 })
 it('does not mislabel not-yet-due or unaged balances as overdue or net off another invoice',()=>{
  const row={id:'a',invoice_no:1,outlet_id:'client',due_date:'2026-11-20',outstanding:'10.25'}
  const debt=clientDebt([row,{...row,id:'b',due_date:'2026-11-21',outstanding:'2.05'},{...row,id:'c',due_date:null,outstanding:'1.10'},{...row,id:'d',outstanding:'0.00'},{...row,id:'e',outlet_id:'other',outstanding:'99.00'}],'client','2026-11-21')
  expect(debt.overdue).toBe('10.25');expect(debt.outstanding).toBe('13.40');expect(debt.unknown).toBe(1);expect(debt.invoices.map(row=>row.id)).toEqual(['a'])
 })
 it('flags duplicate invoices instead of doubling customer debt',()=>{const row={id:'a',invoice_no:1,outlet_id:'client',due_date:'2026-11-20',outstanding:'0.10'};expect(()=>clientDebt([row,row],'client','2026-11-21')).toThrow('Duplicate invoice')})
 it('moves a due-today invoice to overdue at Baghdad midnight, not UTC midnight',()=>{
  const invoice={id:'a',invoice_no:1,outlet_id:'client',due_date:'2026-11-20',outstanding:'0.10'}
  expect(clientDebt([invoice],'client',baghdadDay(new Date('2026-11-20T20:59:59Z'))).overdue).toBe('0.00')
  expect(clientDebt([invoice],'client',baghdadDay(new Date('2026-11-20T21:00:00Z'))).overdue).toBe('0.10')
 })
})

it('renders declared Pack quantities and matching selling prices without rescaling legacy history',async()=>{
 const {invoiceQuantity,invoiceSellingPrice}=await import('./invoice-display');const snapshot={contract_version:2,base_uom:'half_pack',packs_per_box:10};
 expect(invoiceQuantity(snapshot,3)).toBe('1 Pack · ½ Pack');expect(invoiceSellingPrice(snapshot,'9.95')).toBe('19.90');expect(invoiceSellingPrice(null,'9.95')).toBe('9.95');expect(invoiceQuantity(null,3)).toBe('3 (legacy unit)');
})

describe('dispatch note',()=>{
 const v2=(brand:string,flavour:string):ProductSnapshot=>({brand,flavour,contract_version:2,base_uom:'half_pack'})
 const header={store:'Clever',phone:'٠٧٥٠٨٨٨٢٢٢٦',location:'زنجلي, Nineveh'}
 it('groups items by brand with numbering that restarts and pack quantities',()=>{
  const lines=[
   {product_snapshot:v2('Lost Mary','Watermelon Mint'),quantity:5},{product_snapshot:v2('Lost Mary','Love dream_English'),quantity:11},
   {product_snapshot:v2('Lost Mary','Blue Raz Lemonade'),quantity:14},{product_snapshot:v2('KNZBAR','Martino'),quantity:2},{product_snapshot:v2('KNZBAR','Berry ice'),quantity:7},
  ]
  expect(dispatchNote(header,lines)).toBe([
   '🏬 Store: Clever','📞 Phone: 07508882226','📍 Location: زنجلي, Nineveh','','📦 Order Details','',
   '*LOST MARY*','1. Watermelon Mint | 2.5 Packs','2. Love dream_English | 5.5 Packs','3. Blue Raz Lemonade | 7 Packs','',
   '*KNZBAR*','1. Martino | 1 Pack','2. Berry ice | 3.5 Packs',
  ].join('\n'))
 })
 it('never includes prices or totals and keeps pipes, stars and line breaks out of the text',()=>{
  const text=dispatchNote({store:'A|B\nShop',phone:'1',location:'x'},[{product_snapshot:{...v2('B*rand','Fla|vour\nX'),unit_price:'9.99'} as ProductSnapshot,quantity:2}])
  expect(text).not.toMatch(/\$|9\.99|total|price/i)
  expect(text).toContain('🏬 Store: A B Shop');expect(text).toContain('*B RAND*');expect(text).toContain('1. Fla vour X | 1 Pack')
 })
 it('keeps the legacy-unit wording for old invoices and labels a missing brand',()=>{
  const text=dispatchNote(header,[{product_snapshot:{flavour:'Old',contract_version:1},quantity:3}])
  expect(text).toContain('*BRAND NOT RECORDED*');expect(text).toContain('1. Old | 3 (legacy unit)')
 })
})

describe('client payment status',()=>{
 const inv=(collected:string|number,outstanding:string|number)=>({collected,outstanding})
 it('says Paid when no invoice has a balance, and No invoices when there are none',()=>{
  expect(clientPaymentStatus([])).toBe('No invoices')
  expect(clientPaymentStatus([inv('100.00','0.00'),inv('50.50','0.00')])).toBe('Paid')
 })
 it('says Unpaid when dues exist and nothing was received toward them',()=>{
  expect(clientPaymentStatus([inv('0.00','100.00')])).toBe('Unpaid')
  expect(clientPaymentStatus([inv('0.00','100.00'),inv('0.00','20.00')])).toBe('Unpaid')
 })
 it('says Partially paid when some money was received toward an open invoice',()=>{
  expect(clientPaymentStatus([inv('40.00','60.00')])).toBe('Partially paid')
  expect(clientPaymentStatus([inv('0.00','100.00'),inv('10.00','5.00')])).toBe('Partially paid')
 })
 it('ignores settled invoices when judging open dues, and reads numeric strings exactly',()=>{
  expect(clientPaymentStatus([inv('100.00','0.00'),inv('0.00','75.00')])).toBe('Unpaid')
  expect(clientPaymentStatus([inv(0,0.01)])).toBe('Unpaid')
 })
})
