// O custo do card (`modelos.custo_fechado_em`) está fechado? Leitura PRÓPRIA dos cards de produto comprado (o `select` do Sheet não traz o campo): só roda quando o produto tem card E OC
// (é o único caso em que a resposta importa — E-d3, "a OC está diferente do produto porque o custo está fechado") e o card está ABERTO (quem chama passa `enabled = open && ocDifere`: uma consulta por card da lista seria N+1).
// Erro de leitura NÃO vira "aberto": `isError` sobe para a tela dizer que não carregou. Nenhuma linha (`data == null`) também é erro — o card existe, então "sem linha" é leitura que não chegou, nunca "aberto".
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const CUSTO_FECHADO_MODELO_KEY = "modelo-custo-fechado";

export function useCustoFechadoModelo(modeloId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: [CUSTO_FECHADO_MODELO_KEY, modeloId],
    enabled: !!modeloId && enabled,
    staleTime: 0,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.from("modelos").select("custo_fechado_em").eq("id", modeloId as string).maybeSingle();
      if (error) throw error;
      if (data == null) throw new Error("modelo_nao_encontrado");
      return !!(data as { custo_fechado_em?: string | null } | null)?.custo_fechado_em;
    },
  });
}
