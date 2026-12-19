// GERADO por .superpowers/sdd/2026-12-18-deploy-b/mig/630-gera.py - NAO edite a mao (regere). md5 do pg_get_functiondef ANTES e DEPOIS de cada funcao da 20261231640000 (Task 3 do deploy da Auditoria global).
export const MD5_640: Record<string, { antes: string | null; depois: string }> = {
  "public.set_user_permissions(uuid,uuid,jsonb)": { antes: "9a0cc89cec2f843ab2a5bf408cafecdf", depois: "70169b8a893e7bf19ab0c4a6f19d6127" },
  "public.salvar_papel(uuid,uuid,text,text,jsonb)": { antes: "ede0d4ad42c0f8f772207aae18e4b670", depois: "4bb5049a62c38f58b1ab47b325270049" },
  "public.aprovar_servico_mo(uuid,uuid,boolean,text)": { antes: "48667b282196830bcb132db561782b84", depois: "a24f7bc06f94b9f5fbfa63ff9e33a822" },
  "public.reprocessar_faltas_corte(uuid)": { antes: "37f6c5bd58a024be901140fc70907e3e", depois: "9040485ba243b3216c945366a193460c" },
  "public.integracao_gerar_json_confirmar(uuid,jsonb)": { antes: "e53973ef946a10dded322143f036508d", depois: "f2c7b948efd447c7a9ce8849327f5266" },
  "public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)": { antes: "0c73eaa77e731f0d92eec26795dace48", depois: "9e71aba7c5cb8a06adc6614799c43144" },
  "public.excluir_loja(uuid)": { antes: "59233923358161cf99c1733e3d118570", depois: "b67e0568e8d5de6572ff0c38ec20796f" },
  "public._audit_perms_snap(text,uuid)": { antes: null, depois: "d0d6a1776f74b84002fb3cfd10dc0f0b" },
  "public._audit_perms_dif(jsonb,jsonb)": { antes: null, depois: "0f087083b54bb3879ee4ac0419125c72" },
};
