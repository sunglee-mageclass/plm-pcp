-- Inverso de supabase/migrations/20261231100000_exportar_obrigatorios.sql (Exportar: chaves obrigatorias da Integracao).
-- GERADO por .superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/mig/gen_obrigatorios.py (nunca editar a mao).
-- O que faz: DROP das 2 funcoes NOVAS (wrapper primeiro, depois o _core). Nenhum dado, tabela ou coluna: nada a perder.
-- Guarda: se as funcoes EXISTEM, o texto tem de ser o DEPOIS da ida (nao apaga o que outra frente trocou); ausentes = no-op (idempotente: 2a vez nao falha).
-- Trava: SO catalogo (DROP FUNCTION; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO): SITE PRIMEIRO (o Baixar com destaque chama exportar_obrigatorios(); site novo + banco sem ela = erro visivel e nada baixa). Este _down e o ULTIMO
-- da volta do lote do 61o. Nenhum inverso antigo guarda estas funcoes (sao novas).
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
      ('public._exportar_obrigatorios_core(uuid)', '7f30d0e170c3432b1db7697058ff5c32'),
      ('public.exportar_obrigatorios()', 'c236bd88e83cf90465d196f26a83f5f3')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.depois THEN
      RAISE EXCEPTION 'eobr_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public.exportar_obrigatorios();
DROP FUNCTION IF EXISTS public._exportar_obrigatorios_core(uuid);

DO $pos$
BEGIN
  IF to_regprocedure('public.exportar_obrigatorios()') IS NOT NULL OR to_regprocedure('public._exportar_obrigatorios_core(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'eobr_down: pos-condicao falhou (alguma das 2 funcoes ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
