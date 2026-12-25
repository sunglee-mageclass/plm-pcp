/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a, Task 10, PARTE II, correção) — a COLA entre o Sheet do Produto Acabado e a prévia pura (`@/lib/obrigatorios/previa-produto`).
 * Puro: zero React, zero Supabase. O Sheet monta o `_dados` do lote UMA vez (`dadosDoLotePA`) e usa o MESMO objeto no RPC e na prévia. Do jeito do Importado: o que o card exige e a leitura
 * fresca dele (condição E posição) são comuns aos dois Sheets (`@/lib/obrigatorios/leitura-fresca-card`); aqui ficam só as unidades que o Salvar muda (o portão) e a conta da prévia.
 *
 * ⚠️ É uma PRÉVIA: quem decide é o banco. Sem leitura do servidor, sem card ou sem o que o card exige AGORA, não decide (o banco julga).
 */
import { previaProduto, unidadesDoProduto, variantesMudaram } from "@/lib/obrigatorios/previa-produto";
import { markupsParaLote, montarDadosProduto, montarPrecoPA, planejarPrecosFixo, type PrecoPA, type PrecosFixoParaSalvar, type ProdutoDraft } from "./shared";

/**
 * O que o Salvar manda ao banco: o `_dados` do lote (`salvar_produto_acabado`, a trava da Integração já aplicada em `p`), o plano do preço fixo e o `_preco` dele (`salvar_produto_acabado_com_preco`, Deploy E,
 * Task 10A: o preço grava ANTES do lote, na MESMA transação). `preco` = `null` quando não há preço a gravar (o Salvar segue em `salvar_produto_acabado`). O `_dados` NUNCA leva chave de preço fixo, e o canal com preço
 * fixo não-nulo manda `markup_<canal>: null` (ver `markupsParaLote`).
 */
export function dadosDoLotePA(p: ProdutoDraft, servidorAtual: ProdutoDraft | null | undefined): { dados: Record<string, unknown>; plano: PrecosFixoParaSalvar | null; preco: PrecoPA | null } {
  const plano = planejarPrecosFixo(p, servidorAtual);
  return { dados: { ...montarDadosProduto(p), ...markupsParaLote(p, plano) }, plano, preco: montarPrecoPA(plano) };
}

/**
 * `base` = as colunas do produto no servidor DEPOIS de o preço gravar (o banco fotografa o "antes" do lote já com o preço dentro): canal com preço fixo NÃO-nulo no `_preco` tem o markup limpo pelo gravador do preço,
 * então o `markup_<canal>: null` que o lote manda não é "mudança" do lote (sem isto a prévia apertaria mais que o banco). `linha_id`/`tamanho_tipo` só vão ao `_dados` quando a pessoa mexeu — chave ausente no rascunho = "não mudou".
 */
const baseDoServidorPA = (servidor: ProdutoDraft, preco: PrecoPA | null): Record<string, unknown> => ({
  ...montarDadosProduto(servidor), linha_id: servidor.linhaId, tamanho_tipo: servidor.tamanho_tipo,
  ...(preco?.tocar_atacado && preco.preco_atacado_fixo != null ? { markup_atacado: null } : {}),
  ...(preco?.tocar_varejo && preco.preco_varejo_fixo != null ? { markup_varejo: null } : {}),
});

/**
 * O preço fixo que vai no `_preco` (não-nulo) CUMPRE a condição do canal (varejo = `preco_venda_preenchido`, atacado = `preco_atacado_preenchido`): ele grava ANTES do julgamento do lote e NÃO é unidade mudada pelo lote
 * (um Salvar só de preço segue passando, como no banco). Preço ESVAZIADO (`null`) não mexe na condição: é indeterminado (o servidor recalcula o preço do card), a prévia não aperta e o banco decide.
 */
const condComPreco = (cond: Record<string, boolean>, preco: PrecoPA | null): Record<string, boolean> => ({
  ...cond,
  ...(preco?.tocar_atacado && preco.preco_atacado_fixo != null ? { preco_atacado_preenchido: true } : {}),
  ...(preco?.tocar_varejo && preco.preco_varejo_fixo != null ? { preco_venda_preenchido: true } : {}),
});

/**
 * `true` = este Salvar ESVAZIA o preço fixo de algum canal (`tocar_* = true` com valor `null`). Com o kanban automático, perder o preço pode fazer o card VOLTAR de coluna
 * DEPOIS que o preço grava (o banco fotografa a posição depois do `_preco`), e a posição que a prévia lê é a de antes: ela recusaria o que o banco aceita (regra 12).
 * Então nesse Salvar a prévia NÃO decide e o banco julga (revisão Opus da 10A-tela, MENOR M-1).
 */
export function precoEsvaziaCanal(preco: PrecoPA | null | undefined): boolean {
  return !!preco && ((preco.tocar_atacado === true && preco.preco_atacado_fixo == null) || (preco.tocar_varejo === true && preco.preco_varejo_fixo == null));
}

/** As unidades de dado que ESTE Salvar muda (`dados` = o `_dados` do lote, `dadosDoLotePA`; `preco` = o `_preco`). Vazio = o veredito passa sem olhar a condição: nenhuma leitura a fazer. */
export function unidadesDoSalvarPA(i: { p: ProdutoDraft; servidor: ProdutoDraft; dados: Record<string, unknown>; preco: PrecoPA | null }): string[] {
  return unidadesDoProduto("pa", i.dados, baseDoServidorPA(i.servidor, i.preco), variantesMudaram(i.p.variantes, i.servidor.variantes));
}

/**
 * A prévia do Salvar de UM produto: as chaves dos campos exigidos que ficariam vazios (`[]` = pode enviar). `exigidos`/`cond` = os que a conta decisiva usou (lidos do card AGORA no Salvar;
 * guardados na recusa para o aviso ao vivo se refazer com eles); `servidor` = a última leitura confiável (`baseServidorRef`).
 */
export function previaDoProdutoPA(i: { p: ProdutoDraft; servidor: ProdutoDraft; dados: Record<string, unknown>; preco: PrecoPA | null; exigidos: string[]; cond: Record<string, boolean> }): string[] {
  return previaProduto({
    tipo: "pa", exigidos: i.exigidos, cond: condComPreco(i.cond, i.preco), rascunho: i.dados, base: baseDoServidorPA(i.servidor, i.preco),
    variantesMudaram: variantesMudaram(i.p.variantes, i.servidor.variantes),
  });
}
