-- Volta COMPLETA da 20261231630000_auditoria_gatilhos (OPCIONAL, DEPOIS do _down, em HORARIO CALMO): apaga os 32 gatilhos que ela criou (so os de nome audit_<tabela> / audit_<tabela>_upd das 27 tabelas,
-- que sejam do fn_audit; nenhum dos 33 de antes). Os registros JA gravados em audit_log ficam como estao. DROP TRIGGER toma ACCESS EXCLUSIVE na tabela ate o COMMIT (lock_timeout 1500ms: 55P03 = nada mudou).
--   SET app.confirmo_apagar_gatilhos_auditoria = 'sim';   (na MESMA sessao, antes de rodar o arquivo; GUC de SESSAO, nao SET LOCAL)
-- Recusas (P0001, NADA muda): sem a confirmacao (`audg630x_confirma`); a 640000 ainda viva (`audg630x_640_viva`). Idempotente. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_gatilhos_auditoria', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'audg630x_confirma: apagar os gatilhos de auditoria para de registrar essas tabelas; confirme com SET app.confirmo_apagar_gatilhos_auditoria = ''sim'' (sessao) - nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.set_user_permissions(uuid,uuid,jsonb)', '70169b8a893e7bf19ab0c4a6f19d6127'),
      ('public.salvar_papel(uuid,uuid,text,text,jsonb)', '4bb5049a62c38f58b1ab47b325270049'),
      ('public.aprovar_servico_mo(uuid,uuid,boolean,text)', 'a24f7bc06f94b9f5fbfa63ff9e33a822'),
      ('public.reprocessar_faltas_corte(uuid)', '9040485ba243b3216c945366a193460c'),
      ('public.integracao_gerar_json_confirmar(uuid,jsonb)', 'f2c7b948efd447c7a9ce8849327f5266'),
      ('public.salvar_plan_tecido_cards(uuid,jsonb,integer,jsonb)', '9e71aba7c5cb8a06adc6614799c43144'),
      ('public.excluir_loja(uuid)', 'b67e0568e8d5de6572ff0c38ec20796f'),
      ('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)', '3622494631af3f6fac381aa1ace5b421'),
      ('public._salvar_oc_aviamento_core(uuid,jsonb,jsonb,integer)', '464fc1048adf62c7f5724f4e13892dce'),
      ('public.salvar_oc_etiqueta(uuid,jsonb,jsonb,integer)', 'aaa03e0ff0f1f3128ed4ba59115afaf6'),
      ('public.reset_loja(uuid)', '9273eca4b4db53175006da8e6d16e714'),
      ('public.regerar_skus_loja_aplicar(uuid,jsonb)', 'f911af1bf50c83d5104be804abfc6ee0'),
      ('public._audit_perms_snap(text,uuid)', 'd0d6a1776f74b84002fb3cfd10dc0f0b'),
      ('public._audit_perms_dif(jsonb,jsonb)', '0f087083b54bb3879ee4ac0419125c72'),
      ('public._audit_oc_itens_foto(text,uuid)', '8a0546cd2d0e5e4c4cd29a46a9a1d8f6'),
      ('public._audit_oc_itens_registrar(text,uuid,jsonb)', 'dc7117fd53423084fbf164f91685c3e7')
    ) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) = r.depois THEN
      RAISE EXCEPTION 'audg630x_640_viva: % ainda esta no texto da 640000 - rode o 20261231640000_auditoria_acoes_down antes; nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DO $apaga$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])')
    ) AS x(tabela, nome, eventos, quando) LOOP
    IF to_regclass('public.' || r.tabela) IS NOT NULL AND EXISTS (
         SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome AND t.tgfoid = 'public.fn_audit()'::regprocedure) THEN
      EXECUTE format('DROP TRIGGER %I ON public.%I', r.nome, r.tabela);
    END IF;
  END LOOP;
END
$apaga$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])')
    ) AS x(tabela, nome, eventos, quando) LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome) THEN
      RAISE EXCEPTION 'audg630x_pos: o gatilho % de public.% continua' , r.nome, r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
