import { useEffect, useRef, useState } from 'react';
import { supabase } from '../supabase.js';
import { SANT_ELOI, esSantEloi, resumenCampana, importeCompra, precioUnitarioCompra, agruparCompras, balanceEconomico, leerNumero } from '../lib/campanas.js';
import ControlCampanasTpv from './controlCampanasTpv.jsx';
import './controlCampanas.css';

const TABLA = 'campanas_pasteleria';
const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const cantidades = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 });
const anioActual = Number(new Intl.DateTimeFormat('es-ES', { year: 'numeric', timeZone: 'Europe/Madrid' }).format());
const nueva = (anio, titulo = '') => ({
  titulo, anio, inicio: '', fin: '', notas: '', compras: [], produccion: [], sobrantes: [], personal: [], ventas: null,
});

const secciones = {
  compras: { titulo: 'Compras manuales', boton: 'Añadir compra', campos: [
    ['fecha', 'Fecha', 'date'], ['concepto', 'Qué has comprado', 'text', true], ['proveedor', 'Proveedor'],
    ['cantidad', 'Cantidad', 'number'], ['unidad', 'Medida (kg, cajas…)'], ['importe', 'Importe de línea (€)', 'number', true, '0.01'],
  ] },
  produccion: { titulo: 'Producción', boton: 'Añadir producción', campos: [
    ['fecha', 'Fecha', 'date'], ['producto', 'Producto', 'text', true], ['unidades', 'Unidades producidas', 'number', true],
    ['notas', 'Notas'],
  ] },
  sobrantes: { titulo: 'Sobrantes contados', boton: 'Añadir recuento', campos: [
    ['fecha', 'Fecha', 'date'], ['producto', 'Producto', 'text', true], ['unidades', 'Unidades contadas', 'number', true],
    ['notas', 'Destino o notas'],
  ] },
  personal: { titulo: 'Personal que ha trabajado', boton: 'Añadir persona', campos: [
    ['fecha', 'Fecha', 'date'], ['nombre', 'Nombre', 'text', true], ['tarea', 'Tarea o turno'], ['horas', 'Horas', 'number', false, '0.01'], ['coste', 'Coste total (€)', 'number', false, '0.01'],
  ] },
};

const formato = (valor, dinero = false) => valor == null ? '—' : (dinero ? euros : cantidades).format(valor);
const fechaTexto = (fecha) => fecha ? fecha.slice(0, 10).split('-').reverse().join('/') : '—';

function celdasResumen(resumen, campana) {
  return [formato(resumen.producidas), formato(resumen.vendidas), formato(resumen.previstas), formato(resumen.contadas),
    formato(resumen.compras, true) + (campana?.compras.some(pendienteCompra) ? ' (provisional)' : ''), formato(resumen.importe, true)];
}

const titulosResumen = ['Producidas', 'Vendidas', 'Sobrantes previstos', 'Sobrantes contados', 'Compras', 'Ventas TPV'];

function Tabla({ titulos, filas }) {
  if (!filas.length) return <p>Sin registros.</p>;
  return <div className="campanas-tabla"><table>
    <thead><tr>{titulos.map((titulo) => <th key={titulo} scope="col">{titulo}</th>)}</tr></thead>
    <tbody>{filas.map((fila, indice) => <tr key={indice}>{fila.map((celda, posicion) =>
      <td key={posicion}>{celda}</td>)}</tr>)}</tbody>
  </table></div>;
}

