-- DEPLOY B (Auditoria Global + Baixa ao Salvar a Explosão) — PASSO 0 (SÓ LEITURA, ESTRITO)
-- Sempre executado em transação READ ONLY por passo0.sh. Emite linhas `RESULTADO <chave> <valor>` + relatório humano.
BEGIN TRANSACTION READ ONLY;

DO $$
DECLARE
  v_m jsonb := '{}'::jsonb;
  v_b64_ok boolean := true;
  v_450_ok boolean := false;
  v_450_val boolean := false;
  v_520_ok boolean := false;
  v_510_ok boolean := false;
  v_420_ok boolean := false;
  v_m600 text; v_m610 text; v_m620 text; v_m650 text; v_m630 text; v_m640 text;
  v_m660 text; v_m670 text; v_m680 text; v_m700 text; v_m690 text;
  v_perm_n bigint;
  v_perm_st text;
  v_ordem text := 'OK';
  v_sit text := 'INESPERADO';
  v_seen_antes boolean := false;
  v_est text;
  v_estados text[];
  v_idx_n int;
  v_cols_n int;
  v_trgs_n int;
  v_audit_total bigint;
  v_audit_sem_verbo bigint;
  v_modelos bigint;
  v_cad_env bigint;
  v_lojas bigint;
  v_cons_ativas bigint;
  v_tx_longas bigint;
  v_con_abertas bigint;
  v_a15 bigint;
  v_a1h bigint;
  v_u text; v_p text;
  v_fn_audit text; v_ev_sec text;
  v_hist text; v_list text; v_exp text;
  v_exige text; v_salvar_exp text; v_div text;
