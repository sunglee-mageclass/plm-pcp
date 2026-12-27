-- SEGURANCA DO DEPLOY E, PARTE (b) - Tarefa 15: item de OC (Produto Acabado ou Importado) JA RECEBIDO nao se desliga do produto (20261231999808).
-- DECISAO (coordenador, 27/dez, extensao de "a grade real manda" - decisao do dono - e da regra E-d4 "depois do recebimento ou do CQ, a real nunca e tocada"):
--   o botao "Desvincular OC" (vincular_oc_*(oc, NULL)) zerava o produto de uma OC de 1 item SEM olhar o recebimento; o produto saia do estado `real` para `livre` e passava a se excluir,
--   contornando a 999807. Medido na revisao da T13 (copia local, transacao revertida, admin da loja).
-- O QUE FAZ:
--   (a) fn_seg_item_recebido_produto() (gatilho, DEFINER, search_path = public, EXECUTE fechado para PUBLIC, anon e authenticated), UMA funcao para as duas tabelas de itens (a coluna sai de
--       TG_TABLE_NAME; tabela inesperada = recusa), em BEFORE UPDATE OF <coluna do produto> de ocs_p_acabado_itens e ocs_importado_itens (trg_aae_item_recebido_produto: depois do Lacrado e do
--       oc_card_interno, antes do produto unico e do tenant). Sem JWT (auth.uid() nulo) passa. Com JWT: OLD.status = 'recebido' E o item TINHA produto E o produto muda (nulo ou outro)
--       -> RAISE 'item_recebido_produto' (P0001). Vale para todo chamador com JWT, super admin inclusive. O criterio de "recebido" e o do resto do sistema: status = 'recebido' do item.
--   Ficam FORA, de proposito: ligar item avulso legado ja recebido (produto nulo -> produto: so aperta a grade real, e o ramo (a) do vincular o trata como suportado) e regravar o MESMO produto
--   (todo Salvar da OC faz isso: IS DISTINCT FROM). Nenhum _core muda (R-6: md5 fixados em urg-r13/e2-grade).
-- CAMINHOS QUE GRAVAM O PRODUTO DO ITEM (sondagem 27/dez, pg_proc): os 2 _vincular_oc_*_core (desvincular e vincular avulso), os 2 _salvar_oc_*_itens_core (UPDATE regrava o produto por cima), os 2 _fazer_pedido_*_core
--   e o vincular (b) (so INSERT: item novo nasce encomendado), os 2 _receber_item_oc_*_core (so status e dados do recebimento). FK item -> produto = NO ACTION (excluir produto com item nao apaga nem zera o item).
--   authenticated NAO tem INSERT/UPDATE/DELETE nas 2 tabelas de itens nem DELETE/UPDATE nos cabecalhos. Nao existe caminho que devolva o item a encomendado (sem estorno).
--   DELETE de item recebido: ja recusado nos unicos caminhos (item_recebido_nao_sai no Salvar da OC; excluir OC com item recebido); por isso NAO ha gatilho de DELETE.
-- MEDIDO na copia local (27/dez): 64 itens recebidos de PA e 2 de PI, TODOS com produto; 0 itens sem produto; a ida nao muda nenhum caso de hoje.
-- ORDEM / TRAVAS: CREATE TRIGGER pega SHARE ROW EXCLUSIVE nas 2 tabelas de itens por milissegundos (lock_timeout 3s): horario calmo. Banco ANTES do site. Depois da 999807 e antes do SITE.
-- Como alguem fura esta trava? (1) Pelo wrapper vincular_oc_*(oc, NULL), pelo _core, pelo Salvar da OC (produto trocado ou nulo) ou por UPDATE direto: testados. (2) Receber e desfazer: nao existe desfazer.
--   (3) Ligar a outro produto antes de receber: o item ainda nao e recebido (como hoje). (4) Corrida: o status e lido na linha que o proprio UPDATE trava; nada a mais.
-- VOLTA: supabase/rollback/20261231999808_seg_b_item_recebido_produto_down.sql (FREIO: a funcao vira passa-direto; os gatilhos ficam) e _down_drop.sql (apaga gatilhos e funcao).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE
  v_md5 text;
  v_par text[];
BEGIN
  IF to_regclass('public.ocs_p_acabado_itens') IS NULL OR to_regclass('public.ocs_importado_itens') IS NULL THEN
    RAISE EXCEPTION 'segb808_guarda: faltam as tabelas de itens de OC' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_par SLICE 1 IN ARRAY ARRAY[['ocs_p_acabado_itens', 'produto_acabado_id'], ['ocs_importado_itens', 'produto_importado_id']] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = ('public.' || v_par[1])::regclass AND a.attname = v_par[2] AND NOT a.attisdropped)
       OR NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = ('public.' || v_par[1])::regclass AND a.attname = 'status' AND NOT a.attisdropped) THEN
      RAISE EXCEPTION 'segb808_guarda: % sem a coluna % ou status', v_par[1], v_par[2] USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || v_par[1])::regclass AND t.tgname = 'trg_aae_item_recebido_produto' AND NOT t.tgisinternal)
       AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || v_par[1])::regclass AND t.tgname = 'trg_aae_item_recebido_produto' AND NOT t.tgisinternal
                         AND t.tgfoid = to_regprocedure('public.fn_seg_item_recebido_produto()')) THEN
      RAISE EXCEPTION 'segb808_gatilho: trg_aae_item_recebido_produto ja existe em % e nao e desta migration - outra frente usou o nome', v_par[1] USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF to_regprocedure('public.fn_seg_item_recebido_produto()') IS NOT NULL THEN
    SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_item_recebido_produto()');
    IF v_md5 NOT IN ('07c570067198b3d116ffb0aa3eb5dcbd', 'b3dfd7acee88d576a2992bfedae3bd2a') THEN
      RAISE EXCEPTION 'segb808_guarda: fn_seg_item_recebido_produto com texto inesperado (%) - outra frente mexeu', v_md5 USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_seg_item_recebido_produto()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_antes uuid;
  v_depois uuid;
