// Padrão único de nome de arquivo para TODO download/exportação do sistema (E6):
//   `<tipo>-AAAAMMDD-HHMM` (ou `<tipo>-AAAAMMDD-HHMM.<ext>` quando `ext` é informado)
// Data (`AAAAMMDD`) e hora (`HHMM`, 24h) sempre no fuso da loja (`STORE_TIMEZONE` por padrão),
// com zero-padding. Função 100% pura (sem DOM/rede).
import { STORE_TIMEZONE } from "@/lib/timezone";

/** Comprimento máximo padrão do segmento `<tipo>` para manter nomes limpos em qualquer sistema de arquivos. */
const MAX_TIPO_LEN = 80;

/**
 * Sanitiza um texto livre para segmento de nome de arquivo:
 * minúsculo, sem acento (NFD), espaços/caracteres especiais viram `-`, sem hífens duplicados nem nas pontas.
 * Devolve `""` se nada sobrar (o chamador decide o fallback).
 */
export function sanitizarTipoArquivo(texto: string | null | undefined, maxLen: number = MAX_TIPO_LEN): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
}

function extrairPartesDataHora(data: Date, timeZone: string): { dataStr: string; horaStr: string } {
  const formatar = (tz: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(data);

  let partes: Intl.DateTimeFormatPart[];
  try {
    partes = formatar(timeZone);
  } catch {
    try {
      partes = formatar(STORE_TIMEZONE);
    } catch {
      partes = formatar("UTC");
    }
  }

  const v = (t: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === t)?.value ?? "00";
  const ano = v("year").padStart(4, "0");
  const mes = v("month").padStart(2, "0");
  const dia = v("day").padStart(2, "0");
  const horaBruta = v("hour").padStart(2, "0");
  const hora = horaBruta === "24" ? "00" : horaBruta;
  const minuto = v("minute").padStart(2, "0");
  return { dataStr: `${ano}${mes}${dia}`, horaStr: `${hora}${minuto}` };
}

/**
 * Gera o nome padronizado de arquivo para downloads/exportações:
 *   `<tipo>-AAAAMMDD-HHMM` (sem `ext`) ou `<tipo>-AAAAMMDD-HHMM.<ext>` (com `ext`).
 *
 * - `tipo`: sanitizado para `[a-z0-9-]` (vazio/só símbolos → `"exportacao"`).
 * - `ext`: opcional; aceita com ou sem ponto inicial (`"xlsx"` ou `".xlsx"`).
 * - `agora`: instante do carimbo (default `new Date()`).
 * - `timeZone`: fuso IANA da loja (default `STORE_TIMEZONE`; valor inválido cai em `STORE_TIMEZONE`).
 */
export function nomeArquivoExport(
  tipo: string,
  ext?: string,
  agora: Date = new Date(),
  timeZone: string = STORE_TIMEZONE,
): string {
  const slug = sanitizarTipoArquivo(tipo) || "exportacao";
  const instante = agora instanceof Date && !Number.isNaN(agora.getTime()) ? agora : new Date();
  const tz = typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : STORE_TIMEZONE;
  const { dataStr, horaStr } = extrairPartesDataHora(instante, tz);
  const base = `${slug}-${dataStr}-${horaStr}`;
  const extLimpa = typeof ext === "string" ? ext.trim().replace(/^\.+/, "").toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  return extLimpa ? `${base}.${extLimpa}` : base;
}
