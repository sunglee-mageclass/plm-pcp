-- Apaga o que a 996000 deixa depois do _down (OPCIONAL e em horario calmo): os 7 gatilhos trg_zz_obrig_trava_direta* (em modelos, produtos_acabados, produtos_importados e modelo_etiquetas), os 2 de posicao (trg_zz_obrig_zz_posicao e trg_zz_obrig_zz_posicao_fim) e as 3 funcoes
-- (fn_obrig_trava_direta, fn_obrig_ganha_posicao e _obrig_conferir_direto). Recusa (P0001 obrig996_down_drop, NADA muda) se: (1) o _down nao foi rodado (alguma das 3 funcoes fora do texto neutro/anterior); (2) algum gatilho com esses nomes
-- aponta para outra funcao; (3) outra funcao do banco ainda citar o conferente ou a funcao do gatilho (as migrations seguintes: desfazer antes, LIFO). 2x = no-op. Nao apaga mais nada.
-- TRAVA: DROP TRIGGER pega trava forte em cada tabela ate o COMMIT: lock_timeout 1500 ms e ate 3 tentativas por gatilho (55P03 = nada mudou, rode de novo em horario calmo). NAO toca auth/storage/realtime.
-- Sair ANTES do _down_drop da 995700 (as colunas do marcador so saem sem consumidor), da 995000 e da 994000.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 ==============================
--   public._obrig_conferir_direto(text,jsonb,jsonb)    NEUTRO e3e09eb938c96f1d4702be0f8c05990b
--   public.fn_obrig_trava_direta()                     NEUTRO 7f653ee2a85d9e0c5194b0a925c3259d
--   public.criar_card_simulacao(...)                   ANTES 05334a66c8736637e40f036f14da1dc6
-- ==========================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  -- (1) o _down tem de ter rodado: as 3 funcoes no texto NEUTRO e criar_card_simulacao no texto de ANTES
  FOR r IN SELECT x.sig, x.neutro FROM (VALUES
      ('public._obrig_conferir_direto(text,jsonb,jsonb)', 'e3e09eb938c96f1d4702be0f8c05990b'),
      ('public.fn_obrig_trava_direta()', '7f653ee2a85d9e0c5194b0a925c3259d'),
      ('public.fn_obrig_ganha_posicao()', 'cd3d3bcfcde1f6efeceb4df5318d43d3'),
      ('public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)', '05334a66c8736637e40f036f14da1dc6')
    ) AS x(sig, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'obrig996_down_drop: % ainda nao esta no texto neutro/anterior (md5 %) - rode o _down da 996000 antes (ou desfaca a mudanca que esta por cima)', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- (2) os gatilhos com estes nomes, se existem, tem de ser OS DESTA migration (outra funcao = coisa de outra mudanca: recusa, nada e apagado)
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg_zz_obrig_trava_direta%'
               AND t.tgfoid IS DISTINCT FROM to_regprocedure('public.fn_obrig_trava_direta()'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgname LIKE 'trg_zz_obrig_zz_posicao%'
               AND t.tgfoid IS DISTINCT FROM to_regprocedure('public.fn_obrig_ganha_posicao()')) THEN
    RAISE EXCEPTION 'obrig996_down_drop: gatilho trg_zz_obrig_trava_direta* ou trg_zz_obrig_zz_posicao aponta para outra funcao - outra mudanca por cima' USING ERRCODE = 'P0001';
  END IF;
  -- (3) nenhuma OUTRA funcao pode citar o conferente nem as funcoes dos gatilhos
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND p.proname NOT IN ('_obrig_conferir_direto', 'fn_obrig_trava_direta', 'fn_obrig_ganha_posicao')
                AND p.prosrc ~ '(_obrig_conferir_direto|fn_obrig_trava_direta|fn_obrig_ganha_posicao)') THEN
    RAISE EXCEPTION 'obrig996_down_drop: outra funcao ainda cita o conferente ou a funcao do gatilho (%)',
      (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname NOT IN ('_obrig_conferir_direto', 'fn_obrig_trava_direta', 'fn_obrig_ganha_posicao') AND p.prosrc ~ '(_obrig_conferir_direto|fn_obrig_trava_direta|fn_obrig_ganha_posicao)') USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- os 9 gatilhos (trava forte em cada tabela: tentativas curtas; nada muda se faltar)
DO $drop$
DECLARE
  r record;
  i int;
  v_lt text := current_setting('lock_timeout', true);
BEGIN
  FOR r IN SELECT x.tab, x.nome FROM (VALUES
      ('modelos', 'trg_zz_obrig_trava_direta'), ('modelos', 'trg_zz_obrig_trava_direta_ins'),
      ('produtos_acabados', 'trg_zz_obrig_trava_direta'), ('produtos_importados', 'trg_zz_obrig_trava_direta'),
      ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_ins'), ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_upd'), ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_del'),
      ('modelos', 'trg_zz_obrig_zz_posicao'), ('modelos', 'trg_zz_obrig_zz_posicao_fim')
    ) AS x(tab, nome) LOOP
    FOR i IN 1..3 LOOP
      BEGIN
        PERFORM set_config('lock_timeout', '1500ms', true);
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', r.nome, r.tab);
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        EXIT;
      EXCEPTION WHEN lock_not_available THEN
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        IF i = 3 THEN
          RAISE EXCEPTION 'obrig996_down_drop: nao consegui a trava de public.% em 3 tentativas - nada mudou; rode de novo em horario calmo', r.tab USING ERRCODE = '55P03';
        END IF;
        PERFORM pg_sleep(1);
      END;
    END LOOP;
  END LOOP;
END
$drop$;

DROP FUNCTION IF EXISTS public.fn_obrig_ganha_posicao();
DROP FUNCTION IF EXISTS public.fn_obrig_trava_direta();
DROP FUNCTION IF EXISTS public._obrig_conferir_direto(text, jsonb, jsonb);

DO $pos$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_obrig_conferir_direto', 'fn_obrig_trava_direta', 'fn_obrig_ganha_posicao'))
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND (t.tgname LIKE 'trg_zz_obrig_trava_direta%' OR t.tgname LIKE 'trg_zz_obrig_zz_posicao%')) THEN
    RAISE EXCEPTION 'obrig996_down_drop: sobrou funcao ou gatilho da 996000' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