function EditorLineas({ tipo, filas, onChange, sugerencia }) {
  const { titulo, boton, campos } = secciones[tipo];
  const productos = tipo === 'produccion' || tipo === 'sobrantes';
  function agregar() {
    const fila = Object.fromEntries(campos.map(([clave]) => [clave, clave === 'producto' ? sugerencia : '']));
    onChange([...filas, { ...fila, id: crypto.randomUUID() }]);
  }
  return <section className="campanas-panel">
    <div className="campanas-cabecera"><h3>{titulo}</h3><button type="button" onClick={agregar}>{boton}</button></div>
    {tipo === 'sobrantes' && <p>Introduce el recuento final. Si haces otro recuento del mismo lote, corrige su línea.</p>}
    {productos && <datalist id={`campanas-nombres-${tipo}`}>
      {sugerencia && <option value={sugerencia} />}
    </datalist>}
    <div className="campanas-lineas">
      {filas.map((fila, indice) => <fieldset key={fila.id} className="campanas-linea">
        <legend>{titulo} · {indice + 1}</legend>
        <div className="campanas-campos">
          {campos.map(([clave, etiqueta, clase = 'text', obligatorio, paso = '0.001']) =>
            <label key={clave}>{etiqueta}
              <input type={clase} required={obligatorio} value={fila[clave] ?? ''}
                maxLength={clase === 'text' ? 200 : undefined}
                min={clase === 'number' ? 0 : undefined} step={clase === 'number' ? paso : undefined}
                list={clave === 'producto' && productos ? `campanas-nombres-${tipo}` : undefined}
                onChange={(evento) => onChange(filas.map((item) => item.id === fila.id ? { ...item, [clave]: evento.target.value } : item))} />
            </label>)}
        </div>
        <button type="button" className="campanas-quitar" onClick={() => onChange(filas.filter((item) => item.id !== fila.id))}
          aria-label={`Quitar línea ${indice + 1} de ${titulo}`}>Quitar</button>
      </fieldset>)}
    </div>
    {!filas.length && <p>Sin registros.</p>}
  </section>;
}

const modoCompra = (fila) => fila.tipoImporte === 'unitario' ? 'Unitario' : fila.tipoImporte === 'total' ? 'Total' : 'Pendiente de revisar';
const pendienteCompra = (fila) => !['unitario', 'total'].includes(fila.tipoImporte);
const columnasCompras = ['Fecha', 'Producto', 'Proveedor', 'Cantidad', 'Medida', 'Tipo de precio', 'Importe introducido (€)', 'Precio/U (€)', 'Total (€)'];
const datosCompra = (fila) => [fila.fecha || '', fila.concepto || '', fila.proveedor || '', leerNumero(fila.cantidad),
  fila.unidad || '', modoCompra(fila), leerNumero(fila.importe), precioUnitarioCompra(fila), importeCompra(fila)];

