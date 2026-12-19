-- Volta da 20261231520000_lacrado_trava_programada: devolve salvar_grade_programada(uuid,jsonb,integer) ao texto anterior (43ea4eb142c40cd49004073eb88bed97).
-- So catalogo (sem trava de tabela); idempotente (aceita DEPOIS ou ANTES). Recusa (P0001 lacrado520_down) se outra frente redefiniu a funcao por cima.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  v_oid oid := to_regprocedure('public.salvar_grade_programada(uuid,jsonb,integer)');
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'lacrado520_down: public.salvar_grade_programada(uuid,jsonb,integer) ausente - nada mudou' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(v_oid));
  IF v NOT IN ('c62e49dd48cda5bc7fb5a8fbe8663b5c', '43ea4eb142c40cd49004073eb88bed97') THEN
    RAISE EXCEPTION 'lacrado520_down: salvar_grade_programada com texto desconhecido (md5 %) - outra frente mexeu; nada mudou', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.salvar_grade_programada(_modelo_id uuid, _grades jsonb, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_rev integer; v_tenant uuid;
  -- F5-3 Task 3: estado ANTERIOR da grade programada (variante_numero -> tamanho -> qtd)
  v_aud_antes jsonb; v_aud_ok boolean := false; v_aud_diff jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501'; END IF;
  PERFORM public._seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento');
  SELECT m.tenant_id INTO v_tenant FROM public.modelos m
   WHERE m.id=_modelo_id AND (m.tenant_id=public.get_user_tenant_id() OR public.is_super_admin());
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE='P0002'; END IF;
  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id=_modelo_id FOR UPDATE;
  IF _rev_base IS NOT NULL AND v_rev IS DISTINCT FROM _rev_base THEN
    RAISE EXCEPTION 'conflito_versao: card' USING ERRCODE='P0409'; END IF;
  -- F5-3 Task 3: fotografa a grade programada ANTES de gravar. Falha na captura = sem evento.
  BEGIN
    SELECT COALESCE(jsonb_object_agg(variante_numero::text, COALESCE(grades_programada, '{}'::jsonb)), '{}'::jsonb)
      INTO v_aud_antes FROM public.modelo_grades WHERE modelo_id = _modelo_id;
    v_aud_ok := true;
  EXCEPTION WHEN OTHERS THEN
    v_aud_ok := false;
  END;
  PERFORM public._salvar_grade_programada_core(_modelo_id, _grades);
  -- F5-3 Task 3: 1 evento "Grade programada": diff por (variante, tamanho). Ausente = 0. Protegido: nunca derruba o Salvar.
  BEGIN
    IF v_aud_ok THEN
      WITH antes AS (SELECT COALESCE(v_aud_antes, '{}'::jsonb) m),
           depois AS (SELECT COALESCE(jsonb_object_agg(variante_numero::text, COALESCE(grades_programada, '{}'::jsonb)), '{}'::jsonb) m
                      FROM public.modelo_grades WHERE modelo_id = _modelo_id),
           vns AS (SELECT DISTINCT k vn FROM antes a, depois d, jsonb_object_keys(a.m || d.m) k),
           pares AS (
             SELECT vn, tam FROM vns
             CROSS JOIN LATERAL (
               SELECT DISTINCT kk tam FROM (
                 SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM antes), '{}'::jsonb)) kk
                 UNION SELECT jsonb_object_keys(COALESCE((SELECT m->vn FROM depois), '{}'::jsonb))
               ) t
             ) tt)
      SELECT jsonb_object_agg(
               'v' || vn || ' ' || CASE WHEN position('|' in tam) > 0 THEN split_part(tam,'|',2) ELSE tam END,
               jsonb_build_object(
                 'de',   COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0),
                 'para', COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0)))
        INTO v_aud_diff FROM pares
       WHERE COALESCE(NULLIF((SELECT m->vn->>tam FROM antes), '')::numeric, 0)
         IS DISTINCT FROM COALESCE(NULLIF((SELECT m->vn->>tam FROM depois), '')::numeric, 0);
      PERFORM public._audit_evento_secao(_modelo_id, v_tenant, 'Grade programada', 'modelo_grades', v_aud_diff);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL; -- a auditoria NUNCA derruba o Salvar
  END;
  SELECT m.rev INTO v_rev FROM public.modelos m WHERE m.id=_modelo_id;
  RETURN jsonb_build_object('modelo_id', _modelo_id, 'rev', v_rev);
END $function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_grade_programada(uuid,jsonb,integer)'))) <> '43ea4eb142c40cd49004073eb88bed97' THEN
    RAISE EXCEPTION 'lacrado520_down: salvar_grade_programada nao voltou ao md5 anterior' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
