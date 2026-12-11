-- NCM so com 8 numeros (T1, parte 4/4) - REPLICAR (Plan. Tecido) copia o NCM so se for valido; nunca derruba o lote.
-- _replicar_cards_plan_tecido_core cria a nova versao de um card copiando o NCM do original CRU (`o.ncm`). Com o gatilho trg_ncm_digitos
-- (20261229100000) um NCM que nao fecha 8 numeros (ex.: '111111', legado que a limpeza 20261229110000 deixou - ou o de produto
-- Integravel/Integrado travado) faria o INSERT da copia dar `ncm_invalido` e ABORTAR o lote inteiro de replicacao. UMA troca de texto,
-- so no valor do NCM no INSERT (a posicao da coluna, antes de tamanho_tipo):
--     NULL, o.ncm, NULL, o.tamanho_tipo
--  -> NULL, CASE WHEN regexp_replace(o.ncm, '[^0-9]', '', 'g') ~ '^[0-9]{8}$' THEN regexp_replace(o.ncm, '[^0-9]', '', 'g') END, NULL, o.tamanho_tipo
-- Efeito: '6104.4300' copia '61044300'; '61044300' copia igual; '111111' / '' / NULL copia NULL (a copia nasce sem NCM e a pessoa preenche; o
-- original NAO muda). Nada mais muda na funcao (SECURITY DEFINER, search_path=public e a ACL {postgres, service_role} ficam como estao).
-- So catalogo (CREATE OR REPLACE FUNCTION): sem DDL de tabela, sem trava, sem dado alterado. Inverso: supabase/rollback/20261229130000_ncm_replicar_so_valido_down.sql.
-- (Duplicar no FRONT e a Task 2 da frente; aqui e so o caminho do banco.)
--
-- GUARDA md5(pg_get_functiondef): a troca e feita sobre o texto VIVO (pg_get_functiondef) e so roda se a funcao viva for EXATAMENTE a publicada
-- pela 20261018100000_preco_titulo_versao_anterior (ANTES 2f2669cf7136c15038950ac1c1161637, o DEPOIS daquela migration); o trecho tem de
-- aparecer 1 unica vez; e o texto resultante tem de ter o md5 DEPOIS esperado (pos-condicao). Funcao ja no DEPOIS = no-op (idempotente).
-- Qualquer outro md5 = producao divergiu da copia = RECUSA e nada muda (PARE e releia o texto vivo antes de regerar). Banco ANTES do site.
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $ncm_replicar$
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
    RAISE EXCEPTION 'ncm_replicar: public._replicar_cards_plan_tecido_core(uuid,uuid,uuid,uuid[],integer) nao existe' USING ERRCODE = 'P0001';
  END IF;
  v_def := pg_get_functiondef(v_oid);
  v_md5 := md5(v_def);
  IF v_md5 = c_depois THEN
    RAISE NOTICE 'ncm_replicar: _replicar_cards_plan_tecido_core ja esta no DEPOIS - nada a fazer';
    RETURN;
  END IF;
  IF v_md5 <> c_antes THEN
    RAISE EXCEPTION 'ncm_replicar: _replicar_cards_plan_tecido_core com texto inesperado (md5 %; esperado % ou %) - producao divergiu; PARE e releia o texto vivo', v_md5, c_antes, c_depois
      USING ERRCODE = 'P0001';
  END IF;
  v_n := (length(v_def) - length(replace(v_def, c_velho, ''))) / length(c_velho);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'ncm_replicar: o trecho do NCM aparece % vez(es) no texto vivo (esperado 1)', v_n USING ERRCODE = 'P0001';
  END IF;
  EXECUTE replace(v_def, c_velho, c_novo);
  IF md5(pg_get_functiondef(v_oid)) <> c_depois THEN
    RAISE EXCEPTION 'ncm_replicar: pos-condicao - o texto resultante nao tem o md5 DEPOIS esperado' USING ERRCODE = 'P0001';
  END IF;
END
$ncm_replicar$;

COMMIT;
