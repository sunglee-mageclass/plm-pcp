// E2 (Deploy E parte d, carry T6-f1d) — o card tem no máximo UM produto comprado (Acabado OU Importado; invariante 13). O banco recusa ligar um 2º (`card_ja_tem_produto`), mas o
// produto novo já foi criado ANTES do vínculo (`salvar_produto_*` não aceita `modelo_id`): sem cuidado, cada Salvar deixaria um produto SEM card. Aqui ficam os 3 passos que evitam isso.
//   1. `outraFamiliaTemProduto`: confere a OUTRA família ANTES de criar, sem olhar o módulo dela (módulo desligado = a RLS devolve vazio, sem erro; então o passo 3 é a rede).
//   2. `ligarProdutoNovoAoCard`: liga o produto novo ao card; se o vínculo for recusado, REMOVE o produto que acabou de nascer (novo, sem OC e sem card) e relança o erro original.
//   3. `avisoDoVinculoRecusado`: o texto para a pessoa (recusa traduzida, ou o aviso de que o produto ficou sem card e a limpeza falhou).
import { supabase } from "@/integrations/supabase/client";
import { mensagemGradeComprado } from "@/lib/erro-mensagem";

export type FamiliaProduto = "acabado" | "importado";
const TABELA: Record<FamiliaProduto, string> = { acabado: "produtos_acabados", importado: "produtos_importados" };
const EXCLUIR: Record<FamiliaProduto, string> = { acabado: "excluir_produto_acabado", importado: "excluir_produto_importado" };

export const TEXTO_CARD_JA_TEM_PRODUTO =
  mensagemGradeComprado("P0001", "card_ja_tem_produto") ?? "Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.";
export const TEXTO_PRODUTO_SEM_CARD =
  "Um produto foi criado, mas não pôde ser ligado a este card nem removido. Peça a um administrador para excluí-lo na tela do produto.";

/** `familia` = a que se vai CRIAR; confere a outra. Leitura com erro lança (quem chama não cria). */
export async function outraFamiliaTemProduto(familia: FamiliaProduto, modeloId: string): Promise<boolean> {
  const outra: FamiliaProduto = familia === "acabado" ? "importado" : "acabado";
  const { data, error } = await (supabase.from(TABELA[outra] as any) as any).select("id").eq("modelo_id", modeloId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** Liga o produto NOVO ao card. Recusado ⇒ exclui o produto novo (RPC com guarda) e relança o erro do vínculo; se a exclusão também falhar, o erro leva `produtoSemCard`. */
export async function ligarProdutoNovoAoCard(familia: FamiliaProduto, produtoId: string, modeloId: string): Promise<void> {
  const { error } = await (supabase.from(TABELA[familia] as any) as any).update({ modelo_id: modeloId }).eq("id", produtoId);
  if (!error) return;
  const { error: erroExcluir } = await supabase.rpc(EXCLUIR[familia] as any, { _produto_id: produtoId } as any);
  if (erroExcluir) {
    console.error("Produto novo ficou sem card e a limpeza falhou:", familia, produtoId, erroExcluir);
    (error as any).produtoSemCard = produtoId;
  }
  throw error;
}

/** O texto da recusa do vínculo para a pessoa (ou null se o erro não é desse caso). */
export function avisoDoVinculoRecusado(e: unknown): string | null {
  const x = e as { produtoSemCard?: string; message?: string } | null;
  if (x?.produtoSemCard) return TEXTO_PRODUTO_SEM_CARD;
  return typeof x?.message === "string" && x.message.startsWith("card_ja_tem_produto") ? TEXTO_CARD_JA_TEM_PRODUTO : null;
}
