import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { resolverModulos } from "@/hooks/useTenantModules";
import { etapasDoQuadro, type EtapasDoQuadro } from "@/lib/mural/etapas";

/**
 * queryKey da config que dá o nome às etapas da peça. O 1º elemento começa por "tenant-": é isso que faz o Realtime de `tenant_config` e o salvar da Config da Loja a refazerem
 * (`matchTenantConfig`, `realtime-invalidation-map.ts`): renomear uma coluna do kanban na Config muda o nome na peça sem recarregar. Já a ETAPA da peça (o status do card) vem na leitura do quadro
 * (`["mural-dados", …]`), que o Realtime de `modelos` refaz.
 */
export const chaveEtapasMural = (tenantId: string) => ["tenant-mural-etapas", tenantId] as const;

export type MuralEtapas = {
  /** As 2 linhas de etapa prontas para o quadro. `null` = ainda não há dado (carregando OU erro): NUNCA quer dizer "loja sem etapas". */
  etapas: EtapasDoQuadro | null;
  /** 1ª carga em andamento (loja resolvendo OU leitura sem dado). */
  carregando: boolean;
  /** A 1ª carga falhou (sem dado anterior): o quadro mostra o erro + "Tentar de novo". Falha de refetch mantém a última config boa. */
  erro: boolean;
  tentarDeNovo: () => void;
};

/**
 * A config da loja ativa que o quadro usa para escrever "Dev: <coluna>" e "PL: <etapa>" em cada peça (Task 16E): lida UMA vez, não por peça (`tenant_config` inteira, como `useKanbanConfig`: coluna que ainda não
 * existe só vem ausente). O `modules` da própria linha diz se as Etapas PL estão ligadas (`resolverModulos`: `etapas_pl` vem desligado de fábrica). Loja sem linha de config (sem erro) é sucesso: o quadro padrão.
 * Mesma regra de carga do `useMuralColecoes`: o erro SOBE no `queryFn` (nunca "vazio" por `data ?? []`).
 */
export function useMuralEtapas(): MuralEtapas {
  const loja = useActiveTenant();
  const habilitado = !!loja.tenantId;

  const q = useQuery({
    queryKey: chaveEtapasMural(loja.tenantId),
    enabled: habilitado,
    retry: 1, // ~1 s até o erro (em vez dos 3 retries padrão): a tela não fica em branco esperando o aviso
    queryFn: async () => {
      const { data, error } = await supabase.from("tenant_config").select("*").eq("tenant_id", loja.tenantId).maybeSingle();
      if (error) throw error;
      // o objeto de fora distingue "loja sem linha de config" (`linha: null`, sucesso) de "ainda não carregou" (`data === undefined`)
      return { linha: (data ?? null) as Record<string, unknown> | null };
    },
  });

  const dado = q.data;
  const etapas = useMemo(
    () => (dado ? etapasDoQuadro(dado.linha, resolverModulos(dado.linha?.modules as Parameters<typeof resolverModulos>[0]).etapas_pl === true) : null),
    [dado],
  );

  const falhouALeitura = habilitado && q.data === undefined && q.errorUpdateCount > 0;
  const erro = loja.erro || falhouALeitura;
  const carregando = !loja.erro && (!loja.resolvido || (habilitado && q.data === undefined && !falhouALeitura));

  const refetch = q.refetch;
  const tentarDeNovoLoja = loja.tentarDeNovo;
  const tentarDeNovo = useCallback(() => {
    if (loja.erro) tentarDeNovoLoja();
    else void refetch();
  }, [loja.erro, tentarDeNovoLoja, refetch]);

  return { etapas, carregando, erro, tentarDeNovo };
}
