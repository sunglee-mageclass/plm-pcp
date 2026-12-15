// Dados da frente E1 (grade única do card) para o harness de integração: md5(pg_get_functiondef) DEPOIS (e ANTES, nas redefinições) de cada função
// de cada migration `20261231NN0000_e1_*`. Chave = id da migration (os 6 dígitos do prefixo: "130000"…"180000"); `antes: null` = função NOVA (não há
// "antes"; o estado de antes é a ausência). Cada bloco entre os marcadores é ESCRITO pelo gerador da migration (`mig/gen_b<n>.py`, fora do git) a
// partir do que a sonda leu numa transação descartável — NUNCA editar à mão: mexeu na regra, regere a migration e este bloco sai junto.
// Quem acrescenta uma migration da frente: o gerador dela troca o bloco do próprio id (ou o cria antes de `@@E1_BLOCOS_FIM@@`) e registra o
// sentinela dela em `E1_MIGS` (e1-helpers.ts).
export type E1Md5 = { antes: string | null; depois: string };

export const E1_MD5: Record<string, Record<string, E1Md5>> = {
  // @@E1_BLOCO 130000 INICIO@@
  "130000": {
    "public._e1_tamanhos_loja(uuid)": { antes: null, depois: "632c4eccc4624e3ab65946b70110f16e" },
    "public._e1_peso_tamanho(jsonb,text)": { antes: null, depois: "f2dece7f4e6ba9a7210c6e27e5f09433" },
    "public._e1_pesos(jsonb,text[],text)": { antes: null, depois: "6327b8144f1a61de94f9e86812582490" },
    "public._e1_destrinchar(integer,jsonb,text[],text)": { antes: null, depois: "32ee7f8c4ca0441c36a48855cfe21f1a" },
    "public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)": { antes: null, depois: "203f68c8dec6e1c0655571d7e9cfde03" },
    "public._e1_atende_auto(jsonb,jsonb)": { antes: null, depois: "3823a1cc954f56ee862796d2054fe7fa" },
  },
  // @@E1_BLOCO 130000 FIM@@
  // @@E1_BLOCOS_FIM@@
};
