-- Lacrado: a grade PLANEJADA do produto lacrado fica travada no banco (Task 2 do plano docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md;
-- spec docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md; D1, D2, D3, D6, D15). So 2 gatilhos PROPRIOS + 1 auxiliar: NENHUMA funcao
-- existente e redefinida (nem _salvar_cad_completo_core, _enviar_modelo_para_cad_core, _receber_*_core, salvar_explosao*, _e1_*, salvar_card_planejamento).
--   (1) _lacrado_card(_modelo_id uuid) RETURNS TABLE(estado text, por_nome text): a AUXILIAR de leitura do card, SECURITY DEFINER, VOLATILE (pega FOR KEY SHARE
--       no card, D6: a mesma trava que a FK ja pega no INSERT; nao conflita com o UPDATE do rev, conflita com o FOR UPDATE do fechar_lacrado, entao quem chega
--       depois enxerga o estado do outro). estado: 'ausente' (card inexistente: cascata da exclusao) | 'aberto' | 'lacrado' | 'outra_loja'. So responde
--       aberto/lacrado/nome para card da loja de quem chama (get_user_tenant_id(), a mesma de toda RPC) ou, se for SUPER ADMIN (is_super_admin()), de qualquer loja;
--       card de outra loja devolve 'outra_loja' SEM nome e SEM tomar trava de linha para o usuario comum (o gatilho o RECUSA: falha fechado, nunca "passa"). EXECUTE revogado de PUBLIC, anon e authenticated (so o gatilho DEFINER a chama).
--   (2) fn_lacrado_grade() + trg_aab_lacrado_grade BEFORE INSERT OR DELETE OR UPDATE ON modelo_grades FOR EACH ROW, SECURITY DEFINER: compara SO as PECAS da
--       linha (_lacrado_grade_canon de grades + grade_total; variante_numero, grades_programada e as marcas da sobra sao neutros: renumerar o Tecido 1 passa).
--       Criterio = auth.uid() (atravessa RPC DEFINER, como o trg_aab_lacrado_so_rpc): sem JWT (migration, psql, service_role, cron) passa. Card lacrado =>
--       42501 'lacrado_grade_travada' (DETAIL = nome de quem lacrou, vazio no lacrado antigo); card de outra loja => idem com DETAIL vazio. Linha sem peca nao
--       e grade (INSERT/DELETE passam; tirar cor SEM grade passa). Todo gravador de modelo_grades (as RPCs DEFINER) cai aqui; a maioria passa por
--       _e1_grade_gravar, que so escreve a DIFERENCA (conjunto igual = nenhuma DML = nenhum disparo).
--   (3) fn_lacrado_card_excluir() + trg_aab_lacrado_card_excluir BEFORE DELETE ON modelos FOR EACH ROW, SECURITY DEFINER: o CARD lacrado nao se exclui por
--       usuario. Com JWT (auth.uid() presente) e OLD.lacrado verdadeiro = 42501 'lacrado_card_excluir', DETAIL = nome de quem lacrou (vazio no lacrado antigo e,
--       por regra fechada, em card de outra loja para quem nao e super admin), HINT = nome do card. Vale para TODO card lacrado (interno ou de produto comprado) e
--       tambem para o super admin (D15). Sem JWT passa: migration, psql, service_role, cron e o wipe do reset_loja/excluir_loja (_wipe_tenant_core roda com
--       session_replication_role = replica, que nao dispara gatilho de usuario). Em DELETE com varios cards (o lote da tela) 1 lacrado recusa o comando inteiro.
--       Sem este gatilho a exclusao do card contornava a trava: a cascata apaga modelo_grades (sem JWT na cascata nada recusava) e a FK zera produtos_*.modelo_id.
--       ORDEM entre gatilhos BEFORE DELETE de modelos (alfabetica pelo nome): trg_aaa_seg_pagina (permissao da pagina) -> ESTE (trg_aab_...) -> ...
--       -> trg_zz_integracao_trava_del. Se o card esta lacrado E integravel/integrado, sai PRIMEIRO 'lacrado_card_excluir'; reaberto, passa a sair
--       'integracao_travado: excluir'. Nenhum esconde o outro: a recusa que sai e a primeira da ordem, e reabrir mostra a seguinte.
--   (4) cad_grades NAO ganha gatilho (decisao do coordenador, 18/dez, opcao B; D3 do plano): todo gravador DEFINER das colunas planejadas deriva do card ou da OC
--       (_salvar_cad_completo_core e _enviar_modelo_para_cad_core copiam de modelo_grades; _receber_item_oc_*_core gravam a pedida da OC), e comparar valor em
--       cad_grades quebraria o recebimento e os CADs que ja divergem do card.
-- ============================== FATO MEDIDO NA COPIA (18/dez) ==============================
-- Desde a S3c (20261101170000_seg_s3c_grants_ficha) os papeis `authenticated` e `anon` NAO tem INSERT/UPDATE/DELETE em modelo_grades nem em cad_grades (nem por
-- coluna): a escrita direta da API e recusada com 42501 'permission denied for table' ANTES de qualquer gatilho, e nenhuma funcao SECURITY INVOKER grava nessas
-- tabelas. Por isso o gatilho nao tem ramo `current_user` (nao ha porta direta para olhar) e e DEFINER; o teste lacrado-trava.test.ts tem anti-drift de
-- privilegio (se a porta reabrir, o teste falha e manda rever a trava) e de funcao INVOKER que grave nessas tabelas.
-- ============================== TRAVA / HORARIO ==============================
-- CREATE TRIGGER pega SHARE ROW EXCLUSIVE em modelos E em modelo_grades ate o COMMIT (bloqueia escritas dessas tabelas, nao as leituras; `modelos` e quente: toda
-- gravacao de card espera): HORARIO CALMO. ORDEM DAS TRAVAS: primeiro `modelos`, depois `modelo_grades` - a mesma ordem do Salvar do card (salvar_card_planejamento
-- grava o card e depois a grade); na ordem contraria um Salvar no meio podia fechar um ciclo. Isso reduz o risco de deadlock, nao zera (quem grava a grade e depois mexe no
-- `rev` do card faz o caminho inverso): por isso a espera tem lock_timeout de 1500ms e ate 3 tentativas por gatilho dentro do proprio arquivo (1s entre elas), tanto em
-- 55P03 (lock_not_available) quanto em 40P01 (deadlock_detected: o Postgres escolheu a migration). Esgotadas as 3, o erro sobe e o arquivo, que e UMA transacao so
-- (BEGIN...COMMIT), desfaz tudo: NADA muda, e so rodar de novo. NAO toca auth, storage nem realtime. Reaplicar com tudo no lugar NAO toma
-- trava nenhuma (cada passo so age se falta). Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK
-- (o COMMIT vaza).
-- Guarda: a 470000 tem de estar VIVA (fechar_lacrado, as 3 colunas e a _lacrado_grade_canon no texto dela); cada funcao desta migration tem de estar AUSENTE, no
-- texto desta frente (md5 DEPOIS) ou, a de gatilho, no texto NEUTRO que o _down deixa (ida -> volta -> ida). Texto estranho = P0001 'lacrado480_dep: ...' e NADA
-- muda. Gatilho existente e divergente (desabilitado ou outra funcao/evento) = P0001; sem DROP TRIGGER na ida.
-- Volta: supabase/rollback/20261231480000_lacrado_trava_grade_down.sql (FREIO: as 2 funcoes de gatilho viram passa-direto, sem trava de tabela) e
-- ..._down_drop.sql (opcional, DEPOIS, horario calmo: DROP dos 2 gatilhos, das 2 funcoes e da _lacrado_card; RECUSA enquanto outra funcao ainda cita _lacrado_card).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

