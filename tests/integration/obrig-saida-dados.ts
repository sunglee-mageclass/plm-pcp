// Campos obrigatórios em 2 níveis (Deploy E), Task 6B — migration 20261231998500_obrig_saida_coluna: os md5 que ela fixa (cabeçalho ACCEPTED-MD5 do arquivo; o teste "registro" de obrig-saida.test.ts os confere contra o
// cabeçalho E contra o texto vivo). Arquivo SÓ de dados (sem vitest): é lido por `bk-helpers.ts` (cadeia `md5BkSucessor`), por `kanban-reprovado-gate.test.ts` e pelo teste dono. Nunca escreva estes md5 em outro lugar: leia daqui.
export const OBRIG_998500_MD5 = {
  derivarLote: { sig: "public._kanban_derivar_lote(uuid,uuid[],jsonb)", antes: "0755d9ad499379295ba24c7a669daa76", depois: "dcfd076761f0880252f4a7bdc4e685f5" },
  mover: { sig: "public.kanban_mover(uuid,text)", antes: "3359a79f9aa0594c2906d2fcc0341d88", depois: "f7ce55395ef60faeaec75f90eb821bab" },
  posicoes: { sig: "public._obrig_posicoes(uuid,uuid[])", antes: "cb801b066749bcd86402ca7dff0be450", depois: "69553777f1c627febcff2e21683b8e4c" },
  // as 2 do ENVIO (20261231998000, Task 6): para o envio vale a mais adiantada entre a coluna gravada e o gate do kanban; o ANTES é o DEPOIS da 998000 (obrig-envio-dados.ts)
  faltas: { sig: "public._obrig_faltas_envio(uuid,uuid)", antes: "d77372ae2d9839f8354d3158f75204e2", depois: "dfa2122252da400140470c854a714507" },
  conferir: { sig: "public._obrig_conferir_campos_envio(uuid,uuid,text,text)", antes: "b60af0b232715aa1d6533d66b3683b9b", depois: "f40dfdf889f1fe1587e084eba68eb605" },
} as const;

/** Sucessoras de OUTRA frente (cadeia `md5BkSucessor`): função → elo ANTES → DEPOIS desta migration. O ANTES de `kanban_mover` é o DEPOIS da B3 (bk-3-dados.ts); o pino antigo aceita o texto novo e a volta tira a 998500 antes (bk-helpers.voltaBk). */
export const OBRIG_998500_SUCESSORAS_BK: ReadonlyArray<{ sig: string; antes: string; depois: string }> = [
  { sig: OBRIG_998500_MD5.mover.sig, antes: OBRIG_998500_MD5.mover.antes, depois: OBRIG_998500_MD5.mover.depois },
];
