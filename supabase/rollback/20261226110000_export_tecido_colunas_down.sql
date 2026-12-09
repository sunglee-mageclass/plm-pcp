-- Inverso de supabase/migrations/20261226110000_export_tecido_colunas.sql (Exportar dados > Tecido: 12 colunas de OC / estoque / CQ / compras).
-- Devolve o texto de ANTES de public._exportar_tecidos_core (5 args; md5 c924f282a9d67caa796c8b5c3c06720d): sem as 12 chaves no catalogo nem a pre-carga.
-- Guarda: so roda sobre o DEPOIS da ida (04f0b5c23a8ee774a93ce53f1da4c05b) ou sobre o proprio ANTES (idempotente).
-- LIFO: roda ANTES do 20261224200000_cq_tecido_estoque_buckets_down (a ida desta migration exige as colunas recebido_cq_*_m do _estoque_tecido_core).
-- Trava: SO CREATE OR REPLACE de funcao (nenhuma trava de tabela). ACL preservada. Nenhum dado muda.
-- Lado site: derrube o site novo ANTES (a coluna das 12 chaves marcada passaria a dar exportar_campo_invalido).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)')));
  IF v IS NULL OR v NOT IN ('04f0b5c23a8ee774a93ce53f1da4c05b', 'c924f282a9d67caa796c8b5c3c06720d') THEN
    RAISE EXCEPTION 'export_tecido_colunas_down: _exportar_tecidos_core com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._exportar_tecidos_core(_tenant uuid, _categoria text, _campos text[], _niveis text[], _limite integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_catalogo constant text[] := ARRAY['nome', 'unidade', 'composicao', 'rendimento', 'ncm', 'preco', 'preco_por_metro',
    'largura', 'fornecedor', 'mes', 'ano', 'categorias', 'subcategoria_tecido', 'cor_base', 'cor_apelido', 'codigo_variante'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_cat text := nullif(btrim(coalesce(_categoria, '')), '');
  v_filtro uuid;
  v_n1 boolean;
  v_n2 boolean;
  v_total integer;
  v_ids uuid[];
  v_tem_cor boolean;
  v_tem_apelido boolean;
  v_tem_cod boolean;
  v_tem_cats boolean;
  v_tem_subs boolean;
  r record;
  s record;
  c text;
  v_val jsonb;
  v_pai jsonb;
  v_fil jsonb;
  v_l1 jsonb[] := '{}'::jsonb[];
  v_l2 jsonb[] := '{}'::jsonb[];
  v_niv jsonb := '{}'::jsonb;
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;

  -- campos: so chaves do catalogo, sem repetir, na ORDEM pedida
  IF _campos IS NULL OR cardinality(_campos) = 0 THEN
    RAISE EXCEPTION 'exportar_campos_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_campos) AS u(x) WHERE x IS NULL OR NOT (x = ANY (v_catalogo)) LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_campo_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_campos := ARRAY(SELECT d.x FROM (SELECT DISTINCT ON (u.x) u.x, u.n FROM unnest(_campos) WITH ORDINALITY AS u(x, n)
                                      ORDER BY u.x, u.n) d ORDER BY d.n);

  -- niveis: '1' | '2' (tecido nao tem nivel 3)
  IF _niveis IS NULL OR cardinality(_niveis) = 0 THEN
    RAISE EXCEPTION 'exportar_niveis_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_niveis) AS u(x) WHERE x IS NULL OR x NOT IN ('1', '2') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_nivel_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_niveis := ARRAY(SELECT DISTINCT u.x FROM unnest(_niveis) AS u(x) ORDER BY 1);
  v_n1 := '1' = ANY (v_niveis);
  v_n2 := '2' = ANY (v_niveis);

  IF _limite IS NOT NULL AND _limite < 1 THEN
    RAISE EXCEPTION 'exportar_limite_invalido' USING ERRCODE = 'P0001';
  END IF;

  -- filtro de categoria (N:N): id em texto; vazio/NULL = todas; nao-uuid ou de outra loja = exportar_filtro_invalido
  IF v_cat IS NOT NULL THEN
    IF v_cat !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
    v_filtro := v_cat::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.categorias_tecido ct WHERE ct.id = v_filtro AND ct.tenant_id = _tenant) THEN
      RAISE EXCEPTION 'exportar_filtro_invalido' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  -- RECORTE: artigos da loja; com filtro, EXISTS no par (NAO join => 1 linha por tecido, mesmo com a categoria em 2+ pares)
  SELECT count(*) INTO v_total
    FROM public.artigos a
   WHERE a.tenant_id = _tenant
     AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                       WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro));

  v_ids := ARRAY(
    SELECT a.id
      FROM public.artigos a
     WHERE a.tenant_id = _tenant
       AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                         WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
     ORDER BY a.nome, a.id
     LIMIT _limite);

  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_cod := 'codigo_variante' = ANY (v_campos);
  v_tem_cats := 'categorias' = ANY (v_campos);
  v_tem_subs := 'subcategoria_tecido' = ANY (v_campos);

  FOR r IN
    SELECT a.id, a.nome::text AS nome, a.unidade_medida::text AS unidade, a.composicao, a.rendimento, a.ncm, a.preco,
           a.preco_por_metro, a.largura_estimada,
           nullif(concat_ws(' - ', nullif(btrim(e.nome_fantasia::text), ''), nullif(btrim(rp.nome::text), '')), '') AS fornecedor,
           me.mes::text AS mes, an.ano::text AS ano,
           CASE WHEN v_tem_cats THEN
             (SELECT string_agg(DISTINCT ct.nome::text, ' | ' ORDER BY ct.nome::text)
                FROM public.artigo_categorias_tecido act
                JOIN public.categorias_tecido ct ON ct.id = act.categoria_tecido_id AND ct.tenant_id = a.tenant_id
               WHERE act.artigo_id = a.id) END AS categorias,
           CASE WHEN v_tem_subs THEN
             (SELECT string_agg(DISTINCT st.nome::text, ' | ' ORDER BY st.nome::text)
                FROM public.artigo_categorias_tecido act
                JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = a.tenant_id
               WHERE act.artigo_id = a.id) END AS subcategorias
      FROM unnest(v_ids) WITH ORDINALITY AS u(id, n)
      JOIN public.artigos a ON a.id = u.id AND a.tenant_id = _tenant
      LEFT JOIN public.empresas e ON e.id = a.empresa_id AND e.tenant_id = a.tenant_id
      LEFT JOIN public.representantes rp ON rp.id = a.representante_id AND rp.tenant_id = a.tenant_id
      LEFT JOIN public.meses me ON me.id = a.mes_id AND me.tenant_id = a.tenant_id
      LEFT JOIN public.anos an ON an.id = a.ano_id AND an.tenant_id = a.tenant_id
     ORDER BY u.n
  LOOP
    -- linha do PAI: os campos pedidos (cor_base/cor_apelido/codigo_variante so existem nas linhas de variante)
    v_pai := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      v_val := CASE c
        WHEN 'nome' THEN to_jsonb(nullif(btrim(coalesce(r.nome, '')), ''))
        WHEN 'unidade' THEN to_jsonb(nullif(btrim(coalesce(r.unidade, '')), ''))
        WHEN 'composicao' THEN to_jsonb(nullif(btrim(coalesce(r.composicao, '')), ''))
        WHEN 'rendimento' THEN to_jsonb(public._integracao_num(r.rendimento, NULL)::numeric)
        WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(r.ncm, '')), ''))
        WHEN 'preco' THEN to_jsonb(public._integracao_num(r.preco, 2)::numeric)
        WHEN 'preco_por_metro' THEN to_jsonb(public._integracao_num(r.preco_por_metro, 2)::numeric)
        WHEN 'largura' THEN to_jsonb(public._integracao_num(r.largura_estimada, NULL)::numeric)
        WHEN 'fornecedor' THEN to_jsonb(r.fornecedor)
        WHEN 'mes' THEN to_jsonb(nullif(btrim(coalesce(r.mes, '')), ''))
        WHEN 'ano' THEN to_jsonb(nullif(btrim(coalesce(r.ano, '')), ''))
        WHEN 'categorias' THEN to_jsonb(nullif(btrim(coalesce(r.categorias, '')), ''))
        WHEN 'subcategoria_tecido' THEN to_jsonb(nullif(btrim(coalesce(r.subcategorias, '')), ''))
        ELSE NULL  -- cor_base / cor_apelido / codigo_variante: so nas linhas de variante
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;

    IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
    IF v_n2 THEN
      v_l2 := v_l2 || v_pai;
      -- filhas: 1 linha por variante (cor base + apelido) do tecido, da loja
      FOR s IN
        SELECT co.nome::text AS cor_nome, ap.nome::text AS apelido_nome, vt.codigo_variante::text AS codigo
          FROM public.variantes_tecido vt
          LEFT JOIN public.cores co ON co.id = vt.cor_id AND co.tenant_id = _tenant
          LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id AND ap.tenant_id = _tenant
         WHERE vt.artigo_id = r.id AND vt.tenant_id = _tenant
         ORDER BY co.nome NULLS LAST, ap.nome NULLS LAST, vt.created_at, vt.id
      LOOP
        v_fil := v_pai;
        IF v_tem_cor THEN v_fil := v_fil || jsonb_build_object('cor_base', coalesce(to_jsonb(nullif(btrim(coalesce(s.cor_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_apelido THEN v_fil := v_fil || jsonb_build_object('cor_apelido', coalesce(to_jsonb(nullif(btrim(coalesce(s.apelido_nome, '')), '')), 'null'::jsonb)); END IF;
        IF v_tem_cod THEN v_fil := v_fil || jsonb_build_object('codigo_variante', coalesce(to_jsonb(nullif(btrim(coalesce(s.codigo, '')), '')), 'null'::jsonb)); END IF;
        v_l2 := v_l2 || v_fil;
      END LOOP;
    END IF;
  END LOOP;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos), 'total', v_total, 'niveis', v_niv);
END
$function$
;

REVOKE EXECUTE ON FUNCTION public._exportar_tecidos_core(uuid,text,text[],text[],integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_tecidos_core(uuid,text,text[],text[],integer) TO service_role;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'::regprocedure)) <> 'c924f282a9d67caa796c8b5c3c06720d' THEN
    RAISE EXCEPTION 'export_tecido_colunas_down: md5 do _core inesperado depois do CREATE OR REPLACE' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid = 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)'::regprocedure AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
    RAISE EXCEPTION 'export_tecido_colunas_down: o _core esta executavel por anon/authenticated/PUBLIC' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('service_role', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'export_tecido_colunas_down: service_role perdeu o EXECUTE do _core' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_exportar_tecidos_core') <> 1 THEN
    RAISE EXCEPTION 'export_tecido_colunas_down: sobrecarga residual de _exportar_tecidos_core' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
