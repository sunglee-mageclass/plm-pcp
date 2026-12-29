-- DROP opcional da 20261231999930 (recebimento confirmado trava as etapas anteriores): apaga os 4 gatilhos (trg_zz_exp_trava_servico, trg_zz_exp_trava_origem, trg_zz_exp_trava_devolucao, trg_zz_exp_trava_modelo_etiquetas)
-- e as 9 funcoes (_exp_recebimento_confirmado_origem, _exp_recebimento_confirmado, _exp_trava_exigir, _exp_pre_finalizado, _exp_explosao_retrato, fn_exp_trava_servico, fn_exp_trava_origem, fn_exp_trava_devolucao, fn_exp_trava_modelo_etiquetas).
-- Nao apaga dado nenhum (so gatilhos e funcoes), mas o DROP TRIGGER pega ACCESS EXCLUSIVE em producao_terceirizados, em modelos e em modelo_etiquetas ate o COMMIT (bloqueia ate leitura enquanto espera; a previa usa
-- estas tabelas): HORARIO CALMO. lock_timeout 1500ms: 55P03/40P01 = nada mudou, rode de novo.
-- Rode SO depois de 20261231999930_exp_trava_etapas_anteriores_down.sql (as 5 neutralizaveis no texto NEUTRO e as 7 redefinidas no texto de ANTES, sem citar nenhuma das 9). O kit nunca roda este arquivo.
-- Exige confirmacao na mesma sessao (o arquivo tem BEGIN proprio: SET LOCAL antes NAO vale):
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_exp_trava='sim'" -f supabase/rollback/20261231999930_exp_trava_etapas_anteriores_down_drop.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  n text;
  g record;
BEGIN
  IF coalesce(current_setting('app.confirmo_apagar_exp_trava', true), '') <> 'sim' THEN
    RAISE EXCEPTION 'exptrava999930_down_drop: confirme na mesma sessao: psql -c "SET app.confirmo_apagar_exp_trava=''sim''" -f <arquivo>' USING ERRCODE = 'P0001';
  END IF;
  -- as 5 neutralizaveis no NEUTRO (o _down feito)
  FOR g IN SELECT * FROM (VALUES
      ('public.fn_exp_trava_servico()', '8691626bedca81cf94f26edf42fb9092'),
      ('public.fn_exp_trava_origem()', '390b298625c9051c7cac20cdb6b81747'),
      ('public.fn_exp_trava_devolucao()', '873153c64011cceee12e2af91af18cf9'),
      ('public._exp_trava_exigir(uuid)', '0494e9904fbcca6ffcb07497d0b65d9b'),
      ('public.fn_exp_trava_modelo_etiquetas()', '5556c47548ddb903a69ee9ed1f296cc6')
    ) AS t(sig, neutro) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(g.sig))) IS DISTINCT FROM g.neutro THEN
      RAISE EXCEPTION 'exptrava999930_down_drop: rode o _down antes (% ainda nao esta no texto neutro)', g.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 4 auxiliares no DEPOIS (outro texto = outra frente mexeu)
  FOR g IN SELECT * FROM (VALUES
      ('public._exp_recebimento_confirmado_origem(uuid,text)', '58beddd1940403be95449d803ea38e4c'),
      ('public._exp_recebimento_confirmado(uuid)', '65ab9d9c61926309322768c8827fb248'),
      ('public._exp_pre_finalizado(uuid)', 'a4aa46ed1655062c1d5357ce7a7f3939'),
      ('public._exp_explosao_retrato(uuid)', '085e667ea022ba1f8eba489db2ad778f')
    ) AS t(sig, depois) LOOP
    IF to_regprocedure(g.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(g.sig))) IS DISTINCT FROM g.depois THEN
      RAISE EXCEPTION 'exptrava999930_down_drop: % com texto inesperado - outra frente mexeu (nada foi mudado)', g.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- nenhuma outra funcao pode ainda citar uma das 9 (as 9 citam umas as outras, inertes: ficam de fora da varredura)
  SELECT string_agg(p.proname, ', ' ORDER BY p.proname) INTO n
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
     AND p.proname NOT IN ('fn_exp_trava_servico', 'fn_exp_trava_origem', 'fn_exp_trava_devolucao', 'fn_exp_trava_modelo_etiquetas', '_exp_trava_exigir', '_exp_recebimento_confirmado_origem', '_exp_recebimento_confirmado', '_exp_pre_finalizado', '_exp_explosao_retrato')
     AND p.prosrc ~ '\y(fn_exp_trava_servico|fn_exp_trava_origem|fn_exp_trava_devolucao|fn_exp_trava_modelo_etiquetas|_exp_trava_exigir|_exp_recebimento_confirmado_origem|_exp_recebimento_confirmado|_exp_pre_finalizado|_exp_explosao_retrato)\y';
  IF n IS NOT NULL THEN
    RAISE EXCEPTION 'exptrava999930_down_drop: outras funcoes ainda citam as da 999930 (%) - rode os inversos delas antes', n USING ERRCODE = 'P0001';
  END IF;
  -- so apaga gatilho que e DESTA frente (mesmo nome e mesma funcao); de outra frente, para
  FOR g IN SELECT * FROM (VALUES
      ('trg_zz_exp_trava_servico', 'producao_terceirizados', 'fn_exp_trava_servico'),
      ('trg_zz_exp_trava_origem', 'modelos', 'fn_exp_trava_origem'),
      ('trg_zz_exp_trava_devolucao', 'modelos', 'fn_exp_trava_devolucao'),
      ('trg_zz_exp_trava_modelo_etiquetas', 'modelo_etiquetas', 'fn_exp_trava_modelo_etiquetas')
    ) AS t(nome, tabela, funcao) LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tabela) AND t.tgname = g.nome AND NOT t.tgisinternal
                  AND t.tgfoid IS DISTINCT FROM to_regprocedure('public.' || g.funcao || '()')) THEN
      RAISE EXCEPTION 'exptrava999930_down_drop: o gatilho % de % chama outra funcao - outra frente mexeu (nada foi mudado)', g.nome, g.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP TRIGGER IF EXISTS trg_zz_exp_trava_servico ON public.producao_terceirizados;