-- Passo 0: dependencias e guarda de texto (nada muda se algo estiver fora do esperado).
DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public.fechar_lacrado(uuid,integer)') IS NULL OR to_regprocedure('public._lacrado_grade_canon(jsonb,integer)') IS NULL THEN
    RAISE EXCEPTION 'lacrado480_dep: aplique a 20261231470000_lacrado_colunas_rpcs antes (fechar_lacrado/_lacrado_grade_canon ausentes)' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public._lacrado_grade_canon(jsonb,integer)'))) <> '6ad90cef6e158cd27496ed42264379b8' THEN
    RAISE EXCEPTION 'lacrado480_dep: _lacrado_grade_canon fora do texto da 470000' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
        AND column_name IN ('lacrado', 'lacrado_em', 'lacrado_por_nome')) <> 3
     OR to_regclass('public.modelo_grades') IS NULL THEN
    RAISE EXCEPTION 'lacrado480_dep: modelos.lacrado/lacrado_em/lacrado_por_nome ou modelo_grades ausentes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'lacrado480_dep: get_user_tenant_id ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._lacrado_card(uuid)',           '144eb8d19aa4e433ce4e4f77921f7bac',  NULL::text),
      ('public.fn_lacrado_grade()',            '0ea8289d89327ca7be6f3959f9af042e',  'd92246640663c58c4aaf35056a02b5c3'),
      ('public.fn_lacrado_card_excluir()',     'a701cdfdb5469ca313fca83bdf584087',                   '46ea2586f52bee9d2dd9900caa0f08a9')
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v <> r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'lacrado480_dep: % com texto desconhecido (md5 %)', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- (1) a auxiliar de leitura do card (DEFINER). O nome do lacrador so sai para card da MESMA loja de quem chama.
CREATE OR REPLACE FUNCTION public._lacrado_card(_modelo_id uuid)
 RETURNS TABLE(estado text, por_nome text)
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_lacrado boolean;
  v_nome text;
