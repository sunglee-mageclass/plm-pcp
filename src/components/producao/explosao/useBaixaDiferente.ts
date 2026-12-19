// "Baixa diferente da metragem" (Deploy B, plano D7): lê o detector único `explosao_baixa_divergencias()` UMA vez e entrega a lista para a lista da Explosão (chip) e para o card (chip + faixa).
// A leitura é só AVISO: se o banco ainda não tem a função, ou a consulta falha, a tela segue como hoje (sem chip, sem faixa, sem mensagem de erro) — por isso o `queryFn` NUNCA lança
// (devolve lista vazia; sem lançar também não há tentativas repetidas). A chave NÃO começa com `explosao-` de propósito: não entra no "recarregando"/"Tentar de novo" do card.
// Ao vivo: entra no mapa de invalidação do Realtime junto da lista da Explosão (`BUSINESS_KEY_TOKENS.modelos`).
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerBaixaDivergencias, type BaixaDivergencia } from "@/lib/explosao";

export const CHAVE_BAIXA_DIFERENTE = "producao-explosao-baixa-diferente";

export function useBaixaDiferente() {
  return useQuery<BaixaDivergencia[]>({
    queryKey: [CHAVE_BAIXA_DIFERENTE],
    queryFn: async () => {
      try {
        const { data, error } = await supabase.rpc("explosao_baixa_divergencias" as any);
        if (error) return []; // função ausente / sem permissão / rede: sem aviso, sem erro (a tela não depende disto)
        return lerBaixaDivergencias(data);
      } catch {
        return [];
      }
    },
  });
}
