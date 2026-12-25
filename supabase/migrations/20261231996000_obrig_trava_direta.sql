-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 4 do plano: a TRAVA nas gravacoes DIRETAS (PostgREST) de dados e de mudanca de coluna, e o fechamento do card ja nascido adiantado e do card que VOLTA ao kanban (R8).
-- Tudo vale so para a loja com a regra ligada (lista do super admin + coluna escolhida: a mesma conta de _obrig_ativo); sem isso, a unica mudanca visivel e UMA chamada extra (a sonda) que devolve false por comando em `modelos`, mais os 2 gatilhos de posicao da R8 (um comando sem nenhum dos 3 eventos gasta cerca de 0,4-1,3 ms).
-- O QUE FAZ:
--   1) _obrig_conferir_direto(tabela, antigas, novas) boolean VOLATILE DEFINER = o conferente das gravacoes diretas. E a UNICA _obrig_* CONCEDIDA a authenticated (o gatilho INVOKER a chama como quem gravou);
--      revogada de PUBLIC e anon. Sem login (auth.uid() nulo) devolve false sem olhar nada. Modo SONDA (antigas e novas NULL): devolve se a loja de get_user_tenant_id() tem a regra ligada (super admin inclusive: a RLS das 4 tabelas nao tem
--      excecao de super admin, o gatilho so ve linhas da loja de quem chama; com a regra desligada nenhuma trava age, nem para ele: M-3). Modo
--      CONFERENCIA: tabela entre modelos, produtos_acabados, produtos_importados e modelo_etiquetas (outra = false); antigas/novas = listas de to_jsonb(linha) pareadas por id (lado que nao existe = lista VAZIA, nunca NULL).
--      So olha cards da loja de quem chama (qualquer loja, se super admin) com a regra ligada; card de outra loja e pulado em silencio. A LOJA DA CONTA e sempre a de modelos.tenant_id lida no banco (nunca do JSON): exigidos,
--      colunas efetivas e fluxo saem dela. Ordem das recusas (P0001): dados, depois mover, depois criar ja enviado; devolve true quando nada foi recusado.
--      DADOS: so linha pareada (UPDATE). Unidades = as col: (modelos), pa:/pi: (produtos) que mudaram, com a MESMA normalizacao do retrato (texto sem espacos nas pontas, '' / 0 / lista e objeto vazios = vazio), cada lado com a
--        origem do proprio lado (a exclusao do preco do card comprado vale por retrato). Descarta linha sem unidade e linha cuja unica unidade e col:preco_venda (a lista do Planejamento grava preco direto: C12).
--        Posicao = a coluna da linha ANTIGA (produto: a do card); sem Ordem de Criacao ou com Reprovado no Planejamento = sem posicao. A origem NOVA escolhe card proprio ou comprado (o Editar em massa troca a origem).
--        Todas as linhas num avaliador so por loja; _obrig_veredito(..., false): sem a regra 3 (R2); uma recusa 'obrigatorios_faltando' com todos os cards.
--      MOVER (so modelos): linha cuja coluna mudou, LANCADA OU NAO (com ou sem Ordem: I-2; a isencao do card lancado foi fechada, ver o item 2b) e linha INSERIDA ja com coluna: limite = _obrig_limite_puro com o status ANTIGO (card novo = "sem coluna" = 1a coluna, isto e, a coluna
--        GRAVADA e julgada como ENTRADA no fluxo); destino fora do limite = recusa unica 'obrigatorios_faltando_mover'. Voltar, Reprovado e destino fora do fluxo seguem livres. Este bloco NAO julga a troca de origem nem
--        a volta ao kanban (Ordem ligada, saida do Reprovado): o dono desses 3 eventos e o gatilho de POSICAO (item 2b), o mesmo julgamento de entrada em qualquer papel do banco. Desfazer o lancamento NAO e julgado por ninguem (item 2b).
--      CRIAR JA ENVIADO (so modelos, linha INSERIDA com enviado_cad = true): recusa 'obrig_criar_enviado: <id>,<id>' (ate 40; depois ';+<n>'), com ou sem obrigatorio vazio: no INSERT a guarda do envio nao roda.
--      INSUMOS (modelo_etiquetas): o card e o modelo_id; linha inserida, apagada ou de conteudo diferente = unidade tab:modelo_etiquetas do card; posicao = a coluna atual do card (mesma regra de "sem etapa"); card com o
--        marcador de criacao valido para quem chama (obrig_criacao_ate > now() e obrig_criacao_por = auth.uid()) e pulado (C13). Trava a linha do card (ordem do id) antes de ler a coluna.
--   2) fn_obrig_trava_direta() trigger INVOKER = sai sem fazer nada se current_user nao e authenticated/anon ou se app.explosao_sistema = 'on'; chama a sonda; monta antigas/novas (UPDATE: so as linhas que mudaram;
--      INSERT: todas as novas; DELETE: todas as antigas; nunca NULL) e chama o conferente. NAO tem copia da regra, lista de colunas nem normalizacao: so chama o conferente (teste de anti-drift).
--      UPDATE que troca o id de uma linha (o par antigo x novo e feito por id) deixa linha sem par: recusa 'obrigatorios_id_alterado' (P0001) antes de olhar os dados, so na loja com a regra ligada (a sonda decide, super admin
--      inclusive: M-3; teste super_admin_troca_id_loja_sem_regra_nao_e_recusada_pela_trava). Ciclo de ids na mesma
--      instrucao nao existe (a chave primaria recusa 23505), entao toda troca de id deixa ao menos uma linha sem par. A tela deve traduzir a recusa (Task 5, erro-mensagem.ts).
--   2b) fn_obrig_ganha_posicao() trigger DEFINER (R8, decisao "A" do dono, 25/dez; adiado ao fim da transacao pela 2a revisao de seguranca) = o gatilho de POSICAO: vale para QUALQUER papel do banco (funcao DEFINER, cascata,
--      gravacao direta), porque quem decide e a pessoa logada, lida pelo conferente (sem login = gravacao do servidor: nada a decidir, como em toda a 996000). Quando o card GANHA posicao no kanban ou TROCA de regra, ele e julgado como
--      ENTRADA na coluna em que esta (limite a partir da 1a coluna do fluxo, com as regras da origem DEPOIS da instrucao), SO PELO TETO: card na coluna exigida ou antes dela, com o campo vazio, passa (D4); card alem dela com o campo vazio
--      recusa 'obrigatorios_faltando_mover: <id>=<chaves>' (a mesma recusa e a mesma conta do INSERT adiantado: chama o conferente com a linha do card e enviado_cad = false, que nao entra no julgamento); alem dela com tudo preenchido passa.
--      Os 3 eventos, vistos na linha antiga x nova do mesmo comando: Ordem de Criacao false -> true; status do Planejamento sai de Reprovado; origem troca entre card proprio e comprado (os 2
--      sentidos; revenda <-> importado nao muda de classe). Cada evento e julgado em UM lugar so (aqui): a troca de origem deixou de ser julgada pelo conferente das gravacoes diretas.
--      DESFAZER O LANCAMENTO (lancado true -> false) NAO E JULGADO (D5 do dono; decisao "A" nomeou so sair do Reprovado e religar a Ordem; a Task 11 do plano o lista em "o que NAO trava"): o evento vem de CQ, Corte e Lancamentos
--        (fn_rebaixa_lancado_cq, lancar_modelo com _send=false), que a D5 deixa livres. Foi julgado na versao anterior desta migration (4 eventos) e saiu a pedido da revisao. O card que volta assim ao kanban alem do teto e com o campo vazio
--        fica como esta; quem o segura dali em diante e o D9 (nao anda para a frente) e o D8 (o Salvar de outro campo recusa). O gatilho de COMANDO nao o anota; o filtro grosso (WHEN) do gatilho adiado ainda cita a coluna lancado (nao foi
--        mudado de proposito: a linha adiada de um deslancar le a marca vazia e sai na 1a instrucao, sem julgar nada).
--      ISENCAO DO CARD LANCADO FECHADA (revisao de seguranca, 25/dez): o MOVER pulava a linha lancada; com o deslancar livre, "lancar -> mover direto alem do teto -> lancar_modelo com _send=false" levava o card ao kanban alem do teto e vazio.
--        Agora o conferente julga a linha lancada como qualquer outra: o MOVER e, pelo gatilho de posicao, os 3 eventos (Ordem, Reprovado, origem) valem tambem com o card lancado. Continuam livres: o motor (app.kanban_sistema) e as funcoes DEFINER
--        de CQ, Corte e Lancamentos (rodam como dono, nao passam pelo gatilho direto; nenhuma grava a coluna do kanban, a Ordem, o status do Planejamento nem a origem). Conferido: nenhuma tela legitima grava a coluna de card lancado (a Ficha so
--        mostra a etapa para card enviado e nao lancado). Residuo aceito: o card que JA esta alem do teto e vazio (legado) continua assim ate alguem tocar num dos 3 eventos ou mover a coluna.
--      FICA LIVRE, de proposito: o motor do kanban e kanban_restaurar (so mudam a coluna; saem pela marca app.kanban_sistema), kanban_mover (Task 6B), voltar uma coluna, voltar_modelo_desenvolvimento e desfazer o lancamento (nao sao nenhum dos 3 eventos).
--      JULGA O ESTADO FINAL, NO COMMIT (nao no UPDATE): a mesma funcao serve a 2 gatilhos. (a) trg_zz_obrig_zz_posicao (AFTER UPDATE, de COMANDO, com tabela de transicao): so ANOTA, na marca da transacao app.obrig_posicao, os cards que
--      tiveram um dos 3 eventos (sai na 1a linha se app.kanban_sistema esta ligada; nao julga nada). (b) trg_zz_obrig_zz_posicao_fim (gatilho de RESTRICAO, DEFERRABLE INITIALLY DEFERRED, por linha, WHEN so quando uma das 4 colunas mudou): no
--      COMMIT (ou num SET CONSTRAINTS ... IMMEDIATE) a 1a linha adiada que dispara le a marca, a zera, rele cada card anotado COMO ELE FICOU e chama o conferente UMA vez com todos (uma recusa so, com todos os cards); as outras linhas adiadas
--      saem na 1a instrucao. Motivo: uma funcao de varias instrucoes (salvar_card_planejamento grava o cabecalho ANTES de BOM, insumos, M.O., equipe e grade) pode esvaziar uma secao exigida DEPOIS do UPDATE que tira o card do Reprovado, e o
--      _obrig_depois classifica o card pela foto de ANTES (sem posicao): o julgamento no instante do UPDATE deixava o card sair do Reprovado com tudo preenchido e terminar alem do teto com a secao vazia; julgando no fim, o que a funcao
--      fez depois tambem conta (e "trocar a origem ou desreprovar e PREENCHER a secao no mesmo Salvar" passa, o que o julgamento no UPDATE recusava). A recusa vem no COMMIT: o PostgREST a devolve como o erro da requisicao (mesma mensagem), e a
--      transacao toda e desfeita. Desfeito um SAVEPOINT, a marca e os eventos adiados dele somem junto. LIMITE: se alguem rodar SET CONSTRAINTS ALL IMMEDIATE (nenhuma funcao do banco faz isso; so testes) ANTES do UPDATE, a linha adiada dispara
--      no fim do comando, antes do gatilho de comando que anota, e nada e julgado; os testes usam o modo adiado e disparam depois (SET CONSTRAINTS trg_zz_obrig_zz_posicao_fim IMMEDIATE) e voltam ao adiado.
--   3) 9 gatilhos: 8 AFTER ... FOR EACH STATEMENT com tabela de transicao (um por evento): trg_zz_obrig_trava_direta em modelos, produtos_acabados e produtos_importados (UPDATE); trg_zz_obrig_trava_direta_ins em modelos (INSERT);
--      em modelo_etiquetas trg_zz_obrig_trava_direta_ins/_upd/_del; e o de anotar da posicao trg_zz_obrig_zz_posicao em modelos (UPDATE, item 2b); mais o gatilho de RESTRICAO adiado trg_zz_obrig_zz_posicao_fim em modelos (UPDATE, por linha,
--      mesma funcao). Entram DEPOIS dos que ja existem (ordem alfabetica). Gravacao do servidor (funcao DEFINER, cascata de FK, gatilhos que gravam) roda como dono e sai na 1a linha dos 7 primeiros; os de posicao nao saem por isso (so por app.kanban_sistema).
--   4) criar_card_simulacao (DEFINER, concedida a authenticated, sem chamada em src/) REDEFINIDA: cria o card SEM Ordem ja numa coluna que nao e a 1a; como dono, o gatilho nao a via ("ligar a Ordem" depois nao e julgado).
--      Passa a chamar o conferente logo depois do INSERT (mesmo julgamento do INSERT direto). O GRANT NAO e revogado (aposentar = ocultar primeiro). Md5 de antes 05334a66... (20261103148000).
-- NAO TIRA NENHUM ACESSO: revogar INSERT/UPDATE/DELETE de modelo_etiquetas de authenticated (so a tela oculta usa) caberia ao dono; o gatilho fecha o furo sem tirar nada.
-- RESULTADO DO PASSO 0 (sondagem do banco real, copia local, 24/dez):
--   * modelos: 40 gatilhos, NENHUM AFTER STATEMENT. fn_kanban_status_guard e fn_modelo_preco_venda_gate so rodam no UPDATE (nao no INSERT: por isso o INSERT adiantado e o enviado_cad exigem este gatilho). trg_colab_rev soma 1 ao rev
--     em todo UPDATE (o filtro "linha que mudou" nao corta nada em modelos e produtos). authenticated tem a tabela inteira (ate as 2 colunas do marcador: o gatilho da 995700 vence).
--   * produtos_acabados/produtos_importados: authenticated so tem SELECT na tabela e UPDATE nas colunas mix_id e modelo_id (permissao de coluna): o ramo pa:/pi: so alcanca o vinculo; fica de defesa.
--     fn_produto_tamanho_tipo_handover anula o Tamanho em do produto ao vincular (modelo_id muda): isso nao conta como mudanca da pessoa.
--   * modelo_etiquetas: authenticated tem INSERT/UPDATE/DELETE (policy child_all_modelo_etiquetas): a UNICA das 8 tabelas tab: de _obrig_unidades() com escrita direta (as outras 7: f|f|f). Sao 8 tabelas tab:, nao 9.
--   * quem grava: tela por PostgREST so em usePlanejamentoSave.ts, duplicar-card.ts:99 e criacao.planejamento.tsx:1911 (INSERT sem status, sem Ordem e sem enviado_cad), 14 UPDATEs e 3 DELETEs; insumos direto so no Sheet oculto
--     (ModeloDetailPanel.tsx:2114-2123). Nenhuma tela cria card adiantado nem muda a coluna de card sem Ordem. 23 RPCs DEFINER concedidas e funcoes de gatilho gravam como dono (nao passam por aqui).
--   * RLS das 4 tabelas: tenant_id = get_user_tenant_id(), SEM excecao de super admin: o UPDATE direto de super admin em card de outra loja afeta 0 linhas.
--   * unica INVOKER que grava modelos: voltar_modelo_desenvolvimento (liga app.explosao_sistema em volta): sai pela GUC. criar_card_simulacao: ver o item 4.
-- GUARDAS: as 3 funcoes novas, se ja existem, so aceitam o texto DEPOIS ou o NEUTRO do _down; criar_card_simulacao so entra se o md5 vivo for o ANTES (05334a66...) ou o DEPOIS (esta migration); os 9 gatilhos, se ja existem,
--   tem de ser os desta migration (ligados, mesma funcao e evento, mesmas tabelas de transicao). 994000, 995000 e 995700 precisam estar aplicadas.
-- TRAVA: CREATE TRIGGER pega SHARE ROW EXCLUSIVE nas 4 tabelas (a de modelos e a mais lida do app): HORARIO CALMO, como a 480000. lock_timeout 1500 ms e ate 3 tentativas por gatilho dentro do arquivo (1 s entre elas):
--   55P03 = nada mudou naquele gatilho, e so rodar de novo (cada gatilho que ja existe e pulado). Reaplicar com tudo no lugar nao toma trava nenhuma. NAO toca auth/storage/realtime.
-- CUSTO (medido na copia local, 300 linhas num comando so, 2 rodadas; EXPLAIN ANALYZE em ms; antes = banco sem a 996000, depois = com ela). O gatilho e de COMANDO (tabela de transicao): 1 chamada por comando, nao por linha.
--   dono / DEFINER / cascata (sai na 1a linha pelo current_user): UPDATE modelos 1278 -> 1272 e 1285 (gatilho 0,15-0,51); INSERT 94 -> 96 e 109 (0,01); insumos 28 -> 26 e 26 (0,07). Apagar 300 cards com 1 insumo cada em cascata: 4 gatilhos de 0,06-0,09.
--   authenticated, loja SEM a regra (1 consulta de sondagem, sai cedo): UPDATE 1605 -> 1559 e 1598 (gatilho 2,1-2,3); INSERT 312 -> 304 e 329 (0,6-0,8); insumos 293 -> 289 e 294 (0,6).
--   authenticated, loja COM a regra ativa (confere tudo): UPDATE 1647 -> 1740 e 1759 (gatilho 132-158, cerca de 0,5 ms por card); INSERT 314 -> 326 e 342 (gatilho 19); insumos 336 -> 307 e 324 (gatilho 6-7).
-- CUSTO dos 2 gatilhos de posicao (R8; mesma medida, 300 cards num UPDATE so; Ordem LIGADA de uma vez em 300 cards, o evento mais pesado; 'comando' = o UPDATE inteiro; 'fim' = o julgamento no fim da transacao, medido em separado):
--   comando SEM evento (SET mix_id = mix_id): o gatilho de comando gasta 0,4-1,3 ms (comando todo 58-66 ms como dono, 341-495 como authenticated, os mesmos com e sem os 2 gatilhos); nenhuma linha adiada entra na fila (o WHEN so olha as 4 colunas).
--   comando COM o evento, dono sem login: gatilho de comando 0,6-1,1 ms; fim 26-28 ms (nada e conferido: o conferente devolve false sem login).
--   comando COM o evento, com login (DEFINER, como o Sheet e o Editar em massa; ou authenticated): fim 107-113 ms na loja SEM a regra e 178-230 ms na loja COM a regra ativa (card dentro do teto). Evento em 300 cards numa requisicao so e raro; o caso de 1 card custa poucos ms.
--   O custo do fim vem de reler e montar a linha inteira (to_jsonb) de cada card anotado antes de chamar o conferente UMA vez; nao ha 2a lista de colunas. Nao otimizado de proposito (evento raro).
-- DEPLOY: banco ANTES do site; ordem da frente: 993000 -> 994000 -> 995000 -> 995500 -> 995700 -> 996000 -> ... SITE. Ate a tela da Task 5, o Editar em massa (BulkEditDialog.tsx:158, UPDATE direto) fica RECUSADO em loja com a regra
--   ativa: nao subir esta migration sem a Task 5 no mesmo deploy (ou com a lista do super admin vazia nas lojas afetadas). As migrations seguintes CITAM o conferente: nao desfazer sem desfazer antes as seguintes (LIFO).
-- VOLTA: supabase/rollback/20261231996000_obrig_trava_direta_down.sql (as funcoes dos gatilhos viram RETURN NULL, o conferente vira RETURN false e criar_card_simulacao volta ao texto de antes: sem trava de tabela, qualquer horario;
--   os gatilhos FICAM, inertes) e, depois e opcional, em horario calmo, ..._down_drop.sql (DROP dos 9 gatilhos e das 3 funcoes; recusa enquanto outra funcao as citar). O _down_drop da 996000 tem de sair ANTES do _down_drop da
--   995700 (as colunas do marcador so saem sem consumidor) e da 995000 e da 994000 (as funcoes que ele cita).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public._obrig_conferir_direto(text,jsonb,jsonb)    DEPOIS 4d80878f098b46330eff2659cfde1a2d   NEUTRO e3e09eb938c96f1d4702be0f8c05990b
--   public.fn_obrig_trava_direta()                     DEPOIS da8d3d4ba0bc9201e28715b818fc95f9   NEUTRO 7f653ee2a85d9e0c5194b0a925c3259d
--   public.fn_obrig_ganha_posicao()                    DEPOIS 266a669a759efe3d8820d518afaefff1   NEUTRO cd3d3bcfcde1f6efeceb4df5318d43d3
--   public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)
--       ANTES  05334a66c8736637e40f036f14da1dc6 (texto de 20261103148000_bk_otb_pagina.sql, igual ao vivo)
--       DEPOIS b2a61fa8860634ff59376ce78323a3c4
-- =============================================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._obrig_antes(uuid[])') IS NULL OR to_regprocedure('public._obrig_depois(jsonb,boolean)') IS NULL OR to_regprocedure('public._obrig_recusar(jsonb,text)') IS NULL
     OR to_regprocedure('public._obrig_exigidos(uuid,boolean,text)') IS NULL OR to_regprocedure('public._obrig_veredito(text[],jsonb,text[],boolean)') IS NULL
     OR to_regprocedure('public._obrig_limite_puro(text[],jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._obrig_destino_ok(text[],text,text)') IS NULL
     OR to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') IS NULL OR to_regprocedure('public._obrig_unidades()') IS NULL OR to_regprocedure('public._obrig_ativo(uuid)') IS NULL THEN
    RAISE EXCEPTION 'obrig996_dep: as migrations 994000 e 995000 precisam estar aplicadas antes' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._avaliar_condicoes_kanban_core(uuid,uuid[])') IS NULL OR to_regprocedure('public._kanban_fluxo(jsonb,boolean)') IS NULL OR to_regprocedure('public._kanban_norm(text)') IS NULL THEN
    RAISE EXCEPTION 'obrig996_dep: faltam as funcoes do kanban de uso interno (avaliador, fluxo, norm)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('obrig_criacao_ate', 'obrig_criacao_por')) <> 2 THEN
    RAISE EXCEPTION 'obrig996_dep: a 995700 (marcador de criacao em modelos) precisa estar aplicada antes' USING ERRCODE = 'P0001';
  END IF;
  -- as 3 funcoes novas: so uma assinatura de cada; se ja existem (ida repetida ou depois do _down), so o texto DEPOIS ou o NEUTRO
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('_obrig_conferir_direto', 'fn_obrig_trava_direta', 'fn_obrig_ganha_posicao'))
     <> (SELECT count(*) FROM unnest(ARRAY['public._obrig_conferir_direto(text,jsonb,jsonb)', 'public.fn_obrig_trava_direta()', 'public.fn_obrig_ganha_posicao()']) AS s(s) WHERE to_regprocedure(s.s) IS NOT NULL) THEN
    RAISE EXCEPTION 'obrig996_fn: ja existe funcao com o nome de uma das 3 e com OUTRA assinatura - confira antes de aplicar' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.depois, x.neutro FROM (VALUES
      ('public._obrig_conferir_direto(text,jsonb,jsonb)', '4d80878f098b46330eff2659cfde1a2d', 'e3e09eb938c96f1d4702be0f8c05990b'),
      ('public.fn_obrig_trava_direta()', 'da8d3d4ba0bc9201e28715b818fc95f9', '7f653ee2a85d9e0c5194b0a925c3259d'),
      ('public.fn_obrig_ganha_posicao()', '266a669a759efe3d8820d518afaefff1', 'cd3d3bcfcde1f6efeceb4df5318d43d3')
    ) AS x(sig, depois, neutro) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v IS DISTINCT FROM r.depois AND v IS DISTINCT FROM r.neutro THEN
        RAISE EXCEPTION 'obrig996_fn: % ja existe com texto inesperado (md5 %) - outra mudanca por cima; gere de novo', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;
  -- criar_card_simulacao: uma assinatura so, e o texto tem de ser o ANTES (20261103148000) ou o DEPOIS (esta migration)
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'criar_card_simulacao') <> 1
     OR to_regprocedure('public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'obrig996_fn: criar_card_simulacao nao existe com a assinatura esperada (ou tem sobrecarga estranha)' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)')));
  IF v IS DISTINCT FROM '05334a66c8736637e40f036f14da1dc6' AND v IS DISTINCT FROM 'b2a61fa8860634ff59376ce78323a3c4' THEN
    RAISE EXCEPTION 'obrig996_fn: criar_card_simulacao com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', v USING ERRCODE = 'P0001';
  END IF;
  -- os 9 gatilhos, se ja existem: so os desta migration (mesma funcao, mesmo evento, desabilitado = divergente)
  FOR r IN SELECT x.tab, x.nome, x.tipo, x.antigas, x.novas, x.fn FROM (VALUES
      ('modelos', 'trg_zz_obrig_trava_direta', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('modelos', 'trg_zz_obrig_trava_direta_ins', 'INSERT', 4, NULL, 'novas', 'fn_obrig_trava_direta'),
      ('produtos_acabados', 'trg_zz_obrig_trava_direta', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('produtos_importados', 'trg_zz_obrig_trava_direta', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_ins', 'INSERT', 4, NULL, 'novas', 'fn_obrig_trava_direta'),
      ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_upd', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_del', 'DELETE', 8, 'antigas', NULL, 'fn_obrig_trava_direta'),
      ('modelos', 'trg_zz_obrig_zz_posicao', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_ganha_posicao'),
      ('modelos', 'trg_zz_obrig_zz_posicao_fim', 'UPDATE', 17, NULL, NULL, 'fn_obrig_ganha_posicao')
    ) AS x(tab, nome, ev, tipo, antigas, novas, fn) LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || r.tab)::regclass AND t.tgname = r.nome AND NOT t.tgisinternal
                 AND (t.tgenabled <> 'O' OR t.tgfoid IS DISTINCT FROM to_regprocedure('public.' || r.fn || '()') OR t.tgtype <> r.tipo
                      OR t.tgoldtable IS DISTINCT FROM r.antigas OR t.tgnewtable IS DISTINCT FROM r.novas
                      OR (r.tipo = 17 AND NOT (t.tgconstraint <> 0 AND t.tgdeferrable AND t.tginitdeferred)))) THEN
      RAISE EXCEPTION 'obrig996_dep: o gatilho % em % existe divergente (desabilitado ou outra funcao/evento) - rode o _down_drop e reaplique a ida em horario calmo', r.nome, r.tab USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) _obrig_conferir_direto(tabela, antigas, novas): o conferente das gravacoes diretas (a UNICA _obrig_* concedida a authenticated)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_conferir_direto(_tabela text, _antigas jsonb, _novas jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid    uuid := auth.uid();
  v_loja   uuid;
  v_super  boolean;
  v_ant    jsonb;
  v_nov    jsonb;
  v_un     jsonb := public._obrig_unidades();
  v_ativas uuid[];
  v_cards  uuid[];
  v_pref   text;
  v_orig   text;
  v_dados  jsonb := '{}'::jsonb;  -- card -> { t, un, ex }: dado mudado com algum exigido na posicao
  v_mov    jsonb := '{}'::jsonb;  -- card -> { t, c, de, para }: troca de coluna que pode passar do limite
  v_cache  jsonb := '{}'::jsonb;  -- "<loja>:<comprado>" -> { fl, cols }: fluxo e colunas efetivas
  v_cond   jsonb := '{}'::jsonb;  -- card -> { condicao: bool }, avaliado UMA vez por loja
  v_env    uuid[] := '{}'::uuid[];
  v_faltas jsonb := '{}'::jsonb;
  r        record;
  v_t      uuid;
  v_ids    text[];
  v_un_ch  text[];
  v_ex     text[];
  v_fl     text[];
  v_falta  text[];
  v_lim    jsonb;
  v_comp   boolean;
  v_comp_a boolean;
  v_pos    text;
  v_spa    text;
  v_key    text;
  v_txt    text;
BEGIN
  -- sem login (gravacao do proprio servidor): nada a conferir e nada a decidir
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;
  v_loja := public.get_user_tenant_id();
  v_super := coalesce(public.is_super_admin(), false);
  -- SONDA: sem linhas, so diz se a loja de quem chama tem a regra ligada, super admin inclusive (a RLS das 4 tabelas nao tem excecao de super admin: o gatilho so ve linhas da loja de quem chama;
  -- a conta de cada linha usa a loja do proprio card)
  IF _antigas IS NULL AND _novas IS NULL THEN
    RETURN public._obrig_ativo(v_loja);
  END IF;
  IF _tabela IS NULL OR _tabela <> ALL (ARRAY['modelos', 'produtos_acabados', 'produtos_importados', 'modelo_etiquetas']) THEN
    RETURN false;
  END IF;
  v_ant := CASE WHEN jsonb_typeof(_antigas) = 'array' THEN _antigas ELSE '[]'::jsonb END;
  v_nov := CASE WHEN jsonb_typeof(_novas) = 'array' THEN _novas ELSE '[]'::jsonb END;

  -- as lojas dos cards envolvidos que contam: a de quem chama (qualquer uma, se super admin) COM a regra ligada; linha de outra loja e pulada em silencio
  v_ativas := ARRAY(
    SELECT t.tenant_id
      FROM (SELECT DISTINCT m.tenant_id
              FROM public.modelos m
             WHERE m.id IN (SELECT DISTINCT (e.j ->> CASE WHEN _tabela = 'modelos' THEN 'id' ELSE 'modelo_id' END)::uuid
                              FROM (SELECT x.j FROM jsonb_array_elements(v_ant) AS x(j) UNION ALL SELECT y.j FROM jsonb_array_elements(v_nov) AS y(j)) e
                             WHERE jsonb_typeof(e.j) = 'object')) t
     WHERE (v_super OR t.tenant_id = v_loja) AND public._obrig_ativo(t.tenant_id));
  IF cardinality(v_ativas) = 0 THEN
    RETURN true;
  END IF;

  IF _tabela = 'modelos' THEN
    FOR r IN
      SELECT x.id, x.ja, x.jn, m.tenant_id AS t
        FROM (SELECT coalesce(nv.id, av.id) AS id, av.j AS ja, nv.j AS jn
                FROM (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_nov) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) nv
                FULL JOIN (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_ant) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) av ON av.id = nv.id) x
        JOIN public.modelos m ON m.id = x.id
       WHERE m.tenant_id = ANY (v_ativas)
       ORDER BY x.id
    LOOP
      CONTINUE WHEN r.jn IS NULL;  -- linha apagada: nao ha gatilho de DELETE em modelos
      -- a conta do card e a do estado DEPOIS (a origem nova escolhe card proprio ou comprado) e a do ANTES para a exclusao de preco do comprado (por retrato)
      v_comp := coalesce(r.jn ->> 'origem', 'interno') IN ('revenda', 'importado');
      v_comp_a := coalesce(r.ja ->> 'origem', 'interno') IN ('revenda', 'importado');
      IF r.ja IS NOT NULL THEN
        -- DADOS (so linha pareada): unidades col: que mudaram, com a mesma normalizacao do retrato
        SELECT coalesce(array_agg(g.k ORDER BY g.k), '{}'::text[]) INTO v_un_ch
          FROM (
            SELECT z.k
              FROM (
                SELECT 'col:' || e.key AS k,
                       CASE WHEN s.excl AND e.key IN ('preco_venda', 'preco_atacado') THEN 'null'::jsonb
                            ELSE CASE jsonb_typeof(e.value)
                                   WHEN 'string' THEN CASE WHEN btrim(e.value #>> '{}') = '' THEN 'null'::jsonb ELSE to_jsonb(btrim(e.value #>> '{}')) END
                                   WHEN 'number' THEN CASE WHEN (e.value #>> '{}')::numeric = 0 THEN 'null'::jsonb ELSE e.value END
                                   WHEN 'array' THEN CASE WHEN jsonb_array_length(e.value) = 0 THEN 'null'::jsonb ELSE e.value END
                                   WHEN 'object' THEN CASE WHEN e.value = '{}'::jsonb THEN 'null'::jsonb ELSE e.value END
                                   ELSE coalesce(e.value, 'null'::jsonb)
                                 END
                       END AS v
                  FROM (VALUES (r.ja, v_comp_a), (r.jn, v_comp)) AS s(j, excl)
                 CROSS JOIN LATERAL jsonb_each(s.j) AS e(key, value)
                 WHERE v_un ? ('col:' || e.key)
              ) z
             GROUP BY z.k
            HAVING count(DISTINCT z.v) > 1
          ) g;
        -- sem unidade, ou so o preco de venda (a lista do Planejamento grava preco direto: C12): nao e dado julgado
        IF cardinality(v_un_ch) > 0 AND v_un_ch <> ARRAY['col:preco_venda']::text[] THEN
          -- posicao = a coluna da linha ANTIGA; sem Ordem de Criacao ou com Reprovado no Planejamento = sem posicao (nada exigido)
          v_spa := r.ja ->> 'status_planejamento';
          v_pos := CASE WHEN NOT coalesce((r.ja ->> 'ordem_criacao_enviada')::boolean, false) THEN NULL
                        WHEN public._kanban_norm(v_spa) = 'reprovado' THEN NULL
                        ELSE r.ja ->> 'status_desenvolvimento' END;
          v_ex := public._obrig_exigidos(r.t, v_comp, v_pos);
          IF cardinality(v_ex) > 0 THEN
            v_dados := v_dados || jsonb_build_object(r.id::text, jsonb_build_object('t', r.t, 'un', to_jsonb(v_un_ch), 'ex', to_jsonb(v_ex)));
          END IF;
        END IF;
      ELSE
        -- card INSERIDO: os dados nao sao julgados (C13). Ja enviado a Explosao: so pela RPC que confere o envio
        IF coalesce((r.jn ->> 'enviado_cad')::boolean, false) THEN
          v_env := v_env || r.id;
        END IF;
      END IF;
      -- MOVER: card (lancado ou nao: a isencao foi fechada, senao mover o card lancado e deslancar depois o levaria alem do teto) que mudou de coluna (com ou sem Ordem) ou nasceu ja com coluna; o ANTES de um card novo e "sem coluna" (1a coluna): a coluna gravada e julgada como entrada no fluxo da origem da linha,
      -- haja ou nao Ordem de Criacao e qualquer que seja o status do Planejamento. A troca de origem e a volta ao kanban (Ordem ligada, saida do Reprovado) NAO passam por aqui: sao do gatilho de posicao; desfazer o lancamento nao e julgado (D5)
      IF public._kanban_norm(r.jn ->> 'status_desenvolvimento') <> ''
         AND (r.ja IS NULL OR public._kanban_norm(r.ja ->> 'status_desenvolvimento') IS DISTINCT FROM public._kanban_norm(r.jn ->> 'status_desenvolvimento')) THEN
        v_key := r.t::text || ':' || v_comp::text;
        IF NOT v_cache ? v_key THEN
          SELECT public._kanban_fluxo(jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas), v_comp)
            INTO v_fl
            FROM (SELECT 1) AS um
            LEFT JOIN public.tenant_config tc ON tc.tenant_id = r.t;
          v_cache := v_cache || jsonb_build_object(v_key, jsonb_build_object('fl', to_jsonb(v_fl), 'cols', public._obrig_colunas_efetivas(r.t, v_comp, v_fl)));
        END IF;
        -- sem coluna exigida no fluxo do card nao ha teto: nada a conferir
        IF (v_cache -> v_key -> 'cols') <> '{}'::jsonb THEN
          v_mov := v_mov || jsonb_build_object(r.id::text, jsonb_build_object('t', r.t, 'c', v_comp, 'de', CASE WHEN r.ja IS NULL THEN NULL::text ELSE r.ja ->> 'status_desenvolvimento' END, 'para', r.jn ->> 'status_desenvolvimento'));
        END IF;
      END IF;
    END LOOP;

  ELSIF _tabela IN ('produtos_acabados', 'produtos_importados') THEN
    -- hoje authenticated so tem UPDATE em mix_id e modelo_id: aqui so alcanca o vinculo (que passa); fica de defesa para o dia em que o acesso mudar
    v_pref := CASE WHEN _tabela = 'produtos_acabados' THEN 'pa:' ELSE 'pi:' END;
    v_orig := CASE WHEN _tabela = 'produtos_acabados' THEN 'revenda' ELSE 'importado' END;
    FOR r IN
      SELECT nv.id, av.j AS ja, nv.j AS jn, (nv.j ->> 'modelo_id')::uuid AS card, m.tenant_id AS t,
             m.status_desenvolvimento AS st, m.ordem_criacao_enviada AS ord, m.status_planejamento AS sp
        FROM (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_nov) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) nv
        JOIN (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_ant) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) av ON av.id = nv.id
        JOIN public.modelos m ON m.id = (nv.j ->> 'modelo_id')::uuid
       WHERE m.tenant_id = ANY (v_ativas) AND coalesce(m.origem, 'interno') = v_orig
       ORDER BY nv.id
    LOOP
      SELECT coalesce(array_agg(g.k ORDER BY g.k), '{}'::text[]) INTO v_un_ch
        FROM (
          SELECT z.k
            FROM (
              SELECT v_pref || e.key AS k,
                     CASE jsonb_typeof(e.value)
                       WHEN 'string' THEN CASE WHEN btrim(e.value #>> '{}') = '' THEN 'null'::jsonb ELSE to_jsonb(btrim(e.value #>> '{}')) END
                       WHEN 'number' THEN CASE WHEN (e.value #>> '{}')::numeric = 0 THEN 'null'::jsonb ELSE e.value END
                       WHEN 'array' THEN CASE WHEN jsonb_array_length(e.value) = 0 THEN 'null'::jsonb ELSE e.value END
                       WHEN 'object' THEN CASE WHEN e.value = '{}'::jsonb THEN 'null'::jsonb ELSE e.value END
                       ELSE coalesce(e.value, 'null'::jsonb)
                     END AS v
                FROM (VALUES (r.ja), (r.jn)) AS s(j)
               CROSS JOIN LATERAL jsonb_each(s.j) AS e(key, value)
               WHERE v_un ? (v_pref || e.key)
                 -- o vinculo (modelo_id muda) anula o Tamanho em do produto sozinho: nao e mudanca da pessoa
                 AND NOT (e.key = 'tamanho_tipo' AND (r.ja ->> 'modelo_id') IS DISTINCT FROM (r.jn ->> 'modelo_id'))
            ) z
           GROUP BY z.k
          HAVING count(DISTINCT z.v) > 1
        ) g;
      IF cardinality(v_un_ch) > 0 THEN
        v_pos := CASE WHEN NOT coalesce(r.ord, false) THEN NULL
                      WHEN public._kanban_norm(r.sp) = 'reprovado' THEN NULL
                      ELSE r.st END;
        v_ex := public._obrig_exigidos(r.t, true, v_pos);
        IF cardinality(v_ex) > 0 THEN
          v_dados := v_dados || jsonb_build_object(r.card::text, jsonb_build_object('t', r.t, 'un', to_jsonb(v_un_ch), 'ex', to_jsonb(v_ex)));
        END IF;
      END IF;
    END LOOP;

  ELSE
    -- INSUMOS (modelo_etiquetas): o card e o modelo_id da linha (das antigas e das novas); linha inserida, apagada ou com conteudo diferente = unidade tab:modelo_etiquetas do card
    v_cards := ARRAY(
      SELECT DISTINCT z.c
        FROM (
          SELECT (x.j ->> 'modelo_id')::uuid AS c
            FROM (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_nov) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) x
            LEFT JOIN (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_ant) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) w ON w.id = x.id
           WHERE w.id IS NULL
              OR (w.j ->> 'modelo_id') IS DISTINCT FROM (x.j ->> 'modelo_id')
              OR jsonb_build_object('n', x.j -> 'numero', 'e', x.j -> 'etiqueta_id', 'c', x.j -> 'cor_id', 'q', trim_scale(coalesce((x.j ->> 'consumo')::numeric, 0)), 'l', trim_scale(coalesce((x.j ->> 'loss_percent')::numeric, 0)))
                 IS DISTINCT FROM jsonb_build_object('n', w.j -> 'numero', 'e', w.j -> 'etiqueta_id', 'c', w.j -> 'cor_id', 'q', trim_scale(coalesce((w.j ->> 'consumo')::numeric, 0)), 'l', trim_scale(coalesce((w.j ->> 'loss_percent')::numeric, 0)))
          UNION ALL
          SELECT (w.j ->> 'modelo_id')::uuid
            FROM (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_ant) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) w
            LEFT JOIN (SELECT (e.j ->> 'id')::uuid AS id, e.j FROM jsonb_array_elements(v_nov) AS e(j) WHERE jsonb_typeof(e.j) = 'object' AND (e.j ->> 'id') IS NOT NULL) x ON x.id = w.id
           WHERE x.id IS NULL
              OR (w.j ->> 'modelo_id') IS DISTINCT FROM (x.j ->> 'modelo_id')
        ) z
       WHERE z.c IS NOT NULL);
    -- a chave do card (trava de linha, na ordem do id) ANTES de ler a coluna: quem mexer no card ao mesmo tempo e conferido contra o que a outra gravacao deixou
    FOR r IN
      SELECT m.id, m.tenant_id AS t, coalesce(m.origem, 'interno') IN ('revenda', 'importado') AS c,
             m.status_desenvolvimento AS st, m.ordem_criacao_enviada AS ord, m.status_planejamento AS sp
        FROM public.modelos m
       WHERE m.id = ANY (v_cards) AND m.tenant_id = ANY (v_ativas)
         -- card recem-criado por quem chama (marcador valido): passo de criacao, nao julgado (C13)
         AND NOT (coalesce(m.obrig_criacao_ate > now(), false) AND coalesce(m.obrig_criacao_por = v_uid, false))
       ORDER BY m.id
         FOR UPDATE OF m
    LOOP
      v_pos := CASE WHEN NOT coalesce(r.ord, false) THEN NULL
                    WHEN public._kanban_norm(r.sp) = 'reprovado' THEN NULL
                    ELSE r.st END;
      v_ex := public._obrig_exigidos(r.t, r.c, v_pos);
      IF cardinality(v_ex) > 0 THEN
        v_dados := v_dados || jsonb_build_object(r.id::text, jsonb_build_object('t', r.t, 'un', to_jsonb(ARRAY['tab:modelo_etiquetas']::text[]), 'ex', to_jsonb(v_ex)));
      END IF;
    END LOOP;
  END IF;

  -- as condicoes do avaliador, UMA chamada por loja para todos os cards (dado e mover)
  FOR v_t IN
    SELECT DISTINCT z.t FROM (SELECT (e.value ->> 't')::uuid AS t FROM jsonb_each(v_dados) e UNION ALL SELECT (e.value ->> 't')::uuid FROM jsonb_each(v_mov) e) z ORDER BY 1
  LOOP
    v_ids := ARRAY(
      SELECT z.k FROM (
        SELECT e.key AS k FROM jsonb_each(v_dados) e WHERE (e.value ->> 't')::uuid = v_t
        UNION
        SELECT e.key FROM jsonb_each(v_mov) e WHERE (e.value ->> 't')::uuid = v_t) z ORDER BY 1);
    v_cond := v_cond || coalesce(public._avaliar_condicoes_kanban_core(v_t, ARRAY(SELECT i::uuid FROM unnest(v_ids) AS i)), '{}'::jsonb);
  END LOOP;

  -- 1) DADOS: trava dura da gravacao direta, SEM a regra 3 (R2); uma recusa so, com todos os cards
  FOR r IN SELECT e.key AS id, e.value AS v FROM jsonb_each(v_dados) e ORDER BY e.key LOOP
    v_falta := public._obrig_veredito(ARRAY(SELECT jsonb_array_elements_text(r.v -> 'ex')), coalesce(v_cond -> r.id, '{}'::jsonb), ARRAY(SELECT jsonb_array_elements_text(r.v -> 'un')), false);
    IF cardinality(v_falta) > 0 THEN
      v_faltas := v_faltas || jsonb_build_object(r.id, to_jsonb(v_falta));
    END IF;
  END LOOP;
  IF v_faltas <> '{}'::jsonb THEN
    PERFORM public._obrig_recusar(v_faltas, 'obrigatorios_faltando');
  END IF;

  -- 2) MOVER (D9): o destino tem de cair ate o limite do card pelo status de ANTES; voltar, Reprovado e destino fora do fluxo seguem livres
  FOR r IN SELECT e.key AS id, e.value AS v FROM jsonb_each(v_mov) e ORDER BY e.key LOOP
    v_key := (r.v ->> 't') || ':' || (r.v ->> 'c');
    v_fl := ARRAY(SELECT jsonb_array_elements_text(v_cache -> v_key -> 'fl'));
    v_lim := public._obrig_limite_puro(v_fl, v_cache -> v_key -> 'cols', coalesce(v_cond -> r.id, '{}'::jsonb), r.v ->> 'de');
    IF NOT public._obrig_destino_ok(v_fl, v_lim ->> 'limite', r.v ->> 'para') THEN
      v_faltas := v_faltas || jsonb_build_object(r.id, coalesce(v_lim -> 'faltam', '[]'::jsonb));
    END IF;
  END LOOP;
  IF v_faltas <> '{}'::jsonb THEN
    PERFORM public._obrig_recusar(v_faltas, 'obrigatorios_faltando_mover');
  END IF;

  -- 3) CRIAR JA ENVIADO (I-2): o INSERT nao passa pela guarda do envio; o envio a Explosao e so pela RPC que confere a D6
  IF cardinality(v_env) > 0 THEN
    SELECT string_agg(x.i::text, ',' ORDER BY x.i) FILTER (WHERE x.rn <= 40) INTO v_txt
      FROM (SELECT i, row_number() OVER (ORDER BY i) AS rn FROM unnest(v_env) AS u(i)) x;
    IF cardinality(v_env) > 40 THEN
      v_txt := v_txt || ';+' || (cardinality(v_env) - 40)::text;
    END IF;
    RAISE EXCEPTION 'obrig_criar_enviado: %', v_txt USING ERRCODE = 'P0001';
  END IF;
  RETURN true;
