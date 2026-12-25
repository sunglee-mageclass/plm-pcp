/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a, Task 10, PARTE II, turno 2-PA) — a COLA entre o Sheet do Produto Acabado e a prévia pura (`@/lib/obrigatorios/previa-produto`).
 * Puro: zero React, zero Supabase. O Sheet monta o `_dados` do lote UMA vez (`dadosDoLotePA`) e usa o MESMO objeto no RPC e na prévia; o contexto do card (`contextoObrigPA`) alimenta o
 * `exigidosDoCard` da ficha (a mesma conta do Salvar do Planejamento: posição de antes, `posicaoParaObrig`).
 *
 * ⚠️ É uma PRÉVIA: quem decide é o banco. Sem contexto, sem leitura do servidor ou sem condição FRESCA do card, devolve `[]` (não bloqueia).
 */
import { exigidosDoCard, type ContextoObrig } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import type { KanbanAutoConfig } from "@/lib/kanban-auto";
import { modeloKanbanDoEmbed } from "@/lib/kanban-card-selo";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";
import { previaProduto, variantesMudaram } from "@/lib/obrigatorios/previa-produto";
import { markupsParaLote, montarDadosProduto, planejarPrecosFixo, type PrecosFixoParaSalvar, type ProdutoDraft } from "./shared";

/**
 * O `_dados` que o Salvar manda a `salvar_produto_acabado` (a trava da Integração já aplicada em `p`) + o plano do preço fixo (que grava DEPOIS do lote: `salvar_precos_fixo_produto_acabado`).
 * Na troca markup→preço fixo o lote manda o markup do SERVIDOR (ver `markupsParaLote`), então o preço fixo nunca aparece no `_dados` — é o provisório da Task 10 até a peça 10A.
 */
export function dadosDoLotePA(p: ProdutoDraft, servidorAtual: ProdutoDraft | null | undefined): { dados: Record<string, unknown>; plano: PrecosFixoParaSalvar | null } {
  const plano = planejarPrecosFixo(p, servidorAtual);
  return { dados: { ...montarDadosProduto(p), ...markupsParaLote(p, servidorAtual, plano) }, plano };
}

/** O que a tela sabe do card e da loja neste render. `condFresca`: a leitura das condições do card é POSTERIOR ao último Salvar dele (senão o cumprimento recém-gravado ainda não está nela). */
export type EntradaContextoPA = {
  pronto: boolean;
  erro: boolean;
  cfg: ObrigConfig;
  kanbanCfg: KanbanAutoConfig;
  /** `avaliar_condicoes_kanban` por card: só tem os cards enviados e não lançados. NUNCA `?? {}` (a leitura pode ter falhado). */
  condMap: Record<string, Record<string, boolean>>;
  kanbanProntas: boolean;
  condFresca: boolean;
};

/**
 * O contexto do card do produto para `exigidosDoCard`. `null` = produto SEM card (nada a conferir). `condProntas` só é verdadeiro com o mapa lido, a condição DESTE card presente
 * (card não enviado ao kanban ou já lançado não está no mapa: o banco decide) e fresca. m5 da Task 7: SEMPRE passar `status_planejamento`.
 */
export function contextoObrigPA(p: ProdutoDraft, o: EntradaContextoPA): ContextoObrig | null {
  if (!p.modelo_id) return null;
  const temCond = Object.prototype.hasOwnProperty.call(o.condMap, p.modelo_id);
  return {
    pronto: o.pronto, erro: o.erro, cfg: o.cfg, kanbanCfg: o.kanbanCfg,
    modelo: {
      ...modeloKanbanDoEmbed({ origem: p.modeloOrigem, status_desenvolvimento: p.modeloStatusDev, ordem_criacao_enviada: p.modeloOrdemEnviada, lancado: p.modeloLancado }),
      status_planejamento: p.modeloStatusPlan ?? null,
    },
    cond: temCond ? o.condMap[p.modelo_id] : {},
    condProntas: o.kanbanProntas && temCond && o.condFresca,
  };
}

/**
 * A prévia do Salvar de UM produto: as chaves dos campos exigidos que ficariam vazios (`[]` = pode enviar ou não dá para decidir aqui). `dados` = o `_dados` do lote (`dadosDoLotePA`);
 * `servidorAtual` = a última leitura confiável (`baseServidorRef`); a `base` da comparação são as colunas do produto no servidor.
 */
export function previaSalvarPA(i: { p: ProdutoDraft; servidorAtual: ProdutoDraft | null | undefined; dados: Record<string, unknown>; ctx: ContextoObrig | null }): string[] {
  const { p, servidorAtual, dados, ctx } = i;
  if (!p.modelo_id || !servidorAtual || !ctx) return [];
  const exigidos = exigidosDoCard(ctx);
  if (!exigidos || exigidos.length === 0) return [];
  const base = { ...montarDadosProduto(servidorAtual), linha_id: servidorAtual.linhaId, tamanho_tipo: servidorAtual.tamanho_tipo };
  return previaProduto({ tipo: "pa", exigidos, cond: ctx.cond, rascunho: dados, base, variantesMudaram: variantesMudaram(p.variantes, servidorAtual.variantes) });
}
