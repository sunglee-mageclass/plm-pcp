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
  // @@E1_BLOCO 140000 INICIO@@
  "140000": {
    "public._e1_plano_derivar(uuid)": { antes: null, depois: "876cc3bbc12acc51424be2c70e4169ea" },
    "public._e1_card_ligar_forros(uuid)": { antes: null, depois: "7d24eb5bea1409b26673ba49bc16655f" },
    "public._e1_t1_compactar(uuid)": { antes: null, depois: "9ec402b5a65a968562b5adb9524256da" },
    "public._e1_grade_gravar(uuid,jsonb,jsonb,text)": { antes: null, depois: "21dd300904ed81742bc010efbcac2e79" },
    "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)": { antes: "b4a535dccfcdbe5d8875e42981a54806", depois: "d166aa65a0e997a852dc7e5c855a3b86" },
    "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": { antes: "85840bcf164eb3d5d0089e62e5db9cd3", depois: "8aed45445f9898c995809bc3820602d0" },
    "public._salvar_grade_revenda_core(uuid,jsonb,integer)": { antes: "32752fa9f75799b042773b0c44fd4029", depois: "5b28bacde0a2b66db319627430892206" },
    "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)": { antes: "243e4d913b2908d95159b509c88b6f84", depois: "8d000c08a05e8b90ba8c4f8bfcd423ab" },
    "public.importar_modelo_linha(jsonb,jsonb,uuid,boolean)": { antes: "11f11d747f9062fa5b6c44e5d4a6b34c", depois: "368d278e7baa9601c468095f742cf357" },
    "public._aplicar_plan_tecido_grade_core(uuid,jsonb)": { antes: "e072c6a27dafbd037a956620406e54ca", depois: "466c4d463c20021d5ac97f0c238f6990" },
  },
  // @@E1_BLOCO 140000 FIM@@
  // @@E1_BLOCO 150000 INICIO@@
  "150000": {
    "public._e1_plano_derivar(uuid)": { antes: "876cc3bbc12acc51424be2c70e4169ea", depois: "51421a57ad568c6a70ff696119523e92" },
    "public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)": { antes: null, depois: "1febf8f90b3632f683bd3f660a69b8dc" },
  },
  // @@E1_BLOCO 150000 FIM@@
  // @@E1_BLOCO 160000 INICIO@@
  "160000": {
    "public._e1_card_vinculos_oc(uuid,uuid)": { antes: null, depois: "ec04589c82b602d7a4819827d4c0f562" },
    "public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)": { antes: null, depois: "01acde33252b9c3a0d8e770c2bb3ae31" },
    "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)": { antes: null, depois: "4a754af6dc312728f812c27e409d6070" },
    "public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)": { antes: null, depois: "0c73eaa77e731f0d92eec26795dace48" },
    "public._plan_tecido_gravar_bom_core(uuid,jsonb)": { antes: "697a00b7f2bfc6083a08c315124a7f2b", depois: "965423c2f5d834f68510e6fdd0046584" },
    "public._plan_tecido_aplicar_ao_modelo_core(uuid,jsonb,boolean)": { antes: "b054524c2bd6cb6b9c538f889a9c5ae9", depois: "aa6d1139c016582b1d6a68c97a133847" },
    "public._plan_tecido_criar_card_core(uuid,uuid,jsonb)": { antes: "5814a5907981617a1b7c731941177143", depois: "ff6afba7f35eb10adf35764faac8587e" },
    "public._e1_card_ligar_forros(uuid)": { antes: "7d24eb5bea1409b26673ba49bc16655f", depois: "03dc4c21e20a586d4aeee609e067bad4" },
  },
  // @@E1_BLOCO 160000 FIM@@
  // @@E1_BLOCO 170000 INICIO@@
  "170000": {
    "public._e1_correcao_foto(uuid)": { antes: null, depois: "20fd422cca24ca9067c734eda583b735" },
    "public._e1_correcao_prog_foto(uuid)": { antes: null, depois: "377199850f70cef655ccaa0833dfe58e" },
    "public._e1_correcao_lista_core(uuid[])": { antes: null, depois: "27d807dee90c4af860fb4e6390ff6ecc" },
    "public._e1_correcao_lista()": { antes: null, depois: "d1ca0459311b5fad65e69064f628f183" },
    "public._e1_correcao_hash(jsonb)": { antes: null, depois: "16d4c904eb5d975ff3032e22cfcde80d" },
    "public._e1_correcao_card(uuid)": { antes: null, depois: "475738eb5d40a2436a2d2ce227b39372" },
    "public._e1_correcao_rodar(jsonb,text,integer)": { antes: null, depois: "a65594b6e2eb61165c231b68a0ad8589" },
    "public._e1_correcao_desfazer(uuid[])": { antes: null, depois: "89cc19371d835b365caef783ff3e9807" },
  },
  // @@E1_BLOCO 170000 FIM@@
  // @@E1_BLOCO 175000 INICIO@@
  "175000": {
    "public._e1_destrinchar(integer,jsonb,text[],text)": { antes: "32ee7f8c4ca0441c36a48855cfe21f1a", depois: "f963489c911634e3b316e1097ac06ace" },
    "public._e1_dist_refazer(jsonb,integer,jsonb,text[],text)": { antes: "1febf8f90b3632f683bd3f660a69b8dc", depois: "79282928bcfb1ae498fbfa1b7a0a04e0" },
    "public._e1_correcao_card(uuid)": { antes: "475738eb5d40a2436a2d2ce227b39372", depois: "1b1339f8e2f4f2c8eee5140387dfa263" },
    "public._e1_correcao_lista_core(uuid[])": { antes: "27d807dee90c4af860fb4e6390ff6ecc", depois: "2b81cadb4618310c5515933c88a2435f" },
    "public._e1_destrinchar_mr(integer,jsonb,text[],text)": { antes: null, depois: "b36879da3e3403a430b234d9b9d0e479" },
    "public._e1_pesos_reduzidos(jsonb,text[],text)": { antes: null, depois: "3f141a9120c2d79b424a62c486e3a80b" },
    "public._e1_sobra(integer,jsonb,text[],text)": { antes: null, depois: "6a15a2cf4979ae306eb33ec90f4976bc" },
    "public._e1_sobra_aceita(jsonb,integer,jsonb,text[],text)": { antes: null, depois: "c8f766f83413d91d398e3463182c3091" },
    "public.fn_e1_grade_marcas()": { antes: null, depois: "607ce1eb114d0474ac9d48ec8fbe7f09" },
    "public._e1_autor_preencher_rodar()": { antes: null, depois: "e1e7e01a38abcd010b142863752ee2e9" },
  },
  // @@E1_BLOCO 175000 FIM@@
  // @@E1_BLOCO 176000 INICIO@@
  "176000": {
    "public._e1_grade_gravar(uuid,jsonb,jsonb,text)": { antes: "21dd300904ed81742bc010efbcac2e79", depois: "9c07d68e31e1fc3da93b35e2d02e8e14" },
    "public._salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)": { antes: "d166aa65a0e997a852dc7e5c855a3b86", depois: "75c452b668becb51a3e873c831ac8478" },
    "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": { antes: "8aed45445f9898c995809bc3820602d0", depois: "7a44c25fd9c0dbc24f47ba6ac19b4647" },
    "public._enviar_modelo_para_cad_core(uuid,text,text)": { antes: "6fd93864cf71bc4e6c1bda32415b6b90", depois: "8127c96945953e4147af4687c051ddc6" },
    "public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)": { antes: "01acde33252b9c3a0d8e770c2bb3ae31", depois: "4c5437efbfb6093d947bffeb45e6e301" },
    "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)": { antes: "4a754af6dc312728f812c27e409d6070", depois: "87a4c6db1c0680e9173a68677cb4e41a" },
    "public._e1_plano_derivar(uuid)": { antes: "51421a57ad568c6a70ff696119523e92", depois: "72688bd82af293ec076255ae41e08e23" },
    "public._plan_tecido_arvore_core(uuid)": { antes: "b65e0e3a242ba65d7dec4dc75d5288d1", depois: "9c899d3a007e0c277edf5611bb7a670f" },
    "public._plan_tecido_criar_card_core(uuid,uuid,jsonb)": { antes: "ff6afba7f35eb10adf35764faac8587e", depois: "4fc98f6c83c88103176530315e6e7c07" },
    "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)": { antes: "8d000c08a05e8b90ba8c4f8bfcd423ab", depois: "6fd606977d18c38253480fc8dc14080f" },
    "public._e1_correcao_card(uuid)": { antes: "1b1339f8e2f4f2c8eee5140387dfa263", depois: "ddb8a8d1c8ef4b8d78eb6ed83b4b3a1c" },
    "public._e1_correcao_lista_core(uuid[])": { antes: "2b81cadb4618310c5515933c88a2435f", depois: "582eb660081e67d8409a97a36533dff7" },
    "public._e1_autor_preencher_rodar()": { antes: "e1e7e01a38abcd010b142863752ee2e9", depois: "19c097088dc7598c46fef918c33c6651" },
    "public.salvar_plan_tecido(uuid,jsonb,integer)": { antes: "aa2d348e246d1f2c22a6605721a5d009", depois: "a61bc44ba90fe152254e8750e4499786" },
    "public._e1_audit_sobra(uuid,text,text,uuid,integer,text,integer,integer,jsonb)": { antes: null, depois: "6eebb3053e965e6d4acaec1742bf43e8" },
    "public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)": { antes: null, depois: "f236d2ac512b87960080a271deb02011" },
  },
  // @@E1_BLOCO 176000 FIM@@
  // @@E1_BLOCO 180000 INICIO@@
  "180000": {
    "public.fn_modelo_grade_fecha()": { antes: null, depois: "8397351af4e47187bfabe6f19ffd6554" },
  },
  // @@E1_BLOCO 180000 FIM@@
  // @@E1_BLOCO 330000 INICIO@@
  "330000": {
    "public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)": { antes: "6fd606977d18c38253480fc8dc14080f", depois: "bda1494967535785ff5ee2e07ce09ad4" },
  },
  // @@E1_BLOCO 330000 FIM@@
  // @@E1_BLOCO 340000 INICIO@@
  "340000": {
    "public.fn_e1_proporcao_marca()": { antes: null, depois: "a7cce61d564136d48b088889004cd8f9" },
  },
  // @@E1_BLOCO 340000 FIM@@
  // @@E1_BLOCO 350000 INICIO@@
  "350000": {
    "public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)": { antes: "f236d2ac512b87960080a271deb02011", depois: "defbeb0622777f2ba69b49590116074d" },
    "public._salvar_plan_tecido_cards_core(uuid,jsonb,integer,jsonb)": { antes: "87a4c6db1c0680e9173a68677cb4e41a", depois: "21f514d8aac690c1ca460e76a6f6adf7" },
  },
  // @@E1_BLOCO 350000 FIM@@
  // 375000: gerado por .superpowers/sdd/2026-12-18-loss-cad/mig/gen.py
  "375000": {
    "public._e1_card_gravar_do_plano(uuid,jsonb,jsonb,boolean,uuid)": { antes: "4c5437efbfb6093d947bffeb45e6e301", depois: "90395f3894edba0ec222c08f6a01d009" },
  },
  // 430000: gerado por .superpowers/sdd/2026-12-18-loss-geral/mig/gen_430000.py (Deploy A3, frente LOSS GERAL, Task 14). Só as 2 funções que a E1 também redefiniu entram aqui (cadeia de md5 dos pinos antigos);
  // os 3 `_receber_*` são pinados pelo fechamento-guarda-preco.test.ts e registrados em lossg-helpers.ts (LOSSG_REG["430000"]).
  "430000": {
    "public._salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)": { antes: "7a44c25fd9c0dbc24f47ba6ac19b4647", depois: "bfdc37242949bbdfe027edadad6bede9" },
    "public._enviar_modelo_para_cad_core(uuid,text,text)": { antes: "8127c96945953e4147af4687c051ddc6", depois: "104866f446b359076106a92c9235e08d" },
  },
  // @@E1_BLOCOS_FIM@@
};
