-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 6, correcao F1: vinculo produto-card travado com pedido (20261231999755).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo 755) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: 1 funcao interna NOVA (EXECUTE fechado) + nenhuma funcao REDEFINIDA:
--   novas: _grade_comprado_vinculo_trava.
--   Correcao F1 (Tarefa 6): o produto comprado (acabado ou importado) que JA tem card e esta em estado de pedido (OC encomendada), de recebimento ou de controle de qualidade confirmado nao desliga nem troca de card:
--     o gatilho trg_aac_e2_vinculo_oc (BEFORE UPDATE OF modelo_id, por linha, so quando o card antigo existia e o vinculo muda) recusa P0001 'vinculo_com_oc' para QUALQUER escritor (UPDATE direto, qualquer papel),
--     sem trava dentro do gatilho. Fecha o desvio de 3 passos que driblava a recusa da troca de origem do card (desligar o produto, trocar a origem, religar).
--   Nulo -> card passa (botao 'Criar card em Planejamento' e produto novo; ja era assim). Excluir o card NAO e bloqueado (a chave estrangeira solta o produto com o card ja apagado; o gatilho pula): comportamento de hoje, mantido por decisao do dono.
--   Produto lacrado segue recusado pelo gatilho do Lacrado, que roda antes (trg_aab_lacrado_produto) e mantem o proprio codigo. Funcao nova interna (EXECUTE fechado); nenhuma funcao redefinida.
-- TRAVAS / JANELA: CREATE OR REPLACE FUNCTION (sem trava de tabela) e 2 CREATE TRIGGER em public.produtos_acabados, public.produtos_importados (trava SHARE ROW EXCLUSIVE da tabela por milissegundos: bloqueia gravacao, nao leitura; lock_timeout 1500ms - se
--   houver gravacao longa em curso a ida desiste com 55P03 e basta repetir). Banco ANTES do site. Aceita o gatilho ja criado (idempotente).
-- VOLTA: supabase/rollback/20261231999755_e2_grade_vinculo_oc_down.sql (FREIO: apaga o(s) gatilho(s); as novas ficam inertes) e supabase/rollback/20261231999755_e2_grade_vinculo_oc_down_drop.sql (apaga as novas; exige SET app.confirmo_apagar_e2_grade='sim'). LIFO: antes da 999750_down, da 999740_down, da 999730_down, da 999720_down e da 999710_down
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._grade_comprado_vinculo_trava()   NOVA eaf156992ee7aa51ca22dbe942c25817
--   gatilho trg_aac_e2_vinculo_oc ON public.produtos_acabados -> public._grade_comprado_vinculo_trava()
--   gatilho trg_aac_e2_vinculo_oc ON public.produtos_importados -> public._grade_comprado_vinculo_trava()
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  f record;
  v text;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_produto_do_card(uuid)', 'fb670e69d4b8a7079b936f185d25486a'),
      ('public._grade_comprado_dono(text,uuid)', '03b53cc325a82bf94da070af5671e03c'),
      ('public._grade_comprado_canon(jsonb)', 'b1c2a7b7b49f1c7a941891ac90952ecf'),
      ('public._grade_comprado_prop_canon(jsonb)', '838f25850400f0ea7c4d94a02ff1abf2'),
      ('public._grade_comprado_confere(uuid,jsonb,jsonb)', 'cba41b826c1d5519f3c86dcfe2c94ecc'),
      ('public._grade_comprado_linhas_do_produto(text,uuid)', '37ca44a6ed631d7598e4f21dfca7d119'),
      ('public._grade_comprado_travar(uuid[],text,uuid[])', '94c7861e896800225a44483c124ff6ba')) AS t(sig, md5) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
    IF v IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g99755_dep: % com md5 inesperado (%) - aplique antes a 999710', f.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public._e1_grade_gravar(uuid,jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'e2g99755_dep: gravacao unica da grade ou registro de auditoria ausente' USING ERRCODE = 'P0001';
  END IF;
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_vinculo_trava()', 'eaf156992ee7aa51ca22dbe942c25817')) AS t(sig, md5) LOOP
    IF to_regprocedure(f.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(f.sig)));
      IF v IS DISTINCT FROM f.md5 THEN
        RAISE EXCEPTION 'e2g99755_nova: % ja existe com texto inesperado (md5 %)', f.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- gatilho trg_aac_e2_vinculo_oc: se ja existe, tem de ser o desta migration (a mesma funcao); de outra frente, para
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_vinculo_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF modelo_id ON .*produtos_acabados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_gat: o gatilho trg_aac_e2_vinculo_oc ja existe com outra definicao - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
  -- gatilho trg_aac_e2_vinculo_oc: se ja existe, tem de ser o desta migration (a mesma funcao); de outra frente, para
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_vinculo_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF modelo_id ON .*produtos_importados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_gat: o gatilho trg_aac_e2_vinculo_oc ja existe com outra definicao - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._grade_comprado_vinculo_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_fam text;
BEGIN
  -- gatilho BEFORE de modelo_id nos produtos comprados (acabado e importado): produto com pedido (OC) ou recebimento nao desliga nem troca de card, por nenhum caminho (fecha o desvio desligar, trocar a origem do card, religar).
  -- SEM trava aqui dentro (a linha do produto ja esta travada por quem grava; pegar outra trava agora inverteria a ordem unica). Ligar um produto que ainda nao tem card (nulo para um card) NAO passa por aqui: e o fluxo da tela.
  IF OLD.modelo_id IS NULL OR OLD.modelo_id IS NOT DISTINCT FROM NEW.modelo_id THEN
    RETURN NEW;
  END IF;
  -- exclusao do card: a chave estrangeira solta o produto (nulo) com o card ja apagado; isso nao e desligar na mao (ja era assim antes desta regra) e nao se recusa aqui. Quem desliga na mao tem o card vivo e nao escapa.
  IF NEW.modelo_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = OLD.modelo_id) THEN
    RETURN NEW;
  END IF;
  v_fam := CASE TG_TABLE_NAME WHEN 'produtos_acabados' THEN 'pa' WHEN 'produtos_importados' THEN 'pi' ELSE NULL END;
  IF v_fam IS NULL THEN
    RAISE EXCEPTION 'vinculo_familia: use produtos_acabados ou produtos_importados' USING ERRCODE = 'P0001';
  END IF;
  -- o mesmo criterio da troca de origem do card: qualquer estado diferente de livre (pedido encomendado, recebido ou controle de qualidade confirmado)
  IF (public._grade_comprado_dono(v_fam, OLD.id) ->> 'estado') IS DISTINCT FROM 'livre' THEN
    RAISE EXCEPTION 'vinculo_com_oc' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._grade_comprado_vinculo_trava() FROM PUBLIC, anon, authenticated;

