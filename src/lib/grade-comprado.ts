// E2 (grade do Produto Acabado/Importado <-> card do Planejamento em mão dupla, Deploy E parte d) — a REGRA PURA da tela (sem React, sem supabase).
//
// A grade de um produto COMPRADO (revenda ou importado) tem um DONO por vez (o servidor decide em `_grade_comprado_dono`):
//   - `oc`    o produto tem item de OC encomendado: a OC manda na grade, produto e card só leem (texto "Ajuste pela OC nº X.");
//   - `real`  o item foi recebido (ou o Controle de Qualidade do card foi confirmado): existe a grade real e a planejada não muda mais;
//   - `livre` ninguém mais manda: produto e card se espelham a cada Salvar.
// A proporção por cor tem a MESMA regra do banco (`_grade_comprado_confere`): linha de uma cor = `_pa_grade_variante(grupo, proporção, soma)`,
// isto é, Acessórios → {UN: soma}; senão maior resto sobre os pesos POSITIVOS da proporção. A tela usa estas funções para marcar a cor fora da
// proporção e sugerir a linha certa ANTES de salvar; o servidor confere de novo (a paridade TS × SQL é testada em
// tests/integration/e2-grade-ts-sql.test.ts — 200 casos contra a função do banco).
//
// ⚠️ Mudou uma destas regras: o SQL (`_grade_comprado_canon`, `_grade_comprado_prop_canon`, `_grade_comprado_confere`) muda junto, e o teste de paridade confere.

import { splitMaiorResto } from "@/lib/produto-acabado";
import type { OcProdutoInfo } from "@/lib/oc-produto-vinculo";

// ── Textos (os do brief, letra por letra) ───────────────────────────────────────────────────────────────────────────

export const TEXTO_GRADE_REAL_EXISTE = "Este produto já foi recebido: a grade planejada não muda mais.";
export const TEXTO_VERIFIQUE_PROPORCAO = "Verifique a proporção.";
export const TEXTO_OC_DIFERE_CUSTO_FECHADO =
  "O custo deste produto está fechado: a mudança na OC não chegou ao produto nem ao card. Ela passa a valer quando o custo for reaberto.";
export const TEXTO_SEM_PROPORCAO = "Defina a proporção no produto antes de preencher a grade.";
export const TEXTO_EXPLOSAO_DIFERE_CARD = "A grade planejada desta Explosão está diferente do card. Salve para atualizar.";

/**
 * "Ajuste pela OC nº BELDIV-00123." Sem número (OC sem número, ou número que o banco mandou com '?' no lugar de um acento) = "Ajuste pela OC.":
 * melhor sem número do que com um número truncado.
 */
export function textoAvisoGradePelaOc(numero: string | null | undefined): string {
  const n = (numero ?? "").trim();
  return n && !n.includes("?") ? `Ajuste pela OC nº ${n}.` : "Ajuste pela OC.";
}

// ── Quem manda na grade ──────────────────────────────────────────────────────────────────────────────────────────────

export type DonoGrade = { estado: "real" | "oc" | "livre"; ocNumero: string | null; custoFechado: boolean };

/**
 * O dono da grade, a partir da OC do produto (`ocInfoDeItens` de `@/lib/oc-produto-vinculo`; `null` = produto sem OC) e do custo fechado do card.
 * Espelha `_grade_comprado_dono`: vale o status do ITEM do produto (`oc.status`), não o da OC inteira (`ocStatus`) — numa OC de vários produtos,
 * recebido um não recebe os outros. `custoFechado` só passa adiante (a tela o usa para o aviso da OC; nunca muda o estado).
 * ⚠️ O servidor também diz `real` quando o Controle de Qualidade do card está confirmado, mesmo sem item recebido: isso NÃO se vê pela OC, então
 * aqui o produto aparece como `livre`/`oc` e a recusa `grade_real_existe` do banco (traduzida em `mensagemGradeComprado`) é a rede de segurança.
 */
