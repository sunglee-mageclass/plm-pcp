/* eslint-disable @typescript-eslint/no-explicit-any -- `exportar_salvar_produtos` fora do types.ts (regen pendente): `as any` no rpc */
// Visão Geral (Exportar dados editável) — Salvar em massa dos produtos tocados na prévia.
//   montarItens → 1 item por produto tocado, com o `rev` que a prévia trouxe (`_rev` da linha nível 1);
//   salvarProdutos → RPC `exportar_salvar_produtos` (ARRAY jsonb, 1 objeto por item: salvo | conflito | erro);
//   textoResultadoExport → relato em PT-BR ("2 salvos, 1 com conflito").
// A RPC tem teto de 50 itens por chamada: `salvarProdutos` FATIA em blocos de 50 (nunca descarta edição nem estoura a RPC).
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import { chaveEscritaExport } from "./colunas-editaveis";

/** Teto de itens por chamada da RPC (espelho do servidor). */
export const MAX_ITENS_POR_CHAMADA = 50;

/**
 * Chaves de ESCRITA que a RPC valida como JSON number (`v_num` em 20261215110000_exportar_salvar_produtos.sql).
 * Lista EXPLÍCITA (não derivada de `entrada:"money"`): as 4 dimensões são `entrada:"texto"` no catálogo.
 * `ncm`/`nome`/`titulo_pagina`/`descricao_produto`/`subcolecao`/`colecao`/`*_id` NÃO entram (texto/id).
 */
export const CHAVES_ESCRITA_NUMERICAS: ReadonlySet<string> = new Set([
  "preco_venda",
  "preco_atacado",
  "preco_anterior",
  "peso_kg",
  "comprimento_cm",
  "largura_cm",
  "altura_cm",
]);

const NUMERO_SIMPLES = /^-?\d+(?:[.,]\d+)?$/;

/**
 * Normaliza o valor de um campo numérico para o que a RPC espera (JSON number | null).
 *  - null/undefined/""/só-espaços → null (limpa o campo);
 *  - number → ele mesmo (inclusive NaN/Infinity: a RPC/JSON recusa, nada é mascarado);
 *  - string no formato `-?\d+([.,]\d+)?` (UM só separador decimal, sem milhar) → vírgula vira ponto → Number.
 *    O MoneyInput já emite "1234.5" (ponto, sem milhar); o Input de dimensão pode trazer "0,35".
 *  - qualquer outra string ("abc", "1.234,56", "1,2,3") é devolvida COMO ESTÁ: a RPC recusa o item
 *    (`P0001 Valor numerico invalido`) e a tela mostra o erro — nunca vira null/zero calado.
 *    Ambiguidade aceita: "1.234" é lido como 1,234 (decimal), pois o MoneyInput nunca emite milhar.
 */
export function normalizarNumerico(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (t === "") return null;
  if (!NUMERO_SIMPLES.test(t)) return v;
  return Number(t.replace(",", "."));
}

/** Keywords por produto: vazio/só espaços → null (volta a HERDAR o padrão da loja; o servidor também faz `nullif(btrim(v),'')`). */
export function keywordsParaEnviar(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v.trim() === "" ? null : v;
  return v;
}

export type ItemSalvar = { modelo_id: string; rev: unknown; campos: Record<string, unknown> };

export type StatusItem = "salvo" | "conflito" | "erro";
/** `lacrado`: o banco recusou a GRADE por lacre (`lacrado_grade_travada`) — o produto foi fechado depois que a prévia abriu; `motivo` já vem em português. */
/** `cor`: nome da cor da grade que o banco recusou por proporção (`grade_fora_proporcao: v<n> …`), para o aviso dizer QUAL cor (só o canal da grade preenche). */
/** `donoGrade`: o banco recusou a GRADE porque ela já tem dono (OC encomendada `grade_pela_oc` ou recebido `grade_real_existe`) — a prévia não sabia; como no lacre, a célula volta ao valor salvo. */
export type RespostaItem = { status: StatusItem | string; rev_novo?: unknown; motivo?: string; lacrado?: boolean; donoGrade?: boolean; cor?: string };

