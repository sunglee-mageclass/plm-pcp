-- Deploy C Item 1 (2/2): parte `fornecedor` no Formato do SKU e todos os consumidores SQL do motor de SKU.
--   (1) `_sku_config_normaliza(jsonb)`: aceita `'fornecedor'` em `partes` alem de `ref`, `cor_base`, `cor_apelido`, `tamanho`.
--   (2) `_sku_resolver(..., _fornecedor jsonb DEFAULT NULL::jsonb)`: troca assinatura 7 args -> 8 args com DEFAULT NULL (chamadas
--       de 7 args seguem funcionando sem ambiguidade). Quando `fornecedor` esta em `partes`: fornecedor ausente ou sem `sigla`
--       entra em `faltas` (bloqueia a linha, `sku = NULL`, ordem cor_base -> tamanho -> fornecedor).
--   (3) `_sku_fornecedor_modelo(_modelo_id uuid)` (NOVA, STABLE SECURITY DEFINER, EXECUTE revogado dos 3): fonte unica do
--       fornecedor do produto: interno = Tecido 1 (`modelo_tecidos` tipo='tecido' numero=1 -> `artigos.empresa_id` -> `empresas`);
--       revenda = `produtos_acabados.empresa_id`; importado = `produtos_importados.empresa_id`.
--   (4) Consumidores atualizados para passar `_sku_fornecedor_modelo(...)` (so quando `partes ? 'fornecedor'`):
--       `_skus_calc_ref_tipo` (alimenta matriz/previa/aplicar/regerar loja), `_exportar_produtos_core` (nivel 2 "Ate cor"),
--       `_exportar_armario_core` (`sku_pai`) e `_integracao_retrato_core` (pai por cor).
-- ============================== TRAVA / HORARIO ==============================
-- SO CATALOGO (CREATE OR REPLACE / DROP FUNCTION): zero trava de tabela de negocio, qualquer hora.
-- Requer `20261231800000_empresas_sigla_sku.sql` aplicada antes (coluna `empresas.sigla_sku`). Idempotente.
-- Volta: `supabase/rollback/20261231810000_sku_parte_fornecedor_down.sql` (antes do `_down` da 800000; recusa enquanto alguma
-- loja usar `fornecedor` em `tenant_config.sku_config->'partes'`).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';

DO $guarda$
DECLARE
  r record;
  v text;
  o7 regprocedure := to_regprocedure('public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)');
  o8 regprocedure := to_regprocedure('public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb,jsonb)');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'sigla_sku'
                    AND data_type = 'text') THEN
    RAISE EXCEPTION 'sku_forn810_dep: aplique 20261231800000_empresas_sigla_sku antes (empresas.sigla_sku ausente)' USING ERRCODE = 'P0001';
  END IF;

  IF o7 IS NOT NULL AND o8 IS NOT NULL THEN
    RAISE EXCEPTION 'sku_forn810_dep: existem 2 overloads de _sku_resolver' USING ERRCODE = 'P0001';
  ELSIF o7 IS NOT NULL THEN
    v := md5(pg_get_functiondef(o7));
    IF v <> '390596838baf5a8855bb44a5146246a7' THEN
      RAISE EXCEPTION 'sku_forn810_dep: _sku_resolver (7 args) com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  ELSIF o8 IS NOT NULL THEN
    v := md5(pg_get_functiondef(o8));
    IF v <> 'c10de08aeecb1cf58419463c8ae941fe' THEN
      RAISE EXCEPTION 'sku_forn810_dep: _sku_resolver (8 args) com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'sku_forn810_dep: _sku_resolver ausente' USING ERRCODE = 'P0001';
  END IF;

  IF to_regprocedure('public._sku_fornecedor_modelo(uuid)') IS NOT NULL THEN
    v := md5(pg_get_functiondef(to_regprocedure('public._sku_fornecedor_modelo(uuid)')));
    IF v <> 'ff66c95e72c89a73eb6c0c0226eeb06e' THEN
      RAISE EXCEPTION 'sku_forn810_dep: _sku_fornecedor_modelo com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  END IF;

  FOR r IN SELECT * FROM (VALUES
      ('public._sku_config_normaliza(jsonb)', '718520f22f4e6b23e0794657176c5449', '4668ac6e40fd83e7e70f85534d225215'),
      ('public._skus_calc_ref_tipo(uuid,text,text)', 'ff2e575909f83fc0355fe20a049fd906', '6cf883691276d3689194f6feb8a4a5be'),
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', '7f0f4c48aefd69d9f6420fd5bf391bd1', 'ae3ee37205dd6dd3d90b5aefc02a3bf0'),
      ('public._exportar_armario_core(uuid,uuid)', '6ed39d67465c1dd793a42ac3b34ab7ca', '536dfad8db1e8a5329b447f218e43d31'),
      ('public._integracao_retrato_core(uuid,text[],jsonb)', '73cc7ed78c9d31b691cda8d46c58281b', '451368f5fe44e82d06751ff8f59ad78f')
    ) AS x(sig, antes, depois) LOOP
    IF to_regprocedure(r.sig) IS NULL THEN
      RAISE EXCEPTION 'sku_forn810_dep: % ausente', r.sig USING ERRCODE = 'P0001';
    END IF;
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v NOT IN (r.antes, r.depois) THEN
      RAISE EXCEPTION 'sku_forn810_dep: % com texto desconhecido (md5 %)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._sku_config_normaliza(_c jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_partes jsonb;
  v_seps jsonb;
  v_out_partes jsonb := '[]'::jsonb;
  v_out_seps jsonb := '{}'::jsonb;
  v_p jsonb;
  v_t text;
  v_prev text := NULL;
  v_sep jsonb;
  v_s text;
  v_cor text;
BEGIN
  IF _c IS NULL OR jsonb_typeof(_c) = 'null' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(_c) <> 'object' THEN
    RAISE EXCEPTION 'Formato do SKU inválido.' USING ERRCODE = 'P0001';
  END IF;
  v_partes := _c -> 'partes';
  IF v_partes IS NULL OR jsonb_typeof(v_partes) = 'null' THEN
    v_partes := '[]'::jsonb;
  ELSIF jsonb_typeof(v_partes) <> 'array' THEN
    RAISE EXCEPTION 'Formato do SKU inválido: partes.' USING ERRCODE = 'P0001';
  END IF;
  FOR v_p IN SELECT e.value FROM jsonb_array_elements(v_partes) WITH ORDINALITY AS e(value, n) ORDER BY e.n LOOP
    IF jsonb_typeof(v_p) <> 'string' OR (v_p #>> '{}') NOT IN ('ref', 'cor_base', 'cor_apelido', 'tamanho', 'fornecedor') THEN
      RAISE EXCEPTION 'Parte do SKU desconhecida: %.', v_p::text USING ERRCODE = 'P0001';
    END IF;
    IF v_out_partes @> jsonb_build_array(v_p) THEN
      RAISE EXCEPTION 'Parte do SKU repetida: %.', v_p #>> '{}' USING ERRCODE = 'P0001';
    END IF;
    v_out_partes := v_out_partes || jsonb_build_array(v_p);
  END LOOP;
  -- Cor no nome da sublinha (Integração, P-126): 'cor_base' | 'cor_apelido'; ausente/null = fora da saída. Checada DEPOIS
  -- das partes (a ordem dos erros de antes fica igual). Sem partes, a chave SOZINHA fica guardada (loja sem Formato do SKU:
  -- {"partes": [], "separadores": {}, "cor_no_nome": x} — os leitores do SKU tratam partes [] como sem formato).
  IF _c -> 'cor_no_nome' IS NOT NULL AND jsonb_typeof(_c -> 'cor_no_nome') <> 'null' THEN
    IF jsonb_typeof(_c -> 'cor_no_nome') <> 'string' OR (_c ->> 'cor_no_nome') NOT IN ('cor_base', 'cor_apelido') THEN
      RAISE EXCEPTION 'Cor no nome da sublinha inválida (use cor_base ou cor_apelido).' USING ERRCODE = 'P0001';
    END IF;
    v_cor := _c ->> 'cor_no_nome';
  END IF;
  IF jsonb_array_length(v_out_partes) = 0 THEN
    IF v_cor IS NULL THEN
      RETURN NULL;
    END IF;
    RETURN jsonb_build_object('partes', '[]'::jsonb, 'separadores', '{}'::jsonb, 'cor_no_nome', v_cor);
  END IF;
  v_seps := _c -> 'separadores';
  IF v_seps IS NULL OR jsonb_typeof(v_seps) = 'null' THEN
    v_seps := '{}'::jsonb;
  ELSIF jsonb_typeof(v_seps) <> 'object' THEN
    RAISE EXCEPTION 'Formato do SKU inválido: separadores.' USING ERRCODE = 'P0001';
  END IF;
  FOR v_t IN SELECT e.value FROM jsonb_array_elements_text(v_out_partes) WITH ORDINALITY AS e(value, n) ORDER BY e.n LOOP
    IF v_prev IS NOT NULL THEN
      v_sep := v_seps -> (v_prev || '|' || v_t);
      IF v_sep IS NOT NULL AND jsonb_typeof(v_sep) <> 'null' THEN
        IF jsonb_typeof(v_sep) <> 'string' THEN
          RAISE EXCEPTION 'Separador do SKU inválido.' USING ERRCODE = 'P0001';
        END IF;
        v_s := v_sep #>> '{}';
        IF v_s !~ '^[-._/]*$' THEN
          RAISE EXCEPTION 'Separador do SKU: use só - . _ /.' USING ERRCODE = 'P0001';
        END IF;
        IF char_length(v_s) > 3 THEN
          RAISE EXCEPTION 'Separador do SKU: no máximo 3 caracteres.' USING ERRCODE = 'P0001';
        END IF;
        IF v_s <> '' THEN
          v_out_seps := v_out_seps || jsonb_build_object(v_prev || '|' || v_t, v_s);
        END IF;
      END IF;
    END IF;
    v_prev := v_t;
  END LOOP;
  -- F3.6 (dono 25/set): sem padrão da loja p/ o "Tamanho em" — a chave legada tamanho_padrao é IGNORADA (sem erro).
  RETURN jsonb_build_object('partes', v_out_partes, 'separadores', v_out_seps)
    || CASE WHEN v_cor IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('cor_no_nome', v_cor) END;
END
$function$;

DROP FUNCTION IF EXISTS public._sku_resolver(jsonb, text, jsonb, jsonb, text, text, jsonb);

CREATE OR REPLACE FUNCTION public._sku_resolver(_cfg jsonb, _ref text, _cor jsonb, _apelido jsonb, _tamanho_key text, _tipo text, _tsku jsonb, _fornecedor jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  v_usa jsonb;
  v_val jsonb := '{}'::jsonb;
  v_faltas jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_sig_apelido text;
  v_sig_base text;
  v_lado text;
  v_sig text;
  v_sku text;
BEGIN
  IF _cfg IS NULL THEN
    RETURN jsonb_build_object('sku', NULL::text, 'faltas', '[]'::jsonb, 'avisos', '[]'::jsonb);
  END IF;
  v_usa := coalesce(_cfg -> 'partes', '[]'::jsonb);
  IF v_usa ? 'ref' THEN
    v_val := v_val || jsonb_build_object('ref', public._sku_norm_ref(_ref));
  END IF;
  IF _apelido IS NOT NULL AND jsonb_typeof(_apelido) <> 'null' THEN
    v_sig_apelido := nullif(_apelido ->> 'sigla', '');
    IF v_usa ? 'cor_apelido' AND v_sig_apelido IS NULL THEN
      v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('atributo', 'cor_apelido', 'id', _apelido -> 'id', 'nome', _apelido -> 'nome'));
    END IF;
  END IF;
  -- A cor base é exigida se o Formato tem cor_base — ou se tem cor_apelido e o apelido não entra (D4).
  IF v_usa ? 'cor_base' OR (v_usa ? 'cor_apelido' AND v_sig_apelido IS NULL) THEN
    IF _cor IS NULL OR jsonb_typeof(_cor) = 'null' THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('atributo', 'cor_base', 'id', NULL::text, 'nome', NULL::text));
    ELSIF coalesce(_cor ->> 'sigla', '') = '' THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('atributo', 'cor_base', 'id', _cor -> 'id', 'nome', _cor -> 'nome'));
    ELSE
      v_sig_base := _cor ->> 'sigla';
    END IF;
  END IF;
  IF v_usa ? 'cor_base' AND v_sig_base IS NOT NULL THEN
    v_val := v_val || jsonb_build_object('cor_base', v_sig_base);
  END IF;
  IF v_usa ? 'cor_apelido' THEN
    IF v_sig_apelido IS NOT NULL THEN
      v_val := v_val || jsonb_build_object('cor_apelido', v_sig_apelido);
    ELSIF NOT (v_usa ? 'cor_base') AND v_sig_base IS NOT NULL THEN
      v_val := v_val || jsonb_build_object('cor_apelido', v_sig_base);  -- só cor_apelido no Formato: a cor base no lugar
    END IF;
  END IF;
  IF v_usa ? 'tamanho' THEN
    v_lado := public._sku_tamanho_lado(_tamanho_key, _tipo);
    v_sig := CASE
               WHEN v_lado IS NULL OR _tsku IS NULL OR jsonb_typeof(_tsku) <> 'object' THEN NULL
               ELSE nullif(_tsku ->> v_lado, '')
             END;
    IF v_sig IS NOT NULL THEN
      v_val := v_val || jsonb_build_object('tamanho', v_sig);
    ELSIF v_lado IS NOT NULL AND v_lado <> 'UN' THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('atributo', 'tamanho', 'id', NULL::text, 'nome', v_lado));
    END IF;
  END IF;
  IF v_usa ? 'fornecedor' THEN
    IF _fornecedor IS NULL OR jsonb_typeof(_fornecedor) = 'null' THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('atributo', 'fornecedor', 'id', NULL::text, 'nome', NULL::text));
    ELSIF coalesce(_fornecedor ->> 'sigla', '') = '' THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('atributo', 'fornecedor', 'id', _fornecedor -> 'id', 'nome', _fornecedor -> 'nome'));
    ELSE
      v_val := v_val || jsonb_build_object('fornecedor', _fornecedor ->> 'sigla');
    END IF;
  END IF;
  IF jsonb_array_length(v_faltas) > 0 THEN
    RETURN jsonb_build_object('sku', NULL::text, 'faltas', v_faltas, 'avisos', v_avisos);
  END IF;
  v_sku := public._sku_montar(_cfg, v_val);
  RETURN jsonb_build_object('sku', nullif(v_sku, ''), 'faltas', v_faltas, 'avisos', v_avisos);
