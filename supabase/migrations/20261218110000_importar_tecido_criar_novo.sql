-- Importar dados - duplicatas, Task 2 (BANCO): importar_tecido_linha passa a aceitar "criar novo".
--   importar_tecido_linha(_cabecalho jsonb, _variantes jsonb, _categoria_ids uuid[], _artigo_alvo_id uuid DEFAULT NULL,
--                         _criar_novo boolean DEFAULT false)
--     - _criar_novo = true: PULA a busca por nome normalizado + fornecedor e faz INSERT de artigo novo (com as variantes e as
--       categorias da linha), mesmo com nome+fornecedor iguais a um existente (artigos NAO tem nome unico no banco - de proposito).
--     - _artigo_alvo_id + _criar_novo juntos = P0001 `import_alvo_invalido: tecido` (nada grava).
--     - _artigo_alvo_id de outra loja/inexistente: JA era recusado por esta funcao (P0001 'Tecido alvo nao encontrado na loja.', sem
--       oraculo: o mesmo texto para inexistente e para outra loja) - mantido byte a byte.
--     - Sem nenhum dos dois: igual a antes (casa por nome normalizado + mesmo fornecedor; complementa com COALESCE; variante entra
--       se cor+apelido falta; foto so completa se vazia).
--   O parametro novo tem DEFAULT: chamada so com os 3/4 args por nome (importacao por planilha atual e grade "Lista tipo Excel" de
--   Cadastro > Tecidos) continua funcionando - banco ANTES do site.
--   Aviamento e insumo NAO mudam (nome unico no banco). Esta funcao NAO tem portao de pagina/modulo (Cadastros: so login e loja, ver
--   CLAUDE.md "Reforco de seguranca > Alcance") - nada foi acrescentado.
--   Texto = pg_get_functiondef vivo + SO as 3 mudancas acima (assinatura, checagem de exclusao, ELSIF na busca).
--
-- ============================== ACCEPTED-MD5 (guarda) ===============================================
--   public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid)          ANTES  399a5bc3449ec1ac6d87ae20f3794d1c  (20261210110000)
--   public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid,boolean) DEPOIS 10e103418822ba9e20aabf70ff7f2c1f
--   Outro texto de ANTES -> P0001 e nada muda. Reaplicar (assinatura nova ja viva com o DEPOIS) = no-op.
-- ===================================================================================================
-- Trava: DROP + CREATE de 1 funcao (AccessExclusive so nela, ms); nenhuma tabela, nada de auth/storage. lock_timeout 1500ms;
-- 55P03 = nada mudou, rodar de novo. Mudanca de assinatura: o PostgREST precisa recarregar o schema (NOTIFY no fim).
-- Inverso: supabase/rollback/20261218110000_importar_tecido_criar_novo_down.sql (DROP da nova + CREATE da antiga).
-- Ordem LIFO: o _down da 20261210110000 (set_artigo_categorias_sub) NAO tem guarda de md5 e criaria um 2o overload de 4 args por
-- cima desta; desfazer ESTA antes dele. Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo> (nunca -1). NUNCA \i dentro de BEGIN...ROLLBACK.

SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  v_a regprocedure := to_regprocedure('public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid)');
  v_b regprocedure := to_regprocedure('public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid,boolean)');
  v_md5 text;
BEGIN
  IF v_a IS NOT NULL THEN
    v_md5 := md5(pg_get_functiondef(v_a));
    IF v_md5 <> '399a5bc3449ec1ac6d87ae20f3794d1c' THEN
      RAISE EXCEPTION 'importar_criar_novo: importar_tecido_linha com texto inesperado (md5 %) - outra frente mexeu; conferir antes de aplicar', v_md5 USING ERRCODE = 'P0001';
    END IF;
  ELSIF v_b IS NOT NULL THEN
    v_md5 := md5(pg_get_functiondef(v_b));
    IF v_md5 <> '10e103418822ba9e20aabf70ff7f2c1f' THEN
      RAISE EXCEPTION 'importar_criar_novo: importar_tecido_linha (outra assinatura) com texto inesperado (md5 %)', v_md5 USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'importar_criar_novo: importar_tecido_linha nao existe neste banco' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

