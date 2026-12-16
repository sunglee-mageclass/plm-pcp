import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import type { OpcoesEntrada } from "@/lib/entrada-sugestoes";

/**
 * OC Tecido › campo "Entrada" — as OPÇÕES das sugestões, vindas do servidor numa ida só: RPC `opcoes_entrada_oc_tecido()` →
 * `{ colecoes: [{id, nome, subcolecoes}], meses: [{ordem, rotulo}], anos: [] }` (loja ativa; coleções do OTB + texto livre dos cards, meses da loja,
 * anos). Desenho: docs/superpowers/specs/2026-12-16-oc-tecido-campo-entrada-design.md §3.3.
 *
 * Falha NÃO é "sem opções": o erro SOBE (`if (error) throw error`) e a 1ª carga com falha vira `erro` + "Tentar de novo"; o campo segue como texto
 * livre e o Salvar não trava (dado só nasce de escolha na lista — R9). Falha de refetch com dado guardado mantém o último dado bom.
 */

const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Resposta crua da RPC → `OpcoesEntrada` (defensivo: lista ausente = vazia; linha sem nome/rótulo e mês fora de 1..12 são descartados; `null` = tudo vazio). */
export function normalizarOpcoesEntrada(data: unknown): OpcoesEntrada {
  const d = (data ?? {}) as { colecoes?: unknown; meses?: unknown; anos?: unknown };
  const colecoes: OpcoesEntrada["colecoes"] = [];
  for (const c of Array.isArray(d.colecoes) ? d.colecoes : []) {
    const nome = texto((c as { nome?: unknown } | null)?.nome);
    if (nome === "") continue;
    const id = (c as { id?: unknown }).id;
    const subs = (c as { subcolecoes?: unknown }).subcolecoes;
    colecoes.push({
      id: typeof id === "string" && id !== "" ? id : null,
      nome,
      subcolecoes: (Array.isArray(subs) ? subs : []).map(texto).filter((s) => s !== ""),
    });
  }
  const meses: OpcoesEntrada["meses"] = [];
  for (const m of Array.isArray(d.meses) ? d.meses : []) {
    const rotulo = texto((m as { rotulo?: unknown } | null)?.rotulo);
    const bruto = (m as { ordem?: unknown } | null)?.ordem;
    const ordem = typeof bruto === "number" ? bruto : typeof bruto === "string" && bruto.trim() !== "" ? Number(bruto) : NaN;
    if (rotulo !== "" && Number.isInteger(ordem) && ordem >= 1 && ordem <= 12) meses.push({ ordem, rotulo });
  }
  const anos = (Array.isArray(d.anos) ? d.anos : [])
    .map((a) => (typeof a === "number" ? String(a) : texto(a)))
    .filter((a) => a !== "");
  return { colecoes, meses, anos };
}

export function useOpcoesEntradaOc(): {
  opcoes: OpcoesEntrada | undefined;
  carregando: boolean;
  /** A 1ª carga FALHOU (depois do retry) e não há dado: o campo mostra "Sugestões indisponíveis." + "Tentar de novo". */
  erro: boolean;
  /** Relendo depois de uma falha (o botão vira "Tentando…" e o aviso não some). */
  tentando: boolean;
  tentarDeNovo: () => void;
} {
  const tenantId = useActiveTenantId();
  const { data, isLoading, isFetching, errorUpdateCount, refetch } = useQuery({
    queryKey: ["opcoes-entrada-oc-tecido", tenantId],
    enabled: !!tenantId,
    retry: 1,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<OpcoesEntrada> => {
      const { data, error } = await supabase.rpc("opcoes_entrada_oc_tecido" as any);
      if (error) throw error;
      return normalizarOpcoesEntrada(data);
    },
  });
  // `errorUpdateCount > 0` (e não `isError`): durante o "Tentar de novo" o RQ volta o status para "pending" (sem dado), mas a falha NÃO some da tela.
  const erro = data === undefined && errorUpdateCount > 0;
  return {
    opcoes: data,
    carregando: isLoading,
    erro,
    tentando: erro && isFetching,
    tentarDeNovo: () => {
      void refetch();
    },
  };
}
