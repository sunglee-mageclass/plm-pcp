-- CQ DO PCP (Deploy F / 71o), Expedicao desfeita (achado I4, opcao A do dono): o CQ do PCP confirmado volta SOZINHO a pendente, com as medidas guardadas.
-- A regra cobre TODA entrada do portao da Expedicao (public._cq_liberado): o que muda o CQ da Expedicao E o que muda os servicos pos-costura do CAD.
--
-- O QUE FAZ:
--   1) public.fn_rebaixa_cq_pcp() RETURNS trigger (DEFINER, search_path = public, EXECUTE fechado para PUBLIC, anon e authenticated). Uma funcao para os 5 gatilhos:
--      acha o modelo, PEGA A TRAVA pg_advisory_xact_lock(hashtextextended('cq_pcp:' || modelo, 0)) ANTES de conferir o portao (e a mesma trava do Confirmar: quem confirma o
--      CQ do PCP e quem desfaz a Expedicao se enfileiram, e o Confirmar nunca termina 'confirmado' com o portao fechado), e so entao: se o modelo tem CQ do PCP 'confirmado' e
--      nenhum CAD dele passa em _cq_liberado, grava status = 'pendente', confirmado_* = NULL, reaberto_em = now(), reaberto_por = auth.uid(), reaberto_por_nome = quem desfez
--      (ou 'Sistema'), rev = rev + 1 e DEIXA as linhas (medidas) como estao. Ordem de travas sem impasse: o Confirmar pega a trava e depois a linha e nunca trava a Expedicao;
--      este gatilho ja tem a Expedicao (quem desfaz), depois a trava, depois a linha.
--   2) Auditoria: UMA linha por rebaixamento (verbo 'editou', entidade 'CQ do PCP', descricao 'Reabriu CQ do PCP (Expedicao desfeita)', dados = {status: {de confirmado, para
--      pendente}, motivo: {de null, para 'expedicao_desfeita'}}), NAO critica: falha de auditoria aqui nao pode impedir a Expedicao de ser desfeita. O registro automatico de campo
--      so desta tabela fica calado durante a escrita (app.audit_silencio) e o valor de antes volta logo depois.
--   3) 5 gatilhos AFTER ... FOR EACH ROW, todos chamando a funcao:
--        trg_rebaixa_cq_pcp              AFTER UPDATE OF status, status_pos ON public.controle_qualidade
--        trg_rebaixa_cq_pcp_del          AFTER DELETE ON public.controle_qualidade
--        trg_rebaixa_cq_pcp_cad          AFTER DELETE ON public.cad (usa OLD.modelo_id: na cascata do CAD o gatilho de cima nao acha mais o CAD e sai sem fazer nada)
--        trg_rebaixa_cq_pcp_serv_ins     AFTER INSERT ON public.producao_terceirizados (servico novo)
--        trg_rebaixa_cq_pcp_serv_upd     AFTER UPDATE OF ativo, categoria_terceirizado_id, cad_id ON public.producao_terceirizados, com WHEN (um dos 3 mudou)
--      O de servico sao 2 porque gatilho INSERT OR UPDATE nao pode ter WHEN que leia OLD, e o Salvar dos servicos poe essas colunas no SET de todo bloco a cada vez.
--   EXCECAO REGISTRADA (decisao de quem coordena): trocar a ETAPA de um servico no CADASTRO (categorias_terceirizado.etapa, ate_costura -> pos_costura) NAO rebaixa. Sem gatilho
--   no cadastro: e acao rara de admin e um gatilho mexeria nos CQ de muitos modelos de uma vez.
--   FORA DO ESCOPO: o "Lancado" tem o mesmo furo do servico pos-costura novo; esta migration nao mexe nele.
--
-- DEPENDENCIAS: a 999900 VIVA (tabela do CQ do PCP e as 2 funcoes _core fora do texto NEUTRO) e o portao _cq_liberado e o registro _audit_acao. Outro texto de fn_rebaixa_cq_pcp, ou
-- gatilho de mesmo nome com outra definicao = recusa (nada e mudado).
-- DEPLOY: banco ANTES do site. Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. O gatilho so passa a agir com o servidor novo gravando; sem o site novo nada muda na tela.
-- TRAVAS / JANELA: CREATE OR REPLACE FUNCTION (catalogo) e 5 CREATE TRIGGER em controle_qualidade (2), cad e producao_terceirizados (2): SHARE ROW EXCLUSIVE da tabela por milissegundos
--   (bloqueia gravacao, nao leitura; a previa usa estas tabelas). lock_timeout 1500ms: 55P03/40P01 = nada mudou, rode de novo. Idempotente: gatilho que ja existe nao e recriado.
-- VOLTA (LIFO, desta para a 999900): SITE -> supabase/rollback/20261231999920_cq_pcp_rebaixa_expedicao_down.sql (FREIO: so troca o corpo da funcao por RETURN NULL, os gatilhos ficam) ->
--   20261231999910_..._down -> 20261231999900_..._down; opcional e em horario calmo: 20261231999920_..._down_drop.sql (DROP TRIGGER x5 + DROP FUNCTION) e depois o da 999900.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public.fn_rebaixa_cq_pcp()
--       DEPOIS 34aed4bbf3faa3a5d53883f14244f6d8
--       NEUTRO a781e5ec49435577d61dac26d00c3e14
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  g record;
BEGIN
  IF to_regclass('public.producao_cq_pcp') IS NULL
     OR to_regclass('public.controle_qualidade') IS NULL
     OR to_regclass('public.cad') IS NULL
     OR to_regclass('public.producao_terceirizados') IS NULL
     OR to_regclass('public.users') IS NULL
     OR to_regprocedure('public._cq_liberado(uuid)') IS NULL
     OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL
     OR to_regprocedure('public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)') IS NULL
     OR to_regprocedure('public._reabrir_cq_pcp_core(uuid,uuid,integer)') IS NULL THEN
    RAISE EXCEPTION 'cqpcp999920_dep: objeto de que a 999920 depende ausente - aplique antes a 20261231999900_cq_pcp_config_e_medidas (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  -- a 999900 tem de estar VIVA: as 2 funcoes _core no texto de ida (fora do NEUTRO do _down)
  IF md5(pg_get_functiondef(to_regprocedure('public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)'))) = 'ca945594a5d961e0743563fc0515f872'
     OR md5(pg_get_functiondef(to_regprocedure('public._reabrir_cq_pcp_core(uuid,uuid,integer)'))) = '1ff27f139ae507006f49d421659b4c54' THEN
    RAISE EXCEPTION 'cqpcp999920_dep: a 999900 esta no texto NEUTRO (_down feito) - reaplique a 20261231999900 antes (nada foi mudado)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.fn_rebaixa_cq_pcp()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_rebaixa_cq_pcp()')));
    IF v NOT IN ('34aed4bbf3faa3a5d53883f14244f6d8', 'a781e5ec49435577d61dac26d00c3e14') THEN
      RAISE EXCEPTION 'cqpcp999920_dep: public.fn_rebaixa_cq_pcp() com texto inesperado (md5 %) - outra frente mexeu; confira e gere de novo (nada foi mudado)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- gatilho de mesmo nome (na mesma tabela) so passa se for o desta migration (a mesma funcao e a mesma definicao)
  FOR g IN SELECT * FROM (VALUES
      ('trg_rebaixa_cq_pcp', 'controle_qualidade', 'AFTER UPDATE OF status, status_pos ON (public\.)?controle_qualidade FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_del', 'controle_qualidade', 'AFTER DELETE ON (public\.)?controle_qualidade FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_cad', 'cad', 'AFTER DELETE ON (public\.)?cad FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_serv_ins', 'producao_terceirizados', 'AFTER INSERT ON (public\.)?producao_terceirizados FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_serv_upd', 'producao_terceirizados', 'AFTER UPDATE OF ativo, categoria_terceirizado_id, cad_id ON (public\.)?producao_terceirizados FOR EACH ROW WHEN .*old\.ativo IS DISTINCT FROM new\.ativo.*old\.categoria_terceirizado_id IS DISTINCT FROM new\.categoria_terceirizado_id.*old\.cad_id IS DISTINCT FROM new\.cad_id.* EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$')
    ) AS t(nome, tabela, def) LOOP
    IF EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tabela) AND t.tgname = g.nome AND NOT t.tgisinternal)
       AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tabela) AND t.tgname = g.nome AND NOT t.tgisinternal
                          AND t.tgfoid = to_regprocedure('public.fn_rebaixa_cq_pcp()') AND t.tgenabled = 'O' AND pg_get_triggerdef(t.oid) ~ g.def) THEN
      RAISE EXCEPTION 'cqpcp999920_gat: o gatilho % ja existe em % com outra definicao - outra frente mexeu (nada foi mudado)', g.nome, g.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.fn_rebaixa_cq_pcp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_modelo uuid;
  v_id uuid;
  v_tenant uuid;
  v_uid uuid := auth.uid();
  v_autor text;
  v_agora timestamptz := now();
  v_sil text;
  v_n integer;
