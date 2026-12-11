-- Inverso de 20261229120000_ncm_exemplo_api.sql: devolve o texto de ANTES ('ncm', '6109.10.00') em _integracao_exemplo. So catalogo.
-- GUARDA md5(pg_get_functiondef): so roda sobre o DEPOIS da ida (31cfcae703023ea37125fec08a712280); ja no ANTES (cc50096bc74e356b18d901315ffbf288) = no-op;
-- qualquer outro texto = outra frente mexeu na funcao = RECUSA (nada muda). O resultado tem de ser exatamente o ANTES (pos-condicao).
-- LIFO: roda ANTES dos inversos de frentes anteriores que fixam o md5 de _integracao_exemplo.
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $ncm_exemplo_down$
DECLARE
  c_antes  constant text := 'cc50096bc74e356b18d901315ffbf288';
  c_depois constant text := '31cfcae703023ea37125fec08a712280';
  c_velho  constant text := $q$'ncm', '6109.10.00'$q$;
  c_novo   constant text := $q$'ncm', '61091000'$q$;
  v_oid oid := to_regprocedure('public._integracao_exemplo(text[],integer)');
  v_def text;
  v_md5 text;
  v_n int;
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'ncm_exemplo_api_down: public._integracao_exemplo(text[],integer) nao existe' USING ERRCODE = 'P0001';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  v_md5 := md5(v_def);
  IF v_md5 = c_antes THEN
    RAISE NOTICE 'ncm_exemplo_api_down: _integracao_exemplo ja esta no ANTES - nada a fazer';
    RETURN;
  END IF;
  IF v_md5 <> c_depois THEN
    RAISE EXCEPTION 'ncm_exemplo_api_down: _integracao_exemplo com texto inesperado (md5 %; esperado % ou %) - outra frente mexeu; PARE', v_md5, c_depois, c_antes
      USING ERRCODE = 'P0001';
  END IF;
  v_n := (length(v_def) - length(replace(v_def, c_novo, ''))) / length(c_novo);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'ncm_exemplo_api_down: o literal % aparece % vez(es) no texto vivo (esperado 1)', c_novo, v_n USING ERRCODE = 'P0001';
  END IF;
  EXECUTE replace(v_def, c_novo, c_velho);
  IF md5(pg_get_functiondef(v_oid)) <> c_antes THEN
    RAISE EXCEPTION 'ncm_exemplo_api_down: pos-condicao - o texto resultante nao tem o md5 ANTES esperado' USING ERRCODE = 'P0001';
  END IF;
END
$ncm_exemplo_down$;

COMMIT;
