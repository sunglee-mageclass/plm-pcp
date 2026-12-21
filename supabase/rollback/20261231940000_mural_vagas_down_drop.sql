-- DROP opcional de supabase/migrations/20261231940000_mural_vagas.sql.
-- Rodar SO depois do 20261231940000_mural_vagas_down.sql (as 11 funcoes no texto NEUTRO) e com o SITE ja voltado, em HORARIO CALMO: o DROP TABLE toma AccessExclusive em public.mural_vagas e, por causa das FKs,
-- tambem em tenants/colecoes/colecao_subcolecoes/artigos (toda checagem de RLS le essas tabelas: fila de ate lock_timeout) - transacao curtissima; lock_timeout 1500ms (55P03 = nada mudou, rodar de novo).
-- O DROP FUNCTION so mexe no catalogo. Apaga as 5 RPCs, os 4 _core e o auxiliar _mural_data_lancamento. A TABELA public.mural_vagas (as vagas que a equipe abriu; NAO se reconstroi) SO cai com a confirmacao
-- explicita, no mesmo arquivo de comando:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_mural_vagas = 'sim'" -f <este arquivo>      (a configuracao vale para a sessao; NAO use SET LOCAL fora de uma transacao)
-- sem ela a tabela FICA (NOTICE com a contagem de linhas). Idempotente. RECUSA enquanto alguma funcao de public (fora as 11 daqui) citar a tabela: plpgsql nao registra dependencia, e o DROP deixaria essa
-- funcao quebrando com 42P01 (por isso exige os inversos de 950000 e 960000, se vivos, antes). Os inversos de 950000 e 960000 vem ANTES (LIFO).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_data_lancamento(uuid,uuid,text)', 'fe1fe681acb4239b4c7ebf4f5f4b2e1f'),
      ('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)', '2938f6f5eba7166554d8a99e58934551'),
      ('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)', '0c52cfee361b3433594d9dea5ac0b73b'),
      ('public._mural_excluir_vaga_core(uuid)', 'c6febcf845a100d4375dc6da0797b940'),
      ('public.mural_excluir_vaga(uuid)', '3ffc97e32b6975fe1c6ab896623d27a8'),
      ('public._mural_vagas_plano_core(uuid,uuid)', 'd95bcfd3f8374e32a73853be7752c993'),
      ('public.mural_vagas_plano(uuid,uuid)', 'd97b94695afa14f61375ac6efb15ca48'),
      ('public._mural_vaga_virar_card_core(uuid,uuid)', 'c0cfebd548b13868cfd1f755fe1f9194'),
      ('public.mural_vaga_virar_card(uuid,uuid)', '6e33540a51fa5adfd1e135b2e583bb34'),
      ('public._mural_vaga_concluir_core(uuid,uuid)', 'e1a12cb40c5e994a1d2265078e43dd39'),
      ('public.mural_vaga_concluir(uuid,uuid)', 'de2a88c4a7d8b37ded7d5725e02256f9')
    ) AS f(sig, neutro)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.neutro THEN
      RAISE EXCEPTION 'mural_down_drop: % nao esta no texto neutro (md5 %) - rode o 20261231940000_mural_vagas_down antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.oid NOT IN (SELECT o FROM unnest(ARRAY[to_regprocedure('public._mural_data_lancamento(uuid,uuid,text)'), to_regprocedure('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)'),
                                                  to_regprocedure('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)'), to_regprocedure('public._mural_excluir_vaga_core(uuid)'),
                                                  to_regprocedure('public.mural_excluir_vaga(uuid)'), to_regprocedure('public._mural_vagas_plano_core(uuid,uuid)'),
                                                  to_regprocedure('public.mural_vagas_plano(uuid,uuid)'), to_regprocedure('public._mural_vaga_virar_card_core(uuid,uuid)'),
                                                  to_regprocedure('public.mural_vaga_virar_card(uuid,uuid)'), to_regprocedure('public._mural_vaga_concluir_core(uuid,uuid)'),
                                                  to_regprocedure('public.mural_vaga_concluir(uuid,uuid)')]::oid[]) AS o WHERE o IS NOT NULL)
     AND p.prosrc ~ '\ymural_vagas\y';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'mural_down_drop: outras funcoes citam public.mural_vagas: % - rode os inversos delas antes', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.mural_criar_vaga(uuid, uuid, text, text, uuid, text);
DROP FUNCTION IF EXISTS public.mural_excluir_vaga(uuid);
DROP FUNCTION IF EXISTS public.mural_vagas_plano(uuid, uuid);
DROP FUNCTION IF EXISTS public.mural_vaga_virar_card(uuid, uuid);
DROP FUNCTION IF EXISTS public.mural_vaga_concluir(uuid, uuid);
DROP FUNCTION IF EXISTS public._mural_criar_vaga_core(uuid, uuid, text, text, uuid, text);
DROP FUNCTION IF EXISTS public._mural_excluir_vaga_core(uuid);
DROP FUNCTION IF EXISTS public._mural_vagas_plano_core(uuid, uuid);
DROP FUNCTION IF EXISTS public._mural_vaga_virar_card_core(uuid, uuid);
DROP FUNCTION IF EXISTS public._mural_vaga_concluir_core(uuid, uuid);
DROP FUNCTION IF EXISTS public._mural_data_lancamento(uuid, uuid, text);

DO $tabela$
DECLARE
  n bigint;
BEGIN
  IF to_regclass('public.mural_vagas') IS NULL THEN
    RETURN;
  END IF;
  IF coalesce(current_setting('app.confirmo_apagar_mural_vagas', true), '') = 'sim' THEN
    DROP TABLE public.mural_vagas;
  ELSE
    SELECT count(*) INTO n FROM public.mural_vagas;
    RAISE NOTICE 'mural_down_drop: public.mural_vagas FICA (% linhas) - para apagar: defina app.confirmo_apagar_mural_vagas = sim na mesma sessao', n;
  END IF;
END
$tabela$;

DO $pos$
BEGIN
  IF to_regprocedure('public.mural_criar_vaga(uuid,uuid,text,text,uuid,text)') IS NOT NULL OR to_regprocedure('public.mural_excluir_vaga(uuid)') IS NOT NULL
     OR to_regprocedure('public.mural_vagas_plano(uuid,uuid)') IS NOT NULL OR to_regprocedure('public.mural_vaga_virar_card(uuid,uuid)') IS NOT NULL
     OR to_regprocedure('public.mural_vaga_concluir(uuid,uuid)') IS NOT NULL OR to_regprocedure('public._mural_criar_vaga_core(uuid,uuid,text,text,uuid,text)') IS NOT NULL
     OR to_regprocedure('public._mural_excluir_vaga_core(uuid)') IS NOT NULL OR to_regprocedure('public._mural_vagas_plano_core(uuid,uuid)') IS NOT NULL
     OR to_regprocedure('public._mural_vaga_virar_card_core(uuid,uuid)') IS NOT NULL OR to_regprocedure('public._mural_vaga_concluir_core(uuid,uuid)') IS NOT NULL
     OR to_regprocedure('public._mural_data_lancamento(uuid,uuid,text)') IS NOT NULL
     OR (coalesce(current_setting('app.confirmo_apagar_mural_vagas', true), '') = 'sim' AND to_regclass('public.mural_vagas') IS NOT NULL) THEN
    RAISE EXCEPTION 'mural_down_drop: pos-condicao falhou (funcao ou tabela confirmada ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
