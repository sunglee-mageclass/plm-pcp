import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { opcoesDeColecao, type ClienteMural } from "@/lib/mural/consulta";
import type { MuralColecao } from "@/lib/mural/tipos";

/**
 * queryKey das OPÇÕES do filtro de coleção do Mural. O 1º elemento é o mesmo token do quadro (`"mural-dados"`): o Realtime de `modelos`/`colecoes` refaz as
 * opções junto (coleção nova, ou card novo numa coleção só em texto). O 2º elemento (`"opcoes"`) a separa da key do quadro (`["mural-dados", loja, ids, textos]`).
 */
export const chaveOpcoesMural = (tenantId: string) => ["mural-dados", "opcoes", tenantId] as const;

export type MuralColecoes = {
  /** As coleções que o filtro pode escolher. `null` = ainda não há dado (carregando OU erro): NUNCA quer dizer "loja sem coleção". */
  opcoes: MuralColecao[] | null;
  /** 1ª carga em andamento (loja resolvendo OU leitura sem dado). */
  carregando: boolean;
  /** A 1ª carga falhou (sem dado anterior): a tela mostra o erro + "Tentar de novo". Falha de refetch mantém a última lista boa. */
  erro: boolean;
  tentarDeNovo: () => void;
};

/** As opções do filtro de coleção. Mesma regra de carga do `useMuralDados` (o erro SOBE no `queryFn`; nada de `data ?? []` para decidir "vazio"). */
export function useMuralColecoes(): MuralColecoes {
  const loja = useActiveTenant();
  const habilitado = !!loja.tenantId;

  const q = useQuery({
    queryKey: chaveOpcoesMural(loja.tenantId),
    enabled: habilitado,
    retry: 1, // ~1 s até o erro (em vez dos 3 retries padrão): a tela não fica em branco esperando o aviso
    queryFn: () => opcoesDeColecao(supabase as unknown as ClienteMural),
  });

  const falhouALeitura = habilitado && q.data === undefined && q.errorUpdateCount > 0;
  const erro = loja.erro || falhouALeitura;
  const carregando = !loja.erro && (!loja.resolvido || (habilitado && q.data === undefined && !falhouALeitura));

  const refetch = q.refetch;
  const tentarDeNovoLoja = loja.tentarDeNovo;
  const tentarDeNovo = useCallback(() => {
    if (loja.erro) tentarDeNovoLoja();
    else void refetch();
  }, [loja.erro, tentarDeNovoLoja, refetch]);

  return { opcoes: q.data ?? null, carregando, erro, tentarDeNovo };
}
