-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 6C (decisao do dono no painel m-pcp-reprovado, 25/dez, resposta "A"; e a C14 do dono, "ninguem passa por cima, nem o super admin"): (1) card em Reprovado NAO vai ao PCP; (2) restaurar o retrato do kanban respeita o teto
-- dos campos obrigatorios, e a PREVIA da restauracao promete exatamente o que o restaurar faz. Cria UM helper interno (_kanban_restaurar_destinos) e REDEFINE 4 funcoes (as 3 chamaveis pelo navegador que a Task 6C ja mexia + a previa da restauracao).
-- O QUE FAZ:
--   1) salvar_explosao (mesma assinatura de 6 argumentos): no MESMO ponto e na MESMA condicao em que a 998000 confere os obrigatorios (o 1o envio ao PCP SEMPRE; o Reenviar so pelo botao, a marca app.obrig_botao_pcp, ligada so pela enviar_explosao_pcp), recusa o card em
--      Reprovado - status_desenvolvimento OU status_planejamento = reprovado, pelo mesmo normalizador do Enviar a Explosao (lower + btrim; as duas colunas tem CHECK que garante o texto normalizado) - com P0001 'card_reprovado_pcp: <card>' (ASCII; a tela traduz em
--      "Card esta em Reprovado"). O Salvar comum (_enviar = false) e o Salvar CONFIRMADO de produto ja enviado (a janela "Isto muda a baixa de estoque") seguem LIVRES (D5 e R5 do dono). A recusa vem ANTES dos obrigatorios (Reprovado nao exige campo: a mensagem certa e a do
--      Reprovado) e ANTES de qualquer gravacao (nada dos 3 blocos, do livro da baixa nem do CAD fica gravado). A condicao de entrada e a da 998000: so confere com _enviar e o produto ainda nao enviado OU a marca ligada. enviar_explosao_pcp NAO muda (repassa para esta).
--   2) baixar_estoque_tecido_corte (mesma assinatura): a mesma recusa no 1o envio (produto ainda nao enviado); produto ja enviado so refaz a baixa e passa (esta funcao nao e o botao Reenviar; nao ha marca aqui). Sem _rev_base ela ainda nao tinha trancado a linha do
--      produto: tranca-a agora, so neste ramo, ANTES da linha do card (ver "TRAVAS").
--   3) _kanban_restaurar_destinos(_tenant, _lote) [NOVO, interno, STABLE]: UMA conta so, usada pelo restaurar E pela previa (nao podem divergir). Devolve, por card do retrato (sem os lancados), a coluna em que o restaurar o deixa: com a regra dos obrigatorios ligada na loja, cada card
--      volta ate a coluna do retrato mas NUNCA alem do limite dele - a mesma conta do arraste (a coluna mais adiantada a que o card pode ir, a partir do status em que ele ESTA agora, com as condicoes do avaliador; mesmo predicado de comprado e mesmo fluxo do arraste). Card cortado
--      pelo limite NAO e erro: vai ate o limite (a coluna do limite, mesmo manual, como o arraste) e o resto do lote segue; destino no Reprovado, sem etapa, fora do fluxo ou antes do limite fica como esta. Calculado UMA vez por loja e por fluxo (1 chamada do avaliador para o
--      lote inteiro, 2 das colunas efetivas), nunca por card. Sem a regra ligada: o destino e a coluna do retrato e o avaliador nem e chamado. Tambem devolve, por card, `capado` (o retrato passava do limite) e `faltam` (as chaves dos campos vazios que seguram o card).
--   4) kanban_restaurar (so o administrador; com o Kanban automatico DESLIGADO): grava o destino do helper (a mesma conta de antes, agora num lugar so). Fecha a sequencia P-1 da revisao da 6B: card completo em e, o retrato guarda e, o card vai ao Reprovado e o NCM e esvaziado, o
--      administrador desliga a chave e restaura: o card voltava a e com o NCM vazio (a gravacao do administrador nao passava pela trava).
--   5) kanban_previa_restauracao (a previa do dialogo "Desligar", I-1 da revisao da 6C): mostra o destino do MESMO helper (`para` = a coluna capada; `voltam` e `movidos_depois` contam pelo destino capado: card cujo destino capado e a coluna em que ja esta NAO conta e NAO aparece
--      na lista) e acrescenta a cada card `capado` (boolean) e `faltam` (lista de chaves). Nada do formato de antes sai: a tela de hoje segue igual (mostrar o `faltam` fica para a Task 10B). A previa roda com a chave LIGADA e o restaurar com ela DESLIGADA: a conta nao depende da chave.
-- TRAVAS (invariante 8; ordem unica: chave do card -> corte da loja -> linha do produto (cad) -> ... -> linha do card): a leitura do status do card e FEITA COM A LINHA TRANCADA (FOR NO KEY UPDATE), no fim da cadeia. Sem isso a chave do card nao basta: quem manda o card para Reprovado (arrastar,
--   gravacao direta do Plan. Tecido e do Sheet do Desenvolvimento) nao pega a chave do card, so a linha. FOR NO KEY UPDATE e nao FOR SHARE porque o caminho do envio ESCREVE na linha do card (os gatilhos de cad.enviado_corte e a fila do kanban, no COMMIT): FOR SHARE viraria upgrade e dois envios que
--   segurassem FOR SHARE ao mesmo tempo se travariam (40P01); e nao FOR UPDATE porque este barraria quem so cria linha filha do card (FOR KEY SHARE das chaves estrangeiras) sem ganho. Efeito: quem manda o card para Reprovado ao mesmo tempo ou espera este envio acabar (o card segue como "enviado
--   e depois reprovado", estado que o sistema ja suporta) ou ja terminou e a leitura o ve (a recusa vale). A linha do produto e travada ANTES da linha do card nas duas portas (em baixar_estoque_tecido_corte so no ramo do 1o envio e so sem _rev_base, que e quando ela ainda nao estava trancada).
--   O restaurar chama o helper DEPOIS de trancar as linhas dos cards do lote (a ordem de sempre: configuracao da loja -> retrato -> cards); a previa so le.
-- FORA: produto Acabado/Importado com o Reprovado PROPRIO (produtos_acabados.status / produtos_importados.status) nao entra: quem manda e o card; o produto sem card nao tem CAD e nao alcanca estas portas.
-- JANELA DO DEPLOY: banco ANTES do site; site VELHO + banco novo = o card em Reprovado e recusado e a tela velha mostra o texto cru 'card_reprovado_pcp: ...' (so quem enviar card em Reprovado). A previa nova devolve 2 chaves a mais por card: a tela velha as ignora. Nenhuma trava de tabela (so CREATE OR REPLACE e um CREATE FUNCTION): qualquer horario.
-- DEPENDE DE: 998000 (salvar_explosao e baixar_estoque_tecido_corte no texto exato da 998000) e 998500 (o teto do arraste: kanban_mover cita o limite dos obrigatorios; as funcoes da regua da 994000). A guarda aceita SO o texto de ANTES ou o de DEPOIS (reaplicar e no-op).
-- ACL do helper: so postgres e service_role (REVOKE de PUBLIC, anon e authenticated, como os outros helpers internos). Ele recebe a loja por PARAMETRO e nao valida quem chama: nunca pode ficar ao alcance do navegador (so as 2 DEFINER que o chamam, ja com a checagem de administrador e de loja).
-- VOLTA: supabase/rollback/20261231998700_obrig_envio_reprovado_down.sql (devolve as 4 funcoes ao texto de ANTES e APAGA o helper: o unico objeto novo; nao ha _down_drop). LIFO: esta sai ANTES do _down da 998000 (que recusa o texto novo), ANTES do _down_drop da 994000 (o helper cita as funcoes da regua; so o
--   _down apagando-o libera aquele _down_drop) e ANTES do _down da 20261103147000_bk_p0002_ascii (que fixa o texto de kanban_restaurar e de kanban_previa_restauracao).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef de cada funcao) ==============================
--   public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)
--       ANTES  6f1fd43c1d407792a22af9fb28d84638 (texto de 20261231998000_obrig_envio.sql, igual ao vivo)
--       DEPOIS e88bbaacbe0f36571dcbb9ab826dfe97
--   public.baixar_estoque_tecido_corte(uuid,integer)
--       ANTES  069cc4b03649e97e20bd7024d75aff33 (texto de 20261231998000_obrig_envio.sql, igual ao vivo)
--       DEPOIS c30f6bd022e767ae34b686b765a41b59
--   public.kanban_restaurar(uuid)
--       ANTES  9e4bcc887057838849a2eb72fc173df1 (texto de 20261103147000_bk_p0002_ascii.sql, igual ao vivo)
--       DEPOIS facc1042c0df1312ada5a0ee659bfa35
--   public.kanban_previa_restauracao(uuid)
--       ANTES  9cae5150dfd33da8c46fab2548c4cc84 (texto de 20261103147000_bk_p0002_ascii.sql, igual ao vivo)
--       DEPOIS 66a33a3971b705e09b37307455aa62f6
--   public._kanban_restaurar_destinos(uuid,uuid)   [NOVO: sem ANTES]
--       DEPOIS 9cc9b6c99f79e3a91214314421362d19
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
  IF to_regprocedure('public._obrig_exigir_envio(uuid,uuid)') IS NULL OR to_regprocedure('public.enviar_explosao_pcp(uuid,jsonb,jsonb,jsonb,integer)') IS NULL THEN
    RAISE EXCEPTION 'obrig9987_dep: a 20261231998000_obrig_envio precisa estar aplicada antes (a conferencia dos obrigatorios no envio ao PCP nao existe)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._obrig_limite_puro(text[],jsonb,jsonb,text)') IS NULL OR to_regprocedure('public._obrig_destino_ok(text[],text,text)') IS NULL OR to_regprocedure('public._obrig_colunas_efetivas(uuid,boolean,text[])') IS NULL
     OR to_regprocedure('public._obrig_ativo(uuid)') IS NULL OR to_regprocedure('public._avaliar_condicoes_kanban_core(uuid,uuid[])') IS NULL OR to_regprocedure('public._kanban_cfg(uuid)') IS NULL
     OR to_regprocedure('public._kanban_fluxo(jsonb,boolean)') IS NULL OR to_regprocedure('public._kanban_norm(text)') IS NULL THEN
    RAISE EXCEPTION 'obrig9987_dep: as funcoes da regua dos obrigatorios (994000) e do motor do kanban nao existem com a assinatura esperada' USING ERRCODE = 'P0001';
  END IF;
  -- a 998500 (o teto do arraste) tem de estar viva: kanban_mover cita o limite que esta migration passa a usar tambem no restaurar
  IF NOT coalesce((SELECT position('_obrig_limite_puro(' IN p.prosrc) > 0 FROM pg_proc p WHERE p.oid = to_regprocedure('public.kanban_mover(uuid,text)')), false) THEN
    RAISE EXCEPTION 'obrig9987_dep: a 20261231998500_obrig_saida_coluna precisa estar aplicada antes (o arraste ainda nao respeita o teto)' USING ERRCODE = 'P0001';
  END IF;
  -- uma assinatura so por nome
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_explosao') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'baixar_estoque_tecido_corte') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'kanban_restaurar') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'kanban_previa_restauracao') <> 1
     OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_kanban_restaurar_destinos' AND p.oid IS DISTINCT FROM to_regprocedure('public._kanban_restaurar_destinos(uuid,uuid)')) <> 0 THEN
    RAISE EXCEPTION 'obrig9987_fn: as 4 funcoes nao existem exatamente com as assinaturas esperadas (ou ha sobrecarga estranha, inclusive do helper)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois FROM (VALUES
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', '6f1fd43c1d407792a22af9fb28d84638', 'e88bbaacbe0f36571dcbb9ab826dfe97'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', '069cc4b03649e97e20bd7024d75aff33', 'c30f6bd022e767ae34b686b765a41b59'),
      ('public.kanban_restaurar(uuid)', '9e4bcc887057838849a2eb72fc173df1', 'facc1042c0df1312ada5a0ee659bfa35'),
      ('public.kanban_previa_restauracao(uuid)', '9cae5150dfd33da8c46fab2548c4cc84', '66a33a3971b705e09b37307455aa62f6')
    ) AS x(sig, antes, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9987_fn: % com texto inesperado (md5 %) - outra mudanca por cima; gere de novo a partir do texto vivo', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o helper, se ja existe (reaplicar), so no texto DEPOIS
  IF to_regprocedure('public._kanban_restaurar_destinos(uuid,uuid)') IS NOT NULL
     AND md5(pg_get_functiondef(to_regprocedure('public._kanban_restaurar_destinos(uuid,uuid)'))) IS DISTINCT FROM '9cc9b6c99f79e3a91214314421362d19' THEN
    RAISE EXCEPTION 'obrig9987_fn: public._kanban_restaurar_destinos(uuid,uuid) existe com texto inesperado - outra mudanca por cima; gere de novo a partir do texto vivo' USING ERRCODE = 'P0001';
  END IF;
  -- o ACL de hoje, para conferir que nao mudou (CREATE OR REPLACE preserva)
  PERFORM set_config('app.obrig9987_acl', (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, ''), '|' ORDER BY p.oid::regprocedure::text)
                                            FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)'), to_regprocedure('public.baixar_estoque_tecido_corte(uuid,integer)'), to_regprocedure('public.kanban_restaurar(uuid)'), to_regprocedure('public.kanban_previa_restauracao(uuid)'))), true);
