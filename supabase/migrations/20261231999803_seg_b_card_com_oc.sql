-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 4: card com produto em pedido de compra (OC) NAO se exclui (20261231999803).
-- DECISAO DO DONO (27/dez): bloquear a exclusao do card enquanto o produto (Acabado ou Importado) dele estiver numa OC, encomendada OU recebida.
-- O FURO (levantamento L1, provado na copia local): DELETE direto em modelos (as 3 telas apagam assim) apagava o card; o produto ficava com modelo_id nulo e
--   o item da OC seguia sem card, sem Kanban e sem grade espelhada. Nada olhava a OC.
-- O QUE FAZ:
--   (a) fn_seg_card_com_oc() (gatilho, DEFINER, search_path = public, EXECUTE fechado para PUBLIC, anon e authenticated) em BEFORE DELETE de modelos
--       (trg_aac_oc_card_excluir: depois do portao de pagina e do Lacrado, antes da Integracao e da captura da versao). Sem JWT (auth.uid() nulo: migration,
--       servidor, cron) passa. Com JWT: TRAVA primeiro as linhas dos produtos do card (FOR UPDATE, em comando proprio, PA e depois PI, por id) e SO ENTAO le
--       o item da OC: quem esta criando o item (Fazer pedido, Adicionar produto, vincular) espera a trava e a leitura seguinte ja o enxerga; quem chega depois
--       do DELETE espera o produto e cria o pedido num produto sem card. Se o produto tem item de OC (qualquer status): RAISE 'card_com_oc' (42501),
--       DETAIL = numero da OC, HINT = nome do card; DETAIL e HINT vazios se o card nao e da loja de quem chama e quem chama nao e super admin (como o Lacrado).
--       Card sem produto passa (a decisao e pela existencia do item, nunca pela origem do card). Vale tambem para super admin (R-2).
--   (b) cards_com_oc(uuid[]) (wrapper, EXECUTE para authenticated) + _cards_com_oc_core(uuid[]) (so leitura, DEFINER, EXECUTE fechado): devolve (modelo_id,
--       oc_numero) dos cards da loja de quem chama que tem produto em OC; login obrigatorio (42501 nao_autenticado); no maximo 2.000 ids por chamada
--       (P0001 cards_com_oc_muitos; a tela manda em blocos). E a fonte da tela: o embed do produto devolve vazio SEM erro com o modulo Produto Acabado
--       desligado, e a trava do banco vale mesmo assim. Sem portao de modulo nem de pagina (leitura devolve so o numero de card que o usuario ja enxerga).
-- CASCATA / RESET (R-2): nao ha cascata de OC de PRODUTO a decidir: o item da OC aponta para o produto, produtos_*.modelo_id e SET NULL e as FKs que SAEM de
--   modelos sao NO ACTION ou SET NULL (medido). Excluir colecao ja recusa colecao_com_cards. Reset e exclusao de loja rodam com session_replication_role =
--   replica: o gatilho nem dispara (de proposito: a OC some junto). As FKs que ENTRAM em modelos com CASCADE (filhas do card) apagam junto, como sempre; uma delas
--   e o vinculo do TECIDO com OC (modelo_tecido_oc_links): fica FORA desta trava, como hoje (decisao do dono e ruling D9: a trava e sobre produto PA/PI).
-- ORDEM / TRAVAS: o DELETE ja tem o card travado (a linha e travada antes de rodar os gatilhos); a trava do produto vem depois (card -> produto, a ordem unica
--   das travas de compra). Fazer pedido trava so o produto e pode formar ciclo com este gatilho: o Postgres desfaz um dos dois com 40P01 e nada grava errado (por analise: o ciclo nao foi forcado; as 6 ordens da corrida, PA e PI, nao deram 40P01).
--   CREATE TRIGGER pega SHARE ROW EXCLUSIVE em modelos por milissegundos (lock_timeout 3s); aplicar em horario calmo. Banco ANTES do site (o site antigo so ganha a recusa).
-- VOLTA: supabase/rollback/20261231999803_seg_b_card_com_oc_down.sql (FREIO: a funcao do gatilho vira passa-direto; o gatilho e a RPC de leitura ficam)
--   e _down_drop.sql (apaga gatilho e as 3 funcoes).
-- Como alguem fura esta trava? (1) Desligando o produto do card antes de excluir: o gatilho de vinculo com OC ja recusa, e a Tarefa 8 tira o UPDATE direto.
--   (2) Trocando a origem do card: o gatilho de origem com OC ja recusa. (3) Pela corrida: teste de 2 conexoes. (4) Pelo reset de loja: de proposito.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_md5 text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_aac_oc_card_excluir' AND NOT t.tgisinternal)
     AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_aac_oc_card_excluir' AND NOT t.tgisinternal
                       AND t.tgfoid = to_regprocedure('public.fn_seg_card_com_oc()')) THEN
    RAISE EXCEPTION 'segb803_gatilho: trg_aac_oc_card_excluir ja existe em modelos e nao e desta migration - outra frente usou o nome' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_seg_card_com_oc()') IS NOT NULL THEN
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_card_com_oc()');
    IF v_md5 NOT IN ('e4169028baed5fa9e6b615cab54b833c', '5c969f3d56e5800d28af838ba827d1ea') THEN
      RAISE EXCEPTION 'segb803_guarda: fn_seg_card_com_oc com texto inesperado (%) - outra frente mexeu', v_md5 USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regclass('public.ocs_p_acabado_itens') IS NULL OR to_regclass('public.ocs_importado_itens') IS NULL
     OR to_regclass('public.produtos_acabados') IS NULL OR to_regclass('public.produtos_importados') IS NULL THEN
    RAISE EXCEPTION 'segb803_guarda: faltam as tabelas de produto ou de item de OC' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_card_com_oc()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_num text;
  v_achou boolean;
  v_det text;
  v_hint text;
