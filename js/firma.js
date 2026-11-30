/* Firmas: dibujar con el mouse (o lápiz / dedo) o cargar una imagen PNG/JPG.
 * El resultado es un PNG con fondo transparente, recortado al trazo, que luego
 * se ajusta en tamaño y posición sobre la vista previa del documento. */
(function () {
  "use strict";

  const S = {
    dlg: null, campoId: null, modo: "dibujar",
    trazos: [], trazoActual: null, grosor: 3, color: "#0d1b3e",
    cargada: null, umbral: 200, quitarBlanco: true,
    resultado: null, // {dataUrl, ancho, alto}
    escala: 1, dx: 0, dy: 0,
    resolver: null, fondo: null,
  };

  const q = (id) => document.getElementById(id);

  /* ---------- área de dibujo ---------- */
  function pad() { return q("firma-pad"); }

  function redibujarPad() {
    const c = pad(), x = c.getContext("2d");
    x.clearRect(0, 0, c.width, c.height);
    S.trazos.forEach((t) => dibujarTrazo(x, t));
    if (S.trazoActual) dibujarTrazo(x, S.trazoActual);
  }

  function dibujarTrazo(x, t) {
    const p = t.puntos;
    x.strokeStyle = t.color; x.fillStyle = t.color;
    x.lineWidth = t.grosor; x.lineCap = "round"; x.lineJoin = "round";
    if (p.length === 1) {
      x.beginPath(); x.arc(p[0].x, p[0].y, t.grosor / 2, 0, Math.PI * 2); x.fill();
      return;
    }
    x.beginPath();
    x.moveTo(p[0].x, p[0].y);
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i].x + p[i + 1].x) / 2, my = (p[i].y + p[i + 1].y) / 2;
      x.quadraticCurveTo(p[i].x, p[i].y, mx, my);
    }
    const u = p[p.length - 1];
    x.lineTo(u.x, u.y);
    x.stroke();
  }

  function puntoPad(ev) {
    const c = pad(), r = c.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * c.width / r.width, y: (ev.clientY - r.top) * c.height / r.height };
  }

  function conectarPad() {
    const c = pad();
    c.addEventListener("pointerdown", (ev) => {
      c.setPointerCapture(ev.pointerId);
      S.trazoActual = { puntos: [puntoPad(ev)], grosor: S.grosor * 2, color: S.color };
      redibujarPad();
      ev.preventDefault();
    });
    c.addEventListener("pointermove", (ev) => {
      if (!S.trazoActual) return;
      const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
      (evs.length ? evs : [ev]).forEach((e) => S.trazoActual.puntos.push(puntoPad(e)));
      redibujarPad();
    });
    const fin = () => {
      if (!S.trazoActual) return;
      S.trazos.push(S.trazoActual);
      S.trazoActual = null;
      redibujarPad();
      calcularResultado();
    };
    c.addEventListener("pointerup", fin);
    c.addEventListener("pointercancel", fin);
  }

  /* ---------- utilidades de imagen ---------- */
  function recortarTransparente(canvas, margen = 6) {
    const x = canvas.getContext("2d", { willReadFrequently: true });
    const { width: W, height: H } = canvas;
    const d = x.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let i = 0; i < W; i++) {
        if (d[(y * W + i) * 4 + 3] > 12) {
          if (i < x0) x0 = i; if (i > x1) x1 = i;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - margen); y0 = Math.max(0, y0 - margen);
    x1 = Math.min(W - 1, x1 + margen); y1 = Math.min(H - 1, y1 + margen);
    const out = document.createElement("canvas");
    out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext("2d").drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }

  function procesarCargada() {
    if (!S.cargada) return null;
    const im = S.cargada;
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(im.naturalWidth * k));
    c.height = Math.max(1, Math.round(im.naturalHeight * k));
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(im, 0, 0, c.width, c.height);
    if (S.quitarBlanco) {
      const data = x.getImageData(0, 0, c.width, c.height);
      const d = data.data, thr = S.umbral, suave = 45;
      for (let i = 0; i < d.length; i += 4) {
        const L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        let a;
        if (L >= thr) a = 0;
        else if (L <= thr - suave) a = 255;
        else a = Math.round(255 * (thr - L) / suave);
        d[i + 3] = Math.min(d[i + 3], a);
      }
      x.putImageData(data, 0, 0);
    }
    return c;
  }

  function calcularResultado() {
    let fuente = null;
    if (S.modo === "dibujar") {
      if (S.trazos.length) {
        const c = document.createElement("canvas");
        c.width = pad().width; c.height = pad().height;
        const x = c.getContext("2d");
        S.trazos.forEach((t) => dibujarTrazo(x, t));
        fuente = c;
      }
    } else {
      fuente = procesarCargada();
      const prev = q("firma-cargada-vista");
      const px = prev.getContext("2d");
      px.clearRect(0, 0, prev.width, prev.height);
      if (fuente) {
        const k = Math.min(prev.width / fuente.width, prev.height / fuente.height);
        px.drawImage(fuente, (prev.width - fuente.width * k) / 2, (prev.height - fuente.height * k) / 2, fuente.width * k, fuente.height * k);
      }
    }
    const rec = fuente ? recortarTransparente(fuente) : null;
    S.resultado = rec ? { dataUrl: rec.toDataURL("image/png"), ancho: rec.width, alto: rec.height } : null;
    q("firma-usar").disabled = !S.resultado;
    dibujarAjuste();
  }

  /* ---------- vista de ajuste sobre el documento ---------- */
  function dibujarAjuste() {
    const c = q("firma-ajuste"), x = c.getContext("2d");
    const f = window.Documento.campo(S.campoId);
    const R = f.geometry.rect;
    const margenX = 60, margenY = 26;
    const zona = [R[0] - margenX, R[1] - margenY, R[2] + margenX, R[3] + margenY];
    const W = window.CAMPOS.page_size[0];
    zona[0] = Math.max(0, zona[0]); zona[2] = Math.min(W, zona[2]);
    const k = c.width / (zona[2] - zona[0]);
    c.height = Math.round((zona[3] - zona[1]) * k);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    if (S.fondo && S.fondo.complete) {
      const e = window.PLANTILLA.vistaEscala;
      x.drawImage(S.fondo, zona[0] * e, zona[1] * e, (zona[2] - zona[0]) * e, (zona[3] - zona[1]) * e, 0, 0, c.width, c.height);
    }
    x.setTransform(k, 0, 0, k, -zona[0] * k, -zona[1] * k);
    x.setLineDash([3, 2]);
    x.strokeStyle = "rgba(230,120,0,0.9)"; x.lineWidth = 0.6;
    x.strokeRect(R[0], R[1], R[2] - R[0], R[3] - R[1]);
    x.setLineDash([]);
    if (S.resultado) {
      const im = new Image();
      im.src = S.resultado.dataUrl;
      const pintar = () => {
        const r = window.Documento.rectFirma(f, { ...S.resultado, escala: S.escala, dx: S.dx, dy: S.dy });
        x.drawImage(im, r[0], r[1], r[2] - r[0], r[3] - r[1]);
      };
      if (im.complete) pintar(); else im.onload = pintar;
    }
  }

  function conectarControles() {
    q("firma-tab-dibujar").addEventListener("click", () => cambiarModo("dibujar"));
    q("firma-tab-cargar").addEventListener("click", () => cambiarModo("cargar"));
    q("firma-borrar").addEventListener("click", () => { S.trazos = []; redibujarPad(); calcularResultado(); });
    q("firma-deshacer-trazo").addEventListener("click", () => { S.trazos.pop(); redibujarPad(); calcularResultado(); });
    q("firma-grosor").addEventListener("input", (ev) => { S.grosor = +ev.target.value; });
    q("firma-color").addEventListener("change", (ev) => {
      S.color = ev.target.value;
      S.trazos.forEach((t) => { t.color = S.color; });
      redibujarPad(); calcularResultado();
    });
    q("firma-archivo").addEventListener("change", (ev) => {
      const f = ev.target.files[0];
      ev.target.value = "";
      if (!f) return;
      if (!/^image\/(png|jpeg)$/.test(f.type)) { q("firma-error").textContent = "Use una imagen PNG o JPG."; return; }
      q("firma-error").textContent = "";
      const url = URL.createObjectURL(f);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); S.cargada = im; calcularResultado(); };
      im.onerror = () => { URL.revokeObjectURL(url); q("firma-error").textContent = "No se pudo abrir la imagen."; };
      im.src = url;
    });
    q("firma-quitar-blanco").addEventListener("change", (ev) => { S.quitarBlanco = ev.target.checked; q("firma-umbral").disabled = !S.quitarBlanco; calcularResultado(); });
    q("firma-umbral").addEventListener("input", (ev) => { S.umbral = +ev.target.value; calcularResultado(); });
    q("firma-escala").addEventListener("input", (ev) => { S.escala = ev.target.value / 100; etiquetas(); dibujarAjuste(); });
    q("firma-dx").addEventListener("input", (ev) => { S.dx = +ev.target.value; etiquetas(); dibujarAjuste(); });
    q("firma-dy").addEventListener("input", (ev) => { S.dy = +ev.target.value; etiquetas(); dibujarAjuste(); });
    q("firma-reiniciar-ajuste").addEventListener("click", () => { S.escala = 1; S.dx = 0; S.dy = 0; sincronizarAjuste(); dibujarAjuste(); });
    q("firma-usar").addEventListener("click", () => cerrar(true));
    q("firma-cancelar").addEventListener("click", () => cerrar(false));
    S.dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); cerrar(false); });
  }

  function etiquetas() {
    q("firma-escala-val").textContent = Math.round(S.escala * 100) + " %";
    q("firma-dx-val").textContent = (S.dx > 0 ? "+" : "") + S.dx + " pt";
    q("firma-dy-val").textContent = (S.dy > 0 ? "+" : "") + S.dy + " pt";
  }

  function sincronizarAjuste() {
    q("firma-escala").value = Math.round(S.escala * 100);
    q("firma-dx").value = S.dx;
    q("firma-dy").value = S.dy;
    etiquetas();
  }

  function cambiarModo(m) {
    S.modo = m;
    q("firma-tab-dibujar").setAttribute("aria-selected", m === "dibujar");
    q("firma-tab-cargar").setAttribute("aria-selected", m === "cargar");
    q("firma-panel-dibujar").hidden = m !== "dibujar";
    q("firma-panel-cargar").hidden = m !== "cargar";
    calcularResultado();
  }

  function cerrar(usar) {
    const r = usar && S.resultado ? {
      ...S.resultado, escala: S.escala, dx: S.dx, dy: S.dy,
      recordar: S.campoId === "prof_firma" ? q("firma-recordar").checked : false,
    } : null;
    S.dlg.close();
    if (S.resolver) { const f = S.resolver; S.resolver = null; f(r); }
  }

  let inicializado = false;
  function init() {
    if (inicializado) return;
    inicializado = true;
    S.dlg = q("dlg-firma");
    S.fondo = new Image();
    S.fondo.onload = () => S.dlg.open && dibujarAjuste();
    S.fondo.src = window.PLANTILLA.vista;
    conectarPad();
    conectarControles();
  }

  /* Abre el diálogo para un campo de firma. 'actual' es la firma ya puesta (si hay). */
  function editar(campoId, titulo, actual, recordarMarcado) {
    init();
    S.campoId = campoId;
    S.trazos = []; S.trazoActual = null; S.cargada = null;
    S.escala = actual ? actual.escala || 1 : 1;
    S.dx = actual ? actual.dx || 0 : 0;
    S.dy = actual ? actual.dy || 0 : 0;
    q("firma-titulo").textContent = titulo;
    q("firma-error").textContent = "";
    q("firma-recordar-fila").hidden = campoId !== "prof_firma";
    q("firma-recordar").checked = !!recordarMarcado;
    sincronizarAjuste();
    redibujarPad();
    if (actual) {
      // se conserva la firma existente para solo ajustar posición/tamaño
      S.modo = "cargar";
      const im = new Image();
      im.onload = () => { S.cargada = im; S.quitarBlanco = false; q("firma-quitar-blanco").checked = false; q("firma-umbral").disabled = true; cambiarModo("cargar"); };
      im.src = actual.dataUrl;
      S.resultado = { dataUrl: actual.dataUrl, ancho: actual.ancho, alto: actual.alto };
    } else {
      S.resultado = null;
      S.quitarBlanco = true;
      q("firma-quitar-blanco").checked = true;
      q("firma-umbral").disabled = false;
      cambiarModo("dibujar");
    }
    S.dlg.showModal();
    dibujarAjuste();
    return new Promise((ok) => { S.resolver = ok; });
  }

  window.Firma = { editar, recortarTransparente };
})();
