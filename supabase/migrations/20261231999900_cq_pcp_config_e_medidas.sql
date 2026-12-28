-- CQ DO PCP (Deploy F / 71o): Config da Loja (4 interruptores) + tabela public.producao_cq_pcp + RPCs salvar_cq_pcp e reabrir_cq_pcp.
-- O QUE FAZ:
--   1) 4 colunas booleanas em public.tenant_config:
--        cq_pcp_pp         NOT NULL DEFAULT true   (Producao Propria / interno)
--        cq_pcp_pa         NOT NULL DEFAULT true   (Produto Acabado / revenda)
--        cq_pcp_pi         NOT NULL DEFAULT true   (Produto Importado)
--        cq_pcp_acessorios NOT NULL DEFAULT false  (Grupo Acessorios: desligado de fabrica)
--   2) public.salvar_config_loja(uuid,jsonb,jsonb,boolean) redefinida sobre o texto da 999700:
--      as 4 chaves entram em c_permitidas, na validacao booleana (P0001 'cq_pcp_config_invalida: <coluna>') e no UPDATE estatico (CAS P0409 + Auditoria).
--   3) Tabela public.producao_cq_pcp (1:1 por modelo_id via gatilho BEFORE INSERT OR UPDATE OF modelo_id, sem UNIQUE para preservar embed array no PostgREST; o UPDATE de modelo_id para um modelo que ja tem linha recusa igual ao INSERT),
--      com RLS por loja + user_can_view('producao_cq_pcp'), REPLICA IDENTITY FULL, publicacao em supabase_realtime,
--      checagem de loja na FK modelo_id (trg_aab_loja_fk_ins / trg_aab_loja_fk_upd) e gatilho audit_producao_cq_pcp (fn_audit -> area pcp_servicos pelo prefixo producao_).
--   4) RPCs DEFINER (wrapper + _core; portao modulo 'producao' + Ver e Editar em 'producao_cq_pcp'):
--        public.salvar_cq_pcp(_modelo_id, _linhas, _confirmar, _rev_base) -> jsonb
--        public.reabrir_cq_pcp(_modelo_id, _rev_base) -> jsonb
--      O _core de salvar_cq_pcp: (a) so aceita o formato fechado [{chave,rotulo,manual,medidas:[{tam,cm}]}] (todo tipo conferido com IS DISTINCT FROM; chave que falta = recusa);
--      (b) grava o rotulo CANONICO das 5 linhas padrao e recusa linha manual com chave de linha padrao; (c) o portao da Expedicao e public._cq_liberado(cad), conferido DEPOIS da trava
--      advisory do modelo (a Expedicao desfeita no meio do Salvar nao deixa o CQ do PCP confirmado); (d) rotulo e tamanho sao aparados de TODO espaco em branco (tab, NBSP e os espacos
--      unicode, nao so o espaco) e linha MANUAL com o rotulo de uma das 5 padrao ou de outra manual (sem maiuscula, espacos internos juntos) e recusada (P0001 'cq_pcp_rotulo_repetido'),
--      MAS no produto do grupo Acessorios (categoria principal do modelo -> grupo, pelo helper de grupo acessorio) o rotulo manual e comparado so com as outras manuais, porque Acessorio nao tem as 5 linhas padrao;
--      (e) Salvar rascunho identico ao gravado nao grava (rev fica); (f) Auditoria: as 2 _core calam o registro automatico de campo SO desta tabela (app.audit_silencio, restaurado)
--      e gravam UMA linha por acao com a funcao de registro de acao (_audit_acao, CRITICA = true): verbo 'salvou' (rascunho) ou 'editou' (Confirmar, Reabrir), entidade 'CQ do PCP',
--      registro_id = o MODELO (por isso a Auditoria preenche o produto e o rotulo), descricao 'Salvou|Confirmou|Reabriu CQ do PCP' e dados so com o que mudou ({status,linhas}: de/para);
--      (g) CONFIRMAR exige pelo menos uma medida (decisao do dono): depois da normalizacao, sem nenhum cm em nenhuma linha (inclui lista vazia e Acessorio sem linha) e recusado (P0001 'cq_pcp_sem_medida')
--      e nada grava; Salvar rascunho sem medida segue aceito (cm = 0 conta como medida).
-- TRAVAS / JANELA: ADD COLUMN em tenant_config + CREATE TABLE producao_cq_pcp (FKs para tenants e modelos) + CREATE POLICY no fim da transacao. HORARIO CALMO.
-- VOLTA:
--   - FREIO sem trava de tabela: supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down.sql
--   - DROP opcional em horario calmo: supabase/rollback/20261231999900_cq_pcp_config_e_medidas_down_drop.sql (exige SET app.confirmo_apagar_cq_pcp='sim', apos 999910_down e 999900_down).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public.salvar_config_loja(uuid,jsonb,jsonb,boolean)
--       ANTES  e7133f6e7e2ae345b50598ba56ace974   (= DEPOIS da 999700)
--       DEPOIS 7bfbf7431d63bddab711878ce6adefb5
--   public._producao_cq_pcp_unico()
--       DEPOIS 0a47dc9977d09aace2796fbf7cfccbca
--       NEUTRO 31b6629e64d3feb9446ffe50829a1724
--   public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)
--       DEPOIS 9a3668fb0ad341b6dc49f7edaf3aabcd
--       NEUTRO ca945594a5d961e0743563fc0515f872
--   public.salvar_cq_pcp(uuid,jsonb,boolean,integer)
--       DEPOIS 357075233263524243628d759f728543
--       NEUTRO 81d54a1d58961e3f62fc1ee35f7e7284
--   public._reabrir_cq_pcp_core(uuid,uuid,integer)
--       DEPOIS 3a4994f8cb0bb8d8c30521336a7ecf11
--       NEUTRO 1ff27f139ae507006f49d421659b4c54
--   public.reabrir_cq_pcp(uuid,integer)
--       DEPOIS 92ac1a3fb5e51730679a934e49346af9
--       NEUTRO b9f4065e687ce2ea4d5a86981a76b8ad
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  IF to_regclass('public.tenant_config') IS NULL
     OR to_regclass('public.tenants') IS NULL
     OR to_regclass('public.modelos') IS NULL
     OR to_regclass('public.cad') IS NULL
     OR to_regclass('public.controle_qualidade') IS NULL
     OR to_regclass('public.producao_terceirizados') IS NULL
     OR to_regclass('public.categorias_terceirizado') IS NULL
     OR to_regclass('public.users') IS NULL
     OR to_regclass('public.audit_log') IS NULL
     OR to_regclass('public.categorias_produto') IS NULL
     OR to_regprocedure('public._grupo_eh_acessorio(uuid)') IS NULL
     OR to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.user_can_view(text)') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public._exige_modulos(text[])') IS NULL
     OR to_regprocedure('public._cq_liberado(uuid)') IS NULL
     OR to_regprocedure('public.fn_audit()') IS NULL
     OR to_regprocedure('public._audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)') IS NULL
     OR to_regprocedure('public.fn_seg_loja_fk()') IS NULL
     OR to_regprocedure('public._wipe_tenant_core(uuid,boolean)') IS NULL
     OR to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'cqpcp999900_dep: objeto de base ausente (tabelas de loja/modelos/categorias/expedicao ou funcoes de seguranca, modulo, FK, auditoria, registro de acao da auditoria, portao da Expedicao, grupo acessorio ou salvar_config_loja)' USING ERRCODE = 'P0001';
  END IF;

  v := pg_get_functiondef(to_regprocedure('public._wipe_tenant_core(uuid,boolean)'));
  IF position('information_schema.columns' IN v) = 0 OR position('column_name = ''tenant_id''' IN v) = 0 OR position('DELETE FROM public.%I WHERE tenant_id = $1' IN v) = 0 THEN
    RAISE EXCEPTION 'cqpcp999900_dep: _wipe_tenant_core nao tem mais o loop generico por tenant_id' USING ERRCODE = 'P0001';
  END IF;

  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS DISTINCT FROM 'e7133f6e7e2ae345b50598ba56ace974' AND v IS DISTINCT FROM '7bfbf7431d63bddab711878ce6adefb5' THEN
    RAISE EXCEPTION 'cqpcp999900_fn: public.salvar_config_loja(uuid,jsonb,jsonb,boolean) com texto inesperado (md5 %) - a 999700 precisa estar viva e nada mais por cima', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;

  FOR r IN SELECT * FROM (VALUES
      ('public._producao_cq_pcp_unico()', '0a47dc9977d09aace2796fbf7cfccbca', '31b6629e64d3feb9446ffe50829a1724'),
      ('public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)', '9a3668fb0ad341b6dc49f7edaf3aabcd', 'ca945594a5d961e0743563fc0515f872'),
      ('public.salvar_cq_pcp(uuid,jsonb,boolean,integer)', '357075233263524243628d759f728543', '81d54a1d58961e3f62fc1ee35f7e7284'),
      ('public._reabrir_cq_pcp_core(uuid,uuid,integer)', '3a4994f8cb0bb8d8c30521336a7ecf11', '1ff27f139ae507006f49d421659b4c54'),
      ('public.reabrir_cq_pcp(uuid,integer)', '92ac1a3fb5e51730679a934e49346af9', 'b9f4065e687ce2ea4d5a86981a76b8ad')
    ) AS f(sig, depois, neutro)
  LOOP
    IF to_regprocedure(r.sig) IS NOT NULL THEN
      v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
      IF v NOT IN (r.depois, r.neutro) THEN
        RAISE EXCEPTION 'cqpcp999900_fn: % ja existe com texto inesperado (md5 %)', r.sig, v USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END LOOP;

  FOR r IN SELECT * FROM (VALUES
      ('cq_pcp_pp', 'true'),
      ('cq_pcp_pa', 'true'),
      ('cq_pcp_pi', 'true'),
      ('cq_pcp_acessorios', 'false')
    ) AS c(col, def_val)
  LOOP
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = r.col AND NOT attisdropped)
       AND NOT EXISTS (
         SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
          WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = r.col AND NOT a.attisdropped
            AND format_type(a.atttypid, a.atttypmod) = 'boolean' AND a.attnotnull AND pg_get_expr(d.adbin, d.adrelid) = r.def_val) THEN
      RAISE EXCEPTION 'cqpcp999900_col: tenant_config.% existe com outra forma (esperado boolean NOT NULL DEFAULT %)', r.col, r.def_val USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  PERFORM set_config('app.cqpcp999900_antes', (
    SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid)
      FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')), true);
END
$guarda$;

-- 1) As 4 colunas de tenant_config (atomicas, ate 3 tentativas, idempotente)
DO $col$
DECLARE
  i int;
