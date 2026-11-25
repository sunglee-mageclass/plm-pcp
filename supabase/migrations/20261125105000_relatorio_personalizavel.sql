-- Relatorio personalizavel (Dashboard > Relatorio, 24/nov/2026): CATALOGO de dimensoes/medidas/filtros (WHITELIST de seguranca).
-- Desenho: docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md (secao 4 e 7.1). Plano: .superpowers/sdd/2026-11-24-relatorio-personalizavel/.
--
--   public._relatorio_catalogo() -> jsonb  {dimensoes:[{key,rotulo,tipo,card}], medidas:[{key,rotulo,gate}], filtros:[...]}
--       (IMMUTABLE; EXECUTE revogado de PUBLIC/anon/authenticated; so service_role). Lista SO chave/rotulo/tipo/gate/card;
--       os fragmentos SQL de join de cada chave ficam embutidos no motor (_relatorio_executar_core), acrescentado nesta
--       MESMA migration pelas Tasks 3-4 (o COMMIT unico fica no fim do arquivo; o motor entra antes dele).
--
-- Fonte unica do lado TS: src/lib/relatorio/catalogo.ts. O teste tests/integration/relatorio-catalogo.test.ts garante
-- catalogo SQL == TS (anti-drift). Seguranca: nenhuma string do cliente vira SQL; so a CHAVE (whitelist) escolhe um fragmento fixo.
-- [Task 3] MOTOR (acrescentado ANTES do COMMIT, no fim do arquivo): relatorio_executar(jsonb) [wrapper authenticated] ->
--       _relatorio_executar_core(uuid,jsonb) [DEFINER, EXECUTE so service_role] + 5 helpers de fragmento/validacao
--       (_relatorio_dim_sql/_base_sql/_medida_sql/_filtro_lista/_data, todos fechados). So CREATE de funcoes NOVAS.
-- Trava: so catalogo (CREATE OR REPLACE FUNCTION + GRANT/REVOKE). Nada em tabelas, policies, auth/storage/realtime. Idempotente.
-- Volta: supabase/rollback/20261125105000_relatorio_personalizavel_down.sql (DROP das funcoes _relatorio_*/relatorio_* desta migration).
-- Banco ANTES do site. Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

CREATE OR REPLACE FUNCTION public._relatorio_catalogo() RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT jsonb_build_object(
    'dimensoes', $dims$
    [
      {"key":"grupo","rotulo":"Grupo","tipo":"produto","card":1},
      {"key":"categoria","rotulo":"Categoria","tipo":"produto","card":1},
      {"key":"subcategoria1","rotulo":"Subcategoria 1","tipo":"produto","card":1},
      {"key":"subcategoria2","rotulo":"Subcategoria 2","tipo":"produto","card":1},
      {"key":"linha","rotulo":"Linha","tipo":"produto","card":1},
      {"key":"colecao","rotulo":"Coleção","tipo":"produto","card":1},
      {"key":"subcolecao","rotulo":"Subcoleção","tipo":"produto","card":1},
      {"key":"semana","rotulo":"Semana","tipo":"tempo","card":1},
      {"key":"mes","rotulo":"Mês","tipo":"tempo","card":1},
      {"key":"ano","rotulo":"Ano","tipo":"tempo","card":1},
      {"key":"estilista","rotulo":"Estilista","tipo":"processo","card":1},
      {"key":"modelista","rotulo":"Modelista","tipo":"processo","card":1},
      {"key":"origem","rotulo":"Origem","tipo":"produto","card":1},
      {"key":"etapa_kanban","rotulo":"Etapa (Desenvolvimento)","tipo":"processo","card":1},
      {"key":"etapa_planejamento","rotulo":"Etapa (Planejamento)","tipo":"processo","card":1},
      {"key":"lancado","rotulo":"Lançado","tipo":"processo","card":1},
      {"key":"mes_lancamento","rotulo":"Mês de lançamento","tipo":"tempo","card":1},
      {"key":"tamanho_tipo","rotulo":"Tamanho em","tipo":"produto","card":1},
      {"key":"versao","rotulo":"Versão","tipo":"produto","card":1},
      {"key":"tecido_principal","rotulo":"Tecido principal","tipo":"material","card":1},
      {"key":"tecido_qualquer","rotulo":"Tecido/Forro/Entretela","tipo":"material","card":2},
      {"key":"categoria_tecido","rotulo":"Categoria do tecido","tipo":"material","card":1},
      {"key":"subcategoria_tecido","rotulo":"Subcategoria do tecido","tipo":"material","card":1},
      {"key":"fornecedor_tecido","rotulo":"Fornecedor do tecido","tipo":"material","card":1},
      {"key":"aviamento","rotulo":"Aviamento","tipo":"material","card":2},
      {"key":"categoria_aviamento","rotulo":"Categoria do aviamento","tipo":"material","card":2},
      {"key":"material_aviamento","rotulo":"Material do aviamento","tipo":"material","card":2},
      {"key":"cor_aviamento","rotulo":"Cor do aviamento","tipo":"cor","card":2},
      {"key":"insumo","rotulo":"Insumo","tipo":"material","card":2},
      {"key":"tipo_insumo","rotulo":"Tipo de insumo","tipo":"material","card":2},
      {"key":"cor","rotulo":"Cor do produto","tipo":"cor","card":2},
      {"key":"cor_base","rotulo":"Cor base","tipo":"cor","card":2},
      {"key":"cor_apelido","rotulo":"Cor apelido","tipo":"cor","card":2},
      {"key":"loja_direcionamento","rotulo":"Loja (direcionamento)","tipo":"processo","card":2}
    ]
    $dims$::jsonb,
    'medidas', $meds$
    [
      {"key":"n_produtos","rotulo":"Nº de produtos","gate":"nenhum"},
      {"key":"n_familias","rotulo":"Nº de produtos (famílias)","gate":"nenhum"},
      {"key":"pecas_planejadas","rotulo":"Peças planejadas","gate":"nenhum"},
      {"key":"pecas_reais","rotulo":"Peças reais (CQ liberado)","gate":"nenhum"},
      {"key":"pecas_direcionadas","rotulo":"Peças direcionadas","gate":"nenhum"},
      {"key":"n_cores_medio","rotulo":"Cores por produto (média)","gate":"nenhum"},
      {"key":"n_versoes_medio","rotulo":"Versões por família (média)","gate":"nenhum"},
      {"key":"consumo_tecido_previsto_m","rotulo":"Consumo previsto de tecido (m)","gate":"nenhum"},
      {"key":"custo_previsto_medio","rotulo":"Custo previsto (média)","gate":"custo"},
      {"key":"custo_real_medio","rotulo":"Custo real (média)","gate":"custo"},
      {"key":"custo_previsto_total","rotulo":"Custo previsto (total)","gate":"custo"},
      {"key":"custo_real_total","rotulo":"Custo real (total)","gate":"custo"},
      {"key":"desvio_custo","rotulo":"Desvio real − previsto","gate":"custo"},
      {"key":"custo_tecido_medio","rotulo":"Custo de tecido (média)","gate":"custo"},
      {"key":"custo_aviamento_medio","rotulo":"Custo de aviamento (média)","gate":"custo"},
      {"key":"custo_mo_medio","rotulo":"Custo de mão de obra (média)","gate":"custo"},
      {"key":"preco_varejo_medio","rotulo":"Preço de venda (média)","gate":"preco_varejo"},
      {"key":"preco_atacado_medio","rotulo":"Preço de atacado (média)","gate":"preco_atacado"},
      {"key":"preco_sobre_custo","rotulo":"Preço ÷ custo","gate":"preco_ambos"},
      {"key":"leadtime_planejamento_dias","rotulo":"Dias em Planejamento (média)","gate":"nenhum"},
      {"key":"leadtime_kanban_dias","rotulo":"Dias em Desenvolvimento (média)","gate":"nenhum"},
      {"key":"leadtime_cad_corte_dias","rotulo":"Dias em CAD/Corte (média)","gate":"nenhum"},
      {"key":"leadtime_servicos_dias","rotulo":"Dias em Serviços (média)","gate":"nenhum"},
      {"key":"leadtime_cq_dias","rotulo":"Dias em CQ (média)","gate":"nenhum"},
      {"key":"leadtime_direcionamento_dias","rotulo":"Dias em Direcionamento (média)","gate":"nenhum"},
      {"key":"leadtime_lancamento_dias","rotulo":"Dias em Lançamento (média)","gate":"nenhum"},
      {"key":"leadtime_compra_dias","rotulo":"Dias em Compra (média)","gate":"nenhum"},
      {"key":"leadtime_total_dias","rotulo":"Lead time total (média)","gate":"nenhum"},
      {"key":"pct_reprovados","rotulo":"% reprovados","gate":"nenhum"},
      {"key":"pct_lancados","rotulo":"% lançados","gate":"nenhum"}
    ]
    $meds$::jsonb,
    'filtros', $fils$["periodo","colecoes","subcolecoes","origens","linhas","grupos","categorias","estilistas","etapas","lancado","incluir_reprovados","versoes"]$fils$::jsonb
  );
$fn$;

REVOKE EXECUTE ON FUNCTION public._relatorio_catalogo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_catalogo() TO service_role;

