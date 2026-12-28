import test from 'node:test';
import assert from 'node:assert/strict';
import { agruparVentas, detectarColumnas, resumenCampana, SANT_ELOI } from '../src/lib/campanas.js';

test('el catálogo del TPV no se interpreta como ventas', () => {
  const filas = [['Listado de Articulos'], [], ['ID', 'NOMBRE', 'PVP1', 'COSTE'], ['5124', 'SANT ELOI', 20, 10]];
  const columnas = detectarColumnas(filas);
  assert.equal(columnas.cabecera, 2);
  assert.equal(columnas.unidades, -1);
  assert.equal(agruparVentas(filas, columnas), null);
});

test('agrupa ventas y devoluciones por código y excluye totales del informe', () => {
  const filas = [
    ['Ventas del 01/12/2026'], ['Codi', 'Article', 'Unitats venudes', 'Import total'],
    ['5124', 'SANT ELOI', '10', '1.250,50 €'], ['5124', 'SANT ELOI', -1, '-125,05'],
    ['4259', 'Otro artículo', 3, ''], ['', 'Total general', 12, '1.125,45'],
    ['5124', 'SANT ELOI', 'n/d', '0'],
  ];
  const columnas = detectarColumnas(filas);
  const resultado = agruparVentas(filas, columnas);
  assert.deepEqual(resultado, { omitidas: 1, productos: [
    { clave: 'codigo:5124', producto: 'SANT ELOI', codigo: '5124', unidades: 9, importe: 1125.45 },
    { clave: 'codigo:4259', producto: 'Otro artículo', codigo: '4259', unidades: 3, importe: null },
  ] });
  assert.throws(() => agruparVentas(filas, { ...columnas, importe: columnas.unidades }), /columna distinta/);
});

test('cuadra la edición de Sant Eloi por nombre y código TPV y conserva recuentos cero', () => {
  const campana = {
    titulo: SANT_ELOI,
    compras: [{ importe: '50.35' }, { importe: '10.22' }],
    produccion: [{ producto: SANT_ELOI, unidades: '12' }],
    sobrantes: [{ producto: 'Sant Eloi', unidades: '0' }],
    ventas: { productos: [
      { codigo: '5124', producto: 'SANT ELOI', unidades: 8, importe: 160 },
      { codigo: '0002', producto: 'Tortell', productoCampana: SANT_ELOI, unidades: 2, importe: 40 },
    ] },
  };
  assert.deepEqual(resumenCampana(campana), {
    compras: 60.57, producidas: 12, vendidas: 10, previstas: 2, contadas: 0, importe: 200,
    detalle: [{ producto: SANT_ELOI, producidas: 12, vendidas: 10, previstas: 2, contadas: 0, diferencia: -2, importe: 200 }],
  });
  assert.equal(resumenCampana({ ...campana, ventas: null }).previstas, null);
  assert.equal(resumenCampana({ ...campana, sobrantes: [] }).contadas, null);
});


test('calcula 855,80 euros de compras con precios unitarios', async () => {
  const { importeCompra, agruparCompras, balanceEconomico } = await import('../src/lib/campanas.js');
  const compras = [[30, '15,68'], [20, 15.52], [10, 6.25], [2, 6.25]].map(([cantidad, importe]) => ({ cantidad, importe, tipoImporte: 'unitario', proveedor: 'A' }));
  assert.deepEqual(compras.map(importeCompra), [470.4, 310.4, 62.5, 12.5]);
  assert.equal(agruparCompras(compras)[0].total, 855.8);
  assert.equal(balanceEconomico({ compras, produccion: [], sobrantes: [], personal: [] }).compras, 855.8);
});

test('histórico conserva total original hasta confirmación explícita', async () => {
  const { importeCompra, precioUnitarioCompra, balanceEconomico } = await import('../src/lib/campanas.js');
  const fila = { cantidad: 30, importe: 15.68 };
  assert.equal(importeCompra(fila), 15.68);
  assert.equal(importeCompra({ ...fila, tipoImporte: 'total' }), 15.68);
  assert.equal(importeCompra({ ...fila, tipoImporte: 'unitario' }), 470.4);
  assert.equal(importeCompra({ cantidad: '', importe: 5, tipoImporte: 'unitario' }), null);
  assert.equal(importeCompra({ cantidad: 3, importe: 0.335, tipoImporte: 'unitario' }), 1.01);
  assert.equal(precioUnitarioCompra({ cantidad: 4, importe: '20', tipoImporte: 'total' }), 5);
  const campana = { compras: [fila], produccion: [], sobrantes: [], personal: [{ coste: 10 }], ventas: { productos: [{ producto: 'A', unidades: 1, importe: 600 }] } };
  assert.equal(balanceEconomico(campana).beneficio, null);
  assert.equal(balanceEconomico({ ...campana, compras: [{ ...fila, tipoImporte: 'unitario' }] }).beneficio, 119.6);
  assert.deepEqual(fila, { cantidad: 30, importe: 15.68 });
});
