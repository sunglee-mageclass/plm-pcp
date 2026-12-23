-- Mural em Estilo & Engenharia, Parte 3 (Tarefa 16D, BANCO): AJUSTES DO DONO na troca de lancamento, pedidos depois de testar a previa (22/dez). So troca o TEXTO de 2 funcoes que a 960000 cria:
-- o _core de PEDIR e o _core de DECIDIR. Os 2 wrappers (mural_pedir_troca, mural_decidir_troca), as assinaturas, a tabela dos pedidos, os gatilhos, os grants e o resto da 960000 e da 970000 NAO mudam.
-- Esta migration so exige a 960000 viva (pedir e decidir no texto DEPOIS dela, ou ja no texto desta); a 950000 pode ou nao estar aplicada e nada aqui a cita. Desenho: docs/superpowers/specs (Mural).
--
-- AS 4 MUDANCAS (o que o dono decidiu; o que nao esta aqui nao mudou):
--   1) PECA LACRADA DEIXA DE BLOQUEAR ("lacrado nao tem a ver"): o codigo de erro de peca fechada some do pedir e do aprovar. Lacrada pede e aprova como qualquer outra. (Os gatilhos da grade fechada nao
--      olham colecao, subcolecao nem lancamento: quem trava e a grade e a quantidade, que a troca nao toca.) A traducao da mensagem na tela pode ficar: so nao e mais devolvida por estas 2 funcoes.
--   2) O LANCAMENTO REAL BLOQUEIA ("tem se o lancamento real existe, ai sim, deve bloquear"): pedir e aprovar recusam P0001 'mural_troca_lancado' quando a peca esta marcada como lancada OU tem a data de lancamento
--      real preenchida. Antes so a marca de lancada travava. A Integracao (integravel ou integrada) continua travando igual. RECUSAR um pedido de peca ja lancada segue valendo (so aprovar e travado).
--   3) O MOTIVO DO PEDIDO E OBRIGATORIO (como o da recusa): pedir com motivo vazio, NULL ou so de espacos = P0001 'mural_troca_motivo_obrigatorio' (o mesmo codigo da recusa; a tela ja o traduz). Ordem das recusas do pedir:
--      peca nao achada (P0002) -> lancamento real -> Integracao -> motivo -> destino invalido -> destino igual -> card mudou. O motivo de ate 500 letras segue cortado em 500.
--   4) DESTINO "SEM LANCAMENTO" ("se jogar num lugar sem lancamento, fica dentro de sem lancamento"): o lancamento do destino vazio ou NULL passa a ser VALIDO e quer dizer "sem lancamento" (se vier, segue tendo de ser o
--      inteiro positivo ^[1-9][0-9]{0,8}$). A colecao do destino continua obrigatoria; "sem subcolecao" (subcolecao NULL) ja era valido e segue. 'mural_troca_destino_igual' compara NULL com NULL (IS NOT DISTINCT FROM): peca
--      sem lancamento pedindo "sem lancamento" na mesma colecao e na mesma subcolecao e igual. O pedido guarda para_semana = NULL (a coluna ja aceita NULL; a tabela NAO muda).
--      Ao APROVAR para sem lancamento: o card fica com semana NULL E data_lancamento NULL (a data do lancamento antigo nao vale mais) e o aviso e NULL (nao ha data a esperar). O produto espelho do card comprado (revenda ou
--      importado) recebe semana NULL junto. Para destino COM lancamento nada muda: data do destino, ou a do card com o aviso 'sem_data_no_destino'.
--      O gatilho do pedido velho e a ordem de travas (colecao e subcolecoes de destino e de origem KEY SHARE -> card FOR UPDATE -> pedido FOR UPDATE) NAO mudam. A Auditoria grava como antes (sem a chave Lancamento quando e sem lancamento).
--
-- LIMITE CONHECIDO (o da 960000, com o 2o caso da revisao final): a ordem de travas daqui (colecao KEY SHARE -> card FOR UPDATE) cruza em ordem inversa com o Salvar do Sheet do Planejamento (card FOR UPDATE -> colecao
-- FOR UPDATE ao derivar o plano) quando as duas pessoas mexem no MESMO card da MESMA colecao no mesmo instante: 40P01 em uma delas, nada se perde, a mensagem pede para tentar de novo. Texto completo no cabecalho da 960000.
--
-- PEDIDOS JA FEITOS: seguem valendo. Um pendente de peca lacrada passa a poder ser aprovado; um pendente de peca que depois ganhou data de lancamento real passa a recusar na aprovacao (e pode ser recusado). O pedido que ja
-- esta sem motivo e antigo e nao e tocado (o motivo e exigido so ao PEDIR).
-- A TELA vem depois (Tarefa 16E): ate la a tela antiga ainda manda lancamento obrigatorio e motivo opcional; o banco novo devolve 'mural_troca_motivo_obrigatorio' para o motivo vazio.
--
-- DEPLOY: banco ANTES do site; site velho + banco novo = so recusa pedido sem motivo; site novo + banco velho = a tela manda "sem lancamento" e o banco velho recusa 'mural_troca_destino_invalido'. Ordem de ida do kit:
-- 940000 -> 950000 (se entra) -> 960000 -> 970000 -> ESTA (a 970000 exige pedir e decidir no texto da 960000: com esta viva, REAPLICAR a 970000 RECUSA; a ida e sempre nessa ordem). Aplicar FORA de transacao:
-- psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- TRAVAS: SO catalogo (CREATE OR REPLACE FUNCTION nas 2 funcoes + REVOKE EXECUTE); nenhuma trava de tabela, nada em auth/storage/realtime. QUALQUER HORA. Idempotente: aceita reaplicar sobre o proprio DEPOIS.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   Cada funcao tem de estar no texto DEPOIS DA 960000 (o de antes desta) ou ja no texto desta (reaplicar). NEUTRO da 960000, ausente ou outro texto = recusa 'mural_ajustes_dep'.
--     public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)    ANTES (960000) c6a1078938ee8d72b220768fff51130b   DEPOIS (esta) dceb4b688c215be3dd8c57fd16829c1e
--     public._mural_decidir_troca_core(uuid,boolean,text)         ANTES (960000) 6274e4e91a4f51dd29cc20cac4849d66   DEPOIS (esta) 9fc6521f5244df0063448e17bd9483da
-- ====================================================================================
-- Volta: supabase/rollback/20261231980000_mural_troca_ajustes_dono_down.sql (volta EXATAMENTE os 2 textos da 960000: md5 acima; nao ha NEUTRO: a 960000 segue funcionando) e, so por simetria, o _down_drop (nao apaga nada: esta
-- migration nao cria objeto; ele so confere que o _down ja rodou).
-- Ordem LIFO: SITE primeiro, depois o _down desta, depois o da 970000, o da 960000, o da 950000 (se viva) e o da 940000. COM ESTA VIVA, recusam (a recusa e a protecao): o _down e o _down_drop da 960000 (guarda por md5 do pedir e do
-- decidir) e reaplicar a ida da 960000 ou da 970000; rode o _down desta antes. O _down_drop da 20261231840000 (modelos_data_lancamento_real) tambem recusa enquanto esta viva: o texto novo cita a coluna da data real; com o _down
-- desta aplicado ele volta a passar. Os _down_drop mais antigos que varrem o texto das funcoes por nomes podem recusar enquanto esta viva: o que esta aqui usa _audit_acao, _mural_data_lancamento, a tabela dos pedidos e as
-- colunas lancado e data_lancamento_real do card, por design.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: objetos de base, a coluna da data real e o texto atual das 2 funcoes (960000 viva)
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenants') IS NULL OR to_regclass('public.colecoes') IS NULL OR to_regclass('public.colecao_subcolecoes') IS NULL
     OR to_regclass('public.modelos') IS NULL OR to_regclass('public.users') IS NULL OR to_regclass('public.audit_log') IS NULL
     OR to_regclass('public.integracao_produtos') IS NULL OR to_regclass('public.produtos_acabados') IS NULL OR to_regclass('public.produtos_importados') IS NULL
     OR to_regclass('public.mural_pedidos_troca') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL
     OR to_regprocedure('public._mural_data_lancamento(uuid,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'mural_ajustes_dep: objeto de base ausente - aplique antes a 20261231960000_mural_pedidos_troca (e a 940000 que ela exige)' USING ERRCODE = 'P0001';
  END IF;
  -- o corpo novo le modelos.lancado e modelos.data_lancamento_real: plpgsql nao confere coluna no CREATE, so na hora de rodar
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name IN ('lancado', 'data_lancamento_real', 'semana', 'data_lancamento')) <> 4 THEN
    RAISE EXCEPTION 'mural_ajustes_dep: faltam colunas de public.modelos (lancado, data_lancamento_real, semana, data_lancamento) - aplique antes a 20261231840000_modelos_data_lancamento_real' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'c6a1078938ee8d72b220768fff51130b', 'dceb4b688c215be3dd8c57fd16829c1e'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6274e4e91a4f51dd29cc20cac4849d66', '9fc6521f5244df0063448e17bd9483da')
    ) AS f(sig, antes, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_ajustes_dep: % ausente - aplique antes a 20261231960000_mural_pedidos_troca', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'mural_ajustes_dep: % com texto inesperado (md5 %) - neutralizada, alterada por outra frente ou a 960000 nao esta viva; confira a 960000', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) PEDIR a troca (o texto da 960000 com as mudancas 1, 2, 3 e 4)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_pedir_troca_core(_modelo_id uuid, _para_colecao_id uuid, _para_subcolecao_id uuid, _para_semana text, _motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_uid uuid := auth.uid();
  v_sem text := nullif(btrim(coalesce(_para_semana, '')), '');
  v_mot text := left(nullif(btrim(coalesce(_motivo, '')), ''), 500);
  v_m public.modelos%ROWTYPE;
  v_para_col text;
  v_col_ok boolean := false;
  v_para_sub text;
  v_sub_ok boolean := false;
  v_de_col text;
  v_de_sub text;
  v_de_sub_id uuid;
  v_de_sem text;
  v_nome text;
  v_id uuid;
  v_o_sub_id uuid;
  v_o_seg uuid;
  v_r record;
BEGIN
  -- ORDEM UNICA de travas (a do Plan. Tecido: colecao antes do card; e toda linha que o INSERT confere por FK antes do card): o DESTINO e a subcolecao de ORIGEM do card (FOR KEY SHARE: ninguem a apaga nem
  -- renomeia no meio) ANTES da linha do card. Origem travada DEPOIS do card = 40P01 contra o Salvar do OTB/PV (renomear/apagar a subcolecao: FOR UPDATE nela e o gatilho que leva o nome novo aos cards vai ao card).
  -- 1) o card e a subcolecao de origem dele lidos SEM trava e numa so consulta (um so retrato), so para saber que linhas travar (card de outra loja e card inexistente: o MESMO P0002)
  SELECT s.id INTO v_o_sub_id
    FROM public.modelos m
    LEFT JOIN public.colecao_subcolecoes s ON s.colecao_id = m.colecao_id AND s.tenant_id = v_tenant AND s.nome = nullif(btrim(coalesce(m.subcolecao, '')), '')
   WHERE m.id = _modelo_id AND m.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;
  -- 2) a colecao de destino e, numa so consulta e em ordem de id, as subcolecoes de destino e de origem (POR ID: esperando um renomear que commita, o recheck do WHERE por nome nao acharia a linha nova)
  IF _para_colecao_id IS NOT NULL THEN
    SELECT c.nome INTO v_para_col FROM public.colecoes c WHERE c.id = _para_colecao_id AND c.tenant_id = v_tenant FOR KEY SHARE;
    v_col_ok := FOUND;
  END IF;
  FOR v_r IN SELECT s.id, s.colecao_id, s.nome FROM public.colecao_subcolecoes s
              WHERE s.tenant_id = v_tenant AND s.id IN (v_o_sub_id, _para_subcolecao_id) ORDER BY s.id FOR KEY SHARE LOOP
    IF v_r.id = v_o_sub_id THEN
      v_o_seg := v_r.id;  -- a subcolecao de origem que seguramos
    END IF;
    IF v_col_ok AND v_r.id = _para_subcolecao_id AND v_r.colecao_id = _para_colecao_id THEN
      v_para_sub := nullif(btrim(v_r.nome), '');
      v_sub_ok := true;
    END IF;
  END LOOP;
  -- 3) so agora o card
  SELECT * INTO v_m FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';  -- card de outra loja e card inexistente: o MESMO erro
  END IF;
  -- so o LANCAMENTO REAL trava a peca: marcada como lancada OU com a data de lancamento real preenchida
  IF coalesce(v_m.lancado, false) OR v_m.data_lancamento_real IS NOT NULL THEN
    RAISE EXCEPTION 'mural_troca_lancado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.integracao_produtos i WHERE i.modelo_id = v_m.id AND i.tenant_id = v_tenant AND i.estado IN ('integravel', 'integrado')) THEN
    RAISE EXCEPTION 'mural_troca_integracao' USING ERRCODE = 'P0001';
  END IF;
  -- o motivo do pedido e OBRIGATORIO (como o da recusa): quem decide precisa saber por que se pede a troca
  IF v_mot IS NULL THEN
    RAISE EXCEPTION 'mural_troca_motivo_obrigatorio' USING ERRCODE = 'P0001';
  END IF;
  -- destino: colecao da loja, subcolecao dessa colecao (se veio; sem ela = sem subcolecao) e lancamento: VAZIO = sem lancamento, ou o numero (inteiro positivo, como nas vagas)
  IF NOT v_col_ok OR (_para_subcolecao_id IS NOT NULL AND NOT v_sub_ok) OR (v_sem IS NOT NULL AND v_sem !~ '^[1-9][0-9]{0,8}$') THEN
    RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
  END IF;
  v_de_sem := nullif(btrim(coalesce(v_m.semana, '')), '');
  v_de_sub := nullif(btrim(coalesce(v_m.subcolecao, '')), '');
  -- sem subcolecao e sem lancamento entram na comparacao como NULL (IS NOT DISTINCT FROM)
  IF v_m.colecao_id IS NOT DISTINCT FROM _para_colecao_id AND v_de_sem IS NOT DISTINCT FROM v_sem AND v_de_sub IS NOT DISTINCT FROM v_para_sub THEN
    RAISE EXCEPTION 'mural_troca_destino_igual' USING ERRCODE = 'P0001';
  END IF;
  -- o "de": o rotulo da colecao do card (pelo id, ou o texto quando o card so tem o texto) e a subcolecao da colecao com o nome do card
  v_de_col := coalesce((SELECT nullif(btrim(c.nome), '') FROM public.colecoes c WHERE c.id = v_m.colecao_id AND c.tenant_id = v_tenant), nullif(btrim(v_m.colecao), ''));
  IF v_de_sub IS NOT NULL AND v_m.colecao_id IS NOT NULL THEN
    SELECT s.id INTO v_de_sub_id FROM public.colecao_subcolecoes s WHERE s.colecao_id = v_m.colecao_id AND s.tenant_id = v_tenant AND s.nome = v_de_sub;
  END IF;
  -- a origem do card (relida da linha TRAVADA) ainda e a subcolecao que seguramos (mesmo id, mesmo renomeada), ou nao tem id (sem subcolecao, texto solto ou subcolecao apagada)? Se virou OUTRA subcolecao, ela nao esta
  -- travada e travar agora, com o card nas maos, repetiria o ciclo: recusa (o card mudou entre a leitura e a trava) e o usuario arrasta de novo.
  IF v_de_sub_id IS NOT NULL AND v_de_sub_id IS DISTINCT FROM v_o_seg THEN
    RAISE EXCEPTION 'mural_troca_card_mudou' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(nullif(btrim(u.nome), ''), 'Sem nome') INTO v_nome FROM public.users u WHERE u.id = v_uid;
  v_nome := coalesce(v_nome, 'Sem nome');
  -- o gatilho trg_mural_pedido_unico recusa o 2o pendente do card (a linha dele esta travada acima: o 2o pedido simultaneo espera e recebe a recusa)
  INSERT INTO public.mural_pedidos_troca (tenant_id, modelo_id, de_colecao_id, de_colecao_nome, de_subcolecao_id, de_subcolecao_nome, de_semana,
                                          para_colecao_id, para_colecao_nome, para_subcolecao_id, para_subcolecao_nome, para_semana, motivo, pedido_por, pedido_por_nome)
  VALUES (v_tenant, v_m.id, v_m.colecao_id, v_de_col, v_de_sub_id, v_de_sub, v_de_sem,
          _para_colecao_id, v_para_col, _para_subcolecao_id, v_para_sub, v_sem, v_mot, v_uid, v_nome)
  RETURNING id INTO v_id;
  PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_m.id, v_tenant, 'Pedido de troca de lancamento',
    jsonb_strip_nulls(jsonb_build_object(
      'de', jsonb_build_object('Coleção', v_de_col, 'Subcoleção', v_de_sub, 'Lançamento', v_de_sem),
      'para', jsonb_build_object('Coleção', v_para_col, 'Subcoleção', v_para_sub, 'Lançamento', v_sem),
      'motivo', v_mot)), false);
  RETURN v_id;
