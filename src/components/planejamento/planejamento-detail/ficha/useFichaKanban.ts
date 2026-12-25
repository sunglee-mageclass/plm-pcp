/**
 * F3.1 — etapa do card no Sheet unificado: config do kanban da loja + condições do card (estado SALVO) +
 * derivados (coluna efetiva, gate do campo REF, Reprovado). Independe da F2: lê `tenant_config` com
 * `select("*")` (sem a F1 aplicada, `kanban_automatico` vem ausente ⇒ chave desligada — mesmo padrão do
 * useKanbanConfig da F2) sob key PRÓPRIA (contém "tenant" ⇒ o save da Config e o realtime invalidam).
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import {
  fluxoDoModelo, lerKanbanAutoConfig, type Derivacao, type KanbanAutoConfig, type ModeloKanban,
} from "@/lib/kanban-auto";
import { obrigDecidivel } from "@/lib/obrigatorios/gate";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";
import type { LimiteObrig } from "@/lib/obrigatorios/saida";
import { derivarComObrig, limiteDoModelo, type ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import { transicoesDoModelo, type Transicoes } from "@/lib/corvo/transicoes";
import { lerRevendaConfig, type RevendaConfig } from "@/lib/revenda-config";
import { condProntasFicha, refVisivelFicha, statusEfetivoFicha } from "./etapa-kanban";

export type FichaKanban = {
  kanbanCfg: KanbanAutoConfig;
  revendaCfg: RevendaConfig;
  refExibirStatus: string | null;
  /** F3.3 — `tenant_config.explosao_envio_status` (etapa a partir da qual se envia à Explosão; ausente ⇒ "aprovado"). */
  explosaoEnvioStatus: string | null;
  /** F6 Fluxo 2 — `tenant_config.explosao_requisitos` (cond_keys exigidas no Enviar à Explosão; [] = opt-in). */
  explosaoRequisitos: string[];
  /** Condições do card (RPC avaliar_condicoes_kanban) — {} enquanto não carregou ou fora do kanban. */
  cond: Record<string, boolean>;
  /** Config da loja (`tenant_config`) carregada. */
  cfgPronta: boolean;
  /** Condições carregadas E config da loja carregada (e o card está no kanban). O "Mover
   *  para…" só abre com isto — ver I1 do fix round 1. */
  condProntas: boolean;
  modeloKanban: ModeloKanban;
  statusSalvo: string | null;
  /** Leves L3 fix round 1 (A1, P-213 A): `status_planejamento` SALVO (reprovado no Planejamento = sem posição p/ os gates). */
  statusPlanejamento: string | null;
  statusEfetivo: string | null;
  /** Só com a chave ligada e as condições carregadas; senão null. Campos obrigatórios (D9): já COM o teto (`derivarComObrig`) quando a config da loja está pronta e sem erro. */
  derivacao: Derivacao | null;
  /**
   * O limite dos obrigatórios do card (`limiteDoModelo`), da MESMA conta da `derivacao` acima (mesmo modelo, config e condições): o "Próxima: … — falta: …" da ficha só troca o rótulo longo do kanban
   * pelo curto ("NCM") comparando `derivacao.faltando` com `limite.faltam` lista a lista, então os dois têm de sair daqui. null = sem derivação (chave desligada ou condições não prontas).
   */
  limite: LimiteObrig | null;
  /** Campos obrigatórios (Deploy E, Task 10B): o que `useObrigConfig` deu. Decida SÓ com `obrigPronto && !obrigErro` (carregando ou com erro `obrig` vem vazia = "o banco decide"); o Sheet e o corvo usam esta MESMA leitura. */
  obrig: ObrigConfig;
  obrigPronto: boolean;
  obrigErro: boolean;
  refVisivel: boolean;
  /** Etapa (Config) libera a REF — SEM olhar a REF gravada. A edição segue isto; `refVisivel` só decide mostrar. */
  refNaEtapa: boolean;
  isReprovado: boolean;
  /**
   * corvo T5 (Parte B) — o "pode ir para" da Config da Loja para ESTE card: `kanban_transicoes` (interno) ou `revenda_kanban_transicoes` (comprado),
   * pela origem SALVA, já limpo das colunas que não estão no fluxo do modelo. `{}` = sem configuração (vale a regra padrão do quadro). Só o corvo lê.
   */
  transicoes: Transicoes;
  /** (Opcional, fix round 2, item 5) — a config da loja OU as condições do card falharam ao
   *  carregar (`isError` das 2 queries). Distingue "ainda carregando" de "não vai carregar
   *  sozinho" pro selo (`EtapaHeader` mostra "erro, recarregue" em vez de um spinner infinito). */
  regrasComErro: boolean;
};