BEGIN
  IF _modelo_id IS NULL THEN
    RETURN QUERY SELECT 'ausente'::text, NULL::text;
    RETURN;
  END IF;
  -- 1o a loja, SEM trava de linha (id alheio nao toma trava nem diz nada alem de "existe, mas nao e seu")
  SELECT m.tenant_id INTO v_tenant FROM public.modelos m WHERE m.id = _modelo_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'ausente'::text, NULL::text;
    RETURN;
  END IF;
  -- M1: o SUPER ADMIN le o estado normal do card de QUALQUER loja (D15: a trava vale para ele; antes ele lia 'outra_loja' e travava ate o card ABERTO de outra
  -- loja). coalesce: is_super_admin() nulo conta como NAO (falha fechado). Usuario comum so le o card da propria loja.
  IF v_tenant IS DISTINCT FROM public.get_user_tenant_id() AND NOT coalesce(public.is_super_admin(), false) THEN
    RETURN QUERY SELECT 'outra_loja'::text, NULL::text;
    RETURN;
  END IF;
  -- D6: FOR KEY SHARE (conflita com o FOR UPDATE do fechar_lacrado; quem chega depois enxerga o estado do outro)
  SELECT m.lacrado, m.lacrado_por_nome INTO v_lacrado, v_nome FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'ausente'::text, NULL::text;
    RETURN;
  END IF;
  IF v_lacrado THEN
    RETURN QUERY SELECT 'lacrado'::text, v_nome;
  ELSE
    RETURN QUERY SELECT 'aberto'::text, NULL::text;
  END IF;
END;
$function$;

-- (2) o gatilho de modelo_grades (DEFINER; criterio auth.uid(): ver o cabecalho).
CREATE OR REPLACE FUNCTION public.fn_lacrado_grade()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_novo jsonb;
  v_velho jsonb;
  v_peca_novo boolean := false;
  v_peca_velho boolean := false;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_estado text;
  v_nome text;
