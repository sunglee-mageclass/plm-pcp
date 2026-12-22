-- DROP opcional de supabase/migrations/20261231970000_mural_troca_resultado_visto.sql.
-- Rodar SO depois do 20261231970000_mural_troca_resultado_visto_down.sql (as 3 funcoes no texto NEUTRO) e com o SITE ja voltado, em HORARIO CALMO. TRAVAS: o ALTER TABLE ... DROP COLUMN e o DROP INDEX tomam AccessExclusive em
-- public.mural_pedidos_troca (so o Mural a usa; ler ou escrever nela espera ate o COMMIT) - e a trava ESPERADA desses comandos, NAO medida (a medicao por pg_locks, numa txn revertida, nao a distingue: a ida da mesma txn ja a segurava);
-- MEDIDO na copia: nenhum desses dois, nem o DROP FUNCTION (so catalogo), toma trava em OUTRA tabela; so o DROP TRIGGER prende ~23 tabelas de auth/storage/realtime (AccessExclusive, hook supautils: login/upload/Realtime esperam) ate
-- o COMMIT, por isso e o ULTIMO comando de trava (a janela e so o resto do arquivo: 3 DROP FUNCTION de catalogo e a pos-condicao). Transacao curtissima; lock_timeout 1500ms (55P03 ou 40P01 = nada mudou, rodar de novo).
-- Apaga o gatilho trg_mural_pedido_confirma_anterior, as 3 funcoes, o indice parcial e as 3 COLUNAS (visto_em, visto_por, visto_por_nome). A tabela, os pedidos e a 960000 inteira NAO sao tocados.
-- APAGAR AS COLUNAS PERDE quem confirmou cada resultado e quando: se ALGUMA linha tem visto_em, visto_por ou visto_por_nome preenchido, este arquivo RECUSA (tudo ou nada: nao apaga nem o gatilho) ate haver a confirmacao
-- explicita, no mesmo arquivo de comando:
--   psql -v ON_ERROR_STOP=1 -c "SET app.confirmo_apagar_mural_troca_visto = 'sim'" -f <este arquivo>      (a configuracao vale para a sessao; NAO use SET LOCAL fora de uma transacao)
-- Sem nenhum dado nas colunas elas caem sem a confirmacao (nada se perde). Idempotente (roda de novo sem erro depois de aplicado). RECUSA enquanto alguma funcao de public (fora as 3 daqui) citar a tabela dos pedidos
-- E uma das colunas novas: plpgsql nao registra dependencia, e o DROP deixaria essa funcao quebrando com 42703.
-- Ordem LIFO: ESTE arquivo vem ANTES do inverso da 960000, do da 950000 (se viva) e do da 940000. O _down_drop da 960000 recusa enquanto as funcoes daqui estiverem VIVAS (texto DEPOIS: elas citam a tabela dos pedidos); com elas
-- neutras (o _down) ele passa - e, se a tabela dos pedidos cair com a confirmacao dele, as colunas visto_* vao junto (rode este depois assim mesmo: sem tabela, so apaga o que sobrou).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
  cond text;
  n bigint := 0;
