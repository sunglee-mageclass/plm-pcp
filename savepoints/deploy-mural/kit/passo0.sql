-- DEPLOY DO MURAL (Mural em Estilo & Engenharia) — PASSO 0 (SÓ LEITURA, ESTRITO)
-- Sempre executado em transação READ ONLY por passo0.sh (jsonb_object_agg inline; NUNCA CREATE FUNCTION; nada é gravado).
-- Confere, antes de qualquer mudança:
--   (1) o DEPLOY ANTERIOR INTEIRO (67º = Deploy D, e o 66º = Deploy C que ele herda): os md5 vivos das funções que eles
--       trocaram, os 16 gatilhos do 910000/920000 e a 690000 LIGADA;
--   (2) as DEPENDÊNCIAS que as 7 migrations do Mural exigem nos guardas delas (tabelas, funções, colunas de `modelos`, o loop
--       genérico do `_wipe_tenant_core`, `_plan_tecido_criar_card_core` 4fc98f6c, `_auditoria_area` no texto ANTES e a
--       `_auditoria_numjson_ok` da Auditoria);
--   (3) o ESTADO de cada uma das 7 migrations (ANTES | DEPOIS | NEUTRO | INESPERADO) pelo md5 vivo de cada função e pela
--       presença de tabelas, gatilhos, policies, publicação do Realtime, colunas e CHECK; ordem e situação global. A 991000
--       (Auditoria, só redefine `_auditoria_numjson_ok`) NÃO cria objeto algum: o estado dela é SÓ o md5 dessa função
--       (174c19ff… = ANTES, af1eb242… = DEPOIS; qualquer outro texto = INESPERADO = PARE, inclusive o d5137cad…, texto SUPERADO que só
--       a cópia local e a prévia chegaram a ter: a produção nunca). A busca de "extras" por nome `mural`
--       não a enxerga (o nome da função não tem `mural`): por isso o md5 é conferido de forma explícita;
--   (4) o STORAGE: bucket `modelos` com as policies de INSERT e de DELETE por pasta da loja (as de produção vêm da
--       20260612125741; policy `previa_local_*` NÃO vale) e `allowed_mime_types` nulo (o Mural sobe WebP e apaga arquivo);
--   (5) contagens informativas (usuários que já têm a seção nova, produtos comprados que já divergem do card em subcoleção).
-- Cada md5 daqui vem do bloco `$guarda$` da migration respectiva (repin.sh confere nos dois sentidos).
BEGIN TRANSACTION READ ONLY;

DO $$
DECLARE
  r record;
  v_m jsonb := '{}'::jsonb;
  v_cnt jsonb := '{}'::jsonb;

  -- (1) deploy anterior
  v_690_val boolean := false;
  v_ant_falhas text[] := ARRAY[]::text[];
  v_trg910_n int := 0;
  v_trg920_n int := 0;

  -- (2) dependências
  v_dep_faltam text[] := ARRAY[]::text[];
  v_wipe text;
  v_criar_card text;
  v_aud text;
  v_aud_estado text;

  -- (3) estado do Mural
  v_p text;
  v_d text;
  v_o940 int; v_o950 int; v_o960 int; v_o970 int; v_o990 int;
  v_numjson text;
  v_tab_extras text[];
  v_fn_extras text[];
  v_s940 text; v_s950 text; v_s960 text; v_s970 text; v_s980 text; v_s990 text; v_s991 text;
  v_estados text[];
  v_rank int;
  v_rank_ant int := 0;
  v_est text;
  v_ordem text := 'OK';
  v_sit text := 'INESPERADO';
  v_mural_tabelas int;
  v_mural_pub int;

  -- (4) storage
  v_st_ins text[];
  v_st_del text[];
  v_st_restr int;
  v_bucket_n int;
  v_bucket_mime text;
  v_bucket_tam text;
  v_st text := 'OK';

  -- (5) informativos
  v_sec_users bigint; v_sec_papeis bigint; v_sec_total bigint;
  v_comp_acab bigint; v_comp_acab_div bigint; v_comp_acab_div_real bigint;
  v_comp_imp bigint; v_comp_imp_div bigint; v_comp_imp_div_real bigint;
  v_lojas bigint; v_modelos bigint; v_colecoes bigint; v_subcol bigint; v_audit_total bigint;
  v_adesivos bigint := 0; v_adesivos_tam bigint := 0; v_vagas bigint := 0; v_refs bigint := 0; v_ped bigint := 0; v_ped_pend bigint := 0; v_ped_pend_semlanc bigint := 0;
  v_cons_ativas bigint; v_tx_longas bigint; v_con_abertas bigint; v_a15 bigint; v_a1h bigint;
