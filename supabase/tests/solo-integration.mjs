import { fileURLToPath } from 'node:url'
const { PGlite } = await import(process.env.PGLITE_MODULE_URL || '@electric-sql/pglite')
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
process.on('uncaughtException',e=>{console.error(e.message,e.where||'',e.stack?.split('\n').filter(l=>l.includes('check.mjs')).join('\n'));process.exit(1)});
process.on('unhandledRejection', e=>{console.error(e.message,e.where||'',e.stack?.split('\n').filter(l=>l.includes('check.mjs')).join('\n'));process.exit(1)});
const db = new PGlite()
const root = fileURLToPath(new URL('../migrations/',import.meta.url))
const setupSQL=`
create role authenticated;
create role anon;
create schema auth;
create schema storage;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit int, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql immutable as
$$ select string_to_array($1, '/') $$;
grant usage on schema public, auth, storage to authenticated;
grant all on storage.objects to authenticated;
alter default privileges grant all on tables to authenticated;
alter default privileges grant usage on sequences to authenticated;
`;
await db.exec(setupSQL);
for(const file of ['001_initial_schema.sql','002_basic_retail_workflows.sql'])await db.exec(await readFile(root+file,'utf8'));
const owner='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const outlet='11111111-1111-1111-1111-111111111111',sku='22222222-2222-2222-2222-222222222222';
await db.exec(`
insert into auth.users values ('${owner}'),('${other}');
insert into profiles(id,full_name,role) values('${owner}','Owner','owner'),('${other}','Other','rep');
insert into outlets(id,retail_name,lat,lng,province,area,outlet_type,assigned_rep,created_by)
values('${outlet}','Synthetic Shop',33,44,'Baghdad','Area','Grocery','${owner}','${owner}');
insert into products(id,sku,brand,product_line,flavour,wholesale_price,cost_price) values('${sku}','SYN1','Synthetic','Line','Variant',10000,6000);
`);
for(const file of ['003_solo_database_foundation.sql','004_solo_finance_operations.sql','005_owner_catalog_and_surveys.sql','006_catalog_boundaries.sql','007_product_brand_validation.sql'])
  await db.exec(await readFile(root+file,'utf8'));
await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${owner}',false);`);
let sequence=100;
function id(){return '99999999-9999-4999-8999-'+String(sequence++).padStart(12,'0');}
async function rpc(name,operation,payload){return (await db.query(`select public.${name}($1,$2) as result`,[operation,JSON.stringify(payload)])).rows[0].result;}
async function balances(order){return(await db.query('select * from solo_invoice_balances where id=$1',[order])).rows[0];}
const visit=id(),order=id();
const payload={outlet_id:outlet,visit_id:visit,terms_days:7,items:[{sku_id:sku,quantity:10,price:10000}],initial_amount:60000,method:'cash'};
const issued=await rpc('issue_solo_invoice',order,payload);
assert.deepEqual(await rpc('issue_solo_invoice',order,payload),issued);
await assert.rejects(rpc('issue_solo_invoice',order,{...payload,initial_amount:50000}),/different payload/);
assert.equal(Number((await balances(order)).outstanding),40000);
assert.equal((await db.query('select count(*)::int as n from reminder_history')).rows[0].n,1);
const bad=id();
await assert.rejects(rpc('issue_solo_invoice',bad,{...payload,visit_id:id(),items:[{sku_id:sku,quantity:2,price:1}]}),/price or quantity/);
assert.equal((await db.query('select count(*)::int as n from orders where id=$1',[bad])).rows[0].n,0);
const payment=id(),receipt={order_id:order,outlet_id:outlet,kind:'receipt',amount:40000,method:'cash'};
const posted=await rpc('post_solo_collection',payment,receipt);
await rpc('post_solo_collection',payment,receipt);
assert.equal((await balances(order)).payment_status,'Paid');
assert.equal((await db.query('select status from collection_reminders where order_id=$1',[order])).rows[0].status,'settled');
await assert.rejects(rpc('post_solo_collection',id(),receipt),/exceeds/);
const refund=id();
await rpc('post_solo_collection',refund,{...receipt,kind:'refund',receipt_id:posted.entry_id,amount:5000,reason:'Synthetic refund'});
assert.equal(Number((await balances(order)).outstanding),5000);
assert.equal((await db.query('select status from collection_reminders where order_id=$1',[order])).rows[0].status,'pending');
await assert.rejects(rpc('post_solo_collection',id(),{...receipt,kind:'refund',receipt_id:posted.entry_id,amount:36000,reason:'Too much'}),/exceeds/);
const initial=(await db.query("select id from payments where operation_id=$1",[order])).rows[0].id;
const correction=id();
await rpc('post_solo_collection',correction,{...receipt,kind:'correction',receipt_id:initial,amount:50000,reason:'Correct amount'});
assert.equal(Number((await balances(order)).outstanding),15000);
await assert.rejects(rpc('post_solo_collection',id(),{...receipt,kind:'correction',receipt_id:initial,amount:50000,reason:'Again'}),/prior correction/);
await assert.rejects(db.query('update payments set amount=1 where id=$1',[initial]),/permission denied/);
assert.equal(Number((await db.query('select amount from payments where id=$1',[initial])).rows[0].amount),60000);
const future=new Date(Date.now()+7*86400000).toISOString();
await rpc('reschedule_solo_reminder',id(),{order_id:order,scheduled_at:future});
const rows=await db.query('select * from reminder_history where order_id=$1',[order]);
assert.equal(rows.rows.at(-1).reason,'rescheduled');
await assert.rejects(rpc('reschedule_solo_reminder',id(),{order_id:order,scheduled_at:'2000-01-01T00:00:00Z'}),/Future/);
await assert.rejects(rpc('post_solo_collection',id(),{...receipt,outlet_id:other}),/mismatch/);
await assert.rejects(db.query(
 "insert into products(sku,product_line,flavour,wholesale_price,brand) values('MISSING-BRAND','Test','Missing',100,'Typed name only')"
),error=>error.code==='23502' && /Choose a brand in brand_id/.test(error.message));
await assert.rejects(db.query(
 "insert into products(sku,product_line,flavour,wholesale_price,brand_id) values('UNKNOWN-BRAND','Test','Unknown',100,$1)",[id()]
),error=>error.code==='23503' && /does not exist/.test(error.message));
const competitorImport=id();
await rpc('import_solo_data',competitorImport,{kind:'brands',rows:[{name:'Approved competitor',is_own:false}]});
const competitorBrand=(await db.query("select id from survey_brands where name='Approved competitor'")).rows[0].id;
await rpc('import_solo_data',id(),{kind:'products',rows:[
 {sku:'COMP-1',product_line:'Competitor line',flavour:'Variant',brand_id:competitorBrand,wholesale_price:5000},
 {sku:'COMP-2',product_line:'Competitor line',flavour:'Other',brand_id:competitorBrand}
]});
const competitorProduct=(await db.query("select id from products where sku='COMP-1'")).rows[0].id;
assert.equal((await db.query('select * from solo_active_catalog where id=$1',[competitorProduct])).rows.length,0);
assert.equal((await db.query('select * from solo_competitor_catalog')).rows.length,2);
const ownBrand=(await db.query('select brand_id from products where id=$1',[sku])).rows[0].brand_id;
await assert.rejects(db.query('update products set is_own_brand=true where id=$1',[competitorProduct]),/classification/);
await assert.rejects(db.query('update survey_brands set is_own=true where id=$1',[competitorBrand]),/associated products/);
const competitorAttempt=id();
await assert.rejects(rpc('issue_solo_invoice',competitorAttempt,{...payload,visit_id:id(),items:[{sku_id:competitorProduct,quantity:1,price:5000}]}),/Competitor products/);
assert.equal((await db.query('select * from orders where id=$1',[competitorAttempt])).rows.length,0);
await db.exec('reset role');
assert.equal((await db.query('select * from wsd_private.operations where id=$1',[competitorAttempt])).rows.length,0);
await db.exec('set role authenticated');
await assert.rejects(rpc('import_solo_data',id(),{kind:'observations',rows:[{
 outlet_id:outlet,visit_id:id(),kind:'competitor_price',brand_id:ownBrand,product_id:sku,price:100
}]}),/active competitor/);
await rpc('import_solo_data',id(),{kind:'observations',rows:[{
 outlet_id:outlet,visit_id:id(),kind:'competitor_price',brand_id:competitorBrand,product_id:competitorProduct,price:5000
}]});
assert.equal((await db.query('select * from market_observations')).rows.length,1);
const version=id(),questions=[{id:'availability',label:'Available?',type:'boolean',required:true},{id:'facings',label:'Facings',type:'number',required:true}];
await rpc('publish_solo_survey',version,{title:'Shelf check',questions});
const run={brand_id:competitorBrand,product_id:competitorProduct,outlet_id:outlet,visit_id:visit,version_id:version,answers:{availability:false,facings:0}};
await rpc('submit_solo_survey',id(),run);
await assert.rejects(rpc('submit_solo_survey',id(),{...run,answers:{availability:'yes',facings:2}}),/Invalid answer/);
await assert.rejects(rpc('submit_solo_survey',id(),{...run,answers:{facings:2}}),/Required/);
const brandImport=id();
await rpc('import_solo_data',brandImport,{kind:'brands',rows:[{name:'Import Brand',is_own:true}]});
const brand=(await db.query("select id from survey_brands where name='Import Brand'")).rows[0].id;
await assert.rejects(rpc('import_solo_data',id(),{kind:'products',rows:[
 {sku:'SYN2',product_line:'L2',flavour:'V2',brand_id:brand,wholesale_price:5000},
 {sku:'SYN3',product_line:'L3',flavour:'V3',brand_id:brand,wholesale_price:-1}]}),/Valid SKU/);
assert.equal((await db.query("select count(*)::int as n from products where sku='SYN2'")).rows[0].n,0);
await db.query('update survey_brands set active=false where id=(select brand_id from products where id=$1)',[sku]);
await assert.rejects(rpc('issue_solo_invoice',id(),{...payload,visit_id:id()}),/inactive/);
await db.exec(`select set_config('request.jwt.claim.sub','${other}',false);`);
assert.equal((await db.query('select * from solo_invoice_balances')).rows.length,0);
await assert.rejects(db.query("insert into survey_brands(name,is_own) values('Unauthorized brand',false)"),/row-level security/);
assert.equal((await db.query('update products set active=false where id=$1 returning id',[sku])).rows.length,0);
assert.equal((await db.query('select * from products')).rows.length,0);
for(const name of ['issue_solo_invoice','post_solo_collection','publish_solo_survey','reschedule_solo_reminder','import_solo_data'])
  await assert.rejects(rpc(name,id(),{}),/Owner access/);
