import {toEnglishDigits} from './digits'
import {packBreakdown} from './pack'
import { multiplyUsd, sumUsd, usdCents } from './money'

export type ProductSnapshot = { flavour?: string; name?: string; brand?: string; product_line?: string; mode?: string; sku?: string; contract_version?: number; base_uom?: string; selected_quantity?: number; items_per_half_pack?: number; packs_per_box?: number }
export function invoiceItem(snapshot: ProductSnapshot | null) {
  const name = snapshot?.flavour?.trim() || snapshot?.name?.trim()
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  const line = snapshot?.product_line?.trim() || ''
  const mode = snapshot?.mode?.trim() || line.match(/(?:^|[\s_-])(MTL|DTL)(?:$|[\s_-])/i)?.[1]?.toUpperCase() || line || '—'
  return { name: name && !uuid.test(name) ? name : 'Item details unavailable', brand: snapshot?.brand?.trim() || '—', mode }
}
export type ClientBalance = {id:string;invoice_no:number;outlet_id:string;due_date:string|null;outstanding:string|number}
export function clientDebt(invoices: ClientBalance[], outletId:string, today:string) {
  if(new Set(invoices.map(row=>row.id)).size !== invoices.length)throw Error('Duplicate invoice rows. Refresh before relying on these balances.')
  const open=invoices.filter(row=>row.outlet_id===outletId && usdCents(row.outstanding)>0n)
  const overdue=open.filter(row=>row.due_date && row.due_date<today).sort((a,b)=>a.due_date!.localeCompare(b.due_date!))
  return {outstanding:sumUsd(open.map(row=>row.outstanding)),overdue:sumUsd(overdue.map(row=>row.outstanding)),invoices:overdue,unknown:open.filter(row=>!row.due_date).length}
}

/** Historical line values are not rescaled. New lines explicitly store integral half-packs. */
export function invoiceQuantity(snapshot: ProductSnapshot | null, quantity: number) {
 return snapshot?.contract_version === 2 && snapshot.base_uom === 'half_pack' ? (snapshot.packs_per_box ? packBreakdown(quantity / 2,snapshot.packs_per_box) : `${quantity / 2} Packs`) : `${quantity} (legacy unit)`
}
export function invoiceUnit(snapshot: ProductSnapshot | null) { return snapshot?.contract_version === 2 ? ' / Pack' : ' / legacy unit' }

export function invoiceSellingPrice(snapshot: ProductSnapshot | null, price: string | number) { return snapshot?.contract_version === 2 ? multiplyUsd(price,2) : String(price) }

const oneLine = (value: unknown) => String(value ?? '').replace(/[\r\n|*]+/g, ' ').replace(/\s+/g, ' ').trim() || '—'
function dispatchQuantity(snapshot: ProductSnapshot | null, quantity: number) {
  if (snapshot?.contract_version === 2 && snapshot.base_uom === 'half_pack') {
    const packs = quantity / 2
    return `${packs} ${packs === 1 ? 'Pack' : 'Packs'}`
  }
  return invoiceQuantity(snapshot, quantity)
}
/** Plain-text dispatch note for the warehouse: store header, then items grouped by brand. Never includes prices or totals. */
export function dispatchNote(
  header: { store: string; phone: string; location: string },
  lines: { product_snapshot: ProductSnapshot | null; quantity: number }[],
) {
  const groups = new Map<string, string[]>()
  for (const line of lines) {
    const item = invoiceItem(line.product_snapshot)
    const brand = item.brand === '—' ? 'BRAND NOT RECORDED' : oneLine(item.brand).toUpperCase()
    const rows = groups.get(brand) ?? []
    rows.push(`${rows.length + 1}. ${oneLine(item.name)} | ${oneLine(dispatchQuantity(line.product_snapshot, line.quantity))}`)
    groups.set(brand, rows)
  }
  return [
    '🏬 Store: ' + oneLine(header.store), '📞 Phone: ' + oneLine(toEnglishDigits(header.phone)), '📍 Location: ' + oneLine(header.location),
    '', '📦 Order Details',
    ...[...groups].flatMap(([brand, rows]) => ['', `*${brand}*`, ...rows]),
  ].join('\n')
}

export type ClientPaymentStatus = 'Paid' | 'Partially paid' | 'Unpaid' | 'No invoices'
/** Where a client stands on dues. Only invoices with a balance count: none left is Paid; some money received toward the open ones is Partially paid; none is Unpaid. */
export function clientPaymentStatus(invoices: { collected: string | number; outstanding: string | number }[]): ClientPaymentStatus {
  if (!invoices.length) return 'No invoices'
  const open = invoices.filter(row => usdCents(row.outstanding) > 0n)
  if (!open.length) return 'Paid'
  return open.some(row => usdCents(row.collected) > 0n) ? 'Partially paid' : 'Unpaid'
}