export function donoDaGrade(oc: OcProdutoInfo | null, custoFechado: boolean): DonoGrade {
  const fechado = custoFechado === true;
  if (!oc) return { estado: "livre", ocNumero: null, custoFechado: fechado };
  return { estado: oc.status === "recebido" ? "real" : "oc", ocNumero: oc.numero ?? null, custoFechado: fechado };
}

// ── A linha de uma cor na proporção ─────────────────────────────────────────────────────────────────────────────────

/** Maior inteiro que o banco aceita como soma de uma linha (`integer`); acima disso o servidor recusa `grade_total_invalido`. */
const LIMITE_TOTAL = 2147483647;

/** Número de um valor solto (número ou texto numérico do jsonb) como o `_grade_comprado_*_canon` do banco lê; o que não é número vale 0. */
function numeroDoBanco(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") {
    const s = v.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
    if (/^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(s)) {
      const n = Number(s);
      return Number.isFinite(n) ? n : 0;
    }
  }
  return 0;
}

/** `_grade_comprado_prop_canon`: só os pesos POSITIVOS (zero, negativo e lixo saem). */
function proporcaoCanon(proporcao: Record<string, number> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(proporcao ?? {})) {
    const n = numeroDoBanco(v);
    if (n > 0) out[k] = n;
  }
  return out;
}

/** `_grade_comprado_canon`: quantidades arredondadas, só as maiores que 0. */
function linhaCanon(linha: Record<string, number> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(linha ?? {})) {
    const n = Math.round(numeroDoBanco(v));
    if (n > 0) out[k] = n;
  }
  return out;
}

const somaDe = (l: Record<string, number>): number => Object.values(l).reduce((s, x) => s + x, 0);

/**
 * A linha da proporção para um total (o que o servidor espera numa cor com esse total): Acessórios → {UN: total}; senão maior resto sobre os pesos
 * positivos da proporção, sem as chaves de quantidade 0. Total ≤ 0, não numérico ou acima do limite do banco → {}; proporção sem peso positivo
 * (fora Acessórios) → {} (a tela avisa `TEXTO_SEM_PROPORCAO`). O banco NÃO reparte igual quando todos os pesos são zero: ele os tira antes.
 */
export function refazerLinhaPeloTotal(acessorio: boolean, proporcao: Record<string, number>, total: number): Record<string, number> {
  const t = Number.isFinite(total) ? Math.round(total) : 0;
  if (t <= 0 || t > LIMITE_TOTAL) return {};
  if (acessorio) return { UN: t };
  const pesos = proporcaoCanon(proporcao);
  if (Object.keys(pesos).length === 0) return {};
  return linhaCanon(splitMaiorResto(t, pesos));
}

/**
 * A linha de UMA cor está na proporção? Espelha `_grade_comprado_confere`: arredonda, tira o que é ≤ 0, soma; soma 0 não confere (ok); senão a linha
 * tem de ser igual à `refazerLinhaPeloTotal` dessa soma. `esperado` = essa linha (para a tela marcar a cor e sugerir "Usar sugestão").
 * Proporção sem peso positivo com a linha preenchida → fora, `esperado` {} (o servidor também recusa com `grade_fora_proporcao … esperado {}`).
 * Soma acima do limite do banco → fora, `esperado` {} (o servidor recusa `grade_total_invalido`).
 */
export function linhaNaProporcao(
  acessorio: boolean,
  proporcao: Record<string, number>,
  linha: Record<string, number>,
): { ok: boolean; esperado: Record<string, number> } {
  const atual = linhaCanon(linha);
  const soma = somaDe(atual);
  if (soma === 0) return { ok: true, esperado: {} };
  const esperado = refazerLinhaPeloTotal(acessorio, proporcao, soma);
  const chaves = Object.keys(atual);
  const ok = chaves.length === Object.keys(esperado).length && chaves.every((k) => Object.prototype.hasOwnProperty.call(esperado, k) && esperado[k] === atual[k]);
  return { ok, esperado };
}
