-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 5 do plano: EDITAR EM MASSA NUMA TRANSACAO SO, respeitando a trava das Tasks 1 a 4.
-- POR QUE: o dialogo "Editar em massa" (BulkEditDialog.tsx) grava com UM UPDATE direto por grupo, pelo PostgREST: nao e tudo-ou-nada entre grupos (a tela mostra "so N de M foram atualizados") e, desde a 996000, cada UPDATE desses cai na
--   trava das gravacoes diretas e e recusado em loja com a regra ligada. Esta migration cria o caminho que a tela passa a usar (a troca no cliente e de outra task): UMA chamada, UMA transacao, UM veredito do estado final.
-- O QUE FAZ (2 funcoes novas; nenhuma funcao existente e redefinida, nenhuma tabela, coluna ou gatilho muda):
--   * public.editar_cards_em_massa(_grupos jsonb) RETURNS integer - o wrapper do navegador: login (42501 nao_autenticado), modulo Criacao (_exige_modulos) e a pagina do Planejamento OU do Desenvolvimento (_seg_exige_pagina, a mesma dupla do Salvar do Sheet).
--   * public._editar_cards_em_massa_core(_grupos jsonb) RETURNS integer - o miolo, sem EXECUTE para ninguem de fora (REVOKE de PUBLIC, anon e authenticated). _grupos = [{"ids": [uuid...], "patch": {coluna: valor}}]. Em ordem:
--       1. FORMA: lista de grupos; cada grupo e um objeto SO com "ids" (lista de textos) e "patch" (objeto). Forma errada = P0001 massa_grupos_invalidos / massa_grupo_invalido: <posicao do grupo>. Antes de ler ou travar qualquer coisa.
--       2. LISTA FECHADA de 16 colunas (a mesma que o dialogo grava, BulkEditDialog.tsx:106-129 mais as 2 datas de lancar.ts:102-109): colecao_id, colecao, subcolecao, categoria_principal_id, subcategoria1_id, subcategoria2_id, estilista_id,
--          linha_id, origem, semana, mes_id, ano_id, status_planejamento, versao, data_lancamento, data_lancamento_real. Outra chave = P0001 massa_campo_invalido: <chaves ruins, em ordem, sem repetir> (nenhuma gravacao). Valor que nao e
--          texto, numero ou null (objeto, lista, booleano) = P0001 massa_valor_invalido: <chaves>. Texto que nao cabe na coluna (uuid, numero, data) falha com o erro do proprio tipo (22P02, 22007...) e desfaz tudo.
--       3. POSSE: todo id (de todos os grupos, sem repetir) e de card da loja de quem chama (sem excecao para super admin: a policy tenant_update de modelos tambem nao tem); senao P0002 nao_encontrado: modelo, igual para id inexistente e
--          de outra loja (sem oraculo), e nada e gravado. Vem ANTES de qualquer trava: nunca se trava id alheio.
--       3b. REFERENCIAS DO PATCH: todo id nao nulo de cadastro no patch (colecao_id, categoria_principal_id, subcategoria1_id, subcategoria2_id, estilista_id, linha_id, mes_id, ano_id) existe NA loja de quem chama (cada tabela tem
--          tenant_id). A FK so exige que o id exista em alguma loja e a RPC roda como dono (a RLS nao vale): sem esta conferencia o id de outra loja entraria no card. Id inexistente e id de outra loja dao a MESMA resposta, P0002
--          nao_encontrado: <chave> (ex.: nao_encontrado: linha_id; a primeira chave ruim em ordem alfabetica); null (limpar o campo) passa; texto que nao e uuid falha com o erro do tipo (22P02). Nada e gravado; vem ANTES de qualquer trava.
--          Mesmo molde do exportar_salvar_produtos (ele ja confere a loja de cada id de cadastro). A conferencia e SO desta RPC: o UPDATE direto de hoje nao tem (ver o relatorio da Task 5).
--       4. TRAVAS na ORDEM UNICA do projeto (invariante 8; a mesma do Salvar do Sheet e das RPCs da M.O./BOM da Task 3C): a chave advisory de cada card (hashtext('cad:modelo_id:'||id)) em ordem de id e depois as linhas de modelos em ordem
--          de id (FOR UPDATE). Vale para TODA loja: a foto de antes dos obrigatorios nao trava nada em loja sem a regra, e sem esta trava duas chamadas com os grupos em ordens diferentes cairiam em impasse (40P01). Conferido de novo depois
--          de travar: card apagado no meio = P0002.
--       5. FOTO de antes de todos os cards (uma vez so) -> um UPDATE por grupo, na ordem dos grupos, so com as colunas presentes no patch (nomes por format('%I'), valores pelo tipo da propria coluna via jsonb_populate_record; patch vazio ou
--          grupo sem ids nao gravam nada) -> CONFERENCIA de depois (uma vez so, contra o estado FINAL de todos os grupos) -> devolve a soma das linhas gravadas (o mesmo card em dois grupos conta uma vez por grupo).
--   * Tudo ou nada: a recusa dos obrigatorios (P0001 obrigatorios_faltando: <id>=<chave>[;...], ate 40 cards e ";+N") desfaz a transacao inteira, os grupos anteriores inclusive.
--   * R8 (origem e Reprovado): o patch pode trocar origem e status_planejamento (tirar o card do Reprovado). A RPC NAO faz julgamento proprio disso: roda como dono, COM o login de quem chamou, e o gatilho de posicao da 996000
--       (marcador de comando + julgador adiado) vale para ela. A recusa dele (P0001 obrigatorios_faltando_mover) chega no COMMIT, depois da ultima instrucao da requisicao: nenhum bloco de excecao a captura, e e o desejado (desfaz
--       tudo). Por isso a RPC NAO usa SET CONSTRAINTS. status_desenvolvimento nao esta na lista: a massa nao move card.
-- SONDAGEM DO BANCO REAL (Step 0, cópia local de 25/dez/2026, so leitura; conferida de novo na execucao):
--   (a) modelos tem 40 gatilhos, todos ligados. A RPC roda como dono (current_user = postgres), com auth.uid() e os claims de quem chamou. So 3 funcoes de gatilho de modelos olham current_user.
--       O QUE SAI CEDO para o dono (e como esta RPC repoe): fn_seg_pagina_modelos (permissao de pagina e protecao de lancado) -> o wrapper exige a pagina e lancado nao esta na lista; fn_obrig_trava_direta (julgamento das gravacoes diretas)
--       -> quem confere aqui e a foto de antes + a conferencia de depois; a policy tenant_update (loja) -> a posse dos ids no passo 3; a policy modgate_upd (modulo) -> o wrapper.
--       O QUE CONTINUA AGINDO dentro da RPC (age por login, nao por papel): fn_seg_fechamento_direto - o bloco "custo fechado" (card com custo_fechado_em NAO muda origem nem custos_adicionais: 42501 custo_fechado, DECISAO do
--       coordenador: manter, e o comportamento de hoje do UPDATE direto; tudo ou nada desfaz o lote) - e fn_lacrado_so_rpc (lacrado so pelas 2 RPCs de Fechar/Reabrir; nao esta na lista), fn_integracao_trava_modelos (dispara em toda linha;
--       nenhuma das 16 chaves e coluna travada), os 2 gatilhos do marcador de criacao, o marcador de posicao e o julgador adiado da 996000, o carimbo da versao (rev) e a auditoria (o autor sai do JWT de quem chamou).
--       O julgador adiado nao olha papel nem a GUC do motor: sai so quando a marca de posicao esta vazia.
--       Obs.: o bloco 2 da guarda de fechamento (colunas *_fechado_* por papel) deixa de agir, mas nenhuma das 16 chaves e uma delas.
--   (b) chamadores da foto de antes / conferencia de depois hoje: salvar_card_planejamento, salvar_colaboradores_iniciais, salvar_grade_revenda, salvar_grade_revenda_inicial, salvar_insumos_iniciais, salvar_modelo_bom, salvar_modelo_servico_mo,
--       salvar_modelo_servico_mo_inicial, salvar_produto_acabado e salvar_produto_importado (12 linhas em pg_proc; 10 nomes). Com esta migration o _core entra na lista (testes lista_fechada e lista_fechada_3c).
--       gravarPlano e planejarDatasEmMassa so sao usados em BulkEditDialog.tsx (src/lib/data-do-lancamento.ts os define); o dialogo e chamado so por criacao.planejamento.tsx.
--   (c) hoje: UPDATE direto por grupo, como authenticated; as 16 chaves do patch batem com a lista fechada. Outros pontos que gravam modelos por UPDATE direto (mix_id, status do Plan. Tecido, preco_venda da lista) NAO usam este caminho.
-- ATENCAO NO DEPLOY: a 996000 recusa o UPDATE direto do dialogo atual em loja com a regra ligada. A 996000, esta migration e a troca do dialogo para a RPC (task de tela) sobem JUNTAS: sem a troca do dialogo, a Editar em massa fica recusada nas lojas com a regra ligada.
-- MEDIDA (Step 5, cópia local, 300 cards num grupo so, patch de estilista_id, config ativa com 1 campo exigido e todos os cards completos; inclui a conferencia que roda no COMMIT: SET CONSTRAINTS ALL IMMEDIATE):
--   kanban automatico DESLIGADO: 2602 a 2726 ms; LIGADO: 3692 a 3725 ms (4 medidas de cada; o custo e quase todo da conferencia de depois dos cards, a mesma do Salvar do Sheet, mais os gatilhos do kanban).
-- MEDIDA 2 (correcao 1 da Task 5, copia local, 300 cards em Reprovado voltando ao kanban num grupo so: patch status_planejamento para o status de volta, todos completos e alem do teto, regra ligada com 1 campo exigido; a janela
--   inclui o julgamento de posicao que o COMMIT faz (o gatilho adiado da 996000, que julga os 300) e a fila do kanban; teste massa_300_saindo_do_reprovado_tempo, que tambem prova que o julgamento alcanca os 300):
--   kanban automatico DESLIGADO: 600 a 747 ms; LIGADO: 813 a 918 ms (7 medidas de cada). Bem abaixo do caso do Estilista acima. Os dois testes de tempo falham acima de 6,5 s,
--   abaixo do statement_timeout de 8 s do papel authenticated.
-- DEPENDE DE: 995000/995500 (a foto de antes e a conferencia de depois), 996000 (o gatilho de posicao) e as funcoes de login/modulo/pagina. Nao toma trava de tabela (so CREATE FUNCTION): qualquer horario.
-- DEPLOY: banco ANTES do site; ordem da frente: 993000 -> 994000 -> 995000 -> 995500 -> 995700 -> 996000 -> 997000 -> ... SITE. As seguintes CITAM estas funcoes: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231997000_obrig_editar_em_massa_down.sql (o _core passa a recusar com massa_indisponivel; o wrapper fica; nada grava) e, opcional, ..._down_drop.sql (apaga as 2 funcoes; so passa DEPOIS do _down).
--   O _down tem de sair ANTES do _down_drop da 995000: enquanto o _core citar a foto de antes e a conferencia de depois a 995000 nao as apaga.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public._editar_cards_em_massa_core(jsonb)
--       DEPOIS c7502bd07b1583fe528f8c03e14a47e9
--       RECUSA (texto do _down, massa_indisponivel) 7cbd37cd159cf81ed3e1f4511147821d
--       1a VERSAO (so cópia local, commit 4ea059d7, sem a conferencia das referencias do patch; aceita como ponto de partida) 126d64bd1e3b634869c1410138ed164e
--       2a VERSAO (so cópia local, commit c263dfa7; igual a de DEPOIS menos um comentario do corpo; aceita como ponto de partida) ad16041d2d501d881d1f2e9f9bf17b36
--   public.editar_cards_em_massa(jsonb)
--       DEPOIS b967a1df0231dfdfb4418c1d7fab06ea
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._obrig_antes(uuid[])') IS NULL OR to_regprocedure('public._obrig_depois(jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'obrig997_dep: as migrations 995000 e 995500 (a foto de antes e a conferencia de depois) precisam estar aplicadas antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._obrig_conferir_direto(text,jsonb,jsonb)') IS NULL OR to_regprocedure('public.fn_obrig_ganha_posicao()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND NOT t.tgisinternal AND t.tgname = 'trg_zz_obrig_zz_posicao_fim' AND t.tgenabled = 'O') THEN
    RAISE EXCEPTION 'obrig997_dep: a migration 996000 (a trava das gravacoes diretas e o gatilho de posicao) precisa estar aplicada antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._exige_modulos(text[])') IS NULL OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL OR to_regprocedure('public.get_user_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'obrig997_dep: faltam _exige_modulos, _seg_exige_pagina ou get_user_tenant_id' USING ERRCODE = 'P0001';
  END IF;
  -- as 16 colunas existem em modelos
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos'
        AND column_name IN ('colecao_id', 'colecao', 'subcolecao', 'categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'estilista_id', 'linha_id', 'origem', 'semana', 'mes_id', 'ano_id', 'status_planejamento', 'versao', 'data_lancamento', 'data_lancamento_real')) <> 16 THEN
    RAISE EXCEPTION 'obrig997_dep: modelos nao tem as 16 colunas da lista fechada' USING ERRCODE = 'P0001';
  END IF;
  -- uma assinatura so por nome
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('editar_cards_em_massa', '_editar_cards_em_massa_core')) > 2 THEN
    RAISE EXCEPTION 'obrig997_fn: ha sobrecarga estranha de editar_cards_em_massa ou do _core' USING ERRCODE = 'P0001';
  END IF;
  -- se ja existem (ida repetida ou depois do _down): so o texto DEPOIS (o _core tambem aceita o de recusa do _down)
  IF to_regprocedure('public._editar_cards_em_massa_core(jsonb)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._editar_cards_em_massa_core(jsonb)')));
    IF v IS DISTINCT FROM 'c7502bd07b1583fe528f8c03e14a47e9' AND v IS DISTINCT FROM '7cbd37cd159cf81ed3e1f4511147821d' AND v IS DISTINCT FROM '126d64bd1e3b634869c1410138ed164e' AND v IS DISTINCT FROM 'ad16041d2d501d881d1f2e9f9bf17b36' THEN
      RAISE EXCEPTION 'obrig997_fn: _editar_cards_em_massa_core com texto inesperado (md5 %) - outra mudanca por cima', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF to_regprocedure('public.editar_cards_em_massa(jsonb)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.editar_cards_em_massa(jsonb)')));
    IF v IS DISTINCT FROM 'b967a1df0231dfdfb4418c1d7fab06ea' THEN
      RAISE EXCEPTION 'obrig997_fn: editar_cards_em_massa com texto inesperado (md5 %) - outra mudanca por cima', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