await db.exec('reset role;set role anon;');
await assert.rejects(rpc('post_solo_collection',id(),receipt),/permission denied/);
console.log('PASS · migrations 001–007 · actionable brand validation · classification consistency · competitor invoice rejection · competitor-only surveys · invoice retry/payload/rollback · receipts/refunds/corrections · reminder lifecycle · immutable history · survey typing · atomic imports · inactive brands · owner/anon isolation');
await db.exec('reset role');
const undo=await readFile(fileURLToPath(new URL('../rollbacks/006_catalog_boundaries.sql',import.meta.url)),'utf8');
await assert.rejects(db.exec(undo),/Deactivate competitor products/);
await db.exec('rollback');
await db.query('update products set active=false where not is_own_brand');
const originalCount=(await db.query('select count(*)::int as n from products')).rows[0].n;
await db.exec(undo);
assert.equal((await db.query('select count(*)::int as n from products')).rows[0].n,originalCount);
assert.equal(Number((await db.query('select outstanding from solo_invoice_balances where id=$1',[order])).rows[0].outstanding),15000);
console.log('PASS · behavioral rollback preserves product rows and invoice balances; active competitors require deactivation.');
await assert.rejects(db.exec(await readFile(root+'008_usd_manual_fx.sql','utf8')), /approved currency conversion plan/);
await db.exec('rollback');
assert.equal((await db.query("select column_default from information_schema.columns where table_name='products' and column_name='currency'")).rows[0].column_default, "'IQD'::text");
console.log('PASS · USD cutover refuses existing monetary data without changing its currency.');
await db.close();

// The USD cutover is tested on a separate empty database.
const usdDb = new PGlite()
await usdDb.exec(setupSQL)
for (const file of ['001_initial_schema.sql', '002_basic_retail_workflows.sql']) {
  await usdDb.exec(await readFile(root + file, 'utf8'))
}
await usdDb.exec("insert into auth.users values ('" + owner + "'), ('" + other + "');" +
  "insert into profiles(id,full_name,role) values ('" + owner + "','Owner','owner'),('" + other + "','Other','rep');")
for (const file of [
  '003_solo_database_foundation.sql', '004_solo_finance_operations.sql',
  '005_owner_catalog_and_surveys.sql', '006_catalog_boundaries.sql',
  '007_product_brand_validation.sql', '008_usd_manual_fx.sql',
]) await usdDb.exec(await readFile(root + file, 'utf8'))
const usdBrand = id()
await usdDb.query("insert into survey_brands(id,name,is_own) values($1,'USD Brand',true)", [usdBrand])
await usdDb.query("insert into products(id,brand_id,product_line,flavour,sku,wholesale_price,cost_price)" +
  " values($1,$2,'USD line','Variant','USD-SKU',10,6)", [sku, usdBrand])
await usdDb.query("insert into outlets(id,retail_name,lat,lng,province,area,outlet_type,assigned_rep,created_by)" +
  " values($1,'USD Shop',33,44,'Baghdad','Test','Retail',$2,$2)", [outlet, owner])
await assert.rejects(usdDb.query("update products set currency='IQD' where id=$1", [sku]), /usd_only/)
await usdDb.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + owner + "',false);")
async function usdRpc(name, operation, request) {
  return (await usdDb.query('select public.' + name + '($1,$2) as result', [operation, JSON.stringify(request)])).rows[0].result
}
const usdInvoice = id()
const usdRequest = {
  currency: 'USD', outlet_id: outlet, terms_days: 7, initial_amount: '0', method: 'cash',
  items: [{ sku_id: sku, quantity: 10, price: '10.00' }],
}
await assert.rejects(usdRpc('issue_solo_invoice', id(), { ...usdRequest, currency: 'IQD' }), /USD currency confirmation/)
await usdRpc('issue_solo_invoice', usdInvoice, usdRequest)
const rateA = id()
const rateRequest = {
  exchange_rate_used: '1500', rate_source: 'Synthetic manual parallel rate',
  valid_until: new Date(Date.now() + 3600000).toISOString(),
}
await usdRpc('publish_solo_fx_rate', rateA, rateRequest)
assert.deepEqual(await usdRpc('publish_solo_fx_rate', rateA, rateRequest), { rate_version_id: rateA })
await assert.rejects(usdRpc('publish_solo_fx_rate', id(), { ...rateRequest, exchange_rate_used: '0' }), /positive/)
const localOperation = id()
const localRequest = {
  currency: 'USD', settlement_currency: 'IQD', rate_version_id: rateA,
  source_amount: '60000', order_id: usdInvoice, outlet_id: outlet, kind: 'receipt', method: 'cash',
}
const firstReceipt = await usdRpc('post_solo_collection', localOperation, localRequest)
const snapshot = (await usdDb.query('select * from payment_fx_snapshots where operation_id=$1', [localOperation])).rows[0]
assert.equal(Number(snapshot.usd_amount), 40)
assert.equal(Number(snapshot.exchange_rate_used), 1500)
const rateB = id()
await usdRpc('publish_solo_fx_rate', rateB, { ...rateRequest, exchange_rate_used: '1600' })
assert.deepEqual(await usdRpc('post_solo_collection', localOperation, localRequest), firstReceipt)
await assert.rejects(usdRpc('post_solo_collection', id(), localRequest), /Rate changed/)
const secondReceipt = await usdRpc('post_solo_collection', id(), { ...localRequest, rate_version_id: rateB, source_amount: '16000' })
assert.equal(Number((await usdDb.query('select outstanding from solo_invoice_balances where id=$1', [usdInvoice])).rows[0].outstanding), 50)
const rateC = id()
await usdRpc('publish_solo_fx_rate', rateC, { ...rateRequest, exchange_rate_used: '1700' })
await usdRpc('post_solo_collection', id(), {
  ...localRequest, kind: 'correction', receipt_id: secondReceipt.entry_id,
  rate_version_id: rateB, source_amount: '8000', reason: 'Correct original local cash',
})
await assert.rejects(usdRpc('post_solo_collection', id(), {
  ...localRequest, kind: 'correction', receipt_id: firstReceipt.entry_id,
  rate_version_id: rateC, source_amount: '30000', reason: 'Incorrect revaluation',
}), /original rate/)
await usdRpc('post_solo_collection', id(), {
  ...localRequest, kind: 'refund', receipt_id: firstReceipt.entry_id,
  rate_version_id: rateC, source_amount: '8500', reason: 'Local refund at current rate',
})
assert.equal(Number((await usdDb.query('select outstanding from solo_invoice_balances where id=$1', [usdInvoice])).rows[0].outstanding), 60)
assert.equal(Number((await usdDb.query('select total from solo_invoice_balances where id=$1', [usdInvoice])).rows[0].total), 100)
assert.equal(Number((await usdDb.query('select usd_amount from payment_fx_snapshots where operation_id=$1', [localOperation])).rows[0].usd_amount), 40)
await assert.rejects(usdDb.query('update fx_rate_versions set exchange_rate_used=1 where id=$1', [rateA]), /permission denied/)
await assert.rejects(usdDb.query('update products set wholesale_price=1 where id=$1', [sku]), /permission denied/)
await usdRpc('update_solo_product', id(), {
  id: sku, currency: 'USD', brand_id: usdBrand, sku: 'USD-SKU', product_line: 'USD line',
  flavour: 'Variant', wholesale_price: '11.00', cost_price: '6.00', active: true,
})
assert.equal(Number((await usdDb.query('select total from solo_invoice_balances where id=$1', [usdInvoice])).rows[0].total), 100)
await assert.rejects(usdRpc('import_solo_data', id(), { kind: 'products', rows: [] }), /USD currency confirmation/)
await usdDb.exec('reset role')
const expiredRate = id()
// Insert an already-expired fixture as database administrator to test stale-rate denial.
await usdDb.query("insert into fx_rate_versions(id,exchange_rate_used,rate_timestamp,valid_until,rate_source,created_by)" +
  " values($1,1800,now()-interval '2 hours',now()-interval '1 hour','Expired test fixture',$2)", [expiredRate, owner])
