// Recebimento confirmado na Expedição TRAVA as etapas anteriores (Deploy F / 71º, migration 20261231999930; regra completa em
// docs/regras/cq-e-direcionamento.md › "Expedição confirmada trava as etapas anteriores"). PURO: sem React, sem Supabase.
//
// O BANCO é quem recusa (P0001, mensagem ASCII com prefixo); a TELA só mostra a trava em português e desliga os controles para a pessoa
// não esbarrar na recusa. Por isso a decisão de travar usa SEMPRE o que foi LIDO do servidor (origem e status do CQ), nunca a origem do
// formulário em edição (a trava não pode depender de um campo que a mesma pessoa muda), e leitura que não veio ou deu erro NÃO trava
// (o servidor recusa de qualquer jeito).

/** Prefixo da recusa do banco: serviço até a costura, Explosão/corte, material/grade, origem ou "Devolver ao Desenvolvimento" com o recebimento confirmado. */
export const PREFIXO_EXP_TRAVA = "exp_recebimento_confirmado:";
export const TEXTO_EXP_TRAVA = "O recebimento deste produto já foi confirmado na Expedição. Para mudar, desmarque antes a confirmação na Expedição.";

/** Prefixo da recusa do 1º Confirmar (cronologia): corte não enviado, produto devolvido ao Desenvolvimento ou serviço até a costura não finalizado. */
export const PREFIXO_EXP_PRE = "exp_pre_nao_finalizado:";
export const TEXTO_EXP_PRE = "Para confirmar o recebimento, o corte precisa estar enviado, o produto não pode ter voltado ao Desenvolvimento e os serviços até a costura precisam estar finalizados.";
/** Salvar que ESCREVE material em várias chamadas separadas (painel do Desenvolvimento; o banco também recusa a gravação direta em `modelo_etiquetas`, a releitura só evita o Salvar pela metade): a leitura da trava falhou ou não veio, então nada é gravado (fecha na dúvida). */
export const TEXTO_EXP_TRAVA_NAO_CONFERIDA = "Não foi possível conferir se o recebimento deste produto está confirmado. Tente salvar de novo.";

/**
 * As colunas de `producao_terceirizados` que o gatilho `trg_zz_exp_trava_servico` compara. Fonte: o texto da migration 999930 (o teste anti-drift
 * `tests/unit/exp-trava.test.ts` lê de lá e compara como conjunto). `cad_id` está na lista porque o gatilho a compara, mas NÃO é chave do payload
 * (a RPC recebe o CAD como parâmetro).
 */
export const COLUNAS_TRAVADAS = [
  "cad_id", "categoria_terceirizado_id", "ativo", "detalhado",
  "quantidade_enviada", "quantidade_recebida", "quantidade_defeito",
  "data_enviado", "data_prevista", "data_entregue", "grade_detalhe",
] as const;

/**
 * A tela de um produto INTERNO com o recebimento confirmado trava serviços até a costura, Explosão e material/grade do card?
 * `origem` e `statusCq` LIDOS DO SERVIDOR (nunca a origem do formulário em edição). `undefined` = ainda não lido ou leitura com erro => NÃO trava (o servidor recusa).
 * Origem nula = interno (como o banco: `coalesce(origem, 'interno')`).
 */
export function expedicaoTrava(p: { origem: string | null | undefined; statusCq: string | null | undefined }): boolean {
  if (p.statusCq !== "confirmado") return false;
  if (p.origem === undefined) return false;
  const origem = p.origem ?? "interno";
  return origem !== "revenda" && origem !== "importado";
}

/** R1: com o CQ confirmado a origem não troca, em QUALQUER origem (revenda e importado inclusive). `statusCq` lido do servidor; `undefined`/nulo => false. */
export function origemCongelada(p: { statusCq: string | null | undefined }): boolean {
  return p.statusCq === "confirmado";
}

/** O bloco de serviço está travado? Só os blocos ATIVOS até a costura (etapa diferente de `pos_costura`; categoria sem etapa = até a costura, como a lista da Expedição). */
export function blocoTravado(p: { trava: boolean; etapa: string | null | undefined; ativo: boolean }): boolean {
  return p.trava && p.ativo && p.etapa !== "pos_costura";
}

/** Destino do atalho "Abrir na Expedição": a ficha do produto (abre mesmo para produto que não aparece na lista da Expedição). */
export function linkFichaExpedicao(modeloId: string): { to: "/expedicao/cq/$modeloId"; params: { modeloId: string } } {
  return { to: "/expedicao/cq/$modeloId", params: { modeloId } };
}
