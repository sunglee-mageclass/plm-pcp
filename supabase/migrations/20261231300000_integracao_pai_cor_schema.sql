-- Integracao pai por cor, T1 (BANCO): o SCHEMA da frente + o helper do SKU do PAI. Spec: docs/superpowers/specs/2026-12-16-integracao-pai-por-cor-design.md; plano:
-- docs/superpowers/plans/2026-12-16-integracao-pai-por-cor.md (T1). GERADO por .superpowers/sdd/2026-12-16-integracao-pai-por-cor/mig/gen_1.py; nunca editar a mao.
--
-- O QUE FAZ (nenhum dado muda; nenhuma funcao existente e redefinida; nada ainda LE as colunas/linhas novas - a 310000 e a 320000 sao quem as usam):
--   1) CHECK integracao_linhas_tipo_chk: tipo IN ('produto','variante') -> tipo IN ('produto','pai','variante') (DROP + ADD na MESMA instrucao, sem janela sem a restricao).
--   2) 2 colunas NULLaveis em public.integracao_linhas: variante_key uuid (a cor = _sku_variante_key(cor_id, cor_apelido_id)) e tamanho_key text (o tamanho da linha filha). Sem default,
--      sem NOT NULL, sem backfill: as linhas de hoje (a copia tem 0) seguem como estao.
--   3) INDICE unico PARCIAL integracao_linhas_pai_unico (modelo_id, variante_key) WHERE tipo = 'pai': 1 linha de pai por (card, cor). Parcial: produto e variante nao entram.
--   4) FUNCAO public._sku_config_sem_tamanho(_cfg jsonb) RETURNS jsonb - o Formato do SKU SEM a parte `tamanho` (regra do dono 16/dez ~18h30: o SKU do pai = o Formato completo
--      menos SO o tamanho; as demais partes na mesma ordem). LANGUAGE sql IMMUTABLE STRICT (NULL -> NULL), INVOKER, search_path=public; REVOKE de PUBLIC/anon/authenticated e
--      EXECUTE so service_role (a leitura do retrato roda como DEFINER dono; a API como service_role). E o espelho EXATO do bloco "SKU ate a cor (nivel 2)" de _exportar_produtos_core e do
--      formatoAteCor TS (anti-drift: tests/integration/sku-sem-tamanho-antidrift.test.ts roda as fixtures nos 2 lados E extrai o bloco do Exportar VIVO): o separador anda com a parte
--      que vem DEPOIS dele; com o tamanho no MEIO o `tamanho|<prox>` religa a parte anterior a <prox>; as chaves antigas ficam inertes. `partes` nao-array / sem tamanho / [] -> intacto.
--
-- GUARDA (idempotente: aplicar de novo e no-op): o helper tem de estar ausente ou no md5 DEPOIS (paicor1_fn); o CHECK tem de ter 2 OU 3 valores (paicor1_chk: definicao inesperada);
--   o indice, se ja existe, na definicao esperada e valido (paicor1_idx); as colunas, se ja existem, com o tipo esperado (paicor1_col). Outra coisa = P0001 e nada muda.
-- TRAVAS DA IDA (por isso HORARIO CALMO; lock_timeout 1500ms: 55P03 = nada mudou, rodar de novo): ALTER TABLE ... ADD COLUMN / DROP+ADD CONSTRAINT = AccessExclusive em
--   public.integracao_linhas por milissegundos (tabela pequena: 0 linhas na copia) e CREATE UNIQUE INDEX = ShareLock nela; leitura e escrita da Integracao esperam esse instante. Nada em
--   outra tabela de public e NADA em auth/storage/realtime (sem CREATE POLICY / DROP TRIGGER). So toma as travas se falta algo (reaplicar com tudo no lugar nao trava).
-- DEPLOY: banco ANTES do site, no kit conjunto do Deploy A (E1 130000..176000 -> Entrada 250000/260000 -> pai-cor 300000 -> 310000 -> 320000 -> SITE ...). Inerte para o site velho.
-- VOLTA (LIFO): 20261231300000_integracao_pai_cor_schema_down (RECUSA `paicor_down: N linhas pai vivas` se ainda houver linha pai - o 310000_down as apaga antes; devolve o CHECK a 2 valores;
--   colunas/indice/helper FICAM inertes) -> 20261231300000_integracao_pai_cor_schema_down_drop (opcional, horario calmo: DROP INDEX + DROP COLUMN x2 + DROP FUNCTION).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._sku_config_sem_tamanho(jsonb)
--     ANTES  (ausente: funcao NOVA)
--     DEPOIS 4646501ad93c70b32e4d91c20fdabe7b
--   CHECK integracao_linhas_tipo_chk (antes): CHECK ((tipo = ANY (ARRAY['produto'::text, 'variante'::text])))
--   CHECK integracao_linhas_tipo_chk (depois): CHECK ((tipo = ANY (ARRAY['produto'::text, 'pai'::text, 'variante'::text])))
--   indice integracao_linhas_pai_unico: CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas USING btree (modelo_id, variante_key) WHERE (tipo = 'pai'::text)
--   colunas novas: integracao_linhas.variante_key uuid NULL, integracao_linhas.tamanho_key text NULL (sem default)
--   espelhos (so conferidos pelo teste anti-drift, nao pela guarda): public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer) 894a159441e3bfad6049488c86a03575; public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb) 390596838baf5a8855bb44a5146246a7
-- ====================================================================================
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  r record;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._sku_config_sem_tamanho(jsonb)')));
  IF v IS NOT NULL AND v <> '4646501ad93c70b32e4d91c20fdabe7b' THEN
    RAISE EXCEPTION 'paicor1_fn: public._sku_config_sem_tamanho(jsonb) ja existe com outro texto (md5 %) - nao sobrescrevo', v USING ERRCODE = 'P0001';
  END IF;
  -- CHECK do tipo: o de 2 valores (antes) ou o de 3 (depois); outra definicao = alguem mexeu
  SELECT pg_get_constraintdef(c.oid) INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))' AND v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''pai''::text, ''variante''::text])))' THEN
    RAISE EXCEPTION 'paicor1_chk: definicao inesperada (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  -- indice do pai: ausente ou na definicao esperada (e valido)
  SELECT pg_get_indexdef(i.indexrelid) || '|' || i.indisvalid::text INTO v FROM pg_index i WHERE i.indexrelid = to_regclass('public.integracao_linhas_pai_unico');
  IF v IS NOT NULL AND v <> 'CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas USING btree (modelo_id, variante_key) WHERE (tipo = ''pai''::text)|true' THEN
    RAISE EXCEPTION 'paicor1_idx: indice integracao_linhas_pai_unico ja existe com outra definicao ou invalido (%)', v USING ERRCODE = 'P0001';
  END IF;
  -- colunas: ausentes ou com o tipo esperado
  FOR r IN SELECT * FROM (VALUES ('variante_key', 'uuid'), ('tamanho_key', 'text')) AS f(col, tipo) LOOP
    SELECT format_type(a.atttypid, a.atttypmod) INTO v FROM pg_attribute a
     WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname = r.col AND NOT a.attisdropped;
    IF v IS NOT NULL AND v <> r.tipo THEN
      RAISE EXCEPTION 'paicor1_col: coluna % ja existe com o tipo % (esperado %)', r.col, v, r.tipo USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

