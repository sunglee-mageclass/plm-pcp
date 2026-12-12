-- DROP opcional de supabase/migrations/20261230110000_status_lacrado_molde.sql - GERADO por .superpowers/sdd/2026-12-11-status-lacrado-molde/mig/gen.py.
-- Rodar SO depois do 20261230110000_status_lacrado_molde_down.sql (as 5 funcoes no texto de ANTES) e com o SITE ja voltado, em HORARIO CALMO:
-- o DROP COLUMN toma AccessExclusive em public.modelos (transacao curtissima; lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo).
-- Apaga as 2 colunas modelos.lacrado e modelos.molde. Se ALGUM card tem Lacrado = Sim ou Molde preenchido, os valores se PERDEM: exige a confirmacao
-- explicita na MESMA transacao (logo depois do BEGIN, ou PGOPTIONS):
--   SET LOCAL app.confirmo_apagar_lacrado_molde = 'sim';
-- sem ela recusa (P0001, nada muda). Sem dado a perder, apaga direto. Idempotente (DROP COLUMN IF EXISTS).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
  n bigint := 0;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'ca8207f3b83af07fe520bd3530ed8b15'),
      ('public._dashboard_colecao_core(date,date,text,uuid,uuid)', 'e216bde59e8da32b0415b1318cf9d461'),
      ('public._dashboard_producao_core(date,date,text,uuid)', '2faa32104542259e36e50ff46a007eb7'),
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'd98c7e5862b8b51cfcf6c4eaa9da29ab'),
      ('public._relatorio_dim_sql(text)', '6f090bc8f3b44279667605e6a95b6a79')
    ) AS f(sig, antes)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes THEN
      RAISE EXCEPTION 'slm_down_drop: rode o 20261230110000_status_lacrado_molde_down antes (% esta com md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- so conta se as DUAS colunas existem (EXECUTE: o bloco nao pode citar coluna que pode nao existir)
  IF (SELECT count(*) FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name IN ('lacrado', 'molde')) = 2 THEN
    EXECUTE 'SELECT count(*) FROM public.modelos WHERE lacrado IS TRUE OR molde IS NOT NULL' INTO n;
  END IF;
  IF n > 0 AND coalesce(current_setting('app.confirmo_apagar_lacrado_molde', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'slm_down_drop: % card(s) com Lacrado = Sim ou Molde preenchido seriam apagados - para confirmar: SET LOCAL app.confirmo_apagar_lacrado_molde = sim na mesma transacao', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

ALTER TABLE public.modelos
  DROP COLUMN IF EXISTS lacrado,
  DROP COLUMN IF EXISTS molde;

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'public' AND i.table_name = 'modelos' AND i.column_name IN ('lacrado', 'molde')) THEN
    RAISE EXCEPTION 'slm_down_drop: pos-condicao falhou (coluna ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
