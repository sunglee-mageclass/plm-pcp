-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 12: produto (Acabado ou Importado) com GRADE REAL nao se exclui (20261231999807).
-- DECISAO DO DONO (27/dez, "carry 3"): bloquear a exclusao do PRODUTO enquanto ele tiver grade real (item recebido OU controle de qualidade confirmado), mesmo sem OC.
--   E a regra "a grade real manda", a mesma que ja bloqueia a troca de origem do card.
-- O FURO (levantamento L1, medido na copia local): o produto so com CQ confirmado e sem OC (estado `real` da grade) se excluia: o card ficava sozinho, com CAD e CQ confirmado
--   apontando para um produto que nao existe mais. Com item recebido a recusa "Desvincule a OC" ja segurava; sem item, nada.
-- O QUE FAZ:
--   (a) fn_seg_produto_grade_real() (gatilho, DEFINER, search_path = public, EXECUTE fechado para PUBLIC, anon e authenticated), UMA funcao para as duas tabelas (a familia sai de
--       TG_TABLE_NAME; tabela inesperada = recusa, nunca cai em PI por padrao), em BEFORE DELETE de produtos_acabados e produtos_importados (trg_aac_real_produto_excluir: depois do
--       Lacrado - trg_aab_lacrado_produto_excluir -, antes da Integracao - trg_zz_integracao_trava). Sem JWT (auth.uid() nulo: migration, servidor, cron) passa. Com JWT:
--       _grade_comprado_dono(<familia>, OLD.id) ->> 'estado' = 'real' -> RAISE 'produto_com_grade_real' (P0001), HINT = nome do produto (vazio se o produto nao e da loja de
--       quem chama e quem chama nao e super admin, como o Lacrado). Vale para todo chamador com JWT, super admin inclusive.
--   Os _excluir_produto_*_core NAO mudam (R-6: fixados por md5 em urg-r13). Item recebido continua vencendo pela recusa de sempre ("Desvincule a OC ...": o nucleo recusa antes do DELETE).
-- QUEM APAGA PRODUTO (sondagem 27/dez, pg_proc): so os 2 nucleos _excluir_produto_*_core (via excluir_produto_*); DELETE direto nao existe para authenticated (sem GRANT de DELETE);
--   _limpar_produto_*_core so zera campos e variantes de produto SEM card; reset e exclusao de loja rodam com session_replication_role = replica (o gatilho nem dispara, de proposito);
--   nenhuma FK com CASCADE sai de produtos_* (excluir colecao nao apaga produto: hoje = depois); so variantes (PA e PI) e etapas (PI) entram com CASCADE e saem junto, como sempre.
-- MEDIDO na copia local (27/dez): produtos em estado real = 64 PA e 2 PI, TODOS com item recebido (a recusa de OC ja os segurava); 0 so por CQ confirmado. A ida nao muda nenhum caso de hoje.
-- ORDEM / TRAVAS: o gatilho le o estado sem travar a linha (residuo M-5, nota em produto-acabado-importado.md): confirmar o CQ e excluir o produto AO MESMO TEMPO pode deixar o CQ confirmado
--   num card sem produto; raro, dano baixo, sem teste de 2 conexoes. CREATE TRIGGER pega SHARE ROW EXCLUSIVE nas 2 tabelas por milissegundos (lock_timeout 3s); aplicar em horario calmo.
--   Banco ANTES do site (o site antigo so ganha a recusa). Cita objeto de OUTRA frente: _grade_comprado_dono (E2, 999710) - o _down_drop da 999710 recusa com esta no ar (LIFO: esta sai antes).
-- Como alguem fura esta trava? (1) Pelo nucleo, pelo wrapper ou por DELETE direto: 3 testes. (2) Desfazendo o CQ e excluindo em seguida: e o caminho legitimo (deixa autor na Auditoria).
--   (3) Desligando o produto do card antes: vinculo_com_oc recusa com estado diferente de livre; a chave 999890 tira o UPDATE direto. (4) Excluindo o CARD antes: CQ confirmado implica CAD,
--   e o CAD segura o card por FK (23503). (5) Corrida: residuo M-5 acima.
-- VOLTA: supabase/rollback/20261231999807_seg_b_produto_grade_real_down.sql (FREIO: a funcao do gatilho vira passa-direto; os gatilhos ficam) e _down_drop.sql (apaga gatilhos e funcao).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_md5 text;
  v_tab text;
