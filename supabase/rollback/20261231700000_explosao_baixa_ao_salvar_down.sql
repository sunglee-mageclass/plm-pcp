-- Inverso de supabase/migrations/20261231700000_explosao_baixa_ao_salvar.sql: devolve as 5 funcoes ao texto de antes (BYTE A BYTE o que a 420000 do loss deixou; md5 d7849ee9...,
-- 479cdb6b..., c113acb7..., 0cbf2716..., cbe72977...) e confere a ACL EXATA de antes.
-- Salvar depois de enviado volta a gravar sem confirmar e sem refazer a baixa; as 3 estreitas voltam a aceitar produto enviado; a ordem das travas volta a ser a de antes.
-- As 5 funcoes NOVAS (_explosao_baixa_foto / _conta / _divergencia / explosao_baixa_divergencias / _registrar) FICAM no catalogo, INERTES: nenhuma funcao as chama depois desta volta e NENHUMA delas cita os helpers da 420000
-- (o _down da 420000 recusa enquanto outra funcao os cita). O site novo (que le explosao_baixa_divergencias) sai ANTES desta volta. Baixas refeitas e registros gravados FICAM.
-- OPCIONAL, DEPOIS desta volta: 20261231700000_explosao_baixa_ao_salvar_down_drop.sql apaga as 5 funcoes novas (necessario antes do _down_drop da 610000 da Auditoria, que recusa enquanto a _explosao_baixa_registrar existir).
-- So catalogo, qualquer hora, idempotente (cada funcao aceita o DEPOIS ou o proprio ANTES). Guarda bxe700_down (P0001, nada muda): texto diferente = outra frente mexeu por cima. LIFO: SITE -> ESTE -> 430000_down -> 420000_down.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  r record;
  i int := 0;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'd7849ee9f7515a4bce1fef719df8dde4', '220e8dc770609975faa51f15d21a226b'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '479cdb6b622619c568872ec6de81f556', 'dda4d222f3117ee89d33b27215aeecb1'),
      ('public.salvar_explosao_metragem(uuid,jsonb,integer)', 'c113acb773c52f6d0b5e334e00cbc251', '8ef396958f9307dd1113edc0adcc94d6'),
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)', '0cbf27161f527e91b13a1e625884ec3e', '367e4c76b6881f3bd0ffbd0376c916a2'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)', 'cbe72977377fe1d243e89aae65fdab74', 'dcecd52a92d317b42a0e749a6d6e27f8')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'bxe700_down: % nao existe', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'bxe700_down: % com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.bxe700d_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_modelo uuid; v_rev integer; v_baixa jsonb := jsonb_build_object('deficit', '[]'::jsonb);
  v_antes jsonb; v_depois jsonb; v_diff jsonb;
  v_ja boolean; v_det text; v_vz0 jsonb; v_vz1 jsonb; v_novo_avi jsonb; v_novo_etq jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id, modelo_id INTO v_tenant, v_modelo FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'nao_encontrado: cad' USING ERRCODE='P0002'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissao para este CAD' USING ERRCODE='42501';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);  -- UMA vez, rev real
  -- (I3) card JA enviado ao corte (cad.enviado_corte) + Salvar SEM enviar: trocar um numero conferido por vazio mexeria na baixa de aviamento/insumo (calculada ao vivo sobre o CAD enviado) sem portao.
  -- Foto dos "vazios" ANTES, pela MESMA regra do portao (_explosao_exige_conferencia: grupo aviamento x variante = todas as linhas NULL; insumo = NULL e nada por tamanho).
  v_ja := NOT coalesce(_enviar, false) AND coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_ja THEN
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz0 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz0 := v_det::jsonb;
    END;
  END IF;
  BEGIN
    v_antes := public._explosao_foto(_cad_id);  -- foto do "a separar/a enviar" ANTES (Auditoria); se falhar, o Salvar segue sem o evento
  EXCEPTION WHEN OTHERS THEN
    v_antes := NULL;
  END;
  PERFORM public._salvar_explosao_metragem_core(_cad_id, _variantes);
  PERFORM public._salvar_explosao_aviamento_separar_core(_cad_id, _aviamentos);
  PERFORM public._salvar_explosao_etiqueta_enviar_core(_cad_id, _etiquetas);
  IF v_ja THEN
    -- (I3) vazios DEPOIS menos vazios ANTES = linhas que passaram de numero para vazio: recusa o Salvar inteiro (P0001; a txn volta; DETAIL no formato do portao).
    -- 0 passa; vazio que ja era vazio passa; fora do BEGIN...EXCEPTION da Auditoria (o RAISE nao pode ser engolido).
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz1 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz1 := v_det::jsonb;
    END;
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_avi
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'aviamentos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'aviamentos', '[]'::jsonb) @> jsonb_build_array(e.v));
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_etq
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'insumos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'insumos', '[]'::jsonb) @> jsonb_build_array(e.v));
    IF v_novo_avi IS NOT NULL OR v_novo_etq IS NOT NULL THEN
      RAISE EXCEPTION 'explosao_esvaziar_enviado: aviamentos=% insumos=%',
        coalesce(jsonb_array_length(v_novo_avi), 0), coalesce(jsonb_array_length(v_novo_etq), 0)
        USING ERRCODE = 'P0001',
              DETAIL = jsonb_build_object('aviamentos', coalesce(v_novo_avi, '[]'::jsonb), 'insumos', coalesce(v_novo_etq, '[]'::jsonb))::text;
    END IF;
  END IF;
  -- Auditoria: 1 evento por Salvar que mudou algum "a separar/a enviar" (quem, de, para; vazio = null). NUNCA derruba o Salvar (sem a foto de antes, nao grava o evento).
  BEGIN
    IF v_antes IS NOT NULL THEN
      v_depois := public._explosao_foto(_cad_id);
      SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', v_antes -> ks.k, 'para', v_depois -> ks.k))
        INTO v_diff
        FROM (SELECT k FROM jsonb_object_keys(coalesce(v_antes, '{}'::jsonb) || coalesce(v_depois, '{}'::jsonb)) k) ks
       WHERE coalesce(v_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_depois -> ks.k, 'null'::jsonb);
      PERFORM public._audit_evento_secao(v_modelo, v_tenant, 'Explosão', 'cad', v_diff);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  IF _enviar THEN
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio (P0001; a txn inteira volta)
    v_baixa := public._baixar_estoque_tecido_corte_core(_cad_id);  -- mesma txn
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  END IF;
  SELECT rev INTO v_rev FROM public.cad WHERE id = _cad_id;  -- rev final pos-bump
  RETURN jsonb_build_object('cad_id', _cad_id, 'rev', v_rev, 'deficit', COALESCE(v_baixa->'deficit', '[]'::jsonb));
