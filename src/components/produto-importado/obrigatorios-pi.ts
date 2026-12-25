/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 10, PARTE II, correção) — a ligação PURA da prévia do Salvar no Produto Importado: as unidades que o Salvar muda (`unidadesDoSalvarPi`, o portão) e a conta
 * da prévia (`previaDoProdutoPi`, UMA só — usada no Salvar E na conta ao vivo do aviso). Zero React, zero Supabase. A régua e o veredito moram em `src/lib/obrigatorios/*`; o que o card exige e a leitura
 * fresca dele são comuns ao Acabado (`@/lib/obrigatorios/leitura-fresca-card`).
 *
 * ⚠️ É uma PRÉVIA: quem decide é SEMPRE o banco (`salvar_produto_importado`). Nunca decide no escuro: config/condições/origem que faltam = não decide (o banco julga).
 */
import { previaProduto, unidadesDoProduto, variantesMudaram } from "@/lib/obrigatorios/previa-produto";
import type { ConfigObrigProduto } from "@/lib/obrigatorios/leitura-fresca-card";
import { montarPayload, type ProdutoImportadoDraft } from "./shared";

/** O que a tela sabe da loja para julgar o produto (leituras que podem estar carregando ou ter falhado). */
export type ConfigObrigPi = ConfigObrigProduto;

/**
 * `base` = as colunas do servidor; `linha_id`/`tamanho_tipo` só vão ao `_dados` quando a pessoa mexeu — chave ausente no rascunho = "não mudou".
 */
const baseDoServidorPi = (servidor: ProdutoImportadoDraft): Record<string, unknown> =>
  ({ ...montarPayload(servidor).dados, linha_id: servidor.linhaId ?? null, tamanho_tipo: servidor.tamanho_tipo });

/** As unidades de dado que ESTE Salvar muda (`dados` = o `_dados` EXATO que vai ao RPC). Vazio = o veredito passa sem olhar a condição: nenhuma leitura a fazer. */
export function unidadesDoSalvarPi(i: { d: Pick<ProdutoImportadoDraft, "variantes">; dados: Record<string, unknown>; servidor: ProdutoImportadoDraft }): string[] {
  return unidadesDoProduto("pi", i.dados, baseDoServidorPi(i.servidor), variantesMudaram(i.d.variantes, i.servidor.variantes));
}

/**
 * A prévia do Salvar de UM produto: os campos exigidos que ficariam vazios e RECUSAM a gravação (`[]` = pode enviar).
 * `dados` = o `_dados` EXATO que o Salvar manda (`montarPayload(d).dados`, depois do revert da trava da Integração); `servidor` = a última leitura confiável do produto (`baseServidorRef`).
 * `exigidos`/`cond` = os que a conta decisiva usou (lidos do card AGORA no Salvar; guardados na recusa para o aviso ao vivo se refazer com eles).
 */
export function previaDoProdutoPi(i: {
  d: Pick<ProdutoImportadoDraft, "variantes">;
  dados: Record<string, unknown>;
  servidor: ProdutoImportadoDraft;
  exigidos: string[];
  cond: Record<string, boolean>;
}): string[] {
  return previaProduto({
    tipo: "pi",
    exigidos: i.exigidos,
    cond: i.cond,
    rascunho: i.dados,
    base: baseDoServidorPi(i.servidor),
    variantesMudaram: variantesMudaram(i.d.variantes, i.servidor.variantes),
  });
}
