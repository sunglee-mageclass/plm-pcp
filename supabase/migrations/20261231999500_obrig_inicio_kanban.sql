-- CAMPOS OBRIGATORIOS EM 2 NIVEIS (Deploy E, item a) - Task 12: ponto de partida padrao por kanban ("Exigir campos obrigatorios a partir daqui"). Nenhuma tabela, coluna ou gatilho muda.
-- O QUE FAZ: o ponto de partida mora DENTRO de tenant_config.obrig_colunas, numa chave nova `inicio` = {"proprio": "<coluna>", "comprado": "<coluna>"} (chave ausente = sem ponto de partida; null e RECUSADO na gravacao).
--   Redefine 4 funcoes, cada uma com o corpo de hoje + o minimo:
--   (1) _obrig_cfg(uuid): devolve tambem 'inicio' = {proprio: texto|null, comprado: texto|null}. Valor que nao e texto ou e vazio vira null; chave estranha e `inicio` que nao e objeto sao ignorados (a coluna aceita
--       gravacao crua do admin da loja: o leitor re-filtra, nunca levanta erro).
--   (2) _obrig_colunas_efetivas(uuid,boolean,text[]): a coluna de cada campo permitido = coalesce(coluna PROPRIA do campo, `inicio` do fluxo), ANTES de filtrar pelo fluxo do kanban: coluna propria que sumiu do quadro
--       continua sem efeito (nunca cai para o `inicio`), como hoje. Mantem o MATERIALIZED da 998600 e o filtro do comprado (as condicoes de _obrig_na_comprado() continuam fora).
--   (3) _obrig_ativo(uuid): verdadeiro tambem quando ha `inicio` e algum campo permitido se aplica ao fluxo dele (no comprado, fora as de _obrig_na_comprado()). Lista de campos vazia = falso, com ou sem `inicio` (o freio do degrau 1).
--       Invariante: se _obrig_colunas_efetivas e nao vazia em algum fluxo, _obrig_ativo e verdadeiro.
--   (4) salvar_config_loja(uuid,jsonb,jsonb,boolean): o ramo de obrig_colunas aceita a chave `inicio` (objeto so com proprio/comprado, cada valor um texto nao vazio); fora disso P0001 'obrigatorios_config_invalida: inicio'.
-- NADA AO CRIAR OU APAGAR: a coluna escolhida que nao esta no fluxo (desligada ou renomeada) deixa o ponto de partida sem efeito, sem travar ninguem. Cada kanban tem NO MAXIMO um ponto de partida (e um texto, nao uma lista).
-- JANELA DO DEPLOY: qualquer horario (so CREATE OR REPLACE; sem trava de tabela). Vai DEPOIS da 999000 na ordem da frente (993000 -> ... -> 999000 -> 999500 -> SITE); banco ANTES do site (o site novo grava o `inicio`).
-- DEPENDE DE: 993000 (salvar_config_loja, as colunas), 994000 (as 3 funcoes) e 998600 (_obrig_colunas_efetivas). A guarda aceita, POR FUNCAO, so o texto de ANTES ou o DEPOIS (reaplicar e no-op; estado misto passa). EXCECAO, so em salvar_config_loja:
--   aceita tambem o texto da 999700 (SUCESSOR e7133f6e..., que ja contem esta migration inteira mais as chaves nasce_dev_*) e o da 999900 (SUCESSOR 7bfbf743..., o CQ do PCP do Deploy F, que e a 999700 mais as chaves cq_pcp_*) e, nesse caso, NAO a redefine (redefini-la
--   devolveria o texto da 999500 e tiraria as chaves nasce_dev_* e cq_pcp_* em silencio); as outras 3 funcoes seguem normais. E o que deixa a religada do freio geral (994000 -> 998600 -> 999500 -> 999600) andar ate o fim com a 999700 e a 999900 no ar.
--   O _down desta migration NAO ganha essa excecao: segue RECUSANDO o texto da 999700 e o da 999900 (LIFO: o _down da 999900 e o da 999700 saem antes). O texto NEUTRO do
--   _down da 994000 (freio geral ligado) e RECUSADO em _obrig_ativo e _obrig_colunas_efetivas: aplicar esta migration por cima dele DESLIGARIA o freio em silencio. Para soltar o freio: 994000, 998600 e depois esta.
-- VOLTA: supabase/rollback/20261231999500_obrig_inicio_kanban_down.sql (devolve as 4 ao texto de ANTES; nenhum dado muda: o `inicio` ja gravado fica em obrig_colunas, inerte). Nao ha _down_drop: nada novo e criado.
--   LIFO: com esta viva, o _down da 998600 e o da 993000 RECUSAM (fixam o md5 de funcao que esta troca): desfaca esta antes. O _down da 994000 (o freio geral) aceita o texto DEPOIS desta.
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda; pg_get_functiondef) ==============================
--   public._obrig_cfg(uuid)
--       ANTES  df5ae05718ffca52be1d7ab08ddea6fc   (= DEPOIS da 994000)
--       DEPOIS 2aaea989fa7f3dcfd18a8c2ef64ef9f5
--   public._obrig_ativo(uuid)
--       ANTES  19efe57fbce83f6544594026159d8f62   (= DEPOIS da 994000)
--       DEPOIS d9bdd76ed49fd2ccd74444f69e5ba456
--       NEUTRO 12afee7f227ea0580d529229b48c3385   (so do _down da 994000; esta migration o recusa)
--   public._obrig_colunas_efetivas(uuid,boolean,text[])
--       ANTES  243ee44cbcdb73f1c9856c6763d76061   (= DEPOIS da 998600)
--       DEPOIS 58cb369a1e737cc06bd27a8431dbd018
--       NEUTRO ad46371ef69e69903aad4763288274fa   (so do _down da 994000; esta migration o recusa)
--   public.salvar_config_loja(uuid,jsonb,jsonb,boolean)
--       ANTES  c7bedf2d79ae66c10e31e1add7189397   (= DEPOIS da 993000)
--       DEPOIS 3ec8cdbdc0cd3e57e639d77d9ee472d4
--       SUCESSOR e7133f6e7e2ae345b50598ba56ace974   (so da 999700, com ela viva: a guarda aceita e NAO redefine a funcao)
--       SUCESSOR 7bfbf7431d63bddab711878ce6adefb5   (so da 999900, o CQ do PCP do Deploy F, com ela viva: idem)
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
  IF to_regprocedure('public._obrig_catalogo()') IS NULL OR to_regprocedure('public._obrig_na_comprado()') IS NULL
     OR to_regprocedure('public._kanban_norm(text)') IS NULL OR to_regprocedure('public._kanban_fluxo(jsonb,boolean)') IS NULL THEN
    RAISE EXCEPTION 'obrig9995_dep: a 993000 e a 994000 precisam estar aplicadas antes (faltam o catalogo ou as funcoes da regua)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tenant_config'::regclass AND attname = 'obrig_colunas' AND NOT attisdropped) THEN
    RAISE EXCEPTION 'obrig9995_dep: a coluna tenant_config.obrig_colunas nao existe (993000 nao aplicada)' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT x.sig, x.antes, x.depois, x.sucessores FROM (VALUES
      ('public._obrig_cfg(uuid)', 'df5ae05718ffca52be1d7ab08ddea6fc', '2aaea989fa7f3dcfd18a8c2ef64ef9f5', NULL::text[]),
      ('public._obrig_ativo(uuid)', '19efe57fbce83f6544594026159d8f62', 'd9bdd76ed49fd2ccd74444f69e5ba456', NULL::text[]),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', '243ee44cbcdb73f1c9856c6763d76061', '58cb369a1e737cc06bd27a8431dbd018', NULL::text[]),
      ('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)', 'c7bedf2d79ae66c10e31e1add7189397', '3ec8cdbdc0cd3e57e639d77d9ee472d4', ARRAY['e7133f6e7e2ae345b50598ba56ace974', '7bfbf7431d63bddab711878ce6adefb5'])
    ) AS x(sig, antes, depois, sucessores) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'obrig9995_dep: % nao existe - aplique antes a migration que a cria', r.sig USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = split_part(split_part(r.sig, '.', 2), '(', 1)) <> 1 THEN
      RAISE EXCEPTION 'obrig9995_fn: ha sobrecarga estranha de % - confira antes de aplicar', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.antes AND v IS DISTINCT FROM r.depois AND coalesce(v, '') <> ALL (coalesce(r.sucessores, '{}'::text[])) THEN
      RAISE EXCEPTION 'obrig9995_fn: % com texto inesperado (md5 %) - o freio geral da 994000 esta ligado ou ha outra mudanca por cima; nada foi alterado', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- o ACL de hoje, para conferir que nao mudou
  PERFORM set_config('app.obrig9995_acl', coalesce((SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname)
                       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_cfg', '_obrig_ativo', '_obrig_colunas_efetivas', 'salvar_config_loja'])), ''), true);
END
$guarda$;

-- public._obrig_cfg(uuid)
CREATE OR REPLACE FUNCTION public._obrig_cfg(_tenant uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH oc AS (
    SELECT CASE WHEN jsonb_typeof(tc.obrig_colunas) = 'object' THEN tc.obrig_colunas ELSE '{}'::jsonb END AS j,
           tc.obrig_exige_envio AS ee
      FROM (SELECT 1) AS um
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant
  ), niv AS (
    SELECT n.nivel,
           coalesce((SELECT jsonb_object_agg(e.key, e.value)
                       FROM jsonb_each(CASE WHEN jsonb_typeof(oc.j -> n.nivel) = 'object' THEN oc.j -> n.nivel ELSE '{}'::jsonb END) AS e(key, value)
                      WHERE e.key = ANY (public._obrig_catalogo())
                        AND jsonb_typeof(e.value) = 'string'
                        AND btrim(e.value #>> '{}') <> ''), '{}'::jsonb) AS obj
      FROM oc, (VALUES ('proprio'), ('comprado')) AS n(nivel)
  )
  SELECT jsonb_build_object(
    'permitidos', to_jsonb(ARRAY(
      SELECT k.k
        FROM unnest(public._obrig_catalogo()) WITH ORDINALITY AS k(k, o)
       WHERE k.k = ANY (coalesce((SELECT p.campos FROM public.tenant_config_obrig_permitidos p WHERE p.tenant_id = _tenant), '{}'::text[]))
       ORDER BY k.o)),
    'colunas', (SELECT jsonb_object_agg(niv.nivel, niv.obj) FROM niv),
    'inicio', (SELECT jsonb_build_object(
                 'proprio', CASE WHEN jsonb_typeof(oc.j -> 'inicio' -> 'proprio') = 'string' AND btrim(oc.j -> 'inicio' -> 'proprio' #>> '{}') <> ''
                                 THEN oc.j -> 'inicio' -> 'proprio' ELSE 'null'::jsonb END,
                 'comprado', CASE WHEN jsonb_typeof(oc.j -> 'inicio' -> 'comprado') = 'string' AND btrim(oc.j -> 'inicio' -> 'comprado' #>> '{}') <> ''
                                  THEN oc.j -> 'inicio' -> 'comprado' ELSE 'null'::jsonb END)
                 FROM oc),
    'exige_envio', coalesce((SELECT oc.ee FROM oc), true));
$function$;

-- public._obrig_ativo(uuid)
CREATE OR REPLACE FUNCTION public._obrig_ativo(_tenant uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH c AS MATERIALIZED (
    SELECT public._obrig_cfg(_tenant) AS j
  )
  SELECT EXISTS (
    SELECT 1
      FROM c, jsonb_array_elements_text(c.j -> 'permitidos') AS p(k)
     WHERE (c.j -> 'colunas' -> 'proprio') ? p.k
        OR (c.j -> 'colunas' -> 'comprado') ? p.k
        OR (c.j -> 'inicio' ->> 'proprio') IS NOT NULL
        OR ((c.j -> 'inicio' ->> 'comprado') IS NOT NULL AND p.k <> ALL (public._obrig_na_comprado())));
$function$;

-- public._obrig_colunas_efetivas(uuid,boolean,text[])
CREATE OR REPLACE FUNCTION public._obrig_colunas_efetivas(_tenant uuid, _comprado boolean, _fluxo text[] DEFAULT NULL::text[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH cfg AS MATERIALIZED (
    SELECT public._obrig_cfg(_tenant) AS j
  ), fl AS (
    SELECT coalesce(_fluxo, public._kanban_fluxo(
             jsonb_build_object('status_kanban', tc.status_kanban, 'revenda_kanban_colunas', tc.revenda_kanban_colunas),
             coalesce(_comprado, false))) AS f
      FROM (SELECT 1) AS um
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = _tenant
  )
  SELECT coalesce(jsonb_object_agg(k.k, to_jsonb(public._kanban_norm(e.v))), '{}'::jsonb)
    FROM cfg, fl, unnest(public._obrig_catalogo()) AS k(k),
         LATERAL (SELECT coalesce(cfg.j -> 'colunas' -> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END ->> k.k,
                                  cfg.j -> 'inicio' ->> CASE WHEN coalesce(_comprado, false) THEN 'comprado' ELSE 'proprio' END) AS v) e
   WHERE (cfg.j -> 'permitidos') ? k.k
     AND e.v IS NOT NULL
     AND (NOT coalesce(_comprado, false) OR k.k <> ALL (public._obrig_na_comprado()))
     AND public._kanban_norm(e.v) = ANY (fl.f);
$function$;

-- public.salvar_config_loja(uuid,jsonb,jsonb,boolean): so e redefinida se NAO estiver no texto da 999700 nem no da 999900 (cada uma ja a contem por inteiro, mais as chaves nasce_dev_* e cq_pcp_*)
DO $scl$
BEGIN
  IF coalesce(md5(pg_get_functiondef(to_regprocedure('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)'))), '') <> ALL (ARRAY['e7133f6e7e2ae345b50598ba56ace974', '7bfbf7431d63bddab711878ce6adefb5']) THEN
    EXECUTE $sql$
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
$function$;
$sql$;
  END IF;
END
$scl$;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  FOR r IN SELECT x.sig, x.depois, x.sucessores FROM (VALUES
      ('public._obrig_cfg(uuid)', '2aaea989fa7f3dcfd18a8c2ef64ef9f5', NULL::text[]),
      ('public._obrig_ativo(uuid)', 'd9bdd76ed49fd2ccd74444f69e5ba456', NULL::text[]),
      ('public._obrig_colunas_efetivas(uuid,boolean,text[])', '58cb369a1e737cc06bd27a8431dbd018', NULL::text[]),
      ('public.salvar_config_loja(uuid,jsonb,jsonb,boolean)', '3ec8cdbdc0cd3e57e639d77d9ee472d4', ARRAY['e7133f6e7e2ae345b50598ba56ace974', '7bfbf7431d63bddab711878ce6adefb5'])
    ) AS x(sig, depois, sucessores) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v IS DISTINCT FROM r.depois AND coalesce(v, '') <> ALL (coalesce(r.sucessores, '{}'::text[])) THEN
      RAISE EXCEPTION 'obrig9995_pos: % nao ficou no texto esperado (md5 %)', r.sig, coalesce(v, 'ausente') USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((SELECT string_agg(p.proname || ':' || coalesce(p.proacl::text, ''), ';' ORDER BY p.proname)
                 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY['_obrig_cfg', '_obrig_ativo', '_obrig_colunas_efetivas', 'salvar_config_loja'])), '')
     IS DISTINCT FROM current_setting('app.obrig9995_acl', true) THEN
    RAISE EXCEPTION 'obrig9995_pos: o ACL de alguma das 4 funcoes mudou' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('authenticated', 'public._obrig_cfg(uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_cfg(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._obrig_ativo(uuid)', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_ativo(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._obrig_colunas_efetivas(uuid,boolean,text[])', 'EXECUTE') OR has_function_privilege('anon', 'public._obrig_colunas_efetivas(uuid,boolean,text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9995_pos: uma das 3 funcoes da regua ficou chamavel pelo navegador' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)', 'EXECUTE') OR has_function_privilege('anon', 'public.salvar_config_loja(uuid,jsonb,jsonb,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'obrig9995_pos: o EXECUTE de salvar_config_loja mudou' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
