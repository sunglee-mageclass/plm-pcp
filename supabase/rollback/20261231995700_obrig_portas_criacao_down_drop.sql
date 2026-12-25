-- Apaga o que a 995700 deixa depois do _down (OPCIONAL e em horario calmo): as 3 portas de criacao (salvar_modelo_servico_mo_inicial, salvar_grade_revenda_inicial, salvar_card_planejamento_inicial), os 2 gatilhos do marcador de criacao
-- (trg_zz_obrig_criacao_ins e trg_zz_obrig_criacao_upd), a funcao deles e as 2 colunas modelos.obrig_criacao_ate e modelos.obrig_criacao_por (dado efemero: janela de 10 minutos; nada de valor se perde).
-- Recusa (P0001 obrig9957_down_drop, NADA muda) se: (1) o _down nao foi rodado (alguma das 4 RPCs redefinidas ainda no texto da 995700, ou alguma funcao ainda citando o marcador); (2) outra funcao do banco ainda citar uma porta;
-- (3) alguma porta ou a funcao dos gatilhos esta com um texto que nao e o da 995700 nem o do _down; (4) um gatilho trg_zz_obrig_criacao_* aponta para outra funcao ou uma coluna do marcador tem outro tipo. 2x = no-op. Nao apaga mais nada.
-- TRAVA: DROP TRIGGER/DROP COLUMN pegam ACCESS EXCLUSIVE em public.modelos ate o COMMIT: lock_timeout 1500 ms e ate 3 tentativas dentro do arquivo (55P03 = nada mudou, rode de novo em horario calmo). NAO toca auth/storage/realtime.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_modelo_servico_mo(uuid,jsonb)                 ANTES  3afb7fd75fdf4c8e12751d804b2861b1   DEPOIS 156375dc6288bb853c49b7cb18db186d
--   public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)    ANTES  42d05bcf0f41a517ab73c7beb37d5c99   DEPOIS ecd24d9a56e543d4a9588cf68c3c248a
--   public.salvar_colaboradores_iniciais(uuid,jsonb)            ANTES  b4c4971b9e0090994641704b34316b6c   DEPOIS 53749b772108260ce54118b77a0a0eea
--   public.salvar_insumos_iniciais(uuid,jsonb)                  ANTES  fc4bfee5ccb47165b5d88116a6458c66   DEPOIS ec246b78985e17c6c686fa89a007a555
--   public.salvar_modelo_servico_mo_inicial(uuid,jsonb)         DEPOIS 70fd30af5bfc8f112c529b698d2736c0   RECUSA 52d4f02992d642aba54705dd41cf0efe
--   public.salvar_grade_revenda_inicial(uuid,jsonb,integer)     DEPOIS 6aa7dcfb2bf754e404f4b0233c55bbb7   RECUSA c960ed0c1e7f29ba9d00b32850d5327c
--   public.salvar_card_planejamento_inicial(... 11 args)        DEPOIS dd7c7501baa73b7cf0c7dc8b44ac8d45  RECUSA 871541004051bad1cbee688e68635f86
--   public.fn_modelo_obrig_criacao()                            DEPOIS 0e9254be7abba38d0ceedf52b3259731   NEUTRO e3954e33d6e72a6cd505b9e3ff6183aa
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
  -- (1) o _down tem de ter rodado: as 4 RPCs redefinidas no texto de ANTES (M-3); alguma no texto da 995700 = rode o _down antes
  FOR r IN SELECT x.sig, x.antes FROM (VALUES
      ('public.salvar_modelo_servico_mo(uuid,jsonb)', '3afb7fd75fdf4c8e12751d804b2861b1'),
      ('public.salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', '42d05bcf0f41a517ab73c7beb37d5c99'),
      ('public.salvar_colaboradores_iniciais(uuid,jsonb)', 'b4c4971b9e0090994641704b34316b6c'),
      ('public.salvar_insumos_iniciais(uuid,jsonb)', 'fc4bfee5ccb47165b5d88116a6458c66')
    ) AS x(sig, antes) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.antes THEN
        RAISE EXCEPTION 'obrig9957_down_drop: % ainda nao esta no texto de antes da 995700 (md5 %) - rode o _down da 995700 antes (ou desfaca a mudanca que esta por cima)', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- (3) as portas e a funcao dos gatilhos, se existem: so o texto da 995700 ou o do _down
  FOR r IN SELECT x.sig, x.depois, x.recusa FROM (VALUES
      ('public.salvar_modelo_servico_mo_inicial(uuid,jsonb)', '70fd30af5bfc8f112c529b698d2736c0', '52d4f02992d642aba54705dd41cf0efe'),
      ('public.salvar_grade_revenda_inicial(uuid,jsonb,integer)', '6aa7dcfb2bf754e404f4b0233c55bbb7', 'c960ed0c1e7f29ba9d00b32850d5327c'),
      ('public.salvar_card_planejamento_inicial(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'dd7c7501baa73b7cf0c7dc8b44ac8d45', '871541004051bad1cbee688e68635f86'),
      ('public.fn_modelo_obrig_criacao()', '0e9254be7abba38d0ceedf52b3259731', 'e3954e33d6e72a6cd505b9e3ff6183aa')
    ) AS x(sig, depois, recusa) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.recusa THEN
        RAISE EXCEPTION 'obrig9957_down_drop: % com texto inesperado (md5 %) - outra mudanca por cima', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- (4) os 2 gatilhos e as 2 colunas, se existem, tem de ser OS DA 995700 (nome igual com outra funcao ou tipo diferente = coisa de outra mudanca: recusa, nada e apagado)
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND NOT tgisinternal AND tgname IN ('trg_zz_obrig_criacao_ins', 'trg_zz_obrig_criacao_upd')
               AND tgfoid IS DISTINCT FROM to_regprocedure('public.fn_modelo_obrig_criacao()')) THEN
    RAISE EXCEPTION 'obrig9957_down_drop: gatilho trg_zz_obrig_criacao_* aponta para outra funcao - outra mudanca por cima' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
               AND ((column_name = 'obrig_criacao_ate' AND data_type <> 'timestamp with time zone') OR (column_name = 'obrig_criacao_por' AND data_type <> 'uuid'))) THEN
    RAISE EXCEPTION 'obrig9957_down_drop: modelos.obrig_criacao_ate/obrig_criacao_por com tipo diferente do esperado - outra mudanca por cima' USING ERRCODE = 'P0001';
  END IF;
  -- (2) nenhuma OUTRA funcao pode citar uma porta
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace
                AND p.proname NOT IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial')
                AND p.prosrc ~ '(salvar_modelo_servico_mo_inicial|salvar_grade_revenda_inicial|salvar_card_planejamento_inicial)') THEN
    RAISE EXCEPTION 'obrig9957_down_drop: outra funcao ainda cita uma das portas (%)',
      (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname NOT IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial')
         AND p.prosrc ~ '(salvar_modelo_servico_mo_inicial|salvar_grade_revenda_inicial|salvar_card_planejamento_inicial)') USING ERRCODE = 'P0001';
  END IF;
  -- (1) nenhuma funcao (fora a dos gatilhos) pode citar o marcador: as colunas so saem sem consumidor
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> 'fn_modelo_obrig_criacao' AND p.prosrc ~ 'obrig_criacao_(ate|por)') THEN
    RAISE EXCEPTION 'obrig9957_down_drop: alguma funcao ainda cita o marcador de criacao (%) - rode o _down da 995700 antes',
      (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname <> 'fn_modelo_obrig_criacao' AND p.prosrc ~ 'obrig_criacao_(ate|por)') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- os 2 gatilhos e as 2 colunas (so mexe na tabela se algo existe; trava forte em modelos: tentativas curtas)