-- Pos-condicao de ACL: so o dono e o service_role executam o catalogo.
DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public._relatorio_catalogo()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._relatorio_catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: _relatorio_catalogo ainda executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('service_role', 'public._relatorio_catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: service_role sem EXECUTE em _relatorio_catalogo' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- =====================================================================================================================
-- [Task 3] MOTOR: relatorio_executar (wrapper) -> _relatorio_executar_core (DEFINER) + 5 helpers de fragmento/validacao.
--   Seguranca: NENHUMA string do cliente entra no SQL. As CHAVES do _config sao validadas contra _relatorio_catalogo() (chave
--   fora -> P0001 relatorio_config_invalida); cada chave valida escolhe um fragmento LITERAL dos helpers abaixo (corpo da
--   funcao, nunca derivado do _config). Valores de filtro entram por variavel/parametro ($n via USING), nunca concatenados.
--   Contagem: sempre por produto DISTINCT (dimensoes 1:N nao inflam); cada nivel do ROLLUP e recalculado sobre DISTINCT
--   (chaves do nivel, produto) - subtotal de dimensao 1:N conta o produto 1 vez, nao a soma dos filhos.
--   Custo/preco mascarados DENTRO do core: medida sem permissao = null + aviso (nunca 0).
--   Todos os _relatorio_* tem EXECUTE revogado de PUBLIC/anon/authenticated; so o wrapper relatorio_executar e publico (authenticated).
-- =====================================================================================================================

-- Guarda de dependencias + sobrecarga (rodar de novo nao pode mascarar uma sobrecarga antiga com assinatura diferente).
DO $dep$
DECLARE v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'public._modelo_colecao_rotulo(uuid,uuid,text)', 'public._modelo_no_periodo(uuid,uuid,date,date)',
    'public._custo_unitario_modelos_core(uuid[])', 'public._dashboard_leadtime_itens_core(uuid,text,text)',
    'public._cq_liberado(uuid)', 'public._pode_ver_custos()', 'public.user_can_view(text)',
    'public._exige_modulos(text[])', 'public.get_user_tenant_id()', 'public._relatorio_catalogo()',
    'public._grade_soma_pares(uuid,uuid[])', 'public._kanban_status_rows(uuid)', 'public._perm_efetiva(uuid)',
    'public.is_super_admin()'
  ] LOOP
    IF to_regprocedure(v_sig) IS NULL THEN
      RAISE EXCEPTION 'relatorio_dependencia: % ausente', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND ((p.proname = 'relatorio_executar'        AND pg_get_function_identity_arguments(p.oid) <> '_config jsonb')
         OR (p.proname = '_relatorio_executar_core'  AND pg_get_function_identity_arguments(p.oid) <> '_tenant uuid, _cfg jsonb')
         OR (p.proname = '_relatorio_dim_sql'        AND pg_get_function_identity_arguments(p.oid) <> '_key text')
         OR (p.proname = '_relatorio_medida_sql'     AND pg_get_function_identity_arguments(p.oid) <> '_key text')
         OR (p.proname = '_relatorio_base_sql'       AND pg_get_function_identity_arguments(p.oid) <> '_col text')
         OR (p.proname = '_relatorio_filtro_lista'   AND pg_get_function_identity_arguments(p.oid) <> '_f jsonb, _chave text')
         OR (p.proname = '_relatorio_data'           AND pg_get_function_identity_arguments(p.oid) <> '_v jsonb, _campo text'))
  ) THEN
    RAISE EXCEPTION 'relatorio_sobrecarga: ja existe outra assinatura de uma funcao do motor' USING ERRCODE = 'P0001';
  END IF;