DROP TRIGGER IF EXISTS trg_zz_exp_trava_origem ON public.modelos;
DROP TRIGGER IF EXISTS trg_zz_exp_trava_devolucao ON public.modelos;
DROP TRIGGER IF EXISTS trg_zz_exp_trava_modelo_etiquetas ON public.modelo_etiquetas;
DROP FUNCTION IF EXISTS public.fn_exp_trava_servico();
DROP FUNCTION IF EXISTS public.fn_exp_trava_origem();
DROP FUNCTION IF EXISTS public.fn_exp_trava_devolucao();
DROP FUNCTION IF EXISTS public.fn_exp_trava_modelo_etiquetas();
DROP FUNCTION IF EXISTS public._exp_trava_exigir(uuid);
DROP FUNCTION IF EXISTS public._exp_recebimento_confirmado_origem(uuid,text);
DROP FUNCTION IF EXISTS public._exp_recebimento_confirmado(uuid);
DROP FUNCTION IF EXISTS public._exp_pre_finalizado(uuid);
DROP FUNCTION IF EXISTS public._exp_explosao_retrato(uuid);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('fn_exp_trava_servico', 'fn_exp_trava_origem', 'fn_exp_trava_devolucao', 'fn_exp_trava_modelo_etiquetas', '_exp_trava_exigir', '_exp_recebimento_confirmado_origem', '_exp_recebimento_confirmado', '_exp_pre_finalizado', '_exp_explosao_retrato'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgname IN ('trg_zz_exp_trava_servico', 'trg_zz_exp_trava_origem', 'trg_zz_exp_trava_devolucao', 'trg_zz_exp_trava_modelo_etiquetas') AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'exptrava999930_down_drop: pos-condicao falhou (funcao ou gatilho ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