BEGIN
  -- sem JWT (migration, psql, service_role, cron): passa. O criterio e auth.uid(), que atravessa funcao DEFINER.
  IF auth.uid() IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.modelo_id IS NOT DISTINCT FROM OLD.modelo_id
     AND NEW.grades IS NOT DISTINCT FROM OLD.grades AND NEW.grade_total IS NOT DISTINCT FROM OLD.grade_total THEN
    RETURN NEW;  -- nenhuma peca mudou (renumeracao, grades_programada e marcas da sobra): neutro
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_novo := public._lacrado_grade_canon(NEW.grades, NEW.grade_total);
    v_peca_novo := (v_novo ->> 't')::integer > 0 OR v_novo -> 'g' <> '{}'::jsonb;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    v_velho := public._lacrado_grade_canon(OLD.grades, OLD.grade_total);
    v_peca_velho := (v_velho ->> 't')::integer > 0 OR v_velho -> 'g' <> '{}'::jsonb;
  END IF;
  IF NOT v_peca_novo AND NOT v_peca_velho THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;  -- linha sem peca (inclusive INSERT/DELETE): nao e grade
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.modelo_id IS NOT DISTINCT FROM OLD.modelo_id AND v_novo = v_velho THEN
    RETURN NEW;  -- mesmas pecas (so o formato da celula): neutro
  END IF;
  -- ha mudanca de peca: le o card pela auxiliar (OLD e NEW, se o UPDATE mudou a linha de card)
  IF TG_OP <> 'INSERT' THEN
    v_ids := array_append(v_ids, OLD.modelo_id);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    v_ids := array_append(v_ids, NEW.modelo_id);
  END IF;
  FOR v_id IN SELECT DISTINCT x FROM unnest(v_ids) AS x WHERE x IS NOT NULL LOOP
    SELECT k.estado, k.por_nome INTO v_estado, v_nome FROM public._lacrado_card(v_id) AS k;
    IF v_estado = 'lacrado' THEN
      RAISE EXCEPTION 'lacrado_grade_travada' USING ERRCODE = '42501', DETAIL = coalesce(v_nome, '');
    ELSIF v_estado = 'outra_loja' THEN
      RAISE EXCEPTION 'lacrado_grade_travada' USING ERRCODE = '42501', DETAIL = '';
    END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;

-- (3) o gatilho de EXCLUSAO do card (DEFINER; criterio auth.uid()). Le o OLD direto (no BEFORE ROW DELETE o OLD e a versao mais recente da linha, com a trava
-- de linha ja tomada: um fechar_lacrado concorrente ou ja esta commitado e aparece, ou espera este DELETE). Card de OUTRA loja para quem nao e super admin:
-- DETAIL e HINT vazios (nunca nome de pessoa nem de card alheio), mas a recusa vale igual (falha fechado).
CREATE OR REPLACE FUNCTION public.fn_lacrado_card_excluir()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_nome text;
  v_card text;
BEGIN
  -- sem JWT (migration, psql, service_role, cron, wipe da loja): passa. O criterio e auth.uid(), que atravessa funcao DEFINER.
  IF auth.uid() IS NULL OR OLD.lacrado IS NOT TRUE THEN
    RETURN OLD;
  END IF;
  IF OLD.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT coalesce(public.is_super_admin(), false) THEN
    v_nome := '';
    v_card := '';
  ELSE
    v_nome := coalesce(OLD.lacrado_por_nome, '');
    v_card := coalesce(OLD.nome, '');
  END IF;
  RAISE EXCEPTION 'lacrado_card_excluir' USING ERRCODE = '42501', DETAIL = v_nome, HINT = v_card;
END;
$function$;