BEGIN
  -- Uma funcao para os 5 gatilhos: cada um entrega a linha de um jeito, e o que importa e o MODELO dela.
  IF TG_TABLE_NAME = 'cad' THEN
    v_modelo := OLD.modelo_id;
  ELSIF TG_TABLE_NAME = 'controle_qualidade' THEN
    IF TG_OP = 'DELETE' THEN
      SELECT c.modelo_id INTO v_modelo FROM public.cad c WHERE c.id = OLD.cad_id;
    ELSE
      -- as 2 colunas que o portao le nao mudaram: nada a conferir
      IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.status_pos IS NOT DISTINCT FROM OLD.status_pos THEN
        RETURN NULL;
      END IF;
      SELECT c.modelo_id INTO v_modelo FROM public.cad c WHERE c.id = NEW.cad_id;
    END IF;
  ELSE
    SELECT c.modelo_id INTO v_modelo FROM public.cad c WHERE c.id = NEW.cad_id;
  END IF;
  IF v_modelo IS NULL THEN
    RETURN NULL;
  END IF;

  -- A trava do modelo ANTES de conferir o portao (a mesma do Confirmar): sem ela, um Confirmar que ja passou pelo portao e ainda nao gravou nao seria visto aqui
  -- e o CQ do PCP terminaria confirmado com a Expedicao desfeita. Nao ha atalho "sem linha, volta" antes da trava, pelo mesmo motivo.
  PERFORM pg_advisory_xact_lock(hashtextextended('cq_pcp:' || v_modelo::text, 0));

  -- So o CQ do PCP CONFIRMADO rebaixa (pendente ou inexistente: nada muda e nada e registrado)
  SELECT q.id, q.tenant_id INTO v_id, v_tenant
    FROM public.producao_cq_pcp q
   WHERE q.modelo_id = v_modelo
     AND q.status = 'confirmado'
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Portao unico da Expedicao (sem copia do predicado): algum CAD do modelo ainda liberado = nada a fazer
  IF EXISTS (
    SELECT 1
      FROM public.cad cd
     WHERE cd.modelo_id = v_modelo
       AND cd.tenant_id = v_tenant
       AND public._cq_liberado(cd.id)
  ) THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(nullif(btrim(u.nome), ''), nullif(btrim(u.email), ''))
    INTO v_autor
    FROM public.users u
   WHERE u.id = v_uid;
  v_autor := coalesce(v_autor, 'Sistema');

  -- So a escrita da tabela fica sem o registro automatico de campo (o registro da acao, abaixo, o substitui); o valor de antes volta logo depois.
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'producao_cq_pcp' ELSE v_sil || ',producao_cq_pcp' END, true);

  UPDATE public.producao_cq_pcp q
     SET status = 'pendente',
         confirmado_em = NULL,
         confirmado_por = NULL,
         confirmado_por_nome = NULL,
         reaberto_em = v_agora,
         reaberto_por = v_uid,
         reaberto_por_nome = v_autor,
         rev = q.rev + 1,
         updated_at = v_agora
   WHERE q.id = v_id
     AND q.status = 'confirmado';
  GET DIAGNOSTICS v_n = ROW_COUNT;

  PERFORM set_config('app.audit_silencio', v_sil, true);

  IF v_n > 0 THEN
    -- registro NAO critico: se a Auditoria falhar, a Expedicao continua podendo ser desfeita (a falha vai para a tabela de falhas)
    PERFORM public._audit_acao(
      'editou', 'CQ do PCP', 'producao_cq_pcp', v_modelo, v_tenant, 'Reabriu CQ do PCP (Expedicao desfeita)',
      jsonb_build_object(
        'status', jsonb_build_object('de', 'confirmado', 'para', 'pendente'),
        'motivo', jsonb_build_object('de', NULL::text, 'para', 'expedicao_desfeita')
      ),
      false
    );
  END IF;
  RETURN NULL;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_rebaixa_cq_pcp() FROM PUBLIC, anon, authenticated;

