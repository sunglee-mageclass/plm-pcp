-- DEPLOY D (Base Plana + Requisitos PA/PI + Códigos SKU 2 Chars + Movimentações) — PASSO 0 (SÓ LEITURA, ESTRITO)
-- Sempre executado em transação READ ONLY por passo0.sh (jsonb_object_agg inline; NUNCA CREATE FUNCTION).
-- Confere: pré-requisito 66º/Deploy C completo, TODOS os 5 md5s vivos existentes (+ 5 funções novas),
-- e os 16 gatilhos das migrations 910000 e 920000, tanto ANTES quanto DEPOIS.
BEGIN TRANSACTION READ ONLY;

DO $$
DECLARE
  v_m jsonb := '{}'::jsonb;

  -- Pré-requisito 66º / Deploy C
  v_690_val boolean := false;
  v_690_ok boolean := false;
  v_800_ok boolean := false;
  v_810_ok boolean := false;
  v_820_ok boolean := false;
  v_840_ok boolean := false;
  v_850_ok boolean := false;
  v_deps_ok boolean := false;
  v_b66_ok boolean := false;

  -- Gatilhos (910000 = 13 gatilhos de fila; 920000 = 3 gatilhos de sigla_sku)
  v_trg910_n int := 0;
  v_trg920_n int := 0;

  -- Estados das 4 migrations
  v_m900 text; v_m910 text; v_m920 text; v_m930 text;
  v_inertes boolean := false;
  v_estados text[];
  v_est text;
  v_seen_antes boolean := false;
  v_ordem text := 'OK';
  v_sit text := 'INESPERADO';

  -- Checagem individual dos 5 md5s existentes + 5 funções novas
  v_f_exptec5 text; v_f_exptec6 text;
  v_f_exptecw4 text; v_f_exptecw5 text;
  v_f_kanbna text; v_f_kanb text; v_f_corvo text;
  v_f_codidx text; v_f_codprox text; v_f_fnauto text; v_f_fnunq text;
  v_f_expprod text;
  v_fn_drifts int := 0;

  -- Contagens e atividade
  v_modelos bigint;
  v_empresas bigint;
  v_cores_apelido bigint;
  v_cores bigint;
  v_audit_total bigint;
  v_lojas bigint;
  v_cons_ativas bigint;
  v_tx_longas bigint;
  v_con_abertas bigint;
  v_a15 bigint;
  v_a1h bigint;
