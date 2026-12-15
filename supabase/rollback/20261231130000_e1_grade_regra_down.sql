-- Inverso de supabase/migrations/20261231130000_e1_grade_regra.sql (E1: conta unica da grade, fora da proporcao, forro automatico).
-- GERADO por .superpowers/sdd/2026-12-15-e1-grade-unica/mig/gen_b1.py (nunca editar a mao).
-- O que faz: DROP das 6 funcoes NOVAS (as que chamam outras primeiro). Nenhum dado, tabela ou coluna: nada a perder.
-- Guarda: se uma funcao EXISTE, o texto tem de ser o DEPOIS da ida (nao apaga o que outra frente trocou); ausentes = no-op (idempotente: 2a vez nao falha);
-- estado misto (so parte) e aceito: derruba o que existir.
-- Trava: SO catalogo (DROP FUNCTION; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO): SITE PRIMEIRO; depois os _down das migrations SEGUINTES da frente (180000 -> 160000 -> 150000 -> 140000), que chamam estas funcoes; este e o
-- ULTIMO da volta da frente E1. Nenhum inverso antigo guarda estas funcoes (sao novas).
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
      ('public._e1_tamanhos_loja(uuid)', '632c4eccc4624e3ab65946b70110f16e'),
      ('public._e1_peso_tamanho(jsonb,text)', 'f2dece7f4e6ba9a7210c6e27e5f09433'),
      ('public._e1_pesos(jsonb,text[],text)', '6327b8144f1a61de94f9e86812582490'),
      ('public._e1_destrinchar(integer,jsonb,text[],text)', '32ee7f8c4ca0441c36a48855cfe21f1a'),
      ('public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)', '203f68c8dec6e1c0655571d7e9cfde03'),
      ('public._e1_atende_auto(jsonb,jsonb)', '3823a1cc954f56ee862796d2054fe7fa')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.depois THEN
      RAISE EXCEPTION 'e1_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public._e1_atende_auto(jsonb,jsonb);
DROP FUNCTION IF EXISTS public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text);
DROP FUNCTION IF EXISTS public._e1_destrinchar(integer,jsonb,text[],text);
DROP FUNCTION IF EXISTS public._e1_pesos(jsonb,text[],text);
DROP FUNCTION IF EXISTS public._e1_peso_tamanho(jsonb,text);
DROP FUNCTION IF EXISTS public._e1_tamanhos_loja(uuid);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['public._e1_tamanhos_loja(uuid)', 'public._e1_peso_tamanho(jsonb,text)', 'public._e1_pesos(jsonb,text[],text)', 'public._e1_destrinchar(integer,jsonb,text[],text)', 'public._e1_fora_da_proporcao(jsonb,integer,jsonb,text[],text)', 'public._e1_atende_auto(jsonb,jsonb)']) AS s WHERE to_regprocedure(s) IS NOT NULL) THEN
    RAISE EXCEPTION 'e1_down: pos-condicao falhou (alguma das 6 funcoes ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
