-- DROP opcional de supabase/migrations/20261231960000_mural_pedidos_troca.sql.
-- Rodar SO depois do 20261231960000_mural_pedidos_troca_down.sql (as 8 funcoes no texto NEUTRO) e com o SITE ja voltado, em HORARIO CALMO: o DROP TRIGGER em public.modelos toma AccessExclusive nela (leitura e escrita dos
-- cards esperam: fila de ate lock_timeout) e o DROP TABLE toma AccessExclusive em public.mural_pedidos_troca e, por causa das FKs, tambem em tenants/modelos/colecoes/colecao_subcolecoes (toda checagem de RLS le essas tabelas)
-- - transacao curtissima; lock_timeout 1500ms (55P03 = nada mudou, rodar de novo). O DROP FUNCTION so mexe no catalogo.
-- Apaga os 2 gatilhos (trg_mural_pedido_velho em modelos; trg_mural_pedido_unico na tabela, que e tirado mesmo quando a tabela FICA: a funcao dele cai) e as 8 funcoes. A TABELA public.mural_pedidos_troca (o historico dos
-- pedidos; NAO se reconstroi) SO cai com a confirmacao explicita, no mesmo arquivo de comando:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_mural_pedidos_troca = 'sim'" -f <este arquivo>      (a configuracao vale para a sessao; NAO use SET LOCAL fora de uma transacao)
-- sem ela a tabela FICA (NOTICE com a contagem de linhas) e reaplicar a ida a reaproveita. Idempotente. RECUSA enquanto alguma funcao de public (fora as 8 daqui) citar a tabela: plpgsql nao registra dependencia, e o DROP
-- deixaria essa funcao quebrando com 42P01. Ordem LIFO: ESTE arquivo vem ANTES dos inversos da 950000 (se viva) e da 940000 (o DROP do auxiliar da 940000 quebraria o decidir daqui enquanto ele estivesse vivo).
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
      ('public.fn_mural_pedido_unico()', 'de051cc41ced379f78cdd60311ae4b95'),
      ('public.fn_mural_pedido_velho()', '71884ed61b7d055992b715b798c827d7'),
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', '53dec68e22311abdcaa74b2fd65331eb'),
      ('public.mural_pedir_troca(uuid,uuid,uuid,text,text)', '39b2c6662c0505c3dfcd02f11445e6bd'),
      ('public._mural_cancelar_troca_core(uuid)', 'b094c856f2506ef065a67ad82437d52f'),
      ('public.mural_cancelar_troca(uuid)', '4add7b43dea4a695adf0951b3bce3a0d'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6c65ece66685e870020c79acb5e95aa1'),
      ('public.mural_decidir_troca(uuid,boolean,text)', '55b09b8bd226e1278881a20ccffde59b')
    ) AS f(sig, neutro)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.neutro THEN
      RAISE EXCEPTION 'mural_down_drop: % nao esta no texto neutro (md5 %) - rode o 20261231960000_mural_pedidos_troca_down antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.oid NOT IN (SELECT o FROM unnest(ARRAY[to_regprocedure('public.fn_mural_pedido_unico()'), to_regprocedure('public.fn_mural_pedido_velho()'),
                                                  to_regprocedure('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'), to_regprocedure('public.mural_pedir_troca(uuid,uuid,uuid,text,text)'),
                                                  to_regprocedure('public._mural_cancelar_troca_core(uuid)'), to_regprocedure('public.mural_cancelar_troca(uuid)'),
                                                  to_regprocedure('public._mural_decidir_troca_core(uuid,boolean,text)'), to_regprocedure('public.mural_decidir_troca(uuid,boolean,text)')]::oid[]) AS o WHERE o IS NOT NULL)
     AND p.prosrc ~ '\ymural_pedidos_troca\y';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'mural_down_drop: outras funcoes citam public.mural_pedidos_troca: % - rode os inversos delas antes', v USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- os gatilhos ANTES das funcoes (o gatilho depende da funcao: DROP FUNCTION sem isto recusa)
DO $gat$
BEGIN
  IF to_regclass('public.mural_pedidos_troca') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_mural_pedido_unico ON public.mural_pedidos_troca;
  END IF;
  DROP TRIGGER IF EXISTS trg_mural_pedido_velho ON public.modelos;
END
$gat$;

DROP FUNCTION IF EXISTS public.mural_pedir_troca(uuid, uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.mural_cancelar_troca(uuid);
DROP FUNCTION IF EXISTS public.mural_decidir_troca(uuid, boolean, text);
DROP FUNCTION IF EXISTS public._mural_pedir_troca_core(uuid, uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public._mural_cancelar_troca_core(uuid);
DROP FUNCTION IF EXISTS public._mural_decidir_troca_core(uuid, boolean, text);
DROP FUNCTION IF EXISTS public.fn_mural_pedido_unico();
DROP FUNCTION IF EXISTS public.fn_mural_pedido_velho();

DO $tabela$
DECLARE
  n bigint;
BEGIN
  IF to_regclass('public.mural_pedidos_troca') IS NULL THEN
    RETURN;
  END IF;
  IF coalesce(current_setting('app.confirmo_apagar_mural_pedidos_troca', true), '') = 'sim' THEN
    DROP TABLE public.mural_pedidos_troca;
  ELSE
    SELECT count(*) INTO n FROM public.mural_pedidos_troca;
    RAISE NOTICE 'mural_down_drop: public.mural_pedidos_troca FICA (% linhas) - para apagar: defina app.confirmo_apagar_mural_pedidos_troca = sim na mesma sessao', n;
  END IF;
END
$tabela$;

DO $pos$
BEGIN
  IF to_regprocedure('public.mural_pedir_troca(uuid,uuid,uuid,text,text)') IS NOT NULL OR to_regprocedure('public.mural_cancelar_troca(uuid)') IS NOT NULL
     OR to_regprocedure('public.mural_decidir_troca(uuid,boolean,text)') IS NOT NULL OR to_regprocedure('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)') IS NOT NULL
     OR to_regprocedure('public._mural_cancelar_troca_core(uuid)') IS NOT NULL OR to_regprocedure('public._mural_decidir_troca_core(uuid,boolean,text)') IS NOT NULL
     OR to_regprocedure('public.fn_mural_pedido_unico()') IS NOT NULL OR to_regprocedure('public.fn_mural_pedido_velho()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname IN ('trg_mural_pedido_unico', 'trg_mural_pedido_velho'))
     OR (coalesce(current_setting('app.confirmo_apagar_mural_pedidos_troca', true), '') = 'sim' AND to_regclass('public.mural_pedidos_troca') IS NOT NULL) THEN
    RAISE EXCEPTION 'mural_down_drop: pos-condicao falhou (funcao, gatilho ou tabela confirmada ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
