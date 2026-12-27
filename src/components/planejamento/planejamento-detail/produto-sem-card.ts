// E2 (Deploy E parte d, carry T6-f1d) — o card tem no máximo UM produto comprado (Acabado OU Importado; invariante 13). O banco recusa ligar um 2º (`card_ja_tem_produto`), mas o
// produto novo já foi criado ANTES do vínculo (`salvar_produto_*` não aceita `modelo_id`): sem cuidado, cada Salvar deixaria um produto SEM card. Aqui ficam os 3 passos que evitam isso.
//   1. `outraFamiliaTemProduto`: confere a OUTRA família ANTES de criar, sem olhar o módulo dela (módulo desligado = a RLS devolve vazio, sem erro; então o passo 2 é a rede).
//   2. `ligarProdutoNovoAoCard`: liga o produto novo ao card. A exclusão compensatória (Ruling T9-a) só roda quando o vínculo foi recusado com CÓDIGO CONHECIDO (`RECUSAS_CONHECIDAS`)
//      E o produto, relido, segue sem card (`modelo_id` nulo). Erro de rede/desconhecido NUNCA exclui: relê o produto — se já está ligado a ESTE card, o Salvar segue como sucesso;
//      senão, na dúvida, o produto fica e a pessoa é avisada. Nada some em silêncio: o erro relançado leva `vinculoProdutoNovo` (o desfecho) e o texto sai de `avisoDoVinculoRecusado`.
//   3. `avisoDoVinculoRecusado`: o texto para a pessoa (a recusa traduzida por `mensagemErro`, mais o aviso do produto que ficou sem card, quando for o caso).
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro, mensagemGradeComprado } from "@/lib/erro-mensagem";

export type FamiliaProduto = "acabado" | "importado";
const TABELA: Record<FamiliaProduto, string> = { acabado: "produtos_acabados", importado: "produtos_importados" };
const EXCLUIR: Record<FamiliaProduto, string> = { acabado: "excluir_produto_acabado", importado: "excluir_produto_importado" };
const TELA: Record<FamiliaProduto, string> = { acabado: "Produto Acabado", importado: "Produto Importado" };

export const TEXTO_CARD_JA_TEM_PRODUTO =
  mensagemGradeComprado("P0001", "card_ja_tem_produto") ?? "Este card já tem um produto ligado (Acabado ou Importado). Um card só pode ter um produto.";
export const TEXTO_LOJA_DIFERENTE = "Este item é de outra loja e não pode ser usado aqui.";
export const TEXTO_VINCULO_CORRIDA = "Outra pessoa acabou de ligar um produto a este card. Recarregue o card e confira antes de salvar de novo.";

/** O que aconteceu com o produto novo depois que o vínculo foi recusado (ou não pôde ser confirmado). */
export type DesfechoVinculo =
  | "removido" // recusa conhecida, o produto seguia sem card e foi excluído
  | "sem_permissao" // recusa conhecida, mas a exclusão foi negada por permissão: o produto ficou sem card
  | "nao_removido" // recusa conhecida, a exclusão falhou por outro motivo: o produto ficou sem card
  | "incerto"; // erro desconhecido (rede…) ou releitura sem resposta: NÃO foi excluído e não dá para dizer se ligou
export type VinculoProdutoNovo = { familia: FamiliaProduto; produtoId: string; nome: string; desfecho: DesfechoVinculo };

const getCode = (e: unknown): string => String((e as { code?: unknown } | null)?.code ?? "");
const getMsg = (e: unknown): string => String((e as { message?: unknown } | null)?.message ?? "");

/** A recusa do vínculo é uma das que o banco devolve com código (`P0001 card_ja_tem_produto | vinculo_com_oc | loja_diferente[:…]`) ou a unicidade da própria tabela (`23505`, corrida de 2 pessoas)? */
export function ehRecusaConhecidaDoVinculo(e: unknown): boolean {
  if (getCode(e) === "23505") return true;
  return getCode(e) === "P0001" && /^(card_ja_tem_produto|vinculo_com_oc|loja_diferente)(:|\s|$)/.test(getMsg(e).trim());
}
const ehPermissaoNegada = (e: unknown) => getCode(e) === "42501" || /^sem_permissao/.test(getMsg(e).trim()) || /permission denied/i.test(getMsg(e));

/** `familia` = a que se vai CRIAR; confere a outra. Leitura com erro lança (quem chama não cria). */
export async function outraFamiliaTemProduto(familia: FamiliaProduto, modeloId: string): Promise<boolean> {
  const outra: FamiliaProduto = familia === "acabado" ? "importado" : "acabado";
  const { data, error } = await (supabase.from(TABELA[outra] as any) as any).select("id").eq("modelo_id", modeloId).maybeSingle();
  if (error) throw error;
  return !!data;
}

