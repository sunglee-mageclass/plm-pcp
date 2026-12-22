-- Mural em Estilo & Engenharia, Parte 3 (Tarefa 16B, BANCO): o RESULTADO da troca de lancamento fica para quem pediu ATE ELE CONFIRMAR. Pedido do dono na previa (22/dez): o motivo da recusa sumia e quem pediu nao sabia se
-- trocou nem por que. Decisao: pedido aprovado = verde, recusado = vermelho, e a cor + o resultado + o motivo ficam no painel da peca ate a pessoa que pediu clicar em "Confirmar". Desenho: docs/superpowers/specs
-- (Mural), bloco "Cores e resultado da troca". Esta migration e SO o banco; a tela vem na Task 16C. Depende so da 960000 (os pedidos de troca) VIVA; a 950000 pode ou nao estar aplicada e nada aqui a cita, exige ou recusa.
--
-- O QUE MUDA (na tabela public.mural_pedidos_troca da 960000):
--   1) 3 COLUNAS NOVAS, todas anulaveis e sem DEFAULT: visto_em (timestamptz), visto_por (uuid, sem FK: o cadastro de pessoas pode mudar) e visto_por_nome (text, o nome NO MOMENTO). NULL = "ainda nao confirmado".
--      Pedido de antes desta migration fica NULL (o quadro o mostra como ainda a confirmar): a 960000 e esta vao juntas no kit, entao nao ha pedido decidido anterior em producao.
--      INDICE PARCIAL PLANO mural_pedidos_troca_nao_visto_idx ON (tenant_id) WHERE status IN ('aprovado','recusado') AND visto_em IS NULL: e a consulta do quadro ("o que a loja ainda tem para confirmar"); so guarda
--      as poucas linhas ainda abertas. Nada UNIQUE (a lista embedada do card segue lista). Nenhuma policy nova (o SELECT por loja da 960000 ja cobre as colunas novas) e nenhum GRANT novo: authenticated segue SO lendo.
--   2) RPC mural_confirmar_resultado_troca(_pedido_id uuid) -> void (wrapper SECURITY DEFINER + _core; login -> modulo Criacao -> pagina criacao_planejamento -> _core; mesmo portao do cancelar; NAO usa o modulo OTB).
--      _core: sem parametro de loja nem de usuario (get_user_tenant_id() e auth.uid()). Ordem das respostas, ASCII `prefixo: detalhe` (a tela traduz em erro-mensagem.ts):
--        a) pedido inexistente ou de OUTRA loja = P0002 'nao_encontrado: mural_pedido' (o mesmo erro, sem oraculo);
--        b) so quem pediu (pedido_por = quem chama) ou o admin da loja (is_tenant_admin ou super admin); outro = 42501 'mural_sem_permissao_autor';
--        c) trava SO a linha do pedido (FOR UPDATE; nao trava o card) e le status e visto da linha TRAVADA: pendente ou cancelado = P0001 'mural_troca_sem_resultado' (so aprovado e recusado tem resultado);
--        d) ja confirmado = NAO faz nada e nao da erro (idempotente: duas pessoas ou dois cliques juntos; o 2o espera a linha e ve o visto do 1o; sem Auditoria nova e sem regravar quem viu);
--        e) senao grava visto_em = now(), visto_por, visto_por_nome (o nome como o pedido_por_nome da 960000: users.nome, ou 'Sem nome') e deixa 1 registro na Auditoria: acao 'editou', entidade Mural, tabela mural_pedidos_troca,
--           registro = o CARD (aparece no historico dele), 'Resultado da troca de lancamento confirmado', dados {pedido_id, status, mesma_pessoa = quem confirma e quem pediu}. Autor = quem confirmou.
--      O motivo da recusa (motivo_decisao) e o resto do pedido NAO mudam: confirmar so "baixa" o aviso.
--   3) GATILHO trg_mural_pedido_confirma_anterior (BEFORE INSERT em mural_pedidos_troca; funcao fn_mural_pedido_confirma_anterior, DEFINER): pedir uma NOVA troca da peca confirma sozinho o resultado anterior DELA, mas SO o do
--      MESMO pedidor (decisao do dono: a cor fica ate QUEM PEDIU confirmar; o pedido de OUTRA pessoa nao apaga o resultado de quem pediu antes, esse so sai pela RPC, por quem pediu ou pelo admin da loja).
--      Para o pedido novo PENDENTE, marca visto_em = now(), visto_por = NEW.pedido_por e visto_por_nome = NEW.pedido_por_nome nos pedidos do MESMO card, da MESMA loja e do MESMO pedidor (pedido_por igual;
--      pedidor nulo nao casa com nada) com status aprovado ou recusado e ainda nao vistos. So pendente aciona (como o gatilho do "so 1 pendente": linha inserida ja decidida por fora nao engole resultado nenhum).
--      Outra peca nao e tocada; cancelado nao e resultado.
--      AUDITORIA: 1 registro por pedido confirmado sozinho (o molde de fn_mural_pedido_velho na 960000): acao 'editou', entidade Mural, tabela mural_pedidos_troca, registro = o CARD (aparece no historico dele),
--        'Resultado da troca de lancamento confirmado ao pedir de novo', dados {pedido_id, status, novo_pedido = o pedido que acionou, automatico = true}. Autor = quem fez o novo pedido (o login; sem login, o sistema).
--        O texto difere do da RPC ('... confirmado') de proposito: o historico distingue a confirmacao a mao da automatica.
--      ORDEM dos 2 gatilhos BEFORE INSERT da tabela: pelo nome, alfabetica: trg_mural_pedido_confirma_anterior roda ANTES de trg_mural_pedido_unico. NAO importa: se o "so 1 pendente" recusa o INSERT (P0001
--      'mural_troca_pendente_existe'), o comando inteiro volta atras e a confirmacao do anterior vai junto (provado no teste "a ordem dos gatilhos nao importa").
--      TRAVAS: o pedir (960000) ja trava a colecao de destino, a subcolecao de destino e a de ORIGEM (FOR KEY SHARE) e depois o card (FOR UPDATE) antes do INSERT; o gatilho so mexe em linhas de pedido DO MESMO CARD, e a
--      confirmacao pela RPC trava SO a linha do pedido e nunca espera outra trava: entre as RPCs do Mural a ordem segue card -> pedido, sem ciclo. Um ciclo so aparece na MESMA classe do LIMITE CONHECIDO da 960000
--      (ANALISE, nao medido com 2 conexoes): o Salvar do OTB que APAGA uma subcolecao ligada (de_/para_subcolecao_id, SET NULL) a um pedido ja decidido e ainda nao confirmado toma a linha desse pedido e depois grava
--      o card; um pedir da mesma peca em andamento (card -> linha do pedido antigo) cruza em ordem inversa = 40P01, sem gravar nada (tentar de novo). A subcolecao de origem do card o pedir ja segura, e e ela a que costuma apagar.
--      A Auditoria do gatilho so LE o card (SELECT simples, sem trava) e grava em audit_log (sem FK): nao espera o card nem cria ciclo.
--
-- Erros: ASCII. As 3 funcoes: DEFINER + search_path=public; _core e funcao do gatilho com EXECUTE revogado de PUBLIC, anon E authenticated (invariante 9); o wrapper: authenticated e service_role.
-- NAO MEXE EM nenhuma funcao existente (so CREATE de funcoes novas) nem em outra tabela. Mexe SO na tabela da 960000 (colunas, 1 indice, 1 gatilho).
-- GUARDA: exige a 960000 VIVA (nao neutralizada): a tabela existe e _mural_pedir_troca_core e _mural_decidir_troca_core no texto DEPOIS dela (o mesmo md5 que a guarda da propria 960000 confere); neutralizada, alterada ou
-- ausente = 'mural_resultado_dep'. As 3 funcoes daqui: cada uma tem de estar ausente OU no DEPOIS OU no NEUTRO (o texto do _down). Nao confere a 950000. No kit a ida sera 940000 -> 950000 -> 960000 -> 970000.
-- DEPLOY: banco ANTES do site (site novo + banco velho = o Mural nao acha a RPC nem as colunas; site velho + banco novo = inofensivo, nada chama e as colunas novas ninguem le). Aplicar FORA de transacao:
-- psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS (medidas na copia por diferenca de pg_locks, numa txn revertida): ALTER TABLE ... ADD COLUMN = AccessExclusive em public.mural_pedidos_troca, CREATE INDEX = Share e CREATE TRIGGER = ShareRowExclusive, TODAS so nessa tabela (so o Mural a usa; ler ou escrever nela espera
-- ate o COMMIT, as OUTRAS tabelas nao sofrem); nenhuma trava em tenants/modelos/colecoes, em auth/storage/realtime (nao ha CREATE POLICY aqui: o hook supautils nao dispara) nem em tabela de outra frente. As 3 funcoes so mexem no catalogo.
-- Por isso o ALTER/INDEX/GATILHO ficam perto do fim do arquivo (a janela e so o que falta dele)
-- HORARIO CALMO; lock_timeout 1500ms: 55P03 ou 40P01 = nada mudou, rodar o arquivo de novo.
-- Idempotente (CREATE ... IF NOT EXISTS / OR REPLACE; gatilho so se falta). Aceita reaplicar sobre o DEPOIS e sobre o NEUTRO do inverso.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   Da 960000 (so conferido, NAO alterado; texto DEPOIS):
--     public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)    c6a1078938ee8d72b220768fff51130b
--     public._mural_decidir_troca_core(uuid,boolean,text)         6274e4e91a4f51dd29cc20cac4849d66
--   As 3 funcoes desta migration: cada uma tem de estar ausente OU no DEPOIS OU no NEUTRO (o texto do _down):
--     fn_mural_pedido_confirma_anterior()                         DEPOIS 0ab86a0d16b9b1d22428817e06d77de3  NEUTRO 6445c3c04dd9edbb79352b682f773fcd
--     _mural_confirmar_resultado_troca_core(uuid)                 DEPOIS b469e26f1a58678fc297c64f2a932dc7  NEUTRO 3156313661a0ae023980cb46a0154a80
--     mural_confirmar_resultado_troca(uuid)                       DEPOIS d76509100864bdc5fa2acc47796b16e5  NEUTRO fba55bfe300bec7dec56c58e24ec3173
-- ====================================================================================
-- Volta: supabase/rollback/20261231970000_mural_troca_resultado_visto_down.sql (NEUTRO: a RPC e o _core recusam 'mural_desativado' e a funcao do gatilho vira passa-direto; as COLUNAS, o INDICE, os dados e o gatilho FICAM) e,
-- opcional e DEPOIS, supabase/rollback/20261231970000_mural_troca_resultado_visto_down_drop.sql (DROP do gatilho, das funcoes, do indice e das 3 colunas; apagar colunas COM DADO exige a confirmacao explicita).
-- Ordem LIFO: SITE primeiro, depois o inverso desta, antes dos da 960000, da 950000 (se viva) e da 940000. O _down_drop da 960000 RECUSA enquanto estas funcoes estiverem VIVAS (texto DEPOIS: elas citam a tabela dos pedidos); com elas
-- neutras (o _down desta) ele passa, e se a tabela dos pedidos for apagada com a confirmacao da 960000 as colunas visto_* vao junto (o _down_drop desta, depois, ainda roda: nao ha mais o que apagar).
-- Enquanto esta migration estiver viva, os _down_drop mais antigos que varrem o texto das funcoes por nomes (auditoria, T1, kanban) podem recusar: o que esta aqui usa _audit_acao, _exige_modulos e _seg_exige_pagina, por design.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: dependencias, a 960000 viva (pedir e decidir no texto DEPOIS) e as 3 funcoes proprias
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenants') IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.audit_log') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._exige_modulos(text[])') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.is_tenant_admin()') IS NULL
     OR to_regprocedure('public.is_super_admin()') IS NULL
     OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'mural_resultado_dep: objeto de base ausente (tabelas de loja/usuarios/audit_log ou funcoes de seguranca, modulo e auditoria)' USING ERRCODE = 'P0001';
  END IF;
  -- a 960000 VIVA: a tabela e as 2 funcoes que decidem e pedem, no texto DEPOIS dela (neutralizada pelo _down, alterada por outra frente ou ausente = recusa)
  IF to_regclass('public.mural_pedidos_troca') IS NULL THEN
    RAISE EXCEPTION 'mural_resultado_dep: public.mural_pedidos_troca ausente - aplique antes a 20261231960000_mural_pedidos_troca' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'c6a1078938ee8d72b220768fff51130b'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6274e4e91a4f51dd29cc20cac4849d66')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_resultado_dep: % ausente - aplique antes a 20261231960000_mural_pedidos_troca', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'mural_resultado_dep: % nao esta no texto DEPOIS da 960000 (md5 %) - neutralizada ou outra frente mexeu; confira a 960000', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 3 funcoes proprias: ausente, DEPOIS ou NEUTRO
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_mural_pedido_confirma_anterior()', '0ab86a0d16b9b1d22428817e06d77de3', '6445c3c04dd9edbb79352b682f773fcd'),
      ('public._mural_confirmar_resultado_troca_core(uuid)', 'b469e26f1a58678fc297c64f2a932dc7', '3156313661a0ae023980cb46a0154a80'),
      ('public.mural_confirmar_resultado_troca(uuid)', 'd76509100864bdc5fa2acc47796b16e5', 'fba55bfe300bec7dec56c58e24ec3173')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v NOT IN (r.depois, r.neutro) THEN
        RAISE EXCEPTION 'mural_resultado_dep: % ja existe com texto inesperado (md5 %) - outra frente mexeu; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) FUNCAO DO GATILHO: pedir uma nova troca da peca confirma sozinho o resultado anterior DO MESMO PEDIDOR (e deixa 1 registro na Auditoria por pedido confirmado)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.fn_mural_pedido_confirma_anterior()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
