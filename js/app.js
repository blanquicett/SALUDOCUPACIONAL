/* Arranque de la aplicación y acciones principales. */
(function () {
  "use strict";

  const F = window.Formulario;
  const Doc = window.Documento;
  const A = window.Almacen;
  const q = (id) => document.getElementById(id);

  /* ---------- utilidades de interfaz ---------- */
  let toastTimer = 0;
  function toast(msg, tipo) {
    const t = q("toast");
    t.textContent = msg;
    t.className = "toast visible " + (tipo || "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = "toast"; }, 4200);
  }

  /* Diálogo genérico. botones: [{texto, valor, clase}] → Promise(valor) */
  function dialogo(titulo, cuerpo, botones) {
    const d = q("dlg-mensaje");
    q("mensaje-titulo").textContent = titulo;
    const c = q("mensaje-cuerpo");
    c.innerHTML = "";
    if (typeof cuerpo === "string") { const p = document.createElement("p"); p.textContent = cuerpo; c.appendChild(p); }
    else c.appendChild(cuerpo);
    const pie = q("mensaje-botones");
    pie.innerHTML = "";
    return new Promise((ok) => {
      botones.forEach((b) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn " + (b.clase || "sec");
        btn.textContent = b.texto;
        btn.addEventListener("click", () => { d.close(); ok(typeof b.valor === "function" ? b.valor() : b.valor); });
        pie.appendChild(btn);
      });
      d.oncancel = (ev) => { ev.preventDefault(); d.close(); ok(null); };
      d.showModal();
      const prim = pie.querySelector(".primario");
      if (prim) prim.focus();
    });
  }

  function nodo(html) {
    const div = document.createElement("div");
    div.innerHTML = html;
    return div;
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- vista previa ---------- */
  let fondo = null;
  let pendiente = 0;
  function renderVista() {
    cancelAnimationFrame(pendiente);
    pendiente = requestAnimationFrame(() => {
      pintarEn(q("vista-canvas"), q("vista-canvas").parentElement.clientWidth);
      if (q("dlg-vista").open) pintarEn(q("vista-grande-canvas"), Math.min(1100, q("dlg-vista").clientWidth - 40));
    });
  }

  function pintarEn(canvas, anchoCss) {
    if (!anchoCss) return;
    const [W, H] = window.CAMPOS.page_size;
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = anchoCss + "px";
    canvas.style.height = Math.round(anchoCss * H / W) + "px";
    canvas.width = Math.round(anchoCss * dpr);
    canvas.height = Math.round(anchoCss * H / W * dpr);
    const escala = canvas.width / W;
    const { ops } = Doc.construir(F.estadoDocumento());
    Doc.dibujarCanvas(canvas.getContext("2d"), escala, ops, fondo && fondo.complete ? fondo : null, renderVista);
  }

  /* ---------- foto y firmas ---------- */
  async function elegirFoto(archivo) {
    const r = await window.Foto.editar(archivo);
    if (r) { F.estado.foto = r; F.estado.fotoArchivo = null; F.marcarCambio("foto"); }
    F.pintarMiniFoto();
    renderVista();
  }

  async function firmar(id) {
    const f = Doc.campo(id);
    const actual = F.estado.firmas[id];
    const r = await window.Firma.editar(id, f.label, actual, F.estado.recordarFirma);
    if (!r) return;
    const { recordar, ...firma } = r;
    F.estado.firmas[id] = firma;
    if (id === "prof_firma") F.estado.recordarFirma = recordar;
    F.pintarMiniFirma(id);
    F.marcarCambio(id);
  }

  /* ---------- guardar profesional / empleador ---------- */
  function datosParaGuardar() {
    const v = F.valores();
    return v;
  }

  function guardarProfesional(silencioso) {
    const v = datosParaGuardar();
    ["prof_nombre", "prof_documento"].forEach((id) => F.validarUno(Doc.campo(id), null, null, true));
    if (!A.claveProfesional(v) || !v.prof_nombre.trim()) {
      if (!silencioso) toast("Para guardar el profesional escriba al menos su nombre y su tipo y número de documento.", "error");
      return false;
    }
    const firma = F.estado.recordarFirma && F.estado.firmas.prof_firma ? F.estado.firmas.prof_firma : null;
    const ok = A.guardarProfesional(v, firma);
    F.refrescarSugerencias();
    if (!silencioso) toast(ok ? `Profesional guardado: ${v.prof_nombre.trim()}.` : "No se pudo guardar en este navegador.", ok ? "ok" : "error");
    return ok;
  }

  function guardarEmpleador(silencioso) {
    const v = datosParaGuardar();
    F.validarUno(Doc.campo("emp_nit"));
    const v2 = datosParaGuardar();
    if (!A.claveEmpleador(v2) || !v2.emp_razon_social.trim()) {
      if (!silencioso) toast("Para guardar el empleador escriba al menos la razón social y un NIT válido.", "error");
      return false;
    }
    const ok = A.guardarEmpleador(v2);
    F.refrescarSugerencias();
    if (!silencioso) toast(ok ? `Empleador guardado: ${v.emp_razon_social.trim()}.` : "No se pudo guardar en este navegador.", ok ? "ok" : "error");
    return ok;
  }

  /* ---------- generar PDF ---------- */
  function mostrarErrores(errores) {
    const caja = q("resumen-errores");
    if (!errores.length) { caja.hidden = true; caja.innerHTML = ""; return; }
    caja.innerHTML = "";
    const h = document.createElement("p");
    h.innerHTML = `<strong>Revise ${errores.length === 1 ? "1 campo" : errores.length + " campos"} antes de generar el PDF:</strong>`;
    caja.appendChild(h);
    const ul = document.createElement("ul");
    errores.forEach(({ campo, msg }) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = "#";
      a.textContent = `${campo.label}: ${msg}`;
      a.addEventListener("click", (ev) => { ev.preventDefault(); enfocar(campo.id); });
      li.appendChild(a);
      ul.appendChild(li);
    });
    caja.appendChild(ul);
    caja.hidden = false;
    caja.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function enfocar(id) {
    const f = Doc.campo(id);
    let e = q("f-" + id);
    if (f.type === "radio") e = document.querySelector(`input[name="f-${id}"]`);
    if (f.type === "id_document" && !q("f-" + id + "-tipo").value) e = q("f-" + id + "-tipo");
    if (e) { e.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => e.focus({ preventScroll: true }), 250); }
  }

  function nombreSugerido(v) {
    const limpiar = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
    const nombre = limpiar(v.trab_nombres) || "sin_nombre";
    const fecha = (v.fecha || "").replace(/\//g, "-");
    return `Concepto_${nombre}${fecha ? "_" + fecha : ""}.pdf`;
  }

  async function pedirNombre(sugerido) {
    const cuerpo = nodo(`<label class="control">Nombre del archivo
      <input type="text" id="nombre-archivo" value="${esc(sugerido)}"></label>
      <p class="nota">Se guardará en la carpeta de descargas de su navegador. Si quiere elegir la carpeta cada vez, use Chrome o Edge, o active «Preguntar dónde guardar» en la configuración del navegador.</p>`);
    const r = await dialogo("Guardar PDF", cuerpo, [
      { texto: "Cancelar", valor: null },
      { texto: "Guardar", valor: () => cuerpo.querySelector("#nombre-archivo").value, clase: "primario" },
    ]);
    if (!r) return null;
    let n = r.trim().replace(/[\\/:*?"<>|]+/g, "_");
    if (!n) n = sugerido;
    if (!/\.pdf$/i.test(n)) n += ".pdf";
    return n;
  }

  let generando = false;
  async function generarPDF() {
    if (generando) return;
    const errores = F.validarTodo();
    mostrarErrores(errores);
    if (errores.length) { enfocar(errores[0].campo.id); return; }

    const est = F.estadoDocumento();
    const { avisos } = Doc.construir(est);
    if (avisos.length) {
      const lista = avisos.map((f) => `<li>${esc(f.label)}</li>`).join("");
      const r = await dialogo("Hay textos que no caben", nodo(
        `<p>Estos valores no caben en su espacio del PDF ni reduciendo la letra ni en dos líneas:</p><ul>${lista}</ul>
         <p>Si genera el PDF de todas formas, el texto se saldrá de su celda.</p>`),
        [{ texto: "Volver y abreviar", valor: false, clase: "sec" }, { texto: "Generar de todas formas", valor: true, clase: "primario" }]);
      if (!r) { enfocar(avisos[0].id); return; }
    }

    generando = true;
    const botones = [q("btn-generar"), q("btn-generar-2")];
    botones.forEach((b) => { b.disabled = true; b.dataset.texto = b.textContent; b.textContent = "Generando…"; });
    try {
      const v = est.valores;
      const bytes = await window.GeneradorPDF.generar(est, { titulo: `Concepto médico ocupacional — ${v.trab_nombres || ""}`.trim() });
      const sugerido = nombreSugerido(v);
      let res;
      if (window.showSaveFilePicker) res = await window.GeneradorPDF.guardarArchivo(bytes, sugerido);
      else {
        const nombre = await pedirNombre(sugerido);
        if (!nombre) return;
        res = await window.GeneradorPDF.guardarArchivo(bytes, nombre);
      }
      if (!res.ok) return;
      toast(`PDF generado: ${res.nombre}`, "ok");
      F.estado.sucio = false;
      A.recordarListas(v);
      F.refrescarSugerencias();
      await ofrecerGuardarDatos(v);
    } catch (e) {
      console.error(e);
      dialogo("No se pudo generar el PDF", "Ocurrió un error inesperado: " + (e && e.message ? e.message : e), [{ texto: "Cerrar", valor: null, clase: "primario" }]);
    } finally {
      generando = false;
      botones.forEach((b) => { b.disabled = false; b.textContent = b.dataset.texto; });
    }
  }

  async function ofrecerGuardarDatos(v) {
    const firma = F.estado.recordarFirma && F.estado.firmas.prof_firma ? F.estado.firmas.prof_firma : null;
    const ep = A.estadoRegistro("profesional", { ...v, __firma: firma });
    const ee = A.estadoRegistro("empleador", v);
    const opciones = [];
    if (ep === "nuevo" || ep === "cambiado") opciones.push({ id: "p", texto: `${ep === "nuevo" ? "Guardar" : "Actualizar"} el profesional ${v.prof_nombre.trim()}` });
    if (ee === "nuevo" || ee === "cambiado") opciones.push({ id: "e", texto: `${ee === "nuevo" ? "Guardar" : "Actualizar"} el empleador ${v.emp_razon_social.trim()}` });
    if (!opciones.length) return;
    const cuerpo = nodo(`<p>¿Quiere recordar estos datos para el próximo concepto? Se guardan solo en este equipo.</p>` +
      opciones.map((o) => `<label class="check"><input type="checkbox" data-op="${o.id}" checked> ${esc(o.texto)}</label>`).join(""));
    const r = await dialogo("Guardar datos para la próxima vez", cuerpo, [
      { texto: "No, gracias", valor: null },
      { texto: "Guardar", valor: () => [...cuerpo.querySelectorAll("input:checked")].map((i) => i.dataset.op), clase: "primario" },
    ]);
    if (!r) return;
    if (r.includes("p")) guardarProfesional(true);
    if (r.includes("e")) guardarEmpleador(true);
    if (r.length) toast("Datos guardados en este equipo.", "ok");
  }

  /* ---------- limpiar ---------- */
  async function limpiar() {
    const cuerpo = nodo(`<p>Se borrarán los datos del formulario actual (los datos guardados no se tocan).</p>
      <label class="check"><input type="checkbox" id="lim-prof" checked> Conservar los datos del profesional</label>
      <label class="check"><input type="checkbox" id="lim-emp"> Conservar los datos del empleador</label>`);
    const r = await dialogo("Nuevo concepto", cuerpo, [
      { texto: "Cancelar", valor: null },
      { texto: "Limpiar formulario", valor: () => ({ conservarProfesional: cuerpo.querySelector("#lim-prof").checked, conservarEmpleador: cuerpo.querySelector("#lim-emp").checked }), clase: "primario" },
    ]);
    if (!r) return;
    F.limpiar(r);
    mostrarErrores([]);
    window.scrollTo({ top: 0, behavior: "smooth" });
    toast("Formulario listo para un nuevo concepto.");
  }

  /* ---------- datos guardados ---------- */
  function pintarDatos() {
    const d = A.leer();
    const tabla = (contenedor, filas, tipo) => {
      contenedor.innerHTML = "";
      if (!filas.length) { contenedor.innerHTML = '<p class="nota">No hay registros.</p>'; return; }
      filas.forEach(([clave, r]) => {
        const fila = document.createElement("div");
        fila.className = "fila-dato";
        const desc = tipo === "profesional"
          ? `<strong>${esc(r.prof_nombre)}</strong><span>${esc((r.prof_documento || "").replace("|", " "))}${r.prof_licencia_sst ? " · Licencia SST " + esc(r.prof_licencia_sst) : ""}${r.firma ? " · con firma" : ""}</span>`
          : `<strong>${esc(r.emp_razon_social)}</strong><span>NIT ${esc(r.emp_nit)}${r.arl ? " · ARL " + esc(r.arl) : ""}</span>`;
        fila.innerHTML = `<div class="dato-desc">${desc}</div>`;
        const usar = document.createElement("button");
        usar.type = "button"; usar.className = "btn sec chico"; usar.textContent = "Usar";
        usar.addEventListener("click", () => {
          F.cargarGuardado(tipo, r);
          q("dlg-datos").close();
          F.marcarCambio();
          Doc.campos().forEach(F.actualizarAjuste);
          toast("Datos cargados en el formulario.");
        });
        const borrar = document.createElement("button");
        borrar.type = "button"; borrar.className = "btn peligro-suave chico"; borrar.textContent = "Eliminar";
        borrar.addEventListener("click", async () => {
          q("dlg-datos").close();
          const ok = await dialogo("Eliminar registro", `¿Eliminar a ${tipo === "profesional" ? r.prof_nombre : r.emp_razon_social} de los datos guardados?`,
            [{ texto: "Cancelar", valor: false }, { texto: "Eliminar", valor: true, clase: "peligro" }]);
          if (ok) { A.eliminar(tipo, clave); F.refrescarSugerencias(); }
          abrirDatos();
        });
        fila.appendChild(usar); fila.appendChild(borrar);
        contenedor.appendChild(fila);
      });
    };
    const orden = (a, b, k) => (a[1][k] || "").localeCompare(b[1][k] || "", "es");
    tabla(q("datos-profesionales"), Object.entries(d.profesionales).sort((a, b) => orden(a, b, "prof_nombre")), "profesional");
    tabla(q("datos-empleadores"), Object.entries(d.empleadores).sort((a, b) => orden(a, b, "emp_razon_social")), "empleador");
  }

  function abrirDatos() { pintarDatos(); q("dlg-datos").showModal(); }

  function conectarDatos() {
    q("datos-exportar").addEventListener("click", () => {
      const blob = new Blob([A.exportar()], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `respaldo_concepto_medico_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    });
    q("datos-importar").addEventListener("click", () => q("datos-archivo").click());
    q("datos-archivo").addEventListener("change", async (ev) => {
      const f = ev.target.files[0];
      ev.target.value = "";
      if (!f) return;
      try {
        const r = A.importar(await f.text());
        F.refrescarSugerencias();
        pintarDatos();
        toast(`Respaldo importado: ${r.profesionales} profesionales y ${r.empleadores} empleadores.`, "ok");
      } catch (e) {
        toast("No se pudo importar: " + e.message, "error");
      }
    });
    q("datos-borrar").addEventListener("click", async () => {
      q("dlg-datos").close();
      const ok = await dialogo("Borrar todos los datos guardados",
        "Se eliminarán de este equipo todos los profesionales, empleadores y firmas guardados. Esta acción no se puede deshacer. Si quiere conservarlos, exporte antes un respaldo.",
        [{ texto: "Cancelar", valor: false }, { texto: "Borrar todo", valor: true, clase: "peligro" }]);
      if (ok) { A.borrarTodo(); F.refrescarSugerencias(); toast("Se borraron los datos guardados."); }
      else abrirDatos();
    });
  }

  /* ---------- foto y firma capturadas (página captura.html) ---------- */
  let capturas = [];

  function leerComoDataUrl(archivo) {
    return new Promise((ok, ko) => {
      const r = new FileReader();
      r.onload = () => ok(r.result);
      r.onerror = () => ko(r.error);
      r.readAsDataURL(archivo);
    });
  }
  function medidas(dataUrl) {
    return new Promise((ok, ko) => {
      const im = new Image();
      im.onload = () => ok({ ancho: im.naturalWidth, alto: im.naturalHeight });
      im.onerror = () => ko(new Error("Imagen no válida"));
      im.src = dataUrl;
    });
  }

  async function cargarCaptura(g) {
    const nombreForm = q("f-trab_nombres").value.trim();
    if (nombreForm && window.Carpeta.clave(nombreForm) !== window.Carpeta.clave(g.nombre)) {
      const ok = await dialogo("¿Es el mismo paciente?",
        `El formulario es de «${nombreForm}», pero la captura es de «${g.nombre}». ¿Cargar la foto y la firma de todas formas?`,
        [{ texto: "Cancelar", valor: false }, { texto: "Cargar", valor: true, clase: "primario" }]);
      if (!ok) return false;
    }
    const cargados = [];
    if (g.foto) {
      const dataUrl = await leerComoDataUrl(g.foto);
      F.estado.foto = { dataUrl, ...(await medidas(dataUrl)) };
      F.estado.fotoArchivo = g.foto;
      window.Foto.olvidar();
      F.pintarMiniFoto();
      cargados.push("foto");
    }
    if (g.firma) {
      const dataUrl = await leerComoDataUrl(g.firma);
      F.estado.firmas.trab_firma = { dataUrl, ...(await medidas(dataUrl)), escala: 1, dx: 0, dy: 0 };
      F.pintarMiniFirma("trab_firma");
      cargados.push("firma");
    }
    if (!nombreForm) {
      F.escribirCampo(Doc.campo("trab_nombres"), g.nombre);
      F.validarUno(Doc.campo("trab_nombres"));
    }
    F.marcarCambio("foto");
    toast(`Se cargó ${cargados.join(" y ")} de ${g.nombre}.`, "ok");
    return true;
  }

  function pintarCapturas() {
    const lista = q("capturas-lista");
    const filtro = window.Carpeta.clave(q("capturas-buscar").value);
    const delForm = window.Carpeta.clave(q("f-trab_nombres").value);
    lista.innerHTML = "";
    const visibles = capturas.filter((g) => !filtro || window.Carpeta.clave(g.nombre).includes(filtro));
    if (!visibles.length) {
      lista.innerHTML = `<p class="nota">${capturas.length ? "Ningún paciente coincide con la búsqueda." : "No hay capturas en esta carpeta. Tómelas en «Captura de foto y firma»."}</p>`;
      return;
    }
    visibles.forEach((g) => {
      const fila = document.createElement("div");
      fila.className = "fila-dato" + (delForm && window.Carpeta.clave(g.nombre) === delForm ? " coincide" : "");
      const fecha = g.fecha ? new Date(g.fecha).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" }) : "";
      fila.innerHTML = `<div class="miniaturas"></div><div class="dato-desc"><strong></strong><span>${g.foto ? "Foto ✓" : "Sin foto"} · ${g.firma ? "Firma ✓" : "Sin firma"}${fecha ? " · " + esc(fecha) : ""}</span></div>`;
      fila.querySelector("strong").textContent = g.nombre;
      [g.foto, g.firma].filter(Boolean).forEach((f) => {
        const im = document.createElement("img");
        im.alt = "";
        im.src = URL.createObjectURL(f);
        im.onload = () => URL.revokeObjectURL(im.src);
        fila.querySelector(".miniaturas").appendChild(im);
      });
      const usar = document.createElement("button");
      usar.type = "button"; usar.className = "btn sec chico"; usar.textContent = "Usar";
      usar.addEventListener("click", async () => {
        q("dlg-capturas").close();
        const ok = await cargarCaptura(g);
        if (!ok) q("dlg-capturas").showModal();
      });
      fila.appendChild(usar);
      lista.appendChild(fila);
    });
  }

  async function leerCarpeta(elegirNueva) {
    const C = window.Carpeta;
    let dir;
    try { dir = elegirNueva ? await C.elegir() : await C.obtener(true); }
    catch (e) { if (e && e.name === "AbortError") return false; throw e; }
    if (!dir) return false;
    q("capturas-carpeta").textContent = `Carpeta: ${dir.name}`;
    capturas = await C.listar(dir);
    return true;
  }

  async function abrirCapturas() {
    const C = window.Carpeta;
    q("capturas-buscar").value = q("f-trab_nombres").value.trim();
    if (!C.disponible()) {
      q("capturas-input").click(); // elegir los PNG a mano
      return;
    }
    try {
      if (!(await leerCarpeta(false))) return;
    } catch (e) {
      console.error(e);
      toast("No se pudo leer la carpeta de capturas: " + e.message, "error");
      return;
    }
    // si hay una captura exacta del paciente del formulario, cargarla directamente
    const delForm = C.clave(q("f-trab_nombres").value);
    const exacta = delForm && capturas.filter((g) => C.clave(g.nombre) === delForm);
    if (exacta && exacta.length === 1) { await cargarCaptura(exacta[0]); return; }
    // si el nombre del formulario no coincide con ninguna captura, mostrar todas
    const filtro = C.clave(q("capturas-buscar").value);
    if (filtro && !capturas.some((g) => C.clave(g.nombre).includes(filtro))) q("capturas-buscar").value = "";
    pintarCapturas();
    q("dlg-capturas").showModal();
  }

  function conectarCapturas() {
    q("capturas-buscar").addEventListener("input", pintarCapturas);
    q("capturas-cambiar").addEventListener("click", async () => {
      try { if (await leerCarpeta(true)) pintarCapturas(); }
      catch (e) { toast("No se pudo leer la carpeta: " + e.message, "error"); }
    });
    q("capturas-archivos").addEventListener("click", () => q("capturas-input").click());
    if (!window.Carpeta.disponible()) q("capturas-cambiar").hidden = true;
    q("capturas-input").addEventListener("change", async (ev) => {
      const grupos = window.Carpeta.agruparArchivos(ev.target.files);
      ev.target.value = "";
      if (!grupos.length) { toast("Elija los archivos «… - foto.png» y «… - firma.png».", "error"); return; }
      if (grupos.length === 1) {
        if (q("dlg-capturas").open) q("dlg-capturas").close();
        await cargarCaptura(grupos[0]);
        return;
      }
      capturas = grupos;
      q("capturas-carpeta").textContent = "Archivos elegidos";
      pintarCapturas();
      if (!q("dlg-capturas").open) q("dlg-capturas").showModal();
    });
  }

  /* ---------- arranque ---------- */
  async function cargarFuente() {
    try {
      const bytes = window.GeneradorPDF.base64ABytes(window.FUENTE_B64);
      const ff = new FontFace("Carlito", bytes.buffer);
      await ff.load();
      document.fonts.add(ff);
    } catch (e) {
      console.warn("No se pudo cargar la fuente para la vista previa:", e);
    }
  }

  function faltantes() {
    const f = [];
    if (!window.PDFLib) f.push("pdf-lib");
    if (!window.fontkit) f.push("fontkit");
    if (!window.CAMPOS) f.push("js/campos.js");
    if (!window.PLANTILLA) f.push("js/datos-plantilla.js");
    if (!window.FUENTE_B64) f.push("js/datos-fuente.js");
    return f;
  }

  async function iniciar() {
    const falta = faltantes();
    if (falta.length) {
      q("estado-plantilla").textContent = "Faltan archivos de la aplicación: " + falta.join(", ") + ". Descargue el repositorio completo.";
      q("estado-plantilla").className = "estado-plantilla error";
      return;
    }
    await cargarFuente();
    fondo = new Image();
    fondo.onload = renderVista;
    fondo.src = window.PLANTILLA.vista;

    F.alNotificar(toast);
    F.alCambiar(renderVista);
    F.construir(q("secciones"), q("nav-secciones"));
    F.pintarMiniFoto();

    // plantilla íntegra
    const ver = await window.GeneradorPDF.verificarPlantilla();
    const ep = q("estado-plantilla");
    if (!ver.ok) {
      ep.textContent = "Atención: la plantilla incluida no coincide con la original (huella SHA-256 distinta). No genere documentos hasta revisarlo.";
      ep.className = "estado-plantilla error";
      q("btn-generar").disabled = q("btn-generar-2").disabled = true;
    }

    // botones
    q("btn-generar").addEventListener("click", generarPDF);
    q("btn-generar-2").addEventListener("click", generarPDF);
    q("btn-limpiar").addEventListener("click", limpiar);
    q("btn-datos").addEventListener("click", abrirDatos);
    q("btn-ampliar").addEventListener("click", () => { q("dlg-vista").showModal(); renderVista(); });
    q("vista-canvas").addEventListener("click", () => { q("dlg-vista").showModal(); renderVista(); });
    document.querySelectorAll("[data-cerrar]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
    document.querySelectorAll("[data-limpiar-seccion]").forEach((b) => b.addEventListener("click", async () => {
      const sec = window.CAMPOS.sections.find((x) => x.id === b.dataset.limpiarSeccion);
      const ok = await dialogo("Limpiar sección",
        `Se borrarán del formulario los datos de «${sec.title}». Los datos guardados en el equipo no se tocan.`,
        [{ texto: "Cancelar", valor: false }, { texto: "Limpiar sección", valor: true, clase: "primario" }]);
      if (!ok) return;
      F.limpiarSeccion(sec.id);
      mostrarErrores([]);
      toast(`Se limpió la sección «${sec.title}».`);
      const primero = document.querySelector(`#sec-${sec.id} input:not([type=hidden]):not([type=file]), #sec-${sec.id} select, #sec-${sec.id} textarea`);
      if (primero) primero.focus();
    }));
    q("btn-guardar-profesional").addEventListener("click", () => guardarProfesional(false));
    q("btn-guardar-empleador").addEventListener("click", () => guardarEmpleador(false));
    q("btn-foto-seleccionar").addEventListener("click", () => q("input-foto").click());
    q("input-foto").addEventListener("change", (ev) => { const f = ev.target.files[0]; ev.target.value = ""; if (f) elegirFoto(f); });
    q("btn-foto-editar").addEventListener("click", () => elegirFoto(window.Foto.hayEdicion() ? null : F.estado.fotoArchivo));
    q("btn-foto-quitar").addEventListener("click", () => { F.estado.foto = null; F.estado.fotoArchivo = null; window.Foto.olvidar(); F.pintarMiniFoto(); F.marcarCambio("foto"); });
    document.querySelectorAll("[data-cargar-captura]").forEach((b) => b.addEventListener("click", abrirCapturas));
    conectarCapturas();
    document.querySelectorAll("[data-firmar]").forEach((b) => b.addEventListener("click", () => firmar(b.dataset.firmar)));
    document.querySelectorAll("[data-quitar-firma]").forEach((b) => b.addEventListener("click", () => {
      delete F.estado.firmas[b.dataset.quitarFirma];
      F.pintarMiniFirma(b.dataset.quitarFirma);
      F.marcarCambio(b.dataset.quitarFirma);
    }));
    conectarDatos();
    window.addEventListener("resize", renderVista);
    window.addEventListener("beforeunload", (ev) => {
      if (F.estado.sucio) { ev.preventDefault(); ev.returnValue = ""; }
    });
    F.estado.sucio = false;
    renderVista();
    document.body.classList.add("listo");
  }

  window.App = { renderVista, generarPDF, toast, dialogo };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