/** Relê o produto NOVO: a que card ele está ligado agora? `ok:false` = a leitura falhou ou veio vazia (não dá para dizer). */
async function lerVinculoDoProduto(familia: FamiliaProduto, produtoId: string): Promise<{ ok: true; modeloId: string | null } | { ok: false }> {
  try {
    const { data, error } = await (supabase.from(TABELA[familia] as any) as any).select("id, modelo_id").eq("id", produtoId).maybeSingle();
    if (error || !data) return { ok: false };
    return { ok: true, modeloId: (data as { modelo_id?: string | null }).modelo_id ?? null };
  } catch {
    return { ok: false };
  }
}

/**
 * Liga o produto NOVO ao card. Vínculo ok, ou o erro era só de resposta e o produto JÁ está ligado a este card: não faz nada (sucesso). Recusa conhecida e o produto segue sem card: exclui o produto novo
 * (RPC com guarda). Qualquer outro caso: NÃO exclui. Em todo erro relançado o objeto leva `vinculoProdutoNovo` (ver `DesfechoVinculo`); o texto vem de `avisoDoVinculoRecusado`.
 */
export async function ligarProdutoNovoAoCard(familia: FamiliaProduto, produtoId: string, modeloId: string, nome: string): Promise<void> {
  const { error } = await (supabase.from(TABELA[familia] as any) as any).update({ modelo_id: modeloId }).eq("id", produtoId);
  if (!error) return;
  const marcar = (desfecho: DesfechoVinculo): never => {
    (error as any).vinculoProdutoNovo = { familia, produtoId, nome, desfecho } satisfies VinculoProdutoNovo;
    throw error;
  };
  const estado = await lerVinculoDoProduto(familia, produtoId);
  // O erro foi só de resposta (rede/tempo esgotado depois do commit): o produto já está ligado a este card — nada a excluir.
  if (estado.ok && estado.modeloId === modeloId) return;
  // Só se exclui com recusa de código conhecido E o produto, relido, SEM card. Na dúvida (erro desconhecido, releitura sem resposta, ligado a outro card) o produto fica e a pessoa é avisada.
  if (!ehRecusaConhecidaDoVinculo(error) || !estado.ok || estado.modeloId !== null) return marcar("incerto");
  const { error: erroExcluir } = await supabase.rpc(EXCLUIR[familia] as any, { _produto_id: produtoId } as any);
  if (!erroExcluir) return marcar("removido");
  console.error("Produto novo ficou sem card e a limpeza falhou:", familia, produtoId, erroExcluir);
  return marcar(ehPermissaoNegada(erroExcluir) ? "sem_permissao" : "nao_removido");
}

/** A recusa do vínculo em português: os códigos que a Task 8 traduz saem de `mensagemErro`; `loja_diferente` (sem `:`) e a unicidade têm texto próprio aqui. */
function textoDaRecusa(e: unknown): string {
  if (getCode(e) === "23505") return TEXTO_VINCULO_CORRIDA;
  if (/^loja_diferente(:|\s|$)/.test(getMsg(e).trim())) return TEXTO_LOJA_DIFERENTE;
  return mensagemErro(e, "Não foi possível ligar o produto novo a este card.");
}

/** O texto da recusa do vínculo para a pessoa (ou null se o erro não veio de `ligarProdutoNovoAoCard`). Sempre diz o que aconteceu com o produto novo, quando ele não foi removido. */
export function avisoDoVinculoRecusado(e: unknown): string | null {
  const v = (e as { vinculoProdutoNovo?: VinculoProdutoNovo } | null)?.vinculoProdutoNovo;
  if (!v) return null;
  const tela = TELA[v.familia];
  switch (v.desfecho) {
    case "removido":
      return textoDaRecusa(e);
    case "sem_permissao":
      return `${textoDaRecusa(e)} O produto ${v.nome} foi criado sem card. Peça a quem cuida de ${tela} para excluí-lo.`;
    case "nao_removido":
      return `${textoDaRecusa(e)} O produto ${v.nome} foi criado, mas não pôde ser ligado a este card nem removido. Peça a um administrador para excluí-lo na tela de ${tela}.`;
    case "incerto":
      return `O produto ${v.nome} foi criado, mas não deu para confirmar se foi ligado a este card. Recarregue o card e confira na tela de ${tela} antes de salvar de novo.`;
  }
}
