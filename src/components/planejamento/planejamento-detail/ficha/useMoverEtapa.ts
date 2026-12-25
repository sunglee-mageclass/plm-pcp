/**
 * F3.1 — "Mover para…" do selo da etapa (a etapa fica FORA do Salvar — decisão 13).
 *  • Chave LIGADA: RPC `kanban_mover` (F1) decide pela tabela única; toast pela RESPOSTA (`toastDoMover`, F2).
 *  • Chave DESLIGADA: comportamento de HOJE = board (`opcoesMoverHoje`/`podeEntrarHoje` em `etapa-kanban.ts`,
 *    espelho de `criacao.desenvolvimento.tsx`): gate `podeEntrarHoje` (cascata) → UPDATE só de
 *    `status_desenvolvimento` + `marcar_etapa_verificada('kanban')` (limpa o #Erro de regressão).
 *  Nenhum dos dois toca `motivo_cancelamento` (dono, 23/set). O status novo entra no cache do card na hora e
 *  o refetch (rev novo) é absorvido pelo merge do colab sem mexer no rascunho (a etapa não está no Draft).
 *  Fix round 1:
 *  • M2 — no P0001 "Kanban automático desligado" (a config que a ficha leu ficou desatualizada — outra
 *    aba/admin desligou depois), invalida `["tenant-plan-ficha-config", tenantId]` (a query do
 *    `useFichaKanban`), igual ao board (`criacao.desenvolvimento.tsx`, `["tenant-kanban-auto"]`).
 *  • M3 — chave desligada: o UPDATE devolve o `status_desenvolvimento` GRAVADO (`.select().single()`); toast
 *    e cache usam ESSE valor, não `v.para` (um guard de servidor pode redirecionar o destino).
 */
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import { mensagemErro } from "@/lib/erro-mensagem";
import { boardDaLoja, type KanbanAutoConfig } from "@/lib/kanban-auto";
import { labelDaColuna, textoParaSairDaEtapa, toastDoMover, type ResultadoMover } from "@/lib/kanban-auto-ui";
import { obrigDecidivel } from "@/lib/obrigatorios/gate";
import type { ObrigConfig } from "@/lib/obrigatorios/regra";
import type { ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import { kanbanMover } from "@/lib/kanban-auto-rpc";
import { mensagemBloqueioHoje } from "./etapa-kanban";
import { planoMoverEtapa } from "./etapa-mover";

export type MoverEtapaVars = {
  para: string;
  origem: string | null;
  statusAntes: string | null;
  fixadoAntes: boolean;
  cfg: KanbanAutoConfig;
  cond: Record<string, boolean>;
  /** Campos obrigatórios (D9): `status_planejamento` SALVO do card (Reprovado no Planejamento não tem posição). Ausente = null. */
  statusPlanejamento?: string | null;
  /** Sobrepõe a config que o próprio hook lê (`useObrigConfig(tenantId)`); a tela só passa se já a tem pronta. */
  obrig?: ObrigConfig;
};
type ResultadoEtapa =
  | { tipo: "auto"; r: ResultadoMover }
  | { tipo: "bloqueado"; faltando: { label: string }[] }
  | { tipo: "bloqueado_obrig"; faltando: string[] }
  | { tipo: "hoje"; status: string };

/**
 * F4a T2b (LOW (a) da revisão do T1) — o que reler DEPOIS de mover a etapa, em TODAS as telas que mostram o card:
 * Planejamento/Desenvolvimento (as keys de sempre) + Produto Acabado / Produto Importado (lista + condições em lote)
 * + Plan. Tecido (qualquer `plan-tecido*`: modelos, fases…). Vive no `onSettled` do PRÓPRIO `useMutation` — o
 * callback de nível de mutação roda mesmo que o card/tela desmonte antes da resposta (ex.: o filtro de reprovados
 * poda o card ao movê-lo p/ "reprovado"); o `onSettled` passado ao `mutate(...)` NÃO roda se o observador sumiu.
 * Prefixos amplos (sem `colecaoId`): só as queries ATIVAS refazem a busca, as demais só ficam obsoletas.
 */
export function invalidarAposMoverEtapa(qc: QueryClient, modeloId: string | null) {
  qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
  qc.invalidateQueries({ queryKey: ["plan-kanban-cond", modeloId] });
  qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
  qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
  qc.invalidateQueries({ queryKey: ["desenv-condicoes"] });
  // Telas de produto comprado (espelho do card): a lista e as condições em lote de cada uma.
  qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
  qc.invalidateQueries({ queryKey: ["produtos-importados"] });
  qc.invalidateQueries({ queryKey: ["pa-kanban-cond"] });
  qc.invalidateQueries({ queryKey: ["pi-kanban-cond"] });
  // Plan. Tecido: as keys são `plan-tecido-<algo>` (1º elemento distinto) → predicado por prefixo do nome.
  qc.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("plan-tecido") });
}