BEGIN
  -- sem JWT (migration, psql, servidor, cron): passa. O criterio e auth.uid(), que atravessa funcao DEFINER. Reset e exclusao de loja nem disparam gatilho.
  -- Em BEFORE UPDATE o retorno e SEMPRE a linha nova: devolver a antiga gravaria os valores velhos em silencio.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  -- a coluna do produto vem da tabela que disparou; tabela inesperada recusa (nunca cai em uma delas por padrao)
  IF TG_TABLE_NAME = 'ocs_p_acabado_itens' THEN
    v_antes := OLD.produto_acabado_id;
    v_depois := NEW.produto_acabado_id;
  ELSIF TG_TABLE_NAME = 'ocs_importado_itens' THEN
    v_antes := OLD.produto_importado_id;
    v_depois := NEW.produto_importado_id;
  ELSE
    RAISE EXCEPTION 'item_recebido_produto_tabela: gatilho em tabela inesperada (%)', TG_TABLE_NAME USING ERRCODE = 'P0001';
  END IF;
  -- item JA RECEBIDO (status gravado ANTES do UPDATE) que tinha produto: desligar (produto nulo) ou trocar por outro recusa, para todo JWT, super admin inclusive.
  -- Ligar item avulso legado (produto nulo -> produto) e regravar o MESMO produto (todo Salvar da OC) seguem passando.
  IF v_antes IS NOT NULL AND v_depois IS DISTINCT FROM v_antes AND OLD.status = 'recebido' THEN
    RAISE EXCEPTION 'item_recebido_produto' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$fn$;

REVOKE EXECUTE ON FUNCTION public.fn_seg_item_recebido_produto() FROM PUBLIC, anon, authenticated;

DO $gat$
DECLARE
  v_par text[];
BEGIN
  FOREACH v_par SLICE 1 IN ARRAY ARRAY[['ocs_p_acabado_itens', 'produto_acabado_id'], ['ocs_importado_itens', 'produto_importado_id']] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = ('public.' || v_par[1])::regclass AND t.tgname = 'trg_aae_item_recebido_produto' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                      AND t.tgfoid = to_regprocedure('public.fn_seg_item_recebido_produto()') AND t.tgtype = 19
                      AND (SELECT array_agg(a.attname::text) FROM unnest(t.tgattr::int2[]) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k) = ARRAY[v_par[2]]) THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_aae_item_recebido_produto ON public.%I', v_par[1]);
      EXECUTE format('CREATE TRIGGER trg_aae_item_recebido_produto BEFORE UPDATE OF %I ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_seg_item_recebido_produto()', v_par[2], v_par[1]);
    END IF;
  END LOOP;
END
$gat$;

DO $pos$
DECLARE
  v_md5 text;
  v_ok boolean;
  v_par text[];
BEGIN
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_item_recebido_produto()');
  IF v_md5 IS DISTINCT FROM '07c570067198b3d116ffb0aa3eb5dcbd' THEN
    RAISE EXCEPTION 'segb808_pos: md5 vivo de fn_seg_item_recebido_produto = %', v_md5 USING ERRCODE = 'P0001';
  END IF;
  SELECT p.prosecdef AND p.proconfig::text = '{search_path=public}' INTO v_ok FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_seg_item_recebido_produto()');
  IF v_ok IS NOT TRUE THEN
    RAISE EXCEPTION 'segb808_pos: fn_seg_item_recebido_produto nao ficou DEFINER com search_path = public' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', to_regprocedure('public.fn_seg_item_recebido_produto()'), 'EXECUTE')
     OR has_function_privilege('anon', to_regprocedure('public.fn_seg_item_recebido_produto()'), 'EXECUTE')
     OR has_function_privilege('authenticated', to_regprocedure('public.fn_seg_item_recebido_produto()'), 'EXECUTE') THEN
    RAISE EXCEPTION 'segb808_pos: fn_seg_item_recebido_produto ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_par SLICE 1 IN ARRAY ARRAY[['ocs_p_acabado_itens', 'produto_acabado_id'], ['ocs_importado_itens', 'produto_importado_id']] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = ('public.' || v_par[1])::regclass AND t.tgname = 'trg_aae_item_recebido_produto' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                      AND t.tgfoid = to_regprocedure('public.fn_seg_item_recebido_produto()') AND t.tgtype = 19
                      AND (SELECT array_agg(a.attname::text) FROM unnest(t.tgattr::int2[]) k JOIN pg_attribute a ON a.attrelid = t.tgrelid AND a.attnum = k) = ARRAY[v_par[2]]) THEN
      RAISE EXCEPTION 'segb808_pos: gatilho trg_aae_item_recebido_produto ausente ou diferente do esperado em % (BEFORE UPDATE OF %, por linha, ligado)', v_par[1], v_par[2] USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
