-- Auditoria global (Deploy B, Task 3, parte 1 de 2): os GATILHOS do fn_audit nas tabelas que ate hoje gravavam sem deixar registro (desenho 4.3 + D6) + os gatilhos PROPRIOS dos itens da OC de tecido e da
-- exclusao das OCs (rodada 2). SO acrescenta: 46 gatilhos do fn_audit, 2 funcoes de gatilho NOVAS (fn_audit_oc_tecido_item, fn_audit_oc_excluida) e os gatilhos delas; nenhuma funcao existente e trocada
-- (a 640000 troca as de acao) e nenhuma tabela muda. Plano: docs/superpowers/plans/2026-12-18-auditoria-global.md (Task 3); relatorio: .superpowers/sdd/2026-12-18-auditoria-global/task-3-report.md.
--   Regra da casa (D6): a escrita NO LUGAR (insert/update/delete de uma linha) = GATILHO; a que APAGA E REGRAVA tudo = SECAO (1 registro gravado pela funcao, na 640000).
--   39 tabelas, 46 gatilhos `AFTER ... FOR EACH ROW EXECUTE FUNCTION fn_audit()` (+ os gatilhos proprios, abaixo):
--     simples (INSERT, UPDATE e DELETE; nome audit_<tabela>):
--       papeis, cores, cores_apelido, categorias_produto, categorias_tecido, categorias_aviamento, categorias_fornecedor, categorias_terceirizado, subcategorias1_produto, subcategorias2_produto, subcategorias_tecido, subcategorias_aviamento, tipos_insumo, tipos_colaborador, variantes_tecido, variantes_aviamento, ocs_etiqueta, ocs_p_acabado, ocs_importado, grupos_produto, linhas, materiais_aviamento, etiquetas, variantes_etiqueta, enderecamento_tecido, destinos_saida, modelo_observacoes, modelo_variante_fotos, armarios, colecao_subcolecoes, colecao_mixes, otb_simulacoes
--     divididos em 2 (INSERT/DELETE sem filtro + UPDATE `audit_<tabela>_upd` com WHEN, porque o WHEN de um gatilho de varios eventos nao pode citar OLD; o UPDATE so grava quando muda algo que NAO e carimbo,
--     contador ou espelho):
--       colecoes (otb_rev soma 1 em todo UPDATE, inclusive o `set id = id` do Plan. Tecido), ocs_p_acabado_itens e ocs_importado_itens (a `ordem` e empurrada +1000000 e renumerada em todo Salvar da OC),
--       produtos_acabados e produtos_importados (nome/REF/categorias/linha e o vinculo modelo_id sao espelho do card: o registro sai UMA vez, no card; produto SEM card, antes e depois, grava tudo).
--   ITENS DA OC DE TECIDO (ocs_tecido_itens, rodada 2): gatilho `audit_ocs_tecido_itens` (AFTER INSERT/UPDATE/DELETE por linha) da funcao NOVA public.fn_audit_oc_tecido_item(), e nao do fn_audit, porque a linha do item
--   NAO tem tenant_id (o fn_audit gravaria o registro sem loja e ninguem o veria) e o fn_audit nao sabe pular a cascata (apagar a OC ou o rolo apagaria um registro por item). A funcao acha a loja pela OC-mae, grava pela
--   _audit_acao (mesmo autor/origem/verbo) e: pula o item cuja OC-mae sumiu (cascata); pula INSERT/DELETE de item de ROLO (o cabecalho do rolo ja tem o criou/excluiu) e o UPDATE do item de rolo feito no mesmo instante
--   da criacao dele; no UPDATE grava so o de->para do que mudou (created_at nao conta); nunca e critica (falha vai para audit_falhas). Quem grava o proprio registro (o Salvar da OC, na 640000) a cala por
--   app.audit_silencio: o WHEN do gatilho nem chama a funcao. Cobre o que mexe nos itens FORA do Salvar: o CQ gravado direto pelo navegador, os rolos (ajustar/cancelar/reabrir), a resolucao de alerta, a reposicao de
--   troca e o _cq_rolos.
--   EXCLUSAO DAS OCs (rodada 2, revisao I4): gatilho BEFORE DELETE (`audit_ocs_<tipo>_del_itens`) nos cabecalhos ocs_tecido, ocs_aviamento e ocs_etiqueta, da funcao NOVA public.fn_audit_oc_excluida(): tira a foto dos itens
--   ANTES de a cascata apaga-los e grava 1 registro `excluiu` com a ficha (material - cor, quantidade, preco; a funcao da 640000 `_audit_oc_itens_excluida`). Sempre RETURN OLD: nunca cancela a exclusao. Rolo fica de fora.
--   NAO entram (evidencia no relatorio): ocs_aviamento_itens e ocs_etiqueta_itens (a linha nao tem tenant_id e nada mexe nela fora do Salvar da OC: o registro de itens vem da 640000) - ficam SEGURADAS;
--   user_permissions (apaga e regrava = secao da 640000, `set_user_permissions`). papel_permissoes ENTRA (revisao I1): `salvar_papel` e `excluir_papel` a calam e gravam o proprio registro; a API direta grava 1 linha por pagina.
--   Loja nova (_seed_tenant_defaults) passa a gerar 1 registro `criou` por categoria/tipo semeado; reset de loja nao grava (session_replication_role = replica).
-- ACCEPTED-MD5 (md5 do pg_get_functiondef; funcoes NOVAS, sem ANTES):
--   fn_audit_oc_tecido_item()  DEPOIS e2ef43f575cb316e75614a18b13fd4f9
--   fn_audit_oc_excluida()     DEPOIS 36c2884668ed231603346a80cf476408
--   fn_audit_papel_permissao() DEPOIS 332b8f8ac09c9e5b509e48d9111b1d3a
-- Guarda: a 620000 esta viva (fn_audit no texto dela, md5 2b907aa7457ce5b39c94fa80b5f56ce1, e a _audit_acao, _audit_verbo e _audit_ficha existem); todas as tabelas existem; gatilho de mesmo nome com OUTRA funcao, OUTROS eventos, outro
-- momento ou outro filtro (a DEFINICAO inteira: eventos, AFTER por linha, WHEN e a lista de chaves dele) = P0001 `audg630_conflito`; uma das 2 funcoes novas ja existindo com texto desconhecido = P0001
-- `audg630_texto` (NADA muda). Idempotente: reaplicar nao cria nada de novo. CREATE TRIGGER toma SHARE ROW EXCLUSIVE em cada tabela por um instante (escrita espera): HORARIO CALMO; lock_timeout 1500ms (55P03 = nada mudou, rode de novo).
-- ORDEM: depois da 620000 e ANTES da 640000. VOLTA (LIFO): 640000_down -> (opcional) 630000_down_drop -> 620000_down. O _down desta e so GUARDA (os gatilhos ficam inertes com o fn_audit antigo: ele aceita qualquer tabela).
-- Aplicar FORA de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Volta: supabase/rollback/20261231630000_auditoria_gatilhos_down.sql (guarda) e _down_drop.sql (apaga os gatilhos).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
  v_def text;
  v_tipo int;