export function useFichaKanban({ modeloId, modeloData, enviada, lancado }: {
  modeloId: string | null;
  modeloData: unknown;
  enviada: boolean;
  lancado: boolean;
}): FichaKanban {
  const tenantId = useActiveTenantId();
  const obrigEstado = useObrigConfig(tenantId);
  const { data: cfgRow, isSuccess: cfgOk, isError: cfgErro } = useQuery({
    queryKey: ["tenant-plan-ficha-config", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      const { data, error } = await supabase.from("tenant_config").select("*").eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Record<string, unknown> | null;
    },
  });
  /** Config da loja carregada (mesma régua de "pronto" que `condOk`, mas p/ `tenant_config`). */
  const cfgPronta = !!tenantId && cfgOk;
  const kanbanCfg = useMemo(() => lerKanbanAutoConfig(cfgRow ?? null), [cfgRow]);
  const revendaCfg = useMemo(() => lerRevendaConfig(cfgRow ?? null), [cfgRow]);
  const refExibirStatus = (cfgRow?.ref_exibir_status as string | null | undefined) ?? null;
  const explosaoEnvioStatus = (cfgRow?.explosao_envio_status as string | null | undefined) ?? null;
  // F6 Fluxo 2 — lista de cond_keys exigidas no Enviar à Explosão (cfgRow já vem do select("*")); [] = opt-in.
  const explosaoRequisitos = (Array.isArray((cfgRow as { explosao_requisitos?: unknown })?.explosao_requisitos)
    ? (cfgRow as { explosao_requisitos: string[] }).explosao_requisitos
    : []);

  const noKanban = !!modeloId && enviada && !lancado;
  const { data: condData, isSuccess: condOk, isError: condErro } = useQuery({
    queryKey: ["plan-kanban-cond", modeloId],
    enabled: noKanban,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("avaliar_condicoes_kanban" as any, { _ids: [modeloId] });
      if (error) throw error;
      return (((data ?? {}) as Record<string, Record<string, boolean>>)[modeloId as string] ?? {}) as Record<string, boolean>;
    },
  });
  const cond = condData ?? {};
  // I1 (fix round 1): ver `condProntasFicha` (etapa-kanban.ts) — precisa das DUAS queries
  // prontas (condições E config da loja), não só das condições.
  const condProntas = condProntasFicha({ noKanban, condOk, cfgOk: cfgPronta });

  const row = (modeloData ?? null) as {
    origem?: string | null; status_desenvolvimento?: string | null; status_planejamento?: string | null; ref?: string | null;
  } | null;
  const statusSalvo = row?.status_desenvolvimento ?? null;
  const statusPlanejamento = row?.status_planejamento ?? null;
  const modeloKanban: ModeloKanban = { origem: row?.origem ?? null, status_desenvolvimento: statusSalvo, ordem_criacao_enviada: enviada, lancado };
  // Campos obrigatórios (D9): a derivação COM o teto — a MESMA conta do banco (`_kanban_derivar_lote`); config não pronta/com erro = a derivação de hoje (o banco decide).
  const modeloObrig: ModeloObrig = { ...modeloKanban, status_planejamento: statusPlanejamento };
  const derivacao = kanbanCfg.kanban_automatico && condProntas ? derivarComObrig(modeloObrig, kanbanCfg, obrigDecidivel(obrigEstado), cond) : null;
  // O limite do MESMO cálculo (mesmo modelo, config e condições): o "Próxima:" da ficha compara `derivacao.faltando` com `limite.faltam`.
  const limite = kanbanCfg.kanban_automatico && condProntas ? limiteDoModelo(modeloObrig, kanbanCfg, obrigDecidivel(obrigEstado), cond) : null;
  const statusEfetivo = statusEfetivoFicha(statusSalvo, enviada, kanbanCfg);
  // M3 (fix round 1): o gate da REF usa o status CRU (enviada ? statusSalvo : null), NÃO o
  // status EFETIVO (que já cai na 1ª coluna se nulo/órfão) — mesma fonte do Dev
  // (`ModeloDetailPanel.tsx` `curStatus = (draft?.status_desenvolvimento ?? "").toLowerCase()`)
  // e do SQL (`_ref_exibir_gate(tenant_id, _kanban_status_gate(tenant_id, id,
  // NEW.status_desenvolvimento))`, migration 20260930140000). `statusParaGate` já lida com a
  // posição DERIVADA quando a chave está ligada (decisão 10) — aqui só trocamos a ENTRADA dele.
  const statusCru = enviada ? statusSalvo : null;
  // corvo T5 (Parte B): o "pode ir para" da loja. A origem é a SALVA (`modeloKanban.origem`), nunca a do rascunho; sem config carregada = `{}` (regra padrão).
  const transicoes = useMemo(
    () => transicoesDoModelo(cfgRow ?? null, modeloKanban.origem, fluxoDoModelo(modeloKanban.origem, kanbanCfg).map((c) => c.key)),
    [cfgRow, modeloKanban.origem, kanbanCfg],
  );
  return {
    kanbanCfg, revendaCfg, refExibirStatus, explosaoEnvioStatus, explosaoRequisitos, cond, cfgPronta, condProntas, modeloKanban, statusSalvo, statusPlanejamento, statusEfetivo, derivacao, limite,
    obrig: obrigEstado.cfg, obrigPronto: obrigEstado.pronto, obrigErro: obrigEstado.erro,
    refNaEtapa: refVisivelFicha({ cfg: kanbanCfg, refExibirStatus, statusEfetivo: statusCru, derivacao, statusPlanejamento }),
    refVisivel: refVisivelFicha({ cfg: kanbanCfg, refExibirStatus, statusEfetivo: statusCru, derivacao, refSalva: row?.ref ?? null, statusPlanejamento }),
    // M2 (fix round 1): modelo LANÇADO sai do fluxo normal (vai só pra coluna terminal
    // "Lançado" no board, criacao.desenvolvimento.tsx:538) — nunca é "Reprovado" mesmo que o
    // status salvo/efetivo tenha ficado nessa coluna antes de lançar.
    isReprovado: !lancado && statusEfetivo === "reprovado",
    transicoes,
    // (Opcional, fix round 2, item 5) — SÓ enquanto o card está no kanban (`noKanban`): fora dele
    // a query de condições nem roda (`enabled: noKanban`), então `condErro` ficaria sempre false
    // e não deve contar como "erro nas regras" pra um card que nem precisa delas ainda.
    regrasComErro: cfgErro || (noKanban && condErro),
  };
}