await usdDb.query('update wsd_private.fx_current_rate set rate_id=$1', [expiredRate])
await usdDb.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + owner + "',false);")
await assert.rejects(usdRpc('post_solo_collection', id(), { ...localRequest, rate_version_id: expiredRate }), /expired/)
assert.deepEqual(await usdRpc('post_solo_collection', localOperation, localRequest), firstReceipt)
await usdDb.exec("select set_config('request.jwt.claim.sub','" + other + "',false);")
assert.equal((await usdDb.query('select * from fx_rate_versions')).rows.length, 0)
await assert.rejects(usdRpc('publish_solo_fx_rate', id(), rateRequest), /Owner access/)
await assert.rejects(usdRpc('post_solo_collection', id(), localRequest), /Owner access/)
console.log('PASS · USD-only amounts · currency-intent checks · immutable manual rates and settlement snapshots · stale-rate rejection · partial settlements · original-rate corrections · refunds · owner isolation.')
await usdDb.exec('reset role');
await usdDb.exec(await readFile(root + '009_inactive_catalog_metadata.sql', 'utf8'));
await usdDb.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + owner + "',false);");
const unpriced = {sku:'INACTIVE-TEST',brand_id:usdBrand,product_line:'Unstocked line',flavour:'Mint',active:false,wholesale_price:null,puffs:20000,units_per_carton:100,retail_price:null};
await usdRpc('import_solo_data',id(),{currency:'USD',kind:'products',rows:[unpriced]});
const inactiveProduct=(await usdDb.query("select * from products where sku='INACTIVE-TEST'")).rows[0];
assert.equal(inactiveProduct.is_own_brand,true);
assert.equal(inactiveProduct.wholesale_price,null);
assert.equal(inactiveProduct.puffs,20000);
assert.equal(inactiveProduct.units_per_carton,100);
assert.equal((await usdDb.query('select * from solo_active_catalog where id=$1',[inactiveProduct.id])).rows.length,0);
await assert.rejects(usdDb.query('update products set active=true where id=$1',[inactiveProduct.id]),/own_catalog_price_required/);
await assert.rejects(usdRpc('issue_solo_invoice',id(),{...usdRequest,items:[{sku_id:inactiveProduct.id,quantity:1,price:'0'}]}),/no rows/);
await assert.rejects(usdRpc('import_solo_data',id(),{currency:'USD',kind:'products',rows:[{...unpriced,sku:'BAD-META',puffs:1.5}]}),/whole-number/);
await usdRpc('update_solo_product',id(),{...unpriced,id:inactiveProduct.id,active:true,wholesale_price:'8.00',retail_price:'9.50',currency:'USD'});
const activated=(await usdDb.query('select * from solo_active_catalog where id=$1',[inactiveProduct.id])).rows[0];
assert.equal(Number(activated.wholesale_price),8);
assert.equal(Number(activated.retail_price),9.5);
assert.equal(Number((await usdDb.query('select total from solo_invoice_balances where id=$1',[usdInvoice])).rows[0].total),100);
console.log('PASS · inactive unpriced own catalog · activation guard · order exclusion · metadata precision · existing invoices preserved.');
await usdDb.exec('reset role');
await usdDb.exec(await readFile(root + '010_shared_visit_lifecycle.sql','utf8'));
await usdDb.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + owner + "',false);");
const visitCandidate=id();
const opened=(await usdDb.query("select open_solo_visit($1,$2,'order') as id",[visitCandidate,outlet])).rows[0].id;
const resumed=(await usdDb.query("select open_solo_visit($1,$2,'survey') as id",[id(),outlet])).rows[0].id;
assert.equal(opened,resumed);
const finishOperation=id();
const finished=await usdRpc('finish_solo_visit',finishOperation,{visit_id:opened});
assert.deepEqual(await usdRpc('finish_solo_visit',finishOperation,{visit_id:opened}),finished);
assert.ok((await usdDb.query('select checked_out_at from visits where id=$1',[opened])).rows[0].checked_out_at);
const nextVisit=(await usdDb.query("select open_solo_visit($1,$2,'survey') as id",[id(),outlet])).rows[0].id;
assert.notEqual(nextVisit,opened);
await usdDb.exec("select set_config('request.jwt.claim.sub','" + other + "',false);");
await assert.rejects(usdDb.query("select open_solo_visit($1,$2,'order')",[id(),outlet]),/Owner access/);
console.log('PASS · shared order/survey shop stop · explicit finish/replay · next visit · second-user denial.');
await usdDb.exec('reset role');
await usdDb.exec(await readFile(root + '011_capture_once_location.sql','utf8'));
await usdDb.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + owner + "',false);");
const locationClient=(await usdDb.query('select * from outlets where id=$1',[outlet])).rows[0];
assert.equal(locationClient.location_accuracy,null);
await assert.rejects(usdDb.query('update outlets set lat=1 where id=$1',[outlet]),/permission denied/);
await assert.rejects(usdDb.query("insert into visits(id,outlet_id,rep_id,checked_in_at,start_source,lat,lng) values($1,$2,$3,now(),'survey',33,44)",[id(),outlet,owner]),/reuse the client location/);
const correctionId=id(),correctionPayload={outlet_id:outlet,expected_updated_at:locationClient.updated_at.toISOString(),lat:33.25,lng:44.25,location_accuracy:12,location_captured_at:new Date().toISOString(),reason:'Synthetic correction'};
const locationResult=await usdRpc('correct_solo_client_location',correctionId,correctionPayload);
assert.deepEqual(await usdRpc('correct_solo_client_location',correctionId,correctionPayload),locationResult);
const locationAfter=(await usdDb.query('select * from outlets where id=$1',[outlet])).rows[0];
assert.equal(locationAfter.lat,33.25);assert.equal(locationAfter.location_accuracy,12);
await assert.rejects(usdRpc('correct_solo_client_location',id(),{...correctionPayload,expected_updated_at:locationAfter.updated_at.toISOString(),lat:91}),/Valid captured coordinates/);
await usdDb.query("select open_solo_visit($1,$2,'order')",[id(),outlet]);
assert.equal((await usdDb.query('select lat from outlets where id=$1',[outlet])).rows[0].lat,33.25);
await usdDb.exec("select set_config('request.jwt.claim.sub','" + other + "',false);");
await assert.rejects(usdRpc('correct_solo_client_location',id(),correctionPayload),/Owner access/);
console.log('PASS · capture-once metadata · explicit correction/replay · direct-write denial · no new visit coordinates · owner isolation.');
await usdDb.exec('reset role');
await usdDb.exec(await readFile(root + '012_client_and_observation_operations.sql','utf8'));
await usdDb.exec("set role authenticated; select set_config('request.jwt.claim.sub','" + owner + "',false);");
const beforeClient=(await usdDb.query('select * from outlets where id=$1',[outlet])).rows[0];
const clientEdit=id();
const editPayload={outlet_id:outlet,expected_updated_at:beforeClient.updated_at.toISOString(),fields:{retail_name:'Updated synthetic client'}};
await usdRpc('update_solo_client',clientEdit,editPayload);
await usdRpc('update_solo_client',clientEdit,editPayload);
await assert.rejects(usdRpc('update_solo_client',id(),{...editPayload,fields:{assigned_rep:other}}),/changed|Unsupported/);
assert.equal((await usdDb.query('select retail_name from outlets where id=$1',[outlet])).rows[0].retail_name,'Updated synthetic client');
await usdRpc('import_solo_data',id(),{kind:'brands',rows:[{name:'Observation competitor',is_own:false}]});
const cb=(await usdDb.query("select id from survey_brands where name='Observation competitor'")).rows[0].id;
await usdRpc('import_solo_data',id(),{currency:'USD',kind:'products',rows:[{sku:'OBS-COMP',brand_id:cb,product_line:'Competitor line',flavour:'Mint',wholesale_price:null}]});
const cp=(await usdDb.query("select id from products where sku='OBS-COMP'")).rows[0].id;
const observation=id(),observationPayload={currency:'USD',outlet_id:outlet,visit_id:nextVisit,kind:'competitor_price',brand_id:cb,product_id:cp,price:'9.50',facings:0};
await usdRpc('submit_solo_observation',observation,observationPayload);
await usdRpc('submit_solo_observation',observation,observationPayload);
assert.equal((await usdDb.query('select count(*)::int as n from market_observations where id=$1',[observation])).rows[0].n,1);
await assert.rejects(usdRpc('submit_solo_observation',id(),{...observationPayload,brand_id:usdBrand,product_id:sku}),/competitor/);
await assert.rejects(usdRpc('submit_solo_observation',id(),{...observationPayload,price:'9.501'}),/two decimals/);
const editedClient=(await usdDb.query('select * from outlets where id=$1',[outlet])).rows[0];
assert.equal(editedClient.lat,33.25);
await assert.rejects(usdRpc('update_solo_client',id(),{...editPayload,expected_updated_at:editedClient.updated_at.toISOString(),fields:{lat:34}}),/Unsupported/);
await assert.rejects(usdRpc('update_solo_client',id(),editPayload),/changed/);
await assert.rejects(usdRpc('submit_solo_observation',id(),{...observationPayload,shelf_width_cm:'NaN'}),/Shelf width/);
await usdDb.exec("select set_config('request.jwt.claim.sub','" + other + "',false);");
await assert.rejects(usdRpc('update_solo_client',id(),editPayload),/Owner access/);
await assert.rejects(usdRpc('submit_solo_observation',id(),observationPayload),/Owner access/);
console.log('PASS · client identity-preserving edit and replay · competitor observation precision/targeting/replay.');
await usdDb.exec('reset role');
await usdDb.exec(await readFile(root+'013_owner_service_areas.sql','utf8'));
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
assert.equal((await usdDb.query('select count(*)::int as n from service_areas')).rows[0].n,3);
const areaOp=id(),areaRequest={id:'mosul',active:false,expected_version:1};
const changedArea=await usdRpc('set_solo_service_area',areaOp,areaRequest);
assert.equal(changedArea.version,2);assert.equal(changedArea.province,'Nineveh');
assert.deepEqual(await usdRpc('set_solo_service_area',areaOp,areaRequest),changedArea);
await assert.rejects(usdRpc('set_solo_service_area',areaOp,{...areaRequest,active:true}),/different payload/);
await assert.rejects(usdRpc('set_solo_service_area',id(),{...areaRequest,active:true}),/changed/);
await assert.rejects(usdRpc('set_solo_service_area',id(),{id:'mosul',active:true,expected_version:2,province:'Baghdad'}),/required/);
await assert.rejects(usdDb.exec("update service_areas set active=true where id='mosul'"),/permission denied/);
assert.equal((await usdDb.query('select province from outlets where id=$1',[outlet])).rows[0].province,editedClient.province);
await usdDb.exec("select set_config('request.jwt.claim.sub','"+other+"',false)");
assert.equal((await usdDb.query('select count(*)::int as n from service_areas')).rows[0].n,0);
await assert.rejects(usdRpc('set_solo_service_area',id(),areaRequest),/Owner access/);
await usdDb.exec('reset role;set role anon');
await assert.rejects(usdDb.query('select * from service_areas'),/permission denied/);
console.log('PASS · service-area owner-only read/write · immutable province mapping · stale-version denial · exact retry · existing clients preserved.');

