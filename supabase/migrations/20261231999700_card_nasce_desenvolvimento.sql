-- CARD NASCE DIRETO NO DESENVOLVIMENTO (Deploy E, parte c / E4) - configuravel na Config da Loja por tipo de card (PP, PA, PI).
-- O QUE FAZ:
--   1) 3 colunas booleanas em public.tenant_config (todas NOT NULL DEFAULT false, zero mudanca para quem nao ligar):
--      nasce_dev_pp (Producao Propria / interno), nasce_dev_pa (Produto Acabado / revenda), nasce_dev_pi (Produto Importado).
--   2) salvar_config_loja(uuid,jsonb,jsonb,boolean) redefinida sobre o texto da 999500: as 3 chaves entram em c_permitidas, na validacao booleana
--      (P0001 'nasce_dev_config_invalida: <coluna>') e no UPDATE estatico (compare-and-set por coluna P0409 e Auditoria nativos).
--   3) public.fn_modelo_nasce_desenvolvimento() + gatilho trg_modelo_00_nasce_dev (BEFORE INSERT ON public.modelos FOR EACH ROW):
--      quando a chave do tipo (interno->pp, revenda->pa, importado->pi) esta ligada na loja e o card nao nasce reprovado nem ja enviado,
--      preenche ordem_criacao_enviada = true, ordem_criacao_enviada_at = created_at, status_planejamento ('aprovado' fica, resto vira 'planejado') e
--      status_desenvolvimento = 1a coluna ativa (nao reprovado) do fluxo daquela origem na loja (fallback 'em_modelagem').
--      Roda ANTES de trg_modelo_ref_auto (ordem alfabetica). Em PA/PI preserva fn_modelo_ref_auto INTOCADA (md5 6d68b20b0e5086a9a9dc0c87a8b42c69):
--      se NEW.ref ja veio do produto, popula a sombra NEW.ref_auto para nao consumir _modelo_ref_next_num; se NEW.ref veio vazia (criacao pelo Sheet),
--      gera a REF oficial do comprado (_ref_montar_sigla para acabado/importado + _produto_*_ref_next) em NEW.ref e NEW.ref_auto.
--   4) public.fn_grade_programada_nasce_dev() + gatilho trg_grade_programada_nasce_dev (AFTER INSERT ON public.modelo_grades REFERENCING NEW TABLE AS novas FOR EACH STATEMENT):
--      congela grades_programada = grades na 1a onda de grade de um card que nasceu direto no Desenvolvimento (ordem_criacao_enviada_at = created_at),
--      preservando NULL em variantes adicionadas em salvamentos posteriores quando o card ja tem Programada congelada (paridade F5-2).
-- TRAVAS / JANELA: ADD COLUMN em tenant_config + CREATE TRIGGER em modelos e modelo_grades usam lock_timeout 1500ms com ate 3 tentativas. HORARIO CALMO.
--   Banco ANTES do site; entra DEPOIS da 999600 na ida do Deploy E e sai ANTES dela na volta LIFO.
-- VOLTA:
--   - FREIO sem trava de tabela: supabase/rollback/20261231999700_card_nasce_desenvolvimento_down.sql (devolve salvar_config_loja ao texto da 999500 e deixa as 2 funcoes de gatilho neutras).
--   - DROP opcional em horario calmo: supabase/rollback/20261231999700_card_nasce_desenvolvimento_down_drop.sql (exige SET app.confirmo_apagar_nasce_dev='sim').
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>.
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public.salvar_config_loja(uuid,jsonb,jsonb,boolean)
--       ANTES  3ec8cdbdc0cd3e57e639d77d9ee472d4   (= DEPOIS da 999500)
--       DEPOIS e7133f6e7e2ae345b50598ba56ace974
--   public.fn_modelo_nasce_desenvolvimento()
--       DEPOIS 71514351746272af473e1c974abf23b6
--       NEUTRO 3a055122a48f91b72d970b61374198be
--   public.fn_grade_programada_nasce_dev()
--       DEPOIS af7be6220718743800f7acfac8ebd8bd
--       NEUTRO 528fb74aa53047e6201c5ee620379070
--   public.fn_modelo_ref_auto() (so conferida, NAO alterada)
--       FIXO   6d68b20b0e5086a9a9dc0c87a8b42c69
-- =======================================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
  c text;
