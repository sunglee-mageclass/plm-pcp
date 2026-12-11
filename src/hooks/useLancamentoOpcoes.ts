import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import {
  LANCAMENTOS_PADRAO,
  ehErroTabelaAusente,
  ehListaPadrao,
  nomeLancamento,
  normalizarLancamentoOpcoes,
  opcoesLancamento,
  type LancamentoOpcao,
} from "@/lib/lancamentos-opcoes";

/** queryKey ÚNICA das opções de lançamento da loja (todas as telas leem esta; o card de Atributos invalida esta). */
export const chaveLancamentoOpcoes = (tenantId: string) => ["lancamento-opcoes", tenantId] as const;

/**
 * Lê `lancamento_opcoes` da loja ativa (select direto; types.ts não tem a tabela nova → `as any`). Lista vazia ou banco SEM a tabela
 * (42P01/PGRST205) = o padrão 1..5. Qualquer outro erro SOBE (padrão Backend F1: o React Query mantém o último valor bom no refetch).
 * Compartilhada com quem lê fora de componente (Exportar, Relatório) via `qc.fetchQuery`.
 */
export async function buscarLancamentoOpcoes(tenantId: string): Promise<LancamentoOpcao[]> {
  const { data, error } = await (supabase.from("lancamento_opcoes" as any) as any)
    .select("id, numero, nome")
    .eq("tenant_id", tenantId)
    .order("numero");
  if (error) {
    if (ehErroTabelaAusente(error)) return [...LANCAMENTOS_PADRAO];
    throw error;
  }
  return normalizarLancamentoOpcoes(data);
}

/**
 * O "Lançamento" configurável da loja ativa. `lista` SEMPRE é usável (enquanto carrega ou se a 1ª carga falhou = padrão 1..5 — o
 * `nome()` cai no próprio número, a tela nunca quebra); `pronto` = a lista do banco já chegou (quem decide por NOME — Importar,
 * Exportar — espera por ele).
 */
export function useLancamentoOpcoes() {
  const tenantId = useActiveTenantId();
  const q = useQuery({
    queryKey: chaveLancamentoOpcoes(tenantId),
    enabled: !!tenantId,
    retry: 1,
    queryFn: () => buscarLancamentoOpcoes(tenantId),
  });
  const lista = q.data ?? (LANCAMENTOS_PADRAO as LancamentoOpcao[]);
  const opcoes = useMemo(() => opcoesLancamento(lista), [lista]);
  return {
    lista,
    /** Opções (id = número em texto, nome) na ordem do número — para selects/filtros. Com valor órfão use `opcoesLancamento(lista, atual)`. */
    opcoes,
    /** Nome exibível do número gravado ('3' → "Verão"); órfão → o próprio número; vazio → "". */
    nome: (numero: string | number | null | undefined) => nomeLancamento(lista, numero),
    pronto: q.data !== undefined,
    /** A 1ª carga falhou (sem valor anterior). */
    erro: q.data === undefined && q.isError,
    /** A lista é a do padrão (sem linhas no banco: tabela ausente ou vazia). */
    ehPadrao: ehListaPadrao(lista),
    refetch: q.refetch,
  };
}
