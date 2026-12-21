// Códigos SKU automáticos de 2 caracteres (Deploy D — Item 0) — espelho TS PURO do banco.
// Fonte única de sequência, validação e detecção de conflito:
//   codigoSku2PorIndice ⇄ public._sku_codigo2_por_indice(integer)
//   proximoCodigoSku2   ⇄ public._sku_proximo_codigo2(text[])
// Anti-drift: `tests/integration/codigos-sku-auto-2chars.test.ts` compara TS ⇄ SQL.
//
// Sequência de 2 caracteres (exatamente 1.296 combinações por loja — NÃO pula o zero):
//   Faixa 1 (100): 00..99  (índices    0..99)
//   Faixa 2 (260): A0..Z9  (índices  100..359)
//   Faixa 3 (676): AA..ZZ  (índices  360..1035)
//   Faixa 4 (260): 0A..9Z  (índices 1036..1295)
import { normalizarSigla } from "@/lib/sku-montar";

export const SKU_CODIGO2_TOTAL = 1296;
export const SKU_CODIGO2_MAX = 2;

export type OrigemCodigoSku = "empresas" | "cores_apelido" | "cores";

export const PREFIXO_CODIGO_SKU_DUPLICADO = "codigo_sku_duplicado:";
export const PREFIXO_CODIGO_SKU_TAM_MAX = "codigo_sku_tam_max:";
export const PREFIXO_CODIGO_SKU_ESGOTADO = "codigo_sku_esgotado:";

export const MSG_CODIGO_SKU_TAM_MAX =
  "O código SKU deve ter no máximo 2 caracteres (letras e números).";
export const MSG_CODIGO_SKU_ESGOTADO =
  "Todos os 1.296 códigos SKU automáticos de 2 caracteres desta loja já estão em uso.";

/** Código de 2 caracteres no índice `i` (`0..1295`), ou `null` fora da faixa. Espelha `public._sku_codigo2_por_indice(int)`. */
export function codigoSku2PorIndice(i: number): string | null {
  if (!Number.isInteger(i) || i < 0 || i >= SKU_CODIGO2_TOTAL) return null;
  if (i < 100) {
    return String.fromCharCode(48 + Math.floor(i / 10), 48 + (i % 10));
  }
  if (i < 360) {
    const k = i - 100;
    return String.fromCharCode(65 + Math.floor(k / 10), 48 + (k % 10));
  }
  if (i < 1036) {
    const k = i - 360;
    return String.fromCharCode(65 + Math.floor(k / 26), 65 + (k % 26));
  }
  const k = i - 1036;
  return String.fromCharCode(48 + Math.floor(k / 26), 65 + (k % 26));
}

/** Lista completa dos 1.296 códigos na ordem oficial (`00..99` → `A0..Z9` → `AA..ZZ` → `0A..9Z`). */
export function gerarSequenciaCodigoSku2(): string[] {
  const out: string[] = [];
  for (let i = 0; i < SKU_CODIGO2_TOTAL; i++) {
    out.push(codigoSku2PorIndice(i)!);
  }
  return out;
}

/** Próximo código livre de 2 caracteres pulando todos os já usados (normalizados), ou `null` se todos os 1.296 estiverem ocupados. Espelha `public._sku_proximo_codigo2(text[])`. */
export function proximoCodigoSku2(usados: Iterable<string | null | undefined>): string | null {
  const ocupados = new Set<string>();
  for (const u of usados) {
    const norm = normalizarSigla(u);
    if (norm) ocupados.add(norm);
  }
  for (let i = 0; i < SKU_CODIGO2_TOTAL; i++) {
    const cod = codigoSku2PorIndice(i)!;
    if (!ocupados.has(cod)) return cod;
  }
  return null;
}

/** Normaliza via `normalizarSigla` e exige comprimento `<= 2` caracteres (para Fornecedor e Cor apelido). Vazio → `{ ok: true, normalizado: null }`. */
export function validarCodigoSku2(
  valor: string | null | undefined,
): { ok: true; normalizado: string | null } | { ok: false; erro: string } {
  const normalizado = normalizarSigla(valor);
  if (normalizado && [...normalizado].length > SKU_CODIGO2_MAX) {
    return { ok: false, erro: MSG_CODIGO_SKU_TAM_MAX };
  }
  return { ok: true, normalizado };
}

/** Retorna o primeiro item da loja que já usa o mesmo código (normalizado), ignorando `ignorarId`, ou `null`. */
export function encontrarConflitoCodigoSku<T extends { id: string; sigla_sku?: string | null }>(
  itens: Iterable<T>,
  codigo: string | null | undefined,
  ignorarId?: string | null,
): T | null {
  const norm = normalizarSigla(codigo);
  if (!norm) return null;
  for (const item of itens) {
    if (ignorarId && item.id === ignorarId) continue;
    if (normalizarSigla(item.sigla_sku) === norm) return item;
  }
  return null;
}

/** Mensagem amigável de conflito mostrando o código e quem já o utiliza na loja. */
export function textoCodigoSkuDuplicado(
  codigo: string,
  nomeDono?: string | null,
  origem?: OrigemCodigoSku | null,
): string {
  const cod = codigo.trim();
  const dono = (nomeDono ?? "").trim();
  if (!dono) {
    return `O código "${cod}" já está em uso por outro registro desta loja.`;
  }
  if (origem === "cores_apelido") {
    return `O código "${cod}" já está em uso na cor apelido "${dono}".`;
  }
  if (origem === "cores") {
    return `O código "${cod}" já está em uso na cor "${dono}".`;
  }
  return `O código "${cod}" já está em uso por "${dono}".`;
}

function parseOrigem(detalhe?: string | null): OrigemCodigoSku | null {
  const d = (detalhe ?? "").trim();
  if (d === "empresas" || d === "cores_apelido" || d === "cores") return d;
  return null;
}

/** Traduz recusas `P0001` dos gatilhos de código SKU (`codigo_sku_duplicado:`, `codigo_sku_tam_max:`, `codigo_sku_esgotado:`) para PT-BR. */
export function mensagemCodigoSku(
  code: string,
  msg: string,
  detalhe?: string | null,
): string | null {
  if (code !== "P0001") return null;
  const t = (msg ?? "").trim();
  if (t.startsWith(PREFIXO_CODIGO_SKU_TAM_MAX)) return MSG_CODIGO_SKU_TAM_MAX;
  if (t.startsWith(PREFIXO_CODIGO_SKU_ESGOTADO)) return MSG_CODIGO_SKU_ESGOTADO;
  if (t.startsWith(PREFIXO_CODIGO_SKU_DUPLICADO)) {
    const corpo = t.slice(PREFIXO_CODIGO_SKU_DUPLICADO.length).trim();
    const [codRaw = "", ...resto] = corpo.split("|");
    const cod = codRaw.trim();
    const dono = resto.join("|").trim();
    return textoCodigoSkuDuplicado(cod, dono || null, parseOrigem(detalhe));
  }
  return null;
}