export type ResultadoExport = {
  salvos: number;
  conflito: number;
  erro: number;
  porLinha: Map<string, RespostaItem>;
};

/**
 * 1 item por entrada de `sujas` (produtos tocados — inclusive de outras páginas), com o `rev` da base em que a pessoa editou.
 * Sem `rev` conhecido → `rev: null` (o servidor trata como conflito; nunca grava às cegas). Não limita em 50: quem fatia é `salvarProdutos`.
 */
export function montarItens(
  sujas: Map<string, Record<string, unknown>>,
  linhasPorId: Map<string, { rev: number | string | null | undefined }>,
): ItemSalvar[] {
  const itens: ItemSalvar[] = [];
  for (const [modeloId, campos] of sujas) {
    if (Object.keys(campos).length === 0) continue;
    // `sujas` é indexado pela chave de LEITURA que a célula usa; a RPC só aceita chave de ESCRITA (lista fechada).
    const escrita: Record<string, unknown> = {};
    // Decisão pela chave de ESCRITA (já traduzida): os 7 numéricos vão como number|null; o resto passa como está.
    for (const [k, v] of Object.entries(campos)) {
      const ke = chaveEscritaExport(k);
      escrita[ke] = CHAVES_ESCRITA_NUMERICAS.has(ke) ? normalizarNumerico(v) : ke === "keywords" ? keywordsParaEnviar(v) : v;
    }
    itens.push({ modelo_id: modeloId, rev: linhasPorId.get(modeloId)?.rev ?? null, campos: escrita });
  }
  return itens;
}

function lerResposta(data: unknown): { modelo_id: string; r: RespostaItem }[] {
  if (!Array.isArray(data)) return [];
  const out: { modelo_id: string; r: RespostaItem }[] = [];
  for (const x of data) {
    if (x && typeof x === "object" && typeof (x as any).modelo_id === "string") {
      const { modelo_id, status, rev_novo, motivo } = x as any;
      out.push({ modelo_id, r: { status, rev_novo, motivo } });
    }
  }
  return out;
}

/** Grava os itens (em blocos de 50) e conta por status. Bloco que falha inteiro vira `erro` nos seus itens (os outros blocos seguem). */
export async function salvarProdutos(itens: ItemSalvar[]): Promise<ResultadoExport> {
  const porLinha = new Map<string, RespostaItem>();
  for (let i = 0; i < itens.length; i += MAX_ITENS_POR_CHAMADA) {
    const bloco = itens.slice(i, i + MAX_ITENS_POR_CHAMADA);
    try {
      const { data, error } = await supabase.rpc("exportar_salvar_produtos" as any, { _itens: bloco } as any);
      if (error) throw error;
      for (const { modelo_id, r } of lerResposta(data)) porLinha.set(modelo_id, r);
      // item que o servidor não devolveu: não conta como salvo.
      for (const it of bloco) {
        if (!porLinha.has(it.modelo_id)) porLinha.set(it.modelo_id, { status: "erro", motivo: "sem_resposta" });
      }
    } catch (e) {
      const motivo = mensagemErro(e, "Não foi possível salvar.");
      for (const it of bloco) porLinha.set(it.modelo_id, { status: "erro", motivo });
    }
  }
  let salvos = 0;
  let conflito = 0;
  let erro = 0;
  for (const r of porLinha.values()) {
    if (r.status === "salvo") salvos++;
    else if (r.status === "conflito") conflito++;
    else erro++;
  }
  return { salvos, conflito, erro, porLinha };
}

/** "2 salvos, 1 com conflito, 1 com erro" (parcelas zeradas somem; tudo zero = "Nada para salvar"). */
export function textoResultadoExport(r: { salvos: number; conflito: number; erro: number }): string {
  const partes: string[] = [];
  if (r.salvos > 0) partes.push(`${r.salvos} ${r.salvos === 1 ? "salvo" : "salvos"}`);
  if (r.conflito > 0) partes.push(`${r.conflito} com conflito`);
  if (r.erro > 0) partes.push(`${r.erro} com erro`);
  return partes.length === 0 ? "Nada para salvar" : partes.join(", ");
}
