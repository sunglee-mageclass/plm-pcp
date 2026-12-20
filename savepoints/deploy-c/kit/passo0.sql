-- DEPLOY C (Fornecedor no SKU + Tonalidade + Data de Lançamento Real) — PASSO 0 (SÓ LEITURA, ESTRITO)
-- Sempre executado em transação READ ONLY por passo0.sh (jsonb_object_agg inline; NUNCA CREATE FUNCTION).
-- Confere: pré-requisito 65º/Deploy B completo (690000 LIGADA), TODOS os 17 md5s vivos (+ 2 funções novas),
-- 3 colunas, 1 constraint e 3 gatilhos das migrations 800000..850000, tanto ANTES quanto DEPOIS.
BEGIN TRANSACTION READ ONLY;

DO $$
DECLARE
  v_m jsonb := '{}'::jsonb;

  -- Pré-requisito 65º / Deploy B
  v_690_val boolean := false;
  v_690_ok boolean := false;
  v_700_ok boolean := false;
  v_520_ok boolean := false;
  v_sku_dep_ok boolean := false;
  v_b65_ok boolean := false;

  -- Colunas / constraints / gatilhos (3 colunas + 1 check + 3 gatilhos)
  v_col800_ok boolean := false; v_col800_existe boolean := false; v_trg800 boolean := false;
  v_col820_ok boolean := false; v_col820_existe boolean := false; v_chk820 boolean := false; v_trg820 boolean := false;
  v_col840_ok boolean := false; v_col840_existe boolean := false; v_trg840 boolean := false;

  -- Estados das 6 migrations
  v_m800 text; v_m810 text; v_m820 text; v_m830 text; v_m840 text; v_m850 text;
  v_inertes boolean := false;
  v_estados text[];
  v_est text;
  v_seen_antes boolean := false;
  v_ordem text := 'OK';
  v_sit text := 'INESPERADO';

  -- Checagem individual dos 17 md5s existentes + 2 funções novas
  v_f_emp text;
  v_f_skucfg text; v_f_skures7 text; v_f_skures8 text; v_f_skuforn text;
  v_f_skucalc text; v_f_expprod text; v_f_exparm text; v_f_intret text;
  v_f_tonfn text;
  v_f_exptec text; v_f_expavi text;
  v_f_relcat text; v_f_reldim text; v_f_relexec text; v_f_relopc text;
  v_f_lancar text; v_f_salvarcard text; v_f_kanb text; v_f_corvo text;
  v_fn_drifts int := 0;

  -- Contagens e atividade
  v_modelos bigint;
  v_empresas bigint;
  v_cores_apelido bigint;
  v_audit_total bigint;
  v_lojas bigint;
  v_lojas_sku_forn bigint;
  v_cons_ativas bigint;
  v_tx_longas bigint;
  v_con_abertas bigint;
  v_a15 bigint;
  v_a1h bigint;