END
$function$;

-- ======================================================================================================================================
-- 2) fn_obrig_trava_direta(): a funcao dos 7 gatilhos (monta as listas e chama o conferente; nenhuma regra mora aqui)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.fn_obrig_trava_direta()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ant jsonb;
  v_nov jsonb;
BEGIN
  -- so a gravacao de quem esta logado pela API passa por aqui: funcao do banco (dono), servidor e a Explosao do sistema saem sem fazer nada
  IF current_user NOT IN ('authenticated', 'anon') OR coalesce(current_setting('app.explosao_sistema', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  -- sonda: loja sem a regra ligada (ou sem login) = nao monta nada
  IF NOT public._obrig_conferir_direto(TG_TABLE_NAME, NULL, NULL) THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    -- trocar o id da linha tira ela do par antigo x novo e escaparia do julgamento: linha sem par nos dois lados = recusa (a regra vale so para a loja que exige)
    IF EXISTS (SELECT 1 FROM antigas a WHERE NOT EXISTS (SELECT 1 FROM novas n WHERE n.id = a.id))
       OR EXISTS (SELECT 1 FROM novas n WHERE NOT EXISTS (SELECT 1 FROM antigas a WHERE a.id = n.id)) THEN
      RAISE EXCEPTION 'obrigatorios_id_alterado: o identificador da linha nao pode ser trocado por quem esta logado'
        USING ERRCODE = 'P0001';
    END IF;
    SELECT jsonb_agg(z.ja) FILTER (WHERE z.ja IS DISTINCT FROM z.jn), jsonb_agg(z.jn) FILTER (WHERE z.ja IS DISTINCT FROM z.jn)
      INTO v_ant, v_nov
      FROM (SELECT to_jsonb(a) AS ja, to_jsonb(n) AS jn FROM antigas a JOIN novas n ON n.id = a.id) z;
  ELSIF TG_OP = 'INSERT' THEN
    SELECT jsonb_agg(to_jsonb(n)) INTO v_nov FROM novas n;
    v_ant := '[]'::jsonb;
  ELSE
    SELECT jsonb_agg(to_jsonb(a)) INTO v_ant FROM antigas a;
    v_nov := '[]'::jsonb;
  END IF;
  -- lista vazia nunca vira NULL (NULL nos dois lados e a sonda)
  PERFORM public._obrig_conferir_direto(TG_TABLE_NAME, coalesce(v_ant, '[]'::jsonb), coalesce(v_nov, '[]'::jsonb));
  RETURN NULL;
END
$function$;

-- ======================================================================================================================================
-- 2b) fn_obrig_ganha_posicao(): a funcao do gatilho de POSICAO (qualquer papel do banco; so os 3 eventos; o julgamento e do conferente)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.fn_obrig_ganha_posicao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ids text;
  v_nov jsonb;
BEGIN
  IF TG_LEVEL = 'STATEMENT' THEN
    -- MARCAR (gatilho de comando, na hora do UPDATE): anota os cards que tiveram um dos 3 eventos em que o card GANHA posicao no kanban ou TROCA de regra: ligar a Ordem de Criacao, sair do Reprovado
    -- do Planejamento e trocar a origem entre card proprio e comprado (o que fica de fora, e por que, esta no cabecalho da migration). Nao julga nada aqui: quem julga e o gatilho adiado (abaixo), sobre o estado FINAL da transacao.
    -- O motor do kanban, a restauracao e as gravacoes do sistema ligam a marca do kanban e so mudam a coluna: nao sao nenhum dos 3 eventos e nao anotam nada.
    IF coalesce(current_setting('app.kanban_sistema', true), '') <> '' THEN
      RETURN NULL;
    END IF;
    SELECT string_agg(n.id::text, ',')
      INTO v_ids
      FROM antigas a
      JOIN novas n ON n.id = a.id
     WHERE (a.ordem_criacao_enviada IS DISTINCT FROM n.ordem_criacao_enviada OR a.status_planejamento IS DISTINCT FROM n.status_planejamento
            OR a.origem IS DISTINCT FROM n.origem)
       AND ((NOT coalesce(a.ordem_criacao_enviada, false) AND coalesce(n.ordem_criacao_enviada, false))
            OR (public._kanban_norm(a.status_planejamento) = 'reprovado' AND public._kanban_norm(n.status_planejamento) IS DISTINCT FROM 'reprovado')
            OR ((coalesce(a.origem, 'interno') IN ('revenda', 'importado')) IS DISTINCT FROM (coalesce(n.origem, 'interno') IN ('revenda', 'importado'))));
    IF v_ids IS NOT NULL THEN
      PERFORM set_config('app.obrig_posicao', concat_ws(',', nullif(current_setting('app.obrig_posicao', true), ''), v_ids), true);
    END IF;
    RETURN NULL;
  END IF;
  -- JULGAR (gatilho de restricao ADIADO, no fim da transacao, uma vez so): le o card como ele ficou no fim e o julga como se entrasse agora na coluna em que esta (a partir da 1a coluna do fluxo), so pelo teto.
  -- Vale para qualquer papel do banco (funcao DEFINER, cascata, gravacao direta): quem decide e a pessoa logada, que o conferente le. O estado final pega o que uma funcao de varias instrucoes fez DEPOIS do
  -- UPDATE (esvaziar uma secao exigida na mesma chamada). enviado_cad nao e julgado aqui (vai falso). A primeira linha adiada que dispara consome a marca; as outras saem na primeira instrucao.
  v_ids := coalesce(current_setting('app.obrig_posicao', true), '');
  IF v_ids = '' THEN
    RETURN NULL;
  END IF;
  PERFORM set_config('app.obrig_posicao', '', true);
  SELECT jsonb_agg(jsonb_set(to_jsonb(m), '{enviado_cad}', 'false'::jsonb))
    INTO v_nov
    FROM public.modelos m
   WHERE m.id = ANY (string_to_array(v_ids, ',')::uuid[]);
  IF v_nov IS NOT NULL THEN
    PERFORM public._obrig_conferir_direto('modelos', '[]'::jsonb, v_nov);
  END IF;
  RETURN NULL;
END
$function$;

-- ======================================================================================================================================
-- 3) criar_card_simulacao: o INSERT roda como dono (o gatilho nao o ve); passa a conferir o card criado como o INSERT direto
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.criar_card_simulacao(_colecao_id uuid, _subcolecao_id uuid, _semana text, _linha_id uuid, _categoria_id uuid, _oc_id uuid, _variantes jsonb, _grade jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_modelo uuid; v_subnome text;
BEGIN
  IF NOT public.tenant_module_enabled('otb') THEN
    RAISE EXCEPTION 'Módulo otb não habilitado para esta loja' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('otb');  -- [backend B5 / P-258 A] gravar o OTB exige EDITAR a pagina OTB
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Sem tenant'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.colecoes WHERE id = _colecao_id AND tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Coleção não encontrada';
  END IF;
  IF _subcolecao_id IS NOT NULL THEN
    SELECT nome INTO v_subnome FROM public.colecao_subcolecoes
     WHERE id = _subcolecao_id AND colecao_id = _colecao_id AND tenant_id = v_tenant;
    IF v_subnome IS NULL THEN RAISE EXCEPTION 'Subcoleção inválida'; END IF;
  END IF;

  INSERT INTO public.modelos
    (tenant_id, nome, colecao_id, subcolecao, semana, linha_id, categoria_principal_id, status_desenvolvimento)
  VALUES (v_tenant, 'Novo modelo', _colecao_id, v_subnome, NULLIF(_semana,''), _linha_id, _categoria_id, 'em_modelagem')
  RETURNING id INTO v_modelo;

  -- o INSERT acima roda como dono: o gatilho da trava direta nao o ve. O mesmo julgamento do INSERT direto (teto da coluna e card ja enviado) vem daqui; recusa desfaz a chamada inteira
  PERFORM public._obrig_conferir_direto('modelos', '[]'::jsonb, (SELECT jsonb_agg(to_jsonb(m)) FROM public.modelos m WHERE m.id = v_modelo));

  PERFORM public._aplicar_sim_no_modelo_core(v_modelo, _oc_id, _variantes, _grade);
  RETURN v_modelo;
END;
$function$;

-- ======================================================================================================================================
-- 4) ACL: o conferente e chamado pelo gatilho INVOKER (como authenticated) e por criar_card_simulacao; a funcao do gatilho nao e chamavel por ninguem
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._obrig_conferir_direto(text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._obrig_conferir_direto(text, jsonb, jsonb) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_obrig_trava_direta() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_obrig_ganha_posicao() FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 5) os 9 gatilhos: 8 AFTER STATEMENT (um por evento: a tabela de transicao pede isso) e o de POSICAO ADIADO (de restricao, por linha, no COMMIT). CREATE TRIGGER pega trava forte na tabela: tentativas curtas, nada muda se faltar
-- ======================================================================================================================================
DO $trg$
DECLARE
  r record;
  v_ok boolean;
  v_existe boolean;
  v_lt text := current_setting('lock_timeout', true);
  v_tent int;
  v_sql text;
