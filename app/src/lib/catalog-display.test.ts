import {it,expect} from 'vitest'
import {catalogMode,pageSlice,PAGE_SIZES} from './catalog-display'
it('uses explicit master-data type tokens without guessing from brand or partial words',()=>{expect(catalogMode('Lost Mary DTL')).toBe('DTL');expect(catalogMode('Series_mtl')).toBe('MTL');expect(catalogMode('DTL-special')).toBe('DTL');expect(catalogMode('LOST MARY')).toBe('');expect(catalogMode('DTLux')).toBe('')})

it('pages rows in blocks of 100 or 200 and clamps the page number',()=>{
 const rows=Array.from({length:1450},(_,i)=>i+1)
 expect(PAGE_SIZES).toEqual([100,200])
 const first=pageSlice(rows,1,100);expect(first.rows).toHaveLength(100);expect(first.rows[0]).toBe(1);expect(first).toMatchObject({page:1,pages:15,total:1450,from:1,to:100})
 const last=pageSlice(rows,15,100);expect(last.rows).toHaveLength(50);expect(last).toMatchObject({page:15,from:1401,to:1450})
 expect(pageSlice(rows,99,100).page).toBe(15);expect(pageSlice(rows,0,100).page).toBe(1);expect(pageSlice(rows,Number.NaN,100).page).toBe(1)
 expect(pageSlice(rows,2,200)).toMatchObject({pages:8,from:201,to:400})
})
it('handles an empty or exactly full list',()=>{
 expect(pageSlice([],1,100)).toEqual({rows:[],page:1,pages:1,total:0,from:0,to:0})
 expect(pageSlice(Array.from({length:100},(_,i)=>i),1,100)).toMatchObject({pages:1,from:1,to:100})
 expect(pageSlice(Array.from({length:101},(_,i)=>i),2,100)).toMatchObject({pages:2,from:101,to:101})
})
