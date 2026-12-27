-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 6: criar o produto JA LIGADO ao card + produto de card INTERNO nao entra em OC (20261231999804).
-- O FURO (levantamento L1, itens 2 e 3): a tela criava o produto (RPC de hoje, que nao aceita card) e DEPOIS ligava por UPDATE direto de modelo_id; se a ligacao era
--   recusada, uma exclusao compensatoria apagava o produto (janela entre a releitura e o DELETE); e o UPDATE direto ligava produto COM OC a card Interno (ficava preso).
--   Alem disso (I-4, R-8): card revenda/importado com produto LIVRE vira Interno (troca permitida de proposito, regra da E2) e o produto entrava em OC pelas 3 portas.
-- O QUE FAZ:
--   (a) criar_produto_no_card(_familia text, _modelo_id uuid, _dados jsonb) (wrapper, EXECUTE para authenticated) + _criar_produto_no_card_core (fechado). _familia = pa ou pi.
--       Wrapper: login -> modulo da familia (mesmo portao dos salvar_produto_*, mensagem ASCII) -> pagina (EDITAR a do produto OU criacao_planejamento) -> so entao o nucleo.
--       Nucleo: card DA LOJA (id de outra loja e id que nao existe dao a mesma recusa P0002 nao_encontrado: modelo) -> trava na ordem unica (card antes do produto) -> origem do
--       card coerente com a familia (revenda <-> pa, importado <-> pi; senao P0001 vinculo_origem) -> card sem produto em NENHUMA familia (P0001 card_ja_tem_produto) ->
--       cria pelo nucleo de salvar_produto_* (sem mexer nele) -> liga (UPDATE de modelo_id) -> devolve o id.
--       OBRIGATORIOS (medido): o caminho antigo (criar + UPDATE direto de modelo_id) NUNCA recusa por campo obrigatorio: a criacao do produto novo nao leva a trava e a trava do
--       UPDATE direto trata o vinculo sozinho como "nao e mudanca da pessoa". Conferir os obrigatorios aqui seria mais RIGIDO que hoje (recusaria criar o produto de um card cujo campo
--       obrigatorio ja estava vazio): muda o que a pessoa ve. A RPC mantem o mesmo resultado de hoje (teste de paridade com o caminho antigo).
--       Qualquer recusa desfaz TUDO: nao existe mais produto novo sem card. O INSERT do produto e o UPDATE do vinculo saem pelo fn_audit das tabelas, com o autor do JWT.
--   (b) fn_seg_vinculo_origem() + gatilho trg_aad_vinculo_origem (BEFORE INSERT OR UPDATE OF modelo_id) em produtos_acabados e produtos_importados: produto cujo estado
--       nao e livre (tem OC ou grade real) NAO liga a card Interno (P0001 vinculo_origem_interno). Vale para todo chamador (dono do banco inclusive). TRAVA o card (FOR SHARE) ANTES
--       de ler a origem (rodada 1, M-1): sem isto, ligar um produto com OC e trocar a origem do card para Interno ao mesmo tempo, cada um sem ver o COMMIT do outro, deixavam
--       o produto preso a card Interno. FOR SHARE (como o gatilho do item) e nao NO KEY UPDATE: quem liga ja segura a trava consultiva do card, entao dois ligar nunca seguram
--       o card juntos, e o AFTER que copia a REF sobe a trava na mesma transacao. Gatilho novo de proposito (nao entra na cadeia de md5 da 999755).
--   (c) fn_seg_oc_card_interno() + gatilho trg_aad_oc_card_interno (BEFORE INSERT OR UPDATE OF <coluna do produto>) em ocs_p_acabado_itens e ocs_importado_itens:
--       com JWT, item de OC cujo produto esta em card Interno = P0001 oc_card_interno (as 3 portas: fazer pedido, salvar a OC, vincular a OC). TRAVA o card (FOR SHARE) ANTES de
--       ler a origem: o Fazer pedido trava so o produto, e sem isto a corrida "trocar a origem x Fazer pedido" deixaria item de OC em card Interno. Custo: no Fazer pedido a ordem
--       passa a produto -> card; 40P01 raro contra quem trava card -> produto e aceito (nada grava; a tela traduz e a pessoa repete). A troca de origem para Interno NAO e recusada
--       aqui (regra da E2: com produto livre passa). Sem JWT passa. WHEN nao cabe em gatilho de INSERT que olha OLD: o corte "produto nao mudou" e a primeira linha da funcao.
-- ORDEM: o gatilho do item dispara depois do Lacrado do item (aab) e antes dos de loja e unicidade; o do vinculo, depois dos da E2 e antes do de loja do modelo.
--   CREATE TRIGGER pega SHARE ROW EXCLUSIVE nas 4 tabelas por milissegundos (lock_timeout 3s): aplicar em horario calmo; 55P03 = nada gravou, repetir. Banco ANTES do site.
-- VOLTA: supabase/rollback/20261231999804_seg_b_criar_e_ligar_down.sql (FREIO: as 2 funcoes de gatilho viram passa-direto; a RPC fica) e _down_drop.sql (apaga tudo).
--   Os dois RECUSAM (segb804_chave_viva) enquanto a chave que tira o UPDATE direto de modelo_id estiver viva: volte a chave antes.
-- Como alguem fura esta trava? (1) Ligando por UPDATE direto: ate a chave, os gatilhos seguram o que importa (produto com OC em card Interno) e a chave tira o caminho.
--   (2) RPC com card ou dados de outra loja: recusa de loja. (3) Criando pela RPC antiga e ligando depois: sem a coluna, nao liga. (4) Trocando a origem depois: recusa no item.
--   Residuo: produto LIVRE ligado a card Interno por UPDATE direto passa ate a chave, mas nao entra em OC.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_md5 text;
  v_pino text;
  v_sig text;
  v_tab text;
  v_nome text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY['public._grade_comprado_travar(uuid[],text,uuid[])', 'public._grade_comprado_dono(text,uuid)', 'public._seg_exige_pagina(text[])', 'public._salvar_produto_acabado_core(uuid,jsonb,jsonb)',
                               'public._salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', 'public.tenant_module_enabled(text)'] LOOP
    IF to_regprocedure(v_sig) IS NULL THEN
      RAISE EXCEPTION 'segb804_guarda: falta % - aplique antes as migrations de que esta depende', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regclass('public.ocs_p_acabado_itens') IS NULL OR to_regclass('public.ocs_importado_itens') IS NULL
     OR to_regclass('public.produtos_acabados') IS NULL OR to_regclass('public.produtos_importados') IS NULL THEN
    RAISE EXCEPTION 'segb804_guarda: faltam as tabelas de produto ou de item de OC' USING ERRCODE = 'P0001';
  END IF;
  -- funcoes de gatilho ja existentes: so o texto desta migration, o do passa-direto do _down ou o da ida ANTES do FOR SHARE da rodada 1 (3b74e215, so existe em copias locais que aplicaram o 1o texto)
  FOREACH v_sig IN ARRAY ARRAY['public.fn_seg_vinculo_origem()', 'public.fn_seg_oc_card_interno()'] LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
      IF v_md5 NOT IN ('e048b0ed4960a76512d31c10ed71bce2', '3b74e2150c38d0043c42d094c9bc57b1', '5a535cfddf9efad0e050cdb15658dbd7', 'ec88802f51426f5c940fd26fee9b268b') THEN
        RAISE EXCEPTION 'segb804_guarda: % com texto inesperado (%) - outra frente mexeu', v_sig, v_md5 USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- wrapper e nucleo ja existentes: so o texto desta migration (uma reaplicacao nao sobrescreve em silencio outra versao)
  FOREACH v_sig IN ARRAY ARRAY['public.criar_produto_no_card(text,uuid,jsonb)', 'public._criar_produto_no_card_core(text,uuid,jsonb)'] LOOP
    IF to_regprocedure(v_sig) IS NOT NULL THEN
      SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
      v_pino := CASE v_sig WHEN 'public.criar_produto_no_card(text,uuid,jsonb)' THEN 'e1bae0436ea2872059ecbd121cf9b579' ELSE 'c7e94617eff3fae7c9b6f48a7089212a' END;
      IF v_md5 IS DISTINCT FROM v_pino THEN
        RAISE EXCEPTION 'segb804_guarda: % com texto inesperado (%) - outra frente mexeu', v_sig, v_md5 USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- o nome do gatilho nao pode ser de outra frente
  FOREACH v_tab IN ARRAY ARRAY['produtos_acabados', 'produtos_importados', 'ocs_p_acabado_itens', 'ocs_importado_itens'] LOOP
    v_nome := CASE WHEN v_tab LIKE 'produtos_%' THEN 'trg_aad_vinculo_origem' ELSE 'trg_aad_oc_card_interno' END;
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || v_tab)::regclass AND t.tgname = v_nome AND NOT t.tgisinternal
                 AND t.tgfoid NOT IN (to_regprocedure('public.fn_seg_vinculo_origem()'), to_regprocedure('public.fn_seg_oc_card_interno()'))) THEN
      RAISE EXCEPTION 'segb804_gatilho: % ja existe em % e nao e desta migration - outra frente usou o nome', v_nome, v_tab USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._criar_produto_no_card_core(_familia text, _modelo_id uuid, _dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_tenant uuid;
  v_origem text;
  v_esperada text;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  -- 1) o card da loja de quem chama: id de outra loja e id que nao existe dao a MESMA recusa (sem oraculo)
  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- 2) ordem unica de travas (card antes do produto); duas pessoas criando para o mesmo card esperam aqui
  PERFORM public._grade_comprado_travar(ARRAY[_modelo_id], _familia, NULL);
  -- 3) origem e produto lidos DEPOIS da trava (quem chegou antes ja gravou)
  SELECT m.origem INTO v_origem FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  v_esperada := CASE _familia WHEN 'pa' THEN 'revenda' ELSE 'importado' END;
  IF v_origem IS DISTINCT FROM v_esperada THEN
    RAISE EXCEPTION 'vinculo_origem' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.produtos_acabados p WHERE p.modelo_id = _modelo_id)
     OR EXISTS (SELECT 1 FROM public.produtos_importados p WHERE p.modelo_id = _modelo_id) THEN
    RAISE EXCEPTION 'card_ja_tem_produto' USING ERRCODE = 'P0001';
  END IF;
  IF _familia = 'pa' THEN
    v_id := public._salvar_produto_acabado_core(NULL, _dados, '[]'::jsonb);
    UPDATE public.produtos_acabados SET modelo_id = _modelo_id WHERE id = v_id;
  ELSE
    v_id := public._salvar_produto_importado_core(NULL, _dados, '[]'::jsonb, '[]'::jsonb);
    UPDATE public.produtos_importados SET modelo_id = _modelo_id WHERE id = v_id;
  END IF;
  RETURN v_id;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public._criar_produto_no_card_core(text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.criar_produto_no_card(_familia text, _modelo_id uuid, _dados jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF _familia IS DISTINCT FROM 'pa' AND _familia IS DISTINCT FROM 'pi' THEN
    RAISE EXCEPTION 'criar_produto_familia: use pa ou pi' USING ERRCODE = 'P0001';
  END IF;
  -- as guardas que o DEFINER desligaria: modulo da familia e permissao de PAGINA, antes de qualquer busca
  IF _familia = 'pa' THEN
    IF NOT public.tenant_module_enabled('produto_acabado') THEN
      RAISE EXCEPTION 'Modulo produto_acabado nao habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
    PERFORM public._seg_exige_pagina('criacao_produto_acabado', 'criacao_planejamento');
  ELSE
    IF NOT public.tenant_module_enabled('produto_importado') THEN
      RAISE EXCEPTION 'Modulo produto_importado nao habilitado para esta loja' USING ERRCODE = '42501';
    END IF;
    PERFORM public._seg_exige_pagina('criacao_produto_importado', 'criacao_planejamento');
  END IF;
  RETURN public._criar_produto_no_card_core(_familia, _modelo_id, _dados);
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.criar_produto_no_card(text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.criar_produto_no_card(text, uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.fn_seg_vinculo_origem()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_origem text;
BEGIN
  IF NEW.modelo_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.modelo_id IS NOT DISTINCT FROM OLD.modelo_id THEN
    RETURN NEW;
  END IF;
  -- so o card da MESMA loja e lido (card de outra loja segue para o gatilho de loja do modelo, que recusa com o texto de hoje)
  -- trava o card (FOR SHARE) ANTES de ler a origem, em comandos separados: quem esta trocando a origem (UPDATE sem COMMIT) faz este ligar ESPERAR e, ao confirmar, a leitura seguinte ve a origem nova
  PERFORM 1 FROM public.modelos m WHERE m.id = NEW.modelo_id AND m.tenant_id = NEW.tenant_id FOR SHARE;
  SELECT m.origem INTO v_origem FROM public.modelos m WHERE m.id = NEW.modelo_id AND m.tenant_id = NEW.tenant_id;
  IF v_origem IS DISTINCT FROM 'interno' THEN
    RETURN NEW;
  END IF;
  IF coalesce(public._grade_comprado_dono(TG_ARGV[0], NEW.id) ->> 'estado', 'livre') = 'livre' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'vinculo_origem_interno' USING ERRCODE = 'P0001';
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_vinculo_origem() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_seg_oc_card_interno()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_prod uuid;
  v_modelo uuid;
  v_origem text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_ARGV[0] = 'pa' THEN
    v_prod := NEW.produto_acabado_id;
    IF TG_OP = 'UPDATE' AND v_prod IS NOT DISTINCT FROM OLD.produto_acabado_id THEN
      RETURN NEW;
    END IF;
  ELSE
    v_prod := NEW.produto_importado_id;
    IF TG_OP = 'UPDATE' AND v_prod IS NOT DISTINCT FROM OLD.produto_importado_id THEN
      RETURN NEW;
    END IF;
  END IF;
  IF v_prod IS NULL THEN
    RETURN NEW;
  END IF;
  -- o card do produto DA LOJA do item (produto de outra loja nao e lido: quem recusa e o gatilho de loja do item)
  IF TG_ARGV[0] = 'pa' THEN
    SELECT p.modelo_id INTO v_modelo FROM public.produtos_acabados p WHERE p.id = v_prod AND p.tenant_id = NEW.tenant_id;
  ELSE
    SELECT p.modelo_id INTO v_modelo FROM public.produtos_importados p WHERE p.id = v_prod AND p.tenant_id = NEW.tenant_id;
  END IF;
  IF v_modelo IS NULL THEN
    RETURN NEW;
  END IF;
  -- trava o card ANTES de ler a origem, em comandos separados: quem esta trocando a origem espera aqui (ou ja gravou e a leitura seguinte o ve)
  PERFORM 1 FROM public.modelos m WHERE m.id = v_modelo FOR SHARE;
  SELECT m.origem INTO v_origem FROM public.modelos m WHERE m.id = v_modelo;
  IF v_origem = 'interno' THEN
    RAISE EXCEPTION 'oc_card_interno' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_oc_card_interno() FROM PUBLIC, anon, authenticated;

DO $gat$
DECLARE
  g record;
BEGIN
  FOR g IN
    SELECT * FROM (VALUES
      ('produtos_acabados',   'trg_aad_vinculo_origem',  'public.fn_seg_vinculo_origem()',  'pa', 'modelo_id'),
      ('produtos_importados', 'trg_aad_vinculo_origem',  'public.fn_seg_vinculo_origem()',  'pi', 'modelo_id'),
      ('ocs_p_acabado_itens', 'trg_aad_oc_card_interno', 'public.fn_seg_oc_card_interno()', 'pa', 'produto_acabado_id'),
      ('ocs_importado_itens', 'trg_aad_oc_card_interno', 'public.fn_seg_oc_card_interno()', 'pi', 'produto_importado_id')
    ) AS x(tab, nome, fn, fam, col)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = ('public.' || g.tab)::regclass AND t.tgname = g.nome AND NOT t.tgisinternal AND t.tgenabled = 'O'
                      AND t.tgfoid = to_regprocedure(g.fn) AND t.tgtype = 23 AND pg_get_triggerdef(t.oid) LIKE '%' || g.col || '%' || g.fam || '%') THEN
      EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', g.nome, g.tab);
      EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON public.%I FOR EACH ROW EXECUTE FUNCTION %s(%L)', g.nome, g.col, g.tab, replace(g.fn, '()', ''), g.fam);
    END IF;
  END LOOP;
END
$gat$;

DO $pos$
DECLARE
  v_sig text;
  v_ok boolean;
  v_md5 text;
  v_pino text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY['public.criar_produto_no_card(text,uuid,jsonb)', 'public._criar_produto_no_card_core(text,uuid,jsonb)', 'public.fn_seg_vinculo_origem()', 'public.fn_seg_oc_card_interno()'] LOOP
    SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' INTO v_ok FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
    IF v_ok IS NOT TRUE THEN
      RAISE EXCEPTION 'segb804_pos: % nao ficou DEFINER com search_path = public', v_sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(v_sig), 'EXECUTE') OR has_function_privilege('anon', to_regprocedure(v_sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'segb804_pos: % ficou com EXECUTE aberto para PUBLIC ou anon (inv. 9)', v_sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('authenticated', to_regprocedure(v_sig), 'EXECUTE') IS DISTINCT FROM (v_sig = 'public.criar_produto_no_card(text,uuid,jsonb)') THEN
      RAISE EXCEPTION 'segb804_pos: EXECUTE de authenticated em % esta errado (so o wrapper pode ter)', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o texto vivo das 4 funcoes e o desta migration (pino de md5)
  FOREACH v_sig IN ARRAY ARRAY['public.criar_produto_no_card(text,uuid,jsonb)', 'public._criar_produto_no_card_core(text,uuid,jsonb)', 'public.fn_seg_vinculo_origem()', 'public.fn_seg_oc_card_interno()'] LOOP
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
    v_pino := CASE v_sig WHEN 'public.criar_produto_no_card(text,uuid,jsonb)' THEN 'e1bae0436ea2872059ecbd121cf9b579' WHEN 'public._criar_produto_no_card_core(text,uuid,jsonb)' THEN 'c7e94617eff3fae7c9b6f48a7089212a'
                                          WHEN 'public.fn_seg_vinculo_origem()' THEN 'e048b0ed4960a76512d31c10ed71bce2' ELSE 'ec88802f51426f5c940fd26fee9b268b' END;
    IF v_md5 IS DISTINCT FROM v_pino THEN
      RAISE EXCEPTION 'segb804_pos: md5 vivo de % = %', v_sig, v_md5 USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgname IN ('trg_aad_vinculo_origem', 'trg_aad_oc_card_interno') AND NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgtype = 23
        AND t.tgfoid IN (to_regprocedure('public.fn_seg_vinculo_origem()'), to_regprocedure('public.fn_seg_oc_card_interno()'))) <> 4 THEN
    RAISE EXCEPTION 'segb804_pos: os 4 gatilhos (2 em produtos, 2 nos itens de OC) nao ficaram ligados' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
