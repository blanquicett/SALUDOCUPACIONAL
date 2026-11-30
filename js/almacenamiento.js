/* Datos recurrentes del profesional y del empleador.
 * Se guardan SOLO en este navegador (localStorage), nunca se envían a Internet.
 * No se guarda ningún dato del trabajador. */
(function () {
  "use strict";

  const CLAVE = "cmo_sansebastian_v1";
  const CAMPOS_PROFESIONAL = ["prof_nombre", "prof_documento", "prof_registro", "prof_licencia_sst"];
  const CAMPOS_EMPLEADOR = ["emp_razon_social", "emp_nit", "emp_actividad", "emp_departamento", "arl"];
  const LISTAS = ["eps", "afp", "arl"];

  let memoria = null; // respaldo si localStorage no está disponible

  function vacio() {
    return { version: 1, profesionales: {}, empleadores: {}, listas: { eps: [], afp: [], arl: [] } };
  }

  function leer() {
    try {
      const txt = window.localStorage.getItem(CLAVE);
      if (!txt) return vacio();
      const d = JSON.parse(txt);
      const base = vacio();
      return { ...base, ...d, listas: { ...base.listas, ...(d.listas || {}) } };
    } catch (e) {
      return memoria || vacio();
    }
  }

  function escribir(d) {
    memoria = d;
    try {
      window.localStorage.setItem(CLAVE, JSON.stringify(d));
      return true;
    } catch (e) {
      console.warn("No se pudo guardar en este navegador:", e);
      return false;
    }
  }

  const norm = (s) => (s || "").toString().trim().replace(/\s+/g, " ");
  const normKey = (s) => norm(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  /* Clave única del profesional: tipo + número de documento. */
  function claveProfesional(datos) {
    const doc = norm(datos.prof_documento).toUpperCase().replace(/[^A-Z0-9|]/g, "");
    return doc.includes("|") && doc.split("|")[1] ? doc : "";
  }
  /* Clave única del empleador: NIT sin dígito de verificación. */
  function claveEmpleador(datos) {
    const nit = norm(datos.emp_nit).replace(/[.\s]/g, "").split("-")[0];
    return /^\d{5,15}$/.test(nit) ? nit : "";
  }

  function extraer(datos, campos) {
    const o = {};
    campos.forEach((c) => { o[c] = norm(datos[c]); });
    return o;
  }

  function igual(a, b, campos) {
    return campos.every((c) => norm(a[c]) === norm(b[c]));
  }

  /* Compara con lo guardado: 'nuevo', 'cambiado', 'igual' o null si no hay clave. */
  function estadoRegistro(tipo, datos) {
    const d = leer();
    if (tipo === "profesional") {
      const k = claveProfesional(datos);
      if (!k || !norm(datos.prof_nombre)) return null;
      const prev = d.profesionales[k];
      if (!prev) return "nuevo";
      const firmaCambio = datos.__firma !== undefined && JSON.stringify(prev.firma || null) !== JSON.stringify(datos.__firma || null);
      return igual(prev, datos, CAMPOS_PROFESIONAL) && !firmaCambio ? "igual" : "cambiado";
    }
    const k = claveEmpleador(datos);
    if (!k || !norm(datos.emp_razon_social)) return null;
    const prev = d.empleadores[k];
    if (!prev) return "nuevo";
    return igual(prev, datos, CAMPOS_EMPLEADOR) ? "igual" : "cambiado";
  }

  function guardarProfesional(datos, firma) {
    const d = leer();
    const k = claveProfesional(datos);
    if (!k) return false;
    const reg = extraer(datos, CAMPOS_PROFESIONAL);
    if (firma !== undefined) reg.firma = firma; // null = no recordar firma
    else if (d.profesionales[k] && d.profesionales[k].firma) reg.firma = d.profesionales[k].firma;
    reg.actualizado = new Date().toISOString();
    d.profesionales[k] = reg;
    return escribir(d);
  }

  function guardarEmpleador(datos) {
    const d = leer();
    const k = claveEmpleador(datos);
    if (!k) return false;
    d.empleadores[k] = { ...extraer(datos, CAMPOS_EMPLEADOR), actualizado: new Date().toISOString() };
    return escribir(d);
  }

  function recordarListas(datos) {
    const d = leer();
    LISTAS.forEach((l) => {
      const v = norm(datos[l]);
      if (!v) return;
      const lista = d.listas[l] || [];
      if (!lista.some((x) => normKey(x) === normKey(v))) lista.push(v);
      lista.sort((a, b) => a.localeCompare(b, "es"));
      d.listas[l] = lista;
    });
    escribir(d);
  }

  function buscarProfesional(texto, por) {
    const d = leer();
    const t = normKey(texto);
    if (!t) return null;
    return Object.values(d.profesionales).find((p) => {
      if (por === "nombre") return normKey(p.prof_nombre) === t;
      const num = (p.prof_documento || "").split("|")[1] || "";
      return normKey(num) === t;
    }) || null;
  }

  function buscarEmpleador(texto, por) {
    const d = leer();
    const t = normKey(texto);
    if (!t) return null;
    return Object.values(d.empleadores).find((e) => {
      if (por === "nombre") return normKey(e.emp_razon_social) === t;
      const base = (e.emp_nit || "").replace(/[.\s]/g, "").split("-")[0];
      return base === t.replace(/[.\s]/g, "").split("-")[0];
    }) || null;
  }

  function eliminar(tipo, clave) {
    const d = leer();
    if (tipo === "profesional") delete d.profesionales[clave];
    else if (tipo === "empleador") delete d.empleadores[clave];
    else if (tipo === "lista") { /* clave = "eps:Nombre" */
      const [l, ...resto] = clave.split(":");
      const v = resto.join(":");
      d.listas[l] = (d.listas[l] || []).filter((x) => x !== v);
    }
    escribir(d);
  }

  function exportar() {
    return JSON.stringify({ ...leer(), exportado: new Date().toISOString() }, null, 1);
  }

  /* Importa un respaldo; combina con lo existente sin duplicar (gana lo importado). */
  function importar(texto) {
    const nuevo = JSON.parse(texto);
    if (!nuevo || typeof nuevo !== "object" || !nuevo.profesionales || !nuevo.empleadores) {
      throw new Error("El archivo no es un respaldo de esta aplicación.");
    }
    const d = leer();
    let p = 0, e = 0;
    Object.entries(nuevo.profesionales).forEach(([k, v]) => { d.profesionales[k] = v; p++; });
    Object.entries(nuevo.empleadores).forEach(([k, v]) => { d.empleadores[k] = v; e++; });
    LISTAS.forEach((l) => {
      (nuevo.listas && nuevo.listas[l] || []).forEach((v) => {
        if (!d.listas[l].some((x) => normKey(x) === normKey(v))) d.listas[l].push(v);
      });
    });
    escribir(d);
    return { profesionales: p, empleadores: e };
  }

  function borrarTodo() {
    memoria = null;
    try { window.localStorage.removeItem(CLAVE); } catch (e) { /* nada */ }
  }

  window.Almacen = {
    leer, guardarProfesional, guardarEmpleador, recordarListas, buscarProfesional, buscarEmpleador,
    estadoRegistro, eliminar, exportar, importar, borrarTodo, claveProfesional, claveEmpleador,
    CAMPOS_PROFESIONAL, CAMPOS_EMPLEADOR,
  };
})();