DROP FUNCTION IF EXISTS public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid);

CREATE OR REPLACE FUNCTION public.importar_tecido_linha(_cabecalho jsonb, _variantes jsonb, _categoria_ids uuid[], _artigo_alvo_id uuid DEFAULT NULL::uuid, _criar_novo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid;
  v_artigo_id uuid;
  v_nome text;
  v_empresa uuid;
  v_rep uuid;
  v_mes uuid;
  v_ano uuid;
  r jsonb;
  v_cor uuid;
  v_apelido uuid;
  v_existe_id uuid;
  v_var_id uuid;
  v_var_foto text;
  v_novo boolean;
  v_acao text := 'inalterado';
  v_novas int := 0;
  v_fotos int := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Não autenticado'; END IF;
  v_tenant := public.get_user_tenant_id();
  IF v_tenant = '00000000-0000-0000-0000-000000000000'::uuid THEN
    RAISE EXCEPTION 'Loja inativa ou sem tenant — operação não permitida' USING errcode = '42501';
  END IF;

  -- [importar duplicatas] alvo escolhido e "criar novo" sao excludentes.
  IF _artigo_alvo_id IS NOT NULL AND COALESCE(_criar_novo, false) THEN
    RAISE EXCEPTION 'import_alvo_invalido: tecido' USING errcode = 'P0001';
  END IF;

  v_nome := NULLIF(btrim(_cabecalho->>'nome'), '');
  IF v_nome IS NULL THEN RAISE EXCEPTION 'Informe o nome do tecido.' USING errcode = 'P0001'; END IF;

  v_empresa := NULLIF(_cabecalho->>'empresa_id','')::uuid;
  v_rep     := NULLIF(_cabecalho->>'representante_id','')::uuid;
  v_mes     := NULLIF(_cabecalho->>'mes_id','')::uuid;
  v_ano     := NULLIF(_cabecalho->>'ano_id','')::uuid;

  -- IDOR: cada FK do cabeçalho tem de ser da MESMA loja (fecha payload forjado).
  IF v_empresa IS NOT NULL AND NOT EXISTS (SELECT 1 FROM empresas e WHERE e.id = v_empresa AND e.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Fornecedor não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_rep IS NOT NULL AND NOT EXISTS (SELECT 1 FROM representantes rp WHERE rp.id = v_rep AND rp.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Representante não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_mes IS NOT NULL AND NOT EXISTS (SELECT 1 FROM meses m WHERE m.id = v_mes AND m.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Mês não pertence à loja.' USING errcode = 'P0001';
  END IF;
  IF v_ano IS NOT NULL AND NOT EXISTS (SELECT 1 FROM anos a WHERE a.id = v_ano AND a.tenant_id = v_tenant) THEN
    RAISE EXCEPTION 'Ano não pertence à loja.' USING errcode = 'P0001';
  END IF;

  IF _categoria_ids IS NOT NULL AND array_length(_categoria_ids, 1) IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM unnest(_categoria_ids) cid
      WHERE NOT EXISTS (SELECT 1 FROM categorias_tecido ct WHERE ct.id = cid AND ct.tenant_id = v_tenant)
    ) THEN
      RAISE EXCEPTION 'Categoria de tecido não pertence à loja.' USING errcode = 'P0001';
    END IF;
  END IF;

  -- cores das variantes têm de ser da loja.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
    WHERE NULLIF(e->>'cor_id','') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM cores c WHERE c.id = (e->>'cor_id')::uuid AND c.tenant_id = v_tenant)
  ) THEN
    RAISE EXCEPTION 'Cor base não pertence à loja.' USING errcode = 'P0001';
  END IF;

  -- apelido (se informado) tem de pertencer à cor base escolhida E à loja.
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
    JOIN cores_apelido ca ON ca.id = (e->>'cor_apelido_id')::uuid
    WHERE NULLIF(e->>'cor_apelido_id','') IS NOT NULL
      AND (ca.tenant_id IS DISTINCT FROM v_tenant
           OR ca.cor_base_id IS DISTINCT FROM (e->>'cor_id')::uuid)
  ) THEN
    RAISE EXCEPTION 'Cor apelido não pertence à cor base informada (ou à loja).' USING errcode = 'P0001';
  END IF;

  -- =========================================================================
  -- Resolve o ALVO do upsert.
  --  • _artigo_alvo_id explícito (o front confirmou "é o mesmo tecido X"): usa ele (valida tenant).
  --  • _criar_novo (a pessoa disse "não é o mesmo → criar novo"): NÃO busca; cai direto no INSERT (artigos não tem nome único).
  --  • senão, busca por NOME normalizado + MESMO fornecedor (empresa). NULL bate NULL.
  -- =========================================================================
  IF _artigo_alvo_id IS NOT NULL THEN
    SELECT id INTO v_existe_id FROM artigos
      WHERE id = _artigo_alvo_id AND tenant_id = v_tenant;
    IF v_existe_id IS NULL THEN
      RAISE EXCEPTION 'Tecido alvo não encontrado na loja.' USING errcode = 'P0001';
    END IF;
  ELSIF NOT COALESCE(_criar_novo, false) THEN
    -- nome normalizado tolerante (acento/caixa/espaços), preservando números; mesmo fornecedor.
    SELECT id INTO v_existe_id FROM artigos
      WHERE tenant_id = v_tenant
        AND public._import_nome_norm(nome) = public._import_nome_norm(v_nome)
        AND empresa_id IS NOT DISTINCT FROM v_empresa           -- mesmo fornecedor (NULL=NULL)
      ORDER BY created_at
      LIMIT 1;
  END IF;

  IF v_existe_id IS NULL THEN
    -- ---------- CRIAR (tecido novo) ----------
    INSERT INTO artigos (nome, unidade_medida, ncm, empresa_id, representante_id,
                         composicao, rendimento, preco, mes_id, ano_id)
    VALUES (
      v_nome,
      COALESCE(NULLIF(_cabecalho->>'unidade_medida',''), 'metro'),
      NULLIF(_cabecalho->>'ncm',''),
      v_empresa, v_rep,
      NULLIF(_cabecalho->>'composicao',''),
      NULLIF(_cabecalho->>'rendimento','')::numeric,
      NULLIF(_cabecalho->>'preco','')::numeric,
      v_mes, v_ano
    )
    RETURNING id INTO v_artigo_id;

    IF _categoria_ids IS NOT NULL AND array_length(_categoria_ids, 1) IS NOT NULL THEN
      PERFORM public.set_artigo_categorias(v_artigo_id, (select jsonb_agg(jsonb_build_object('categoria_tecido_id', cid, 'subcategoria_tecido_id', null)) from unnest(_categoria_ids) cid));
    END IF;
    v_acao := 'criado';
  ELSE
    -- ---------- COMPLEMENTAR (tecido existente) ----------
    -- Atualiza os campos de cabeçalho que vierem PREENCHIDOS na planilha (não zera o que já
    -- existe — COALESCE(novo, atual)). Categorias e FKs só entram se informadas.
    v_artigo_id := v_existe_id;
    UPDATE artigos SET
      unidade_medida  = COALESCE(NULLIF(_cabecalho->>'unidade_medida',''), unidade_medida),
      ncm             = COALESCE(NULLIF(_cabecalho->>'ncm',''), ncm),
      empresa_id      = COALESCE(v_empresa, empresa_id),
      representante_id= COALESCE(v_rep, representante_id),
      composicao      = COALESCE(NULLIF(_cabecalho->>'composicao',''), composicao),
      rendimento      = COALESCE(NULLIF(_cabecalho->>'rendimento','')::numeric, rendimento),
      preco           = COALESCE(NULLIF(_cabecalho->>'preco','')::numeric, preco),
      mes_id          = COALESCE(v_mes, mes_id),
      ano_id          = COALESCE(v_ano, ano_id)
    WHERE id = v_artigo_id AND tenant_id = v_tenant;

    IF _categoria_ids IS NOT NULL AND array_length(_categoria_ids, 1) IS NOT NULL THEN
      PERFORM public.set_artigo_categorias(v_artigo_id, (select jsonb_agg(jsonb_build_object('categoria_tecido_id', cid, 'subcategoria_tecido_id', null)) from unnest(_categoria_ids) cid));
    END IF;
  END IF;

  -- variantes: por cor+apelido, insere se falta; completa foto se vazia (nunca sobrescreve).
  FOR r IN SELECT e FROM jsonb_array_elements(COALESCE(_variantes,'[]'::jsonb)) e
           WHERE NULLIF(e->>'cor_id','') IS NOT NULL
  LOOP
    v_cor := (r->>'cor_id')::uuid;
    v_apelido := NULLIF(r->>'cor_apelido_id','')::uuid;
    v_var_foto := NULLIF(r->>'foto_url','');

    SELECT id, foto_url INTO v_var_id, v_var_foto
      FROM variantes_tecido
      WHERE artigo_id = v_artigo_id AND tenant_id = v_tenant
        AND cor_id = v_cor
        AND cor_apelido_id IS NOT DISTINCT FROM v_apelido
      LIMIT 1;

    IF NOT FOUND THEN
      -- variante nova → insere
      INSERT INTO variantes_tecido
        (artigo_id, cor_id, cor_apelido_id, nome_variante, codigo_variante, preco, foto_url)
      VALUES (
        v_artigo_id, v_cor, v_apelido,
        NULLIF(r->>'nome_variante',''),
        NULLIF(r->>'codigo_variante',''),
        NULLIF(r->>'preco','')::numeric,
        NULLIF(r->>'foto_url','')
      );
      v_novas := v_novas + 1;
    ELSE
      -- variante existe → completa SÓ a foto se estiver vazia e veio foto nova (não sobrescreve).
      IF (v_var_foto IS NULL OR v_var_foto = '') AND NULLIF(r->>'foto_url','') IS NOT NULL THEN
        UPDATE variantes_tecido SET foto_url = NULLIF(r->>'foto_url','')
          WHERE id = v_var_id AND tenant_id = v_tenant;
        v_fotos := v_fotos + 1;
      END IF;
    END IF;
  END LOOP;

  -- ação final p/ o relatório
  IF v_acao <> 'criado' THEN
    IF v_novas > 0 THEN v_acao := 'complementado';
    ELSIF v_fotos > 0 THEN v_acao := 'so_foto';
    ELSE v_acao := 'inalterado';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'artigo_id', v_artigo_id,
    'acao', v_acao,
    'variantes_novas', v_novas,
    'fotos_completadas', v_fotos
  );
