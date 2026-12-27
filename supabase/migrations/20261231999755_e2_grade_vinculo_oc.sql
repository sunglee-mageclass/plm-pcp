-- E2: GRADE DO PRODUTO ACABADO/IMPORTADO <-> CARD EM MAO DUPLA (Deploy E, parte d) - Tarefa 6, correcao F1 + F1c: vinculo produto-card travado com pedido e um produto por card (20261231999755).
-- GERADA por .superpowers/sdd/2026-12-26-grade-pa-pi/mig/gerar-e2.mjs (alvo 755) a partir do texto VIVO (pg_get_functiondef) da copia - NUNCA editar os corpos a mao (mude o gerador e gere de novo).
-- O QUE FAZ: 2 funcoes internas NOVAS (EXECUTE fechado) + nenhuma funcao REDEFINIDA:
--   novas: _grade_comprado_vinculo_trava, _grade_comprado_um_produto_trava.
--   (1) Correcao F1 (Tarefa 6): o produto comprado (acabado ou importado) que JA tem card e esta em estado de pedido (OC encomendada), de recebimento ou de controle de qualidade confirmado nao desliga nem troca de card por UPDATE de modelo_id:
--     o gatilho trg_aac_e2_vinculo_oc (BEFORE UPDATE OF modelo_id, por linha, so quando o card antigo existia e o vinculo muda) recusa P0001 'vinculo_com_oc' para qualquer papel e qualquer chamador que mude modelo_id por UPDATE,
--     sem trava dentro do gatilho. Fecha o desvio de 3 passos que driblava a recusa da troca de origem do card (desligar o produto, trocar a origem, religar). NAO cobre: nulo -> card (liga) nem a exclusao do card.
--     Nulo -> card passa (botao 'Criar card em Planejamento' e produto novo; ja era assim). Excluir o card NAO e bloqueado (a chave estrangeira solta o produto com o card ja apagado; o gatilho pula): comportamento de hoje, mantido por decisao do dono.
--     Produto lacrado segue recusado pelo gatilho do Lacrado, que roda antes (trg_aab_lacrado_produto) e mantem o proprio codigo.
--   (2) Correcao F1c (Tarefa 6): UM card tem no maximo UM produto, acabado OU importado (espelho 1:1, invariante 13). O gatilho trg_aac_e2_card_um_produto (BEFORE INSERT OR UPDATE OF modelo_id, por linha, quando modelo_id nao e nulo)
--     recusa P0001 'card_ja_tem_produto' ao ligar um produto a um card que ja tem produto da OUTRA tabela (na mesma tabela quem garante e o gatilho de unicidade dela). Fecha a variante do F1: um produto livre ligado ao card de um produto com pedido
--     fazia o estado do card ser lido do produto livre e liberava a troca de origem. Garante so isto: nao cobre dado ja existente (0 cards com os dois na copia; contar no Passo 0) nem escrita que desligue o gatilho.
--     ORDEM DE TRAVAS do gatilho novo: trava consultiva do card (a MESMA chave da trava unica da grade: hashtext('cad:modelo_id:' || id do card)) e so depois a leitura da outra tabela; solta no fim da transacao. Ordem unica da frente:
--     consultiva do card -> consultiva do CAD -> linha do card -> linha do produto. No UPDATE direto a linha do produto ja esta travada ANTES do gatilho (o banco trava a linha antes dos gatilhos BEFORE), logo a ordem aqui e linha do produto -> consultiva do card.
--     Isso NAO cria deadlock nos caminhos das RPCs: os criadores de card (criar card do produto, replicar) ligam a um card NOVO que so eles conhecem, e o Salvar do card/produto so trava a linha de um produto que JA esta naquele card (e ai o gatilho nao pega trava nenhuma: o card nao muda).
--     Um ciclo de 2 partes exigiria uma RPC querendo a linha de um produto AINDA nao ligado ao card que ela trava; ciclo com uma 3a transacao (mover o mesmo produto entre dois cards) vira 40P01 de UMA delas e nunca grava errado.
--     Card de outra loja ou inexistente: o gatilho devolve sem travar nem ler (o gatilho de loja e a chave estrangeira recusam em seguida): nenhuma loja enxerga produto de outra.
--   Funcoes novas internas (EXECUTE fechado); nenhuma funcao redefinida.
-- TRAVAS / JANELA: CREATE OR REPLACE FUNCTION (sem trava de tabela) e 4 CREATE TRIGGER em public.produtos_acabados, public.produtos_importados, public.produtos_acabados, public.produtos_importados (trava SHARE ROW EXCLUSIVE da tabela por milissegundos: bloqueia gravacao, nao leitura; lock_timeout 1500ms - se
--   houver gravacao longa em curso a ida desiste com 55P03 e basta repetir). Banco ANTES do site. Aceita o gatilho ja criado (idempotente).
-- VOLTA: supabase/rollback/20261231999755_e2_grade_vinculo_oc_down.sql (FREIO: apaga o(s) gatilho(s); as novas ficam inertes) e supabase/rollback/20261231999755_e2_grade_vinculo_oc_down_drop.sql (apaga as novas; exige SET app.confirmo_apagar_e2_grade='sim'). LIFO: antes da 999750_down, da 999740_down, da 999730_down, da 999720_down e da 999710_down
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._grade_comprado_vinculo_trava()   NOVA b52bda423fc26cc22337a380425f9b1f
--   public._grade_comprado_um_produto_trava()   NOVA b5ea3c396281af559fcf8fc6a89974d1
--   gatilho trg_aac_e2_vinculo_oc ON public.produtos_acabados -> public._grade_comprado_vinculo_trava()
--   gatilho trg_aac_e2_vinculo_oc ON public.produtos_importados -> public._grade_comprado_vinculo_trava()
--   gatilho trg_aac_e2_card_um_produto ON public.produtos_acabados -> public._grade_comprado_um_produto_trava()
--   gatilho trg_aac_e2_card_um_produto ON public.produtos_importados -> public._grade_comprado_um_produto_trava()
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
      ('public._grade_comprado_vinculo_trava()', 'b52bda423fc26cc22337a380425f9b1f'),
      ('public._grade_comprado_um_produto_trava()', 'b5ea3c396281af559fcf8fc6a89974d1')) AS t(sig, md5) LOOP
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
  -- gatilho trg_aac_e2_card_um_produto: se ja existe, tem de ser o desta migration (a mesma funcao); de outra frente, para
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_um_produto_trava()') AND t.tgenabled = 'O' AND t.tgtype = 23 AND pg_get_triggerdef(t.oid) ~ 'BEFORE INSERT OR UPDATE OF modelo_id ON .*produtos_acabados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_gat: o gatilho trg_aac_e2_card_um_produto ja existe com outra definicao - outra frente mexeu' USING ERRCODE = 'P0001';
  END IF;
  -- gatilho trg_aac_e2_card_um_produto: se ja existe, tem de ser o desta migration (a mesma funcao); de outra frente, para
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal) AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_um_produto_trava()') AND t.tgenabled = 'O' AND t.tgtype = 23 AND pg_get_triggerdef(t.oid) ~ 'BEFORE INSERT OR UPDATE OF modelo_id ON .*produtos_importados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_gat: o gatilho trg_aac_e2_card_um_produto ja existe com outra definicao - outra frente mexeu' USING ERRCODE = 'P0001';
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
  -- gatilho BEFORE UPDATE de modelo_id nos produtos comprados (acabado e importado): produto com pedido (OC), recebimento ou controle de qualidade confirmado nao desliga nem troca de card por UPDATE desta coluna (qualquer papel, qualquer chamador); fecha o desvio desligar, trocar a origem do card, religar.
  -- NAO cobre: ligar um produto sem card a um card (nulo para um card: fluxo da tela; a unicidade do card e de outro gatilho) nem a exclusao do card. SEM trava aqui dentro (a linha do produto ja esta travada por quem grava; pegar outra trava agora inverteria a ordem unica).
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