-- gatilhos (so criam se ainda nao existem: a ida pode rodar 2x sem pegar a trava da tabela de novo)
DO $gat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.controle_qualidade') AND t.tgname = 'trg_rebaixa_cq_pcp' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_rebaixa_cq_pcp AFTER UPDATE OF status, status_pos ON public.controle_qualidade FOR EACH ROW EXECUTE FUNCTION public.fn_rebaixa_cq_pcp();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.controle_qualidade') AND t.tgname = 'trg_rebaixa_cq_pcp_del' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_rebaixa_cq_pcp_del AFTER DELETE ON public.controle_qualidade FOR EACH ROW EXECUTE FUNCTION public.fn_rebaixa_cq_pcp();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.cad') AND t.tgname = 'trg_rebaixa_cq_pcp_cad' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_rebaixa_cq_pcp_cad AFTER DELETE ON public.cad FOR EACH ROW EXECUTE FUNCTION public.fn_rebaixa_cq_pcp();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.producao_terceirizados') AND t.tgname = 'trg_rebaixa_cq_pcp_serv_ins' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_rebaixa_cq_pcp_serv_ins AFTER INSERT ON public.producao_terceirizados FOR EACH ROW EXECUTE FUNCTION public.fn_rebaixa_cq_pcp();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.producao_terceirizados') AND t.tgname = 'trg_rebaixa_cq_pcp_serv_upd' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER trg_rebaixa_cq_pcp_serv_upd AFTER UPDATE OF ativo, categoria_terceirizado_id, cad_id ON public.producao_terceirizados FOR EACH ROW
      WHEN (OLD.ativo IS DISTINCT FROM NEW.ativo OR OLD.categoria_terceirizado_id IS DISTINCT FROM NEW.categoria_terceirizado_id OR OLD.cad_id IS DISTINCT FROM NEW.cad_id)
      EXECUTE FUNCTION public.fn_rebaixa_cq_pcp();
  END IF;
