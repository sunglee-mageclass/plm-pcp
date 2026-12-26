// Leitura e ações dos SKUs do card (F3.6 — seção "4. Códigos", F3.5b do SKU). SKU em PRÉVIA (spec
// 2026-09-25-sku-previa-regerar §4.2 — P-46 do dono): o Regerar e o SKU à mão NÃO gravam na hora. Ficam "a gravar"
// (useSkusAGravar — estado FORA do Draft, como as linhas de MO: R5); a prévia vem do SERVIDOR (RPC skus_previa — o MESMO
// plano da gravação, STABLE/só leitura) e o Salvar do card grava (aplicarAGravar → RPC aplicar_skus_modelo com a
// assinatura da prévia vista) DEPOIS do UPDATE do modelo. A 1ª geração segue automática pós-Salvar (gerarSeFaltar — spec
// SKU §4.2, R12; P-50 A da spec da prévia). Os wrappers conferem módulo, loja e EDITAR o Planejamento (_sku_guarda).
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import {
  MSG_REF_PREVIA_CALCULANDO, MSG_REF_PREVIA_DESCONHECIDA, RPC_REGERAR_REF_CARD, lerResultadoRegerarRef, mensagemRegerarRef,
} from "@/lib/ref-regerar";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import {
  deveGerarPrimeiraVez, lerMatriz, resumoGeracao, type ApelidoSigla, type CorSigla, type LinhaSku, type MatrizSkus,
} from "./sku-card";
import {
  MSG_PREVIA_CALCULANDO, MSG_PREVIA_DESCONHECIDA, SKUS_A_GRAVAR_VAZIO, chaveEntradaPrevia, comRegerar, digitarSku,
  entradaDaChave, lerPrevia, manterMeu, manuaisParaRpc, mensagemAplicarSkus, mensagemErroPrevia, modoPrevia, nadaAGravar,
  resumoAplicacao, semManual, type LinhaPrevia, type PreviaSkus, type SkusAGravar,
} from "./sku-previa";

export const chaveSkus = (modeloId: string | null) => ["plan-skus", modeloId] as const;
export const prefixoPrevia = (modeloId: string | null) => ["plan-skus-previa", modeloId] as const;

async function lerSkus(modeloId: string): Promise<MatrizSkus> {
  const { data, error } = await supabase.rpc("skus_modelo" as any, { _modelo_id: modeloId });
  if (error) throw error;
  return lerMatriz(data);
}

/** O "a gravar" da seção Códigos. Declarado no orquestrador ANTES do `dirty` (o "não salvo" depende dele — R5). */
export function useSkusAGravar() {
  const [aGravar, setAGravar] = useState<SkusAGravar>(SKUS_A_GRAVAR_VAZIO);
  const ref = useRef(aGravar);
  ref.current = aGravar;
  const troca = (proximo: SkusAGravar) => { ref.current = proximo; setAGravar(proximo); };
  return {
    aGravar,
    /** leitura síncrona — o Salvar roda no onSuccess do save, fora do ciclo de render */
    atual: () => ref.current,
    pedirRegerar: () => troca(comRegerar(ref.current)),
    /** blur/Enter do SKU: devolve o erro PT (o campo faz o toast) e o valor que o campo deve mostrar */
    digitar: (l: LinhaSku | LinhaPrevia, texto: string): { erro: string | null; valor: string } => {
      const r = digitarSku(ref.current, l, texto);
      if (r.aGravar !== ref.current) troca(r.aGravar);
      return { erro: r.erro, valor: r.valor };
    },
    desfazerManual: (chave: string) => troca(semManual(ref.current, chave)),
    manterMeu: (l: LinhaSku) => troca(manterMeu(ref.current, l)),
    desfazerPrevia: () => troca(SKUS_A_GRAVAR_VAZIO),
    /** depois de gravar: só esvazia se nada mudou no voo (o que entrou depois continua "a gravar") */
    limparSe: (enviado: SkusAGravar) => { if (ref.current === enviado) troca(SKUS_A_GRAVAR_VAZIO); },
  };
}
export type SkusAGravarApi = ReturnType<typeof useSkusAGravar>;

/** Atrasa a troca de uma CHAVE (a entrada da prévia) — a REF é digitada letra a letra. */
function useChaveAtrasada(chave: string, ms: number): string {
  const [v, setV] = useState(chave);
  useEffect(() => {
    if (v === chave) return;
    const t = setTimeout(() => setV(chave), ms);
    return () => clearTimeout(t);
  }, [chave, v, ms]);
  return v;
}

