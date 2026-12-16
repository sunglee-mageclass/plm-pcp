-- Inverso de supabase/migrations/20261231300000_integracao_pai_cor_schema.sql (T1 da Integracao pai por cor) - GERADO por .superpowers/sdd/2026-12-16-integracao-pai-por-cor/mig/gen_1.py (nunca editar a mao).
-- O QUE FAZ: SO devolve o CHECK integracao_linhas_tipo_chk aos 2 valores ('produto','variante'). As colunas variante_key/tamanho_key, o indice integracao_linhas_pai_unico e o helper
-- _sku_config_sem_tamanho FICAM (inertes: nada fora das migrations 310000/320000 os le; o _down_drop os remove, em horario calmo). NADA a perder: nenhum dado e tocado.
-- RECUSA enquanto houver linha tipo = 'pai' (`paicor_down: N linhas pai vivas`, P0001, nada muda): o 20261231310000_integracao_pai_cor_retrato_down as apaga ANTES (LIFO: 320000_down ->
-- 310000_down -> este). A contagem roda DEPOIS de travar a tabela (AccessExclusive ate o COMMIT): nao ha janela para inserir um pai entre a conferencia e a troca do CHECK. Sem a trava
-- (CHECK ja com 2 valores) nao conta nem trava: idempotente.
-- Guarda: o helper tem de estar ausente ou no md5 DEPOIS da ida; o CHECK com 2 OU 3 valores; qualquer outro texto = P0001 `paicor_down: ...`, nada muda. Pos-condicao: CHECK de 2 valores e o que
-- existia de colunas/indice/helper segue la.
-- Trava: AccessExclusive em public.integracao_linhas por milissegundos (lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo). Nada em auth/storage/realtime. HORARIO CALMO.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._sku_config_sem_tamanho(jsonb)')));
  IF v IS NOT NULL AND v <> '4646501ad93c70b32e4d91c20fdabe7b' THEN
    RAISE EXCEPTION 'paicor_down: public._sku_config_sem_tamanho(jsonb) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
  END IF;
  SELECT pg_get_constraintdef(c.oid) INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))' AND v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''pai''::text, ''variante''::text])))' THEN
    RAISE EXCEPTION 'paicor_down: CHECK integracao_linhas_tipo_chk com definicao inesperada (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  -- o que existia antes (colunas/indice/helper): a pos-condicao prova que segue la
  PERFORM set_config('app.paicor_down_antes', concat_ws(',',
    (to_regprocedure('public._sku_config_sem_tamanho(jsonb)') IS NOT NULL)::text,
    (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname IN ('variante_key', 'tamanho_key') AND NOT a.attisdropped)::text,
    (to_regclass('public.integracao_linhas_pai_unico') IS NOT NULL)::text), true);
END
$guarda$;

DO $down$
DECLARE
  v text;
  v_n bigint;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v = 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''pai''::text, ''variante''::text])))' THEN
    LOCK TABLE public.integracao_linhas IN ACCESS EXCLUSIVE MODE;
    SELECT count(*) INTO v_n FROM public.integracao_linhas WHERE tipo = 'pai';
    IF v_n > 0 THEN
      RAISE EXCEPTION 'paicor_down: % linhas pai vivas - apague-as antes (o 20261231310000_integracao_pai_cor_retrato_down faz isso)', v_n USING ERRCODE = 'P0001';
    END IF;
    ALTER TABLE public.integracao_linhas DROP CONSTRAINT integracao_linhas_tipo_chk, ADD CONSTRAINT integracao_linhas_tipo_chk CHECK (tipo = ANY (ARRAY['produto'::text, 'variante'::text]));
  END IF;
END
$down$;

DO $pos$
DECLARE
  v text;
  a text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) || '|' || c.convalidated::text INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))|true' THEN
    RAISE EXCEPTION 'paicor_down: pos-condicao falhou (CHECK nao voltou aos 2 valores: %)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  a := concat_ws(',',
    (to_regprocedure('public._sku_config_sem_tamanho(jsonb)') IS NOT NULL)::text,
    (SELECT count(*) FROM pg_attribute x WHERE x.attrelid = to_regclass('public.integracao_linhas') AND x.attname IN ('variante_key', 'tamanho_key') AND NOT x.attisdropped)::text,
    (to_regclass('public.integracao_linhas_pai_unico') IS NOT NULL)::text);
  IF a IS DISTINCT FROM current_setting('app.paicor_down_antes', true) THEN
    RAISE EXCEPTION 'paicor_down: pos-condicao falhou (helper/colunas/indice tinham de seguir como estavam: antes %, depois %)', current_setting('app.paicor_down_antes', true), a USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
