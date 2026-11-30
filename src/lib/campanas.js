export const SANT_ELOI = 'Tortell de Sant Eloi';
export const normalizar = (valor) => String(valor ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const esSantEloi = (titulo) => normalizar(titulo) === normalizar(SANT_ELOI);
const redondear = (valor) => Number(valor.toFixed(3));
const redondearEuros = (valor) => Number(valor.toFixed(2));

export function leerNumero(valor) {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  const texto = String(valor ?? '').replace(/[\s€]/g, '').replace(/−/g, '-');
  if (texto.includes(',') && !/^[-+]?(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(texto)) return null;
  const neutral = texto.replace(/\.(?=.*,)/g, '').replace(',', '.');
  return /^[-+]?\d+(\.\d+)?$/.test(neutral) ? leerNumero(Number(neutral)) : null;
}

const encabezados = {
  producto: /^(nombre( articulo)?|producto|articulo|descripcion|descripcio|article|denominacion|nom|item)$/,
  codigo: /^(id|id articulo|codigo( de articulo| articulo| tpv)?|referencia|codi( article)?|sku|plu)$/,
  unidades: /^(cantidad( vendida)?|cant|cantidades|unidades( vendidas)?|unitats( venudes)?|uds|ud|u|quantitat|quantitat venuda|qty)$/,
  importe: /^(importe( total| venta| ventas)?|total( euros| iva incluido| venta| ventas)?|import( total)?|venta total|ventas euros|total neto|total bruto)$/,
};

export function detectarColumnas(filas) {
  const candidatas = filas.slice(0, 60).map((fila, cabecera) => ({
    cabecera,
    ...Object.fromEntries(Object.entries(encabezados).map(([clave, patron]) =>
      [clave, fila.findIndex((celda) => patron.test(normalizar(celda)))])),
  }));
  return candidatas.find((fila) => fila.unidades >= 0 && (fila.producto >= 0 || fila.codigo >= 0))
    ?? candidatas.find((fila) => fila.producto >= 0 && fila.codigo >= 0)
    ?? candidatas.find((fila) => fila.producto >= 0)
    ?? candidatas[0];
}

export function agruparVentas(filas, columnas) {
  if (!columnas || columnas.unidades < 0 || (columnas.producto < 0 && columnas.codigo < 0)) return null;
  const asignadas = ['unidades', 'producto', 'codigo', 'importe'].map((clave) => columnas[clave]).filter((indice) => indice >= 0);
  if (new Set(asignadas).size !== asignadas.length) throw new Error('Asigna una columna distinta a cada campo.');
  const productos = new Map();
  let omitidas = 0;
  for (const fila of filas.slice(columnas.cabecera + 1)) {
    const producto = String(fila[columnas.producto] ?? '').trim();
    const codigo = String(fila[columnas.codigo] ?? '').trim();
    const nombre = normalizar(producto);
    if ((!producto && !codigo) || /^(sub ?total|total|resumen)( |$)/.test(nombre)) continue;
    const unidades = leerNumero(fila[columnas.unidades]);
    if (unidades === null) {
      omitidas++;
      continue;
    }
    const importe = leerNumero(fila[columnas.importe]);
    const clave = codigo ? `codigo:${codigo}` : `nombre:${nombre}`;
    const actual = productos.get(clave) ?? { clave, producto: producto || codigo, codigo, unidades: 0, importe: 0 };
    actual.unidades += unidades;
    actual.importe = actual.importe === null || importe === null ? null : actual.importe + importe;
    productos.set(clave, actual);
  }
  return {
    productos: [...productos.values()].map((fila) => ({
      ...fila, unidades: redondear(fila.unidades),
      importe: fila.importe === null ? null : redondearEuros(fila.importe),
    })),
    omitidas,
  };
}

export function productoCampana(fila, titulo) {
  if (fila.productoCampana) return fila.productoCampana;
  const nombre = normalizar(fila.producto);
  if (esSantEloi(titulo) && (fila.codigo === '5124' || nombre === 'sant eloi' || nombre === 'tortell sant eloi' || nombre === normalizar(SANT_ELOI))) {
    return SANT_ELOI;
  }
  return fila.producto;
}

export function resumenCampana(campana) {
  const productos = new Map();
  for (const [campo, filas] of [
    ['producidas', campana.produccion],
    ['vendidas', campana.ventas?.productos ?? []],
    ['contadas', campana.sobrantes],
  ]) {
    for (const fila of filas) {
      const producto = productoCampana(fila, campana.titulo);
      const clave = normalizar(producto);
      const actual = productos.get(clave) ?? { producto, producidas: 0, vendidas: null, contadas: null, importe: null };
      if (campo === 'vendidas') {
        if (actual.vendidas === null) actual.importe = fila.importe;
        else if (actual.importe !== null && fila.importe !== null) actual.importe = redondearEuros(actual.importe + fila.importe);
        else actual.importe = null;
      }
      actual[campo] = redondear((actual[campo] ?? 0) + Number(fila.unidades));
      productos.set(clave, actual);
    }
  }
  const detalle = [...productos.values()].map((fila) => {
    const previstas = campana.ventas ? redondear(fila.producidas - (fila.vendidas ?? 0)) : null;
    return {
      ...fila,
      previstas,
      diferencia: previstas === null || fila.contadas === null ? null : redondear(fila.contadas - previstas),
    };
  });
  const ventas = campana.ventas?.productos;
  const importe = ventas?.every((fila) => fila.importe !== null)
    ? redondearEuros(ventas.reduce((total, fila) => total + fila.importe, 0))
    : null;
  return {
    detalle,
    compras: redondearEuros(campana.compras.reduce((total, fila) => total + Number(fila.importe), 0)),
    producidas: redondear(detalle.reduce((total, fila) => total + fila.producidas, 0)),
    vendidas: ventas ? redondear(detalle.reduce((total, fila) => total + fila.vendidas, 0)) : null,
    previstas: ventas ? redondear(detalle.reduce((total, fila) => total + fila.previstas, 0)) : null,
    contadas: campana.sobrantes.length ? redondear(detalle.reduce((total, fila) => total + (fila.contadas ?? 0), 0)) : null,
    importe,
  };
}