END
$dep$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Helper 1: fragmento LATERAL de cada DIMENSAO. Devolve ARRAY[frag, rotulo_sem]. O fragmento usa o alias `m` (public.modelos),
-- o parametro $1 (loja) e a CTE `kb` (etapas do kanban da loja); devolve (k text, r text, pd numeric): chave, rotulo, e as
-- pecas direcionadas daquela linha (so a loja_direcionamento preenche pd). 0 linhas ou k nulo = "sem X" (rotulo_sem).
-- Chave desconhecida -> NULL (o core recusa). Todo texto abaixo e LITERAL.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._relatorio_dim_sql(_key text) RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE _key
    WHEN 'grupo' THEN ARRAY[
      $$SELECT g.nome::text AS k, g.nome::text AS r, NULL::numeric AS pd FROM public.categorias_produto cp JOIN public.grupos_produto g ON g.id = cp.grupo_id AND g.tenant_id = $1 WHERE cp.id = m.categoria_principal_id AND cp.tenant_id = $1$$,
      $$— (sem grupo)$$]
    WHEN 'categoria' THEN ARRAY[
      $$SELECT cp.nome::text AS k, cp.nome::text AS r, NULL::numeric AS pd FROM public.categorias_produto cp WHERE cp.id = m.categoria_principal_id AND cp.tenant_id = $1$$,
      $$— (sem categoria)$$]
    WHEN 'subcategoria1' THEN ARRAY[
      $$SELECT s.nome::text AS k, s.nome::text AS r, NULL::numeric AS pd FROM public.subcategorias1_produto s WHERE s.id = m.subcategoria1_id AND s.tenant_id = $1$$,
      $$— (sem subcategoria 1)$$]
    WHEN 'subcategoria2' THEN ARRAY[
      $$SELECT s.nome::text AS k, s.nome::text AS r, NULL::numeric AS pd FROM public.subcategorias2_produto s WHERE s.id = m.subcategoria2_id AND s.tenant_id = $1$$,
      $$— (sem subcategoria 2)$$]
    WHEN 'linha' THEN ARRAY[
      $$SELECT l.nome::text AS k, l.nome::text AS r, NULL::numeric AS pd FROM public.linhas l WHERE l.id = m.linha_id AND l.tenant_id = $1$$,
      $$— (sem linha)$$]
    WHEN 'colecao' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT public._modelo_colecao_rotulo($1, m.colecao_id, m.colecao) AS v) x$$,
      $$— (sem coleção)$$]
    WHEN 'subcolecao' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.subcolecao, '')), '') AS v) x$$,
      $$— (sem subcoleção)$$]
    WHEN 'semana' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.semana, '')), '') AS v) x$$,
      $$— (sem semana)$$]
    WHEN 'mes' THEN ARRAY[
      $$SELECT lpad(me.ordem::text, 2, '0') AS k, me.mes::text AS r, NULL::numeric AS pd FROM public.meses me WHERE me.id = m.mes_id AND me.tenant_id = $1$$,
      $$— (sem mês)$$]
    WHEN 'ano' THEN ARRAY[
      $$SELECT an.ano::text AS k, an.ano::text AS r, NULL::numeric AS pd FROM public.anos an WHERE an.id = m.ano_id AND an.tenant_id = $1$$,
      $$— (sem ano)$$]
    WHEN 'estilista' THEN ARRAY[
      $$SELECT co.nome::text AS k, co.nome::text AS r, NULL::numeric AS pd FROM public.colaboradores co WHERE co.id = m.estilista_id AND co.tenant_id = $1$$,
      $$— (sem estilista)$$]
    WHEN 'modelista' THEN ARRAY[
      $$SELECT co.nome::text AS k, co.nome::text AS r, NULL::numeric AS pd FROM public.colaboradores co WHERE co.id = m.modelista_id AND co.tenant_id = $1$$,
      $$— (sem modelista)$$]
    WHEN 'origem' THEN ARRAY[
      $$SELECT x.v AS k, CASE x.v WHEN 'interno' THEN 'Interno' WHEN 'revenda' THEN 'Revenda' WHEN 'importado' THEN 'Importado' ELSE x.v END AS r, NULL::numeric AS pd FROM (SELECT coalesce(nullif(btrim(m.origem), ''), 'interno') AS v) x$$,
      $$— (sem origem)$$]
    WHEN 'etapa_kanban' THEN ARRAY[
      $$SELECT x.v AS k, coalesce((SELECT s.lbl FROM kb s WHERE s.key = x.v LIMIT 1), initcap(replace(x.v, '_', ' '))) AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.status_desenvolvimento, '')), '') AS v) x$$,
      $$— (sem etapa)$$]
    WHEN 'etapa_planejamento' THEN ARRAY[
      $$SELECT x.v AS k, initcap(replace(x.v, '_', ' ')) AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.status_planejamento, '')), '') AS v) x$$,
      $$— (sem etapa)$$]
    WHEN 'lancado' THEN ARRAY[
      $$SELECT CASE WHEN coalesce(m.lancado, false) THEN 'sim' ELSE 'nao' END AS k, CASE WHEN coalesce(m.lancado, false) THEN 'Sim' ELSE 'Não' END AS r, NULL::numeric AS pd$$,
      $$— (sem lançamento)$$]
    WHEN 'mes_lancamento' THEN ARRAY[
      $$SELECT to_char(m.data_lancamento, 'YYYY-MM') AS k, to_char(m.data_lancamento, 'MM/YYYY') AS r, NULL::numeric AS pd WHERE m.data_lancamento IS NOT NULL$$,
      $$— (sem lançamento)$$]
    WHEN 'tamanho_tipo' THEN ARRAY[
      $$SELECT x.v AS k, x.v AS r, NULL::numeric AS pd FROM (SELECT nullif(btrim(coalesce(m.tamanho_tipo, '')), '') AS v) x$$,
      $$— (sem tamanho)$$]
    WHEN 'versao' THEN ARRAY[
      $$SELECT lpad(m.versao::text, 4, '0') AS k, 'v' || m.versao::text AS r, NULL::numeric AS pd WHERE m.versao IS NOT NULL$$,
      $$— (sem versão)$$]
    WHEN 'tecido_principal' THEN ARRAY[
      $$SELECT a.nome::text AS k, a.nome::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'tecido_qualquer' THEN ARRAY[
      $$SELECT a.nome::text AS k, a.nome::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 WHERE mt.modelo_id = m.id$$,
      $$— (sem tecido)$$]
    WHEN 'categoria_tecido' THEN ARRAY[
      $$SELECT coalesce(ct.nome, '— (sem categoria)')::text AS k, coalesce(ct.nome, '— (sem categoria)')::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 LEFT JOIN public.categorias_tecido ct ON ct.tenant_id = $1 AND ct.id = coalesce(a.categoria_tecido_id, (SELECT x.categoria_tecido_id FROM public.artigo_categorias_tecido x WHERE x.artigo_id = a.id AND x.tenant_id = $1 ORDER BY x.created_at, x.id LIMIT 1)) WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'subcategoria_tecido' THEN ARRAY[
      $$SELECT coalesce(sc.nome, '— (sem subcategoria)')::text AS k, coalesce(sc.nome, '— (sem subcategoria)')::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 LEFT JOIN public.subcategorias_tecido sc ON sc.tenant_id = $1 AND sc.id = (SELECT x.subcategoria_tecido_id FROM public.artigo_categorias_tecido x WHERE x.artigo_id = a.id AND x.tenant_id = $1 AND x.subcategoria_tecido_id IS NOT NULL ORDER BY (x.categoria_tecido_id IS NOT DISTINCT FROM a.categoria_tecido_id) DESC, x.created_at, x.id LIMIT 1) WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'fornecedor_tecido' THEN ARRAY[
      $$SELECT coalesce(e.nome_fantasia, '— (sem fornecedor)')::text AS k, coalesce(e.nome_fantasia, '— (sem fornecedor)')::text AS r, NULL::numeric AS pd FROM public.modelo_tecidos mt JOIN public.artigos a ON a.id = mt.artigo_id AND a.tenant_id = $1 LEFT JOIN public.empresas e ON e.id = a.empresa_id AND e.tenant_id = $1 WHERE mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1$$,
      $$— (sem tecido)$$]
    WHEN 'aviamento' THEN ARRAY[
      $$SELECT av.codigo_nome::text AS k, av.codigo_nome::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'categoria_aviamento' THEN ARRAY[
      $$SELECT coalesce(c2.nome, '— (sem categoria)')::text AS k, coalesce(c2.nome, '— (sem categoria)')::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 LEFT JOIN public.categorias_aviamento c2 ON c2.id = av.categoria_aviamento_id AND c2.tenant_id = $1 WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'material_aviamento' THEN ARRAY[
      $$SELECT coalesce(m2.nome, '— (sem material)')::text AS k, coalesce(m2.nome, '— (sem material)')::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 LEFT JOIN public.materiais_aviamento m2 ON m2.id = av.material_aviamento_id AND m2.tenant_id = $1 WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'cor_aviamento' THEN ARRAY[
      $$SELECT coalesce(nullif(ca.nome, ''), c.nome, '— (sem cor)')::text AS k, coalesce(nullif(ca.nome, ''), c.nome, '— (sem cor)')::text AS r, NULL::numeric AS pd FROM public.modelo_aviamentos ma JOIN public.aviamentos av ON av.id = ma.aviamento_id AND av.tenant_id = $1 LEFT JOIN public.variantes_aviamento va ON va.id = ma.variante_aviamento_id AND va.tenant_id = $1 LEFT JOIN public.cores c ON c.tenant_id = $1 AND c.id = CASE WHEN va.id IS NOT NULL THEN va.cor_id ELSE av.cor_id END LEFT JOIN public.cores_apelido ca ON ca.tenant_id = $1 AND ca.id = CASE WHEN va.id IS NOT NULL THEN va.cor_apelido_id ELSE av.cor_apelido_id END WHERE ma.modelo_id = m.id$$,
      $$— (sem aviamento)$$]
    WHEN 'insumo' THEN ARRAY[
      $$SELECT e.nome::text AS k, e.nome::text AS r, NULL::numeric AS pd FROM public.modelo_etiquetas me JOIN public.etiquetas e ON e.id = me.etiqueta_id AND e.tenant_id = $1 WHERE me.modelo_id = m.id AND me.tenant_id = $1$$,
      $$— (sem insumo)$$]
    WHEN 'tipo_insumo' THEN ARRAY[
      $$SELECT coalesce(ti.nome, '— (sem tipo)')::text AS k, coalesce(ti.nome, '— (sem tipo)')::text AS r, NULL::numeric AS pd FROM public.modelo_etiquetas me JOIN public.etiquetas e ON e.id = me.etiqueta_id AND e.tenant_id = $1 LEFT JOIN public.tipos_insumo ti ON ti.id = e.tipo_insumo_id AND ti.tenant_id = $1 WHERE me.modelo_id = m.id AND me.tenant_id = $1$$,
      $$— (sem insumo)$$]
    WHEN 'cor' THEN ARRAY[
      $$SELECT coalesce(nullif(ca.nome, ''), c.nome)::text AS k, coalesce(nullif(ca.nome, ''), c.nome)::text AS r, NULL::numeric AS pd FROM (
          SELECT vt.cor_id, vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = $1 WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = $1 WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = $1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = $1 WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = $1
        ) s LEFT JOIN public.cores c ON c.id = s.cor_id AND c.tenant_id = $1 LEFT JOIN public.cores_apelido ca ON ca.id = s.cor_apelido_id AND ca.tenant_id = $1$$,
      $$— (sem cor)$$]
    WHEN 'cor_base' THEN ARRAY[
      $$SELECT coalesce(cb.nome, c.nome)::text AS k, coalesce(cb.nome, c.nome)::text AS r, NULL::numeric AS pd FROM (
          SELECT vt.cor_id, vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = $1 WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = $1 WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = $1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = $1 WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = $1
        ) s LEFT JOIN public.cores c ON c.id = s.cor_id AND c.tenant_id = $1 LEFT JOIN public.cores_apelido ca ON ca.id = s.cor_apelido_id AND ca.tenant_id = $1 LEFT JOIN public.cores cb ON cb.id = ca.cor_base_id AND cb.tenant_id = $1$$,
      $$— (sem cor)$$]
    WHEN 'cor_apelido' THEN ARRAY[
      $$SELECT nullif(ca.nome, '')::text AS k, nullif(ca.nome, '')::text AS r, NULL::numeric AS pd FROM (
          SELECT vt.cor_id, vt.cor_apelido_id FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mv ON mv.modelo_tecido_id = mt.id JOIN public.variantes_tecido vt ON vt.id = mv.variante_tecido_id AND vt.tenant_id = $1 WHERE coalesce(m.origem, 'interno') NOT IN ('revenda', 'importado') AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_acabados pa JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id AND pv.tenant_id = $1 WHERE m.origem = 'revenda' AND pa.modelo_id = m.id AND pa.tenant_id = $1
          UNION ALL
          SELECT pv.cor_id, pv.cor_apelido_id FROM public.produtos_importados pi JOIN public.produto_importado_variantes pv ON pv.produto_importado_id = pi.id AND pv.tenant_id = $1 WHERE m.origem = 'importado' AND pi.modelo_id = m.id AND pi.tenant_id = $1
        ) s LEFT JOIN public.cores_apelido ca ON ca.id = s.cor_apelido_id AND ca.tenant_id = $1$$,
      $$— (sem apelido)$$]
    WHEN 'loja_direcionamento' THEN ARRAY[
      $$SELECT l.nome::text AS k, l.nome::text AS r, sum((SELECT coalesce(sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric END), 0) FROM jsonb_each_text(CASE WHEN jsonb_typeof(dl.grades) = 'object' THEN dl.grades ELSE '{}'::jsonb END) e))::numeric AS pd FROM public.cad c JOIN public.direcionamento_lojas dl ON dl.cad_id = c.id AND dl.tenant_id = $1 JOIN public.lojas_direcionamento l ON l.id = dl.loja_id AND l.tenant_id = $1 WHERE c.modelo_id = m.id AND c.tenant_id = $1 GROUP BY l.nome$$,
      $$— (sem direcionamento)$$]
    ELSE NULL
  END;
$fn$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Helper 2: expressao SQL (por PRODUTO) de cada COLUNA-BASE usada pelas medidas. Alias `m` (public.modelos); $1 = loja;
-- $3 = custos {id: {previsto, real, mao_obra_previsto}}; `lt.d` = duracoes do lead time; `fam.n` = versoes da familia.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._relatorio_base_sql(_col text) RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE _col
    WHEN 'pecas_plan' THEN
      $$(SELECT coalesce(sum(g.grade_total), 0) FROM public.modelo_grades g WHERE g.modelo_id = m.id)::numeric$$
    WHEN 'pecas_real' THEN
      $$(SELECT coalesce(sum(cg.grade_total_real), 0) FROM public.cad c JOIN public.cad_grades cg ON cg.cad_id = c.id WHERE c.modelo_id = m.id AND c.tenant_id = $1 AND public._cq_liberado(c.id))::numeric$$
    WHEN 'pecas_dir' THEN
      $$(SELECT coalesce(sum((SELECT coalesce(sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric END), 0) FROM jsonb_each_text(CASE WHEN jsonb_typeof(dl.grades) = 'object' THEN dl.grades ELSE '{}'::jsonb END) e)), 0) FROM public.cad c JOIN public.direcionamento_lojas dl ON dl.cad_id = c.id AND dl.tenant_id = $1 WHERE c.modelo_id = m.id AND c.tenant_id = $1)::numeric$$
    WHEN 'n_cores' THEN
      '(SELECT count(DISTINCT s.k) FROM (' || (public._relatorio_dim_sql('cor'))[1] || ') s WHERE s.k IS NOT NULL)::numeric'
    WHEN 'n_vers' THEN
      $$coalesce(fam.n, 1)::numeric$$
    WHEN 'consumo_m' THEN
      $$(SELECT coalesce(sum(coalesce(mt.consumo, 0) * (1 + coalesce(mt.loss_percent, 0) / 100.0)
            * CASE WHEN mt.tipo = 'tecido' AND mt.numero = 1 THEN coalesce(g.gt, 0)
                   WHEN mv.complementa_variante_ids IS NOT NULL AND cardinality(mv.complementa_variante_ids) > 0
                     THEN public._grade_soma_pares(mt.modelo_id, mv.complementa_variante_ids)
                   ELSE coalesce(g.gt, 0) END
            * coalesce(mv.multiplicador, 1)), 0)
          FROM public.modelo_tecido_variantes mv
          JOIN public.modelo_tecidos mt ON mt.id = mv.modelo_tecido_id
          LEFT JOIN (SELECT gg.variante_numero, sum(coalesce(gg.grade_total, 0)) AS gt FROM public.modelo_grades gg WHERE gg.modelo_id = m.id AND gg.variante_numero IS NOT NULL GROUP BY gg.variante_numero) g ON g.variante_numero = mv.ordem
         WHERE mt.modelo_id = m.id AND mv.variante_tecido_id IS NOT NULL)::numeric$$
    WHEN 'prev' THEN $$($3 -> (m.id)::text ->> 'previsto')::numeric$$
    WHEN 'real_' THEN $$($3 -> (m.id)::text ->> 'real')::numeric$$
    WHEN 'mo_prev' THEN $$($3 -> (m.id)::text ->> 'mao_obra_previsto')::numeric$$
    WHEN 'c_tec' THEN $$(coalesce(m.custo_tecido_total, 0) + coalesce(m.custo_forro_total, 0) + coalesce(m.custo_entretela_total, 0))::numeric$$
    WHEN 'c_avi' THEN $$coalesce(m.custo_aviamento_total, 0)::numeric$$
    WHEN 'preco_v' THEN $$m.preco_venda::numeric$$
    WHEN 'preco_a' THEN $$m.preco_atacado::numeric$$
    WHEN 'lt_planejamento' THEN $$(lt.d ->> 'planejamento')::numeric$$
    WHEN 'lt_cad_corte' THEN $$(lt.d ->> 'cad_corte')::numeric$$
    WHEN 'lt_servicos' THEN $$(lt.d ->> 'servicos')::numeric$$
    WHEN 'lt_cq' THEN $$(lt.d ->> 'cq')::numeric$$
    WHEN 'lt_direcionamento' THEN $$(lt.d ->> 'direcionamento')::numeric$$
    WHEN 'lt_lancamento' THEN $$(lt.d ->> 'lancamento')::numeric$$
    WHEN 'lt_compra' THEN $$(lt.d ->> 'compra')::numeric$$
    WHEN 'lt_kanban' THEN $$(SELECT sum(e.value::numeric) FROM jsonb_each_text(coalesce(lt.d, '{}'::jsonb)) e WHERE e.key LIKE 'kanban:%')$$
    WHEN 'lt_total' THEN $$(SELECT sum(e.value::numeric) FROM jsonb_each_text(coalesce(lt.d, '{}'::jsonb)) e WHERE e.key IN ('planejamento', 'cad_corte', 'servicos', 'cq', 'direcionamento', 'lancamento', 'compra') OR e.key LIKE 'kanban:%')$$
    ELSE NULL
  END;
$fn$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Helper 3: agregacao SQL de cada MEDIDA sobre as linhas x (uma por produto/chaves do nivel; x.rn = 1 marca 1 linha por produto
-- no grupo; x.rnf = 1 marca 1 linha por familia no grupo). Devolve ARRAY[agregado, colunas_base_csv].
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._relatorio_medida_sql(_key text) RETURNS text[]
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT CASE _key
    WHEN 'n_produtos' THEN ARRAY['count(*) FILTER (WHERE x.rn = 1)', '']
    WHEN 'n_familias' THEN ARRAY['count(DISTINCT x.familia_id)', '']
    WHEN 'pecas_planejadas' THEN ARRAY['round(sum(x.pecas_plan) FILTER (WHERE x.rn = 1), 2)', 'pecas_plan']
    WHEN 'pecas_reais' THEN ARRAY['round(sum(x.pecas_real) FILTER (WHERE x.rn = 1), 2)', 'pecas_real']
    WHEN 'pecas_direcionadas' THEN ARRAY['round(sum(x.pecas_dir) FILTER (WHERE x.rn = 1), 2)', 'pecas_dir']
    WHEN 'n_cores_medio' THEN ARRAY['round(avg(x.n_cores) FILTER (WHERE x.rn = 1), 2)', 'n_cores']
    WHEN 'n_versoes_medio' THEN ARRAY['round(avg(x.n_vers) FILTER (WHERE x.rnf = 1), 2)', 'n_vers']
    WHEN 'consumo_tecido_previsto_m' THEN ARRAY['round(sum(x.consumo_m) FILTER (WHERE x.rn = 1), 2)', 'consumo_m']
    WHEN 'custo_previsto_medio' THEN ARRAY['round(avg(nullif(x.prev, 0)) FILTER (WHERE x.rn = 1), 2)', 'prev']
    WHEN 'custo_real_medio' THEN ARRAY['round(avg(x.real_) FILTER (WHERE x.rn = 1), 2)', 'real_']
    WHEN 'custo_previsto_total' THEN ARRAY['round(sum(nullif(x.prev, 0) * x.pecas_plan) FILTER (WHERE x.rn = 1), 2)', 'prev,pecas_plan']
    WHEN 'custo_real_total' THEN ARRAY['round(sum(x.real_ * x.pecas_plan) FILTER (WHERE x.rn = 1 AND x.real_ IS NOT NULL), 2)', 'real_,pecas_plan']
    WHEN 'desvio_custo' THEN ARRAY['round(avg(x.real_ - nullif(x.prev, 0)) FILTER (WHERE x.rn = 1 AND x.real_ IS NOT NULL), 2)', 'prev,real_']
    WHEN 'custo_tecido_medio' THEN ARRAY['round(avg(nullif(x.c_tec, 0)) FILTER (WHERE x.rn = 1), 2)', 'c_tec']
    WHEN 'custo_aviamento_medio' THEN ARRAY['round(avg(nullif(x.c_avi, 0)) FILTER (WHERE x.rn = 1), 2)', 'c_avi']
    WHEN 'custo_mo_medio' THEN ARRAY['round(avg(nullif(x.mo_prev, 0)) FILTER (WHERE x.rn = 1), 2)', 'mo_prev']
    WHEN 'preco_varejo_medio' THEN ARRAY['round(avg(nullif(x.preco_v, 0)) FILTER (WHERE x.rn = 1), 2)', 'preco_v']
    WHEN 'preco_atacado_medio' THEN ARRAY['round(avg(nullif(x.preco_a, 0)) FILTER (WHERE x.rn = 1), 2)', 'preco_a']
    WHEN 'preco_sobre_custo' THEN ARRAY['round((sum(x.preco_v) FILTER (WHERE x.rn = 1 AND x.preco_v > 0 AND x.prev > 0) / nullif(sum(x.prev) FILTER (WHERE x.rn = 1 AND x.preco_v > 0 AND x.prev > 0), 0))::numeric, 2)', 'preco_v,prev']
    WHEN 'leadtime_planejamento_dias' THEN ARRAY['round(avg(x.lt_planejamento) FILTER (WHERE x.rn = 1), 2)', 'lt_planejamento']
    WHEN 'leadtime_kanban_dias' THEN ARRAY['round(avg(x.lt_kanban) FILTER (WHERE x.rn = 1), 2)', 'lt_kanban']
    WHEN 'leadtime_cad_corte_dias' THEN ARRAY['round(avg(x.lt_cad_corte) FILTER (WHERE x.rn = 1), 2)', 'lt_cad_corte']
    WHEN 'leadtime_servicos_dias' THEN ARRAY['round(avg(x.lt_servicos) FILTER (WHERE x.rn = 1), 2)', 'lt_servicos']
    WHEN 'leadtime_cq_dias' THEN ARRAY['round(avg(x.lt_cq) FILTER (WHERE x.rn = 1), 2)', 'lt_cq']
    WHEN 'leadtime_direcionamento_dias' THEN ARRAY['round(avg(x.lt_direcionamento) FILTER (WHERE x.rn = 1), 2)', 'lt_direcionamento']
    WHEN 'leadtime_lancamento_dias' THEN ARRAY['round(avg(x.lt_lancamento) FILTER (WHERE x.rn = 1), 2)', 'lt_lancamento']
    WHEN 'leadtime_compra_dias' THEN ARRAY['round(avg(x.lt_compra) FILTER (WHERE x.rn = 1), 2)', 'lt_compra']
    WHEN 'leadtime_total_dias' THEN ARRAY['round(avg(x.lt_total) FILTER (WHERE x.rn = 1), 2)', 'lt_total']
    WHEN 'pct_reprovados' THEN ARRAY['round(100.0 * count(*) FILTER (WHERE x.rn = 1 AND x.rep) / nullif(count(*) FILTER (WHERE x.rn = 1), 0), 1)', '']
    WHEN 'pct_lancados' THEN ARRAY['round(100.0 * count(*) FILTER (WHERE x.rn = 1 AND x.lanc) / nullif(count(*) FILTER (WHERE x.rn = 1), 0), 1)', '']
    ELSE NULL
  END;
$fn$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Helper 4: lista de strings de um filtro (jsonb array de strings) -> text[]; ausente/null/vazio = NULL (sem filtro).
-- Tipo errado / elemento nao-string / lista enorme / string enorme -> P0001 (mensagem ASCII; _chave e literal do core).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._relatorio_filtro_lista(_f jsonb, _chave text) RETURNS text[]
LANGUAGE plpgsql STABLE
SET search_path TO 'public'
AS $fn$
DECLARE v jsonb := _f -> _chave; v_out text[];
BEGIN
  IF v IS NULL OR jsonb_typeof(v) = 'null' THEN RETURN NULL; END IF;
  IF jsonb_typeof(v) <> 'array' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: filtros.%', _chave USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v) = 0 THEN RETURN NULL; END IF;
  IF jsonb_array_length(v) > 500
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v) e WHERE jsonb_typeof(e) <> 'string' OR length(e #>> '{}') > 200) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: filtros.%', _chave USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(e #>> '{}') INTO v_out FROM jsonb_array_elements(v) e;
  RETURN v_out;
END
$fn$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Helper 5: data AAAA-MM-DD de um campo do periodo. Ausente/null = NULL. Formato errado, ano 0 ("0000-01-01": o date do Postgres
-- recusa com 22008) ou data impossivel -> P0001 ASCII (nunca 22008 cru).
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._relatorio_data(_v jsonb, _campo text) RETURNS date
LANGUAGE plpgsql STABLE
SET search_path TO 'public'
AS $fn$
DECLARE s text; d date;
BEGIN
  IF _v IS NULL OR jsonb_typeof(_v) = 'null' THEN RETURN NULL; END IF;
  IF jsonb_typeof(_v) <> 'string' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo.%', _campo USING ERRCODE = 'P0001';
  END IF;
  s := _v #>> '{}';
  IF s !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR substr(s, 1, 4) = '0000' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo.%', _campo USING ERRCODE = 'P0001';
  END IF;
  BEGIN
    d := s::date;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo.%', _campo USING ERRCODE = 'P0001';
  END;
  RETURN d;
END
$fn$;

-- ---------------------------------------------------------------------------------------------------------------------
-- CORE. Valida a config (2a camada: a TS ja validou) -> filtra os produtos (ids) -> chama os cores de custo/lead time SO se
-- preciso e permitido -> monta o SQL por whitelist -> 1 SELECT por nivel do ROLLUP sobre DISTINCT(chaves do nivel, produto).
-- Retorno: {colunas:[{key,rotulo,tipo,papel}], linhas:[{nivel,chaves,rotulos,m}], total_base, truncado, avisos, gerado_em}
--   nivel 0 = folha (todos os eixos); nivel k = k eixos "enrolados" (subtotal, chaves = prefixo); nivel = n_eixos = total geral.
-- ---------------------------------------------------------------------------------------------------------------------
-- statement_timeout 8s: clausula SET da funcao (um `SET LOCAL` no corpo e PROIBIDO em funcao STABLE: "SET is not allowed in a
-- non-volatile function"). Defesa em profundidade: o timeout efetivo da requisicao e o do role authenticated (Supabase).
CREATE OR REPLACE FUNCTION public._relatorio_executar_core(_tenant uuid, _cfg jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
SET statement_timeout TO '8s'
AS $fn$
DECLARE
  c_max_eixos CONSTANT int := 5;
  c_teto      CONSTANT int := 2000;
  v_cat jsonb; v_dims jsonb; v_meds jsonb; v_fils jsonb;
  v_j jsonb; v_f jsonb; v_p jsonb; v_g jsonb; v_o jsonb;
  v_k text; v_i int; v_l int; v_lo int;
  v_eixos text[] := '{}'; v_medidas text[] := '{}'; v_n int;
  v_origens text[]; v_colecoes text[]; v_subcols text[]; v_linhas text[]; v_grupos text[]; v_cats text[];
  v_estilistas text[]; v_etapas text[];
  v_lancado text := 'todos'; v_incluir_rep boolean := false; v_ultima boolean := false;
  v_pbase text := 'mes_ano_card'; v_de date; v_ate date;
  v_sub boolean := false; v_ord text; v_desc boolean := true; v_gtipo text;
  v_ok_custo boolean; v_ok_pv boolean; v_ok_pa boolean;
  v_avisos text[] := '{}';
  v_ids uuid[]; v_cu jsonb := '{}'::jsonb; v_lt jsonb := '{}'::jsonb;
  v_cols text[] := '{}'; v_col text; v_ms text[]; v_gate text; v_bloq boolean; v_agg text; v_medargs text := '';
  v_need_cu boolean; v_need_lt boolean; v_need_fam boolean;
  v_frag text[] := '{}'; v_sem text[] := '{}'; v_ds text[]; v_jl int;
  v_bsel text := ''; v_bjoin text := ''; v_ctes text; v_union text := ''; v_lvl text;
  v_s_sel text; v_s_join text; v_pk text; v_kl text; v_ucols text; v_xcols text; v_dist text; v_pref_k text; v_pref_x text; v_chaves text; v_rotulos text; v_grp text;
  v_tz text; v_sql text; v_linhas_j jsonb; v_cnt bigint; v_colunas jsonb;
BEGIN
  -- Os cores reusados (custo, lead time) leem a loja de get_user_tenant_id(): o _tenant TEM que ser a mesma loja.
  IF _tenant IS NULL OR _tenant IS DISTINCT FROM public.get_user_tenant_id() THEN
    RAISE EXCEPTION 'relatorio_loja_invalida' USING ERRCODE = '42501';
  END IF;

  v_cat  := public._relatorio_catalogo();
  v_dims := v_cat -> 'dimensoes';
  v_meds := v_cat -> 'medidas';
  v_fils := v_cat -> 'filtros';

  -- ===== 1. validacao (chaves contra o catalogo; nenhuma string do cliente e ecoada na mensagem) =====
  IF _cfg IS NULL OR jsonb_typeof(_cfg) <> 'object' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: config' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(_cfg) k WHERE k NOT IN ('v', 'eixos', 'medidas', 'filtros', 'periodo', 'grafico', 'opcoes')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: chave_desconhecida' USING ERRCODE = 'P0001';
  END IF;
  IF _cfg -> 'v' IS DISTINCT FROM '1'::jsonb THEN
    RAISE EXCEPTION 'relatorio_config_invalida: v' USING ERRCODE = 'P0001';
  END IF;

  -- eixos (0..5; a TS exige >=1, o motor aceita 0 = so o total)
  v_j := coalesce(_cfg -> 'eixos', '[]'::jsonb);
  IF jsonb_typeof(v_j) <> 'array' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_j) > c_max_eixos THEN
    RAISE EXCEPTION 'relatorio_eixos_demais' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string') THEN
    RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
  END IF;
  SELECT coalesce(array_agg(e #>> '{}' ORDER BY o), '{}') INTO v_eixos FROM jsonb_array_elements(v_j) WITH ORDINALITY t(e, o);
  v_n := cardinality(v_eixos);
  IF EXISTS (SELECT 1 FROM unnest(v_eixos) k WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_dims) d WHERE d ->> 'key' = k))
     OR v_n <> (SELECT count(DISTINCT k) FROM unnest(v_eixos) k) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: eixos' USING ERRCODE = 'P0001';
  END IF;

  -- medidas (>=1)
  v_j := coalesce(_cfg -> 'medidas', '[]'::jsonb);
  IF jsonb_typeof(v_j) <> 'array' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_j) = 0 THEN
    RAISE EXCEPTION 'relatorio_sem_medida' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_j) > 60 OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_j) e WHERE jsonb_typeof(e) <> 'string') THEN
    RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
  END IF;
  SELECT array_agg(e #>> '{}' ORDER BY o) INTO v_medidas FROM jsonb_array_elements(v_j) WITH ORDINALITY t(e, o);
  IF EXISTS (SELECT 1 FROM unnest(v_medidas) k WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_meds) d WHERE d ->> 'key' = k))
     OR cardinality(v_medidas) <> (SELECT count(DISTINCT k) FROM unnest(v_medidas) k) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: medidas' USING ERRCODE = 'P0001';
  END IF;

  -- filtros (chaves = as do catalogo, menos "periodo", que e objeto proprio)
  v_f := coalesce(_cfg -> 'filtros', '{}'::jsonb);
  IF jsonb_typeof(v_f) <> 'object' THEN
    RAISE EXCEPTION 'relatorio_config_invalida: filtros' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(v_f) k
              WHERE k = 'periodo' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_fils) f WHERE f = k)) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: filtros' USING ERRCODE = 'P0001';
  END IF;
  v_colecoes   := public._relatorio_filtro_lista(v_f, 'colecoes');
  v_subcols    := public._relatorio_filtro_lista(v_f, 'subcolecoes');
  v_origens    := public._relatorio_filtro_lista(v_f, 'origens');
  v_linhas     := public._relatorio_filtro_lista(v_f, 'linhas');
  v_grupos     := public._relatorio_filtro_lista(v_f, 'grupos');
  v_cats       := public._relatorio_filtro_lista(v_f, 'categorias');
  v_estilistas := public._relatorio_filtro_lista(v_f, 'estilistas');
  v_etapas     := public._relatorio_filtro_lista(v_f, 'etapas');
  IF v_f ? 'lancado' THEN
    IF jsonb_typeof(v_f -> 'lancado') <> 'string' OR (v_f ->> 'lancado') NOT IN ('sim', 'nao', 'todos') THEN
      RAISE EXCEPTION 'relatorio_config_invalida: filtros.lancado' USING ERRCODE = 'P0001';
    END IF;
    v_lancado := v_f ->> 'lancado';
  END IF;
  IF v_f ? 'incluir_reprovados' THEN   -- ausente = false (padrao do dono; coerente com as 5 abas)
    IF jsonb_typeof(v_f -> 'incluir_reprovados') <> 'boolean' THEN
      RAISE EXCEPTION 'relatorio_config_invalida: filtros.incluir_reprovados' USING ERRCODE = 'P0001';
    END IF;
    v_incluir_rep := (v_f ->> 'incluir_reprovados')::boolean;
  END IF;
  IF v_f ? 'versoes' THEN
    IF jsonb_typeof(v_f -> 'versoes') <> 'string' OR (v_f ->> 'versoes') NOT IN ('todas', 'ultima') THEN
      RAISE EXCEPTION 'relatorio_config_invalida: filtros.versoes' USING ERRCODE = 'P0001';
    END IF;
    v_ultima := (v_f ->> 'versoes') = 'ultima';
  END IF;

  -- periodo
  v_p := coalesce(_cfg -> 'periodo', '{}'::jsonb);
  IF jsonb_typeof(v_p) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_p) k WHERE k NOT IN ('base', 'de', 'ate')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo' USING ERRCODE = 'P0001';
  END IF;
  IF v_p ? 'base' THEN
    IF jsonb_typeof(v_p -> 'base') <> 'string' OR (v_p ->> 'base') NOT IN ('mes_ano_card', 'data_lancamento', 'created_at') THEN
      RAISE EXCEPTION 'relatorio_config_invalida: periodo.base' USING ERRCODE = 'P0001';
    END IF;
    v_pbase := v_p ->> 'base';
  END IF;
  v_de  := public._relatorio_data(v_p -> 'de', 'de');
  v_ate := public._relatorio_data(v_p -> 'ate', 'ate');
  IF v_de IS NOT NULL AND v_ate IS NOT NULL AND v_de > v_ate THEN
    RAISE EXCEPTION 'relatorio_config_invalida: periodo.de' USING ERRCODE = 'P0001';
  END IF;

  -- grafico (obrigatorio, como na TS; so e validado aqui - o motor nao desenha)
  v_g := _cfg -> 'grafico';
  IF v_g IS NULL OR jsonb_typeof(v_g) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_g) k WHERE k NOT IN ('tipo', 'medida', 'top')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_typeof(v_g -> 'tipo') IS DISTINCT FROM 'string'
     OR (v_g ->> 'tipo') NOT IN ('barras', 'barras_empilhadas', 'barras_horizontais', 'pizza', 'rosca', 'linha', 'tabela') THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.tipo' USING ERRCODE = 'P0001';
  END IF;
  v_gtipo := v_g ->> 'tipo';
  IF v_g ? 'medida' AND (jsonb_typeof(v_g -> 'medida') <> 'string' OR NOT ((v_g ->> 'medida') = ANY (v_medidas))) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.medida' USING ERRCODE = 'P0001';
  END IF;
  IF v_g ? 'top' AND (jsonb_typeof(v_g -> 'top') <> 'number' OR (v_g ->> 'top') !~ '^[0-9]{1,3}$'
                      OR (v_g ->> 'top')::int < 1 OR (v_g ->> 'top')::int > 500) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.top' USING ERRCODE = 'P0001';
  END IF;
  IF v_gtipo = 'linha' AND NOT (v_eixos && ARRAY['mes', 'ano', 'mes_lancamento', 'semana']) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: grafico.tipo' USING ERRCODE = 'P0001';
  END IF;

  -- opcoes
  v_o := coalesce(_cfg -> 'opcoes', '{}'::jsonb);
  IF jsonb_typeof(v_o) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_o) k WHERE k NOT IN ('ordenar_por', 'desc', 'subtotais')) THEN
    RAISE EXCEPTION 'relatorio_config_invalida: opcoes' USING ERRCODE = 'P0001';
  END IF;
  IF v_o ? 'ordenar_por' THEN
    IF jsonb_typeof(v_o -> 'ordenar_por') <> 'string' OR NOT ((v_o ->> 'ordenar_por') = ANY (v_medidas)) THEN
      RAISE EXCEPTION 'relatorio_config_invalida: opcoes.ordenar_por' USING ERRCODE = 'P0001';
    END IF;
    v_ord := v_o ->> 'ordenar_por';
  END IF;
  IF v_o ? 'desc' THEN
    IF jsonb_typeof(v_o -> 'desc') <> 'boolean' THEN
      RAISE EXCEPTION 'relatorio_config_invalida: opcoes.desc' USING ERRCODE = 'P0001';
    END IF;
    v_desc := (v_o ->> 'desc')::boolean;
  END IF;
  IF v_o ? 'subtotais' THEN
    IF jsonb_typeof(v_o -> 'subtotais') <> 'boolean' THEN
      RAISE EXCEPTION 'relatorio_config_invalida: opcoes.subtotais' USING ERRCODE = 'P0001';
    END IF;
    v_sub := (v_o ->> 'subtotais')::boolean;
  END IF;

  -- ===== 2. permissoes (mascara NO SERVIDOR) =====
  v_ok_custo := public._pode_ver_custos();
  -- Preco: mesma regra das telas (src/lib/preco-permissao.ts): admin/tenant_admin NAO furam; so o super admin passa direto,
  -- os demais precisam da chave (Leitor = pode_ver; o Editor inclui ver) - por isso NAO usa user_can_view.
  v_ok_pv := public.is_super_admin() OR EXISTS (SELECT 1 FROM public._perm_efetiva(auth.uid()) e WHERE e.pagina = 'criacao_planejamento:preco_venda' AND (e.pode_ver OR e.pode_editar));
  v_ok_pa := public.is_super_admin() OR EXISTS (SELECT 1 FROM public._perm_efetiva(auth.uid()) e WHERE e.pagina = 'criacao_planejamento:preco_atacado' AND (e.pode_ver OR e.pode_editar));

  -- ===== 3. fragmentos dos eixos (whitelist: o catalogo ja validou a chave; o fragmento e LITERAL do helper) =====
  FOR v_i IN 1 .. v_n LOOP
    v_ds := public._relatorio_dim_sql(v_eixos[v_i]);
    IF v_ds IS NULL THEN
      RAISE EXCEPTION 'relatorio_dimensao_sem_fragmento' USING ERRCODE = 'P0001';
    END IF;
    v_frag := v_frag || v_ds[1];
    v_sem  := v_sem  || v_ds[2];
  END LOOP;
  v_jl := coalesce(array_position(v_eixos, 'loja_direcionamento'), 0);

  -- ===== 4. medidas: gate + agregado + colunas-base necessarias =====
  FOREACH v_k IN ARRAY v_medidas LOOP
    SELECT d ->> 'gate' INTO v_gate FROM jsonb_array_elements(v_meds) d WHERE d ->> 'key' = v_k;
    v_bloq := false;
    IF v_gate = 'nenhum' THEN
      NULL;
    ELSIF v_gate = 'custo' THEN
      IF NOT v_ok_custo THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver custo'); END IF;
    ELSIF v_gate = 'preco_varejo' THEN
      IF NOT v_ok_pv THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver preço'); END IF;
    ELSIF v_gate = 'preco_atacado' THEN
      IF NOT v_ok_pa THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver preço'); END IF;
    ELSIF v_gate = 'preco_ambos' THEN
      IF NOT v_ok_custo THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver custo'); END IF;
      IF NOT v_ok_pv THEN v_bloq := true; v_avisos := array_append(v_avisos, 'Sem permissão para ver preço'); END IF;
    ELSE
      RAISE EXCEPTION 'relatorio_gate_desconhecido' USING ERRCODE = 'P0001';   -- falha fechada
    END IF;
    IF v_k = 'pct_reprovados' AND NOT v_incluir_rep THEN
      v_bloq := true;
      v_avisos := array_append(v_avisos, 'Para ver % de reprovados, inclua os reprovados nos filtros');
    END IF;
    v_ms := public._relatorio_medida_sql(v_k);
    IF v_ms IS NULL THEN
      RAISE EXCEPTION 'relatorio_medida_sem_fragmento' USING ERRCODE = 'P0001';
    END IF;
    IF v_bloq THEN
      v_agg := 'NULL::numeric';
    ELSIF v_k = 'pecas_direcionadas' AND v_jl > 0 THEN
      -- com a loja como eixo, as pecas sao as DAQUELA loja (pd), somadas sobre (produto, loja) distintos
      v_agg := 'round(sum(coalesce(x.pd, 0)), 2)';
    ELSE
      v_agg := v_ms[1];
      IF v_ms[2] <> '' THEN v_cols := v_cols || string_to_array(v_ms[2], ','); END IF;
    END IF;
    v_medargs := v_medargs || CASE WHEN v_medargs = '' THEN '' ELSE ', ' END || quote_literal(v_k) || ', ' || v_agg;
  END LOOP;
  v_avisos := ARRAY(SELECT DISTINCT a FROM unnest(v_avisos) a ORDER BY a);
  v_cols := ARRAY(SELECT DISTINCT c FROM unnest(v_cols) c ORDER BY c);
  v_need_cu  := v_cols && ARRAY['prev', 'real_', 'mo_prev'];
  v_need_lt  := EXISTS (SELECT 1 FROM unnest(v_cols) c WHERE c LIKE 'lt\_%');
  v_need_fam := 'n_vers' = ANY (v_cols);

  -- ===== 5. produtos (ids) apos filtros =====
  SELECT coalesce((SELECT c.timezone FROM public.tenant_config c WHERE c.tenant_id = _tenant), 'America/Sao_Paulo') INTO v_tz;
  SELECT coalesce(array_agg(s.id), '{}'::uuid[]) INTO v_ids
    FROM (
      SELECT m.id,
             row_number() OVER (PARTITION BY coalesce(m.modelo_base_id, m.id) ORDER BY m.versao DESC NULLS LAST, m.id) AS rn
        FROM public.modelos m
       WHERE m.tenant_id = _tenant
         AND (v_incluir_rep OR NOT (lower(coalesce(m.status_desenvolvimento, '')) = 'reprovado' OR lower(coalesce(m.status_planejamento, '')) = 'reprovado'))
         AND (v_origens IS NULL OR coalesce(m.origem, 'interno') = ANY (v_origens))
         AND (v_colecoes IS NULL OR public._modelo_colecao_rotulo(m.tenant_id, m.colecao_id, m.colecao) = ANY (v_colecoes))
         AND (v_subcols IS NULL OR m.subcolecao = ANY (v_subcols))
         AND (v_linhas IS NULL OR EXISTS (SELECT 1 FROM public.linhas x WHERE x.id = m.linha_id AND x.tenant_id = _tenant AND (x.id::text = ANY (v_linhas) OR x.nome = ANY (v_linhas))))
         AND (v_cats IS NULL OR EXISTS (SELECT 1 FROM public.categorias_produto x WHERE x.id = m.categoria_principal_id AND x.tenant_id = _tenant AND (x.id::text = ANY (v_cats) OR x.nome = ANY (v_cats))))
         AND (v_grupos IS NULL OR EXISTS (SELECT 1 FROM public.categorias_produto cp JOIN public.grupos_produto g ON g.id = cp.grupo_id AND g.tenant_id = _tenant
                                           WHERE cp.id = m.categoria_principal_id AND cp.tenant_id = _tenant AND (g.id::text = ANY (v_grupos) OR g.nome = ANY (v_grupos))))
         AND (v_estilistas IS NULL OR EXISTS (SELECT 1 FROM public.colaboradores x WHERE x.id = m.estilista_id AND x.tenant_id = _tenant AND (x.id::text = ANY (v_estilistas) OR x.nome = ANY (v_estilistas))))
         AND (v_etapas IS NULL OR m.status_desenvolvimento = ANY (v_etapas)
              OR EXISTS (SELECT 1 FROM public._kanban_status_rows(_tenant) s2 WHERE s2.key = m.status_desenvolvimento AND (s2.lbl = ANY (v_etapas) OR s2.key = ANY (v_etapas))))
         AND (v_lancado = 'todos' OR (v_lancado = 'sim' AND coalesce(m.lancado, false)) OR (v_lancado = 'nao' AND NOT coalesce(m.lancado, false)))
         AND (CASE v_pbase
                WHEN 'mes_ano_card'     THEN public._modelo_no_periodo(m.mes_id, m.ano_id, v_de, v_ate)
                WHEN 'data_lancamento'  THEN (v_de IS NULL OR m.data_lancamento >= v_de) AND (v_ate IS NULL OR m.data_lancamento <= v_ate)
                ELSE (v_de IS NULL OR (m.created_at AT TIME ZONE v_tz)::date >= v_de) AND (v_ate IS NULL OR (m.created_at AT TIME ZONE v_tz)::date <= v_ate)
              END)
    ) s
   WHERE NOT v_ultima OR s.rn = 1;

  -- cores reusados (so se alguma medida pedir E o usuario puder: as colunas-base so entram em v_cols quando liberadas)
  IF v_need_cu AND cardinality(v_ids) > 0 THEN
    v_cu := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
  END IF;
  IF v_need_lt AND cardinality(v_ids) > 0 THEN
    v_lt := coalesce(public._dashboard_leadtime_itens_core(NULL, NULL, NULL), '{}'::jsonb);
  END IF;

  -- ===== 6. SQL dinamico (so fragmentos LITERAIS dos helpers + nomes de coluna/alias gerados aqui) =====
  v_bsel := 'coalesce(m.modelo_base_id, m.id) AS familia_id, m.versao AS versao, '
         || '(lower(coalesce(m.status_desenvolvimento, '''')) = ''reprovado'' OR lower(coalesce(m.status_planejamento, '''')) = ''reprovado'') AS rep, '
         || 'coalesce(m.lancado, false) AS lanc';
  v_xcols := 'b.familia_id, b.versao, b.rep, b.lanc';
  FOREACH v_col IN ARRAY v_cols LOOP
    IF public._relatorio_base_sql(v_col) IS NULL THEN
      RAISE EXCEPTION 'relatorio_coluna_sem_fragmento' USING ERRCODE = 'P0001';
    END IF;
    v_bsel  := v_bsel || ', ' || public._relatorio_base_sql(v_col) || ' AS ' || quote_ident(v_col);
    v_xcols := v_xcols || ', b.' || quote_ident(v_col);
  END LOOP;
  IF v_need_fam THEN v_bjoin := v_bjoin || ' LEFT JOIN fam ON fam.fid = coalesce(m.modelo_base_id, m.id)'; END IF;
  IF v_need_lt  THEN v_bjoin := v_bjoin || ' LEFT JOIN lt ON lt.mid = m.id'; END IF;

  v_ctes := 'kb AS (SELECT s.key, s.lbl FROM public._kanban_status_rows($1) s), ';
  IF v_need_fam THEN
    v_ctes := v_ctes || 'fam AS (SELECT coalesce(f.modelo_base_id, f.id) AS fid, count(*)::int AS n FROM public.modelos f WHERE f.tenant_id = $1 GROUP BY 1), ';
  END IF;
  IF v_need_lt THEN
    v_ctes := v_ctes || 'lt AS (SELECT (i ->> ''modelo_id'')::uuid AS mid, i -> ''duracoes'' AS d FROM jsonb_array_elements(coalesce($4 -> ''itens'', ''[]''::jsonb)) i), ';
  END IF;
  v_ctes := v_ctes || 'base AS (SELECT m.id AS modelo_id, ' || v_bsel || ' FROM public.modelos m' || v_bjoin
                   || ' WHERE m.tenant_id = $1 AND m.id = ANY($2)), ';

  v_lo := CASE WHEN v_sub THEN 0 ELSE v_n END;
  FOR v_l IN REVERSE v_n .. v_lo LOOP
    -- u: DISTINCT (chaves dos v_l primeiros eixos, produto [, chave da loja se ela ficou de fora]) -> 1 linha por combinacao
    v_s_sel := 'm.id AS modelo_id'; v_s_join := ''; v_pk := ''; v_pref_k := ''; v_pref_x := ''; v_chaves := ''; v_rotulos := '';
    FOR v_i IN 1 .. v_l LOOP
      v_s_sel  := v_s_sel || format(', CASE WHEN a%1$s.k IS NULL THEN ''__sem__'' ELSE a%1$s.k END AS k%1$s, CASE WHEN a%1$s.k IS NULL THEN %2$L ELSE coalesce(a%1$s.r, a%1$s.k) END AS r%1$s', v_i, v_sem[v_i]);
      v_s_join := v_s_join || format(' LEFT JOIN LATERAL (%s) a%s ON true', v_frag[v_i], v_i);
      v_pk     := v_pk || format('s.k%s, ', v_i);
      v_pref_k := v_pref_k || format('u.k%s, ', v_i);
      v_pref_x := v_pref_x || format('x.k%s, ', v_i);
      v_chaves  := v_chaves  || CASE WHEN v_i = 1 THEN '' ELSE ', ' END || format('x.k%s', v_i);
      v_rotulos := v_rotulos || CASE WHEN v_i = 1 THEN '' ELSE ', ' END || format('min(x.r%s)', v_i);
    END LOOP;
    IF v_jl > 0 THEN
      IF v_jl <= v_l THEN
        v_s_sel := v_s_sel || format(', a%s.pd AS pd', v_jl);
        v_kl := '';
      ELSE
        v_s_sel  := v_s_sel || format(', CASE WHEN a%1$s.k IS NULL THEN ''__sem__'' ELSE a%1$s.k END AS kl, a%1$s.pd AS pd', v_jl);
        v_s_join := v_s_join || format(' LEFT JOIN LATERAL (%s) a%s ON true', v_frag[v_jl], v_jl);
        v_kl := 'kl';
      END IF;
    ELSE
      v_kl := '';
    END IF;
    v_dist := 'SELECT DISTINCT ON (' || v_pk || 's.modelo_id' || CASE WHEN v_kl = 'kl' THEN ', s.kl' ELSE '' END || ') s.* FROM (SELECT '
           || v_s_sel || ' FROM public.modelos m' || v_s_join || ' WHERE m.tenant_id = $1 AND m.id = ANY($2)) s ORDER BY '
           || v_pk || 's.modelo_id' || CASE WHEN v_kl = 'kl' THEN ', s.kl' ELSE '' END;

    v_grp := CASE WHEN v_l = 0 THEN '' ELSE ' GROUP BY ' || left(v_pref_x, length(v_pref_x) - 2) END;
    v_ucols := 'u.modelo_id';
    FOR v_i IN 1 .. v_l LOOP
      v_ucols := v_ucols || format(', u.k%1$s, u.r%1$s', v_i);
    END LOOP;
    v_ucols := v_ucols || CASE WHEN v_jl > 0 THEN ', u.pd' ELSE '' END || CASE WHEN v_kl = 'kl' THEN ', u.kl' ELSE '' END || ', ' || v_xcols;
    v_lvl := format(
      'SELECT %s AS nivel, %s AS chaves, %s AS rotulos, jsonb_build_object(%s) AS m FROM ('
      || 'SELECT %s, '
      || 'row_number() OVER (PARTITION BY %su.modelo_id ORDER BY %s) AS rn, '
      || 'row_number() OVER (PARTITION BY %sb.familia_id ORDER BY u.modelo_id%s) AS rnf '
      || 'FROM (%s) u JOIN base b ON b.modelo_id = u.modelo_id) x%s',
      v_n - v_l,
      CASE WHEN v_l = 0 THEN '''{}''::text[]' ELSE 'ARRAY[' || v_chaves || ']::text[]' END,
      CASE WHEN v_l = 0 THEN '''{}''::text[]' ELSE 'ARRAY[' || v_rotulos || ']::text[]' END,
      v_medargs,
      v_ucols,
      v_pref_k, CASE WHEN v_kl = 'kl' THEN 'u.kl' ELSE 'u.modelo_id' END,
      v_pref_k, CASE WHEN v_kl = 'kl' THEN ', u.kl' ELSE '' END,
      v_dist,
      v_grp);
    v_union := v_union || CASE WHEN v_union = '' THEN '' ELSE ' UNION ALL ' END || v_lvl;
  END LOOP;

  v_sql := 'WITH ' || v_ctes || 'lvl AS (' || v_union || ') '
        || 'SELECT coalesce(jsonb_agg(jsonb_build_object(''nivel'', q.nivel, ''chaves'', to_jsonb(q.chaves), ''rotulos'', to_jsonb(q.rotulos), ''m'', q.m) ORDER BY q.rn) FILTER (WHERE q.rn <= '
        || c_teto || '), ''[]''::jsonb), count(*) FROM ('
        || 'SELECT w.* FROM (SELECT l.nivel, l.chaves, l.rotulos, l.m, row_number() OVER (ORDER BY l.nivel DESC, '
        || '(CASE WHEN $6 THEN -1 ELSE 1 END) * (l.m ->> $5)::numeric NULLS LAST, l.chaves) AS rn FROM lvl l) w ORDER BY w.rn LIMIT '
        || (c_teto + 1) || ') q';

  EXECUTE v_sql INTO v_linhas_j, v_cnt USING _tenant, v_ids, v_cu, v_lt, v_ord, v_desc;

  -- ===== 7. retorno =====
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', d ->> 'key', 'rotulo', d ->> 'rotulo', 'tipo', d ->> 'tipo', 'papel', 'eixo') ORDER BY o), '[]'::jsonb)
    INTO v_colunas
    FROM unnest(v_eixos) WITH ORDINALITY t(k, o)
    JOIN jsonb_array_elements(v_dims) d ON d ->> 'key' = t.k;
  v_colunas := v_colunas || coalesce((
    SELECT jsonb_agg(jsonb_build_object('key', d ->> 'key', 'rotulo', d ->> 'rotulo', 'tipo', 'medida', 'papel', 'medida') ORDER BY o)
      FROM unnest(v_medidas) WITH ORDINALITY t(k, o)
      JOIN jsonb_array_elements(v_meds) d ON d ->> 'key' = t.k), '[]'::jsonb);

  RETURN jsonb_build_object(
    'colunas', v_colunas,
    'linhas', v_linhas_j,
    'total_base', cardinality(v_ids),
    'truncado', v_cnt > c_teto,
    'avisos', to_jsonb(v_avisos),
    'gerado_em', now());
