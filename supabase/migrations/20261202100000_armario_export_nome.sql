-- Armario CSV: a RPC _exportar_armario_core passa a devolver, por linha, o campo 'nome'
-- = nome do produto + cor (regra cor_no_nome da loja), montado por _integracao_nome_sublinha
-- (tamanho = NULL; sem duplicar a regra de nome+cor). Spec: 2026-12-02-armario-csv-nome-cor-design.md
-- Base: _exportar_armario_core md5 5930b8c7a4c537e3f39dbb32ae383a23 (so as 2 linhas do 'nome' mudam).
CREATE OR REPLACE FUNCTION public._exportar_armario_core(_tenant uuid, _armario_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_nome text;
  v_cfg jsonb;
  v_cfg2 jsonb;
  v_partes text[];
  v_pos integer;
  v_sep jsonb;
  v_sep_dep text;
  v_linhas jsonb;
BEGIN
  IF _tenant IS NULL OR _tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'exportar_armario_sem_loja' USING ERRCODE = 'P0001';
  END IF;

  SELECT a.nome::text INTO v_nome FROM public.armarios a WHERE a.id = _armario_id AND a.tenant_id = _tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'armario_nao_encontrado' USING ERRCODE = 'P0001';
  END IF;

  -- SKU ate a cor: o formato da loja SEM a parte 'tamanho' (UMA leitura; o mesmo para todos os itens).
  -- Trecho reaproveitado do nivel 2 de _exportar_produtos_core (20261122100000).
  SELECT tc.sku_config INTO v_cfg FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;
  v_cfg2 := v_cfg;
  IF v_cfg IS NOT NULL AND jsonb_typeof(v_cfg -> 'partes') = 'array' THEN
    v_partes := ARRAY(SELECT e.value FROM jsonb_array_elements_text(v_cfg -> 'partes') WITH ORDINALITY AS e(value, n) ORDER BY e.n);
    v_pos := array_position(v_partes, 'tamanho');
    IF v_pos IS NOT NULL THEN
      v_sep := CASE WHEN jsonb_typeof(v_cfg -> 'separadores') = 'object' THEN v_cfg -> 'separadores' ELSE '{}'::jsonb END;
      -- o separador anda com a parte que vem DEPOIS dele: tirado o tamanho, o "tamanho|prox" liga a parte anterior a prox
      IF v_pos > 1 AND v_pos < cardinality(v_partes) THEN
        v_sep_dep := v_sep ->> ('tamanho|' || v_partes[v_pos + 1]);
        IF v_sep_dep IS NOT NULL THEN
          v_sep := v_sep || jsonb_build_object(v_partes[v_pos - 1] || '|' || v_partes[v_pos + 1], v_sep_dep);
        END IF;
      END IF;
      v_cfg2 := jsonb_set(jsonb_set(v_cfg, '{partes}', to_jsonb(array_remove(v_partes, 'tamanho'))), '{separadores}', v_sep);
    END IF;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'nome', to_jsonb(x.nome),
           'sku_pai', to_jsonb(x.sku_pai),
           'grupo', to_jsonb(x.grupo),
           'categoria', to_jsonb(x.categoria),
           'subcategoria1', to_jsonb(x.subcategoria1),
           'subcategoria2', to_jsonb(x.subcategoria2)) ORDER BY x.ordem, x.item_id), '[]'::jsonb)
    INTO v_linhas
    FROM (
      SELECT ai.ordem, ai.id AS item_id,
             nullif(btrim(coalesce(public._integracao_nome_sublinha(
               m.nome::text, c.nome::text, ca.nome::text, NULL,
               public._integracao_cor_no_nome(v_cfg)), '')), '') AS nome,
             nullif(btrim(coalesce(
               public._sku_resolver(
                 v_cfg2, m.ref::text,
                 CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id', c.id, 'nome', c.nome, 'sigla', c.sigla_sku) END,
                 CASE WHEN ca.id IS NULL THEN NULL ELSE jsonb_build_object('id', ca.id, 'nome', ca.nome, 'sigla', ca.sigla_sku) END,
                 NULL, coalesce(m.tamanho_tipo, 'letra'), NULL) ->> 'sku', '')), '') AS sku_pai,
             nullif(btrim(coalesce(gp.nome::text, '')), '') AS grupo,
             nullif(btrim(coalesce(cp.nome::text, '')), '') AS categoria,
             nullif(btrim(coalesce(s1.nome::text, '')), '') AS subcategoria1,
             nullif(btrim(coalesce(s2.nome::text, '')), '') AS subcategoria2
        FROM public.armario_itens ai
        JOIN public.modelos m ON m.id = ai.modelo_id AND m.tenant_id = _tenant
        LEFT JOIN public.categorias_produto cp ON cp.id = m.categoria_principal_id AND cp.tenant_id = m.tenant_id
        LEFT JOIN public.grupos_produto gp ON gp.id = cp.grupo_id AND gp.tenant_id = m.tenant_id
        LEFT JOIN public.subcategorias1_produto s1 ON s1.id = m.subcategoria1_id AND s1.tenant_id = m.tenant_id
        LEFT JOIN public.subcategorias2_produto s2 ON s2.id = m.subcategoria2_id AND s2.tenant_id = m.tenant_id
        LEFT JOIN public.cores c ON c.id = ai.cor_id AND c.tenant_id = m.tenant_id
        LEFT JOIN public.cores_apelido ca ON ca.id = ai.cor_apelido_id AND ca.tenant_id = m.tenant_id
       WHERE ai.armario_id = _armario_id AND ai.tenant_id = _tenant
    ) x;

  RETURN jsonb_build_object('nome_armario', to_jsonb(v_nome), 'linhas', v_linhas);
END
$function$;

-- Invariante #9: EXECUTE revogado de PUBLIC/anon/authenticated; so service_role (e postgres) executam.
REVOKE EXECUTE ON FUNCTION public._exportar_armario_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_armario_core(uuid, uuid) TO service_role;
