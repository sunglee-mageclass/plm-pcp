// A leitura do serviço de OFICINA (externo) de um CAD na ficha da Expedição (CQ Pré), numa fonte só: o botão "Oficina" da barra de ações e o diálogo de desconto/multa (`OficinaServicoDialog`) usam a MESMA
// queryKey e a MESMA função de leitura, então nunca há duas consultas diferentes sobre o mesmo dado (e o que o diálogo salva atualiza o cache que o botão lê).
//  • `undefined` = carregando (ou a 1ª leitura falhou); `null` = a leitura voltou OK e NÃO há serviço de Oficina; objeto = há serviço.
//  • o botão só aparece com objeto, ou quando a leitura FALHOU (a pessoa abre o diálogo e vê o erro com "Tentar de novo"): `botaoOficinaVisivel`.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const chaveOficinaServico = (cadId: string | undefined) => ["cq-oficina-servico", cadId] as const;

/** `ativo`: quem lê decide quando buscar (o diálogo só com ele aberto; a barra de ações sempre que a ficha está no CQ Pré). */
export function useCqOficinaServico(cadId: string | undefined, ativo: boolean) {
  return useQuery({
    queryKey: chaveOficinaServico(cadId),
    enabled: ativo && !!cadId,
    retry: 1, // [camada C3 · B1] aviso honesto em ~1s, não nos 3 retries padrão (~7s)
    queryFn: async () => {
      const { data, error } = await supabase.rpc("cq_oficina_servico" as any, { _cad_id: cadId });
      if (error) throw error;
      return (data ?? null) as any;
    },
  });
}

/** Quando o botão "Oficina" aparece: há serviço (objeto) → sim; leitura OK sem serviço (`null`) → não; carregando → não; a leitura falhou e não há dado → sim (para abrir e ver o erro). Refetch com erro depois de um dado mantém o último dado. */
export function botaoOficinaVisivel(q: { data: unknown; isError: boolean }): boolean {
  if (q.data !== undefined) return q.data !== null;
  return q.isError;
}
