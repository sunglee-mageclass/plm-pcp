// GERADO por .superpowers/sdd/2026-12-18-deploy-b/mig/630-gera.py - NAO edite a mao (regere). md5 do pg_get_functiondef ANTES e DEPOIS de cada funcao da 20261231630000 e da 20261231640000 (Task 3 do deploy da Auditoria global).
/** As 2 funcoes de gatilho NOVAS que a 630000 cria (rodada 2): itens da OC de tecido e exclusao das OCs. */
export const MD5_630: Record<string, { antes: string | null; depois: string }> = {
  "public.fn_audit_oc_tecido_item()": { antes: null, depois: "e2ef43f575cb316e75614a18b13fd4f9" },
  "public.fn_audit_oc_excluida()": { antes: null, depois: "36c2884668ed231603346a80cf476408" },
};
export const MD5_640: Record<string, { antes: string | null; depois: string }> = {
  "public.set_user_permissions(uuid,uuid,jsonb)": { antes: "9a0cc89cec2f843ab2a5bf408cafecdf", depois: "7216399024d4fc2a01f726bf2f8a95cb" },
  "public.salvar_papel(uuid,uuid,text,text,jsonb)": { antes: "ede0d4ad42c0f8f772207aae18e4b670", depois: "4bb5049a62c38f58b1ab47b325270049" },
  "public.aprovar_servico_mo(uuid,uuid,boolean,text)": { antes: "48667b282196830bcb132db561782b84", depois: "719b5aab87af9b6b01ab295f5b6b4f84" },
  "public.reprocessar_faltas_corte(uuid)": { antes: "37f6c5bd58a024be901140fc70907e3e", depois: "47a852b5ba5e19c9d654af85602aed3e" },
  "public.integracao_gerar_json_confirmar(uuid,jsonb)": { antes: "e53973ef946a10dded322143f036508d", depois: "f2c7b948efd447c7a9ce8849327f5266" },
  "public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)": { antes: "0c73eaa77e731f0d92eec26795dace48", depois: "9e71aba7c5cb8a06adc6614799c43144" },
  "public.excluir_loja(uuid)": { antes: "59233923358161cf99c1733e3d118570", depois: "b67e0568e8d5de6572ff0c38ec20796f" },
  "public.excluir_papel(uuid,uuid)": { antes: "3b6376d53c933686047397b68885b4d8", depois: "2d43168924e7fcebc0541f469c96d00a" },
  "public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)": { antes: "560382f580db6bbd21b4a3c395cf147c", depois: "0bdc663da768f1feda8f97e425c8f947" },
  "public._armario_salvar_core(uuid,uuid,uuid,text,integer,text,jsonb)": { antes: "74a283f00adf263c2e5c1adf676f0766", depois: "8c0dd1c2d498ccfc5f5a3d5d89039ef1" },
  "public._armario_duplicar_core(uuid,text)": { antes: "c671fd93378eeadf819b6a70885d38a6", depois: "eb902c14c16bf6e77ab85f4377ddcf94" },
  "public.otb_salvar_colecao(jsonb)": { antes: "102b85903cb30103c6f68c7715537ba5", depois: "a5caeaf4b83076383728492441ff9292" },
  "public.set_artigo_categorias(uuid,jsonb)": { antes: "c36f824b579e000a7a0434169690b562", depois: "5d71a78c2232bfafcb300d8296fea004" },
  "public.set_empresa_categorias(jsonb,uuid[])": { antes: "f03f0ebe89ee8262597bdaa487112457", depois: "f01e1a7e9fe9a56198fd66f486ec6af2" },
  "public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)": { antes: "f16794002460b3229e41bbb47c9e765a", depois: "9c0db62ca8417051100e8de3efeb3a93" },
  "public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)": { antes: "b00e6c195035f4588f492e306c4ca536", depois: "464fc1048adf62c7f5724f4e13892dce" },
  "public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)": { antes: "ad6c775a57fedcc38fb6711af63237c8", depois: "aaa03e0ff0f1f3128ed4ba59115afaf6" },
  "public.reset_loja(uuid)": { antes: "32cebd6e81bf0ce0d2bd2235c3ac7e3b", depois: "9273eca4b4db53175006da8e6d16e714" },
  "public.regerar_skus_loja_aplicar(uuid,jsonb)": { antes: "90bed8b60f62326056025ec451a33ceb", depois: "f911af1bf50c83d5104be804abfc6ee0" },
  "public._audit_perms_snap(text,uuid)": { antes: null, depois: "d0d6a1776f74b84002fb3cfd10dc0f0b" },
  "public._audit_perms_dif(jsonb,jsonb)": { antes: null, depois: "0f087083b54bb3879ee4ac0419125c72" },
  "public._audit_oc_itens_foto(text,uuid)": { antes: null, depois: "a2c60382a4ffceba2e27226fe8a14267" },
  "public._audit_oc_itens_registrar(text,uuid,jsonb)": { antes: null, depois: "ce862598467b450bce9a94c7ff877933" },
  "public._audit_oc_itens_excluida(text,uuid)": { antes: null, depois: "a8d8ef077e92344a140dc224ca3559a0" },
  "public._audit_secao_foto(text,jsonb)": { antes: null, depois: "2bbba043ae44a47ce0b756316661678b" },
  "public._audit_secao_registrar(text,jsonb,jsonb)": { antes: null, depois: "d785213785fa1c534425dafe8c5c4cb3" },
};