BEGIN
  -- (1) as 3 funcoes, se existem, no texto NEUTRO
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_mural_pedido_confirma_anterior()', '6445c3c04dd9edbb79352b682f773fcd'),
      ('public._mural_confirmar_resultado_troca_core(uuid)', '3156313661a0ae023980cb46a0154a80'),
      ('public.mural_confirmar_resultado_troca(uuid)', 'fba55bfe300bec7dec56c58e24ec3173')
    ) AS f(sig, neutro)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.neutro THEN
      RAISE EXCEPTION 'mural_resultado_down_drop: % nao esta no texto neutro (md5 %) - rode o 20261231970000_mural_troca_resultado_visto_down antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- (2) nenhuma outra funcao de public cita a tabela dos pedidos junto com uma das colunas novas
  SELECT string_agg(p.oid::regprocedure::text, ', ') INTO v
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.oid NOT IN (SELECT o FROM unnest(ARRAY[to_regprocedure('public.fn_mural_pedido_confirma_anterior()'), to_regprocedure('public._mural_confirmar_resultado_troca_core(uuid)'),
                                                  to_regprocedure('public.mural_confirmar_resultado_troca(uuid)')]::oid[]) AS o WHERE o IS NOT NULL)
     AND p.prosrc ~ '\ymural_pedidos_troca\y'
     AND p.prosrc ~ '\yvisto_(em|por|por_nome)\y';
  IF v IS NOT NULL THEN
    RAISE EXCEPTION 'mural_resultado_down_drop: outras funcoes citam as colunas visto_* de public.mural_pedidos_troca: % - rode os inversos delas antes', v USING ERRCODE = 'P0001';
  END IF;
  -- (3) dado nas colunas = so com a confirmacao explicita; a recusa vem ANTES de qualquer DROP (tudo ou nada)
  IF to_regclass('public.mural_pedidos_troca') IS NOT NULL THEN
    SELECT string_agg(format('%I IS NOT NULL', c.column_name), ' OR ' ORDER BY c.column_name) INTO cond
      FROM information_schema.columns c
     WHERE c.table_schema = 'public' AND c.table_name = 'mural_pedidos_troca' AND c.column_name IN ('visto_em', 'visto_por', 'visto_por_nome');
    IF cond IS NOT NULL THEN
      EXECUTE 'SELECT count(*) FROM public.mural_pedidos_troca WHERE ' || cond INTO n;
    END IF;
    IF n > 0 AND coalesce(current_setting('app.confirmo_apagar_mural_troca_visto', true), '') <> 'sim' THEN
      RAISE EXCEPTION 'mural_resultado_down_drop: % pedido(s) com resultado confirmado (visto_*): apagar as colunas perde isso e NADA foi apagado - para apagar: defina app.confirmo_apagar_mural_troca_visto = sim na mesma sessao', n USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

-- colunas e indice PRIMEIRO (tomam so a tabela dos pedidos); o DROP TRIGGER vem por ULTIMO entre os comandos que prendem tabela: ele prende ~23 tabelas de auth/storage/realtime (hook supautils) ate o COMMIT,
-- e so o DROP FUNCTION (catalogo, instantaneo) vem depois. O gatilho cai ANTES das funcoes (o gatilho depende da funcao: DROP FUNCTION sem isto recusa).
DROP INDEX IF EXISTS public.mural_pedidos_troca_nao_visto_idx;

DO $col$
BEGIN
  IF to_regclass('public.mural_pedidos_troca') IS NOT NULL THEN
    ALTER TABLE public.mural_pedidos_troca DROP COLUMN IF EXISTS visto_em, DROP COLUMN IF EXISTS visto_por, DROP COLUMN IF EXISTS visto_por_nome;
  END IF;
END
$col$;

DO $gat$
BEGIN
  IF to_regclass('public.mural_pedidos_troca') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_mural_pedido_confirma_anterior ON public.mural_pedidos_troca;
  END IF;
END
$gat$;

DROP FUNCTION IF EXISTS public.mural_confirmar_resultado_troca(uuid);
DROP FUNCTION IF EXISTS public._mural_confirmar_resultado_troca_core(uuid);
DROP FUNCTION IF EXISTS public.fn_mural_pedido_confirma_anterior();

DO $pos$
BEGIN
  IF to_regprocedure('public.mural_confirmar_resultado_troca(uuid)') IS NOT NULL OR to_regprocedure('public._mural_confirmar_resultado_troca_core(uuid)') IS NOT NULL
     OR to_regprocedure('public.fn_mural_pedido_confirma_anterior()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname = 'trg_mural_pedido_confirma_anterior')
     OR to_regclass('public.mural_pedidos_troca_nao_visto_idx') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca' AND column_name IN ('visto_em', 'visto_por', 'visto_por_nome')) THEN
    RAISE EXCEPTION 'mural_resultado_down_drop: pos-condicao falhou (funcao, gatilho, indice ou coluna ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
