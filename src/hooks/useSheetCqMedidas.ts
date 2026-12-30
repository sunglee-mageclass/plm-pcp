// Leitura do registro do CQ do PCP para o bloco "Medidas do CQ do PCP" do Sheet do Planejamento (pós-F, Task 2). SELECT direto e leve (4 colunas, 1 modelo), sem tocar na consulta grande do card.
//  • A regra de acesso do banco (`producao_cq_pcp_sel`: loja + `user_can_view`) já filtra: quem não pode ver o CQ do PCP recebe a lista VAZIA, sem erro → `null` → o bloco não aparece, sem mensagem.
//  • Lista, não `.maybeSingle()`: a FK `modelo_id` não é UNIQUE (1:1 por gatilho; duas linhas dariam erro). Pega-se a primeira.
//  • Erro de leitura LANÇA (nunca vira "sem registro"): quem desenha decide pelo `data === undefined` (um refetch que falha depois de uma carga boa mantém o último dado) — "carregar sem enganar".
//  • A queryKey é escrita SÓ aqui; o mapa de Realtime (`producao_cq_pcp`) a conhece pelo mesmo nome: salvar, confirmar ou reabrir o CQ (outra pessoa) refaz o bloco ao vivo.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { montarRegistroSheet, type RegistroSheetCq } from "@/lib/sheet-cq-medidas";

export const CHAVE_SHEET_CQ_MEDIDAS = (modeloId: string | null) => ["sheet-cq-pcp-medidas", modeloId] as const;

export function useSheetCqMedidas(modeloId: string | null) {
  return useQuery<RegistroSheetCq | null>({
    queryKey: CHAVE_SHEET_CQ_MEDIDAS(modeloId),
    enabled: !!modeloId,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await (supabase.from("producao_cq_pcp" as any) as any)
        .select("status, linhas, confirmado_em, confirmado_por_nome")
        .eq("modelo_id", modeloId);
      if (error) throw error;
      return montarRegistroSheet(data);
    },
  });
}
