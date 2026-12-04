/* Construye la lista de operaciones de dibujo del documento a partir del
 * estado del formulario. La MISMA lista se usa para la vista previa (canvas)
 * y para el PDF (pdf-lib), así lo que se ve es lo que se imprime.
 * Coordenadas en puntos PDF con origen arriba a la izquierda. */
(function () {
  "use strict";

  const TAM_MIN = 5;           // tamaño mínimo de letra (pt)
  const INTERLINEA = 1.18;
  const INTERLINEA_2L = 1.06;
  const COLOR_TEXTO = [0.07, 0.07, 0.07];
  const TIPOS_DOC = { CC: "CC", CE: "CE", TI: "TI", PA: "PA", PPT: "PPT", PEP: "PEP" };

  /* ---------- medición de texto con la misma fuente del PDF ---------- */
  let ctxMedida = null;
  function medir(texto, tam) {
    if (!ctxMedida) ctxMedida = document.createElement("canvas").getContext("2d");
    ctxMedida.font = `100px Carlito, Calibri, sans-serif`;
    return ctxMedida.measureText(texto).width * tam / 100;
  }

  function campos() {
    const lista = [];
    window.CAMPOS.sections.forEach((s) => s.fields.forEach((f) => lista.push(f)));
    return lista;
  }
  const porId = {};
  function campo(id) {
    if (!Object.keys(porId).length) campos().forEach((f) => { porId[f.id] = f; });
    return porId[id];
  }

  /* Texto que se imprime para un campo. */
  function textoImpreso(f, valor) {
    const v = (valor || "").toString().trim();
    if (!v) return "";
    if (f.type === "id_document") {
      const [tipo, num] = v.split("|");
      if (!num) return "";
      return `${TIPOS_DOC[tipo] || tipo} ${num}`.trim();
    }
    return v.replace(/\s+/g, " ");
  }

  /* Ajuste en una línea: reduce la letra hasta que quepa (mínimo TAM_MIN). */
  function ajustarLinea(texto, ancho, tamBase) {
    if (!texto) return { tam: tamBase, cabe: true, reducido: false };
    const w = medir(texto, tamBase);
    if (w <= ancho) return { tam: tamBase, cabe: true, reducido: false };
    const tam = Math.floor((tamBase * ancho / w) * 10) / 10;
    if (tam >= TAM_MIN) return { tam, cabe: true, reducido: true };
    return { tam: TAM_MIN, cabe: false, reducido: true };
  }

  /* Si no cabe en una línea, intenta dos líneas dentro de la misma celda,
   * partiendo preferiblemente después de "@", ".", "-", "_" o un espacio. */
  const TAM_MIN_2L = 4.2;
  function dosLineas(texto, ancho, alto, tamBase) {
    const maxTam = Math.min(tamBase, (alto - 0.4) / (2 * INTERLINEA_2L));
    const cortesBuenos = [];
    for (let i = 1; i < texto.length; i++) {
      const prev = texto[i - 1], ch = texto[i];
      if (" @.-_/,".includes(prev) || ch === "@" || ch === " ") cortesBuenos.push(i);
    }
    const todos = Array.from({ length: texto.length - 1 }, (_, i) => i + 1);
    const arroba = texto.indexOf("@") > 0 ? [texto.indexOf("@")] : [];
    for (let tam = Math.floor(maxTam * 10) / 10; tam >= TAM_MIN_2L - 0.001; tam -= 0.1) {
      for (const cortes of [arroba, cortesBuenos, todos]) {
        let mejor = null;
        for (const i of cortes) {
          const a = texto.slice(0, i).trimEnd(), b = texto.slice(i).trimStart();
          const wa = medir(a, tam), wb = medir(b, tam);
          if (wa <= ancho && wb <= ancho) {
            const peor = Math.max(wa, wb);
            if (!mejor || peor < mejor.peor) mejor = { peor, lineas: [a, b] };
          }
        }
        if (mejor) return { tam: Math.round(tam * 10) / 10, lineas: mejor.lineas };
      }
    }
    return null;
  }

  /* Ajuste de un campo de una línea en su celda: primero reduce la letra;
   * si ni así cabe, lo escribe en dos líneas dentro de la celda. */
  function ajustarInline(g, texto) {
    const a = ajustarLinea(texto, g.x1 - g.x0, g.font_size);
    if (a.cabe || g.cell_top === undefined) return a;
    const d = dosLineas(texto, g.x1 - g.x0, g.cell_bottom - g.cell_top, g.font_size);
    if (d) return { tam: d.tam, cabe: true, reducido: true, lineas: d.lineas };
    return a;
  }

  function partirLineas(texto, ancho, tam) {
    const lineas = [];
    texto.split(/\r?\n/).forEach((parrafo) => {
      const palabras = parrafo.split(/\s+/).filter(Boolean);
      if (!palabras.length) { lineas.push(""); return; }
      let actual = "";
      palabras.forEach((p) => {
        const prueba = actual ? actual + " " + p : p;
        if (medir(prueba, tam) <= ancho || !actual) {
          // una palabra más larga que el ancho se corta por caracteres
          if (!actual && medir(p, tam) > ancho) {
            let trozo = "";
            for (const ch of p) {
              if (medir(trozo + ch, tam) > ancho && trozo) { lineas.push(trozo); trozo = ch; } else trozo += ch;
            }
            actual = trozo;
          } else actual = prueba;
        } else { lineas.push(actual); actual = p; }
      });
      lineas.push(actual);
    });
    while (lineas.length && lineas[lineas.length - 1] === "") lineas.pop();
    return lineas;
  }

  /* Ajuste en un área de varias líneas. */
  function ajustarCaja(texto, rect, tamBase) {
    const ancho = rect[2] - rect[0], alto = rect[3] - rect[1];
    if (!texto.trim()) return { tam: tamBase, lineas: [], cabe: true, reducido: false };
    for (let tam = tamBase; tam >= TAM_MIN - 0.001; tam -= 0.2) {
      const lineas = partirLineas(texto, ancho, tam);
      if (lineas.length * tam * INTERLINEA <= alto + 0.5) {
        return { tam: Math.round(tam * 10) / 10, lineas, cabe: true, reducido: tam < tamBase };
      }
    }
    return { tam: TAM_MIN, lineas: partirLineas(texto, ancho, TAM_MIN), cabe: false, reducido: true };
  }

  /* Informe de ajuste para la interfaz ("cabe", "se reduce", "no cabe"). */
  function informeAjuste(f, valor) {
    const g = f.geometry;
    const txt = textoImpreso(f, valor);
    if (!txt) return null;
    if (g.kind === "inline") return ajustarInline(g, txt);
    if (g.kind === "underline") return ajustarLinea(txt, g.x1 - g.x0, g.font_size);
    if (g.kind === "box") return ajustarCaja(String(valor), g.rect, g.font_size);
    return null;
  }

  /* Rectángulo final de una firma, según ajustes del usuario. */
  function rectFirma(f, firma) {
    const R = f.geometry.rect;
    const rw = R[2] - R[0], rh = R[3] - R[1];
    const asp = firma.ancho / firma.alto;
    let w = rw, h = rw / asp;
    if (h > rh) { h = rh; w = rh * asp; }
    w *= firma.escala || 1; h *= firma.escala || 1;
    const alin = (f.sig_box && f.sig_box.align) || "center";
    let x = alin === "left" ? R[0] + 2 : R[0] + (rw - w) / 2;
    let y = R[1] + (rh - h) / 2;
    x += firma.dx || 0; y += firma.dy || 0;
    return [x, y, x + w, y + h];
  }

  /* ---------- construcción de operaciones ---------- */
  function construir(estado) {
    // ajustes de distribución de la plantilla (celdas ensanchadas), siempre primero
    const ops = (window.CAMPOS.ajustes || []).map((o) => ({ ...o }));
    const avisos = []; // campos que no caben
    campos().forEach((f) => {
      if (estado.deshabilitados && estado.deshabilitados.has(f.id)) return;
      const g = f.geometry;
      const valor = estado.valores[f.id];
      switch (g.kind) {
        case "inline":
        case "underline": {
          const txt = textoImpreso(f, valor);
          if (!txt) break;
          const a = g.kind === "inline" ? ajustarInline(g, txt) : ajustarLinea(txt, g.x1 - g.x0, g.font_size);
          if (!a.cabe) avisos.push(f);
          if (a.lineas) {
            // dos líneas centradas verticalmente en la celda
            const lh = a.tam * INTERLINEA_2L;
            const y1 = g.cell_top + (g.cell_bottom - g.cell_top - 2 * lh) / 2 + a.tam * 0.86;
            ops.push({ t: "text", s: a.lineas[0], x: g.x0, y: y1, tam: a.tam });
            ops.push({ t: "text", s: a.lineas[1], x: g.x0, y: y1 + lh, tam: a.tam });
          } else {
            ops.push({ t: "text", s: txt, x: g.x0, y: g.baseline, tam: a.tam });
          }
          break;
        }
        case "box": {
          const txt = (valor || "").toString();
          if (!txt.trim()) break;
          const a = ajustarCaja(txt, g.rect, g.font_size);
          if (!a.cabe) avisos.push(f);
          const lh = a.tam * INTERLINEA;
          a.lineas.forEach((l, i) => {
            if (l) ops.push({ t: "text", s: l, x: g.rect[0], y: g.rect[1] + a.tam * 0.92 + i * lh, tam: a.tam });
          });
          break;
        }
        case "checkboxes": {
          const box = valor && g.boxes[valor];
          if (box) ops.push({ t: "x", box });
          break;
        }
        case "photo": {
          if (!estado.foto) break;
          const r = g.placeholder_rect;
          const borde = 0.45;
          const inner = [r[0] + borde, r[1] + borde, r[2] - borde, r[3] - borde];
          ops.push({ t: "fill", rect: inner, color: [1, 1, 1] });
          ops.push({ t: "img", clave: "foto", src: estado.foto.dataUrl, rect: inner });
          break;
        }
        case "signature": {
          const firma = estado.firmas && estado.firmas[f.id];
          if (!firma) break;
          ops.push({ t: "img", clave: f.id, src: firma.dataUrl, rect: rectFirma(f, firma) });
          break;
        }
        default: break;
      }
    });
    return { ops, avisos };
  }

  /* ---------- dibujo en canvas (vista previa) ---------- */
  const cacheImg = new Map();
  function imagen(src, alCargar) {
    let im = cacheImg.get(src);
    if (!im) {
      im = new Image();
      im.onload = () => alCargar && alCargar();
      im.src = src;
      cacheImg.set(src, im);
      if (cacheImg.size > 30) cacheImg.delete(cacheImg.keys().next().value);
    }
    return im.complete && im.naturalWidth ? im : null;
  }

  function dibujarCanvas(ctx, escala, ops, fondo, redibujar) {
    const W = window.CAMPOS.page_size[0], H = window.CAMPOS.page_size[1];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    if (fondo) ctx.drawImage(fondo, 0, 0, W * escala, H * escala);
    ctx.scale(escala, escala);
    const col = `rgb(${COLOR_TEXTO.map((c) => Math.round(c * 255)).join(",")})`;
    ops.forEach((o) => {
      if (o.t === "text") {
        ctx.fillStyle = col;
        ctx.font = `${o.tam}px Carlito, Calibri, sans-serif`;
        ctx.textBaseline = "alphabetic";
        ctx.fillText(o.s, o.x, o.y);
      } else if (o.t === "x") {
        const [x0, y0, x1, y1] = o.box, m = 1.0;
        ctx.strokeStyle = col; ctx.lineWidth = 0.9; ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x0 + m, y0 + m); ctx.lineTo(x1 - m, y1 - m);
        ctx.moveTo(x1 - m, y0 + m); ctx.lineTo(x0 + m, y1 - m);
        ctx.stroke();
      } else if (o.t === "fill") {
        ctx.fillStyle = `rgb(${o.color.map((c) => Math.round(c * 255)).join(",")})`;
        ctx.fillRect(o.rect[0], o.rect[1], o.rect[2] - o.rect[0], o.rect[3] - o.rect[1]);
      } else if (o.t === "img") {
        const im = imagen(o.src, redibujar);
        if (im) ctx.drawImage(im, o.rect[0], o.rect[1], o.rect[2] - o.rect[0], o.rect[3] - o.rect[1]);
      } else if (o.t === "copiar" && fondo) {
        const e = window.PLANTILLA.vistaEscala, [x0, y0, x1, y1] = o.src;
        ctx.drawImage(fondo, x0 * e, y0 * e, (x1 - x0) * e, (y1 - y0) * e, o.dst[0], o.dst[1], x1 - x0, y1 - y0);
      }
    });
    ctx.restore();
  }

  /* Página base (plantilla + ajustes de distribución) a la resolución de la
   * imagen de vista previa. La usa el diálogo de firmas como fondo. */
  let base = null;
  function lienzoBase(fondo) {
    if (base) return base;
    if (!fondo || !fondo.complete || !fondo.naturalWidth) return null;
    const [W, H] = window.CAMPOS.page_size;
    const e = window.PLANTILLA.vistaEscala;
    const c = document.createElement("canvas");
    c.width = Math.round(W * e); c.height = Math.round(H * e);
    dibujarCanvas(c.getContext("2d"), e, (window.CAMPOS.ajustes || []), fondo, null);
    base = c;
    return base;
  }

  /* ---------- dibujo en el PDF ---------- */
  function dataUrlABytes(dataUrl) {
    const b64 = dataUrl.split(",")[1];
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  /* 'original' es otra copia de la plantilla, de donde se copian las etiquetas
   * reubicadas (así conservan su fuente exacta). */
  async function dibujarPdf(pdfDoc, page, fuente, ops, original) {
    const { rgb } = window.PDFLib;
    const H = page.getHeight();
    const color = rgb(...COLOR_TEXTO);
    const imgs = {};
    for (const o of ops) {
      if (o.t === "text") {
        page.drawText(o.s, { x: o.x, y: H - o.y, size: o.tam, font: fuente, color });
      } else if (o.t === "x") {
        const [x0, y0, x1, y1] = o.box, m = 1.0;
        const opt = { thickness: 0.9, color, lineCap: window.PDFLib.LineCapStyle.Round };
        page.drawLine({ start: { x: x0 + m, y: H - (y0 + m) }, end: { x: x1 - m, y: H - (y1 - m) }, ...opt });
        page.drawLine({ start: { x: x1 - m, y: H - (y0 + m) }, end: { x: x0 + m, y: H - (y1 - m) }, ...opt });
      } else if (o.t === "fill") {
        page.drawRectangle({ x: o.rect[0], y: H - o.rect[3], width: o.rect[2] - o.rect[0], height: o.rect[3] - o.rect[1], color: rgb(...o.color) });
      } else if (o.t === "img") {
        if (!imgs[o.src]) {
          const bytes = dataUrlABytes(o.src);
          imgs[o.src] = o.src.startsWith("data:image/png") ? await pdfDoc.embedPng(bytes) : await pdfDoc.embedJpg(bytes);
        }
        page.drawImage(imgs[o.src], { x: o.rect[0], y: H - o.rect[3], width: o.rect[2] - o.rect[0], height: o.rect[3] - o.rect[1] });
      } else if (o.t === "copiar") {
        const [x0, y0, x1, y1] = o.src;
        const trozo = await pdfDoc.embedPage(original, { left: x0, bottom: H - y1, right: x1, top: H - y0 });
        page.drawPage(trozo, { x: o.dst[0], y: H - (o.dst[1] + (y1 - y0)), width: x1 - x0, height: y1 - y0 });
      }
    }
  }

  window.Documento = {
    campos, campo, construir, dibujarCanvas, dibujarPdf, lienzoBase, informeAjuste, textoImpreso,
    ajustarLinea, ajustarInline, ajustarCaja, partirLineas, rectFirma, dataUrlABytes, medir, TAM_MIN,
  };
})();
