import {useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from '../supabase.js';
import {AREAS,UNITS,PAYMENTS,DAY_COLORS,DEFAULT_COLORS,dayColor,today,newOrder,newLine,fmtQty,dateLabel,sections,ready,visibleLines,orderState,sortedOrders,normalizeOrder,totals,changeAreaReady,nextDemoNumber,demoOrders} from '../lib/encarrecsBotiga.js';
import {printOrders} from '../lib/encarrecsPrint.js';
import {downloadOrdersExcel,exportableOrders} from '../lib/encarrecsExcel.js';
import './encarrecsBotiga.css';

const TABLE='encarrecs_botiga', COLORS='encarrecs_botiga_colors';
const textError=e=>e?.code==='23505'?'Aquest número ja existeix per a aquesta data. Revisa el tiquet.':e?.message||'No s’ha pogut completar l’operació.';
const tabs=[['botiga','Botiga'],...Object.entries(AREAS).map(([k,a])=>[k,a.name]),['totals','Totals']];
const keys=Object.keys(AREAS);
const orderKey=o=>o.id;

function OrderForm({value,onChange,onSave,onClose,busy}){
  const set=(field,v)=>onChange({...value,[field]:v,...(field==='data_recollida'&&v>=today()&&value.estat==='lliurat'?{estat:'actiu'}:{})});
  function line(id,field,v){
    onChange({...value,linies:value.linies.map(l=>l.id===id?{...l,[field]:v,preparat:false}:l)});
  }
  return <form className="eb-form" onSubmit={e=>{e.preventDefault();onSave();}}>
    <div className="eb-form-title"><h2>{value.revisio!==undefined&&value.numero?'Encàrrec '+value.numero:'Nou encàrrec'}</h2><button type="button" onClick={onClose} disabled={busy}>Tancar</button></div>
    <div className="eb-fields">
      <label>Número de tiquet<input type="number" min="1" max="999999" step="1" placeholder="Automàtic si buit" value={value.numero??''} onChange={e=>set('numero',e.target.value)}/></label>
      <label>Client <input required maxLength={200} value={value.client} onChange={e=>set('client',e.target.value)}/></label>
      <label>Telèfon <input type="tel" value={value.telefon} onChange={e=>set('telefon',e.target.value)}/></label>
      <label>Data de recollida<input required type="date" value={value.data_recollida} onChange={e=>set('data_recollida',e.target.value)}/></label>
      <label>Hora de recollida<input type="time" value={value.hora_recollida?.slice(0,5)||''} onChange={e=>set('hora_recollida',e.target.value)}/></label>
      <label>Campanya<input placeholder="Nadal, Cap d’any, Reis…" value={value.campanya} onChange={e=>set('campanya',e.target.value)}/></label>
      <label>Pagament<select value={value.pagament} onChange={e=>set('pagament',e.target.value)}>{Object.entries(PAYMENTS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      {value.data_recollida<today()&&<label>Encàrrec històric<select value={value.estat} onChange={e=>set('estat',e.target.value)}><option value="actiu">Pendent / en preparació</option><option value="lliurat">Ja lliurat</option></select></label>}
      <label className="eb-wide">Observacions generals / al·lèrgies<textarea rows="2" value={value.notes} onChange={e=>set('notes',e.target.value)}/></label>
    </div>
    <h3>Productes de l'encàrrec</h3>
    {value.linies.map((l,i)=><div className="eb-line-edit" key={l.id} style={{borderLeftColor:AREAS[l.area].ink,background:AREAS[l.area].color}}>
      <label>Departament<select value={l.area} onChange={e=>line(l.id,'area',e.target.value)}>{Object.entries(AREAS).map(([k,a])=><option key={k} value={k}>{a.name}</option>)}</select></label>
      <label>Producte<input required value={l.producte} onChange={e=>line(l.id,'producte',e.target.value)} placeholder="Nom del producte"/></label>
      <label>Quantitat<input type="number" min=".001" max="999999" step=".001" required value={l.quantitat} onChange={e=>line(l.id,'quantitat',e.target.value)}/></label>
      <label>Unitat<select value={l.unitat} onChange={e=>line(l.id,'unitat',e.target.value)}>{UNITS.map(u=><option key={u}>{u}</option>)}</select></label>
      <label className="eb-notes-line">Detalls / al·lèrgies<input value={l.notes} onChange={e=>line(l.id,'notes',e.target.value)} placeholder="Text al pastís, congelat…"/></label>
      <button type="button" aria-label={'Treure producte '+(i+1)} disabled={value.linies.length===1||busy} onClick={()=>set('linies',value.linies.filter(x=>x.id!==l.id))}>Treure</button>
    </div>)}
    <div className="eb-actions">{keys.map(k=><button type="button" key={k} style={{background:AREAS[k].color,color:AREAS[k].ink}} disabled={busy} onClick={()=>set('linies',[...value.linies,newLine(k)])}>+ {AREAS[k].name}</button>)}</div>
    <div className="eb-actions"><button className="eb-primary" disabled={busy} type="submit">{busy?'Guardant…':'Desar encàrrec'}</button><button type="button" disabled={busy} onClick={onClose}>Cancel·lar edició</button></div>
  </form>;
}

export default function EncarrecsBotiga(){
  const [date,setDate]=useState(today),[year,setYear]=useState(String(today().slice(0,4))),[view,setView]=useState('day'),[endDate,setEndDate]=useState(today);
  const history=view==='year',range=view==='range';
  const start=history?year+'-01-01':date,end=history?year+'-12-31':range?endDate:date;
  const inPeriod=o=>o.data_recollida>=start&&o.data_recollida<=end;
  const periodTitle=start===end?dateLabel(start):dateLabel(start)+' – '+dateLabel(end);
  const [demo,setDemo]=useState(false),[samples,setSamples]=useState(()=>[...demoOrders('2026-12-24'),...demoOrders('2026-12-31'),demoOrders('2027-01-01')[0]]),[demoColors,setDemoColors]=useState(DEFAULT_COLORS);
  const [rows,setRows]=useState([]),[colors,setColors]=useState(DEFAULT_COLORS);
  const [tab,setTab]=useState('botiga'),[sort,setSort]=useState('number'),[query,setQuery]=useState(''),[campaign,setCampaign]=useState('');
  const [status,setStatus]=useState('all'),[format,setFormat]=useState('A4'),[exporting,setExporting]=useState(false);
  const [draft,setDraft]=useState(null),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const loadSeq=useRef(0);
  const area=AREAS[tab]?tab:null;
  const colorMap=demo?demoColors:colors;
  const dateColor=dayColor(colorMap,date);
  async function reload(){
    const seq=++loadSeq.current;
    if(demo){setLoading(false);return;}
    setLoading(true);setError('');setRows([]);
    try{
      if(start>end)throw Error('La data final ha de ser igual o posterior a la inicial.');
      let list=[], offset=0;
      for(;;){
        const {data,error:e}=await supabase.from(TABLE).select('*').gte('data_recollida',start).lte('data_recollida',end).order('data_recollida').order('numero').range(offset,offset+499);
        if(e)throw e;
        list.push(...data);if(data.length<500)break;offset+=500;
      }
      const {data:cs,error:ce}=await supabase.from(COLORS).select('*').gte('data_recollida',start).lte('data_recollida',end);
      if(ce)throw ce;
      if(seq===loadSeq.current){setRows(list);setColors({...DEFAULT_COLORS,...Object.fromEntries(cs.map(c=>[c.data_recollida,c.color]))});}
    }catch(e){if(seq===loadSeq.current)setError(textError(e));}
    finally{if(seq===loadSeq.current)setLoading(false);}
  }
  useEffect(()=>{void reload();return()=>{loadSeq.current++;};},[start,end,demo]);
  const source=(demo?samples:rows).filter(inPeriod);
  const excelRows=exportableOrders(source,campaign);
  const shown=useMemo(()=>sortedOrders(source.filter(o=>
    (!area||sections(o).includes(area))&&
    (status==='cancelled'?o.estat==='cancel_lat':o.estat!=='cancel_lat'&&(status==='all'||(status==='pending'&&o.estat==='actiu'&&!ready(o,area))||(status==='ready'&&o.estat==='actiu'&&ready(o,area))||(status==='delivered'&&o.estat==='lliurat')))&&
    (!campaign||o.campanya.toLocaleLowerCase().includes(campaign.toLocaleLowerCase()))&&
    (!query||[o.numero,o.client,...visibleLines(o,area).map(l=>l.producte)].some(v=>String(v).toLocaleLowerCase().includes(query.toLocaleLowerCase())))
  ),sort),[source,area,campaign,query,status,sort]);
  const report=totals(shown,area);
  const counts=source.filter(o=>o.estat!=='cancel_lat');
  function openNew(){setEditing(false);setDraft(newOrder(date>=start&&date<=end?date:start));setError('');setNotice('');}
  function edit(o){setEditing(true);setDraft(structuredClone(o));setError('');setNotice('');}
  function closeDraft(){if(window.confirm('Tancar l’edició sense desar els canvis?'))setDraft(null);}
  async function persist(value,isEdit=true,close=false){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      const payload=normalizeOrder(value.estat==='lliurat'?changeAreaReady(value,null,true):value);
      if(demo){
        if(!isEdit&&payload.numero===null)payload.numero=nextDemoNumber(samples,payload.data_recollida);
        if(samples.some(o=>o.id!==payload.id&&o.numero===payload.numero&&o.data_recollida===payload.data_recollida))throw Error('Aquest número ja existeix per a aquesta data.');
        if(isEdit&&payload.numero===null)throw Error('Indica el número de tiquet.');
        const saved={...payload,revisio:value.revisio+1};
        setSamples(old=>isEdit?old.map(o=>o.id===saved.id?saved:o):[...old,saved]);
      }else{
        if(!navigator.onLine)throw Error('Sense connexió: no s’ha desat el canvi.');
        let request;
        if(isEdit){
          if(payload.numero===null)throw Error('Indica el número de tiquet.');
          const {id,...fields}=payload;
          request=supabase.from(TABLE).update(fields).eq('id',id).eq('revisio',value.revisio);
        }else request=supabase.from(TABLE).insert(payload);
        const {data,error:e}=await request.select().maybeSingle();
        if(e)throw e;
        if(!data)throw Error('L’encàrrec ha canviat en un altre dispositiu. Actualitza i torna a editar-lo.');
        setRows(old=>isEdit?old.map(o=>o.id===data.id?data:o):[...old,data]);
      }
      if(close){setDraft(null);if(!inPeriod(value)){setDate(value.data_recollida);setView('day');}}
      setNotice(demo?'Canvi desat només en aquesta prova.':'Canvi desat correctament.');
    }catch(e){setError(textError(e));}
    finally{setBusy(false);}
  }
  async function saveColor(color){
    if(busy)return;setBusy(true);setError('');setNotice('');
    try{
      if(demo)setDemoColors(old=>({...old,[date]:color}));
      else{
        if(!navigator.onLine)throw Error('Sense connexió: no s’ha desat el color.');
        const {error:e}=await supabase.from(COLORS).upsert({data_recollida:date,color},{onConflict:'data_recollida'});
        if(e)throw e;
        setColors(old=>({...old,[date]:color}));
      }
      setNotice('Color del dia actualitzat.');
    }catch(e){setError(textError(e));}finally{setBusy(false);}
  }
  function changeState(o,estat){
    if(estat==='lliurat'&&!ready(o)){setError('Encara hi ha productes pendents.');return;}
    if(estat==='cancel_lat'&&!window.confirm('Cancel·lar aquest encàrrec? Quedarà a l’històric.'))return;
    if(o.estat==='lliurat'&&!window.confirm('Reobrir un encàrrec ja lliurat?'))return;
    void persist({...o,estat});
  }
  function changeDemo(){
    if(draft&&!window.confirm('Tancar l’edició sense desar?'))return;
    setDraft(null);setRows([]);setError('');setNotice('');setDemo(!demo);
    if(!demo){setDate('2026-12-24');setView('day');}
    else setDate(today());
  }
  function print(mode,one){
    const printable=(one?[one]:shown).filter(o=>o.estat!=='cancel_lat');
    if(!printable.length){setError('No hi ha encàrrecs per imprimir.');return;}
    try{printOrders({orders:printable,area,colors:colorMap,format,mode,heading:(demo?'PROVA · ':'')+(area?AREAS[area].name:tab==='totals'?'Totals':'Botiga')+' · '+(one?dateLabel(one.data_recollida):periodTitle)});}catch(e){setError(textError(e));}
  }
  async function exportExcel(){
    if(exporting||loading||!excelRows.length)return;
    setExporting(true);setError('');setNotice('');
    try{await downloadOrdersExcel(excelRows,{start,end,campaign,demo});setNotice('Excel generat amb tots els departaments del període seleccionat.');}
    catch(e){setError(textError(e));}finally{setExporting(false);}
  }
  return <section className="eb">
    <div className="eb-heading"><div><h1>Encàrrecs Botiga</h1><p>Recollida i preparació per número i departament.</p></div><div className="eb-actions"><button disabled={busy} onClick={changeDemo}>{demo?'Sortir de la prova':'Mode prova'}</button><button className="eb-primary" disabled={busy||!!draft||(!demo&&loading)} onClick={openNew}>+ Nou encàrrec</button></div></div>
    {demo&&<div className="eb-banner">MODE PROVA · dades fictícies, no es desen a Supabase. Pots editar, crear, marcar, imprimir i exportar a Excel. Exemples del 24/12, 31/12 i 01/01.</div>}
    <div className="eb-filter">
      <label>Vista<select value={view} disabled={busy||!!draft} onChange={e=>{setView(e.target.value);setYear(date.slice(0,4));if(endDate<date)setEndDate(date);}}><option value="day">Dia de recollida</option><option value="range">Període de dates</option><option value="year">Històric anual</option></select></label>
      {history?<label>Any<select value={year} disabled={busy||!!draft} onChange={e=>setYear(e.target.value)}>{Array.from({length:Math.max(Number(today().slice(0,4))+2,Number(year))-1999},(_,i)=>2000+i).reverse().map(y=><option key={y} value={y}>{y}</option>)}</select></label>:<><label>{range?'Des de':'Data'}<input type="date" value={date} disabled={busy||!!draft} onChange={e=>{if(e.target.value){setDate(e.target.value);if(range&&e.target.value>endDate)setEndDate(e.target.value);}}}/></label>{range?<label>Fins a<input type="date" min={date} value={endDate} disabled={busy||!!draft} onChange={e=>e.target.value>=date&&setEndDate(e.target.value)}/></label>:<label>Color del dia<select style={{background:dateColor.bg}} value={colorMap[date]||'blanc'} disabled={busy||loading||!!draft} onChange={e=>saveColor(e.target.value)}>{Object.entries(DAY_COLORS).map(([k,c])=><option key={k} value={k}>{c.name}</option>)}</select></label>}</>}
      <label>Cercar<input placeholder="Núm., client o producte" value={query} onChange={e=>setQuery(e.target.value)}/></label><label>Campanya<input placeholder="Totes" value={campaign} onChange={e=>setCampaign(e.target.value)}/></label>
      <button disabled={busy||loading||!!draft} onClick={reload}>Actualitzar</button>
    </div>
    <div className="eb-stats"><span><strong>{counts.length}</strong> Encàrrecs</span><span><strong>{counts.filter(o=>o.estat==='actiu'&&!ready(o)).length}</strong> Pendents</span><span><strong>{counts.filter(o=>o.estat==='actiu'&&ready(o)).length}</strong> Preparats</span><span><strong>{counts.filter(o=>o.estat==='lliurat').length}</strong> Lliurats</span></div>
    <nav className="eb-tabs" aria-label="Departaments">{tabs.map(([k,n])=><button key={k} type="button" aria-pressed={tab===k} style={{background:AREAS[k]?.color||(k==='botiga'?'#f8ebbb':'#eee'),color:AREAS[k]?.ink||'#333'}} onClick={()=>{setTab(k);setStatus('all');}}>{n}</button>)}</nav>
    <div className="eb-filter eb-print-tools"><label>Estat<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Tots (sense cancel·lats)</option><option value="pending">Pendents</option><option value="ready">Preparats</option><option value="delivered">Lliurats</option><option value="cancelled">Cancel·lats</option></select></label><label>Ordenar<select value={sort} onChange={e=>setSort(e.target.value)}><option value="number">Per número</option><option value="time">Per hora</option></select></label><label>Paper<select value={format} onChange={e=>setFormat(e.target.value)}><option>A4</option><option>A3</option></select></label><button disabled={loading||!shown.length} onClick={()=>print(tab==='totals'?'totals':'board')}>Imprimir {tab==='totals'?'totals':'llistat'}</button><button disabled={loading||!shown.length} onClick={()=>print('tickets')}>Imprimir fitxes</button><button className="eb-excel" title="Tots els departaments del període i campanya, sense cancel·lats" disabled={exporting||loading||!excelRows.length} onClick={exportExcel}>{exporting?'Generant…':'Excel · tots els productes'}</button></div>
    {error&&<div className="eb-error" role="alert">{error}</div>}{notice&&<div className="eb-notice" role="status">{notice}</div>}
    {draft&&<OrderForm value={draft} onChange={setDraft} busy={busy} onSave={()=>persist(draft,editing,true)} onClose={closeDraft}/>}
    {loading&&!demo?<p role="status">Carregant encàrrecs…</p>:tab==='totals'?<div className="eb-table"><table><thead><tr>{['Departament','Producte','Unitat','Total','Preparat','Pendent'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{report.map((t,i)=><tr key={i}><td>{AREAS[t.area].name}</td><td>{t.producte}</td><td>{t.unitat}</td><td>{fmtQty(t.total)}</td><td>{fmtQty(t.preparat)}</td><td>{fmtQty(Math.max(0,t.total-t.preparat))}</td></tr>)}</tbody></table>{!report.length&&<p>No hi ha productes en aquesta selecció.</p>}</div>:<div className="eb-board">
      {!shown.length&&<p className="eb-empty">No hi ha encàrrecs en aquesta selecció.</p>}
      {shown.map(o=><article key={orderKey(o)} className={'eb-order '+(o.estat!=='actiu'?'eb-inactive':'')} style={{borderTopColor:area?AREAS[area].ink:'#343434'}}>
        <header><span className="eb-ticket" style={{background:dayColor(colorMap,o.data_recollida).bg}}>#{o.numero}</span><div className="eb-recollida"><strong>{o.hora_recollida?.slice(0,5)||'Sense hora'}</strong><span>{dateLabel(o.data_recollida)}</span></div></header>
        <h2>{o.client}</h2><div className="eb-meta"><span>{area?AREAS[area].name:orderState(o)}</span>{!area&&<span className={o.pagament==='pagat'?'eb-paid':''}>{PAYMENTS[o.pagament]}</span>}{o.campanya&&<span>{o.campanya}</span>}</div>
        {!area&&o.telefon&&<p className="eb-phone">{o.telefon}</p>}
        {keys.filter(k=>(!area||area===k)&&sections(o).includes(k)).map(k=><div key={k} className="eb-section" style={{background:AREAS[k].color}}>
          <div className="eb-section-title"><strong>{AREAS[k].name}</strong><span>{ready(o,k)?'✓ Preparat':'Pendent'}</span></div>
          {visibleLines(o,k).map(l=><label key={l.id} className={'eb-product '+(l.preparat?'eb-done':'')}><input type="checkbox" checked={l.preparat} disabled={busy||!!draft||o.estat!=='actiu'} onChange={e=>persist({...o,linies:o.linies.map(p=>p.id===l.id?{...p,preparat:e.target.checked}:p)})}/><span><b>{fmtQty(l.quantitat)} {l.unitat}</b> {l.producte}{l.notes&&<em>{l.notes}</em>}</span></label>)}
          <button className="eb-area-action" disabled={busy||!!draft||o.estat!=='actiu'} onClick={()=>persist(changeAreaReady(o,k,!ready(o,k)))}>{ready(o,k)?'Desmarcar departament':'Marcar preparat'}</button>
        </div>)}
        {o.notes&&<div className="eb-note"><strong>Observacions:</strong> {o.notes}</div>}
        <div className="eb-actions eb-order-actions">
          <button disabled={busy||!!draft||o.estat!=='actiu'} onClick={()=>edit(o)}>Editar</button><button onClick={()=>print('tickets',o)} disabled={o.estat==='cancel_lat'}>Fitxa</button>
          {!area&&o.estat==='actiu'&&<><button disabled={busy||!!draft||!ready(o)} onClick={()=>changeState(o,'lliurat')}>Lliurar</button><button disabled={busy||!!draft||o.pagament==='pagat'} onClick={()=>persist({...o,pagament:'pagat'})}>Pagat</button><button className="eb-danger" disabled={busy||!!draft} onClick={()=>changeState(o,'cancel_lat')}>Cancel·lar</button></>}
          {!area&&o.estat!=='actiu'&&<button disabled={busy||!!draft} onClick={()=>changeState(o,'actiu')}>Reobrir</button>}
        </div>
      </article>)}
    </div>}
  </section>;
}