END
$fn$;

-- ---------------------------------------------------------------------------------------------------------------------
-- WRAPPER publico: autenticado -> modulo dashboard ligado -> permissao da pagina -> core com a loja do usuario.
-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.relatorio_executar(_config jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'relatorio_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('dashboard');
  IF NOT public.user_can_view('dashboard_relatorios') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE = '42501';
  END IF;
  RETURN public._relatorio_executar_core(public.get_user_tenant_id(), _config);
END
$fn$;

-- ACL: os 6 internos fechados (so service_role); so o wrapper e do authenticated (anon nunca).
REVOKE EXECUTE ON FUNCTION public._relatorio_dim_sql(text)            FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_base_sql(text)           FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_medida_sql(text)         FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_filtro_lista(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_data(jsonb, text)        FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public._relatorio_executar_core(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public._relatorio_dim_sql(text)            TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_base_sql(text)           TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_medida_sql(text)         TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_filtro_lista(jsonb, text) TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_data(jsonb, text)        TO service_role;
GRANT  EXECUTE ON FUNCTION public._relatorio_executar_core(uuid, jsonb) TO service_role;
REVOKE EXECUTE ON FUNCTION public.relatorio_executar(jsonb) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.relatorio_executar(jsonb) TO authenticated, service_role;

-- Pos-condicao de ACL do motor.
DO $pos$
DECLARE v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'public._relatorio_dim_sql(text)', 'public._relatorio_base_sql(text)', 'public._relatorio_medida_sql(text)',
    'public._relatorio_filtro_lista(jsonb,text)', 'public._relatorio_data(jsonb,text)', 'public._relatorio_executar_core(uuid,jsonb)'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') OR has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'relatorio_acl: % ainda executavel por anon/authenticated', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF has_function_privilege('anon', 'public.relatorio_executar(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: relatorio_executar executavel por anon' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.relatorio_executar(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: relatorio_executar sem EXECUTE para authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- =====================================================================================================================
-- [Task 4] relatorio_opcoes() -> jsonb: opcoes dos filtros da loja, formato FilterOption {id,nome} (front: src/components/shared/filters.tsx).
--   {colecoes, subcolecoes, linhas, grupos, categorias, estilistas, etapas, origens}. O ID e sempre o valor que o filtro do
--   motor ACEITA (relatorio_executar): colecoes/subcolecoes = o proprio nome (o motor compara pelo rotulo da colecao / texto da
--   subcolecao); linhas/grupos/categorias/estilistas = uuid (o motor aceita id ou nome); etapas = key do kanban da loja;
--   origens = interno|revenda|importado. Colecoes/subcolecoes REUSAM opcoes_colecao_modelos() (mesma regra de rotulo do motor, anti-drift).
--   Wrapper: DEFINER STABLE; auth.uid() -> modulo dashboard -> user_can_view('dashboard_relatorios') -> core(loja do usuario).
--   Core: DEFINER STABLE, search_path=public, EXECUTE so service_role. So CREATE de funcoes NOVAS (nenhuma existente e redefinida).
-- =====================================================================================================================

-- Guarda de dependencia (a funcao reusada e o helper do kanban) + sobrecarga (assinatura antiga nao pode ficar mascarada).
DO $dep4$
DECLARE v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY['public.opcoes_colecao_modelos()', 'public._kanban_status_rows(uuid)'] LOOP
    IF to_regprocedure(v_sig) IS NULL THEN
      RAISE EXCEPTION 'relatorio_dependencia: % ausente', v_sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND ((p.proname = 'relatorio_opcoes'          AND pg_get_function_identity_arguments(p.oid) <> '')
         OR (p.proname = '_relatorio_opcoes_core'    AND pg_get_function_identity_arguments(p.oid) <> '_tenant uuid'))
  ) THEN
    RAISE EXCEPTION 'relatorio_sobrecarga: ja existe outra assinatura de relatorio_opcoes' USING ERRCODE = 'P0001';
  END IF;
END
$dep4$;

CREATE OR REPLACE FUNCTION public._relatorio_opcoes_core(_tenant uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
  -- NOTA: colecoes/subcolecoes vem de opcoes_colecao_modelos(), que le a loja ATIVA da sessao; o unico chamador e o wrapper,
  -- que passa exatamente essa loja. As demais listas usam _tenant.
  SELECT jsonb_build_object(
    'colecoes', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', e.v, 'nome', e.v) ORDER BY lower(e.v), e.v)
        FROM jsonb_array_elements_text(public.opcoes_colecao_modelos() -> 'colecoes') e(v)), '[]'::jsonb),
    'subcolecoes', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', e.v, 'nome', e.v) ORDER BY lower(e.v), e.v)
        FROM jsonb_array_elements_text(public.opcoes_colecao_modelos() -> 'subcolecoes') e(v)), '[]'::jsonb),
    'linhas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.linhas x WHERE x.tenant_id = _tenant), '[]'::jsonb),
    'grupos', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.grupos_produto x WHERE x.tenant_id = _tenant), '[]'::jsonb),
    'categorias', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.categorias_produto x WHERE x.tenant_id = _tenant), '[]'::jsonb),
    'estilistas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id)
        FROM public.colaboradores x WHERE x.tenant_id = _tenant AND x.tipo = 'estilista'), '[]'::jsonb),
    'etapas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', s.key, 'nome', s.lbl) ORDER BY s.ord, s.key)
        FROM public._kanban_status_rows(_tenant) s), '[]'::jsonb),
    'origens', jsonb_build_array(
      jsonb_build_object('id', 'interno',   'nome', 'Interno'),
      jsonb_build_object('id', 'revenda',   'nome', 'Revenda'),
      jsonb_build_object('id', 'importado', 'nome', 'Importado')));
$fn$;

CREATE OR REPLACE FUNCTION public.relatorio_opcoes() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'relatorio_nao_autenticado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._exige_modulos('dashboard');
  IF NOT public.user_can_view('dashboard_relatorios') THEN
    RAISE EXCEPTION 'sem_permissao_pagina: dashboard_relatorios' USING ERRCODE = '42501';
  END IF;
  RETURN public._relatorio_opcoes_core(public.get_user_tenant_id());
END
$fn$;

REVOKE EXECUTE ON FUNCTION public._relatorio_opcoes_core(uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public._relatorio_opcoes_core(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.relatorio_opcoes() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.relatorio_opcoes() TO authenticated, service_role;

-- Pos-condicao de ACL das opcoes.
DO $pos4$
BEGIN
  IF has_function_privilege('anon', 'public._relatorio_opcoes_core(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._relatorio_opcoes_core(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: _relatorio_opcoes_core ainda executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.relatorio_opcoes()', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: relatorio_opcoes executavel por anon' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.relatorio_opcoes()', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: relatorio_opcoes sem EXECUTE para authenticated' USING ERRCODE = 'P0001';
  END IF;
END
$pos4$;

COMMIT;
