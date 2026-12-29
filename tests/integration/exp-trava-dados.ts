// Recebimento confirmado trava as etapas anteriores (Deploy F / 71o), migration 20261231999930: os md5 que ela fixa (cabecalho ACCEPTED-MD5 do arquivo; o teste "registro" de
// exp-trava-ciclo.test.ts os confere contra o cabecalho E contra o texto vivo). Arquivo SO de dados (sem vitest): e lido por `mod-helpers.ts` (cadeia `md5ModSucessor`), por
// `seg-s3b-helpers.ts`, `seg-s3c-helpers.ts`, `e2-grade-helpers.ts`, `lossg-helpers.ts`, pelo gancho de volta `exp-trava-volta.ts` e por `exp-trava-helpers.ts`.
// Nunca escreva estes md5 em outro lugar: leia daqui.

/** As 7 funcoes que a 999930 REDEFINE (`antes` = o texto vivo antes dela; `depois` = o da ida). Em NEUTRO (apos o `_down`) elas voltam ao `antes`. */
export const EXP_TRAVA_REDEFINIDAS: ReadonlyArray<{ sig: string; antes: string; depois: string }> = [
  { sig: "public._explosao_check_rev(uuid,integer)", antes: "8ebef8fdeafdc55fcb6d8616cd9b58c7", depois: "1bd0939e819ce56b20e0293c0c0fff41" },
  { sig: "public.reverter_corte_tecido(uuid)", antes: "4d396d24df2de754981e39eac12a64ac", depois: "e9b3a66b51f9577375ae8ea3bfb61e1b" },
  { sig: "public.salvar_cq(uuid,jsonb,jsonb,jsonb,boolean,jsonb)", antes: "a8a4e3897521959ed703a3ed3334d2a1", depois: "39f735a448ccb699eb45eaa91e7dbeff" },
  { sig: "public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)", antes: "16e639b95b1c66c3d6120a4b951c0256", depois: "d16a2ec820a573aef6733206c234a98f" },
  { sig: "public.salvar_cad_completo(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)", antes: "eba98c3bed577eedfdb5aad91a8a9b50", depois: "88d3b04bbe4202faa879cbf067e0f06e" },
  { sig: "public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)", antes: "52dea1d74aefeb293904fb22782ed541", depois: "938a4ee6b9bf021f3452247481858931" },
  // a 7a (correcao final B): o wrapper do OTB, pinado pela B5 (20261103148000, DEPOIS dela = o ANTES daqui)
  { sig: "public.aplicar_simulacao_modelo(uuid,uuid,jsonb,jsonb)", antes: "6c8c12d01dcc19b38c2a81c25c895c45", depois: "ccb7fcd2da333d659ed5aaa910081c43" },
];

/** As 5 funcoes NOVAS que o `_down` troca por um corpo NEUTRO (que nao recusa nada): `depois` (viva) e `neutro` (apos o `_down`). */
export const EXP_TRAVA_NEUTRAVEIS: ReadonlyArray<{ sig: string; depois: string; neutro: string }> = [
  { sig: "public.fn_exp_trava_servico()", depois: "2d851747dc2690a3ec146203be7ce557", neutro: "8691626bedca81cf94f26edf42fb9092" },
  { sig: "public.fn_exp_trava_origem()", depois: "ecdf55da2a3749234a2e73b4a508b6ca", neutro: "390b298625c9051c7cac20cdb6b81747" },
  { sig: "public.fn_exp_trava_devolucao()", depois: "2b31e4aa78a12595ffe26bf3c9dc1e7c", neutro: "873153c64011cceee12e2af91af18cf9" },
  { sig: "public._exp_trava_exigir(uuid)", depois: "2178200d3c0f53ad3a010f10db0e0965", neutro: "0494e9904fbcca6ffcb07497d0b65d9b" },
  { sig: "public.fn_exp_trava_modelo_etiquetas()", depois: "a4983f012c4b4240e17c9661ec6bcf92", neutro: "5556c47548ddb903a69ee9ed1f296cc6" },
];

/** As 4 funcoes NOVAS que o `_down` deixa como estao (so `depois`). */
export const EXP_TRAVA_AUXILIARES: ReadonlyArray<{ sig: string; depois: string }> = [
  { sig: "public._exp_recebimento_confirmado_origem(uuid,text)", depois: "58beddd1940403be95449d803ea38e4c" },
  { sig: "public._exp_recebimento_confirmado(uuid)", depois: "65ab9d9c61926309322768c8827fb248" },
  { sig: "public._exp_pre_finalizado(uuid)", depois: "a4aa46ed1655062c1d5357ce7a7f3939" },
  { sig: "public._exp_explosao_retrato(uuid)", depois: "085e667ea022ba1f8eba489db2ad778f" },
];

/** A sentinela da 999930 (a funcao do gatilho de servico) e o md5 do texto NEUTRO dela: viva = existe e NAO esta no NEUTRO. */
export const EXP_TRAVA_SENTINELA = "public.fn_exp_trava_servico()";
export const EXP_TRAVA_NEUTRO_SENTINELA = "8691626bedca81cf94f26edf42fb9092";

/** Os 3 arquivos da 999930 (ida, `_down` = FREIO, `_down_drop` = opcional). */
export const EXP_TRAVA_ARQUIVOS = {
  ida: "supabase/migrations/20261231999930_exp_trava_etapas_anteriores.sql",
  down: "supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down.sql",
  drop: "supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down_drop.sql",
} as const;
