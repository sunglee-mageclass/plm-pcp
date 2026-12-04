-- MARKUP AVANCADO - Task 2: tabelas markup_arquitetura + markup_faixas + RPC markup_arquitetura_salvar (colaborativa, estado completo).
-- Spec: docs/superpowers/specs/2026-12-04-markup-avancado.md (secoes "Modelo de dados" e "Tarefas T2").
-- Molde byte-a-byte: supabase/migrations/20261219140000_conjunto_precos.sql (ACL/RLS/pos) e 20261219150000_conjunto_preco_rpcs.sql (RPC DEFINER).
--
-- Guarda a arquitetura de markup por ESCOPO (3 niveis alternativos, sem heranca) x COMBINACAO (6 dims nullable = "qualquer"):
--   1) TABELA markup_arquitetura: escopo {nivel colecao|colsub|mesano, colecao_id, subcolecao_id, mes_id, ano_id} + 6 dims
--      (linha_id, grupo_id, categoria_id, subcategoria1_id, categoria_tecido_id, subcategoria_tecido_id) + valores
--      (markup null=herda, preco_min, preco_max, modelos_alvo, ocasiao). SEM FK dura (colunas embedadas - regra "O que NAO fazer").
--      Chave unica = INDICE DE EXPRESSAO com COALESCE para uma sentinela nil (uuid zero) nas 10 colunas nullable do escopo+dims +
--      (tenant_id, nivel). O ON CONFLICT nao e usado (estado completo delete+reinsert), mas o indice garante a unicidade.
--      Indice de leitura (tenant_id, nivel, colecao_id).
--   2) TABELA markup_faixas: regua de pontos de preco POR ESCOPO. Mesma escopo + valor numeric. Indice unico por escopo+valor.
--   3) ACL/RLS: cliente (authenticated) SO le (SELECT); escrita so por RPC DEFINER. anon sem nada. set_tenant_id_trg no INSERT.
--   4) RPC markup_arquitetura_salvar (wrapper + _core, EXECUTE do _core revogado dos 3): estado COMPLETO por escopo
--      (apaga as linhas do escopo+tenant e reinsere as faixas + combinacoes numa transacao). Portao: login -> modulo criacao ->
--      pagina cadastro_markup (_seg_exige_pagina) -> valida escopo/valores -> get_user_tenant_id -> delete+insert.
--
-- Trava: CREATE TABLE (novas, 0 linhas) + CREATE POLICY (o hook supautils prende ~23 tabelas de auth/storage/realtime ate o COMMIT)
--   -> HORARIO CALMO; 55P03 = nada mudou, rodar de novo. Idempotente.
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>  (NUNCA \i dentro de BEGIN...ROLLBACK).
-- Volta: supabase/rollback/20261222110000_markup_arquitetura_down.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
BEGIN
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.set_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'ma_dep: helper ausente (get_user_tenant_id/set_tenant_id)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.tenant_module_enabled(text)') IS NULL THEN
    RAISE EXCEPTION 'ma_dep: helper ausente (_seg_exige_pagina/tenant_module_enabled)' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) TABELA markup_arquitetura (escopo x combinacao)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.markup_arquitetura (
  id                      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               uuid        NOT NULL,
  -- escopo (um nivel por vez; ids nulos conforme o nivel)
  nivel                   text        NOT NULL CHECK (nivel IN ('colecao','colsub','mesano')),
  colecao_id              uuid,
  subcolecao_id           uuid,
  mes_id                  uuid,
  ano_id                  uuid,
  -- 6 dims (combinacao; nullable = "qualquer"); SEM FK dura (valor embedado)
  linha_id                uuid,
  grupo_id                uuid,
  categoria_id            uuid,
  subcategoria1_id        uuid,
  categoria_tecido_id     uuid,
  subcategoria_tecido_id  uuid,
  -- valores
  markup                  numeric,              -- null = herda da linha
  preco_min               numeric,
  preco_max               numeric,
  modelos_alvo            integer,
  ocasiao                 text,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

-- Chave unica por escopo+combinacao: COALESCE para a sentinela nil (uuid zero) nas 10 colunas nullable.
CREATE UNIQUE INDEX IF NOT EXISTS uq_markup_arquitetura_escopo_comb
  ON public.markup_arquitetura (
    tenant_id,
    nivel,
    coalesce(colecao_id,             '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(subcolecao_id,          '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(mes_id,                 '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(ano_id,                 '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(linha_id,               '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(grupo_id,               '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(categoria_id,           '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(subcategoria1_id,       '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(categoria_tecido_id,    '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(subcategoria_tecido_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

CREATE INDEX IF NOT EXISTS idx_markup_arquitetura_leitura
  ON public.markup_arquitetura (tenant_id, nivel, colecao_id);

CREATE OR REPLACE TRIGGER set_tenant_id_trg BEFORE INSERT ON public.markup_arquitetura FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id();

-- ======================================================================================================================================
-- 2) TABELA markup_faixas (regua de pontos de preco POR ESCOPO)
-- ======================================================================================================================================
CREATE TABLE IF NOT EXISTS public.markup_faixas (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid        NOT NULL,
  nivel          text        NOT NULL CHECK (nivel IN ('colecao','colsub','mesano')),
  colecao_id     uuid,
  subcolecao_id  uuid,
  mes_id         uuid,
  ano_id         uuid,
  valor          numeric     NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_markup_faixas_escopo_valor
  ON public.markup_faixas (
    tenant_id,
    nivel,
    coalesce(colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(mes_id,        '00000000-0000-0000-0000-000000000000'::uuid),
    coalesce(ano_id,        '00000000-0000-0000-0000-000000000000'::uuid),
    valor
  );

CREATE OR REPLACE TRIGGER set_tenant_id_trg BEFORE INSERT ON public.markup_faixas FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id();

-- ======================================================================================================================================
-- 3) ACL + RLS: o cliente SO le (escrita so por RPC DEFINER)
-- ======================================================================================================================================
REVOKE ALL ON public.markup_arquitetura FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.markup_arquitetura TO authenticated;
GRANT ALL ON public.markup_arquitetura TO service_role;

REVOKE ALL ON public.markup_faixas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.markup_faixas TO authenticated;
GRANT ALL ON public.markup_faixas TO service_role;

ALTER TABLE public.markup_arquitetura ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_select ON public.markup_arquitetura;
CREATE POLICY tenant_select ON public.markup_arquitetura FOR SELECT TO authenticated USING (tenant_id = public.get_user_tenant_id());

ALTER TABLE public.markup_faixas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_select ON public.markup_faixas;
CREATE POLICY tenant_select ON public.markup_faixas FOR SELECT TO authenticated USING (tenant_id = public.get_user_tenant_id());

-- ======================================================================================================================================
-- 4a) _markup_valida_escopo: nivel coerente com os ids (helper interno; EXECUTE revogado dos 3)
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._markup_valida_escopo(_nivel text, _colecao_id uuid, _subcolecao_id uuid, _mes_id uuid, _ano_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Mensagens ASCII no prefixo (traduziveis no front depois).
  IF _nivel = 'colecao' THEN
    IF _colecao_id IS NULL THEN
      RAISE EXCEPTION 'escopo_invalido: colecao exige colecao_id' USING ERRCODE = 'P0001';
    END IF;
  ELSIF _nivel = 'colsub' THEN
    IF _colecao_id IS NULL OR _subcolecao_id IS NULL THEN
      RAISE EXCEPTION 'escopo_invalido: colsub exige colecao_id e subcolecao_id' USING ERRCODE = 'P0001';
    END IF;
  ELSIF _nivel = 'mesano' THEN
    IF _mes_id IS NULL OR _ano_id IS NULL THEN
      RAISE EXCEPTION 'escopo_invalido: mesano exige mes_id e ano_id' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'escopo_invalido: nivel desconhecido' USING ERRCODE = 'P0001';
  END IF;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._markup_valida_escopo(text, uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 4b) _markup_arquitetura_salvar_core: estado COMPLETO por escopo (apaga e reinsere). EXECUTE revogado dos 3.
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._markup_arquitetura_salvar_core(
  _tenant uuid,
  _nivel text,
  _colecao_id uuid,
  _subcolecao_id uuid,
  _mes_id uuid,
  _ano_id uuid,
  _faixas numeric[],
  _combinacoes jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_faixa numeric;
  v_comb  jsonb;
  v_markup numeric;
  v_min numeric;
  v_max numeric;
  v_alvo integer;
  v_n_faixas integer := 0;
  v_n_comb integer := 0;
BEGIN
  -- escopo coerente
  PERFORM public._markup_valida_escopo(_nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id);

  -- valida valores das combinacoes ANTES de apagar (tudo ou nada; se algo invalido, nada muda)
  IF _combinacoes IS NOT NULL AND jsonb_typeof(_combinacoes) <> 'array' THEN
    RAISE EXCEPTION 'markup_invalido: combinacoes deve ser um array' USING ERRCODE = 'P0001';
  END IF;
  IF _combinacoes IS NOT NULL THEN
    FOR v_comb IN SELECT * FROM jsonb_array_elements(_combinacoes) LOOP
      v_markup := NULLIF(v_comb->>'markup','')::numeric;
      v_min    := NULLIF(v_comb->>'preco_min','')::numeric;
      v_max    := NULLIF(v_comb->>'preco_max','')::numeric;
      v_alvo   := NULLIF(v_comb->>'modelos_alvo','')::integer;
      IF v_markup IS NOT NULL AND v_markup < 0 THEN
        RAISE EXCEPTION 'markup_invalido: markup deve ser >= 0' USING ERRCODE = 'P0001';
      END IF;
      IF v_alvo IS NOT NULL AND v_alvo < 0 THEN
        RAISE EXCEPTION 'markup_invalido: modelos_alvo deve ser >= 0' USING ERRCODE = 'P0001';
      END IF;
      IF v_min IS NOT NULL AND v_max IS NOT NULL AND v_max < v_min THEN
        RAISE EXCEPTION 'preco_min_maior: preco_max deve ser >= preco_min' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
  END IF;

  -- ESTADO COMPLETO por escopo: apaga as linhas daquele escopo+tenant (defesa em profundidade multi-tenant: tenant_id = _tenant).
  DELETE FROM public.markup_arquitetura
   WHERE tenant_id = _tenant
     AND nivel = _nivel
     AND coalesce(colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(mes_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_mes_id,        '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(ano_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_ano_id,        '00000000-0000-0000-0000-000000000000'::uuid);

  DELETE FROM public.markup_faixas
   WHERE tenant_id = _tenant
     AND nivel = _nivel
     AND coalesce(colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(mes_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_mes_id,        '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(ano_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_ano_id,        '00000000-0000-0000-0000-000000000000'::uuid);

  -- reinsere as faixas (distintas; ignora nulos)
  IF _faixas IS NOT NULL THEN
    FOR v_faixa IN SELECT DISTINCT x FROM unnest(_faixas) AS x WHERE x IS NOT NULL LOOP
      INSERT INTO public.markup_faixas (tenant_id, nivel, colecao_id, subcolecao_id, mes_id, ano_id, valor)
      VALUES (_tenant, _nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id, v_faixa);
      v_n_faixas := v_n_faixas + 1;
    END LOOP;
  END IF;

  -- reinsere as combinacoes
  IF _combinacoes IS NOT NULL THEN
    FOR v_comb IN SELECT * FROM jsonb_array_elements(_combinacoes) LOOP
      BEGIN
        INSERT INTO public.markup_arquitetura (
          tenant_id, nivel, colecao_id, subcolecao_id, mes_id, ano_id,
          linha_id, grupo_id, categoria_id, subcategoria1_id, categoria_tecido_id, subcategoria_tecido_id,
          markup, preco_min, preco_max, modelos_alvo, ocasiao
        ) VALUES (
          _tenant, _nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id,
          NULLIF(v_comb->>'linha_id','')::uuid,
          NULLIF(v_comb->>'grupo_id','')::uuid,
          NULLIF(v_comb->>'categoria_id','')::uuid,
          NULLIF(v_comb->>'subcategoria1_id','')::uuid,
          NULLIF(v_comb->>'categoria_tecido_id','')::uuid,
          NULLIF(v_comb->>'subcategoria_tecido_id','')::uuid,
          NULLIF(v_comb->>'markup','')::numeric,
          NULLIF(v_comb->>'preco_min','')::numeric,
          NULLIF(v_comb->>'preco_max','')::numeric,
          NULLIF(v_comb->>'modelos_alvo','')::integer,
          NULLIF(v_comb->>'ocasiao','')
        );
      EXCEPTION WHEN unique_violation THEN
        -- duas combinacoes com a MESMA combinacao de dims no payload (colidem na chave unica do escopo).
        RAISE EXCEPTION 'combinacao_duplicada: dims repetidos no payload' USING ERRCODE = 'P0001';
      END;
      v_n_comb := v_n_comb + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('nivel', _nivel, 'faixas', v_n_faixas, 'combinacoes', v_n_comb);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._markup_arquitetura_salvar_core(uuid, text, uuid, uuid, uuid, uuid, numeric[], jsonb) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- 4c) markup_arquitetura_salvar: wrapper com os portoes (login -> modulo -> pagina) e chama o _core
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.markup_arquitetura_salvar(
  _nivel text,
  _colecao_id uuid,
  _subcolecao_id uuid,
  _mes_id uuid,
  _ano_id uuid,
  _faixas numeric[],
  _combinacoes jsonb
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_tenant uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'nao_autenticado' USING ERRCODE = '42501';
  END IF;
  IF NOT public.tenant_module_enabled('criacao') THEN
    RAISE EXCEPTION 'modulo_desligado: criacao' USING ERRCODE = '42501';
  END IF;
  -- [seg s3] permissao de PAGINA no servidor (P-231 = D2 A): exige EDITAR cadastro_markup.
  PERFORM public._seg_exige_pagina('cadastro_markup');
  v_tenant := public.get_user_tenant_id();
  RETURN public._markup_arquitetura_salvar_core(v_tenant, _nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id, _faixas, _combinacoes);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.markup_arquitetura_salvar(text, uuid, uuid, uuid, uuid, numeric[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.markup_arquitetura_salvar(text, uuid, uuid, uuid, uuid, numeric[], jsonb) TO authenticated, service_role;

-- ======================================================================================================================================
-- Pos-condicao: ACL das tabelas (cliente so le; anon nada) + ACL das funcoes (wrapper executavel, _core nao; anon nunca).
-- ======================================================================================================================================
DO $pos$
BEGIN
  -- tabelas
  IF has_table_privilege('authenticated', 'public.markup_arquitetura', 'INSERT')
     OR has_table_privilege('authenticated', 'public.markup_arquitetura', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.markup_arquitetura', 'DELETE')
     OR has_table_privilege('authenticated', 'public.markup_arquitetura', 'TRUNCATE')
     OR NOT has_table_privilege('authenticated', 'public.markup_arquitetura', 'SELECT')
     OR has_table_privilege('anon', 'public.markup_arquitetura', 'SELECT') THEN
    RAISE EXCEPTION 'ma_pos: ACL de markup_arquitetura fora do esperado' USING ERRCODE = 'P0001';
  END IF;
  IF has_table_privilege('authenticated', 'public.markup_faixas', 'INSERT')
     OR has_table_privilege('authenticated', 'public.markup_faixas', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.markup_faixas', 'DELETE')
     OR has_table_privilege('authenticated', 'public.markup_faixas', 'TRUNCATE')
     OR NOT has_table_privilege('authenticated', 'public.markup_faixas', 'SELECT')
     OR has_table_privilege('anon', 'public.markup_faixas', 'SELECT') THEN
    RAISE EXCEPTION 'ma_pos: ACL de markup_faixas fora do esperado' USING ERRCODE = 'P0001';
  END IF;
  -- funcoes: wrapper executavel por authenticated, _core/helper NAO; anon nunca
  IF NOT has_function_privilege('authenticated', 'public.markup_arquitetura_salvar(text,uuid,uuid,uuid,uuid,numeric[],jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._markup_valida_escopo(text,uuid,uuid,uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.markup_arquitetura_salvar(text,uuid,uuid,uuid,uuid,numeric[],jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._markup_arquitetura_salvar_core(uuid,text,uuid,uuid,uuid,uuid,numeric[],jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'ma_pos: ACL das funcoes do markup fora do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
