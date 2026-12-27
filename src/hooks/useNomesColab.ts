// O NOME de quem está na presença ao vivo vem do BANCO, pelo id da pessoa (`colab_nomes`, migration 999805) — nunca do que o canal entrega:
// o payload da presença é só `{}` e a chave `userId::abaId` é só uma chave. Assim ninguém na rede se apresenta com o nome de outra pessoa
// (o id da chave ainda é escolhido pelo cliente: resíduo aceito e documentado na migration) nem põe texto qualquer no quadro de outro.
// O banco só devolve nome de gente da loja ativa de quem pergunta (e dos super admins); quem não resolve (id desconhecido, de outra loja, sem nome,
// nome com "@", consulta que falhou) aparece como "Alguém". O hook nunca decide "ninguém" a partir de uma consulta que falhou: só rotula.
import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { nomeExibido } from "@/lib/realtime/topico";

/** O banco recusa mais de 200 ids por chamada (`colab_nomes_ids_demais`): pedidos maiores são partidos. */
const MAX_IDS_POR_CHAMADA = 200;
/** A chave de presença vem da rede: só id em formato de uuid vai para o banco (um id fora do formato derrubaria a chamada inteira para todos). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type LinhaNome = { user_id: string; nome: string | null };

/**
 * `userIds` → `Map<id, nome>` com UMA entrada por id pedido (os repetidos viram um só): o nome do banco (cortado em 80 caracteres), ou "Alguém".
 * O Map é estável enquanto os ids e a resposta não mudam (pode entrar em dependência de efeito/useMemo sem recriar nada). Enquanto a lista de ids muda, os nomes
 * já conhecidos continuam na tela (`keepPreviousData`); só o recém-chegado aparece como "Alguém" até a resposta.
 */
export function useNomesColab(userIds: string[]): Map<string, string> {
  const { user } = useAuth();
  const tenantId = useActiveTenantId();
  const pedidos = [...new Set(userIds)].sort();
  const chaveTodos = pedidos.join(",");
  const validos = pedidos.filter((id) => UUID.test(id)).map((id) => id.toLowerCase());
  const chaveValidos = [...new Set(validos)].join(",");
  const meuId = user?.id ?? "";

  const { data } = useQuery({
    // a loja ativa e a pessoa entram na chave: o que o banco devolve depende de quem pergunta e da loja ativa dela
    queryKey: ["colab-nomes", meuId, tenantId, chaveValidos],
    enabled: !!meuId && chaveValidos !== "",
    staleTime: 5 * 60_000,
    retry: 1,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<LinhaNome[]> => {
      const ids = chaveValidos.split(",");
      const linhas: LinhaNome[] = [];
      for (let i = 0; i < ids.length; i += MAX_IDS_POR_CHAMADA) {
        const { data: r, error } = await (supabase as any).rpc("colab_nomes", { _user_ids: ids.slice(i, i + MAX_IDS_POR_CHAMADA) });
        if (error) throw error;
        if (Array.isArray(r)) linhas.push(...(r as LinhaNome[]));
      }
      return linhas;
    },
  });

  return useMemo(() => {
    const doBanco = new Map<string, string | null>();
    for (const l of data ?? []) if (l && typeof l.user_id === "string") doBanco.set(l.user_id.toLowerCase(), l.nome);
    const out = new Map<string, string>();
    for (const id of chaveTodos === "" ? [] : chaveTodos.split(",")) out.set(id, nomeExibido(doBanco.get(id.toLowerCase())));
    return out;
  }, [data, chaveTodos]);
}