BEGIN
  SELECT coalesce(jsonb_object_agg(sig, md5(pg_get_functiondef(to_regprocedure(sig)))), '{}'::jsonb)
    INTO v_m
    FROM unnest(ARRAY[
      -- Pré-requisito 65º / Deploy B
      'public._audit_exige_ator()',
      'public.explosao_baixa_divergencias()',
      'public.salvar_grade_programada(uuid,jsonb,integer)',
      -- Dependências SKU da 800000
      'public._sku_norm_sigla(text)',
      'public.fn_sigla_sku_normaliza()',
      -- 800000 (1 função existente)
      'public.set_empresa_categorias(jsonb,uuid[])',
      -- 810000 (6 funções existentes + 1 nova; _sku_resolver muda 7->8 args)
      'public._sku_config_normaliza(jsonb)',
      'public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)',
      'public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb,jsonb)',
      'public._sku_fornecedor_modelo(uuid)',
      'public._skus_calc_ref_tipo(uuid,text,text)',
      'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)',
      'public._exportar_armario_core(uuid,uuid)',
      'public._integracao_retrato_core(uuid,text[],jsonb)',
      -- 820000 (1 função nova)
      'public.fn_cores_apelido_tonalidade()',
      -- 830000 (+6 funções existentes alem de _exportar_produtos_core)
      'public._exportar_tecidos_core(uuid,text,text[],text[],integer)',
      'public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer)',
      'public._relatorio_catalogo()',
      'public._relatorio_dim_sql(text)',
      'public._relatorio_executar_core(uuid,jsonb)',
      'public._relatorio_opcoes_core(uuid)',
      -- 840000 (4 funções existentes)
      'public.lancar_modelo(uuid,date,boolean)',
      'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)',
      'public._avaliar_condicoes_kanban_core(uuid,uuid[])',
      'public._corvo_mapa_permissao()'
    ]) AS sig
   WHERE to_regprocedure(sig) IS NOT NULL;

  -- ── 1) PRÉ-REQUISITO OBRIGATÓRIO: 65º Deploy / Deploy B completo com 690000 LIGADA ──
  IF v_m->>'public._audit_exige_ator()' = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    EXECUTE 'SELECT public._audit_exige_ator()' INTO v_690_val;
    v_690_ok := (v_690_val IS TRUE);
  END IF;
  v_700_ok := (v_m->>'public.explosao_baixa_divergencias()' = 'a944027e839848bb171daba24c07bfd4');
  v_520_ok := (v_m->>'public.salvar_grade_programada(uuid,jsonb,integer)' = 'c62e49dd48cda5bc7fb5a8fbe8663b5c');
  v_sku_dep_ok := (v_m ? 'public._sku_norm_sigla(text)') AND (v_m ? 'public.fn_sigla_sku_normaliza()');
  v_b65_ok := v_690_ok AND v_700_ok AND v_520_ok AND v_sku_dep_ok;

  RAISE INFO 'RESULTADO base65 %', CASE WHEN v_b65_ok THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO base65_690000 %', CASE WHEN v_690_ok THEN 'LIGADA' ELSE 'AUSENTE_OU_DESLIGADA' END;
  RAISE INFO 'RESULTADO base65_700000 %', CASE WHEN v_700_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base65_520000 %', CASE WHEN v_520_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base65_sku_deps %', CASE WHEN v_sku_dep_ok THEN 'OK' ELSE 'AUSENTE' END;

  -- ── 2) Colunas, constraints e gatilhos das migrations 800000, 820000 e 840000 ──
  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='empresas' AND column_name='sigla_sku'),
         EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='empresas' AND column_name='sigla_sku' AND data_type='text' AND is_nullable='YES'),
         EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.empresas'::regclass AND tgname='trg_empresas_sigla_sku' AND NOT tgisinternal)
    INTO v_col800_existe, v_col800_ok, v_trg800;

  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='cores_apelido' AND column_name='tonalidade'),
         EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='cores_apelido' AND column_name='tonalidade' AND data_type='text' AND is_nullable='YES'),
         EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.cores_apelido'::regclass AND conname='chk_cores_apelido_tonalidade'),
         EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.cores_apelido'::regclass AND tgname='trg_cores_apelido_tonalidade' AND NOT tgisinternal)
    INTO v_col820_existe, v_col820_ok, v_chk820, v_trg820;

  SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='modelos' AND column_name='data_lancamento_real'),
         EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='modelos' AND column_name='data_lancamento_real' AND data_type='date' AND is_nullable='YES'),
         EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.modelos'::regclass AND tgname='trg_kanban_fila_upd_dlr' AND NOT tgisinternal)
    INTO v_col840_existe, v_col840_ok, v_trg840;

  -- ── 3) Extração dos 17+2 md5s e diagnóstico explícito de qualquer drift ──
  v_f_emp        := v_m->>'public.set_empresa_categorias(jsonb,uuid[])';
  v_f_skucfg     := v_m->>'public._sku_config_normaliza(jsonb)';
  v_f_skures7    := v_m->>'public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)';
  v_f_skures8    := v_m->>'public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb,jsonb)';
  v_f_skuforn    := v_m->>'public._sku_fornecedor_modelo(uuid)';
  v_f_skucalc    := v_m->>'public._skus_calc_ref_tipo(uuid,text,text)';
  v_f_expprod    := v_m->>'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)';
  v_f_exparm     := v_m->>'public._exportar_armario_core(uuid,uuid)';
  v_f_intret     := v_m->>'public._integracao_retrato_core(uuid,text[],jsonb)';
  v_f_tonfn      := v_m->>'public.fn_cores_apelido_tonalidade()';
  v_f_exptec     := v_m->>'public._exportar_tecidos_core(uuid,text,text[],text[],integer)';
  v_f_expavi     := v_m->>'public._exportar_aviamentos_core(uuid,text,text,text[],text[],integer)';
  v_f_relcat     := v_m->>'public._relatorio_catalogo()';
  v_f_reldim     := v_m->>'public._relatorio_dim_sql(text)';
  v_f_relexec    := v_m->>'public._relatorio_executar_core(uuid,jsonb)';
  v_f_relopc     := v_m->>'public._relatorio_opcoes_core(uuid)';
  v_f_lancar     := v_m->>'public.lancar_modelo(uuid,date,boolean)';
  v_f_salvarcard := v_m->>'public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)';
  v_f_kanb       := v_m->>'public._avaliar_condicoes_kanban_core(uuid,uuid[])';
  v_f_corvo      := v_m->>'public._corvo_mapa_permissao()';

  IF v_f_emp IS DISTINCT FROM 'f01e1a7e9fe9a56198fd66f486ec6af2' AND v_f_emp IS DISTINCT FROM 'd15c866107138da3a21f3ece7c285dc7' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn set_empresa_categorias md5=%', coalesce(v_f_emp, 'NULL');
  END IF;
  IF v_f_skucfg IS DISTINCT FROM '718520f22f4e6b23e0794657176c5449' AND v_f_skucfg IS DISTINCT FROM '4668ac6e40fd83e7e70f85534d225215' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _sku_config_normaliza md5=%', coalesce(v_f_skucfg, 'NULL');
  END IF;
  IF NOT ((v_f_skures7 = '390596838baf5a8855bb44a5146246a7' AND v_f_skures8 IS NULL)
       OR (v_f_skures7 IS NULL AND v_f_skures8 = 'c10de08aeecb1cf58419463c8ae941fe')) THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _sku_resolver md5_7=% md5_8=%', coalesce(v_f_skures7, 'NULL'), coalesce(v_f_skures8, 'NULL');
  END IF;
  IF v_f_skuforn IS NOT NULL AND v_f_skuforn <> 'ff66c95e72c89a73eb6c0c0226eeb06e' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _sku_fornecedor_modelo md5=%', v_f_skuforn;
  END IF;
  IF v_f_skucalc IS DISTINCT FROM 'ff2e575909f83fc0355fe20a049fd906' AND v_f_skucalc IS DISTINCT FROM '6cf883691276d3689194f6feb8a4a5be' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _skus_calc_ref_tipo md5=%', coalesce(v_f_skucalc, 'NULL');
  END IF;
  IF v_f_expprod NOT IN ('7f0f4c48aefd69d9f6420fd5bf391bd1', 'ae3ee37205dd6dd3d90b5aefc02a3bf0', '9caa8824a911f9338294659677a41cdc', 'eece1ea5b84634b667fde1db46251379') OR v_f_expprod IS NULL THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _exportar_produtos_core md5=%', coalesce(v_f_expprod, 'NULL');
  END IF;
  IF v_f_exparm IS DISTINCT FROM '6ed39d67465c1dd793a42ac3b34ab7ca' AND v_f_exparm IS DISTINCT FROM '536dfad8db1e8a5329b447f218e43d31' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _exportar_armario_core md5=%', coalesce(v_f_exparm, 'NULL');
  END IF;
  IF v_f_intret IS DISTINCT FROM '73cc7ed78c9d31b691cda8d46c58281b' AND v_f_intret IS DISTINCT FROM '451368f5fe44e82d06751ff8f59ad78f' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _integracao_retrato_core md5=%', coalesce(v_f_intret, 'NULL');
  END IF;
  IF v_f_tonfn IS NOT NULL AND v_f_tonfn NOT IN ('b097368ce840b741a19498916ff22e14', 'f3ec3b4f214534098c54801bbe7774c6') THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn fn_cores_apelido_tonalidade md5=%', v_f_tonfn;
  END IF;
  IF v_f_exptec IS DISTINCT FROM '0d5b68e68c586590ec1500196d2117f4' AND v_f_exptec IS DISTINCT FROM 'f59fbb1d419bae4def9f0d552e876a4c' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _exportar_tecidos_core md5=%', coalesce(v_f_exptec, 'NULL');
  END IF;
  IF v_f_expavi IS DISTINCT FROM 'ca2f5e243bb24e59fa26d48965ffeadd' AND v_f_expavi IS DISTINCT FROM '70e67028f39cde6b61ffab677a3d1e1f' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _exportar_aviamentos_core md5=%', coalesce(v_f_expavi, 'NULL');
  END IF;
  IF v_f_relcat IS DISTINCT FROM '453618c4253122b92f87182855a1ff08' AND v_f_relcat IS DISTINCT FROM 'd930a9c196c7c3fe840f0ea041ca7df2' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _relatorio_catalogo md5=%', coalesce(v_f_relcat, 'NULL');
  END IF;
  IF v_f_reldim IS DISTINCT FROM 'e9b91b8f360ac4cd5db72ee61e5492b1' AND v_f_reldim IS DISTINCT FROM '41d8c61cc9006b9d5aedf1f3bf5f7b62' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _relatorio_dim_sql md5=%', coalesce(v_f_reldim, 'NULL');
  END IF;
  IF v_f_relexec NOT IN ('c31080768fa7f82a11190041fc517acf', '3b3efd8ec76484c4d1453e3f69ed528b', '475bdcb450ba9af36393489ebcbe46c0') OR v_f_relexec IS NULL THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _relatorio_executar_core md5=%', coalesce(v_f_relexec, 'NULL');
  END IF;
  IF v_f_relopc IS DISTINCT FROM '26d50ea4dfac4e91091f9b99b81dbdb3' AND v_f_relopc IS DISTINCT FROM 'ff27684372a89a58775ef840a95ef34f' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _relatorio_opcoes_core md5=%', coalesce(v_f_relopc, 'NULL');
  END IF;
  IF v_f_lancar IS DISTINCT FROM '3a79fd6fa5ca7959640618057b385620' AND v_f_lancar IS DISTINCT FROM '9c7b0ac4760c8c121431585d87b59534' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn lancar_modelo md5=%', coalesce(v_f_lancar, 'NULL');
  END IF;
  IF v_f_salvarcard IS DISTINCT FROM 'a0a165eb97f9503422ccc209778f6c7a' AND v_f_salvarcard IS DISTINCT FROM 'f00b92ca43be2f2141087abe18eaecfc' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn salvar_card_planejamento md5=%', coalesce(v_f_salvarcard, 'NULL');
  END IF;
  IF v_f_kanb IS DISTINCT FROM 'f4fc9d32a9dba7a0e45eb6d3a82b202a' AND v_f_kanb IS DISTINCT FROM '440083140abc08d6b07726518a35f714' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _avaliar_condicoes_kanban_core md5=%', coalesce(v_f_kanb, 'NULL');
  END IF;
  IF v_f_corvo IS DISTINCT FROM '1e5541f044a4a447f1e35181aeb24ffc' AND v_f_corvo IS DISTINCT FROM 'de4777887b0c2c383768f1126f79a1d7' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn _corvo_mapa_permissao md5=%', coalesce(v_f_corvo, 'NULL');
  END IF;

  RAISE INFO 'RESULTADO fn_drifts %', v_fn_drifts;

  -- ── 4) Estado exato de cada uma das 6 migrations do Deploy C ──
  -- 800000: empresas.sigla_sku + trg_empresas_sigla_sku + set_empresa_categorias
  IF v_col800_ok AND v_trg800 AND v_f_emp = 'd15c866107138da3a21f3ece7c285dc7' THEN
    v_m800 := 'DEPOIS';
  ELSIF NOT v_col800_existe AND NOT v_trg800 AND v_f_emp = 'f01e1a7e9fe9a56198fd66f486ec6af2' THEN
    v_m800 := 'ANTES';
  ELSIF v_col800_ok AND v_trg800 AND v_f_emp = 'f01e1a7e9fe9a56198fd66f486ec6af2' THEN
    -- Após 800000_down (sem _down_drop): coluna e gatilho ficaram inertes
    v_m800 := 'ANTES';
    v_inertes := true;
  ELSE
    v_m800 := 'INESPERADO';
  END IF;

  -- 810000: motor de SKU com parte fornecedor (7 funções; _exportar_produtos_core aceita sucessoras 830/850)
  IF v_f_skucfg = '4668ac6e40fd83e7e70f85534d225215'
     AND v_f_skures7 IS NULL AND v_f_skures8 = 'c10de08aeecb1cf58419463c8ae941fe'
     AND v_f_skuforn = 'ff66c95e72c89a73eb6c0c0226eeb06e'
     AND v_f_skucalc = '6cf883691276d3689194f6feb8a4a5be'
     AND v_f_expprod IN ('ae3ee37205dd6dd3d90b5aefc02a3bf0', '9caa8824a911f9338294659677a41cdc', 'eece1ea5b84634b667fde1db46251379')
     AND v_f_exparm = '536dfad8db1e8a5329b447f218e43d31'
     AND v_f_intret = '451368f5fe44e82d06751ff8f59ad78f' THEN
    v_m810 := 'DEPOIS';
  ELSIF v_f_skucfg = '718520f22f4e6b23e0794657176c5449'
     AND v_f_skures7 = '390596838baf5a8855bb44a5146246a7' AND v_f_skures8 IS NULL
     AND v_f_skuforn IS NULL
     AND v_f_skucalc = 'ff2e575909f83fc0355fe20a049fd906'
     AND v_f_expprod = '7f0f4c48aefd69d9f6420fd5bf391bd1'
     AND v_f_exparm = '6ed39d67465c1dd793a42ac3b34ab7ca'
     AND v_f_intret = '73cc7ed78c9d31b691cda8d46c58281b' THEN
    v_m810 := 'ANTES';
  ELSE
    v_m810 := 'INESPERADO';
  END IF;

  -- 820000: cores_apelido.tonalidade + chk + trg + fn_cores_apelido_tonalidade (neutra f3ec3b4f após _down)
  IF v_col820_ok AND v_chk820 AND v_trg820 AND v_f_tonfn = 'b097368ce840b741a19498916ff22e14' THEN
    v_m820 := 'DEPOIS';
  ELSIF NOT v_col820_existe AND NOT v_chk820 AND NOT v_trg820 AND v_f_tonfn IS NULL THEN
    v_m820 := 'ANTES';
  ELSIF v_col820_ok AND v_chk820 AND v_trg820 AND v_f_tonfn = 'f3ec3b4f214534098c54801bbe7774c6' THEN
    -- Após 820000_down (sem _down_drop): gatilho neutralizado, coluna/constraint inertes
    v_m820 := 'ANTES';
    v_inertes := true;
  ELSE
    v_m820 := 'INESPERADO';
  END IF;

  -- 830000: Tonalidade no Exportar e Relatórios (7 funções; _exportar_produtos_core e _relatorio_executar_core aceitam 850)
  IF v_f_expprod IN ('9caa8824a911f9338294659677a41cdc', 'eece1ea5b84634b667fde1db46251379')
     AND v_f_exptec = 'f59fbb1d419bae4def9f0d552e876a4c'
     AND v_f_expavi = '70e67028f39cde6b61ffab677a3d1e1f'
     AND v_f_relcat = 'd930a9c196c7c3fe840f0ea041ca7df2'
     AND v_f_reldim = '41d8c61cc9006b9d5aedf1f3bf5f7b62'
     AND v_f_relexec IN ('3b3efd8ec76484c4d1453e3f69ed528b', '475bdcb450ba9af36393489ebcbe46c0')
     AND v_f_relopc = 'ff27684372a89a58775ef840a95ef34f' THEN
    v_m830 := 'DEPOIS';
  ELSIF v_f_expprod IN ('7f0f4c48aefd69d9f6420fd5bf391bd1', 'ae3ee37205dd6dd3d90b5aefc02a3bf0')
     AND v_f_exptec = '0d5b68e68c586590ec1500196d2117f4'
     AND v_f_expavi = 'ca2f5e243bb24e59fa26d48965ffeadd'
     AND v_f_relcat = '453618c4253122b92f87182855a1ff08'
     AND v_f_reldim = 'e9b91b8f360ac4cd5db72ee61e5492b1'
     AND v_f_relexec = 'c31080768fa7f82a11190041fc517acf'
     AND v_f_relopc = '26d50ea4dfac4e91091f9b99b81dbdb3' THEN
    v_m830 := 'ANTES';
  ELSE
    v_m830 := 'INESPERADO';
  END IF;

  -- 840000: modelos.data_lancamento_real + trg_kanban_fila_upd_dlr + 4 funções
  IF v_col840_ok AND v_trg840
     AND v_f_lancar = '9c7b0ac4760c8c121431585d87b59534'
     AND v_f_salvarcard = 'f00b92ca43be2f2141087abe18eaecfc'
     AND v_f_kanb = '440083140abc08d6b07726518a35f714'
     AND v_f_corvo = 'de4777887b0c2c383768f1126f79a1d7' THEN
    v_m840 := 'DEPOIS';
  ELSIF NOT v_col840_existe AND NOT v_trg840
     AND v_f_lancar = '3a79fd6fa5ca7959640618057b385620'
     AND v_f_salvarcard = 'a0a165eb97f9503422ccc209778f6c7a'
     AND v_f_kanb = 'f4fc9d32a9dba7a0e45eb6d3a82b202a'
     AND v_f_corvo = '1e5541f044a4a447f1e35181aeb24ffc' THEN
    v_m840 := 'ANTES';
  ELSIF v_col840_ok AND v_trg840
     AND v_f_lancar = '3a79fd6fa5ca7959640618057b385620'
     AND v_f_salvarcard = 'a0a165eb97f9503422ccc209778f6c7a'
     AND v_f_kanb = 'f4fc9d32a9dba7a0e45eb6d3a82b202a'
     AND v_f_corvo = '1e5541f044a4a447f1e35181aeb24ffc' THEN
    -- Após 840000_down (sem _down_drop): coluna e gatilho ficaram inertes
    v_m840 := 'ANTES';
    v_inertes := true;
  ELSE
    v_m840 := 'INESPERADO';
  END IF;

  -- 850000: Data de lançamento real no Exportar e Relatórios (2 funções)
  IF v_f_expprod = 'eece1ea5b84634b667fde1db46251379'
     AND v_f_relexec = '475bdcb450ba9af36393489ebcbe46c0' THEN
    v_m850 := 'DEPOIS';
  ELSIF v_f_expprod IN ('7f0f4c48aefd69d9f6420fd5bf391bd1', 'ae3ee37205dd6dd3d90b5aefc02a3bf0', '9caa8824a911f9338294659677a41cdc')
     AND v_f_relexec IN ('c31080768fa7f82a11190041fc517acf', '3b3efd8ec76484c4d1453e3f69ed528b') THEN
    v_m850 := 'ANTES';
  ELSE
    v_m850 := 'INESPERADO';
  END IF;

  RAISE INFO 'RESULTADO m800000 %', v_m800;
  RAISE INFO 'RESULTADO m810000 %', v_m810;
  RAISE INFO 'RESULTADO m820000 %', v_m820;
  RAISE INFO 'RESULTADO m830000 %', v_m830;
  RAISE INFO 'RESULTADO m840000 %', v_m840;
  RAISE INFO 'RESULTADO m850000 %', v_m850;
  RAISE INFO 'RESULTADO col_empresas_sigla_sku %', CASE WHEN v_col800_ok THEN 'OK' WHEN v_col800_existe THEN 'INESPERADO' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO trg_empresas_sigla_sku %', CASE WHEN v_trg800 THEN 'OK' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO col_cores_apelido_tonalidade %', CASE WHEN v_col820_ok THEN 'OK' WHEN v_col820_existe THEN 'INESPERADO' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO trg_cores_apelido_tonalidade %', CASE WHEN v_trg820 THEN 'OK' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO col_modelos_data_lancamento_real %', CASE WHEN v_col840_ok THEN 'OK' WHEN v_col840_existe THEN 'INESPERADO' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO trg_kanban_fila_upd_dlr %', CASE WHEN v_trg840 THEN 'OK' ELSE 'AUSENTE' END;

  -- ── 5) Ordem estrita (prefixo de 800000..850000) e situação global ──
  v_estados := ARRAY[v_m800, v_m810, v_m820, v_m830, v_m840, v_m850];
  IF NOT v_b65_ok OR v_fn_drifts > 0 OR 'INESPERADO' = ANY(v_estados) THEN
    v_ordem := 'PARE';
    v_sit := 'INESPERADO';
  ELSE
    FOREACH v_est IN ARRAY v_estados LOOP
      IF v_est = 'ANTES' THEN
        v_seen_antes := true;
      ELSIF v_seen_antes THEN
        v_ordem := 'PARE';
      END IF;
    END LOOP;
    IF v_ordem <> 'OK' THEN
      v_sit := 'INESPERADO';
    ELSIF v_m800='ANTES' AND v_m810='ANTES' AND v_m820='ANTES' AND v_m830='ANTES' AND v_m840='ANTES' AND v_m850='ANTES' THEN
      v_sit := CASE WHEN v_inertes THEN 'VOLTOU' ELSE 'PRE-IDA' END;
    ELSIF v_m800='DEPOIS' AND v_m810='DEPOIS' AND v_m820='DEPOIS' AND v_m830='DEPOIS' AND v_m840='DEPOIS' AND v_m850='DEPOIS' THEN
      v_sit := 'POS-IDA';
    ELSE
      v_sit := 'MEIO';
    END IF;
  END IF;

  RAISE INFO 'RESULTADO ordem %', v_ordem;
  RAISE INFO 'RESULTADO situacao %', v_sit;

  -- ── 6) Contagens e atividade (horário calmo) ──
  SELECT count(*) INTO v_modelos FROM public.modelos;
  SELECT count(*) INTO v_empresas FROM public.empresas;
  SELECT count(*) INTO v_cores_apelido FROM public.cores_apelido;
  SELECT count(*) INTO v_audit_total FROM public.audit_log;
  SELECT count(*) INTO v_lojas FROM public.tenants;
  SELECT count(*) INTO v_lojas_sku_forn FROM public.tenant_config WHERE coalesce(sku_config -> 'partes', '[]'::jsonb) ? 'fornecedor';
  SELECT count(*) INTO v_cons_ativas FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_tx_longas FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_con_abertas FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_a15 FROM public.audit_log WHERE created_at >= now() - interval '15 minutes';
  SELECT count(*) INTO v_a1h FROM public.audit_log WHERE created_at >= now() - interval '1 hour';

  RAISE INFO 'RESULTADO modelos %', v_modelos;
  RAISE INFO 'RESULTADO empresas %', v_empresas;
  RAISE INFO 'RESULTADO cores_apelido %', v_cores_apelido;
  RAISE INFO 'RESULTADO audit_log %', v_audit_total;
  RAISE INFO 'RESULTADO lojas %', v_lojas;
  RAISE INFO 'RESULTADO lojas_sku_fornecedor %', v_lojas_sku_forn;
  RAISE INFO 'RESULTADO consultas_ativas %', v_cons_ativas;
  RAISE INFO 'RESULTADO transacoes_longas %', v_tx_longas;
  RAISE INFO 'RESULTADO conexoes_abertas %', v_con_abertas;
  RAISE INFO 'RESULTADO auditoria_15min %', v_a15;
  RAISE INFO 'RESULTADO auditoria_1h %', v_a1h;
END $$;

\echo '=== [A] Resumo das tabelas tocadas pelo Deploy C ==='
SELECT
  (SELECT count(*) FROM public.tenants) AS lojas,
  (SELECT count(*) FROM public.empresas) AS empresas,
  (SELECT count(*) FROM public.cores_apelido) AS cores_apelido,
  (SELECT count(*) FROM public.modelos) AS modelos,
  (SELECT count(*) FROM public.modelos WHERE lancado IS TRUE) AS modelos_lancados,
  (SELECT count(*) FROM public.modelos WHERE data_lancamento IS NOT NULL) AS com_data_lancamento,
  (SELECT count(*) FROM public.audit_log) AS audit_log;

\echo '=== [B] Lojas com Formato do SKU configurado ==='
SELECT t.nome AS loja,
       tc.sku_config -> 'partes' AS partes_sku
  FROM public.tenants t
  LEFT JOIN public.tenant_config tc ON tc.tenant_id = t.id
 ORDER BY t.nome;

ROLLBACK;
