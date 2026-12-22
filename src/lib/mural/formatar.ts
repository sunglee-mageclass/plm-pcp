/**
 * Mural — formatação PURA do que a peça mostra (sem React, sem Supabase). Desenho § 5.3.
 *
 * Duas datas, dois jeitos (de propósito):
 *  • `diaMes` — data de calendário em TEXTO `AAAA-MM-DD` (`data_lancamento`, `data_lancamento_real`…): corta o texto. NUNCA `new Date()`: o dia andaria com o fuso.
 *  • `diaMesLocal` — instante `timestamptz` CRU (`lacrado_em`): lê o dia em HORA LOCAL (`new Date(iso)` + getters locais). NUNCA `.slice(0, 10)`: o dia sairia no
 *    fuso do banco (um lacre às 22h30 de São Paulo viraria o dia seguinte).
 * O painel da peça (Task 6) usa as mesmas duas regras com o ano: `dataBrTexto` (`dd/mm/aaaa`, colunas `date`) e `dataBrLocal` (`dd/mm/aaaa`, `lacrado_em`).
 */
import type { FontesFoto } from "@/lib/foto-principal";

const DATA_TEXTO = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/;
const dois = (n: number): string => String(n).padStart(2, "0");

/** `AAAA-MM-DD` → `dd/mm`; vazio, nulo ou torto → null. */
export function diaMes(data: string | null | undefined): string | null {
  const m = DATA_TEXTO.exec((data ?? "").trim());
  if (!m) return null;
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return `${m[3]}/${m[2]}`;
}

/** `timestamptz` → `dd/mm` no fuso LOCAL de quem olha; vazio, nulo ou torto → null. */
export function diaMesLocal(instante: string | null | undefined): string | null {
  const t = (instante ?? "").trim();
  if (!t) return null;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`;
}

/** `AAAA-MM-DD` → `dd/mm/aaaa` (corta o texto, NUNCA `new Date()`: o dia andaria com o fuso); vazio, nulo ou torto → null. Para as colunas `date` (desenho técnico, aprovação, piloto 1, lançamento). */
export function dataBrTexto(data: string | null | undefined): string | null {
  const m = DATA_TEXTO.exec((data ?? "").trim());
  if (!m) return null;
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/** `timestamptz` → `dd/mm/aaaa` no fuso LOCAL de quem olha (o painel da peça mostra o lacre assim); vazio, nulo ou torto → null. */
export function dataBrLocal(instante: string | null | undefined): string | null {
  const t = (instante ?? "").trim();
  if (!t) return null;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** `timestamptz` → `dd/mm/aaaa hh:mm` no fuso LOCAL de quem olha (o painel mostra assim quando o pedido de troca foi feito); vazio, nulo ou torto → null. */
export function dataHoraBrLocal(instante: string | null | undefined): string | null {
  const dia = dataBrLocal(instante);
  if (!dia) return null;
  const d = new Date((instante ?? "").trim());
  return `${dia} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
}

export type RotuloFonteFoto = "modelo" | "croqui" | "desenho técnico" | "referência";

const aparado = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const naLista = (lista: unknown, path: string): boolean => Array.isArray(lista) && lista.some((p) => aparado(p) === path);

/**
 * De qual das 4 colunas veio o caminho que o `useFotoUrl` escolheu — só para o RÓTULO discreto da peça. Não escolhe foto: compara o caminho já escolhido com cada
 * coluna, na ordem da hierarquia (o mesmo arquivo em duas colunas leva o rótulo da posição mais alta). Sem caminho ou caminho de fora = null.
 */
export function rotuloDaFonteFoto(path: string | null | undefined, fontes: FontesFoto): RotuloFonteFoto | null {
  const alvo = aparado(path);
  if (!alvo) return null;
  if (naLista(fontes.fotos_modelo, alvo)) return "modelo";
  if (aparado(fontes.croqui_url) === alvo) return "croqui";
  if (aparado(fontes.desenho_tecnico_url) === alvo) return "desenho técnico";
  if (naLista(fontes.fotos_referencia, alvo)) return "referência";
  return null;
}
