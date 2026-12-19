// % Loss padrão da loja (`tenant_config.loss_padrao`) para a linha NOVA de tecido, aviamento e insumo nascer com ele (loss-geral T9, spec §4.3).
// Loja sem padrão (coluna NULL) = 0 (igual a hoje). O padrão entra SÓ onde a linha é CRIADA; quem LÊ linha que já existe nunca o consulta.
// queryKey própria, com a loja. Começa por "tenant_config", então o realtime (`matchesTable("tenant_config", …)`) a refaz quando alguém
// salva a Config da Loja — sem entrada extra em `TENANT_CONFIG_EXTRA_KEYS`.
//
// Dois jeitos de ler:
// - `useLossPadrao()` → só o número. `undefined` = ainda não sei (carregando ou erro de rede): a linha nasce 0, como antes, e o campo
//   continua editável — nunca trava a tela. Serve onde a linha nasce NA FRENTE da pessoa (clicou "+ tecido", o campo aparece).
// - `useLossPadraoEstado()` → número + "já resolveu?" + `garantir()`. Serve onde a linha nasce SEM a pessoa ver (semente do "+ Novo", "Criar
//   vários cards", passo do Salvar): lá "carregando" NÃO pode virar 0 calado — espera a leitura terminar (sucesso OU erro) e só então decide.
//   Em erro segue com `undefined` (0 como hoje, ou o padrão do servidor nos pontos que omitem a chave) e NÃO trava.
import { useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { lossInicial } from "@/lib/loss-qtd";
import { comTeto, TETO_LEITURA_PADRAO_MS } from "@/lib/loss-padrao-nascimento";

const chaveLossPadrao = (tenantId: string) => ["tenant_config", "loss_padrao", tenantId] as const;

async function lerLossPadrao(tenantId: string): Promise<number> {
  // Coluna nova fora do types.ts → cast (CLAUDE.md).
  const { data, error } = await (supabase.from("tenant_config") as any).select("loss_padrao").eq("tenant_id", tenantId).maybeSingle();
  if (error) throw error;
  return lossInicial(data?.loss_padrao);
}

export type EstadoLossPadrao = {
  /** O padrão da loja (0 = loja sem padrão ou padrão zero). `undefined` = carregando OU erro de leitura. */
  valor: number | undefined;
  /** Já sei a resposta: uma leitura FEITA DEPOIS de abrir terminou (com sucesso OU com erro). Só então "não há padrão" é verdade. */
  resolvido: boolean;
  /** A leitura falhou (rede/servidor). `valor` fica `undefined`; quem nasce sem ver segue com 0 como hoje e NÃO trava a tela. */
  erro: boolean;
  /**
   * Espera a leitura (cache, em andamento ou nova) e devolve o padrão; erro, sem loja OU leitura que passa de `TETO_LEITURA_PADRAO_MS` (~3 s) →
   * `undefined` (tratado como erro de leitura: segue como hoje). NUNCA lança nem prende quem espera. Para o Salvar/Criar.
   */
  garantir: () => Promise<number | undefined>;
  /** Todos os padrões que esta tela já viu (ex.: [5, 7] se a Config da Loja mudou com a tela aberta). Para conferir linha vazia que nasceu com um padrão que mudou. */
  vistos: readonly number[];
};

export function useLossPadraoEstado(): EstadoLossPadrao {
  const tenantId = useActiveTenantId();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: chaveLossPadrao(tenantId),
    enabled: !!tenantId,
    retry: 1, // ~1 s até o erro (em vez dos 3 retries padrão, ~7 s): quem espera o padrão para semear não fica preso
    refetchOnMount: "always", // `resolvido` exige uma leitura FEITA DEPOIS de abrir (como a lista dos insumos padrão): garante essa leitura mesmo se um dia houver staleTime global
    queryFn: () => lerLossPadrao(tenantId),
  });
  const garantir = useCallback(async (): Promise<number | undefined> => {
    if (!tenantId) return undefined;
    // Cache bom → na hora; leitura em andamento → espera a MESMA; sem nada → lê. Erro OU leitura pendurada (rede caída, pausa offline) vira `undefined`
    // depois do teto — nunca trava o Salvar nem o lote (os cards/o card JÁ existem quando se espera aqui).
    return comTeto<number | undefined>(
      qc.ensureQueryData({ queryKey: chaveLossPadrao(tenantId), queryFn: () => lerLossPadrao(tenantId) }),
      TETO_LEITURA_PADRAO_MS,
      undefined,
    );
  }, [qc, tenantId]);
  const vistosRef = useRef<readonly number[]>([]);
  if (typeof q.data === "number" && !vistosRef.current.includes(q.data)) vistosRef.current = [...vistosRef.current, q.data];
  return {
    valor: q.data,
    resolvido: !!tenantId && q.isFetchedAfterMount && (q.isSuccess || q.isError),
    erro: q.isError,
    garantir,
    vistos: vistosRef.current,
  };
}

export function useLossPadrao(): number | undefined {
  return useLossPadraoEstado().valor;
}