BEGIN
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('cq_pcp_pp', 'cq_pcp_pa', 'cq_pcp_pi', 'cq_pcp_acessorios') AND NOT attisdropped) = 4 THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config
        ADD COLUMN IF NOT EXISTS cq_pcp_pp boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS cq_pcp_pa boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS cq_pcp_pi boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS cq_pcp_acessorios boolean NOT NULL DEFAULT false;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$col$;

COMMENT ON COLUMN public.tenant_config.cq_pcp_pp IS 'CQ do PCP: exibe produtos de Producao Propria (origem interno) recebidos na Expedicao. Gravado por salvar_config_loja.';
COMMENT ON COLUMN public.tenant_config.cq_pcp_pa IS 'CQ do PCP: exibe Produtos Acabados (origem revenda) recebidos na Expedicao. Gravado por salvar_config_loja.';
COMMENT ON COLUMN public.tenant_config.cq_pcp_pi IS 'CQ do PCP: exibe Produtos Importados (origem importado) recebidos na Expedicao. Gravado por salvar_config_loja.';
COMMENT ON COLUMN public.tenant_config.cq_pcp_acessorios IS 'CQ do PCP: exibe produtos do grupo Acessorios (tamanho UN, sem linhas fixas de roupa) recebidos na Expedicao. Gravado por salvar_config_loja.';