DO $drop$
DECLARE
  i int;
  v_lt text := current_setting('lock_timeout', true);
BEGIN
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      DROP TRIGGER IF EXISTS trg_zz_obrig_criacao_ins ON public.modelos;
      DROP TRIGGER IF EXISTS trg_zz_obrig_criacao_upd ON public.modelos;
      ALTER TABLE public.modelos DROP COLUMN IF EXISTS obrig_criacao_ate, DROP COLUMN IF EXISTS obrig_criacao_por;
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF i = 3 THEN
        RAISE EXCEPTION 'obrig9957_down_drop: nao consegui a trava de public.modelos em 3 tentativas - nada mudou; rode de novo em horario calmo' USING ERRCODE = '55P03';
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$drop$;

DROP FUNCTION IF EXISTS public.fn_modelo_obrig_criacao();
DROP FUNCTION IF EXISTS public.salvar_modelo_servico_mo_inicial(uuid, jsonb);
DROP FUNCTION IF EXISTS public.salvar_grade_revenda_inicial(uuid, jsonb, integer);
DROP FUNCTION IF EXISTS public.salvar_card_planejamento_inicial(uuid, jsonb, integer, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('salvar_modelo_servico_mo_inicial', 'salvar_grade_revenda_inicial', 'salvar_card_planejamento_inicial', 'fn_modelo_obrig_criacao')) THEN
    RAISE EXCEPTION 'obrig9957_down_drop: uma porta ou a funcao dos gatilhos nao foi apagada' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('obrig_criacao_ate', 'obrig_criacao_por'))
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname IN ('trg_zz_obrig_criacao_ins', 'trg_zz_obrig_criacao_upd')) THEN
    RAISE EXCEPTION 'obrig9957_down_drop: sobrou coluna ou gatilho do marcador' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