await usdDb.exec('reset role');
await usdDb.exec(await readFile(root+'014_stable_visit_start.sql','utf8'));
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
for(const row of (await usdDb.query('select id from visits where outlet_id=$1 and checked_out_at is null',[outlet])).rows) await usdRpc('finish_solo_visit',id(),{visit_id:row.id});
const stableStart=id(),stableVisit=(await usdDb.query("select open_solo_visit($1,$2,'order') as id",[stableStart,outlet])).rows[0].id;
const reuseStart=id(),reuseVisit=(await usdDb.query("select open_solo_visit_v2($1,$2,'survey') as id",[reuseStart,outlet])).rows[0].id;
assert.equal(reuseVisit,stableVisit);
await usdRpc('finish_solo_visit',id(),{visit_id:stableVisit});
const freshVisit=(await usdDb.query("select open_solo_visit($1,$2,'survey') as id",[id(),outlet])).rows[0].id;
const beforeReplay=(await usdDb.query('select count(*)::int as n from visits')).rows[0].n;
assert.equal((await usdDb.query("select open_solo_visit($1,$2,'survey') as id",[reuseStart,outlet])).rows[0].id,stableVisit);
assert.notEqual(freshVisit,stableVisit);
assert.equal((await usdDb.query('select count(*)::int as n from visits')).rows[0].n,beforeReplay);
await assert.rejects(usdDb.query("select open_solo_visit_v2($1,$2,'order')",[reuseStart,outlet]),/different payload/);
await assert.rejects(usdDb.query("select open_solo_visit_v2($1,$2,'survey')",[opened,outlet]),/ended/);
await assert.rejects(usdDb.query("select start_solo_visit($1,$2,'survey')",[stableVisit,outlet]),/Cannot start/);
await usdDb.exec("select set_config('request.jwt.claim.sub','"+other+"',false)");
await assert.rejects(usdDb.query("select open_solo_visit($1,$2,'survey')",[reuseStart,outlet]),/Owner access/);
await usdDb.exec('reset role;set role anon');
await assert.rejects(usdDb.query("select open_solo_visit($1,$2,'survey')",[id(),outlet]),/permission denied/);
await assert.rejects(usdDb.query("select open_solo_visit_v2($1,$2,'survey')",[id(),outlet]),/permission denied/);
console.log('PASS · stable reused-visit replay after close/new stop · no extra visit · payload mismatch · closed/owner/anon denial.');
// Additive price/unit cutover: prepare explicit synthetic per-item source prices.
await usdDb.exec('reset role');
await usdDb.exec('update products set retail_price=wholesale_price where is_own_brand and active');
await usdDb.query('update products set retail_price=10 where id=$1',[sku]);
const historyBefore=JSON.stringify((await usdDb.query('select * from order_lines order by id')).rows);
await usdDb.exec(await readFile(root+'015_fmcg_catalog_contract.sql','utf8'));
assert.equal(JSON.stringify((await usdDb.query('select * from order_lines order by id')).rows),historyBefore);
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
assert.deepEqual(await usdRpc('issue_solo_invoice',usdInvoice,usdRequest),await usdRpc('issue_solo_invoice',usdInvoice,usdRequest));
await assert.rejects(usdRpc('issue_solo_invoice',id(),usdRequest),/Legacy/);
const newRequest={...usdRequest,contract_version:2,items:[{sku_id:sku,quantity:0.5,price:'10.00',uom:'pack',items_per_half_pack:5,packs_per_box:10}]};
const newOp=id();const newInvoice=await usdRpc('issue_solo_invoice_v2',newOp,newRequest);
assert.deepEqual(await usdRpc('issue_solo_invoice_v2',newOp,newRequest),newInvoice);
const newLine=(await usdDb.query('select * from order_lines where order_id=$1',[newOp])).rows[0];
assert.equal(Number(newLine.quantity),1);assert.equal(Number(newLine.unit_price),50);assert.equal(Number(newLine.line_total),50);assert.equal(Number(newLine.unit_cost),30);
assert.equal(newLine.product_snapshot.base_uom,'half_pack');assert.equal(newLine.product_snapshot.selected_quantity,0.5);
await assert.rejects(usdRpc('issue_solo_invoice_v2',id(),{...newRequest,items:[{...newRequest.items[0],quantity:0.25}]}),/quantity changed/);
await assert.rejects(usdRpc('issue_solo_invoice_v2',id(),{...newRequest,items:[{...newRequest.items[0],items_per_half_pack:6}]}),/quantity changed/);
await assert.rejects(usdRpc('issue_solo_invoice_v2',id(),{...newRequest,items:[{...newRequest.items[0],price:9}]}),/quantity changed/);
await assert.rejects(usdRpc('issue_solo_invoice_v2',newOp,{...newRequest,items:[{...newRequest.items[0],quantity:1}]}),/different payload/);
const prod=(await usdDb.query('select * from products where id=$1',[sku])).rows[0];
await usdRpc('update_solo_product_v2',id(),{...prod,currency:'USD',selling_price:'12.00',cost_price:'7.00',items_per_half_pack:6,product_line:'Exceptional line',wholesale_price:undefined,retail_price:undefined});
const exceptionRequest={...newRequest,items:[{...newRequest.items[0],price:12,items_per_half_pack:6,quantity:10}]};
const box=id();await usdRpc('issue_solo_invoice_v2',box,exceptionRequest);
assert.equal(Number((await usdDb.query('select line_total from order_lines where order_id=$1',[box])).rows[0].line_total),1440);
assert.equal(Number((await usdDb.query('select line_total from order_lines where order_id=$1',[newOp])).rows[0].line_total),50);
assert.equal((await usdDb.query('select count(*)::int as n from products p join product_lines l on l.id=p.product_line_id and l.brand_id=p.brand_id')).rows[0].n,(await usdDb.query('select count(*)::int as n from products')).rows[0].n);
await assert.rejects(usdRpc('import_solo_data_v2',id(),{currency:'USD',kind:'products',rows:[{sku:'BAD-LEGACY',brand_id:usdBrand,product_line:'Bad',flavour:'Bad',retail_price:1,active:false}]}),/legacy price keys/);
await usdRpc('import_solo_data_v2',id(),{currency:'USD',kind:'products',rows:[{sku:'UNPRICED-V2',brand_id:usdBrand,product_line:'Inactive',flavour:'Unpriced',active:false,selling_price:null}]});
assert.equal((await usdDb.query("select count(*)::int as n from solo_order_catalog_v2 where sku='UNPRICED-V2'")).rows[0].n,0);
await assert.rejects(usdRpc('issue_solo_invoice_v2',id(),{...newRequest,items:[{...newRequest.items[0],sku_id:cp}]}),/no rows|price or quantity|Competitor/);
await usdDb.exec("select set_config('request.jwt.claim.sub','"+other+"',false)");
assert.equal((await usdDb.query('select count(*)::int as n from product_lines')).rows[0].n,0);
await assert.rejects(usdRpc('issue_solo_invoice_v2',id(),newRequest),/Owner access/);
await usdDb.exec('reset role;set role anon');
await assert.rejects(usdRpc('issue_solo_invoice_v2',id(),newRequest),/permission denied/);
console.log('PASS · FMCG per-item selling price · integral half-pack posting · SKU exceptions/Box · immutable history · versioned retry · legacy denial · line/brand registry · owner isolation.');
// Cash defaults never post a receipt by implication; enforce new credit limits server-side.
await usdDb.exec('reset role');
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
const oldTermsOp=id(),oldTermsRequest={...exceptionRequest,terms_days:14};
const oldTermsResult=await usdRpc('issue_solo_invoice_v2',oldTermsOp,oldTermsRequest);
await usdDb.exec('reset role');
const beforeTermsHistory=JSON.stringify((await usdDb.query('select * from order_lines order by id')).rows);
await usdDb.exec(await readFile(root+'016_cash_credit_terms.sql','utf8'));
assert.equal(JSON.stringify((await usdDb.query('select * from order_lines order by id')).rows),beforeTermsHistory);
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
assert.deepEqual(await usdRpc('issue_solo_invoice_v2',oldTermsOp,oldTermsRequest),oldTermsResult);
for(const days of [1,3,4.5,11,14,60])await assert.rejects(usdRpc('issue_solo_invoice_v2',id(),{...exceptionRequest,terms_days:days}),/4 to 10/);
for(const days of [0,4,10]){
 const op=id();await usdRpc('issue_solo_invoice_v2',op,{...exceptionRequest,terms_days:days,initial_amount:'0.0'});
 const row=(await usdDb.query('select * from solo_invoice_balances where id=$1',[op])).rows[0];assert.equal(Number(row.collected),0);assert.equal(row.payment_status,'Unpaid');
 assert.equal((await usdDb.query('select count(*)::int as n from payments where order_id=$1',[op])).rows[0].n,0);
 const stored=(await usdDb.query("select payment_type,due_date-((now() at time zone 'Asia/Baghdad')::date) as days from orders where id=$1",[op])).rows[0];assert.equal(stored.days,days);assert.equal(stored.payment_type,days===0?'cash':'credit');
}
await assert.rejects(usdDb.query('select wsd_private.issue_solo_invoice_v2($1,$2)',[id(),JSON.stringify(exceptionRequest)]),/permission denied/);
console.log('PASS · Cash due today without implicit receipt · credit4–10 only · historical14-day replay · protected underlying posting function.');

// Product media: no change to financial rows; immutable private object versions and guarded image references.
await usdDb.exec('reset role');
const mediaHistory=JSON.stringify((await usdDb.query('select row_to_json(t) as row from order_lines t order by id')).rows);
await usdDb.exec(await readFile(root+'017_product_images.sql','utf8'));
assert.equal((await usdDb.query("select public from storage.buckets where id='product-images'")).rows[0].public,false);
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
const imageProduct=(await usdDb.query('select id from solo_order_catalog_v2 limit 1')).rows[0].id;
const imagePath=owner+'/'+imageProduct+'/'+id()+'.webp';
await usdDb.query("insert into storage.objects(bucket_id,name) values('product-images',$1)",[imagePath]);
const mediaOp=id(),mediaRequest={id:imageProduct,expected_image_path:null,image_path:imagePath};
const mediaResult=await usdRpc('set_solo_product_image',mediaOp,mediaRequest);
assert.equal(mediaResult.image_path,imagePath);
assert.deepEqual(await usdRpc('set_solo_product_image',mediaOp,mediaRequest),mediaResult);
assert.equal((await usdDb.query('select image_path from solo_order_catalog_v2 where id=$1',[imageProduct])).rows[0].image_path,imagePath);
await assert.rejects(usdRpc('set_solo_product_image',id(),{...mediaRequest,image_path:null}),/changed/);
await assert.rejects(usdRpc('set_solo_product_image',id(),{id:imageProduct,expected_image_path:imagePath,image_path:owner+'/'+imageProduct+'/'+id()+'.webp'}),/Upload a valid/);
await assert.rejects(usdRpc('set_solo_product_image',id(),{...mediaRequest,selling_price:'0.01'}),/Image identity/);
await assert.rejects(usdDb.query("insert into storage.objects(bucket_id,name) values('product-images',$1)",[other+'/'+imageProduct+'/'+id()+'.webp']),/row-level security/);
await usdDb.query("update storage.objects set name='overwritten' where bucket_id='product-images' and name=$1",[imagePath]);
assert.equal((await usdDb.query("select name from storage.objects where bucket_id='product-images'")).rows[0].name,imagePath);
await usdRpc('set_solo_product_image',id(),{id:imageProduct,expected_image_path:imagePath,image_path:null});
assert.equal((await usdDb.query('select image_path from products where id=$1',[imageProduct])).rows[0].image_path,null);
// A replay after removal cannot restore the old pointer.
assert.deepEqual(await usdRpc('set_solo_product_image',mediaOp,mediaRequest),mediaResult);
assert.equal((await usdDb.query('select image_path from products where id=$1',[imageProduct])).rows[0].image_path,null);
await usdDb.exec("select set_config('request.jwt.claim.sub','"+other+"',false)");
assert.equal((await usdDb.query("select count(*)::int as n from storage.objects where bucket_id='product-images'")).rows[0].n,0);
await assert.rejects(usdRpc('set_solo_product_image',id(),mediaRequest),/Owner access/);
await usdDb.exec('reset role;set role anon');
await assert.rejects(usdRpc('set_solo_product_image',id(),mediaRequest),/permission denied/);
await usdDb.exec('reset role');
assert.equal(JSON.stringify((await usdDb.query('select row_to_json(t) as row from order_lines t order by id')).rows),mediaHistory);
console.log('PASS · private product media · immutable paths · exact retry · stale reference guard · nonowner/anon denial · no financial history change.');