END
$function$;


-- ======================================================================================================================================
-- 2) DECIDIR o pedido (o texto da 960000 com as mudancas 1, 2 e 4; recusar nao muda)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._mural_decidir_troca_core(_pedido_id uuid, _aprovar boolean, _motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_uid uuid := auth.uid();
  v_aprovar boolean := coalesce(_aprovar, false);
  v_mot text := left(nullif(btrim(coalesce(_motivo, '')), ''), 500);
  v_modelo uuid;
  v_pcol uuid;
  v_psub uuid;
  v_osub uuid;
  v_p public.mural_pedidos_troca%ROWTYPE;
  v_m public.modelos%ROWTYPE;
  v_nome text;
  v_de_nome text;
  v_cnome text;
  v_cmes uuid;
  v_cano uuid;
  v_sub_nome text;
  v_data date;
  v_sem text;
  v_mesma boolean;
BEGIN
  -- 1) o pedido lido SEM trava (so o card e o destino): sem oraculo, id de outra loja e id inexistente dao o MESMO P0002
  SELECT t.modelo_id, t.para_colecao_id, t.para_subcolecao_id, t.de_subcolecao_id INTO v_modelo, v_pcol, v_psub, v_osub
    FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';
  END IF;
  -- 2) ORDEM UNICA de travas (D13, a do Plan. Tecido): colecao de destino e subcolecoes de destino e de ORIGEM (FOR KEY SHARE, por id, em ordem de id) -> card FOR UPDATE -> pedido FOR UPDATE. So aprovar mexe no card,
  -- entao so ele trava o card e o destino. A subcolecao de origem entra porque apagar essa subcolecao no OTB zera de_subcolecao_id do pedido (ON DELETE SET NULL = a linha do pedido) e o mesmo Salvar grava o card em seguida:
  -- com o card e o pedido ja nossos, em ordem inversa, seria 40P01. Segurando a subcolecao antes do card, esse Salvar espera a subcolecao e nunca chega ao pedido nem ao card.
  IF v_aprovar THEN
    IF v_pcol IS NOT NULL THEN
      PERFORM 1 FROM public.colecoes c WHERE c.id = v_pcol AND c.tenant_id = v_tenant FOR KEY SHARE;
    END IF;
    PERFORM 1 FROM public.colecao_subcolecoes s WHERE s.tenant_id = v_tenant AND s.id IN (v_osub, v_psub) ORDER BY s.id FOR KEY SHARE;
    SELECT * INTO v_m FROM public.modelos m WHERE m.id = v_modelo AND m.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';  -- o card foi apagado no meio e levou o pedido
    END IF;
  END IF;
  SELECT * INTO v_p FROM public.mural_pedidos_troca t WHERE t.id = _pedido_id AND t.tenant_id = v_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: mural_pedido' USING ERRCODE = 'P0002';
  END IF;
  IF v_p.status <> 'pendente' THEN
    RAISE EXCEPTION 'mural_troca_ja_decidida' USING ERRCODE = 'P0001';
  END IF;
  IF NOT v_aprovar AND v_mot IS NULL THEN
    RAISE EXCEPTION 'mural_troca_motivo_obrigatorio' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(nullif(btrim(u.nome), ''), 'Sem nome') INTO v_nome FROM public.users u WHERE u.id = v_uid;
  v_nome := coalesce(v_nome, 'Sem nome');
  v_mesma := v_p.pedido_por IS NOT DISTINCT FROM v_uid;

  -- RECUSAR: so fecha o pedido; o card nao muda
  IF NOT v_aprovar THEN
    UPDATE public.mural_pedidos_troca t
       SET status = 'recusado', decidido_por = v_uid, decidido_por_nome = v_nome, decidido_em = now(), motivo_decisao = v_mot
     WHERE t.id = v_p.id;
    PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_p.modelo_id, v_tenant, 'Troca de lancamento recusada',
      jsonb_strip_nulls(jsonb_build_object(
        'de', jsonb_build_object('Coleção', v_p.de_colecao_nome, 'Subcoleção', v_p.de_subcolecao_nome, 'Lançamento', v_p.de_semana),
        'para', jsonb_build_object('Coleção', v_p.para_colecao_nome, 'Subcoleção', v_p.para_subcolecao_nome, 'Lançamento', v_p.para_semana),
        'pedido_por_nome', v_p.pedido_por_nome,
        'decidido_por_nome', v_nome,
        'mesma_pessoa', v_mesma,
        'motivo_decisao', v_mot)), false);
    RETURN jsonb_build_object('status', 'recusado', 'aviso', NULL::text);
  END IF;

  -- APROVAR: confere de novo tudo que pode ter mudado desde o pedido
  IF coalesce(v_m.lancado, false) OR v_m.data_lancamento_real IS NOT NULL THEN
    RAISE EXCEPTION 'mural_troca_lancado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.integracao_produtos i WHERE i.modelo_id = v_m.id AND i.tenant_id = v_tenant AND i.estado IN ('integravel', 'integrado')) THEN
    RAISE EXCEPTION 'mural_troca_integracao' USING ERRCODE = 'P0001';
  END IF;
  -- o card ainda esta no "de"? (o MESMO predicado do gatilho velho: a subcolecao pelo nome ATUAL do id, ou o texto guardado)
  v_de_nome := nullif(btrim(coalesce((SELECT s.nome FROM public.colecao_subcolecoes s WHERE s.id = v_p.de_subcolecao_id), v_p.de_subcolecao_nome, '')), '');
  IF NOT (v_m.colecao_id IS NOT DISTINCT FROM v_p.de_colecao_id
          AND nullif(btrim(coalesce(v_m.semana, '')), '') IS NOT DISTINCT FROM v_p.de_semana
          AND nullif(btrim(coalesce(v_m.subcolecao, '')), '') IS NOT DISTINCT FROM v_de_nome) THEN
    RAISE EXCEPTION 'mural_troca_card_mudou' USING ERRCODE = 'P0001';
  END IF;
  -- o destino ainda existe? (apagar a colecao ou a subcolecao zera o id no pedido: SET NULL)
  IF v_p.para_colecao_id IS NULL OR (v_p.para_subcolecao_nome IS NOT NULL AND v_p.para_subcolecao_id IS NULL) THEN
    RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
  END IF;
  SELECT c.nome, c.mes_id, c.ano_id INTO v_cnome, v_cmes, v_cano FROM public.colecoes c WHERE c.id = v_p.para_colecao_id AND c.tenant_id = v_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
  END IF;
  IF v_p.para_subcolecao_id IS NOT NULL THEN
    SELECT s.nome INTO v_sub_nome FROM public.colecao_subcolecoes s WHERE s.id = v_p.para_subcolecao_id AND s.colecao_id = v_p.para_colecao_id AND s.tenant_id = v_tenant;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- o pedido vira 'aprovado' ANTES de mexer no card: o gatilho velho (que dispara no UPDATE do card) so olha pendentes e nao o toca
  UPDATE public.mural_pedidos_troca t
     SET status = 'aprovado', decidido_por = v_uid, decidido_por_nome = v_nome, decidido_em = now(), motivo_decisao = v_mot
   WHERE t.id = v_p.id;
  -- destino SEM lancamento (semana vazia): a peca fica sem semana e SEM data (a data do lancamento antigo nao vale mais) e nao ha aviso; com lancamento: a data do destino, ou a do card com o aviso
  v_sem := nullif(btrim(coalesce(v_p.para_semana, '')), '');
  IF v_sem IS NOT NULL THEN
    v_data := public._mural_data_lancamento(v_p.para_colecao_id, v_p.para_subcolecao_id, v_sem);
  END IF;
  UPDATE public.modelos m
     SET colecao_id = v_p.para_colecao_id, colecao = v_cnome, subcolecao = v_sub_nome, semana = v_sem,
         data_lancamento = CASE WHEN v_sem IS NULL THEN NULL ELSE coalesce(v_data, m.data_lancamento) END,
         mes_id = coalesce(m.mes_id, v_cmes), ano_id = coalesce(m.ano_id, v_cano)
   WHERE m.id = v_m.id AND m.tenant_id = v_tenant;
  -- card comprado: o produto espelho acompanha (D19); recusa de gatilho do produto sobe e desfaz a aprovacao inteira
  IF v_m.origem = 'revenda' THEN
    UPDATE public.produtos_acabados x SET colecao_id = v_p.para_colecao_id, subcolecao = v_sub_nome, semana = v_sem
     WHERE x.modelo_id = v_m.id AND x.tenant_id = v_tenant;
  ELSIF v_m.origem = 'importado' THEN
    UPDATE public.produtos_importados x SET colecao_id = v_p.para_colecao_id, subcolecao = v_sub_nome, semana = v_sem
     WHERE x.modelo_id = v_m.id AND x.tenant_id = v_tenant;
  END IF;
  PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_m.id, v_tenant, 'Troca de lancamento aprovada',
    jsonb_strip_nulls(jsonb_build_object(
      'de', jsonb_build_object('Coleção', v_p.de_colecao_nome, 'Subcoleção', v_de_nome, 'Lançamento', v_p.de_semana),
      'para', jsonb_build_object('Coleção', v_cnome, 'Subcoleção', v_sub_nome, 'Lançamento', v_sem),
      'pedido_por_nome', v_p.pedido_por_nome,
      'decidido_por_nome', v_nome,
      'mesma_pessoa', v_mesma,
      'motivo_decisao', v_mot)), false);
  RETURN jsonb_build_object('status', 'aprovado', 'aviso', CASE WHEN v_sem IS NOT NULL AND v_data IS NULL THEN 'sem_data_no_destino' ELSE NULL END);
