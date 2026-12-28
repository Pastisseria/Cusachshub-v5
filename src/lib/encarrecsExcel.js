import {AREAS, totals, sortedOrders, orderState, PAYMENTS} from './encarrecsBotiga.js';

const HEADERS=['Departament','Producte','Unitat','Total encarregat','Preparat','Pendent'];
const round=n=>Math.round(Number(n)*1e6)/1e6;
const totalRow=t=>[AREAS[t.area].name,t.producte,t.unitat,round(t.total),round(t.preparat),round(Math.max(0,t.total-t.preparat))];
const TOTAL_WIDTHS=[20,39,12,20,16,16];

export function exportableOrders(orders,campaign=''){
  return sortedOrders(orders.filter(o=>o.estat!=='cancel_lat'&&(!campaign||o.campanya.toLocaleLowerCase().includes(campaign.toLocaleLowerCase()))));
}

function addSheet(XLSX,book,name,header,rows,widths,numberColumns=[]){
  const sheet=XLSX.utils.aoa_to_sheet([header,...rows]);
  sheet['!cols']=widths.map(wch=>({wch}));
  if(rows.length)sheet['!autofilter']={ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:rows.length,c:header.length-1}})};
  for(let r=1;r<=rows.length;r++){
    for(const c of numberColumns){
      const cell=sheet[XLSX.utils.encode_cell({r,c})];if(cell?.t==='n')cell.z='0.######';
    }
  }
  XLSX.utils.book_append_sheet(book,sheet,name);
}

export function buildOrdersWorkbook(XLSX,orders,{start,end,campaign='',demo=false}){
  const list=exportableOrders(orders,campaign).filter(o=>o.data_recollida>=start&&o.data_recollida<=end);
  const book=XLSX.utils.book_new();
  book.Props={Title:'Encàrrecs Botiga · '+start+' a '+end,Subject:demo?'Prova amb dades fictícies':'Totals de producció de Pastisseria Cusachs'};
  const summary=totals(list);
  addSheet(XLSX,book,'Totals',HEADERS,summary.map(totalRow),TOTAL_WIDTHS,[3,4,5]);
  const dates=[...new Set(list.map(o=>o.data_recollida))];
  const byDay=dates.flatMap(date=>totals(list.filter(o=>o.data_recollida===date)).map(t=>[date,...totalRow(t)]));
  addSheet(XLSX,book,'Per dia',['Data',...HEADERS],byDay,[14,...TOTAL_WIDTHS],[4,5,6]);
  for(const [area,data] of Object.entries(AREAS)){
    addSheet(XLSX,book,data.name,HEADERS,summary.filter(t=>t.area===area).map(totalRow),TOTAL_WIDTHS,[3,4,5]);
  }
  const lines=list.flatMap(o=>o.linies.map(l=>[o.data_recollida,o.numero,o.hora_recollida?.slice(0,5)||'',o.client,AREAS[l.area].name,l.producte,Number(l.quantitat),l.unitat,l.preparat?'Sí':'No',orderState(o),PAYMENTS[o.pagament],o.campanya,l.notes,o.notes]));
  addSheet(XLSX,book,'Detall encàrrecs',['Data','Número','Hora','Client','Departament','Producte','Quantitat','Unitat','Preparat','Estat','Pagament','Campanya','Detalls','Observacions'],lines,[14,10,10,25,20,38,12,12,12,15,12,20,45,45],[6]);
  addSheet(XLSX,book,'Selecció',['Camp','Valor'],[['Des de',start],['Fins a',end],['Campanya',campaign||'Totes'],['Encàrrecs',list.length],['Productes diferents (per departament i unitat)',summary.length],['Cancel·lats','No inclosos'],['Pes','Els grams es converteixen a kg als totals. Les altres unitats es mantenen separades.'],['Mode',demo?'PROVA – dades fictícies':'Real']],[45,90]);
  return book;
}
export async function downloadOrdersExcel(orders,options){
  const XLSX=await import('xlsx');
  const book=buildOrdersWorkbook(XLSX,orders,options);
  const period=options.start===options.end?options.start:options.start+'_'+options.end;
  XLSX.writeFile(book,(options.demo?'PROVA_':'')+'Encarrecs_Cusachs_'+period+'.xlsx',{compression:true});
}