BEGIN
  SELECT coalesce(jsonb_object_agg(sig, md5(pg_get_functiondef(to_regprocedure(sig)))), '{}'::jsonb)
    INTO v_m
    FROM unnest(ARRAY[
      'public._explosao_semente_vazia()',
      'public.salvar_grade_programada(uuid,jsonb,integer)',
      'public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)',
      'public.fn_integracao_perm_user()',
      'public.fn_integracao_perm_papel()',
      'public._audit_exige_ator()',
      'public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)',
      'public._audit_autor()',
      'public.fn_audit()',
      'public._audit_evento_secao(uuid,uuid,text,text,jsonb)',
      'public.historico_modelo(uuid)',
      'public.auditoria_listar(jsonb,jsonb,integer)',
      'public.auditoria_registrar_exportacao(jsonb,integer)',
      'public.fn_audit_papel_permissao()',
      'public.fn_audit_oc_tecido_item()',
      'public.fn_audit_oc_excluida()',
      'public.aprovar_servico_mo(uuid,uuid,boolean,text)',
      'public._salvar_etiquetas_modelo_core(uuid,jsonb)',
      'public._audit_secao_foto(text,jsonb)',
      'public._audit_passado_rodar(integer)',
      'public._audit_passado_desfazer(integer)',
      'public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)',
      'public.explosao_baixa_divergencias()'
    ]) AS sig
   WHERE to_regprocedure(sig) IS NOT NULL;

  -- ── 1) PRÉ-REQUISITO OBRIGATÓRIO: 64º Deploy completo (inclusive 520000 e 450000 LIGADA) ──
  IF v_m->>'public._explosao_semente_vazia()' = '02c5769aace20e3f71f3a57d4c4f397e' THEN
    EXECUTE 'SELECT public._explosao_semente_vazia()' INTO v_450_val;
    v_450_ok := (v_450_val IS TRUE);
  END IF;
  v_520_ok := (v_m->>'public.salvar_grade_programada(uuid,jsonb,integer)' = 'c62e49dd48cda5bc7fb5a8fbe8663b5c');
  v_510_ok := (to_regprocedure('public.fn_lacrado_oc_item()') IS NOT NULL);
  v_salvar_exp := v_m->>'public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)';
  v_420_ok := (v_salvar_exp IN ('d7849ee9f7515a4bce1fef719df8dde4', '220e8dc770609975faa51f15d21a226b'));
  v_b64_ok := v_450_ok AND v_520_ok AND v_510_ok AND v_420_ok;

  RAISE INFO 'RESULTADO base64 %', CASE WHEN v_b64_ok THEN 'OK' ELSE 'PARE' END;
  RAISE INFO 'RESULTADO base64_450000 %', CASE WHEN v_450_ok THEN 'LIGADA' ELSE 'AUSENTE_OU_DESLIGADA' END;
  RAISE INFO 'RESULTADO base64_520000 %', CASE WHEN v_520_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base64_510000 %', CASE WHEN v_510_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;
  RAISE INFO 'RESULTADO base64_420000 %', CASE WHEN v_420_ok THEN 'DEPOIS' ELSE 'AUSENTE' END;

  -- ── 2) Estado exato de cada uma das 11 migrations do Deploy B ──
  -- 600000: permissao guarda
  v_u := v_m->>'public.fn_integracao_perm_user()';
  v_p := v_m->>'public.fn_integracao_perm_papel()';
  IF v_u = '3c54014ba43ffeacf4d8bd308ad358d9' AND v_p = 'd897aad745f7ea4700434f90179b952b' AND to_regprocedure('public._auditoria_pode()') IS NOT NULL THEN
    v_m600 := 'DEPOIS';
  ELSIF v_u = '76ac18993bc8e664ebe7edcf25d29cf9' AND v_p = '18b6e1f1e4886204d7116a03356ab7fe' AND to_regprocedure('public._auditoria_pode()') IS NULL THEN
    v_m600 := 'ANTES';
  ELSE
    v_m600 := 'INESPERADO';
  END IF;

  -- 610000: base (6 colunas em audit_log + audit_falhas + 7 funcoes; _audit_exige_ator pode estar ANTES=595d6063 ou DEPOIS_690=fafd37b7)
  SELECT count(*) INTO v_cols_n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'audit_log'
     AND column_name IN ('verbo', 'modelo_id', 'rotulo', 'origem', 'motivo', 'salvar_id');
  v_exige := v_m->>'public._audit_exige_ator()';
  IF v_cols_n = 6 AND to_regclass('public.audit_falhas') IS NOT NULL
     AND v_m->>'public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)' = '216e0868db2e6f8e7b4b9888ebea3807'
     AND v_m->>'public._audit_autor()' = '9818d76a40e0b4fbc2225d322b5ab44b'
     AND v_exige IN ('595d6063a789208ad8bfb6e41a42d5ae', 'fafd37b7ffdfbeccd2c04fb39a207c9a') THEN
    v_m610 := 'DEPOIS';
  ELSIF v_cols_n = 0 AND to_regclass('public.audit_falhas') IS NULL
     AND v_m->>'public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)' IS NULL
     AND v_m->>'public._audit_autor()' IS NULL
     AND v_exige IS NULL THEN
    v_m610 := 'ANTES';
  ELSE
    v_m610 := 'INESPERADO';
  END IF;

  -- 620000: gravadores (fn_audit + _audit_evento_secao)
  v_fn_audit := v_m->>'public.fn_audit()';
  v_ev_sec := v_m->>'public._audit_evento_secao(uuid,uuid,text,text,jsonb)';
  IF v_fn_audit = '2b907aa7457ce5b39c94fa80b5f56ce1' AND v_ev_sec = '84e7fd337f910eee2ecf7b8e2f08e484' THEN
    v_m620 := 'DEPOIS';
  ELSIF v_fn_audit = '63e5855f24d17914aef609e35ffc499b' AND v_ev_sec = 'b102e335029fcd1e14bdb6369ffef74a' THEN
    v_m620 := 'ANTES';
  ELSE
    v_m620 := 'INESPERADO';
  END IF;

  -- 650000: leitura + mascara + historico_modelo + auditoria_registrar_exportacao (entra ANTES de 630/640)
  v_hist := v_m->>'public.historico_modelo(uuid)';
  v_list := v_m->>'public.auditoria_listar(jsonb,jsonb,integer)';
  v_exp  := v_m->>'public.auditoria_registrar_exportacao(jsonb,integer)';
  IF v_hist = '0068c1b72c42582d297ceed3b0791a5f'
     AND v_list = '67306c6e65933479a6b64829f869e43f'
     AND v_exp  = '41d3110ba2ad45a794c302d3778b8ad4' THEN
    v_m650 := 'DEPOIS';
  ELSIF v_hist = 'dc0828e89f5c166a0802b6d36ca60523'
     AND v_list IS NULL AND v_exp IS NULL THEN
    v_m650 := 'ANTES';
  ELSE
    v_m650 := 'INESPERADO';
  END IF;

  -- 630000: gatilhos (3 funcoes novas + gatilhos principais; 630000_down nao dropa gatilhos sem _down_drop)
  SELECT count(*) INTO v_trgs_n FROM pg_trigger t
   WHERE NOT t.tgisinternal
     AND t.tgname IN ('audit_papel_permissoes', 'audit_ocs_tecido_itens');
  IF v_m->>'public.fn_audit_papel_permissao()' = '332b8f8ac09c9e5b509e48d9111b1d3a'
     AND v_m->>'public.fn_audit_oc_tecido_item()' = 'e2ef43f575cb316e75614a18b13fd4f9'
     AND v_m->>'public.fn_audit_oc_excluida()' = '36c2884668ed231603346a80cf476408'
     AND v_trgs_n = 2 THEN
    v_m630 := 'DEPOIS';
  ELSIF v_m->>'public.fn_audit_papel_permissao()' IS NULL
     AND v_m->>'public.fn_audit_oc_tecido_item()' IS NULL
     AND v_m->>'public.fn_audit_oc_excluida()' IS NULL
     AND v_trgs_n = 0 THEN
    v_m630 := 'ANTES';
  ELSE
    v_m630 := 'INESPERADO';
  END IF;

  -- 640000: acoes (sentinelas: aprovar_servico_mo, _salvar_etiquetas_modelo_core, _audit_secao_foto)
  IF v_m->>'public.aprovar_servico_mo(uuid,uuid,boolean,text)' = '719b5aab87af9b6b01ab295f5b6b4f84'
     AND v_m->>'public._salvar_etiquetas_modelo_core(uuid,jsonb)' = 'a20ff847fb9d2b923d372c2c62f536d1'
     AND v_m->>'public._audit_secao_foto(text,jsonb)' = '0deba8ed65728a939900f57505500de4' THEN
    v_m640 := 'DEPOIS';
  ELSIF v_m->>'public.aprovar_servico_mo(uuid,uuid,boolean,text)' = '48667b282196830bcb132db561782b84'
     AND v_m->>'public._salvar_etiquetas_modelo_core(uuid,jsonb)' = '9d4b01b372c560a4215c0fbb7eeea45a'
     AND v_m->>'public._audit_secao_foto(text,jsonb)' IS NULL THEN
    v_m640 := 'ANTES';
  ELSE
    v_m640 := 'INESPERADO';
  END IF;

  -- 660000: 3 indices concorrentes em audit_log — exige indisvalid AND indisready (indice INVALID vira INESPERADO, nunca DEPOIS)
  SELECT count(*), count(*) FILTER (WHERE i.indisvalid AND i.indisready)
    INTO v_idx_n, v_trgs_n
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_index i ON i.indexrelid = c.oid
   WHERE n.nspname = 'public'
     AND c.relname IN ('idx_audit_log_tenant_user_created', 'idx_audit_log_tenant_modelo_created', 'idx_audit_log_busca_trgm');
  IF v_idx_n = 3 AND v_trgs_n = 3 THEN
    v_m660 := 'DEPOIS';
  ELSIF v_idx_n = 0 THEN
    v_m660 := 'ANTES';
  ELSE
    v_m660 := 'INESPERADO';
  END IF;

  -- 670000: passado (_audit_passado_rodar)
  IF v_m->>'public._audit_passado_rodar(integer)' = 'cb49fffd46897eb49fd3662d61b1d29b'
     AND v_m->>'public._audit_passado_desfazer(integer)' = '525b6696d6d6b7012438e811eca97cce' THEN
    v_m670 := 'DEPOIS';
  ELSIF v_m->>'public._audit_passado_rodar(integer)' IS NULL
     AND v_m->>'public._audit_passado_desfazer(integer)' IS NULL THEN
    v_m670 := 'ANTES';
  ELSE
    v_m670 := 'INESPERADO';
  END IF;

  -- 680000: admin_trocar_acesso
  IF v_m->>'public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)' = 'f05ebd95f2c2193ec4a0bc073cab20a0' THEN
    v_m680 := 'DEPOIS';
  ELSIF v_m->>'public.admin_trocar_acesso(uuid,text,uuid,text,text,boolean)' IS NULL THEN
    v_m680 := 'ANTES';
  ELSE
    v_m680 := 'INESPERADO';
  END IF;

  -- 700000: explosao baixa ao salvar (apos 700000_down sem _down_drop, as 5 novas ficam inertes -> estado ANTES)
  v_div := v_m->>'public.explosao_baixa_divergencias()';
  IF v_salvar_exp = '220e8dc770609975faa51f15d21a226b' AND v_div = 'a944027e839848bb171daba24c07bfd4' THEN
    v_m700 := 'DEPOIS';
  ELSIF v_salvar_exp = 'd7849ee9f7515a4bce1fef719df8dde4' AND (v_div IS NULL OR v_div = 'a944027e839848bb171daba24c07bfd4') THEN
    v_m700 := 'ANTES';
  ELSE
    v_m700 := 'INESPERADO';
  END IF;

  -- 690000: exige ator (liga DEPOIS do site)
  IF v_exige = 'fafd37b7ffdfbeccd2c04fb39a207c9a' THEN
    v_m690 := 'DEPOIS';
  ELSIF v_exige IS NULL OR v_exige = '595d6063a789208ad8bfb6e41a42d5ae' THEN
    v_m690 := 'ANTES';
  ELSE
    v_m690 := 'INESPERADO';
  END IF;

  RAISE INFO 'RESULTADO m600000 %', v_m600;
  RAISE INFO 'RESULTADO m610000 %', v_m610;
  RAISE INFO 'RESULTADO m620000 %', v_m620;
  RAISE INFO 'RESULTADO m650000 %', v_m650;
  RAISE INFO 'RESULTADO m630000 %', v_m630;
  RAISE INFO 'RESULTADO m640000 %', v_m640;
  RAISE INFO 'RESULTADO m660000 %', v_m660;
  RAISE INFO 'RESULTADO m670000 %', v_m670;
  RAISE INFO 'RESULTADO m680000 %', v_m680;
  RAISE INFO 'RESULTADO m700000 %', v_m700;
  RAISE INFO 'RESULTADO m690000 %', v_m690;

  -- ── 3) Trava: permissões auditoria% pré-existentes antes da 600000 ──
  SELECT (SELECT count(*) FROM public.user_permissions WHERE pagina = 'auditoria' OR pagina LIKE 'auditoria:%')
       + (SELECT count(*) FROM public.papel_permissoes WHERE pagina = 'auditoria' OR pagina LIKE 'auditoria:%')
    INTO v_perm_n;
  IF v_m600 = 'ANTES' AND v_perm_n > 0 THEN
    v_perm_st := 'PARE';
  ELSIF v_m600 = 'DEPOIS' THEN
    v_perm_st := 'INFO';
  ELSE
    v_perm_st := 'OK';
  END IF;
  RAISE INFO 'RESULTADO perm_auditoria %', v_perm_st;
  RAISE INFO 'RESULTADO perm_auditoria_linhas %', v_perm_n;

  -- ── 4) Ordem estrita (prefixo da ida; tolera aditivas 610/630/660/670/680 inertes apos volta sem _down_drop, mas barra qualquer inversao real) ──
  v_estados := ARRAY[v_m600, v_m610, v_m620, v_m650, v_m630, v_m640, v_m660, v_m670, v_m680, v_m700, v_m690];
  IF NOT v_b64_ok OR 'INESPERADO' = ANY(v_estados) THEN
    v_ordem := 'INESPERADO';
    v_sit := 'INESPERADO';
  ELSIF v_m600='ANTES' AND 'DEPOIS' = ANY(ARRAY[v_m610, v_m620, v_m650, v_m630, v_m640, v_m660, v_m670, v_m680, v_m700, v_m690]) THEN
    v_ordem := 'INESPERADO'; v_sit := 'INESPERADO';
  ELSIF v_m610='ANTES' AND 'DEPOIS' = ANY(ARRAY[v_m620, v_m650, v_m630, v_m640, v_m660, v_m670, v_m680, v_m700, v_m690]) THEN
    v_ordem := 'INESPERADO'; v_sit := 'INESPERADO';
  ELSIF v_m670='DEPOIS' AND v_m660='ANTES' THEN
    v_ordem := 'INESPERADO'; v_sit := 'INESPERADO';
  ELSIF v_m680='DEPOIS' AND v_m670='ANTES' THEN
    v_ordem := 'INESPERADO'; v_sit := 'INESPERADO';
  ELSIF v_m700='DEPOIS' AND 'ANTES' = ANY(ARRAY[v_m660, v_m670, v_m680]) THEN
    v_ordem := 'INESPERADO'; v_sit := 'INESPERADO';
  ELSIF v_m600='ANTES' AND v_m610='ANTES' AND v_m620='ANTES' AND v_m650='ANTES' AND v_m630='ANTES'
        AND v_m640='ANTES' AND v_m660='ANTES' AND v_m670='ANTES' AND v_m680='ANTES' AND v_m700='ANTES' AND v_m690='ANTES' THEN
    v_sit := 'PRE-IDA';
  ELSIF v_m600='DEPOIS' AND v_m610='DEPOIS' AND v_m620='ANTES' AND v_m650='ANTES'
        AND v_m640='ANTES' AND v_m700='ANTES' AND v_m690='ANTES'
        AND 'DEPOIS' = ANY(ARRAY[v_m630, v_m660, v_m670, v_m680]) THEN
    -- Volta limpa (600000 fica por D2; aditivas 610/630/660/670/680 ficam inertes sem _down_drop)
    v_sit := 'VOLTOU';
  ELSIF v_m600='DEPOIS' AND v_m610='DEPOIS' AND v_m620='DEPOIS' AND v_m650='DEPOIS' AND v_m630='DEPOIS'
        AND v_m640='DEPOIS' AND v_m660='DEPOIS' AND v_m670='DEPOIS' AND v_m680='DEPOIS' AND v_m700='DEPOIS' AND v_m690='ANTES' THEN
    v_sit := 'POS-IDA';
  ELSIF v_m600='DEPOIS' AND v_m610='DEPOIS' AND v_m620='DEPOIS' AND v_m650='DEPOIS' AND v_m630='DEPOIS'
        AND v_m640='DEPOIS' AND v_m660='DEPOIS' AND v_m670='DEPOIS' AND v_m680='DEPOIS' AND v_m700='DEPOIS' AND v_m690='DEPOIS' THEN
    v_sit := 'LIGADA';
  ELSE
    IF v_m690 <> 'ANTES' THEN
      v_ordem := 'INESPERADO'; v_sit := 'INESPERADO';
    ELSE
      FOREACH v_est IN ARRAY ARRAY[v_m600, v_m620, v_m650, v_m640, v_m700] LOOP
        IF v_est = 'ANTES' THEN v_seen_antes := true;
        ELSIF v_seen_antes THEN v_ordem := 'INESPERADO';
        END IF;
      END LOOP;
      IF v_m640 = 'DEPOIS' AND v_m630 <> 'DEPOIS' THEN v_ordem := 'INESPERADO'; END IF;
      IF v_ordem = 'OK' THEN v_sit := 'MEIO'; ELSE v_sit := 'INESPERADO'; END IF;
    END IF;
  END IF;

  RAISE INFO 'RESULTADO ordem %', v_ordem;
  RAISE INFO 'RESULTADO situacao %', v_sit;

  -- ── 5) Contagens e atividade (horario calmo) ──
  SELECT count(*) INTO v_audit_total FROM public.audit_log;
  IF v_cols_n = 6 THEN
    EXECUTE 'SELECT count(*) FROM public.audit_log WHERE verbo IS NULL' INTO v_audit_sem_verbo;
  ELSE
    v_audit_sem_verbo := v_audit_total;
  END IF;
  SELECT count(*) INTO v_modelos FROM public.modelos;
  SELECT count(*) INTO v_cad_env FROM public.cad WHERE enviado_corte;
  SELECT count(*) INTO v_lojas FROM public.tenants;
  SELECT count(*) INTO v_cons_ativas FROM pg_stat_activity WHERE datname = current_database() AND state = 'active' AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_tx_longas FROM pg_stat_activity WHERE datname = current_database() AND xact_start < now() - interval '1 minute' AND state IN ('active', 'idle in transaction') AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_con_abertas FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid();
  SELECT count(*) INTO v_a15 FROM public.audit_log WHERE created_at >= now() - interval '15 minutes';
  SELECT count(*) INTO v_a1h FROM public.audit_log WHERE created_at >= now() - interval '1 hour';

  RAISE INFO 'RESULTADO audit_log %', v_audit_total;
  RAISE INFO 'RESULTADO audit_sem_verbo %', v_audit_sem_verbo;
  RAISE INFO 'RESULTADO modelos %', v_modelos;
  RAISE INFO 'RESULTADO cad_enviados %', v_cad_env;
  RAISE INFO 'RESULTADO lojas %', v_lojas;
  RAISE INFO 'RESULTADO consultas_ativas %', v_cons_ativas;
  RAISE INFO 'RESULTADO transacoes_longas %', v_tx_longas;
  RAISE INFO 'RESULTADO conexoes_abertas %', v_con_abertas;
  RAISE INFO 'RESULTADO auditoria_15min %', v_a15;
  RAISE INFO 'RESULTADO auditoria_1h %', v_a1h;
