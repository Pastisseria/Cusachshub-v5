import test from 'node:test';
import assert from 'node:assert/strict';
import {demoOrders,normalizeOrder,ready,changeAreaReady,nextDemoNumber,totals,dayColor,sortedOrders,DEFAULT_COLORS} from '../src/lib/encarrecsBotiga.js';
import {htmlPrint} from '../src/lib/encarrecsPrint.js';
test('un encàrrec conserva número en tots departaments i no es prepara tot fins que tots han acabat',()=>{
 const [o]=demoOrders('2026-12-31');
 const p=changeAreaReady(o,'cuina',true);
 assert.equal(p.numero,420);assert.equal(ready(p,'cuina'),true);assert.equal(ready(p),false);
 assert.equal(ready(changeAreaReady(p,null,true)),true);
});
test('numeració independent per data, groc 31 i verd 1',()=>{
 const list=demoOrders('2026-12-31');assert.equal(nextDemoNumber(list,'2026-12-31'),423);assert.equal(nextDemoNumber(list,'2027-01-01'),1);
 assert.equal(dayColor(DEFAULT_COLORS,'2026-12-31').name,'Groc');assert.equal(dayColor(DEFAULT_COLORS,'2027-01-01').name,'Verd');
});
test('sumes grams i kg, exclou cancel·lats, manté departaments separats',()=>{
 const list=demoOrders('2026-12-31');
 assert.equal(totals(list,'canapes')[0].total,.75);list[2].estat='cancel_lat';
 assert.equal(totals(list,'canapes')[0].total,.5);
 assert.equal(totals(list,'cuina').find(t=>t.producte==='Canelons').total,18);
});
test('validació de quantitat i número',()=>{
 const [o]=demoOrders('2026-12-31');
 assert.equal(normalizeOrder(o).numero,420);assert.throws(()=>normalizeOrder({...o,numero:-1}));
 assert.throws(()=>normalizeOrder({...o,linies:[{...o.linies[0],quantitat:0}]}));
});
test('impressió de cuina no mostra productes d’altres departaments i escapa text escrit',()=>{
 const [o]=demoOrders('2026-12-31');o.client='<script>alert(1)</script>';
 const html=htmlPrint({orders:[o],area:'cuina',colors:DEFAULT_COLORS,format:'A3',heading:'Cuina'});
 assert.match(html,/A3 landscape/);assert.match(html,/Núm. 420/);assert.match(html,/12 u/);assert.match(html,/Canelons/);assert.doesNotMatch(html,/Pastís de trufa/);assert.doesNotMatch(html,/<script>/);assert.match(html,/#ffe678/);
});
test('ordre per número i hora',()=>{
 const list=demoOrders('2026-12-31');list[2].hora_recollida='09:00';
 assert.equal(sortedOrders(list,'number')[0].numero,420);assert.equal(sortedOrders(list,'time')[0].numero,422);
});

test('Excel per període: totals, per dia, quatre departaments, detall i exclusió de cancel·lats',async()=>{
 const XLSX=await import('xlsx');
 const {buildOrdersWorkbook}=await import('../src/lib/encarrecsExcel.js');
 const list=[...demoOrders('2026-12-24'),...demoOrders('2026-12-31'),...demoOrders('2027-01-01')];
 list[2].estat='cancel_lat';
 const workbook=buildOrdersWorkbook(XLSX,list,{start:'2026-12-24',end:'2026-12-31',demo:true});
 const binary=XLSX.write(workbook,{bookType:'xlsx',type:'buffer'});
 const opened=XLSX.read(binary,{type:'buffer'});
 assert.deepEqual(opened.SheetNames,['Totals','Per dia','Pastisseria','Cuina','Canapès','Pasta salada','Detall encàrrecs','Selecció']);
 const rows=XLSX.utils.sheet_to_json(opened.Sheets['Totals']);
 assert.equal(rows.find(r=>r.Producte==='Canelons')['Total encarregat'],36);
 assert.equal(rows.find(r=>r.Producte==='Canapès variats')['Total encarregat'],1.25);
 const details=XLSX.utils.sheet_to_json(opened.Sheets['Detall encàrrecs']);
 assert.equal(details.some(r=>r.Data==='2027-01-01'),false);
 assert.equal(details.some(r=>r.Data==='2026-12-24'&&r.Número===422),false);
 assert.equal(typeof details[0].Quantitat,'number');
});
