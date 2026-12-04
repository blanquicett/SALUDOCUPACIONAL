/* Construye el formulario a partir de js/campos.js y maneja su estado:
 * validaciones, campos condicionales, cálculos automáticos y autocompletado. */
(function () {
  "use strict";

  const Val = window.Validaciones;
  const Doc = window.Documento;
  const TIPOS_DOC = [
    ["CC", "CC — Cédula de ciudadanía"], ["CE", "CE — Cédula de extranjería"], ["TI", "TI — Tarjeta de identidad"],
    ["PA", "PA — Pasaporte"], ["PPT", "PPT — Permiso por Protección Temporal"], ["PEP", "PEP — Permiso Especial de Permanencia"],
  ];
  const DEPARTAMENTOS = ["Amazonas", "Antioquia", "Arauca", "Atlántico", "Bogotá D.C.", "Bolívar", "Boyacá", "Caldas",
    "Caquetá", "Casanare", "Cauca", "Cesar", "Chocó", "Córdoba", "Cundinamarca", "Guainía", "Guaviare", "Huila",
    "La Guajira", "Magdalena", "Meta", "Nariño", "Norte de Santander", "Putumayo", "Quindío", "Risaralda",
    "San Andrés, Providencia y Santa Catalina", "Santander", "Sucre", "Tolima", "Valle del Cauca", "Vaupés", "Vichada"];
  const ANCHOS = new Set(["trab_nombres", "trab_direccion", "trab_cargo", "trab_factores_riesgo", "emp_razon_social",
    "emp_actividad", "emp_usuaria", "eps", "prof_nombre", "prof_registro", "motivo_aplazado", "recomendaciones"]);

  const NAV = { encabezado: "Datos del concepto", trabajador: "1 · Trabajador", empleador: "2 · Empleador",
    concepto: "3 · Aptitud", recomendaciones: "4 · Recomendaciones", profesional: "5 · Profesional", entrega: "6 · Entrega" };

  const estado = {
    foto: null,      // {dataUrl, ancho, alto}
    firmas: {},      // id -> {dataUrl, ancho, alto, escala, dx, dy}
    recordarFirma: false,
    manual: {},      // campos que el usuario editó a mano (edad, copias)
    sucio: false,
  };
  let alCambiar = () => {};
  let notificar = () => {};

  const q = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, hijos = []) => {
    const e = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k === "html") e.innerHTML = v;
      else e.setAttribute(k, v === true ? "" : v);
    });
    (Array.isArray(hijos) ? hijos : [hijos]).forEach((h) => h && e.appendChild(typeof h === "string" ? document.createTextNode(h) : h));
    return e;
  };

  /* ---------- construcción ---------- */
  function construir(contenedor, nav) {
    crearDatalists();
    window.CAMPOS.sections.forEach((sec) => {
      const tarjeta = el("section", { class: "seccion", id: "sec-" + sec.id, "aria-labelledby": "tit-" + sec.id });
      const acciones = el("div", { class: "seccion-acciones" });
      if (sec.id === "profesional") acciones.appendChild(el("button", { type: "button", class: "btn sec chico", id: "btn-guardar-profesional", text: "Guardar profesional" }));
      if (sec.id === "empleador") acciones.appendChild(el("button", { type: "button", class: "btn sec chico", id: "btn-guardar-empleador", text: "Guardar empleador" }));
      acciones.appendChild(el("button", { type: "button", class: "btn claro chico", "data-limpiar-seccion": sec.id, text: "Limpiar sección" }));
      const cab = el("div", { class: "seccion-cab" }, [el("h2", { id: "tit-" + sec.id, text: sec.title }), acciones]);
      tarjeta.appendChild(cab);
      if (sec.id === "profesional" || sec.id === "empleador") {
        tarjeta.appendChild(el("p", { class: "nota", text: sec.id === "profesional"
          ? "Escriba el nombre o el número de documento de un profesional guardado para completar sus datos."
          : "Escriba la razón social o el NIT de un empleador guardado para completar sus datos." }));
      }
      const grilla = el("div", { class: "grilla" });
      sec.fields.forEach((f) => grilla.appendChild(crearCampo(f)));
      tarjeta.appendChild(grilla);
      contenedor.appendChild(tarjeta);
      if (nav) nav.appendChild(el("a", { href: "#sec-" + sec.id, text: NAV[sec.id] || sec.title, title: sec.title }));
    });
    conectarEventos();
    valoresPorDefecto();
    actualizarCondicionales();
  }

  function crearDatalists() {
    const cont = el("div", { hidden: true, id: "datalists" });
    const lista = (id, valores) => {
      const dl = el("datalist", { id });
      valores.forEach((v) => dl.appendChild(el("option", { value: v })));
      cont.appendChild(dl);
    };
    lista("dl-departamentos", DEPARTAMENTOS);
    ["dl-sexo", "dl-eps", "dl-afp", "dl-arl", "dl-prof-nombre", "dl-prof-num", "dl-emp-nombre", "dl-emp-nit"].forEach((id) => lista(id, []));
    document.body.appendChild(cont);
    refrescarSugerencias();
  }

  function llenarDatalist(id, valores) {
    const dl = q(id);
    if (!dl) return;
    dl.innerHTML = "";
    [...new Set(valores.filter(Boolean))].forEach((v) => dl.appendChild(el("option", { value: v })));
  }

  /* Sugerencias a partir de lo guardado en este navegador. */
  function refrescarSugerencias() {
    const d = window.Almacen.leer();
    const profs = Object.values(d.profesionales);
    const emps = Object.values(d.empleadores);
    llenarDatalist("dl-prof-nombre", profs.map((p) => p.prof_nombre));
    llenarDatalist("dl-prof-num", profs.map((p) => (p.prof_documento || "").split("|")[1]));
    llenarDatalist("dl-emp-nombre", emps.map((e) => e.emp_razon_social));
    llenarDatalist("dl-emp-nit", emps.map((e) => e.emp_nit));
    llenarDatalist("dl-eps", d.listas.eps);
    llenarDatalist("dl-afp", d.listas.afp);
    llenarDatalist("dl-arl", d.listas.arl);
    const sexo = Doc.campo("trab_sexo");
    llenarDatalist("dl-sexo", (sexo && sexo.suggestions) || []);
  }

  function etiqueta(f, paraId) {
    const req = f.required ? el("span", { class: "req", title: "Obligatorio", text: " *" }) : null;
    return el("label", { for: paraId }, [f.label, req]);
  }

  function datalistDe(f) {
    if (f.id === "trab_sexo") return "dl-sexo";
    if (f.suggestions === "departamentos_co") return "dl-departamentos";
    if (["eps", "afp", "arl"].includes(f.id)) return "dl-" + f.id;
    if (f.id === "prof_nombre") return "dl-prof-nombre";
    if (f.id === "emp_razon_social") return "dl-emp-nombre";
    if (f.id === "emp_nit") return "dl-emp-nit";
    return null;
  }

  function crearCampo(f) {
    const id = "f-" + f.id;
    const caja = el("div", { class: "campo" + (ANCHOS.has(f.id) ? " ancho" : ""), "data-campo": f.id });
    const ayuda = el("div", { class: "ajuste", id: "a-" + f.id, "aria-live": "polite" });
    const error = el("div", { class: "error", id: "e-" + f.id, "aria-live": "polite" });
    const describe = `e-${f.id} a-${f.id}`;

    switch (f.type) {
      case "radio": {
        caja.classList.add("radios", "completo");
        const fs = el("fieldset", { id, "aria-describedby": describe }, [
          el("legend", {}, [f.label, f.required ? el("span", { class: "req", text: " *" }) : null]),
        ]);
        const ops = el("div", { class: "opciones" });
        f.options.forEach((o, i) => {
          const rid = `${id}-${i}`;
          ops.appendChild(el("label", { class: "opcion", for: rid }, [
            el("input", { type: "radio", name: id, id: rid, value: o }), el("span", { text: o }),
          ]));
        });
        fs.appendChild(ops);
        fs.appendChild(el("button", { type: "button", class: "enlace limpiar-sel", "data-limpiar": f.id, text: "Quitar selección" }));
        caja.appendChild(fs);
        break;
      }
      case "multiline": {
        caja.classList.add("completo");
        caja.appendChild(etiqueta(f, id));
        caja.appendChild(el("textarea", { id, rows: 9, "aria-describedby": describe, spellcheck: "true" }));
        break;
      }
      case "date": {
        caja.appendChild(etiqueta(f, id));
        caja.appendChild(el("div", { class: "con-boton" }, [
          el("input", { type: "text", id, inputmode: "numeric", placeholder: "DD/MM/AAAA", maxlength: 10, autocomplete: "off", "aria-describedby": describe, "data-tipo": "fecha" }),
          el("button", { type: "button", class: "btn-icono", tabindex: "-1", "data-calendario": f.id, title: "Abrir calendario", "aria-label": "Abrir calendario", html: "<svg viewBox='0 0 24 24' width='18' height='18' aria-hidden='true'><path fill='currentColor' d='M7 2v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7zm-2 8h14v10H5V10zm2 2v2h2v-2H7zm4 0v2h2v-2h-2zm4 0v2h2v-2h-2z'/></svg>" }),
          el("input", { type: "date", class: "calendario-oculto", tabindex: "-1", "aria-hidden": "true", "data-para": f.id }),
        ]));
        break;
      }
      case "id_document": {
        caja.appendChild(etiqueta(f, id));
        const sel = el("select", { id: id + "-tipo", "aria-label": f.label + " — tipo" }, [el("option", { value: "", text: "Tipo" })]);
        TIPOS_DOC.forEach(([v, t]) => sel.appendChild(el("option", { value: v, text: v, title: t })));
        const num = el("input", { type: "text", id, placeholder: "Número", autocomplete: "off", "aria-describedby": describe,
          list: f.id === "prof_documento" ? "dl-prof-num" : null, maxlength: 20 });
        caja.appendChild(el("div", { class: "doc" }, [sel, num]));
        break;
      }
      case "photo": {
        caja.classList.add("foto-campo");
        caja.appendChild(el("span", { class: "etiqueta", text: f.label }));
        caja.appendChild(el("div", { class: "foto-fila" }, [
          el("div", { class: "foto-mini", id: "foto-mini" }, [el("span", { text: "Sin foto" })]),
          el("div", { class: "botones-col" }, [
            el("button", { type: "button", class: "btn sec", id: "btn-foto-seleccionar", text: "Seleccionar fotografía" }),
            el("button", { type: "button", class: "btn sec", id: "btn-foto-editar", hidden: true, text: "Editar recorte" }),
            el("button", { type: "button", class: "btn peligro-suave", id: "btn-foto-quitar", hidden: true, text: "Quitar foto" }),
            el("button", { type: "button", class: "enlace", "data-cargar-captura": "foto", text: "Cargar foto y firma capturadas" }),
          ]),
        ]));
        caja.appendChild(el("input", { type: "file", id: "input-foto", accept: "image/jpeg,image/png,image/webp", hidden: true }));
        break;
      }
      case "signature": {
        caja.classList.add("firma-campo");
        caja.appendChild(el("span", { class: "etiqueta", text: f.label }));
        caja.appendChild(el("div", { class: "foto-fila" }, [
          el("div", { class: "firma-mini", id: "mini-" + f.id }, [el("span", { text: "Sin firma" })]),
          el("div", { class: "botones-col" }, [
            el("button", { type: "button", class: "btn sec", "data-firmar": f.id, id: "btn-firmar-" + f.id, text: "Firmar o cargar firma" }),
            el("button", { type: "button", class: "btn peligro-suave", "data-quitar-firma": f.id, id: "btn-quitar-" + f.id, hidden: true, text: "Quitar firma" }),
            f.id === "trab_firma" ? el("button", { type: "button", class: "enlace", "data-cargar-captura": "firma", text: "Cargar foto y firma capturadas" }) : null,
          ]),
        ]));
        break;
      }
      default: {
        caja.appendChild(etiqueta(f, id));
        const attrs = { type: "text", id, autocomplete: "off", "aria-describedby": describe, list: datalistDe(f) };
        if (f.validator === "phone_co") Object.assign(attrs, { inputmode: "numeric", maxlength: 10, placeholder: "10 dígitos" });
        if (f.type === "integer") Object.assign(attrs, { inputmode: "numeric", maxlength: 3 });
        if (f.validator === "email") Object.assign(attrs, { type: "email", inputmode: "email", placeholder: "nombre@dominio.com" });
        if (f.validator === "nit") Object.assign(attrs, { placeholder: "900.123.456-7" });
        caja.appendChild(el("input", attrs));
      }
    }
    if (f.computed_from) {
      caja.appendChild(el("div", { class: "condicion", text: "Se calcula sola con la fecha de nacimiento y la fecha del concepto." }));
    }
    if (f.enabled_if) {
      const [k, v] = Object.entries(f.enabled_if)[0];
      caja.appendChild(el("div", { class: "condicion", text: `Solo aplica si «${Doc.campo(k).label}» es «${v}».` }));
    }
    caja.appendChild(ayuda);
    caja.appendChild(error);
    return caja;
  }

  /* ---------- lectura y escritura de valores ---------- */
  function leerCampo(f) {
    const id = "f-" + f.id;
    if (f.type === "radio") {
      const r = document.querySelector(`input[name="${id}"]:checked`);
      return r ? r.value : "";
    }
    if (f.type === "id_document") {
      const t = q(id + "-tipo").value, n = q(id).value.trim();
      return t || n ? `${t}|${n}` : "";
    }
    if (f.type === "photo" || f.type === "signature") return "";
    const e = q(id);
    return e ? e.value : "";
  }

  function escribirCampo(f, valor) {
    const id = "f-" + f.id;
    valor = valor == null ? "" : String(valor);
    if (f.type === "radio") {
      document.querySelectorAll(`input[name="${id}"]`).forEach((r) => { r.checked = r.value === valor; });
    } else if (f.type === "id_document") {
      const [t, n] = valor.includes("|") ? valor.split("|") : ["", valor];
      q(id + "-tipo").value = t || "";
      q(id).value = n || "";
    } else if (q(id) && f.type !== "photo" && f.type !== "signature") {
      q(id).value = valor;
    }
  }

  function valores() {
    const v = {};
    Doc.campos().forEach((f) => { v[f.id] = leerCampo(f); });
    return v;
  }

  function deshabilitados(vals) {
    const s = new Set();
    Doc.campos().forEach((f) => {
      if (f.enabled_if && !Object.entries(f.enabled_if).every(([k, val]) => vals[k] === val)) s.add(f.id);
    });
    return s;
  }

  function estadoDocumento() {
    const v = valores();
    return { valores: v, deshabilitados: deshabilitados(v), foto: estado.foto, firmas: estado.firmas };
  }

  /* ---------- validación ---------- */
  function mostrarError(id, msg, aviso) {
    const e = q("e-" + id);
    const caja = document.querySelector(`[data-campo="${id}"]`);
    if (!e || !caja) return;
    e.textContent = msg || aviso || "";
    e.className = "error" + (msg ? " activo" : aviso ? " aviso" : "");
    caja.classList.toggle("invalido", !!msg);
    const ctrl = q("f-" + id);
    if (ctrl && ctrl.tagName !== "FIELDSET") ctrl.setAttribute("aria-invalid", msg ? "true" : "false");
  }

  function esRequerido(f, vals, desh) {
    if (desh.has(f.id)) return false;
    if (f.required) return true;
    if (f.required_if) return Object.entries(f.required_if).every(([k, v]) => vals[k] === v);
    return false;
  }

  function validarUno(f, vals, desh, conRequeridos) {
    vals = vals || valores();
    desh = desh || deshabilitados(vals);
    if (desh.has(f.id)) { mostrarError(f.id, ""); return null; }
    const v = vals[f.id];
    if (f.type === "id_document") {
      const [t, n] = (v || "").split("|");
      if (!t && !n) {
        if (conRequeridos && esRequerido(f, vals, desh)) { mostrarError(f.id, "Campo obligatorio."); return "Campo obligatorio."; }
        mostrarError(f.id, ""); return null;
      }
      if (!t) { mostrarError(f.id, "Seleccione el tipo de documento."); return "Seleccione el tipo de documento."; }
      if (!n) { mostrarError(f.id, "Escriba el número de documento."); return "Escriba el número de documento."; }
      const r = Val.V.doc_numero(n);
      mostrarError(f.id, r.ok ? "" : r.msg);
      return r.ok ? null : r.msg;
    }
    if (!v || !String(v).trim()) {
      if (conRequeridos && esRequerido(f, vals, desh)) {
        const m = f.type === "radio" ? "Seleccione una opción." : "Campo obligatorio.";
        mostrarError(f.id, m); return m;
      }
      mostrarError(f.id, ""); return null;
    }
    const r = Val.validarCampo(f, v, vals);
    if (r.ok && r.valor && r.valor !== v) {
      escribirCampo(f, r.valor);
    }
    mostrarError(f.id, r.ok ? "" : r.msg, r.ok ? r.aviso : null);
    return r.ok ? null : r.msg;
  }

  /* Valida todo. Devuelve lista de {campo, msg}. */
  function validarTodo() {
    const vals = valores(), desh = deshabilitados(vals), errores = [];
    Doc.campos().forEach((f) => {
      if (f.type === "photo" || f.type === "signature") return;
      const m = validarUno(f, vals, desh, true);
      if (m) errores.push({ campo: f, msg: m });
    });
    return errores;
  }

  /* ---------- indicador de ajuste al PDF ---------- */
  function actualizarAjuste(f) {
    const a = q("a-" + f.id);
    if (!a) return;
    const vals = valores();
    if (deshabilitados(vals).has(f.id)) { a.textContent = ""; a.className = "ajuste"; return; }
    const inf = Doc.informeAjuste(f, vals[f.id]);
    if (!inf || !inf.reducido) { a.textContent = ""; a.className = "ajuste"; return; }
    const tam = String(inf.tam).replace(".", ",");
    if (inf.cabe) {
      a.textContent = f.type === "multiline"
        ? `En el PDF: ${inf.lineas.length} líneas con letra de ${tam} pt.`
        : inf.lineas
          ? `En el PDF se escribirá en dos líneas dentro de la celda (letra de ${tam} pt).`
          : `En el PDF la letra se reducirá a ${tam} pt para que quepa.`;
      a.className = "ajuste info";
    } else {
      a.textContent = f.type === "multiline"
        ? "El texto no cabe en el recuadro del PDF ni con letra mínima. Resúmalo."
        : "No cabe en la celda del PDF ni en dos líneas. Abrevie el texto.";
      a.className = "ajuste alerta";
    }
  }

  /* ---------- condicionales, cálculos y copias ---------- */
  function actualizarCondicionales() {
    const vals = valores();
    const desh = deshabilitados(vals);
    Doc.campos().forEach((f) => {
      if (!f.enabled_if) return;
      const caja = document.querySelector(`[data-campo="${f.id}"]`);
      const off = desh.has(f.id);
      caja.classList.toggle("deshabilitado", off);
      caja.querySelectorAll("input,select,textarea,button").forEach((c) => { c.disabled = off; });
      if (off) mostrarError(f.id, "");
      const req = caja.querySelector(".req-cond");
      if (!off && f.required_if && !req) {
        const lab = caja.querySelector("label, legend");
        lab && lab.appendChild(el("span", { class: "req req-cond", text: " *" }));
      } else if (off && req) req.remove();
    });
  }

  function calcularEdad() {
    if (estado.manual.trab_edad) return;
    const nac = Val.fechaDesdeTexto(q("f-trab_fecha_nacimiento").value);
    const ref = Val.fechaDesdeTexto(q("f-fecha").value) || new Date();
    const campoEdad = q("f-trab_edad");
    if (nac && nac <= ref) {
      const e = Val.edadDetallada(nac, ref);
      if (e && e.anios <= 120) campoEdad.value = Val.formatearEdad(e);
    } else if (!q("f-trab_fecha_nacimiento").value.trim()) {
      campoEdad.value = "";
    }
    if (document.querySelector('[data-campo="trab_edad"]').classList.contains("invalido")) validarUno(Doc.campo("trab_edad"));
  }

  function copiar() {
    Doc.campos().forEach((f) => {
      if (!f.copy_from || estado.manual[f.id]) return;
      const origen = Doc.campo(f.copy_from);
      const txt = Doc.textoImpreso(origen, leerCampo(origen));
      q("f-" + f.id).value = txt;
    });
  }

  function valoresPorDefecto() {
    Doc.campos().forEach((f) => {
      if (f.default === "today") q("f-" + f.id).value = Val.fechaATexto(new Date());
    });
    copiar();
  }

  /* ---------- autocompletado ----------
   * Los datos guardados se cargan UNA sola vez cuando se reconoce un registro
   * (por nombre, documento o NIT). Mientras el usuario edita o borra, no se
   * vuelven a cargar, y nunca se sobrescribe el campo en el que está escribiendo. */
  const ultimoCargado = { profesional: null, empleador: null };

  function aplicarProfesional(p, excepto) {
    if (!p) return false;
    let cambio = false;
    window.Almacen.CAMPOS_PROFESIONAL.forEach((c) => {
      const f = Doc.campo(c);
      if (c === excepto) {
        // se escribe en el número de documento: solo se completa el tipo si falta
        if (c === "prof_documento" && !q("f-prof_documento-tipo").value) {
          q("f-prof_documento-tipo").value = (p[c] || "").split("|")[0] || "";
          cambio = true;
        }
        return;
      }
      if (leerCampo(f) !== (p[c] || "")) { escribirCampo(f, p[c] || ""); cambio = true; }
      mostrarError(c, "");
    });
    if (p.firma && p.firma.dataUrl && !estado.firmas.prof_firma) {
      estado.firmas.prof_firma = { ...p.firma };
      estado.recordarFirma = true;
      pintarMiniFirma("prof_firma");
      cambio = true;
    }
    ultimoCargado.profesional = window.Almacen.claveProfesional(p);
    return cambio;
  }

  function aplicarEmpleador(e, excepto) {
    if (!e) return false;
    let cambio = false;
    window.Almacen.CAMPOS_EMPLEADOR.forEach((c) => {
      if (c === excepto) return;
      const f = Doc.campo(c);
      if (leerCampo(f) !== (e[c] || "")) { escribirCampo(f, e[c] || ""); cambio = true; }
      mostrarError(c, "");
    });
    const emp = document.querySelector('input[name="f-tipo_solicitante"][value="Empresa"]');
    if (emp && !leerCampo(Doc.campo("tipo_solicitante"))) { emp.checked = true; cambio = true; }
    ultimoCargado.empleador = window.Almacen.claveEmpleador(e);
    return cambio;
  }

  function intentarAutocompletar(fid, borrando) {
    const A = window.Almacen;
    const esProf = fid.startsWith("prof_");
    const grupo = esProf ? "profesional" : "empleador";
    const texto = q("f-" + fid).value;
    let reg = null;
    if (fid === "prof_nombre") reg = A.buscarProfesional(texto, "nombre");
    else if (fid === "prof_documento") reg = A.buscarProfesional(texto, "doc");
    else if (fid === "emp_razon_social") reg = A.buscarEmpleador(texto, "nombre");
    else if (fid === "emp_nit") reg = A.buscarEmpleador(texto, "nit");
    if (!reg) {
      if (!texto.trim()) ultimoCargado[grupo] = null; // campo vacío: se puede volver a cargar
      return;
    }
    const clave = esProf ? A.claveProfesional(reg) : A.claveEmpleador(reg);
    if (borrando || clave === ultimoCargado[grupo]) return; // ya se cargó este registro
    const cambio = esProf ? aplicarProfesional(reg, fid) : aplicarEmpleador(reg, fid);
    if (cambio) {
      notificar(`Se completaron los datos guardados de ${esProf ? reg.prof_nombre : reg.emp_razon_social}. Puede modificarlos o borrarlos.`);
      Doc.campos().forEach(actualizarAjuste);
    }
  }

  /* Carga un registro guardado (botón «Usar» de Datos guardados). */
  function cargarGuardado(tipo, reg) {
    return tipo === "profesional" ? aplicarProfesional(reg) : aplicarEmpleador(reg);
  }

  /* ---------- limpiar una sección ---------- */
  function limpiarSeccion(secId) {
    const sec = window.CAMPOS.sections.find((x) => x.id === secId);
    if (!sec) return;
    sec.fields.forEach((f) => {
      if (f.type === "photo") { estado.foto = null; estado.fotoArchivo = null; window.Foto.olvidar(); pintarMiniFoto(); return; }
      if (f.type === "signature") { delete estado.firmas[f.id]; pintarMiniFirma(f.id); return; }
      escribirCampo(f, "");
      mostrarError(f.id, "");
      delete estado.manual[f.id];
      if (f.default === "today") q("f-" + f.id).value = Val.fechaATexto(new Date());
    });
    if (secId === "profesional") { ultimoCargado.profesional = null; estado.recordarFirma = false; }
    if (secId === "empleador") ultimoCargado.empleador = null;
    if (secId === "trabajador") estado.manual.trab_edad = false;
    copiar();
    actualizarCondicionales();
    Doc.campos().forEach(actualizarAjuste);
    cambio();
  }

  /* ---------- miniaturas ---------- */
  function pintarMiniFoto() {
    const m = q("foto-mini");
    m.innerHTML = "";
    if (estado.foto) m.appendChild(el("img", { src: estado.foto.dataUrl, alt: "Fotografía sin fondo" }));
    else m.appendChild(el("span", { text: "Sin foto" }));
    q("btn-foto-editar").hidden = !(estado.foto && (window.Foto.hayEdicion() || estado.fotoArchivo));
    q("btn-foto-quitar").hidden = !estado.foto;
    q("btn-foto-seleccionar").textContent = estado.foto ? "Cambiar fotografía" : "Seleccionar fotografía";
  }

  function pintarMiniFirma(id) {
    const m = q("mini-" + id);
    m.innerHTML = "";
    const fm = estado.firmas[id];
    if (fm) m.appendChild(el("img", { src: fm.dataUrl, alt: "Firma" }));
    else m.appendChild(el("span", { text: "Sin firma" }));
    q("btn-quitar-" + id).hidden = !fm;
    q("btn-firmar-" + id).textContent = fm ? "Cambiar o ajustar firma" : "Firmar o cargar firma";
  }

  /* ---------- eventos ---------- */
  function cambio(fid) {
    estado.sucio = true;
    if (fid) {
      const f = Doc.campo(fid);
      if (f) actualizarAjuste(f);
    }
    alCambiar();
  }

  function mascaraFecha(input) {
    const d = input.value.replace(/\D/g, "").slice(0, 8);
    let out = d;
    if (d.length > 4) out = `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
    else if (d.length > 2) out = `${d.slice(0, 2)}/${d.slice(2)}`;
    if (input.value !== out) input.value = out;
  }

  function conectarEventos() {
    const form = q("formulario");
    form.addEventListener("submit", (ev) => ev.preventDefault());

    form.addEventListener("input", (ev) => {
      const t = ev.target;
      const caja = t.closest("[data-campo]");
      if (!caja) return;
      const fid = caja.dataset.campo;
      const f = Doc.campo(fid);
      if (t.dataset.tipo === "fecha" && ev.inputType && !ev.inputType.startsWith("delete")) mascaraFecha(t);
      if (f.validator === "phone_co" || f.type === "integer") {
        const limpio = t.value.replace(/\D/g, "");
        if (limpio !== t.value) t.value = limpio;
      }
      if (fid === "trab_edad") estado.manual.trab_edad = t.value !== "";
      if (f.copy_from) estado.manual[fid] = t.value.trim() !== "";
      if (fid === "trab_fecha_nacimiento" || fid === "fecha") { if (fid === "trab_fecha_nacimiento") estado.manual.trab_edad = false; calcularEdad(); }
      if (fid === "trab_documento" || fid === "fecha") copiar();
      if (caja.classList.contains("invalido")) validarUno(f);
      if (["prof_nombre", "emp_razon_social", "emp_nit"].includes(fid) || (fid === "prof_documento" && t.tagName === "INPUT")) {
        intentarAutocompletar(fid, !!(ev.inputType && ev.inputType.startsWith("delete")));
      }
      cambio(fid);
      if (fid === "trab_edad" || f.copy_from) { /* nada más */ } else {
        ["trab_edad", "entrega_documento", "entrega_fecha"].forEach((x) => actualizarAjuste(Doc.campo(x)));
      }
    });

    form.addEventListener("change", (ev) => {
      const caja = ev.target.closest("[data-campo]");
      if (!caja) return;
      const fid = caja.dataset.campo;
      if (ev.target.type === "radio") { actualizarCondicionales(); validarUno(Doc.campo(fid)); }
      if (ev.target.tagName === "SELECT") { copiar(); if (caja.classList.contains("invalido")) validarUno(Doc.campo(fid)); }
      if (ev.target.type === "date" && ev.target.dataset.para) {
        const [a, m, d] = ev.target.value.split("-");
        if (a) {
          const destino = q("f-" + ev.target.dataset.para);
          destino.value = `${d}/${m}/${a}`;
          destino.dispatchEvent(new Event("input", { bubbles: true }));
          validarUno(Doc.campo(ev.target.dataset.para));
          destino.focus();
        }
      }
      cambio(fid);
    });

    form.addEventListener("focusout", (ev) => {
      const caja = ev.target.closest("[data-campo]");
      if (!caja || ev.target.type === "radio" || ev.target.type === "date" || ev.target.tagName === "BUTTON") return;
      const f = Doc.campo(caja.dataset.campo);
      validarUno(f);
      actualizarAjuste(f);
      alCambiar();
    });

    form.addEventListener("click", (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      if (b.dataset.limpiar) {
        escribirCampo(Doc.campo(b.dataset.limpiar), "");
        actualizarCondicionales();
        validarUno(Doc.campo(b.dataset.limpiar));
        cambio(b.dataset.limpiar);
      } else if (b.dataset.calendario) {
        const oculto = b.parentElement.querySelector(".calendario-oculto");
        const f = Val.fechaDesdeTexto(q("f-" + b.dataset.calendario).value);
        oculto.value = f ? `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}` : "";
        try { oculto.showPicker(); } catch (e) { oculto.focus(); oculto.click(); }
      }
    });
  }

  /* ---------- reiniciar ---------- */
  function limpiar({ conservarProfesional, conservarEmpleador }) {
    const vals = valores();
    const firmaProf = estado.firmas.prof_firma;
    Doc.campos().forEach((f) => {
      const esProf = window.Almacen.CAMPOS_PROFESIONAL.includes(f.id);
      const esEmp = window.Almacen.CAMPOS_EMPLEADOR.includes(f.id) || f.id === "tipo_solicitante";
      if ((conservarProfesional && esProf) || (conservarEmpleador && esEmp)) return;
      escribirCampo(f, "");
      mostrarError(f.id, "");
    });
    estado.foto = null;
    estado.fotoArchivo = null;
    window.Foto.olvidar();
    estado.firmas = conservarProfesional && firmaProf ? { prof_firma: firmaProf } : {};
    if (!conservarProfesional) estado.recordarFirma = false;
    estado.manual = {};
    if (!conservarProfesional) ultimoCargado.profesional = null;
    if (!conservarEmpleador) ultimoCargado.empleador = null;
    valoresPorDefecto();
    actualizarCondicionales();
    pintarMiniFoto();
    pintarMiniFirma("prof_firma");
    pintarMiniFirma("trab_firma");
    Doc.campos().forEach(actualizarAjuste);
    estado.sucio = false;
    alCambiar();
    return vals;
  }

  window.Formulario = {
    construir, valores, estadoDocumento, validarTodo, validarUno, refrescarSugerencias, limpiar,
    pintarMiniFoto, pintarMiniFirma, actualizarAjuste, escribirCampo, leerCampo, aplicarProfesional,
    aplicarEmpleador, cargarGuardado, limpiarSeccion, estado,
    alCambiar: (fn) => { alCambiar = fn; },
    alNotificar: (fn) => { notificar = fn; },
    marcarCambio: cambio,
  };
})();
