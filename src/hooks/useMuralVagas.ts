import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenant } from "@/hooks/useActiveTenantId";
import { buscarTodas } from "@/lib/buscar-todas";
import type { VagaDoPlano } from "@/lib/mural/vagas";

/**
 * Mural — as duas LEITURAS que as vagas pedem ao abrir um diálogo (Task 10). Nenhuma é do quadro (`mural-dados`): só existem com o diálogo aberto.
 *
 * 1. `useMuralVagasPlano` — a lista de vagas do Plan. Tecido que o card novo pode ocupar (`mural_vagas_plano`, só leitura; D10: só as "simples"). A chave `mural-vagas-plano` NÃO está no mapa do Realtime:
 *    a lista nasce fresca a cada abertura (`gcTime: 0`) e o servidor confere de novo ao criar (`mural_plano_vaga_indisponivel`; a ação invalida esta chave). ⚠️ NÃO decide "vazio" por falha: erro é `erro`, nunca `[]`
 *    (a vaga única já marcada e o "Confirmar" dependem de saber). `carregando` vale também enquanto relê (depois de uma recusa, ou do "Tentar de novo"): o botão de criar fica desligado até a lista chegar.
 *    Desligada (`habilitado` falso: sem o módulo otb ou sem editar o Plan. Tecido) não pede nada e devolve lista vazia VERDADEIRA (o servidor devolveria `[]` do mesmo jeito).
 * 2. `useMuralTecidos` — os tecidos da loja (id, nome), por nome, para a "+ vaga" do grupo escolher o tecido de uma fila que ainda não existe. Paginada (o PostgREST corta em 1.000 sem erro). A key começa por
 *    `artigos`: o Realtime de `artigos` (tecido novo ou renomeado) a refaz.
 */
export const chaveVagasPlano = (tenantId: string, colecaoId: string, artigoId: string | null) => ["mural-vagas-plano", tenantId, colecaoId, artigoId] as const;

export type VagasDoPlano = { lista: VagaDoPlano[] | null; carregando: boolean; erro: boolean; tentarDeNovo: () => void };

const SEM_VAGAS_DO_PLANO: VagaDoPlano[] = [];

export function useMuralVagasPlano(colecaoId: string, artigoId: string | null, habilitado: boolean): VagasDoPlano {
  const loja = useActiveTenant();
  const ligado = habilitado && !!loja.tenantId && !!artigoId;
  const q = useQuery({
    queryKey: chaveVagasPlano(loja.tenantId, colecaoId, artigoId),
    enabled: ligado,
    retry: 1,
    gcTime: 0,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("mural_vagas_plano" as any, { _colecao_id: colecaoId, _artigo_id: artigoId });
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("A lista de vagas do Plan. Tecido veio em formato inesperado.");
      return (data as Array<Record<string, unknown>>).map((l): VagaDoPlano => ({
        slot_id: String(l.slot_id), nome: typeof l.nome === "string" ? l.nome : "",
        subcolecao_id: typeof l.subcolecao_id === "string" ? l.subcolecao_id : null, subcolecao_nome: typeof l.subcolecao_nome === "string" ? l.subcolecao_nome : null,
        posicao: typeof l.posicao === "number" ? l.posicao : null,
      }));
    },
  });
  const refetch = q.refetch;
  const tentarDeNovo = useCallback(() => { void refetch(); }, [refetch]);
  if (!ligado) return { lista: SEM_VAGAS_DO_PLANO, carregando: false, erro: false, tentarDeNovo };
  // `errorUpdateCount > 0` (e não `isError`): durante o "Tentar de novo" o status volta a "pending", mas o erro não some (mesma regra de `useMuralDados`)
  const erro = q.data === undefined && q.errorUpdateCount > 0 && !q.isFetching;
  return { lista: q.data ?? null, carregando: q.isFetching, erro, tentarDeNovo };
}

export type MuralTecido = { id: string; nome: string };
export type MuralTecidos = { tecidos: MuralTecido[] | null; carregando: boolean; erro: boolean; tentarDeNovo: () => void };

const collator = new Intl.Collator("pt-BR", { numeric: true });

export function useMuralTecidos(habilitado: boolean): MuralTecidos {
  const loja = useActiveTenant();
  const ligado = habilitado && !!loja.tenantId;
  const q = useQuery({
    queryKey: ["artigos", "mural-vagas-tecidos", loja.tenantId],
    enabled: ligado,
    retry: 1,
    queryFn: () => buscarTodas<{ id: string; nome: string | null }>((de, ate) =>
      (supabase.from("artigos") as any).select("id, nome").order("nome").order("id").range(de, ate)),
  });
  const refetch = q.refetch;
  const tentarDeNovo = useCallback(() => { void refetch(); }, [refetch]);
  const tecidos = useMemo<MuralTecido[] | null>(
    () => (q.data ? q.data.map((a) => ({ id: a.id, nome: (a.nome ?? "").trim() || "Tecido sem nome" })).sort((a, b) => collator.compare(a.nome, b.nome) || collator.compare(a.id, b.id)) : null),
    [q.data],
  );
  const erro = q.data === undefined && q.errorUpdateCount > 0 && !q.isFetching;
  return { tecidos, carregando: ligado && q.data === undefined && !erro, erro, tentarDeNovo };
}
