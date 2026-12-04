/* Área de dibujo de firmas. Funciona con mouse, pantalla táctil y tabletas
 * digitalizadoras (lápiz). Si el lápiz informa presión (Windows Ink), el grosor
 * del trazo varía con la presión; si no, el trazo es uniforme. */
(function () {
  "use strict";

  /* Recorta un canvas al área con trazos (píxeles no transparentes). */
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

  /* Notas de rendimiento y robustez (tabletas como Genius EasyPen):
   * - Solo se dibuja el tramo nuevo, una vez por cuadro de pantalla
   *   (requestAnimationFrame). Antes se redibujaba toda la firma en cada
   *   movimiento del lápiz y, con 100–200 eventos por segundo, el navegador se
   *   saturaba.
   * - El trazo se cierra si el lápiz se levanta aunque el controlador no envíe
   *   «pointerup» (movimiento sin botón, pérdida de captura, cambio de ventana).
   * - Se descartan puntos casi repetidos. */
  const DIST_MIN = 0.8; // px internos

  class LienzoFirma {
    /* opciones: { grosor, color, alTerminarTrazo(), alDetectarLapiz(conPresion) } */
    constructor(canvas, opciones = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.grosor = opciones.grosor || 3;
      this.color = opciones.color || "#0d1b3e";
      this.alTerminarTrazo = opciones.alTerminarTrazo || (() => {});
      this.alDetectarLapiz = opciones.alDetectarLapiz || (() => {});
      this.trazos = [];
      this.actual = null;
      this.dibujados = 0;   // puntos del trazo actual ya pintados
      this.cuadro = 0;      // requestAnimationFrame pendiente
      this.puntero = null;  // pointerId del trazo actual
      this.lapiz = null;    // null | "sin-presion" | "con-presion"
      this._conectar();
    }

    get vacio() { return this.trazos.length === 0; }

    _punto(ev) {
      const c = this.canvas, r = c.getBoundingClientRect();
      const conPresion = ev.pointerType === "pen" && ev.pressure > 0;
      return {
        x: (ev.clientX - r.left) * c.width / r.width,
        y: (ev.clientY - r.top) * c.height / r.height,
        p: conPresion ? ev.pressure : 0.5,
      };
    }

    _agregar(ev) {
      const pts = this.actual.puntos, pt = this._punto(ev), u = pts[pts.length - 1];
      if (u && Math.abs(pt.x - u.x) < DIST_MIN && Math.abs(pt.y - u.y) < DIST_MIN) return;
      pts.push(pt);
      // presión real: el lápiz informa valores distintos (algunos envían siempre 0,5)
      if (this.actual.lapiz && !this.actual.presion && Math.abs(pt.p - pts[0].p) > 0.02) this.actual.presion = true;
    }

    _programar() {
      if (this.cuadro) return;
      this.cuadro = requestAnimationFrame(() => {
        this.cuadro = 0;
        if (!this.actual) return;
        this._tramos(this.ctx, this.actual, Math.max(1, this.dibujados));
        this.dibujados = this.actual.puntos.length;
      });
    }

    _conectar() {
      const c = this.canvas;
      c.style.touchAction = "none";
      c.addEventListener("pointerdown", (ev) => {
        if (ev.pointerType === "mouse" && ev.button !== 0) return;
        if (this.actual) this._terminar(); // trazo anterior que quedó abierto
        try { c.setPointerCapture(ev.pointerId); } catch (e) { /* algunos controladores no lo permiten */ }
        this.puntero = ev.pointerId;
        this.actual = { puntos: [], grosor: this.grosor * 2, color: this.color, lapiz: ev.pointerType === "pen", presion: false };
        this._agregar(ev);
        this.dibujados = 0;
        this._punto0(this.actual);
        ev.preventDefault();
      });
      c.addEventListener("pointermove", (ev) => {
        if (!this.actual || ev.pointerId !== this.puntero) return;
        // el lápiz ya no toca la tableta aunque no llegó «pointerup»
        if ((ev.buttons & 1) === 0 || (ev.pointerType === "pen" && ev.pressure === 0)) { this._terminar(); return; }
        const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
        (evs.length ? evs : [ev]).forEach((e) => this._agregar(e));
        this._programar();
      });
      const fin = (ev) => { if (this.actual && (!ev || ev.pointerId === undefined || ev.pointerId === this.puntero)) this._terminar(); };
      c.addEventListener("pointerup", fin);
      c.addEventListener("pointercancel", fin);
      c.addEventListener("lostpointercapture", fin);
      window.addEventListener("blur", () => fin());
      document.addEventListener("visibilitychange", () => { if (document.hidden) fin(); });
      c.addEventListener("contextmenu", (ev) => ev.preventDefault()); // botón lateral del lápiz
    }

    _terminar() {
      const t = this.actual;
      if (!t) return;
      this.actual = null;
      if (this.cuadro) { cancelAnimationFrame(this.cuadro); this.cuadro = 0; }
      try { if (this.puntero !== null && this.canvas.hasPointerCapture(this.puntero)) this.canvas.releasePointerCapture(this.puntero); } catch (e) { /* nada */ }
      this.puntero = null;
      if (t.lapiz) {
        const nuevo = t.presion ? "con-presion" : (this.lapiz || "sin-presion");
        if (nuevo !== this.lapiz) { this.lapiz = nuevo; this.alDetectarLapiz(nuevo === "con-presion"); }
      }
      this.trazos.push(t);
      this.redibujar(); // una sola vez por trazo, para que quede uniforme
      this.alTerminarTrazo();
    }

    _ancho(t, pr) { return t.presion ? t.grosor * (0.25 + 1.1 * pr) : t.grosor; }

    _punto0(t) {
      const x = this.ctx, p = t.puntos[0];
      x.fillStyle = t.color;
      x.beginPath(); x.arc(p.x, p.y, this._ancho(t, p.p) / 2, 0, Math.PI * 2); x.fill();
    }

    /* Dibuja los tramos del trazo desde el punto 'desde' (curvas por puntos medios). */
    _tramos(x, t, desde) {
      const p = t.puntos;
      if (p.length < 2) return;
      x.strokeStyle = t.color;
      x.lineCap = "round"; x.lineJoin = "round";
      const medio = (i) => (i <= 0 ? p[0] : { x: (p[i - 1].x + p[i].x) / 2, y: (p[i - 1].y + p[i].y) / 2 });
      for (let i = Math.max(1, desde); i < p.length; i++) {
        const ini = medio(i - 1), fin = medio(i);
        x.lineWidth = this._ancho(t, (p[i - 1].p + p[i].p) / 2);
        x.beginPath();
        x.moveTo(ini.x, ini.y);
        x.quadraticCurveTo(p[i - 1].x, p[i - 1].y, fin.x, fin.y);
        x.stroke();
      }
      // último tramo hasta el punto final
      const u = p[p.length - 1], m = medio(p.length - 1);
      x.lineWidth = this._ancho(t, u.p);
      x.beginPath(); x.moveTo(m.x, m.y); x.lineTo(u.x, u.y); x.stroke();
    }

    _dibujarTrazo(x, t) {
      const p = t.puntos;
      if (p.length === 1) {
        x.fillStyle = t.color;
        x.beginPath(); x.arc(p[0].x, p[0].y, this._ancho(t, p[0].p) / 2, 0, Math.PI * 2); x.fill();
        return;
      }
      this._tramos(x, t, 1);
    }

    redibujar() {
      const x = this.ctx;
      x.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.trazos.forEach((t) => this._dibujarTrazo(x, t));
      if (this.actual) { this._dibujarTrazo(x, this.actual); this.dibujados = this.actual.puntos.length; }
    }

    borrar() { this._cancelar(); this.trazos = []; this.redibujar(); }
    deshacer() { this._cancelar(); this.trazos.pop(); this.redibujar(); }
    ponerColor(c) { this.color = c; this.trazos.forEach((t) => { t.color = c; }); this.redibujar(); }
    ponerGrosor(g) { this.grosor = g; }
    _cancelar() {
      if (this.cuadro) { cancelAnimationFrame(this.cuadro); this.cuadro = 0; }
      this.actual = null; this.puntero = null;
    }

    /* Canvas con los trazos (sin recortar), del tamaño interno del área. */
    canvasTrazos() {
      if (this.vacio) return null;
      const c = document.createElement("canvas");
      c.width = this.canvas.width; c.height = this.canvas.height;
      const x = c.getContext("2d");
      this.trazos.forEach((t) => this._dibujarTrazo(x, t));
      return c;
    }

    /* PNG transparente recortado a la firma: { dataUrl, ancho, alto } o null. */
    exportar() {
      const c = this.canvasTrazos();
      const r = c ? recortarTransparente(c) : null;
      return r ? { dataUrl: r.toDataURL("image/png"), ancho: r.width, alto: r.height } : null;
    }
  }

  window.LienzoFirma = LienzoFirma;
  window.recortarTransparente = recortarTransparente;
})();
