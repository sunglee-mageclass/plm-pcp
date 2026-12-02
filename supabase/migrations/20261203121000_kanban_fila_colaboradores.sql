-- Equipe do modelo DINAMICA (Cronograma & Pilotos) - Task 3, fix round 1: a FILA do kanban automatico enxerga a equipe.
--   A 20261203120000 passou 'modelista_definido'/'piloteiro_definido' a ler modelo_colaboradores; sem gatilho de fila nessa tabela, mudar a
--   equipe NAO enfileirava o recalculo (o WHEN de trg_kanban_fila_upd em modelos so ve as colunas legadas) e, com a chave do Kanban
--   automatico ligada, o card so andava na proxima mudanca relevante.
--   * 3 gatilhos statement-level trg_kanban_fila_{ins,upd,del} em public.modelo_colaboradores chamando fn_kanban_fila_por_modelo(),
--     EXATAMENTE a forma de modelo_aviamentos/modelo_servico_mo (20260930140000, REFERENCING novas/antigas; a tabela tem modelo_id).
--   * Nenhuma funcao e redefinida (so CREATE TRIGGER). Idempotente (DROP TRIGGER IF EXISTS antes). Trava: ShareRowExclusive em
--     modelo_colaboradores (tabela nova, pequena) - nada em auth/storage (CREATE TRIGGER; medido nas outras filhas).
-- Banco ANTES do site (inofensivo se vier depois: so enfileira). Volta: supabase/rollback/20261203121000_kanban_fila_colaboradores_down.sql
--   (DROP dos 3 gatilhos - DROP TRIGGER pega AccessExclusive so na tabela; horario calmo mesmo assim).
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guard$
BEGIN
  IF to_regclass('public.modelo_colaboradores') IS NULL THEN
    RAISE EXCEPTION 'kanban_fila_colaboradores: tabela modelo_colaboradores ausente (aplique 20261203100000 antes)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_kanban_fila_por_modelo()') IS NULL THEN
    RAISE EXCEPTION 'kanban_fila_colaboradores: fn_kanban_fila_por_modelo ausente (aplique a 20260930140000 antes)' USING ERRCODE = 'P0001';
  END IF;
END
$guard$;

DROP TRIGGER IF EXISTS trg_kanban_fila_ins ON public.modelo_colaboradores;
DROP TRIGGER IF EXISTS trg_kanban_fila_upd ON public.modelo_colaboradores;
DROP TRIGGER IF EXISTS trg_kanban_fila_del ON public.modelo_colaboradores;
CREATE TRIGGER trg_kanban_fila_ins AFTER INSERT ON public.modelo_colaboradores
  REFERENCING NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo();
CREATE TRIGGER trg_kanban_fila_upd AFTER UPDATE ON public.modelo_colaboradores
  REFERENCING OLD TABLE AS antigas NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo();
CREATE TRIGGER trg_kanban_fila_del AFTER DELETE ON public.modelo_colaboradores
  REFERENCING OLD TABLE AS antigas FOR EACH STATEMENT EXECUTE FUNCTION public.fn_kanban_fila_por_modelo();

DO $pos$
DECLARE v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM pg_trigger
   WHERE tgrelid = 'public.modelo_colaboradores'::regclass AND NOT tgisinternal
     AND tgname IN ('trg_kanban_fila_ins','trg_kanban_fila_upd','trg_kanban_fila_del')
     AND tgfoid = 'public.fn_kanban_fila_por_modelo()'::regprocedure AND tgenabled = 'O';
  IF v_n <> 3 THEN
    RAISE EXCEPTION 'kanban_fila_colaboradores: pos-condicao - esperados 3 gatilhos de fila, achei %', v_n USING ERRCODE = 'P0001';
  END IF;
END
$pos$;
COMMIT;
