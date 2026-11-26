import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type KeywordsLoja = {
  /** O padrão da loja (`tenant_config.keywords`), aparado; vazio/ausente = null. SÓ vale quando `pronto`. */
  valor: string | null;
  /** true só depois de uma leitura bem-sucedida (`data !== undefined`; NÃO `isSuccess`, que cai a false num refetch com erro).
   *  Enquanto false o campo de Keywords do Sheet fica travado: sem o padrão, digitar "igual ao padrão" viraria texto próprio. */
  pronto: boolean;
  /** 1ª carga falhou (sem dado): o padrão é desconhecido, não "vazio". */
  erro: boolean;
  /** Relendo (botão "Tentando…"). */
  tentando: boolean;
  recarregar: () => void;
};

/** Normaliza o texto cru da coluna: aparado; só-espaços/vazio = null (mesma regra do servidor: `nullif(btrim(...),'')`). */
export function normalizarKeywordsLoja(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
}

/**
 * Keywords (SEO) padrão da loja — `tenant_config.keywords`. O Sheet do Planejamento mostra este padrão no produto que não tem
 * keywords próprias (`modelos.keywords` NULL = herda AO VIVO). A queryKey começa com "tenant-…": o Salvar da Config da Loja e o
 * Realtime de `tenant_config` a invalidam (`matchTenantConfig`, `realtime-invalidation-map.ts`). Falha de leitura LANÇA
 * (nunca "sem padrão" por engano); linha de config ausente = sucesso com null.
 */
export function useKeywordsLoja(tenantId: string | null | undefined): KeywordsLoja {
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: ["tenant-keywords-loja", tenantId],
    enabled: !!tenantId,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tenant_config")
        .select("keywords")
        .eq("tenant_id", tenantId as string)
        .maybeSingle();
      if (error) throw error;
      return { valor: normalizarKeywordsLoja((data as any)?.keywords) };
    },
  });
  const pronto = data !== undefined;
  return {
    valor: data?.valor ?? null,
    pronto,
    erro: isError && !pronto,
    tentando: isFetching && !pronto,
    recarregar: () => void refetch(),
  };
}
