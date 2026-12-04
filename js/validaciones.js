/* Validaciones de los campos. Cada validador recibe el texto y devuelve
 * { ok: boolean, msg?: string, aviso?: string, valor?: string(normalizado) }. */
(function () {
  "use strict";

  const LETRAS = "A-Za-zÁÉÍÓÚÜÑáéíóúüñ";

  function fechaDesdeTexto(txt) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((txt || "").trim());
    if (!m) return null;
    const d = +m[1], mo = +m[2], a = +m[3];
    const f = new Date(a, mo - 1, d);
    if (f.getFullYear() !== a || f.getMonth() !== mo - 1 || f.getDate() !== d) return null;
    return f;
  }

  function fechaATexto(f) {
    const dd = String(f.getDate()).padStart(2, "0");
    const mm = String(f.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${f.getFullYear()}`;
  }

  function calcularEdad(nacimiento, referencia) {
    let e = referencia.getFullYear() - nacimiento.getFullYear();
    const m = referencia.getMonth() - nacimiento.getMonth();
    if (m < 0 || (m === 0 && referencia.getDate() < nacimiento.getDate())) e--;
    return e;
  }

  /* Suma meses a una fecha; si el día no existe en el mes destino, usa el último día. */
  function sumarMeses(f, n) {
    const a = f.getFullYear(), m = f.getMonth() + n;
    const ultimo = new Date(a, m + 1, 0).getDate();
    return new Date(a, m, Math.min(f.getDate(), ultimo));
  }

  /* Edad exacta en años, meses y días entre el nacimiento y la fecha de referencia. */
  function edadDetallada(nacimiento, referencia) {
    if (referencia < nacimiento) return null;
    let meses = (referencia.getFullYear() - nacimiento.getFullYear()) * 12 + (referencia.getMonth() - nacimiento.getMonth());
    if (sumarMeses(nacimiento, meses) > referencia) meses--;
    const base = sumarMeses(nacimiento, meses);
    const dias = Math.round((new Date(referencia.getFullYear(), referencia.getMonth(), referencia.getDate()) - base) / 86400000);
    return { anios: Math.floor(meses / 12), meses: meses % 12, dias };
  }

  function formatearEdad(e) {
    const p = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
    return `${p(e.anios, "año", "años")}, ${p(e.meses, "mes", "meses")} y ${p(e.dias, "día", "días")}`;
  }

  /* Dígito de verificación del NIT (algoritmo DIAN). */
  function digitoVerificacionNIT(base) {
    const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
    const digitos = String(base).replace(/\D/g, "").split("").reverse();
    if (digitos.length > pesos.length) return null;
    let suma = 0;
    digitos.forEach((d, i) => { suma += Number(d) * pesos[i]; });
    const r = suma % 11;
    return r >= 2 ? 11 - r : r;
  }

  function formatearMiles(digitos) {
    return digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  const V = {
    alnum(v) {
      return /^[A-Za-z0-9ÑñÁÉÍÓÚáéíóú\-\/. ]+$/.test(v)
        ? { ok: true } : { ok: false, msg: "Use solo letras, números, guion, punto o barra." };
    },
    doc_numero(v) {
      return /^[A-Za-z0-9]+$/.test(v)
        ? { ok: true } : { ok: false, msg: "El número de documento admite solo letras y números, sin espacios ni puntos." };
    },
    doc_texto(v) {
      return /^[A-Za-z0-9 .\-]+$/.test(v)
        ? { ok: true } : { ok: false, msg: "Use letras, números, espacios, puntos o guiones." };
    },
    name(v) {
      return new RegExp(`^[${LETRAS}' .\\-]+$`).test(v)
        ? { ok: true } : { ok: false, msg: "Escriba solo letras (se permiten espacios, tildes, punto, guion y apóstrofo)." };
    },
    phone_co(v) {
      if (!/^\d{10}$/.test(v)) return { ok: false, msg: "El teléfono debe tener exactamente 10 dígitos." };
      if (!/^(3|60)/.test(v)) return { ok: true, aviso: "Los celulares empiezan por 3 y los fijos por 60. Revise el número." };
      return { ok: true };
    },
    email(v) {
      return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(v)
        ? { ok: true } : { ok: false, msg: "Correo no válido. Ejemplo: nombre@dominio.com" };
    },
    nit(v) {
      const limpio = v.replace(/[.\s]/g, "");
      const m = /^(\d{5,15})(?:-(\d))?$/.exec(limpio);
      if (!m) return { ok: false, msg: "NIT no válido. Formato: 900.123.456-7 (número y dígito de verificación)." };
      const dv = digitoVerificacionNIT(m[1]);
      if (dv === null) return { ok: false, msg: "NIT demasiado largo." };
      const normal = `${formatearMiles(m[1])}-${dv}`;
      if (m[2] === undefined) return { ok: true, valor: normal, aviso: `Se agregó el dígito de verificación: ${dv}.` };
      if (Number(m[2]) !== dv) return { ok: false, msg: `El dígito de verificación no corresponde. Para ${formatearMiles(m[1])} debería ser ${dv}.` };
      return { ok: true, valor: normal };
    },
    date(v) {
      const f = fechaDesdeTexto(v);
      return f ? { ok: true } : { ok: false, msg: "Fecha no válida. Use DD/MM/AAAA." };
    },
    /* Edad: «35 años, 8 meses y 18 días» (calculada) o solo los años («35»). */
    edad(v) {
      const m = /^(\d{1,3})(?:\s*años?)?(?:,?\s*(\d{1,2})\s*mes(?:es)?)?(?:,?\s*(?:y\s*)?(\d{1,2})\s*d[ií]as?)?$/i.exec(v.trim());
      if (!m) return { ok: false, msg: "Escriba la edad en números, por ejemplo «35» o «35 años, 8 meses y 18 días»." };
      if (Number(m[1]) > 120) return { ok: false, msg: "Revise la edad: supera 120 años." };
      if (m[2] !== undefined && Number(m[2]) > 11) return { ok: false, msg: "Los meses deben estar entre 0 y 11." };
      if (m[3] !== undefined && Number(m[3]) > 30) return { ok: false, msg: "Los días deben estar entre 0 y 30." };
      return { ok: true };
    },
    integer(v, campo) {
      if (!/^\d+$/.test(v)) return { ok: false, msg: "Escriba solo números." };
      const n = Number(v);
      if (campo && campo.min !== undefined && n < campo.min) return { ok: false, msg: `Mínimo ${campo.min}.` };
      if (campo && campo.max !== undefined && n > campo.max) return { ok: false, msg: `Máximo ${campo.max}.` };
      return { ok: true };
    },
  };

  /* Validación completa de un campo (texto ya leído del formulario). */
  function validarCampo(campo, valor, contexto) {
    const v = (valor || "").trim();
    if (!v) return { ok: true, vacio: true };
    let r = { ok: true };
    if (campo.type === "date") r = V.date(v);
    else if (campo.type === "integer") r = V.integer(v, campo);
    else if (campo.validator && V[campo.validator]) r = V[campo.validator](v, campo);
    if (!r.ok) return r;

    // reglas adicionales de fechas
    if (campo.type === "date") {
      const f = fechaDesdeTexto(v);
      const hoy = new Date(); hoy.setHours(23, 59, 59, 999);
      if (campo.id === "trab_fecha_nacimiento") {
        if (f > hoy) return { ok: false, msg: "La fecha de nacimiento no puede ser futura." };
        if (calcularEdad(f, new Date()) > 120) return { ok: false, msg: "Revise el año: la edad resultante supera 120 años." };
      }
      if (campo.id === "proximo_control" && contexto && contexto.fecha) {
        const ref = fechaDesdeTexto(contexto.fecha);
        if (ref && f < ref) return { ok: true, aviso: "El próximo control es anterior a la fecha del concepto." };
      }
    }
    return r;
  }

  window.Validaciones = {
    V, validarCampo, fechaDesdeTexto, fechaATexto, calcularEdad, edadDetallada, formatearEdad, digitoVerificacionNIT, formatearMiles,
  };
})();