-- ======================================================================================================================================
-- 1) O SCHEMA: so o que falta (reaplicar com tudo no lugar nao toma trava nenhuma)
-- ======================================================================================================================================
DO $ddl$
DECLARE
  v text;
BEGIN
  IF (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND a.attname IN ('variante_key', 'tamanho_key') AND NOT a.attisdropped) < 2 THEN
    ALTER TABLE public.integracao_linhas ADD COLUMN IF NOT EXISTS variante_key uuid, ADD COLUMN IF NOT EXISTS tamanho_key text;
  END IF;
  SELECT pg_get_constraintdef(c.oid) INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v = 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''variante''::text])))' THEN
    ALTER TABLE public.integracao_linhas DROP CONSTRAINT integracao_linhas_tipo_chk, ADD CONSTRAINT integracao_linhas_tipo_chk CHECK (tipo = ANY (ARRAY['produto'::text, 'pai'::text, 'variante'::text]));
  END IF;
  IF to_regclass('public.integracao_linhas_pai_unico') IS NULL THEN
    CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas (modelo_id, variante_key) WHERE tipo = 'pai';
  END IF;
END
$ddl$;

-- ======================================================================================================================================
-- 2) O HELPER + ACL
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._sku_config_sem_tamanho(_cfg jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO 'public'
AS $function$
  SELECT CASE
           WHEN p.pos IS NULL THEN _cfg
           ELSE jsonb_set(
                  jsonb_set(_cfg, '{partes}', to_jsonb(array_remove(p.partes, 'tamanho'))),
                  '{separadores}',
                  p.sep || CASE
                             WHEN p.pos > 1 AND p.pos < cardinality(p.partes) AND (p.sep ->> ('tamanho|' || p.partes[p.pos + 1])) IS NOT NULL
                               THEN jsonb_build_object(p.partes[p.pos - 1] || '|' || p.partes[p.pos + 1], p.sep ->> ('tamanho|' || p.partes[p.pos + 1]))
                             ELSE '{}'::jsonb
                           END)
         END
    FROM (SELECT a.partes,
                 array_position(a.partes, 'tamanho') AS pos,
                 CASE WHEN jsonb_typeof(_cfg -> 'separadores') = 'object' THEN _cfg -> 'separadores' ELSE '{}'::jsonb END AS sep
            FROM (SELECT CASE WHEN jsonb_typeof(_cfg -> 'partes') = 'array'
                              THEN ARRAY(SELECT e.value FROM jsonb_array_elements_text(_cfg -> 'partes') WITH ORDINALITY AS e(value, n) ORDER BY e.n)
                         END AS partes) a) p
$function$;

REVOKE ALL ON FUNCTION public._sku_config_sem_tamanho(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sku_config_sem_tamanho(jsonb) TO service_role;

-- ======================================================================================================================================
-- 3) POS-CONDICOES: md5 DEPOIS, atributos, ACL exata, so service_role executa, 1 so assinatura, colunas, CHECK de 3 valores, indice unico parcial valido
-- ======================================================================================================================================
DO $pos$
DECLARE
  v text;
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._sku_config_sem_tamanho(jsonb)'))) IS DISTINCT FROM '4646501ad93c70b32e4d91c20fdabe7b' THEN
    RAISE EXCEPTION 'paicor1_pos: public._sku_config_sem_tamanho(jsonb) nao ficou no DEPOIS esperado (4646501ad93c70b32e4d91c20fdabe7b)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid = to_regprocedure('public._sku_config_sem_tamanho(jsonb)')
       AND (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(p.proacl) AS a) = ARRAY['postgres=X/postgres', 'service_role=X/postgres']::text[]
       AND NOT p.prosecdef AND p.proisstrict AND p.provolatile = 'i' AND p.proconfig = ARRAY['search_path=public']::text[]
       AND p.prorettype = 'jsonb'::regtype AND p.prolang = (SELECT oid FROM pg_language WHERE lanname = 'sql')
  ) THEN
    RAISE EXCEPTION 'paicor1_pos: ACL/atributos de public._sku_config_sem_tamanho(jsonb) mudaram' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', to_regprocedure('public._sku_config_sem_tamanho(jsonb)'), 'EXECUTE') OR has_function_privilege('authenticated', to_regprocedure('public._sku_config_sem_tamanho(jsonb)'), 'EXECUTE')
     OR NOT has_function_privilege('service_role', to_regprocedure('public._sku_config_sem_tamanho(jsonb)'), 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x WHERE p.oid = to_regprocedure('public._sku_config_sem_tamanho(jsonb)') AND x.grantee = 0) THEN
    RAISE EXCEPTION 'paicor1_pos: privilegios de EXECUTE de public._sku_config_sem_tamanho(jsonb) fora do esperado (so service_role; nunca PUBLIC/anon/authenticated)' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = '_sku_config_sem_tamanho') <> 1 THEN
    RAISE EXCEPTION 'paicor1_pos: sobrecarga inesperada de _sku_config_sem_tamanho' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = to_regclass('public.integracao_linhas') AND NOT a.attisdropped AND NOT a.attnotnull AND a.atthasdef IS FALSE
         AND ((a.attname = 'variante_key' AND format_type(a.atttypid, a.atttypmod) = 'uuid') OR (a.attname = 'tamanho_key' AND format_type(a.atttypid, a.atttypmod) = 'text'))) <> 2 THEN
    RAISE EXCEPTION 'paicor1_pos: colunas variante_key uuid / tamanho_key text (nullable, sem default) ausentes ou diferentes' USING ERRCODE = 'P0001';
  END IF;
  SELECT pg_get_constraintdef(c.oid) || '|' || c.convalidated::text INTO v FROM pg_constraint c WHERE c.conrelid = to_regclass('public.integracao_linhas') AND c.conname = 'integracao_linhas_tipo_chk';
  IF v IS DISTINCT FROM 'CHECK ((tipo = ANY (ARRAY[''produto''::text, ''pai''::text, ''variante''::text])))|true' THEN
    RAISE EXCEPTION 'paicor1_pos: CHECK integracao_linhas_tipo_chk fora do esperado (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
  SELECT pg_get_indexdef(i.indexrelid) || '|' || i.indisunique::text || '|' || i.indisvalid::text || '|' || i.indisready::text INTO v FROM pg_index i
   WHERE i.indexrelid = to_regclass('public.integracao_linhas_pai_unico') AND i.indrelid = to_regclass('public.integracao_linhas');
  IF v IS DISTINCT FROM 'CREATE UNIQUE INDEX integracao_linhas_pai_unico ON public.integracao_linhas USING btree (modelo_id, variante_key) WHERE (tipo = ''pai''::text)|true|true|true' THEN
    RAISE EXCEPTION 'paicor1_pos: indice integracao_linhas_pai_unico ausente, invalido ou com outra definicao (%)', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
