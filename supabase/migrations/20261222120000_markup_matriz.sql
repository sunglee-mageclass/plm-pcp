-- MARKUP AVANCADO - Task 3: RPC de LEITURA markup_matriz - monta a matriz da tela de Markup para um ESCOPO.
-- Spec: docs/superpowers/specs/2026-12-04-markup-avancado.md (tarefa T3). Molde de wrapper+core de RPC de leitura:
--   opcoes_colecao_modelos (20261103145000) e os _exportar_*; bloco de JOIN das 6 dims COPIADO de _integracao_extras
--   (20261030110000, ~linhas 200-233). Custo por modelo via _custo_unitario_modelos_core (20261024/26... wrapper em 20261013).
--
-- O que devolve (jsonb):
--   { nivel, faixas: [numeric ordenado do markup_faixas do escopo],
--     combinacoes: [ { as 6 dims + nomes, qtd, precos:[], custos:[], markup, preco_min, preco_max, modelos_alvo, ocasiao } ] }
--   - combinacoes = combinacoes DISTINTAS que existem nos MODELOS daquele escopo (EXCLUINDO reprovados), agrupadas pelas 6 dims
--     (no MACRO, _micro=false, sub_tecido = NULL; no MICRO inclui sub_tecido). qtd = nº de modelos; precos = preco_venda>0 (p/ o
--     front contar por faixa); custos = custo previsto (ou real se confirmado) de cada modelo (p/ a sugestao).
--   - markup/preco_min/preco_max/modelos_alvo/ocasiao = a ARQUITETURA JA SALVA (markup_arquitetura) daquele escopo, casada por
--     chave de combinacao (LEFT JOIN); combinacao sem linha salva vem com esses campos null.
--
-- Escopo (3 niveis alternativos):
--   'colecao': modelos.colecao_id = _colecao_id
--   'colsub' : modelos.colecao_id = _colecao_id AND modelos.subcolecao = (nome de colecao_subcolecoes de _subcolecao_id)
--   'mesano' : modelos.mes_id = _mes_id AND modelos.ano_id = _ano_id (transversal, cruza colecoes)
--
-- Seguranca: LEITURA nao ganha gate de pagina (segue o padrao das RPCs de leitura, ex. opcoes_colecao_modelos; devolve so o que o
--   usuario ja le por RLS). Wrapper DEFINER STABLE: auth.uid() null -> tenant_module_enabled('criacao') -> get_user_tenant_id ->
--   _core. EXECUTE do _core revogado dos 3; wrapper so authenticated+service_role.
--
-- Trava: so CREATE OR REPLACE de funcao (catalogo); nenhuma tabela/policy. Idempotente. Aditiva.
-- Aplicar: psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f <arquivo>  (NUNCA \i dentro de BEGIN...ROLLBACK).
-- Volta: supabase/rollback/20261222120000_markup_matriz_down.sql
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
BEGIN
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public.tenant_module_enabled(text)') IS NULL THEN
    RAISE EXCEPTION 'mm_dep: helper ausente (get_user_tenant_id/tenant_module_enabled)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._custo_unitario_modelos_core(uuid[])') IS NULL THEN
    RAISE EXCEPTION 'mm_dep: _custo_unitario_modelos_core ausente' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._pode_ver_custos()') IS NULL THEN
    RAISE EXCEPTION 'mm_dep: _pode_ver_custos ausente (gate de custo)' USING ERRCODE = 'P0001';
  END IF;
  IF to_regclass('public.markup_arquitetura') IS NULL OR to_regclass('public.markup_faixas') IS NULL THEN
    RAISE EXCEPTION 'mm_dep: exige a T2 (markup_arquitetura/markup_faixas)' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- _markup_matriz_core: monta a matriz para um escopo. EXECUTE revogado dos 3. Recebe o tenant por parametro (o wrapper o resolve).
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public._markup_matriz_core(
  _tenant uuid,
  _nivel text,
  _colecao_id uuid,
  _subcolecao_id uuid,
  _mes_id uuid,
  _ano_id uuid,
  _micro boolean
)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_micro boolean := coalesce(_micro, false);
  v_sub_nome text;
  v_ids uuid[];
  v_custos jsonb;
  v_faixas jsonb;
  v_combs jsonb;
