import { useState } from 'react';
import { agruparVentas, detectarColumnas, esSantEloi, normalizar, productoCampana } from '../lib/campanas.js';

const CAMPOS = [
  ['producto', 'Nombre del artículo'],
  ['codigo', 'Código TPV'],
  ['unidades', 'Cantidad vendida'],
  ['importe', 'Importe total de venta'],
];

export default function ControlCampanasTpv({ titulo, produccion, ventas, onImportar, onCancelar }) {
  const [archivo, setArchivo] = useState(null);
  const [hojas, setHojas] = useState([]);
  const [indice, setIndice] = useState(0);
  const [columnas, setColumnas] = useState(null);
  const [seleccion, setSeleccion] = useState(null);
  const [vinculos, setVinculos] = useState({});
  const [filtro, setFiltro] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const filas = hojas[indice]?.filas ?? [];
  const cabecera = filas[columnas?.cabecera] ?? [];
  const ancho = Math.max(0, ...filas.slice(0, 60).map((fila) => fila.length));
  let agrupadas;
  let errorColumnas;
  try {
    agrupadas = agruparVentas(filas, columnas);
  } catch (problema) {
    errorColumnas = problema.message;
  }

  const nombres = new Map(produccion.filter((fila) => fila.producto.trim()).map((fila) => {
    const nombre = productoCampana(fila, titulo).trim();
    return [normalizar(nombre), nombre];
  }));
  if (esSantEloi(titulo)) nombres.set(normalizar(titulo), titulo);
  const productos = agrupadas?.productos ?? [];
  const elegidos = seleccion ?? new Set(productos.filter((fila) =>
    nombres.has(normalizar(productoCampana(fila, titulo)))).map((fila) => fila.clave));
  const visibles = productos.filter((fila) =>
    normalizar(`${fila.codigo} ${fila.producto}`).includes(normalizar(filtro)));

  function elegirHoja(nuevasHojas, posicion) {
    setIndice(posicion);
    setColumnas(detectarColumnas(nuevasHojas[posicion].filas));
    setSeleccion(null);
    setVinculos({});
    setFiltro('');
  }

  async function leerArchivo(file) {
    if (!file) return;
    setArchivo(null);
    setHojas([]);
    setColumnas(null);
    setError('');
    setCargando(true);
    try {
      if (!/\.(xlsx|xls)$/i.test(file.name) || file.size > 12 * 1024 * 1024) {
        throw new Error('Selecciona un archivo XLS o XLSX de hasta 12 MB.');
      }
      const XLSX = await import('xlsx');
      const libro = XLSX.read(await file.arrayBuffer(), { sheetRows: 50002 });
      const nuevasHojas = libro.SheetNames.map((nombre) => ({
        nombre,
        filas: XLSX.utils.sheet_to_json(libro.Sheets[nombre], { header: 1, defval: '', raw: true }),
      })).filter((hoja) => hoja.filas.some((fila) => fila.some((celda) => celda !== '')));
      if (!nuevasHojas.length) throw new Error('El Excel está vacío.');
      if (nuevasHojas.some((hoja) => hoja.filas.length > 50000)) {
        throw new Error('Exporta un informe del período de la campaña con un máximo de 50.000 filas por hoja.');
      }
      const conVentas = nuevasHojas.findIndex((hoja) => detectarColumnas(hoja.filas)?.unidades >= 0);
      elegirHoja(nuevasHojas, Math.max(0, conVentas));
      setHojas(nuevasHojas);
      setArchivo(file.name);
    } catch (problema) {
      setError(problema.message || 'No se pudo abrir el Excel.');
    } finally {
      setCargando(false);
    }
  }

  function cambiarColumna(campo, valor) {
    setColumnas((actual) => ({
      ...(campo === 'cabecera' ? detectarColumnas([filas[valor]]) : actual),
      [campo]: valor,
    }));
    setSeleccion(null);
    setVinculos({});
  }

  function alternar(claves, marcada) {
    const resultado = new Set(elegidos);
    for (const clave of claves) {
      if (marcada) resultado.add(clave);
      else resultado.delete(clave);
    }
    setSeleccion(resultado);
  }

  function prepararImportacion() {
    onImportar({
      archivo,
      hoja: hojas[indice].nombre,
      fecha: new Date().toISOString(),
      productos: productos.filter((fila) => elegidos.has(fila.clave)).map((fila) =>
        vinculos[fila.clave] ? { ...fila, productoCampana: vinculos[fila.clave] } : fila),
    });
  }

  return <section className="campanas-panel" aria-label="Importar ventas del TPV">
    <h3>Importar ventas del TPV</h3>
    <p>Selecciona un informe de ventas del período completo de esta edición. {ventas && 'Al guardar, la nueva importación sustituirá las ventas anteriores de esta edición.'}</p>
    <div className="campanas-campos">
      <label>Excel del TPV<input type="file" accept=".xlsx,.xls" disabled={cargando} onChange={(evento) => {
        const file = evento.target.files[0];
        evento.target.value = '';
        void leerArchivo(file);
      }} /></label>
      {hojas.length > 0 && <>
        <label>Hoja<select value={indice} onChange={(evento) => elegirHoja(hojas, Number(evento.target.value))}>
          {hojas.map((hoja, posicion) => <option key={hoja.nombre} value={posicion}>{hoja.nombre}</option>)}
        </select></label>
        <label>Fila de encabezados<select value={columnas.cabecera} onChange={(evento) => cambiarColumna('cabecera', Number(evento.target.value))}>
          {filas.slice(0, 60).map((fila, posicion) => <option key={posicion} value={posicion}>
            {posicion + 1} · {fila.filter(Boolean).join(' / ').slice(0, 90)}
          </option>)}
        </select></label>
        {CAMPOS.map(([campo, etiqueta]) => <label key={campo}>{etiqueta}
          <select value={columnas[campo]} onChange={(evento) => cambiarColumna(campo, Number(evento.target.value))}>
            <option value={-1}>Sin asignar</option>
            {Array.from({ length: ancho }, (_, posicion) => <option key={posicion} value={posicion}>
              {posicion + 1} · {cabecera[posicion] || 'Sin título'}
            </option>)}
          </select>
        </label>)}
      </>}
    </div>
    {cargando && <p role="status">Leyendo el Excel…</p>}
    {error && <p role="alert">{error}</p>}
    {archivo && !agrupadas && <p role="status">{errorColumnas || 'Selecciona una columna de cantidades vendidas y otra de artículo o código. Un listado de artículos con PVP no contiene ventas.'}</p>}
    {agrupadas && <>
      {agrupadas.omitidas > 0 && <p role="status">Filas omitidas por cantidad vacía o inválida: {agrupadas.omitidas}. Revisa el Excel si esperabas incluirlas.</p>}
      <div className="campanas-acciones">
        <label>Buscar artículo o código<input type="search" value={filtro} onChange={(evento) => setFiltro(evento.target.value)} /></label>
        <span>{elegidos.size} artículos seleccionados de {productos.length}</span>
      </div>
      <div className="campanas-tabla campanas-vista-tpv">
        <table>
          <thead><tr><th><input type="checkbox" aria-label="Seleccionar todos los artículos visibles" disabled={!visibles.length}
            checked={visibles.length > 0 && visibles.every((fila) => elegidos.has(fila.clave))}
            onChange={(evento) => alternar(visibles.map((fila) => fila.clave), evento.target.checked)} /></th>
            <th>Código</th><th>Artículo</th><th>Unidades vendidas</th><th>Importe (€)</th>{nombres.size > 0 && <th>Producto de la campaña</th>}</tr></thead>
          <tbody>{visibles.map((fila) => <tr key={fila.clave}>
            <td><input type="checkbox" aria-label={`Incluir ${fila.producto} ${fila.codigo}`.trim()} checked={elegidos.has(fila.clave)}
              onChange={(evento) => alternar([fila.clave], evento.target.checked)} /></td>
            <td>{fila.codigo || '—'}</td><td>{fila.producto}</td><td>{fila.unidades}</td><td>{fila.importe?.toFixed(2) ?? '—'}</td>
            {nombres.size > 0 && <td><select aria-label={`Vincular ${fila.producto} ${fila.codigo}`.trim()}
              value={vinculos[fila.clave] ?? ''} onChange={(evento) => setVinculos((actual) =>
                ({ ...actual, [fila.clave]: evento.target.value }))}>
              <option value="">{productoCampana(fila, titulo)}</option>
              {[...nombres.values()].filter((nombre) => normalizar(nombre) !== normalizar(productoCampana(fila, titulo)))
                .map((nombre) => <option key={nombre}>{nombre}</option>)}
            </select></td>}
          </tr>)}</tbody>
        </table>
        {!visibles.length && <p>No hay artículos que mostrar.</p>}
      </div>
    </>}
    <div className="campanas-acciones">
      <button type="button" className="campanas-primario" onClick={prepararImportacion} disabled={!elegidos.size}>Aplicar selección</button>
      <button type="button" onClick={onCancelar}>Cancelar importación</button>
    </div>
  </section>;
}
