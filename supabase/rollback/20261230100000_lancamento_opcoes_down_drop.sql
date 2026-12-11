-- DROP opcional de supabase/migrations/20261230100000_lancamento_opcoes.sql - GERADO por .superpowers/sdd/2026-12-11-lancamentos-atributo/mig/gen.py.
-- Rodar SO depois do 20261230100000_lancamento_opcoes_down.sql (seed no texto de ANTES e RPCs neutras) e com o SITE ja voltado, em HORARIO CALMO:
-- o DROP TABLE toma AccessExclusive em public.lancamento_opcoes e, por causa da FK, tambem em public.tenants (toda checagem de RLS le tenants:
-- fila de ate lock_timeout) - transacao curtissima; lock_timeout 1500ms (55P03 = nada mudou, rodar de novo). O DROP FUNCTION so mexe no catalogo.
-- Apaga as 3 RPCs e as 2 auxiliares (_lancamento_*_core). A TABELA public.lancamento_opcoes (os nomes que as lojas configuraram; NAO se reconstroi)
-- SO cai com a confirmacao explicita na MESMA transacao:
--   SET LOCAL app.confirmo_apagar_lancamento_opcoes = 'sim';   (logo depois do BEGIN; ou PGOPTIONS)
-- sem ela a tabela FICA (NOTICE com a contagem de linhas). Idempotente. RECUSA enquanto alguma funcao de public (fora as 5 daqui) citar a tabela:
-- plpgsql nao registra dependencia, e o DROP deixaria reset_loja/_seed_tenant_defaults quebrando com 42P01 (por isso exige o _down antes).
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
      ('public.lancamento_opcao_salvar(uuid,text)', 'c356c9a89e5dd2acb14b5e98f8bf14ec'),
      ('public.lancamento_opcao_excluir(uuid)', '9fdd0e681e5d73ea7d9f52191c705779'),
      ('public.lancamento_opcoes_uso()', 'c6c4676fb346c9fc291f0ba4f453485e')
    ) AS f(sig, neutro)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.neutro THEN
      RAISE EXCEPTION 'lancamento_opcoes_down_drop: % nao esta no texto neutro (md5 %) - rode o 20261230100000_lancamento_opcoes_down antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.oid NOT IN (SELECT o FROM unnest(ARRAY[to_regprocedure('public.lancamento_opcao_salvar(uuid,text)'), to_regprocedure('public.lancamento_opcao_excluir(uuid)'),
                                                  to_regprocedure('public.lancamento_opcoes_uso()'), to_regprocedure('public._lancamento_uso_core(uuid)'),
                                                  to_regprocedure('public._lancamento_valores_core(uuid)')]::oid[]) AS o WHERE o IS NOT NULL)
     AND p.prosrc ~ '\ylancamento_opcoes\y';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'lancamento_opcoes_down_drop: outras funcoes citam public.lancamento_opcoes: % - rode o 20261230100000_lancamento_opcoes_down antes', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.lancamento_opcao_salvar(uuid, text);
DROP FUNCTION IF EXISTS public.lancamento_opcao_excluir(uuid);
DROP FUNCTION IF EXISTS public.lancamento_opcoes_uso();
DROP FUNCTION IF EXISTS public._lancamento_uso_core(uuid);
DROP FUNCTION IF EXISTS public._lancamento_valores_core(uuid);

DO $tabela$
DECLARE
  n bigint;
BEGIN
  IF to_regclass('public.lancamento_opcoes') IS NULL THEN
    RETURN;
  END IF;
  IF coalesce(current_setting('app.confirmo_apagar_lancamento_opcoes', true), '') = 'sim' THEN
    DROP TABLE public.lancamento_opcoes;
  ELSE
    SELECT count(*) INTO n FROM public.lancamento_opcoes;
    RAISE NOTICE 'lancamento_opcoes_down_drop: public.lancamento_opcoes FICA (% linhas) - para apagar: SET LOCAL app.confirmo_apagar_lancamento_opcoes = sim na mesma transacao', n;
  END IF;
END
$tabela$;

DO $pos$
BEGIN
  IF to_regprocedure('public.lancamento_opcao_salvar(uuid,text)') IS NOT NULL OR to_regprocedure('public.lancamento_opcao_excluir(uuid)') IS NOT NULL
     OR to_regprocedure('public.lancamento_opcoes_uso()') IS NOT NULL OR to_regprocedure('public._lancamento_uso_core(uuid)') IS NOT NULL
     OR to_regprocedure('public._lancamento_valores_core(uuid)') IS NOT NULL
     OR (coalesce(current_setting('app.confirmo_apagar_lancamento_opcoes', true), '') = 'sim' AND to_regclass('public.lancamento_opcoes') IS NOT NULL) THEN
    RAISE EXCEPTION 'lancamento_opcoes_down_drop: pos-condicao falhou (funcao ou tabela confirmada ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
