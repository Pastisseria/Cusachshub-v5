export const AREAS = {
  pastisseria: {name:'Pastisseria', color:'#d9efdf', ink:'#285b38'},
  cuina: {name:'Cuina', color:'#dceafb', ink:'#234f85'},
  canapes: {name:'Canapès', color:'#ffe6c8', ink:'#844a13'},
  pasta_salada: {name:'Pasta salada', color:'#ebdef8', ink:'#674187'},
};
export const UNITS = ['u','racions','kg','g','safates'];
export const PAYMENTS = {pendent:'Pendent',parcial:'A compte',pagat:'Pagat'};
export const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const newLine = (area='pastisseria') => ({id:crypto.randomUUID(),area,producte:'',quantitat:1,unitat:'u',notes:'',preparat:false});
export const newOrder = (date=today()) => ({id:crypto.randomUUID(),numero:'',client:'',telefon:'',data_recollida:date,hora_recollida:'',campanya:'',notes:'',pagament:'pendent',estat:'actiu',linies:[newLine()],revisio:0});
export const fmtQty=n=>Number(n).toLocaleString('ca-ES',{maximumFractionDigits:3});
export const dateLabel=date=>date.split('-').reverse().join('/');
export const sections=o=>Object.keys(AREAS).filter(area=>o.linies.some(l=>l.area===area));
export const ready=(o,area)=>{const lines=o.linies.filter(l=>!area||l.area===area);return lines.length>0&&lines.every(l=>l.preparat);};
export const visibleLines=(o,area)=>o.linies.filter(l=>!area||l.area===area);
export const orderState=o=>o.estat==='cancel_lat'?'Cancel·lat':o.estat==='lliurat'?'Lliurat':ready(o)?'Preparat':'Pendent';
export function sortedOrders(list, sort='number') {
  return [...list].sort((a,b)=>a.data_recollida.localeCompare(b.data_recollida)||(sort==='time'?(a.hora_recollida||'99').localeCompare(b.hora_recollida||'99'):0)||a.numero-b.numero);
}
export function normalizeOrder(order) {
  const num=order.numero===''||order.numero==null?null:Number(order.numero);
  if(num!==null&&(!Number.isInteger(num)||num<=0||num>999999)) throw Error('El número ha de ser un enter entre 1 i 999999.');
  if(!order.client.trim()) throw Error('Escriu el nom del client.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(order.data_recollida)) throw Error('Indica la data de recollida.');
  if(!order.linies.length) throw Error('Afegeix almenys un producte.');
  const linies=order.linies.map(l=>{
    const q=Number(l.quantitat);
    if(!l.producte.trim()||!AREAS[l.area]||!UNITS.includes(l.unitat)||!Number.isFinite(q)||q<=0||q>999999||Math.abs(q*1000-Math.round(q*1000))>0.000001) throw Error('Revisa el producte, la quantitat positiva (màxim 3 decimals) i el departament de totes les línies.');
    return {id:l.id,area:l.area,producte:l.producte.trim(),quantitat:q,unitat:l.unitat,notes:l.notes.trim(),preparat:!!l.preparat};
  });
  return {id:order.id,numero:num,client:order.client.trim(),telefon:order.telefon.trim(),data_recollida:order.data_recollida,hora_recollida:order.hora_recollida||null,campanya:order.campanya.trim(),notes:order.notes.trim(),pagament:order.pagament,estat:order.estat,linies};
}
export function totals(orders,area) {
  const map=new Map();
  for(const o of orders) {
    if(o.estat==='cancel_lat') continue;
    for(const l of visibleLines(o,area)){
      const unit=l.unitat==='g'?'kg':l.unitat;
      const key=[l.area,l.producte.trim().normalize('NFC').toLocaleLowerCase('ca').replace(/\s+/g,' '),unit].join('|');
      const qty=Number(l.quantitat)/(l.unitat==='g'?1000:1);
      const item=map.get(key)||{area:l.area,producte:l.producte,unitat:unit,total:0,preparat:0};
      item.total+=qty;
      if(l.preparat||o.estat==='lliurat') item.preparat+=qty;
      map.set(key,item);
    }
  }
  return [...map.values()].sort((a,b)=>a.area.localeCompare(b.area)||a.producte.localeCompare(b.producte,'ca'));
}
export function changeAreaReady(o,area,done) {
  return {...o,linies:o.linies.map(l=>!area||l.area===area?{...l,preparat:done}:l)};
}
export function nextDemoNumber(orders,date){return Math.max(0,...orders.filter(o=>o.data_recollida===date).map(o=>Number(o.numero)))+1;}
export function demoOrders(date) {
  const sample=(numero,client,hora,items)=>({...newOrder(date),numero,client,hora_recollida:hora,campanya:'Prova',linies:items.map(([area,producte,quantitat,unitat,notes=''])=>({...newLine(area),producte,quantitat,unitat,notes}))});
  return [sample(420,'Client de prova A','12:00',[['pastisseria','Pastís de trufa',0.75,'kg','Feliç aniversari'],['cuina','Canelons',12,'u'],['canapes','Canapès variats',0.5,'kg'],['pasta_salada','Pasta salada',200,'g']]),sample(421,'Client de prova B','13:00',[['cuina','Croquetes de rostit',12,'u'],['cuina','Canelons',6,'u']]),sample(422,'Client de prova C','17:00',[['pastisseria','Braç de nata',1,'u'],['canapes','Canapès variats',250,'g']])];
}

export const DAY_COLORS = {
  groc:{name:'Groc',bg:'#ffe678'},verd:{name:'Verd',bg:'#a7e0a9'},blau:{name:'Blau',bg:'#a6d3ff'},
  taronja:{name:'Taronja',bg:'#ffc68b'},rosa:{name:'Rosa',bg:'#ffbfd6'},lila:{name:'Lila',bg:'#dbc1f8'},blanc:{name:'Blanc / sense assignar',bg:'#ffffff'}
};
export const DEFAULT_COLORS={'2026-12-31':'groc','2027-01-01':'verd'};
export const dayColor=(colors,date)=>DAY_COLORS[colors[date]||DEFAULT_COLORS[date]]||DAY_COLORS.blanc;
