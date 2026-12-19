-- Volta COMPLETA da 20261231630000_auditoria_gatilhos (OPCIONAL, DEPOIS do _down, em HORARIO CALMO): apaga os 46 gatilhos que ela criou (so os de nome audit_<tabela> / audit_<tabela>_upd das 39 tabelas,
-- que sejam do fn_audit; nenhum dos 33 de antes) + o gatilho `audit_ocs_tecido_itens` dos itens da OC de tecido e os 3 gatilhos BEFORE DELETE de exclusao das OCs (so os da funcao propria) + as 2 funcoes de gatilho novas
-- (so se estiverem no texto da 630000). Os registros JA gravados em audit_log ficam como estao. DROP TRIGGER toma ACCESS EXCLUSIVE na tabela ate o COMMIT (lock_timeout 1500ms: 55P03 = nada mudou).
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
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('etiquetas', 'audit_etiquetas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_etiqueta', 'audit_variantes_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('enderecamento_tecido', 'audit_enderecamento_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('destinos_saida', 'audit_destinos_saida', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_observacoes', 'audit_modelo_observacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_variante_fotos', 'audit_modelo_variante_fotos', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('armarios', 'audit_armarios', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_subcolecoes', 'audit_colecao_subcolecoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_mixes', 'audit_colecao_mixes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('otb_simulacoes', 'audit_otb_simulacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{otb_rev,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('modelo_etiquetas', 'audit_modelo_etiquetas', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('modelo_etiquetas', 'audit_modelo_etiquetas_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{custo_previsto,updated_at,created_at,rev,plan_rev}', false),
      ('mix_padroes', 'audit_mix_padroes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('mix_padroes', 'audit_mix_padroes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{updated_at,created_at,rev,plan_rev}''::text[])', 16, '{updated_at,created_at,rev,plan_rev}', false)
    ) AS x(tabela, nome, eventos, quando, mascara, frag, espelho) LOOP
    IF to_regclass('public.' || r.tabela) IS NOT NULL AND EXISTS (
         SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome AND t.tgfoid = 'public.fn_audit()'::regprocedure) THEN
      EXECUTE format('DROP TRIGGER %I ON public.%I', r.nome, r.tabela);
    END IF;
  END LOOP;
  -- os gatilhos proprios (so se forem das funcoes proprias) e depois as funcoes (so se estiverem no texto desta migration; sem CASCADE: se outro gatilho as usar, o DROP recusa)
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.ocs_tecido_itens') AND t.tgname = 'audit_ocs_tecido_itens' AND t.tgfoid = to_regprocedure('public.fn_audit_oc_tecido_item()')) THEN
    DROP TRIGGER audit_ocs_tecido_itens ON public.ocs_tecido_itens;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.papel_permissoes') AND t.tgname = 'audit_papel_permissoes' AND t.tgfoid = to_regprocedure('public.fn_audit_papel_permissao()')) THEN
    DROP TRIGGER audit_papel_permissoes ON public.papel_permissoes;
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('ocs_tecido', 'audit_ocs_tecido_del_itens'), ('ocs_aviamento', 'audit_ocs_aviamento_del_itens'), ('ocs_etiqueta', 'audit_ocs_etiqueta_del_itens')
    ) AS x(tabela, nome) LOOP
    IF to_regclass('public.' || r.tabela) IS NOT NULL AND EXISTS (
         SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome AND t.tgfoid = to_regprocedure('public.fn_audit_oc_excluida()')) THEN
      EXECUTE format('DROP TRIGGER %I ON public.%I', r.nome, r.tabela);
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_audit_oc_tecido_item()') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.fn_audit_oc_tecido_item()'))) = 'e2ef43f575cb316e75614a18b13fd4f9' THEN
    DROP FUNCTION public.fn_audit_oc_tecido_item();
  END IF;
  IF to_regprocedure('public.fn_audit_oc_excluida()') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.fn_audit_oc_excluida()'))) = '36c2884668ed231603346a80cf476408' THEN
    DROP FUNCTION public.fn_audit_oc_excluida();
  END IF;
  IF to_regprocedure('public.fn_audit_papel_permissao()') IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.fn_audit_papel_permissao()'))) = '332b8f8ac09c9e5b509e48d9111b1d3a' THEN
    DROP FUNCTION public.fn_audit_papel_permissao();
  END IF;
END
$apaga$;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('etiquetas', 'audit_etiquetas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_etiqueta', 'audit_variantes_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('enderecamento_tecido', 'audit_enderecamento_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('destinos_saida', 'audit_destinos_saida', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_observacoes', 'audit_modelo_observacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_variante_fotos', 'audit_modelo_variante_fotos', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('armarios', 'audit_armarios', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_subcolecoes', 'audit_colecao_subcolecoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_mixes', 'audit_colecao_mixes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('otb_simulacoes', 'audit_otb_simulacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{otb_rev,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('modelo_etiquetas', 'audit_modelo_etiquetas', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('modelo_etiquetas', 'audit_modelo_etiquetas_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{custo_previsto,updated_at,created_at,rev,plan_rev}', false),
      ('mix_padroes', 'audit_mix_padroes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('mix_padroes', 'audit_mix_padroes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{updated_at,created_at,rev,plan_rev}''::text[])', 16, '{updated_at,created_at,rev,plan_rev}', false)
    ) AS x(tabela, nome, eventos, quando, mascara, frag, espelho) LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome) THEN
      RAISE EXCEPTION 'audg630x_pos: o gatilho % de public.% continua' , r.nome, r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_audit_oc_tecido_item()') IS NOT NULL OR to_regprocedure('public.fn_audit_oc_excluida()') IS NOT NULL OR to_regprocedure('public.fn_audit_papel_permissao()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname IN ('audit_ocs_tecido_itens', 'audit_papel_permissoes', 'audit_ocs_tecido_del_itens', 'audit_ocs_aviamento_del_itens', 'audit_ocs_etiqueta_del_itens')
                 AND t.tgfoid IN (SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_audit_oc_tecido_item', 'fn_audit_oc_excluida', 'fn_audit_papel_permissao'))) THEN
    RAISE EXCEPTION 'audg630x_pos: os gatilhos ou as funcoes proprias (itens da OC de tecido / exclusao das OCs / papel_permissoes) continuam' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
