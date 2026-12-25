// Campos obrigatórios em 2 níveis (Deploy E), Task 6 — migration 20261231998000_obrig_envio: os md5 que ela fixa (cabeçalho ACCEPTED-MD5 do arquivo; o teste "registro" de obrig-envio.test.ts os confere
// contra o cabeçalho E contra o texto vivo). Arquivo SÓ de dados (sem vitest): é lido por `lossg-helpers.ts` (cadeia `md5LossgSucessor`), por `bxe-helpers.ts` e por `mod-helpers.ts`.
// Nunca escreva estes md5 em outro lugar: leia daqui.
export const OBRIG_998000_MD5 = {
  // as 3 RPCs que JÁ existiam e ganham a conferência; `antes` = o texto de 20261103100000 / 20261231700000 (igual ao vivo antes desta migration)
  enviar: { sig: "public.enviar_modelo_para_cad(uuid,text,text)", antes: "55a928b741d40435535382ed9e03a5ec", depois: "96834db1d2ccac4afe2e12443a5671a7" },
  salvar: { sig: "public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)", antes: "220e8dc770609975faa51f15d21a226b", depois: "6f1fd43c1d407792a22af9fb28d84638" },
  baixar: { sig: "public.baixar_estoque_tecido_corte(uuid,integer)", antes: "dda4d222f3117ee89d33b27215aeecb1", depois: "069cc4b03649e97e20bd7024d75aff33" },
  // as 4 funções NOVAS (não têm ANTES)
  faltas: { sig: "public._obrig_faltas_envio(uuid,uuid)", depois: "d77372ae2d9839f8354d3158f75204e2" },
  exigir: { sig: "public._obrig_exigir_envio(uuid,uuid)", depois: "083af30adbb35299abdccf2fa5668509" },
  conferir: { sig: "public._obrig_conferir_campos_envio(uuid,uuid,text,text)", depois: "b60af0b232715aa1d6533d66b3683b9b" },
  botao: { sig: "public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)", depois: "5bca70bb3ba90c97f5fea5c616e4374d" },
} as const;

// Campos obrigatórios em 2 níveis (Deploy E), Task 6C — migration 20261231998700_obrig_envio_reprovado: card em Reprovado não vai ao PCP (`salvar_explosao`, `baixar_estoque_tecido_corte`) e o restaurar do retrato do kanban
// respeita o teto dos obrigatórios (`kanban_restaurar`), com a prévia da restauração (`kanban_previa_restauracao`) prometendo o MESMO resultado: as duas chamam o helper `_kanban_restaurar_destinos` (novo, interno; o `_down` o apaga).
// Os md5 vêm do cabeçalho ACCEPTED-MD5 do arquivo; o teste "registro" de obrig-envio-reprovado.test.ts os confere contra o cabeçalho E contra o texto vivo.
// O ANTES de `salvar`/`baixar` é o DEPOIS da 998000 (acima); o de `restaurar` e o de `previa` são o DEPOIS da B3 (20261103147000, bk-3-dados.ts). O helper é novo (sem ANTES). Arquivo SÓ de dados (sem vitest).
export const OBRIG_998700_MD5 = {
  salvar: { sig: OBRIG_998000_MD5.salvar.sig, antes: OBRIG_998000_MD5.salvar.depois, depois: "e88bbaacbe0f36571dcbb9ab826dfe97" },
  baixar: { sig: OBRIG_998000_MD5.baixar.sig, antes: OBRIG_998000_MD5.baixar.depois, depois: "c30f6bd022e767ae34b686b765a41b59" },
  restaurar: { sig: "public.kanban_restaurar(uuid)", antes: "9e4bcc887057838849a2eb72fc173df1", depois: "facc1042c0df1312ada5a0ee659bfa35" },
  previa: { sig: "public.kanban_previa_restauracao(uuid)", antes: "9cae5150dfd33da8c46fab2548c4cc84", depois: "66a33a3971b705e09b37307455aa62f6" },
  // função NOVA (sem ANTES): a conta do restaurar e da prévia, num lugar só; só postgres e service_role executam; o `_down` a apaga
  helper: { sig: "public._kanban_restaurar_destinos(uuid,uuid)", depois: "9cc9b6c99f79e3a91214314421362d19" },
} as const;

/** Sucessoras de OUTRA frente (cadeia `md5BkSucessor`, bk-helpers): o ANTES de `kanban_restaurar` e o de `kanban_previa_restauracao` são o DEPOIS da B3; o pino antigo aceita o texto novo e a volta tira a 998700 antes. */
export const OBRIG_998700_SUCESSORAS_BK: ReadonlyArray<{ sig: string; antes: string; depois: string }> = [
  { sig: OBRIG_998700_MD5.restaurar.sig, antes: OBRIG_998700_MD5.restaurar.antes, depois: OBRIG_998700_MD5.restaurar.depois },
  { sig: OBRIG_998700_MD5.previa.sig, antes: OBRIG_998700_MD5.previa.antes, depois: OBRIG_998700_MD5.previa.depois },
];
