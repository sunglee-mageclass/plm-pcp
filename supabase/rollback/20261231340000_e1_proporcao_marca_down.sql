-- Inverso de supabase/migrations/20261231340000_e1_proporcao_marca.sql (E1 / re-revisao do Deploy A, I-1: a guarda da proporcao x marca da sobra no servidor).
-- O QUE FAZ (o FREIO, como o 180000_down): SO NEUTRALIZA a funcao do gatilho (fn_e1_proporcao_marca passa a so `RETURN NULL`). O gatilho trg_e1_proporcao_marca FICA ligado (chama so a funcao neutra: nada recusa).
-- NENHUMA trava de tabela (CREATE OR REPLACE FUNCTION so mexe no catalogo): instantaneo, qualquer hora, nao prende nem leitura nem escrita. NUNCA DROP TRIGGER aqui: o DROP TRIGGER em modelos toma
-- AccessExclusive na tabela mais quente e, onde o supautils esta carregado (producao e a copia), prende ainda ~23 tabelas de auth/storage/realtime ate o COMMIT - com 55P03 a neutralizacao voltaria junto e a
-- guarda seguiria ligada. O gatilho e a funcao somem no 20261231340000_e1_proporcao_marca_down_drop.sql (horario calmo). NADA a perder (nenhum dado, tabela ou coluna de negocio e tocado).
-- Idempotente: funcao ausente, neutra ou no DEPOIS -> neutra. Reaplicar a 20261231340000_e1_proporcao_marca religa (a guarda de dados confere as marcas antes).
-- Guarda: a funcao tem de estar ausente, NEUTRA ou no DEPOIS da ida e o gatilho (se existe) na definicao da ida; qualquer outro texto = P0001 e1prop_down, nada muda. Pos-condicao: funcao NEUTRA com a ACL/atributos da ida
-- e o gatilho (se existia) SEGUE vivo.
-- ORDEM (LIFO): vem DEPOIS do SITE e ANTES do 20261231330000_e1_replicar_vaga_com_dados_down (a 340000 e a ULTIMA do banco do Deploy A) e antes do 180000_down e do 175000_down (o 175000_down recusa com a funcao
-- ativa: ela cita `_e1_sobra_aceita`). Nao toca nada de auth/storage/realtime.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_e1_proporcao_marca()')));
  IF v IS NOT NULL AND v NOT IN ('a7cce61d564136d48b088889004cd8f9', '33c9ade76cf2189634f394f55a4ccff1') THEN
    RAISE EXCEPTION 'e1prop_down: public.fn_e1_proporcao_marca() com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
  END IF;
  SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') INTO v FROM pg_trigger t
   WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos') AND NOT t.tgisinternal;
  IF v IS NOT NULL AND v <> 'CREATE CONSTRAINT TRIGGER trg_e1_proporcao_marca AFTER UPDATE OF proporcoes ON modelos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.proporcoes IS DISTINCT FROM new.proporcoes)) EXECUTE FUNCTION fn_e1_proporcao_marca()' THEN
    RAISE EXCEPTION 'e1prop_down: gatilho trg_e1_proporcao_marca com definicao inesperada (%) - outra frente mexeu; desfaca-a antes', v USING ERRCODE = 'P0001';
  END IF;
  -- o gatilho NAO e tocado aqui: so anota se existia, para a pos-condicao provar que segue vivo
  PERFORM set_config('app.e1prop_gatilho_antes', (v IS NOT NULL)::text, true);
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_e1_proporcao_marca()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- NEUTRALIZADA pelo 20261231340000_e1_proporcao_marca_down: a guarda da proporcao x marca da sobra esta DESLIGADA (o gatilho trg_e1_proporcao_marca segue ligado e chama so isto; DROP TRIGGER vai no
  -- _down_drop, em horario calmo). Reaplicar a 20261231340000_e1_proporcao_marca religa (a guarda de dados confere as marcas antes).
  RETURN NULL;
END
$function$;

REVOKE ALL ON FUNCTION public.fn_e1_proporcao_marca() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_e1_proporcao_marca() TO service_role;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_e1_proporcao_marca()'))) IS DISTINCT FROM '33c9ade76cf2189634f394f55a4ccff1' THEN
    RAISE EXCEPTION 'e1prop_down: pos-condicao falhou (public.fn_e1_proporcao_marca() nao ficou neutra)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = to_regprocedure('public.fn_e1_proporcao_marca()')
       AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
       AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public']::text[] AND p.prorettype = 'trigger'::regtype
  ) THEN
    RAISE EXCEPTION 'e1prop_down: pos-condicao falhou (ACL/atributos de public.fn_e1_proporcao_marca())' USING ERRCODE = 'P0001';
  END IF;
  IF current_setting('app.e1prop_gatilho_antes', true) = 'true'
     AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname = 'trg_e1_proporcao_marca' AND t.tgrelid = to_regclass('public.modelos') AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'e1prop_down: pos-condicao falhou (o gatilho trg_e1_proporcao_marca tinha de seguir vivo)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
