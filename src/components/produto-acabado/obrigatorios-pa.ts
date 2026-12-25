/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a, Task 10, PARTE II, correção) — a COLA entre o Sheet do Produto Acabado e a prévia pura (`@/lib/obrigatorios/previa-produto`).
 * Puro: zero React, zero Supabase. O Sheet monta o `_dados` do lote UMA vez (`dadosDoLotePA`) e usa o MESMO objeto no RPC e na prévia. Do jeito do Importado: o que o card exige e a leitura
 * fresca dele (condição E posição) são comuns aos dois Sheets (`@/lib/obrigatorios/leitura-fresca-card`); aqui ficam só as unidades que o Salvar muda (o portão) e a conta da prévia.
 *
 * ⚠️ É uma PRÉVIA: quem decide é o banco. Sem leitura do servidor, sem card ou sem o que o card exige AGORA, não decide (o banco julga).
 */
import { previaProduto, unidadesDoProduto, variantesMudaram } from "@/lib/obrigatorios/previa-produto";
import { markupsParaLote, montarDadosProduto, planejarPrecosFixo, type PrecosFixoParaSalvar, type ProdutoDraft } from "./shared";

/**
 * O `_dados` que o Salvar manda a `salvar_produto_acabado` (a trava da Integração já aplicada em `p`) + o plano do preço fixo (que grava DEPOIS do lote: `salvar_precos_fixo_produto_acabado`).
 * Na troca markup→preço fixo o lote manda o markup do SERVIDOR (ver `markupsParaLote`), então o preço fixo nunca aparece no `_dados` — é o provisório da Task 10 até a peça 10A.
 */
export function dadosDoLotePA(p: ProdutoDraft, servidorAtual: ProdutoDraft | null | undefined): { dados: Record<string, unknown>; plano: PrecosFixoParaSalvar | null } {
  const plano = planejarPrecosFixo(p, servidorAtual);
  return { dados: { ...montarDadosProduto(p), ...markupsParaLote(p, servidorAtual, plano) }, plano };
}

/** `base` = as colunas do produto no servidor (a última leitura confiável); `linha_id`/`tamanho_tipo` só vão ao `_dados` quando a pessoa mexeu — chave ausente no rascunho = "não mudou". */
const baseDoServidorPA = (servidor: ProdutoDraft): Record<string, unknown> =>
  ({ ...montarDadosProduto(servidor), linha_id: servidor.linhaId, tamanho_tipo: servidor.tamanho_tipo });

/** As unidades de dado que ESTE Salvar muda (`dados` = o `_dados` do lote, `dadosDoLotePA`). Vazio = o veredito passa sem olhar a condição: nenhuma leitura a fazer. */
export function unidadesDoSalvarPA(i: { p: ProdutoDraft; servidor: ProdutoDraft; dados: Record<string, unknown> }): string[] {
  return unidadesDoProduto("pa", i.dados, baseDoServidorPA(i.servidor), variantesMudaram(i.p.variantes, i.servidor.variantes));
}

/**
 * A prévia do Salvar de UM produto: as chaves dos campos exigidos que ficariam vazios (`[]` = pode enviar). `exigidos`/`cond` = os que a conta decisiva usou (lidos do card AGORA no Salvar;
 * guardados na recusa para o aviso ao vivo se refazer com eles); `servidor` = a última leitura confiável (`baseServidorRef`).
 */
export function previaDoProdutoPA(i: { p: ProdutoDraft; servidor: ProdutoDraft; dados: Record<string, unknown>; exigidos: string[]; cond: Record<string, boolean> }): string[] {
  return previaProduto({
    tipo: "pa", exigidos: i.exigidos, cond: i.cond, rascunho: i.dados, base: baseDoServidorPA(i.servidor),
    variantesMudaram: variantesMudaram(i.p.variantes, i.servidor.variantes),
  });
}
