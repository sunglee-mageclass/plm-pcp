-- Deploy D Item 0: Codigos SKU automaticos de 2 caracteres (Fornecedor e Cor apelido) + unicidade por loja
-- nos 3 cadastros (`empresas`, `cores_apelido`, `cores`).
--   (1) Helpers puros `public._sku_codigo2_por_indice(integer)` e `public._sku_proximo_codigo2(text[])` (IMMUTABLE,
--       EXECUTE revogado de PUBLIC/anon/authenticated): espelho exato de `src/lib/codigo-sku-auto.ts`
--       (1.296 combinacoes sem pular o zero: 00..99 -> A0..Z9 -> AA..ZZ -> 0A..9Z).
--   (2) Funcao `public.fn_sigla_sku_auto_2chars()` (SECURITY DEFINER, search_path='public', EXECUTE revogado de
--       PUBLIC/anon/authenticated) + gatilhos `trg_empresas_sigla_sku_regras` e `trg_cores_apelido_sigla_sku_regras`
--       (BEFORE INSERT OR UPDATE OF sigla_sku):
--       - Normaliza via `_sku_norm_sigla` (ordem deterministica apos `set_tenant_id_trg` e `trg_*_sigla_sku`).
--       - No INSERT com `sigla_sku` vazio/NULL: gera o proximo codigo livre de 2 chars da loja sob
--         `pg_advisory_xact_lock` por `(tabela, tenant_id)` (se esgotar 1.296 -> `P0001 codigo_sku_esgotado:`).
--       - No INSERT com valor manual ou no UPDATE quando `sigla_sku` MUDA para nao-nulo:
--         exige comprimento <= 2 (`P0001 codigo_sku_tam_max:`) e unicidade na loja (`P0001 codigo_sku_duplicado:
--         <codigo> | <nome>`, DETAIL = tabela).
--       - Preserva legado (ex.: 3 chars ou duplicatas antigas) quando `sigla_sku` nao muda no UPDATE; permite
--         limpar para NULL no UPDATE; sem backfill nem alteracao em registros existentes.
--   (3) Funcao `public.fn_sigla_sku_unica_cor()` (SECURITY DEFINER, search_path='public', EXECUTE revogado de
--       PUBLIC/anon/authenticated) + gatilho `trg_cores_sigla_sku_regras` (BEFORE INSERT OR UPDATE OF sigla_sku):
--       - Cor base segue manual (sem auto-geracao e sem limite de 2 chars), com unicidade por loja sob
--         `pg_advisory_xact_lock` (`P0001 codigo_sku_duplicado: <codigo> | <nome>`, DETAIL = 'cores').
-- ============================== TRAVA / HORARIO ==============================
-- CREATE TRIGGER pega SHARE ROW EXCLUSIVE breve em `public.empresas`, `public.cores_apelido` e `public.cores`
-- (lock_timeout 1500ms, 3 tentativas; 55P03 = nada mudou, rode de novo). Nao toca auth/storage/realtime.
-- Idempotente (aceita reaplicacao tanto ativa quanto apos _down ou _down_drop).
-- Ordem: aplicar DEPOIS da Deploy C (`20261231800000_empresas_sigla_sku.sql`) e ANTES do site do Deploy D.
-- Volta: `supabase/rollback/20261231920000_codigos_sku_auto_2chars_unicidade_down.sql` (FREIO so catalogo, sem trava:
-- neutraliza as funcoes de gatilho) e opcional `20261231920000_codigos_sku_auto_2chars_unicidade_down_drop.sql`
-- (horario calmo: apaga gatilhos e funcoes; rodar ANTES do `20261231800000_down_drop`).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._sku_norm_sigla(text)') IS NULL
     OR to_regprocedure('public.fn_sigla_sku_normaliza()') IS NULL THEN
    RAISE EXCEPTION 'sku_cod920_dep: _sku_norm_sigla ou fn_sigla_sku_normaliza ausentes' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku'
                    AND data_type = 'text' AND is_nullable = 'YES')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'sigla_sku'
                       AND data_type = 'text' AND is_nullable = 'YES')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = 'cores' AND column_name = 'sigla_sku'
                       AND data_type = 'text' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'sku_cod920_dep: coluna sigla_sku ausente em empresas, cores_apelido ou cores' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._sku_codigo2_por_indice(integer)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._sku_codigo2_por_indice(integer)')));
    IF v NOT IN ('532c1d66e7a7ca4c8ce05e8cbef37b0b') THEN
      RAISE EXCEPTION 'sku_cod920_dep: _sku_codigo2_por_indice com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public._sku_proximo_codigo2(text[])') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._sku_proximo_codigo2(text[])')));
    IF v NOT IN ('03d0af0f1a57e2468ec9c24117c61781') THEN
      RAISE EXCEPTION 'sku_cod920_dep: _sku_proximo_codigo2 com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public.fn_sigla_sku_auto_2chars()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_sigla_sku_auto_2chars()')));
    IF v NOT IN ('39f8eb15c43d20df7f1e328caba13170', 'de3cbe001b2dbce85c31e4e27941c9ac') THEN
      RAISE EXCEPTION 'sku_cod920_dep: fn_sigla_sku_auto_2chars com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public.fn_sigla_sku_unica_cor()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_sigla_sku_unica_cor()')));
    IF v NOT IN ('65324bc09fc1604ed8f2f59e413c727d', '2043154ee27bbca5a8a5a186594a2751') THEN
      RAISE EXCEPTION 'sku_cod920_dep: fn_sigla_sku_unica_cor com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._sku_codigo2_por_indice(_i integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN _i IS NULL OR _i < 0 OR _i >= 1296 THEN NULL
    WHEN _i < 100 THEN
      chr(48 + (_i / 10)) || chr(48 + (_i % 10))
    WHEN _i < 360 THEN
      chr(65 + ((_i - 100) / 10)) || chr(48 + ((_i - 100) % 10))
    WHEN _i < 1036 THEN
      chr(65 + ((_i - 360) / 26)) || chr(65 + ((_i - 360) % 26))
    ELSE
      chr(48 + ((_i - 1036) / 26)) || chr(65 + ((_i - 1036) % 26))
  END
