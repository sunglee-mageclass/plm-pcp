-- DROP opcional da frente "CQ do PCP" (Deploy F / 71o):
--   apaga a tabela public.producao_cq_pcp (com gatilhos e policy), as 5 funcoes (_producao_cq_pcp_unico, _salvar_cq_pcp_core, salvar_cq_pcp,
--   _reabrir_cq_pcp_core, reabrir_cq_pcp) e as 4 colunas tenant_config.cq_pcp_pp / cq_pcp_pa / cq_pcp_pi / cq_pcp_acessorios.
-- Rode SO depois de 20261231999910_cq_pcp_auditoria_valores_down.sql e de 20261231999900_cq_pcp_config_e_medidas_down.sql, em HORARIO CALMO.
-- Exige confirmacao na mesma sessao:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_cq_pcp='sim'" -f supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down_drop.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  n text;
  r record;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_cq_pcp', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'cqpcp999900_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_cq_pcp=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS NOT DISTINCT FROM '7bfbf7431d63bddab711878ce6adefb5' THEN
    RAISE EXCEPTION 'cqpcp999900_down_drop: rode o _down antes (salvar_config_loja ainda e o texto da 999900)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._producao_cq_pcp_unico()', '31b6629e64d3feb9446ffe50829a1724'),
      ('public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)', 'ca945594a5d961e0743563fc0515f872'),
      ('public.salvar_cq_pcp(uuid,jsonb,boolean,integer)', '81d54a1d58961e3f62fc1ee35f7e7284'),
      ('public._reabrir_cq_pcp_core(uuid,uuid,integer)', '1ff27f139ae507006f49d421659b4c54'),
      ('public.reabrir_cq_pcp(uuid,integer)', 'b9f4065e687ce2ea4d5a86981a76b8ad')
    ) AS f(sig, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL
       AND md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.neutro THEN
      RAISE EXCEPTION 'cqpcp999900_down_drop: rode o _down antes (% ainda nao esta neutra)', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('_producao_cq_pcp_unico', '_salvar_cq_pcp_core', 'salvar_cq_pcp', '_reabrir_cq_pcp_core', 'reabrir_cq_pcp')
     AND p.prosrc ~ '\y(producao_cq_pcp|_producao_cq_pcp_unico|_salvar_cq_pcp_core|salvar_cq_pcp|_reabrir_cq_pcp_core|reabrir_cq_pcp|cq_pcp_pp|cq_pcp_pa|cq_pcp_pi|cq_pcp_acessorios)\y';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'cqpcp999900_down_drop: outras funcoes ainda citam objetos da 999900 (%) - rode os inversos delas antes (ex.: 999910_down)', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;

DROP TABLE IF EXISTS public.producao_cq_pcp;
DROP FUNCTION IF EXISTS public.salvar_cq_pcp(uuid, jsonb, boolean, integer);
DROP FUNCTION IF EXISTS public.reabrir_cq_pcp(uuid, integer);
DROP FUNCTION IF EXISTS public._salvar_cq_pcp_core(uuid, uuid, jsonb, boolean, integer);
DROP FUNCTION IF EXISTS public._reabrir_cq_pcp_core(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public._producao_cq_pcp_unico();

DO $drop$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('cq_pcp_pp', 'cq_pcp_pa', 'cq_pcp_pi', 'cq_pcp_acessorios') AND NOT attisdropped) THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config
        DROP COLUMN IF EXISTS cq_pcp_pp,
        DROP COLUMN IF EXISTS cq_pcp_pa,
        DROP COLUMN IF EXISTS cq_pcp_pi,
        DROP COLUMN IF EXISTS cq_pcp_acessorios;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DO $pos$
BEGIN
  IF to_regclass('public.producao_cq_pcp') IS NOT NULL
     OR to_regprocedure('public.salvar_cq_pcp(uuid,jsonb,boolean,integer)') IS NOT NULL
     OR to_regprocedure('public.reabrir_cq_pcp(uuid,integer)') IS NOT NULL
     OR to_regprocedure('public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)') IS NOT NULL
     OR to_regprocedure('public._reabrir_cq_pcp_core(uuid,uuid,integer)') IS NOT NULL
     OR to_regprocedure('public._producao_cq_pcp_unico()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('cq_pcp_pp', 'cq_pcp_pa', 'cq_pcp_pi', 'cq_pcp_acessorios') AND NOT attisdropped) THEN
    RAISE EXCEPTION 'cqpcp999900_down_drop: pos-condicao falhou (tabela, funcao ou coluna ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