END
$function$;

CREATE OR REPLACE FUNCTION public._sku_fornecedor_modelo(_modelo_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN e.id IS NULL THEN NULL
              ELSE jsonb_build_object('id', e.id, 'nome', e.nome_fantasia, 'sigla', e.sigla_sku)
         END
    FROM public.modelos m
    LEFT JOIN LATERAL (
      SELECT e2.id, e2.nome_fantasia, e2.sigla_sku
        FROM public.modelo_tecidos mt
        JOIN public.artigos ar ON ar.id = mt.artigo_id AND ar.tenant_id = m.tenant_id
        JOIN public.empresas e2 ON e2.id = ar.empresa_id AND e2.tenant_id = m.tenant_id
       WHERE coalesce(m.origem, 'interno') = 'interno'
         AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
       ORDER BY mt.id
       LIMIT 1
    ) ei ON true
    LEFT JOIN LATERAL (
      SELECT e2.id, e2.nome_fantasia, e2.sigla_sku
        FROM public.produtos_acabados pa
        JOIN public.empresas e2 ON e2.id = pa.empresa_id AND e2.tenant_id = m.tenant_id
       WHERE coalesce(m.origem, 'interno') = 'revenda'
         AND pa.modelo_id = m.id AND pa.tenant_id = m.tenant_id
       ORDER BY pa.id
       LIMIT 1
    ) er ON true
    LEFT JOIN LATERAL (
      SELECT e2.id, e2.nome_fantasia, e2.sigla_sku
        FROM public.produtos_importados pi
        JOIN public.empresas e2 ON e2.id = pi.empresa_id AND e2.tenant_id = m.tenant_id
       WHERE coalesce(m.origem, 'interno') = 'importado'
         AND pi.modelo_id = m.id AND pi.tenant_id = m.tenant_id
       ORDER BY pi.id
       LIMIT 1
    ) ep ON true
    LEFT JOIN LATERAL (
      SELECT coalesce(ei.id, er.id, ep.id) AS id,
             coalesce(ei.nome_fantasia, er.nome_fantasia, ep.nome_fantasia) AS nome_fantasia,
             coalesce(ei.sigla_sku, er.sigla_sku, ep.sigla_sku) AS sigla_sku
    ) e ON true
   WHERE m.id = _modelo_id
$function$;

CREATE OR REPLACE FUNCTION public._skus_calc_ref_tipo(_modelo_id uuid, _ref text, _tipo text)
 RETURNS TABLE(variante_key uuid, variante_ordem integer, cor_nome text, apelido_nome text, tamanho_key text, tamanho_ordem integer, sku text, faltas jsonb, avisos jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH m AS (
    SELECT mo.id AS mid,
           _ref AS mref,  -- SKU em prévia: a REF por parâmetro (a do rascunho na prévia; a SALVA, lida sob a trava, na gravação)
           coalesce(mo.origem, 'interno') AS morigem,
           -- F3.6 (dono 25/set): SÓ o "Tamanho em" do card, sem padrão da loja. NULL (sem escolha) nunca vira SKU
           -- gravado: o core devolve 'sem_tamanho' e a geração não roda (_sku_tamanho_lado(_, NULL) cairia na letra).
           _tipo AS mtipo,  -- SKU em prévia: o "Tamanho em" por parâmetro (idem)
           tc.sku_config AS mcfg,
           tc.tamanhos_sku AS mtsku,
           CASE WHEN jsonb_typeof(tc.tamanhos_grade) = 'array' THEN tc.tamanhos_grade ELSE '[]'::jsonb END AS mgrade,
           CASE WHEN coalesce(tc.sku_config -> 'partes', '[]'::jsonb) ? 'fornecedor' THEN public._sku_fornecedor_modelo(mo.id) ELSE NULL END AS mforn
      FROM public.modelos mo
      LEFT JOIN public.tenant_config tc ON tc.tenant_id = mo.tenant_id
     WHERE mo.id = _modelo_id
  ),
  va AS (
    SELECT public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem,
           vt.cor_id AS vcor, vt.cor_apelido_id AS vapelido
      FROM m
      JOIN public.modelo_tecidos mt ON mt.modelo_id = m.mid AND mt.tipo = 'tecido' AND mt.numero = 1
      JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
      JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
     WHERE m.morigem = 'interno'
    UNION ALL
    SELECT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem, pv.cor_id, pv.cor_apelido_id
      FROM m
      JOIN public.produtos_acabados pa ON pa.modelo_id = m.mid
      JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
     WHERE m.morigem = 'revenda'
    UNION ALL
    SELECT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem, iv.cor_id, iv.cor_apelido_id
      FROM m
      JOIN public.produtos_importados pi ON pi.modelo_id = m.mid
      JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
     WHERE m.morigem = 'importado'
  ),
  vs AS (
    SELECT DISTINCT ON (va.vkey) va.vkey, va.vordem, va.vcor, va.vapelido
      FROM va
     ORDER BY va.vkey, va.vordem
  ),
  tam AS (
    SELECT va.vkey AS tvkey, e.key AS tkey
      FROM va
      JOIN public.modelo_grades g ON g.modelo_id = _modelo_id AND g.variante_numero = va.vordem
      CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(g.grades) = 'object' THEN g.grades ELSE '{}'::jsonb END) AS e
     GROUP BY va.vkey, e.key
    HAVING sum(CASE
                 WHEN jsonb_typeof(e.value) = 'number' THEN (e.value #>> '{}')::numeric
                 WHEN jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$'
                   THEN btrim(e.value #>> '{}')::numeric
                 ELSE 0
               END) > 0
  )
  SELECT vs.vkey,
         vs.vordem,
         c.nome::text,
         a.nome::text,
         tam.tkey,
         coalesce((SELECT o.n::integer
                     FROM jsonb_array_elements_text(m.mgrade) WITH ORDINALITY AS o(t, n)
                    WHERE o.t = tam.tkey
                    ORDER BY o.n
                    LIMIT 1), 9999),
         r.res ->> 'sku',
         r.res -> 'faltas',
         r.res -> 'avisos'
    FROM m
    JOIN vs ON true
    JOIN tam ON tam.tvkey = vs.vkey
    LEFT JOIN public.cores c ON c.id = vs.vcor
    LEFT JOIN public.cores_apelido a ON a.id = vs.vapelido
    CROSS JOIN LATERAL (
      SELECT public._sku_resolver(
               m.mcfg,
               m.mref,
               CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id', c.id, 'nome', c.nome, 'sigla', c.sigla_sku) END,
               CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object('id', a.id, 'nome', a.nome, 'sigla', a.sigla_sku) END,
               tam.tkey,
               m.mtipo,
               m.mtsku,
               m.mforn) AS res
    ) AS r;
END
$function$;

CREATE OR REPLACE FUNCTION public._exportar_produtos_core(_tenant uuid, _colecao text, _subcolecao text, _campos text[], _niveis text[], _limite integer, _offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_catalogo constant text[] := ARRAY['nome', 'ref_sku', 'preco_anterior', 'preco_venda', 'preco_atacado', 'preco_custo',
    'peso', 'ncm', 'titulo', 'descricao', 'keywords', 'metatag', 'comprimento', 'largura', 'altura', 'foto', 'colecao',
    'categoria_tecido', 'linha', 'subcolecao', 'origem', 'grupo', 'categoria', 'subcategoria1', 'subcategoria2',
    'cor_base', 'cor_apelido', 'tamanho',
    'versao',
    -- campos de FLUXO (16 chaves; cada uma com WHEN proprio no CASE do pai) - NAO remover este marcador: a guarda da migration o usa
    'servicos', 'servicos_fornecedores', 'servicos_status', 'servico_status_geral', 'servicos_total', 'status_kanban', 'lancado', 'lancamento', 'status_cq',
    'direcionamento', 'data_desenho_tecnico', 'data_piloto', 'data_aprovacao', 'data_lancamento', 'custo_previsto', 'custo_real', 'mao_obra_total',
    -- 1 linha por servico (NAO remover: guarda da migration) - 4 chaves de servico (WHEN no CASE do pai)
    'servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status',
    -- 2 CAMPOS-MESTRE de grade (NAO sao coluna: expandem em gplan__<tam>/greal__<tam> no nivel cor) - NAO remover: a guarda da migration o usa
    -- grade: colunas dinamicas gplan__/greal__ (nivel cor)
    -- grade total no SKU (soma das cores por tamanho) - NAO remover: a guarda da migration o usa
    'grade_qtd_planejada', 'grade_qtd_real',
    -- tecido + shooting POR COR (Task 3) - NAO remover: a guarda da migration o usa
    'tecido', 'shooting_status', 'shooting_data',
    -- status do planejamento com o nome da tela, lacrado Sim ou Nao e molde: escalares do produto (niveis 1 e 2)
    'status_planejamento', 'lacrado', 'molde'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_col text := nullif(btrim(coalesce(_colecao, '')), '');
  v_sub text := nullif(_subcolecao, '');
  v_n1 boolean;
  v_n2 boolean;
  v_n3 boolean;
  v_total integer;
  v_ids uuid[];
  v_custos jsonb := '{}'::jsonb;
  v_kw text;
  v_prefixo text;
  v_precisa_auto boolean;
  v_precisa_extras boolean;
  v_tem_cor boolean;
  v_tem_apelido boolean;
  v_tem_tam boolean;
  v_tem_ref boolean;
  r record;
  s record;
  c text;
  v_val jsonb;
  v_pai jsonb;
  v_meta jsonb;
  v_fil jsonb;
  v_c jsonb;
  v_custo numeric;
  v_titulo_auto text;
  v_preco_auto numeric;
  v_extras jsonb;
  v_tipo text;
  v_tam text;
  v_var_atual uuid;
  v_cfg jsonb;
  v_cfg2 jsonb;
  v_partes text[];
  v_pos integer;
  v_sep jsonb;
  v_sep_dep text;
  v_skus_cor jsonb;
  v_fil2 jsonb;
  v_l1 jsonb[] := '{}'::jsonb[];
  v_l2 jsonb[] := '{}'::jsonb[];
  v_l3 jsonb[] := '{}'::jsonb[];
  v_niv jsonb := '{}'::jsonb;
  v_pode_custo boolean;
  -- buffers/pre-cargas dos campos de fluxo (usados pelas Tasks 2-5; declarados aqui para nao reeditar o DECLARE)
  v_servicos jsonb := '{}'::jsonb;
  v_mo jsonb := '{}'::jsonb;
  v_sv jsonb;
  v_fl jsonb;
  v_fluxo jsonb := '{}'::jsonb;
  -- expansao 1 linha por servico (Task 2 preenche; declarados aqui para nao reeditar o DECLARE)
  v_servico_linhas jsonb := '{}'::jsonb;
  v_svl jsonb;
  v_lin jsonb;
  v_srow jsonb;
  -- grade como colunas (nivel cor): flags dos 2 mestres, tamanhos da loja (na ordem), colunas dinamicas e pre-cargas por produto
  v_tem_gplan boolean;
  v_tem_greal boolean;
  v_grade_on boolean := false;
  v_tamanhos jsonb;
  v_tams text[] := '{}'::text[];
  v_gcols text[] := '{}'::text[];
  v_gt text;
  v_gp jsonb;
  v_gr jsonb;
  v_gcad uuid;
  v_gx jsonb;
  v_gq numeric;
  v_grade_sku jsonb;
  -- shooting_status / shooting_data (por variante, nivel cor): pre-carga {modelo_id: {cq_id, sv}} e o do modelo corrente
  v_shoot jsonb := '{}'::jsonb;
  v_sh jsonb;
  v_shsv jsonb;
  v_shx jsonb;
  v_shdata text;
BEGIN
  IF _tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;

  -- custo so para quem pode ver custos (mesmo portao do resto do app); o _core roda como DEFINER, entao a decisao vem do JWT do chamador
  v_pode_custo := public._pode_ver_custos();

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

  -- os 2 mestres de grade NAO sao coluna: viram flags e saem de v_campos (nao entram em 'colunas' nem no CASE do pai)
  v_tem_gplan := 'grade_qtd_planejada' = ANY (v_campos);
  v_tem_greal := 'grade_qtd_real' = ANY (v_campos);
  v_campos := array_remove(array_remove(v_campos, 'grade_qtd_planejada'), 'grade_qtd_real');

  -- niveis: '1' | '2' | '3'
  IF _niveis IS NULL OR cardinality(_niveis) = 0 THEN
    RAISE EXCEPTION 'exportar_niveis_vazio' USING ERRCODE = 'P0001';
  END IF;
  SELECT x INTO v_ruim FROM unnest(_niveis) AS u(x) WHERE x IS NULL OR x NOT IN ('1', '2', '3') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'exportar_nivel_invalido: %', coalesce(v_ruim, 'null') USING ERRCODE = 'P0001';
  END IF;
  v_niveis := ARRAY(SELECT DISTINCT u.x FROM unnest(_niveis) AS u(x) ORDER BY 1);
  v_n1 := '1' = ANY (v_niveis);
  v_n2 := '2' = ANY (v_niveis);
  v_n3 := '3' = ANY (v_niveis);

  IF _limite IS NOT NULL AND _limite < 1 THEN
    RAISE EXCEPTION 'exportar_limite_invalido' USING ERRCODE = 'P0001';
  END IF;

  -- RECORTE: todos os modelos da loja (as 3 origens), reprovados INCLUIDOS; colecao = nome do OTB senao o texto livre.
  SELECT count(*) INTO v_total
    FROM public.modelos m
    LEFT JOIN public.colecoes co ON co.id = m.colecao_id AND co.tenant_id = m.tenant_id
   WHERE m.tenant_id = _tenant
     AND (v_col IS NULL
          OR coalesce(co.nome::text, nullif(btrim(coalesce(m.colecao::text, '')), '')) = v_col
          OR m.colecao_id::text = lower(v_col))
     AND (v_sub IS NULL OR m.subcolecao = v_sub);

  v_ids := ARRAY(
    SELECT m.id
      FROM public.modelos m
      LEFT JOIN public.colecoes co ON co.id = m.colecao_id AND co.tenant_id = m.tenant_id
     WHERE m.tenant_id = _tenant
       AND (v_col IS NULL
            OR coalesce(co.nome::text, nullif(btrim(coalesce(m.colecao::text, '')), '')) = v_col
            OR m.colecao_id::text = lower(v_col))
       AND (v_sub IS NULL OR m.subcolecao = v_sub)
     ORDER BY m.nome, m.id
     LIMIT _limite
    OFFSET coalesce(_offset, 0));

  v_tem_ref := 'ref_sku' = ANY (v_campos);
  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_tam := 'tamanho' = ANY (v_campos);
  v_precisa_auto := v_campos && ARRAY['titulo', 'preco_anterior']::text[];
  v_precisa_extras := v_campos && ARRAY['colecao', 'categoria_tecido', 'linha', 'tecido']::text[];

  -- GRADE COMO COLUNAS: nos niveis SKU (v_n1: soma das cores) e cor (v_n2: por variante), com algum mestre. Tamanhos = tenant_config.tamanhos_grade NA ORDEM (sem repetir). Emite-se a coluna
  -- de TODO tamanho da loja (conjunto estavel entre paginas do _offset), vazia onde o produto nao tem; 'colunas' lista a expansao DEPOIS das normais,
  -- na ordem tamanho x [planejada, real]. Sem nivel SKU nem cor: nenhuma coluna de grade (o front avisa).
  IF (v_n1 OR v_n2) AND (v_tem_gplan OR v_tem_greal) THEN
    SELECT coalesce(tc.tamanhos_grade, '[]'::jsonb) INTO v_tamanhos FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;
    IF jsonb_typeof(v_tamanhos) = 'array' THEN
      v_tams := ARRAY(SELECT d.x FROM (SELECT DISTINCT ON (e.value) e.value AS x, e.n FROM jsonb_array_elements_text(v_tamanhos) WITH ORDINALITY AS e(value, n)
                                        ORDER BY e.value, e.n) d ORDER BY d.n);
    END IF;
    IF cardinality(v_tams) > 0 THEN
      v_grade_on := true;
      FOREACH v_gt IN ARRAY v_tams LOOP
        IF v_tem_gplan THEN v_gcols := v_gcols || ('gplan__' || v_gt); END IF;
        IF v_tem_greal THEN v_gcols := v_gcols || ('greal__' || v_gt); END IF;
      END LOOP;
    END IF;
  END IF;

  IF 'keywords' = ANY (v_campos) THEN
    SELECT tc.keywords INTO v_kw FROM public.tenant_config tc WHERE tc.tenant_id = _tenant;
  END IF;
  v_prefixo := _tenant::text || '/';

  -- SKU ate a cor (nivel 2): o formato da loja SEM a parte 'tamanho' (UMA leitura; o mesmo para todos os produtos)
  IF v_n2 AND v_tem_ref THEN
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
  END IF;

  -- custo: UMA chamada para todos os produtos do recorte (so com a coluna pedida); a mascara de permissao e aplicada nos WHEN de preco_custo/custo_previsto/custo_real
  IF v_campos && ARRAY['preco_custo', 'custo_previsto', 'custo_real']::text[] AND cardinality(v_ids) > 0 THEN
    v_custos := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
  END IF;

  -- SERVICOS (Task 2; alias 'sm' porque 's' e a variavel record do loop): UMA pre-carga em lote -> {modelo_id: {nomes, fornecedores, status_por, estado, total}} (so com alguma chave
  -- de servico pedida; 'mao_obra_total' tambem dispara para a Task 3 reaproveitar o total). Linha sem categoria = 'Geral (legado)'.
  IF v_campos && ARRAY['servicos', 'servicos_fornecedores', 'servicos_status', 'servico_status_geral', 'servicos_total', 'mao_obra_total']::text[]
     AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(x.modelo_id::text, x.obj), '{}'::jsonb) INTO v_servicos
      FROM (
        SELECT m.id AS modelo_id, jsonb_build_object(
          'nomes', (SELECT string_agg(coalesce(ct.nome, 'Geral (legado)'), '; ' ORDER BY coalesce(ct.nome, 'Geral (legado)'))
                      FROM public.modelo_servico_mo sm
                      LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
                     WHERE sm.modelo_id = m.id),
          'fornecedores', (SELECT string_agg(coalesce(ct.nome, 'Geral (legado)') || ': ' || coalesce(e.nome_fantasia, '—'), '; '
                                             ORDER BY coalesce(ct.nome, 'Geral (legado)'))
                             FROM public.modelo_servico_mo sm
                             LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
                             LEFT JOIN public.empresas e ON e.id = sm.empresa_id AND e.tenant_id = sm.tenant_id
                            WHERE sm.modelo_id = m.id),
          'status_por', (SELECT string_agg(coalesce(ct.nome, 'Geral (legado)') || ': ' ||
                                           CASE WHEN sm.aprovado IS TRUE THEN 'aprovado' WHEN sm.aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END,
                                           '; ' ORDER BY coalesce(ct.nome, 'Geral (legado)'))
                           FROM public.modelo_servico_mo sm
                           LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
                          WHERE sm.modelo_id = m.id),
          'estado', CASE
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id) THEN 'sem_servico'
              WHEN EXISTS (SELECT 1 FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id AND sm.aprovado = false) THEN 'reprovada'
              WHEN EXISTS (SELECT 1 FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id AND sm.aprovado IS NULL) THEN 'pendente'
              ELSE 'aprovada' END,
          'total', (SELECT sum(sm.valor) FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id),
          -- mao de obra = so os servicos APROVADOS (aprovado = true); servicos_total (acima) = todos
          'total_aprovado', (SELECT sum(sm.valor) FROM public.modelo_servico_mo sm WHERE sm.modelo_id = m.id AND sm.aprovado = true)
        ) AS obj
          FROM unnest(v_ids) AS u(id)
          JOIN public.modelos m ON m.id = u.id AND m.tenant_id = _tenant
      ) x;
  END IF;

  -- 1 LINHA POR SERVICO: pre-carga em lote -> {modelo_id: [{nome, fornecedor, valor, status}]} (so com alguma chave de servico pedida).
  -- Mesmos joins/rotulos de v_servicos ('Geral (legado)' sem categoria; fornecedor '—' sem empresa); ordem por nome do servico e sm.id.
  -- Modelo sem servico fica fora do mapa (jsonb_agg de zero linhas = null) -> 1 linha com servico_* null.
  IF v_campos && ARRAY['servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status']::text[]
     AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(x.modelo_id::text, x.arr) FILTER (WHERE x.arr IS NOT NULL), '{}'::jsonb) INTO v_servico_linhas
      FROM (
        SELECT m.id AS modelo_id, (
          SELECT jsonb_agg(jsonb_build_object(
                   'nome', coalesce(ct.nome, 'Geral (legado)'),
                   'fornecedor', coalesce(e.nome_fantasia, '—'),
                   'valor', sm.valor,
                   'status', CASE WHEN sm.aprovado IS TRUE THEN 'aprovado' WHEN sm.aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END
                 ) ORDER BY coalesce(ct.nome, 'Geral (legado)'), sm.id)
            FROM public.modelo_servico_mo sm
            LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
            LEFT JOIN public.empresas e ON e.id = sm.empresa_id AND e.tenant_id = sm.tenant_id
           WHERE sm.modelo_id = m.id
        ) AS arr
          FROM unnest(v_ids) AS u(id)
          JOIN public.modelos m ON m.id = u.id AND m.tenant_id = _tenant
      ) x;
  END IF;

  -- CQ + DIRECIONAMENTO (Task 5): UMA pre-carga em lote -> {modelo_id: {cq, dir}} a partir do cad do modelo (+ controle_qualidade).
  -- cad/controle_qualidade nao tem UNIQUE por modelo/cad: com mais de um, vale o cad MAIS RECENTE e o CQ mais recente (determinístico).
  -- Sem CQ gravado = 'pendente' nos dois lados; cad sem acabamento nao tem etapa Pos.
  IF v_campos && ARRAY['status_cq', 'direcionamento']::text[] AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(cd.modelo_id::text, jsonb_build_object(
             'cq', CASE WHEN cd.sem_acabamento THEN 'Pré: ' || coalesce(cd.status, 'pendente') || '; sem acabamento'
                        ELSE 'Pré: ' || coalesce(cd.status, 'pendente') || '; Pós: ' || coalesce(cd.status_pos, 'pendente') END,
             'dir', nullif(cd.direcionamento_status, ''))), '{}'::jsonb)
      INTO v_fluxo
      FROM (
        SELECT DISTINCT ON (cad.modelo_id) cad.modelo_id, cad.sem_acabamento, cad.direcionamento_status, cq.status, cq.status_pos
          FROM unnest(v_ids) AS u(id)
          JOIN public.cad cad ON cad.modelo_id = u.id AND cad.tenant_id = _tenant
          LEFT JOIN public.controle_qualidade cq ON cq.cad_id = cad.id
         ORDER BY cad.modelo_id, cad.created_at DESC NULLS LAST, cad.id DESC, cq.created_at DESC NULLS LAST, cq.id DESC
      ) cd;
  END IF;

  -- shooting_status / shooting_data (por variante, nivel cor): UMA pre-carga em lote -> {modelo_id: {cq_id, sv}} do CQ mais recente do cad mais recente
  -- (mesmo criterio de v_fluxo). sv = controle_qualidade.shooting_variantes (jsonb {"<variante_ordem>": {"foto": bool, "data": "yyyy-mm-dd"}}) = FONTE DA
  -- VERDADE do shooting por cor; sem CQ = fora do mapa.
  IF ('shooting_status' = ANY (v_campos) OR 'shooting_data' = ANY (v_campos)) AND cardinality(v_ids) > 0 THEN
    SELECT coalesce(jsonb_object_agg(cd.modelo_id::text, jsonb_build_object('cq_id', cd.cq_id, 'sv', coalesce(cd.sv, '{}'::jsonb))), '{}'::jsonb)
      INTO v_shoot
      FROM (
        SELECT DISTINCT ON (cad.modelo_id) cad.modelo_id, cq.id AS cq_id, cq.shooting_variantes AS sv
          FROM unnest(v_ids) AS u(id)
          JOIN public.cad cad ON cad.modelo_id = u.id AND cad.tenant_id = _tenant
          JOIN public.controle_qualidade cq ON cq.cad_id = cad.id
         ORDER BY cad.modelo_id, cad.created_at DESC NULLS LAST, cad.id DESC, cq.created_at DESC NULLS LAST, cq.id DESC
      ) cd;
  END IF;

  FOR r IN
    SELECT m AS mo,
           coalesce((SELECT ip.estado FROM public.integracao_produtos ip WHERE ip.modelo_id = m.id AND ip.tenant_id = m.tenant_id
                      ORDER BY ip.atualizado_em DESC NULLS LAST, ip.id LIMIT 1), 'nao_integravel')::text AS ie,
           gp.nome::text AS g_nome, cp.nome::text AS c_nome, s1.nome::text AS s1_nome, s2.nome::text AS s2_nome
      FROM unnest(v_ids) WITH ORDINALITY AS u(id, n)
      JOIN public.modelos m ON m.id = u.id AND m.tenant_id = _tenant
      LEFT JOIN public.categorias_produto cp ON cp.id = m.categoria_principal_id AND cp.tenant_id = m.tenant_id
      LEFT JOIN public.grupos_produto gp ON gp.id = cp.grupo_id AND gp.tenant_id = m.tenant_id
      LEFT JOIN public.subcategorias1_produto s1 ON s1.id = m.subcategoria1_id AND s1.tenant_id = m.tenant_id
      LEFT JOIN public.subcategorias2_produto s2 ON s2.id = m.subcategoria2_id AND s2.tenant_id = m.tenant_id
     ORDER BY u.n
  LOOP
    v_c := v_custos -> (r.mo).id::text;
    v_custo := CASE WHEN coalesce((v_c ->> 'confirmado')::boolean, false) THEN (v_c ->> 'real')::numeric
                    ELSE (v_c ->> 'previsto')::numeric END;
    v_sv := v_servicos -> (r.mo).id::text;
    v_svl := v_servico_linhas -> (r.mo).id::text;
    v_fl := v_fluxo -> (r.mo).id::text;
    v_sh := v_shoot -> (r.mo).id::text;
    v_shsv := CASE WHEN jsonb_typeof(v_sh -> 'sv') = 'object' THEN v_sh -> 'sv' ELSE '{}'::jsonb END;
    v_titulo_auto := NULL;
    v_preco_auto := NULL;
    IF v_precisa_auto THEN
      SELECT a.titulo_auto, a.preco_auto INTO v_titulo_auto, v_preco_auto FROM public._modelo_automaticos((r.mo).id) a;
    END IF;
    v_extras := CASE WHEN v_precisa_extras THEN public._integracao_extras((r.mo).id) ELSE NULL END;

    -- linha do PAI: os campos pedidos (cor/tamanho so existem nas linhas filhas)
    v_pai := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      v_val := CASE c
        WHEN 'nome' THEN to_jsonb(nullif(btrim((r.mo).nome::text), ''))
        WHEN 'ref_sku' THEN to_jsonb(nullif(btrim(coalesce((r.mo).ref::text, '')), ''))
        WHEN 'preco_anterior' THEN to_jsonb(public._integracao_num(coalesce((r.mo).preco_anterior, v_preco_auto), 2)::numeric)
        WHEN 'preco_venda' THEN to_jsonb(public._integracao_num((r.mo).preco_venda, 2)::numeric)
        WHEN 'preco_atacado' THEN to_jsonb(public._integracao_num((r.mo).preco_atacado, 2)::numeric)
        WHEN 'preco_custo' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num(v_custo, 2)::numeric) ELSE NULL END
        WHEN 'peso' THEN to_jsonb(public._integracao_num((r.mo).peso_kg, 3)::numeric)
        WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce((r.mo).ncm, '')), ''))
        WHEN 'titulo' THEN to_jsonb(coalesce(nullif(btrim(coalesce((r.mo).titulo_pagina, '')), ''), v_titulo_auto))
        WHEN 'descricao' THEN to_jsonb(nullif(btrim(coalesce((r.mo).descricao_produto, '')), ''))
        WHEN 'metatag' THEN to_jsonb(nullif(btrim(coalesce((r.mo).descricao_produto, '')), ''))
        WHEN 'keywords' THEN to_jsonb(coalesce(nullif(btrim(coalesce((r.mo).keywords, '')), ''), nullif(btrim(coalesce(v_kw, '')), ''))) -- keywords por produto (T2): efetivo POR PRODUTO (proprio, senao o padrao da loja)
        WHEN 'comprimento' THEN to_jsonb(public._integracao_num((r.mo).comprimento_cm, NULL)::numeric)
        WHEN 'largura' THEN to_jsonb(public._integracao_num((r.mo).largura_cm, NULL)::numeric)
        WHEN 'altura' THEN to_jsonb(public._integracao_num((r.mo).altura_cm, NULL)::numeric)
        WHEN 'foto' THEN to_jsonb(nullif(array_to_string(
          ARRAY(SELECT p.x FROM unnest(coalesce((r.mo).fotos_modelo, '{}'::text[])) WITH ORDINALITY AS p(x, n)
                 WHERE starts_with(p.x, v_prefixo) AND p.x !~ '(^|/)\.{1,2}(/|$)' ORDER BY p.n), ' | '), ''))
        WHEN 'colecao' THEN to_jsonb(v_extras ->> 'colecao')
        WHEN 'categoria_tecido' THEN to_jsonb(v_extras ->> 'categoria_tecido')
        WHEN 'tecido' THEN to_jsonb(v_extras ->> 'tecido')
        WHEN 'linha' THEN to_jsonb(v_extras ->> 'linha')
        WHEN 'subcolecao' THEN to_jsonb(nullif(btrim(coalesce((r.mo).subcolecao, '')), ''))
        WHEN 'origem' THEN to_jsonb(coalesce((r.mo).origem, 'interno'))
        WHEN 'versao' THEN to_jsonb((r.mo).versao)
        WHEN 'grupo' THEN to_jsonb(nullif(btrim(coalesce(r.g_nome, '')), ''))
        WHEN 'categoria' THEN to_jsonb(nullif(btrim(coalesce(r.c_nome, '')), ''))
        WHEN 'subcategoria1' THEN to_jsonb(nullif(btrim(coalesce(r.s1_nome, '')), ''))
        WHEN 'subcategoria2' THEN to_jsonb(nullif(btrim(coalesce(r.s2_nome, '')), ''))
        -- campos de fluxo: servicos/MO vem da pre-carga v_servicos; custo previsto/real de v_custos; CQ/direcionamento de v_fluxo
        WHEN 'servicos' THEN to_jsonb(nullif(v_sv ->> 'nomes', ''))
        WHEN 'servicos_fornecedores' THEN to_jsonb(nullif(v_sv ->> 'fornecedores', ''))
        WHEN 'servicos_status' THEN to_jsonb(nullif(v_sv ->> 'status_por', ''))
        WHEN 'servico_status_geral' THEN to_jsonb(coalesce(v_sv ->> 'estado', 'sem_servico'))
        WHEN 'servicos_total' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_sv ->> 'total')::numeric, 2)::numeric) ELSE NULL END
        -- etapa do kanban: rotulo do board da loja (chave fora do board = initcap da chave); sem etapa = vazio
        WHEN 'status_kanban' THEN to_jsonb(
          CASE WHEN nullif(btrim(coalesce((r.mo).status_desenvolvimento, '')), '') IS NULL THEN NULL
               ELSE coalesce(
                 (SELECT k.lbl FROM public._kanban_status_rows(_tenant) k WHERE k.key = btrim((r.mo).status_desenvolvimento) LIMIT 1),
                 initcap(replace(btrim((r.mo).status_desenvolvimento), '_', ' '))) END)
        WHEN 'lancado' THEN to_jsonb(CASE WHEN (r.mo).lancado IS TRUE THEN 'Sim' ELSE 'Não' END)
        WHEN 'lancamento' THEN to_jsonb(nullif(btrim(coalesce((r.mo).semana, '')), ''))
        -- status do planejamento com o nome da tela (valor fora da lista = initcap), lacrado Sim ou Nao, molde aparado (vazio = null)
        WHEN 'status_planejamento' THEN to_jsonb(CASE WHEN (r.mo).lacrado IS TRUE AND public._modelo_eh_reprovado((r.mo).status_desenvolvimento,(r.mo).status_planejamento) THEN 'Reprovado' WHEN (r.mo).lacrado IS TRUE THEN 'Lacrado' ELSE CASE coalesce(nullif(btrim(coalesce((r.mo).status_planejamento,'')),''),'em_planejamento') WHEN 'em_planejamento' THEN 'Em planejamento' WHEN 'planejado' THEN 'Em desenvolvimento' WHEN 'aprovado' THEN 'Aprovado' WHEN 'reprovado' THEN 'Reprovado' ELSE initcap(replace(btrim((r.mo).status_planejamento),'_',' ')) END END)
        WHEN 'lacrado' THEN to_jsonb(CASE WHEN (r.mo).lacrado IS TRUE THEN 'Sim' ELSE 'Não' END)
        WHEN 'molde' THEN to_jsonb(nullif(btrim(coalesce((r.mo).molde, '')), ''))
        WHEN 'status_cq' THEN to_jsonb(v_fl ->> 'cq')
        WHEN 'direcionamento' THEN to_jsonb(v_fl ->> 'dir')
        -- datas do fluxo em dd/mm/aaaa (to_char de date null = null: vazio honesto)
        WHEN 'data_desenho_tecnico' THEN to_jsonb(to_char((r.mo).data_desenho_tecnico, 'DD/MM/YYYY'))
        -- [equipe dinamica] data_piloto = data da 1a linha tipo='piloteiro' COM data (ordem, created_at, id); nenhuma com data = null. NAO exige colaborador_id (o legado data_piloto1 ja era independente de piloteiro1_id)
        WHEN 'data_piloto' THEN to_jsonb(to_char((SELECT mc.data FROM public.modelo_colaboradores mc WHERE mc.modelo_id = (r.mo).id AND mc.tenant_id = _tenant AND mc.tipo = 'piloteiro' AND mc.data IS NOT NULL ORDER BY mc.ordem, mc.created_at, mc.id LIMIT 1), 'DD/MM/YYYY'))
        WHEN 'data_aprovacao' THEN to_jsonb(to_char((r.mo).data_aprovacao, 'DD/MM/YYYY'))
        WHEN 'data_lancamento' THEN to_jsonb(to_char((r.mo).data_lancamento, 'DD/MM/YYYY'))
        WHEN 'custo_previsto' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'previsto')::numeric, 2)::numeric) ELSE NULL END
        WHEN 'custo_real' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'real')::numeric, 2)::numeric) ELSE NULL END
        WHEN 'mao_obra_total' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_sv ->> 'total_aprovado')::numeric, 2)::numeric) ELSE NULL END
        -- colunas por servico (Task 1: inertes; a Task 2 expande 1 linha por servico)
        WHEN 'servico_nome' THEN NULL
        WHEN 'servico_fornecedor' THEN NULL
        WHEN 'servico_valor' THEN NULL
        WHEN 'servico_status' THEN NULL
        ELSE NULL  -- cor_base / cor_apelido / tamanho: so nas linhas filhas
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;

    -- chaves RESERVADAS (editavel): so no nivel 1; NAO entram em v_campos (catalogo) nem em v_pai (que alimenta os niveis 2/3)
    v_meta := jsonb_build_object('_modelo_id', (r.mo).id, '_rev', (r.mo).rev,
                                 '_origem', coalesce((r.mo).origem, 'interno'), '_integracao_estado', r.ie,
                                 '_keywords_proprio', nullif(btrim(coalesce((r.mo).keywords, '')), '')) -- keywords por produto (T2): o proprio do produto (null = herda); so reservada, fora de colunas
              || CASE WHEN (r.mo).lacrado IS TRUE THEN jsonb_build_object('_lacrado', true) ELSE '{}'::jsonb END; -- produto FECHADO: a tela le o lacre daqui, com ou sem a coluna Lacrado; so quando e verdadeiro (a linha do aberto sai como antes)

    -- grade (niveis SKU e cor): UMA leitura por produto -> {variante_numero: {tamanho: qtd}}. Planejada = modelo_grades.grades; real = cad_grades.grades_reais
    -- do CAD MAIS RECENTE do modelo (cad nao tem UNIQUE por modelo; mesmo criterio de v_fluxo). variante_numero = ordem da variante (= variante_ordem).
    -- Lida ANTES do nivel 1 (que soma as cores) e usada tambem pelas filhas do nivel 2 (por variante).
    v_gp := '{}'::jsonb;
    v_gr := '{}'::jsonb;
    v_gcad := NULL;
    IF v_grade_on AND (v_n1 OR v_n2) THEN
      IF v_tem_gplan THEN
        SELECT coalesce(jsonb_object_agg(g.variante_numero::text, g.grades ORDER BY g.created_at NULLS FIRST, g.id)
                        FILTER (WHERE jsonb_typeof(g.grades) = 'object'), '{}'::jsonb)
          INTO v_gp FROM public.modelo_grades g WHERE g.modelo_id = (r.mo).id;
      END IF;
      IF v_tem_greal THEN
        SELECT cad.id INTO v_gcad FROM public.cad cad WHERE cad.modelo_id = (r.mo).id AND cad.tenant_id = _tenant
         ORDER BY cad.created_at DESC NULLS LAST, cad.id DESC LIMIT 1;
        IF v_gcad IS NOT NULL THEN
          SELECT coalesce(jsonb_object_agg(cg.variante_numero::text, cg.grades_reais ORDER BY cg.created_at NULLS FIRST, cg.id)
                          FILTER (WHERE jsonb_typeof(cg.grades_reais) = 'object'), '{}'::jsonb)
            INTO v_gr FROM public.cad_grades cg WHERE cg.cad_id = v_gcad;
        END IF;
      END IF;
    END IF;

    -- GRADE TOTAL DO SKU (nivel 1): por tamanho da loja, a SOMA das quantidades de TODAS as cores (variantes) do produto. Mesma coercao do nivel cor
    -- (numero ou string numerica; o resto ignora). sum() de zero linhas / so nulos = NULL: nenhuma cor tem o tamanho = vazio honesto (NAO zero).
    -- Sem '_variante_ordem' na linha do SKU (nao existe soma de variante): o front deixa gplan__/greal__ SO LEITURA nesse nivel.
    v_grade_sku := '{}'::jsonb;
    IF v_grade_on AND v_n1 THEN
      FOREACH v_gt IN ARRAY v_tams LOOP
        IF v_tem_gplan THEN
          SELECT sum(CASE WHEN jsonb_typeof(e.value -> v_gt) = 'number' THEN ((e.value -> v_gt) #>> '{}')::numeric
                          WHEN jsonb_typeof(e.value -> v_gt) = 'string' AND btrim((e.value -> v_gt) #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$'
                            THEN btrim((e.value -> v_gt) #>> '{}')::numeric
                          ELSE NULL END)
            INTO v_gq FROM jsonb_each(v_gp) AS e(key, value) WHERE jsonb_typeof(e.value) = 'object';
          v_grade_sku := v_grade_sku || jsonb_build_object('gplan__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
        END IF;
        IF v_tem_greal THEN
          SELECT sum(CASE WHEN jsonb_typeof(e.value -> v_gt) = 'number' THEN ((e.value -> v_gt) #>> '{}')::numeric
                          WHEN jsonb_typeof(e.value -> v_gt) = 'string' AND btrim((e.value -> v_gt) #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$'
                            THEN btrim((e.value -> v_gt) #>> '{}')::numeric
                          ELSE NULL END)
            INTO v_gq FROM jsonb_each(v_gr) AS e(key, value) WHERE jsonb_typeof(e.value) = 'object';
          v_grade_sku := v_grade_sku || jsonb_build_object('greal__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
        END IF;
      END LOOP;
    END IF;

    -- nivel 1: com chave de servico marcada e o produto COM servicos, o PAI vira 1 linha por servico (dados do pai repetidos;
    -- valor mascarado por _pode_ver_custos()). Sem servico marcado, ou produto sem servico: 1 linha como sempre (servico_* null).
    IF v_campos && ARRAY['servico_nome', 'servico_fornecedor', 'servico_valor', 'servico_status']::text[]
       AND jsonb_typeof(v_svl) = 'array' AND jsonb_array_length(v_svl) > 0 THEN
      FOR v_srow IN SELECT e.value FROM jsonb_array_elements(v_svl) AS e(value) LOOP
        v_lin := v_pai
          || jsonb_build_object('servico_nome', coalesce(to_jsonb(v_srow ->> 'nome'), 'null'::jsonb))
          || jsonb_build_object('servico_fornecedor', coalesce(to_jsonb(v_srow ->> 'fornecedor'), 'null'::jsonb))
          || jsonb_build_object('servico_status', coalesce(to_jsonb(v_srow ->> 'status'), 'null'::jsonb))
          || jsonb_build_object('servico_valor', CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_srow ->> 'valor')::numeric, 2)::numeric) ELSE 'null'::jsonb END)
          || v_meta || v_grade_sku;
        IF v_n1 THEN v_l1 := v_l1 || v_lin; END IF;
      END LOOP;
    ELSE
      IF v_n1 THEN v_l1 := v_l1 || (v_pai || v_meta || v_grade_sku); END IF;
    END IF;
    -- niveis 2/3: o pai entra UMA vez, sem multiplicar (servico_* null, WHEN inertes do CASE)
    IF v_n2 THEN v_l2 := v_l2 || v_pai; END IF;
    IF v_n3 THEN v_l3 := v_l3 || v_pai; END IF;

    -- filhas: variante (cor) x tamanho com grade > 0 + SKU gravado, agrupadas por variante (a ordem da grade)
    IF v_n2 OR v_n3 THEN
      v_tipo := coalesce((r.mo).tamanho_tipo, 'letra');
      v_var_atual := NULL;
      -- nivel 2: SKU ate a cor por variante (variante_key -> sku), pelo resolvedor do SKU com o formato sem tamanho. As variantes
      -- vem das mesmas 3 origens de _skus_calc_ref_tipo (interno: Tecido 1; revenda; importado).
      v_skus_cor := '{}'::jsonb;
      IF v_n2 AND v_tem_ref THEN
        SELECT coalesce(jsonb_object_agg(x.vkey::text, x.sku), '{}'::jsonb) INTO v_skus_cor
          FROM (
            SELECT DISTINCT ON (va.vkey) va.vkey,
                   public._sku_resolver(
                     v_cfg2, (r.mo).ref::text,
                     CASE WHEN c2.id IS NULL THEN NULL ELSE jsonb_build_object('id', c2.id, 'nome', c2.nome, 'sigla', c2.sigla_sku) END,
                     CASE WHEN a2.id IS NULL THEN NULL ELSE jsonb_build_object('id', a2.id, 'nome', a2.nome, 'sigla', a2.sigla_sku) END,
                     NULL, v_tipo, NULL,
                     CASE WHEN coalesce(v_cfg2 -> 'partes', '[]'::jsonb) ? 'fornecedor' THEN public._sku_fornecedor_modelo((r.mo).id) ELSE NULL END) ->> 'sku' AS sku
              FROM (
                SELECT public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem, vt.cor_id AS vcor, vt.cor_apelido_id AS vapelido
                  FROM public.modelo_tecidos mt
                  JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                  JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
                 WHERE coalesce((r.mo).origem, 'interno') = 'interno' AND mt.modelo_id = (r.mo).id AND mt.tipo = 'tecido' AND mt.numero = 1
                UNION ALL
                SELECT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem, pv.cor_id, pv.cor_apelido_id
                  FROM public.produtos_acabados pa
                  JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
                 WHERE coalesce((r.mo).origem, 'interno') = 'revenda' AND pa.modelo_id = (r.mo).id
                UNION ALL
                SELECT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem, iv.cor_id, iv.cor_apelido_id
                  FROM public.produtos_importados pi
                  JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
                 WHERE coalesce((r.mo).origem, 'interno') = 'importado' AND pi.modelo_id = (r.mo).id
              ) va
              LEFT JOIN public.cores c2 ON c2.id = va.vcor
              LEFT JOIN public.cores_apelido a2 ON a2.id = va.vapelido
             ORDER BY va.vkey, va.vordem
          ) x;
      END IF;
      FOR s IN
        SELECT k.variante_key, k.variante_ordem, k.cor_nome, k.apelido_nome, k.tamanho_key, k.tamanho_ordem, sk.sku AS sku_gravado, k.sku AS sku_previsto
          FROM public._skus_calc_ref_tipo((r.mo).id, (r.mo).ref::text, v_tipo) k
          LEFT JOIN public.modelo_skus sk
            ON sk.modelo_id = (r.mo).id AND sk.tenant_id = (r.mo).tenant_id
           AND sk.variante_key = k.variante_key AND sk.tamanho_key = k.tamanho_key
         ORDER BY k.variante_ordem NULLS LAST, k.variante_key, k.tamanho_ordem NULLS LAST, k.tamanho_key
      LOOP
        v_fil := v_pai;
        IF v_tem_cor THEN v_fil := v_fil || jsonb_build_object('cor_base', coalesce(to_jsonb(s.cor_nome), 'null'::jsonb)); END IF;
        IF v_tem_apelido THEN v_fil := v_fil || jsonb_build_object('cor_apelido', coalesce(to_jsonb(s.apelido_nome), 'null'::jsonb)); END IF;
        -- nivel 2: 1 linha por variante de cor (na 1a vez que a variante aparece); tamanho fica vazio
        IF v_n2 AND v_var_atual IS DISTINCT FROM s.variante_key THEN
          v_fil2 := v_fil;
          IF v_tem_ref THEN
            v_fil2 := v_fil2 || jsonb_build_object('ref_sku', coalesce(to_jsonb(nullif(btrim(coalesce(v_skus_cor ->> s.variante_key::text, '')), '')), 'null'::jsonb));
          END IF;
          -- grade: 1 chave por tamanho da loja (na ordem), vazia (null, NAO zero) onde o produto/variante nao tem a quantidade
          IF v_grade_on THEN
            FOREACH v_gt IN ARRAY v_tams LOOP
              IF v_tem_gplan THEN
                v_gx := (v_gp -> s.variante_ordem::text) -> v_gt;
                v_gq := CASE WHEN jsonb_typeof(v_gx) = 'number' THEN (v_gx #>> '{}')::numeric
                             WHEN jsonb_typeof(v_gx) = 'string' AND btrim(v_gx #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$' THEN btrim(v_gx #>> '{}')::numeric
                             ELSE NULL END;
                v_fil2 := v_fil2 || jsonb_build_object('gplan__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
              END IF;
              IF v_tem_greal THEN
                v_gx := (v_gr -> s.variante_ordem::text) -> v_gt;
                v_gq := CASE WHEN jsonb_typeof(v_gx) = 'number' THEN (v_gx #>> '{}')::numeric
                             WHEN jsonb_typeof(v_gx) = 'string' AND btrim(v_gx #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$' THEN btrim(v_gx #>> '{}')::numeric
                             ELSE NULL END;
                v_fil2 := v_fil2 || jsonb_build_object('greal__' || v_gt, coalesce(to_jsonb(v_gq), 'null'::jsonb));
              END IF;
            END LOOP;
          END IF;
          -- identidade da linha de cor (editavel): chaves RESERVADAS (_*), fora de v_campos/colunas; so a linha de cor, nao o pai do nivel 2
          -- shooting_status (por variante, nivel cor): 'Sim' se shooting_variantes[variante_ordem].foto = true, senao 'Não' (sem CQ / sem par = 'Não')
          -- shooting_data (por variante, nivel cor): shooting_variantes[variante_ordem].data (ISO yyyy-mm-dd; ausente/invalida = null)
          v_shx := CASE WHEN jsonb_typeof(v_shsv -> s.variante_ordem::text) = 'object' THEN v_shsv -> s.variante_ordem::text ELSE '{}'::jsonb END;
          IF 'shooting_status' = ANY (v_campos) THEN
            v_fil2 := v_fil2 || jsonb_build_object('shooting_status',
              to_jsonb(CASE WHEN (v_shx ->> 'foto') = 'true' THEN 'Sim' ELSE 'Não' END));
          END IF;
          IF 'shooting_data' = ANY (v_campos) THEN
            v_shdata := CASE WHEN (v_shx ->> 'data') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN v_shx ->> 'data' ELSE NULL END;
            v_fil2 := v_fil2 || jsonb_build_object('shooting_data', coalesce(to_jsonb(v_shdata), 'null'::jsonb));
          END IF;
          v_fil2 := v_fil2 || v_meta || jsonb_build_object('_variante_ordem', s.variante_ordem, '_cq_id', coalesce(to_jsonb(v_sh ->> 'cq_id'), 'null'::jsonb));
          v_l2 := v_l2 || v_fil2;
        END IF;
        v_var_atual := s.variante_key;
        -- nivel 3: 1 linha por SKU cor x tamanho
        IF v_n3 THEN
          IF v_tem_tam THEN
            v_tam := nullif(coalesce(public._sku_tamanho_lado(s.tamanho_key, v_tipo), s.tamanho_key), '');
            v_fil := v_fil || jsonb_build_object('tamanho', coalesce(to_jsonb(v_tam), 'null'::jsonb));
          END IF;
          IF v_tem_ref THEN
            v_fil := v_fil || jsonb_build_object('ref_sku', coalesce(to_jsonb(coalesce(nullif(btrim(coalesce(s.sku_gravado, '')), ''), nullif(btrim(coalesce(s.sku_previsto, '')), ''))), 'null'::jsonb));
          END IF;
          v_l3 := v_l3 || v_fil;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;
  IF v_n3 THEN v_niv := v_niv || jsonb_build_object('3', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l3) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos || v_gcols), 'total', v_total, 'niveis', v_niv);
END
$function$;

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
                 NULL, coalesce(m.tamanho_tipo, 'letra'), NULL,
                 CASE WHEN coalesce(v_cfg2 -> 'partes', '[]'::jsonb) ? 'fornecedor' THEN public._sku_fornecedor_modelo(m.id) ELSE NULL END) ->> 'sku', '')), '') AS sku_pai,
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

CREATE OR REPLACE FUNCTION public._integracao_retrato_core(_modelo_id uuid, _campos text[], _custo jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  m public.modelos%ROWTYPE;
  v_campos text[];
  v_rot jsonb := public._integracao_rotulos();
  v_kw text;
  v_loja_nome text;
  v_tipo text;
  v_custo numeric;
  v_titulo_auto text;
  v_preco_venda_efetivo numeric;
  v_preco_anterior_auto numeric;
  c text;
  v_val jsonb;
  v_prod jsonb := '{}'::jsonb;
  v_fotos text[] := '{}'::text[];
  v_linhas jsonb := '[]'::jsonb;
  v_meta jsonb := '[]'::jsonb;
  v_faltas jsonb := '[]'::jsonb;
  v_n integer := 0;
  v_sem_sku integer := 0;
  v_ex_sku text;
  v_sku_desat integer := 0;  -- medios R14 sku #3: SKU gravado (nao manual) diferente do previsto
  v_ex_desat text;
  v_sem_cor integer := 0;
  v_sem_tam integer := 0;
  v_tam text;
  v_linha jsonb;
  v_chaves uuid[];
  s record;
  v_skucfg jsonb;
  v_modo text;
  v_extras jsonb;  -- [i3 v1] Coleção / Categoria do Tecido Principal / Linha
  -- [pai-cor v1] linha PAI por cor (T2): uma por variante_key, ANTES das filhas da cor
  v_vk_atual uuid;
  v_pais jsonb := '[]'::jsonb;  -- {variante_key, variante_ordem, cor_nome, apelido_nome, sku_cor, nome, titulo} por cor (irma de meta; a tela le o "hoje" por aqui)
  v_skus_cor jsonb := '{}'::jsonb;  -- variante_key -> resultado de _sku_resolver com o Formato SEM o tamanho
  v_skucfg2 jsonb;
  v_pai jsonb;
  v_res jsonb;
  v_sku_cor text;
  v_pai_nome text;
  v_pai_titulo text;
  v_sem_skucor integer := 0;
  v_ex_skucor text;
BEGIN
  SELECT * INTO m FROM public.modelos WHERE id = _modelo_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  -- só chaves conhecidas, na ORDEM FIXA do layout (P-60 B)
  v_campos := ARRAY(SELECT u.x FROM unnest(public._integracao_layout()) WITH ORDINALITY AS u(x, n)
                     WHERE u.x = ANY(coalesce(_campos, '{}'::text[])) ORDER BY u.n);
  SELECT tc.keywords, tc.sku_config INTO v_kw, v_skucfg FROM public.tenant_config tc WHERE tc.tenant_id = m.tenant_id;
  -- Cor no nome da sublinha (P-126): Cor base | Apelido da loja (a escolha do Formato do SKU, senão derivada das partes)
  v_modo := public._integracao_cor_no_nome(v_skucfg);
  -- [i3 v1] Release I3: os 3 NÃO obrigatórios vêm de UMA leitura (_integracao_extras — a mesma fonte do reprocesso da
  -- 20261030120000), só quando algum deles está marcado.
  IF v_campos && public._integracao_opcionais() THEN
    v_extras := public._integracao_extras(m.id);
  END IF;
  v_tipo := coalesce(m.tamanho_tipo, 'letra');
  v_custo := CASE WHEN coalesce((_custo ->> 'confirmado')::boolean, false) THEN (_custo ->> 'real')::numeric
                  ELSE (_custo ->> 'previsto')::numeric END;
  -- ruling do controlador, G-migration fix 1 #G1 (A-I1 + B-I-1): titulo_pagina/preco_anterior NULL = automatico
  -- (contrato da coluna, 20261005100000:760/:766) — o retrato NUNCA le cru (senão TODO produto nasce com falta,
  -- 272/272 na copia). [preco-versao v1] Titulo e Preco anterior automaticos = _modelo_automaticos (abaixo): v2+ = da
  -- VERSAO ANTERIOR (titulo herdado, recursivo; preco de venda GRAVADO > 0 da anterior, senao vazio = falta); v1/orfa =
  -- titulo calculado do nome + loja e o proprio preco_venda. v_loja_nome/v_preco_venda_efetivo ficaram sem uso (diff minimo).
  SELECT t.nome INTO v_loja_nome FROM public.tenants t WHERE t.id = m.tenant_id;
  -- [preco-versao v1] P-146/P-155 B/P-158: automáticos pela VERSÃO ANTERIOR (_modelo_automaticos)
  SELECT a.titulo_auto, a.preco_auto INTO v_titulo_auto, v_preco_anterior_auto FROM public._modelo_automaticos(m.id) a;
  -- [preco-versao v1] sem uso desde a 20261018100000 (o Preco anterior automatico vem de _modelo_automaticos acima).
  v_preco_venda_efetivo := m.preco_venda;

  -- linha do PRODUTO
  FOREACH c IN ARRAY v_campos LOOP
    CONTINUE WHEN c = 'foto';
    CONTINUE WHEN c = 'aviamentos';  -- [tecav v1] array, tratado a parte (so no produto)
    IF c IN ('cor_base', 'cor_apelido', 'tamanho') THEN
      v_prod := v_prod || jsonb_build_object(c, NULL::text);  -- "só variante": vazia na linha do produto
      CONTINUE;
    END IF;
    v_val := CASE c
      WHEN 'nome' THEN to_jsonb(nullif(btrim(m.nome), ''))
      WHEN 'ref_sku' THEN to_jsonb(nullif(btrim(coalesce(m.ref, '')), ''))
      WHEN 'preco_anterior' THEN to_jsonb(public._integracao_num(coalesce(m.preco_anterior, v_preco_anterior_auto), 2))
      WHEN 'preco_venda' THEN to_jsonb(public._integracao_num(m.preco_venda, 2))
      WHEN 'peso' THEN to_jsonb(public._integracao_num(m.peso_kg, 3))
      WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(m.ncm, '')), ''))
      WHEN 'preco_custo' THEN to_jsonb(public._integracao_num(v_custo, 2))
      WHEN 'titulo' THEN to_jsonb(coalesce(nullif(btrim(coalesce(m.titulo_pagina, '')), ''), v_titulo_auto))
      WHEN 'descricao' THEN to_jsonb(nullif(btrim(coalesce(m.descricao_produto, '')), ''))
      WHEN 'keywords' THEN to_jsonb(coalesce(nullif(btrim(coalesce(m.keywords, '')), ''), nullif(btrim(coalesce(v_kw, '')), ''))) -- keywords por produto (T2): o proprio do produto; vazio/so espacos = herda o padrao da loja AO VIVO (as sublinhas herdam o do produto)
      WHEN 'metatag' THEN to_jsonb(nullif(btrim(coalesce(m.descricao_produto, '')), ''))
      WHEN 'comprimento' THEN to_jsonb(public._integracao_num(m.comprimento_cm, NULL))
      WHEN 'largura' THEN to_jsonb(public._integracao_num(m.largura_cm, NULL))
      WHEN 'altura' THEN to_jsonb(public._integracao_num(m.altura_cm, NULL))
      WHEN 'colecao' THEN to_jsonb(v_extras ->> 'colecao')  -- [i3 v1]
      WHEN 'categoria_tecido' THEN to_jsonb(v_extras ->> 'categoria_tecido')  -- [i3 v1]
      WHEN 'linha' THEN to_jsonb(v_extras ->> 'linha')  -- [i3 v1]
      WHEN 'subcategoria_tecido' THEN to_jsonb(v_extras ->> 'subcategoria_tecido')  -- [tecav v1]
    END;
    v_prod := v_prod || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    -- [i3 v1] os NÃO obrigatórios (Coleção / Categoria do Tecido Principal / Linha) vazios NÃO são falta (P-219 A); as
    -- sublinhas herdam o valor do produto (ELSE v_prod -> c, abaixo).
    IF v_val IS NULL AND NOT (c = ANY(public._integracao_opcionais())) THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', c, 'texto',
        CASE c WHEN 'ref_sku' THEN 'REF' WHEN 'preco_custo' THEN 'Preço de custo (o estimado não conta)'
               ELSE v_rot ->> c END));
    END IF;
  END LOOP;

  -- [tecav v1] aviamentos: array jsonb SO na linha do produto (nunca nas sublinhas); vazio [] nao e falta (opcional).
  IF 'aviamentos' = ANY(v_campos) THEN
    v_prod := v_prod || jsonb_build_object('aviamentos', coalesce(v_extras -> 'aviamentos', '[]'::jsonb));
  END IF;

  -- [pai-cor v1] SKU do PAI de cada cor = o Formato do SKU da loja SEM a parte `tamanho` (_sku_config_sem_tamanho; regra do dono: tudo menos o tamanho, as demais partes na mesma ordem),
  -- pelo resolvedor do SKU. UMA leitura, como o nivel 2 do Exportar (_exportar_produtos_core): as cores vem das MESMAS 3 origens de _skus_calc_ref_tipo (interno: Tecido 1; revenda;
  -- importado), DISTINCT ON (variante_key) pela menor ordem (o mesmo desempate dele), e a cor/apelido na MESMA forma {id,nome,sigla}. _skus_calc_ref_tipo nao devolve ids/siglas.
  -- Formato NULL/sem partes, sem REF ou cor sem sigla: o resolvedor devolve sku NULL (decisao A do dono) ou so a sigla (sem REF) - ver as faltas depois do loop.
  v_skucfg2 := public._sku_config_sem_tamanho(v_skucfg);
  SELECT coalesce(jsonb_object_agg(x.vkey::text, x.res), '{}'::jsonb) INTO v_skus_cor
    FROM (
      SELECT DISTINCT ON (va.vkey) va.vkey,
             public._sku_resolver(
               v_skucfg2, m.ref::text,
               CASE WHEN c2.id IS NULL THEN NULL ELSE jsonb_build_object('id', c2.id, 'nome', c2.nome, 'sigla', c2.sigla_sku) END,
               CASE WHEN a2.id IS NULL THEN NULL ELSE jsonb_build_object('id', a2.id, 'nome', a2.nome, 'sigla', a2.sigla_sku) END,
               NULL, v_tipo, NULL,
               CASE WHEN coalesce(v_skucfg2 -> 'partes', '[]'::jsonb) ? 'fornecedor' THEN public._sku_fornecedor_modelo(m.id) ELSE NULL END) AS res
        FROM (
          SELECT public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem, vt.cor_id AS vcor, vt.cor_apelido_id AS vapelido
            FROM public.modelo_tecidos mt
            JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
            JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
           WHERE coalesce(m.origem, 'interno') = 'interno' AND mt.modelo_id = m.id AND mt.tipo = 'tecido' AND mt.numero = 1
          UNION ALL
          SELECT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem, pv.cor_id, pv.cor_apelido_id
            FROM public.produtos_acabados pa
            JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
           WHERE coalesce(m.origem, 'interno') = 'revenda' AND pa.modelo_id = m.id
          UNION ALL
          SELECT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem, iv.cor_id, iv.cor_apelido_id
            FROM public.produtos_importados pi
            JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
           WHERE coalesce(m.origem, 'interno') = 'importado' AND pi.modelo_id = m.id
        ) va
        LEFT JOIN public.cores c2 ON c2.id = va.vcor
        LEFT JOIN public.cores_apelido a2 ON a2.id = va.vapelido
       ORDER BY va.vkey, va.vordem
    ) x;

  -- SUBLINHAS: variante × tamanho com grade > 0 (mesma matriz do SKU) + o SKU GRAVADO (D7)
  FOR s IN
    SELECT k.variante_key, k.variante_ordem, k.cor_nome, k.apelido_nome, k.tamanho_key, k.tamanho_ordem,
           sk.id AS sku_id, sk.sku AS sku, sk.rev AS sku_rev, sk.manual AS manual, k.sku AS sku_previsto
      FROM public._skus_calc_ref_tipo(m.id, m.ref, v_tipo) k
      LEFT JOIN public.modelo_skus sk
        ON sk.modelo_id = m.id AND sk.variante_key = k.variante_key AND sk.tamanho_key = k.tamanho_key
     -- [pai-cor v1] A8: desempate de variante_ordem POR variante_key (a mesma ordem do Exportar) - as filhas de uma cor ficam contiguas e o pai sai 1x por cor
     ORDER BY k.variante_ordem NULLS LAST, k.variante_key, k.tamanho_ordem NULLS LAST, k.tamanho_key
  LOOP
    -- [pai-cor v1] a 1a filha de cada cor emite ANTES dela a linha PAI da cor: tipo 'pai', ordem continua (conta em v_n), variante_key da cor, tamanho_key NULL, fotos [].
    -- Valores: nome/titulo/cor da sublinha SEM tamanho; ref_sku = SKU da cor (Formato sem o tamanho); tamanho NULL; foto/aviamentos nao entram (o site copia aviamentos da linha do produto);
    -- o resto herda do produto (como as filhas). Falta (so com ref_sku marcado, decisao A): pai sem SKU (sem Formato, sem sigla de cor, sem cor) conta em v_sem_skucor.
    IF s.variante_key IS DISTINCT FROM v_vk_atual THEN
      v_vk_atual := s.variante_key;
      v_n := v_n + 1;
      v_res := v_skus_cor -> s.variante_key::text;
      v_sku_cor := nullif(btrim(coalesce(v_res ->> 'sku', '')), '');
      v_pai_nome := public._integracao_nome_sublinha(m.nome, s.cor_nome, s.apelido_nome, NULL, v_modo);
      v_pai_titulo := public._integracao_titulo_sublinha(v_prod ->> 'titulo', s.cor_nome, s.apelido_nome, v_modo);
      v_pai := '{}'::jsonb;
      FOREACH c IN ARRAY v_campos LOOP
        CONTINUE WHEN c = 'foto';
        CONTINUE WHEN c = 'aviamentos';  -- array so no produto (a linha pai nao o leva)
        v_pai := v_pai || jsonb_build_object(c, CASE c
          WHEN 'nome' THEN coalesce(to_jsonb(v_pai_nome), 'null'::jsonb)
          WHEN 'ref_sku' THEN coalesce(to_jsonb(v_sku_cor), 'null'::jsonb)
          WHEN 'cor_base' THEN coalesce(to_jsonb(s.cor_nome), 'null'::jsonb)
          WHEN 'cor_apelido' THEN coalesce(to_jsonb(s.apelido_nome), 'null'::jsonb)
          WHEN 'tamanho' THEN 'null'::jsonb
          WHEN 'titulo' THEN coalesce(to_jsonb(v_pai_titulo), 'null'::jsonb)
          ELSE coalesce(v_prod -> c, 'null'::jsonb)
        END);
      END LOOP;
      IF 'ref_sku' = ANY(v_campos) AND (v_sku_cor IS NULL OR jsonb_array_length(coalesce(v_res -> 'faltas', '[]'::jsonb)) > 0) THEN
        v_sem_skucor := v_sem_skucor + 1;
        IF v_ex_skucor IS NULL THEN
          v_ex_skucor := coalesce(s.cor_nome, 'sem cor');
        END IF;
      END IF;
      v_linhas := v_linhas || jsonb_build_array(jsonb_build_object(
        'tipo', 'pai', 'ordem', v_n, 'variante_key', s.variante_key, 'tamanho_key', NULL,
        'valores', v_pai, 'fotos', '[]'::jsonb));
      v_pais := v_pais || jsonb_build_array(jsonb_build_object(
        'variante_key', s.variante_key, 'variante_ordem', s.variante_ordem, 'cor_nome', s.cor_nome, 'apelido_nome', s.apelido_nome,
        'sku_cor', v_sku_cor, 'nome', v_pai_nome, 'titulo', v_pai_titulo));
    END IF;
    v_n := v_n + 1;
    v_tam := nullif(coalesce(public._sku_tamanho_lado(s.tamanho_key, v_tipo), s.tamanho_key), '');
    v_linha := '{}'::jsonb;
    FOREACH c IN ARRAY v_campos LOOP
      CONTINUE WHEN c = 'foto';
      CONTINUE WHEN c = 'aviamentos';  -- [tecav v1] array so no produto
      v_linha := v_linha || jsonb_build_object(c, CASE c
        WHEN 'nome' THEN coalesce(to_jsonb(public._integracao_nome_sublinha(m.nome, s.cor_nome, s.apelido_nome, v_tam, v_modo)), 'null'::jsonb)
        WHEN 'ref_sku' THEN coalesce(to_jsonb(nullif(btrim(coalesce(s.sku, '')), '')), 'null'::jsonb)
        WHEN 'cor_base' THEN coalesce(to_jsonb(s.cor_nome), 'null'::jsonb)
        WHEN 'cor_apelido' THEN coalesce(to_jsonb(s.apelido_nome), 'null'::jsonb)
        WHEN 'tamanho' THEN coalesce(to_jsonb(v_tam), 'null'::jsonb)
        -- [urg r8] titulo da sublinha = titulo efetivo do produto + cor antes do ultimo ' | ' (calculado; nao editavel na filha)
        WHEN 'titulo' THEN coalesce(to_jsonb(public._integracao_titulo_sublinha(v_prod ->> 'titulo', s.cor_nome, s.apelido_nome, v_modo)), 'null'::jsonb)
        ELSE coalesce(v_prod -> c, 'null'::jsonb)
      END);
    END LOOP;
    IF 'ref_sku' = ANY(v_campos) AND nullif(btrim(coalesce(s.sku, '')), '') IS NULL THEN
      v_sem_sku := v_sem_sku + 1;
      IF v_ex_sku IS NULL THEN
        v_ex_sku := coalesce(s.cor_nome, 'sem cor') || ', tam. ' || coalesce(v_tam, s.tamanho_key);
      END IF;
    END IF;
    -- medios R14 sku #3: SKU gravado automatico (nao manual) diferente do PREVISTO (_skus_calc_ref_tipo.sku = o que o
    -- Regerar gravaria; mesma regra do 'muda' do _skus_plano) = falta "SKU desatualizado - Regerar". So conta com o
    -- previsto calculavel (sem falta de sigla/REF) e o gravado preenchido; manual nunca. Muda so faltas/completo - o
    -- retrato (valores, marcador v=2) e o mesmo de antes.
    IF 'ref_sku' = ANY(v_campos) AND nullif(btrim(coalesce(s.sku, '')), '') IS NOT NULL
       AND NOT coalesce(s.manual, false) AND nullif(btrim(coalesce(s.sku_previsto, '')), '') IS NOT NULL
       AND s.sku IS DISTINCT FROM s.sku_previsto THEN
      v_sku_desat := v_sku_desat + 1;
      IF v_ex_desat IS NULL THEN
        v_ex_desat := coalesce(s.cor_nome, 'sem cor') || ', tam. ' || coalesce(v_tam, s.tamanho_key) || ': ' || s.sku || ' -> ' || s.sku_previsto;
      END IF;
    END IF;
    IF 'cor_base' = ANY(v_campos) AND s.cor_nome IS NULL THEN
      v_sem_cor := v_sem_cor + 1;
    END IF;
    IF 'tamanho' = ANY(v_campos) AND v_tam IS NULL THEN
      v_sem_tam := v_sem_tam + 1;
    END IF;
    v_linhas := v_linhas || jsonb_build_array(jsonb_build_object(
      'tipo', 'variante', 'ordem', v_n, 'variante_key', s.variante_key, 'tamanho_key', s.tamanho_key,
      'valores', v_linha, 'fotos', '[]'::jsonb));
    v_meta := v_meta || jsonb_build_array(jsonb_build_object(
      'variante_key', s.variante_key, 'tamanho_key', s.tamanho_key, 'variante_ordem', s.variante_ordem,
      'tamanho_ordem', s.tamanho_ordem, 'cor_nome', s.cor_nome, 'apelido_nome', s.apelido_nome, 'tamanho', v_tam,
      'sku_id', s.sku_id, 'sku', s.sku, 'sku_rev', s.sku_rev, 'manual', coalesce(s.manual, false)));
  END LOOP;

  IF v_n = 0 AND v_campos && ARRAY['ref_sku', 'cor_base', 'cor_apelido', 'tamanho']::text[] THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'variantes', 'texto', 'variantes cor × tamanho'));
  END IF;
  IF v_sem_sku = 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto', '1 variante sem SKU (' || v_ex_sku || ')'));
  ELSIF v_sem_sku > 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sem_sku || ' variantes sem SKU (ex.: ' || v_ex_sku || ')'));
  END IF;
  -- [pai-cor v1] decisao A do dono: cor cujo SKU do PAI nao se calcula (loja sem Formato do SKU, cor sem sigla, variante sem cor) NAO integra - so com ref_sku marcado
  IF v_sem_skucor > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sem_skucor || ' cor(es) sem SKU até a cor (ex.: ' || v_ex_skucor || ')'));
  END IF;
  IF v_sku_desat = 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      '1 SKU desatualizado — Regerar (' || v_ex_desat || ')'));
  ELSIF v_sku_desat > 1 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku', 'texto',
      v_sku_desat || ' SKUs desatualizados — Regerar (ex.: ' || v_ex_desat || ')'));
  END IF;
  IF v_sem_cor > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'cor_base', 'texto', v_sem_cor || ' variante(s) sem cor base'));
  END IF;
  IF v_sem_tam > 0 THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'tamanho', 'texto', v_sem_tam || ' variante(s) sem tamanho'));
  END IF;
  -- ruling do controlador, revisão T2 Minor #5: "Tamanho em" NULL nunca é assumido como letra em silêncio — vira
  -- falta sempre que tamanho/ref_sku estiver marcado (mesmo v_tipo continuando 'letra' só para montar a matriz acima).
  IF m.tamanho_tipo IS NULL AND v_campos && ARRAY['tamanho', 'ref_sku']::text[] THEN
    v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'tamanho_tipo', 'texto', 'Tamanho em'));
  END IF;

  -- FOTOS (só se "Foto do Modelo" marcado): modelos.fotos_modelo nas 3 origens (B1b)
  IF 'foto' = ANY(v_campos) THEN
    v_fotos := coalesce(m.fotos_modelo, '{}'::text[]);
    IF cardinality(v_fotos) = 0 THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'foto', 'texto', 'Foto do Modelo'));
    -- Minor #6: além do prefixo <tenant>/, falha fechado em qualquer segmento '..'/'.'/vazio (rejeita '//','/./','/../')
    ELSIF EXISTS (SELECT 1 FROM unnest(v_fotos) AS p(x)
                   WHERE p.x IS NULL OR NOT starts_with(p.x, m.tenant_id::text || '/')
                      OR EXISTS (SELECT 1 FROM unnest(string_to_array(p.x, '/')) AS seg(s) WHERE seg.s IN ('', '.', '..'))) THEN
      v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'foto', 'texto', 'foto de outra loja'));
    END IF;
  END IF;

  -- conjunto de cores do ESPELHO do comprado (trava das variantes — D11)
  IF m.origem = 'revenda' THEN
    v_chaves := ARRAY(SELECT DISTINCT public._sku_variante_key(pv.cor_id, pv.cor_apelido_id)
                        FROM public.produtos_acabados pa
                        JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
                       WHERE pa.modelo_id = m.id ORDER BY 1);
  ELSIF m.origem = 'importado' THEN
    v_chaves := ARRAY(SELECT DISTINCT public._sku_variante_key(iv.cor_id, iv.cor_apelido_id)
                        FROM public.produtos_importados pi
                        JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
                       WHERE pi.modelo_id = m.id ORDER BY 1);
  END IF;

  -- ruling do controlador, revisão T4 #1 (Important #1, opção b) + re-review A (Important, residual do #1):
  -- 'nome' marcado em produto revenda/importado vira falta quando o nome do card (modelos.nome) diverge do
  -- nome do PRODUTO ESPELHO. O card do Produto Acabado (_salvar_produto_acabado_core) sempre copia
  -- produtos_acabados.nome -> modelos.nome a cada save — se o usuário renomeou só o card no Sheet do
  -- Planejamento, todo save do PA volta a travar com integracao_travado: nome mesmo sem editar nada de fato.
  -- A falta avisa ANTES do marcar (o retrato fica incompleto e marcar recusa) em vez de deixar o produto
  -- travado destravável só por voltar/desfazer. _salvar_produto_importado_core NÃO grava nome/ref em modelos
  -- (confirmado lendo 20260904180000_produto_importado_fixes_review.sql) — mas a checagem entra igual para o
  -- importado por SIMETRIA/robustez a uma mudança futura desse core (o teste cobre só o caso revenda, que é
  -- o alcançável hoje). Re-review A: a comparação tem que ser EXATA como o save do espelho grava e como a
  -- trava (fn_integracao_trava_modelos, NEW.nome IS DISTINCT FROM OLD.nome) compara — SEM btrim. O
  -- _salvar_produto_acabado_core grava `v_nome := nullif(_dados->>'nome','')` (raw, sem trim) direto em
  -- modelos.nome; comparar com btrim aqui deixava passar uma diferença SÓ de espaço ('Blusa ' × 'Blusa'),
  -- que a trava recusaria do mesmo jeito (ela também não faz trim) — o mesmo beco sem saída que a falta foi
  -- criada pra evitar. Fix: `nullif(x,'') IS DISTINCT FROM nullif(y,'')` dos dois lados (raw, não btrim) —
  -- '' e NULL contam como iguais (o mesmo `nullif` que o _core usa), mas qualquer outra diferença, inclusive
  -- só de espaço, vira falta.
  IF 'nome' = ANY(v_campos) THEN
    IF m.origem = 'revenda' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_acabados pa
                  WHERE pa.modelo_id = m.id
                    AND nullif(pa.nome::text, '') IS DISTINCT FROM nullif(m.nome::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'nome',
          'texto', 'Nome diferente do Produto Acabado'));
      END IF;
    ELSIF m.origem = 'importado' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_importados pi
                  WHERE pi.modelo_id = m.id
                    AND nullif(pi.nome::text, '') IS DISTINCT FROM nullif(m.nome::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'nome',
          'texto', 'Nome diferente do Produto Importado'));
      END IF;
    END IF;
  END IF;

  -- ruling do controlador, revisão T5 #2 (Important #1 parte 2, plan-mandated): mesmo padrão da falta de nome
  -- acima, agora para REF — 'ref_sku' marcado e a REF do card diferente da REF do espelho vira falta ANTES do
  -- marcar (o usuário vê e resolve igualando as REFs, em vez de a mão dupla da migration 5 sobrescrever uma REF
  -- em silêncio). Comparação EXATA (nullif dos dois lados, sem btrim) — mesmo estilo da falta de nome. A
  -- reconciliação ÚNICA dos 34 pares já divergentes na cópia (achado da revisão) fica PENDENTE de decisão do
  -- dono — nenhum backfill é feito aqui, só o check daqui pra frente.
  IF 'ref_sku' = ANY(v_campos) THEN
    IF m.origem = 'revenda' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_acabados pa
                  WHERE pa.modelo_id = m.id
                    AND nullif(pa.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku',
          'texto', 'REF diferente do Produto Acabado'));
      END IF;
    ELSIF m.origem = 'importado' THEN
      IF EXISTS (SELECT 1 FROM public.produtos_importados pi
                  WHERE pi.modelo_id = m.id
                    AND nullif(pi.ref::text, '') IS DISTINCT FROM nullif(m.ref::text, '')) THEN
        v_faltas := v_faltas || jsonb_build_array(jsonb_build_object('campo', 'ref_sku',
          'texto', 'REF diferente do Produto Importado'));
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'retrato', jsonb_build_object('v', 6, 'campos', to_jsonb(v_campos),
      'linhas', jsonb_build_array(jsonb_build_object('tipo', 'produto', 'ordem', 0, 'valores', v_prod,
                                                      'fotos', to_jsonb(v_fotos))) || v_linhas),
    'faltas', v_faltas,
    'completo', jsonb_array_length(v_faltas) = 0,
    'variantes_chaves', to_jsonb(v_chaves),
    'meta', v_meta,
    'pais', v_pais);