export function useMoverEtapa(modeloId: string | null, tenantId?: string | null) {
  const qc = useQueryClient();
  // Campos obrigatórios (D9): a loja é a MESMA key de `useObrigConfig` das outras telas (uma leitura só). Só decide com a config pronta e sem erro; senão o banco decide.
  const obrigEstado = useObrigConfig(tenantId ?? null);
  const obrigTela = obrigDecidivel(obrigEstado);
  return useMutation({
    mutationFn: async (v: MoverEtapaVars): Promise<ResultadoEtapa> => {
      if (!modeloId) throw new Error("Salve o modelo primeiro.");
      // O "Mover para…" só existe para card NO kanban (Ordem enviada, não lançado): `statusAntes` é a coluna de onde ele sai.
      const modelo: ModeloObrig = { origem: v.origem, status_desenvolvimento: v.statusAntes, ordem_criacao_enviada: true, lancado: false, status_planejamento: v.statusPlanejamento ?? null };
      const plano = planoMoverEtapa({ modeloId, para: v.para, origem: v.origem, cfg: v.cfg, cond: v.cond, modelo, obrig: v.obrig ?? obrigTela });
      if (plano.tipo === "rpc") return { tipo: "auto", r: await kanbanMover(plano.modeloId, plano.para) };
      if (plano.tipo === "bloqueado") return { tipo: "bloqueado", faltando: plano.faltando };
      if (plano.tipo === "bloqueado_obrig") return { tipo: "bloqueado_obrig", faltando: plano.faltando };
      // M3: devolve o status GRAVADO — se um guard do servidor redirecionou, o toast/cache
      // refletem o destino REAL, não o `v.para` pedido. Payload = SÓ `status_desenvolvimento`
      // (`plano.payload`, M5b) — nunca toca `motivo_cancelamento`.
      const { data, error } = await supabase
        .from("modelos")
        .update(plano.payload)
        .eq("id", plano.modeloId)
        .select("status_desenvolvimento")
        .single();
      if (error) throw error;
      await supabase.rpc("marcar_etapa_verificada", { _modelo_id: modeloId, _etapa: "kanban" });
      return { tipo: "hoje", status: (data?.status_desenvolvimento as string | null) ?? v.para };
    },
    onSuccess: (res, v) => {
      const board = boardDaLoja(v.cfg);
      if (res.tipo === "bloqueado") {
        toast.error(mensagemBloqueioHoje(res.faltando));
        return;
      }
      if (res.tipo === "bloqueado_obrig") {
        toast.error(textoParaSairDaEtapa(res.faltando));
        return;
      }
      let novo: string | null;
      if (res.tipo === "auto") {
        novo = res.r.status;
        const t = toastDoMover(res.r, v.para, board, v.statusAntes, v.fixadoAntes);
        if (t?.tipo === "error") toast.error(t.texto);
        else if (t?.tipo === "success") toast.success(t.texto);
        else if (t) toast.info(t.texto);
      } else {
        novo = res.status;
        // M3: o servidor pode ter devolvido uma coluna DIFERENTE da pedida (guard redirecionou)
        // — toast neutro nomeando o destino real, em vez de afirmar que foi pra onde o usuário pediu.
        if (novo && novo !== v.para) toast.info(`O card ficou em "${labelDaColuna(novo, board)}".`);
        else toast.success(`Card movido para "${labelDaColuna(novo, board)}".`);
      }
      qc.setQueryData(["modelo", modeloId], (old: any) => (old ? { ...old, status_desenvolvimento: novo } : old));
    },
    onError: (e: any) => {
      // M2: espelha o board — se o servidor recusou por "Kanban automático desligado" (a config
      // que a ficha leu ficou desatualizada), invalida a key da config pra reler antes da próxima tentativa.
      if (e?.code === "P0001" && String(e?.message ?? "").includes("Kanban automático está desligado") && tenantId) {
        qc.invalidateQueries({ queryKey: ["tenant-plan-ficha-config", tenantId] });
      }
      toast.error(mensagemErro(e, "Erro ao mover o card"));
    },
    onSettled: () => invalidarAposMoverEtapa(qc, modeloId),
  });
}
