-- Inverso de supabase/migrations/20261231980000_mural_troca_ajustes_dono.sql (Mural: ajustes do dono na troca de lancamento).
-- O que faz: devolve EXATAMENTE o texto da 960000 das 2 funcoes que a 980000 trocou (_mural_pedir_troca_core e _mural_decidir_troca_core; o md5 de cada uma volta ao DEPOIS da 960000: c6a1078938ee8d72b220768fff51130b e
--   6274e4e91a4f51dd29cc20cac4849d66). Volta, portanto: a peca lacrada bloqueia de novo, so a marca de lancada bloqueia (a data real sozinha nao), o motivo do pedido volta a ser opcional e o lancamento do destino volta a ser
--   obrigatorio. NAO ha texto neutro: a 960000 segue funcionando. Os wrappers, a tabela, os pedidos, os gatilhos e a 970000 nao sao tocados.
--   ATENCAO ao dado: pedido pendente com destino "sem lancamento" (para_semana NULL), feito com a 980000 viva, NAO e apagado nem corrigido; com o texto da 960000 a aprovacao dele grava semana NULL no card, MANTEM a data de
--   lancamento antiga do card e devolve o aviso 'sem_data_no_destino'. Antes de voltar, recuse ou cancele os pedidos pendentes sem lancamento (a tela os mostra).
-- Guarda: so roda sobre o texto da 980000 (ou sobre o proprio texto da 960000, idempotente); recusa se outra frente mexeu no texto ou se as funcoes estao neutras/ausentes (a 960000 nao esta viva).
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- Ordem (LIFO): SITE primeiro (a tela nova manda sem lancamento e motivo), depois ESTE arquivo, depois o inverso da 970000, o da 960000, o da 950000 (se viva) e por ultimo o da 940000. Com esta migration viva o _down da 960000 RECUSA.
-- Site novo + banco voltado: pedido sem lancamento = 'mural_troca_destino_invalido' (a tela avisa).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'c6a1078938ee8d72b220768fff51130b', 'dceb4b688c215be3dd8c57fd16829c1e'),
      ('public._mural_decidir_troca_core(uuid,boolean,text)', '6274e4e91a4f51dd29cc20cac4849d66', '9fc6521f5244df0063448e17bd9483da')
    ) AS f(sig, antes, depois)
  LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'mural_ajustes_down: % ausente - a 960000 nao esta aplicada', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'mural_ajustes_down: % com texto inesperado (md5 %) - neutra, ou outra frente mexeu; desfaca-a antes', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- (1) o texto da 960000 (byte a byte), pedir e decidir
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
  IF coalesce(v_m.lacrado, false) THEN
    RAISE EXCEPTION 'mural_troca_lacrado' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_m.lancado, false) THEN
    RAISE EXCEPTION 'mural_troca_lancado' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM public.integracao_produtos i WHERE i.modelo_id = v_m.id AND i.tenant_id = v_tenant AND i.estado IN ('integravel', 'integrado')) THEN
    RAISE EXCEPTION 'mural_troca_integracao' USING ERRCODE = 'P0001';
  END IF;
  -- destino: colecao da loja, subcolecao dessa colecao (se veio), lancamento = o numero (inteiro positivo, como nas vagas)
  IF NOT v_col_ok OR (_para_subcolecao_id IS NOT NULL AND NOT v_sub_ok) OR v_sem IS NULL OR v_sem !~ '^[1-9][0-9]{0,8}$' THEN
    RAISE EXCEPTION 'mural_troca_destino_invalido' USING ERRCODE = 'P0001';
  END IF;
  v_de_sem := nullif(btrim(coalesce(v_m.semana, '')), '');
  v_de_sub := nullif(btrim(coalesce(v_m.subcolecao, '')), '');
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
  IF coalesce(v_m.lacrado, false) THEN
    RAISE EXCEPTION 'mural_troca_lacrado' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce(v_m.lancado, false) THEN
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
  v_data := public._mural_data_lancamento(v_p.para_colecao_id, v_p.para_subcolecao_id, v_p.para_semana);
  UPDATE public.modelos m
     SET colecao_id = v_p.para_colecao_id, colecao = v_cnome, subcolecao = v_sub_nome, semana = v_p.para_semana,
         data_lancamento = coalesce(v_data, m.data_lancamento), mes_id = coalesce(m.mes_id, v_cmes), ano_id = coalesce(m.ano_id, v_cano)
   WHERE m.id = v_m.id AND m.tenant_id = v_tenant;
  -- card comprado: o produto espelho acompanha (D19); recusa de gatilho do produto sobe e desfaz a aprovacao inteira
  IF v_m.origem = 'revenda' THEN
    UPDATE public.produtos_acabados x SET colecao_id = v_p.para_colecao_id, subcolecao = v_sub_nome, semana = v_p.para_semana
     WHERE x.modelo_id = v_m.id AND x.tenant_id = v_tenant;
  ELSIF v_m.origem = 'importado' THEN
    UPDATE public.produtos_importados x SET colecao_id = v_p.para_colecao_id, subcolecao = v_sub_nome, semana = v_p.para_semana
     WHERE x.modelo_id = v_m.id AND x.tenant_id = v_tenant;
  END IF;
  PERFORM public._audit_acao('editou', 'Mural', 'mural_pedidos_troca', v_m.id, v_tenant, 'Troca de lancamento aprovada',
    jsonb_strip_nulls(jsonb_build_object(
      'de', jsonb_build_object('Coleção', v_p.de_colecao_nome, 'Subcoleção', v_de_nome, 'Lançamento', v_p.de_semana),
      'para', jsonb_build_object('Coleção', v_cnome, 'Subcoleção', v_sub_nome, 'Lançamento', v_p.para_semana),
      'pedido_por_nome', v_p.pedido_por_nome,
      'decidido_por_nome', v_nome,
      'mesma_pessoa', v_mesma,
      'motivo_decisao', v_mot)), false);
  RETURN jsonb_build_object('status', 'aprovado', 'aviso', CASE WHEN v_data IS NULL THEN 'sem_data_no_destino' ELSE NULL END);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._mural_pedir_troca_core(uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._mural_decidir_troca_core(uuid, boolean, text) FROM PUBLIC, anon, authenticated;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)'))) IS DISTINCT FROM 'c6a1078938ee8d72b220768fff51130b'
     OR md5(pg_get_functiondef(to_regprocedure('public._mural_decidir_troca_core(uuid,boolean,text)'))) IS DISTINCT FROM '6274e4e91a4f51dd29cc20cac4849d66' THEN
    RAISE EXCEPTION 'mural_ajustes_down: pos-condicao falhou (o texto da 960000 nao voltou)' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_pedir_troca_core(uuid,uuid,uuid,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._mural_decidir_troca_core(uuid,boolean,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._mural_decidir_troca_core(uuid,boolean,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.mural_pedir_troca(uuid,uuid,uuid,text,text)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.mural_decidir_troca(uuid,boolean,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mural_ajustes_down: pos-condicao falhou na ACL' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
