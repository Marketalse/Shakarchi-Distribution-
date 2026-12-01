import {describe,it,expect} from 'vitest'
import {groupByBrand,linePacks,type PdfLine} from './invoice-pdf'
const line=(id:string,brand:string,mode:string,q:number):PdfLine=>({id,quantity:q,unit_price:'3.60',line_total:'7.20',product_snapshot:{flavour:'F'+id,brand,mode,contract_version:2,base_uom:'half_pack'}})
describe('invoice PDF layout helpers',()=>{
  it('groups lines by brand in first-seen order and collects MTL/DTL types',()=>{
    const g=groupByBrand([line('1','KNZ Bar','DTL',2),line('2','Lost Mary','MTL',4),line('3','KNZ Bar','MTL',2)])
    expect(g.map(x=>x.brand)).toEqual(['KNZ Bar','Lost Mary'])
    expect(g[0].lines.length).toBe(2);expect(g[0].modes).toEqual(['DTL','MTL'])
  })
  it('shows whole packs for new lines',()=>{expect(linePacks(line('1','A','DTL',40))).toBe(20)})
})