BEGIN
  SELECT coalesce(jsonb_object_agg(sig, md5(pg_get_functiondef(to_regprocedure(sig)))), '{}'::jsonb)
    INTO v_m
    FROM unnest(ARRAY[
      -- Pré-requisito 66º / Deploy C + Deploy B (690000)
      'public._audit_exige_ator()',
      'public.set_empresa_categorias(jsonb,uuid[])',
      'public._sku_fornecedor_modelo(uuid)',
      'public.fn_cores_apelido_tonalidade()',
      'public.lancar_modelo(uuid,date,boolean)',
      'public._relatorio_executar_core(uuid,jsonb)',
      -- Dependências auxiliares usadas pela 900000/920000
      'public._exportar_exige()',
      'public._import_nome_norm(text)',
      'public._modelo_colecao_rotulo(uuid,uuid,text)',
      'public._sku_norm_sigla(text)',
      'public.fn_sigla_sku_normaliza()',
      -- 900000 (assinaturas 5->6 e 4->5)
      'public._exportar_tecidos_core(uuid,text,text[],text[],integer)',
      'public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)',
      'public.exportar_tecidos(text,text[],text[],integer)',
      'public.exportar_tecidos(text,text[],text[],integer,text)',
      -- 910000 (2 existentes + 1 nova)
      'public._kanban_cond_na_comprado()',
      'public._avaliar_condicoes_kanban_core(uuid,uuid[])',
      'public._corvo_mapa_permissao()',
      -- 920000 (4 novas)
      'public._sku_codigo2_por_indice(integer)',
      'public._sku_proximo_codigo2(text[])',
      'public.fn_sigla_sku_auto_2chars()',
      'public.fn_sigla_sku_unica_cor()',
      -- 930000 (1 existente)
      'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)'
    ]) AS sig
   WHERE to_regprocedure(sig) IS NOT NULL;

  -- ── 1) PRÉ-REQUISITO OBRIGATÓRIO: 66º Deploy / Deploy C completo (+ 690000 LIGADA) ──
  IF v_m->>'public._audit_exige_ator()' = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    EXECUTE 'SELECT public._audit_exige_ator()' INTO v_690_val;
    v_690_ok := (v_690_val IS TRUE);
  END IF;
  v_800_ok := (v_m->>'public.set_empresa_categorias(jsonb,uuid[])' = 'd15c866107138da3a21f3ece7c285dc7');
  v_810_ok := (v_m->>'public._sku_fornecedor_modelo(uuid)' = 'ff66c95e72c89a73eb6c0c0226eeb06e');
  v_820_ok := (v_m->>'public.fn_cores_apelido_tonalidade()' = 'b097368ce840b741a19498916ff22e14');
  v_840_ok := (v_m->>'public.lancar_modelo(uuid,date,boolean)' = '9c7b0ac4760c8c121431585d87b59534');
  v_850_ok := (v_m->>'public._relatorio_executar_core(uuid,jsonb)' = '475bdcb450ba9af36393489ebcbe46c0');
  v_deps_ok := (v_m ? 'public._exportar_exige()')
           AND (v_m ? 'public._import_nome_norm(text)')
           AND (v_m ? 'public._modelo_colecao_rotulo(uuid,uuid,text)')
           AND (v_m ? 'public._sku_norm_sigla(text)')
           AND (v_m ? 'public.fn_sigla_sku_normaliza()');
  v_b66_ok := v_690_ok AND v_800_ok AND v_810_ok AND v_820_ok AND v_840_ok AND v_850_ok AND v_deps_ok;

  RAISE INFO 'RESULTADO base66 %', CASE WHEN v_b66_ok THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO base66_690000 %', CASE WHEN v_690_ok THEN 'LIGADA' ELSE 'AUSENTE_OU_DESLIGADA' END;
  RAISE INFO 'RESULTADO base66_800000 %', CASE WHEN v_800_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base66_810000 %', CASE WHEN v_810_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base66_820000 %', CASE WHEN v_820_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base66_840000 %', CASE WHEN v_840_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base66_850000 %', CASE WHEN v_850_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base66_deps %', CASE WHEN v_deps_ok THEN 'OK' ELSE 'AUSENTE' END;

  -- ── 2) Gatilhos das migrations 910000 (13) e 920000 (3) ──
  SELECT count(*) INTO v_trg910_n
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND NOT t.tgisinternal
     AND (
       (c.relname = 'modelos' AND t.tgname = 'trg_kanban_fila_upd_campos_d')
       OR (c.relname IN ('modelo_skus', 'modelo_etiquetas', 'produtos_acabados', 'produtos_importados')
           AND t.tgname IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del'))
     );

  SELECT count(*) INTO v_trg920_n
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND NOT t.tgisinternal
     AND (
       (c.relname = 'empresas' AND t.tgname = 'trg_empresas_sigla_sku_regras')
       OR (c.relname = 'cores_apelido' AND t.tgname = 'trg_cores_apelido_sigla_sku_regras')
       OR (c.relname = 'cores' AND t.tgname = 'trg_cores_sigla_sku_regras')
     );

  -- ── 3) Extração de TODOS os md5s e diagnóstico explícito de qualquer drift ──
  v_f_exptec5  := v_m->>'public._exportar_tecidos_core(uuid,text,text[],text[],integer)';
  v_f_exptec6  := v_m->>'public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)';
  v_f_exptecw4 := v_m->>'public.exportar_tecidos(text,text[],text[],integer)';
  v_f_exptecw5 := v_m->>'public.exportar_tecidos(text,text[],text[],integer,text)';
  v_f_kanbna   := v_m->>'public._kanban_cond_na_comprado()';
  v_f_kanb     := v_m->>'public._avaliar_condicoes_kanban_core(uuid,uuid[])';
  v_f_corvo    := v_m->>'public._corvo_mapa_permissao()';
  v_f_codidx   := v_m->>'public._sku_codigo2_por_indice(integer)';
  v_f_codprox  := v_m->>'public._sku_proximo_codigo2(text[])';
  v_f_fnauto   := v_m->>'public.fn_sigla_sku_auto_2chars()';
  v_f_fnunq    := v_m->>'public.fn_sigla_sku_unica_cor()';
  v_f_expprod  := v_m->>'public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)';

  -- 900000: _exportar_tecidos_core (5->6) + exportar_tecidos (4->5)
  IF (v_f_exptec5 IS NOT NULL AND v_f_exptec6 IS NOT NULL)
     OR (v_f_exptec5 IS NULL AND v_f_exptec6 IS NULL)
     OR (v_f_exptec5 IS NOT NULL AND v_f_exptec5 <> 'f59fbb1d419bae4def9f0d552e876a4c')
     OR (v_f_exptec6 IS NOT NULL AND v_f_exptec6 <> '88e5c565b03e5d1d56edd6455966a077') THEN
    v_fn_drifts := v_fn_drifts + 1;
    RAISE INFO 'INESPERADO fn_drift _exportar_tecidos_core 5args=% 6args=%', coalesce(v_f_exptec5,'ausente'), coalesce(v_f_exptec6,'ausente');
  END IF;
  IF (v_f_exptecw4 IS NOT NULL AND v_f_exptecw5 IS NOT NULL)
     OR (v_f_exptecw4 IS NULL AND v_f_exptecw5 IS NULL)
     OR (v_f_exptecw4 IS NOT NULL AND v_f_exptecw4 <> 'd7f4b1829d6786716b3e467cb2da7bf8')
     OR (v_f_exptecw5 IS NOT NULL AND v_f_exptecw5 <> '0de14c7188e526e7cb10d19c75593a84') THEN
    v_fn_drifts := v_fn_drifts + 1;
    RAISE INFO 'INESPERADO fn_drift exportar_tecidos 4args=% 5args=%', coalesce(v_f_exptecw4,'ausente'), coalesce(v_f_exptecw5,'ausente');
  END IF;

  -- 910000: _kanban_cond_na_comprado, _avaliar_condicoes_kanban_core, _corvo_mapa_permissao
  IF v_f_kanbna IS NOT NULL AND v_f_kanbna <> '1ddaf21ac003082d2f10c74cc1de3598' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift _kanban_cond_na_comprado md5=%', v_f_kanbna;
  END IF;
  IF coalesce(v_f_kanb,'') NOT IN ('440083140abc08d6b07726518a35f714', '02b58368012eb56952b701029363ecfa') THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift _avaliar_condicoes_kanban_core md5=%', coalesce(v_f_kanb,'ausente');
  END IF;
  IF coalesce(v_f_corvo,'') NOT IN ('de4777887b0c2c383768f1126f79a1d7', 'a87d9ea9b4394d0d127f048595b61a4e') THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift _corvo_mapa_permissao md5=%', coalesce(v_f_corvo,'ausente');
  END IF;

  -- 920000: _sku_codigo2_por_indice, _sku_proximo_codigo2, fn_sigla_sku_auto_2chars, fn_sigla_sku_unica_cor
  IF v_f_codidx IS NOT NULL AND v_f_codidx <> '532c1d66e7a7ca4c8ce05e8cbef37b0b' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift _sku_codigo2_por_indice md5=%', v_f_codidx;
  END IF;
  IF v_f_codprox IS NOT NULL AND v_f_codprox <> '03d0af0f1a57e2468ec9c24117c61781' THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift _sku_proximo_codigo2 md5=%', v_f_codprox;
  END IF;
  IF v_f_fnauto IS NOT NULL AND v_f_fnauto NOT IN ('39f8eb15c43d20df7f1e328caba13170', 'de3cbe001b2dbce85c31e4e27941c9ac') THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift fn_sigla_sku_auto_2chars md5=%', v_f_fnauto;
  END IF;
  IF v_f_fnunq IS NOT NULL AND v_f_fnunq NOT IN ('65324bc09fc1604ed8f2f59e413c727d', '2043154ee27bbca5a8a5a186594a2751') THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift fn_sigla_sku_unica_cor md5=%', v_f_fnunq;
  END IF;

  -- 930000: _exportar_produtos_core
  IF coalesce(v_f_expprod,'') NOT IN ('eece1ea5b84634b667fde1db46251379', 'c5b32435187427cea1953014b563891e') THEN
    v_fn_drifts := v_fn_drifts + 1; RAISE INFO 'INESPERADO fn_drift _exportar_produtos_core md5=%', coalesce(v_f_expprod,'ausente');
  END IF;

  RAISE INFO 'RESULTADO fn_drifts %', v_fn_drifts;

  -- ── 4) Estado de cada uma das 4 migrations ──
  -- 900000
  IF v_f_exptec5 IS NULL AND v_f_exptec6 = '88e5c565b03e5d1d56edd6455966a077'
     AND v_f_exptecw4 IS NULL AND v_f_exptecw5 = '0de14c7188e526e7cb10d19c75593a84' THEN
    v_m900 := 'DEPOIS';
  ELSIF v_f_exptec5 = 'f59fbb1d419bae4def9f0d552e876a4c' AND v_f_exptec6 IS NULL
        AND v_f_exptecw4 = 'd7f4b1829d6786716b3e467cb2da7bf8' AND v_f_exptecw5 IS NULL THEN
    v_m900 := 'ANTES';
  ELSE
    v_m900 := 'INESPERADO';
  END IF;

  -- 910000 (apos _down, gatilhos/helper ficam inertes enquanto _avaliar/_corvo voltaram ao ANTES)
  IF v_f_kanbna = '1ddaf21ac003082d2f10c74cc1de3598'
     AND v_f_kanb = '02b58368012eb56952b701029363ecfa'
     AND v_f_corvo = 'a87d9ea9b4394d0d127f048595b61a4e'
     AND v_trg910_n = 13 THEN
    v_m910 := 'DEPOIS';
  ELSIF v_f_kanb = '440083140abc08d6b07726518a35f714'
        AND v_f_corvo = 'de4777887b0c2c383768f1126f79a1d7'
        AND (
          (v_f_kanbna IS NULL AND v_trg910_n = 0)
          OR (v_f_kanbna = '1ddaf21ac003082d2f10c74cc1de3598' AND v_trg910_n = 13)
        ) THEN
    v_m910 := 'ANTES';
    IF v_trg910_n > 0 THEN v_inertes := true; END IF;
  ELSE
    v_m910 := 'INESPERADO';
  END IF;

  -- 920000 (apos _down, funcoes ficam neutras e gatilhos inertes)
  IF v_f_codidx = '532c1d66e7a7ca4c8ce05e8cbef37b0b'
     AND v_f_codprox = '03d0af0f1a57e2468ec9c24117c61781'
     AND v_f_fnauto = '39f8eb15c43d20df7f1e328caba13170'
     AND v_f_fnunq = '65324bc09fc1604ed8f2f59e413c727d'
     AND v_trg920_n = 3 THEN
    v_m920 := 'DEPOIS';
  ELSIF (v_f_codidx IS NULL AND v_f_codprox IS NULL AND v_f_fnauto IS NULL AND v_f_fnunq IS NULL AND v_trg920_n = 0)
        OR (v_f_codidx = '532c1d66e7a7ca4c8ce05e8cbef37b0b'
            AND v_f_codprox = '03d0af0f1a57e2468ec9c24117c61781'
            AND v_f_fnauto = 'de3cbe001b2dbce85c31e4e27941c9ac'
            AND v_f_fnunq = '2043154ee27bbca5a8a5a186594a2751'
            AND v_trg920_n = 3) THEN
    v_m920 := 'ANTES';
    IF v_trg920_n > 0 THEN v_inertes := true; END IF;
  ELSE
    v_m920 := 'INESPERADO';
  END IF;

  -- 930000
  IF v_f_expprod = 'c5b32435187427cea1953014b563891e' THEN
    v_m930 := 'DEPOIS';
  ELSIF v_f_expprod = 'eece1ea5b84634b667fde1db46251379' THEN
    v_m930 := 'ANTES';
  ELSE
    v_m930 := 'INESPERADO';
  END IF;

  RAISE INFO 'RESULTADO m900000 %', v_m900;
  RAISE INFO 'RESULTADO m910000 %', v_m910;
  RAISE INFO 'RESULTADO m920000 %', v_m920;
  RAISE INFO 'RESULTADO m930000 %', v_m930;

  -- ── 5) Ordem + Situação global ──
  v_estados := ARRAY[v_m900, v_m910, v_m920, v_m930];
  FOREACH v_est IN ARRAY v_estados LOOP
    IF v_est = 'INESPERADO' THEN
      v_ordem := 'PARE';
    ELSIF v_est = 'ANTES' THEN
      v_seen_antes := true;
    ELSIF v_est = 'DEPOIS' AND v_seen_antes THEN
      v_ordem := 'PARE';
    END IF;
  END LOOP;

  IF v_fn_drifts > 0 OR v_ordem <> 'OK' THEN
    v_sit := 'INESPERADO';
  ELSIF v_m900 = 'DEPOIS' AND v_m910 = 'DEPOIS' AND v_m920 = 'DEPOIS' AND v_m930 = 'DEPOIS' THEN
    v_sit := 'POS-IDA';
  ELSIF v_m900 = 'ANTES' AND v_m910 = 'ANTES' AND v_m920 = 'ANTES' AND v_m930 = 'ANTES' THEN
    v_sit := CASE WHEN v_inertes THEN 'VOLTOU' ELSE 'PRE-IDA' END;
  ELSE
    v_sit := 'MEIO';
  END IF;

  RAISE INFO 'RESULTADO ordem %', v_ordem;
  RAISE INFO 'RESULTADO situacao %', v_sit;

  -- ── 6) Contagens e atividade do banco ──
  SELECT count(*) INTO v_lojas FROM public.tenants;
  SELECT count(*) INTO v_modelos FROM public.modelos;
  SELECT count(*) INTO v_empresas FROM public.empresas;
  SELECT count(*) INTO v_cores_apelido FROM public.cores_apelido;
  SELECT count(*) INTO v_cores FROM public.cores;
  SELECT count(*) INTO v_audit_total FROM public.audit_log;

  SELECT count(*) INTO v_cons_ativas
    FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_tx_longas
    FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active','idle in transaction') AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_con_abertas
    FROM pg_stat_activity WHERE datname = current_database();
  SELECT count(*) INTO v_a15 FROM public.audit_log WHERE created_at >= now() - interval '15 minutes';
  SELECT count(*) INTO v_a1h FROM public.audit_log WHERE created_at >= now() - interval '1 hour';

  RAISE INFO 'RESULTADO lojas %', v_lojas;
  RAISE INFO 'RESULTADO modelos %', v_modelos;
  RAISE INFO 'RESULTADO empresas %', v_empresas;
  RAISE INFO 'RESULTADO cores_apelido %', v_cores_apelido;
  RAISE INFO 'RESULTADO cores %', v_cores;
  RAISE INFO 'RESULTADO audit_log %', v_audit_total;
  RAISE INFO 'RESULTADO consultas_ativas %', v_cons_ativas;
  RAISE INFO 'RESULTADO transacoes_longas %', v_tx_longas;
  RAISE INFO 'RESULTADO conexoes_abertas %', v_con_abertas;
  RAISE INFO 'RESULTADO auditoria_15min %', v_a15;
  RAISE INFO 'RESULTADO auditoria_1h %', v_a1h;
END
$$;

ROLLBACK;
