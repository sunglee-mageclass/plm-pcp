// Os tamanhos da grade da loja (`tenant_config.tamanhos_grade`), na ordem em que a loja os cadastrou — as colunas do Sheet "Medidas da Peça" (CQ do PCP) e a
// ordem da Proporção. Loja sem a coluna preenchida cai na grade padrão (como as outras telas de grade). Erro de leitura LANÇA (regra "carregar sem enganar",
// docs/regras/colaboracao-e-carga.md): quem usa mostra o aviso com "Tentar de novo" e não deixa gravar em cima de colunas que não chegaram; um refetch que
// falha depois de uma carga boa mantém o último dado. A key começa em "tenant_config": o mapa de realtime a refaz quando a loja muda a grade.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";

/** A grade padrão quando a loja ainda não configurou `tamanhos_grade` (a mesma das outras telas). */
export const TAMANHOS_PADRAO_DA_LOJA = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];

export function useTamanhosDaLoja(): { tamanhos: string[]; carregando: boolean; erro: boolean; tentando: boolean; tentarDeNovo: () => void } {
  const tenantId = useActiveTenantId();
  const q = useQuery({
    queryKey: ["tenant_config", "tamanhos_grade", tenantId],
    enabled: !!tenantId,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.from("tenant_config").select("tamanhos_grade").eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      const raw = (data as { tamanhos_grade?: unknown } | null)?.tamanhos_grade;
      return Array.isArray(raw) && raw.length > 0 ? raw.map(String) : TAMANHOS_PADRAO_DA_LOJA;
    },
  });
  return {
    tamanhos: q.data ?? [],
    carregando: q.data === undefined && q.errorUpdateCount === 0,
    erro: q.data === undefined && q.errorUpdateCount > 0,
    tentando: q.isFetching,
    tentarDeNovo: () => void q.refetch(),
  };
}