function EditorCompras({ filas, onChange }) {
  const [agrupado, setAgrupado] = useState(false);
  const pendientes = filas.filter(pendienteCompra).length;
  const total = filas.some((fila) => importeCompra(fila) === null) ? null : filas.reduce((suma, fila) => suma + Math.round(importeCompra(fila) * 100), 0) / 100;
  const grupos = agrupado ? agruparCompras(filas) : [{ proveedor: '', filas, total }];
  const proveedores = [...new Set(filas.map((fila) => fila.proveedor).filter(Boolean))];
  const productos = [...new Set(filas.map((fila) => fila.concepto).filter(Boolean))];
  function editar(fila, campo, valor) {
    onChange(filas.map((item) => item.id === fila.id ? { ...item, [campo]: valor } : item));
  }
  function agregar() {
    onChange([...filas, { id: crypto.randomUUID(), fecha: '', concepto: '', proveedor: '', cantidad: '1', unidad: 'U', importe: '', tipoImporte: 'unitario' }]);
  }
  function duplicar(fila) {
    const indice = filas.findIndex((item) => item.id === fila.id);
    const copia = [...filas];
    copia.splice(indice + 1, 0, { ...fila, id: crypto.randomUUID() });
    onChange(copia);
  }
  function confirmarTodas(modo) {
    if (window.confirm(modo === 'unitario'
      ? '¿Confirmas que todos los importes pendientes son precios por unidad? Se multiplicarán por sus cantidades.'
      : '¿Confirmas que todos los importes pendientes son totales de línea? Se conservarán sin multiplicar.')) {
      onChange(filas.map((fila) => pendienteCompra(fila) ? { ...fila, tipoImporte: modo } : fila));
    }
  }
  const input = (fila, clave, etiqueta, tipo = 'text', opciones = {}) => <input aria-label={etiqueta} type={tipo}
    value={fila[clave] ?? ''} onChange={(e) => editar(fila, clave, e.target.value)} {...opciones} />;
  return <section className="campanas-panel">
    <div className="campanas-cabecera"><h3>Compras</h3><div className="campanas-acciones">
      <label className="campanas-check"><input type="checkbox" checked={agrupado} onChange={(e) => setAgrupado(e.target.checked)} /> Agrupar por proveedor</label>
      <button type="button" className="campanas-primario" onClick={agregar}>+ Añadir compra</button>
    </div></div>
    {pendientes > 0 && <div className="campanas-revision"><strong>{pendientes} compras antiguas por revisar</strong>
      <p>Por seguridad mantienen su importe anterior como total. Indica si era precio unitario o total; puedes confirmarlas todas si son del mismo tipo.</p>
      <div className="campanas-acciones"><button type="button" onClick={() => confirmarTodas('unitario')}>Todos los pendientes son unitarios</button>
      <button type="button" onClick={() => confirmarTodas('total')}>Todos los pendientes son totales</button></div>
    </div>}
    <datalist id="campanas-proveedores">{proveedores.map((v) => <option key={v} value={v} />)}</datalist>
    <datalist id="campanas-productos">{productos.map((v) => <option key={v} value={v} />)}</datalist>
    <datalist id="campanas-medidas">{['U', 'kg', 'caja', 'L', 'pack'].map((v) => <option key={v} value={v} />)}</datalist>
    <div className="campanas-tabla"><table className="campanas-compras">
      <thead><tr>{['Producto', 'Proveedor', 'Fecha', 'Cant.', 'Medida', 'Tipo precio', 'Precio indicado €', 'Precio/U €', 'Total €', 'Acciones'].map((titulo) => <th scope="col" key={titulo}>{titulo}</th>)}</tr></thead>
      {grupos.map((grupo) => <tbody key={grupo.proveedor}>
        {agrupado && <tr className="campanas-grupo"><th colSpan={8}>{grupo.proveedor}</th><th>{formato(grupo.total, true)}</th><th /></tr>}
        {grupo.filas.map((fila) => <tr key={fila.id}>
          <td>{input(fila, 'concepto', 'Producto', 'text', { list: 'campanas-productos', required: true })}</td>
          <td>{input(fila, 'proveedor', 'Proveedor', 'text', { list: 'campanas-proveedores' })}</td>
          <td>{input(fila, 'fecha', 'Fecha', 'date')}</td>
          <td>{input(fila, 'cantidad', 'Cantidad', 'number', { min: 0, step: 'any' })}</td>
          <td>{input(fila, 'unidad', 'Medida', 'text', { list: 'campanas-medidas' })}</td>
          <td><select aria-label="Tipo de precio" value={pendienteCompra(fila) ? '' : fila.tipoImporte} onChange={(e) => editar(fila, 'tipoImporte', e.target.value)}>
            <option value="" disabled>Revisar</option><option value="unitario">Unitario</option><option value="total">Total línea</option>
          </select></td>
          <td>{input(fila, 'importe', 'Precio indicado en euros', 'number', { min: 0, step: 'any', required: true })}</td>
          <td className="campanas-num">{precioUnitarioCompra(fila) == null ? '—' : new Intl.NumberFormat('es-ES', { maximumFractionDigits: 4, minimumFractionDigits: 2 }).format(precioUnitarioCompra(fila))}</td>
          <td className="campanas-num"><strong>{formato(importeCompra(fila), true)}</strong></td>
          <td><div className="campanas-fila-acciones"><button type="button" title="Duplicar línea" aria-label="Duplicar compra" onClick={() => duplicar(fila)}>⧉</button>
          <button type="button" title="Quitar línea" aria-label="Quitar compra" className="campanas-quitar" onClick={() => { if (window.confirm('¿Quitar esta compra?')) onChange(filas.filter((item) => item.id !== fila.id)); }}>×</button></div></td>
        </tr>)}
      </tbody>)}
      <tfoot><tr><th colSpan={8}>Total compras {pendientes ? '(provisional)' : ''}</th><th>{formato(total, true)}</th><th /></tr></tfoot>
    </table></div>
    {!filas.length && <p>Añade una compra para empezar.</p>}
  </section>;
}