BEGIN
  IF to_regprocedure('public.fn_audit()') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL
     OR to_regprocedure('public._audit_verbo(text,text,jsonb)') IS NULL OR to_regprocedure('public._audit_ficha(jsonb)') IS NULL OR to_regclass('public.audit_falhas') IS NULL THEN
    RAISE EXCEPTION 'audg630_620: fn_audit/_audit_acao/_audit_verbo/_audit_ficha/audit_falhas ausentes - aplique a 20261231610000 e a 20261231620000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_audit()')));
  IF v <> '2b907aa7457ce5b39c94fa80b5f56ce1' THEN
    RAISE EXCEPTION 'audg630_620: fn_audit fora do texto da 20261231620000 (md5 %) - aplique a 620000 antes; nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_audit_oc_tecido_item()', 'e2ef43f575cb316e75614a18b13fd4f9'),
      ('public.fn_audit_oc_excluida()', '36c2884668ed231603346a80cf476408'),
      ('public.fn_audit_papel_permissao()', '332b8f8ac09c9e5b509e48d9111b1d3a')
    ) AS x(sig, depois) LOOP
    IF to_regprocedure(r.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.depois THEN
      RAISE EXCEPTION 'audg630_texto: % ja existe com texto desconhecido - nada foi mudado', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('papeis'),
      ('cores'),
      ('cores_apelido'),
      ('categorias_produto'),
      ('categorias_tecido'),
      ('categorias_aviamento'),
      ('categorias_fornecedor'),
      ('categorias_terceirizado'),
      ('subcategorias1_produto'),
      ('subcategorias2_produto'),
      ('subcategorias_tecido'),
      ('subcategorias_aviamento'),
      ('tipos_insumo'),
      ('tipos_colaborador'),
      ('variantes_tecido'),
      ('variantes_aviamento'),
      ('ocs_etiqueta'),
      ('ocs_p_acabado'),
      ('ocs_importado'),
      ('grupos_produto'),
      ('linhas'),
      ('materiais_aviamento'),
      ('etiquetas'),
      ('variantes_etiqueta'),
      ('enderecamento_tecido'),
      ('destinos_saida'),
      ('modelo_observacoes'),
      ('modelo_variante_fotos'),
      ('armarios'),
      ('colecao_subcolecoes'),
      ('colecao_mixes'),
      ('otb_simulacoes'),
      ('colecoes'),
      ('ocs_p_acabado_itens'),
      ('ocs_importado_itens'),
      ('produtos_acabados'),
      ('produtos_importados'),
      ('modelo_etiquetas'),
      ('mix_padroes')
      , ('ocs_tecido'), ('ocs_tecido_itens'), ('ocs_aviamento'), ('ocs_etiqueta'), ('papel_permissoes')
    ) AS x(tabela) LOOP
    IF to_regclass('public.' || r.tabela) IS NULL THEN
      RAISE EXCEPTION 'audg630_tabela: public.% nao existe - nada foi mudado', r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('etiquetas', 'audit_etiquetas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_etiqueta', 'audit_variantes_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('enderecamento_tecido', 'audit_enderecamento_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('destinos_saida', 'audit_destinos_saida', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_observacoes', 'audit_modelo_observacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_variante_fotos', 'audit_modelo_variante_fotos', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('armarios', 'audit_armarios', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_subcolecoes', 'audit_colecao_subcolecoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_mixes', 'audit_colecao_mixes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('otb_simulacoes', 'audit_otb_simulacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{otb_rev,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('modelo_etiquetas', 'audit_modelo_etiquetas', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('modelo_etiquetas', 'audit_modelo_etiquetas_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{custo_previsto,updated_at,created_at,rev,plan_rev}', false),
      ('mix_padroes', 'audit_mix_padroes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('mix_padroes', 'audit_mix_padroes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{updated_at,created_at,rev,plan_rev}''::text[])', 16, '{updated_at,created_at,rev,plan_rev}', false)
    ) AS x(tabela, nome, eventos, quando, mascara, frag, espelho) LOOP
    SELECT t.tgfoid::regprocedure::text, t.tgtype, pg_get_triggerdef(t.oid) INTO v, v_tipo, v_def FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome;
    -- a definicao INTEIRA: funcao, por linha + AFTER (tgtype & 3 = 1), os eventos (& 28), WHEN ou nao e, tendo, a lista de chaves (e `modelo_id IS NULL` nos espelhos)
    IF FOUND AND (v <> 'fn_audit()' OR (v_tipo & 3) <> 1 OR (v_tipo & 28) <> r.mascara OR (r.quando IS NULL) <> (v_def NOT LIKE '% WHEN (%')
                  OR (r.quando IS NOT NULL AND (v_def NOT LIKE '%IS DISTINCT FROM%' OR v_def NOT LIKE '%' || r.frag || '%' OR (r.espelho AND v_def NOT LIKE '%modelo_id IS NULL%')))) THEN
      RAISE EXCEPTION 'audg630_conflito: ja existe o gatilho % em public.% com outra funcao, outros eventos ou outro filtro (%) - nada foi mudado', r.nome, r.tabela, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT t.tgfoid::regprocedure::text, t.tgtype, pg_get_triggerdef(t.oid) INTO v, v_tipo, v_def FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgrelid = 'public.ocs_tecido_itens'::regclass AND t.tgname = 'audit_ocs_tecido_itens';
  IF FOUND AND (v <> 'fn_audit_oc_tecido_item()' OR (v_tipo & 3) <> 1 OR (v_tipo & 28) <> 28 OR v_def NOT LIKE '%app.audit_silencio%') THEN
    RAISE EXCEPTION 'audg630_conflito: ja existe o gatilho audit_ocs_tecido_itens em public.ocs_tecido_itens com outra funcao, eventos ou filtro (%) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  SELECT t.tgfoid::regprocedure::text, t.tgtype, pg_get_triggerdef(t.oid) INTO v, v_tipo, v_def FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgrelid = 'public.papel_permissoes'::regclass AND t.tgname = 'audit_papel_permissoes';
  IF FOUND AND (v <> 'fn_audit_papel_permissao()' OR (v_tipo & 3) <> 1 OR (v_tipo & 28) <> 28 OR v_def NOT LIKE '%app.audit_silencio%') THEN
    RAISE EXCEPTION 'audg630_conflito: ja existe o gatilho audit_papel_permissoes em public.papel_permissoes com outra funcao, eventos ou filtro (%) - nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('ocs_tecido', 'audit_ocs_tecido_del_itens'), ('ocs_aviamento', 'audit_ocs_aviamento_del_itens'), ('ocs_etiqueta', 'audit_ocs_etiqueta_del_itens')
    ) AS x(tabela, nome) LOOP
    SELECT t.tgfoid::regprocedure::text, t.tgtype, pg_get_triggerdef(t.oid) INTO v, v_tipo, v_def FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome;
    IF FOUND AND (v <> 'fn_audit_oc_excluida()' OR (v_tipo & 3) <> 3 OR (v_tipo & 28) <> 8 OR v_def LIKE '% WHEN (%') THEN
      RAISE EXCEPTION 'audg630_conflito: ja existe o gatilho % em public.% com outra funcao, eventos ou WHEN (%) - nada foi mudado', r.nome, r.tabela, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- as 3 funcoes de gatilho NOVAS (CREATE OR REPLACE com o mesmo texto = idempotente). Fechadas para quem faz login, como o fn_audit: so o gatilho as chama.
CREATE OR REPLACE FUNCTION public.fn_audit_oc_tecido_item()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_row jsonb;
  v_old jsonb;
  v_dados jsonb;
  v_acao text;
  v_verbo text;
  v_tenant uuid;
  v_num text;
  v_cod text;
  v_is_rolo boolean;
  v_nome text;
  v_rot text;
  v_desc text;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- O registro dos itens da OC de TECIDO mexidos FORA do Salvar da OC: o CQ gravado direto pelo navegador, os rolos (ajustar, cancelar, reabrir), a resolucao de alerta, a reposicao de troca e o CQ dos
  -- rolos que vai junto no Salvar (_cq_rolos). O fn_audit nao serve aqui: a linha do item NAO tem tenant_id (ele gravaria o registro sem loja e ninguem o veria) e ele nao sabe pular a cascata (apagar a OC
  -- ou o rolo apagaria cada item junto). Esta funcao acha a loja pela OC-mae e grava pela _audit_acao (o mesmo autor, origem e verbo de todas as outras acoes). Nao critica: se o registro falhar, a gravacao
  -- do item segue e a falha vai para audit_falhas.
  -- O Salvar da OC (640000) grava o proprio registro de secao e cala esta tabela por app.audit_silencio: o WHEN do gatilho nem chama a funcao.
  IF TG_OP = 'DELETE' THEN
    v_row := to_jsonb(OLD);
    v_acao := 'excluir';
  ELSIF TG_OP = 'UPDATE' THEN
    v_row := to_jsonb(NEW);
    v_old := to_jsonb(OLD);
    v_acao := 'editar';
  ELSE
    v_row := to_jsonb(NEW);
    v_acao := 'criar';
  END IF;

  -- UPDATE: so o que mudou de verdade (o carimbo de criacao nao conta); nada mudou = nenhum registro
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(e.key, jsonb_build_object('de', v_old -> e.key, 'para', e.value))
      INTO v_dados
      FROM jsonb_each(v_row) AS e(key, value)
     WHERE (v_old -> e.key) IS DISTINCT FROM e.value
       AND e.key <> 'created_at';
    IF v_dados IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;

  -- a OC-mae (loja, numero, se e rolo). Sem ela (a cascata de apagar a OC, o rolo ou a loja) o registro do cabecalho ja diz tudo: nao grava
  SELECT o.tenant_id, o.numero_pedido, o.rolo_codigo, coalesce(o.is_rolo, false)
    INTO v_tenant, v_num, v_cod, v_is_rolo
    FROM public.ocs_tecido o
   WHERE o.id = nullif(v_row ->> 'oc_tecido_id', '')::uuid;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- o item de um ROLO nasce e morre com o cabecalho do rolo (que tem o proprio criou/excluiu): INSERT e DELETE do item nao gravam. O UPDATE grava, menos o do CQ planejado que a criacao do rolo faz
  -- no MESMO instante (created_at do item = o inicio desta transacao): faz parte do criou.
  IF v_is_rolo THEN
    IF TG_OP <> 'UPDATE' THEN
      RETURN NULL;
    END IF;
    IF OLD.created_at = now() THEN
      RETURN NULL;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_dados := public._audit_ficha(v_row);
  END IF;
  v_verbo := public._audit_verbo(TG_TABLE_NAME, v_acao, v_dados);

  -- "<numero da OC ou codigo do rolo> - <material - cor>" (o mesmo nome do registro de secao; sem preco, nunca)
  -- Os nomes so vem de cadastro DA LOJA da OC (v_tenant, a da OC-mae): id de outra loja vira o rotulo fixo "(cadastro nao encontrado)", nunca o nome dela. Cadastro global (loja nula) continua valendo.
  SELECT btrim(coalesce(CASE WHEN nullif(v_row ->> 'artigo_id', '') IS NOT NULL AND a.id IS NULL THEN '(cadastro não encontrado)' ELSE a.nome END, '') || CASE WHEN x.cor <> '' THEN ' - ' || x.cor ELSE '' END)
    INTO v_nome
    FROM (SELECT 1) AS s
    LEFT JOIN public.artigos a ON a.id = nullif(v_row ->> 'artigo_id', '')::uuid AND coalesce(a.tenant_id, v_tenant) = v_tenant
    LEFT JOIN public.variantes_tecido vt ON vt.id = nullif(v_row ->> 'variante_tecido_id', '')::uuid AND coalesce(vt.tenant_id, v_tenant) = v_tenant
    LEFT JOIN public.cores c ON c.id = vt.cor_id AND coalesce(c.tenant_id, v_tenant) = v_tenant
    LEFT JOIN public.cores_apelido ca ON ca.id = vt.cor_apelido_id AND coalesce(ca.tenant_id, v_tenant) = v_tenant
    CROSS JOIN LATERAL (SELECT btrim(CASE WHEN nullif(v_row ->> 'variante_tecido_id', '') IS NOT NULL AND vt.id IS NULL THEN '(cadastro não encontrado)' WHEN vt.cor_id IS NOT NULL AND c.id IS NULL THEN '(cadastro não encontrado)' ELSE coalesce(c.nome, vt.nome_variante, '') END || CASE WHEN vt.cor_apelido_id IS NOT NULL AND ca.id IS NULL THEN ' ' || '(cadastro não encontrado)' ELSE coalesce(' (' || ca.nome || ')', '') END) AS cor) x;
  v_rot := array_to_string(ARRAY[nullif(coalesce(nullif(v_num, ''), v_cod, ''), ''), nullif(v_nome, '')], ' - ');
  v_desc := CASE v_verbo WHEN 'criou' THEN 'Criou' WHEN 'excluiu' THEN 'Excluiu' ELSE 'Editou' END
            || ' Item da OC de Tecido' || CASE WHEN coalesce(v_rot, '') <> '' THEN ' "' || v_rot || '"' ELSE '' END;

  PERFORM public._audit_acao(v_verbo, 'Item da OC de Tecido', TG_TABLE_NAME, nullif(v_row ->> 'id', '')::uuid, v_tenant, v_desc, v_dados, false);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Auditoria NUNCA quebra a operacao de negocio (aqui nao e critica): a falha fica em audit_falhas
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id, tenant_id)
    VALUES (TG_TABLE_NAME, TG_OP, v_sqlstate, left(v_msg, 500), auth.uid(), v_tenant);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_audit_oc_excluida()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tipo text;
  v_msg text;
  v_sqlstate text;
BEGIN
  -- BEFORE DELETE no cabecalho das OCs de tecido, aviamento e insumo: tira a foto dos itens ANTES de a cascata apaga-los e grava 1 registro (a auxiliar da 640000). RETURN OLD sempre: este gatilho
  -- NUNCA cancela nem atrasa a exclusao (a auditoria nao e critica aqui). O rolo (OC de tecido com is_rolo) fica de fora: o cabecalho dele ja tem o criou/excluiu e o item dele nao tem ficha propria.
  v_tipo := CASE TG_TABLE_NAME WHEN 'ocs_tecido' THEN 'tecido' WHEN 'ocs_aviamento' THEN 'aviamento' WHEN 'ocs_etiqueta' THEN 'insumo' ELSE NULL END;
  IF v_tipo IS NULL THEN
    RETURN OLD;
  END IF;
  IF v_tipo = 'tecido' THEN
    IF coalesce(OLD.is_rolo, false) THEN
      RETURN OLD;
    END IF;
  END IF;
  IF to_regprocedure('public._audit_oc_itens_excluida(text,uuid)') IS NOT NULL THEN
    PERFORM public._audit_oc_itens_excluida(v_tipo, OLD.id);
  END IF;
  RETURN OLD;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
  BEGIN
    INSERT INTO public.audit_falhas (tabela, operacao, sqlstate, mensagem, user_id)
    VALUES (TG_TABLE_NAME, 'EXCLUIDA', v_sqlstate, left(v_msg, 500), auth.uid());
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN OLD;
END
$function$;

CREATE OR REPLACE FUNCTION public.fn_audit_papel_permissao()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_papel_id uuid;
  v_tenant uuid;
  v_pagina text;
  v_de text;
  v_para text;
  v_verbo text;
  v_nome text;
  v_desc text;
BEGIN
  -- Gravacao DIRETA em papel_permissoes (fora de salvar_papel/excluir_papel, que a calam por app.audit_silencio): diz qual papel, qual pagina e o nivel de -> para.
  -- CRITICA (true em _audit_acao): permissao sem auditoria falha e cancela a gravacao.
  IF TG_OP = 'INSERT' THEN
    v_papel_id := NEW.papel_id;
    v_tenant := NEW.tenant_id;
    v_pagina := NEW.pagina;
    v_de := 'sem acesso';
    v_para := CASE WHEN NEW.pode_ver AND NEW.pode_editar THEN 'ver e editar' WHEN NEW.pode_editar THEN 'editar' WHEN NEW.pode_ver THEN 'ver' ELSE 'sem acesso' END;
    v_verbo := 'criou';
  ELSIF TG_OP = 'DELETE' THEN
    v_papel_id := OLD.papel_id;
    v_tenant := OLD.tenant_id;
    v_pagina := OLD.pagina;
    v_de := CASE WHEN OLD.pode_ver AND OLD.pode_editar THEN 'ver e editar' WHEN OLD.pode_editar THEN 'editar' WHEN OLD.pode_ver THEN 'ver' ELSE 'sem acesso' END;
    v_para := 'sem acesso';
    v_verbo := 'excluiu';
  ELSE
    v_papel_id := NEW.papel_id;
    v_tenant := NEW.tenant_id;
    v_pagina := NEW.pagina;
    v_de := CASE WHEN OLD.pode_ver AND OLD.pode_editar THEN 'ver e editar' WHEN OLD.pode_editar THEN 'editar' WHEN OLD.pode_ver THEN 'ver' ELSE 'sem acesso' END;
    v_para := CASE WHEN NEW.pode_ver AND NEW.pode_editar THEN 'ver e editar' WHEN NEW.pode_editar THEN 'editar' WHEN NEW.pode_ver THEN 'ver' ELSE 'sem acesso' END;
    IF v_de = v_para AND OLD.pagina IS NOT DISTINCT FROM NEW.pagina THEN
      RETURN NULL;
    END IF;
    v_verbo := 'editou';
  END IF;
  SELECT p.nome INTO v_nome FROM public.papeis p WHERE p.id = v_papel_id AND p.tenant_id = v_tenant;
  v_desc := CASE v_verbo WHEN 'criou' THEN 'Incluiu' WHEN 'excluiu' THEN 'Removeu' ELSE 'Alterou' END
            || ' permissão "' || coalesce(v_pagina, '?') || '" do papel "' || coalesce(v_nome, '(cadastro não encontrado)') || '"';
  PERFORM public._audit_acao(v_verbo, 'Permissões do Papel', 'papel_permissoes', v_papel_id, v_tenant, v_desc,
    jsonb_build_object(coalesce(v_pagina, '?'), jsonb_build_object('de', v_de, 'para', v_para)), true);
  RETURN NULL;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_audit_oc_tecido_item() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_audit_oc_excluida() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.fn_audit_papel_permissao() FROM PUBLIC, anon, authenticated;

DO $cria$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('etiquetas', 'audit_etiquetas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_etiqueta', 'audit_variantes_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('enderecamento_tecido', 'audit_enderecamento_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('destinos_saida', 'audit_destinos_saida', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_observacoes', 'audit_modelo_observacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_variante_fotos', 'audit_modelo_variante_fotos', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('armarios', 'audit_armarios', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_subcolecoes', 'audit_colecao_subcolecoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_mixes', 'audit_colecao_mixes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('otb_simulacoes', 'audit_otb_simulacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{otb_rev,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('modelo_etiquetas', 'audit_modelo_etiquetas', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('modelo_etiquetas', 'audit_modelo_etiquetas_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{custo_previsto,updated_at,created_at,rev,plan_rev}', false),
      ('mix_padroes', 'audit_mix_padroes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('mix_padroes', 'audit_mix_padroes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{updated_at,created_at,rev,plan_rev}''::text[])', 16, '{updated_at,created_at,rev,plan_rev}', false)
    ) AS x(tabela, nome, eventos, quando, mascara, frag, espelho) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome) THEN
      EXECUTE format('CREATE TRIGGER %I %s ON public.%I FOR EACH ROW%s EXECUTE FUNCTION public.fn_audit()',
                     r.nome, r.eventos, r.tabela, CASE WHEN r.quando IS NULL THEN '' ELSE ' WHEN (' || r.quando || ')' END);
    END IF;
  END LOOP;
  -- os itens da OC de tecido: a funcao propria, calada pela chave app.audit_silencio ja no WHEN (o Salvar da OC grava o proprio registro)
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = 'public.ocs_tecido_itens'::regclass AND t.tgname = 'audit_ocs_tecido_itens') THEN
    CREATE TRIGGER audit_ocs_tecido_itens AFTER INSERT OR UPDATE OR DELETE ON public.ocs_tecido_itens FOR EACH ROW
      WHEN (NOT ('ocs_tecido_itens' = ANY (string_to_array(replace(coalesce(current_setting('app.audit_silencio', true), ''), ' ', ''), ',')))) EXECUTE FUNCTION public.fn_audit_oc_tecido_item();
  END IF;
  -- papel_permissoes direto pela API (R2-M7): a funcao propria diz papel e pagina, calada por app.audit_silencio dentro de salvar_papel/excluir_papel
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = 'public.papel_permissoes'::regclass AND t.tgname = 'audit_papel_permissoes') THEN
    CREATE TRIGGER audit_papel_permissoes AFTER INSERT OR UPDATE OR DELETE ON public.papel_permissoes FOR EACH ROW
      WHEN (NOT ('papel_permissoes' = ANY (string_to_array(replace(coalesce(current_setting('app.audit_silencio', true), ''), ' ', ''), ',')))) EXECUTE FUNCTION public.fn_audit_papel_permissao();
  END IF;
  -- a exclusao das OCs: BEFORE DELETE no cabecalho (a foto dos itens tem de sair antes da cascata)
  FOR r IN SELECT * FROM (VALUES
      ('ocs_tecido', 'audit_ocs_tecido_del_itens'), ('ocs_aviamento', 'audit_ocs_aviamento_del_itens'), ('ocs_etiqueta', 'audit_ocs_etiqueta_del_itens')
    ) AS x(tabela, nome) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome) THEN
      EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.fn_audit_oc_excluida()', r.nome, r.tabela);
    END IF;
  END LOOP;
