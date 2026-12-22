-- DROP opcional de supabase/migrations/20261231950000_mural_adesivos_referencias.sql.
-- Rodar SO depois do 20261231950000_mural_adesivos_referencias_down.sql (as 12 funcoes no texto NEUTRO e a _auditoria_area no texto de ANTES) e com o SITE ja voltado, em HORARIO CALMO: o DROP TABLE toma AccessExclusive nas
-- tabelas apagadas e, por causa das FKs, tambem em tenants/colecoes/colecao_subcolecoes (toda checagem de RLS le essas tabelas) - transacao curtissima; lock_timeout 1500ms (55P03 = nada mudou, rodar de novo).
-- O DROP FUNCTION e o DROP TRIGGER so mexem no catalogo (e na tabela do gatilho).
-- Apaga os 2 gatilhos de unicidade (tirados mesmo quando as tabelas FICAM: a funcao deles cai) e as 12 funcoes. As 4 TABELAS (adesivos, fotos de referencia, arranjo e aparencia; NAO se reconstroem) SO caem com a
-- confirmacao explicita, no mesmo arquivo de comando:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_mural_adesivos_referencias = 'sim'" -f <este arquivo>      (a configuracao vale para a sessao; NAO use SET LOCAL fora de uma transacao)
-- sem ela as tabelas FICAM (NOTICE com a contagem de linhas) e reaplicar a ida as reaproveita. Idempotente. RECUSA enquanto alguma funcao de public (fora as 12 daqui) citar uma das 4 tabelas: plpgsql nao registra
-- dependencia, e o DROP deixaria essa funcao quebrando com 42P01. NAO apaga arquivo do bucket: as fotos subidas ficam la (quem as apaga e a tela, pelo `removidos` da RPC; apagar a tabela deixa os arquivos orfaos).
-- Exige a _auditoria_area no texto de ANTES (o inverso devolve): a tabela some, e a clausula `mural_` da ida ja foi desfeita. Ordem LIFO: ESTE arquivo vem ANTES do inverso da 940000 e DEPOIS dos da 960000/970000.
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
  IF to_regprocedure('public._auditoria_area(text)') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._auditoria_area(text)'))) <> 'e961103cf0f1f5c2ca0adcad6880dca4' THEN
    RAISE EXCEPTION 'mural_down_drop: public._auditoria_area nao esta no texto de antes - rode o 20261231950000_mural_adesivos_referencias_down antes' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_referencias_arranjo_unico()', 'fbf53949da60e679d1b77fa55d50cbd5'),
      ('public._mural_aparencia_unica()', '8e2a465c73d5c1600d6338c3110bf624'),
      ('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)', 'b9cfc569f4477991b1177cf627303650'),
      ('public._mural_excluir_adesivo_core(uuid,uuid)', '882bcd9b0d757bd381f17ed3f41402c4'),
      ('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)', '0e49b8f3187609a7c2b0b89bc30e9030'),
      ('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)', '2cff8e1bff407cae7996bf9140658a80'),
      ('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)', '3d8c5d2cce70ee3ec3dbe624f135b95b'),
      ('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)', '48621fb584a77dda6896666fa88cec94'),
      ('public.mural_excluir_adesivo(uuid)', '3aba9721438f0772423a55618a980dd7'),
      ('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)', '04110a928e1fa22a7b56a5987c62e868'),
      ('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)', 'a5b12eed818b796d631fba9d89e89059'),
      ('public.mural_limpar_aparencia(uuid,uuid,text,integer)', '93afe038dd466db660b7107a96aefd76')
    ) AS f(sig, neutro)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.neutro THEN
      RAISE EXCEPTION 'mural_down_drop: % nao esta no texto neutro (md5 %) - rode o 20261231950000_mural_adesivos_referencias_down antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.oid NOT IN (SELECT o FROM unnest(ARRAY[to_regprocedure('public._mural_referencias_arranjo_unico()'),
                                                  to_regprocedure('public._mural_aparencia_unica()'),
                                                  to_regprocedure('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)'),
                                                  to_regprocedure('public._mural_excluir_adesivo_core(uuid,uuid)'),
                                                  to_regprocedure('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)'),
                                                  to_regprocedure('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)'),
                                                  to_regprocedure('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)'),
                                                  to_regprocedure('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)'),
                                                  to_regprocedure('public.mural_excluir_adesivo(uuid)'),
                                                  to_regprocedure('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)'),
                                                  to_regprocedure('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)'),
                                                  to_regprocedure('public.mural_limpar_aparencia(uuid,uuid,text,integer)')]::oid[]) AS o WHERE o IS NOT NULL)
     AND p.prosrc ~ '\y(mural_adesivos|mural_referencias|mural_referencias_arranjo|mural_aparencia)\y';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'mural_down_drop: outras funcoes citam as tabelas do Mural (adesivos, referencias, arranjo ou aparencia): % - rode os inversos delas antes', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- os gatilhos ANTES das funcoes (o gatilho depende da funcao: DROP FUNCTION sem isto recusa)