$function$;

REVOKE EXECUTE ON FUNCTION public._sku_codigo2_por_indice(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sku_codigo2_por_indice(integer) TO service_role;

CREATE OR REPLACE FUNCTION public._sku_proximo_codigo2(_usados text[])
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  WITH norm AS (
    SELECT DISTINCT public._sku_norm_sigla(u) AS cod
      FROM unnest(coalesce(_usados, ARRAY[]::text[])) AS u
     WHERE public._sku_norm_sigla(u) IS NOT NULL
  )
  SELECT public._sku_codigo2_por_indice(g.i)
    FROM generate_series(0, 1295) AS g(i)
   WHERE NOT EXISTS (
     SELECT 1 FROM norm n WHERE n.cod = public._sku_codigo2_por_indice(g.i)
   )
   ORDER BY g.i
   LIMIT 1
$function$;

REVOKE EXECUTE ON FUNCTION public._sku_proximo_codigo2(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sku_proximo_codigo2(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_sigla_sku_auto_2chars()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_old_norm text;
  v_usados   text[];
  v_prox     text;
  v_dono     text;
BEGIN
  IF TG_TABLE_NAME NOT IN ('empresas', 'cores_apelido') THEN
    RETURN NEW;
  END IF;

  NEW.sigla_sku := public._sku_norm_sigla(NEW.sigla_sku);

  IF TG_OP = 'UPDATE' THEN
    v_old_norm := public._sku_norm_sigla(OLD.sigla_sku);
    IF NEW.sigla_sku IS NOT DISTINCT FROM v_old_norm THEN
      RETURN NEW;
    END IF;
    IF NEW.sigla_sku IS NULL THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.tenant_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(
      hashtext('sku_sigla:' || TG_TABLE_NAME),
      hashtext(NEW.tenant_id::text)
    );
  END IF;

  IF TG_OP = 'INSERT' AND NEW.sigla_sku IS NULL THEN
    IF NEW.tenant_id IS NULL THEN
      RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'empresas' THEN
      SELECT coalesce(array_agg(e.sigla_sku), ARRAY[]::text[])
        INTO v_usados
        FROM public.empresas e
       WHERE e.tenant_id = NEW.tenant_id
         AND e.sigla_sku IS NOT NULL;
    ELSE
      SELECT coalesce(array_agg(a.sigla_sku), ARRAY[]::text[])
        INTO v_usados
        FROM public.cores_apelido a
       WHERE a.tenant_id = NEW.tenant_id
         AND a.sigla_sku IS NOT NULL;
    END IF;

    v_prox := public._sku_proximo_codigo2(v_usados);
    IF v_prox IS NULL THEN
      RAISE EXCEPTION 'codigo_sku_esgotado: %', TG_TABLE_NAME
        USING ERRCODE = 'P0001', DETAIL = TG_TABLE_NAME;
    END IF;
    NEW.sigla_sku := v_prox;
    RETURN NEW;
  END IF;

  IF char_length(NEW.sigla_sku) > 2 THEN
    RAISE EXCEPTION 'codigo_sku_tam_max: %', TG_TABLE_NAME
      USING ERRCODE = 'P0001', DETAIL = TG_TABLE_NAME;
  END IF;

  IF NEW.tenant_id IS NOT NULL THEN
    IF TG_TABLE_NAME = 'empresas' THEN
      SELECT e.nome_fantasia
        INTO v_dono
        FROM public.empresas e
       WHERE e.tenant_id = NEW.tenant_id
         AND e.id IS DISTINCT FROM NEW.id
         AND e.sigla_sku = NEW.sigla_sku
       ORDER BY e.created_at NULLS LAST, e.id
       LIMIT 1;
    ELSE
      SELECT a.nome
        INTO v_dono
        FROM public.cores_apelido a
       WHERE a.tenant_id = NEW.tenant_id
         AND a.id IS DISTINCT FROM NEW.id
         AND a.sigla_sku = NEW.sigla_sku
       ORDER BY a.created_at NULLS LAST, a.id
       LIMIT 1;
    END IF;

    IF FOUND THEN
      RAISE EXCEPTION 'codigo_sku_duplicado: % | %', NEW.sigla_sku, coalesce(v_dono, '')
        USING ERRCODE = 'P0001', DETAIL = TG_TABLE_NAME;
    END IF;
  END IF;

  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_sigla_sku_auto_2chars() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_sigla_sku_auto_2chars() TO service_role;

CREATE OR REPLACE FUNCTION public.fn_sigla_sku_unica_cor()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_old_norm text;
  v_dono     text;
BEGIN
  NEW.sigla_sku := public._sku_norm_sigla(NEW.sigla_sku);

  IF TG_OP = 'UPDATE' THEN
    v_old_norm := public._sku_norm_sigla(OLD.sigla_sku);
    IF NEW.sigla_sku IS NOT DISTINCT FROM v_old_norm THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.sigla_sku IS NULL OR NEW.tenant_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext('sku_sigla:cores'),
    hashtext(NEW.tenant_id::text)
  );

  SELECT c.nome
    INTO v_dono
    FROM public.cores c
   WHERE c.tenant_id = NEW.tenant_id
     AND c.id IS DISTINCT FROM NEW.id
     AND c.sigla_sku = NEW.sigla_sku
   ORDER BY c.created_at NULLS LAST, c.id
   LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'codigo_sku_duplicado: % | %', NEW.sigla_sku, coalesce(v_dono, '')
      USING ERRCODE = 'P0001', DETAIL = 'cores';
  END IF;

  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_sigla_sku_unica_cor() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_sigla_sku_unica_cor() TO service_role;

DO $ddl$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgrelid = 'public.empresas'::regclass
                        AND tgname = 'trg_empresas_sigla_sku_regras'
                        AND NOT tgisinternal) THEN
        CREATE TRIGGER trg_empresas_sigla_sku_regras
          BEFORE INSERT OR UPDATE OF sigla_sku ON public.empresas
          FOR EACH ROW EXECUTE FUNCTION public.fn_sigla_sku_auto_2chars();
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgrelid = 'public.cores_apelido'::regclass
                        AND tgname = 'trg_cores_apelido_sigla_sku_regras'
                        AND NOT tgisinternal) THEN
        CREATE TRIGGER trg_cores_apelido_sigla_sku_regras
          BEFORE INSERT OR UPDATE OF sigla_sku ON public.cores_apelido
          FOR EACH ROW EXECUTE FUNCTION public.fn_sigla_sku_auto_2chars();
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgrelid = 'public.cores'::regclass
                        AND tgname = 'trg_cores_sigla_sku_regras'
                        AND NOT tgisinternal) THEN
        CREATE TRIGGER trg_cores_sigla_sku_regras
          BEFORE INSERT OR UPDATE OF sigla_sku ON public.cores
          FOR EACH ROW EXECUTE FUNCTION public.fn_sigla_sku_unica_cor();
      END IF;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'sku_cod920: nao consegui a trava de empresas/cores_apelido/cores em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$ddl$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.empresas'::regclass AND tgname = 'trg_empresas_sigla_sku_regras' AND NOT tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger
                     WHERE tgrelid = 'public.cores_apelido'::regclass AND tgname = 'trg_cores_apelido_sigla_sku_regras' AND NOT tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger
                     WHERE tgrelid = 'public.cores'::regclass AND tgname = 'trg_cores_sigla_sku_regras' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'sku_cod920_pos: gatilho de sigla_sku ausente' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN SELECT * FROM (VALUES
      ('public._sku_codigo2_por_indice(integer)', '532c1d66e7a7ca4c8ce05e8cbef37b0b'),
      ('public._sku_proximo_codigo2(text[])',     '03d0af0f1a57e2468ec9c24117c61781'),
      ('public.fn_sigla_sku_auto_2chars()',       '39f8eb15c43d20df7f1e328caba13170'),
      ('public.fn_sigla_sku_unica_cor()',         '65324bc09fc1604ed8f2f59e413c727d')
    ) AS x(sig, esperado) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.esperado THEN
      RAISE EXCEPTION 'sku_cod920_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'sku_cod920_pos: ACL incorreta em %', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