-- grants (invariante 9: revogar dos TRES): a auxiliar e as 2 funcoes de gatilho; a grade canonica ja nasceu revogada na 470000 e fica assim
REVOKE EXECUTE ON FUNCTION public._lacrado_card(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_grade() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_lacrado_card_excluir() FROM PUBLIC, anon, authenticated;

-- o gatilho da exclusao do card, em `modelos` (PRIMEIRO: a ordem do Salvar do card e modelos, depois a grade; tgtype 11 = ROW + BEFORE + DELETE): mesma guarda definition-aware,
-- 3 tentativas com lock_timeout de 1500ms (55P03 ou 40P01), sem DROP.
DO $trg_ex$
DECLARE
  v_ok boolean;
  v_existe boolean;
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_card_excluir' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_card_excluir' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_lacrado_card_excluir()'::regprocedure AND tgtype = 11 AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'lacrado480_dep: trg_aab_lacrado_card_excluir existe divergente em modelos (desabilitado ou outra funcao/evento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_lacrado_card_excluir
        BEFORE DELETE ON public.modelos
        FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_card_excluir();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$trg_ex$;

-- o gatilho da grade, em `modelo_grades` (SEGUNDO: a ordem do Salvar do card e modelos, depois a grade): guarda DEFINITION-AWARE (tgtype 31 = ROW + BEFORE + INSERT + DELETE + UPDATE),
-- 3 tentativas com lock_timeout de 1500ms (55P03 ou 40P01), sem DROP TRIGGER na ida.
DO $trg$
DECLARE
  v_ok boolean;
  v_existe boolean;
  v_lt text;
  v_tent int := 0;
BEGIN
  SELECT
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_aab_lacrado_grade' AND NOT tgisinternal),
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_aab_lacrado_grade' AND NOT tgisinternal
              AND tgenabled = 'O' AND tgfoid = 'public.fn_lacrado_grade()'::regprocedure AND tgtype = 31 AND tgnargs = 0)
    INTO v_existe, v_ok;
  IF v_ok THEN
    RETURN;
  END IF;
  IF v_existe THEN
    RAISE EXCEPTION 'lacrado480_dep: trg_aab_lacrado_grade existe divergente em modelo_grades (desabilitado ou outra funcao/evento) - rode o _down_drop e reaplique a ida em horario calmo' USING ERRCODE = 'P0001';
  END IF;
  v_lt := current_setting('lock_timeout', true);
  LOOP
    v_tent := v_tent + 1;
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      CREATE TRIGGER trg_aab_lacrado_grade
        BEFORE INSERT OR DELETE OR UPDATE ON public.modelo_grades
        FOR EACH ROW EXECUTE FUNCTION public.fn_lacrado_grade();
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
      IF v_tent >= 3 THEN
        RAISE;
      END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$trg$;

-- Pos-condicao: md5 das 3 funcoes, ACL (nenhuma executavel por anon/PUBLIC/authenticated), SECURITY DEFINER, 1 assinatura por nome e o gatilho.
DO $pos$
DECLARE
  r record;
  v_oid oid;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._lacrado_card(uuid)', '_lacrado_card',     '144eb8d19aa4e433ce4e4f77921f7bac'),
      ('public.fn_lacrado_grade()',  'fn_lacrado_grade',  '0ea8289d89327ca7be6f3959f9af042e'),
      ('public.fn_lacrado_card_excluir()', 'fn_lacrado_card_excluir', 'a701cdfdb5469ca313fca83bdf584087')
    ) AS x(sig, nome, md5_depois) LOOP
    v_oid := to_regprocedure(r.sig);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'lacrado480_pos: funcao % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF md5(pg_get_functiondef(v_oid)) <> r.md5_depois THEN
      RAISE EXCEPTION 'lacrado480_pos: % fora do texto desta frente', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = r.nome) <> 1 THEN
      RAISE EXCEPTION 'lacrado480_pos: % tem mais de 1 assinatura', r.nome USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'lacrado480_pos: % sem SECURITY DEFINER/search_path=public', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = v_oid AND x.grantee = 0) THEN
      RAISE EXCEPTION 'lacrado480_pos: % executavel por anon/authenticated/PUBLIC', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  v_oid := to_regprocedure('public._lacrado_grade_canon(jsonb,integer)');
  IF has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'lacrado480_pos: _lacrado_grade_canon executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_aab_lacrado_grade' AND NOT tgisinternal
                   AND tgenabled = 'O' AND tgfoid = 'public.fn_lacrado_grade()'::regprocedure AND tgtype = 31) THEN
    RAISE EXCEPTION 'lacrado480_pos: gatilho trg_aab_lacrado_grade ausente ou divergente' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_aab_lacrado_card_excluir' AND NOT tgisinternal
                   AND tgenabled = 'O' AND tgfoid = 'public.fn_lacrado_card_excluir()'::regprocedure AND tgtype = 11) THEN
    RAISE EXCEPTION 'lacrado480_pos: gatilho trg_aab_lacrado_card_excluir ausente ou divergente' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
