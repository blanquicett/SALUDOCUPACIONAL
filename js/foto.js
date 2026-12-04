/* Editor de fotografía: quitar fondo (en este equipo, con MediaPipe),
 * acercar/alejar, mover, corregir el recorte con pincel y exportar un PNG
 * transparente con la proporción exacta del recuadro de la plantilla. */
(function () {
  "use strict";

  const MAX_LADO = 1600;    // tamaño máximo de trabajo de la foto
  const DPI_SALIDA = 300;
  const RAMPA = 0.12;       // suavidad del borde alrededor del umbral

  /* ---------- Segmentación de personas (carga diferida) ---------- */
  const Segmentador = (() => {
    let instancia = null;
    let cargando = null;

    function cargarScript(src) {
      return new Promise((ok, ko) => {
        const s = document.createElement("script");
        s.src = src;
        s.onload = ok;
        s.onerror = () => ko(new Error("No se pudo cargar " + src));
        document.head.appendChild(s);
      });
    }

    async function iniciar() {
      if (instancia) return instancia;
      if (cargando) return cargando;
      cargando = (async () => {
        if (!window.SelfieSegmentation) await cargarScript("vendor/mediapipe/selfie_segmentation.js");
        if (!window.SEG_ASSETS) await cargarScript("vendor/mediapipe/selfie_segmentation_assets.js");
        const urls = {};
        Object.entries(window.SEG_ASSETS).forEach(([nombre, b64]) => {
          const tipo = nombre.endsWith(".wasm") ? "application/wasm" : nombre.endsWith(".js") ? "text/javascript" : "application/octet-stream";
          urls[nombre] = URL.createObjectURL(new Blob([window.GeneradorPDF.base64ABytes(b64)], { type: tipo }));
        });
        const seg = new window.SelfieSegmentation({
          locateFile: (f) => {
            const k = f.replace("_solution_wasm_bin", "_solution_simd_wasm_bin");
            if (!urls[k]) throw new Error("Archivo del modelo no encontrado: " + f);
            return urls[k];
          },
        });
        seg.setOptions({ modelSelection: 0, selfieMode: false });
        await seg.initialize();
        instancia = seg;
        return seg;
      })();
      try { return await cargando; } catch (e) { cargando = null; throw e; }
    }

    /* Devuelve la confianza (0–255) de que cada píxel es la persona. */
    async function segmentar(canvas) {
      const seg = await iniciar();
      const res = await new Promise((ok, ko) => {
        seg.onResults(ok);
        seg.send({ image: canvas }).catch(ko);
      });
      const c = document.createElement("canvas");
      c.width = canvas.width; c.height = canvas.height;
      const x = c.getContext("2d");
      x.imageSmoothingEnabled = true;
      x.imageSmoothingQuality = "high";
      x.drawImage(res.segmentationMask, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      const conf = new Uint8ClampedArray(c.width * c.height);
      for (let i = 0, j = 3; i < conf.length; i++, j += 4) conf[i] = d[j];
      return conf;
    }

    return { iniciar, segmentar };
  })();

  /* ---------- Editor ---------- */
  const E = {
    dlg: null, cv: null, ctx: null,
    src: null, srcData: null, comp: null, compCtx: null, compData: null,
    alfa: null, conf: null, ancho: 0, alto: 0,
    vista: { s: 1, ox: 0, oy: 0 },
    marco: { x: 0, y: 0, w: 0, h: 0 },
    herramienta: "mover", pincel: 24, umbral: 50,
    deshacer: [], arrastre: null, cursor: null,
    resolver: null, patron: null,
  };

  function q(id) { return document.getElementById(id); }

  function cajaFotoPt() {
    const f = window.Documento.campo("foto");
    const r = f.geometry.placeholder_rect;
    return { w: r[2] - r[0], h: r[3] - r[1] };
  }

  function prepararMarco() {
    const caja = cajaFotoPt();
    const asp = caja.w / caja.h;
    const W = E.cv.width, H = E.cv.height, margen = 70;
    let w = W - 2 * margen, h = w / asp;
    if (h > H - 2 * margen) { h = H - 2 * margen; w = h * asp; }
    E.marco = { x: (W - w) / 2, y: (H - h) / 2, w, h };
  }

  function encuadrar() {
    const m = E.marco;
    const s = Math.max(m.w / E.ancho, m.h / E.alto);
    E.vista = { s, ox: m.x + (m.w - E.ancho * s) / 2, oy: m.y + (m.h - E.alto * s) / 2 };
    sincronizarZoom();
    dibujar();
  }

  function limitesZoom() {
    const m = E.marco;
    const min = Math.min(m.w / E.ancho, m.h / E.alto) * 0.5;
    return { min, max: Math.max(m.w / E.ancho, m.h / E.alto) * 8 };
  }

  function sincronizarZoom() {
    const z = q("foto-zoom");
    const { min, max } = limitesZoom();
    z.value = Math.round(100 * Math.log(E.vista.s / min) / Math.log(max / min));
  }

  function zoomEn(nuevaS, cx, cy) {
    const { min, max } = limitesZoom();
    nuevaS = Math.min(max, Math.max(min, nuevaS));
    const v = E.vista;
    const u = (cx - v.ox) / v.s, w = (cy - v.oy) / v.s;
    v.s = nuevaS;
    v.ox = cx - u * nuevaS;
    v.oy = cy - w * nuevaS;
    sincronizarZoom();
    dibujar();
  }

  function patronCuadros() {
    if (E.patron) return E.patron;
    const c = document.createElement("canvas");
    c.width = c.height = 16;
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, 16, 16);
    x.fillStyle = "#dfe5ee"; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
    E.patron = E.ctx.createPattern(c, "repeat");
    return E.patron;
  }

  function dibujar() {
    const ctx = E.ctx, m = E.marco, v = E.vista;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#3a4250";
    ctx.fillRect(0, 0, E.cv.width, E.cv.height);
    ctx.fillStyle = q("foto-fondo-blanco").checked ? "#fff" : patronCuadros();
    ctx.fillRect(m.x, m.y, m.w, m.h);
    if (E.comp) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(E.comp, v.ox, v.oy, E.ancho * v.s, E.alto * v.s);
    }
    // oscurecer fuera del marco
    ctx.fillStyle = "rgba(20,24,32,0.62)";
    ctx.beginPath();
    ctx.rect(0, 0, E.cv.width, E.cv.height);
    ctx.rect(m.x, m.y, m.w, m.h);
    ctx.fill("evenodd");
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2;
    ctx.strokeRect(m.x, m.y, m.w, m.h);
    // guías de tercios
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 3; i++) {
      ctx.moveTo(m.x + m.w * i / 3, m.y); ctx.lineTo(m.x + m.w * i / 3, m.y + m.h);
      ctx.moveTo(m.x, m.y + m.h * i / 3); ctx.lineTo(m.x + m.w, m.y + m.h * i / 3);
    }
    ctx.stroke();
    if (E.cursor && E.herramienta !== "mover") {
      ctx.strokeStyle = E.herramienta === "borrar" ? "#ff6b6b" : "#6bffb0";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(E.cursor.x, E.cursor.y, E.pincel / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    actualizarResultado();
  }

  let pendienteResultado = 0;
  function actualizarResultado() {
    cancelAnimationFrame(pendienteResultado);
    pendienteResultado = requestAnimationFrame(() => {
      const c = q("foto-resultado");
      if (!E.comp) return;
      const x = c.getContext("2d");
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.fillStyle = "#fff";
      x.fillRect(0, 0, c.width, c.height);
      const s = c.width / E.marco.w;
      x.setTransform(s, 0, 0, s, -E.marco.x * s, -E.marco.y * s);
      x.drawImage(E.comp, E.vista.ox, E.vista.oy, E.ancho * E.vista.s, E.alto * E.vista.s);
    });
  }

  /* Recalcula los píxeles de la imagen compuesta en un rectángulo. */
  function recomponer(x0 = 0, y0 = 0, x1 = E.ancho, y1 = E.alto) {
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(E.ancho, Math.ceil(x1)); y1 = Math.min(E.alto, Math.ceil(y1));
    if (x1 <= x0 || y1 <= y0) return;
    const s = E.srcData.data, d = E.compData.data, a = E.alfa, W = E.ancho;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * W + x, j = i * 4;
        d[j] = s[j]; d[j + 1] = s[j + 1]; d[j + 2] = s[j + 2]; d[j + 3] = a[i];
      }
    }
    E.compCtx.putImageData(E.compData, 0, 0, x0, y0, x1 - x0, y1 - y0);
  }

  function aplicarUmbral() {
    if (!E.conf) return;
    const c = E.umbral / 100;
    const lo = Math.max(0, c - RAMPA) * 255, hi = Math.min(1, c + RAMPA) * 255;
    const a = E.alfa, cf = E.conf;
    for (let i = 0; i < a.length; i++) {
      const v = cf[i];
      a[i] = v <= lo ? 0 : v >= hi ? 255 : Math.round(255 * (v - lo) / (hi - lo));
    }
    recomponer();
    dibujar();
  }

  function guardarDeshacer() {
    E.deshacer.push(E.alfa.slice());
    if (E.deshacer.length > 15) E.deshacer.shift();
    q("foto-deshacer").disabled = false;
  }

  function deshacer() {
    const prev = E.deshacer.pop();
    if (!prev) return;
    E.alfa = prev;
    recomponer();
    dibujar();
    q("foto-deshacer").disabled = E.deshacer.length === 0;
  }

  /* Pincel: borra o restaura la transparencia alrededor de un punto. */
  function pintar(cx, cy) {
    const v = E.vista;
    const u = (cx - v.ox) / v.s, w = (cy - v.oy) / v.s;
    const r = (E.pincel / 2) / v.s;
    const dureza = 0.6;
    const borrar = E.herramienta === "borrar";
    const x0 = Math.max(0, Math.floor(u - r)), x1 = Math.min(E.ancho - 1, Math.ceil(u + r));
    const y0 = Math.max(0, Math.floor(w - r)), y1 = Math.min(E.alto - 1, Math.ceil(w + r));
    const a = E.alfa, W = E.ancho;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dist = Math.hypot(x - u, y - w) / r;
        if (dist > 1) continue;
        const f = dist <= dureza ? 1 : 1 - (dist - dureza) / (1 - dureza);
        const i = y * W + x;
        a[i] = borrar ? Math.min(a[i], Math.round(255 * (1 - f))) : Math.max(a[i], Math.round(255 * f));
      }
    }
    recomponer(x0, y0, x1 + 1, y1 + 1);
  }

  function trazo(p0, p1) {
    const paso = Math.max(1, E.pincel / 5);
    const d = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const n = Math.max(1, Math.ceil(d / paso));
    for (let i = 1; i <= n; i++) pintar(p0.x + (p1.x - p0.x) * i / n, p0.y + (p1.y - p0.y) * i / n);
  }

  function puntoCanvas(ev) {
    const r = E.cv.getBoundingClientRect();
    return { x: (ev.clientX - r.left) * E.cv.width / r.width, y: (ev.clientY - r.top) * E.cv.height / r.height };
  }

  function conectarEventos() {
    const cv = E.cv;
    cv.addEventListener("pointerdown", (ev) => {
      if (!E.comp) return;
      cv.setPointerCapture(ev.pointerId);
      const p = puntoCanvas(ev);
      const mover = E.herramienta === "mover" || ev.button === 1 || ev.button === 2;
      E.arrastre = { p, mover, ox: E.vista.ox, oy: E.vista.oy };
      if (!mover) { guardarDeshacer(); pintar(p.x, p.y); dibujar(); }
      ev.preventDefault();
    });
    cv.addEventListener("pointermove", (ev) => {
      const p = puntoCanvas(ev);
      E.cursor = p;
      if (E.arrastre) {
        if (E.arrastre.mover) {
          E.vista.ox = E.arrastre.ox + (p.x - E.arrastre.p.x);
          E.vista.oy = E.arrastre.oy + (p.y - E.arrastre.p.y);
        } else {
          trazo(E.arrastre.p, p);
          E.arrastre.p = p;
        }
      }
      dibujar();
    });
    const fin = () => { E.arrastre = null; };
    cv.addEventListener("pointerup", fin);
    cv.addEventListener("pointercancel", fin);
    cv.addEventListener("pointerleave", () => { E.cursor = null; dibujar(); });
    cv.addEventListener("contextmenu", (ev) => ev.preventDefault());
    cv.addEventListener("wheel", (ev) => {
      if (!E.comp) return;
      ev.preventDefault();
      const p = puntoCanvas(ev);
      zoomEn(E.vista.s * Math.pow(1.0015, -ev.deltaY), p.x, p.y);
    }, { passive: false });

    q("foto-zoom").addEventListener("input", (ev) => {
      const { min, max } = limitesZoom();
      const s = min * Math.pow(max / min, ev.target.value / 100);
      zoomEn(s, E.marco.x + E.marco.w / 2, E.marco.y + E.marco.h / 2);
    });
    q("foto-zoom-mas").addEventListener("click", () => zoomEn(E.vista.s * 1.15, E.marco.x + E.marco.w / 2, E.marco.y + E.marco.h / 2));
    q("foto-zoom-menos").addEventListener("click", () => zoomEn(E.vista.s / 1.15, E.marco.x + E.marco.w / 2, E.marco.y + E.marco.h / 2));
    q("foto-encuadrar").addEventListener("click", encuadrar);
    q("foto-deshacer").addEventListener("click", deshacer);
    q("foto-fondo-blanco").addEventListener("change", dibujar);
    q("foto-pincel").addEventListener("input", (ev) => { E.pincel = +ev.target.value; dibujar(); });
    let umbralDeshacer = false;
    q("foto-umbral").addEventListener("pointerdown", () => { umbralDeshacer = false; });
    q("foto-umbral").addEventListener("input", (ev) => {
      if (!umbralDeshacer) { guardarDeshacer(); umbralDeshacer = true; }
      E.umbral = +ev.target.value;
      aplicarUmbral();
    });
    q("foto-umbral").addEventListener("change", () => { umbralDeshacer = false; });
    document.querySelectorAll("input[name=foto-herramienta]").forEach((r) => {
      r.addEventListener("change", () => {
        E.herramienta = r.value;
        E.cv.style.cursor = r.value === "mover" ? "grab" : "crosshair";
        dibujar();
      });
    });
    q("foto-quitar-fondo").addEventListener("click", quitarFondo);
    q("foto-restaurar-todo").addEventListener("click", () => {
      guardarDeshacer();
      E.alfa.fill(255);
      recomponer();
      dibujar();
    });
    q("foto-cambiar").addEventListener("click", () => q("foto-archivo").click());
    q("foto-archivo").addEventListener("change", async (ev) => {
      const f = ev.target.files[0];
      ev.target.value = "";
      if (f) await cargarArchivo(f);
    });
    q("foto-usar").addEventListener("click", () => cerrar(true));
    q("foto-descargar").addEventListener("click", () => {
      if (!E.comp) return;
      const a = document.createElement("a");
      a.href = exportar().dataUrl;
      a.download = "foto_sin_fondo.png";
      document.body.appendChild(a); a.click(); a.remove();
    });
    q("foto-cancelar").addEventListener("click", () => cerrar(false));
    E.dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); cerrar(false); });
    document.addEventListener("keydown", (ev) => {
      if (!E.dlg.open) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") { ev.preventDefault(); deshacer(); }
    });
  }

  function estado(msg, tipo) {
    const el = q("foto-estado");
    el.textContent = msg || "";
    el.className = "estado " + (tipo || "");
  }

  async function quitarFondo() {
    if (!E.src) return;
    const btn = q("foto-quitar-fondo");
    btn.disabled = true;
    estado("Procesando en este equipo… (la primera vez tarda unos segundos)", "info");
    try {
      const conf = await Segmentador.segmentar(E.src);
      guardarDeshacer();
      E.conf = conf;
      aplicarUmbral();
      q("foto-umbral").disabled = false;
      estado("Fondo eliminado. Corrija los bordes con el pincel si hace falta.", "ok");
    } catch (e) {
      console.error(e);
      estado("No se pudo quitar el fondo automáticamente en este navegador. Use el pincel «Borrar fondo».", "error");
    } finally {
      btn.disabled = false;
    }
  }

  function leerImagen(archivo) {
    return new Promise((ok, ko) => {
      if (!/^image\/(jpeg|png|webp|bmp|gif)$/.test(archivo.type)) {
        ko(new Error("Formato no admitido. Use una foto JPG, PNG o WEBP."));
        return;
      }
      const url = URL.createObjectURL(archivo);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); ok(im); };
      im.onerror = () => { URL.revokeObjectURL(url); ko(new Error("No se pudo abrir la imagen.")); };
      im.src = url;
    });
  }

  async function cargarArchivo(archivo) {
    let im;
    try { im = await leerImagen(archivo); } catch (e) { estado(e.message, "error"); return false; }
    const k = Math.min(1, MAX_LADO / Math.max(im.naturalWidth, im.naturalHeight));
    E.ancho = Math.max(1, Math.round(im.naturalWidth * k));
    E.alto = Math.max(1, Math.round(im.naturalHeight * k));
    E.src = document.createElement("canvas");
    E.src.width = E.ancho; E.src.height = E.alto;
    const sx = E.src.getContext("2d", { willReadFrequently: true });
    sx.imageSmoothingQuality = "high";
    sx.drawImage(im, 0, 0, E.ancho, E.alto);
    E.srcData = sx.getImageData(0, 0, E.ancho, E.alto);
    E.comp = document.createElement("canvas");
    E.comp.width = E.ancho; E.comp.height = E.alto;
    E.compCtx = E.comp.getContext("2d");
    E.compData = E.compCtx.createImageData(E.ancho, E.alto);
    // si la imagen ya trae transparencia (foto procesada antes), se conserva
    E.alfa = new Uint8ClampedArray(E.ancho * E.alto);
    let transparente = false;
    for (let i = 0, j = 3; i < E.alfa.length; i++, j += 4) {
      E.alfa[i] = E.srcData.data[j];
      if (E.srcData.data[j] < 250) transparente = true;
    }
    E.conf = null;
    E.deshacer = [];
    q("foto-deshacer").disabled = true;
    q("foto-umbral").disabled = true;
    recomponer();
    prepararMarco();
    encuadrar();
    if (transparente) {
      estado("La foto ya tiene el fondo quitado. Puede ajustar el encuadre o corregir con el pincel.", "ok");
    } else {
      estado("");
      quitarFondo(); // quitar el fondo automáticamente al cargar
    }
    return true;
  }

  function exportar() {
    const caja = cajaFotoPt();
    const W = Math.round(caja.w / 72 * DPI_SALIDA), H = Math.round(caja.h / 72 * DPI_SALIDA);
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const x = c.getContext("2d"); // PNG transparente; el PDF pone fondo blanco debajo
    const s = W / E.marco.w;
    x.setTransform(s, 0, 0, s, -E.marco.x * s, -E.marco.y * s);
    x.imageSmoothingQuality = "high";
    x.drawImage(E.comp, E.vista.ox, E.vista.oy, E.ancho * E.vista.s, E.alto * E.vista.s);
    return { dataUrl: c.toDataURL("image/png"), ancho: W, alto: H };
  }

  function cerrar(usar) {
    const r = usar && E.comp ? exportar() : null;
    E.dlg.close();
    if (E.resolver) { const f = E.resolver; E.resolver = null; f(r); }
  }

  /* Marcado del diálogo (se agrega a la página que use el editor). */
  const MARCADO = `
<dialog id="dlg-foto" class="modal grande" aria-labelledby="foto-titulo">
    <div class="modal-cab">
      <h2 id="foto-titulo">Fotografía</h2>
      <span class="nota">Recuadro del documento: <span id="foto-medidas"></span></span>
    </div>
    <div class="foto-cuerpo">
      <div class="foto-lienzo">
        <canvas id="foto-canvas" width="760" height="600"></canvas>
        <p class="nota">Arrastre para mover · rueda del mouse para acercar o alejar.</p>
      </div>
      <div class="foto-controles">
        <p class="aviso-privacidad">La foto se procesa en este equipo. No se envía a ningún servicio externo.</p>
        <button type="button" class="btn sec" id="foto-quitar-fondo">Quitar fondo automáticamente</button>
        <div id="foto-estado" class="estado" role="status"></div>

        <label class="control">Sensibilidad del borde
          <input type="range" id="foto-umbral" min="10" max="90" value="50" disabled>
        </label>

        <fieldset class="herramientas">
          <legend>Herramienta</legend>
          <label><input type="radio" name="foto-herramienta" value="mover" checked> Mover</label>
          <label><input type="radio" name="foto-herramienta" value="borrar"> Borrar fondo</label>
          <label><input type="radio" name="foto-herramienta" value="restaurar"> Restaurar</label>
        </fieldset>
        <label class="control">Tamaño del pincel
          <input type="range" id="foto-pincel" min="4" max="90" value="24">
        </label>
        <div class="control fila">
          <span>Zoom</span>
          <button type="button" class="btn-icono" id="foto-zoom-menos" aria-label="Alejar">−</button>
          <input type="range" id="foto-zoom" min="0" max="100" value="30" aria-label="Zoom">
          <button type="button" class="btn-icono" id="foto-zoom-mas" aria-label="Acercar">+</button>
        </div>
        <div class="fila-botones">
          <button type="button" class="btn sec chico" id="foto-encuadrar">Encuadrar</button>
          <button type="button" class="btn sec chico" id="foto-deshacer" disabled>Deshacer</button>
          <button type="button" class="btn sec chico" id="foto-restaurar-todo">Sin recorte</button>
        </div>
        <label class="check"><input type="checkbox" id="foto-fondo-blanco" checked> Ver con fondo blanco (como en el PDF)</label>
        <div class="foto-final">
          <span class="nota">Resultado</span>
          <canvas id="foto-resultado" width="180" height="167"></canvas>
        </div>
        <div class="fila-botones">
          <button type="button" class="btn sec chico" id="foto-cambiar">Elegir otra foto</button>
          <button type="button" class="btn sec chico" id="foto-descargar">Descargar PNG</button>
        </div>
        <input type="file" id="foto-archivo" accept="image/jpeg,image/png,image/webp" hidden>
      </div>
    </div>
    <div class="modal-pie">
      <button type="button" class="btn sec" id="foto-cancelar">Cancelar</button>
      <button type="button" class="btn primario" id="foto-usar">Usar fotografía</button>
    </div>
  </dialog>`;

  let inicializado = false;
  function init() {
    if (inicializado) return;
    inicializado = true;
    if (!q("dlg-foto")) document.body.insertAdjacentHTML("beforeend", MARCADO);
    E.dlg = q("dlg-foto");
    E.cv = q("foto-canvas");
    E.ctx = E.cv.getContext("2d");
    conectarEventos();
    const caja = cajaFotoPt();
    const res = q("foto-resultado");
    res.width = 180; res.height = Math.round(180 * caja.h / caja.w);
    q("foto-medidas").textContent =
      `${(caja.w / 72 * 2.54).toFixed(2).replace(".", ",")} × ${(caja.h / 72 * 2.54).toFixed(2).replace(".", ",")} cm`;
  }

  /* Abre el editor. Si se pasa un archivo, lo carga; si no, reabre la edición anterior. */
  async function editar(archivo) {
    init();
    if (archivo) {
      E.dlg.showModal();
      const ok = await cargarArchivo(archivo);
      if (!ok && !E.comp) { /* sigue abierto para elegir otra */ }
    } else {
      if (!E.comp) return null;
      E.dlg.showModal();
      prepararMarco();
      dibujar();
    }
    return new Promise((ok) => { E.resolver = ok; });
  }

  function hayEdicion() { return !!E.comp; }
  function olvidar() { E.src = E.comp = E.srcData = E.compData = E.alfa = E.conf = null; E.deshacer = []; }

  window.Foto = { editar, hayEdicion, olvidar, Segmentador };
})();