function ResumenEconomico({ campana }) {
  const balance = balanceEconomico(campana);
  return <>
    <div className="campanas-metricas">{[
      [balance.porRevisar ? 'Compras (provisional)' : 'Total compras', balance.compras],
      ['Ventas TPV', balance.ventas], ['Coste de personal', balance.personal], ['Resultado estimado', balance.beneficio],
    ].map(([label, valor]) => <div key={label}><span>{label}</span><strong>{formato(valor, true)}</strong></div>)}</div>
    {balance.porRevisar > 0 && <p>Confirma los precios de {balance.porRevisar} compras antiguas en la pestaña Compras.</p>}
    <p>Resultado = ventas TPV − compras − coste de personal registrado. No incluye otros gastos ni ajustes de IVA.</p>
  </>;
}

async function exportarEdicion(campana) {
  const XLSX = await import('xlsx');
  const libro = XLSX.utils.book_new();
  const agregar = (nombre, filas) => XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(filas), nombre);
  const balance = balanceEconomico(campana);
  agregar('Resumen', [['Campaña', campana.titulo], ['Año', campana.anio], ['Compras', balance.compras], ['Ventas TPV', balance.ventas],
    ['Coste personal', balance.personal], ['Resultado estimado', balance.beneficio], ['Compras pendientes de revisar', balance.porRevisar]]);
  agregar('Compras', [columnasCompras, ...campana.compras.map(datosCompra), ['', '', '', '', '', '', '', 'TOTAL', balance.compras]]);
  agregar('Por proveedor', [['Proveedor', 'Total (€)'], ...agruparCompras(campana.compras).map((grupo) => [grupo.proveedor, grupo.total])]);
  for (const [clave, { titulo, campos }] of Object.entries(secciones).filter(([clave]) => clave !== 'compras')) {
    agregar(titulo.slice(0, 31), [campos.map(([, etiqueta]) => etiqueta), ...campana[clave].map((fila) => campos.map(([campo, , tipo]) => tipo === 'number' ? leerNumero(fila[campo]) : fila[campo] ?? ''))]);
  }
  agregar('Ventas TPV', [['Código', 'Producto', 'Unidades', 'Total (€)'], ...(campana.ventas?.productos ?? []).map((fila) => [fila.codigo, fila.producto, fila.unidades, fila.importe])]);
  XLSX.writeFile(libro, `Campaña-${campana.anio}-${campana.titulo.replace(/[^\p{L}\p{N} -]/gu, '_')}.xlsx`);
}

function ResumenDetalle({ campana }) {
  const resumen = resumenCampana(campana);
  return <>
    <div className="campanas-metricas">{celdasResumen(resumen, campana).map((valor, indice) =>
      <div key={indice}><span>{titulosResumen[indice]}</span><strong>{valor}</strong></div>)}</div>
    <Tabla titulos={['Producto', 'Producidas', 'Vendidas', 'Sobrantes previstos', 'Sobrantes contados', 'Diferencia', 'Ventas TPV']}
      filas={resumen.detalle.map((fila) => [fila.producto, formato(fila.producidas), formato(campana.ventas ? fila.vendidas ?? 0 : null),
        formato(fila.previstas), formato(fila.contadas), formato(fila.diferencia), formato(fila.importe, true)])} />
  </>;
}

function TablaAnual({ ediciones }) {
  return <Tabla titulos={['Campaña', 'Inicio', 'Fin', ...titulosResumen]} filas={ediciones.map((campana) =>
    [campana.titulo, fechaTexto(campana.inicio), fechaTexto(campana.fin), ...celdasResumen(resumenCampana(campana), campana)])} />;
}