END; $function$;

CREATE OR REPLACE FUNCTION public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_r jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  -- CAD de outra loja: recusa ANTES de dizer qual linha esta sem conferencia (sem oraculo; mesma mensagem do _core)
  IF EXISTS (SELECT 1 FROM public.cad k WHERE k.id = _cad_id
                AND k.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio ao corte
  v_r := public._baixar_estoque_tecido_corte_core(_cad_id);
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  RETURN v_r;
END $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao_metragem(_cad_id uuid, _variantes jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; it jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id INTO v_tenant FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'CAD não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  IF jsonb_typeof(_variantes) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_variantes) LOOP
      UPDATE public.cad_tecido_variantes ctv
         SET metragem_enviada  = COALESCE((it->>'metragem_enviada')::numeric, ctv.metragem_enviada),
             quantidade_folhas = COALESCE((it->>'quantidade_folhas')::numeric, ctv.quantidade_folhas)
       WHERE ctv.id = (it->>'id')::uuid
         AND ctv.cad_tecido_id IN (SELECT ct.id FROM public.cad_tecidos ct WHERE ct.cad_id = _cad_id);
    END LOOP;
  END IF;
  RETURN _cad_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao_aviamento_separar(_cad_id uuid, _linhas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; it jsonb; v_avi uuid; v_var uuid; v_val numeric; v_first uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id INTO v_tenant FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'CAD não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  IF jsonb_typeof(_linhas) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_linhas) LOOP
      v_avi := NULLIF(it->>'aviamento_id','')::uuid;
      v_var := NULLIF(it->>'variante_aviamento_id','')::uuid;
      v_val := GREATEST(COALESCE((it->>'quantidade_separar')::numeric, 0), 0);
      IF v_avi IS NULL THEN CONTINUE; END IF;
      SELECT id INTO v_first FROM public.cad_aviamentos
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var
       ORDER BY numero NULLS LAST, id LIMIT 1;
      IF v_first IS NULL THEN CONTINUE; END IF;
      UPDATE public.cad_aviamentos
         SET quantidade_separar = CASE WHEN id = v_first THEN v_val ELSE 0 END
       WHERE cad_id = _cad_id AND aviamento_id = v_avi AND variante_aviamento_id IS NOT DISTINCT FROM v_var;
    END LOOP;
  END IF;
  RETURN _cad_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao_etiqueta_enviar(_cad_id uuid, _linhas jsonb, _rev_base integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; it jsonb; v_id uuid; v_val numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id INTO v_tenant FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'CAD não encontrado'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  IF jsonb_typeof(_linhas) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_linhas) LOOP
      v_id  := NULLIF(it->>'id','')::uuid;
      v_val := GREATEST(COALESCE((it->>'quantidade_enviar')::numeric, 0), 0);
      IF v_id IS NULL THEN CONTINUE; END IF;
      UPDATE public.cad_etiquetas SET quantidade_enviar = v_val WHERE id = v_id AND cad_id = _cad_id;
    END LOOP;
  END IF;
  RETURN _cad_id;
END; $function$;

DO $pos$
DECLARE
  r record;
  i int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'd7849ee9f7515a4bce1fef719df8dde4', '220e8dc770609975faa51f15d21a226b'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '479cdb6b622619c568872ec6de81f556', 'dda4d222f3117ee89d33b27215aeecb1'),
      ('public.salvar_explosao_metragem(uuid,jsonb,integer)', 'c113acb773c52f6d0b5e334e00cbc251', '8ef396958f9307dd1113edc0adcc94d6'),
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)', '0cbf27161f527e91b13a1e625884ec3e', '367e4c76b6881f3bd0ffbd0376c916a2'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)', 'cbe72977377fe1d243e89aae65fdab74', 'dcecd52a92d317b42a0e749a6d6e27f8')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'bxe700_down: % nao voltou ao texto de antes (%)', r.sig, r.antes USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.bxe700d_antes_' || i, true) THEN
      RAISE EXCEPTION 'bxe700_down: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