BEGIN
  IF to_regprocedure('public._grade_comprado_dono(text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'segb807_guarda: falta a funcao do dono da grade (999710 da E2)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.produtos_acabados') IS NULL OR to_regclass('public.produtos_importados') IS NULL THEN
    RAISE EXCEPTION 'segb807_guarda: faltam as tabelas de produto' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados'] LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || v_tab)::regclass AND t.tgname = 'trg_aac_real_produto_excluir' AND NOT t.tgisinternal)
       AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || v_tab)::regclass AND t.tgname = 'trg_aac_real_produto_excluir' AND NOT t.tgisinternal
                         AND t.tgfoid = to_regprocedure('public.fn_seg_produto_grade_real()')) THEN
      RAISE EXCEPTION 'segb807_gatilho: trg_aac_real_produto_excluir ja existe em % e nao e desta migration - outra frente usou o nome', v_tab USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_seg_produto_grade_real()') IS NOT NULL THEN
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_produto_grade_real()');
    IF v_md5 NOT IN ('bc6964dd039f2d673cf9b0ae9f215930', '4daa49b6c1d63e6c612ba215307c44fb') THEN
      RAISE EXCEPTION 'segb807_guarda: fn_seg_produto_grade_real com texto inesperado (%) - outra frente mexeu', v_md5 USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_produto_grade_real()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_fam text;
  v_estado text;
  v_hint text;
BEGIN
  -- sem JWT (migration, psql, servidor, cron): passa. O criterio e auth.uid(), que atravessa funcao DEFINER. Reset e exclusao de loja nem disparam gatilho.
  IF auth.uid() IS NULL THEN
    RETURN OLD;
  END IF;
  -- a familia vem da tabela que disparou; tabela inesperada recusa (nunca cai em PI por padrao)
  IF TG_TABLE_NAME = 'produtos_acabados' THEN
    v_fam := 'pa';
  ELSIF TG_TABLE_NAME = 'produtos_importados' THEN
    v_fam := 'pi';
  ELSE
    RAISE EXCEPTION 'produto_grade_real_tabela: gatilho em tabela inesperada (%)', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  v_estado := public._grade_comprado_dono(v_fam, OLD.id) ->> 'estado';
  IF v_estado IS DISTINCT FROM 'real' THEN
    RETURN OLD;
  END IF;
  -- grade real (recebido ou CQ confirmado): recusa para todo JWT, super admin inclusive. O nome so vai para quem e da loja do produto (ou super admin).
  IF OLD.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT coalesce(public.is_super_admin(), false) THEN
    v_hint := '';
  ELSE
    v_hint := coalesce(OLD.nome, '');
  END IF;
  RAISE EXCEPTION 'produto_com_grade_real' USING ERRCODE = 'P0001', HINT = v_hint;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_produto_grade_real() FROM PUBLIC, anon, authenticated;

DO $gat$
DECLARE
  v_tab text;
BEGIN
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = ('public.' || v_tab)::regclass AND t.tgname = 'trg_aac_real_produto_excluir' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                      AND t.tgfoid = to_regprocedure('public.fn_seg_produto_grade_real()') AND t.tgtype = 11) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_aac_real_produto_excluir ON public.%I', v_tab);
      EXECUTE format('CREATE TRIGGER trg_aac_real_produto_excluir BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_seg_produto_grade_real()', v_tab);
    END IF;
  END LOOP;
END
$gat$;

DO $pos$
DECLARE
  v_md5 text;
  v_ok boolean;
  v_tab text;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_produto_grade_real()');
  IF v_md5 IS DISTINCT FROM 'bc6964dd039f2d673cf9b0ae9f215930' THEN
    RAISE EXCEPTION 'segb807_pos: md5 vivo de fn_seg_produto_grade_real = %', v_md5 USING ERRCODE = 'P0001';
  END IF;
  SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' INTO v_ok FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_produto_grade_real()');
  IF v_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'segb807_pos: fn_seg_produto_grade_real nao ficou DEFINER com search_path = public' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', to_regprocedure('public.fn_seg_produto_grade_real()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.fn_seg_produto_grade_real()'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public.fn_seg_produto_grade_real()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'segb807_pos: fn_seg_produto_grade_real ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = ('public.' || v_tab)::regclass AND t.tgname = 'trg_aac_real_produto_excluir' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                      AND t.tgfoid = to_regprocedure('public.fn_seg_produto_grade_real()') AND t.tgtype = 11) THEN
      RAISE EXCEPTION 'segb807_pos: gatilho trg_aac_real_produto_excluir ausente ou diferente do esperado em % (BEFORE DELETE, por linha, ligado)', v_tab USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