BEGIN
  IF to_regclass('public.tenant_config') IS NULL
     OR to_regclass('public.modelos') IS NULL
     OR to_regclass('public.modelo_grades') IS NULL
     OR to_regprocedure('public._kanban_norm(text)') IS NULL
     OR to_regprocedure('public._kanban_fluxo(jsonb,boolean)') IS NULL
     OR to_regprocedure('public._ref_montar_sigla(uuid,text,uuid,uuid,uuid,uuid)') IS NULL
     OR to_regprocedure('public._ref_juntar(uuid,text,text)') IS NULL
     OR to_regprocedure('public._ref_num_fmt(uuid,bigint)') IS NULL
     OR to_regprocedure('public._produto_acabado_ref_next(uuid)') IS NULL
     OR to_regprocedure('public._produto_importado_ref_next(uuid)') IS NULL
     OR to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)') IS NULL
     OR to_regprocedure('public.fn_modelo_ref_auto()') IS NULL THEN
    RAISE EXCEPTION 'nascedev9997_dep: objeto de base ausente (tenant_config, modelos, modelo_grades, helpers de kanban/REF ou salvar_config_loja)' USING ERRCODE = 'P0001';
  END IF;

  v := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
  IF v IS DISTINCT FROM '3ec8cdbdc0cd3e57e639d77d9ee472d4' AND v IS DISTINCT FROM 'e7133f6e7e2ae345b50598ba56ace974' THEN
    RAISE EXCEPTION 'nascedev9997_fn: public.salvar_config_loja(uuid,jsonb,jsonb,boolean) com texto inesperado (md5 %) - a 999500 precisa estar viva e nada mais por cima', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;

  v := md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_ref_auto()')));
  IF v IS DISTINCT FROM '6d68b20b0e5086a9a9dc0c87a8b42c69' THEN
    RAISE EXCEPTION 'nascedev9997_dep: public.fn_modelo_ref_auto() com md5 inesperado (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;

  IF to_regprocedure('public.fn_modelo_nasce_desenvolvimento()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_nasce_desenvolvimento()')));
    IF v IS DISTINCT FROM '71514351746272af473e1c974abf23b6' AND v IS DISTINCT FROM '3a055122a48f91b72d970b61374198be' THEN
      RAISE EXCEPTION 'nascedev9997_fn: public.fn_modelo_nasce_desenvolvimento() ja existe com texto inesperado (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF to_regprocedure('public.fn_grade_programada_nasce_dev()') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public.fn_grade_programada_nasce_dev()')));
    IF v IS DISTINCT FROM 'af7be6220718743800f7acfac8ebd8bd' AND v IS DISTINCT FROM '528fb74aa53047e6201c5ee620379070' THEN
      RAISE EXCEPTION 'nascedev9997_fn: public.fn_grade_programada_nasce_dev() ja existe com texto inesperado (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;

  FOREACH c IN ARRAY ARRAY['nasce_dev_pp', 'nasce_dev_pa', 'nasce_dev_pi'] LOOP
    IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = c AND NOT attisdropped)
       AND NOT EXISTS (
         SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
          WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = c AND NOT a.attisdropped
            AND format_type(a.atttypid, a.atttypmod) = 'boolean' AND a.attnotnull AND pg_get_expr(d.adbin, d.adrelid) = 'false') THEN
      RAISE EXCEPTION 'nascedev9997_col: tenant_config.% existe com outra forma (esperado boolean NOT NULL DEFAULT false)', c USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_modelo_00_nasce_dev' AND NOT tgisinternal)
     AND (SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text
            FROM pg_trigger t WHERE t.tgrelid = 'public.modelos'::regclass AND t.tgname = 'trg_modelo_00_nasce_dev' AND NOT t.tgisinternal)
         IS DISTINCT FROM 'CREATE TRIGGER trg_modelo_00_nasce_dev BEFORE INSERT ON modelos FOR EACH ROW EXECUTE FUNCTION fn_modelo_nasce_desenvolvimento()|O' THEN
    RAISE EXCEPTION 'nascedev9997_trg: trg_modelo_00_nasce_dev existe divergente em modelos' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_grade_programada_nasce_dev' AND NOT tgisinternal)
     AND (SELECT replace(pg_get_triggerdef(t.oid), 'public.', '') || '|' || t.tgenabled::text
            FROM pg_trigger t WHERE t.tgrelid = 'public.modelo_grades'::regclass AND t.tgname = 'trg_grade_programada_nasce_dev' AND NOT t.tgisinternal)
         IS DISTINCT FROM 'CREATE TRIGGER trg_grade_programada_nasce_dev AFTER INSERT ON modelo_grades REFERENCING NEW TABLE AS novas FOR EACH STATEMENT EXECUTE FUNCTION fn_grade_programada_nasce_dev()|O' THEN
    RAISE EXCEPTION 'nascedev9997_trg: trg_grade_programada_nasce_dev existe divergente em modelo_grades' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.nascedev9997_antes', (
    SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid)
      FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')), true);