END
$function$;


-- ======================================================================================================================================
-- 3) PRIVILEGIOS (CREATE OR REPLACE ja preserva; reafirmados): os 2 _core so por dentro; os wrappers nao sao tocados
-- ======================================================================================================================================
REVOKE EXECUTE ON FUNCTION public._mural_pedir_troca_core(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_decidir_troca_core(uuid, boolean, text) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 4) POS-CONDICOES: o texto novo, DEFINER + search_path=public, sem EXECUTE para PUBLIC, anon nem authenticated nos _core, e os wrappers intactos
-- ======================================================================================================================================
DO $pos$
DECLARE
  v_o oid;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'))) IS DISTINCT FROM 'dceb4b688c215be3dd8c57fd16829c1e'
     OR md5(pg_get_functiondef(to_regprocedure('public._mural_decidir_troca_core(uuid,boolean,text)'))) IS DISTINCT FROM '9fc6521f5244df0063448e17bd9483da' THEN
    RAISE EXCEPTION 'mural_ajustes_pos: pedir ou decidir nao ficou no texto novo' USING ERRCODE = 'P0001';
  END IF;
  FOREACH v_o IN ARRAY ARRAY[to_regprocedure('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'), to_regprocedure('public._mural_decidir_troca_core(uuid,boolean,text)')]::oid[] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'mural_ajustes_pos: funcao fora do padrao DEFINER/search_path (%)', v_o USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_o AND a.grantee = 0) THEN
      RAISE EXCEPTION 'mural_ajustes_pos: PUBLIC com EXECUTE (%)', v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_decidir_troca_core(uuid,boolean,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_decidir_troca_core(uuid,boolean,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_ajustes_pos: grants de EXECUTE errados' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