END
$function$;

REVOKE EXECUTE ON FUNCTION public._sku_config_normaliza(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sku_config_normaliza(jsonb) TO service_role;

REVOKE EXECUTE ON FUNCTION public._sku_resolver(jsonb, text, jsonb, jsonb, text, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sku_resolver(jsonb, text, jsonb, jsonb, text, text, jsonb, jsonb) TO service_role;

REVOKE EXECUTE ON FUNCTION public._sku_fornecedor_modelo(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._sku_fornecedor_modelo(uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public._skus_calc_ref_tipo(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._skus_calc_ref_tipo(uuid, text, text) TO service_role;

REVOKE EXECUTE ON FUNCTION public._exportar_produtos_core(uuid, text, text, text[], text[], integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_produtos_core(uuid, text, text, text[], text[], integer, integer) TO service_role;

REVOKE EXECUTE ON FUNCTION public._exportar_armario_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_armario_core(uuid, uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public._integracao_retrato_core(uuid, text[], jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._integracao_retrato_core(uuid, text[], jsonb) TO service_role;

DO $pos$
DECLARE
  r record;
  v text;
BEGIN
  IF to_regprocedure('public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb)') IS NOT NULL THEN
    RAISE EXCEPTION 'sku_forn810_pos: overload antigo de _sku_resolver (7 args) ainda existe' USING ERRCODE = 'P0001';
  END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public._sku_config_normaliza(jsonb)', '4668ac6e40fd83e7e70f85534d225215'),
      ('public._sku_resolver(jsonb,text,jsonb,jsonb,text,text,jsonb,jsonb)', 'c10de08aeecb1cf58419463c8ae941fe'),
      ('public._sku_fornecedor_modelo(uuid)', 'ff66c95e72c89a73eb6c0c0226eeb06e'),
      ('public._skus_calc_ref_tipo(uuid,text,text)', '6cf883691276d3689194f6feb8a4a5be'),
      ('public._exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)', 'ae3ee37205dd6dd3d90b5aefc02a3bf0'),
      ('public._exportar_armario_core(uuid,uuid)', '536dfad8db1e8a5329b447f218e43d31'),
      ('public._integracao_retrato_core(uuid,text[],jsonb)', '451368f5fe44e82d06751ff8f59ad78f')
    ) AS x(sig, depois) LOOP
    v := md5(pg_get_functiondef(to_regprocedure(r.sig)));
    IF v <> r.depois THEN
      RAISE EXCEPTION 'sku_forn810_pos: % md5 inesperado (%)', r.sig, v USING ERRCODE = 'P0001';
    END IF;
    IF has_function_privilege('anon', r.sig, 'EXECUTE')
       OR has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'sku_forn810_pos: ACL vazada em %', r.sig USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
END
$pos$;

NOTIFY pgrst, 'reload schema';
COMMIT;
