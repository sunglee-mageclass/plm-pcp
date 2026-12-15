-- Inverso de supabase/migrations/20261231170000_e1_correcao.sql (E1 T5: a correcao unica da grade com lista aprovada).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b5.py (nunca editar a mao).
-- O que faz: DROPa as 8 funcoes (as que chamam outras primeiro). A TABELA public._bkp_e1_grade FICA (como o backup do custo previsto): e o unico registro do que a correcao gravou. NAO desfaz dado: se a
-- correcao foi aplicada e nao devolvida, rode public._e1_correcao_desfazer(NULL) ANTES deste arquivo (SET LOCAL app.confirmo_correcao_grade = 'sim'); depois do _down o desfazer nao existe mais (reaplicar a ida o traz de
-- volta; o backup continua la). Nenhum dado, tabela ou coluna de negocio e tocado aqui.
-- Guarda: cada funcao tem de estar ausente (idempotente) ou no DEPOIS da ida; qualquer outro texto = P0001 e1b5_down, nada muda.
-- Trava: SO catalogo (DROP FUNCTION; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO): ... -> 180000_down (+ _down_drop) -> [_e1_correcao_desfazer, se o dono mandar] -> este -> SITE -> 160000_down -> 150000_down -> 140000_down -> 130000_down.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._e1_correcao_foto(uuid)', '20fd422cca24ca9067c734eda583b735'),
      ('public._e1_correcao_prog_foto(uuid)', '377199850f70cef655ccaa0833dfe58e'),
      ('public._e1_correcao_lista_core(uuid[])', '27d807dee90c4af860fb4e6390ff6ecc'),
      ('public._e1_correcao_lista()', 'd1ca0459311b5fad65e69064f628f183'),
      ('public._e1_correcao_hash(jsonb)', '16d4c904eb5d975ff3032e22cfcde80d'),
      ('public._e1_correcao_card(uuid)', '475738eb5d40a2436a2d2ce227b39372'),
      ('public._e1_correcao_rodar(jsonb,text,integer)', 'a65594b6e2eb61165c231b68a0ad8589'),
      ('public._e1_correcao_desfazer(uuid[])', '89cc19371d835b365caef783ff3e9807')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.depois THEN
      RAISE EXCEPTION 'e1b5_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public._e1_correcao_desfazer(uuid[]);
DROP FUNCTION IF EXISTS public._e1_correcao_rodar(jsonb,text,integer);
DROP FUNCTION IF EXISTS public._e1_correcao_card(uuid);
DROP FUNCTION IF EXISTS public._e1_correcao_hash(jsonb);
DROP FUNCTION IF EXISTS public._e1_correcao_lista();
DROP FUNCTION IF EXISTS public._e1_correcao_lista_core(uuid[]);
DROP FUNCTION IF EXISTS public._e1_correcao_prog_foto(uuid);
DROP FUNCTION IF EXISTS public._e1_correcao_foto(uuid);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['public._e1_correcao_foto(uuid)', 'public._e1_correcao_prog_foto(uuid)', 'public._e1_correcao_lista_core(uuid[])', 'public._e1_correcao_lista()', 'public._e1_correcao_hash(jsonb)', 'public._e1_correcao_card(uuid)', 'public._e1_correcao_rodar(jsonb,text,integer)', 'public._e1_correcao_desfazer(uuid[])']) AS s WHERE to_regprocedure(s) IS NOT NULL) THEN
    RAISE EXCEPTION 'e1b5_down: pos-condicao falhou (alguma das 8 funcoes ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
