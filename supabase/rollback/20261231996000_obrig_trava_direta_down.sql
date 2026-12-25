-- Volta da 20261231996000_obrig_trava_direta (freio, sem trava de tabela, qualquer horario): a funcao do gatilho vira RETURN NULL, o conferente vira RETURN false (a trava fica sem efeito em todas as lojas) e
-- criar_card_simulacao volta ao texto de antes da 996000. Os 9 gatilhos FICAM, inertes (o _down_drop os apaga, em horario calmo). Nada de valor gravado e perdido: a trava so recusa, nunca grava.
-- Recusa (P0001 obrig996_down, NADA muda) se alguma das 3 funcoes esta com texto que nao e o da 996000 nem o neutro/anterior (outra mudanca por cima). 2x = no-op (idempotente).
-- ============================== ACCEPTED-MD5 ==============================
--   public._obrig_conferir_direto(text,jsonb,jsonb)    DEPOIS d5003b9077d88dbf9871abc791aaa2a4   NEUTRO e3e09eb938c96f1d4702be0f8c05990b
--   public.fn_obrig_trava_direta()                     DEPOIS da8d3d4ba0bc9201e28715b818fc95f9   NEUTRO 7f653ee2a85d9e0c5194b0a925c3259d
--   public.fn_obrig_ganha_posicao()                    DEPOIS 266a669a759efe3d8820d518afaefff1   NEUTRO cd3d3bcfcde1f6efeceb4df5318d43d3
--   public.criar_card_simulacao(...)                   DEPOIS b2a61fa8860634ff59376ce78323a3c4   ANTES 05334a66c8736637e40f036f14da1dc6
-- ==========================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.a, x.b FROM (VALUES
      ('public._obrig_conferir_direto(text,jsonb,jsonb)', 'd5003b9077d88dbf9871abc791aaa2a4', 'e3e09eb938c96f1d4702be0f8c05990b'),
      ('public.fn_obrig_trava_direta()', 'da8d3d4ba0bc9201e28715b818fc95f9', '7f653ee2a85d9e0c5194b0a925c3259d'),
      ('public.fn_obrig_ganha_posicao()', '266a669a759efe3d8820d518afaefff1', 'cd3d3bcfcde1f6efeceb4df5318d43d3'),
      ('public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)', 'b2a61fa8860634ff59376ce78323a3c4', '05334a66c8736637e40f036f14da1dc6')
    ) AS x(sig, a, b) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.a AND v IS DISTINCT FROM r.b THEN
        RAISE EXCEPTION 'obrig996_down: % com texto inesperado (md5 %) - outra mudanca por cima; nada foi desfeito', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._obrig_conferir_direto(_tabela text, _antigas jsonb, _novas jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- neutro (freio do _down): nao confere nada
  RETURN false;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_obrig_trava_direta()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  -- neutro (freio do _down): o gatilho segue ligado e nao faz nada
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_obrig_ganha_posicao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- neutro (freio do _down): o gatilho segue ligado e nao faz nada
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION public.criar_card_simulacao(_colecao_id uuid, _subcolecao_id uuid, _semana text, _linha_id uuid, _categoria_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_modelo uuid; v_subnome text;
BEGIN
  IF NOT public.tenant_module_enabled('otb') THEN
    RAISE EXCEPTION 'Módulo otb não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('otb');  -- [backend B5 / P-258 A] gravar o OTB exige EDITAR a pagina OTB
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sem tenant'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.colecoes WHERE id = _colecao_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Coleção não encontrada';
  END IF;
  IF _subcolecao_id IS NOT NULL THEN
    SELECT nome INTO v_subnome FROM public.colecao_subcolecoes
     WHERE id = _subcolecao_id AND colecao_id = _colecao_id AND tenant_id = v_tenant;
    IF v_subnome IS NULL THEN RAISE EXCEPTION 'Subcoleção inválida'; END IF;
  END IF;

  INSERT INTO public.modelos
    (tenant_id, nome, colecao_id, subcolecao, semana, linha_id, categoria_principal_id, status_desenvolvimento)
  VALUES (v_tenant, 'Novo modelo', _colecao_id, v_subnome, NULLIF(_semana,''), _linha_id, _categoria_id, 'em_modelagem')
  RETURNING id INTO v_modelo;

  PERFORM public._aplicar_sim_no_modelo_core(v_modelo, _oc_id, _variantes, _grade);
  RETURN v_modelo;
END;
$function$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.neutro FROM (VALUES
      ('public._obrig_conferir_direto(text,jsonb,jsonb)', 'e3e09eb938c96f1d4702be0f8c05990b'),
      ('public.fn_obrig_trava_direta()', '7f653ee2a85d9e0c5194b0a925c3259d'),
      ('public.fn_obrig_ganha_posicao()', 'cd3d3bcfcde1f6efeceb4df5318d43d3'),
      ('public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)', '05334a66c8736637e40f036f14da1dc6')
    ) AS x(sig, neutro) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.neutro THEN
      RAISE EXCEPTION 'obrig996_down_pos: % nao ficou no texto neutro/anterior (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

COMMIT;