BEGIN
  -- sem JWT (migration, psql, servidor, cron): passa. O criterio e auth.uid(), que atravessa funcao DEFINER. O reset de loja nem dispara gatilho.
  IF auth.uid() IS NULL THEN
    RETURN OLD;
  END IF;
  -- 1) trava as linhas dos produtos do card ANTES de olhar o item da OC, em comandos separados do passo 2 (a leitura seguinte enxerga o que ja foi gravado).
  --    Quem esta criando o item trava o mesmo produto: ou espera este DELETE, ou ja gravou e este gatilho o ve.
  PERFORM 1 FROM public.produtos_acabados p WHERE p.modelo_id = OLD.id ORDER BY p.id FOR UPDATE;
  PERFORM 1 FROM public.produtos_importados p WHERE p.modelo_id = OLD.id ORDER BY p.id FOR UPDATE;
  -- 2) item de OC de qualquer status (encomendado ou recebido); a decisao e pela EXISTENCIA do item, nunca pela origem do card
  SELECT o.numero::text INTO v_num
    FROM public.ocs_p_acabado_itens i
    JOIN public.ocs_p_acabado o ON o.id = i.oc_id
    JOIN public.produtos_acabados p ON p.id = i.produto_acabado_id
   WHERE p.modelo_id = OLD.id
   ORDER BY o.numero, i.id
   LIMIT 1;
  v_achou := FOUND;
  IF NOT v_achou THEN
    SELECT o.numero::text INTO v_num
      FROM public.ocs_importado_itens i
      JOIN public.ocs_importado o ON o.id = i.oc_id
      JOIN public.produtos_importados p ON p.id = i.produto_importado_id
     WHERE p.modelo_id = OLD.id
     ORDER BY o.numero, i.id
     LIMIT 1;
    v_achou := FOUND;
  END IF;
  IF NOT v_achou THEN
    RETURN OLD;
  END IF;
  IF OLD.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT coalesce(public.is_super_admin(), false) THEN
    v_det := '';
    v_hint := '';
  ELSE
    v_det := coalesce(v_num, '');
    v_hint := coalesce(OLD.nome, '');
  END IF;
  RAISE EXCEPTION 'card_com_oc' USING ERRCODE = '42501', DETAIL = v_det, HINT = v_hint;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_card_com_oc() FROM PUBLIC, anon, authenticated;

DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                  WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_aac_oc_card_excluir' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                    AND t.tgfoid = to_regprocedure('public.fn_seg_card_com_oc()') AND t.tgtype = 11) THEN
    DROP TRIGGER IF EXISTS trg_aac_oc_card_excluir ON public.modelos;
    CREATE TRIGGER trg_aac_oc_card_excluir BEFORE DELETE ON public.modelos FOR EACH ROW EXECUTE FUNCTION public.fn_seg_card_com_oc();
  END IF;
END
$gat$;

CREATE OR REPLACE FUNCTION public._cards_com_oc_core(_modelo_ids uuid[])
 RETURNS TABLE(modelo_id uuid, oc_numero text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_tenant uuid;
  v_n int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  v_n := coalesce(cardinality(_modelo_ids), 0);
  IF v_n > 2000 THEN
    RAISE EXCEPTION 'cards_com_oc_muitos' USING ERRCODE = 'P0001';
  END IF;
  IF v_n = 0 THEN
    RETURN;
  END IF;
  v_tenant := public.get_user_tenant_id();
  -- so cards da loja de quem chama (id de outra loja e id que nao existe dao a mesma resposta: nada). O numero e o MESMO do DETAIL da recusa do gatilho.
  RETURN QUERY
  SELECT m.id, x.numero
    FROM public.modelos m
   CROSS JOIN LATERAL (
     SELECT t.numero
       FROM (
         SELECT o.numero::text AS numero, 0 AS fam, i.id AS item
           FROM public.ocs_p_acabado_itens i
           JOIN public.ocs_p_acabado o ON o.id = i.oc_id
           JOIN public.produtos_acabados p ON p.id = i.produto_acabado_id
          WHERE p.modelo_id = m.id
         UNION ALL
         SELECT o.numero::text, 1, i.id
           FROM public.ocs_importado_itens i
           JOIN public.ocs_importado o ON o.id = i.oc_id
           JOIN public.produtos_importados p ON p.id = i.produto_importado_id
          WHERE p.modelo_id = m.id
       ) t
      ORDER BY t.fam, t.numero, t.item
      LIMIT 1
   ) x
   WHERE m.id = ANY (_modelo_ids) AND m.tenant_id = v_tenant
   ORDER BY m.id;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public._cards_com_oc_core(uuid[]) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cards_com_oc(_modelo_ids uuid[])
 RETURNS TABLE(modelo_id uuid, oc_numero text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
BEGIN
  RETURN QUERY SELECT c.modelo_id, c.oc_numero FROM public._cards_com_oc_core(_modelo_ids) c;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.cards_com_oc(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cards_com_oc(uuid[]) TO authenticated;

DO $pos$
DECLARE
  v_sig text;
  v_md5 text;
  v_ok boolean;
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_card_com_oc()');
  IF v_md5 IS DISTINCT FROM 'e4169028baed5fa9e6b615cab54b833c' THEN
    RAISE EXCEPTION 'segb803_pos: md5 vivo de fn_seg_card_com_oc = %', v_md5 USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_sig IN ARRAY ARRAY['public.fn_seg_card_com_oc()', 'public._cards_com_oc_core(uuid[])', 'public.cards_com_oc(uuid[])'] LOOP
    SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' INTO v_ok FROM pg_proc p WHERE p.oid = to_regprocedure(v_sig);
    IF v_ok IS NOT TRUE THEN
      RAISE EXCEPTION 'segb803_pos: % nao ficou DEFINER com search_path = public', v_sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('public', to_regprocedure(v_sig), 'EXECUTE') OR has_function_privilege('anon', to_regprocedure(v_sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'segb803_pos: % ficou com EXECUTE aberto para PUBLIC ou anon (inv. 9)', v_sig USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('authenticated', to_regprocedure(v_sig), 'EXECUTE') IS DISTINCT FROM (v_sig = 'public.cards_com_oc(uuid[])') THEN
      RAISE EXCEPTION 'segb803_pos: EXECUTE de authenticated em % esta errado (so o wrapper cards_com_oc pode ter)', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                  WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_aac_oc_card_excluir' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                    AND t.tgfoid = to_regprocedure('public.fn_seg_card_com_oc()') AND t.tgtype = 11) THEN
    RAISE EXCEPTION 'segb803_pos: gatilho trg_aac_oc_card_excluir ausente ou diferente do esperado (BEFORE DELETE, por linha, ligado)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
