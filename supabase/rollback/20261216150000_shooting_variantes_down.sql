-- Volta da 20261216150000_shooting_variantes: tira o gatilho de sincronia e a funcao. A COLUNA controle_qualidade.shooting_variantes FICA
-- (aditiva; pode ter dado de foto+data por cor; drop so por decisao explicita). fotografado_variantes nunca foi dropada: segue valendo.
-- Depois da volta, foto/data editadas so em shooting_variantes deixam de refletir em fotografado_variantes (e vice-versa).
-- Ordem LIFO: roda DEPOIS dos inversos das tasks seguintes da frente (shooting_definir etc. leem/gravam a coluna).
-- Trava: DROP TRIGGER = AccessExclusive em controle_qualidade ate o COMMIT (e, com supautils, pode prender tabelas auth/storage/realtime):
-- HORARIO CALMO, lock_timeout curto; 55P03/40P01 = nada mudou, rodar de novo. Idempotente.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP TRIGGER IF EXISTS trg_zz_shooting_sync ON public.controle_qualidade;
DROP FUNCTION IF EXISTS public.fn_cq_shooting_sync();
COMMIT;
NOTIFY pgrst, 'reload schema';
