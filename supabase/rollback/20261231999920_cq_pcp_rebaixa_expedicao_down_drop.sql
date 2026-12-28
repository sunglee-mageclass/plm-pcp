-- DROP opcional da 20261231999920 (CQ do PCP, Expedicao desfeita): apaga os 5 gatilhos (trg_rebaixa_cq_pcp, _del, _cad, _serv_ins, _serv_upd) e public.fn_rebaixa_cq_pcp().
-- Nao apaga dado nenhum (so gatilhos e a funcao), mas o DROP TRIGGER pega ACCESS EXCLUSIVE em controle_qualidade, cad e producao_terceirizados ate o COMMIT (bloqueia ate leitura
-- enquanto espera; a previa usa estas tabelas): HORARIO CALMO. lock_timeout 1500ms: 55P03/40P01 = nada mudou, rode de novo.
-- Rode SO depois de 20261231999920_cq_pcp_rebaixa_expedicao_down.sql (a funcao no texto NEUTRO); antes do _down_drop da 999900. O kit nunca roda este arquivo.
-- Exige confirmacao na mesma sessao (o arquivo tem BEGIN proprio: SET LOCAL antes NAO vale):
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_cq_pcp_rebaixa='sim'" -f supabase/rollback/20261231999920_cq_pcp_rebaixa_expedicao_down_drop.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  n text;
  g record;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_cq_pcp_rebaixa', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'cqpcp999920_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_cq_pcp_rebaixa=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_rebaixa_cq_pcp()') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public.fn_rebaixa_cq_pcp()'))) IS DISTINCT FROM 'a781e5ec49435577d61dac26d00c3e14' THEN
    RAISE EXCEPTION 'cqpcp999920_down_drop: rode o _down antes (public.fn_rebaixa_cq_pcp() ainda nao esta no texto neutro)' USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname <> 'fn_rebaixa_cq_pcp'
     AND p.prosrc ~ '\yfn_rebaixa_cq_pcp\y';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'cqpcp999920_down_drop: outras funcoes ainda citam fn_rebaixa_cq_pcp (%) - rode os inversos delas antes', n USING ERRCODE = 'P0001';
  END IF;
  -- so apaga gatilho que e DESTA frente (mesmo nome e mesma funcao); de outra frente, para
  FOR g IN SELECT * FROM (VALUES
      ('trg_rebaixa_cq_pcp', 'controle_qualidade'),
      ('trg_rebaixa_cq_pcp_del', 'controle_qualidade'),
      ('trg_rebaixa_cq_pcp_cad', 'cad'),
      ('trg_rebaixa_cq_pcp_serv_ins', 'producao_terceirizados'),
      ('trg_rebaixa_cq_pcp_serv_upd', 'producao_terceirizados')
    ) AS t(nome, tabela) LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tabela) AND t.tgname = g.nome AND NOT t.tgisinternal AND t.tgfoid IS DISTINCT FROM to_regprocedure('public.fn_rebaixa_cq_pcp()')) THEN
      RAISE EXCEPTION 'cqpcp999920_down_drop: o gatilho % de % chama outra funcao - outra frente mexeu (nada foi mudado)', g.nome, g.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_rebaixa_cq_pcp ON public.controle_qualidade;
DROP TRIGGER IF EXISTS trg_rebaixa_cq_pcp_del ON public.controle_qualidade;
DROP TRIGGER IF EXISTS trg_rebaixa_cq_pcp_cad ON public.cad;
DROP TRIGGER IF EXISTS trg_rebaixa_cq_pcp_serv_ins ON public.producao_terceirizados;
DROP TRIGGER IF EXISTS trg_rebaixa_cq_pcp_serv_upd ON public.producao_terceirizados;
DROP FUNCTION IF EXISTS public.fn_rebaixa_cq_pcp();

DO $pos$
BEGIN
  IF to_regprocedure('public.fn_rebaixa_cq_pcp()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname IN ('trg_rebaixa_cq_pcp', 'trg_rebaixa_cq_pcp_del', 'trg_rebaixa_cq_pcp_cad', 'trg_rebaixa_cq_pcp_serv_ins', 'trg_rebaixa_cq_pcp_serv_upd') AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'cqpcp999920_down_drop: pos-condicao falhou (funcao ou gatilho ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
