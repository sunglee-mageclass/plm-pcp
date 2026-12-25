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