BEGIN
  -- so um pedido NOVO (pendente) confirma, e so o resultado de quem pediu antes: mesmo card, mesma loja e MESMO pedidor, ja decidido (aprovado ou recusado) e ainda nao visto; o de outra pessoa fica para ela ou para o admin
  IF NEW.status = 'pendente' THEN
    FOR r IN
      WITH u AS (
        UPDATE public.mural_pedidos_troca t
           SET visto_em = now(), visto_por = NEW.pedido_por, visto_por_nome = NEW.pedido_por_nome
         WHERE t.modelo_id = NEW.modelo_id AND t.tenant_id = NEW.tenant_id AND t.pedido_por = NEW.pedido_por
           AND t.status IN ('aprovado', 'recusado') AND t.visto_em IS NULL
        RETURNING t.id, t.status, t.pedido_em)
      SELECT u.id, u.status FROM u ORDER BY u.pedido_em, u.id
    LOOP
      -- um registro por pedido confirmado sozinho (o autor e quem faz o novo pedido)
      PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', NEW.modelo_id, NEW.tenant_id, 'Resultado da troca de lancamento confirmado ao pedir de novo',
        jsonb_build_object('pedido_id', r.id, 'status', r.status, 'novo_pedido', NEW.id, 'automatico', true), false);
    END LOOP;
  END IF;
  RETURN NEW;
