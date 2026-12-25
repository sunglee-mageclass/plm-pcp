/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 10, PARTE II, turno 2-PI) — a ligação PURA da prévia do Salvar no Produto Importado: o que o card do produto exige (`exigidosDoProdutoPi`) e a conta
 * da prévia (`previaDoProdutoPi`, UMA só — usada no Salvar E na conta ao vivo do aviso). Zero React, zero Supabase. A régua e o veredito moram em `src/lib/obrigatorios/*`.
 *
 * ⚠️ É uma PRÉVIA: quem decide é SEMPRE o banco (`salvar_produto_importado`). Nunca decide no escuro: config/condições/origem que faltam = `null` (não bloqueia, o banco julga).
 */
import { exigidosDoCard } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import type { KanbanAutoConfig } from "@/lib/kanban-auto";
import { modeloKanbanDoEmbed } from "@/lib/kanban-card-selo";
import { previaProduto, variantesMudaram } from "@/lib/obrigatorios/previa-produto";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";
import { montarPayload, type ProdutoImportadoDraft } from "./shared";

/** O que a tela sabe da loja para julgar o produto (leituras que podem estar carregando ou ter falhado). */
export type ConfigObrigPi = {
  /** `useObrigConfig().pronto` e `.erro`: carregando ou com erro `cfg` vem VAZIO, e "nada exigido" não é "a loja não exige nada". */
  pronto: boolean;
  erro: boolean;
  cfg: ObrigConfig;
  kanbanCfg: KanbanAutoConfig;
  /** A config do kanban da loja (`tenant_config`) já foi lida. */
  kanbanCfgPronta: boolean;
};

type CardDoProduto = Pick<ProdutoImportadoDraft, "modelo_id" | "modeloOrigem" | "modeloStatusDev" | "modeloStatusPlan" | "modeloOrdemEnviada" | "modeloLancado">;

/**
 * Os campos que o card do produto SALVO exige na posição de antes (`posicaoParaObrig`). `cond` = as condições do card (`avaliar_condicoes_kanban`); `null`/`undefined` = não chegaram.
 * `null` = não dá para decidir (sem card, sem origem do card, config ou condições não prontas): a tela NÃO bloqueia e o banco decide.
 * `status_planejamento` entra SEMPRE (m5 da Task 7: Reprovado no Planejamento também tira o card de qualquer posição).
 */
export function exigidosDoProdutoPi(c: ConfigObrigPi, d: CardDoProduto, cond: Record<string, boolean> | null | undefined): string[] | null {
  if (!d.modelo_id || !d.modeloOrigem || !c.kanbanCfgPronta) return null;
  return exigidosDoCard({
    pronto: c.pronto, erro: c.erro, cfg: c.cfg, kanbanCfg: c.kanbanCfg,
    modelo: {
      ...modeloKanbanDoEmbed({ origem: d.modeloOrigem, status_desenvolvimento: d.modeloStatusDev, ordem_criacao_enviada: d.modeloOrdemEnviada, lancado: d.modeloLancado }),
      status_planejamento: d.modeloStatusPlan,
    },
    cond: cond ?? {},
    condProntas: !!cond,
  }, "salvar");
}

/**
 * A prévia do Salvar de UM produto: os campos exigidos que ficariam vazios e RECUSAM a gravação (`[]` = pode enviar).
 * `dados` = o `_dados` EXATO que o Salvar manda (`montarPayload(d).dados`, depois do revert da trava da Integração); `servidor` = a última leitura confiável do produto (`baseServidorRef`).
 * `base` = as colunas do servidor; `linha_id`/`tamanho_tipo` só vão ao `_dados` quando a pessoa mexeu — chave ausente no rascunho = "não mudou".
 */
export function previaDoProdutoPi(i: {
  d: Pick<ProdutoImportadoDraft, "variantes">;
  dados: Record<string, unknown>;
  servidor: ProdutoImportadoDraft;
  exigidos: string[];
  cond: Record<string, boolean>;
}): string[] {
  const base = { ...montarPayload(i.servidor).dados, linha_id: i.servidor.linhaId ?? null, tamanho_tipo: i.servidor.tamanho_tipo };
  return previaProduto({
    tipo: "pi",
    exigidos: i.exigidos,
    cond: i.cond,
    rascunho: i.dados,
    base,
    variantesMudaram: variantesMudaram(i.d.variantes, i.servidor.variantes),
  });
}
