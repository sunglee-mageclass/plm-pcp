-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 1 do plano: o CATALOGO das 39 condicoes e a CONFIGURACAO dos dois niveis. Nenhum dado de cada loja muda e nenhuma trava entra em vigor
-- (so as Tasks 2+ leem estas estruturas): sem a lista do super admin preenchida, a exigencia efetiva (a INTERSECAO calculada na leitura) e vazia.
-- O QUE FAZ:
--   1) public._obrig_catalogo() text[] IMMUTABLE = as 39 chaves da secao 7.4 do plano, NESTA ordem (== OBRIG_CAMPOS do TS, Task 7). Todas existem no mapa de _avaliar_condicoes_kanban_core.
--   2) NIVEL 1 (o que a loja PODE exigir): tabela NOVA public.tenant_config_obrig_permitidos (uma linha por loja: tenant_id UNIQUE -> tenants ON DELETE CASCADE, campos text[], atualizado_em), RLS ligada,
--      so SELECT para a propria loja (policy obrig_permitidos_select: loja do chamador OU super admin), INSERT/UPDATE/DELETE/TRUNCATE revogados de anon e authenticated, gatilho audit_tenant_config_obrig_permitidos
--      (fn_audit: autor e hora na Auditoria; o prefixo tenant_config ja leva a area 'configuracoes' em _auditoria_area). Grava SO a RPC obrig_definir_permitidos(loja, campos) = wrapper (sem login ou sem
--      is_super_admin() -> 42501 'obrigatorios_so_super_admin') + _obrig_definir_permitidos_core (loja inexistente -> P0002 'nao_encontrado: loja'; chave fora do catalogo -> P0001
--      'obrigatorios_campo_desconhecido: <chave>'; grava sem repeticao, na ordem do catalogo, por INSERT ... ON CONFLICT (tenant_id) DO UPDATE; devolve o gravado). A lista NAO fica em tenant_config:
--      a RLS tenant_update e salvar_config_loja nao a alcancam (o nome da tabela e a coluna campos NAO entram na lista branca).
--   3) NIVEL 2 (a escolha da loja): 2 colunas NOVAS em public.tenant_config - obrig_colunas jsonb NOT NULL DEFAULT '{"proprio":{},"comprado":{}}' (forma {"proprio": {condicao: status_key}, "comprado": {...}}, C3/C4)
--      com CHECK tenant_config_obrig_colunas_chk (jsonb_typeof = 'object': o admin da loja tem UPDATE cru na tabela, so salvar_config_loja valida o conteudo; o CHECK barra o pior lixo e todo LEITOR normaliza o
--      resto - Task 2) e obrig_exige_envio boolean NOT NULL DEFAULT true (C5). A coluna escolhida NAO e conferida contra o board (C7).
--   4) salvar_config_loja (1x CREATE OR REPLACE, troca EXATA sobre o texto da 460000 - 3 trocas, cada ancora casa 1x; ACL/DEFINER/VOLATILE/search_path preservados): as 2 chaves entram (a) no fim da lista branca
--      c_permitidas, (b) no ramo de validacao e (c) no UPDATE estatico. Validacao de obrig_colunas: objeto so com as chaves proprio/comprado, cada uma objeto, toda condicao em _obrig_catalogo(), todo valor texto nao
--      vazio; senao P0001 'obrigatorios_config_invalida: <motivo>' com motivo FIXO e ASCII (formato, nivel, nivel_formato, condicao, coluna). obrig_exige_envio: so booleano; senao P0001
--      'obrigatorios_config_invalida: exige_envio' (ASCII; as frases das outras chaves booleanas tem acento e nao sao reaproveitadas). O compare-and-set por coluna e o generico (P0409 conflito_versao: config_loja).
--   5) FORA DO MOTOR DO KANBAN: as chaves NAO entram em c_kanban (salvar nao pede _chave_kanban_esperada nem recalcula card) e nenhum gatilho de tenant_config olha as 2 colunas novas.
-- TRAVA: ADD COLUMN + ADD CONSTRAINT pedem AccessExclusive em public.tenant_config por ms (a tabela que todo portao de modulo/RLS le): UMA tentativa ATOMICA (LOCK TABLE + 1 ALTER TABLE) com lock_timeout 1500ms, ate 3x
-- com 1s de pausa (padrao da 460000 e da 400000); 55P03 = nada mudou, rodar de novo. Reaplicar com tudo ja criado NAO pega AccessExclusive. HORARIO CALMO.
-- GUARDAS (idempotente: aceita o ANTES ou o DEPOIS; outro texto = P0001, nada muda): obrig993_fn (salvar_config_loja em texto inesperado - a 460000 precisa estar viva e nada mais por cima), obrig993_col (coluna existente
-- com outra forma, ou CHECK com outra definicao), obrig993_tab (tabela existente com outra forma). Pos-condicao obrig993_pos (texto, ACL e atributos de salvar_config_loja; RLS; privilegios; EXECUTE das 3 funcoes novas).
-- ACL: _obrig_catalogo e _obrig_definir_permitidos_core sem EXECUTE para PUBLIC, anon e authenticated (invariante 9); o wrapper sem PUBLIC/anon e com EXECUTE para authenticated.
-- RESET DA LOJA: reset_loja/_wipe_tenant_core apagam toda tabela com tenant_id (menos tenant_config, users e user_permissions): a linha de tenant_config_obrig_permitidos daquela loja vai junto, e tenant_config.obrig_colunas
-- (que sobrevive) fica sem efeito ate o super admin marcar a lista de novo - o lado seguro (sem lista nao se exige nada). Nao e tratado aqui (ver relatorio da Task 1).
-- LIFO: enquanto esta migration estiver viva, o _down da 460000 (corvo) e o das migrations antigas que fixam o md5 75dc8381 de salvar_config_loja RECUSAM: desfaca ESTA antes. Quem acrescentar outra coluna depois usa o DEPOIS
-- abaixo como ANTES. As Tasks 2+ (994000...) CITAM _obrig_catalogo(): o _down_drop desta so roda depois do _down_drop da 994000.
-- DEPLOY: banco ANTES do site (site novo + banco velho = a Config da Loja manda chave que o banco recusa). Site velho + banco novo = ok (as colunas tem default). Ordem da frente: 993000 -> 994000 -> ... -> 998500 -> SITE.
-- VOLTA: supabase/rollback/20261231993000_obrig_config_down.sql (devolve o texto 75dc8381 de salvar_config_loja e troca o _core por um que RECUSA; tabela, colunas, CHECK, gatilho e dado FICAM, inertes) e, depois e opcional,
--   supabase/rollback/20261231993000_obrig_config_down_drop.sql (horario calmo; GUC app.confirmo_apagar_obrig_config='sim' na MESMA sessao; recusa enquanto outra funcao citar o catalogo, o _core, a tabela ou as colunas).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public.salvar_config_loja(uuid,jsonb,jsonb,boolean)
--     ANTES  75dc8381110529fe3300f4d0e87c2c6f
--     DEPOIS c7bedf2d79ae66c10e31e1add7189397
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text := md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')));
BEGIN
  IF v IS DISTINCT FROM '75dc8381110529fe3300f4d0e87c2c6f' AND v IS DISTINCT FROM 'c7bedf2d79ae66c10e31e1add7189397' THEN
    RAISE EXCEPTION 'obrig993_fn: public.salvar_config_loja(uuid,jsonb,jsonb,boolean) com texto inesperado (md5 %) - a 460000 (corvo) precisa estar viva e nada mais por cima; gere de novo', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  -- as colunas, se ja existem (ex.: depois do _down, que as deixa inertes), tem de ter a forma esperada; o CHECK, a definicao esperada
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = 'obrig_colunas' AND NOT attisdropped)
     AND NOT EXISTS (SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = 'obrig_colunas' AND NOT a.attisdropped
              AND format_type(a.atttypid, a.atttypmod) = 'jsonb' AND a.attnotnull AND pg_get_expr(d.adbin, d.adrelid) = '''{"proprio": {}, "comprado": {}}''::jsonb') THEN
    RAISE EXCEPTION 'obrig993_col: tenant_config.obrig_colunas existe com outra forma (esperado jsonb, NOT NULL, default {"proprio": {}, "comprado": {}})' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = 'obrig_exige_envio' AND NOT attisdropped)
     AND NOT EXISTS (SELECT 1 FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            WHERE a.attrelid = 'public.tenant_config'::regclass AND a.attname = 'obrig_exige_envio' AND NOT a.attisdropped
              AND format_type(a.atttypid, a.atttypmod) = 'boolean' AND a.attnotnull AND pg_get_expr(d.adbin, d.adrelid) = 'true') THEN
    RAISE EXCEPTION 'obrig993_col: tenant_config.obrig_exige_envio existe com outra forma (esperado boolean, NOT NULL, default true)' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_obrig_colunas_chk')
     AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.tenant_config'::regclass AND k.conname = 'tenant_config_obrig_colunas_chk' AND k.contype = 'c' AND k.convalidated
                        AND pg_get_constraintdef(k.oid) = 'CHECK ((jsonb_typeof(obrig_colunas) = ''object''::text))') THEN
    RAISE EXCEPTION 'obrig993_col: o CHECK tenant_config_obrig_colunas_chk existe com outra definicao' USING ERRCODE = 'P0001';
  END IF;
  -- a tabela do nivel 1, se ja existe, tem de ter a forma esperada (colunas e UNIQUE em tenant_id)
  IF to_regclass('public.tenant_config_obrig_permitidos') IS NOT NULL THEN
    IF (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' ORDER BY a.attname)
          FROM pg_attribute a WHERE a.attrelid = to_regclass('public.tenant_config_obrig_permitidos') AND a.attnum > 0 AND NOT a.attisdropped)
         IS DISTINCT FROM 'atualizado_em:timestamp with time zone:true,campos:text[]:true,id:uuid:true,tenant_id:uuid:true'
       OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = to_regclass('public.tenant_config_obrig_permitidos') AND k.contype = 'u'
                         AND k.conkey = ARRAY[(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attname = 'tenant_id')]) THEN
      RAISE EXCEPTION 'obrig993_tab: public.tenant_config_obrig_permitidos existe com outra forma' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  PERFORM set_config('app.obrig993_antes', (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')), true);
END
$guarda$;

-- ======================================================================================================================================
-- 1) NIVEL 2: as 2 colunas de tenant_config (uma tentativa atomica por vez; ate 3 tentativas; depois, 55P03 = nada mudou: rodar de novo)
-- ======================================================================================================================================
DO $col$
DECLARE
  i int;
  v_sql text;
BEGIN
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname IN ('obrig_colunas', 'obrig_exige_envio') AND NOT attisdropped) = 2
     AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_obrig_colunas_chk') THEN
    RETURN;
  END IF;
  FOR i IN 1..3 LOOP
    BEGIN
      PERFORM set_config('lock_timeout', '1500ms', true);
      LOCK TABLE public.tenant_config IN ACCESS EXCLUSIVE MODE;
      v_sql := 'ALTER TABLE public.tenant_config'
        || ' ADD COLUMN IF NOT EXISTS obrig_colunas jsonb NOT NULL DEFAULT ''{"proprio":{},"comprado":{}}''::jsonb,'
        || ' ADD COLUMN IF NOT EXISTS obrig_exige_envio boolean NOT NULL DEFAULT true';
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.tenant_config'::regclass AND conname = 'tenant_config_obrig_colunas_chk') THEN
        v_sql := v_sql || ', ADD CONSTRAINT tenant_config_obrig_colunas_chk CHECK (jsonb_typeof(obrig_colunas) = ''object'')';
      END IF;
      EXECUTE v_sql;
      EXIT;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      IF i = 3 THEN RAISE; END IF;
      PERFORM pg_sleep(1);
    END;
  END LOOP;
END
$col$;

COMMENT ON COLUMN public.tenant_config.obrig_colunas IS 'Campos obrigatorios, nivel 2: {"proprio": {condicao: coluna_do_kanban}, "comprado": {condicao: coluna_do_kanban}}. A condicao e exigida a partir da coluna escolhida (so vale se o super admin a liberou na lista da loja). Gravado SO por salvar_config_loja (compare-and-set por coluna); todo leitor normaliza.';
COMMENT ON COLUMN public.tenant_config.obrig_exige_envio IS 'Campos obrigatorios: liga/desliga da conferencia nos envios (Enviar a Explosao e Enviar/Reenviar para PCP). true = confere. Gravado SO por salvar_config_loja.';

-- ======================================================================================================================================
-- 2) CATALOGO: as 39 condicoes que podem ser exigidas (secao 7.4 do plano), na ordem da tabela
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_catalogo()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  SELECT ARRAY[
    'categoria_definida', 'subcategoria1_definida', 'subcategoria2_definida', 'estilista_definido',
    'linha_definida', 'colecao_preenchida', 'subcolecao_preenchida', 'lancamento_semana_preenchido',
    'mes_definido', 'ano_definido', 'ncm_preenchido', 'titulo_pagina_preenchido',
    'keywords_preenchidas', 'descricao_produto_preenchida', 'peso_preenchido', 'dimensoes_preenchidas',
    'fornecedor_definido', 'tecido_planejado', 'preco_venda_preenchido', 'preco_atacado_preenchido',
    'preco_anterior_preenchido', 'data_lancamento_preenchida', 'data_lancamento_real_preenchida', 'servico_mo_preenchido',
    'modelista_definido', 'molde_preenchido', 'piloteiro_definido', 'data_desenho_tecnico',
    'data_aprovacao', 'grade_preenchida', 'grade_todas_variantes', 'tecido_com_variante',
    'aviamento_definido', 'insumo_definido', 'anexo_croqui', 'desenho_tecnico_anexado',
    'anexo_modelo', 'fotos_referencia_anexadas', 'ficha_medida_anexada'
  ]::text[];
$function$;

-- ======================================================================================================================================
-- 3) NIVEL 1: a lista do super admin (tabela + RLS + privilegios + Auditoria)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.tenant_config_obrig_permitidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  campos text[] NOT NULL DEFAULT '{}',
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tenant_config_obrig_permitidos ENABLE ROW LEVEL SECURITY;

-- escrita SO pela RPC (DEFINER): o cliente so le. A tabela nasce com os privilegios do default ACL; tira tudo e devolve so o SELECT a quem tem login.
REVOKE ALL ON TABLE public.tenant_config_obrig_permitidos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.tenant_config_obrig_permitidos TO authenticated;

COMMENT ON TABLE public.tenant_config_obrig_permitidos IS 'Campos obrigatorios, nivel 1: os campos do catalogo que a loja PODE exigir (uma linha por loja). Gravado SO por obrig_definir_permitidos (super admin); a loja so le.';

DO $pol$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenant_config_obrig_permitidos' AND policyname = 'obrig_permitidos_select') THEN
    CREATE POLICY obrig_permitidos_select ON public.tenant_config_obrig_permitidos FOR SELECT TO authenticated
      USING (tenant_id = public.get_user_tenant_id() OR public.is_super_admin());
  END IF;
END
$pol$;

DO $audit$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.tenant_config_obrig_permitidos'::regclass AND t.tgname = 'audit_tenant_config_obrig_permitidos' AND NOT t.tgisinternal) THEN
    CREATE TRIGGER audit_tenant_config_obrig_permitidos AFTER INSERT OR DELETE OR UPDATE ON public.tenant_config_obrig_permitidos
      FOR EACH ROW EXECUTE FUNCTION public.fn_audit();
  END IF;
END
$audit$;

-- ======================================================================================================================================
-- 4) A RPC do super admin: _core (valida e grava) + wrapper (so o super admin chama)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._obrig_definir_permitidos_core(_tenant_id uuid, _campos text[])
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cat text[] := public._obrig_catalogo();
  v_lista text[] := coalesce(_campos, ARRAY[]::text[]);
  v_ruim text;
  v_achou boolean;
  v_ok text[];
BEGIN
  IF _tenant_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = _tenant_id) THEN
    RAISE EXCEPTION 'nao_encontrado: loja' USING ERRCODE = 'P0002';
  END IF;
  -- a 1a chave (na ordem recebida) que nao pertence ao catalogo: a mensagem e SO ASCII (o que nao for vira '?') e curta
  SELECT true, left(regexp_replace(coalesce(u.k, '(vazio)'), '[^ -~]', '?', 'g'), 80) INTO v_achou, v_ruim
    FROM unnest(v_lista) WITH ORDINALITY AS u(k, ord)
   WHERE u.k IS NULL OR NOT (u.k = ANY (v_cat))
   ORDER BY u.ord LIMIT 1;
  IF v_achou THEN
    RAISE EXCEPTION 'obrigatorios_campo_desconhecido: %', v_ruim USING ERRCODE = 'P0001';
  END IF;
  -- sem repeticao e na ordem do catalogo
  SELECT coalesce(array_agg(c.k ORDER BY c.ord), ARRAY[]::text[]) INTO v_ok
    FROM unnest(v_cat) WITH ORDINALITY AS c(k, ord)
   WHERE c.k = ANY (v_lista);
  INSERT INTO public.tenant_config_obrig_permitidos (tenant_id, campos)
  VALUES (_tenant_id, v_ok)
  ON CONFLICT (tenant_id) DO UPDATE SET campos = EXCLUDED.campos, atualizado_em = now();
  RETURN v_ok;
END
$function$;

CREATE OR REPLACE FUNCTION public.obrig_definir_permitidos(_tenant_id uuid, _campos text[])
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'obrigatorios_so_super_admin' USING ERRCODE = '42501';
  END IF;
  RETURN public._obrig_definir_permitidos_core(_tenant_id, _campos);
END
$function$;

-- ACL (invariante 9): o catalogo e o _core sem EXECUTE para ninguem alem do dono e do service_role; o wrapper so para quem tem login.
REVOKE EXECUTE ON FUNCTION public._obrig_catalogo() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._obrig_definir_permitidos_core(uuid, text[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.obrig_definir_permitidos(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obrig_definir_permitidos(uuid, text[]) TO authenticated;

-- ======================================================================================================================================
-- 5) salvar_config_loja: as 2 chaves entram (lista branca, validacao, UPDATE estatico). Troca EXATA sobre o texto da 460000.
-- ======================================================================================================================================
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
    'obrig_colunas', 'obrig_exige_envio'];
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
    obrig_exige_envio = CASE WHEN v_m ? 'obrig_exige_envio' THEN (v_m ->> 'obrig_exige_envio')::boolean ELSE obrig_exige_envio END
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
$function$
;

-- ======================================================================================================================================
-- 6) Pos-condicao
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))) IS DISTINCT FROM 'c7bedf2d79ae66c10e31e1add7189397' THEN
    RAISE EXCEPTION 'obrig993_pos: salvar_config_loja nao ficou no texto esperado (c7bedf2d79ae66c10e31e1add7189397)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT coalesce(p.proacl::text, '') || '|' || p.prosecdef::text || p.provolatile::text || coalesce(p.proconfig::text, '') || p.prorettype::regtype::text || p.proowner::regrole::text || '|' || pg_get_function_arguments(p.oid) FROM pg_proc p WHERE p.oid = to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)')) IS DISTINCT FROM current_setting('app.obrig993_antes', true) THEN
    RAISE EXCEPTION 'obrig993_pos: ACL/atributos de salvar_config_loja mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'salvar_config_loja') <> 1 THEN
    RAISE EXCEPTION 'obrig993_pos: sobrecarga inesperada de salvar_config_loja' USING ERRCODE = 'P0001';
  END IF;
  IF cardinality(public._obrig_catalogo()) <> 39 OR (SELECT count(DISTINCT k) FROM unnest(public._obrig_catalogo()) AS k) <> 39 THEN
    RAISE EXCEPTION 'obrig993_pos: o catalogo nao tem 39 chaves distintas' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.tenant_config_obrig_permitidos'::regclass)
     OR has_table_privilege('anon', 'public.tenant_config_obrig_permitidos', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
     OR has_table_privilege('authenticated', 'public.tenant_config_obrig_permitidos', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR NOT has_table_privilege('authenticated', 'public.tenant_config_obrig_permitidos', 'SELECT') THEN
    RAISE EXCEPTION 'obrig993_pos: a tabela do nivel 1 nao ficou com RLS e so SELECT para authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._obrig_catalogo()', 'EXECUTE') OR has_function_privilege('authenticated', 'public._obrig_catalogo()', 'EXECUTE')
     OR has_function_privilege('anon', 'public._obrig_definir_permitidos_core(uuid, text[])', 'EXECUTE') OR has_function_privilege('authenticated', 'public._obrig_definir_permitidos_core(uuid, text[])', 'EXECUTE')
     OR has_function_privilege('anon', 'public.obrig_definir_permitidos(uuid, text[])', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.obrig_definir_permitidos(uuid, text[])', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                 WHERE p.oid IN ('public._obrig_catalogo()'::regprocedure, 'public._obrig_definir_permitidos_core(uuid, text[])'::regprocedure, 'public.obrig_definir_permitidos(uuid, text[])'::regprocedure)
                   AND x.grantee = 0 AND x.privilege_type = 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig993_pos: EXECUTE das funcoes novas nao ficou como esperado (so o wrapper, so para authenticated)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.tenant_config_obrig_permitidos'::regclass AND t.tgname = 'audit_tenant_config_obrig_permitidos' AND NOT t.tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.tenant_config'::regclass AND k.conname = 'tenant_config_obrig_colunas_chk' AND k.contype = 'c' AND k.convalidated) THEN
    RAISE EXCEPTION 'obrig993_pos: faltam o gatilho de Auditoria ou o CHECK de obrig_colunas' USING ERRCODE = 'P0001';
  END IF;
  -- fora do motor: nenhum gatilho de tenant_config cita as colunas novas
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.tenant_config'::regclass AND NOT tgisinternal AND pg_get_triggerdef(oid) ~ 'obrig_') THEN
    RAISE EXCEPTION 'obrig993_pos: um gatilho de tenant_config cita as colunas obrig_ (fora do motor do kanban)' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