END
$function$;

-- ======================================================================================================================================
-- 2) CONFIRMAR o resultado (so quem pediu ou o admin da loja)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_confirmar_resultado_troca_core(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_uid uuid := auth.uid();
  v_autor uuid;
  v_p public.mural_pedidos_troca%ROWTYPE;
  v_nome text;
BEGIN
  -- posse ANTES de tudo (sem oraculo: id de outra loja e id inexistente dao o MESMO P0002)
  SELECT t.pedido_por INTO v_autor FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';
  END IF;
  IF v_autor IS DISTINCT FROM v_uid AND NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'mural_sem_permissao_autor' USING ERRCODE = '42501';
  END IF;
  -- so o pedido e travado (o card nao). Status e visto vem da linha TRAVADA: com 2 confirmacoes juntas a 2a espera aqui e ve o visto da 1a (nao grava de novo nem audita duas vezes)
  SELECT * INTO v_p FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';  -- o card foi apagado no meio e levou o pedido
  END IF;
  IF v_p.status NOT IN ('aprovado', 'recusado') THEN
    RAISE EXCEPTION 'mural_troca_sem_resultado' USING ERRCODE = 'P0001';
  END IF;
  IF v_p.visto_em IS NOT NULL THEN
    RETURN;  -- ja confirmado: nada a fazer
  END IF;
  SELECT coalesce(nullif(btrim(u.nome), ''), 'Sem nome') INTO v_nome FROM public.users u WHERE u.id = v_uid;
  v_nome := coalesce(v_nome, 'Sem nome');
  UPDATE public.mural_pedidos_troca t
     SET visto_em = now(), visto_por = v_uid, visto_por_nome = v_nome
   WHERE t.id = v_p.id;
  PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_p.modelo_id, v_tenant, 'Resultado da troca de lancamento confirmado',
    jsonb_build_object('pedido_id', v_p.id, 'status', v_p.status, 'mesma_pessoa', v_p.pedido_por IS NOT DISTINCT FROM v_uid), false);