END $function$;

-- ACL (invariante 9): sem PUBLIC/anon; authenticated + service_role executam (identica a de antes).
REVOKE ALL ON FUNCTION public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid,boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid,boolean) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid,boolean) TO authenticated, service_role;

DO $pos$
DECLARE
  v_oid regprocedure := to_regprocedure('public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid,boolean)');
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'importar_criar_novo: pos-condicao - assinatura esperada nao existe' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.importar_tecido_linha(jsonb,jsonb,uuid[],uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'importar_criar_novo: pos-condicao - a outra assinatura ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', v_oid, 'EXECUTE') OR has_function_privilege('public', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'importar_criar_novo: pos-condicao - anon/PUBLIC executa importar_tecido_linha' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (has_function_privilege('authenticated', v_oid, 'EXECUTE') AND has_function_privilege('service_role', v_oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'importar_criar_novo: pos-condicao - authenticated/service_role sem EXECUTE em importar_tecido_linha' USING ERRCODE = 'P0001';
  END IF;
  IF md5(pg_get_functiondef(v_oid)) <> '10e103418822ba9e20aabf70ff7f2c1f' THEN
    RAISE EXCEPTION 'importar_criar_novo: pos-condicao - md5 do texto gravado (%) diverge do esperado', md5(pg_get_functiondef(v_oid)) USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