END $$;

\echo '=== [A] Volume atual da audit_log ==='
SELECT count(*) AS total_linhas,
       pg_size_pretty(pg_total_relation_size('public.audit_log')) AS tamanho_total,
       min(created_at) AS primeira_linha,
       max(created_at) AS ultima_linha
  FROM public.audit_log;

\echo '=== [B1] Baixa da Explosao — resumo por loja (informativo; nada muda sozinho) ==='
WITH env AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum(ctv.metragem_enviada) AS enviada
    FROM public.cad c JOIN public.cad_tecidos ct ON ct.cad_id = c.id JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
   WHERE c.enviado_corte AND ctv.variante_tecido_id IS NOT NULL AND COALESCE(ctv.metragem_enviada, 0) > 0
   GROUP BY c.id, ctv.variante_tecido_id
), bx AS (
  SELECT b.cad_id, b.variante_tecido_id, sum(b.quantidade) AS baixada
    FROM public.estoque_tecido_baixas b JOIN public.cad c ON c.id = b.cad_id AND c.enviado_corte GROUP BY b.cad_id, b.variante_tecido_id
), fl AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum((d ->> 'deficit')::numeric) AS falta
    FROM public.cad c
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.deficit_corte) = 'array' THEN c.deficit_corte ELSE '[]'::jsonb END) AS d
    JOIN public.cad_tecidos ct ON ct.cad_id = c.id AND ct.tipo = d ->> 'tipo'
      AND ct.numero = CASE WHEN jsonb_typeof(d) = 'object' AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' THEN (d ->> 'numero')::int END
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
      AND ctv.ordem = CASE WHEN jsonb_typeof(d) = 'object' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$' THEN (d ->> 'ordem')::int END
   WHERE c.enviado_corte AND jsonb_typeof(d) = 'object'
     AND COALESCE(d ->> 'deficit', '') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$'
     AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$'
     AND ctv.variante_tecido_id IS NOT NULL
   GROUP BY c.id, ctv.variante_tecido_id
), conta AS (
  SELECT coalesce(e.cad_id, b.cad_id, f.cad_id) AS cad_id,
         coalesce(e.enviada, 0) AS enviada, coalesce(b.baixada, 0) AS baixada, coalesce(f.falta, 0) AS falta
    FROM env e
    FULL JOIN bx b ON b.cad_id = e.cad_id AND b.variante_tecido_id = e.variante_tecido_id
    FULL JOIN fl f ON f.cad_id = coalesce(e.cad_id, b.cad_id) AND f.variante_tecido_id = coalesce(e.variante_tecido_id, b.variante_tecido_id)
), por_cad AS (
  SELECT cad_id,
         count(*) FILTER (WHERE abs(round(enviada - (baixada + falta), 2)) >= 0.01) AS cores_divergentes,
         sum(abs(enviada - (baixada + falta))) FILTER (WHERE abs(round(enviada - (baixada + falta), 2)) >= 0.01) AS metros_divergentes
    FROM conta GROUP BY cad_id
)
SELECT t.nome AS loja,
       (SELECT count(*) FROM public.cad c2 WHERE c2.tenant_id = t.id AND c2.enviado_corte) AS produtos_enviados,
       count(*) FILTER (WHERE p.cores_divergentes > 0) AS produtos_divergentes,
       coalesce(sum(p.cores_divergentes), 0) AS cores_divergentes,
       coalesce(round(sum(p.metros_divergentes), 2), 0) AS metros_divergentes_modulo
  FROM public.tenants t
  LEFT JOIN public.cad c ON c.tenant_id = t.id AND c.enviado_corte
  LEFT JOIN por_cad p ON p.cad_id = c.id
 GROUP BY t.id, t.nome
