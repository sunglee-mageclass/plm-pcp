-- DROP do schema da T1 da Integracao pai por cor - complemento de supabase/rollback/20261231300000_integracao_pai_cor_schema_down.sql - GERADO por
-- .superpowers/sdd/2026-12-16-integracao-pai-por-cor/mig/gen_1.py (nunca editar a mao).
-- Rodar SO depois do 20261231300000_integracao_pai_cor_schema_down (CHECK de 2 valores) e dos inversos da 310000/320000 (que citam o helper), em HORARIO CALMO: DROP INDEX + DROP COLUMN x2 tomam
-- AccessExclusive em public.integracao_linhas (lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo). Apaga o indice integracao_linhas_pai_unico, as colunas variante_key/tamanho_key e a funcao
-- _sku_config_sem_tamanho(jsonb). Idempotente (IF EXISTS).
-- Guarda (nesta ordem; qualquer uma = P0001 `paicor_down_drop: ...` e nada muda): o helper ausente ou no DEPOIS; o indice ausente ou na definicao da ida; a 20261231320000 (leitura) NAO viva (LIFO, Ruling P7:
--   `_integracao_ler` no texto dela, md5 adfa6a2b, le variante_key/tamanho_key - com ela viva o DROP COLUMN deixaria a API e o Gerar JSON com 42703; rode o 320000_down e o 310000_down antes); (sob trava) ZERO linhas tipo = 'pai';
--   o CHECK com 2 valores (senao: rode o _down antes); NENHUMA funcao de public cita o helper (o retrato da 310000 cita; o prosrc e varrido INCLUSIVE comentarios - nao cite o nome do helper em
--   comentario de outra funcao); e, se alguma coluna tem dado (as linhas filhas gravam variante_key/tamanho_key), exige SET LOCAL app.confirmo_apagar_pai_cor = 'sim' (esses valores NAO voltam:
--   o espelho da Integracao os refaz so no proximo Marcar).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  v_n bigint;
  v_cols text[];
  v_dado boolean := false;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._sku_config_sem_tamanho(jsonb)')));
  IF v IS NOT NULL AND v <> '4646501ad93c70b32e4d91c20fdabe7b' THEN
    RAISE EXCEPTION 'paicor_down_drop: public._sku_config_sem_tamanho(jsonb) com texto inesperado (md5 %) - nao apago', v USING ERRCODE = 'P0001';
  END IF;
  SELECT pg_get_indexdef(i.indexrelid) INTO v FROM pg_index i WHERE i.indexrelid = to_regclass('public.integracao_linhas_pai_unico');
  IF v IS NOT NULL AND v <> 'CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas USING btree (modelo_id, variante_key) WHERE (tipo = ''pai''::text)' THEN
    RAISE EXCEPTION 'paicor_down_drop: indice integracao_linhas_pai_unico com definicao inesperada (%) - nao apago', v USING ERRCODE = 'P0001';
  END IF;
  -- LIFO (Ruling P7): a 20261231320000 (leitura) viva = `_integracao_ler` no texto dela, que le as colunas que este arquivo apaga. Recusa ANTES de pedir a trava.
  v := md5(pg_get_functiondef(to_regprocedure('public._integracao_ler(text,boolean,text,integer,text,text)')));
  IF v = 'adfa6a2b479043fb3084439a30c90571' THEN
    RAISE EXCEPTION 'paicor_down_drop: a 20261231320000 (leitura) ainda esta viva (_integracao_ler com md5 %) - ela le variante_key/tamanho_key (a API e o Gerar JSON dariam erro 42703); rode o 20261231320000_integracao_pai_cor_ler_down e o 20261231310000_integracao_pai_cor_retrato_down antes (LIFO)', v USING ERRCODE = 'P0001';
  END IF;
  -- a partir daqui sob trava: ninguem insere/atualiza linha entre a conferencia e o DROP
  LOCK TABLE public.integracao_linhas IN ACCESS EXCLUSIVE MODE;
  SELECT count(*) INTO v_n FROM public.integracao_linhas WHERE tipo = 'pai';
  IF v_n > 0 THEN
    RAISE EXCEPTION 'paicor_down_drop: % linhas pai vivas - rode o 20261231300000_integracao_pai_cor_schema_down antes (e o 310000_down, que as apaga)', v_n USING ERRCODE = 'P0001';
  END IF;
  SELECT pg_get_constraintdef(c.oid) INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))' THEN
    RAISE EXCEPTION 'paicor_down_drop: rode o 20261231300000_integracao_pai_cor_schema_down antes (CHECK integracao_linhas_tipo_chk esta com %)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text) INTO v FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND strpos(p.prosrc, '_sku_config_sem_tamanho') > 0 AND p.oid IS DISTINCT FROM to_regprocedure('public._sku_config_sem_tamanho(jsonb)');
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'paicor_down_drop: ainda citam o helper _sku_config_sem_tamanho: % - desfaca-as antes (LIFO: 320000_down, 310000_down)', v USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(a.attname::text) INTO v_cols FROM pg_attribute a
   WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname IN ('variante_key', 'tamanho_key') AND NOT a.attisdropped;
  IF v_cols IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.integracao_linhas WHERE ' || (SELECT string_agg(quote_ident(c) || ' IS NOT NULL', ' OR ') FROM unnest(v_cols) AS c) || ')' INTO v_dado;
  END IF;
  IF v_dado AND current_setting('app.confirmo_apagar_pai_cor', true) IS DISTINCT FROM 'sim' THEN
    RAISE EXCEPTION 'paicor_down_drop: ha linhas com variante_key/tamanho_key gravados (as filhas por cor); para apagar de vez use SET LOCAL app.confirmo_apagar_pai_cor = ''sim''' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP INDEX IF EXISTS public.integracao_linhas_pai_unico;

ALTER TABLE public.integracao_linhas DROP COLUMN IF EXISTS variante_key, DROP COLUMN IF EXISTS tamanho_key;

DROP FUNCTION IF EXISTS public._sku_config_sem_tamanho(jsonb);

DO $pos$
BEGIN
  IF to_regclass('public.integracao_linhas_pai_unico') IS NOT NULL
     OR to_regprocedure('public._sku_config_sem_tamanho(jsonb)') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname IN ('variante_key', 'tamanho_key') AND NOT a.attisdropped) THEN
    RAISE EXCEPTION 'paicor_down_drop: pos-condicao falhou (indice, coluna ou funcao ainda existe)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk') IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))' THEN
    RAISE EXCEPTION 'paicor_down_drop: pos-condicao falhou (o CHECK do tipo mudou)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
