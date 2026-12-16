-- DROP opcional das 6 colunas da Entrada (supabase/migrations/20261231250000_oc_tecido_entrada.sql) - DESTRUTIVO. GERADO por .superpowers/sdd/2026-12-16-oc-tecido-entrada/mig/gen_entrada.py.
-- Rodar SO depois do 20261231250000_oc_tecido_entrada_down.sql (core de volta ao ANTES e RPC de leitura apagada) e com o SITE ja voltado, em HORARIO CALMO: o ALTER TABLE toma AccessExclusive em
-- public.ocs_tecido (transacao curtissima; lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo). Apaga o indice idx_ocs_tecido_entrada_colecao, a FK ocs_tecido_entrada_colecao_id_fkey, a CHECK ocs_tecido_entrada_mes_chk e as 6 colunas
-- (entrada, entrada_colecao_id, entrada_colecao, entrada_subcolecao, entrada_mes, entrada_ano).
-- RECUSA (P0001 entrada_drop:, nada muda) se: o core nao esta no ANTES (c2235ef685c27dfa21aea5dd0de8684a); a RPC opcoes_entrada_oc_tecido() ainda existe; ou alguma funcao de public ainda cita as colunas
-- (ex.: o core do Exportar da 20261231260000 viva - desfaca-a antes). Se ALGUMA OC tem qualquer coluna entrada* preenchida, os valores se PERDEM: exige a confirmacao explicita na MESMA transacao
-- (logo depois do BEGIN, ou PGOPTIONS):
--   SET LOCAL app.confirmo_apagar_entrada_oc = 'sim';
-- sem ela recusa. Sem dado a perder, apaga direto. Idempotente (DROP ... IF EXISTS).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  n bigint := 0;
  v_quem text;
  v_cols constant text[] := ARRAY['entrada', 'entrada_colecao_id', 'entrada_colecao', 'entrada_subcolecao', 'entrada_mes', 'entrada_ano'];
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb)')));
  IF v IS DISTINCT FROM 'c2235ef685c27dfa21aea5dd0de8684a' THEN
    RAISE EXCEPTION 'entrada_drop: rode o 20261231250000_oc_tecido_entrada_down antes (public._salvar_oc_tecido_core(uuid,jsonb,jsonb,integer,jsonb) esta com md5 %)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.opcoes_entrada_oc_tecido()') IS NOT NULL THEN
    RAISE EXCEPTION 'entrada_drop: rode o 20261231250000_oc_tecido_entrada_down antes (public.opcoes_entrada_oc_tecido() ainda existe)' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO v_quem
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~* '\yentrada_(colecao_id|colecao|subcolecao|mes|ano)\y';
  IF v_quem IS NOT NULL THEN
    RAISE EXCEPTION 'entrada_drop: funcoes ainda citam as colunas da Entrada: % - desfaca-as antes', v_quem USING ERRCODE = 'P0001';
  END IF;
  -- so conta se as 6 colunas existem (EXECUTE: o bloco nao pode citar coluna que pode nao existir)
  IF (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = 'public.ocs_tecido'::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname::text = ANY (v_cols)) = 6 THEN
    EXECUTE 'SELECT count(*) FROM public.ocs_tecido WHERE entrada IS NOT NULL OR entrada_colecao_id IS NOT NULL OR entrada_colecao IS NOT NULL OR entrada_subcolecao IS NOT NULL OR entrada_mes IS NOT NULL OR entrada_ano IS NOT NULL' INTO n;
  END IF;
  IF n > 0 AND coalesce(current_setting('app.confirmo_apagar_entrada_oc', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'entrada_drop: % OC(s) com Entrada preenchida seriam apagadas - para confirmar: SET LOCAL app.confirmo_apagar_entrada_oc = sim na mesma transacao', n USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP INDEX IF EXISTS public.idx_ocs_tecido_entrada_colecao;

ALTER TABLE public.ocs_tecido
  DROP CONSTRAINT IF EXISTS ocs_tecido_entrada_mes_chk,
  DROP CONSTRAINT IF EXISTS ocs_tecido_entrada_colecao_id_fkey,
  DROP COLUMN IF EXISTS entrada,
  DROP COLUMN IF EXISTS entrada_colecao_id,
  DROP COLUMN IF EXISTS entrada_colecao,
  DROP COLUMN IF EXISTS entrada_subcolecao,
  DROP COLUMN IF EXISTS entrada_mes,
  DROP COLUMN IF EXISTS entrada_ano;

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.ocs_tecido'::regclass AND a.attnum > 0 AND NOT a.attisdropped
                AND a.attname::text IN ('entrada', 'entrada_colecao_id', 'entrada_colecao', 'entrada_subcolecao', 'entrada_mes', 'entrada_ano')) THEN
    RAISE EXCEPTION 'entrada_drop: pos-condicao falhou (coluna da Entrada ainda existe)' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ocs_tecido'::regclass AND k.conname IN ('ocs_tecido_entrada_mes_chk', 'ocs_tecido_entrada_colecao_id_fkey'))
     OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'idx_ocs_tecido_entrada_colecao') THEN
    RAISE EXCEPTION 'entrada_drop: pos-condicao falhou (constraint ou indice da Entrada ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
