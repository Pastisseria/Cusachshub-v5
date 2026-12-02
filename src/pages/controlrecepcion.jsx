import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabase.js";
import { imagenAPdf } from "../services/imagenAPdf.js";
import { crearPdfConSello } from "../services/selloRecepcionPdf.js";
import { leerControlRecepcion } from "../services/lectorControlRecepcion.js";
import ComprasRecepcion, { leerCompraRecepcion } from "../components/ComprasRecepcion.jsx";
import { recalcularDocumentoIA } from "../ai/parserIA.js";
import { cargarCatalogoIA, compararLineasIA, ESTADOS_COMPARACION_IA } from "../services/comparadorIA.js";
import { importarAlbaranCompletoIA } from "../services/actualizadorCatalogoIA.js";
import "../styles/controlrecepcion.css";

const HOY = new Date().toISOString().slice(0, 10);
const CONTROL_VACIO = { fecha_recepcion: HOY, hora_recepcion: "", proveedor_id: "", proveedor: "", responsable_recepcion: "", temperatura: "", temperatura_estado: "conforme", estado_revision: "pendiente", embalaje: "pendiente", caducidad_etiquetado: "pendiente", lote_etiquetado: "pendiente", aspecto_producto: "pendiente", transporte: "pendiente", posicion_sello: "abajo_izquierda", observaciones: "" };
const CAMPOS_CONTROL = [["embalaje", "Envase / embalaje"], ["caducidad_etiquetado", "Caducidad / etiquetado"], ["lote_etiquetado", "Lote / etiquetado"], ["aspecto_producto", "Aspecto del producto"], ["transporte", "Estado del transporte"]];

