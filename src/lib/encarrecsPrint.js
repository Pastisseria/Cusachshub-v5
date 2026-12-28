import {AREAS,dayColor,dateLabel,fmtQty,visibleLines,sections,orderState,totals,ready,PAYMENTS} from './encarrecsBotiga.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function sheet(o,area,colors){
  const color=dayColor(colors,o.data_recollida);
  const title=area?AREAS[area].name:'Botiga';
  const lines=visibleLines(o,area).map(l=>'<li><strong>'+esc(fmtQty(l.quantitat)+' '+l.unitat)+'</strong> '+esc(l.producte)+(area?'':' <small>('+esc(AREAS[l.area].name)+')</small>')+(l.notes?'<div class="notes">'+esc(l.notes)+'</div>':'')+' <span class="check">'+(l.preparat?'☑':'□')+'</span></li>').join('');
  return '<article style="border-top:5px solid '+(area?AREAS[area].ink:'#343434')+'"><header><span class="number" style="background:'+color.bg+'">Núm. '+esc(o.numero)+'</span><span>'+esc(dateLabel(o.data_recollida))+' · '+esc(o.hora_recollida?.slice(0,5)||'Sense hora')+'</span></header><h2>'+esc(o.client)+'</h2><h3>'+esc(title)+'</h3><ul>'+lines+'</ul>'+(o.notes?'<p class="notes"><b>Observacions:</b> '+esc(o.notes)+'</p>':'')+'<footer>'+esc(area?(ready(o,area)?'☑ Preparat':'□ Preparat'):orderState(o))+(area?'':' · '+esc(PAYMENTS[o.pagament]))+'</footer></article>';
}
export function htmlPrint({orders,area,colors,format='A4',mode='board',heading}){
  const cards=mode==='tickets'?orders.flatMap(o=>area?[sheet(o,area,colors)]:[sheet(o,null,colors),...sections(o).map(a=>sheet(o,a,colors))]).join(''):orders.map(o=>sheet(o,area,colors)).join('');
  const report=totals(orders,area).map(t=>'<tr><td>'+esc(AREAS[t.area].name)+'</td><td>'+esc(t.producte)+'</td><td>'+esc(t.unitat)+'</td><td>'+esc(fmtQty(t.total))+'</td><td>'+esc(fmtQty(t.preparat))+'</td><td>'+esc(fmtQty(Math.max(0,t.total-t.preparat)))+'</td></tr>').join('');
  const orientation=mode==='board'?' landscape':' portrait';
  return '<!doctype html><html lang="ca"><head><meta charset="utf-8"><title>Encàrrecs Botiga · '+esc(heading)+'</title><style>@page{size:'+(format==='A3'?'A3':'A4')+orientation+';margin:10mm}*{box-sizing:border-box;print-color-adjust:exact;-webkit-print-color-adjust:exact}body{font:12pt Arial;color:#111;margin:0}h1{font-size:20pt;margin:0 0 7mm}main{display:grid;grid-template-columns:repeat('+(mode==='tickets'?2:format==='A3'?4:3)+',minmax(0,1fr));gap:4mm;align-items:start}article{border:1px solid #999;padding:3mm;break-inside:avoid;overflow-wrap:anywhere}header{display:flex;align-items:center;justify-content:space-between;gap:2mm;font-size:10pt}.number{font-weight:bold;font-size:19pt;padding:2mm;border:1px solid #777}h2{font-size:16pt;margin:3mm 0 1mm}h3{font-size:11pt;margin:0 0 3mm}ul{list-style:none;padding:0;margin:0}li{padding:1.5mm 0;border-bottom:1px dotted #999;font-size:12pt}strong{font-size:14pt}.notes{font-size:10pt;color:#651b00}.check{float:right}footer{margin-top:3mm;font-weight:bold}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #bbb;text-align:left;padding:2.5mm}tr{break-inside:avoid}thead{display:table-header-group}</style></head><body><h1>Cusachs · '+esc(heading)+'</h1>'+(mode==='totals'?'<table><thead><tr><th>Departament</th><th>Producte</th><th>Unitat</th><th>Total</th><th>Preparat</th><th>Pendent</th></tr></thead><tbody>'+report+'</tbody></table>':'<main>'+cards+'</main>')+'</body></html>';
}
export function printOrders(options){
  const win=window.open('','_blank','width=1100,height=800');
  if(!win) throw Error('Permet les finestres emergents per imprimir.');
  win.opener=null;
  win.document.open();
  win.document.write(htmlPrint(options));
  win.document.close();
  win.focus();
  setTimeout(()=>win.print(),250);
}