END
$cria$;

DO $pos$
DECLARE
  r record;
  n bigint;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('etiquetas', 'audit_etiquetas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('variantes_etiqueta', 'audit_variantes_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('enderecamento_tecido', 'audit_enderecamento_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('destinos_saida', 'audit_destinos_saida', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_observacoes', 'audit_modelo_observacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('modelo_variante_fotos', 'audit_modelo_variante_fotos', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('armarios', 'audit_armarios', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_subcolecoes', 'audit_colecao_subcolecoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecao_mixes', 'audit_colecao_mixes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('otb_simulacoes', 'audit_otb_simulacoes', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text, 28, NULL::text, false),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{otb_rev,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{ordem,updated_at,created_at,rev,plan_rev}', false),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{modelo_id,nome,ref,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}', true),
      ('modelo_etiquetas', 'audit_modelo_etiquetas', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('modelo_etiquetas', 'audit_modelo_etiquetas_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{custo_previsto,updated_at,created_at,rev,plan_rev}''::text[])', 16, '{custo_previsto,updated_at,created_at,rev,plan_rev}', false),
      ('mix_padroes', 'audit_mix_padroes', 'AFTER INSERT OR DELETE', NULL::text, 12, NULL::text, false),
      ('mix_padroes', 'audit_mix_padroes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{updated_at,created_at,rev,plan_rev}''::text[])', 16, '{updated_at,created_at,rev,plan_rev}', false)
    ) AS x(tabela, nome, eventos, quando, mascara, frag, espelho) LOOP
    SELECT count(*) INTO n FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome AND t.tgfoid = 'public.fn_audit()'::regprocedure
       AND t.tgenabled = 'O' AND (t.tgtype & 3) = 1 AND (t.tgtype & 28) = r.mascara   -- por linha, AFTER, os eventos esperados
       AND (r.quando IS NULL) = (t.tgqual IS NULL)
       AND (r.quando IS NULL OR (pg_get_triggerdef(t.oid) LIKE '%IS DISTINCT FROM%' AND pg_get_triggerdef(t.oid) LIKE '%' || r.frag || '%'
            AND (NOT r.espelho OR pg_get_triggerdef(t.oid) LIKE '%modelo_id IS NULL%')));
    IF n <> 1 THEN
      RAISE EXCEPTION 'audg630_pos: o gatilho % de public.% nao ficou como esperado', r.nome, r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure
     AND t.tgrelid IN (SELECT to_regclass('public.' || x.t) FROM (VALUES ('ocs_tecido_itens'), ('ocs_aviamento_itens'), ('ocs_etiqueta_itens')) AS x(t));
  IF n <> 0 THEN
    RAISE EXCEPTION 'audg630_pos: as tabelas SEGURADAS (sem tenant_id) nao podem ter o gatilho do fn_audit (a de tecido tem a funcao propria)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.fn_audit_oc_tecido_item()', 'e2ef43f575cb316e75614a18b13fd4f9'),
      ('public.fn_audit_oc_excluida()', '36c2884668ed231603346a80cf476408'),
      ('public.fn_audit_papel_permissao()', '332b8f8ac09c9e5b509e48d9111b1d3a')
    ) AS x(sig, depois) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.sig))) <> r.depois
       OR has_function_privilege('anon', to_regprocedure(r.sig), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure(r.sig), 'EXECUTE') THEN
      RAISE EXCEPTION 'audg630_pos: % com md5 diferente do esperado ou executavel por anon/authenticated', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgrelid = 'public.ocs_tecido_itens'::regclass AND t.tgname = 'audit_ocs_tecido_itens' AND t.tgfoid = 'public.fn_audit_oc_tecido_item()'::regprocedure
     AND t.tgenabled = 'O' AND (t.tgtype & 3) = 1 AND (t.tgtype & 28) = 28 AND pg_get_triggerdef(t.oid) LIKE '%app.audit_silencio%';   -- por linha, AFTER, INSERT+UPDATE+DELETE, com o WHEN do silencio
  IF n <> 1 THEN
    RAISE EXCEPTION 'audg630_pos: o gatilho audit_ocs_tecido_itens de public.ocs_tecido_itens nao ficou como esperado' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) INTO n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgrelid = 'public.papel_permissoes'::regclass AND t.tgname = 'audit_papel_permissoes' AND t.tgfoid = 'public.fn_audit_papel_permissao()'::regprocedure
     AND t.tgenabled = 'O' AND (t.tgtype & 3) = 1 AND (t.tgtype & 28) = 28 AND pg_get_triggerdef(t.oid) LIKE '%app.audit_silencio%';   -- por linha, AFTER, INSERT+UPDATE+DELETE, com o WHEN do silencio
  IF n <> 1 THEN
    RAISE EXCEPTION 'audg630_pos: o gatilho audit_papel_permissoes de public.papel_permissoes nao ficou como esperado' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('ocs_tecido', 'audit_ocs_tecido_del_itens'), ('ocs_aviamento', 'audit_ocs_aviamento_del_itens'), ('ocs_etiqueta', 'audit_ocs_etiqueta_del_itens')
    ) AS x(tabela, nome) LOOP
    SELECT count(*) INTO n FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome AND t.tgfoid = 'public.fn_audit_oc_excluida()'::regprocedure
       AND t.tgenabled = 'O' AND (t.tgtype & 3) = 3 AND (t.tgtype & 28) = 8 AND t.tgqual IS NULL;   -- por linha, BEFORE, so DELETE, sem WHEN
    IF n <> 1 THEN
      RAISE EXCEPTION 'audg630_pos: o gatilho % de public.% nao ficou como esperado', r.nome, r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