END
$guarda$;

-- 998700 (I-1): a conta do restaurar, num lugar so. O restaurar a usa para GRAVAR e a previa para MOSTRAR: nao podem divergir. Interno (so as 2 DEFINER que o chamam; REVOKE abaixo). A loja chega por parametro e a funcao nao valida quem chama.
CREATE OR REPLACE FUNCTION public._kanban_restaurar_destinos(_tenant uuid, _lote uuid)
 RETURNS TABLE(modelo_id uuid, status_anterior text, status_atual text, destino text, capado boolean, faltam jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ob    boolean := public._obrig_ativo(_tenant);   -- a loja tem a regra dos campos obrigatorios ligada (o teto vale)
  v_cfg   jsonb;
  v_fl_p  text[];    -- fluxo do card proprio / do comprado
  v_fl_c  text[];
  v_col_p jsonb;     -- colunas exigidas de cada campo (efetivas) no fluxo proprio / no do comprado
  v_col_c jsonb;
  v_cond  jsonb;     -- condicoes do avaliador, UMA chamada para o lote inteiro
BEGIN
  -- com a regra ligada, cada card volta ate a coluna do retrato mas NUNCA alem do limite dele (a mesma conta de arrastar o card: a coluna mais adiantada a que ele pode ir, contada a partir do status em que ESTA agora).
  -- Calculado UMA vez por loja e por fluxo, nao por card. Sem a regra ligada nada e calculado: o destino e a coluna do retrato.
  IF v_ob THEN
    v_cfg := coalesce(public._kanban_cfg(_tenant), '{}'::jsonb);
    v_fl_p := public._kanban_fluxo(v_cfg, false);
    v_fl_c := public._kanban_fluxo(v_cfg, true);
    v_col_p := public._obrig_colunas_efetivas(_tenant, false, v_fl_p);
    v_col_c := public._obrig_colunas_efetivas(_tenant, true, v_fl_c);
    v_cond := coalesce(public._avaliar_condicoes_kanban_core(_tenant, ARRAY(
                SELECT m.id FROM public.modelos m JOIN public.kanban_snapshot s ON s.modelo_id = m.id
                 WHERE s.lote_id = _lote AND m.tenant_id = _tenant AND NOT coalesce(m.lancado, false) ORDER BY m.id)), '{}'::jsonb);
  END IF;
  -- destino de cada card = a coluna do retrato; com a regra ligada, destino alem do limite do card vira o proprio limite (destino no Reprovado, sem etapa, fora do fluxo ou antes do limite fica como esta).
  -- MATERIALIZED: a conta do limite roda UMA vez por card (sem isso o planejador a repetiria a cada linha da junta)
  RETURN QUERY
  WITH base AS MATERIALIZED (
    SELECT s.modelo_id AS id, s.status_anterior AS ant, m0.status_desenvolvimento::text AS st,
           (coalesce(m0.origem, 'interno') IN ('revenda', 'importado')) AS cmp
      FROM public.kanban_snapshot s
      JOIN public.modelos m0 ON m0.id = s.modelo_id AND m0.tenant_id = _tenant
     WHERE s.lote_id = _lote
       AND NOT coalesce(m0.lancado, false)
  ), lim AS MATERIALIZED (
    SELECT b.id,
           CASE WHEN b.cmp THEN v_fl_c ELSE v_fl_p END AS fl,
           public._obrig_limite_puro(CASE WHEN b.cmp THEN v_fl_c ELSE v_fl_p END, CASE WHEN b.cmp THEN v_col_c ELSE v_col_p END, coalesce(v_cond -> b.id::text, '{}'::jsonb), b.st) AS l
      FROM base b
     WHERE v_ob
  ), alvo AS MATERIALIZED (
    SELECT b.id, b.ant, b.st,
           (x.id IS NOT NULL AND NOT public._obrig_destino_ok(x.fl, x.l ->> 'limite', b.ant)) AS cap,
           x.l ->> 'limite' AS limite,
           x.l -> 'faltam' AS falt
      FROM base b
      LEFT JOIN lim x ON x.id = b.id
  )
  SELECT a.id, a.ant, a.st,
         CASE WHEN a.cap THEN a.limite ELSE a.ant END,
         a.cap,
         CASE WHEN a.cap THEN coalesce(a.falt, '[]'::jsonb) ELSE '[]'::jsonb END
    FROM alvo a;
END;
$function$
;

REVOKE EXECUTE ON FUNCTION public._kanban_restaurar_destinos(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.salvar_explosao(_cad_id uuid, _variantes jsonb DEFAULT '[]'::jsonb, _aviamentos jsonb DEFAULT '[]'::jsonb, _etiquetas jsonb DEFAULT '[]'::jsonb, _rev_base integer DEFAULT NULL::integer, _enviar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid; v_modelo uuid; v_sd text; v_sp text; v_rev integer; v_baixa jsonb := jsonb_build_object('deficit', '[]'::jsonb);
  v_antes jsonb; v_depois jsonb; v_diff jsonb;
  v_ja boolean; v_det text; v_vz0 jsonb; v_vz1 jsonb; v_novo_avi jsonb; v_novo_etq jsonb;
  v_env0 boolean; v_env boolean; v_fb0 jsonb; v_fb1 jsonb; v_cor0 jsonb; v_mudou boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Nao autenticado' USING ERRCODE='42501'; END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Modulo criacao nao habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  SELECT tenant_id, modelo_id INTO v_tenant, v_modelo FROM public.cad WHERE id = _cad_id;
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'nao_encontrado: cad' USING ERRCODE='P0002'; END IF;
  IF v_tenant <> public.get_user_tenant_id() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Sem permissao para este CAD' USING ERRCODE='42501';
  END IF;
  -- (700000 D4/D5) produto JA enviado (ou envio em curso): a trava do corte da loja vem ANTES da versao do produto (a ordem do Reverter: corte da loja -> produto). Sem isso, Salvar confirmado e Reverter
  -- o corte no mesmo produto se travam um no outro (40P01). Esta 1a leitura NAO e trancada: so decide a ordem. Em produto enviado a versao da tela e OBRIGATORIA (sem ela nao da para saber se outra pessoa mexeu).
  v_env0 := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_env0 AND _rev_base IS NULL THEN
    RAISE EXCEPTION 'explosao_rev_obrigatoria: recarregue a pagina e salve de novo' USING ERRCODE = 'P0001';
  END IF;
  -- (998000 D2) quem confere os obrigatorios (so o Enviar/Reenviar: _enviar) le o card DEPOIS de pegar a chave do card, a MESMA do Salvar do Sheet: o Sheet que esvazia um campo ou termina antes (o envio ve o vazio e recusa) ou espera este envio acabar.
  -- A chave do card vem ANTES da trava do corte e da linha do produto (ordem: card -> corte da loja -> linha do produto); nunca se pede a chave do card segurando a linha do produto.
  IF coalesce(_enviar, false) AND v_modelo IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || v_modelo::text));
  END IF;
  IF v_env0 OR coalesce(_enviar, false) THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));  -- a mesma chave do _baixar_estoque_tecido_corte_core (reentrante: o core a pede de novo sem travar)
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);  -- UMA vez, rev real
  IF _rev_base IS NULL THEN
    -- (700000 M-3) sem versao a linha do produto NAO era trancada: o envio de outra pessoa que terminasse depois da leitura abaixo deixaria este Salvar gravar quantidade sem refazer a baixa. Tranca a linha tambem sem versao
    -- (a mesma posicao da trava com versao: corte da loja -> linha do produto; este Salvar so pega a chave do card quando _enviar, ANTES de tudo, e nunca a do CAD, entao nunca pede uma chave segurando a linha).
    PERFORM 1 FROM public.cad k WHERE k.id = _cad_id FOR UPDATE;
  END IF;
  -- leitura que vale (com a linha do produto trancada): se entre a 1a leitura e a trava outro envio marcou o produto como enviado, esta chamada nao tem a trava do corte da loja - refaz.
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  -- (998000 R1/R4/R5) obrigatorios no envio ao PCP, antes de qualquer gravacao (a recusa nao deixa nada gravado) e segundo o liga/desliga da loja: o 1o envio (produto ainda nao enviado) confere SEMPRE, com ou sem a marca; produto ja enviado so confere pelo botao
  -- Reenviar (a marca app.obrig_botao_pcp, ligada so pela funcao do botao); o Salvar que refaz a baixa de produto ja enviado NAO confere; _enviar = false nunca confere. A marca so deixa a regra MAIS dura.
  IF coalesce(_enviar, false) AND (NOT v_env OR coalesce(current_setting('app.obrig_botao_pcp', true), '') = '1') THEN
    -- (998700) card em Reprovado (Desenvolvimento OU Planejamento) NAO vai ao PCP: a mesma regra do 1o envio e do Reenviar pelo botao (so o Salvar comum, com ou sem confirmacao, segue livre: R5/D5). Vem ANTES dos obrigatorios
    -- (Reprovado nao exige campo: a mensagem certa e a do Reprovado) e ANTES de qualquer gravacao. A linha do card fica trancada (sem barrar quem so cria linhas filhas) ate o fim da transacao: quem manda o card para Reprovado ao mesmo tempo
    -- ou espera este envio acabar (e o card segue como "enviado e depois reprovado") ou ja terminou e a leitura abaixo o ve. A linha do card e a ULTIMA da ordem de travas (chave do card -> corte da loja -> linha do produto -> linha do card).
    IF v_modelo IS NOT NULL THEN
      SELECT m.status_desenvolvimento, m.status_planejamento INTO v_sd, v_sp FROM public.modelos m WHERE m.id = v_modelo FOR NO KEY UPDATE;
      IF public._kanban_norm(v_sd) = 'reprovado' OR public._kanban_norm(v_sp) = 'reprovado' THEN
        RAISE EXCEPTION 'card_reprovado_pcp: %', v_modelo USING ERRCODE = 'P0001';
      END IF;
    END IF;
    PERFORM public._obrig_exigir_envio(v_tenant, v_modelo);
  END IF;
  IF v_env AND NOT (v_env0 OR coalesce(_enviar, false)) THEN
    RAISE EXCEPTION 'conflito_versao: o registro foi salvo por outra pessoa' USING ERRCODE = 'P0409';
  END IF;
  -- (I3) card JA enviado ao corte (cad.enviado_corte) + Salvar SEM enviar: trocar um numero conferido por vazio mexeria na baixa de aviamento/insumo (calculada ao vivo sobre o CAD enviado) sem portao.
  -- Foto dos "vazios" ANTES, pela MESMA regra do portao (_explosao_exige_conferencia: grupo aviamento x variante = todas as linhas NULL; insumo = NULL e nada por tamanho).
  v_ja := NOT coalesce(_enviar, false) AND coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  IF v_ja THEN
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz0 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz0 := v_det::jsonb;
    END;
  END IF;
  BEGIN
    v_antes := public._explosao_foto(_cad_id);  -- foto do "a separar/a enviar" ANTES (Auditoria); se falhar, o Salvar segue sem o evento
  EXCEPTION WHEN OTHERS THEN
    v_antes := NULL;
  END;
  IF v_env THEN
    -- (700000 D3) foto do que mexe no estoque ANTES (metragem por cor, "a separar" por grupo, "a enviar" por linha e por tamanho) e o livro da baixa por cor (enviada/baixada/falta).
    -- FORA de qualquer bloco que engole erro: o registro de uma mudanca de baixa e critico (falhou, a txn inteira volta). A foto do 64o (rotulos) e refeita aqui, sem engolir erro.
    v_fb0 := public._explosao_baixa_foto(_cad_id);
    v_cor0 := public._explosao_baixa_conta(ARRAY[_cad_id]);
    v_antes := public._explosao_foto(_cad_id);
  END IF;
  PERFORM public._salvar_explosao_metragem_core(_cad_id, _variantes);
  PERFORM public._salvar_explosao_aviamento_separar_core(_cad_id, _aviamentos);
  PERFORM public._salvar_explosao_etiqueta_enviar_core(_cad_id, _etiquetas);
  IF v_ja THEN
    -- (I3) vazios DEPOIS menos vazios ANTES = linhas que passaram de numero para vazio: recusa o Salvar inteiro (P0001; a txn volta; DETAIL no formato do portao).
    -- 0 passa; vazio que ja era vazio passa; fora do BEGIN...EXCEPTION da Auditoria (o RAISE nao pode ser engolido).
    BEGIN
      PERFORM public._explosao_exige_conferencia(_cad_id);
      v_vz1 := '{"aviamentos":[],"insumos":[]}'::jsonb;
    EXCEPTION WHEN SQLSTATE 'P0001' THEN
      GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
      v_vz1 := v_det::jsonb;
    END;
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_avi
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'aviamentos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'aviamentos', '[]'::jsonb) @> jsonb_build_array(e.v));
    SELECT jsonb_agg(e.v ORDER BY e.o) INTO v_novo_etq
      FROM jsonb_array_elements(coalesce(v_vz1 -> 'insumos', '[]'::jsonb)) WITH ORDINALITY AS e(v, o)
     WHERE NOT (coalesce(v_vz0 -> 'insumos', '[]'::jsonb) @> jsonb_build_array(e.v));
    IF v_novo_avi IS NOT NULL OR v_novo_etq IS NOT NULL THEN
      RAISE EXCEPTION 'explosao_esvaziar_enviado: aviamentos=% insumos=%',
        coalesce(jsonb_array_length(v_novo_avi), 0), coalesce(jsonb_array_length(v_novo_etq), 0)
        USING ERRCODE = 'P0001',
              DETAIL = jsonb_build_object('aviamentos', coalesce(v_novo_avi, '[]'::jsonb), 'insumos', coalesce(v_novo_etq, '[]'::jsonb))::text;
    END IF;
  END IF;
  IF v_env THEN
    -- (700000 D1/D3) produto JA enviado: compara o GRAVADO antes e depois deste Salvar (vazio <> 0; metragem por cor, "a separar" por grupo, "a enviar" por linha e mapa por tamanho; folhas nao contam).
    -- Mudou e o Salvar NAO confirma (_enviar = false): recusa; a txn volta e desfaz o que os 3 gravadores acabaram de escrever. Fica DEPOIS do bloco (I3) de cima: esvaziar uma linha segue dando explosao_esvaziar_enviado.
    v_fb1 := public._explosao_baixa_foto(_cad_id);
    v_mudou := v_fb0 IS DISTINCT FROM v_fb1;
    IF v_mudou AND NOT coalesce(_enviar, false) THEN
      RAISE EXCEPTION 'explosao_muda_baixa: recarregue a pagina e confirme a mudanca' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- (700000 D6) em produto JA enviado o registro da baixa (mais abaixo, critico, fora de qualquer EXCEPTION WHEN OTHERS) SUBSTITUI este evento: um registro, nao dois. Produto nao enviado: igual a antes.
  IF NOT v_env THEN
    -- Auditoria: 1 evento por Salvar que mudou algum "a separar/a enviar" (quem, de, para; vazio = null). NUNCA derruba o Salvar (sem a foto de antes, nao grava o evento).
    BEGIN
      IF v_antes IS NOT NULL THEN
        v_depois := public._explosao_foto(_cad_id);
        SELECT jsonb_object_agg(ks.k, jsonb_build_object('de', v_antes -> ks.k, 'para', v_depois -> ks.k))
          INTO v_diff
          FROM (SELECT k FROM jsonb_object_keys(coalesce(v_antes, '{}'::jsonb) || coalesce(v_depois, '{}'::jsonb)) k) ks
         WHERE coalesce(v_antes -> ks.k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_depois -> ks.k, 'null'::jsonb);
        PERFORM public._audit_evento_secao(v_modelo, v_tenant, 'Explosão', 'cad', v_diff);
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  IF _enviar THEN
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio (P0001; a txn inteira volta)
    v_baixa := public._baixar_estoque_tecido_corte_core(_cad_id);  -- mesma txn
    PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  END IF;
  IF v_env AND coalesce(_enviar, false) THEN
    -- (700000 D6) UM registro por Salvar confirmado em produto JA enviado: 'alterou_baixa' (mudou quantidade) ou 'refez_baixa' (so refez), com quem/quando, antes e depois. CRITICO e FORA de qualquer EXCEPTION WHEN OTHERS:
    -- se o registro falhar, a txn inteira volta e a baixa nao muda. O 1o envio (produto ainda nao enviado) nao ganha esta chamada: 'Enviou para PCP' ja sai do gatilho de cad.enviado_corte.
    PERFORM public._explosao_baixa_registrar(_cad_id, v_mudou, v_antes, public._explosao_foto(_cad_id), v_cor0);
  END IF;
  SELECT rev INTO v_rev FROM public.cad WHERE id = _cad_id;  -- rev final pos-bump
  RETURN jsonb_build_object('cad_id', _cad_id, 'rev', v_rev, 'deficit', COALESCE(v_baixa->'deficit', '[]'::jsonb),
                            'baixa', jsonb_build_object('refeita', coalesce(_enviar, false), 'mudou', v_mudou));