END
$gat$;

DO $pos$
DECLARE
  g record;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_rebaixa_cq_pcp()'))) IS DISTINCT FROM '34aed4bbf3faa3a5d53883f14244f6d8' THEN
    RAISE EXCEPTION 'cqpcp999920_pos: public.fn_rebaixa_cq_pcp() nao ficou no DEPOIS esperado' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.fn_rebaixa_cq_pcp()') AND p.prosecdef AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'trigger'::regtype)
     OR has_function_privilege('anon', 'public.fn_rebaixa_cq_pcp()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.fn_rebaixa_cq_pcp()', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = to_regprocedure('public.fn_rebaixa_cq_pcp()') AND a.grantee = 0) THEN
    RAISE EXCEPTION 'cqpcp999920_pos: public.fn_rebaixa_cq_pcp() fora do padrao (DEFINER, search_path = public, EXECUTE fechado para PUBLIC, anon e authenticated)' USING ERRCODE = 'P0001';
  END IF;
  FOR g IN SELECT * FROM (VALUES
      ('trg_rebaixa_cq_pcp', 'controle_qualidade', 'AFTER UPDATE OF status, status_pos ON (public\.)?controle_qualidade FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_del', 'controle_qualidade', 'AFTER DELETE ON (public\.)?controle_qualidade FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_cad', 'cad', 'AFTER DELETE ON (public\.)?cad FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_serv_ins', 'producao_terceirizados', 'AFTER INSERT ON (public\.)?producao_terceirizados FOR EACH ROW EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$'),
      ('trg_rebaixa_cq_pcp_serv_upd', 'producao_terceirizados', 'AFTER UPDATE OF ativo, categoria_terceirizado_id, cad_id ON (public\.)?producao_terceirizados FOR EACH ROW WHEN .*old\.ativo IS DISTINCT FROM new\.ativo.*old\.categoria_terceirizado_id IS DISTINCT FROM new\.categoria_terceirizado_id.*old\.cad_id IS DISTINCT FROM new\.cad_id.* EXECUTE FUNCTION (public\.)?fn_rebaixa_cq_pcp\(\)$')
    ) AS t(nome, tabela, def) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = to_regclass('public.' || g.tabela) AND t.tgname = g.nome AND NOT t.tgisinternal
                      AND t.tgfoid = to_regprocedure('public.fn_rebaixa_cq_pcp()') AND t.tgenabled = 'O' AND pg_get_triggerdef(t.oid) ~ g.def) THEN
      RAISE EXCEPTION 'cqpcp999920_pos: o gatilho % de % nao ficou como esperado', g.nome, g.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- exatamente 5 gatilhos usam a funcao e nenhum esta no cadastro de servicos (excecao registrada)
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_rebaixa_cq_pcp()') AND NOT t.tgisinternal) <> 5
     OR EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgfoid = to_regprocedure('public.fn_rebaixa_cq_pcp()') AND t.tgrelid = to_regclass('public.categorias_terceirizado')) THEN
    RAISE EXCEPTION 'cqpcp999920_pos: a funcao nao tem exatamente os 5 gatilhos esperados' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
