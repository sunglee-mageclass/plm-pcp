-- Inverso de 20261229130000_ncm_replicar_so_valido.sql: devolve o texto de ANTES (`o.ncm` cru) em _replicar_cards_plan_tecido_core. So catalogo.
-- GUARDA md5(pg_get_functiondef): so roda sobre o DEPOIS da ida (243e4d913b2908d95159b509c88b6f84); ja no ANTES (2f2669cf7136c15038950ac1c1161637) = no-op;
-- qualquer outro texto = outra frente mexeu na funcao = RECUSA (nada muda). O resultado tem de ser exatamente o ANTES (pos-condicao).
-- LIFO: roda ANTES dos inversos de frentes anteriores que fixam o md5 de _replicar_cards_plan_tecido_core (20261018100000_down, 20261014100000_down,
-- 20261005100000_down, 20260930180000_down) e antes de reaplicar as idas 20261018100000/20261019300000 (a guarda delas exige o 2f2669cf).
-- Com o gatilho trg_ncm_digitos vivo, voltar ao `o.ncm` cru faz o Replicar de um card com NCM que nao fecha 8 numeros dar `ncm_invalido` e abortar o lote.
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $ncm_replicar_down$
DECLARE
  c_antes  constant text := '2f2669cf7136c15038950ac1c1161637';
  c_depois constant text := '243e4d913b2908d95159b509c88b6f84';
  c_velho  constant text := $q$NULL, o.ncm, NULL, o.tamanho_tipo$q$;
  c_novo   constant text := $q$NULL, CASE WHEN regexp_replace(o.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$' THEN regexp_replace(o.ncm, '[^0-9]', '', 'g') END, NULL, o.tamanho_tipo$q$;
  v_oid oid := to_regprocedure('public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer)');
  v_def text;
  v_md5 text;
  v_n int;
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'ncm_replicar_down: public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer) nao existe' USING ERRCODE = 'P0001';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  v_md5 := md5(v_def);
  IF v_md5 = c_antes THEN
    RAISE NOTICE 'ncm_replicar_down: _replicar_cards_plan_tecido_core ja esta no ANTES - nada a fazer';
    RETURN;
  END IF;
  IF v_md5 <> c_depois THEN
    RAISE EXCEPTION 'ncm_replicar_down: _replicar_cards_plan_tecido_core com texto inesperado (md5 %; esperado % ou %) - outra frente mexeu; PARE', v_md5, c_depois, c_antes
      USING ERRCODE = 'P0001';
  END IF;
  v_n := (length(v_def) - length(replace(v_def, c_novo, ''))) / length(c_novo);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'ncm_replicar_down: o trecho do NCM aparece % vez(es) no texto vivo (esperado 1)', v_n USING ERRCODE = 'P0001';
  END IF;
  EXECUTE replace(v_def, c_novo, c_velho);
  IF md5(pg_get_functiondef(v_oid)) <> c_antes THEN
    RAISE EXCEPTION 'ncm_replicar_down: pos-condicao - o texto resultante nao tem o md5 ANTES esperado' USING ERRCODE = 'P0001';
  END IF;
END
$ncm_replicar_down$;

COMMIT;
