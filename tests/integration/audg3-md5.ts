// GERADO por .superpowers/sdd/2026-12-18-deploy-b/mig/630-gera.py - NAO edite a mao (regere). md5 do pg_get_functiondef ANTES e DEPOIS de cada funcao da 20261231640000 (Task 3 do deploy da Auditoria global).
export const MD5_640: Record<string, { antes: string | null; depois: string }> = {
  "public.set_user_permissions(uuid,uuid,jsonb)": { antes: "9a0cc89cec2f843ab2a5bf408cafecdf", depois: "70169b8a893e7bf19ab0c4a6f19d6127" },
  "public.salvar_papel(uuid,uuid,text,text,jsonb)": { antes: "ede0d4ad42c0f8f772207aae18e4b670", depois: "4bb5049a62c38f58b1ab47b325270049" },
  "public.aprovar_servico_mo(uuid,uuid,boolean,text)": { antes: "48667b282196830bcb132db561782b84", depois: "a24f7bc06f94b9f5fbfa63ff9e33a822" },
  "public.reprocessar_faltas_corte(uuid)": { antes: "37f6c5bd58a024be901140fc70907e3e", depois: "9040485ba243b3216c945366a193460c" },
  "public.integracao_gerar_json_confirmar(uuid,jsonb)": { antes: "e53973ef946a10dded322143f036508d", depois: "f2c7b948efd447c7a9ce8849327f5266" },
  "public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)": { antes: "0c73eaa77e731f0d92eec26795dace48", depois: "9e71aba7c5cb8a06adc6614799c43144" },
  "public.excluir_loja(uuid)": { antes: "59233923358161cf99c1733e3d118570", depois: "b67e0568e8d5de6572ff0c38ec20796f" },
  "public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)": { antes: "f16794002460b3229e41bbb47c9e765a", depois: "3622494631af3f6fac381aa1ace5b421" },
  "public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)": { antes: "b00e6c195035f4588f492e306c4ca536", depois: "464fc1048adf62c7f5724f4e13892dce" },
  "public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)": { antes: "ad6c775a57fedcc38fb6711af63237c8", depois: "aaa03e0ff0f1f3128ed4ba59115afaf6" },
  "public.reset_loja(uuid)": { antes: "32cebd6e81bf0ce0d2bd2235c3ac7e3b", depois: "9273eca4b4db53175006da8e6d16e714" },
  "public.regerar_skus_loja_aplicar(uuid,jsonb)": { antes: "90bed8b60f62326056025ec451a33ceb", depois: "f911af1bf50c83d5104be804abfc6ee0" },
  "public._audit_perms_snap(text,uuid)": { antes: null, depois: "d0d6a1776f74b84002fb3cfd10dc0f0b" },
  "public._audit_perms_dif(jsonb,jsonb)": { antes: null, depois: "0f087083b54bb3879ee4ac0419125c72" },
  "public._audit_oc_itens_foto(text,uuid)": { antes: null, depois: "8a0546cd2d0e5e4c4cd29a46a9a1d8f6" },
  "public._audit_oc_itens_registrar(text,uuid,jsonb)": { antes: null, depois: "dc7117fd53423084fbf164f91685c3e7" },
};
