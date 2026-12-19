-- Volta COMPLETA da 20261231510000_lacrado_trava_pedido_oc (OPCIONAL, DEPOIS do _down (FREIO) e ANTES do _down_drop da 470000, em HORARIO CALMO): apaga os 10 gatilhos
-- (trg_aab_lacrado_pedido nos 2 itens da OC, trg_aab_lacrado_produto e trg_aab_lacrado_produto_excluir nos 2 produtos, trg_aab_lacrado_var_antes e trg_zy_lacrado_var_depois nas 2 tabelas de variantes) e as 9
-- funcoes (as 5 de gatilho e as 4 auxiliares). Nao mexe na _lacrado_grade_canon (470000) nem na _lacrado_card/fn_lacrado_grade (480000).
-- DROP TRIGGER pega ACCESS EXCLUSIVE na tabela ate o COMMIT E, medido por pg_locks na copia, em 23 tabelas de auth (16), storage (5) e realtime (2) alem das 6 desta frente (login, upload e
-- realtime ficam na fila ate o COMMIT; o CREATE TRIGGER da ida NAO faz isso): HORARIO CALMO. lock_timeout 1500ms + 3 tentativas por gatilho dentro do arquivo (55P03 ou 40P01 = esgotadas as 3, o erro sobe e nada muda: rodar de novo).
-- O FREIO (_down) ja libera a pedida sem nenhuma dessas travas; este arquivo so serve para tirar os objetos do catalogo.
-- Recusas (P0001, NADA muda): o _down (FREIO) nao foi rodado (alguma funcao de gatilho ainda tem a trava); funcao com texto desconhecido; gatilho de nome desta frente
-- apontando para outra funcao. Idempotente. NUNCA \i dentro de BEGIN...ROLLBACK. Sem FREIO antes, a trava da pedida continuaria viva sem as RPCs de reabrir; por isso a recusa.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_lacrado_oc_item()',          'd2b904e0ea639afa508c5ee856f02036'),
      ('public.fn_lacrado_produto()',          'b2c6044a44f24773d2db8fdead9ed75c'),
      ('public.fn_lacrado_variantes_antes()',  '3628fbece10613bf3ed90e9590215750'),
      ('public.fn_lacrado_variantes_depois()', '1a936a4bad501c4b54eaf4ab2ab3ebff'),
      ('public.fn_lacrado_produto_excluir()',  'd84f182ef564bdbb62c16d59d1df5249')
    ) AS x(sig, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.neutro THEN
        RAISE EXCEPTION 'lacrado510_dd: % nao esta neutra (md5 %) - rode o 20261231510000_lacrado_trava_pedido_oc_down (FREIO) antes', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname IN ('trg_aab_lacrado_pedido', 'trg_aab_lacrado_produto', 'trg_aab_lacrado_produto_excluir', 'trg_aab_lacrado_var_antes', 'trg_zy_lacrado_var_depois')
               AND NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = t.tgfoid AND p.pronamespace = 'public'::regnamespace
                                 AND p.proname IN ('fn_lacrado_oc_item', 'fn_lacrado_produto', 'fn_lacrado_produto_excluir', 'fn_lacrado_variantes_antes', 'fn_lacrado_variantes_depois'))) THEN
    RAISE EXCEPTION 'lacrado510_dd: gatilho desta frente aponta para outra funcao' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DO $drop$
DECLARE
  r record;
  v_lt text := current_setting('lock_timeout', true);
  v_tent int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      (1, 'ocs_p_acabado_itens',         'trg_aab_lacrado_pedido'),
      (2, 'ocs_importado_itens',         'trg_aab_lacrado_pedido'),
      (3, 'produtos_acabados',           'trg_aab_lacrado_produto'),
      (4, 'produtos_importados',         'trg_aab_lacrado_produto'),
      (5, 'produtos_acabados',           'trg_aab_lacrado_produto_excluir'),
      (6, 'produtos_importados',         'trg_aab_lacrado_produto_excluir'),
      (7, 'produto_acabado_variantes',   'trg_aab_lacrado_var_antes'),
      (8, 'produto_importado_variantes', 'trg_aab_lacrado_var_antes'),
      (9, 'produto_acabado_variantes',   'trg_zy_lacrado_var_depois'),
      (10, 'produto_importado_variantes', 'trg_zy_lacrado_var_depois')
    ) AS x(ord, tabela, nome) ORDER BY x.ord LOOP
    v_tent := 0;
    LOOP
      v_tent := v_tent + 1;
      BEGIN
        PERFORM set_config('lock_timeout', '1500ms', true);
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', r.nome, r.tabela);
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        EXIT;
      EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        IF v_tent >= 3 THEN
          RAISE;
        END IF;
        PERFORM pg_sleep(1);
      END;
    END LOOP;
  END LOOP;
END
$drop$;

DROP FUNCTION IF EXISTS public.fn_lacrado_oc_item();
DROP FUNCTION IF EXISTS public.fn_lacrado_produto();
DROP FUNCTION IF EXISTS public.fn_lacrado_produto_excluir();
DROP FUNCTION IF EXISTS public.fn_lacrado_variantes_antes();
DROP FUNCTION IF EXISTS public.fn_lacrado_variantes_depois();
DROP FUNCTION IF EXISTS public._lacrado_card_do_produto(text, uuid);
DROP FUNCTION IF EXISTS public._lacrado_card_grade_canon(uuid);
DROP FUNCTION IF EXISTS public._lacrado_pedida_canon(jsonb);
DROP FUNCTION IF EXISTS public._lacrado_prop_canon(jsonb);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE pronamespace = 'public'::regnamespace
               AND proname IN ('_lacrado_pedida_canon', '_lacrado_prop_canon', '_lacrado_card_grade_canon', '_lacrado_card_do_produto',
                               'fn_lacrado_oc_item', 'fn_lacrado_produto', 'fn_lacrado_produto_excluir', 'fn_lacrado_variantes_antes', 'fn_lacrado_variantes_depois')) THEN
    RAISE EXCEPTION 'lacrado510_dd_pos: alguma funcao desta frente ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE NOT tgisinternal
               AND tgname IN ('trg_aab_lacrado_pedido', 'trg_aab_lacrado_produto', 'trg_aab_lacrado_produto_excluir', 'trg_aab_lacrado_var_antes', 'trg_zy_lacrado_var_depois')) THEN
    RAISE EXCEPTION 'lacrado510_dd_pos: algum gatilho desta frente ainda existe' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
