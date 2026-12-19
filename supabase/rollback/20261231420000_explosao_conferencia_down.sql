-- Inverso de supabase/migrations/20261231420000_explosao_conferencia.sql: devolve as 4 funcoes ao texto de antes (md5 8a80a182..., 3eae6b9b..., c64e79a7..., 599d3e6f...) e o EXECUTE de authenticated nas 2 funcoes antigas (ACL exata de antes).
-- A Explosao volta a gravar vazio como 0 e o envio ao PCP volta a nao exigir conferencia; a Auditoria do Salvar some.
-- Os 3 helpers (_explosao_semente_vazia / _explosao_exige_conferencia / _explosao_foto) FICAM no catalogo, INERTES (nada os chama). DROP de verdade (opcional): 20261231420000_explosao_conferencia_down_drop.sql.
-- So catalogo, qualquer hora, idempotente (cada funcao aceita o DEPOIS ou o proprio ANTES). Guarda lossg420_down (P0001, nada muda): texto diferente = outra frente mexeu por cima
-- (ex.: a 430000 ou a 450000) - desfaca-a antes (LIFO: SITE -> 450000_down -> 440000_down -> 430000_down -> este).
-- (I2) RECUSA (P0001 lossg420_down, ASCII, nada muda) se _explosao_semente_vazia() devolver true ou se alguma funcao fora das 7 desta migration citar um dos 3 helpers: o texto de ANTES nao entende linha vazia.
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
  chave boolean;
  n text;
BEGIN
  -- I2: nao desfaz por cima da chave LIGADA (a 450000) nem enquanto outra funcao ainda usa os helpers (a 430000/440000): senao o card ainda nasce vazio e o envio perde o portao. Nada muda.
  IF to_regprocedure('public._explosao_semente_vazia()') IS NOT NULL THEN
    EXECUTE 'SELECT public._explosao_semente_vazia()' INTO chave;
    IF chave IS TRUE THEN
      RAISE EXCEPTION 'lossg420_down: a chave _explosao_semente_vazia() esta LIGADA (a 450000 esta por cima) - desfaca a 450000 antes; nada mudou' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_salvar_explosao_aviamento_separar_core', '_salvar_explosao_etiqueta_enviar_core', 'salvar_explosao', 'baixar_estoque_tecido_corte', '_explosao_semente_vazia', '_explosao_exige_conferencia', '_explosao_foto')
     AND p.prosrc ~ '_explosao_(semente_vazia|exige_conferencia|foto)';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'lossg420_down: funcoes ainda citam um dos helpers da Explosao (%) - desfaca a 430000/440000 antes; nada mudou', n USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '8a80a182942dc55f5bdf46de7aa759a0', '45552a29b1fa999d3c2f0f9693928b5d'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', '3eae6b9b7ef286e1eef9956895b1dd25', 'efbd6567dff7f7d503bb1b0faa84aa45'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'c64e79a7bb2fb8aafcf7e297fafa4940', 'd7849ee9f7515a4bce1fef719df8dde4'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '599d3e6fee1c6876aefdbec6777fbc4b', '479cdb6b622619c568872ec6de81f556')
    ) AS t(sig, antes, depois)
  LOOP
    i := i + 1;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg420_down: % com texto inesperado (md5 %) - outra frente mexeu por cima; desfaca-a antes', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    PERFORM set_config('app.lossg420_antes_' || i, (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)), true);
  END LOOP;
  -- I1: a ACL das 2 funcoes antigas tem de ser a de depois da ida (fechada) ou a de antes (original): so assim a volta a devolve EXATA.
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)')
    ) AS t(sig)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'lossg420_down: % nao existe', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := (SELECT coalesce(p.proacl::text, '') FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig));
    IF v IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' AND v IS DISTINCT FROM '{postgres=X/postgres,service_role=X/postgres}' THEN
      RAISE EXCEPTION 'lossg420_down: % com ACL inesperada (%) - nao da para devolve-la exata; confira os GRANTs', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._salvar_explosao_aviamento_separar_core(_cad_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE it jsonb; v_avi uuid; v_var uuid; v_val numeric; v_first uuid;
BEGIN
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
END; $function$;

CREATE OR REPLACE FUNCTION public._salvar_explosao_etiqueta_enviar_core(_cad_id uuid, _linhas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE it jsonb; v_id uuid; v_val numeric;
BEGIN
  IF jsonb_typeof(_linhas) = 'array' THEN
    FOR it IN SELECT value FROM jsonb_array_elements(_linhas) LOOP
      v_id  := NULLIF(it->>'id','')::uuid;
      v_val := GREATEST(COALESCE((it->>'quantidade_enviar')::numeric, 0), 0);
      IF v_id IS NULL THEN CONTINUE; END IF;
      UPDATE public.cad_etiquetas SET quantidade_enviar = v_val WHERE id = v_id AND cad_id = _cad_id;
    END LOOP;
  END IF;
END; $function$;

CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_rev integer; v_baixa jsonb := jsonb_build_object('deficit', '[]'::jsonb);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id INTO v_tenant FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'nao_encontrado: cad' USING ERRCODE='P0002'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissao para este CAD' USING ERRCODE='42501';
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);  -- UMA vez, rev real
  PERFORM public._salvar_explosao_metragem_core(_cad_id, _variantes);
  PERFORM public._salvar_explosao_aviamento_separar_core(_cad_id, _aviamentos);
  PERFORM public._salvar_explosao_etiqueta_enviar_core(_cad_id, _etiquetas);
  IF _enviar THEN
    v_baixa := public._baixar_estoque_tecido_corte_core(_cad_id);  -- mesma txn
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
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  RETURN public._baixar_estoque_tecido_corte_core(_cad_id);
END $function$;


-- I1: devolve o EXECUTE de authenticated com a ACL EXATA de antes (mesma ordem do proacl::text: authenticated antes de service_role)
REVOKE EXECUTE ON FUNCTION public.salvar_explosao_aviamento_separar(uuid,jsonb,integer) FROM service_role;
GRANT EXECUTE ON FUNCTION public.salvar_explosao_aviamento_separar(uuid,jsonb,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.salvar_explosao_aviamento_separar(uuid,jsonb,integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer) FROM service_role;
GRANT EXECUTE ON FUNCTION public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer) TO service_role;
DO $pos$
DECLARE
  r record;
  i int := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._salvar_explosao_aviamento_separar_core(uuid,jsonb)', '8a80a182942dc55f5bdf46de7aa759a0'),
      ('public._salvar_explosao_etiqueta_enviar_core(uuid,jsonb)', '3eae6b9b7ef286e1eef9956895b1dd25'),
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'c64e79a7bb2fb8aafcf7e297fafa4940'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '599d3e6fee1c6876aefdbec6777fbc4b')
    ) AS t(sig, antes)
  LOOP
    i := i + 1;
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'lossg420_down_pos: % nao voltou ao texto de antes (%)', r.sig, r.antes USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM current_setting('app.lossg420_antes_' || i, true) THEN
      RAISE EXCEPTION 'lossg420_down_pos: ACL/atributos de % mudaram', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_explosao_aviamento_separar(uuid,jsonb,integer)'),
      ('public.salvar_explosao_etiqueta_enviar(uuid,jsonb,integer)')
    ) AS t(sig)
  LOOP
    IF (SELECT coalesce(p.proacl::text, '') FROM pg_proc p WHERE p.oid = to_regprocedure(r.sig)) IS DISTINCT FROM '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}' THEN
      RAISE EXCEPTION 'lossg420_down_pos: a ACL de % nao voltou exata', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
