// "Baixa diferente da metragem" (Deploy B, plano D7): lê o detector único `explosao_baixa_divergencias()` UMA vez e entrega a lista para a lista da Explosão (chip) e para o card (chip + faixa).
// A leitura é só AVISO: se o banco ainda não tem a função, ou a consulta falha, a tela segue como hoje (sem chip, sem faixa, sem mensagem de erro) — `data` fica `undefined` e quem lê trata como "sem aviso".
// O `queryFn` LANÇA o erro (nunca devolve `[]` no lugar dele): assim uma falha num REFETCH mantém o último dado bom (o chip e a faixa não somem por um soluço de rede) e só a 1ª carga com falha fica sem aviso.
// `retry: false`: o detector é uma consulta pesada e o aviso não é urgente — nada de repetir; o próximo evento ao vivo (Realtime) ou o foco da janela lê de novo.
// A chave NÃO começa com `explosao-` de propósito: não entra no "recarregando"/"Tentar de novo" do card.
// Ao vivo: entra no mapa de invalidação do Realtime junto da lista da Explosão (`BUSINESS_KEY_TOKENS.modelos`).
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerBaixaDivergencias, type BaixaDivergencia } from "@/lib/explosao";

export const CHAVE_BAIXA_DIFERENTE = "producao-explosao-baixa-diferente";

export function useBaixaDiferente() {
  return useQuery<BaixaDivergencia[]>({
    queryKey: [CHAVE_BAIXA_DIFERENTE],
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("explosao_baixa_divergencias" as any);
      if (error) throw error; // função ausente / sem permissão / rede: sem aviso na 1ª carga; num refetch o último dado bom fica
      return lerBaixaDivergencias(data);
    },
  });
}
