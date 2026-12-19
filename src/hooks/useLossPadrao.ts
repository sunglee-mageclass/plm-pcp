// % Loss padrão da loja (`tenant_config.loss_padrao`) para a linha NOVA de tecido, aviamento e insumo nascer com ele (loss-geral T9, spec §4.3).
// `undefined` = ainda não sei (carregando ou erro de rede): a linha nasce 0, como antes, e o campo continua editável — nunca trava a tela.
// Loja sem padrão (coluna NULL) = 0 (igual a hoje). O padrão entra SÓ onde a linha é CRIADA; quem LÊ linha que já existe nunca o consulta.
// queryKey própria, com a loja. Começa por "tenant_config", então o realtime (`matchesTable("tenant_config", …)`) a refaz quando alguém
// salva a Config da Loja — sem entrada extra em `TENANT_CONFIG_EXTRA_KEYS`.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { lossInicial } from "@/lib/loss-qtd";

export function useLossPadrao(): number | undefined {
  const tenantId = useActiveTenantId();
  const { data } = useQuery({
    queryKey: ["tenant_config", "loss_padrao", tenantId],
    enabled: !!tenantId,
    queryFn: async () => {
      // Coluna nova fora do types.ts → cast (CLAUDE.md).
      const { data, error } = await (supabase.from("tenant_config") as any).select("loss_padrao").eq("tenant_id", tenantId).maybeSingle();
      if (error) throw error;
      return lossInicial(data?.loss_padrao);
    },
  });
  return data;
}