CREATE OR REPLACE FUNCTION public._grade_comprado_um_produto_trava()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_outro boolean;
BEGIN
  -- gatilho BEFORE de modelo_id nos produtos comprados (acabado e importado): um card tem no maximo UM produto, acabado OU importado (espelho 1:1 do card). Ligar um produto a um card que ja tem produto da OUTRA tabela e recusado (P0001 card_ja_tem_produto).
  -- Na mesma tabela quem garante a unicidade e o gatilho da propria tabela; aqui so a outra. Desligar (nulo) e repetir o mesmo card passam direto.
  IF NEW.modelo_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.modelo_id IS NOT DISTINCT FROM NEW.modelo_id THEN
      RETURN NEW;
    END IF;
  END IF;
  -- card de outra loja ou inexistente nao e assunto daqui (a conferencia de loja e a chave estrangeira recusam logo depois): esta funcao nunca revela produto de outra loja nem trava card alheio.
  IF NOT EXISTS (SELECT 1 FROM public.modelos m WHERE m.id = NEW.modelo_id AND m.tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;
  -- trava consultiva do card (a mesma chave que a trava unica da grade usa), solta no fim da transacao: um produto acabado e um importado ligando ao mesmo card ao mesmo tempo passam um de cada vez, e o segundo ja enxerga o primeiro.
  PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || NEW.modelo_id::text));
  IF TG_TABLE_NAME = 'produtos_acabados' THEN
    SELECT EXISTS (SELECT 1 FROM public.produtos_importados x WHERE x.modelo_id = NEW.modelo_id) INTO v_outro;
  ELSIF TG_TABLE_NAME = 'produtos_importados' THEN
    SELECT EXISTS (SELECT 1 FROM public.produtos_acabados x WHERE x.modelo_id = NEW.modelo_id) INTO v_outro;
  ELSE
    RAISE EXCEPTION 'card_um_produto_familia: use produtos_acabados ou produtos_importados' USING ERRCODE = 'P0001';
  END IF;
  IF v_outro THEN
    RAISE EXCEPTION 'card_ja_tem_produto' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._grade_comprado_vinculo_trava() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._grade_comprado_um_produto_trava() FROM PUBLIC, anon, authenticated;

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