END; $function$
;

CREATE OR REPLACE FUNCTION public.baixar_estoque_tecido_corte(_cad_id uuid, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_r jsonb; v_tenant uuid; v_modelo uuid; v_sd text; v_sp text; v_env boolean; v_antes jsonb; v_cor0 jsonb;
BEGIN
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo criacao não habilitado para esta loja' USING ERRCODE='42501';
  END IF;
  PERFORM public._exige_modulos('entrada_saida');  -- [modularidade P5] Explosao = Criacao + Entrada e Saida
  -- [seg s3b] permissao de PAGINA no servidor (Reforco de seguranca S3b, P-231 = D2 A): exige EDITAR producao_explosao.
  PERFORM public._seg_exige_pagina('producao_explosao');
  -- CAD de outra loja: recusa ANTES de dizer qual linha esta sem conferencia (sem oraculo; mesma mensagem do _core)
  IF EXISTS (SELECT 1 FROM public.cad k WHERE k.id = _cad_id
                AND k.tenant_id IS DISTINCT FROM public.get_user_tenant_id() AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Sem permissão para este CAD';
  END IF;
  -- (700000 D4) esta funcao SEMPRE refaz a baixa: a trava do corte da loja vem ANTES da versao do produto (a ordem do Reverter). So depois da checagem de loja (a chave nao serve de oraculo entre lojas).
  SELECT k.tenant_id, k.modelo_id INTO v_tenant, v_modelo FROM public.cad k WHERE k.id = _cad_id;
  -- (998000 D2) o 1o envio confere os obrigatorios lendo o card DEPOIS de pegar a chave do card, a MESMA do Salvar do Sheet (ordem: card -> corte da loja -> linha do produto; nunca a chave do card segurando a linha do produto).
  IF v_modelo IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('cad:modelo_id:' || v_modelo::text));
  END IF;
  IF v_tenant IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('corte_tenant:' || v_tenant::text));
  END IF;
  PERFORM public._explosao_check_rev(_cad_id, _rev_base);
  v_env := coalesce((SELECT k.enviado_corte FROM public.cad k WHERE k.id = _cad_id), false);
  -- (998000 I-1) esta funcao tambem faz o 1o envio ao PCP: produto ainda nao enviado confere os obrigatorios (liga/desliga da loja), antes da conferencia das linhas e de qualquer gravacao; produto ja enviado so refaz a baixa e passa (como o Salvar), esta funcao nao e o botao Reenviar.
  IF NOT v_env THEN
    -- (998700) card em Reprovado (Desenvolvimento OU Planejamento) NAO faz o 1o envio ao PCP por aqui tambem (produto ja enviado so refaz a baixa, como o Salvar). ANTES dos obrigatorios e de qualquer gravacao. Sem _rev_base esta funcao ainda nao
    -- trancou a linha do produto: tranca-a AGORA, antes da linha do card (a linha do card e a ULTIMA da ordem de travas: chave do card -> corte da loja -> linha do produto -> linha do card). A linha do card fica trancada (sem barrar
    -- quem so cria linhas filhas) ate o fim da transacao, como em salvar_explosao.
    IF v_modelo IS NOT NULL THEN
      PERFORM 1 FROM public.cad k WHERE k.id = _cad_id FOR UPDATE;
      SELECT m.status_desenvolvimento, m.status_planejamento INTO v_sd, v_sp FROM public.modelos m WHERE m.id = v_modelo FOR NO KEY UPDATE;
      IF public._kanban_norm(v_sd) = 'reprovado' OR public._kanban_norm(v_sp) = 'reprovado' THEN
        RAISE EXCEPTION 'card_reprovado_pcp: %', v_modelo USING ERRCODE = 'P0001';
      END IF;
    END IF;
    PERFORM public._obrig_exigir_envio(v_tenant, v_modelo);
  END IF;
  IF v_env THEN
    v_antes := public._explosao_foto(_cad_id);
    v_cor0 := public._explosao_baixa_conta(ARRAY[_cad_id]);
  END IF;
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- linha sem conferencia BLOQUEIA o envio ao corte
  v_r := public._baixar_estoque_tecido_corte_core(_cad_id);
  PERFORM public._explosao_exige_conferencia(_cad_id);  -- de novo: o core espera a trava corte_tenant e outro Salvar pode ter esvaziado uma linha nesse meio tempo (a txn inteira volta)
  IF v_env THEN
    -- (700000 D6/D8) produto JA enviado: refazer a baixa por aqui tambem deixa o registro critico ('refez_baixa': nenhuma quantidade foi salva por esta funcao). Primeiro envio: sem registro, como no Salvar.
    PERFORM public._explosao_baixa_registrar(_cad_id, false, v_antes, public._explosao_foto(_cad_id), v_cor0);
  END IF;
  RETURN v_r;
