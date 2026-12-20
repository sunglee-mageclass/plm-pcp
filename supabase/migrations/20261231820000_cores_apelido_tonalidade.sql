-- Deploy C Item 2 (1/2): Tonalidade no cadastro de Cor apelido (`public.cores_apelido.tonalidade`).
--   (1) Coluna nullable `public.cores_apelido.tonalidade text` com CHECK `chk_cores_apelido_tonalidade`
--       (`tonalidade IS NULL OR tonalidade IN ('claro', 'medio', 'escuro')`). Registros antigos ficam NULL.
--   (2) Funcao `public.fn_cores_apelido_tonalidade()` (INVOKER, search_path='public', EXECUTE revogado de PUBLIC/anon/authenticated)
--       + gatilho `trg_cores_apelido_tonalidade` (BEFORE INSERT OR UPDATE):
--       - INSERT exige tonalidade nao nula (`P0001 tonalidade_obrigatoria: informe claro, medio ou escuro`).
--       - UPDATE permite manter NULL em registro antigo ja vazio ou preencher tonalidade, e impede voltar a NULL quem ja tem
--         (`P0001 tonalidade_obrigatoria: nao pode limpar tonalidade ja preenchida`).
--       Auditoria `audit_cores_apelido` (AFTER INSERT/UPDATE/DELETE -> `fn_audit()`) cobre automaticamente.
-- ============================== TRAVA / HORARIO ==============================
-- ALTER TABLE cores_apelido ADD COLUMN (sem DEFAULT) + ADD CONSTRAINT + CREATE TRIGGER pegam trava breve em
-- `public.cores_apelido` (lock_timeout 1500ms, 3 tentativas; 55P03 = nada mudou, rode de novo). Nao toca auth/storage/realtime.
-- Idempotente (aceita reaplicacao tanto ativa quanto apos _down ou _down_drop).
-- Ordem: aplicar ANTES da `20261231830000_tonalidade_exportar_relatorio.sql` e ANTES do site.
-- Volta: `supabase/rollback/20261231820000_cores_apelido_tonalidade_down.sql` (so catalogo, sem trava de tabela: neutraliza o
-- gatilho; coluna e dados ficam inertes) e opcional `20261231820000_cores_apelido_tonalidade_down_drop.sql` (horario calmo).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'tonalidade'
                AND (data_type <> 'text' OR is_nullable <> 'YES')) THEN
    RAISE EXCEPTION 'cor_ton820_dep: cores_apelido.tonalidade ja existe com tipo inesperado' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_cores_apelido_tonalidade()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_cores_apelido_tonalidade()')));
    IF v NOT IN ('b097368ce840b741a19498916ff22e14', 'f3ec3b4f214534098c54801bbe7774c6') THEN
      RAISE EXCEPTION 'cor_ton820_dep: fn_cores_apelido_tonalidade com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_cores_apelido_tonalidade()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.tonalidade IS NOT NULL THEN
    NEW.tonalidade := nullif(btrim(NEW.tonalidade), '');
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.tonalidade IS NULL THEN
      RAISE EXCEPTION 'tonalidade_obrigatoria: informe claro, medio ou escuro' USING ERRCODE = 'P0001';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.tonalidade IS NOT NULL AND NEW.tonalidade IS NULL THEN
      RAISE EXCEPTION 'tonalidade_obrigatoria: nao pode limpar tonalidade ja preenchida' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_cores_apelido_tonalidade() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_cores_apelido_tonalidade() TO service_role;

DO $ddl$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'tonalidade') THEN
        ALTER TABLE public.cores_apelido ADD COLUMN tonalidade text;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_constraint
                      WHERE conrelid = 'public.cores_apelido'::regclass AND conname = 'chk_cores_apelido_tonalidade') THEN
        ALTER TABLE public.cores_apelido
          ADD CONSTRAINT chk_cores_apelido_tonalidade
          CHECK (tonalidade IS NULL OR tonalidade IN ('claro', 'medio', 'escuro'));
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger
                      WHERE tgrelid = 'public.cores_apelido'::regclass AND tgname = 'trg_cores_apelido_tonalidade' AND NOT tgisinternal) THEN
        CREATE TRIGGER trg_cores_apelido_tonalidade
          BEFORE INSERT OR UPDATE ON public.cores_apelido
          FOR EACH ROW EXECUTE FUNCTION public.fn_cores_apelido_tonalidade();
      END IF;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'cor_ton820: nao consegui a trava de public.cores_apelido em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$ddl$;

COMMENT ON COLUMN public.cores_apelido.tonalidade IS 'Tonalidade da cor apelido: claro, medio ou escuro. Obrigatoria em novos cadastros (trg_cores_apelido_tonalidade); registros antigos podem permanecer NULL.';

DO $pos$
DECLARE
  v text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'cores_apelido' AND column_name = 'tonalidade'
                    AND data_type = 'text' AND is_nullable = 'YES') THEN
    RAISE EXCEPTION 'cor_ton820_pos: coluna cores_apelido.tonalidade ausente' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.cores_apelido'::regclass AND conname = 'chk_cores_apelido_tonalidade') THEN
    RAISE EXCEPTION 'cor_ton820_pos: constraint chk_cores_apelido_tonalidade ausente' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.cores_apelido'::regclass AND tgname = 'trg_cores_apelido_tonalidade' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'cor_ton820_pos: gatilho trg_cores_apelido_tonalidade ausente' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_cores_apelido_tonalidade()')));
  IF v <> 'b097368ce840b741a19498916ff22e14' THEN
    RAISE EXCEPTION 'cor_ton820_pos: fn_cores_apelido_tonalidade md5 inesperado (%)', v USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.fn_cores_apelido_tonalidade()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_cores_apelido_tonalidade()', 'EXECUTE') THEN
    RAISE EXCEPTION 'cor_ton820_pos: ACL incorreta em fn_cores_apelido_tonalidade' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
