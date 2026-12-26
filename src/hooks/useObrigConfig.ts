// Campos obrigatórios em 2 níveis (Deploy E, Task 8) — leitura da config pelas telas (a Config da Loja e, depois, as Tasks 9, 10 e 10B).
//
//  • `useObrigPermitidos(loja)` — o NÍVEL 1: o que a loja PODE exigir (`tenant_config_obrig_permitidos.campos`; a loja só LÊ, quem grava é a RPC do super admin).
//    queryKey `["obrig-permitidos", loja]`. A tabela não está na publicação do Realtime, então esta key NÃO se refaz sozinha quando o super admin salva em outra aba:
//    quem grava a lista invalida a key (`CamposObrigatoriosSuperAdminCard`); as outras telas a veem ao refazer a leitura (foco da janela/abrir a tela) — o banco é quem julga.
//  • `useObrigConfig(loja)` — a config inteira (`ObrigConfig` de `@/lib/obrigatorios/regra`): nível 1 + `obrig_colunas` + `obrig_exige_envio` da loja + o quadro (`status_kanban`) e a etapa da REF (`ref_exibir_status`) que a coluna da REF de REF / SKU precisa. A leitura da loja usa a key
//    `["tenant_config", "obrig", loja]`, que começa por "tenant_config" e por isso já se refaz pelo Realtime quando alguém salva a Config da Loja.
//
// ⚠️ NUNCA decidir "nada é exigido" a partir de `cfg` sem olhar `pronto`/`erro`: carregando ou com erro `cfg` vem VAZIO (nada exigido), que NÃO é o mesmo que "a loja não exige nada".
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { lerObrigConfig, type ObrigConfig } from "@/lib/obrigatorios/regra";

export const chaveObrigPermitidos = (tenantId: string | null) => ["obrig-permitidos", tenantId] as const;
export const chaveObrigConfigLoja = (tenantId: string | null) => ["tenant_config", "obrig", tenantId] as const;

/** Sem linha (a loja nunca teve lista) = lista vazia — resposta de verdade. Erro de leitura LANÇA (nunca vira lista vazia). */
export async function lerObrigPermitidos(tenantId: string): Promise<string[]> {
  // Tabela nova fora do types.ts → cast (CLAUDE.md). O `eq` é necessário: o super admin enxerga as linhas de todas as lojas.
  const { data, error } = await (supabase.from("tenant_config_obrig_permitidos" as any) as any).select("campos").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw error;
  return lerObrigConfig(null, data).permitidos;
}

async function lerConfigObrigDaLoja(tenantId: string): Promise<{ obrig_colunas?: unknown; obrig_exige_envio?: unknown; status_kanban?: unknown; ref_exibir_status?: unknown } | null> {
  const { data, error } = await (supabase.from("tenant_config") as any).select("obrig_colunas, obrig_exige_envio, status_kanban, ref_exibir_status").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw error;
  return data ?? null; // loja sem linha em tenant_config = padrões do banco
}

export type EstadoObrigPermitidos = {
  /** `undefined` = ainda não sei (carregando ou erro). Nunca use `?? []` para decidir "vazio". */
  permitidos: string[] | undefined;
  pronto: boolean;
  /** A leitura falhou e não há valor anterior (continua `true` enquanto o "Tentar de novo" refaz a leitura). */
  erro: boolean;
  tentando: boolean;
  tentarDeNovo: () => void;
};

export function useObrigPermitidos(tenantId: string | null): EstadoObrigPermitidos {
  const q = useQuery({
    queryKey: chaveObrigPermitidos(tenantId),
    enabled: !!tenantId,
    retry: 1, // ~1 s até o erro (em vez de ~7 s): a tela mostra o aviso com "Tentar de novo"
    queryFn: () => lerObrigPermitidos(tenantId!),
  });
  return {
    permitidos: q.data,
    pronto: q.data !== undefined,
    // `errorUpdateCount > 0` (e não `isError`): durante o "Tentar de novo" de uma 1ª carga que falhou o RQ devolve o status a "pending", e o aviso sumiria para "Carregando…" no meio
    // da nova tentativa (mesma regra de `useTenantModules`/`useActiveTenant`). Com dado guardado (falha de refetch) nunca é `erro`.
    erro: q.data === undefined && q.errorUpdateCount > 0,
    tentando: q.isFetching,
    tentarDeNovo: () => void q.refetch(),
  };
}

export type EstadoObrigConfig = { cfg: ObrigConfig; pronto: boolean; erro: boolean };

export function useObrigConfig(tenantId: string | null): EstadoObrigConfig {
  const perm = useObrigPermitidos(tenantId);
  const loja = useQuery({
    queryKey: chaveObrigConfigLoja(tenantId),
    enabled: !!tenantId,
    retry: 1,
    queryFn: () => lerConfigObrigDaLoja(tenantId!),
  });
  const pronto = perm.pronto && loja.data !== undefined;
  const erro = perm.erro || (loja.isError && loja.data === undefined);
  // `cfg` com identidade estável enquanto as leituras não mudam (as telas o usam como dependência de `useMemo`)
  const cfg = useMemo(() => lerObrigConfig(loja.data ?? null, perm.permitidos ?? []), [loja.data, perm.permitidos]);
  return { cfg, pronto, erro };
}