END $function$
;

CREATE OR REPLACE FUNCTION public.kanban_restaurar(_lote_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid;
  v_sis_ant  text := coalesce(current_setting('app.kanban_sistema', true), '');
  v_lote_ant text := coalesce(current_setting('app.kanban_lote', true), '');
  v_criado   timestamptz;
  v_restaur  timestamptz;
  v_hist     integer := 0;
  v_n        integer := 0;
  v_superados integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo Criação não habilitado para esta loja.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode restaurar as colunas do Kanban.' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.tenant_config WHERE tenant_id = v_tenant FOR UPDATE;
  PERFORM 1 FROM public.kanban_snapshot WHERE lote_id = _lote_id AND tenant_id = v_tenant FOR UPDATE;

  IF public._kanban_ligado(v_tenant) THEN
    RAISE EXCEPTION 'Desligue o Kanban automático antes de restaurar as colunas.' USING ERRCODE = 'P0001';
  END IF;

  SELECT min(s.criado_at), max(s.restaurado_at) INTO v_criado, v_restaur
    FROM public.kanban_snapshot s
   WHERE s.lote_id = _lote_id AND s.tenant_id = v_tenant;
  IF v_criado IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: lote_kanban' USING ERRCODE = 'P0002';
  END IF;
  IF v_restaur IS NOT NULL THEN
    RAISE EXCEPTION 'Este lote já foi restaurado.' USING ERRCODE = 'P0001';
  END IF;
  -- Rodada 2 (F): restaurar L SUPERA os lotes MAIS NOVOS não restaurados da loja (ex.: o lote
  -- 'config' de um ajuste de configuração feito com a chave ligada) — ficam marcados como restaurados.
  -- Ordem = (criado_at, lote_id): criado_at é clock_timestamp() (fn_kanban_config) e lote_id só
  -- desempata o caso teórico de criado_at igual. Estável sob a trava de tenant_config acima: lote novo
  -- só nasce num UPDATE de tenant_config (trg_kanban_config), que ela serializa. Fica ANTES da trava dos
  -- modelos p/ manter a ordem tenant_config → snapshot → modelos.
  WITH sup AS (
    UPDATE public.kanban_snapshot s
       SET restaurado_at = now()
     WHERE s.tenant_id = v_tenant
       AND s.restaurado_at IS NULL
       AND s.lote_id <> _lote_id
       AND (s.criado_at, s.lote_id) > (v_criado, _lote_id)
    RETURNING s.lote_id
  )
  SELECT count(DISTINCT sup.lote_id) INTO v_superados FROM sup;

  -- Fix round final: trava os modelos do lote ANTES do DELETE (ordem de travas tenant_config →
  -- snapshot → modelos; ORDER BY p/ ordem fixa) — um "lançar" concorrente entre o DELETE e o UPDATE
  -- deixaria o histórico apagado com o status não restaurado (os 2 filtram NOT lancado).
  PERFORM 1
     FROM public.modelos m
     JOIN public.kanban_snapshot s ON s.modelo_id = m.id
    WHERE s.lote_id = _lote_id AND m.tenant_id = v_tenant
    ORDER BY m.id
      FOR NO KEY UPDATE OF m;

  -- (998700) ninguem passa por cima do teto dos obrigatorios, nem o administrador: o destino de cada card vem do helper (a coluna do retrato, nunca alem do limite do card; card cortado nao e erro, vai ate o limite e o resto do lote segue).
  -- A conta e a MESMA da previa (um lugar so) e roda aqui dentro do UPDATE, depois da trava das linhas e antes de qualquer gravacao, UMA vez por loja. Sem a regra ligada nada muda.

  PERFORM set_config('app.kanban_sistema', 'restauracao', true);
  PERFORM set_config('app.kanban_lote', _lote_id::text, true);

  DELETE FROM public.modelo_kanban_historico h
   USING public.kanban_snapshot s
   JOIN public.modelos m ON m.id = s.modelo_id AND m.tenant_id = v_tenant
   WHERE s.lote_id = _lote_id
     AND h.modelo_id = s.modelo_id
     AND h.tenant_id = v_tenant
     AND h.origem IN ('auto', 'config')
     AND h.created_at >= v_criado
     AND NOT coalesce(m.lancado, false);
  GET DIAGNOSTICS v_hist = ROW_COUNT;

  UPDATE public.modelos m
     SET status_desenvolvimento = d.destino
    FROM public._kanban_restaurar_destinos(v_tenant, _lote_id) d
   WHERE d.modelo_id = m.id
     AND m.tenant_id = v_tenant
     AND m.status_desenvolvimento IS DISTINCT FROM d.destino
     AND NOT coalesce(m.lancado, false);
  GET DIAGNOSTICS v_n = ROW_COUNT;

  UPDATE public.kanban_snapshot SET restaurado_at = now()
   WHERE lote_id = _lote_id AND tenant_id = v_tenant;

  PERFORM set_config('app.kanban_sistema', v_sis_ant, true);
  PERFORM set_config('app.kanban_lote', v_lote_ant, true);
  RETURN jsonb_build_object('lote_id', _lote_id, 'restaurados', v_n, 'historico_apagado', v_hist,
                            'lotes_superados', v_superados);
END;
$function$
;


CREATE OR REPLACE FUNCTION public.kanban_previa_restauracao(_lote_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant   uuid;
  v_lote     uuid;
  v_motivo   text;
  v_criado   timestamptz;
  v_restaur  timestamptz;
  v_ligada   boolean;
  v_lancados integer;
  v_superados integer := 0;
  v_out      jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'Módulo Criação não habilitado para esta loja.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode restaurar as colunas do Kanban.' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida.' USING ERRCODE = '42501';
  END IF;

  v_lote := coalesce(_lote_id, (
    SELECT s.lote_id FROM public.kanban_snapshot s
     WHERE s.tenant_id = v_tenant AND s.motivo = 'ligar' AND s.restaurado_at IS NULL
     ORDER BY s.criado_at DESC, s.lote_id DESC LIMIT 1));
  v_ligada := public._kanban_ligado(v_tenant);
  IF v_lote IS NULL THEN
    RETURN jsonb_build_object('lote_id', NULL, 'chave_ligada', v_ligada, 'total', 0, 'voltam', 0,
      'movidos_depois', 0, 'lotes_superados', 0, 'cards', '[]'::jsonb,
      'avisos', jsonb_build_array('Não há colunas guardadas para restaurar.'));
  END IF;

  SELECT min(s.motivo), min(s.criado_at), max(s.restaurado_at) INTO v_motivo, v_criado, v_restaur
    FROM public.kanban_snapshot s
   WHERE s.lote_id = v_lote AND s.tenant_id = v_tenant;
  IF v_criado IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: lote_kanban' USING ERRCODE = 'P0002';
  END IF;

  -- Rodada 2 (F): lotes MAIS NOVOS (criado_at, lote_id) não restaurados da loja — restaurar este os
  -- SUPERA (mesma regra de kanban_restaurar). Lote já restaurado: 0 (o restaurar recusa antes).
  IF v_restaur IS NULL THEN
    SELECT count(DISTINCT s.lote_id) INTO v_superados
      FROM public.kanban_snapshot s
     WHERE s.tenant_id = v_tenant
       AND s.restaurado_at IS NULL
       AND s.lote_id <> v_lote
       AND (s.criado_at, s.lote_id) > (v_criado, v_lote);
  END IF;

  SELECT count(*) INTO v_lancados
    FROM public.kanban_snapshot s
    JOIN public.modelos m ON m.id = s.modelo_id AND m.tenant_id = v_tenant
   WHERE s.lote_id = v_lote AND coalesce(m.lancado, false);

  -- (998700) o destino de cada card vem do MESMO helper do restaurar (a coluna do retrato, nunca alem do limite dos obrigatorios): a previa promete exatamente o que o restaurar faz. `voltam` e `movidos_depois` contam pelo destino capado:
  -- card cujo destino capado e a coluna em que ele ja esta nao se move, nao conta e nao aparece na lista. `capado` e `faltam` (chaves dos campos vazios que seguram o card) sao novos; o resto do formato e o de antes.
  WITH s AS (
    SELECT d.modelo_id, d.status_anterior, d.status_atual, d.destino, d.capado, d.faltam,
           m.nome, coalesce(nullif(m.ref, ''), m.ref_auto) AS ref_exib,
           EXISTS (SELECT 1 FROM public.modelo_kanban_historico h
                    WHERE h.modelo_id = d.modelo_id AND h.origem = 'manual' AND h.created_at > v_criado) AS manual_depois
      FROM public._kanban_restaurar_destinos(v_tenant, v_lote) d
      JOIN public.modelos m ON m.id = d.modelo_id AND m.tenant_id = v_tenant
  )
  SELECT jsonb_build_object(
    'lote_id', v_lote, 'motivo', v_motivo, 'criado_at', v_criado, 'restaurado_at', v_restaur,
    'chave_ligada', v_ligada, 'lotes_superados', v_superados,
    'total', (SELECT count(*) FROM s),
    'voltam', (SELECT count(*) FROM s WHERE s.status_atual IS DISTINCT FROM s.destino),
    'movidos_depois', (SELECT count(*) FROM s WHERE s.manual_depois AND s.status_atual IS DISTINCT FROM s.destino),
    'cards', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'modelo_id', s.modelo_id, 'nome', s.nome, 'ref', s.ref_exib,
               'de', s.status_atual, 'para', s.destino, 'movido_manual_depois', s.manual_depois,
               'capado', s.capado, 'faltam', s.faltam)
             ORDER BY s.nome, s.modelo_id)
        FROM s WHERE s.status_atual IS DISTINCT FROM s.destino), '[]'::jsonb),
    'avisos', to_jsonb(array_remove(ARRAY[
      'A REF revelada e o #Erro não voltam.',
      CASE WHEN v_ligada THEN 'Desligue o Kanban automático antes de restaurar (senão o próximo salvamento refaz as colunas).' END,
      CASE WHEN v_restaur IS NOT NULL THEN 'Este lote já foi restaurado.' END,
      CASE WHEN v_superados > 0 THEN v_superados || ' ajuste(s) de configuração feitos depois de ligar serão desfeitos junto.' END,
      CASE WHEN v_lancados > 0 THEN v_lancados || ' card(s) lançado(s) depois não voltam.' END
    ], NULL)))
  INTO v_out;
  RETURN v_out;
