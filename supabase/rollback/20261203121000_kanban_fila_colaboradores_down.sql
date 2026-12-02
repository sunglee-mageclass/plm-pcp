-- Volta do fix round 1 da Task 3 (Equipe dinamica): tira os 3 gatilhos de fila do kanban de modelo_colaboradores.
-- Sem eles a fila deixa de enxergar a equipe (a condicao modelista/piloteiro da 20261203120000 passa a depender de outro evento para recalcular).
-- Idempotente. Ordem LIFO: SITE -> este _down -> 20261203120000_down. DROP TRIGGER: AccessExclusive so em modelo_colaboradores (horario calmo).
BEGIN;
SET LOCAL lock_timeout = '1500ms';
DROP TRIGGER IF EXISTS trg_kanban_fila_ins ON public.modelo_colaboradores;
DROP TRIGGER IF EXISTS trg_kanban_fila_upd ON public.modelo_colaboradores;
DROP TRIGGER IF EXISTS trg_kanban_fila_del ON public.modelo_colaboradores;
COMMIT;
