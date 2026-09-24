// Hora "hh:mm" (24 h) digitada em texto — par do DateField (que guarda a data em ISO yyyy-MM-dd). Puro/testável.
// Motivo do campo de texto: o <input type="time"> nativo segue o idioma do aparelho (AM/PM num celular em inglês).

/** Só dígitos, no máximo 4, com o ":" depois dos 2 primeiros ("123" → "12:3", "1234" → "12:34"). */
export function maskHora(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

/** "hh:mm" completo e válido (00:00 a 23:59). */
export function horaValida(hhmm: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  return !!m && Number(m[1]) <= 23 && Number(m[2]) <= 59;
}
