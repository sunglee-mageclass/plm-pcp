-- NCM so com 8 numeros (T1, parte 3/3) - EXEMPLO DA API (modo teste) passa a mostrar o NCM so com numeros.
-- _integracao_exemplo (os produtos FICTICIOS do "modo teste" da API/tela Integracao) devolvia 'ncm' = "6109.10.00": o ERP que testa a
-- integracao com esse exemplo veria um NCM com ponto, que o sistema nao grava mais. UMA troca de texto, so no literal:
--     'ncm', '6109.10.00'   ->   'ncm', '61091000'
-- Nada mais muda na funcao (SECURITY INVOKER, search_path=public e a ACL {postgres, service_role} ficam como estao). So catalogo
-- (CREATE OR REPLACE FUNCTION): sem DDL de tabela, sem trava, sem dado alterado. Inverso: supabase/rollback/20261229120000_ncm_exemplo_api_down.sql.
--
-- GUARDA md5(pg_get_functiondef): a troca e feita sobre o texto VIVO (pg_get_functiondef) e so roda se a funcao viva for EXATAMENTE a publicada
-- pela 20261220100000_integracao_tecav (ANTES cc50096bc74e356b18d901315ffbf288, o DEPOIS daquela migration); o literal tem de aparecer
-- 1 unica vez; e o texto resultante tem de ter o md5 DEPOIS esperado (pos-condicao). Funcao ja no DEPOIS = no-op (idempotente). Qualquer outro
-- md5 = producao divergiu da copia = RECUSA e nada muda (PARE e releia o texto vivo antes de regerar). Banco ANTES do site.
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $ncm_exemplo$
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
    RAISE EXCEPTION 'ncm_exemplo_api: public._integracao_exemplo(text[],integer) nao existe' USING ERRCODE = 'P0001';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  v_md5 := md5(v_def);
  IF v_md5 = c_depois THEN
    RAISE NOTICE 'ncm_exemplo_api: _integracao_exemplo ja esta no DEPOIS - nada a fazer';
    RETURN;
  END IF;
  IF v_md5 <> c_antes THEN
    RAISE EXCEPTION 'ncm_exemplo_api: _integracao_exemplo com texto inesperado (md5 %; esperado % ou %) - producao divergiu; PARE e releia o texto vivo', v_md5, c_antes, c_depois
      USING ERRCODE = 'P0001';
  END IF;
  v_n := (length(v_def) - length(replace(v_def, c_velho, ''))) / length(c_velho);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'ncm_exemplo_api: o literal % aparece % vez(es) no texto vivo (esperado 1)', c_velho, v_n USING ERRCODE = 'P0001';
  END IF;
  EXECUTE replace(v_def, c_velho, c_novo);
  IF md5(pg_get_functiondef(v_oid)) <> c_depois THEN
    RAISE EXCEPTION 'ncm_exemplo_api: pos-condicao - o texto resultante nao tem o md5 DEPOIS esperado' USING ERRCODE = 'P0001';
  END IF;
END
$ncm_exemplo$;

COMMIT;