// Order-to-cash split (021): order first, invoice later. Additive; old one-step path and history unchanged.
await usdDb.exec('reset role');
const splitHistory=JSON.stringify({o:(await usdDb.query('select row_to_json(t) as r from orders t order by id')).rows,l:(await usdDb.query('select row_to_json(t) as r from order_lines t order by id')).rows,p:(await usdDb.query('select row_to_json(t) as r from payments t order by id')).rows});
await usdDb.exec(await readFile(root+'021_order_invoice_split.sql','utf8'));
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
const {terms_days:_t,initial_amount:_i,method:_m,visit_id:_v,...orderBase}=exceptionRequest;
const orderReq={...orderBase,visit_id:undefined};
const ordersBefore=(await usdDb.query('select count(*)::int as n from orders')).rows[0].n;
const splitOp=id(),submitted=await usdRpc('submit_solo_order',splitOp,orderReq);
assert.equal(Number(submitted.total),1440);assert.ok(submitted.order_no>=1);
assert.deepEqual(await usdRpc('submit_solo_order',splitOp,orderReq),submitted);
await assert.rejects(usdRpc('submit_solo_order',splitOp,{...orderReq,items:[{...orderReq.items[0],quantity:1}]}),/different payload/);
await assert.rejects(usdRpc('submit_solo_order',id(),{...orderReq,items:[{...orderReq.items[0],price:9}]}),/price or quantity/);
await assert.rejects(usdRpc('submit_solo_order',id(),{...orderReq,items:[]}),/1 to 100/);
await assert.rejects(usdRpc('submit_solo_order',id(),{...orderReq,currency:'IQD'}),/USD/);
// An order is not an invoice: no invoice row, no balance, no payment, no reminder, no invoice number.
assert.equal((await usdDb.query('select count(*)::int as n from orders')).rows[0].n,ordersBefore);
assert.equal((await usdDb.query('select count(*)::int as n from solo_invoice_balances where id=$1',[splitOp])).rows[0].n,0);
const awaiting=(await usdDb.query('select * from solo_order_summary where id=$1',[splitOp])).rows[0];
assert.equal(awaiting.status,'submitted');assert.equal(Number(awaiting.total),1440);assert.equal(awaiting.invoice_no,null);
// Writes only through the functions.
await assert.rejects(usdDb.query("insert into solo_orders(id,outlet_id) values($1,$2)",[id(),outlet]),/permission denied/);
await assert.rejects(usdDb.query("update solo_orders set status='invoiced' where id=$1",[splitOp]),/permission denied/);
// Invoice later: terms checked, lines copied at the order's locked prices, no cash implied.
const invOp=id();
await assert.rejects(usdRpc('invoice_solo_order',id(),{solo_order_id:splitOp,terms_days:3}),/4 to 10/);
await assert.rejects(usdRpc('invoice_solo_order',id(),{solo_order_id:id(),terms_days:7}),/no rows/);
const invoiced=await usdRpc('invoice_solo_order',invOp,{solo_order_id:splitOp,terms_days:7});
assert.equal(invoiced.order_id,invOp);assert.ok(invoiced.invoice_no>=1);
assert.deepEqual(await usdRpc('invoice_solo_order',invOp,{solo_order_id:splitOp,terms_days:7}),invoiced);
await assert.rejects(usdRpc('invoice_solo_order',id(),{solo_order_id:splitOp,terms_days:7}),/already has an invoice/);
const bal=(await usdDb.query('select * from solo_invoice_balances where id=$1',[invOp])).rows[0];
assert.equal(Number(bal.outstanding),1440);assert.equal(bal.payment_status,'Unpaid');
assert.equal((await usdDb.query('select count(*)::int as n from payments where order_id=$1',[invOp])).rows[0].n,0);
const copied=(await usdDb.query('select unit_price,quantity,unit_cost,product_snapshot from order_lines where order_id=$1 order by id',[invOp])).rows;
const original=(await usdDb.query('select unit_price,quantity,unit_cost,product_snapshot from solo_order_lines where solo_order_id=$1 order by id',[splitOp])).rows;
assert.equal(JSON.stringify(copied),JSON.stringify(original));
const due=(await usdDb.query("select payment_type,due_date-((now() at time zone 'Asia/Baghdad')::date) as days from orders where id=$1",[invOp])).rows[0];
assert.equal(due.days,7);assert.equal(due.payment_type,'credit');
const done=(await usdDb.query('select * from solo_order_summary where id=$1',[splitOp])).rows[0];
assert.equal(done.status,'invoiced');assert.equal(Number(done.invoice_no),Number(invoiced.invoice_no));
assert.equal((await usdDb.query('select status from collection_reminders where order_id=$1',[invOp])).rows[0].status,'pending');
// Cash due today, and cash is the default when terms are not given.
const defaultOrder=id();await usdRpc('submit_solo_order',defaultOrder,orderReq);
const defaultInv=id();await usdRpc('invoice_solo_order',defaultInv,{solo_order_id:defaultOrder});
assert.equal((await usdDb.query("select payment_type,due_date-((now() at time zone 'Asia/Baghdad')::date) as days from orders where id=$1",[defaultInv])).rows[0].days,0);
const cashOrder=id(),cashSub=await usdRpc('submit_solo_order',cashOrder,orderReq);
const cashInv=id();await usdRpc('invoice_solo_order',cashInv,{solo_order_id:cashOrder,terms_days:0});
assert.equal((await usdDb.query("select payment_type from orders where id=$1",[cashInv])).rows[0].payment_type,'cash');
// Visit outcome: a submitted order counts as order taken (D8), and the invoice keeps the visit link.
const splitVisit=id(),visitOrder=id();
await usdRpc('submit_solo_order',visitOrder,{...orderReq,visit_id:splitVisit});
await usdRpc('finish_solo_visit',id(),{visit_id:splitVisit});
assert.equal((await usdDb.query('select outcome from visits where id=$1',[splitVisit])).rows[0].outcome,'order_taken');
const visitInv=id();await usdRpc('invoice_solo_order',visitInv,{solo_order_id:visitOrder,terms_days:4});
assert.equal((await usdDb.query('select visit_id from orders where id=$1',[visitInv])).rows[0].visit_id,splitVisit);
await assert.rejects(usdRpc('submit_solo_order',id(),{...orderReq,visit_id:splitVisit}),/already has an invoice|duplicate key|Cannot start or resume/);
// The old one-step path still works and stays separate from order numbers.
const oldPath=id();await usdRpc('issue_solo_invoice_v2',oldPath,{...exceptionRequest,terms_days:0,initial_amount:'0.0'});
assert.equal((await usdDb.query('select count(*)::int as n from solo_orders where id=$1',[oldPath])).rows[0].n,0);
// Guards, even for the table owner: lines and delivered facts never change, nothing is deleted.
await usdDb.exec('reset role');
await assert.rejects(usdDb.query("update solo_order_lines set quantity=quantity+1 where solo_order_id=$1",[splitOp]),/never change/);
await assert.rejects(usdDb.query("delete from solo_order_lines where solo_order_id=$1",[splitOp]),/never change|never deleted/);
await assert.rejects(usdDb.query("delete from solo_orders where id=$1",[splitOp]),/never deleted/);
await assert.rejects(usdDb.query("update solo_orders set outlet_id=outlet_id,submitted_at=now() where id=$1",[cashOrder]),/only move|check/);
await assert.rejects(usdDb.query("update solo_orders set status='submitted' where id=$1",[splitOp]),/only move/);
// Isolation: another user and anon cannot submit, invoice or read.
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+other+"',false)");
await assert.rejects(usdRpc('submit_solo_order',id(),orderReq),/Owner access/);
await assert.rejects(usdRpc('invoice_solo_order',id(),{solo_order_id:cashOrder,terms_days:7}),/Owner access/);
assert.equal((await usdDb.query('select count(*)::int as n from solo_orders')).rows[0].n,0);
assert.equal((await usdDb.query('select count(*)::int as n from solo_order_lines')).rows[0].n,0);
await usdDb.exec('reset role;set role anon');
await assert.rejects(usdRpc('submit_solo_order',id(),orderReq),/permission denied/);
await assert.rejects(usdDb.query('select * from solo_orders'),/permission denied/);
// Existing history is byte-for-byte unchanged apart from the rows added above.
await usdDb.exec('reset role');
const newIds=[invOp,cashInv,defaultInv,visitInv,oldPath];
const after=JSON.stringify({o:(await usdDb.query('select row_to_json(t) as r from orders t where id<>all($1::uuid[]) order by id',[newIds])).rows,l:(await usdDb.query('select row_to_json(t) as r from order_lines t where order_id<>all($1::uuid[]) order by id',[newIds])).rows,p:(await usdDb.query('select row_to_json(t) as r from payments t order by id')).rows});
assert.equal(after.length>0,true);
assert.equal(after,splitHistory);
console.log('PASS · order first, invoice later · exact retry · price lock · no invoice/balance/payment before invoicing · copied lines match · cash/credit terms · visit counts as order taken · old path intact · immutable lines · owner isolation · history unchanged.');

// ---------- 027 Returns, trials, deposits, credit notes, allocations (step 1: tables, rules, views; no RPCs yet) ----------
// Money fixtures use the owner's examples in USD: 15 half packs at 10.00, 10 kept = invoice 100.00.
await usdDb.exec('reset role');
const snap=async()=>JSON.stringify((await usdDb.query('select id,total,collected,outstanding,overpayment,payment_status from solo_invoice_balances order by id')).rows);
const before027=await snap();
await usdDb.exec(await readFile(root+'027_returns_trials_refunds.sql','utf8'));
assert.equal(await snap(),before027); // no credit anywhere: every existing balance is unchanged
const shop=async n=>{const o=id();await usdDb.query("insert into outlets(id,retail_name,lat,lng,province,area,outlet_type,assigned_rep,created_by) values($1,$2,33,44,'Baghdad','T','Retail',$3,$3)",[o,n,owner]);return o};
const bill=async(o,qty)=>{const i=id();await usdDb.query("insert into orders(id,outlet_id,rep_id,payment_type,due_date) values($1,$2,$3,'credit',current_date+7)",[i,o,owner]);await usdDb.query("insert into order_lines(id,order_id,product_id,quantity,unit_price,product_snapshot) values($1,$2,$3,$4,10,'{}')",[id(),i,sku,qty]);return i};
const pay=async(o,amount,method,extra={})=>{const p=extra.id||id();await usdDb.query("insert into payments(id,outlet_id,order_id,amount,method,note,collected_at,collected_by,entry_type,original_receipt_id,credit_note_id,trial_id,operation_id) values($1,$2,$3,$4,$5,$6,now(),$7,$8,$9,$10,$11,$12)",[p,o,extra.order||null,amount,method,extra.note||null,owner,extra.type||'deposit',extra.original||null,extra.note_id||null,extra.trial||null,id()]);return p};
const allocate=(src,order,amount,note=null)=>usdDb.query("insert into allocations(id,deposit_id,credit_note_id,order_id,amount,note,created_by) values($1,$2,$3,$4,$5,$6,$7)",[id(),src.deposit||null,src.note||null,order,amount,note,owner]);
const trial=async(o,left)=>{const t=id(),l=id();await usdDb.query("insert into trials(id,outlet_id,start_date,due_date,created_by) values($1,$2,current_date,current_date+4,$3)",[t,o,owner]);await usdDb.query("insert into trial_lines(id,trial_id,product_id,qty_left,unit_price,product_snapshot) values($1,$2,$3,$4,10,'{}')",[l,t,sku,left]);return {t,l}};
const settle=async(x,kept,ret)=>{await usdDb.query('update trial_lines set qty_kept=$2,qty_returned_sealed=$3 where id=$1',[x.l,kept,ret]);await usdDb.query("update trials set status='settled',settled_at=now() where id=$1",[x.t])};
const view=async(name,o)=>(await usdDb.query('select * from '+name+' where outlet_id=$1',[o])).rows[0];