BEGIN
  FOR r IN SELECT x.tab, x.nome, x.ev, x.tipo, x.antigas, x.novas, x.fn FROM (VALUES
      ('modelos', 'trg_zz_obrig_trava_direta', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('modelos', 'trg_zz_obrig_trava_direta_ins', 'INSERT', 4, NULL, 'novas', 'fn_obrig_trava_direta'),
      ('produtos_acabados', 'trg_zz_obrig_trava_direta', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('produtos_importados', 'trg_zz_obrig_trava_direta', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_ins', 'INSERT', 4, NULL, 'novas', 'fn_obrig_trava_direta'),
      ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_upd', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_trava_direta'),
      ('modelo_etiquetas', 'trg_zz_obrig_trava_direta_del', 'DELETE', 8, 'antigas', NULL, 'fn_obrig_trava_direta'),
      ('modelos', 'trg_zz_obrig_zz_posicao', 'UPDATE', 16, 'antigas', 'novas', 'fn_obrig_ganha_posicao'),
      ('modelos', 'trg_zz_obrig_zz_posicao_fim', 'UPDATE', 17, NULL, NULL, 'fn_obrig_ganha_posicao')
    ) AS x(tab, nome, ev, tipo, antigas, novas, fn) LOOP
    SELECT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = ('public.' || r.tab)::regclass AND t.tgname = r.nome AND NOT t.tgisinternal)
      INTO v_existe;
    IF v_existe THEN
      CONTINUE;  -- a guarda de cima ja garantiu que o existente e o desta migration
    END IF;
    IF r.tipo = 17 THEN
      -- o gatilho de POSICAO adiado (R8): dispara no COMMIT, uma vez por linha em que uma das 4 colunas do evento mudou (o filtro e grosso; o evento exato e decidido pelo gatilho de comando, que anota o card)
      v_sql := format('CREATE CONSTRAINT TRIGGER %I AFTER UPDATE ON public.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW '
                      || 'WHEN (OLD.ordem_criacao_enviada IS DISTINCT FROM NEW.ordem_criacao_enviada OR OLD.status_planejamento IS DISTINCT FROM NEW.status_planejamento '
                      || 'OR OLD.lancado IS DISTINCT FROM NEW.lancado OR OLD.origem IS DISTINCT FROM NEW.origem) EXECUTE FUNCTION public.%I()',
                      r.nome, r.tab, r.fn);
    ELSE
    v_sql := format('CREATE TRIGGER %I AFTER %s ON public.%I %s FOR EACH STATEMENT EXECUTE FUNCTION public.%I()',
                    r.nome, r.ev, r.tab,
                    CASE WHEN r.antigas IS NOT NULL AND r.novas IS NOT NULL THEN 'REFERENCING OLD TABLE AS antigas NEW TABLE AS novas'
                         WHEN r.antigas IS NOT NULL THEN 'REFERENCING OLD TABLE AS antigas'
                         ELSE 'REFERENCING NEW TABLE AS novas' END, r.fn);
    END IF;
    v_tent := 0;
    LOOP
      v_tent := v_tent + 1;
      BEGIN
        PERFORM set_config('lock_timeout', '1500ms', true);
        EXECUTE v_sql;
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        EXIT;
      EXCEPTION WHEN lock_not_available THEN
        PERFORM set_config('lock_timeout', coalesce(nullif(v_lt, ''), '0'), true);
        IF v_tent >= 3 THEN
          RAISE EXCEPTION 'obrig996_trava: nao consegui a trava de public.% em 3 tentativas - nada mudou; rode de novo em horario calmo', r.tab USING ERRCODE = '55P03';
        END IF;
        PERFORM pg_sleep(1);
      END;
    END LOOP;
  END LOOP;
END
$trg$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public._obrig_conferir_direto(text,jsonb,jsonb)', '4d80878f098b46330eff2659cfde1a2d'),
      ('public.fn_obrig_trava_direta()', 'da8d3d4ba0bc9201e28715b818fc95f9'),
      ('public.fn_obrig_ganha_posicao()', '266a669a759efe3d8820d518afaefff1'),
      ('public.criar_card_simulacao(uuid,uuid,text,uuid,uuid,uuid,jsonb,jsonb)', 'b2a61fa8860634ff59376ce78323a3c4')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig996_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- atributos: o conferente e a funcao do gatilho de posicao sao DEFINER VOLATILE com search_path fixo; a funcao do gatilho direto e INVOKER VOLATILE (roda como quem gravou)
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public._obrig_conferir_direto(text,jsonb,jsonb)'::regprocedure AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public'])
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_obrig_ganha_posicao()'::regprocedure AND p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public'])
     OR NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = 'public.fn_obrig_trava_direta()'::regprocedure AND NOT p.prosecdef AND p.provolatile = 'v' AND p.proconfig = ARRAY['search_path=public']) THEN
    RAISE EXCEPTION 'obrig996_pos: SECURITY DEFINER, volatilidade ou search_path de uma das 2 nao ficou como esperado' USING ERRCODE = 'P0001';
  END IF;
  -- ACL: so o conferente e concedido a authenticated; nenhuma das 3 com anon nem PUBLIC
  IF has_function_privilege('anon', 'public._obrig_conferir_direto(text,jsonb,jsonb)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public._obrig_conferir_direto(text,jsonb,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_obrig_trava_direta()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_obrig_trava_direta()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_obrig_ganha_posicao()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_obrig_ganha_posicao()', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid IN ('public._obrig_conferir_direto(text,jsonb,jsonb)'::regprocedure, 'public.fn_obrig_trava_direta()'::regprocedure, 'public.fn_obrig_ganha_posicao()'::regprocedure)
                   AND a.privilege_type = 'EXECUTE' AND a.grantee = 0) THEN
    RAISE EXCEPTION 'obrig996_pos: a ACL das 3 funcoes novas ficou errada' USING ERRCODE = 'P0001';
  END IF;
  -- os 7 gatilhos da trava direta, o 1 de marcacao e o 1 de julgamento da posicao: ligados, com a funcao certa, as tabelas de transicao certas e o de julgamento ADIADO
  IF (SELECT count(*) FROM pg_trigger t
        WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgfoid = 'public.fn_obrig_trava_direta()'::regprocedure AND t.tgname LIKE 'trg_zz_obrig_trava_direta%') <> 7
     OR (SELECT count(*) FROM pg_trigger t
          WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgfoid = 'public.fn_obrig_ganha_posicao()'::regprocedure AND t.tgname = 'trg_zz_obrig_zz_posicao'
            AND t.tgrelid = 'public.modelos'::regclass AND t.tgtype = 16 AND t.tgoldtable = 'antigas' AND t.tgnewtable = 'novas') <> 1
     OR (SELECT count(*) FROM pg_trigger t
          WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgfoid = 'public.fn_obrig_ganha_posicao()'::regprocedure AND t.tgname = 'trg_zz_obrig_zz_posicao_fim'
            AND t.tgrelid = 'public.modelos'::regclass AND t.tgtype = 17 AND t.tgconstraint <> 0 AND t.tgdeferrable AND t.tginitdeferred AND t.tgoldtable IS NULL AND t.tgnewtable IS NULL) <> 1 THEN
    RAISE EXCEPTION 'obrig996_pos: os 9 gatilhos nao ficaram como esperado' USING ERRCODE = 'P0001';
  END IF;
  -- as funcoes dos gatilhos nao tem copia da regra: so chamam o conferente
  IF (SELECT length(p.prosrc) - length(replace(p.prosrc, '_obrig_', '')) FROM pg_proc p WHERE p.oid = 'public.fn_obrig_trava_direta()'::regprocedure)
     <> 2 * length('_obrig_')
     OR (SELECT length(p.prosrc) - length(replace(p.prosrc, '_obrig_', '')) FROM pg_proc p WHERE p.oid = 'public.fn_obrig_ganha_posicao()'::regprocedure)
     <> 1 * length('_obrig_') THEN
    RAISE EXCEPTION 'obrig996_pos: a funcao do gatilho cita outra funcao da regra alem do conferente' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