END
$guarda$;

-- public._editar_cards_em_massa_core(jsonb) (nova)
CREATE OR REPLACE FUNCTION public._editar_cards_em_massa_core(_grupos jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  -- as 16 colunas que o dialogo "Editar em massa" grava (lista FECHADA). Nenhuma e de fechamento, de lacre, de lancamento nem de posicao no kanban: as colunas de estado do card ficam fora da lista.
  c_chaves constant text[] := ARRAY[
    'colecao_id', 'colecao', 'subcolecao', 'categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'estilista_id', 'linha_id',
    'origem', 'semana', 'mes_id', 'ano_id', 'status_planejamento', 'versao', 'data_lancamento', 'data_lancamento_real'
  ];
  -- as 8 chaves do patch que apontam para cadastro da loja (a FK nao garante a loja)
  c_refs constant text[] := ARRAY['colecao_id', 'categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'estilista_id', 'linha_id', 'mes_id', 'ano_id'];
  v_loja   uuid := public.get_user_tenant_id();
  v_k      text;
  v_val    text;
  v_ok     boolean;
  v_g      jsonb;
  v_pos    integer := 0;
  v_ruim   boolean;
  v_ids    uuid[];
  v_todos  uuid[];
  v_id     uuid;
  v_ruins  text;
  v_sets   text;
  v_obrig  jsonb;
  v_n      integer;
  v_total  integer := 0;
BEGIN
  -- 1. forma: uma lista de grupos { ids: [uuid...], patch: { coluna: valor } } e nada mais (a forma errada recusa ANTES de ler ou travar qualquer coisa)
  IF _grupos IS NULL OR jsonb_typeof(_grupos) <> 'array' THEN
    RAISE EXCEPTION 'massa_grupos_invalidos: esperado uma lista' USING ERRCODE = 'P0001';
  END IF;
  FOR v_g IN SELECT t.e FROM jsonb_array_elements(_grupos) WITH ORDINALITY AS t(e, n) ORDER BY t.n LOOP
    v_pos := v_pos + 1;
    v_ruim := jsonb_typeof(v_g) IS DISTINCT FROM 'object';
    IF NOT v_ruim THEN
      v_ruim := jsonb_typeof(v_g -> 'ids') IS DISTINCT FROM 'array' OR jsonb_typeof(v_g -> 'patch') IS DISTINCT FROM 'object'
                OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_g) k WHERE k NOT IN ('ids', 'patch'));
    END IF;
    IF NOT v_ruim THEN
      v_ruim := EXISTS (SELECT 1 FROM jsonb_array_elements(v_g -> 'ids') x WHERE jsonb_typeof(x) IS DISTINCT FROM 'string');
    END IF;
    IF v_ruim THEN
      RAISE EXCEPTION 'massa_grupo_invalido: %', v_pos USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- 2. so as chaves da lista fechada, com valor simples (texto, numero ou null): qualquer outra recusa e nada e gravado
  SELECT string_agg(DISTINCT k, ',' ORDER BY k) INTO v_ruins
    FROM jsonb_array_elements(_grupos) g, jsonb_object_keys(g -> 'patch') k
   WHERE k <> ALL (c_chaves);
  IF v_ruins IS NOT NULL THEN
    RAISE EXCEPTION 'massa_campo_invalido: %', v_ruins USING ERRCODE = 'P0001';
  END IF;
  SELECT string_agg(DISTINCT kv.key, ',' ORDER BY kv.key) INTO v_ruins
    FROM jsonb_array_elements(_grupos) g, jsonb_each(g -> 'patch') kv
   WHERE jsonb_typeof(kv.value) NOT IN ('string', 'number', 'null');
  IF v_ruins IS NOT NULL THEN
    RAISE EXCEPTION 'massa_valor_invalido: %', v_ruins USING ERRCODE = 'P0001';
  END IF;

  -- 3. os cards de TODOS os grupos (sem repetir, em ordem de id)
  SELECT coalesce(array_agg(DISTINCT (x #>> '{}')::uuid ORDER BY (x #>> '{}')::uuid), '{}'::uuid[]) INTO v_todos
    FROM jsonb_array_elements(_grupos) g, jsonb_array_elements(g -> 'ids') x;
  IF cardinality(v_todos) = 0 THEN
    RETURN 0;
  END IF;

  -- 4. posse: todo id e de um card da loja de quem chama (sem excecao para super admin; id inexistente e id de outra loja dao a MESMA resposta). Vem ANTES de qualquer trava: nunca se trava id alheio.
  IF v_loja IS NULL OR (SELECT count(*) FROM public.modelos m WHERE m.id = ANY (v_todos) AND m.tenant_id = v_loja) <> cardinality(v_todos) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- 4b. referencias do patch: todo id de cadastro (colecao, categoria, subcategorias, estilista, linha, mes, ano) existe NA loja de quem chama. Esta funcao roda como dono (a RLS nao vale) e a FK so exige que o id exista em
  --     alguma loja: sem esta conferencia um id de outra loja entraria no card. Id inexistente e id de outra loja dao a MESMA resposta; null (limpar o campo) passa. Tambem vem ANTES de qualquer trava.
  FOR v_k, v_val IN
    SELECT DISTINCT kv.key, kv.value #>> '{}'
      FROM jsonb_array_elements(_grupos) g, jsonb_each(g -> 'patch') kv
     WHERE kv.key = ANY (c_refs) AND jsonb_typeof(kv.value) <> 'null'
     ORDER BY 1, 2
  LOOP
    v_ok := CASE v_k
      WHEN 'colecao_id' THEN EXISTS (SELECT 1 FROM public.colecoes t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      WHEN 'categoria_principal_id' THEN EXISTS (SELECT 1 FROM public.categorias_produto t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      WHEN 'subcategoria1_id' THEN EXISTS (SELECT 1 FROM public.subcategorias1_produto t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      WHEN 'subcategoria2_id' THEN EXISTS (SELECT 1 FROM public.subcategorias2_produto t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      WHEN 'estilista_id' THEN EXISTS (SELECT 1 FROM public.colaboradores t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      WHEN 'linha_id' THEN EXISTS (SELECT 1 FROM public.linhas t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      WHEN 'mes_id' THEN EXISTS (SELECT 1 FROM public.meses t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      WHEN 'ano_id' THEN EXISTS (SELECT 1 FROM public.anos t WHERE t.id = v_val::uuid AND t.tenant_id = v_loja)
      ELSE false END;
    IF NOT v_ok THEN
      RAISE EXCEPTION 'nao_encontrado: %', v_k USING ERRCODE = 'P0002';
    END IF;
  END LOOP;

  -- 5. travas na ORDEM UNICA do projeto (a mesma do Salvar do Sheet e das RPCs da M.O./BOM): a chave de cada card, em ordem de id, e depois as linhas de modelos, em ordem de id.
  --    Vale para toda loja, tenha ou nao a regra dos obrigatorios ligada: duas chamadas ao mesmo tempo, com os grupos em ordens diferentes, ficam em serie e nunca em impasse.
  FOREACH v_id IN ARRAY v_todos LOOP
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || v_id::text));
  END LOOP;
  SELECT count(*) INTO v_n FROM (SELECT 1 FROM public.modelos m WHERE m.id = ANY (v_todos) ORDER BY m.id FOR UPDATE) s;
  IF v_n <> cardinality(v_todos) THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  -- 6. foto de ANTES de todos os cards (uma vez so), um UPDATE por grupo (so as colunas presentes no patch; o valor chega pelo tipo da propria coluna) e conferencia de DEPOIS (o veredito e do estado final de todos os grupos)
  v_obrig := public._obrig_antes(v_todos);
  FOR v_g IN SELECT t.e FROM jsonb_array_elements(_grupos) WITH ORDINALITY AS t(e, n) ORDER BY t.n LOOP
    v_ids := ARRAY(SELECT DISTINCT (x #>> '{}')::uuid FROM jsonb_array_elements(v_g -> 'ids') x);
    IF cardinality(v_ids) = 0 OR v_g -> 'patch' = '{}'::jsonb THEN
      CONTINUE;
    END IF;
    SELECT string_agg(format('%1$I = r.%1$I', k), ', ' ORDER BY k) INTO v_sets FROM jsonb_object_keys(v_g -> 'patch') AS k;
    EXECUTE format('UPDATE public.modelos m SET %s FROM jsonb_populate_record(NULL::public.modelos, $1) r WHERE m.id = ANY ($2) AND m.tenant_id = $3', v_sets)
      USING v_g -> 'patch', v_ids, v_loja;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;
  END LOOP;
  PERFORM public._obrig_depois(v_obrig);
  RETURN v_total;
END
$function$;

-- public.editar_cards_em_massa(jsonb) (nova)
CREATE OR REPLACE FUNCTION public.editar_cards_em_massa(_grupos jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Editar em massa numa transacao so: login, modulo Criacao e a pagina do Planejamento OU do Desenvolvimento (a mesma dupla do Salvar do Sheet), tudo ANTES de qualquer leitura.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado: login' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('criacao');
  PERFORM public._seg_exige_pagina('criacao_planejamento', 'criacao_desenvolvimento');
  RETURN public._editar_cards_em_massa_core(_grupos);
END
$function$;

-- ACL: o _core nao e chamavel por ninguem de fora (invariante 9: revogue dos TRES); o wrapper so por quem esta logado (nem anon nem PUBLIC)
REVOKE EXECUTE ON FUNCTION public._editar_cards_em_massa_core(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.editar_cards_em_massa(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.editar_cards_em_massa(jsonb) TO authenticated;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois, x.concedida FROM (VALUES
      ('public._editar_cards_em_massa_core(jsonb)', 'c7502bd07b1583fe528f8c03e14a47e9', false),
      ('public.editar_cards_em_massa(jsonb)', 'b967a1df0231dfdfb4418c1d7fab06ea', true)
    ) AS x(sig, depois, concedida) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig997_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure(r.sig) AND a.privilege_type = 'EXECUTE' AND a.grantee = 0)
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') IS DISTINCT FROM r.concedida THEN
      RAISE EXCEPTION 'obrig997_pos: a ACL de % ficou errada', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o _core cita a foto de antes e a conferencia de depois exatamente uma vez cada; o wrapper nao cita nenhuma das duas
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._editar_cards_em_massa_core(jsonb)')
              AND ((length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_antes(', ''))) <> length('public._obrig_antes(')
                OR (length(p.prosrc) - length(replace(p.prosrc, 'public._obrig_depois(', ''))) <> length('public._obrig_depois('))) THEN
    RAISE EXCEPTION 'obrig997_pos: o _core nao cita a foto de antes e a conferencia de depois exatamente uma vez cada' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.editar_cards_em_massa(jsonb)') AND p.prosrc ~ '_obrig_') THEN
    RAISE EXCEPTION 'obrig997_pos: o wrapper cita funcao _obrig_*' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
