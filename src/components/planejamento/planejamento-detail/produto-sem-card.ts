// Deploy E (b) segurança, Tarefa 7 — o card tem no máximo UM produto comprado (Acabado OU Importado; invariante 13) e o produto NASCE JÁ LIGADO ao card.
// Antes, a tela criava o produto (`salvar_produto_*`, que não aceita card) e DEPOIS ligava por UPDATE direto de `modelo_id`; se o vínculo era recusado, uma exclusão compensatória apagava o produto.
// Agora há uma chamada só: `criar_produto_no_card` (migration 20261231999804) cria e liga na MESMA transação, então não existe produto novo sem card e nada é excluído pela tela.
//   1. `outraFamiliaTemProduto`: confere a OUTRA família ANTES de criar (evita a chamada inútil; sem olhar o módulo dela — módulo desligado = a RLS devolve vazio, sem erro; então a rede é o banco).
//   2. `criarProdutoNoCard`: a chamada única. O erro sobe COMO VEIO (quem chama traduz com `textoErroCriarProdutoNoCard` / `mensagemErro`).
import { supabase } from "@/integrations/supabase/client";
import { mensagemGradeComprado } from "@/lib/erro-mensagem";

export type FamiliaProduto = "acabado" | "importado";
const TABELA: Record<FamiliaProduto, string> = { acabado: "produtos_acabados", importado: "produtos_importados" };
/** O `_familia` da RPC: `pa` ou `pi` (qualquer outro valor o banco recusa com `criar_produto_familia`). */
const FAMILIA_RPC: Record<FamiliaProduto, "pa" | "pi"> = { acabado: "pa", importado: "pi" };

export const TEXTO_CARD_JA_TEM_PRODUTO =
  mensagemGradeComprado("P0001", "card_ja_tem_produto") ?? "Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.";

/** `familia` = a que se vai CRIAR; confere a outra. Leitura com erro lança (quem chama não cria). */
export async function outraFamiliaTemProduto(familia: FamiliaProduto, modeloId: string): Promise<boolean> {
  const outra: FamiliaProduto = familia === "acabado" ? "importado" : "acabado";
  const { data, error } = await (supabase.from(TABELA[outra] as any) as any).select("id").eq("modelo_id", modeloId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/**
 * Cria o produto JÁ LIGADO ao card, numa transação só (`criar_produto_no_card`): ou nasce o produto E o vínculo, ou nada. Devolve o id do produto novo.
 * `dados` são os mesmos de `salvar_produto_*` (nome, grupo, categoria…; `ref` só quando o card já tem). O erro da RPC sobe como veio; resposta sem erro e SEM id também lança (nunca vira "criado").
 */
export async function criarProdutoNoCard(familia: FamiliaProduto, modeloId: string, dados: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.rpc("criar_produto_no_card" as any, { _familia: FAMILIA_RPC[familia], _modelo_id: modeloId, _dados: dados } as any);
  if (error) throw error;
  if (typeof data !== "string" || data === "") throw new Error("criar_produto_no_card respondeu sem o id do produto novo.");
  return data;
}
