-- Volta COMPLETA da 20261231999940_kanban_ajustes_prova_resolvidos (OPCIONAL, DEPOIS do _down, em HORARIO CALMO): apaga os 4 gatilhos que a ida cria em public.modelo_prova_comentarios: os 3 de fila (trg_kanban_fila_ins / _upd / _del) e o de auditoria (audit_modelo_prova_comentarios). Nenhum dado e apagado (as linhas ja gravadas em audit_log ficam).
-- E O UNICO ARQUIVO DESTA FRENTE COM DROP TRIGGER: ele pega ACCESS EXCLUSIVE em public.modelo_prova_comentarios e, pelo hook de politicas do ambiente, segura trava nas tabelas de auth/storage ate o COMMIT - por isso
-- horario calmo; lock_timeout 1500 ms, 3 tentativas; 55P03 = nada mudou, repetir. RECUSA enquanto alguma funcao de public ainda citar a chave `ajustes_prova_resolvidos` (rode o _down antes). So apaga gatilho que chama
-- public.fn_kanban_fila_por_modelo() (os 3 de fila) ou public.fn_audit() (o de auditoria); gatilho de outro dono com o mesmo nome recusa. Depois dele a exclusao de um ajuste volta a ficar sem rastro na Auditoria. Idempotente. O kit de deploy NUNCA roda este arquivo.
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  tg pg_trigger%ROWTYPE;
BEGIN
  FOR r IN SELECT p.proname, pg_get_functiondef(p.oid) AS def
             FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.prokind = 'f' LOOP
    IF r.def LIKE '%ajustes_prova_resolvidos%' THEN
      RAISE EXCEPTION 'posf9994_dd: rode 20261231999940_kanban_ajustes_prova_resolvidos_down antes (% ainda cita ajustes_prova_resolvidos)', r.proname USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT x.nome, x.funcao FROM (VALUES
      ('trg_kanban_fila_ins', 'public.fn_kanban_fila_por_modelo()'),
      ('trg_kanban_fila_upd', 'public.fn_kanban_fila_por_modelo()'),
      ('trg_kanban_fila_del', 'public.fn_kanban_fila_por_modelo()'),
      ('audit_modelo_prova_comentarios', 'public.fn_audit()')
    ) AS x(nome, funcao) LOOP
    SELECT t.* INTO tg FROM pg_trigger t
     WHERE t.tgrelid = 'public.modelo_prova_comentarios'::regclass AND t.tgname = r.nome AND NOT t.tgisinternal;
    IF FOUND AND tg.tgfoid IS DISTINCT FROM to_regprocedure(r.funcao) THEN
      RAISE EXCEPTION 'posf9994_dd: o gatilho % de public.modelo_prova_comentarios nao e o desta frente (fila do kanban ou auditoria) - nao apago', r.nome USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DO $drop$
DECLARE
  i int;
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      DROP TRIGGER IF EXISTS trg_kanban_fila_ins ON public.modelo_prova_comentarios;
      DROP TRIGGER IF EXISTS trg_kanban_fila_upd ON public.modelo_prova_comentarios;
      DROP TRIGGER IF EXISTS trg_kanban_fila_del ON public.modelo_prova_comentarios;
      DROP TRIGGER IF EXISTS audit_modelo_prova_comentarios ON public.modelo_prova_comentarios;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      IF i = 3 THEN
        RAISE EXCEPTION 'posf9994_dd: nao consegui a trava de public.modelo_prova_comentarios em 3 tentativas - nada mudou' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger
              WHERE tgrelid = 'public.modelo_prova_comentarios'::regclass
                AND tgname IN ('trg_kanban_fila_ins', 'trg_kanban_fila_upd', 'trg_kanban_fila_del', 'audit_modelo_prova_comentarios')
                AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'posf9994_dd_pos: algum gatilho da frente (fila ou auditoria) ainda existe em public.modelo_prova_comentarios' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