export default function ControlRecepcion() {
  const [registros, setRegistros] = useState([]);
  const [proveedores, setProveedores] = useState([]);
  const [archivos, setArchivos] = useState([]);
  const [editando, setEditando] = useState(null);
  const [form, setForm] = useState(CONTROL_VACIO);
  const [mensaje, setMensaje] = useState("");
  const [subiendo, setSubiendo] = useState(false);
  const [asignandoId, setAsignandoId] = useState(null);
  const [proveedorSeleccionado, setProveedorSeleccionado] = useState("");
  const [resumenCatalogo, setResumenCatalogo] = useState(null);
  const [gastoMes, setGastoMes] = useState([]);
  const [solicitudCompra, setSolicitudCompra] = useState(null);
  const [mostrarCompras, setMostrarCompras] = useState(false);
  const input = useRef(null);
  const cameraInput = useRef(null);
  const relecturas = useRef(new Set());

  const normalizar = (valor = "") => String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(sa|sl|slu|sau)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

  function encontrarProveedor(nombre = "") {
    const buscado = normalizar(nombre);
    if (!buscado) return null;
    return proveedores.find((item) => {
      const nombres = [item.nombre, item.nombre_comercial, item.razon_social].filter(Boolean).map(normalizar);
      return nombres.some((valor) => valor.includes(buscado) || buscado.includes(valor) || (buscado.includes("arcon") && valor.includes("arcon food")));
    }) || null;
  }

  async function cargarProveedores() {
    const { data, error } = await supabase.from("proveedores").select("id,nombre,nombre_comercial,razon_social,activo").eq("activo", true).order("nombre");
    if (error) return setMensaje(`No se pudieron cargar los proveedores: ${error.message}`);
    setProveedores(data || []);
  }

  async function actualizarLectura(registro) {
    if (relecturas.current.has(registro.id)) return;
    relecturas.current.add(registro.id);
    try {
      setMensaje(`Leyendo automáticamente ${registro.archivo_nombre}…`);
      const descarga = await supabase.storage.from("higiene-pdfs").download(registro.archivo_ruta);
      if (descarga.error) throw descarga.error;
      const archivo = new File([descarga.data], registro.archivo_nombre, { type: "application/pdf" });
      const lectura = await leerControlRecepcion(archivo, ({ estado, progreso }) => setMensaje(`${estado} · ${Math.round(progreso)}%`));
      const proveedor = encontrarProveedor(lectura.proveedor || registro.proveedor);
      const cambios = { fecha_recepcion: lectura.fecha_recepcion || registro.fecha_recepcion, hora_recepcion: lectura.hora_recepcion || registro.hora_recepcion, proveedor_id: registro.proveedor_id || proveedor?.id || null, proveedor: registro.proveedor_id ? registro.proveedor : proveedor?.nombre || lectura.proveedor || registro.proveedor, responsable_recepcion: lectura.responsable_recepcion || registro.responsable_recepcion, temperatura: lectura.temperatura ?? registro.temperatura, estado_revision: lectura.estado_revision, controles: lectura.controles, sello_detectado: lectura.sello_detectado, lectura_automatica: lectura };
      const { error } = await supabase.from("higiene_control_recepcion").update(cambios).eq("id", registro.id);
      if (error) throw error;
      setMensaje(lectura.sello_detectado ? "Sello existente leído automáticamente. El documento ya está revisado." : "No se ha detectado un sello existente.");
      await cargar(false);
    } catch (error) {
      setMensaje(`No se pudo leer automáticamente: ${error.message}`);
    }
  }

  async function cargar(releer = true) {
    const lista = [];
    const tamanoPagina = 250;
    while (true) {
      const { data, error } = await supabase.from("higiene_control_recepcion").select("*")
        .order("fecha_recepcion", { ascending: false }).order("created_at", { ascending: false }).order("id")
        .range(lista.length, lista.length + tamanoPagina - 1);
      if (error) {
        setMensaje(`No se pudo cargar el control: ${error.message}`);
        return;
      }
      lista.push(...data);
      if (data.length < tamanoPagina) break;
    }
    {
      setRegistros(lista);
      if (releer) {
        const pendiente = lista.find((registro) => registro.estado_revision === "pendiente" && !registro.sello_detectado);
        if (pendiente) setTimeout(() => actualizarLectura(pendiente), 0);
      }
    }
  }

  useEffect(() => { cargarProveedores(); }, []);
  useEffect(() => { cargar(proveedores.length > 0); cargarGastoMes(); }, [proveedores]);
  useEffect(() => {
    function pegar(evento) {
      const pegados = [...(evento.clipboardData?.files || [])].filter((archivo) => archivo.type === "application/pdf" || archivo.type.startsWith("image/"));
      if (!pegados.length) return;
      evento.preventDefault();
      setArchivos((actuales) => [...actuales, ...pegados]);
      setMensaje(`${pegados.length} documento(s) pegado(s).`);
    }
    window.addEventListener("paste", pegar);
    return () => window.removeEventListener("paste", pegar);
  }, []);

  function agregarArchivos(nuevos) {
    const validos = Array.from(nuevos || []).filter((archivo) => archivo.type === "application/pdf" || archivo.type.startsWith("image/"));
    setArchivos((actuales) => [...actuales, ...validos]);
    if (validos.length) setMensaje(`${validos.length} documento(s) añadido(s). Total en cola: ${archivos.length + validos.length}.`);
  }

  async function actualizarCatalogoDesdeAlbaran(archivo, { lectura, analisis }) {
    const proveedorId = analisis.proveedor_id || lectura.proveedor_id || "";
    if (!proveedorId) return { omitido: true, motivo: "Proveedor pendiente de asignar" };
    const proveedor = proveedores.find((p) => String(p.id) === String(proveedorId));
    const catalogo = await cargarCatalogoIA(proveedorId);
    const comparadas = compararLineasIA(analisis.lineas || [], catalogo);
    const seguras = comparadas.map((linea) => {
      if (linea.estado_ia === ESTADOS_COMPARACION_IA.POSIBLE_COINCIDENCIA || linea.estado_ia === ESTADOS_COMPARACION_IA.REVISAR) {
        return { ...linea, confirmado: false, crear_articulo: false, actualizar_precio: false };
      }
      return linea;
    });
    if (!seguras.length) return { omitido: true, motivo: "Sin artículos detectados" };
    const totales = recalcularDocumentoIA(seguras);
    const resultado = await importarAlbaranCompletoIA({
      archivo,
      proveedorId,
      proveedorNombre: proveedor?.nombre || analisis.proveedor_nombre || "",
      lectura,
      analisis: { ...analisis, ...totales },
      lineas: seguras,
      recargarAlFinal: false,
    });
    return { ...resultado, proveedor: proveedor?.nombre || analisis.proveedor_nombre || "" };
  }

  async function cargarGastoMes() {
    const inicio = new Date();
    inicio.setDate(1);
    const desde = inicio.toISOString().slice(0, 10);
    const siguiente = new Date(inicio.getFullYear(), inicio.getMonth() + 1, 1).toISOString().slice(0, 10);
    const { data, error } = await supabase.from("importaciones_albaran_v3")
      .select("proveedor_id,proveedor_nombre,total,fecha_albaran")
      .gte("fecha_albaran", desde).lt("fecha_albaran", siguiente)
      .in("estado", ["importado", "importado_con_errores", "importado_pendiente_revision"]);
    if (error) return;
    const mapa = new Map();
    for (const fila of data || []) {
      const clave = fila.proveedor_id || fila.proveedor_nombre || "sin-proveedor";
      const actual = mapa.get(clave) || { proveedor: fila.proveedor_nombre || "Sin proveedor", total: 0, albaranes: 0 };
      actual.total += Number(fila.total || 0);
      actual.albaranes += 1;
      mapa.set(clave, actual);
    }
    setGastoMes([...mapa.values()].sort((a,b) => b.total - a.total));
  }

  async function subirTodos() {
    if (!archivos.length) return setMensaje("Selecciona, arrastra o pega una foto o un PDF.");
    setSubiendo(true);
    let guardados = 0;
    let creados = 0;
    let actualizados = 0;
    let pendientesCatalogo = 0;
    for (const archivo of archivos) {
      try {
        setMensaje(`Leyendo ${guardados + 1} de ${archivos.length}: ${archivo.name}`);
        const lectura = await leerControlRecepcion(archivo, ({ estado, progreso }) => setMensaje(`${estado} · ${Math.round(progreso)}%`));
        const proveedor = encontrarProveedor(lectura.proveedor);
        const pdf = await imagenAPdf(archivo);
        const seguro = pdf.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const ruta = `control-recepcion/${Date.now()}-${guardados}-${seguro}`;
        const subida = await supabase.storage.from("higiene-pdfs").upload(ruta, pdf, { contentType: "application/pdf" });
        if (subida.error) throw subida.error;
        const { data: registro, error } = await supabase.from("higiene_control_recepcion").insert({ fecha_recepcion: lectura.fecha_recepcion || HOY, hora_recepcion: lectura.hora_recepcion || null, proveedor_id: proveedor?.id || null, proveedor: proveedor?.nombre || lectura.proveedor || null, responsable_recepcion: lectura.responsable_recepcion || null, temperatura: lectura.temperatura, estado_revision: lectura.estado_revision, nombre_original: archivo.name, archivo_nombre: pdf.name, archivo_ruta: ruta, controles: lectura.controles, sello_detectado: lectura.sello_detectado, lectura_automatica: lectura }).select("id").single();
        if (error) { await supabase.storage.from("higiene-pdfs").remove([ruta]); throw error; }
        guardados += 1;
        try {
          setMensaje(`Actualizando artículos y precios de ${archivo.name}…`);
          const resultado = await leerCompraRecepcion(archivo, proveedores, ({ estado, progreso }) => setMensaje(`${estado} · ${Math.round(progreso || 0)}%`));
          const { error: errorCompra } = await supabase.from("higiene_control_recepcion")
            .update({ compra_albaran: resultado.compra }).eq("id", registro.id).is("compra_albaran", null);
          if (errorCompra) throw errorCompra;
          const catalogoResultado = await actualizarCatalogoDesdeAlbaran(archivo, resultado);
          if (catalogoResultado?.resumen) {
            creados += catalogoResultado.resumen.articulos_creados || 0;
            actualizados += catalogoResultado.resumen.precios_actualizados || 0;
            pendientesCatalogo += catalogoResultado.resumen.articulos_omitidos || 0;
          } else if (catalogoResultado?.omitido) pendientesCatalogo += 1;
        } catch (errorCatalogo) {
          if (errorCatalogo?.codigo !== "ALBARAN_DUPLICADO") pendientesCatalogo += 1;
          console.warn("No se pudo actualizar el catálogo desde Control de recepción:", errorCatalogo);
        }
      } catch (error) {
        setMensaje(`Error en ${archivo.name}: ${error.message}. Continúo con los demás documentos…`);
      }
    }
    setArchivos([]);
    if (input.current) input.current.value = "";
    if (cameraInput.current) cameraInput.current.value = "";
    setSubiendo(false);
    setResumenCatalogo({ guardados, creados, actualizados, pendientes: pendientesCatalogo });
    setMensaje(`${guardados} albarán(es) guardado(s) · ${creados} artículo(s) nuevo(s) · ${actualizados} precio(s) actualizado(s)${pendientesCatalogo ? ` · ${pendientesCatalogo} pendiente(s) de revisar` : ""}.`);
    await Promise.all([cargar(), cargarGastoMes()]);
  }

  function revisar(registro, forzarSello = false) {
    const controles = registro.controles || {};
    const proveedor = proveedores.find((item) => item.id === registro.proveedor_id) || encontrarProveedor(registro.proveedor);
    setEditando({ ...registro, forzarSello });
    setForm({ ...CONTROL_VACIO, fecha_recepcion: registro.fecha_recepcion || HOY, hora_recepcion: registro.hora_recepcion?.slice(0, 5) || "", proveedor_id: proveedor?.id || "", proveedor: proveedor?.nombre || registro.proveedor || "", responsable_recepcion: registro.responsable_recepcion || "", temperatura: registro.temperatura ?? "", temperatura_estado: controles.temperatura_estado || "conforme", estado_revision: registro.estado_revision || "pendiente", posicion_sello: registro.posicion_sello || "abajo_izquierda", observaciones: registro.observaciones || "", ...Object.fromEntries(CAMPOS_CONTROL.map(([clave]) => [clave, controles[clave] || "pendiente"])) });
  }

  function todoConforme() {
    setForm((actual) => ({ ...actual, estado_revision: "conforme", temperatura_estado: "conforme", ...Object.fromEntries(CAMPOS_CONTROL.map(([clave]) => [clave, "conforme"])) }));
  }

  function iniciarAsignacion(registro) {
    setAsignandoId(registro.id);
    setProveedorSeleccionado("");
    setMensaje("Selecciona el proveedor y pulsa Guardar proveedor.");
  }

  async function guardarProveedorDirecto(registro) {
    if (!proveedorSeleccionado) return setMensaje("Selecciona un proveedor.");
    const proveedor = proveedores.find((item) => item.id === proveedorSeleccionado);
    if (!proveedor) return setMensaje("Proveedor no válido.");
    const { error } = await supabase.from("higiene_control_recepcion").update({
      proveedor_id: proveedor.id,
      proveedor: proveedor.nombre,
      revisado_at: new Date().toISOString()
    }).eq("id", registro.id);
    if (error) return setMensaje(`No se pudo guardar el proveedor: ${error.message}`);
    setAsignandoId(null);
    setProveedorSeleccionado("");
    setMensaje(`Proveedor asignado: ${proveedor.nombre}.`);
    await cargar(false);
  }

  async function marcarSelladoExistente(registro) {
    if (!window.confirm("¿Confirmas que este PDF ya lleva el sello de recepción y no hay que volver a ponerlo?")) return;
    const proveedor = proveedores.find((item) => item.id === registro.proveedor_id) || encontrarProveedor(registro.proveedor);
    const controlesActuales = registro.controles || {};
    const controles = {
      ...controlesActuales,
      temperatura_estado: controlesActuales.temperatura_estado || "conforme",
      ...Object.fromEntries(CAMPOS_CONTROL.map(([clave]) => [clave, controlesActuales[clave] === "no_conforme" ? "no_conforme" : "conforme"]))
    };
    const { error } = await supabase.from("higiene_control_recepcion").update({
      sello_detectado: true,
      estado_revision: "conforme",
      proveedor_id: proveedor?.id || registro.proveedor_id || null,
      proveedor: proveedor?.nombre || registro.proveedor || null,
      controles,
      revisado_at: new Date().toISOString()
    }).eq("id", registro.id);
    if (error) return setMensaje(`No se pudo marcar como ya sellado: ${error.message}`);
    relecturas.current.add(registro.id);
    setMensaje("Marcado como ya sellado. No se volverá a añadir otro sello.");
    await cargar(false);
  }

  async function guardarRevision(evento) {
    evento.preventDefault();
    if (form.estado_revision === "incidencia" && !form.observaciones.trim()) return setMensaje("Escribe una observación para guardar una incidencia.");
    if (!form.proveedor_id) return setMensaje("Selecciona un proveedor de tu lista.");
    setSubiendo(true);
    const controles = { temperatura_estado: form.temperatura_estado, ...Object.fromEntries(CAMPOS_CONTROL.map(([clave]) => [clave, form[clave]])) };
    try {
      let rutaSellada = editando.archivo_sellado_ruta;
      let nombreSellado = editando.archivo_sellado_nombre;
      if (!editando.sello_detectado || editando.forzarSello) {
        const descarga = await supabase.storage.from("higiene-pdfs").download(editando.archivo_ruta);
        if (descarga.error) throw descarga.error;
        const original = new File([descarga.data], editando.archivo_nombre, { type: "application/pdf" });
        const sellado = await crearPdfConSello(original, { ...form, controles });
        rutaSellada = `control-recepcion/sellados/${editando.id}-${Date.now()}.pdf`;
        nombreSellado = sellado.name;
        const subida = await supabase.storage.from("higiene-pdfs").upload(rutaSellada, sellado, { contentType: "application/pdf" });
        if (subida.error) throw subida.error;
      }
      const proveedor = proveedores.find((item) => item.id === form.proveedor_id);
      const { error } = await supabase.from("higiene_control_recepcion").update({ fecha_recepcion: form.fecha_recepcion, hora_recepcion: form.hora_recepcion || null, proveedor_id: form.proveedor_id, proveedor: proveedor?.nombre || null, responsable_recepcion: form.responsable_recepcion.trim() || null, temperatura: form.temperatura === "" ? null : Number(form.temperatura), estado_revision: form.estado_revision, controles, posicion_sello: form.posicion_sello, observaciones: form.observaciones.trim() || null, archivo_sellado_nombre: nombreSellado, archivo_sellado_ruta: rutaSellada, revisado_at: new Date().toISOString() }).eq("id", editando.id);
      if (error) throw error;
    } catch (error) {
      setSubiendo(false);
      return setMensaje(`No se pudo guardar el control: ${error.message}`);
    }
    setSubiendo(false);
    setEditando(null);
    setMensaje(editando.sello_detectado && !editando.forzarSello ? "Lectura del sello confirmada y guardada." : "Control guardado y sello añadido al PDF.");
    await cargar();
  }

  async function abrir(registro, original = false) {
    const ruta = original ? registro.archivo_ruta : (registro.archivo_sellado_ruta || registro.archivo_ruta);
    const { data, error } = await supabase.storage.from("higiene-pdfs").createSignedUrl(ruta, 120);
    if (error) setMensaje(error.message); else window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function eliminar(registro) {
    if (!window.confirm(`¿Eliminar “${registro.archivo_nombre}”?`)) return;
    const { error } = await supabase.from("higiene_control_recepcion").delete().eq("id", registro.id);
    if (error) return setMensaje(error.message);
    await supabase.storage.from("higiene-pdfs").remove([registro.archivo_ruta, registro.archivo_sellado_ruta].filter(Boolean));
    setMensaje("Documento eliminado.");
    await cargar();
  }

  const pendientes = useMemo(() => registros.filter((registro) => registro.estado_revision === "pendiente").length, [registros]);

  const { diasPendientes, diasValidados } = useMemo(() => {
    const pendientes = new Map();
    const validados = new Map();
    const formatoDia = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });
    const porSubida = [...registros].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
    for (const registro of porSubida) {
      const validado = registro.compra_albaran?.validado === true;
      const grupos = validado ? validados : pendientes;
      const fecha = validado ? registro.compra_albaran.fecha || registro.fecha_recepcion :
        registro.created_at ? formatoDia.format(new Date(registro.created_at)) : registro.fecha_recepcion;
      const dia = fecha || "";
      if (!grupos.has(dia)) grupos.set(dia, []);
      grupos.get(dia).push(registro);
    }
    const ordenar = grupos => [...grupos].sort(([a], [b]) => b.localeCompare(a));
    return { diasPendientes: ordenar(pendientes), diasValidados: ordenar(validados) };
  }, [registros]);

  function mostrarDias(titulo, dias, abrirPrimero = false) {
    return <section className="recepcion-lista">
      <h2>{titulo}</h2>
      {!dias.length && <p>Sin albaranes en este apartado.</p>}
      {dias.map(([fecha, documentos], indice) => <details key={fecha} open={abrirPrimero && indice === 0}>
        <summary style={{ cursor: "pointer", padding: "10px 0" }}>
          <strong>{fecha ? fecha.split("-").reverse().join("/") : "Sin fecha"}</strong> · {documentos.length} {documentos.length === 1 ? "albarán" : "albaranes"}
        </summary>
        {documentos.map((registro) => <article key={registro.id}><div><span className={`recepcion-estado ${registro.estado_revision}`}>{registro.sello_detectado ? "LEÍDO" : registro.estado_revision}</span><strong>{registro.proveedor || "Proveedor pendiente"}</strong><small>{registro.fecha_recepcion}{registro.hora_recepcion ? ` · ${registro.hora_recepcion.slice(0, 5)}` : ""}{registro.responsable_recepcion ? ` · ${registro.responsable_recepcion}` : ""} · {registro.archivo_sellado_nombre || registro.archivo_nombre}</small></div><div className="recepcion-acciones"><button type="button" disabled={subiendo} onClick={() => { setMostrarCompras(true); setSolicitudCompra({ registro }); }}>{registro.compra_albaran?.validado ? "Ver artículos" : "Validar artículos"}</button><button onClick={() => abrir(registro)}>{registro.archivo_sellado_ruta ? "Ver PDF sellado" : "Ver PDF"}</button><button type="button" disabled={subiendo} onClick={() => { if (registro.sello_detectado && !registro.archivo_sellado_ruta && !window.confirm("La lectura indica que el original podría contener un sello. ¿Quieres añadir un sello manual igualmente?")) return; revisar(registro, true); }}>{registro.archivo_sellado_ruta ? "Editar sello" : "Poner sello"}</button>{!registro.sello_detectado && <button onClick={() => marcarSelladoExistente(registro)}>Ya está sellado</button>}{!registro.proveedor_id ? (asignandoId === registro.id ? <><select value={proveedorSeleccionado} onChange={(e) => setProveedorSeleccionado(e.target.value)}><option value="">Selecciona proveedor</option>{proveedores.map((proveedor) => <option key={proveedor.id} value={proveedor.id}>{proveedor.nombre}</option>)}</select><button onClick={() => guardarProveedorDirecto(registro)}>Guardar proveedor</button><button onClick={() => { setAsignandoId(null); setProveedorSeleccionado(""); }}>Cancelar</button></> : <button onClick={() => iniciarAsignacion(registro)}>Asignar proveedor</button>) : registro.sello_detectado ? <button onClick={() => revisar(registro)}>Ver lectura</button> : null}<button className="peligro" onClick={() => eliminar(registro)}>Eliminar</button></div></article>)}
      </details>)}
    </section>;
  }

  return <main className="recepcion-page">
    <header><div><span>RECEPCIÓ DE MERCADERIES</span><h1>Control de recepción</h1><p>Pega, sube o arrastra un albarán y añade el sello de recepción al propio PDF.</p></div><strong>{pendientes} pendientes</strong></header>
    <section className="recepcion-upload"><label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); agregarArchivos(e.dataTransfer.files); }}><input ref={input} type="file" multiple accept="image/*,application/pdf,.pdf" onChange={(e) => { agregarArchivos(e.target.files); e.target.value = ""; }} /><b>{archivos.length ? `${archivos.length} documentos seleccionados` : "Pegar, arrastrar o seleccionar fotos y PDF"}</b><small>En ordenador puedes pegar con Ctrl + V. En móvil pulsa aquí para elegir varios PDF o fotos.</small></label><div className="recepcion-mobile-actions"><button type="button" onClick={() => input.current?.click()}>📁 Elegir PDF o fotos</button><button type="button" onClick={() => cameraInput.current?.click()}>📷 Hacer foto</button><input ref={cameraInput} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { agregarArchivos(e.target.files); e.target.value = ""; }} /></div>{archivos.length > 0 && <div className="recepcion-seleccion">{archivos.map((archivo, indice) => <span key={`${archivo.name}-${archivo.lastModified}-${indice}`}>📄 {archivo.name}</span>)}</div>}<button onClick={subirTodos} disabled={subiendo}>{subiendo ? `Procesando ${archivos.length} documento(s)…` : `Guardar documentos${archivos.length ? ` (${archivos.length})` : ""}`}</button></section>
    {mensaje && <p className="mensaje-control">{mensaje}</p>}
    {resumenCatalogo && <section className="recepcion-resumen-catalogo"><strong>Última importación</strong><span>📄 {resumenCatalogo.guardados} albaranes</span><span>🆕 {resumenCatalogo.creados} artículos nuevos</span><span>💶 {resumenCatalogo.actualizados} precios actualizados</span>{resumenCatalogo.pendientes > 0 && <span>⚠️ {resumenCatalogo.pendientes} pendientes de revisar</span>}</section>}
    <button type="button" aria-expanded={mostrarCompras} onClick={() => setMostrarCompras(actual => !actual)}>Compras por proveedor</button>
    <div hidden={!mostrarCompras}><ComprasRecepcion solicitud={solicitudCompra} cerrar={() => { setMostrarCompras(false); setSolicitudCompra(null); }} registros={registros} proveedores={proveedores} recargar={() => cargar(false)} abrir={abrir} ocupado={subiendo}/></div>
    {gastoMes.length > 0 && <section className="recepcion-gasto"><h2>Gasto por proveedor · mes actual</h2><div>{gastoMes.map((fila) => <article key={fila.proveedor}><strong>{fila.proveedor}</strong><span>{fila.albaranes} albarán(es)</span><b>{fila.total.toLocaleString("es-ES",{style:"currency",currency:"EUR"})}</b></article>)}</div></section>}
    {editando && <form className="recepcion-revision" onSubmit={guardarRevision}><div className="recepcion-form-title"><h2>{editando.proveedor_id ? "Completar y pegar sello" : "Asignar proveedor y revisar"}</h2><button type="button" onClick={() => setEditando(null)}>×</button></div><div className="recepcion-toolbar"><button type="button" onClick={todoConforme}>✓ Todo conforme</button><button type="button" onClick={() => abrir(editando, true)}>Ver albarán original</button></div><div className="recepcion-grid"><label>Fecha<input required type="date" value={form.fecha_recepcion} onChange={(e) => setForm({ ...form, fecha_recepcion: e.target.value })} /></label><label>Hora<input required type="time" value={form.hora_recepcion} onChange={(e) => setForm({ ...form, hora_recepcion: e.target.value })} /></label><label>Proveedor<select required value={form.proveedor_id} onChange={(e) => { const proveedor = proveedores.find((item) => item.id === e.target.value); setForm({ ...form, proveedor_id: e.target.value, proveedor: proveedor?.nombre || "" }); }}><option value="">Selecciona proveedor</option>{proveedores.map((proveedor) => <option key={proveedor.id} value={proveedor.id}>{proveedor.nombre}</option>)}</select></label><label>Responsable<input required value={form.responsable_recepcion} onChange={(e) => setForm({ ...form, responsable_recepcion: e.target.value })} /></label><label>Temperatura °C<input type="number" step="0.1" value={form.temperatura} onChange={(e) => setForm({ ...form, temperatura: e.target.value })} /></label><label>Control temperatura<select value={form.temperatura_estado} onChange={(e) => setForm({ ...form, temperatura_estado: e.target.value })}><option value="conforme">Conforme</option><option value="no_conforme">No conforme</option></select></label><label>Resultado<select value={form.estado_revision} onChange={(e) => setForm({ ...form, estado_revision: e.target.value })}><option value="pendiente">Pendiente</option><option value="conforme">Aceptación</option><option value="incidencia">Devolución / incidencia</option></select></label><label>Posición del sello<select value={form.posicion_sello} onChange={(e) => setForm({ ...form, posicion_sello: e.target.value })}><option value="abajo_izquierda">Abajo izquierda</option><option value="abajo_derecha">Abajo derecha</option><option value="arriba_izquierda">Arriba izquierda</option><option value="arriba_derecha">Arriba derecha</option></select></label></div><div className="recepcion-checks">{CAMPOS_CONTROL.map(([clave, etiqueta]) => <label key={clave}>{etiqueta}<select value={form[clave]} onChange={(e) => setForm({ ...form, [clave]: e.target.value })}><option value="pendiente">Pendiente</option><option value="conforme">Conforme</option><option value="no_conforme">No conforme</option></select></label>)}</div><label>Observaciones<textarea rows="3" value={form.observaciones} onChange={(e) => setForm({ ...form, observaciones: e.target.value })} /></label><button disabled={subiendo}>{subiendo ? "Guardando…" : editando.sello_detectado && !editando.forzarSello ? "Guardar proveedor y revisión" : "Guardar control y PDF sellado"}</button></form>}
    {registros.length === 0 ? <section className="recepcion-lista"><p>No hay documentos guardados.</p></section> : <>
      {mostrarDias("Pendientes de validar", diasPendientes, true)}
      {mostrarDias("Historial de albaranes validados", diasValidados)}
    </>}
  </main>;
}
