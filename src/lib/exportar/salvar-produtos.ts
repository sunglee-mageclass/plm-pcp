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

export type ItemSalvar = { modelo_id: string; rev: unknown; campos: Record<string, unknown> };

export type StatusItem = "salvo" | "conflito" | "erro";
export type RespostaItem = { status: StatusItem | string; rev_novo?: unknown; motivo?: string };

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
    for (const [k, v] of Object.entries(campos)) escrita[chaveEscritaExport(k)] = v;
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
