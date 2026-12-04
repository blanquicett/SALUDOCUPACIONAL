/* Carpeta de capturas: donde se guardan la foto y la firma de cada paciente
 * como «<Nombre del paciente> - foto.png» y «<Nombre del paciente> - firma.png».
 *
 * En Chrome y Edge se elige la carpeta una vez y el navegador la recuerda
 * (File System Access API). En otros navegadores los archivos se descargan
 * y, para cargarlos, se eligen a mano. */
(function () {
  "use strict";

  const SUFIJO_FOTO = " - foto.png";
  const SUFIJO_FIRMA = " - firma.png";
  const BD = "cmo_capturas", ALMACEN = "ajustes", CLAVE = "carpeta";

  const disponible = () => typeof window.showDirectoryPicker === "function";

  /* ---------- IndexedDB (para recordar la carpeta elegida) ---------- */
  function abrirBD() {
    return new Promise((ok, ko) => {
      const r = indexedDB.open(BD, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(ALMACEN);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  }
  async function bdLeer(clave) {
    const db = await abrirBD();
    return new Promise((ok, ko) => {
      const r = db.transaction(ALMACEN).objectStore(ALMACEN).get(clave);
      r.onsuccess = () => ok(r.result || null);
      r.onerror = () => ko(r.error);
    });
  }
  async function bdEscribir(clave, valor) {
    const db = await abrirBD();
    return new Promise((ok, ko) => {
      const t = db.transaction(ALMACEN, "readwrite");
      t.objectStore(ALMACEN).put(valor, clave);
      t.oncomplete = () => ok();
      t.onerror = () => ko(t.error);
    });
  }

  /* ---------- nombres de archivo ---------- */
  function nombreArchivo(nombrePaciente) {
    return (nombrePaciente || "").normalize("NFC").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/\.+$/, "");
  }
  const clave = (s) => nombreArchivo(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  /* ---------- carpeta ---------- */
  let enMemoria = null; // carpeta de esta sesión (se lee de IndexedDB una sola vez)

  async function guardada() {
    if (enMemoria) return enMemoria;
    try { enMemoria = await bdLeer(CLAVE); } catch (e) { enMemoria = null; }
    return enMemoria;
  }

  /* Elige (o cambia) la carpeta. Debe llamarse desde un clic. */
  async function elegir() {
    const h = await window.showDirectoryPicker({ id: "capturas-concepto", mode: "readwrite" });
    enMemoria = h;
    try { await bdEscribir(CLAVE, h); } catch (e) { console.warn("No se pudo recordar la carpeta:", e); }
    return h;
  }

  /* Devuelve la carpeta con permiso de escritura; pide permiso si hace falta.
   * Si no hay carpeta guardada y 'elegirSiFalta', la pide. Debe llamarse desde un clic. */
  async function obtener(elegirSiFalta) {
    let h = await guardada();
    if (h) {
      let p = await h.queryPermission({ mode: "readwrite" });
      if (p === "prompt") p = await h.requestPermission({ mode: "readwrite" });
      if (p === "granted") return h;
      if (!elegirSiFalta) return null;
    }
    return elegirSiFalta ? elegir() : null;
  }

  async function existe(dir, nombre) {
    try { await dir.getFileHandle(nombre); return true; } catch (e) { return false; }
  }

  async function escribir(dir, nombre, blob) {
    const fh = await dir.getFileHandle(nombre, { create: true });
    const w = await fh.createWritable();
    await w.write(blob);
    await w.close();
  }

  function dataUrlABlob(dataUrl) {
    const [cab, b64] = dataUrl.split(",");
    const tipo = /data:([^;]+)/.exec(cab)[1];
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: tipo });
  }

  function descargar(nombre, blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  /* Guarda foto y/o firma. 'confirmarReemplazo(nombres)' → Promise<boolean>.
   * Devuelve { modo: "carpeta"|"descarga", carpeta, archivos } o null si se canceló. */
  async function guardarCaptura(nombrePaciente, foto, firma, confirmarReemplazo) {
    const base = nombreArchivo(nombrePaciente);
    const archivos = [];
    if (foto) archivos.push([base + SUFIJO_FOTO, dataUrlABlob(foto.dataUrl)]);
    if (firma) archivos.push([base + SUFIJO_FIRMA, dataUrlABlob(firma.dataUrl)]);
    if (!disponible()) {
      archivos.forEach(([n, b], i) => setTimeout(() => descargar(n, b), i * 400));
      return { modo: "descarga", archivos: archivos.map(([n]) => n) };
    }
    const dir = await obtener(true);
    if (!dir) return null;
    const repetidos = [];
    for (const [n] of archivos) if (await existe(dir, n)) repetidos.push(n);
    if (repetidos.length && !(await confirmarReemplazo(repetidos))) return null;
    for (const [n, b] of archivos) await escribir(dir, n, b);
    return { modo: "carpeta", carpeta: dir.name, archivos: archivos.map(([n]) => n) };
  }

  /* Lista las capturas de la carpeta: [{ nombre, foto: File|null, firma: File|null, fecha }] */
  async function listar(dir) {
    const grupos = new Map();
    for await (const [nombre, h] of dir.entries()) {
      if (h.kind !== "file") continue;
      let tipo = null, paciente = null;
      if (nombre.endsWith(SUFIJO_FOTO)) { tipo = "foto"; paciente = nombre.slice(0, -SUFIJO_FOTO.length); }
      else if (nombre.endsWith(SUFIJO_FIRMA)) { tipo = "firma"; paciente = nombre.slice(0, -SUFIJO_FIRMA.length); }
      if (!tipo) continue;
      const archivo = await h.getFile();
      const k = clave(paciente);
      const g = grupos.get(k) || { nombre: paciente, foto: null, firma: null, fecha: 0 };
      g[tipo] = archivo;
      g.fecha = Math.max(g.fecha, archivo.lastModified);
      grupos.set(k, g);
    }
    return [...grupos.values()].sort((a, b) => b.fecha - a.fecha);
  }

  /* Agrupa archivos elegidos a mano (navegadores sin acceso a carpetas). */
  function agruparArchivos(files) {
    const grupos = new Map();
    [...files].forEach((f) => {
      let tipo = null, paciente = null;
      if (f.name.endsWith(SUFIJO_FOTO)) { tipo = "foto"; paciente = f.name.slice(0, -SUFIJO_FOTO.length); }
      else if (f.name.endsWith(SUFIJO_FIRMA)) { tipo = "firma"; paciente = f.name.slice(0, -SUFIJO_FIRMA.length); }
      else if (/foto/i.test(f.name)) { tipo = "foto"; paciente = f.name.replace(/\.[^.]+$/, ""); }
      else if (/firma/i.test(f.name)) { tipo = "firma"; paciente = f.name.replace(/\.[^.]+$/, ""); }
      if (!tipo) return;
      const k = clave(paciente);
      const g = grupos.get(k) || { nombre: paciente, foto: null, firma: null, fecha: f.lastModified };
      g[tipo] = f;
      grupos.set(k, g);
    });
    return [...grupos.values()];
  }

  window.Carpeta = {
    disponible, guardada, elegir, obtener, guardarCaptura, listar, agruparArchivos, nombreArchivo, clave,
    SUFIJO_FOTO, SUFIJO_FIRMA,
  };
})();