-- gatilho trg_aac_e2_vinculo_oc (so cria se ainda nao existe: a ida pode rodar 2x sem pegar a trava da tabela de novo)
DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_aac_e2_vinculo_oc BEFORE UPDATE OF modelo_id ON public.produtos_acabados FOR EACH ROW WHEN (OLD.modelo_id IS NOT NULL AND OLD.modelo_id IS DISTINCT FROM NEW.modelo_id) EXECUTE FUNCTION public._grade_comprado_vinculo_trava();
  END IF;
END
$gat$;

-- gatilho trg_aac_e2_vinculo_oc (so cria se ainda nao existe: a ida pode rodar 2x sem pegar a trava da tabela de novo)
DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_aac_e2_vinculo_oc BEFORE UPDATE OF modelo_id ON public.produtos_importados FOR EACH ROW WHEN (OLD.modelo_id IS NOT NULL AND OLD.modelo_id IS DISTINCT FROM NEW.modelo_id) EXECUTE FUNCTION public._grade_comprado_vinculo_trava();
  END IF;
END
$gat$;

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_vinculo_trava()', 'eaf156992ee7aa51ca22dbe942c25817')) AS t(sig, md5) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(f.sig))) IS DISTINCT FROM f.md5 THEN
      RAISE EXCEPTION 'e2g99755_pos: % nao ficou no texto esperado', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT (SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' FROM pg_proc p WHERE p.oid = to_regprocedure(f.sig)) THEN
      RAISE EXCEPTION 'e2g99755_pos: % sem DEFINER ou sem search_path = public', f.sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
       OR has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'e2g99755_pos: % ficou com EXECUTE aberto (inv. 9)', f.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_vinculo_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF modelo_id ON .*produtos_acabados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_pos: o gatilho trg_aac_e2_vinculo_oc nao ficou como esperado (existe, ligado, antes/por linha/update, na funcao certa)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_vinculo_oc' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_vinculo_trava()') AND t.tgenabled = 'O' AND t.tgtype = 19 AND pg_get_triggerdef(t.oid) ~ 'BEFORE UPDATE OF modelo_id ON .*produtos_importados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_pos: o gatilho trg_aac_e2_vinculo_oc nao ficou como esperado (existe, ligado, antes/por linha/update, na funcao certa)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