END
$function$;

CREATE OR REPLACE FUNCTION public.mural_confirmar_resultado_troca(_pedido_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento');
  PERFORM public._mural_confirmar_resultado_troca_core(_pedido_id);
END
$function$;

-- ======================================================================================================================================
-- 3) PRIVILEGIOS DAS FUNCOES (invariante 9): o _core e a funcao do gatilho so por dentro; o wrapper so para quem esta logado
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public.fn_mural_pedido_confirma_anterior() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_confirmar_resultado_troca_core(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mural_confirmar_resultado_troca(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mural_confirmar_resultado_troca(uuid) TO authenticated, service_role;

-- ======================================================================================================================================
-- 4) COLUNAS + INDICE + GATILHO na tabela dos pedidos (a unica trava de tabela; fica perto do fim: ver TRAVAS no cabecalho)
-- ======================================================================================================================================
ALTER TABLE public.mural_pedidos_troca
  ADD COLUMN IF NOT EXISTS visto_em timestamptz,
  ADD COLUMN IF NOT EXISTS visto_por uuid,
  ADD COLUMN IF NOT EXISTS visto_por_nome text;

CREATE INDEX IF NOT EXISTS mural_pedidos_troca_nao_visto_idx ON public.mural_pedidos_troca (tenant_id) WHERE status IN ('aprovado', 'recusado') AND visto_em IS NULL;

DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.mural_pedidos_troca'::regclass AND t.tgname = 'trg_mural_pedido_confirma_anterior' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_mural_pedido_confirma_anterior BEFORE INSERT ON public.mural_pedidos_troca
      FOR EACH ROW EXECUTE FUNCTION public.fn_mural_pedido_confirma_anterior();
  END IF;
END
$gat$;

-- ======================================================================================================================================
-- 5) POS-CONDICOES
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_o oid;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_mural_pedido_confirma_anterior()', '0ab86a0d16b9b1d22428817e06d77de3'),
      ('public._mural_confirmar_resultado_troca_core(uuid)', 'b469e26f1a58678fc297c64f2a932dc7'),
      ('public.mural_confirmar_resultado_troca(uuid)', 'd76509100864bdc5fa2acc47796b16e5')
    ) AS f(sig, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'mural_resultado_pos: % nao ficou no DEPOIS esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- as 3 funcoes: DEFINER + search_path=public; sem EXECUTE para PUBLIC
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public.fn_mural_pedido_confirma_anterior()'), to_regprocedure('public._mural_confirmar_resultado_troca_core(uuid)'),
                             to_regprocedure('public.mural_confirmar_resultado_troca(uuid)')]::oid[] LOOP
    IF v_o IS NULL OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'mural_resultado_pos: funcao ausente ou fora do padrao DEFINER/search_path (%)', v_o USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_o AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_resultado_pos: PUBLIC com EXECUTE (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- os 2 de dentro: nem anon nem authenticated; o wrapper: authenticated e service_role sim, anon nao
  IF has_function_privilege('anon', 'public.fn_mural_pedido_confirma_anterior()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_mural_pedido_confirma_anterior()', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_confirmar_resultado_troca_core(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_confirmar_resultado_troca_core(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_confirmar_resultado_troca(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_confirmar_resultado_troca(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.mural_confirmar_resultado_troca(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_resultado_pos: grants de EXECUTE errados' USING ERRCODE = 'P0001';
  END IF;
  -- as 3 colunas, com o tipo certo (um IF NOT EXISTS nao confere tipo)
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mural_pedidos_troca'
         AND ((column_name = 'visto_em' AND data_type = 'timestamp with time zone') OR (column_name = 'visto_por' AND data_type = 'uuid') OR (column_name = 'visto_por_nome' AND data_type = 'text'))) <> 3 THEN
    RAISE EXCEPTION 'mural_resultado_pos: colunas visto_em/visto_por/visto_por_nome ausentes ou com tipo diferente' USING ERRCODE = 'P0001';
  END IF;
  -- o indice parcial do quadro (a definicao inteira, nao so o nome)
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND indexname = 'mural_pedidos_troca_nao_visto_idx'
                    AND indexdef ~ '\(tenant_id\) WHERE .*aprovado.*recusado.*visto_em IS NULL' AND indexdef !~* 'UNIQUE') THEN
    RAISE EXCEPTION 'mural_resultado_pos: indice mural_pedidos_troca_nao_visto_idx ausente ou com definicao diferente' USING ERRCODE = 'P0001';
  END IF;
  -- o gatilho: BEFORE INSERT por linha, ligado
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.mural_pedidos_troca'::regclass AND t.tgname = 'trg_mural_pedido_confirma_anterior' AND NOT t.tgisinternal AND t.tgenabled = 'O'
                    AND (t.tgtype & 1) = 1 AND (t.tgtype & 2) = 2 AND (t.tgtype & 4) = 4 AND (t.tgtype & 8) = 0 AND (t.tgtype & 16) = 0) THEN
    RAISE EXCEPTION 'mural_resultado_pos: gatilho trg_mural_pedido_confirma_anterior ausente ou diferente de BEFORE INSERT por linha' USING ERRCODE = 'P0001';
  END IF;
  -- a tabela segue como a 960000 a deixou: authenticated SO le; anon nada; RLS ligada; a policy de leitura da loja la
  IF NOT has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'SELECT')
     OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'INSERT') OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'DELETE') OR has_table_privilege('authenticated', 'public.mural_pedidos_troca', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'SELECT') OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'INSERT')
     OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'UPDATE') OR has_table_privilege('anon', 'public.mural_pedidos_troca', 'DELETE') THEN
    RAISE EXCEPTION 'mural_resultado_pos: privilegios da tabela errados (authenticated so SELECT; anon nada)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.mural_pedidos_troca'::regclass AND c.relrowsecurity)
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'mural_pedidos_troca' AND policyname = 'mural_pedidos_troca_sel') THEN
    RAISE EXCEPTION 'mural_resultado_pos: RLS desligada ou policy de leitura da loja ausente' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
