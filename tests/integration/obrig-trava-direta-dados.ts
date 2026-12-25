// Campos obrigatórios em 2 níveis (Deploy E), Task 4 — migration 20261231996000_obrig_trava_direta: os md5 que ela fixa (cabeçalho ACCEPTED-MD5 do arquivo; o teste "registro" de obrig-trava-direta.test.ts os confere
// contra o cabeçalho E contra o texto vivo). Arquivo SÓ de dados (sem vitest): é lido por `bk-helpers.ts` (cadeia `md5BkSucessor`) e pelo teste dono. Nunca escreva estes md5 em outro lugar: leia daqui.
export const OBRIG_996000_MD5 = {
  conferente: { sig: "public._obrig_conferir_direto(text,jsonb,jsonb)", depois: "e7b081230342482fecac1462c218ac02", neutro: "e3e09eb938c96f1d4702be0f8c05990b" },
  gatilho: { sig: "public.fn_obrig_trava_direta()", depois: "da8d3d4ba0bc9201e28715b818fc95f9", neutro: "7f653ee2a85d9e0c5194b0a925c3259d" },
  // R8: a funcao do gatilho de POSICAO (volta ao kanban e troca de origem, em qualquer papel do banco)
  posicao: { sig: "public.fn_obrig_ganha_posicao()", depois: "15c6db5c373d18476449c004032b8540", neutro: "cd3d3bcfcde1f6efeceb4df5318d43d3" },
  // redefinida por cima do `bk_otb_pagina` (148000): o ANTES é o DEPOIS dela (BK_MD5 de bk-5-dados.ts); o DEPOIS chama o conferente logo depois do INSERT
  criarCardSimulacao: { sig: "public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)", antes: "05334a66c8736637e40f036f14da1dc6", depois: "b2a61fa8860634ff59376ce78323a3c4" },
} as const;

/** Sucessoras de OUTRA frente (cadeia `md5BkSucessor`): função → elo ANTES → DEPOIS desta migration. O pino antigo (BK_MD5.depois) aceita o texto novo; a volta tira a 996000 antes (bk-helpers.voltaBk). */
export const OBRIG_996000_SUCESSORAS_BK: ReadonlyArray<{ sig: string; antes: string; depois: string }> = [
  { sig: OBRIG_996000_MD5.criarCardSimulacao.sig, antes: OBRIG_996000_MD5.criarCardSimulacao.antes, depois: OBRIG_996000_MD5.criarCardSimulacao.depois },
];
