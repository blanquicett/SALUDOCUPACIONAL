/* Generación del PDF diligenciado con pdf-lib.
 * La plantilla vive en memoria (js/datos-plantilla.js); se carga una copia en
 * cada generación y el resultado se guarda como un archivo NUEVO. */
(function () {
  "use strict";

  function base64ABytes(b64) {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  let bytesPlantilla = null;
  let bytesFuente = null;

  function plantillaBytes() {
    if (!bytesPlantilla) bytesPlantilla = base64ABytes(window.PLANTILLA.pdf);
    return bytesPlantilla.slice(); // copia: el original en memoria nunca se toca
  }
  function fuenteBytes() {
    if (!bytesFuente) bytesFuente = base64ABytes(window.FUENTE_B64);
    return bytesFuente;
  }

  async function sha256Hex(bytes) {
    if (!(window.crypto && crypto.subtle)) return null;
    const h = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  /* Comprueba que la plantilla incluida es la original. */
  async function verificarPlantilla() {
    const h = await sha256Hex(plantillaBytes());
    if (h === null) return { ok: true, verificado: false };
    return { ok: h === window.PLANTILLA.sha256 && h === window.CAMPOS.template_sha256, verificado: true, hash: h };
  }

  async function generar(estado, metadatos) {
    const { PDFDocument } = window.PDFLib;
    const pdfDoc = await PDFDocument.load(plantillaBytes());
    pdfDoc.registerFontkit(window.fontkit);
    // subset:false — el subconjunto de fontkit pierde glifos con esta fuente
    const fuente = await pdfDoc.embedFont(fuenteBytes(), { subset: false, features: { liga: false, clig: false, dlig: false } });
    const page = pdfDoc.getPage(0);
    const original = (await PDFDocument.load(plantillaBytes())).getPage(0);
    const { ops } = window.Documento.construir(estado);
    await window.Documento.dibujarPdf(pdfDoc, page, fuente, ops, original);
    pdfDoc.setTitle(metadatos.titulo || "Concepto médico ocupacional");
    pdfDoc.setSubject("Concepto médico ocupacional — San Sebastián IPS S.A.S.");
    pdfDoc.setCreator("Diligenciador de Concepto Médico Ocupacional");
    pdfDoc.setProducer("pdf-lib");
    pdfDoc.setCreationDate(new Date());
    pdfDoc.setModificationDate(new Date());
    return pdfDoc.save();
  }

  /* Guarda el archivo. En Chrome/Edge permite elegir nombre y carpeta;
   * en otros navegadores lo descarga con el nombre indicado. */
  async function guardarArchivo(bytes, nombre) {
    const blob = new Blob([bytes], { type: "application/pdf" });
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({
          suggestedName: nombre,
          types: [{ description: "Documento PDF", accept: { "application/pdf": [".pdf"] } }],
        });
        const w = await h.createWritable();
        await w.write(blob);
        await w.close();
        return { ok: true, nombre: h.name, modo: "selector" };
      } catch (e) {
        if (e && e.name === "AbortError") return { ok: false, cancelado: true };
        console.warn("Selector de archivos no disponible, se usa descarga:", e);
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return { ok: true, nombre, modo: "descarga" };
  }

  window.GeneradorPDF = { generar, guardarArchivo, verificarPlantilla, base64ABytes, sha256Hex };
})();