function InformeEdicion({ campana }) {
  return <>
    <h1>{campana.titulo} · {campana.anio}</h1>
    <p>Inicio {fechaTexto(campana.inicio)} · Fin {fechaTexto(campana.fin)}</p>
    {campana.notas && <p className="campanas-notas">{campana.notas}</p>}
    <h2>Balance de la edición</h2>
    <ResumenEconomico campana={campana} />
    <ResumenDetalle campana={campana} />
    <h2>Compras</h2>
    <Tabla titulos={columnasCompras} filas={campana.compras.map((fila) => datosCompra(fila).map((valor, i) => i >= 6 ? formato(valor, true) : valor ?? "—"))} />
    <Tabla titulos={["Proveedor", "Total"]} filas={agruparCompras(campana.compras).map((grupo) => [grupo.proveedor, formato(grupo.total, true)])} />
    {Object.entries(secciones).filter(([clave]) => clave !== "compras").map(([clave, { titulo, campos }]) => <section key={clave}>
      <h2>{titulo}</h2>
      <Tabla titulos={campos.map(([, etiqueta]) => etiqueta)} filas={campana[clave].map((fila) =>
        campos.map(([campo, , clase]) => clase === 'date' ? fechaTexto(fila[campo]) : fila[campo] || '—'))} />
    </section>)}
    <h2>Ventas del TPV</h2>
    {campana.ventas && <p>{campana.ventas.archivo} · {campana.ventas.hoja}</p>}
    <Tabla titulos={['Código TPV', 'Artículo', 'Unidades vendidas', 'Importe (€)']}
      filas={(campana.ventas?.productos ?? []).map((fila) => [fila.codigo || '—', fila.producto, formato(fila.unidades), formato(fila.importe, true)])} />
  </>;
}

function imprimirInforme(contenido, titulo, horizontal) {
  const marco = document.createElement('iframe');
  marco.setAttribute('title', 'Vista de impresión');
  marco.className = 'campanas-marco-impresion';
  document.body.append(marco);
  const ventana = marco.contentWindow;
  try {
    const doc = ventana.document;
    doc.title = titulo;
    doc.documentElement.lang = 'es';
    const estilo = doc.createElement('style');
    estilo.textContent = `
      @page { size: A4 ${horizontal ? 'landscape' : 'portrait'}; margin: 12mm; }
      body { font: 11pt Arial, sans-serif; color: #111; }
      h1 { margin: 5px 0 12px; font-size: 21pt; }
      h2 { margin: 18px 0 8px; font-size: 14pt; break-after: avoid; }
      table { width: 100%; border-collapse: collapse; font-size: 9pt; }
      th, td { border: 1px solid #999; padding: 5px; text-align: left; overflow-wrap: anywhere; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
      p { overflow-wrap: anywhere; }
      .campanas-metricas { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 12px; font-size: 10pt; }
      .campanas-metricas strong { display: block; }
      .campanas-notas { white-space: pre-wrap; }
    `;
    const marca = doc.createElement('strong');
    marca.textContent = 'Pastisseria Cusachs';
    doc.head.append(estilo);
    doc.body.append(marca, doc.importNode(contenido, true));
    ventana.addEventListener('afterprint', () => marco.remove(), { once: true });
    ventana.focus();
    ventana.print();
  } catch (error) {
    marco.remove();
    throw error;
  }
}

async function cargarEdiciones() {
  const ediciones = [];
  for (let desde = 0;; desde += 100) {
    const { data, error } = await supabase.from(TABLA).select('*')
      .order('anio', { ascending: false }).order('titulo').order('id').range(desde, desde + 99);
    if (error) throw error;
    ediciones.push(...data);
    if (data.length < 100) return ediciones;
  }
}

