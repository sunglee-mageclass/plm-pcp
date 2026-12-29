// A Expedição já confirmou o recebimento deste produto? (Deploy F / 71º — trava das etapas anteriores; regra: docs/regras/cq-e-direcionamento.md.)
// Leitura PRÓPRIA do servidor (origem em `modelos` + status do CQ em `controle_qualidade` pelo CAD do modelo), nunca a origem do formulário em edição:
// a trava não pode depender de um campo que a mesma pessoa está mudando. Erro de leitura ou CAD/CQ ainda inexistente = NÃO trava (o servidor recusa de qualquer jeito).
// `staleTime: 0` + refetch ao voltar o foco: quem desmarcou a confirmação em outra aba destrava esta tela ao voltar para ela; as telas que já têm canal ao vivo
// (`useColabRegistro` com `tabelasExtra`) também chamam `invalidarExpTrava` quando o servidor muda.
import { useCallback } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { expedicaoTrava, origemCongelada } from "@/lib/exp-trava";

export const EXP_TRAVA_KEY = "exp-trava";

export interface LeituraExpTrava {
  origem: string | null;
  statusCq: string | null;
}

/** Invalida a leitura da trava de UM produto (todas as telas que a usam). */
export function invalidarExpTrava(qc: QueryClient, modeloId: string | null | undefined): void {
  if (!modeloId) return;
  void qc.invalidateQueries({ queryKey: [EXP_TRAVA_KEY, modeloId] });
}

export interface EstadoExpTrava {
  /** produto INTERNO com o recebimento confirmado: serviços até a costura, Explosão e material/grade do card travados. */
  trava: boolean;
  /** CQ confirmado em QUALQUER origem: a origem do produto não troca. */
  congelada: boolean;
  origem: string | null | undefined;
  statusCq: string | null | undefined;
  /** a leitura ainda não chegou (primeira carga). Enquanto carrega, `trava` é false. */
  carregando: boolean;
  /** a leitura falhou (a tela segue destravada; o servidor recusa se for o caso). */
  erro: boolean;
}

/** A leitura do servidor (a MESMA do hook e do `reLerExpTrava`): origem do modelo + status do CQ pelo CAD dele. Lança em erro de leitura. */
export async function lerExpTravaDoServidor(modeloId: string): Promise<LeituraExpTrava> {
  const [mod, cad] = await Promise.all([
    supabase.from("modelos").select("origem").eq("id", modeloId).maybeSingle(),
    supabase.from("cad").select("id").eq("modelo_id", modeloId).limit(1),
  ]);
  if (mod.error) throw mod.error;
  if (cad.error) throw cad.error;
  // modelo sem linha = leitura que não chegou (nunca "interno"): erro, não trava
  if (mod.data == null) throw new Error("modelo_nao_encontrado");
  const cadId = ((cad.data ?? []) as Array<{ id: string }>)[0]?.id;
  let statusCq: string | null = null;
  if (cadId) {
    const cq = await supabase.from("controle_qualidade").select("status").eq("cad_id", cadId).limit(1);
    if (cq.error) throw cq.error;
    statusCq = ((cq.data ?? []) as Array<{ status: string | null }>)[0]?.status ?? null;
  }
  return { origem: (mod.data as { origem: string | null }).origem ?? null, statusCq };
}

export function expTravaQueryKey(modeloId: string | null | undefined, tela: string) {
  return [EXP_TRAVA_KEY, modeloId, tela] as const;
}

/**
 * Relê a trava NA HORA (staleTime 0, mesma queryKey do hook, então o cache da tela também se atualiza). Para quem vai GRAVAR MATERIAL em várias chamadas separadas (o banco
 * também recusa a gravação direta em `modelo_etiquetas`, gatilho da 999930; a releitura evita o Salvar pela metade): "leitura carregando, em erro ou velha" não pode valer como "destravado". Devolve `null` quando a leitura falhou ou não veio
 * (o chamador FECHA na dúvida: nada de material é gravado e o Salvar é abortado com `TEXTO_EXP_TRAVA_NAO_CONFERIDA`).
 */
export async function reLerExpTrava(qc: QueryClient, modeloId: string, tela: string): Promise<{ trava: boolean; congelada: boolean } | null> {
  try {
    const dado = await qc.fetchQuery({ queryKey: expTravaQueryKey(modeloId, tela), queryFn: () => lerExpTravaDoServidor(modeloId), staleTime: 0, retry: false });
    if (!dado) return null;
    return { trava: expedicaoTrava({ origem: dado.origem, statusCq: dado.statusCq }), congelada: origemCongelada({ statusCq: dado.statusCq }) };
  } catch {
    return null;
  }
}

/** `tela` entra só na chave (uma chave por tela); o dado é o mesmo. */
export function useExpTrava(tela: string, modeloId: string | null | undefined, enabled = true): EstadoExpTrava & { refazer: () => void } {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: expTravaQueryKey(modeloId, tela),
    enabled: !!modeloId && enabled,
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: () => lerExpTravaDoServidor(modeloId as string),
  });
  const dado = q.data;
  const refazer = useCallback(() => invalidarExpTrava(qc, modeloId), [qc, modeloId]);
  return {
    trava: dado ? expedicaoTrava({ origem: dado.origem, statusCq: dado.statusCq }) : false,
    congelada: dado ? origemCongelada({ statusCq: dado.statusCq }) : false,
    origem: dado?.origem,
    statusCq: dado?.statusCq,
    carregando: !!modeloId && enabled && q.isPending && !q.isError,
    erro: q.isError,
    refazer,
  };
}