END
$guarda$;

-- 1) As 3 colunas de tenant_config (atomicas, ate 3 tentativas, idempotente)
DO $col$
DECLARE
  i int;
BEGIN
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('nasce_dev_pp', 'nasce_dev_pa', 'nasce_dev_pi') AND NOT attisdropped) = 3 THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      ALTER TABLE public.tenant_config
        ADD COLUMN IF NOT EXISTS nasce_dev_pp boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS nasce_dev_pa boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS nasce_dev_pi boolean NOT NULL DEFAULT false;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$col$;

COMMENT ON COLUMN public.tenant_config.nasce_dev_pp IS 'Card de Producao Propria (origem interno) nasce direto na 1a coluna do kanban de Desenvolvimento (ordem_criacao_enviada = true). Gravado por salvar_config_loja.';
COMMENT ON COLUMN public.tenant_config.nasce_dev_pa IS 'Card de Produto Acabado (origem revenda) nasce direto na 1a coluna do kanban dos comprados (ordem_criacao_enviada = true). Gravado por salvar_config_loja.';
COMMENT ON COLUMN public.tenant_config.nasce_dev_pi IS 'Card de Produto Importado (origem importado) nasce direto na 1a coluna do kanban dos comprados (ordem_criacao_enviada = true). Gravado por salvar_config_loja.';

-- 2) salvar_config_loja com as 3 colunas novas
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
    'nasce_dev_pp', 'nasce_dev_pa', 'nasce_dev_pi'];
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
    nasce_dev_pi = CASE WHEN v_m ? 'nasce_dev_pi' THEN (v_m ->> 'nasce_dev_pi')::boolean ELSE nasce_dev_pi END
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

-- 3) Funcoes de gatilho (SECURITY DEFINER, search_path = public, EXECUTE revogado de PUBLIC, anon e authenticated)
CREATE OR REPLACE FUNCTION public.fn_modelo_nasce_desenvolvimento()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_origem text := coalesce(NEW.origem, 'interno');
  v_comprado boolean := v_origem IN ('revenda', 'importado');
  v_ligado boolean := false;
  v_sk jsonb;
  v_rk jsonb;
  v_col1 text;
  v_grupo_id uuid;
  v_sig text;
  v_num bigint;
