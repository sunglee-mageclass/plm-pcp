-- Auditoria global (Deploy B, Task 3, parte 1 de 2): os GATILHOS do fn_audit nas tabelas que ate hoje gravavam sem deixar registro (desenho 4.3 + D6). SO acrescenta gatilhos: nenhuma funcao e trocada
-- (a 640000 troca as 7 funcoes de acao) e nenhuma tabela muda. Plano: docs/superpowers/plans/2026-12-18-auditoria-global.md (Task 3); relatorio: .superpowers/sdd/2026-12-18-auditoria-global/task-3-report.md.
--   Regra da casa (D6): a escrita NO LUGAR (insert/update/delete de uma linha) = GATILHO; a que APAGA E REGRAVA tudo = SECAO (1 registro gravado pela funcao, na 640000).
--   27 tabelas, 32 gatilhos `AFTER ... FOR EACH ROW EXECUTE FUNCTION fn_audit()`:
--     simples (INSERT, UPDATE e DELETE; nome audit_<tabela>):
--       papeis, cores, cores_apelido, categorias_produto, categorias_tecido, categorias_aviamento, categorias_fornecedor, categorias_terceirizado, subcategorias1_produto, subcategorias2_produto, subcategorias_tecido, subcategorias_aviamento, tipos_insumo, tipos_colaborador, variantes_tecido, variantes_aviamento, ocs_etiqueta, ocs_p_acabado, ocs_importado, grupos_produto, linhas, materiais_aviamento
--     divididos em 2 (INSERT/DELETE sem filtro + UPDATE `audit_<tabela>_upd` com WHEN, porque o WHEN de um gatilho de varios eventos nao pode citar OLD; o UPDATE so grava quando muda algo que NAO e carimbo,
--     contador ou espelho):
--       colecoes (otb_rev soma 1 em todo UPDATE, inclusive o `set id = id` do Plan. Tecido), ocs_p_acabado_itens e ocs_importado_itens (a `ordem` e empurrada +1000000 e renumerada em todo Salvar da OC),
--       produtos_acabados e produtos_importados (nome/REF/categorias/linha e o vinculo modelo_id sao espelho do card: o registro sai UMA vez, no card; produto SEM card, antes e depois, grava tudo).
--   NAO entram (evidencia no relatorio): ocs_tecido_itens, ocs_aviamento_itens e ocs_etiqueta_itens (a linha nao tem tenant_id e o fn_audit ainda nao acha a loja pela OC-mae: o registro sairia sem loja e
--   ninguem o veria) - ficam SEGURADAS; papel_permissoes e user_permissions (apaga e regrava = secao da 640000); variantes_etiqueta (o navegador apaga tudo e regrava: secao sem funcao do servidor para gravar).
--   Loja nova (_seed_tenant_defaults) passa a gerar 1 registro `criou` por categoria/tipo semeado; reset de loja nao grava (session_replication_role = replica).
-- Guarda: a 620000 esta viva (fn_audit no texto dela, md5 2b907aa7457ce5b39c94fa80b5f56ce1, e a _audit_acao existe); todas as tabelas existem; gatilho de mesmo nome com OUTRA funcao ou com WHEN diferente = P0001 `audg630_conflito`
-- (NADA muda). Idempotente: reaplicar nao cria nada de novo. CREATE TRIGGER toma SHARE ROW EXCLUSIVE em cada tabela por um instante (escrita espera): HORARIO CALMO; lock_timeout 1500ms (55P03 = nada mudou, rode de novo).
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
BEGIN
  IF to_regprocedure('public.fn_audit()') IS NULL OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'audg630_620: fn_audit/_audit_acao ausentes - aplique a 20261231610000 e a 20261231620000 antes; nada foi mudado' USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.fn_audit()')));
  IF v <> '2b907aa7457ce5b39c94fa80b5f56ce1' THEN
    RAISE EXCEPTION 'audg630_620: fn_audit fora do texto da 20261231620000 (md5 %) - aplique a 620000 antes; nada foi mudado', v USING ERRCODE = 'P0001';
  END IF;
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
      ('colecoes'),
      ('ocs_p_acabado_itens'),
      ('ocs_importado_itens'),
      ('produtos_acabados'),
      ('produtos_importados')
    ) AS x(tabela) LOOP
    IF to_regclass('public.' || r.tabela) IS NULL THEN
      RAISE EXCEPTION 'audg630_tabela: public.% nao existe - nada foi mudado', r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])')
    ) AS x(tabela, nome, eventos, quando) LOOP
    SELECT t.tgfoid::regprocedure::text, pg_get_triggerdef(t.oid) INTO v, v_def FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome;
    IF FOUND AND (v <> 'fn_audit()' OR (r.quando IS NULL) <> (v_def NOT LIKE '% WHEN (%')) THEN
      RAISE EXCEPTION 'audg630_conflito: ja existe o gatilho % em public.% com outra funcao ou outro filtro (%) - nada foi mudado', r.nome, r.tabela, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