BEGIN
  -- nome da subcolecao (so no nivel colsub); _subcolecao_id -> colecao_subcolecoes.nome
  IF _nivel = 'colsub' THEN
    -- btrim: o nome-alvo casa com nullif(btrim(m.subcolecao)) (MINOR da revisao: nome gravado c/ espaco nao casava)
    SELECT nullif(btrim(coalesce(sc.nome, '')), '') INTO v_sub_nome
      FROM public.colecao_subcolecoes sc
     WHERE sc.id = _subcolecao_id AND sc.tenant_id = _tenant;
  END IF;

  -- 1) MODELOS do escopo (da loja _tenant), EXCLUINDO reprovados (predicado canonico minusculo inline - _modelo_eh_reprovado
  --    tem EXECUTE revogado, de uma funcao que NAO o chama daria 42501; usamos o inline, byte-a-byte equivalente).
  --    Monta por modelo as 6 dims + nomes (molde copiado de _integracao_extras):
  --      linha  = modelos.linha_id -> linhas
  --      grupo  = modelos.categoria_principal_id -> categorias_produto.grupo_id -> grupos_produto
  --      categoria = categorias_produto (via categoria_principal_id)
  --      sub1   = subcategorias1_produto (via subcategoria1_id)
  --      cat.tecido = modelo_tecidos tipo='tecido' numero=1 (o mais antigo) -> artigos.categoria_tecido_id -> categorias_tecido;
  --                   vazia = a 1a por nome em artigo_categorias_tecido
  --      sub.tecido = artigo_categorias_tecido.subcategoria_tecido_id -> subcategorias_tecido (so no MICRO)
  WITH escopo AS (
    SELECT m.id AS modelo_id,
           m.linha_id,
           cp.grupo_id,
           m.categoria_principal_id AS categoria_id,
           m.subcategoria1_id,
           -- categoria de tecido do Tecido 1 (artigo.categoria_tecido_id, senao a 1a por nome do artigo)
           ( SELECT coalesce(a.categoria_tecido_id,
                      (SELECT act.categoria_tecido_id
                         FROM public.artigo_categorias_tecido act
                         JOIN public.categorias_tecido c2 ON c2.id = act.categoria_tecido_id AND c2.tenant_id = _tenant
                        WHERE act.artigo_id = a.id
                        ORDER BY c2.nome, c2.id
                        LIMIT 1))
               FROM public.modelo_tecidos mt
               JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = _tenant
              WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
              ORDER BY mt.created_at, mt.id
              LIMIT 1) AS categoria_tecido_id,
           -- subcategoria de tecido do Tecido 1 (so compoe a chave no MICRO)
           CASE WHEN v_micro THEN
             ( SELECT act.subcategoria_tecido_id
                 FROM public.modelo_tecidos mt
                 JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = _tenant
                 JOIN public.artigo_categorias_tecido act ON act.artigo_id = a.id
                 LEFT JOIN public.categorias_tecido ctp ON ctp.id = a.categoria_tecido_id
                WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
                  AND (a.categoria_tecido_id IS NULL OR act.categoria_tecido_id = a.categoria_tecido_id)
                ORDER BY mt.created_at, mt.id, act.subcategoria_tecido_id NULLS LAST
                LIMIT 1)
           ELSE NULL::uuid END AS subcategoria_tecido_id,
           coalesce(m.preco_venda, 0) AS preco_venda,
           m.id AS mid, m.nome AS modelo_nome,
           m.fotos_modelo AS fotos_modelo, m.croqui_url AS croqui_url, m.desenho_tecnico_url AS desenho_tecnico_url
      FROM public.modelos m
      LEFT JOIN public.categorias_produto cp ON cp.id = m.categoria_principal_id AND cp.tenant_id = _tenant
     WHERE m.tenant_id = _tenant
       AND lower(coalesce(m.status_desenvolvimento, '')) <> 'reprovado'
       AND lower(coalesce(m.status_planejamento, '')) <> 'reprovado'
       AND CASE _nivel
             WHEN 'colecao' THEN m.colecao_id = _colecao_id
             WHEN 'colsub'  THEN m.colecao_id = _colecao_id AND nullif(btrim(coalesce(m.subcolecao, '')), '') = v_sub_nome
             WHEN 'mesano'  THEN m.mes_id = _mes_id AND m.ano_id = _ano_id
             ELSE false
           END
  )
  SELECT array_agg(modelo_id) INTO v_ids FROM escopo;

  -- 2) custo por modelo (previsto, ou real se confirmado). SEGURANCA (P-230, achado HIGH da revisao):
  -- o _core NAO mascara; so o wrapper custo_unitario_modelos aplica _pode_ver_custos(). Replicamos o
  -- MESMO gate aqui, senao markup_matriz vazaria custo p/ quem nao pode ver (invariante #12). Quem nao
  -- vê custos recebe '{}' e as combinacoes vêm com custos: [] (a sugestao do front fica sem custo, ok).
  v_custos := CASE WHEN v_ids IS NULL OR cardinality(v_ids) = 0 OR NOT public._pode_ver_custos()
                   THEN '{}'::jsonb
                   ELSE public._custo_unitario_modelos_core(v_ids) END;

  -- recomputa o escopo (CTE nao sobrevive entre comandos) e agrupa por combinacao
  WITH escopo AS (
    SELECT m.id AS modelo_id,
           m.linha_id,
           cp.grupo_id,
           m.categoria_principal_id AS categoria_id,
           m.subcategoria1_id,
           ( SELECT coalesce(a.categoria_tecido_id,
                      (SELECT act.categoria_tecido_id
                         FROM public.artigo_categorias_tecido act
                         JOIN public.categorias_tecido c2 ON c2.id = act.categoria_tecido_id AND c2.tenant_id = _tenant
                        WHERE act.artigo_id = a.id
                        ORDER BY c2.nome, c2.id
                        LIMIT 1))
               FROM public.modelo_tecidos mt
               JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = _tenant
              WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
              ORDER BY mt.created_at, mt.id
              LIMIT 1) AS categoria_tecido_id,
           CASE WHEN v_micro THEN
             ( SELECT act.subcategoria_tecido_id
                 FROM public.modelo_tecidos mt
                 JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = _tenant
                 JOIN public.artigo_categorias_tecido act ON act.artigo_id = a.id
                 LEFT JOIN public.categorias_tecido ctp ON ctp.id = a.categoria_tecido_id
                WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
                  AND (a.categoria_tecido_id IS NULL OR act.categoria_tecido_id = a.categoria_tecido_id)
                ORDER BY mt.created_at, mt.id, act.subcategoria_tecido_id NULLS LAST
                LIMIT 1)
           ELSE NULL::uuid END AS subcategoria_tecido_id,
           coalesce(m.preco_venda, 0) AS preco_venda,
           m.id AS mid, m.nome AS modelo_nome,
           m.fotos_modelo AS fotos_modelo, m.croqui_url AS croqui_url, m.desenho_tecnico_url AS desenho_tecnico_url
      FROM public.modelos m
      LEFT JOIN public.categorias_produto cp ON cp.id = m.categoria_principal_id AND cp.tenant_id = _tenant
     WHERE m.tenant_id = _tenant
       AND lower(coalesce(m.status_desenvolvimento, '')) <> 'reprovado'
       AND lower(coalesce(m.status_planejamento, '')) <> 'reprovado'
       AND CASE _nivel
             WHEN 'colecao' THEN m.colecao_id = _colecao_id
             WHEN 'colsub'  THEN m.colecao_id = _colecao_id AND nullif(btrim(coalesce(m.subcolecao, '')), '') = v_sub_nome
             WHEN 'mesano'  THEN m.mes_id = _mes_id AND m.ano_id = _ano_id
             ELSE false
           END
  ),
  agrupado AS (
    SELECT e.linha_id, e.grupo_id, e.categoria_id, e.subcategoria1_id, e.categoria_tecido_id, e.subcategoria_tecido_id,
           count(*)::int AS qtd,
           -- precos de venda > 0 (p/ o front contar por faixa)
           coalesce(jsonb_agg(to_jsonb(e.preco_venda) ORDER BY e.preco_venda) FILTER (WHERE e.preco_venda > 0), '[]'::jsonb) AS precos,
           -- custos: previsto, ou real se confirmado
           coalesce(jsonb_agg(
             to_jsonb(CASE WHEN coalesce((v_custos -> e.modelo_id::text ->> 'confirmado')::boolean, false)
                           THEN coalesce((v_custos -> e.modelo_id::text ->> 'real')::numeric,
                                         (v_custos -> e.modelo_id::text ->> 'previsto')::numeric)
                           ELSE (v_custos -> e.modelo_id::text ->> 'previsto')::numeric END)
             ORDER BY e.modelo_id
           ) FILTER (WHERE (v_custos -> e.modelo_id::text) IS NOT NULL), '[]'::jsonb) AS custos,
           -- modelos POR COMBINACAO (p/ o bloco expandido: produtos certos por cat.tecido, sem duplicar a logica
           -- de tecido no front; custo mascarado igual ao resto). Ordena por nome. 1 objeto por modelo.
           coalesce(jsonb_agg(jsonb_build_object(
             'id', e.mid,
             'nome', e.modelo_nome,
             'preco', e.preco_venda,
             'custo', CASE WHEN coalesce((v_custos -> e.modelo_id::text ->> 'confirmado')::boolean, false)
                           THEN coalesce((v_custos -> e.modelo_id::text ->> 'real')::numeric,
                                         (v_custos -> e.modelo_id::text ->> 'previsto')::numeric)
                           ELSE (v_custos -> e.modelo_id::text ->> 'previsto')::numeric END,
             'fotos_modelo', to_jsonb(coalesce(e.fotos_modelo, ARRAY[]::text[])),
             'croqui_url', e.croqui_url,
             'desenho_tecnico_url', e.desenho_tecnico_url
           ) ORDER BY e.modelo_nome NULLS LAST, e.mid), '[]'::jsonb) AS modelos
      FROM escopo e
     GROUP BY e.linha_id, e.grupo_id, e.categoria_id, e.subcategoria1_id, e.categoria_tecido_id, e.subcategoria_tecido_id
  ),
  arq AS (
    -- a arquitetura JA SALVA daquele escopo (so as combinacoes salvas)
    SELECT a.linha_id, a.grupo_id, a.categoria_id, a.subcategoria1_id, a.categoria_tecido_id, a.subcategoria_tecido_id,
           a.markup, a.preco_min, a.preco_max, a.modelos_alvo, a.ocasiao
      FROM public.markup_arquitetura a
     WHERE a.tenant_id = _tenant
       AND a.nivel = _nivel
       AND coalesce(a.colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid)
       AND coalesce(a.subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid)
       AND coalesce(a.mes_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_mes_id,        '00000000-0000-0000-0000-000000000000'::uuid)
       AND coalesce(a.ano_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_ano_id,        '00000000-0000-0000-0000-000000000000'::uuid)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'linha_id', g.linha_id,
           'linha_nome', ln.nome,
           'grupo_id', g.grupo_id,
           'grupo_nome', gr.nome,
           'categoria_id', g.categoria_id,
           'categoria_nome', cat.nome,
           'subcategoria1_id', g.subcategoria1_id,
           'subcategoria1_nome', s1.nome,
           'categoria_tecido_id', g.categoria_tecido_id,
           'categoria_tecido_nome', ct.nome,
           'subcategoria_tecido_id', g.subcategoria_tecido_id,
           'subcategoria_tecido_nome', st.nome,
           'qtd', g.qtd,
           'precos', g.precos,
           'custos', g.custos,
           'modelos', g.modelos,
           'markup', ar.markup,
           'preco_min', ar.preco_min,
           'preco_max', ar.preco_max,
           'modelos_alvo', ar.modelos_alvo,
           'ocasiao', ar.ocasiao
         ) ORDER BY gr.nome NULLS LAST, cat.nome NULLS LAST, s1.nome NULLS LAST, ln.nome NULLS LAST, ct.nome NULLS LAST, st.nome NULLS LAST), '[]'::jsonb)
    INTO v_combs
    FROM agrupado g
    LEFT JOIN public.linhas ln ON ln.id = g.linha_id AND ln.tenant_id = _tenant
    LEFT JOIN public.grupos_produto gr ON gr.id = g.grupo_id AND gr.tenant_id = _tenant
    LEFT JOIN public.categorias_produto cat ON cat.id = g.categoria_id AND cat.tenant_id = _tenant
    LEFT JOIN public.subcategorias1_produto s1 ON s1.id = g.subcategoria1_id AND s1.tenant_id = _tenant
    LEFT JOIN public.categorias_tecido ct ON ct.id = g.categoria_tecido_id AND ct.tenant_id = _tenant
    LEFT JOIN public.subcategorias_tecido st ON st.id = g.subcategoria_tecido_id AND st.tenant_id = _tenant
    LEFT JOIN arq ar
      ON  coalesce(ar.linha_id,               '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(g.linha_id,               '00000000-0000-0000-0000-000000000000'::uuid)
      AND coalesce(ar.grupo_id,               '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(g.grupo_id,               '00000000-0000-0000-0000-000000000000'::uuid)
      AND coalesce(ar.categoria_id,           '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(g.categoria_id,           '00000000-0000-0000-0000-000000000000'::uuid)
      AND coalesce(ar.subcategoria1_id,       '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(g.subcategoria1_id,       '00000000-0000-0000-0000-000000000000'::uuid)
      AND coalesce(ar.categoria_tecido_id,    '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(g.categoria_tecido_id,    '00000000-0000-0000-0000-000000000000'::uuid)
      AND coalesce(ar.subcategoria_tecido_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(g.subcategoria_tecido_id, '00000000-0000-0000-0000-000000000000'::uuid);

  -- 3) faixas do escopo (ordenadas)
  SELECT coalesce(jsonb_agg(to_jsonb(f.valor) ORDER BY f.valor), '[]'::jsonb) INTO v_faixas
    FROM public.markup_faixas f
   WHERE f.tenant_id = _tenant
     AND f.nivel = _nivel
     AND coalesce(f.colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_colecao_id,    '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(f.subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_subcolecao_id, '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(f.mes_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_mes_id,        '00000000-0000-0000-0000-000000000000'::uuid)
     AND coalesce(f.ano_id,        '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(_ano_id,        '00000000-0000-0000-0000-000000000000'::uuid);

  RETURN jsonb_build_object('nivel', _nivel, 'faixas', v_faixas, 'combinacoes', v_combs);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public._markup_matriz_core(uuid, text, uuid, uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;

-- ======================================================================================================================================
-- markup_matriz: wrapper (login -> modulo criacao -> tenant -> _core). LEITURA nao ganha gate de pagina (padrao das RPCs de leitura).
-- ======================================================================================================================================
CREATE OR REPLACE FUNCTION public.markup_matriz(
  _nivel text,
  _colecao_id uuid,
  _subcolecao_id uuid,
  _mes_id uuid,
  _ano_id uuid,
  _micro boolean DEFAULT false
)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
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
  v_tenant := public.get_user_tenant_id();
  RETURN public._markup_matriz_core(v_tenant, _nivel, _colecao_id, _subcolecao_id, _mes_id, _ano_id, _micro);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.markup_matriz(text, uuid, uuid, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.markup_matriz(text, uuid, uuid, uuid, uuid, boolean) TO authenticated, service_role;

-- ======================================================================================================================================
-- Pos-condicao: ACL das funcoes (wrapper executavel por authenticated, _core nao; anon nunca).
-- ======================================================================================================================================
DO $pos$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.markup_matriz(text,uuid,uuid,uuid,uuid,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._markup_matriz_core(uuid,text,uuid,uuid,uuid,uuid,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.markup_matriz(text,uuid,uuid,uuid,uuid,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public._markup_matriz_core(uuid,text,uuid,uuid,uuid,uuid,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'mm_pos: ACL das funcoes do markup_matriz fora do esperado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