/** `ativo` = card existente e o usuário vê o Planejamento; `podeEditar` = edita o Planejamento (prévia/Salvar/1ª geração). */
export function useSkusModelo(
  modeloId: string | null,
  ativo: boolean,
  podeEditar: boolean,
  o: { refPrevia: string; tamanhoTipo: "letra" | "numero"; aGravar: SkusAGravarApi },
) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: chaveSkus(modeloId),
    enabled: ativo && !!modeloId,
    queryFn: () => lerSkus(modeloId as string),
  });
  const aGravar = o.aGravar.aGravar;
  const temPrevia = !nadaAGravar(aGravar);
  // Fix 1 (C1) — `virgem` vem da matriz GRAVADA (nenhuma linha tem `id`): decide 'criar' (card sem NENHUM SKU) vs
  // 'manuais' (card já tem SKU) dentro de `modoPrevia`. Sem `q.data` ainda (carregando) trata como NÃO virgem — mais
  // seguro (não force um 'criar' antes de saber o estado real; a prévia refaz sozinha assim que a matriz chegar).
  const virgem = !!q.data && q.data.status === "ok" && q.data.linhas.length > 0 && q.data.linhas.every((l) => !l.id);
  const chave = chaveEntradaPrevia({ ref: o.refPrevia, tamanhoTipo: o.tamanhoTipo, aGravar, virgem });
  const chaveAtrasada = useChaveAtrasada(chave, 300);
  const pq = useQuery({
    queryKey: [...prefixoPrevia(modeloId), chaveAtrasada],
    enabled: ativo && podeEditar && !!modeloId && temPrevia,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<PreviaSkus> => {
      const e = entradaDaChave(chaveAtrasada);
      const { data, error } = await supabase.rpc("skus_previa" as any, {
        _modelo_id: modeloId, _ref: e.ref, _tamanho_tipo: e.tamanhoTipo, _manuais: e.manuais, _modo: e.modo,
      });
      if (error) throw error;
      return lerPrevia(data, chaveAtrasada);
    },
  });
  // Espelhos síncronos p/ o Salvar (onSuccess do save, fora do ciclo de render).
  const chaveRef = useRef(chave);
  chaveRef.current = chave;
  const previaRef = useRef<PreviaSkus | undefined>(pq.data);
  previaRef.current = pq.data;
  // Chamado no `finally` de CADA gravação de SKU (aplicarAGravar, aplicarRegerarRef, gerarSeFaltar), portanto SEMPRE depois da RPC.
  // Campos obrigatórios (Deploy E, Task 15 fix): "REF / SKU" (`ref_sku_definidos`) é calculado no servidor e depende dos SKUs. O Salvar
  // invalida `plan-kanban-cond` ANTES do `onSaved` (que é quem grava os SKUs) e `aplicar_skus_modelo` não faz UPDATE em `modelos` (sem eco
  // Realtime): sem reler a `cond` AQUI, o "Para enviar, falta: REF / SKU" e o botão Enviar ficariam presos até outro Salvar ou reabrir o card.
  const invalidar = () => {
    qc.invalidateQueries({ queryKey: chaveSkus(modeloId) });
    qc.invalidateQueries({ queryKey: prefixoPrevia(modeloId) });
    qc.invalidateQueries({ queryKey: ["plan-kanban-cond", modeloId] });
    qc.invalidateQueries({ queryKey: ["plan-ficha-condicoes", modeloId] });
  };

  /** Salvar do card, DEPOIS do UPDATE do modelo: grava a prévia VISTA. Nunca lança. */
  const aplicarAGravar = async (): Promise<"nada" | "ok" | "falhou"> => {
    const s = o.aGravar.atual();
    if (nadaAGravar(s) || !modeloId) return "nada";
    // Fix round 2 (m1/I-2 das revisões) — SKUs travados pela Integração: uma prévia "a gravar" que ficou
    // pendente ANTES do lock chegar não pode mais tentar `aplicar_skus_modelo` (o gatilho recusa com 42501
    // `integracao_travado: sku` em TODO Salvar, e a prévia fica presa pra sempre — os controles de SKU já
    // estão desabilitados, então o usuário não consegue nem descartar). Mesmo gate que `gerarSeFaltar` já usa
    // (`podeEditar`); limpa o estado pendente (como um Salvar bem-sucedido faria) em vez de deixá-lo empacado.
    if (!podeEditar) {
      o.aGravar.limparSe(s);
      return "nada";
    }
    const d = previaRef.current;
    // I1 (T5, revisão Opus) — `buscandoRef`/`isFetching` SAIU da condição: todo Salvar faz UPDATE em `modelos`, cujo eco
    // Realtime invalida `plan-skus-previa` e refaz a prévia da MESMA entrada — se esse refetch estiver em voo bem no
    // instante do `aplicarAGravar`, o cheque antigo recusava o Salvar à toa (e o Salvar seguinte cairia na MESMA corrida).
    // A garantia real já está nas duas condições que ficam: `d.entrada !== chaveRef.current` (prévia de OUTRA entrada —
    // com `keepPreviousData` o `d` mostrado enquanto a nova busca não chega é sempre o da entrada CERTA ou de uma mais
    // velha, nunca "no ar") e `!d.assinatura` (fail-closed); a assinatura é CONFERIDA no servidor de qualquer forma.
    if (!d || d.entrada !== chaveRef.current) {
      toast.error(MSG_PREVIA_CALCULANDO);
      return "falhou";
    }
    // M3 (T5, revisão Opus) — prévia `desconhecida` (fail-closed: status/ação/assinatura que o front não reconhece) tem
    // toast PRÓPRIO — o motivo real não é "ainda calculando" (`MSG_PREVIA_CALCULANDO` sugeriria esperar e tentar de novo
    // sem mudar nada, mas esperar não resolve; só recarregar a página resolve).
    if (d.desconhecida || !d.assinatura) {
      toast.error(MSG_PREVIA_DESCONHECIDA);
      return "falhou";
    }
    if (d.erros.length > 0) {
      toast.error(mensagemErroPrevia(d.erros[0]));
      return "falhou";
    }
    try {
      const e = entradaDaChave(d.entrada);
      // Fix 1 (C1) — o `_modo` do aplicar é o MESMO da entrada que gerou ESTA prévia (`e.modo`), nunca recalculado aqui:
      // a matriz pode ter mudado desde que a prévia foi buscada (a assinatura cobre isso, mas o MODO tem que casar com
      // o que o usuário efetivamente viu — 'criar' com um card que deixou de ser virgem no meio ainda é válido porque o
      // servidor confere a assinatura do plano inteiro, não o modo isolado).
      const { data, error } = await supabase.rpc("aplicar_skus_modelo" as any, {
        _modelo_id: modeloId, _manuais: manuaisParaRpc(s), _modo: e.modo, _assinatura: d.assinatura,
      });
      if (error) throw error;
      o.aGravar.limparSe(s);
      // M4 (T5, revisão Opus) — semeia o cache com a matriz que `aplicar_skus_modelo` já devolve (`_skus_matriz_ref_tipo`
      // no retorno da RPC): sem isto, entre o fim do Salvar e o refetch de `invalidar()` a tabela mostrava por um
      // instante a matriz GRAVADA ainda velha (os SKUs antigos "piscando" antes de aparecer o resultado real).
      qc.setQueryData(chaveSkus(modeloId), lerMatriz(data));
      const r = resumoAplicacao(data);
      if (r.erro) toast.error(r.texto);
      else toast.success(r.texto);
      return "ok";
    } catch (e) {
      toast.error(mensagemAplicarSkus(e));
      return "falhou";
    } finally {
      invalidar();
    }
  };

  /** Salvar do card, DEPOIS do UPDATE do modelo, com "Regerar REF" pendente: UMA RPC atômica (`regerar_ref_card` = REF + SKUs no MESMO passo; qualquer falha
   *  desfaz tudo) NO LUGAR de `aplicarAGravar`. A assinatura é a da prévia VISTA (`skus_previa` com a REF nova, modo 'regerar'); o servidor recalcula a REF e
   *  confere `_ref_esperada`. Nunca lança. Sucesso limpa o "a gravar" dos SKUs e semeia o cache com a matriz que a RPC devolve. */
  const aplicarRegerarRef = async (p: { refNova: string; confirmaManual: boolean }): Promise<"ok" | "falhou"> => {
    if (!modeloId) return "falhou";
    const s = o.aGravar.atual();
    const d = previaRef.current;
    if (!d || d.entrada !== chaveRef.current) {
      toast.error(MSG_REF_PREVIA_CALCULANDO);
      return "falhou";
    }
    if (d.desconhecida || !d.assinatura) {
      toast.error(MSG_REF_PREVIA_DESCONHECIDA);
      return "falhou";
    }
    try {
      const { data, error } = await supabase.rpc(RPC_REGERAR_REF_CARD as any, {
        _modelo_id: modeloId, _ref_esperada: p.refNova, _confirma_manual: p.confirmaManual, _assinatura: d.assinatura,
      });
      if (error) throw error;
      o.aGravar.limparSe(s);
      const r = lerResultadoRegerarRef(data);
      // FAIL-CLOSED (carry M2/M4 da revisao da T3): `ref:""` = retorno nulo/malformado (indistinguivel de real). A RPC NAO deu erro, entao a gravacao
      // vale ("ok"), mas NAO se semeia o cache com a matriz lida de um retorno ilegivel (o `invalidar()` abaixo rele o servidor) e o texto usa a REF
      // que MANDAMOS (`p.refNova`), nunca o "" que voltou. O hook nao escreve a REF no rascunho: quem a aplica (T5) usa `refNova` da pendencia.
      const retornoLegivel = r.ref !== "";
      if (retornoLegivel) qc.setQueryData(chaveSkus(modeloId), r.matriz);
      const resumo = resumoAplicacao(r.resumo);
      if (retornoLegivel && resumo.erro) toast.error(resumo.texto);
      else toast.success(retornoLegivel ? `REF regerada: ${r.ref}. ${resumo.texto}` : `REF regerada: ${p.refNova}.`);
      return "ok";
    } catch (e) {
      toast.error(mensagemRegerarRef(e));
      return "falhou";
    } finally {
      invalidar();
      void qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
      void qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
    }
  };

  /** Depois do Salvar: matriz FRESCA; card com REF e SEM SKU gravado ⇒ gera (`_regerar=false` só cria o que falta — P-50 A). */
  const gerarSeFaltar = async () => {
    if (!ativo || !modeloId || !podeEditar) return;
    try {
      if (!deveGerarPrimeiraVez(await lerSkus(modeloId))) return;
      const { data, error } = await supabase.rpc("gerar_skus_modelo" as any, { _modelo_id: modeloId, _regerar: false });
      if (error) throw error;
      const r = resumoGeracao(data);
      if (r.erro) toast.error(r.texto);
    } catch (e) {
      toast.error(mensagemErro(e, "O card foi salvo, mas os SKUs não foram gerados — abra a seção Códigos e use “Regerar SKUs”."));
    } finally {
      invalidar();
    }
  };

  return {
    matriz: q.data,
    carregando: q.isLoading,
    erro: q.isError,
    temPrevia,
    /** a prévia na tela (a última calculada — pode ser de uma entrada anterior enquanto a nova chega) */
    previa: temPrevia ? (pq.data ?? null) : null,
    previaCarregando: temPrevia && pq.isFetching,
    previaErro: temPrevia && pq.isError,
    // M5 (T5, revisão Opus) — `keepPreviousData` mostra a prévia da entrada ANTERIOR enquanto a nova busca não chega
    // (ex.: acabou de digitar um SKU novo); `previaAtual` diz se `previa.entrada` já é a de AGORA — `CodigosSecao`
    // usa isto pra mostrar "calculando…" na linha recém-digitada em vez da situação (possivelmente enganosa) da prévia
    // velha.
    previaAtual: !temPrevia || pq.data?.entrada === chave,
    refazerPrevia: () => { void pq.refetch(); },
    aplicarAGravar,
    aplicarRegerarRef,
    gerarSeFaltar,
  };
}
export type SkusModelo = ReturnType<typeof useSkusModelo>;

