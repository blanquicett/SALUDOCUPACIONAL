/* Página de captura: toma la foto con la cámara y la firma con la tableta,
 * y las guarda como PNG en la carpeta de capturas, con el nombre del paciente. */
(function () {
  "use strict";

  const q = (id) => document.getElementById(id);
  const CLAVE_CAMARA = "cmo_camara";
  const st = { stream: null, foto: null, lienzo: null, sucio: false };

  /* ---------- mensajes ---------- */
  let toastTimer = 0;
  function toast(msg, tipo) {
    const t = q("toast");
    t.textContent = msg;
    t.className = "toast visible " + (tipo || "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = "toast"; }, 4500);
  }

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
        btn.addEventListener("click", () => { d.close(); ok(b.valor); });
        pie.appendChild(btn);
      });
      d.oncancel = (ev) => { ev.preventDefault(); d.close(); ok(null); };
      d.showModal();
    });
  }

  /* ---------- paciente ---------- */
  function nombre() { return q("cap-nombre").value.trim().replace(/\s+/g, " "); }

  function validarNombre(mostrar) {
    const n = nombre();
    let msg = "";
    if (!n) msg = "Escriba el nombre del paciente.";
    else if (!/^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ' .\-]+$/.test(n)) msg = "Escriba solo letras (se permiten espacios, tildes, punto, guion y apóstrofo).";
    if (mostrar) {
      q("e-cap-nombre").textContent = msg;
      q("e-cap-nombre").className = "error" + (msg ? " activo" : "");
      document.querySelector('[data-campo="cap-nombre"]').classList.toggle("invalido", !!msg);
    }
    return !msg;
  }

  function actualizarNombresArchivo() {
    const b = window.Carpeta.nombreArchivo(nombre());
    q("cap-nombres-archivo").textContent = b ? `«${b}${window.Carpeta.SUFIJO_FOTO}» y «${b}${window.Carpeta.SUFIJO_FIRMA}»` : "—";
  }

  /* ---------- carpeta ---------- */
  async function mostrarCarpeta() {
    if (!window.Carpeta.disponible()) {
      q("cap-carpeta").textContent = "Descargas del navegador";
      q("cap-elegir-carpeta").hidden = true;
      q("cap-carpeta-nota").textContent = "Este navegador no permite elegir una carpeta: los archivos se guardarán en Descargas. Para usar una carpeta fija, abra la página en Chrome o Edge.";
      return;
    }
    const h = await window.Carpeta.guardada();
    q("cap-carpeta").textContent = h ? h.name : "Sin elegir";
    q("cap-elegir-carpeta").textContent = h ? "Cambiar carpeta" : "Elegir carpeta";
  }

  /* ---------- cámara ---------- */
  function mensajeCamara(txt) {
    const m = q("cap-camara-msg");
    m.textContent = txt || "";
    m.hidden = !txt;
  }

  function apagarCamara() {
    if (st.stream) st.stream.getTracks().forEach((t) => t.stop());
    st.stream = null;
    q("cap-tomar").disabled = true;
    q("cap-guia").hidden = true;
  }

  async function listarCamaras() {
    const sel = q("cap-camara");
    const actual = sel.value || localStorage.getItem(CLAVE_CAMARA) || "";
    const dispositivos = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    sel.innerHTML = "";
    dispositivos.forEach((d, i) => {
      const o = document.createElement("option");
      o.value = d.deviceId;
      o.textContent = d.label || `Cámara ${i + 1}`;
      sel.appendChild(o);
    });
    if (dispositivos.some((d) => d.deviceId === actual)) sel.value = actual;
    return dispositivos;
  }

  async function encenderCamara() {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) {
      mensajeCamara("Este navegador no permite usar la cámara. Use Chrome o Edge.");
      return;
    }
    apagarCamara();
    mensajeCamara("Encendiendo la cámara…");
    const id = q("cap-camara").value || localStorage.getItem(CLAVE_CAMARA) || "";
    const video = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    if (id) video.deviceId = { exact: id };
    try {
      st.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    } catch (e) {
      if (id && (e.name === "OverconstrainedError" || e.name === "NotFoundError")) {
        localStorage.removeItem(CLAVE_CAMARA);
        q("cap-camara").value = "";
        return encenderCamara();
      }
      const msgs = {
        NotAllowedError: "No se dio permiso para usar la cámara. Pulse el ícono de la cámara en la barra de direcciones, permita el acceso y vuelva a intentar.",
        NotFoundError: "No se encontró ninguna cámara. Conecte la cámara (Logitech Brio 100) y vuelva a intentar.",
        NotReadableError: "La cámara está siendo usada por otro programa (Zoom, Teams, la app Cámara…). Ciérrelo y vuelva a intentar.",
      };
      mensajeCamara(msgs[e.name] || "No se pudo encender la cámara: " + e.message);
      return;
    }
    const v = q("cap-video");
    v.srcObject = st.stream;
    await v.play().catch(() => {});
    const dispositivos = await listarCamaras();
    const pista = st.stream.getVideoTracks()[0];
    const usada = pista.getSettings().deviceId;
    // si no se ha elegido una cámara y hay una Logitech Brio, usarla
    if (!id) {
      const brio = dispositivos.find((d) => /brio/i.test(d.label));
      if (brio && brio.deviceId !== usada) { q("cap-camara").value = brio.deviceId; return encenderCamara(); }
    }
    if (usada) { q("cap-camara").value = usada; localStorage.setItem(CLAVE_CAMARA, usada); }
    mensajeCamara("");
    q("cap-guia").hidden = false;
    q("cap-tomar").disabled = false;
    q("cap-encender").textContent = "Reiniciar cámara";
  }

  function tomarFoto() {
    const v = q("cap-video");
    if (!v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0); // sin espejo: la foto queda como la ve otra persona
    c.toBlob((blob) => {
      const archivo = new File([blob], "captura.jpg", { type: "image/jpeg" });
      editarFoto(archivo);
    }, "image/jpeg", 0.95);
  }

  async function editarFoto(archivo) {
    const r = await window.Foto.editar(archivo);
    if (r) { st.foto = r; st.sucio = true; }
    pintarFoto();
  }

  function pintarFoto() {
    const m = q("cap-foto-mini");
    m.innerHTML = "";
    if (st.foto) {
      const im = document.createElement("img");
      im.src = st.foto.dataUrl; im.alt = "Foto sin fondo";
      m.appendChild(im);
    } else {
      m.innerHTML = "<span>Sin foto</span>";
    }
    q("cap-foto-editar").hidden = !(st.foto && window.Foto.hayEdicion());
    q("cap-foto-quitar").hidden = !st.foto;
  }

  /* ---------- firma ---------- */
  function avisoLapiz(conPresion) {
    q("cap-lapiz").textContent = conPresion
      ? "Lápiz detectado, con sensibilidad a la presión."
      : "Lápiz detectado, sin presión (el trazo será uniforme). Para usar la presión, active «Windows Ink» en el controlador de la tableta.";
  }

  async function pantallaCompleta() {
    const z = q("cap-firma-zona");
    try { await z.requestFullscreen(); } catch (e) { toast("No se pudo abrir la pantalla completa en este navegador."); }
  }

  /* ---------- guardar ---------- */
  async function guardar() {
    if (!validarNombre(true)) { q("cap-nombre").focus(); return; }
    const firma = st.lienzo.exportar();
    if (!st.foto && !firma) { toast("Tome la foto o capture la firma antes de guardar.", "error"); return; }
    if (!st.foto || !firma) {
      const falta = !st.foto ? "la foto" : "la firma";
      const ok = await dialogo("Falta " + falta, `No se ha capturado ${falta}. ¿Guardar solo lo que hay?`,
        [{ texto: "Volver", valor: false }, { texto: "Guardar", valor: true, clase: "primario-azul" }]);
      if (!ok) return;
    }
    let res;
    try {
      res = await window.Carpeta.guardarCaptura(nombre(), st.foto, firma, (repetidos) => dialogo(
        "Ya existen archivos con ese nombre",
        `En la carpeta ya están: ${repetidos.join(", ")}. ¿Reemplazarlos con la nueva captura?`,
        [{ texto: "Cancelar", valor: false }, { texto: "Reemplazar", valor: true, clase: "peligro" }]));
    } catch (e) {
      if (e && e.name === "AbortError") return; // canceló la elección de carpeta
      console.error(e);
      dialogo("No se pudo guardar", "Error: " + (e && e.message ? e.message : e), [{ texto: "Cerrar", valor: null, clase: "primario-azul" }]);
      return;
    }
    if (!res) return;
    await mostrarCarpeta();
    st.sucio = false;
    const lista = document.createElement("div");
    lista.innerHTML = `<p>${res.modo === "carpeta" ? `Se guardaron en la carpeta <strong></strong>:` : "Se descargaron en la carpeta de descargas del navegador:"}</p><ul></ul>
      <p class="nota">En el formulario use «Cargar foto y firma capturadas» para ponerlas en el concepto.</p>`;
    if (res.modo === "carpeta") lista.querySelector("strong").textContent = res.carpeta;
    res.archivos.forEach((a) => { const li = document.createElement("li"); li.textContent = a; lista.querySelector("ul").appendChild(li); });
    const r = await dialogo("Captura guardada", lista, [{ texto: "Seguir aquí", valor: false }, { texto: "Nuevo paciente", valor: true, clase: "primario-azul" }]);
    if (r) nuevo(true);
  }

  async function nuevo(sinPreguntar) {
    if (!sinPreguntar && st.sucio) {
      const ok = await dialogo("Nuevo paciente", "Se borrarán la foto y la firma que no se han guardado.",
        [{ texto: "Cancelar", valor: false }, { texto: "Continuar", valor: true, clase: "primario-azul" }]);
      if (!ok) return;
    }
    q("cap-nombre").value = "";
    validarNombre(false);
    q("e-cap-nombre").textContent = "";
    document.querySelector('[data-campo="cap-nombre"]').classList.remove("invalido");
    actualizarNombresArchivo();
    st.foto = null;
    window.Foto.olvidar();
    pintarFoto();
    st.lienzo.borrar();
    st.sucio = false;
    q("cap-nombre").focus();
  }

  /* ---------- arranque ---------- */
  function iniciar() {
    st.lienzo = new window.LienzoFirma(q("cap-firma"), {
      grosor: +q("cap-grosor").value, color: q("cap-color").value,
      alTerminarTrazo: () => { st.sucio = true; },
      alDetectarLapiz: avisoLapiz,
    });
    q("cap-nombre").addEventListener("input", () => { actualizarNombresArchivo(); if (q("e-cap-nombre").textContent) validarNombre(true); });
    q("cap-nombre").addEventListener("blur", () => { if (nombre()) validarNombre(true); });
    q("cap-elegir-carpeta").addEventListener("click", async () => {
      try { await window.Carpeta.elegir(); await mostrarCarpeta(); toast("Carpeta de capturas guardada."); }
      catch (e) { if (!(e && e.name === "AbortError")) toast("No se pudo elegir la carpeta: " + e.message, "error"); }
    });
    q("cap-encender").addEventListener("click", encenderCamara);
    q("cap-camara").addEventListener("change", () => { localStorage.setItem(CLAVE_CAMARA, q("cap-camara").value); encenderCamara(); });
    q("cap-tomar").addEventListener("click", tomarFoto);
    q("cap-desde-archivo").addEventListener("click", () => q("cap-archivo").click());
    q("cap-archivo").addEventListener("change", (ev) => { const f = ev.target.files[0]; ev.target.value = ""; if (f) editarFoto(f); });
    q("cap-foto-editar").addEventListener("click", () => editarFoto(null));
    q("cap-foto-quitar").addEventListener("click", () => { st.foto = null; window.Foto.olvidar(); pintarFoto(); });
    document.querySelectorAll("[data-firma]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.firma === "borrar") st.lienzo.borrar(); else st.lienzo.deshacer();
    }));
    q("cap-grosor").addEventListener("input", (ev) => st.lienzo.ponerGrosor(+ev.target.value));
    q("cap-color").addEventListener("change", (ev) => st.lienzo.ponerColor(ev.target.value));
    q("cap-completa").addEventListener("click", pantallaCompleta);
    q("cap-salir-completa").addEventListener("click", () => document.fullscreenElement && document.exitFullscreen());
    q("cap-guardar").addEventListener("click", guardar);
    q("cap-nuevo").addEventListener("click", () => nuevo(false));
    window.addEventListener("beforeunload", (ev) => { if (st.sucio) { ev.preventDefault(); ev.returnValue = ""; } });
    window.addEventListener("pagehide", apagarCamara);
    mostrarCarpeta();
    actualizarNombresArchivo();
    document.body.classList.add("listo");
  }

  window.Captura = { estado: st, encenderCamara, guardar };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