END;
$function$
;

DO $pos$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT x.sig, x.depois FROM (VALUES
      ('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'e88bbaacbe0f36571dcbb9ab826dfe97'),
      ('public.baixar_estoque_tecido_corte(uuid,integer)', 'c30f6bd022e767ae34b686b765a41b59'),
      ('public.kanban_restaurar(uuid)', 'facc1042c0df1312ada5a0ee659bfa35'),
      ('public.kanban_previa_restauracao(uuid)', '66a33a3971b705e09b37307455aa62f6'),
      ('public._kanban_restaurar_destinos(uuid,uuid)', '9cc9b6c99f79e3a91214314421362d19')
    ) AS x(sig, depois) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'obrig9987_pos: % nao ficou no texto da migration', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF (SELECT string_agg(p.oid::regprocedure::text || '=' || coalesce(p.proacl::text, ''), '|' ORDER BY p.oid::regprocedure::text)
        FROM pg_proc p WHERE p.oid IN (to_regprocedure('public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)'), to_regprocedure('public.baixar_estoque_tecido_corte(uuid,integer)'), to_regprocedure('public.kanban_restaurar(uuid)'), to_regprocedure('public.kanban_previa_restauracao(uuid)')))
     IS DISTINCT FROM current_setting('app.obrig9987_acl', true) THEN
    RAISE EXCEPTION 'obrig9987_pos: o ACL das 4 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
  -- as 4 seguem DEFINER com search_path=public e chamaveis pelo navegador (authenticated) e nunca por anon
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['public.salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'public.baixar_estoque_tecido_corte(uuid,integer)', 'public.kanban_restaurar(uuid)', 'public.kanban_previa_restauracao(uuid)']) AS s(sig)
              WHERE NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = to_regprocedure(s.sig))
                 OR has_function_privilege('anon', s.sig, 'EXECUTE') OR NOT has_function_privilege('authenticated', s.sig, 'EXECUTE')) THEN
    RAISE EXCEPTION 'obrig9987_pos: as 4 funcoes tem de seguir SECURITY DEFINER, sem EXECUTE para anon e com para authenticated' USING ERRCODE = 'P0001';
  END IF;
  -- o helper: DEFINER com search_path=public e SEM EXECUTE para PUBLIC, anon e authenticated (so postgres e service_role)
  IF NOT (SELECT p.prosecdef AND p.proconfig @> ARRAY['search_path=public'] FROM pg_proc p WHERE p.oid = to_regprocedure('public._kanban_restaurar_destinos(uuid,uuid)'))
     OR has_function_privilege('anon', 'public._kanban_restaurar_destinos(uuid,uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._kanban_restaurar_destinos(uuid,uuid)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public._kanban_restaurar_destinos(uuid,uuid)') AND a.grantee = 0) THEN
    RAISE EXCEPTION 'obrig9987_pos: o helper _kanban_restaurar_destinos tem de ser DEFINER com search_path=public e sem EXECUTE para PUBLIC, anon e authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