const SEM_SIGLAS: { cores: CorSigla[]; apelidos: ApelidoSigla[] } = { cores: [], apelidos: [] };
/** R11 — siglas das cores/apelidos DA LOJA p/ o rótulo da variante (a matriz não traz os ids — `variante_key` é md5 de
 *  cor+apelido). Consulta própria, cacheada por loja (`.eq("tenant_id")` explícito: o super admin enxerga outras lojas);
 *  erro/carregando = sem siglas (só os nomes). `select("*")` como o card "Formato do SKU" (`sigla_sku` fora do types.ts). */
export function useSiglasCores(ativo: boolean): { cores: CorSigla[]; apelidos: ApelidoSigla[] } {
  const tenantId = useActiveTenantId();
  const q = useQuery({
    queryKey: ["plan-skus-siglas", tenantId],
    enabled: ativo && !!tenantId,
    queryFn: async () => {
      const [c, a] = await Promise.all([
        supabase.from("cores").select("*").eq("tenant_id", tenantId as string),
        supabase.from("cores_apelido").select("*").eq("tenant_id", tenantId as string),
      ]);
      if (c.error) throw c.error;
      if (a.error) throw a.error;
      return {
        cores: ((c.data ?? []) as any[]).map((x): CorSigla => ({ id: x.id, nome: x.nome, sigla: x.sigla_sku ?? null })),
        apelidos: ((a.data ?? []) as any[]).map((x): ApelidoSigla => ({ cor_base_id: x.cor_base_id ?? null, nome: x.nome, sigla: x.sigla_sku ?? null })),
      };
    },
  });
  return q.data ?? SEM_SIGLAS;
}