HAVING (SELECT count(*) FROM public.cad c2 WHERE c2.tenant_id = t.id AND c2.enviado_corte) > 0
 ORDER BY t.nome;

\echo '=== [B2] Produtos enviados com divergencia (top 30) ==='
WITH env AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum(ctv.metragem_enviada) AS enviada
    FROM public.cad c JOIN public.cad_tecidos ct ON ct.cad_id = c.id JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
   WHERE c.enviado_corte AND ctv.variante_tecido_id IS NOT NULL AND COALESCE(ctv.metragem_enviada, 0) > 0
   GROUP BY c.id, ctv.variante_tecido_id
), bx AS (
  SELECT b.cad_id, b.variante_tecido_id, sum(b.quantidade) AS baixada
    FROM public.estoque_tecido_baixas b JOIN public.cad c ON c.id = b.cad_id AND c.enviado_corte GROUP BY b.cad_id, b.variante_tecido_id
), fl AS (
  SELECT c.id AS cad_id, ctv.variante_tecido_id, sum((d ->> 'deficit')::numeric) AS falta
    FROM public.cad c
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.deficit_corte) = 'array' THEN c.deficit_corte ELSE '[]'::jsonb END) AS d
    JOIN public.cad_tecidos ct ON ct.cad_id = c.id AND ct.tipo = d ->> 'tipo'
      AND ct.numero = CASE WHEN jsonb_typeof(d) = 'object' AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' THEN (d ->> 'numero')::int END
    JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
      AND ctv.ordem = CASE WHEN jsonb_typeof(d) = 'object' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$' THEN (d ->> 'ordem')::int END
   WHERE c.enviado_corte AND jsonb_typeof(d) = 'object'
     AND COALESCE(d ->> 'deficit', '') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$'
     AND COALESCE(d ->> 'numero', '') ~ '^[0-9]+$' AND COALESCE(d ->> 'ordem', '') ~ '^[0-9]+$'
     AND ctv.variante_tecido_id IS NOT NULL
   GROUP BY c.id, ctv.variante_tecido_id
), conta AS (
  SELECT coalesce(e.cad_id, b.cad_id, f.cad_id) AS cad_id,
         coalesce(e.variante_tecido_id, b.variante_tecido_id, f.variante_tecido_id) AS variante_tecido_id,
         coalesce(e.enviada, 0) AS enviada, coalesce(b.baixada, 0) AS baixada, coalesce(f.falta, 0) AS falta
    FROM env e
    FULL JOIN bx b ON b.cad_id = e.cad_id AND b.variante_tecido_id = e.variante_tecido_id
    FULL JOIN fl f ON f.cad_id = coalesce(e.cad_id, b.cad_id) AND f.variante_tecido_id = coalesce(e.variante_tecido_id, b.variante_tecido_id)
)
SELECT t.nome AS loja, m.nome AS produto, m.ref,
       coalesce(nullif(concat_ws(' - ', nullif(btrim(vt.nome_variante), ''), cr.nome, ap.nome), ''), 'Sem cor') AS variante,
       k.enviada, k.baixada, k.falta, round(k.enviada - (k.baixada + k.falta), 2) AS diferenca
  FROM conta k
  JOIN public.cad c ON c.id = k.cad_id
  JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
  LEFT JOIN public.variantes_tecido vt ON vt.id = k.variante_tecido_id
  LEFT JOIN public.cores cr ON cr.id = vt.cor_id
  LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
 WHERE abs(round(k.enviada - (k.baixada + k.falta), 2)) >= 0.01
 ORDER BY t.nome, m.nome, c.id, variante
 LIMIT 30;

ROLLBACK;
