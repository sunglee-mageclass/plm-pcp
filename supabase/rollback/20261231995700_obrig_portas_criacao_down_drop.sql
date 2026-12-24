-- Apaga as 3 portas de criacao da 995700 (salvar_modelo_servico_mo_inicial, salvar_grade_revenda_inicial, salvar_card_planejamento_inicial). OPCIONAL e em horario calmo: depois do _down (que as deixa recusando) e com a tela do deploy revertido no ar.
-- Recusa (P0001 obrig9957_down_drop) se outra funcao do banco ainda citar alguma delas, ou se alguma porta estiver com um texto que nao e o da 995700 nem o do _down. 2x = no-op. Nao apaga mais nada.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_modelo_servico_mo(uuid,jsonb)
--       ANTES  3afb7fd75fdf4c8e12751d804b2861b1
--       DEPOIS 156375dc6288bb853c49b7cb18db186d
--   public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)
--       ANTES  42d05bcf0f41a517ab73c7beb37d5c99
--       DEPOIS 9825a7744752b819808c8a011685faf4
--   public.salvar_colaboradores_iniciais(uuid,jsonb)
--       ANTES  b4c4971b9e0090994641704b34316b6c
--       DEPOIS 3a0452f78b6159cbb3cd0975d7d39fcd
--   public.salvar_modelo_servico_mo_inicial(uuid,jsonb) (nova)
--       DEPOIS fab4b221a929aa5f925a1ea9f4411c12
--       RECUSA (texto do _down) 52d4f02992d642aba54705dd41cf0efe
--   public.salvar_grade_revenda_inicial(uuid,jsonb,integer) (nova)
--       DEPOIS e288b9b549717f266ed564c245dc97e1
--       RECUSA (texto do _down) c960ed0c1e7f29ba9d00b32850d5327c
--   public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb) (nova)
--       DEPOIS d1c4b35c711e6953de7d50ae7ab40075
--       RECUSA (texto do _down) 871541004051bad1cbee688e68635f86
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois, x.recusa FROM (VALUES
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', 'fab4b221a929aa5f925a1ea9f4411c12', '52d4f02992d642aba54705dd41cf0efe'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', 'e288b9b549717f266ed564c245dc97e1', 'c960ed0c1e7f29ba9d00b32850d5327c'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'd1c4b35c711e6953de7d50ae7ab40075', '871541004051bad1cbee688e68635f86')
    ) AS x(sig, depois, recusa) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.recusa THEN
        RAISE EXCEPTION 'obrig9957_down_drop: % com texto inesperado (md5 %) - outra mudanca por cima', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- nenhuma OUTRA funcao pode citar uma porta
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace
                AND p.proname NOT IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial')
                AND p.prosrc ~ '(salvar_modelo_servico_mo_inicial|salvar_grade_revenda_inicial|salvar_card_planejamento_inicial)') THEN
    RAISE EXCEPTION 'obrig9957_down_drop: outra funcao ainda cita uma das portas (%)',
      (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname NOT IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial')
         AND p.prosrc ~ '(salvar_modelo_servico_mo_inicial|salvar_grade_revenda_inicial|salvar_card_planejamento_inicial)') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.salvar_modelo_servico_mo_inicial(uuid, jsonb);
DROP FUNCTION IF EXISTS public.salvar_grade_revenda_inicial(uuid, jsonb, integer);
DROP FUNCTION IF EXISTS public.salvar_card_planejamento_inicial(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial')) THEN
    RAISE EXCEPTION 'obrig9957_down_drop: uma porta nao foi apagada' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