BEGIN
  IF NEW.tenant_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF coalesce(NEW.ordem_criacao_enviada, false) THEN
    RETURN NEW;
  END IF;
  IF public._kanban_norm(NEW.status_planejamento) = 'reprovado'
     OR public._kanban_norm(NEW.status_desenvolvimento) = 'reprovado' THEN
    RETURN NEW;
  END IF;

  SELECT CASE
           WHEN v_origem = 'revenda' THEN coalesce(tc.nasce_dev_pa, false)
           WHEN v_origem = 'importado' THEN coalesce(tc.nasce_dev_pi, false)
           ELSE coalesce(tc.nasce_dev_pp, false)
         END,
         tc.status_kanban,
         tc.revenda_kanban_colunas
    INTO v_ligado, v_sk, v_rk
    FROM public.tenant_config tc
   WHERE tc.tenant_id = NEW.tenant_id;

  IF NOT coalesce(v_ligado, false) THEN
    RETURN NEW;
  END IF;

  SELECT u.k
    INTO v_col1
    FROM unnest(public._kanban_fluxo(
           jsonb_build_object('status_kanban', v_sk, 'revenda_kanban_colunas', v_rk),
           v_comprado)) AS u(k)
   WHERE public._kanban_norm(u.k) <> 'reprovado'
     AND btrim(u.k) <> ''
   LIMIT 1;

  v_col1 := coalesce(nullif(btrim(v_col1), ''), 'em_modelagem');

  NEW.created_at := coalesce(NEW.created_at, now());
  NEW.ordem_criacao_enviada := true;
  NEW.ordem_criacao_enviada_at := coalesce(NEW.ordem_criacao_enviada_at, NEW.created_at);
  NEW.status_planejamento := CASE WHEN NEW.status_planejamento = 'aprovado' THEN 'aprovado' ELSE 'planejado' END;
  NEW.status_desenvolvimento := v_col1;

  IF v_comprado THEN
    IF coalesce(btrim(NEW.ref), '') = '' AND NEW.categoria_principal_id IS NOT NULL THEN
      SELECT c.grupo_id INTO v_grupo_id
        FROM public.categorias_produto c
       WHERE c.id = NEW.categoria_principal_id
         AND c.tenant_id = NEW.tenant_id;
      IF v_grupo_id IS NOT NULL THEN
        v_sig := public._ref_montar_sigla(
          NEW.tenant_id,
          CASE WHEN v_origem = 'revenda' THEN 'acabado' ELSE 'importado' END,
          v_grupo_id,
          NEW.categoria_principal_id,
          NEW.subcategoria1_id,
          NEW.subcategoria2_id);
        IF v_sig IS NULL THEN
          IF public._grupo_eh_acessorio(v_grupo_id) THEN
            v_sig := substr(public._norm3((SELECT g.nome FROM public.grupos_produto g WHERE g.id = v_grupo_id AND g.tenant_id = NEW.tenant_id)), 1, 2)
                  || public._norm3((SELECT c.nome FROM public.categorias_produto c WHERE c.id = NEW.categoria_principal_id AND c.tenant_id = NEW.tenant_id));
          ELSE
            v_sig := substr(public._norm3((SELECT g.nome FROM public.grupos_produto g WHERE g.id = v_grupo_id AND g.tenant_id = NEW.tenant_id)), 1, 2)
                  || substr(public._norm3((SELECT c.nome FROM public.categorias_produto c WHERE c.id = NEW.categoria_principal_id AND c.tenant_id = NEW.tenant_id)), 1, 1)
                  || substr(public._norm3((SELECT s.nome FROM public.subcategorias1_produto s WHERE s.id = NEW.subcategoria1_id AND s.tenant_id = NEW.tenant_id)), 1, 2);
          END IF;
        END IF;
        v_num := CASE WHEN v_origem = 'revenda'
                      THEN public._produto_acabado_ref_next(NEW.tenant_id)
                      ELSE public._produto_importado_ref_next(NEW.tenant_id) END;
        NEW.ref := public._ref_juntar(NEW.tenant_id, v_sig, public._ref_num_fmt(NEW.tenant_id, v_num));
      END IF;
    END IF;
    IF coalesce(NEW.ref_auto, '') = '' AND coalesce(btrim(NEW.ref), '') <> '' THEN
      NEW.ref_auto := CASE WHEN NEW.ref ~ '[0-9]+$' THEN NEW.ref ELSE NEW.ref || '0' END;
    END IF;
  END IF;

  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_modelo_nasce_desenvolvimento() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fn_grade_programada_nasce_dev()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_ja text := coalesce(current_setting('app.nasce_dev_prog', true), '');
  v_novos text;
BEGIN
  SELECT string_agg(x.id_txt, ',')
    INTO v_novos
    FROM (
      SELECT DISTINCT m.id::text AS id_txt
        FROM novas n
        JOIN public.modelos m ON m.id = n.modelo_id
       WHERE n.grades_programada IS NULL
         AND coalesce(n.grade_total, 0) > 0
         AND m.ordem_criacao_enviada IS TRUE
         AND m.ordem_criacao_enviada_at IS NOT NULL
         AND m.ordem_criacao_enviada_at = m.created_at
         AND (m.created_at = now()
              OR position(m.id::text IN v_ja) > 0
              OR NOT EXISTS (
                SELECT 1
                  FROM public.modelo_grades g0
                 WHERE g0.modelo_id = m.id
                   AND g0.id NOT IN (SELECT n2.id FROM novas n2)
                   AND g0.grades_programada IS NOT NULL))
    ) AS x
   WHERE position(x.id_txt IN v_ja) = 0;

  IF v_novos IS NOT NULL AND v_novos <> '' THEN
    v_ja := CASE WHEN v_ja = '' THEN v_novos ELSE v_ja || ',' || v_novos END;
    PERFORM set_config('app.nasce_dev_prog', v_ja, true);
  END IF;

  IF v_ja <> '' THEN
    UPDATE public.modelo_grades mg
       SET grades_programada = mg.grades
      FROM novas n
     WHERE mg.id = n.id
       AND mg.grades_programada IS NULL
       AND coalesce(mg.grade_total, 0) > 0
       AND position(mg.modelo_id::text IN v_ja) > 0;
  END IF;

  RETURN NULL;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.fn_grade_programada_nasce_dev() FROM PUBLIC, anon, authenticated;