// A trial alone is not a sale: no invoice, no receivable, no revenue.
const shopA=await shop('Trial A'),invoicesBefore=(await usdDb.query('select count(*)::int as n from orders')).rows[0].n;
const trialA=await trial(shopA,15);
assert.equal((await usdDb.query('select count(*)::int as n from orders')).rows[0].n,invoicesBefore);
assert.equal(Number((await view('v_customer_balance',shopA)).owed),0);
assert.equal((await usdDb.query('select count(*)::int as n from v_trials_due where id=$1',[trialA.t])).rows[0].n,0); // due in 4 days, not yet
await assert.rejects(usdDb.query("update trials set due_date=due_date-1 where id=$1",[trialA.t]),/can only move/);
// kept + returned must equal left; both fill together and only once.
await assert.rejects(usdDb.query('update trial_lines set qty_kept=3,qty_returned_sealed=3 where id=$1',[trialA.l]),/check constraint/);
await assert.rejects(usdDb.query('update trial_lines set qty_kept=10 where id=$1',[trialA.l]),/check constraint/);
await settle(trialA,10,5);
await assert.rejects(usdDb.query('update trial_lines set qty_kept=11,qty_returned_sealed=4 where id=$1',[trialA.l]),/already closed/);
await assert.rejects(usdDb.query("update trials set status='open',settled_at=null where id=$1",[trialA.t]),/can only move/);
await assert.rejects(usdDb.query('delete from trials where id=$1',[trialA.t]),/never deleted/);
await assert.rejects(usdDb.query('delete from trial_lines where id=$1',[trialA.l]),/never deleted/);
await assert.rejects(usdDb.query("insert into trial_lines(id,trial_id,product_id,qty_left,unit_price) values($1,$2,$3,1,10)",[id(),trialA.t,sku]),/already closed/);
assert.equal((await usdDb.query('select qty_left,qty_kept,qty_returned_sealed,sell_through_pct from v_trial_sell_through where outlet_id=$1',[shopA])).rows[0].sell_through_pct,'66.7');
const notYet=await trial(await shop('Due in 4 days'),4);
await usdDb.query("update trials set status='cancelled',settled_at=now() where id=$1",[(await trial(await shop('Cancelled'),1)).t]);
assert.equal((await usdDb.query('select count(*)::int as n from v_trials_due where id=$1',[notYet.t])).rows[0].n,0);
const earlyShop=await shop('Early start'),oldTrial=id();
await usdDb.query("insert into trials(id,outlet_id,start_date,due_date,created_by) values($1,$2,(now() at time zone 'Asia/Baghdad')::date-6,(now() at time zone 'Asia/Baghdad')::date-2,$3)",[oldTrial,earlyShop,owner]);
const overdue=(await usdDb.query('select days_overdue from v_trials_due where id=$1',[oldTrial])).rows[0];assert.equal(overdue.days_overdue,2);

// Example 1: no deposit. Invoice 100.00, owed 100.00, no credit.
const invA=await bill(shopA,10);
let b=await view('v_customer_balance',shopA);
assert.deepEqual([b.invoiced,b.owed,b.unused_credit,b.net].map(Number),[100,100,0,100]);
// Example 2: deposit 75.00 applied to the invoice, 25.00 left to collect.
const shopB=await shop('Deposit 75'),invB=await bill(shopB,10),depB=await pay(shopB,75,'cash');
await allocate({deposit:depB},invB,75);
b=await view('v_customer_balance',shopB);assert.deepEqual([b.invoiced,b.collected,b.owed,b.unused_credit,b.net].map(Number),[100,0,25,0,25]);
assert.equal((await usdDb.query('select payment_status,outstanding from solo_invoice_balances where id=$1',[invB])).rows[0].payment_status,'Partially paid');
// Example 3: deposit 150.00, invoice 100.00 -> 50.00 stays as unused credit (refund due), owed 0.
const shopC=await shop('Deposit 150'),invC=await bill(shopC,10),depC=await pay(shopC,150,'cash');
await allocate({deposit:depC},invC,100);
b=await view('v_customer_balance',shopC);assert.deepEqual([b.owed,b.unused_credit,b.net].map(Number),[0,50,-50]);
assert.equal((await usdDb.query('select payment_status from solo_invoice_balances where id=$1',[invC])).rows[0].payment_status,'Paid');
assert.equal(Number((await view('v_customer_unused_credit',shopC)).refundable_credit),50);
// Credit note 35.00 against an open balance of 20.00: 20.00 knocked off, 15.00 unused credit.
const shopD=await shop('Credit note'),invD=await bill(shopD,2),rr=id(),cn=id();
await usdDb.query("insert into return_requests(id,outlet_id,order_id,reason,created_by) values($1,$2,$3,'defect',$4)",[rr,shopD,invD,owner]);
await usdDb.query("insert into return_request_lines(id,return_request_id,product_id,qty) values($1,$2,$3,4)",[id(),rr,sku]);
await usdDb.query("insert into credit_notes(id,return_request_id,outlet_id,order_id,amount,created_by) values($1,$2,$3,$4,35,$5)",[cn,rr,shopD,invD,owner]);
await usdDb.query("insert into credit_note_lines(id,credit_note_id,product_id,qty,unit_price) values($1,$2,$3,4,8.75)",[id(),cn,sku]);
await usdDb.query("update return_requests set status='credited',decided_at=now() where id=$1",[rr]);
await assert.rejects(usdDb.query("update return_requests set status='requested',decided_at=null where id=$1",[rr]),/can only move/);
await assert.rejects(usdDb.query('delete from return_requests where id=$1',[rr]),/never deleted/);
b=await view('v_customer_balance',shopD);assert.deepEqual([b.owed,b.unused_credit].map(Number),[20,35]);
await allocate({note:cn},invD,20);
b=await view('v_customer_balance',shopD);assert.deepEqual([b.owed,b.unused_credit,b.net].map(Number),[0,15,-15]);
// A transfer deposit is held until cleared: counted as credit, not refundable.
const shopE=await shop('Transfer'),depE=await pay(shopE,50,'transfer');
let u=await view('v_customer_unused_credit',shopE);assert.deepEqual([u.unused_credit,u.refundable_credit].map(Number),[50,0]);
await assert.rejects(usdDb.query('insert into payment_clearances(payment_id,created_by) values($1,$2)',[depB,owner]),/Only a received transfer/);
await usdDb.query('insert into payment_clearances(payment_id,created_by) values($1,$2)',[depE,owner]);
u=await view('v_customer_unused_credit',shopE);assert.deepEqual([u.unused_credit,u.refundable_credit].map(Number),[50,50]);
// A refund of unused credit is a negative payment with a note and exactly one source.
await assert.rejects(pay(shopE,-30,'cash',{type:'refund',note:'x'}),/credit_refund_shape/);
await assert.rejects(pay(shopE,-30,'cash',{type:'refund',original:depE}),/credit_refund_shape|check constraint/);
await assert.rejects(pay(shopE,30,'cash',{type:'refund',original:depE,note:'x'}),/credit_refund_shape|check constraint/);
await assert.rejects(pay(shopE,-30,'cash',{type:'refund',original:depE,note_id:cn,note:'x'}),/credit_refund_shape|check constraint/);
await pay(shopE,-30,'cash',{type:'refund',original:depE,note:'Returned to shop'});
u=await view('v_customer_unused_credit',shopE);assert.deepEqual([u.unused_credit,u.refundable_credit].map(Number),[20,20]);
b=await view('v_customer_balance',shopE);assert.deepEqual([b.owed,b.net].map(Number),[0,-20]);
// Deposit shape: positive and not tied to an invoice.
await assert.rejects(pay(shopE,10,'cash',{order:invB}),/payments_deposit_shape/);
await assert.rejects(pay(shopE,-10,'cash'),/check constraint/);

// Allocation caps are enforced by the database.
const shopF=await shop('Caps'),invF1=await bill(shopF,10),invF2=await bill(shopF,4),invF3=await bill(shopF,10),depF=await pay(shopF,150,'cash');
await assert.rejects(allocate({deposit:depF},invF1,120),/exceeds the invoice outstanding/);
await allocate({deposit:depF},invF1,100);
await assert.rejects(allocate({deposit:depF},invF2,50),/exceeds the invoice outstanding/);
await allocate({deposit:depF},invF2,40);
await assert.rejects(allocate({deposit:depF},invF3,11),/exceeds the credit available/);
await allocate({deposit:depF},invF3,10);
await assert.rejects(allocate({deposit:depF},invA,1),/same shop/);
await assert.rejects(allocate({deposit:depF},invF3,-5),/check constraint/);                   // correction needs a note
await assert.rejects(allocate({deposit:depF},invF3,-11,'wrong'),/Correction exceeds/);        // cannot undo more than was applied
await allocate({deposit:depF},invF3,-4,'Applied too much');                                   // a correction is a negative row with a note
assert.equal(Number((await usdDb.query('select outstanding from solo_invoice_balances where id=$1',[invF3])).rows[0].outstanding),94);
assert.equal(Number((await view('v_customer_unused_credit',shopF)).unused_credit),4);
await assert.rejects(allocate({deposit:depF,note:cn},invF3,1),/check constraint/);            // exactly one source
await assert.rejects(allocate({},invF3,1),/check constraint|no rows/);
await assert.rejects(allocate({deposit:invF3},invF3,1),/no rows|violates foreign key/);       // a deposit must be a payment of type deposit

