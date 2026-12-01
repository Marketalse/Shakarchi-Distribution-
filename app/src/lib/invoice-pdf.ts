import {formatUsd,usdToIqd} from './money'
import {invoiceItem,type ProductSnapshot} from './invoice-display'
export type PdfInvoice={id:string;invoice_no:number;outlet_id?:string;total:string;collected:string;outstanding:string;payment_status:string;created_at:string;recipient_snapshot:{name?:string}|null}
/** Indicative IQD figure at the rate in force on the invoice date; omitted when no rate was in force. */
export type PdfIqd={iqd:string;rate:string}
export type PdfLine={id:string;quantity:number;unit_price:string;line_total:string;product_snapshot:ProductSnapshot|null}
/** Packs for the # column: new lines store half-packs, older lines keep their legacy unit. */
export const linePacks=(line:PdfLine)=>line.product_snapshot?.contract_version===2?line.quantity/2:line.quantity
/** Lines grouped by brand in first-seen order, each with the MTL/DTL types it contains. */
export function groupByBrand(lines:PdfLine[]){
 const groups=new Map<string,{brand:string;modes:string[];lines:PdfLine[]}>()
 for(const line of lines){const item=invoiceItem(line.product_snapshot),group=groups.get(item.brand)??{brand:item.brand==='—'?'Brand not recorded':item.brand,modes:[],lines:[]}
  if(item.mode!=='—'&&!group.modes.includes(item.mode))group.modes.push(item.mode);group.lines.push(line);groups.set(item.brand,group)}
 return [...groups.values()]
}
/** Canvas text uses the browser's Unicode/Arabic shaping; PDFs contain raster pages, not selectable text. */
export async function invoicePdf(invoice:PdfInvoice,lines:PdfLine[],iqd?:PdfIqd,clientBalance?:string):Promise<File>{
 if(!lines.length)throw Error('Invoice items are not ready. Sync and retry.')
 const {jsPDF}=await import('jspdf')
 if(document.fonts)await document.fonts.ready
 const pdf=new jsPDF({format:'a4',unit:'mm',compress:true}),canvas=document.createElement('canvas');canvas.width=1240;canvas.height=1754
 const ctx=canvas.getContext('2d')!;if(!ctx)throw Error('PDF rendering is unavailable.')
 const family='"Readex Pro", Arial, sans-serif';let y=0,pages=0
 const text=(value:string,x:number,row:number,width:number,size=24,bold=false)=>{ctx.font=`${bold?'600':'400'} ${size}px ${family}`;ctx.fillStyle='#1d2a44';const rtl=/[؀-ۿ]/.test(value);ctx.direction=rtl?'rtl':'ltr';ctx.textAlign=rtl?'right':'left';ctx.fillText(value,rtl?x+width:x,row)}
 /** Right-aligned text ending at x, used for number columns. */
 const right=(value:string,x:number,row:number,size=24,bold=false)=>{ctx.font=`${bold?'600':'400'} ${size}px ${family}`;ctx.fillStyle='#1d2a44';ctx.direction='ltr';ctx.textAlign='right';ctx.fillText(value,x,row)}
 const rule=(row:number,weight=2)=>{ctx.fillStyle='#1d2a44';ctx.fillRect(60,row,1120,weight)}
 const wrap=(value:string,width:number,size=24)=>{ctx.font=`400 ${size}px ${family}`;const result:string[]=[];let line='';for(const token of value.split(/\s+/)){const next=line?line+' '+token:token;if(ctx.measureText(next).width<=width){line=next;continue}if(line){result.push(line);line=''}let part='';for(const char of token){if(part&&ctx.measureText(part+char).width>width){result.push(part);part=char}else part+=char}line=part}if(line)result.push(line);return result}
 const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',dateStyle:'medium'}).format(new Date(invoice.created_at))
 function start(){ctx.fillStyle='white';ctx.fillRect(0,0,1240,1754);text('Invoice',60,110,1100,64,true);y=156;for(const name of wrap(`#${invoice.invoice_no} · ${invoice.recipient_snapshot?.name||'Client name unavailable'} · ${date} · ${invoice.payment_status}`,1120,22)){text(name,60,y,1120,22);y+=32}y+=30}
 function finish(){text(`Page ${pages+1}`,60,1716,1100,19);if(pages)pdf.addPage();pdf.addImage(canvas.toDataURL('image/jpeg',.94),'JPEG',0,0,210,297,undefined,'FAST');pages++}
 const ensure=(height:number)=>{if(y+height>1640){finish();start()}}
 const header=(brand:string,modes:string[])=>{text(brand,60,y,700,26,true);right(`Category [${modes.length?modes.join('/ '):'—'}]`,1180,y,24);rule(y+12);y+=50;text('#',60,y,60,22,true);text('Flavor',200,y,700,22,true);right('TTL',1180,y,22,true);rule(y+12,1);y+=44}
 start()
 for(const group of groupByBrand(lines)){
  ensure(160);header(group.brand,group.modes)
  for(const line of group.lines){const item=invoiceItem(line.product_snapshot),name=wrap(item.name,800)
   if(y+name.length*34+8>1640){finish();start();header(group.brand,group.modes)}
   right(String(linePacks(line)),150,y);text(name[0],200,y,800);right(formatUsd(line.line_total),1180,y)
   for(let i=1;i<name.length;i++){y+=34;text(name[i],200,y,800)}
   y+=38}
  y+=34
 }
 ensure(420);rule(y-10);text('TTL',60,y+24,100,24,true);right(String(lines.reduce((sum,line)=>sum+linePacks(line),0)),150,y+24,24,true);right(formatUsd(invoice.total),1180,y+24,24,true)
 rule(y+40);y+=84
 /** Label : value rows; IQD rows are light italic and appear only when a rate is on file. */
 const row=(label:string,value:string,iqdRow=false)=>{ctx.font=`${iqdRow?'italic 300':'400'} 22px ${family}`;ctx.fillStyle=iqdRow?'#6b7385':'#1d2a44';ctx.direction='ltr';ctx.textAlign='left';ctx.fillText(label,60,y);ctx.textAlign='right';ctx.fillText(value,560,y);ctx.fillStyle='#1d2a44';ctx.fillRect(330,y+10,230,1);y+=44}
 let remainingIqd:string|undefined;try{remainingIqd=iqd&&usdToIqd(invoice.outstanding,iqd.rate)}catch{/* shown only when computable */}
 row('Total Order :',formatUsd(invoice.total))
 if(iqd)row('Total IQD :',`${iqd.iqd} IQD`,true)
 row('Collected Amount :',formatUsd(invoice.collected))
 row('Remaining Debt :',formatUsd(invoice.outstanding))
 if(remainingIqd)row('Remaining IQD :',`${remainingIqd} IQD`,true)
 if(clientBalance!==undefined)row('Client Balance :',formatUsd(clientBalance))
 y+=40;ctx.font=`600 24px ${family}`;ctx.fillStyle='#1d2a44';ctx.textAlign='center';ctx.fillText('Thank you for your business',620,y)
 finish();return new File([pdf.output('blob')],`Invoice-${String(invoice.invoice_no).replace(/[^0-9A-Za-z-]/g,'')}.pdf`,{type:'application/pdf'})
}