DO $gat$
BEGIN
  IF to_regclass('public.mural_referencias_arranjo') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_mural_referencias_arranjo_unico ON public.mural_referencias_arranjo;
  END IF;
  IF to_regclass('public.mural_aparencia') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_mural_aparencia_unica ON public.mural_aparencia;
  END IF;
END
$gat$;

DROP FUNCTION IF EXISTS public.mural_salvar_adesivo(uuid, uuid, uuid, numeric, numeric, text, text, integer);
DROP FUNCTION IF EXISTS public.mural_excluir_adesivo(uuid);
DROP FUNCTION IF EXISTS public.mural_salvar_referencias(uuid, uuid, text[], text[], text[], uuid[], integer);
DROP FUNCTION IF EXISTS public.mural_salvar_aparencia(uuid, uuid, text, text, text, text, text, integer);
DROP FUNCTION IF EXISTS public.mural_limpar_aparencia(uuid, uuid, text, integer);
DROP FUNCTION IF EXISTS public._mural_salvar_adesivo_core(uuid, uuid, uuid, uuid, numeric, numeric, text, text, integer);
DROP FUNCTION IF EXISTS public._mural_excluir_adesivo_core(uuid, uuid);
DROP FUNCTION IF EXISTS public._mural_salvar_referencias_core(uuid, uuid, uuid, text[], text[], text[], uuid[], integer);
DROP FUNCTION IF EXISTS public._mural_salvar_aparencia_core(uuid, uuid, uuid, text, text, text, text, text, integer);
DROP FUNCTION IF EXISTS public._mural_limpar_aparencia_core(uuid, uuid, uuid, text, integer);
DROP FUNCTION IF EXISTS public._mural_referencias_arranjo_unico();
DROP FUNCTION IF EXISTS public._mural_aparencia_unica();

DO $tabelas$
DECLARE
  t text;
  n bigint;
BEGIN
  FOREACH t IN ARRAY ARRAY['mural_adesivos', 'mural_referencias', 'mural_referencias_arranjo', 'mural_aparencia'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      IF coalesce(current_setting('app.confirmo_apagar_mural_adesivos_referencias', true), '') = 'sim' THEN
        EXECUTE format('DROP TABLE public.%I', t);
      ELSE
        EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
        RAISE NOTICE 'mural_down_drop: public.% FICA (% linhas) - para apagar: defina app.confirmo_apagar_mural_adesivos_referencias = sim na mesma sessao', t, n;
      END IF;
    END IF;
  END LOOP;
END
$tabelas$;

DO $pos$
BEGIN
  IF to_regprocedure('public.mural_salvar_adesivo(uuid,uuid,uuid,numeric,numeric,text,text,integer)') IS NOT NULL OR to_regprocedure('public.mural_excluir_adesivo(uuid)') IS NOT NULL
     OR to_regprocedure('public.mural_salvar_referencias(uuid,uuid,text[],text[],text[],uuid[],integer)') IS NOT NULL
     OR to_regprocedure('public.mural_salvar_aparencia(uuid,uuid,text,text,text,text,text,integer)') IS NOT NULL OR to_regprocedure('public.mural_limpar_aparencia(uuid,uuid,text,integer)') IS NOT NULL
     OR to_regprocedure('public._mural_salvar_adesivo_core(uuid,uuid,uuid,uuid,numeric,numeric,text,text,integer)') IS NOT NULL OR to_regprocedure('public._mural_excluir_adesivo_core(uuid,uuid)') IS NOT NULL
     OR to_regprocedure('public._mural_salvar_referencias_core(uuid,uuid,uuid,text[],text[],text[],uuid[],integer)') IS NOT NULL
     OR to_regprocedure('public._mural_salvar_aparencia_core(uuid,uuid,uuid,text,text,text,text,text,integer)') IS NOT NULL OR to_regprocedure('public._mural_limpar_aparencia_core(uuid,uuid,uuid,text,integer)') IS NOT NULL
     OR to_regprocedure('public._mural_referencias_arranjo_unico()') IS NOT NULL OR to_regprocedure('public._mural_aparencia_unica()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname IN ('trg_mural_referencias_arranjo_unico', 'trg_mural_aparencia_unica'))
     OR (coalesce(current_setting('app.confirmo_apagar_mural_adesivos_referencias', true), '') = 'sim'
         AND (to_regclass('public.mural_adesivos') IS NOT NULL OR to_regclass('public.mural_referencias') IS NOT NULL
              OR to_regclass('public.mural_referencias_arranjo') IS NOT NULL OR to_regclass('public.mural_aparencia') IS NOT NULL)) THEN
    RAISE EXCEPTION 'mural_down_drop: pos-condicao falhou (funcao, gatilho ou tabela confirmada ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