-- 2) salvar_config_loja com as 4 colunas novas
CREATE OR REPLACE FUNCTION public.salvar_config_loja(_tenant_id uuid, _mudancas jsonb, _base jsonb, _chave_kanban_esperada boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c_nil constant uuid := '00000000-0000-0000-0000-000000000000';
  c_permitidas constant text[] := ARRAY[
    'timezone', 'modo_baixa_estoque', 'modo_oc_rolo', 'explosao_envio_status', 'ref_exibir_status',
    'markup_analise_faixa', 'leadtime', 'pcp_etapas', 'revenda_campos', 'ref_config', 'keywords', 'status_kanban',
    'kanban_requisitos', 'kanban_requisitos_excecoes', 'revenda_kanban_colunas', 'revenda_kanban_requisitos',
    'tab_labels', 'campos_editaveis', 'insumos_padrao', 'aprovar_custo_auto_por_versao',
    'plan_tecido_oc_bloqueia_lancado', 'explosao_requisitos',
    'etapas_pl_kanban', 'etapas_pl_requisitos', 'etapas_pl_automatico', 'etapas_pl_aba_peca_teste_status',
    'markup_modo', 'direcionamento_regras', 'direcionamento_leitura', 'loss_padrao',
    'kanban_transicoes', 'revenda_kanban_transicoes',
    'obrig_colunas', 'obrig_exige_envio',
    'nasce_dev_pp', 'nasce_dev_pa', 'nasce_dev_pi',
    'cq_pcp_pp', 'cq_pcp_pa', 'cq_pcp_pi', 'cq_pcp_acessorios'];
  c_kanban constant text[] := ARRAY[
    'status_kanban', 'kanban_requisitos', 'kanban_requisitos_excecoes', 'revenda_kanban_colunas',
    'revenda_kanban_requisitos'];
  v_tenant uuid;
  v_m jsonb := _mudancas;
  v_k text;
  v_v jsonb;
  v_t text;
  v_mn jsonb;              -- _mudancas NORMALIZADO (o que de fato vai para a coluna)
  v_criada integer := 0;
  v_n integer := 0;
  v_row jsonb;
  v_new jsonb;
  v_conf text[] := ARRAY[]::text[];
  v_gravadas text[];
  v_valores jsonb := '{}'::jsonb;
  v_sig text;
  v_reveladas integer := 0;
  v_travadas integer := 0;
BEGIN
  -- 1. Autorização
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode salvar a Configuração da Loja.' USING ERRCODE = '42501';
  END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant IS NULL OR v_tenant = c_nil THEN
    RAISE EXCEPTION 'Loja inativa ou sem loja — operação não permitida.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_tenant_admin() OR public.is_super_admin()) THEN
    RAISE EXCEPTION 'Apenas o administrador da loja pode salvar a Configuração da Loja.' USING ERRCODE = '42501';
  END IF;
  IF _tenant_id IS DISTINCT FROM v_tenant THEN
    RAISE EXCEPTION 'A loja ativa mudou. Recarregue a página antes de salvar.' USING ERRCODE = 'P0001';
  END IF;

  -- 2. Lista branca + base obrigatória por chave
  IF v_m IS NULL OR jsonb_typeof(v_m) <> 'object' OR _base IS NULL OR jsonb_typeof(_base) <> 'object' THEN
    RAISE EXCEPTION 'Dados inválidos para salvar a Configuração da Loja. Recarregue a página e tente de novo.'
      USING ERRCODE = 'P0001';
  END IF;
  FOR v_k IN SELECT k FROM jsonb_object_keys(v_m) AS j(k) LOOP
    IF NOT (v_k = ANY (c_permitidas)) THEN
      RAISE EXCEPTION 'O campo "%" não pode ser salvo pela Configuração da Loja.', v_k USING ERRCODE = 'P0001';
    END IF;
    IF NOT (_base ? v_k) THEN
      RAISE EXCEPTION 'Falta o valor carregado do campo "%". Recarregue a página e tente de novo.', v_k
        USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  -- 2b. leves L3 fix round 1 (M2): a etapa da REF e o Kanban NAO vao no mesmo Salvar - a previa da REF (board gravado) e a do
  -- Kanban (etapa gravada) ficariam com meio estado cada e a revelacao real (irreversivel) nao bateria com nenhuma das duas.
  IF v_m ? 'ref_exibir_status' AND v_m ?| c_kanban THEN
    RAISE EXCEPTION 'ref_etapa_com_kanban: salve a etapa da REF e o kanban em dois passos' USING ERRCODE = 'P0001';
  END IF;

  -- 3. Validação por coluna (tipo JSON, NOT NULL, domínios)
  FOR v_k, v_v IN SELECT j.key, j.value FROM jsonb_each(v_m) AS j LOOP
    v_t := jsonb_typeof(v_v);
    CASE v_k
      WHEN 'timezone' THEN
        IF v_t <> 'string' OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = v_v #>> '{}') THEN
          RAISE EXCEPTION 'Fuso horário inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'modo_baixa_estoque' THEN
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['por_oc', 'automatico'])) THEN
          RAISE EXCEPTION 'Modo de baixa de estoque inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'modo_oc_rolo' THEN
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['oc', 'rolo', 'ambos'])) THEN
          RAISE EXCEPTION 'Modo de OC/rolo inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'aprovar_custo_auto_por_versao' THEN
        -- [R12] modo da aprovacao automatica de custo por versao: texto, um dos 3 valores (a coluna tem CHECK igual)
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['nenhum', 'interno', 'todos'])) THEN
          RAISE EXCEPTION 'Modo de aprovação automática de custo inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'markup_modo' THEN
        -- [Markup Avancado] modo do markup da loja: texto, um dos 2 valores (a coluna tem CHECK igual)
        IF v_t <> 'string' OR NOT (v_v #>> '{}' = ANY (ARRAY['simples', 'avancado'])) THEN
          RAISE EXCEPTION 'Modo de markup inválido: %.', coalesce(v_v #>> '{}', 'vazio') USING ERRCODE = 'P0001';
        END IF;
      WHEN 'explosao_envio_status', 'ref_exibir_status', 'keywords' THEN
        IF v_t NOT IN ('string', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'markup_analise_faixa', 'plan_tecido_oc_bloqueia_lancado' THEN
        IF v_t <> 'boolean' THEN
          RAISE EXCEPTION 'O campo "%" precisa ser verdadeiro ou falso.', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'leadtime', 'ref_config' THEN
        IF v_t NOT IN ('object', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
        -- leves L3 kanban #18: Formato da REF com montagem (partes) exige a parte "numero" (sem ela a REF nao tem numero e a
        -- re-sincronizacao do fn_modelo_ref_auto consome um numero novo a cada vez); sigla configurada de taxonomia = so
        -- letras (digito colado no numero era engolido). Recusas ASCII com prefixo (a tela traduz: erro-mensagem.ts).
        IF v_k = 'ref_config' AND v_t = 'object' THEN
          IF jsonb_typeof(v_v -> 'partes') IS NOT NULL AND jsonb_typeof(v_v -> 'partes') <> 'null'
             AND (jsonb_typeof(v_v -> 'partes') <> 'array' OR NOT ((v_v -> 'partes') ? 'numero')) THEN
            RAISE EXCEPTION 'ref_formato_sem_numero: o formato da REF precisa da parte numero' USING ERRCODE = 'P0001';
          END IF;
          IF jsonb_typeof(v_v -> 'sigla_taxonomia') = 'object' THEN
            v_sig := NULL;
            SELECT s.value INTO v_sig
              FROM jsonb_each_text(v_v -> 'sigla_taxonomia') AS s(key, value)
             WHERE s.value ~ '[0-9]'
             ORDER BY s.key
             LIMIT 1;
            IF v_sig IS NOT NULL THEN
              RAISE EXCEPTION 'ref_sigla_com_digito: %', v_sig USING ERRCODE = 'P0001';
            END IF;
          END IF;
          -- [fix round 1, B6] sigla de FAMILIA tambem so letras (mesma recusa, mesma ordem: a 1a pela chave).
          IF jsonb_typeof(v_v -> 'sigla_familia') = 'object' THEN
            v_sig := NULL;
            SELECT s.value INTO v_sig
              FROM jsonb_each_text(v_v -> 'sigla_familia') AS s(key, value)
             WHERE s.value ~ '[0-9]'
             ORDER BY s.key
             LIMIT 1;
            IF v_sig IS NOT NULL THEN
              RAISE EXCEPTION 'ref_sigla_com_digito: %', v_sig USING ERRCODE = 'P0001';
            END IF;
          END IF;
        END IF;
      WHEN 'pcp_etapas', 'status_kanban' THEN
        IF v_t NOT IN ('array', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'explosao_requisitos' THEN
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'array' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_kanban' THEN
        -- Kanban PL (campanha nov/2026): lista das colunas do quadro PL. Obrigatória (nao-vazia) e array.
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'array' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_requisitos' THEN
        -- mapa coluna->condicoes do PL; objeto.
        IF v_t NOT IN ('object') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_automatico' THEN
        -- chave do Kanban PL automatico (default false; inerte ate a Onda 3).
        IF v_t NOT IN ('boolean') THEN
          RAISE EXCEPTION 'O campo "%" precisa ser verdadeiro ou falso.', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'etapas_pl_aba_peca_teste_status' THEN
        -- de qual etapa PL a aba Peca Teste parte; texto nullable.
        IF v_t NOT IN ('string', 'null') THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'revenda_kanban_colunas' THEN
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'array' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'direcionamento_regras' THEN
        -- [Direcionamento T1] lista ordenada de regras da loja (ordem = prioridade): lista de ate 50 itens, cada um um objeto com
        -- tipo do catalogo (16), lojas = uuids de lojas_direcionamento DESTA loja, params objeto com numeros em faixa e, nas
        -- condicoes, campo/operador/conector do catalogo. Toda a regra mora no helper (fonte unica); aqui so a recusa P0001 em PT
        -- (400). A coluna grava o valor COMO VEIO (sem normalizar): o compare-and-set generico compara jsonb com jsonb.
        DECLARE
          v_dir text;
        BEGIN
          v_dir := public._dir_regras_motivo(v_v, v_tenant);
          IF v_dir IS NOT NULL THEN
            RAISE EXCEPTION 'Regras de direcionamento inválidas: %', v_dir USING ERRCODE = 'P0001';
          END IF;
        END;
      WHEN 'direcionamento_leitura' THEN
        -- [Direcionamento T1] parametros da leitura da proporcao: objeto {margem int 0..50, limiar 0..1, opcao4x boolean}; chave
        -- ausente = default implicito (nao recusa); chave desconhecida ou tipo errado = recusa.
        DECLARE
          v_dir text;
        BEGIN
          v_dir := public._dir_leitura_motivo(v_v);
          IF v_dir IS NOT NULL THEN
            RAISE EXCEPTION 'Parâmetros de leitura inválidos: %', v_dir USING ERRCODE = 'P0001';
          END IF;
        END;
      WHEN 'loss_padrao' THEN
        -- [Loss padrao da loja] % de perda com que a linha NOVA de tecido, aviamento e insumo nasce: JSON null (= loja sem padrao) ou
        -- numero de 0 a 100 com no maximo 2 casas (= tenant_config.loss_padrao numeric(5,2), que tem CHECK igual). O TIPO e conferido
        -- ANTES de qualquer conversao para numeric (texto/booleano/lista nunca chegam ao ::numeric: a recusa e sempre P0001, nunca 22P02).
        IF v_t NOT IN ('number', 'null') THEN
          RAISE EXCEPTION '%% Loss padrão inválido: use um número de 0 a 100 (ou deixe vazio).' USING ERRCODE = 'P0001';
        END IF;
        IF v_t = 'number' THEN
          IF (v_v #>> '{}')::numeric < 0 OR (v_v #>> '{}')::numeric > 100 THEN
            RAISE EXCEPTION '%% Loss padrão inválido: use um número de 0 a 100 (ou deixe vazio).' USING ERRCODE = 'P0001';
          END IF;
          IF (v_v #>> '{}')::numeric <> round((v_v #>> '{}')::numeric, 2) THEN
            RAISE EXCEPTION '%% Loss padrão inválido: use no máximo 2 casas decimais.' USING ERRCODE = 'P0001';
          END IF;
        END IF;
      WHEN 'insumos_padrao' THEN
        -- [urg R2] lista "Insumos padrao" da loja (pre-preenche a secao Insumos do card INTERNO novo): lista obrigatoria, no
        -- maximo 20 itens (= limite do editor de insumos do card); item = objeto {etiqueta_id: uuid de etiquetas DA LOJA, cor_id:
        -- ausente/null/"" ou uuid de cores DA LOJA, consumo: numero JSON de 0 a 9999 com no maximo 4 casas decimais (=
        -- modelo_etiquetas.consumo numeric(10,4))}; sem par (insumo, cor) repetido (comparado ja normalizado). Itens conferidos na
        -- ordem; a 1a falha decide a mensagem (item N, 1-based). Mesma regra do espelho TS (fixture compartilhada
        -- tests/fixtures/insumos-padrao-casos.ts). A forma gravada sai da normalizacao (v_mn), antes da trava da linha.
        IF v_t <> 'array' THEN
          RAISE EXCEPTION 'Lista de insumos padrão inválida: precisa ser uma lista.' USING ERRCODE = 'P0001';
        END IF;
        IF jsonb_array_length(v_v) > 20 THEN
          RAISE EXCEPTION 'Lista de insumos padrão inválida: no máximo 20 insumos (veio %).', jsonb_array_length(v_v) USING ERRCODE = 'P0001';
        END IF;
        DECLARE
          v_ip_it jsonb;
          v_ip_i integer;
          v_ip_e text;
          v_ip_c text;
          v_ip_tc text;
          v_ip_par text[] := ARRAY[]::text[];
          v_ip_rep integer;
        BEGIN
          FOR v_ip_it, v_ip_i IN
            SELECT a.value, a.ord::integer FROM jsonb_array_elements(v_v) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord
          LOOP
            IF jsonb_typeof(v_ip_it) IS DISTINCT FROM 'object' THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: formato inválido.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            -- insumo: texto no formato uuid (sem espacos), da loja
            v_ip_e := CASE WHEN jsonb_typeof(v_ip_it -> 'etiqueta_id') = 'string' THEN v_ip_it ->> 'etiqueta_id' END;
            IF v_ip_e IS NULL OR v_ip_e !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: insumo não encontrado nesta loja.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            v_ip_e := v_ip_e::uuid::text;
            IF NOT EXISTS (SELECT 1 FROM public.etiquetas e WHERE e.id = v_ip_e::uuid AND e.tenant_id = v_tenant) THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: insumo não encontrado nesta loja.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            -- cor: ausente, null ou "" = sem cor; texto nao vazio = uuid de cores da loja; outro tipo = recusa
            v_ip_tc := jsonb_typeof(v_ip_it -> 'cor_id');
            v_ip_c := NULL;
            IF v_ip_tc = 'string' AND (v_ip_it ->> 'cor_id') <> '' THEN
              v_ip_c := v_ip_it ->> 'cor_id';
              IF v_ip_c !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' THEN
                RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: cor não encontrada nesta loja.', v_ip_i USING ERRCODE = 'P0001';
              END IF;
              v_ip_c := v_ip_c::uuid::text;
              IF NOT EXISTS (SELECT 1 FROM public.cores co WHERE co.id = v_ip_c::uuid AND co.tenant_id = v_tenant) THEN
                RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: cor não encontrada nesta loja.', v_ip_i USING ERRCODE = 'P0001';
              END IF;
            ELSIF v_ip_tc IS NOT NULL AND v_ip_tc NOT IN ('null', 'string') THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: cor não encontrada nesta loja.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            -- consumo: numero JSON (texto e recusado), 0..9999, no maximo 4 casas decimais
            IF jsonb_typeof(v_ip_it -> 'consumo') IS DISTINCT FROM 'number' THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: consumo precisa ser um número de 0 a 9999.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            IF (v_ip_it ->> 'consumo')::numeric < 0 OR (v_ip_it ->> 'consumo')::numeric > 9999 THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: consumo precisa ser um número de 0 a 9999.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            IF (v_ip_it ->> 'consumo')::numeric <> round((v_ip_it ->> 'consumo')::numeric, 4) THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: consumo com no máximo 4 casas decimais.', v_ip_i USING ERRCODE = 'P0001';
            END IF;
            v_ip_rep := array_position(v_ip_par, v_ip_e || '|' || coalesce(v_ip_c, ''));
            IF v_ip_rep IS NOT NULL THEN
              RAISE EXCEPTION 'Lista de insumos padrão inválida: item %: insumo e cor repetidos (já no item %).', v_ip_i, v_ip_rep USING ERRCODE = 'P0001';
            END IF;
            v_ip_par := v_ip_par || (v_ip_e || '|' || coalesce(v_ip_c, ''));
          END LOOP;
        END;
      WHEN 'kanban_transicoes', 'revenda_kanban_transicoes' THEN
        -- [Corvo Fase 2] "depois desta coluna, pode ir para": objeto {coluna: [colunas]} - ate 60 colunas, cada uma com ate 60 destinos, texto nao vazio de ate 80 letras.
        -- So FORMA e limites (a coluna de destino existir no board nao e conferido aqui: todo leitor re-filtra). A chave ou o destino `__proto__` e recusado (o leitor monta
        -- objeto JS com a chave que vem daqui). O CASE protege jsonb_array_length / #>> de valor de tipo errado. Grava o que veio (sem normalizar).
        IF v_t <> 'object' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
        IF (SELECT count(*) FROM jsonb_object_keys(v_v)) > 60
           OR EXISTS (
             SELECT 1 FROM jsonb_each(v_v) AS e
              WHERE btrim(e.key) = '' OR length(e.key) > 80 OR e.key = '__proto__'
                 OR CASE WHEN jsonb_typeof(e.value) <> 'array' THEN true
                         WHEN jsonb_array_length(e.value) > 60 THEN true
                         ELSE EXISTS (SELECT 1 FROM jsonb_array_elements(e.value) AS d(v)
                                       WHERE CASE WHEN jsonb_typeof(d.v) <> 'string' THEN true
                                                  ELSE btrim(d.v #>> '{}') = '' OR length(d.v #>> '{}') > 80 OR (d.v #>> '{}') = '__proto__' END)
                    END) THEN
          RAISE EXCEPTION 'Lista "pode ir para" inválida: até 60 colunas, cada uma com até 60 destinos (texto de até 80 letras).'
            USING ERRCODE = 'P0001';
        END IF;
      WHEN 'obrig_colunas' THEN
        -- [Campos obrigatorios, nivel 2] coluna do kanban a partir da qual cada campo e exigido: {"proprio": {condicao: coluna}, "comprado": {condicao: coluna}}. So FORMA e dominio aqui:
        -- objeto cujas chaves so podem ser proprio/comprado, cada uma um objeto; toda condicao pertence a _obrig_catalogo(); todo valor e texto nao vazio. A coluna existir no board NAO e
        -- conferido (leitor re-filtra). O motivo da recusa e fixo e ASCII (nunca repete o texto recebido). Grava o que veio (sem normalizar).
        DECLARE
          v_ob_nivel text;
          v_ob_val jsonb;
        BEGIN
          IF v_t <> 'object' THEN
            RAISE EXCEPTION 'obrigatorios_config_invalida: formato' USING ERRCODE = 'P0001';
          END IF;
          FOR v_ob_nivel, v_ob_val IN SELECT n.key, n.value FROM jsonb_each(v_v) AS n LOOP
            IF v_ob_nivel = 'inicio' THEN
              -- ponto de partida padrao de cada kanban: objeto so com proprio/comprado, cada valor um texto nao vazio; desligar = omitir a chave (null e recusado)
              IF jsonb_typeof(v_ob_val) <> 'object'
                 OR EXISTS (SELECT 1 FROM jsonb_each(v_ob_val) AS c
                             WHERE c.key NOT IN ('proprio', 'comprado') OR jsonb_typeof(c.value) <> 'string' OR btrim(c.value #>> '{}') = '') THEN
                RAISE EXCEPTION 'obrigatorios_config_invalida: inicio' USING ERRCODE = 'P0001';
              END IF;
              CONTINUE;
            END IF;
            IF v_ob_nivel NOT IN ('proprio', 'comprado') THEN
              RAISE EXCEPTION 'obrigatorios_config_invalida: nivel' USING ERRCODE = 'P0001';
            END IF;
            IF jsonb_typeof(v_ob_val) <> 'object' THEN
              RAISE EXCEPTION 'obrigatorios_config_invalida: nivel_formato' USING ERRCODE = 'P0001';
            END IF;
            IF EXISTS (SELECT 1 FROM jsonb_each(v_ob_val) AS c WHERE NOT (c.key = ANY (public._obrig_catalogo()))) THEN
              RAISE EXCEPTION 'obrigatorios_config_invalida: condicao' USING ERRCODE = 'P0001';
            END IF;
            IF EXISTS (SELECT 1 FROM jsonb_each(v_ob_val) AS c WHERE jsonb_typeof(c.value) <> 'string' OR btrim(c.value #>> '{}') = '') THEN
              RAISE EXCEPTION 'obrigatorios_config_invalida: coluna' USING ERRCODE = 'P0001';
            END IF;
          END LOOP;
        END;
      WHEN 'obrig_exige_envio' THEN
        -- [Campos obrigatorios, nivel 2] liga/desliga da conferencia nos envios: so booleano JSON. Mensagem propria e ASCII (as frases das outras chaves booleanas tem acento).
        IF v_t <> 'boolean' THEN
          RAISE EXCEPTION 'obrigatorios_config_invalida: exige_envio' USING ERRCODE = 'P0001';
        END IF;
      WHEN 'nasce_dev_pp', 'nasce_dev_pa', 'nasce_dev_pi' THEN
        IF v_t <> 'boolean' THEN
          RAISE EXCEPTION 'nasce_dev_config_invalida: %', v_k USING ERRCODE = 'P0001';
        END IF;
      WHEN 'cq_pcp_pp', 'cq_pcp_pa', 'cq_pcp_pi', 'cq_pcp_acessorios' THEN
        IF v_t <> 'boolean' THEN
          RAISE EXCEPTION 'cq_pcp_config_invalida: %', v_k USING ERRCODE = 'P0001';
        END IF;
      ELSE
        -- revenda_campos, kanban_requisitos, kanban_requisitos_excecoes, revenda_kanban_requisitos, tab_labels,
        -- campos_editaveis: objeto obrigatório
        IF v_t = 'null' THEN
          RAISE EXCEPTION 'O campo "%" não pode ficar vazio.', v_k USING ERRCODE = 'P0001';
        ELSIF v_t <> 'object' THEN
          RAISE EXCEPTION 'Formato inválido para o campo "%".', v_k USING ERRCODE = 'P0001';
        END IF;
    END CASE;
  END LOOP;

  -- Nada a gravar: não cria linha nem trava nada.
  SELECT coalesce(array_agg(k ORDER BY k), ARRAY[]::text[]) INTO v_gravadas FROM jsonb_object_keys(v_m) AS j(k);
  IF cardinality(v_gravadas) = 0 THEN
    RETURN jsonb_build_object('gravadas', '[]'::jsonb, 'valores', '{}'::jsonb);
  END IF;

  -- Normalização única (usada no compare-and-set E no UPDATE): keywords com btrim; só espaços → null.
  v_mn := v_m;
  IF v_mn ? 'keywords' THEN
    v_mn := jsonb_set(v_mn, '{keywords}',
                      coalesce(to_jsonb(nullif(btrim(coalesce(v_m ->> 'keywords', '')), '')), 'null'::jsonb));
  END IF;

  -- [urg R2] insumos_padrao (ja validada no passo 3): [{etiqueta_id, cor_id, consumo}] na MESMA ordem, so essas 3 chaves; uuid
  -- canonico (minusculo); cor ausente/null/"" -> null; consumo numerico. Forma ESTAVEL: e a que fica gravada e a que os leitores da
  -- lista (criacao do card interno) recebem; o compare-and-set e o UPDATE usam esta.
  IF v_mn ? 'insumos_padrao' THEN
    v_mn := jsonb_set(v_mn, '{insumos_padrao}', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'etiqueta_id', (a.value ->> 'etiqueta_id')::uuid::text,
               'cor_id', CASE WHEN coalesce(a.value ->> 'cor_id', '') = '' THEN NULL ELSE (a.value ->> 'cor_id')::uuid::text END,
               'consumo', (a.value ->> 'consumo')::numeric) ORDER BY a.ord)
        FROM jsonb_array_elements(v_m -> 'insumos_padrao') WITH ORDINALITY AS a(value, ord)), '[]'::jsonb));
  END IF;

  -- 4. Trava a linha da loja PRIMEIRO; só se não existe, cria (defaults) e relê travada
  SELECT to_jsonb(tc) INTO v_row FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant FOR UPDATE;
  IF v_row IS NULL THEN
    INSERT INTO public.tenant_config (tenant_id) VALUES (v_tenant) ON CONFLICT (tenant_id) DO NOTHING;
    GET DIAGNOSTICS v_criada = ROW_COUNT;
    SELECT to_jsonb(tc) INTO v_row FROM public.tenant_config tc WHERE tc.tenant_id = v_tenant FOR UPDATE;
    IF v_row IS NULL THEN
      RAISE EXCEPTION 'conflito_versao: config_loja' USING ERRCODE = 'P0409', DETAIL = array_to_string(v_gravadas, ',');
    END IF;
  END IF;

  -- 5. Chave do kanban automático: quem mexe no kanban tem de saber em que estado a chave estava
  IF v_m ?| c_kanban THEN
    IF _chave_kanban_esperada IS NULL THEN
      RAISE EXCEPTION 'Recarregue a página antes de salvar o Kanban (estado da chave do Kanban automático não informado).'
        USING ERRCODE = 'P0001';
    END IF;
    IF _chave_kanban_esperada IS DISTINCT FROM coalesce((v_row ->> 'kanban_automatico')::boolean, false) THEN
      RAISE EXCEPTION 'chave_kanban_mudou: a chave do kanban mudou' USING ERRCODE = 'P0409';
    END IF;
  END IF;

  -- 6. Compare-and-set por coluna (linha recém-criada não tem o que comparar); convergido = contra o valor NORMALIZADO
  IF v_criada = 0 THEN
    FOREACH v_k IN ARRAY v_gravadas LOOP
      IF coalesce(v_row -> v_k, 'null'::jsonb) IS DISTINCT FROM coalesce(_base -> v_k, 'null'::jsonb)
         AND coalesce(v_row -> v_k, 'null'::jsonb) IS DISTINCT FROM coalesce(v_mn -> v_k, 'null'::jsonb) THEN
        v_conf := v_conf || v_k;
      END IF;
    END LOOP;
    IF cardinality(v_conf) > 0 THEN
      RAISE EXCEPTION 'conflito_versao: config_loja' USING ERRCODE = 'P0409', DETAIL = array_to_string(v_conf, ',');
    END IF;
  END IF;

  -- 7. UPDATE estático: só as colunas enviadas mudam (as demais ficam como estão)
  UPDATE public.tenant_config SET
    timezone = CASE WHEN v_m ? 'timezone' THEN v_m ->> 'timezone' ELSE timezone END,
    modo_baixa_estoque = CASE WHEN v_m ? 'modo_baixa_estoque' THEN v_m ->> 'modo_baixa_estoque' ELSE modo_baixa_estoque END,
    modo_oc_rolo = CASE WHEN v_m ? 'modo_oc_rolo' THEN v_m ->> 'modo_oc_rolo' ELSE modo_oc_rolo END,
    explosao_envio_status = CASE WHEN v_m ? 'explosao_envio_status' THEN v_m ->> 'explosao_envio_status'
                                 ELSE explosao_envio_status END,
    ref_exibir_status = CASE WHEN v_m ? 'ref_exibir_status' THEN v_m ->> 'ref_exibir_status' ELSE ref_exibir_status END,
    markup_analise_faixa = CASE WHEN v_m ? 'markup_analise_faixa' THEN (v_m ->> 'markup_analise_faixa')::boolean
                                ELSE markup_analise_faixa END,
    leadtime = CASE WHEN v_m ? 'leadtime' THEN nullif(v_m -> 'leadtime', 'null'::jsonb) ELSE leadtime END,
    pcp_etapas = CASE WHEN v_m ? 'pcp_etapas' THEN nullif(v_m -> 'pcp_etapas', 'null'::jsonb) ELSE pcp_etapas END,
    revenda_campos = CASE WHEN v_m ? 'revenda_campos' THEN v_m -> 'revenda_campos' ELSE revenda_campos END,
    ref_config = CASE WHEN v_m ? 'ref_config' THEN nullif(v_m -> 'ref_config', 'null'::jsonb) ELSE ref_config END,
    keywords = CASE WHEN v_m ? 'keywords' THEN v_mn ->> 'keywords' ELSE keywords END,
    status_kanban = CASE WHEN v_m ? 'status_kanban' THEN nullif(v_m -> 'status_kanban', 'null'::jsonb)
                         ELSE status_kanban END,
    kanban_requisitos = CASE WHEN v_m ? 'kanban_requisitos' THEN v_m -> 'kanban_requisitos' ELSE kanban_requisitos END,
    kanban_requisitos_excecoes = CASE WHEN v_m ? 'kanban_requisitos_excecoes' THEN v_m -> 'kanban_requisitos_excecoes'
                                      ELSE kanban_requisitos_excecoes END,
    revenda_kanban_colunas = CASE WHEN v_m ? 'revenda_kanban_colunas' THEN v_m -> 'revenda_kanban_colunas'
                                  ELSE revenda_kanban_colunas END,
    revenda_kanban_requisitos = CASE WHEN v_m ? 'revenda_kanban_requisitos' THEN v_m -> 'revenda_kanban_requisitos'
                                     ELSE revenda_kanban_requisitos END,
    tab_labels = CASE WHEN v_m ? 'tab_labels' THEN v_m -> 'tab_labels' ELSE tab_labels END,
    campos_editaveis = CASE WHEN v_m ? 'campos_editaveis' THEN v_m -> 'campos_editaveis' ELSE campos_editaveis END,
    insumos_padrao = CASE WHEN v_m ? 'insumos_padrao' THEN v_mn -> 'insumos_padrao' ELSE insumos_padrao END,
    aprovar_custo_auto_por_versao = CASE WHEN v_m ? 'aprovar_custo_auto_por_versao'
                                         THEN v_m ->> 'aprovar_custo_auto_por_versao'
                                         ELSE aprovar_custo_auto_por_versao END,
    plan_tecido_oc_bloqueia_lancado = CASE WHEN v_m ? 'plan_tecido_oc_bloqueia_lancado'
                                           THEN (v_m ->> 'plan_tecido_oc_bloqueia_lancado')::boolean
                                           ELSE plan_tecido_oc_bloqueia_lancado END,
    explosao_requisitos = CASE WHEN v_m ? 'explosao_requisitos' THEN v_m -> 'explosao_requisitos' ELSE explosao_requisitos END,
    etapas_pl_kanban = CASE WHEN v_m ? 'etapas_pl_kanban' THEN v_m -> 'etapas_pl_kanban' ELSE etapas_pl_kanban END,
    etapas_pl_requisitos = CASE WHEN v_m ? 'etapas_pl_requisitos' THEN v_m -> 'etapas_pl_requisitos' ELSE etapas_pl_requisitos END,
    etapas_pl_automatico = CASE WHEN v_m ? 'etapas_pl_automatico' THEN (v_m ->> 'etapas_pl_automatico')::boolean ELSE etapas_pl_automatico END,
    etapas_pl_aba_peca_teste_status = CASE WHEN v_m ? 'etapas_pl_aba_peca_teste_status' THEN nullif(v_m ->> 'etapas_pl_aba_peca_teste_status','') ELSE etapas_pl_aba_peca_teste_status END,
    markup_modo = CASE WHEN v_m ? 'markup_modo' THEN v_m ->> 'markup_modo' ELSE markup_modo END,
    direcionamento_regras = CASE WHEN v_m ? 'direcionamento_regras' THEN v_m -> 'direcionamento_regras' ELSE direcionamento_regras END,
    direcionamento_leitura = CASE WHEN v_m ? 'direcionamento_leitura' THEN v_m -> 'direcionamento_leitura' ELSE direcionamento_leitura END,
    loss_padrao = CASE WHEN v_m ? 'loss_padrao' THEN (v_m ->> 'loss_padrao')::numeric ELSE loss_padrao END,
    kanban_transicoes = CASE WHEN v_m ? 'kanban_transicoes' THEN v_m -> 'kanban_transicoes' ELSE kanban_transicoes END,
    revenda_kanban_transicoes = CASE WHEN v_m ? 'revenda_kanban_transicoes' THEN v_m -> 'revenda_kanban_transicoes' ELSE revenda_kanban_transicoes END,
    obrig_colunas = CASE WHEN v_m ? 'obrig_colunas' THEN v_m -> 'obrig_colunas' ELSE obrig_colunas END,
    obrig_exige_envio = CASE WHEN v_m ? 'obrig_exige_envio' THEN (v_m ->> 'obrig_exige_envio')::boolean ELSE obrig_exige_envio END,
    nasce_dev_pp = CASE WHEN v_m ? 'nasce_dev_pp' THEN (v_m ->> 'nasce_dev_pp')::boolean ELSE nasce_dev_pp END,
    nasce_dev_pa = CASE WHEN v_m ? 'nasce_dev_pa' THEN (v_m ->> 'nasce_dev_pa')::boolean ELSE nasce_dev_pa END,
    nasce_dev_pi = CASE WHEN v_m ? 'nasce_dev_pi' THEN (v_m ->> 'nasce_dev_pi')::boolean ELSE nasce_dev_pi END,
    cq_pcp_pp = CASE WHEN v_m ? 'cq_pcp_pp' THEN (v_m ->> 'cq_pcp_pp')::boolean ELSE cq_pcp_pp END,
    cq_pcp_pa = CASE WHEN v_m ? 'cq_pcp_pa' THEN (v_m ->> 'cq_pcp_pa')::boolean ELSE cq_pcp_pa END,
    cq_pcp_pi = CASE WHEN v_m ? 'cq_pcp_pi' THEN (v_m ->> 'cq_pcp_pi')::boolean ELSE cq_pcp_pi END,
    cq_pcp_acessorios = CASE WHEN v_m ? 'cq_pcp_acessorios' THEN (v_m ->> 'cq_pcp_acessorios')::boolean ELSE cq_pcp_acessorios END
  WHERE tenant_id = v_tenant
  RETURNING to_jsonb(tenant_config.*) INTO v_new;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 OR v_new IS NULL THEN
    RAISE EXCEPTION 'conflito_versao: config_loja' USING ERRCODE = 'P0409', DETAIL = array_to_string(v_gravadas, ',');
  END IF;

  -- 7b. leves L3 kanban #21 (P-211 A): a etapa de revelar a REF veio no Salvar -> revela JA, na MESMA transacao, as REFs
  -- que a etapa gravada libera (a tela mostrou antes a previa "N REFs serao reveladas (nao voltam)" pela RPC so-leitura
  -- ref_previa_revelar, com o MESMO helper). Mesmo caminho de revelar do motor (_kanban_aplicar revela_ref: ref vazia +
  -- ref_auto preenchida -> ref = ref_auto) e mesmo gate do fn_modelo_ref_auto (_kanban_status_gate). Reprovado (Dev OU
  -- Planejamento) NUNCA revela aqui; card travado pela Integracao (ref_sku) fica de fora e e contado (fix round 1, A1/B4).
  IF v_m ? 'ref_exibir_status' THEN
    UPDATE public.modelos m
       SET ref = m.ref_auto
      FROM public._ref_revelar_candidatos(v_tenant, v_new ->> 'ref_exibir_status') c
     WHERE m.id = c.modelo_id
       AND NOT c.travada
       AND m.tenant_id = v_tenant
       AND coalesce(m.ref, '') = ''
       AND coalesce(m.ref_auto, '') <> '';
    GET DIAGNOSTICS v_reveladas = ROW_COUNT;
    SELECT count(*)::integer INTO v_travadas
      FROM public._ref_revelar_candidatos(v_tenant, v_new ->> 'ref_exibir_status') c
     WHERE c.travada;
  END IF;

  -- 8. Retorno: valores pós-gatilhos SÓ das colunas gravadas (+ quantas REFs o 7b revelou / deixou travadas)
  SELECT jsonb_object_agg(k, v_new -> k) INTO v_valores FROM unnest(v_gravadas) AS u(k);
  RETURN jsonb_build_object('gravadas', to_jsonb(v_gravadas), 'valores', coalesce(v_valores, '{}'::jsonb),
                            'refs_reveladas', v_reveladas, 'refs_travadas_integracao', v_travadas);
END
$function$;

-- 3) Tabela public.producao_cq_pcp + indices planos + RLS + REPLICA IDENTITY FULL + grants + Realtime
CREATE TABLE IF NOT EXISTS public.producao_cq_pcp (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  modelo_id uuid NOT NULL REFERENCES public.modelos(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'confirmado')),
  linhas jsonb NOT NULL DEFAULT '[]'::jsonb,
  confirmado_em timestamptz,
  confirmado_por uuid,
  confirmado_por_nome text,
  reaberto_em timestamptz,
  reaberto_por uuid,
  reaberto_por_nome text,
  rev integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS producao_cq_pcp_modelo_idx ON public.producao_cq_pcp (modelo_id);
CREATE INDEX IF NOT EXISTS producao_cq_pcp_tenant_idx ON public.producao_cq_pcp (tenant_id);

ALTER TABLE public.producao_cq_pcp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.producao_cq_pcp REPLICA IDENTITY FULL;
REVOKE ALL ON TABLE public.producao_cq_pcp FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.producao_cq_pcp TO authenticated;

DO $pub$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'producao_cq_pcp') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.producao_cq_pcp;
  END IF;
END
$pub$;

-- 4) Funcoes de gatilho e RPCs (DEFINER, search_path = public, ACL fechada)
CREATE OR REPLACE FUNCTION public._producao_cq_pcp_unico()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.producao_cq_pcp q WHERE q.modelo_id = NEW.modelo_id AND q.id IS DISTINCT FROM NEW.id) THEN
    RAISE EXCEPTION 'cq_pcp_duplicado' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public._producao_cq_pcp_unico() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._salvar_cq_pcp_core(_tenant uuid, _modelo_id uuid, _linhas jsonb, _confirmar boolean, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_autor text;
  v_row public.producao_cq_pcp%ROWTYPE;
  v_tem_linha boolean := false;
  v_it jsonb;
  v_med jsonb;
  v_chave text;
  v_rotulo text;
  v_manual boolean;
  v_tam text;
  v_cm_val numeric;
  v_chaves_vistas text[] := ARRAY[]::text[];
  v_tams_vistos text[];
  v_medidas_norm jsonb;
  v_linhas_arr jsonb[] := ARRAY[]::jsonb[];
  v_linhas_norm jsonb;
  v_status text;
  v_agora timestamptz := now();
  v_id uuid;
  v_status_out text;
  v_rev_out integer;
  v_conf_em timestamptz;
  v_conf_nome text;
  v_reab_em timestamptz;
  v_reab_nome text;
  -- espaco em branco de verdade (nao so o espaco): a classe POSIX e o que mais o Unicode chama de espaco (NEL, NBSP, U+1680, U+2000..U+200A, separadores de linha e de
  -- paragrafo, U+202F, U+205F, U+3000), escritos com chr() para o arquivo ficar ASCII e o resultado nao depender do idioma do banco.
  c_esp constant text := '[[:space:]' || chr(133) || chr(160) || chr(5760) || chr(8192) || '-' || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || ']';
  v_rotulo_cmp text;
  v_rotulos_manuais text[] := ARRAY[]::text[];
  v_acessorio boolean := false;
  v_tem_medida boolean := false;
  v_sil text;
  v_verbo text;
  v_desc text;
  v_dados jsonb;
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF _modelo_id IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = _tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('cq_pcp:' || _modelo_id::text, 0));

  -- Portao unico da Expedicao (a mesma regra do CQ, sem copia do predicado), conferido DEPOIS da trava do modelo:
  -- quem desfaz a Expedicao no meio do Salvar nao deixa o CQ do PCP confirmado.
  IF NOT EXISTS (
    SELECT 1
      FROM public.cad cd
     WHERE cd.modelo_id = _modelo_id
       AND cd.tenant_id = _tenant
       AND public._cq_liberado(cd.id)
  ) THEN
    RAISE EXCEPTION 'cq_pcp_expedicao_pendente' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_row
    FROM public.producao_cq_pcp q
   WHERE q.modelo_id = _modelo_id
     AND q.tenant_id = _tenant
   FOR UPDATE;
  v_tem_linha := FOUND;

  IF NOT v_tem_linha THEN
    IF _rev_base IS NOT NULL AND _rev_base <> 0 THEN
      RAISE EXCEPTION 'conflito_versao: cq_pcp' USING ERRCODE = 'P0409';
    END IF;
  ELSE
    IF _rev_base IS DISTINCT FROM v_row.rev THEN
      RAISE EXCEPTION 'conflito_versao: cq_pcp' USING ERRCODE = 'P0409';
    END IF;
    IF v_row.status = 'confirmado' THEN
      RAISE EXCEPTION 'cq_pcp_ja_confirmado' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF jsonb_typeof(_linhas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'cq_pcp_linhas_invalidas: formato' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(_linhas) > 80 THEN
    RAISE EXCEPTION 'cq_pcp_linhas_invalidas: limite' USING ERRCODE = 'P0001';
  END IF;
  -- Teto de bytes da entrada (128 KB; o caso real de uma peca fica perto de 10 KB e as 80 linhas x 25 tamanhos cabem), conferido antes de olhar cada linha.
  IF pg_column_size(_linhas) > 131072 THEN
    RAISE EXCEPTION 'cq_pcp_linhas_invalidas: limite' USING ERRCODE = 'P0001';
  END IF;

  -- Produto do grupo Acessorios: a categoria principal do modelo aponta o grupo (sem categoria = roupa). So muda a comparacao do rotulo das linhas manuais.
  SELECT public._grupo_eh_acessorio(c.grupo_id)
    INTO v_acessorio
    FROM public.modelos m
    JOIN public.categorias_produto c ON c.id = m.categoria_principal_id
   WHERE m.id = _modelo_id
     AND m.tenant_id = _tenant;
  v_acessorio := coalesce(v_acessorio, false);

  -- Validacao FECHADA: toda conferencia de tipo usa IS DISTINCT FROM (chave que falta = NULL, e NULL nao pode passar como valido).
  FOR v_it IN SELECT a.value FROM jsonb_array_elements(_linhas) WITH ORDINALITY AS a(value, ord) ORDER BY a.ord LOOP
    IF jsonb_typeof(v_it) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: item' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_it) AS k(c) WHERE k.c NOT IN ('chave', 'rotulo', 'manual', 'medidas')) THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: item' USING ERRCODE = 'P0001';
    END IF;

    IF jsonb_typeof(v_it -> 'chave') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: chave' USING ERRCODE = 'P0001';
    END IF;
    v_chave := btrim(v_it ->> 'chave');
    IF v_chave IS NULL OR v_chave !~ '^[a-z0-9][a-z0-9_-]{0,79}$' OR v_chave = ANY (v_chaves_vistas) THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: chave' USING ERRCODE = 'P0001';
    END IF;
    v_chaves_vistas := v_chaves_vistas || v_chave;

    IF jsonb_typeof(v_it -> 'rotulo') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: rotulo' USING ERRCODE = 'P0001';
    END IF;
    v_rotulo := regexp_replace(v_it ->> 'rotulo', '^' || c_esp || '+|' || c_esp || '+$', '', 'g');
    IF v_rotulo IS NULL OR v_rotulo = '' OR char_length(v_rotulo) > 120 THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: rotulo' USING ERRCODE = 'P0001';
    END IF;

    IF jsonb_typeof(v_it -> 'manual') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: manual' USING ERRCODE = 'P0001';
    END IF;
    v_manual := (v_it ->> 'manual')::boolean;
    IF v_manual THEN
      -- linha manual nunca usa a chave de uma linha padrao
      IF v_chave IN ('ombro_a_ombro', 'busto', 'cintura', 'quadril', 'comprimento_total') THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: chave_padrao' USING ERRCODE = 'P0001';
      END IF;
      -- o rotulo da linha manual nao pode ser o de uma das 5 linhas padrao (presente ou nao no pacote) nem o de outra linha manual:
      -- comparado sem maiuscula e com cada trecho de espaco em branco virando um espaco so. No Acessorio (sem as 5 linhas padrao) so conta o de outra manual.
      v_rotulo_cmp := lower(regexp_replace(v_rotulo, c_esp || '+', ' ', 'g'));
      IF (NOT v_acessorio AND v_rotulo_cmp IN ('ombro a ombro', 'busto', 'cintura', 'quadril', 'comprimento total')) OR v_rotulo_cmp = ANY (v_rotulos_manuais) THEN
        RAISE EXCEPTION 'cq_pcp_rotulo_repetido' USING ERRCODE = 'P0001';
      END IF;
      v_rotulos_manuais := v_rotulos_manuais || v_rotulo_cmp;
    ELSE
      -- linha padrao: so as 5 chaves, e o rotulo e sempre o canonico da chave (o que o cliente mandou e ignorado)
      v_rotulo := CASE v_chave
        WHEN 'ombro_a_ombro' THEN 'OMBRO A OMBRO'
        WHEN 'busto' THEN 'BUSTO'
        WHEN 'cintura' THEN 'CINTURA'
        WHEN 'quadril' THEN 'QUADRIL'
        WHEN 'comprimento_total' THEN 'COMPRIMENTO TOTAL'
        ELSE NULL
      END;
      IF v_rotulo IS NULL THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: chave_padrao' USING ERRCODE = 'P0001';
      END IF;
    END IF;

    IF jsonb_typeof(v_it -> 'medidas') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: medidas' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_array_length(v_it -> 'medidas') > 40 THEN
      RAISE EXCEPTION 'cq_pcp_linhas_invalidas: medidas' USING ERRCODE = 'P0001';
    END IF;

    v_tams_vistos := ARRAY[]::text[];
    v_medidas_norm := '[]'::jsonb;
    FOR v_med IN SELECT m.value FROM jsonb_array_elements(v_it -> 'medidas') WITH ORDINALITY AS m(value, ord) ORDER BY m.ord LOOP
      IF jsonb_typeof(v_med) IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: medida' USING ERRCODE = 'P0001';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_med) AS k(c) WHERE k.c NOT IN ('tam', 'cm')) THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: medida' USING ERRCODE = 'P0001';
      END IF;
      IF jsonb_typeof(v_med -> 'tam') IS DISTINCT FROM 'string' THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: tam' USING ERRCODE = 'P0001';
      END IF;
      v_tam := regexp_replace(v_med ->> 'tam', '^' || c_esp || '+|' || c_esp || '+$', '', 'g');
      IF v_tam IS NULL OR v_tam = '' OR char_length(v_tam) > 40 OR v_tam = ANY (v_tams_vistos) THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: tam' USING ERRCODE = 'P0001';
      END IF;
      v_tams_vistos := v_tams_vistos || v_tam;

      IF (v_med -> 'cm') IS NULL OR jsonb_typeof(v_med -> 'cm') = 'null' THEN
        CONTINUE;
      END IF;
      IF jsonb_typeof(v_med -> 'cm') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: cm' USING ERRCODE = 'P0001';
      END IF;
      v_cm_val := (v_med ->> 'cm')::numeric;
      -- no maximo 2 casas no TEXTO da entrada (38.500 ou 38.5 seguido de milhares de zeros sao recusados), de 0 a 9999
      IF v_cm_val < 0 OR v_cm_val > 9999 OR scale(v_cm_val) > 2 THEN
        RAISE EXCEPTION 'cq_pcp_linhas_invalidas: cm' USING ERRCODE = 'P0001';
      END IF;
      -- guarda o valor canonico: sem zero sobrando (38.50 vira 38.5, 38.00 vira 38)
      v_cm_val := trim_scale(round(v_cm_val, 2));
      v_medidas_norm := v_medidas_norm || jsonb_build_array(jsonb_build_object('tam', v_tam, 'cm', v_cm_val));
      v_tem_medida := true;
    END LOOP;

    v_linhas_arr := v_linhas_arr || jsonb_build_object(
      'chave', v_chave,
      'rotulo', v_rotulo,
      'manual', v_manual,
      'medidas', v_medidas_norm
    );
  END LOOP;

  SELECT coalesce(jsonb_agg(x), '[]'::jsonb) INTO v_linhas_norm FROM unnest(v_linhas_arr) AS x;

  -- Confirmar exige pelo menos uma medida (cm = 0 conta; celula vazia nao): conferido sobre o que sobrou da normalizacao, antes de qualquer escrita.
  IF coalesce(_confirmar, false) AND NOT v_tem_medida THEN
    RAISE EXCEPTION 'cq_pcp_sem_medida' USING ERRCODE = 'P0001';
  END IF;

  -- Salvar rascunho IDENTICO ao que ja esta gravado (mesmas linhas, linha ja existente, sem confirmar): nao grava nada, o contador de revisao nao sobe e a Auditoria nao ganha linha.
  -- Vem DEPOIS da conferencia de revisao (quem salva por cima de outra pessoa continua levando o conflito) e antes de qualquer escrita.
  IF v_tem_linha AND NOT coalesce(_confirmar, false) AND v_row.linhas IS NOT DISTINCT FROM v_linhas_norm THEN
    RETURN jsonb_build_object(
      'id', v_row.id,
      'modelo_id', _modelo_id,
      'status', v_row.status,
      'linhas', v_row.linhas,
      'rev', v_row.rev,
      'confirmado_em', v_row.confirmado_em,
      'confirmado_por_nome', v_row.confirmado_por_nome,
      'reaberto_em', v_row.reaberto_em,
      'reaberto_por_nome', v_row.reaberto_por_nome
    );
  END IF;

  SELECT coalesce(nullif(btrim(u.nome), ''), nullif(btrim(u.email), ''), 'Sem nome')
    INTO v_autor
    FROM public.users u
   WHERE u.id = v_uid;
  v_autor := coalesce(v_autor, 'Sem nome');
  v_status := CASE WHEN coalesce(_confirmar, false) THEN 'confirmado' ELSE 'pendente' END;

  -- Registro da acao (uma linha por acao, com autor): o que mudou, de/para. Sem linha gravada ainda, o "de" e nulo (v_row sai toda nula).
  -- Confirmar leva o estado (e as linhas so se mudaram); o rascunho nunca muda o estado e leva so as linhas.
  IF v_status = 'confirmado' THEN
    v_verbo := 'editou';
    v_desc := 'Confirmou CQ do PCP';
    v_dados := jsonb_build_object('status', jsonb_build_object('de', v_row.status, 'para', v_status));
    IF v_row.linhas IS DISTINCT FROM v_linhas_norm THEN
      v_dados := v_dados || jsonb_build_object('linhas', jsonb_build_object('de', v_row.linhas, 'para', v_linhas_norm));
    END IF;
  ELSE
    v_verbo := 'salvou';
    v_desc := 'Salvou CQ do PCP';
    v_dados := jsonb_build_object('linhas', jsonb_build_object('de', v_row.linhas, 'para', v_linhas_norm));
  END IF;

  -- So a escrita da tabela fica sem o registro automatico de campo (o registro da acao, abaixo, o substitui); o valor de antes volta logo depois.
  v_sil := coalesce(current_setting('app.audit_silencio', true), '');
  PERFORM set_config('app.audit_silencio', CASE WHEN v_sil = '' THEN 'producao_cq_pcp' ELSE v_sil || ',producao_cq_pcp' END, true);

  IF NOT v_tem_linha THEN
    INSERT INTO public.producao_cq_pcp (
      tenant_id, modelo_id, status, linhas,
      confirmado_em, confirmado_por, confirmado_por_nome,
      rev, created_at, updated_at
    ) VALUES (
      _tenant, _modelo_id, v_status, v_linhas_norm,
      CASE WHEN v_status = 'confirmado' THEN v_agora ELSE NULL END,
      CASE WHEN v_status = 'confirmado' THEN v_uid ELSE NULL END,
      CASE WHEN v_status = 'confirmado' THEN v_autor ELSE NULL END,
      1, v_agora, v_agora
    )
    RETURNING id, status, rev, confirmado_em, confirmado_por_nome, reaberto_em, reaberto_por_nome
    INTO v_id, v_status_out, v_rev_out, v_conf_em, v_conf_nome, v_reab_em, v_reab_nome;
  ELSE
    UPDATE public.producao_cq_pcp q
       SET status = v_status,
           linhas = v_linhas_norm,
           confirmado_em = CASE WHEN v_status = 'confirmado' THEN v_agora ELSE q.confirmado_em END,
           confirmado_por = CASE WHEN v_status = 'confirmado' THEN v_uid ELSE q.confirmado_por END,
           confirmado_por_nome = CASE WHEN v_status = 'confirmado' THEN v_autor ELSE q.confirmado_por_nome END,
           rev = q.rev + 1,
           updated_at = v_agora
     WHERE q.id = v_row.id
       AND q.tenant_id = _tenant
    RETURNING q.id, q.status, q.rev, q.confirmado_em, q.confirmado_por_nome, q.reaberto_em, q.reaberto_por_nome
    INTO v_id, v_status_out, v_rev_out, v_conf_em, v_conf_nome, v_reab_em, v_reab_nome;
  END IF;

  PERFORM set_config('app.audit_silencio', v_sil, true);
  -- registro CRITICO: sem ele a gravacao volta (o registro da acao e o unico que diz quem confirmou e quando)
  PERFORM public._audit_acao(v_verbo, 'CQ do PCP', 'producao_cq_pcp', _modelo_id, _tenant, v_desc, v_dados, true);

  RETURN jsonb_build_object(
    'id', v_id,
    'modelo_id', _modelo_id,
    'status', v_status_out,
    'linhas', v_linhas_norm,
    'rev', v_rev_out,
    'confirmado_em', v_conf_em,
    'confirmado_por_nome', v_conf_nome,
    'reaberto_em', v_reab_em,
    'reaberto_por_nome', v_reab_nome
  );
END
$function$;

REVOKE EXECUTE ON FUNCTION public._salvar_cq_pcp_core(uuid, uuid, jsonb, boolean, integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.salvar_cq_pcp(_modelo_id uuid, _linhas jsonb, _confirmar boolean DEFAULT false, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('producao');
  IF NOT public.user_can_view('producao_cq_pcp') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: producao_cq_pcp' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('producao_cq_pcp');
  RETURN public._salvar_cq_pcp_core(public.get_user_tenant_id(), _modelo_id, _linhas, coalesce(_confirmar, false), _rev_base);
END
$function$;

REVOKE EXECUTE ON FUNCTION public.salvar_cq_pcp(uuid, jsonb, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.salvar_cq_pcp(uuid, jsonb, boolean, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._reabrir_cq_pcp_core(_tenant uuid, _modelo_id uuid, _rev_base integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_autor text;
  v_row public.producao_cq_pcp%ROWTYPE;
  v_agora timestamptz := now();
  v_id uuid;
  v_status_out text;
  v_linhas_out jsonb;
  v_rev_out integer;
  v_conf_em timestamptz;
  v_conf_nome text;
  v_reab_em timestamptz;
  v_reab_nome text;
  v_sil text;
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  IF _modelo_id IS NULL THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  PERFORM 1 FROM public.modelos m WHERE m.id = _modelo_id AND m.tenant_id = _tenant FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'nao_encontrado: modelo' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('cq_pcp:' || _modelo_id::text, 0));

  SELECT * INTO v_row
    FROM public.producao_cq_pcp q
   WHERE q.modelo_id = _modelo_id
     AND q.tenant_id = _tenant
   FOR UPDATE;

  IF NOT FOUND THEN
    IF _rev_base IS NOT NULL AND _rev_base <> 0 THEN
      RAISE EXCEPTION 'conflito_versao: cq_pcp' USING ERRCODE = 'P0409';
    END IF;
    RAISE EXCEPTION 'cq_pcp_nao_confirmado' USING ERRCODE = 'P0001';
  END IF;

  IF _rev_base IS DISTINCT FROM v_row.rev THEN
    RAISE EXCEPTION 'conflito_versao: cq_pcp' USING ERRCODE = 'P0409';
  END IF;

  IF v_row.status <> 'confirmado' THEN
    RAISE EXCEPTION 'cq_pcp_nao_confirmado' USING ERRCODE = 'P0001';
  END IF;

  SELECT coalesce(nullif(btrim(u.nome), ''), nullif(btrim(u.email), ''), 'Sem nome')
    INTO v_autor
    FROM public.users u
   WHERE u.id = v_uid;
  v_autor := coalesce(v_autor, 'Sem nome');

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
   WHERE q.id = v_row.id
     AND q.tenant_id = _tenant
  RETURNING q.id, q.status, q.linhas, q.rev, q.confirmado_em, q.confirmado_por_nome, q.reaberto_em, q.reaberto_por_nome
  INTO v_id, v_status_out, v_linhas_out, v_rev_out, v_conf_em, v_conf_nome, v_reab_em, v_reab_nome;

  PERFORM set_config('app.audit_silencio', v_sil, true);
  -- registro CRITICO: sem ele a reabertura volta (o registro da acao e o unico que diz quem reabriu e quando)
  PERFORM public._audit_acao('editou', 'CQ do PCP', 'producao_cq_pcp', _modelo_id, _tenant, 'Reabriu CQ do PCP', jsonb_build_object('status', jsonb_build_object('de', v_row.status, 'para', v_status_out)), true);

  RETURN jsonb_build_object(
    'id', v_id,
    'modelo_id', _modelo_id,
    'status', v_status_out,
    'linhas', v_linhas_out,
    'rev', v_rev_out,
    'confirmado_em', v_conf_em,
    'confirmado_por_nome', v_conf_nome,
    'reaberto_em', v_reab_em,
    'reaberto_por_nome', v_reab_nome
  );
END
$function$;

REVOKE EXECUTE ON FUNCTION public._reabrir_cq_pcp_core(uuid, uuid, integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.reabrir_cq_pcp(_modelo_id uuid, _rev_base integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Nao autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('producao');
  IF NOT public.user_can_view('producao_cq_pcp') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: producao_cq_pcp' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('producao_cq_pcp');
  RETURN public._reabrir_cq_pcp_core(public.get_user_tenant_id(), _modelo_id, _rev_base);
END
$function$;

REVOKE EXECUTE ON FUNCTION public.reabrir_cq_pcp(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reabrir_cq_pcp(uuid, integer) TO authenticated, service_role;

-- 5) Gatilhos em public.producao_cq_pcp (unicidade 1:1 sem UNIQUE, loja da FK modelo_id e Auditoria)
DO $trg$
BEGIN
  -- 1:1 por modelo_id, por GATILHO (nunca UNIQUE), no INSERT E no UPDATE de modelo_id (o mesmo molde de cad.modelo_id e controle_qualidade.cad_id, 20260619430000): so o INSERT deixaria o UPDATE do dono da tabela
  -- criar 2 linhas para um modelo. CREATE OR REPLACE (e nao IF NOT EXISTS): reaplicar a ida por cima do estado NEUTRO do _down, que deixa o gatilho de pe, tem de trocar um gatilho antigo so de INSERT.
  CREATE OR REPLACE TRIGGER trg_producao_cq_pcp_unico
    BEFORE INSERT OR UPDATE OF modelo_id ON public.producao_cq_pcp
    FOR EACH ROW EXECUTE FUNCTION public._producao_cq_pcp_unico();
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.producao_cq_pcp'::regclass AND tgname = 'trg_aab_loja_fk_ins' AND NOT tgisinternal) THEN
    CREATE TRIGGER trg_aab_loja_fk_ins
      BEFORE INSERT ON public.producao_cq_pcp
      FOR EACH ROW EXECUTE FUNCTION public.fn_seg_loja_fk('modelo_id:modelos');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.producao_cq_pcp'::regclass AND tgname = 'trg_aab_loja_fk_upd' AND NOT tgisinternal) THEN
    CREATE TRIGGER trg_aab_loja_fk_upd
      BEFORE UPDATE ON public.producao_cq_pcp
      FOR EACH ROW WHEN (OLD.tenant_id IS DISTINCT FROM NEW.tenant_id OR OLD.modelo_id IS DISTINCT FROM NEW.modelo_id)
      EXECUTE FUNCTION public.fn_seg_loja_fk('modelo_id:modelos');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.producao_cq_pcp'::regclass AND tgname = 'audit_producao_cq_pcp' AND NOT tgisinternal) THEN
    CREATE TRIGGER audit_producao_cq_pcp
      AFTER INSERT OR DELETE OR UPDATE ON public.producao_cq_pcp
      FOR EACH ROW EXECUTE FUNCTION public.fn_audit();
  END IF;
END
$trg$;

-- 6) Pos-condicoes (tudo menos a policy, que e o ultimo comando antes do COMMIT)
DO $pos$
DECLARE
  v_o oid;
  r record;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM '7bfbf7431d63bddab711878ce6adefb5' THEN
    RAISE EXCEPTION 'cqpcp999900_pos: salvar_config_loja nao ficou no texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))
     IS DISTINCT FROM current_setting('app.cqpcp999900_antes', true) THEN
    RAISE EXCEPTION 'cqpcp999900_pos: ACL ou atributos de salvar_config_loja mudaram' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN SELECT * FROM (VALUES
      ('public._producao_cq_pcp_unico()', '0a47dc9977d09aace2796fbf7cfccbca'),
      ('public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)', '9a3668fb0ad341b6dc49f7edaf3aabcd'),
      ('public.salvar_cq_pcp(uuid,jsonb,boolean,integer)', '357075233263524243628d759f728543'),
      ('public._reabrir_cq_pcp_core(uuid,uuid,integer)', '3a4994f8cb0bb8d8c30521336a7ecf11'),
      ('public.reabrir_cq_pcp(uuid,integer)', '92ac1a3fb5e51730679a934e49346af9')
    ) AS f(sig, depois)
  LOOP
    v_o := to_regprocedure(r.sig);
    IF v_o IS NULL OR md5(pg_get_functiondef(v_o)) IS DISTINCT FROM r.depois THEN
      RAISE EXCEPTION 'cqpcp999900_pos: % nao ficou no DEPOIS esperado', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_o AND p.prosecdef AND p.proconfig = ARRAY['search_path=public']) THEN
      RAISE EXCEPTION 'cqpcp999900_pos: % fora do padrao DEFINER/search_path', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a WHERE p.oid = v_o AND a.grantee = 0) THEN
      RAISE EXCEPTION 'cqpcp999900_pos: PUBLIC com EXECUTE em %', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  FOREACH v_o IN ARRAY ARRAY[
    to_regprocedure('public._producao_cq_pcp_unico()'),
    to_regprocedure('public._salvar_cq_pcp_core(uuid,uuid,jsonb,boolean,integer)'),
    to_regprocedure('public._reabrir_cq_pcp_core(uuid,uuid,integer)')
  ]::oid[] LOOP
    IF has_function_privilege('anon', v_o, 'EXECUTE') OR has_function_privilege('authenticated', v_o, 'EXECUTE') THEN
      RAISE EXCEPTION 'cqpcp999900_pos: funcao interna executavel por anon ou authenticated (%)' , v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  FOREACH v_o IN ARRAY ARRAY[
    to_regprocedure('public.salvar_cq_pcp(uuid,jsonb,boolean,integer)'),
    to_regprocedure('public.reabrir_cq_pcp(uuid,integer)')
  ]::oid[] LOOP
    IF has_function_privilege('anon', v_o, 'EXECUTE')
       OR NOT has_function_privilege('authenticated', v_o, 'EXECUTE')
       OR NOT has_function_privilege('service_role', v_o, 'EXECUTE') THEN
      RAISE EXCEPTION 'cqpcp999900_pos: grants de EXECUTE errados nos wrappers (%)' , v_o USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF NOT has_table_privilege('authenticated', 'public.producao_cq_pcp', 'SELECT')
     OR has_table_privilege('authenticated', 'public.producao_cq_pcp', 'INSERT')
     OR has_table_privilege('authenticated', 'public.producao_cq_pcp', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.producao_cq_pcp', 'DELETE')
     OR has_table_privilege('authenticated', 'public.producao_cq_pcp', 'TRUNCATE')
     OR has_table_privilege('anon', 'public.producao_cq_pcp', 'SELECT')
     OR has_table_privilege('anon', 'public.producao_cq_pcp', 'INSERT')
     OR has_table_privilege('anon', 'public.producao_cq_pcp', 'UPDATE')
     OR has_table_privilege('anon', 'public.producao_cq_pcp', 'DELETE') THEN
    RAISE EXCEPTION 'cqpcp999900_pos: privilegios de producao_cq_pcp errados (authenticated so SELECT; anon nada)' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.producao_cq_pcp'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity AND c.relreplident = 'f') THEN
    RAISE EXCEPTION 'cqpcp999900_pos: producao_cq_pcp fora do esperado (RLS ligada sem FORCE, REPLICA IDENTITY FULL)' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.producao_cq_pcp'::regclass AND k.contype = 'u') THEN
    RAISE EXCEPTION 'cqpcp999900_pos: UNIQUE encontrada em producao_cq_pcp (quebraria embed array do PostgREST)' USING ERRCODE = 'P0001';
  END IF;

  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = 'public.producao_cq_pcp'::regclass AND NOT t.tgisinternal AND t.tgenabled::text = 'O'
         AND t.tgname IN ('trg_producao_cq_pcp_unico', 'trg_aab_loja_fk_ins', 'trg_aab_loja_fk_upd', 'audit_producao_cq_pcp')) <> 4 THEN
    RAISE EXCEPTION 'cqpcp999900_pos: gatilhos obrigatorios ausentes ou desabilitados em producao_cq_pcp' USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.producao_cq_pcp'::regclass AND t.tgname = 'trg_producao_cq_pcp_unico' AND NOT t.tgisinternal
                    AND pg_get_triggerdef(t.oid) LIKE '% BEFORE INSERT OR UPDATE OF modelo_id ON public.producao_cq_pcp FOR EACH ROW %') THEN
    RAISE EXCEPTION 'cqpcp999900_pos: o gatilho 1:1 de producao_cq_pcp nao cobre INSERT e UPDATE OF modelo_id (so o INSERT deixaria o UPDATE criar 2 linhas para um modelo)' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'producao_cq_pcp') THEN
    RAISE EXCEPTION 'cqpcp999900_pos: producao_cq_pcp fora da publicacao supabase_realtime' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- 7) POLICY (ULTIMO comando antes do COMMIT: supautils.policy_grants segura AccessExclusive em auth/storage/realtime ate o COMMIT)
DO $pol$
DECLARE
  v_qual text;
  v_esperado constant text := '((tenant_id = get_user_tenant_id()) AND ( SELECT user_can_view(''producao_cq_pcp''::text) AS user_can_view))';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'producao_cq_pcp' AND policyname = 'producao_cq_pcp_sel') THEN
    CREATE POLICY producao_cq_pcp_sel ON public.producao_cq_pcp
      FOR SELECT
      USING (tenant_id = public.get_user_tenant_id() AND (SELECT public.user_can_view('producao_cq_pcp')));
  END IF;
  SELECT replace(coalesce(p.qual, ''), 'public.', '') INTO v_qual
    FROM pg_policies p
   WHERE p.schemaname = 'public' AND p.tablename = 'producao_cq_pcp' AND p.policyname = 'producao_cq_pcp_sel'
     AND p.cmd = 'SELECT' AND p.permissive = 'PERMISSIVE' AND p.roles = '{public}'::name[] AND p.with_check IS NULL;
  IF v_qual IS DISTINCT FROM v_esperado THEN
    RAISE EXCEPTION 'cqpcp999900_pos: policy producao_cq_pcp_sel divergente (%)' , coalesce(v_qual, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$pol$;

NOTIFY pgrst, 'reload schema';
COMMIT;
