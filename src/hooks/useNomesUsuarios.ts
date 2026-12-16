import { useCallback, useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Os ids distintos e válidos (uuid), em ordem — a chave estável da consulta (nulo, vazio e lixo saem). */
export function idsDeUsuarios(ids: readonly (string | null | undefined)[]): string[] {
  const set = new Set<string>();
  for (const id of ids) if (typeof id === "string" && UUID.test(id)) set.add(id.toLowerCase());
  return [...set].sort();
}

/**
 * NOMES de quem confirmou a sobra / colocou o total de uma cor (E1, delta da sobra §13.7; S6 do plano): lê `public.users` (RLS "View users same tenant") só dos ids pedidos.
 * Devolve `nomeDe(id)` = o nome, ou NULL (sem id, usuário removido/de outra loja, ainda carregando ou falha de leitura) — a tela cai no texto SEM nome ("Esta cor está com total que não
 * se encaixa…", "Confirmado em …"), nunca quebra nem mostra o uuid. Sem FK para `users`: o usuário removido perde o nome, não a autoria. Nome em branco = sem nome.
 * queryKey `["nomes-usuarios", ids ordenados]`; nomes mudam raramente (staleTime 5 min) e a lista anterior fica na tela enquanto uma nova carrega.
 */
export function useNomesUsuarios(ids: readonly (string | null | undefined)[]): (id: string | null | undefined) => string | null {
  const lista = idsDeUsuarios(ids);
  const assinatura = lista.join(",");
  const chaves = useMemo(() => (assinatura ? assinatura.split(",") : []), [assinatura]);
  const { data } = useQuery({
    queryKey: ["nomes-usuarios", chaves],
    enabled: chaves.length > 0,
    staleTime: 5 * 60_000,
    retry: 1,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Record<string, string>> => {
      const { data: rows, error } = await supabase.from("users").select("id, nome").in("id", chaves);
      if (error) throw error;
      const mapa: Record<string, string> = {};
      for (const r of (rows ?? []) as { id: string; nome: string | null }[]) {
        const nome = typeof r.nome === "string" ? r.nome.trim() : "";
        if (nome) mapa[r.id.toLowerCase()] = nome;
      }
      return mapa;
    },
  });
  return useCallback(
    (id: string | null | undefined): string | null => (typeof id === "string" && data ? (data[id.toLowerCase()] ?? null) : null),
    [data],
  );
}