// Append-only: money and credit rows are never edited or deleted.
for(const [table,pk] of [['allocations','id'],['credit_notes','id'],['credit_note_lines','id'],['payment_clearances','payment_id'],['return_request_lines','id'],['payments','id']]){
  await assert.rejects(usdDb.query('update '+table+' set '+pk+'='+pk),/append-only/);
  await assert.rejects(usdDb.query('delete from '+table),/append-only/);
}

// Access: the owner reads, a stranger sees nothing, nobody writes directly, anon has no access.
const writes={trials:"insert into trials(id,outlet_id,start_date,due_date) values(gen_random_uuid(),'"+outlet+"',current_date,current_date)",
  trial_lines:"insert into trial_lines(id,trial_id,product_id,qty_left,unit_price) values(gen_random_uuid(),gen_random_uuid(),'"+sku+"',1,1)",
  return_requests:"insert into return_requests(id,outlet_id,order_id,reason) values(gen_random_uuid(),'"+outlet+"',gen_random_uuid(),'defect')",
  return_request_lines:"insert into return_request_lines(id,return_request_id,product_id,qty) values(gen_random_uuid(),gen_random_uuid(),'"+sku+"',1)",
  credit_notes:"insert into credit_notes(id,return_request_id,outlet_id,order_id,amount) values(gen_random_uuid(),gen_random_uuid(),'"+outlet+"',gen_random_uuid(),1)",
  credit_note_lines:"insert into credit_note_lines(id,credit_note_id,product_id,qty,unit_price) values(gen_random_uuid(),gen_random_uuid(),'"+sku+"',1,1)",
  payment_clearances:"insert into payment_clearances(payment_id) values('"+depE+"')",
  allocations:"insert into allocations(id,deposit_id,order_id,amount) values(gen_random_uuid(),'"+depF+"','"+invF3+"',1)"};
await usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+owner+"',false)");
for(const t of Object.keys(writes)){await assert.rejects(usdDb.query(writes[t]),/permission denied/);await usdDb.query('select count(*) from '+t)}
assert.ok((await usdDb.query('select count(*)::int as n from trials')).rows[0].n>0);
assert.equal(Number((await view('v_customer_balance',shopC)).unused_credit),50);
await usdDb.exec("select set_config('request.jwt.claim.sub','"+other+"',false)");
for(const t of [...Object.keys(writes),'v_customer_balance','v_customer_unused_credit','v_trials_due','v_trial_sell_through'])assert.equal((await usdDb.query('select count(*)::int as n from '+t)).rows[0].n,0,t);
await usdDb.exec('reset role;set role anon');
for(const t of Object.keys(writes))await assert.rejects(usdDb.query('select * from '+t),/permission denied/);
await usdDb.exec('reset role');

// Rollback refuses while records exist; once they are cleared it restores the previous balance rule and 027 can be applied again.
const undo027=await readFile(fileURLToPath(new URL('../rollbacks/027_returns_trials_refunds.sql',import.meta.url)),'utf8');
await assert.rejects(usdDb.exec(undo027),/keep the tables/);
await usdDb.exec('rollback').catch(()=>{});
for(const t of ['allocations','payment_clearances','credit_note_lines','credit_notes','return_request_lines','return_requests','trial_lines','trials','payments'])await usdDb.exec('alter table public.'+t+' disable trigger user');
await usdDb.exec("delete from allocations;delete from payment_clearances;delete from payments where entry_type='refund' and order_id is null;delete from payments where entry_type='deposit';delete from credit_note_lines;delete from credit_notes;delete from return_request_lines;delete from return_requests;delete from trial_lines;delete from trials");
await usdDb.exec('alter table public.payments enable trigger user');
await usdDb.exec(undo027);
assert.equal((await usdDb.query("select count(*)::int as n from information_schema.tables where table_schema='public' and table_name in ('trials','allocations','credit_notes','v_customer_balance')")).rows[0].n,0);
assert.equal((await usdDb.query('select payment_status,outstanding from solo_invoice_balances where id=$1',[invB])).rows[0].payment_status,'Unpaid');
await usdDb.exec(await readFile(root+'027_returns_trials_refunds.sql','utf8'));
assert.equal((await usdDb.query("select count(*)::int as n from information_schema.tables where table_schema='public' and table_name in ('trials','trial_lines','return_requests','return_request_lines','credit_notes','credit_note_lines','payment_clearances','allocations')")).rows[0].n,8);
await usdDb.exec(await readFile(fileURLToPath(new URL('./027_returns_trials_refunds_check.sql',import.meta.url)),'utf8')); // the live check script runs here too, rolled back
console.log('PASS · 027 trials/returns/credit: trial creates no revenue · kept+returned=left · deposit 0/75/150 balances · credit note 35 vs 20 · held transfer · refund shape · allocation caps and corrections · append-only · owner-only access · rollback.');

// ---------- 028 trial functions (step 2): leave, settle, pass on, cancel ----------
await usdDb.exec('reset role');
await usdDb.exec(await readFile(root+'028_trial_functions.sql','utf8'));
await usdDb.query('update products set selling_price=10,items_per_half_pack=1 where id=$1',[sku]); // so one half pack is 10.00
const ipb=(await usdDb.query('select packs_per_box from products where id=$1',[sku])).rows[0].packs_per_box;
const as=async who=>usdDb.exec("set role authenticated;select set_config('request.jwt.claim.sub','"+who+"',false)");
const item=(n,extra={})=>({sku_id:sku,half_packs:n,price:'10',items_per_half_pack:1,...extra});
const leave=(o,n,extra={},op=id())=>usdRpc('leave_trial',op,{currency:'USD',outlet_id:o,items:[item(n)],...extra}).then(r=>({...r,op}));
const settleReq=(t,kept,extra={})=>({currency:'USD',trial_id:t,lines:[{sku_id:sku,kept}],...extra});
const settleRpc=(t,kept,extra={},op=id())=>usdRpc('settle_trial',op,settleReq(t,kept,extra));
const cash=amount=>({amount,method:'cash'});
const count=async t=>(await usdDb.query('select count(*)::int as n from '+t)).rows[0].n;

// invoice_solo_order behaves as before after its header insert moved into the shared helper.
const s1=await shop('Regress');
await as(owner);
const ro=id();
await usdRpc('submit_solo_order',ro,{contract_version:2,currency:'USD',outlet_id:s1,items:[{sku_id:sku,quantity:5,price:'10',uom:'pack',items_per_half_pack:1,packs_per_box:ipb}]});
await assert.rejects(usdRpc('invoice_solo_order',id(),{solo_order_id:ro,terms_days:3}),/4 to 10/);
const ri=id(),made=await usdRpc('invoice_solo_order',ri,{solo_order_id:ro,terms_days:7});
assert.equal(made.order_id,ri);
const head=(await usdDb.query("select payment_type,visit_id,due_date-((now() at time zone 'Asia/Baghdad')::date) as days from orders where id=$1",[ri])).rows[0];
assert.deepEqual([head.payment_type,head.visit_id,head.days],['credit',null,7]);
assert.equal(Number((await usdDb.query('select outstanding from solo_invoice_balances where id=$1',[ri])).rows[0].outstanding),100);
assert.equal((await usdDb.query('select status from collection_reminders where order_id=$1',[ri])).rows[0].status,'pending');

// Leave 15 half packs: due in 4 days, no invoice, nothing owed. Replay is the same trial; a changed replay is refused.
await usdDb.exec('reset role');const s2=await shop('No deposit');await as(owner);
const orders0=await count('orders'),t1=id(),first=await leave(s2,15,{},t1);
assert.equal(first.trial_id,t1);assert.equal(await count('orders'),orders0);
assert.equal((await usdDb.query("select due_date-start_date as d from trials where id=$1",[t1])).rows[0].d,4);
assert.equal(Number((await view('v_customer_balance',s2)).owed),0);
assert.deepEqual(await leave(s2,15,{},t1),first);
await assert.rejects(leave(s2,14,{},t1),/different payload/);
await assert.rejects(leave(s2,0),/price or quantity/);
await assert.rejects(leave(s2,1.5),/price or quantity|invalid input/);
await assert.rejects(leave(s2,1,{items:[item(1,{price:'9'})]}),/price or quantity/);
await assert.rejects(leave(s2,1,{items:[item(1),item(2)]}),/Duplicate SKU/);
await assert.rejects(leave(s2,1,{items:[]}),/1 to 100/);
await assert.rejects(leave(s2,1,{parent_trial_id:t1}),/settled trial/);

// Settle: a refused settlement leaves the trial untouched.
await assert.rejects(settleRpc(t1,16),/from 0 to the 15/);
await assert.rejects(usdRpc('settle_trial',id(),{currency:'USD',trial_id:t1,lines:[]}),/Count every product/);
await assert.rejects(settleRpc(t1,10,{terms_days:3}),/4 to 10/);
assert.equal((await usdDb.query('select status from trials where id=$1',[t1])).rows[0].status,'open');
assert.equal((await usdDb.query('select qty_kept from trial_lines where trial_id=$1',[t1])).rows[0].qty_kept,null);
// Example 1: no deposit, keep 10 -> invoice 100.00, collect 100.00.
const op1=id(),r1=await settleRpc(t1,10,{collect:cash('100')},op1);
assert.deepEqual([r1.invoice_total,r1.deposit_applied,r1.collected,r1.still_owed,r1.unused_credit].map(Number),[100,0,100,0,0]);
assert.deepEqual(await settleRpc(t1,10,{collect:cash('100')},op1),r1);
await assert.rejects(settleRpc(t1,10),/already closed/);
await assert.rejects(usdRpc('cancel_trial',id(),{trial_id:t1}),/already closed/);
const line1=(await usdDb.query('select quantity,unit_price,product_snapshot from order_lines where order_id=$1',[r1.order_id])).rows;
assert.equal(line1.length,1);assert.equal(line1[0].quantity,10);assert.equal(line1[0].product_snapshot.selected_quantity,5);
assert.equal((await usdDb.query('select qty_returned_sealed from trial_lines where trial_id=$1',[t1])).rows[0].qty_returned_sealed,5);
assert.equal((await usdDb.query('select visit_id from orders where id=$1',[r1.order_id])).rows[0].visit_id,null);
assert.equal((await usdDb.query('select settled_order_id from trials where id=$1',[t1])).rows[0].settled_order_id,r1.order_id);