-- gatilho trg_aac_e2_card_um_produto (so cria se ainda nao existe: a ida pode rodar 2x sem pegar a trava da tabela de novo)
DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_aac_e2_card_um_produto BEFORE INSERT OR UPDATE OF modelo_id ON public.produtos_acabados FOR EACH ROW WHEN (NEW.modelo_id IS NOT NULL) EXECUTE FUNCTION public._grade_comprado_um_produto_trava();
  END IF;
END
$gat$;

-- gatilho trg_aac_e2_card_um_produto (so cria se ainda nao existe: a ida pode rodar 2x sem pegar a trava da tabela de novo)
DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_aac_e2_card_um_produto BEFORE INSERT OR UPDATE OF modelo_id ON public.produtos_importados FOR EACH ROW WHEN (NEW.modelo_id IS NOT NULL) EXECUTE FUNCTION public._grade_comprado_um_produto_trava();
  END IF;
END
$gat$;

-- Pos-condicao: md5 de cada funcao, ACL das redefinidas igual a de antes, novas DEFINER com search_path = public e EXECUTE fechado para PUBLIC, anon e authenticated (inv. 9)
DO $pos$
DECLARE
  f record;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('public._grade_comprado_vinculo_trava()', 'b52bda423fc26cc22337a380425f9b1f'),
      ('public._grade_comprado_um_produto_trava()', 'b5ea3c396281af559fcf8fc6a89974d1')) AS t(sig, md5) LOOP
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
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_acabados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_um_produto_trava()') AND t.tgenabled = 'O' AND t.tgtype = 23 AND pg_get_triggerdef(t.oid) ~ 'BEFORE INSERT OR UPDATE OF modelo_id ON .*produtos_acabados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_pos: o gatilho trg_aac_e2_card_um_produto nao ficou como esperado (existe, ligado, antes/por linha/update, na funcao certa)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.produtos_importados') AND t.tgname = 'trg_aac_e2_card_um_produto' AND NOT t.tgisinternal AND t.tgfoid = to_regprocedure('public._grade_comprado_um_produto_trava()') AND t.tgenabled = 'O' AND t.tgtype = 23 AND pg_get_triggerdef(t.oid) ~ 'BEFORE INSERT OR UPDATE OF modelo_id ON .*produtos_importados FOR EACH ROW WHEN') THEN
    RAISE EXCEPTION 'e2g99755_pos: o gatilho trg_aac_e2_card_um_produto nao ficou como esperado (existe, ligado, antes/por linha/update, na funcao certa)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