export default function ControlCampanas() {
  const [ediciones, setEdiciones] = useState([]);
  const [anio, setAnio] = useState(anioActual);
  const [borrador, setBorrador] = useState(null);
  const [original, setOriginal] = useState(null);
  const [importando, setImportando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [recarga, setRecarga] = useState(0);
  const [listar, setListar] = useState(false);
  const [pestana, setPestana] = useState('compras');
  const intentoAuto = useRef(null);
  const bloqueoGuardado = useRef(false);
  const anual = useRef(null);
  const informe = useRef(null);
  const sucio = borrador !== original;
  const visible = ediciones.filter((campana) => campana.anio === anio);
  const historico = ediciones.filter((campana) => borrador &&
    campana.titulo.trim().toLocaleLowerCase('es') === borrador.titulo.trim().toLocaleLowerCase('es'));
  const anios = [...new Set([anioActual, anio, ...ediciones.map((campana) => campana.anio)])].sort((a, b) => b - a);

  useEffect(() => {
    let vigente = true;
    cargarEdiciones().then((resultado) => {
      if (!vigente) return;
      setEdiciones(resultado);
      setListar(true);
    }).catch((problema) => {
      if (vigente) setError(`No se pudieron cargar las campañas. ${problema.message}`);
    }).finally(() => {
      if (vigente) setCargando(false);
    });
    return () => { vigente = false; };
  }, [recarga]);

  useEffect(() => {
    if (!sucio && !importando) return;
    const proteger = (evento) => { evento.preventDefault(); evento.returnValue = ''; };
    window.addEventListener('beforeunload', proteger);
    return () => window.removeEventListener('beforeunload', proteger);
  }, [sucio, importando]);

  function abrir(campana, persistida = true) {
    if (bloqueoGuardado.current) return;
    if ((sucio || importando) && !window.confirm('¿Descartar los cambios sin guardar de esta edición?')) return;
    setPestana('compras');
    setBorrador(campana);
    setOriginal(persistida ? campana : null);
    setImportando(false);
    setError('');
    setAviso('');
    if (campana) setAnio(campana.anio);
  }

  function cambiar(clave, valor) {
    setBorrador((actual) => ({ ...actual, [clave]: valor }));
    setAviso('');
    setError('');
  }

  async function guardar(evento) {
    evento?.preventDefault();
    if (bloqueoGuardado.current || !borrador || !sucio || importando) return;
    setError('');
    setAviso('');
    const { id, revision, ...datos } = borrador;
    datos.titulo = datos.titulo.trim();
    datos.anio = Number(datos.anio);
    datos.inicio ||= null;
    datos.fin ||= null;
    if (!datos.titulo || !Number.isInteger(datos.anio) || datos.anio < 1900 || datos.anio > 9999 || (datos.inicio && Number(datos.inicio.slice(0, 4)) !== datos.anio) ||
        (datos.inicio && datos.fin && datos.fin < datos.inicio)) {
      setError('Revisa el título y las fechas. El inicio debe corresponder al año de la edición y preceder al fin.');
      return;
    }
    for (const [clave, { campos }] of Object.entries(secciones)) {
      for (const fila of datos[clave]) {
        if (campos.some(([campo, , tipo, requerido]) => requerido && tipo !== 'number' && !fila[campo]?.trim())) {
          setError('Completa los nombres de las líneas antes de guardar.');
          return;
        }
      }
    }
    if (datos.compras.some((fila) => !pendienteCompra(fila) && (importeCompra(fila) === null || (fila.tipoImporte === 'unitario' && (leerNumero(fila.cantidad) ?? -1) < 0)))) {
      setError('Completa la cantidad y el precio de las compras antes de guardar.');
      return;
    }
    if (['produccion', 'sobrantes'].some((clave) => datos[clave].some((fila) => (leerNumero(fila.unidades) ?? -1) < 0)) ||
        datos.personal.some((fila) => ['horas', 'coste'].some((campo) => fila[campo] != null && fila[campo] !== '' && (leerNumero(fila[campo]) ?? -1) < 0))) {
      setError('Revisa las unidades, horas y costes introducidos.');
      return;
    }
    bloqueoGuardado.current = true;
    setGuardando(true);
    try {
      const peticion = id
        ? supabase.from(TABLA).update({ ...datos, revision: revision + 1 }).eq('id', id).eq('revision', revision)
        : supabase.from(TABLA).insert(datos);
      const { data, error: problema } = await peticion.select().maybeSingle();
      if (problema) throw problema;
      if (!data) throw new Error('Esta edición se ha modificado en otra sesión. Vuelve a cargarla antes de sobrescribir los datos.');
      setEdiciones((actuales) => [...actuales.filter((campana) => campana.id !== data.id), data]
        .sort((a, b) => b.anio - a.anio || a.titulo.localeCompare(b.titulo, 'es')));
      setBorrador((actual) => actual === borrador ? data : { ...actual, id: data.id, revision: data.revision });
      setOriginal(data);
      setAnio(data.anio);
      setAviso('');
    } catch (problema) {
      setError(problema.code === '23505' ? 'Ya existe una edición con ese título y año. Abre la edición existente.' : `No se pudo guardar. ${problema.message}`);
    } finally {
      bloqueoGuardado.current = false;
      setGuardando(false);
    }
  }

  useEffect(() => {
    if (!borrador || !sucio || guardando || importando || intentoAuto.current === borrador) return;
    const temporizador = setTimeout(() => {
      intentoAuto.current = borrador;
      guardar();
    }, 850);
    return () => clearTimeout(temporizador);
  }, [borrador, sucio, guardando, importando]);

  function imprimir(referencia, titulo, horizontal = false) {
    try {
      imprimirInforme(referencia.current, titulo, horizontal);
    } catch {
      setError('No se pudo abrir la vista de impresión.');
    }
  }

  const santEloi = visible.find((campana) => esSantEloi(campana.titulo));
  const sugerencia = borrador && esSantEloi(borrador.titulo) ? SANT_ELOI : '';
  return <div className="campanas">
    <h1>Control de fiestas y campañas</h1>
    {error && <p className="campanas-error" role="alert">{error}</p>}
    {aviso && <p role="status">{aviso}</p>}
    {cargando && <p role="status">Cargando ediciones…</p>}
    {!cargando && !listar && <button type="button" onClick={() => {
      setCargando(true);
      setError('');
      setRecarga((valor) => valor + 1);
    }}>Reintentar</button>}

    {listar && <section className="campanas-panel">
      <div className="campanas-cabecera">
        <h2>Histórico anual</h2>
        <div className="campanas-acciones">
          <label>Año del histórico<select value={anio} disabled={guardando} onChange={(evento) => setAnio(Number(evento.target.value))}>
            {anios.map((valor) => <option key={valor}>{valor}</option>)}
          </select></label>
          <button type="button" disabled={guardando} onClick={() => abrir(nueva(anio), false)}>Nueva campaña</button>
          <button type="button" className="campanas-primario" disabled={guardando} onClick={() =>
            santEloi ? abrir(santEloi) : abrir(nueva(anio, SANT_ELOI), false)}>
            {santEloi ? 'Abrir Tortell de Sant Eloi' : 'Crear Tortell de Sant Eloi'}
          </button>
          <button type="button" disabled={!visible.length} onClick={() => imprimir(anual, `Campañas ${anio}`, true)}>Imprimir histórico anual</button>
        </div>
      </div>
      <div className="campanas-acciones">
        {visible.map((campana) => <button type="button" key={campana.id} disabled={guardando}
          aria-pressed={original?.id === campana.id} onClick={() => abrir(campana)}>{campana.titulo}</button>)}
      </div>
      {!borrador && <TablaAnual ediciones={visible} />}
    </section>}

    {borrador && <form onSubmit={guardar}>
      <fieldset className="campanas-editor">
        <legend>Ficha de edición</legend>
        <section className="campanas-panel">
          <div className="campanas-cabecera">
            <h2>{borrador.titulo || 'Nueva campaña'}</h2>
            <div className="campanas-acciones">
              <button type="button" disabled={!original || sucio || guardando} onClick={() => imprimir(informe, `${original.titulo} ${original.anio}`, true)}>Imprimir</button>
              <button type="button" disabled={!original || sucio || guardando} onClick={() => exportarEdicion(original).catch((e) => setError(`No se pudo exportar. ${e.message}`))}>Exportar Excel</button>
              <button type="button" disabled={guardando || importando} onClick={() => abrir(null)}>Cerrar edición</button>
            </div>
          </div>
          {(pestana === 'resumen' || !original) && <><div className="campanas-campos">
            <label>Título de la campaña<input required maxLength={120} value={borrador.titulo} onChange={(evento) => cambiar('titulo', evento.target.value)} /></label>
            <label>Año de la edición<input type="number" required min="1900" max="9999" value={borrador.anio} onChange={(evento) => cambiar('anio', evento.target.value)} /></label>
            <label>Inicio<input type="date" value={borrador.inicio ?? ''} onChange={(evento) => cambiar('inicio', evento.target.value)} /></label>
            <label>Fin<input type="date" value={borrador.fin ?? ''} min={borrador.inicio || undefined} onChange={(evento) => cambiar('fin', evento.target.value)} /></label>
          </div>
          <label>Notas de la edición<textarea rows={2} maxLength={4000} value={borrador.notas} onChange={(evento) => cambiar('notas', evento.target.value)} /></label></>}
        </section>
        <nav className="campanas-pestanas" aria-label="Secciones de campaña">
          {[[ 'resumen', 'Resumen'], ['compras', 'Compras'], ['produccion', 'Producción'], ['ventas', 'Ventas TPV'], ['sobrantes', 'Sobrantes'], ['personal', 'Personal'], ['historico', 'Histórico anual']].map(([id, label]) =>
            <button type="button" key={id} disabled={importando && id !== 'ventas'} aria-pressed={pestana === id} onClick={() => setPestana(id)}>{label}</button>)}
        </nav>
        <div className="campanas-total-rapido"><span>Total compras {borrador.compras.some(pendienteCompra) ? '(provisional)' : ''}</span><strong>{formato(resumenCampana(borrador).compras, true)}</strong></div>
        {pestana === 'resumen' && <section className="campanas-panel">
          <h3>Balance de la edición</h3>
          <ResumenEconomico campana={borrador} />
          <ResumenDetalle campana={borrador} />
          <p>Los sobrantes previstos se calculan restando las ventas a la producción. La diferencia compara el recuento real con los sobrantes previstos.</p>
        </section>}
        {pestana === 'compras' && <EditorCompras filas={borrador.compras} onChange={(filas) => cambiar('compras', filas)} />}
        {pestana === 'produccion' && <EditorLineas tipo="produccion" filas={borrador.produccion} sugerencia={sugerencia} onChange={(filas) => cambiar('produccion', filas)} />}
        {pestana === 'ventas' && <section className="campanas-panel">
          <h3>Ventas del TPV</h3>
          {borrador.ventas ? <p>{borrador.ventas.archivo} · {borrador.ventas.hoja} · {borrador.ventas.productos.length} artículos</p> : <p>Sin ventas importadas.</p>}
          {!importando && <button type="button" onClick={() => setImportando(true)}>{borrador.ventas ? 'Sustituir Excel de ventas' : 'Importar Excel de ventas'}</button>}
          {importando && <ControlCampanasTpv titulo={borrador.titulo} produccion={borrador.produccion} ventas={borrador.ventas}
            onCancelar={() => setImportando(false)} onImportar={(ventas) => {
              cambiar('ventas', ventas);
              setImportando(false);
              setAviso('Ventas preparadas. Se guardarán automáticamente.');
            }} />}
        </section>}
        {pestana === 'sobrantes' && <EditorLineas tipo="sobrantes" filas={borrador.sobrantes} sugerencia={sugerencia} onChange={(filas) => cambiar('sobrantes', filas)} />}
        {pestana === 'personal' && <EditorLineas tipo="personal" filas={borrador.personal} onChange={(filas) => cambiar('personal', filas)} />}
        {pestana === 'historico' && <section className="campanas-panel">
          <h3>Campañas de {anio}</h3><TablaAnual ediciones={visible} />
          <h3>Ediciones de {borrador.titulo}</h3>
          <Tabla titulos={['Año', ...titulosResumen]} filas={historico.map((campana) =>
            [<button type="button" disabled={guardando || importando} key={campana.id} onClick={() => abrir(campana)}>{campana.anio}</button>, ...celdasResumen(resumenCampana(campana), campana)])} />
        </section>}
        <div className="campanas-guardar">
          <button type="submit" className="campanas-primario" disabled={!sucio || importando || guardando}>{guardando ? 'Guardando…' : 'Guardar edición'}</button>
          <span role="status">{guardando ? 'Guardando automáticamente…' : sucio ? (error ? 'Cambios sin guardar — revisa el aviso' : 'Cambios pendientes de guardado automático') : 'Edición guardada'}</span>
          {error && <span>{error}</span>}
        </div>
      </fieldset>
    </form>}

    <div className="campanas-impresion">
      <div ref={anual}><h1>Histórico de campañas · {anio}</h1><TablaAnual ediciones={visible} /></div>
      <div ref={informe}>{original && <InformeEdicion campana={original} />}</div>
    </div>
  </div>;
}