DO $cria$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])')
    ) AS x(tabela, nome, eventos, quando) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome) THEN
      EXECUTE format('CREATE TRIGGER %I %s ON public.%I FOR EACH ROW%s EXECUTE FUNCTION public.fn_audit()',
                     r.nome, r.eventos, r.tabela, CASE WHEN r.quando IS NULL THEN '' ELSE ' WHEN (' || r.quando || ')' END);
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
      ('papeis', 'audit_papeis', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores', 'audit_cores', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('cores_apelido', 'audit_cores_apelido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_produto', 'audit_categorias_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_tecido', 'audit_categorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_aviamento', 'audit_categorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_fornecedor', 'audit_categorias_fornecedor', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('categorias_terceirizado', 'audit_categorias_terceirizado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias1_produto', 'audit_subcategorias1_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias2_produto', 'audit_subcategorias2_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_tecido', 'audit_subcategorias_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('subcategorias_aviamento', 'audit_subcategorias_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_insumo', 'audit_tipos_insumo', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('tipos_colaborador', 'audit_tipos_colaborador', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_tecido', 'audit_variantes_tecido', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('variantes_aviamento', 'audit_variantes_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_etiqueta', 'audit_ocs_etiqueta', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_p_acabado', 'audit_ocs_p_acabado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('ocs_importado', 'audit_ocs_importado', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('grupos_produto', 'audit_grupos_produto', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('linhas', 'audit_linhas', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('materiais_aviamento', 'audit_materiais_aviamento', 'AFTER INSERT OR UPDATE OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes', 'AFTER INSERT OR DELETE', NULL::text),
      ('colecoes', 'audit_colecoes_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{otb_rev,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_p_acabado_itens', 'audit_ocs_p_acabado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('ocs_importado_itens', 'audit_ocs_importado_itens', 'AFTER INSERT OR DELETE', NULL::text),
      ('ocs_importado_itens', 'audit_ocs_importado_itens_upd', 'AFTER UPDATE', '(to_jsonb(OLD) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{ordem,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_acabados', 'audit_produtos_acabados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_acabados', 'audit_produtos_acabados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])'),
      ('produtos_importados', 'audit_produtos_importados', 'AFTER INSERT OR DELETE', NULL::text),
      ('produtos_importados', 'audit_produtos_importados_upd', 'AFTER UPDATE', '(OLD.modelo_id IS NULL AND NEW.modelo_id IS NULL) OR (to_jsonb(OLD) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[]) IS DISTINCT FROM (to_jsonb(NEW) - ''{modelo_id,nome,ref,grupo_id,categoria_id,subcategoria1_id,subcategoria2_id,linha_id,updated_at,created_at,rev,plan_rev}''::text[])')
    ) AS x(tabela, nome, eventos, quando) LOOP
    SELECT count(*) INTO n FROM pg_trigger t
     WHERE NOT t.tgisinternal AND t.tgrelid = to_regclass('public.' || r.tabela) AND t.tgname = r.nome AND t.tgfoid = 'public.fn_audit()'::regprocedure
       AND t.tgenabled = 'O' AND (t.tgtype & 1) = 1 AND (t.tgtype & 2) = 0;   -- por linha, AFTER
    IF n <> 1 THEN
      RAISE EXCEPTION 'audg630_pos: o gatilho % de public.% nao ficou como esperado', r.nome, r.tabela USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgfoid = 'public.fn_audit()'::regprocedure
     AND t.tgrelid IN (SELECT to_regclass('public.' || x.t) FROM (VALUES ('ocs_tecido_itens'), ('ocs_aviamento_itens'), ('ocs_etiqueta_itens')) AS x(t));
  IF n <> 0 THEN
    RAISE EXCEPTION 'audg630_pos: as tabelas SEGURADAS (sem tenant_id) nao podem ter o gatilho do fn_audit ainda' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
