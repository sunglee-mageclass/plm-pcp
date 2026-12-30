-- Inverso de supabase/migrations/20261231999950_exportar_sla_etapas.sql (Exportar > nivel "SLA por etapa", pos-F Task 4).
-- O que faz: DROP das 2 funcoes NOVAS (wrapper primeiro, depois o _core). Nenhum dado, tabela, gatilho ou coluna: nada a perder. O Dashboard nao e tocado.
-- Guarda: (1) se as funcoes EXISTEM, o texto tem de ser o DEPOIS da ida (nao apaga o que outra frente trocou); ausentes = no-op (idempotente: 2a vez nao falha);
--   (2) RECUSA se alguma OUTRA funcao de public ainda citar o nome `exportar_sla_etapas` (o do wrapper e do _core): algo novo passou a depender delas; desfaca essa frente antes.
-- Trava: SO catalogo (DROP FUNCTION; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO do pos-F): SITE PRIMEIRO (o nivel SLA do Exportar chama exportar_sla_etapas(); site novo + banco sem ela = erro visivel e nada baixa) -> ESTE _down -> 999940_down.
-- Sem _down_drop: a migration nao cria gatilho nem tabela.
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
      ('public._exportar_sla_etapas_core()', 'a4a8bd1b583366ed7cd74501a29e6d63'),
      ('public.exportar_sla_etapas()', '282d01c5c6aa61ff16433887b2364ae6')
    ) AS f(sig, depois)
  LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS NOT NULL AND v <> r.depois THEN
      RAISE EXCEPTION 'posf9995_down: % com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT p.proname, pg_get_functiondef(p.oid) AS def
             FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.prokind = 'f'
              AND p.proname NOT IN ('exportar_sla_etapas', '_exportar_sla_etapas_core') LOOP
    IF strpos(r.def, 'exportar_sla_etapas') > 0 THEN
      RAISE EXCEPTION 'posf9995_down: % ainda cita exportar_sla_etapas - desfaca antes a frente que depende dela', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DROP FUNCTION IF EXISTS public.exportar_sla_etapas();
DROP FUNCTION IF EXISTS public._exportar_sla_etapas_core();

DO $pos$
BEGIN
  IF to_regprocedure('public.exportar_sla_etapas()') IS NOT NULL OR to_regprocedure('public._exportar_sla_etapas_core()') IS NOT NULL THEN
    RAISE EXCEPTION 'posf9995_down: pos-condicao falhou (alguma das 2 funcoes ainda existe)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
