-- Volta da 20261231630000_auditoria_gatilhos: NAO HA O QUE DESFAZER no texto de nenhuma funcao - e so GUARDA. Os gatilhos ficam INERTES (com o fn_audit de antes eles gravam o registro simples de sempre
-- em qualquer tabela; com a 620000 viva continuam gravando). Este arquivo existe para a volta ficar completa e na ordem: ele RECUSA (P0001 `audg630d_640_viva`, NADA muda) enquanto a 640000 estiver viva
-- (as funcoes de acao set_user_permissions/salvar_papel calam o gatilho de user_permissions/papeis e gravam o proprio registro; sem a 630000 o excluir_papel perderia o registro).
-- ATENCAO: os gatilhos proprios da rodada 2 (itens da OC de tecido e exclusao das OCs) NAO ficam inertes como os do fn_audit: com a 640000 desfeita o Salvar da OC de tecido volta SEM o silencio e o gatilho dos itens
-- passa a gravar 1 linha por item que o Salvar mexe; o gatilho da exclusao so grava se a auxiliar da 640000 existir. Para desligar de vez use o _down_drop (e ele nao apaga o que ja foi gravado).
-- Para APAGAR de verdade os gatilhos: 20261231630000_auditoria_gatilhos_down_drop.sql (opcional, DEPOIS, horario calmo).
-- Ordem LIFO: ... -> 640000_down -> ESTE -> 620000_down. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.set_user_permissions(uuid,uuid,jsonb)', '7216399024d4fc2a01f726bf2f8a95cb'),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', '4bb5049a62c38f58b1ab47b325270049'),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', '719b5aab87af9b6b01ab295f5b6b4f84'),
      ('public.reprocessar_faltas_corte(uuid)', '47a852b5ba5e19c9d654af85602aed3e'),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'f2c7b948efd447c7a9ce8849327f5266'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '9e71aba7c5cb8a06adc6614799c43144'),
      ('public.excluir_loja(uuid)', 'b67e0568e8d5de6572ff0c38ec20796f'),
      ('public.excluir_papel(uuid,uuid)', '2d43168924e7fcebc0541f469c96d00a'),
      ('public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)', '0bdc663da768f1feda8f97e425c8f947'),
      ('public._armario_salvar_core(uuid,uuid,uuid,text,integer,text,jsonb)', '8c0dd1c2d498ccfc5f5a3d5d89039ef1'),
      ('public._armario_duplicar_core(uuid,text)', 'eb902c14c16bf6e77ab85f4377ddcf94'),
      ('public.otb_salvar_colecao(jsonb)', 'a5caeaf4b83076383728492441ff9292'),
      ('public.set_artigo_categorias(uuid,jsonb)', '5d71a78c2232bfafcb300d8296fea004'),
      ('public.set_empresa_categorias(jsonb,uuid[])', 'f01e1a7e9fe9a56198fd66f486ec6af2'),
      ('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', '9c0db62ca8417051100e8de3efeb3a93'),
      ('public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)', '464fc1048adf62c7f5724f4e13892dce'),
      ('public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)', 'aaa03e0ff0f1f3128ed4ba59115afaf6'),
      ('public.reset_loja(uuid)', '9273eca4b4db53175006da8e6d16e714'),
      ('public.regerar_skus_loja_aplicar(uuid,jsonb)', 'f911af1bf50c83d5104be804abfc6ee0'),
      ('public.salvar_mix_padrao(uuid,text,jsonb,integer)', '9e0aa471e133594bb743b67cb3c92cf3'),
      ('public.salvar_colecao_pv(uuid,jsonb,jsonb)', '9f08a7c014ea52915ea73c1faff1eb3c'),
      ('public._salvar_etiquetas_modelo_core(uuid,jsonb)', 'a20ff847fb9d2b923d372c2c62f536d1'),
      ('public._audit_perms_snap(text,uuid)', 'd0d6a1776f74b84002fb3cfd10dc0f0b'),
      ('public._audit_perms_dif(jsonb,jsonb)', '0f087083b54bb3879ee4ac0419125c72'),
      ('public._audit_oc_itens_foto(text,uuid)', 'a2c60382a4ffceba2e27226fe8a14267'),
      ('public._audit_oc_itens_registrar(text,uuid,jsonb)', 'ce862598467b450bce9a94c7ff877933'),
      ('public._audit_oc_itens_excluida(text,uuid)', 'a8d8ef077e92344a140dc224ca3559a0'),
      ('public._audit_secao_foto(text,jsonb)', '0deba8ed65728a939900f57505500de4'),
      ('public._audit_secao_registrar(text,jsonb,jsonb)', 'c9f1039175509464381939f52c08b39d')
    ) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) = r.depois THEN
      RAISE EXCEPTION 'audg630d_640_viva: % ainda esta no texto da 640000 - rode o 20261231640000_auditoria_acoes_down antes; nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RAISE NOTICE 'audg630d: nada a desfazer (os gatilhos ficam inertes); para apagar use o _down_drop';
END
$guarda$;

NOTIFY pgrst, 'reload schema';
COMMIT;