-- 4) Gatilhos em modelos (BEFORE INSERT, antes de trg_modelo_ref_auto) e modelo_grades (AFTER INSERT STATEMENT)
DO $trg$
DECLARE
  i int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_modelo_00_nasce_dev' AND NOT tgisinternal) THEN
    SET CONSTRAINTS ALL IMMEDIATE;
    SET CONSTRAINTS ALL DEFERRED;
    FOR i IN 1..3 LOOP
      BEGIN
        PERFORM set_config('lock_timeout', '1500ms', true);
        LOCK TABLE public.modelos IN SHARE ROW EXCLUSIVE MODE;
        CREATE TRIGGER trg_modelo_00_nasce_dev
          BEFORE INSERT ON public.modelos
          FOR EACH ROW EXECUTE FUNCTION public.fn_modelo_nasce_desenvolvimento();
        EXIT;
      EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
        IF i = 3 THEN RAISE; END IF;
        PERFORM pg_sleep(1);
      END;
    END LOOP;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_grade_programada_nasce_dev' AND NOT tgisinternal) THEN
    FOR i IN 1..3 LOOP
      BEGIN
        PERFORM set_config('lock_timeout', '1500ms', true);
        LOCK TABLE public.modelo_grades IN SHARE ROW EXCLUSIVE MODE;
        CREATE TRIGGER trg_grade_programada_nasce_dev
          AFTER INSERT ON public.modelo_grades
          REFERENCING NEW TABLE AS novas
          FOR EACH STATEMENT EXECUTE FUNCTION public.fn_grade_programada_nasce_dev();
        EXIT;
      EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
        IF i = 3 THEN RAISE; END IF;
        PERFORM pg_sleep(1);
      END;
    END LOOP;
  END IF;
END
$trg$;

-- 5) Pos-condicao: md5, ACL/atributos de salvar_config_loja, EXECUTE revogado das 2 funcoes de gatilho e ordem antes de trg_modelo_ref_auto
DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM 'e7133f6e7e2ae345b50598ba56ace974' THEN
    RAISE EXCEPTION 'nascedev9997_pos: salvar_config_loja nao ficou no texto esperado' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid)
        FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))
     IS DISTINCT FROM current_setting('app.nascedev9997_antes', true) THEN
    RAISE EXCEPTION 'nascedev9997_pos: ACL ou atributos de salvar_config_loja mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_nasce_desenvolvimento()'))) IS DISTINCT FROM '71514351746272af473e1c974abf23b6'
     OR md5(pg_get_functiondef(to_regprocedure('public.fn_grade_programada_nasce_dev()'))) IS DISTINCT FROM 'af7be6220718743800f7acfac8ebd8bd'
     OR md5(pg_get_functiondef(to_regprocedure('public.fn_modelo_ref_auto()'))) IS DISTINCT FROM '6d68b20b0e5086a9a9dc0c87a8b42c69' THEN
    RAISE EXCEPTION 'nascedev9997_pos: alguma funcao ficou fora do md5 esperado' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('public', 'public.fn_modelo_nasce_desenvolvimento()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_modelo_nasce_desenvolvimento()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_modelo_nasce_desenvolvimento()', 'EXECUTE')
     OR has_function_privilege('public', 'public.fn_grade_programada_nasce_dev()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_grade_programada_nasce_dev()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_grade_programada_nasce_dev()', 'EXECUTE') THEN
    RAISE EXCEPTION 'nascedev9997_pos: funcao de gatilho ficou com EXECUTE aberto (inv. 9)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT ('trg_modelo_00_nasce_dev' < 'trg_modelo_ref_auto')
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelos'::regclass AND tgname = 'trg_modelo_00_nasce_dev' AND tgenabled = 'O' AND NOT tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.modelo_grades'::regclass AND tgname = 'trg_grade_programada_nasce_dev' AND tgenabled = 'O' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'nascedev9997_pos: gatilhos ausentes ou desabilitados' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