BEGIN
  SELECT coalesce(jsonb_object_agg(sig, md5(pg_get_functiondef(to_regprocedure(sig)))), '{}'::jsonb)
    INTO v_m
    FROM unnest(ARRAY[
      -- deploy anterior: 66º (Deploy C) e 67º (Deploy D)
      'public._audit_exige_ator()',
      'public.set_empresa_categorias(jsonb,uuid[])',
      'public._sku_fornecedor_modelo(uuid)',
      'public.fn_cores_apelido_tonalidade()',
      'public.lancar_modelo(uuid,date,boolean)',
      'public._relatorio_executar_core(uuid,jsonb)',
      'public._exportar_exige()',
      'public._import_nome_norm(text)',
      'public._modelo_colecao_rotulo(uuid,uuid,text)',
      'public._sku_norm_sigla(text)',
      'public.fn_sigla_sku_normaliza()',
      'public._exportar_tecidos_core(uuid,text,text[],text[],integer)',
      'public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)',
      'public.exportar_tecidos(text,text[],text[],integer)',
      'public.exportar_tecidos(text,text[],text[],integer,text)',
      'public._kanban_cond_na_comprado()',
      'public._avaliar_condicoes_kanban_core(uuid,uuid[])',
      'public._corvo_mapa_permissao()',
      'public._sku_codigo2_por_indice(integer)',
      'public._sku_proximo_codigo2(text[])',
      'public.fn_sigla_sku_auto_2chars()',
      'public.fn_sigla_sku_unica_cor()',
      'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)',
      -- dependências do Mural que o kit PINA por md5
      'public._plan_tecido_criar_card_core(uuid,uuid,jsonb)',
      'public._auditoria_area(text)',
      'public._auditoria_numjson_ok(text,text)',
      -- as funções do Mural (os 2 _core compartilhados entre a 960000 e a 980000 por último)
      'public._mural_data_lancamento(uuid,uuid,text)',
      'public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)',
      'public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)',
      'public._mural_excluir_vaga_core(uuid)',
      'public.mural_excluir_vaga(uuid)',
      'public._mural_vagas_plano_core(uuid,uuid)',
      'public.mural_vagas_plano(uuid,uuid)',
      'public._mural_vaga_virar_card_core(uuid,uuid)',
      'public.mural_vaga_virar_card(uuid,uuid)',
      'public._mural_vaga_concluir_core(uuid,uuid)',
      'public.mural_vaga_concluir(uuid,uuid)',
      'public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)',
      'public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)',
      'public._mural_excluir_adesivo_core(uuid,uuid)',
      'public.mural_excluir_adesivo(uuid)',
      'public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)',
      'public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)',
      'public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)',
      'public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)',
      'public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)',
      'public.mural_limpar_aparencia(uuid,uuid,text,integer)',
      'public._mural_referencias_arranjo_unico()',
      'public._mural_aparencia_unica()',
      'public.fn_mural_pedido_unico()',
      'public.fn_mural_pedido_velho()',
      'public.mural_pedir_troca(uuid,uuid,uuid,text,text)',
      'public._mural_cancelar_troca_core(uuid)',
      'public.mural_cancelar_troca(uuid)',
      'public.mural_decidir_troca(uuid,boolean,text)',
      'public.fn_mural_pedido_confirma_anterior()',
      'public._mural_confirmar_resultado_troca_core(uuid)',
      'public.mural_confirmar_resultado_troca(uuid)',
      'public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)',
      'public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)',
      'public._mural_decidir_troca_core(uuid,boolean,text)',
      'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'
    ]) AS sig
   WHERE to_regprocedure(sig) IS NOT NULL;

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (1) DEPLOY ANTERIOR INTEIRO (67º Deploy D; herda o 66º Deploy C)
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  IF v_m->>'public._audit_exige_ator()' = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    EXECUTE 'SELECT public._audit_exige_ator()' INTO v_690_val;
  END IF;
  IF NOT coalesce(v_690_val, false) THEN v_ant_falhas := v_ant_falhas || '66-690000-DESLIGADA_ou_ausente'::text; END IF;

  FOR r IN SELECT * FROM (VALUES
      ('66-800000',            'public.set_empresa_categorias(jsonb,uuid[])',                                   'd15c866107138da3a21f3ece7c285dc7'),
      ('66-810000',            'public._sku_fornecedor_modelo(uuid)',                                           'ff66c95e72c89a73eb6c0c0226eeb06e'),
      ('66-820000',            'public.fn_cores_apelido_tonalidade()',                                          'b097368ce840b741a19498916ff22e14'),
      ('66-840000',            'public.lancar_modelo(uuid,date,boolean)',                                       '9c7b0ac4760c8c121431585d87b59534'),
      ('66-850000',            'public._relatorio_executar_core(uuid,jsonb)',                                   '475bdcb450ba9af36393489ebcbe46c0'),
      ('67-900000-core6',      'public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)',           '88e5c565b03e5d1d56edd6455966a077'),
      ('67-900000-core5-some', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)',                NULL),
      ('67-900000-wrap5',      'public.exportar_tecidos(text,text[],text[],integer,text)',                      '0de14c7188e526e7cb10d19c75593a84'),
      ('67-900000-wrap4-some', 'public.exportar_tecidos(text,text[],text[],integer)',                           NULL),
      ('67-910000-na_comprado','public._kanban_cond_na_comprado()',                                             '1ddaf21ac003082d2f10c74cc1de3598'),
      ('67-910000-avaliar',    'public._avaliar_condicoes_kanban_core(uuid,uuid[])',                            '02b58368012eb56952b701029363ecfa'),
      ('67-910000-corvo',      'public._corvo_mapa_permissao()',                                                'a87d9ea9b4394d0d127f048595b61a4e'),
      ('67-920000-codigo2',    'public._sku_codigo2_por_indice(integer)',                                       '532c1d66e7a7ca4c8ce05e8cbef37b0b'),
      ('67-920000-proximo2',   'public._sku_proximo_codigo2(text[])',                                           '03d0af0f1a57e2468ec9c24117c61781'),
      ('67-920000-auto2',      'public.fn_sigla_sku_auto_2chars()',                                             '39f8eb15c43d20df7f1e328caba13170'),
      ('67-920000-unica_cor',  'public.fn_sigla_sku_unica_cor()',                                               '65324bc09fc1604ed8f2f59e413c727d'),
      ('67-930000-exp_prod',   'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)',  'c5b32435187427cea1953014b563891e')
    ) AS f(rot, sig, esperado)
  LOOP
    IF (v_m->>r.sig) IS DISTINCT FROM r.esperado THEN
      v_ant_falhas := v_ant_falhas || (r.rot || '(vivo=' || coalesce(v_m->>r.sig, 'ausente') || ')');
    END IF;
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['public._exportar_exige()', 'public._import_nome_norm(text)', 'public._modelo_colecao_rotulo(uuid,uuid,text)',
                               'public._sku_norm_sigla(text)', 'public.fn_sigla_sku_normaliza()']) AS sig
  LOOP
    IF NOT (v_m ? r.sig) THEN v_ant_falhas := v_ant_falhas || ('66-dep-ausente:' || r.sig); END IF;
  END LOOP;

  SELECT count(*) INTO v_trg910_n
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND NOT t.tgisinternal
     AND ((c.relname = 'modelos' AND t.tgname = 'trg_kanban_fila_upd_campos_d')
          OR (c.relname IN ('modelo_skus', 'modelo_etiquetas', 'produtos_acabados', 'produtos_importados')
              AND t.tgname IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del')));
  SELECT count(*) INTO v_trg920_n
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND NOT t.tgisinternal
     AND ((c.relname = 'empresas' AND t.tgname = 'trg_empresas_sigla_sku_regras')
          OR (c.relname = 'cores_apelido' AND t.tgname = 'trg_cores_apelido_sigla_sku_regras')
          OR (c.relname = 'cores' AND t.tgname = 'trg_cores_sigla_sku_regras'));
  IF v_trg910_n <> 13 THEN v_ant_falhas := v_ant_falhas || ('67-910000-gatilhos=' || v_trg910_n); END IF;
  IF v_trg920_n <> 3 THEN v_ant_falhas := v_ant_falhas || ('67-920000-gatilhos=' || v_trg920_n); END IF;

  RAISE INFO 'RESULTADO base67 %', CASE WHEN cardinality(v_ant_falhas) = 0 THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO base67_falhas %', coalesce(nullif(array_to_string(v_ant_falhas, ';'), ''), 'nenhuma');

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (2) DEPENDÊNCIAS do Mural (o que os guardas das 7 migrations exigem; se faltar, a migration recusa — aqui é antes)
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  FOR r IN SELECT unnest(ARRAY['tenants', 'colecoes', 'colecao_subcolecoes', 'colecao_semanas', 'artigos', 'modelos', 'users', 'audit_log',
                               'plan_tecido', 'plan_tecido_subcolecoes', 'plan_tecido_linhas', 'plan_tecido_slots', 'plan_tecido_materiais',
                               'plan_tecido_variantes', 'plan_tecido_slot_oc', 'integracao_produtos', 'produtos_acabados', 'produtos_importados',
                               'user_permissions', 'papel_permissoes']) AS t
  LOOP
    IF to_regclass('public.' || r.t) IS NULL THEN v_dep_faltam := v_dep_faltam || ('tabela:' || r.t); END IF;
  END LOOP;
  FOR r IN SELECT unnest(ARRAY['public.get_user_tenant_id()', 'public.fn_audit()', 'public._exige_modulos(text[])', 'public._seg_exige_pagina(text[])',
                               'public.user_can_edit(text)', 'public.is_tenant_admin()', 'public.is_super_admin()', 'public._tenant_modulo_ligado(uuid,text)',
                               'public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', 'public._plan_tecido_criar_card_core(uuid,uuid,jsonb)',
                               'public._wipe_tenant_core(uuid,boolean)', 'public._auditoria_area(text)', 'public._auditoria_numjson_ok(text,text)']) AS s
  LOOP
    IF to_regprocedure(r.s) IS NULL THEN v_dep_faltam := v_dep_faltam || ('funcao:' || r.s); END IF;
  END LOOP;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
         AND column_name IN ('lancado', 'data_lancamento_real', 'semana', 'data_lancamento')) <> 4 THEN
    v_dep_faltam := v_dep_faltam || 'colunas:modelos(lancado,data_lancamento_real,semana,data_lancamento)'::text;
  END IF;
  IF to_regprocedure('public._wipe_tenant_core(uuid,boolean)') IS NOT NULL THEN
    v_wipe := pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'));
    IF position('information_schema.columns' IN v_wipe) = 0 OR position('column_name = ''tenant_id''' IN v_wipe) = 0
       OR position('DELETE FROM public.%I WHERE tenant_id = $1' IN v_wipe) = 0 THEN
      v_dep_faltam := v_dep_faltam || '_wipe_tenant_core-sem-o-loop-generico-por-tenant_id'::text;
    END IF;
  END IF;
  v_criar_card := v_m->>'public._plan_tecido_criar_card_core(uuid,uuid,jsonb)';
  IF v_criar_card IS DISTINCT FROM '4fc98f6c83c88103176530315e6e7c07' THEN
    v_dep_faltam := v_dep_faltam || ('_plan_tecido_criar_card_core-md5=' || coalesce(v_criar_card, 'ausente'));
  END IF;
  v_aud := v_m->>'public._auditoria_area(text)';
  v_aud_estado := CASE v_aud WHEN 'e961103cf0f1f5c2ca0adcad6880dca4' THEN 'ANTES' WHEN '4d0254b7752424a01a8c9d5292fc5e11' THEN 'DEPOIS' ELSE 'OUTRO' END;
  IF v_aud_estado = 'OUTRO' THEN v_dep_faltam := v_dep_faltam || ('_auditoria_area-md5=' || coalesce(v_aud, 'ausente')); END IF;

  RAISE INFO 'RESULTADO dep %', CASE WHEN cardinality(v_dep_faltam) = 0 THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO dep_faltam %', coalesce(nullif(array_to_string(v_dep_faltam, ';'), ''), 'nenhuma');
  RAISE INFO 'RESULTADO dep_criar_card %', coalesce(v_criar_card, 'ausente');
  RAISE INFO 'RESULTADO dep_auditoria_area %', v_aud_estado;

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (3) ESTADO das 7 migrations do Mural
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- funções PRÓPRIAS de cada migration (os 2 _core que a 980000 reescreve são tratados à parte, abaixo)
  FOR r IN SELECT k.mig,
                  count(*) AS tot,
                  count(*) FILTER (WHERE v_m->>k.sig IS NULL) AS aus,
                  count(*) FILTER (WHERE v_m->>k.sig = k.depois) AS dep,
                  count(*) FILTER (WHERE k.neutro IS NOT NULL AND v_m->>k.sig = k.neutro) AS neu
             FROM (VALUES
      ('940000', 'public._mural_data_lancamento(uuid,uuid,text)', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f'),
      ('940000', 'public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', '2812860bdd803b16b487c9e3c3d642e2', '2938f6f5eba7166554d8a99e58934551'),
      ('940000', 'public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', 'bad18a32841436271b63f4ec08edf1d4', '0c52cfee361b3433594d9dea5ac0b73b'),
      ('940000', 'public._mural_excluir_vaga_core(uuid)', '82e568da8ccb0654daa217609c70a5df', 'c6febcf845a100d4375dc6da0797b940'),
      ('940000', 'public.mural_excluir_vaga(uuid)', 'd97c066596cd5f6e0cc3801e98bb0e03', '3ffc97e32b6975fe1c6ab896623d27a8'),
      ('940000', 'public._mural_vagas_plano_core(uuid,uuid)', '1f577a91d6ceadb65dfa12c4a3ba5a76', 'd95bcfd3f8374e32a73853be7752c993'),
      ('940000', 'public.mural_vagas_plano(uuid,uuid)', 'a4d0f6175038f8cd0f4b64d03c23be3e', 'd97b94695afa14f61375ac6efb15ca48'),
      ('940000', 'public._mural_vaga_virar_card_core(uuid,uuid)', '84a1709f6e19542637566225066c6059', 'c0cfebd548b13868cfd1f755fe1f9194'),
      ('940000', 'public.mural_vaga_virar_card(uuid,uuid)', 'fba6f3deefe5c7809183b31cb13acb49', '6e33540a51fa5adfd1e135b2e583bb34'),
      ('940000', 'public._mural_vaga_concluir_core(uuid,uuid)', 'bcd4294a5989f3442d88cffe42a01d47', 'e1a12cb40c5e994a1d2265078e43dd39'),
      ('940000', 'public.mural_vaga_concluir(uuid,uuid)', '525186a0f5e02a0ab814be86f1e34102', 'de2a88c4a7d8b37ded7d5725e02256f9'),
      ('950000', 'public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', '00a474c41523c52331890905486885de', 'b9cfc569f4477991b1177cf627303650'),
      ('950000', 'public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '7365d2ee522b8a2f176a0fe4f912f7e9', '48621fb584a77dda6896666fa88cec94'),
      ('950000', 'public._mural_excluir_adesivo_core(uuid,uuid)', 'f5127e62488ffd21366a4fb0ce9695b7', '882bcd9b0d757bd381f17ed3f41402c4'),
      ('950000', 'public.mural_excluir_adesivo(uuid)', '7ba41d4f41567e96011ebb6996d48694', '3aba9721438f0772423a55618a980dd7'),
      ('950000', 'public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', '21929e3c83eada011d120fb9d3861282', '0e49b8f3187609a7c2b0b89bc30e9030'),
      ('950000', 'public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '8171228415bbb5e37783651e21679a65', '04110a928e1fa22a7b56a5987c62e868'),
      ('950000', 'public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', '862054aac9a784b6e03b04ce8d83b591', '2cff8e1bff407cae7996bf9140658a80'),
      ('950000', 'public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', '0527a7e8a6c31bec0df4c6dfa8949ef0', 'a5b12eed818b796d631fba9d89e89059'),
      ('950000', 'public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', '3eea4b00fe545cbd425e035e7eee4695', '3d8c5d2cce70ee3ec3dbe624f135b95b'),
      ('950000', 'public.mural_limpar_aparencia(uuid,uuid,text,integer)', '716952aec4925e7b7cacc7ec1a90c6c0', '93afe038dd466db660b7107a96aefd76'),
      ('950000', 'public._mural_referencias_arranjo_unico()', '483d4c40b682fc0bfcc7583ced18ce64', 'fbf53949da60e679d1b77fa55d50cbd5'),
      ('950000', 'public._mural_aparencia_unica()', 'd3029e9671fc16437018c697b875a814', '8e2a465c73d5c1600d6338c3110bf624'),
      ('960000', 'public.fn_mural_pedido_unico()', '25caf04d93ea13ff71b749f460e1826f', 'de051cc41ced379f78cdd60311ae4b95'),
      ('960000', 'public.fn_mural_pedido_velho()', 'b3cdbc706f80779509424c1b308bfeeb', '71884ed61b7d055992b715b798c827d7'),
      ('960000', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '4d95079eec4eebb31535c37ef0fb93fb', '39b2c6662c0505c3dfcd02f11445e6bd'),
      ('960000', 'public._mural_cancelar_troca_core(uuid)', '73b0d2e097ec4db6a1ad5d94b0dac06b', 'b094c856f2506ef065a67ad82437d52f'),
      ('960000', 'public.mural_cancelar_troca(uuid)', '80013ed28517bd5f400d91015fb511b1', '4add7b43dea4a695adf0951b3bce3a0d'),
      ('960000', 'public.mural_decidir_troca(uuid,boolean,text)', 'b5e5bb4f387fd40ea547ccad030fa18e', '55b09b8bd226e1278881a20ccffde59b'),
      ('970000', 'public.fn_mural_pedido_confirma_anterior()', '0ab86a0d16b9b1d22428817e06d77de3', '6445c3c04dd9edbb79352b682f773fcd'),
      ('970000', 'public._mural_confirmar_resultado_troca_core(uuid)', 'b469e26f1a58678fc297c64f2a932dc7', '3156313661a0ae023980cb46a0154a80'),
      ('970000', 'public.mural_confirmar_resultado_troca(uuid)', 'd76509100864bdc5fa2acc47796b16e5', 'fba55bfe300bec7dec56c58e24ec3173'),
      ('990000', 'public._mural_redimensionar_adesivo_core(uuid,uuid,numeric,numeric,integer)', 'c0515e8658e9010fff9ba1fcebc35a9e', NULL),
      ('990000', 'public.mural_redimensionar_adesivo(uuid,numeric,numeric,integer)', '5c12cd699ecf4e1128d49886f6567b3c', NULL)
                  ) AS k(mig, sig, depois, neutro)
            GROUP BY k.mig
  LOOP
    v_cnt := v_cnt || jsonb_build_object(r.mig, jsonb_build_object('tot', r.tot, 'aus', r.aus, 'dep', r.dep, 'neu', r.neu));
  END LOOP;

  -- objetos de cada migration (tabelas, gatilhos, policies, publicação, colunas, índice, CHECK)
  SELECT count(*) INTO v_o940 FROM (
    SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = 'mural_vagas'
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname = 'mural_vagas' AND t.tgname = 'audit_mural_vagas'
    UNION ALL SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_vagas' AND policyname = 'mural_vagas_sel'
    UNION ALL SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_vagas'
  ) o;
  SELECT count(*) INTO v_o950 FROM (
    SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname IN ('mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia')
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace
        AND (c.relname, t.tgname) IN (('mural_adesivos', 'audit_mural_adesivos'), ('mural_referencias', 'audit_mural_referencias'), ('mural_referencias_arranjo', 'audit_mural_referencias_arranjo'),
                                      ('mural_aparencia', 'audit_mural_aparencia'), ('mural_referencias_arranjo', 'trg_mural_referencias_arranjo_unico'), ('mural_aparencia', 'trg_mural_aparencia_unica'))
    UNION ALL SELECT 1 FROM pg_policies WHERE schemaname = 'public'
        AND (tablename, policyname) IN (('mural_adesivos', 'mural_adesivos_sel'), ('mural_referencias', 'mural_referencias_sel'), ('mural_referencias_arranjo', 'mural_referencias_arranjo_sel'), ('mural_aparencia', 'mural_aparencia_sel'))
    UNION ALL SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename IN ('mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia')
  ) o;
  SELECT count(*) INTO v_o960 FROM (
    SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname = 'mural_pedidos_troca'
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace
        AND (c.relname, t.tgname) IN (('mural_pedidos_troca', 'trg_mural_pedido_unico'), ('modelos', 'trg_mural_pedido_velho'))
    UNION ALL SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND policyname = 'mural_pedidos_troca_sel'
    UNION ALL SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'mural_pedidos_troca'
  ) o;
  SELECT count(*) INTO v_o970 FROM (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca' AND column_name IN ('visto_em', 'visto_por', 'visto_por_nome')
    UNION ALL SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND indexname = 'mural_pedidos_troca_nao_visto_idx'
    UNION ALL SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace AND c.relname = 'mural_pedidos_troca' AND t.tgname = 'trg_mural_pedido_confirma_anterior'
  ) o;
  SELECT count(*) INTO v_o990 FROM (
    SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_adesivos' AND column_name IN ('largura', 'altura')
    UNION ALL SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.mural_adesivos') AND k.conname = 'mural_adesivos_tamanho_valido'
  ) o;

  v_p := v_m->>'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)';
  v_d := v_m->>'public._mural_decidir_troca_core(uuid,boolean,text)';

  -- 940000: 11 funções + 4 objetos
  v_s940 := CASE
    WHEN (v_cnt->'940000'->>'dep')::int = (v_cnt->'940000'->>'tot')::int AND v_o940 = 4 THEN 'DEPOIS'
    WHEN (v_cnt->'940000'->>'neu')::int = (v_cnt->'940000'->>'tot')::int AND v_o940 = 4 THEN 'NEUTRO'
    WHEN (v_cnt->'940000'->>'aus')::int = (v_cnt->'940000'->>'tot')::int AND v_o940 = 0 THEN 'ANTES'
    ELSE 'INESPERADO' END;
  -- 950000: 12 funções + 18 objetos + _auditoria_area (DEPOIS só com a ida viva; ANTES/NEUTRO devolvem o texto da 650000)
  v_s950 := CASE
    WHEN (v_cnt->'950000'->>'dep')::int = (v_cnt->'950000'->>'tot')::int AND v_o950 = 18 AND v_aud_estado = 'DEPOIS' THEN 'DEPOIS'
    WHEN (v_cnt->'950000'->>'neu')::int = (v_cnt->'950000'->>'tot')::int AND v_o950 = 18 AND v_aud_estado = 'ANTES' THEN 'NEUTRO'
    WHEN (v_cnt->'950000'->>'aus')::int = (v_cnt->'950000'->>'tot')::int AND v_o950 = 0 AND v_aud_estado = 'ANTES' THEN 'ANTES'
    ELSE 'INESPERADO' END;
  -- 960000: 6 funções próprias + pedir/decidir (texto da 960000 OU já o da 980000) + 5 objetos
  v_s960 := CASE
    WHEN (v_cnt->'960000'->>'dep')::int = (v_cnt->'960000'->>'tot')::int AND v_o960 = 5
         AND v_p IN ('c6a1078938ee8d72b220768fff51130b', 'dceb4b688c215be3dd8c57fd16829c1e') AND v_d IN ('6274e4e91a4f51dd29cc20cac4849d66', '9fc6521f5244df0063448e17bd9483da') THEN 'DEPOIS'
    WHEN (v_cnt->'960000'->>'neu')::int = (v_cnt->'960000'->>'tot')::int AND v_o960 = 5
         AND v_p = '53dec68e22311abdcaa74b2fd65331eb' AND v_d = '6c65ece66685e870020c79acb5e95aa1' THEN 'NEUTRO'
    WHEN (v_cnt->'960000'->>'aus')::int = (v_cnt->'960000'->>'tot')::int AND v_o960 = 0 AND v_p IS NULL AND v_d IS NULL THEN 'ANTES'
    ELSE 'INESPERADO' END;
  -- 970000: 3 funções próprias + 5 objetos (3 colunas, índice, gatilho)
  v_s970 := CASE
    WHEN (v_cnt->'970000'->>'dep')::int = (v_cnt->'970000'->>'tot')::int AND v_o970 = 5 THEN 'DEPOIS'
    WHEN (v_cnt->'970000'->>'neu')::int = (v_cnt->'970000'->>'tot')::int AND v_o970 = 5 THEN 'NEUTRO'
    WHEN (v_cnt->'970000'->>'aus')::int = (v_cnt->'970000'->>'tot')::int AND v_o970 = 0 THEN 'ANTES'
    ELSE 'INESPERADO' END;
  -- 980000: só troca o texto de pedir e decidir (o _down devolve EXATAMENTE o da 960000; não há NEUTRO)
  v_s980 := CASE
    WHEN v_p = 'dceb4b688c215be3dd8c57fd16829c1e' AND v_d = '9fc6521f5244df0063448e17bd9483da' THEN 'DEPOIS'
    WHEN (v_p IS NULL OR v_p IN ('c6a1078938ee8d72b220768fff51130b', '53dec68e22311abdcaa74b2fd65331eb')) AND (v_d IS NULL OR v_d IN ('6274e4e91a4f51dd29cc20cac4849d66', '6c65ece66685e870020c79acb5e95aa1')) THEN 'ANTES'
    ELSE 'INESPERADO' END;
  -- 990000: 2 funções + 3 objetos (2 colunas e o CHECK); o _down APAGA tudo (não há NEUTRO)
  v_s990 := CASE
    WHEN (v_cnt->'990000'->>'dep')::int = (v_cnt->'990000'->>'tot')::int AND v_o990 = 3 THEN 'DEPOIS'
    WHEN (v_cnt->'990000'->>'aus')::int = (v_cnt->'990000'->>'tot')::int AND v_o990 = 0 THEN 'ANTES'
    ELSE 'INESPERADO' END;

  -- 991000 (Auditoria): SÓ o md5 de `_auditoria_numjson_ok(text,text)`; ANTES = a da 650000 (o que a produção tem), DEPOIS = a desta migration; o _down devolve o ANTES (não há NEUTRO).
  -- `d5137cad…` (texto superado, sem a "Versão" do card) NÃO é estado válido: a guarda da MIGRATION o aceita como ponto de partida só para a cópia local/prévia
  -- (o kit roda em produção ou no ensaio, que parte de base sem o Mural); em produção ele nunca existiu: se aparecer, algo mudou o banco por fora = INESPERADO = PARE.
  v_numjson := v_m->>'public._auditoria_numjson_ok(text,text)';
  v_s991 := CASE v_numjson
    WHEN 'af1eb24268cb6096a3fa01631495b4fc' THEN 'DEPOIS'
    WHEN '174c19ff1ae94ea7658a40e10e1eac09' THEN 'ANTES'
    ELSE 'INESPERADO' END;

  -- nada de Mural que o kit não conhece (7ª tabela, função ou gatilho de uma frente nova = o kit está desatualizado)
  SELECT coalesce(array_agg(c.relname::text ORDER BY c.relname), ARRAY[]::text[]) INTO v_tab_extras
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'm', 'p', 'f', 'S') AND c.relname LIKE 'mural%'
     AND c.relname NOT IN ('mural_vagas', 'mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia', 'mural_pedidos_troca');
  SELECT coalesce(array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text), ARRAY[]::text[]) INTO v_fn_extras
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname ~ '^(_|fn_)?mural'
     AND p.oid NOT IN (SELECT to_regprocedure(k)::oid FROM jsonb_object_keys(v_m) AS k WHERE to_regprocedure(k) IS NOT NULL);
  SELECT count(*) INTO v_mural_tabelas FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relname LIKE 'mural%';
  SELECT count(*) INTO v_mural_pub FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename LIKE 'mural%';

  RAISE INFO 'RESULTADO m940000 %', v_s940;
  RAISE INFO 'RESULTADO m950000 %', v_s950;
  RAISE INFO 'RESULTADO m960000 %', v_s960;
  RAISE INFO 'RESULTADO m970000 %', v_s970;
  RAISE INFO 'RESULTADO m980000 %', v_s980;
  RAISE INFO 'RESULTADO m990000 %', v_s990;
  RAISE INFO 'RESULTADO m991000 %', v_s991;
  RAISE INFO 'RESULTADO mural_tabelas %', v_mural_tabelas;
  RAISE INFO 'RESULTADO mural_realtime %', v_mural_pub;
  RAISE INFO 'RESULTADO mural_extras %', coalesce(nullif(array_to_string(v_tab_extras || v_fn_extras, ';'), ''), 'nenhum');

  -- ordem: depois do 1º que não está DEPOIS, nenhum DEPOIS; e NEUTRO nunca vem depois de ANTES (ranks DEPOIS=0, NEUTRO=1, ANTES=2 sem diminuir)
  v_estados := ARRAY[v_s940, v_s950, v_s960, v_s970, v_s980, v_s990, v_s991];
  FOREACH v_est IN ARRAY v_estados LOOP
    v_rank := CASE v_est WHEN 'DEPOIS' THEN 0 WHEN 'NEUTRO' THEN 1 WHEN 'ANTES' THEN 2 ELSE NULL END;
    IF v_rank IS NULL THEN
      v_ordem := 'PARE';
    ELSE
      IF v_rank < v_rank_ant THEN v_ordem := 'PARE'; END IF;
      v_rank_ant := greatest(v_rank_ant, v_rank);
    END IF;
  END LOOP;

  IF cardinality(v_tab_extras) > 0 OR cardinality(v_fn_extras) > 0 OR v_ordem <> 'OK' THEN
    v_sit := 'INESPERADO';
  ELSIF v_s940 = 'DEPOIS' AND v_s950 = 'DEPOIS' AND v_s960 = 'DEPOIS' AND v_s970 = 'DEPOIS' AND v_s980 = 'DEPOIS' AND v_s990 = 'DEPOIS' AND v_s991 = 'DEPOIS' THEN
    v_sit := 'POS-IDA';
  ELSIF v_s940 = 'ANTES' AND v_s950 = 'ANTES' AND v_s960 = 'ANTES' AND v_s970 = 'ANTES' AND v_s980 = 'ANTES' AND v_s990 = 'ANTES' AND v_s991 = 'ANTES' THEN
    v_sit := 'PRE-IDA';
  ELSIF v_s940 = 'NEUTRO' AND v_s950 = 'NEUTRO' AND v_s960 = 'NEUTRO' AND v_s970 = 'NEUTRO' AND v_s980 = 'ANTES' AND v_s990 = 'ANTES' AND v_s991 = 'ANTES' THEN
    v_sit := 'VOLTOU';
  ELSE
    v_sit := 'MEIO';
  END IF;
  RAISE INFO 'RESULTADO ordem %', v_ordem;
  RAISE INFO 'RESULTADO situacao %', v_sit;

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (4) STORAGE: bucket `modelos` (o Mural sobe WebP e apaga arquivo pela tela)
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- INSERT: policy permissiva (não a `previa_local_*`, que só existe na cópia local) para authenticated/public cuja condição cita o bucket
  -- `modelos`, a pasta da loja (storage.foldername) e get_user_tenant_id(). DELETE: o mesmo, na cláusula USING.
  SELECT coalesce(array_agg(policyname::text ORDER BY policyname), ARRAY[]::text[]) INTO v_st_ins
    FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'PERMISSIVE' AND cmd IN ('INSERT', 'ALL')
     AND policyname NOT LIKE 'previa\_local\_%'
     AND (roles @> ARRAY['authenticated']::name[] OR roles @> ARRAY['public']::name[])
     AND coalesce(with_check, qual) LIKE '%''modelos''%' AND coalesce(with_check, qual) LIKE '%foldername%' AND coalesce(with_check, qual) LIKE '%get_user_tenant_id%';
  SELECT coalesce(array_agg(policyname::text ORDER BY policyname), ARRAY[]::text[]) INTO v_st_del
    FROM pg_policies
   WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'PERMISSIVE' AND cmd IN ('DELETE', 'ALL')
     AND policyname NOT LIKE 'previa\_local\_%'
     AND (roles @> ARRAY['authenticated']::name[] OR roles @> ARRAY['public']::name[])
     AND qual LIKE '%''modelos''%' AND qual LIKE '%foldername%' AND qual LIKE '%get_user_tenant_id%';
  SELECT count(*) INTO v_st_restr FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND permissive = 'RESTRICTIVE';
  SELECT count(*), coalesce(max(CASE WHEN b.allowed_mime_types IS NULL THEN 'NULO' ELSE 'DEFINIDO' END), 'AUSENTE'),
         coalesce(max(CASE WHEN b.file_size_limit IS NULL THEN 'NENHUM' ELSE b.file_size_limit::text END), 'AUSENTE')
    INTO v_bucket_n, v_bucket_mime, v_bucket_tam
    FROM storage.buckets b WHERE b.id = 'modelos';
  IF cardinality(v_st_ins) = 0 OR cardinality(v_st_del) = 0 OR v_bucket_n = 0 OR v_bucket_mime <> 'NULO' THEN v_st := 'PARE'; END IF;
  RAISE INFO 'RESULTADO storage %', v_st;
  RAISE INFO 'RESULTADO storage_insert %', coalesce(nullif(replace(array_to_string(v_st_ins, ';'), ' ', '_'), ''), 'AUSENTE');
  RAISE INFO 'RESULTADO storage_delete %', coalesce(nullif(replace(array_to_string(v_st_del, ';'), ' ', '_'), ''), 'AUSENTE');
  RAISE INFO 'RESULTADO storage_nomes_de_producao %', CASE WHEN v_st_ins @> ARRAY['modelos tenant insert'] AND v_st_del @> ARRAY['modelos tenant delete'] THEN 'SIM' ELSE 'NAO' END;
  RAISE INFO 'RESULTADO storage_restritivas %', v_st_restr;
  RAISE INFO 'RESULTADO bucket_modelos %', CASE WHEN v_bucket_n > 0 THEN 'EXISTE' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO bucket_mime %', v_bucket_mime;
  RAISE INFO 'RESULTADO bucket_tamanho_max %', v_bucket_tam;

  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  -- (5) CONTAGENS e atividade (informativo; só `confere_contagem` da ida usa estes números)
  -- ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  SELECT count(*) INTO v_lojas FROM public.tenants;
  SELECT count(*) INTO v_modelos FROM public.modelos;
  SELECT count(*) INTO v_colecoes FROM public.colecoes;
  SELECT count(*) INTO v_subcol FROM public.colecao_subcolecoes;
  SELECT count(*) INTO v_audit_total FROM public.audit_log;
  -- quem já tem a seção nova "Aprovar troca de lançamento" (esperado 0: nasce desligada para todo mundo; administradores passam por serem admin)
  SELECT count(*) INTO v_sec_users FROM public.user_permissions WHERE pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (pode_ver OR pode_editar);
  SELECT count(*) INTO v_sec_papeis FROM public.papel_permissoes WHERE pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (pode_ver OR pode_editar);
  SELECT count(*) INTO v_sec_total FROM (
    SELECT up.user_id AS u FROM public.user_permissions up WHERE up.pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (up.pode_ver OR up.pode_editar)
    UNION
    SELECT u.id FROM public.papel_permissoes pp JOIN public.users u ON u.papel_id = pp.papel_id WHERE pp.pagina = 'criacao_planejamento:aprovar_troca_lancamento' AND (pp.pode_ver OR pp.pode_editar)
  ) s;
  -- produtos comprados (Produto Acabado/Importado) cuja subcoleção JÁ difere da do card: a troca aprovada passa a mover o produto junto (D19)
  SELECT count(*), count(*) FILTER (WHERE x.subcolecao IS DISTINCT FROM m.subcolecao),
         count(*) FILTER (WHERE nullif(btrim(coalesce(x.subcolecao, '')), '') IS DISTINCT FROM nullif(btrim(coalesce(m.subcolecao, '')), ''))
    INTO v_comp_acab, v_comp_acab_div, v_comp_acab_div_real
    FROM public.produtos_acabados x JOIN public.modelos m ON m.id = x.modelo_id;
  SELECT count(*), count(*) FILTER (WHERE x.subcolecao IS DISTINCT FROM m.subcolecao),
         count(*) FILTER (WHERE nullif(btrim(coalesce(x.subcolecao, '')), '') IS DISTINCT FROM nullif(btrim(coalesce(m.subcolecao, '')), ''))
    INTO v_comp_imp, v_comp_imp_div, v_comp_imp_div_real
    FROM public.produtos_importados x JOIN public.modelos m ON m.id = x.modelo_id;
  -- dados que já existem do Mural (só lê se a tabela existe)
  IF to_regclass('public.mural_vagas') IS NOT NULL THEN EXECUTE 'SELECT count(*) FROM public.mural_vagas' INTO v_vagas; END IF;
  IF to_regclass('public.mural_adesivos') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.mural_adesivos' INTO v_adesivos;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_adesivos' AND column_name = 'largura') THEN
      EXECUTE 'SELECT count(*) FROM public.mural_adesivos WHERE largura IS NOT NULL OR altura IS NOT NULL' INTO v_adesivos_tam;
    END IF;
  END IF;
  IF to_regclass('public.mural_referencias') IS NOT NULL THEN EXECUTE 'SELECT count(*) FROM public.mural_referencias' INTO v_refs; END IF;
  IF to_regclass('public.mural_pedidos_troca') IS NOT NULL THEN
    EXECUTE 'SELECT count(*), count(*) FILTER (WHERE status = ''pendente''), count(*) FILTER (WHERE status = ''pendente'' AND para_semana IS NULL) FROM public.mural_pedidos_troca'
      INTO v_ped, v_ped_pend, v_ped_pend_semlanc;
  END IF;

  SELECT count(*) INTO v_cons_ativas FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_tx_longas FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_con_abertas FROM pg_stat_activity WHERE datname = current_database();
  SELECT count(*) INTO v_a15 FROM public.audit_log WHERE created_at >= now() - interval '15 minutes';
  SELECT count(*) INTO v_a1h FROM public.audit_log WHERE created_at >= now() - interval '1 hour';

  RAISE INFO 'RESULTADO lojas %', v_lojas;
  RAISE INFO 'RESULTADO modelos %', v_modelos;
  RAISE INFO 'RESULTADO colecoes %', v_colecoes;
  RAISE INFO 'RESULTADO subcolecoes %', v_subcol;
  RAISE INFO 'RESULTADO audit_log %', v_audit_total;
  RAISE INFO 'RESULTADO secao_nova_usuarios %', v_sec_users;
  RAISE INFO 'RESULTADO secao_nova_papeis %', v_sec_papeis;
  RAISE INFO 'RESULTADO secao_nova_pessoas %', v_sec_total;
  RAISE INFO 'RESULTADO comprados_acabados %', v_comp_acab;
  RAISE INFO 'RESULTADO comprados_acabados_divergem_subcolecao %', v_comp_acab_div;
  RAISE INFO 'RESULTADO comprados_acabados_divergem_de_verdade %', v_comp_acab_div_real;
  RAISE INFO 'RESULTADO comprados_importados %', v_comp_imp;
  RAISE INFO 'RESULTADO comprados_importados_divergem_subcolecao %', v_comp_imp_div;
  RAISE INFO 'RESULTADO comprados_importados_divergem_de_verdade %', v_comp_imp_div_real;
  RAISE INFO 'RESULTADO mural_vagas %', v_vagas;
  RAISE INFO 'RESULTADO mural_adesivos %', v_adesivos;
  RAISE INFO 'RESULTADO mural_adesivos_com_tamanho %', v_adesivos_tam;
  RAISE INFO 'RESULTADO mural_referencias %', v_refs;
  RAISE INFO 'RESULTADO mural_pedidos %', v_ped;
  RAISE INFO 'RESULTADO mural_pedidos_pendentes %', v_ped_pend;
  RAISE INFO 'RESULTADO mural_pedidos_pendentes_sem_lancamento %', v_ped_pend_semlanc;
  RAISE INFO 'RESULTADO consultas_ativas %', v_cons_ativas;
  RAISE INFO 'RESULTADO transacoes_longas %', v_tx_longas;
  RAISE INFO 'RESULTADO conexoes_abertas %', v_con_abertas;
  RAISE INFO 'RESULTADO auditoria_15min %', v_a15;
  RAISE INFO 'RESULTADO auditoria_1h %', v_a1h;

  -- linhas fora do esperado (o passo0.sh as mostra)
  IF v_s940 = 'INESPERADO' THEN RAISE INFO 'INESPERADO 940000: funcoes=% objetos=%/4', v_cnt->'940000', v_o940; END IF;
  IF v_s950 = 'INESPERADO' THEN RAISE INFO 'INESPERADO 950000: funcoes=% objetos=%/18 auditoria_area=%', v_cnt->'950000', v_o950, v_aud_estado; END IF;
  IF v_s960 = 'INESPERADO' THEN RAISE INFO 'INESPERADO 960000: funcoes=% objetos=%/5 pedir=% decidir=%', v_cnt->'960000', v_o960, coalesce(v_p, 'ausente'), coalesce(v_d, 'ausente'); END IF;
  IF v_s970 = 'INESPERADO' THEN RAISE INFO 'INESPERADO 970000: funcoes=% objetos=%/5', v_cnt->'970000', v_o970; END IF;
  IF v_s980 = 'INESPERADO' THEN RAISE INFO 'INESPERADO 980000: pedir=% decidir=%', coalesce(v_p, 'ausente'), coalesce(v_d, 'ausente'); END IF;
  IF v_s990 = 'INESPERADO' THEN RAISE INFO 'INESPERADO 990000: funcoes=% objetos=%/3', v_cnt->'990000', v_o990; END IF;
  IF v_s991 = 'INESPERADO' THEN RAISE INFO 'INESPERADO 991000: _auditoria_numjson_ok md5=% (esperado 174c19ff... ANTES ou af1eb242... DEPOIS)%', coalesce(v_numjson, 'ausente'), CASE WHEN v_numjson = 'd5137cad461ac8190618dfecb29cc8c9' THEN ' - d5137cad e o texto SUPERADO (so copia local/previa): nao devia existir aqui' ELSE '' END; END IF;
  IF cardinality(v_tab_extras) > 0 OR cardinality(v_fn_extras) > 0 THEN RAISE INFO 'INESPERADO objetos do Mural que o kit nao conhece: %', array_to_string(v_tab_extras || v_fn_extras, '; '); END IF;
  IF v_ordem <> 'OK' THEN RAISE INFO 'INESPERADO ordem das migrations: 940=% 950=% 960=% 970=% 980=% 990=% 991=%', v_s940, v_s950, v_s960, v_s970, v_s980, v_s990, v_s991; END IF;
  IF cardinality(v_ant_falhas) > 0 THEN RAISE INFO 'INESPERADO deploy anterior (67o) incompleto ou diferente: %', array_to_string(v_ant_falhas, '; '); END IF;
  IF cardinality(v_dep_faltam) > 0 THEN RAISE INFO 'INESPERADO dependencias do Mural: %', array_to_string(v_dep_faltam, '; '); END IF;
  IF v_st = 'PARE' THEN
    RAISE INFO 'INESPERADO storage do bucket modelos: policy INSERT por pasta da loja=% | policy DELETE por pasta da loja=% | bucket existe=% | allowed_mime_types=% | (policies previa_local_* nao valem: so existem na copia local)',
      coalesce(nullif(array_to_string(v_st_ins, ','), ''), 'AUSENTE'), coalesce(nullif(array_to_string(v_st_del, ','), ''), 'AUSENTE'), v_bucket_n > 0, v_bucket_mime;
  END IF;
END
$$;

ROLLBACK;