// Example 2: deposit 75.00, collect 25.00.
await usdDb.exec('reset role');const s3=await shop('Dep 75'),s4=await shop('Dep 150'),s5=await shop('Kept none'),s6=await shop('Local'),s7=await shop('Pass on');await as(owner);
const d75=await leave(s3,15,{deposit:cash('75')});assert.equal(Number(d75.deposit),75);
assert.equal(Number((await view('v_customer_unused_credit',s3)).unused_credit),75);
const r2=await settleRpc(d75.op,10,{collect:cash('25')});
assert.deepEqual([r2.deposit_applied,r2.collected,r2.still_owed,r2.unused_credit].map(Number),[75,25,0,0]);
// Example 3: deposit 150.00 -> nothing to collect, 50.00 stays as credit (refund is a later, separate step).
const d150=await leave(s4,15,{deposit:cash('150')});
await assert.rejects(settleRpc(d150.op,10,{collect:cash('10')}),/exceeds outstanding/);
const r3=await settleRpc(d150.op,10);
assert.deepEqual([r3.invoice_total,r3.deposit_applied,r3.collected,r3.still_owed,r3.unused_credit].map(Number),[100,100,0,0,50]);
// Nothing kept: no invoice, the deposit is all credit.
const none=await leave(s5,15,{deposit:{amount:'30',method:'transfer'}});
await assert.rejects(settleRpc(none.op,0,{collect:cash('1')}),/Nothing was kept/);
const r4=await settleRpc(none.op,0);assert.equal(r4.order_id,null);assert.equal(Number(r4.unused_credit),30);
assert.equal(Number((await view('v_customer_unused_credit',s5)).refundable_credit),0); // transfer not cleared yet
// IQD cash at the manual rate is stored as USD with its snapshot.
const rateId=id();
await usdRpc('publish_solo_fx_rate',rateId,{exchange_rate_used:'1000',rate_source:'synthetic',valid_until:new Date(Date.now()+86400000).toISOString()});
const iqd=(n,extra={})=>({settlement_currency:'IQD',source_amount:n,rate_version_id:rateId,method:'cash',...extra});
await assert.rejects(leave(s6,15,{deposit:iqd('75000',{amount:'74.00'})}),/differs/);
await assert.rejects(leave(s6,15,{deposit:iqd('75000',{rate_version_id:id()})}),/Rate changed/);
const local=await leave(s6,15,{deposit:iqd('75000')});assert.equal(Number(local.deposit),75);
const r5=await settleRpc(local.op,10,{collect:iqd('25000')});assert.deepEqual([r5.deposit_applied,r5.collected,r5.still_owed].map(Number),[75,25,0]);
assert.deepEqual((await usdDb.query('select source_amount,usd_amount from payment_fx_snapshots where operation_id=$1',[local.op])).rows.map(r=>[Number(r.source_amount),Number(r.usd_amount)]),[[75000,75]]);

// Pass on: only what came back, only once; cancelling frees it again.
const passed=await leave(s7,5,{parent_trial_id:t1});
assert.equal((await usdDb.query('select parent_trial_id from trials where id=$1',[passed.op])).rows[0].parent_trial_id,t1);
await assert.rejects(leave(s7,1,{parent_trial_id:t1}),/left to pass on/);
await usdRpc('cancel_trial',id(),{trial_id:passed.op});
await assert.rejects(settleRpc(passed.op,0),/already closed/);
await assert.rejects(leave(s7,6,{parent_trial_id:t1}),/More than the 5/);
await leave(s7,5,{parent_trial_id:t1});

// The trial belongs to the visit that left it.
const tv=id();await leave(s7,1,{visit_id:tv});
assert.equal((await usdDb.query('select outlet_id from visits where id=$1',[tv])).rows[0].outlet_id,s7);
await usdRpc('finish_solo_visit',id(),{visit_id:tv});

await usdDb.exec("select set_config('request.jwt.claim.sub','"+other+"',false)");
for(const [fn,req] of [['leave_trial',{currency:'USD',outlet_id:s7,items:[item(1)]}],['settle_trial',settleReq(tv,0)],['cancel_trial',{trial_id:tv}]])await assert.rejects(usdRpc(fn,id(),req),/Owner access/);
await usdDb.exec('reset role;set role anon');
await assert.rejects(usdRpc('leave_trial',id(),{currency:'USD',outlet_id:s7,items:[item(1)]}),/permission denied/);
await usdDb.exec('reset role');
await usdDb.exec(await readFile(fileURLToPath(new URL('./028_trial_functions_check.sql',import.meta.url)),'utf8'));
// Rolling 028 back keeps every record; applying it again works.
await usdDb.exec(await readFile(fileURLToPath(new URL('../rollbacks/028_trial_functions.sql',import.meta.url)),'utf8'));
assert.equal((await usdDb.query("select count(*)::int as n from pg_proc where proname in ('leave_trial','settle_trial','cancel_trial','create_invoice','trial_money')")).rows[0].n,0);
assert.ok((await count('trials'))>0);
await usdDb.exec(await readFile(root+'028_trial_functions.sql','utf8'));
console.log('PASS · 028 trial functions: no revenue before settlement · deposit 0/75/150 · nothing kept · IQD snapshot · pass-on cap · cancel · replay · atomic refusal · invoice_solo_order unchanged · owner only · rollback.');

// ---------- 029 refunds (step 3) ----------
{
await usdDb.exec(await readFile(root+'029_refunds.sql','utf8'));
await usdDb.exec('delete from wsd_private.solo_owner');await usdDb.query('insert into wsd_private.solo_owner(profile_id) values($1)',[owner]);
await usdDb.query('update products set selling_price=10,items_per_half_pack=1 where id=$1',[sku]);
const f1=await shop('Refund 150'),f2=await shop('Refund held'),f3=await shop('Refund dinar'),f4=await shop('Refund none');
await as(owner);
const credit=async o=>{const r=await view('v_customer_unused_credit',o);return r?[Number(r.unused_credit),Number(r.refundable_credit)]:[0,0]};
const giveBack=(o,amount,extra={},op=id())=>usdRpc('create_refund',op,{currency:'USD',outlet_id:o,amount,method:'cash',note:'synthetic',...extra});
// $150 deposit, $100 kept: $50 refundable, $51 is not.
const a=await leave(f1,15,{deposit:cash('150')});
await assert.rejects(giveBack(f1,'1'),/exceeds the cleared/); // secures an open trial
await settleRpc(a.op,10);
assert.deepEqual(await credit(f1),[50,50]);
await assert.rejects(giveBack(f1,'51'),/exceeds the cleared/);
for(const bad of ['0','-1','1.005',null])await assert.rejects(giveBack(f1,bad),/refund amount/);
await assert.rejects(giveBack(f1,'50',{note:'  '}),/note are required/);
const rop=id();await giveBack(f1,'50',{},rop);await giveBack(f1,'50',{},rop);
assert.deepEqual(await credit(f1),[0,0]);
assert.deepEqual((await usdDb.query("select amount,order_id,entry_type from payments where operation_id=$1",[rop])).rows.map(r=>[Number(r.amount),r.order_id,r.entry_type]),[[-50,null,'refund']]);
await assert.rejects(giveBack(f1,'50',{},id()),/exceeds the cleared/);
assert.equal(Number((await view('v_customer_balance',f1)).net),0);
// Uncleared transfer is held. Cash on another cancelled trial stays refundable beside it, even when the transfer was applied.
const b=await leave(f2,15,{deposit:{amount:'100',method:'transfer'}});await settleRpc(b.op,10);
const c=await leave(f2,1,{deposit:cash('20')});await usdRpc('cancel_trial',id(),{trial_id:c.op});
assert.deepEqual(await credit(f2),[20,20]);
const d=await leave(f2,1,{deposit:{amount:'30',method:'transfer'}});await usdRpc('cancel_trial',id(),{trial_id:d.op});
assert.deepEqual(await credit(f2),[50,20]);
await assert.rejects(giveBack(f2,'21'),/exceeds the cleared/);
const dep=(await usdDb.query('select id from payments where trial_id=$1',[d.op])).rows[0].id;
const clear=id();await usdRpc('mark_payment_cleared',clear,{payment_id:dep});await usdRpc('mark_payment_cleared',clear,{payment_id:dep});
await assert.rejects(usdRpc('mark_payment_cleared',id(),{payment_id:dep}),/Already marked/);
await assert.rejects(usdRpc('mark_payment_cleared',id(),{payment_id:(await usdDb.query('select id from payments where trial_id=$1',[c.op])).rows[0].id}),/transfer/i);
assert.deepEqual(await credit(f2),[50,50]);
// Oldest first, split across two sources.
const two=id();await giveBack(f2,'45',{},two);
assert.deepEqual((await usdDb.query('select amount from payments where operation_id=$1 order by amount',[two])).rows.map(r=>Number(r.amount)),[-25,-20]);
assert.deepEqual(await credit(f2),[5,5]);
// Dinar goes back at the deposit's own rate, even after the rate changes.
const e=await leave(f3,1,{deposit:iqd('15000')});await usdRpc('cancel_trial',id(),{trial_id:e.op});
const e2=await leave(f3,1,{deposit:cash('5')});await usdRpc('cancel_trial',id(),{trial_id:e2.op});
await usdRpc('publish_solo_fx_rate',id(),{exchange_rate_used:'2000',rate_source:'synthetic',valid_until:new Date(Date.now()+86400000).toISOString()});
await assert.rejects(giveBack(f3,'20',{settlement_currency:'IQD'}),/at a time/);
assert.deepEqual(await credit(f3),[20,20]);
const din=await giveBack(f3,'10',{settlement_currency:'IQD'});assert.equal(Number(din.local_amount),10000);
assert.deepEqual(await credit(f3),[10,10]);
await assert.rejects(giveBack(f4,'1'),/exceeds the cleared/);
await usdDb.exec("select set_config('request.jwt.claim.sub','"+other+"',false)");
await assert.rejects(giveBack(f2,'1'),/Owner access/);
await assert.rejects(usdRpc('mark_payment_cleared',id(),{payment_id:dep}),/Owner access/);
assert.equal((await usdDb.query('select count(*)::int as n from v_credit_sources')).rows[0].n,0);
await usdDb.exec('reset role;set role anon');
await assert.rejects(giveBack(f2,'1'),/permission denied/);
await assert.rejects(usdDb.query('select * from v_credit_sources'),/permission denied/);
await usdDb.exec('reset role');
await usdDb.exec(await readFile(fileURLToPath(new URL('./029_refunds_check.sql',import.meta.url)),'utf8'));
await usdDb.exec(await readFile(fileURLToPath(new URL('../rollbacks/029_refunds.sql',import.meta.url)),'utf8'));
assert.equal((await usdDb.query("select count(*)::int as n from pg_proc where proname in ('create_refund','mark_payment_cleared')")).rows[0].n,0);
assert.ok((await count("payments where entry_type='refund' and order_id is null"))>0);
await usdDb.exec(await readFile(root+'029_refunds.sql','utf8'));
console.log('PASS · 029 refunds: capped at cleared unused credit · open-trial and uncleared transfer held · oldest first · dinar at the deposit rate · replay · owner only · rollback.');
}

await usdDb.close()
