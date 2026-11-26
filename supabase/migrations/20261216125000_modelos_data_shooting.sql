-- Exportar dados - Tecido/Shooting, Task 1 (BANCO). Coluna modelos.data_shooting (date, aditiva) + data_shooting na LISTA FECHADA de
-- public.exportar_salvar_produtos(jsonb). Spec: docs/superpowers/specs/2026-11-26-exportar-tecido-shooting-design.md s4b.
--   1. ALTER TABLE modelos ADD COLUMN IF NOT EXISTS data_shooting date: aditiva, sem default/backfill (so catalogo, ms). SEM grant de
--      UPDATE ao cliente: a edicao vai SO pela RPC DEFINER (o gatilho de pagina de modelos nao morde dentro dela; o portao da RPC vale).
--   2. exportar_salvar_produtos: corpo IDENTICO ao da 20261215110000 + (a) 'data_shooting' em v_chaves_ok (19 colunas), FORA de
--      v_txt/v_num/v_ids; (b) ramo de DATA na validacao do item: tipo string/null; vazio/so espaco = limpa (null); senao o cast ::date
--      num sub-bloco que traduz 22007/22008/22P02 em P0001 'data_invalida' (ASCII) -> o item vira status 'erro' (relato parcial), nada
--      grava, os outros itens salvam; (c) no UPDATE: data_shooting = CASE WHEN v_c ? 'data_shooting' ... ELSE data_shooting END
--      (ausente = nao mexe). Page-guard, rev/P0409->conflito, origem, EXCEPTION so 42501/P0001, teto 50: intactos.
-- Guarda md5 do corpo vivo (antes = 20261215110000; depois = este). Trava: so catalogo. Banco ANTES do site.
-- Volta: supabase/rollback/20261216125000_modelos_data_shooting_down.sql (devolve o corpo; a coluna FICA).
-- Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
DECLARE v_md5 text; v_has boolean;
BEGIN
  IF to_regprocedure('public.exportar_salvar_produtos(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'shooting_dep: exportar_salvar_produtos(jsonb) nao existe (aplique a 20261215110000)' USING ERRCODE = 'P0001';
  END IF;
  SELECT md5(pg_get_functiondef('public.exportar_salvar_produtos(jsonb)'::regprocedure)),
         pg_get_functiondef('public.exportar_salvar_produtos(jsonb)'::regprocedure) LIKE '%data_shooting%'
    INTO v_md5, v_has;
  -- idempotente: ja com data_shooting = reaplicar e ok; sem ela, o corpo tem de ser o da 20261215110000
  IF NOT v_has AND v_md5 <> '72a6945a510e13e11d9b64fe5a42c66a' THEN
    RAISE EXCEPTION 'shooting_guarda: exportar_salvar_produtos difere da 20261215110000 (md5 %)', v_md5 USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

ALTER TABLE public.modelos ADD COLUMN IF NOT EXISTS data_shooting date;
COMMENT ON COLUMN public.modelos.data_shooting IS 'Data do shooting (fotos) do produto. Gravada so por exportar_salvar_produtos (DEFINER); sem grant de UPDATE ao cliente.';

CREATE OR REPLACE FUNCTION public.exportar_salvar_produtos(_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_itens jsonb := coalesce(_itens, '[]'::jsonb);
  -- lista fechada: colunas de modelos que a grade pode gravar (qualquer outra = campo desconhecido)
  v_chaves_ok text[] := ARRAY['nome', 'preco_venda', 'preco_atacado', 'preco_anterior', 'peso_kg', 'ncm', 'titulo_pagina',
                              'descricao_produto', 'comprimento_cm', 'largura_cm', 'altura_cm', 'subcolecao',
                              'categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'colecao', 'colecao_id', 'linha_id',
                              'data_shooting'];
  v_txt text[] := ARRAY['nome', 'ncm', 'titulo_pagina', 'descricao_produto', 'subcolecao', 'colecao'];
  v_num text[] := ARRAY['preco_venda', 'preco_atacado', 'preco_anterior', 'peso_kg', 'comprimento_cm', 'largura_cm', 'altura_cm'];
  v_ids text[] := ARRAY['categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'colecao_id', 'linha_id'];
  m public.modelos%ROWTYPE;
  r record;
  v_c jsonb;
  v_k text;
  v_v text;
  v_ok boolean;
  v_out jsonb := '[]'::jsonb;
  v_rev integer;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._seg_exige_pagina('exportar_dados', 'criacao_planejamento', 'criacao_desenvolvimento');

  IF jsonb_typeof(v_itens) <> 'array' OR jsonb_array_length(v_itens) > 50 THEN
    RAISE EXCEPTION 'Envie no maximo 50 produtos por vez.' USING ERRCODE = 'P0001';
  END IF;
  -- modelo_id de cada item: string com cara de uuid (o MESMO formato que o cast ::uuid aceita), ANTES de qualquer cast
  IF jsonb_array_length(v_itens) > 0
     AND (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                       OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
            FROM jsonb_array_elements(v_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  -- produto repetido (comparado por ::uuid): o DISTINCT ON abaixo tornaria o recorte nao-deterministico
  IF jsonb_array_length(v_itens) > 0 AND (SELECT count(*) FROM jsonb_array_elements(v_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(v_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista - envie cada produto uma vez so.' USING ERRCODE = 'P0001';
  END IF;
  -- rev, quando presente e nao-null: numero inteiro dentro do range de int32 (sem 22P02/22003 cru)
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'rev') NOT IN ('null')
                                  AND (jsonb_typeof(e.x -> 'rev') <> 'number'
                                       OR (e.x -> 'rev')::text::numeric NOT BETWEEN -2147483648 AND 2147483647
                                       OR trunc((e.x -> 'rev')::text::numeric) <> (e.x -> 'rev')::text::numeric))
        FROM jsonb_array_elements(v_itens) AS e(x)
       WHERE e.x ? 'rev') > 0 THEN
    RAISE EXCEPTION 'A revisao (rev) precisa ser um numero inteiro.' USING ERRCODE = 'P0001';
  END IF;
  -- LISTA FECHADA para TODOS os itens, antes de qualquer escrita: campos tem de ser objeto e so com chaves da lista
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_itens) AS e(x)
              WHERE e.x ? 'campos'
                AND (jsonb_typeof(e.x -> 'campos') <> 'object'
                     OR EXISTS (SELECT 1 FROM jsonb_object_keys(e.x -> 'campos') AS k(k) WHERE k.k <> ALL(v_chaves_ok)))) THEN
    RAISE EXCEPTION 'exportar_campo_desconhecido' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN
    SELECT DISTINCT ON ((e.x ->> 'modelo_id')::uuid) (e.x ->> 'modelo_id')::uuid AS modelo_id,
           (e.x ->> 'rev')::numeric::integer AS rev_base, coalesce(e.x -> 'campos', '{}'::jsonb) AS campos
      FROM jsonb_array_elements(v_itens) AS e(x)
     ORDER BY (e.x ->> 'modelo_id')::uuid
  LOOP
    v_c := r.campos;
    IF NOT EXISTS (SELECT 1 FROM jsonb_object_keys(v_c)) THEN
      CONTINUE;  -- item sem campo nenhum: pulado por inteiro (sem lock, sem rev, sem linha no relato)
    END IF;

    SELECT * INTO m FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'nao_encontrado_nesta_loja');
      CONTINUE;
    END IF;
    IF m.rev IS DISTINCT FROM r.rev_base THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      CONTINUE;
    END IF;

    BEGIN  -- sub-savepoint por item: uma trava/validacao recusa SO este item (relato parcial)
      -- ---- validacoes de valor (como integracao_salvar), tudo P0001 em PT-ASCII ANTES do UPDATE ----
      IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value)
                  WHERE e.key = ANY(v_txt) AND jsonb_typeof(e.value) NOT IN ('string', 'null')) THEN
        RAISE EXCEPTION 'Valor de texto invalido.' USING ERRCODE = 'P0001';
      END IF;
      IF v_c ? 'nome' AND nullif(btrim(coalesce(v_c ->> 'nome', '')), '') IS NULL THEN
        RAISE EXCEPTION 'O nome nao pode ficar vazio.' USING ERRCODE = 'P0001';
      END IF;
      IF (v_c ? 'nome' AND length(btrim(v_c ->> 'nome')) > 255) OR (v_c ? 'colecao' AND length(btrim(coalesce(v_c ->> 'colecao', ''))) > 255) THEN
        RAISE EXCEPTION 'Texto muito longo (maximo 255 caracteres).' USING ERRCODE = 'P0001';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value) WHERE e.key = ANY(v_num)
                  AND NOT CASE WHEN jsonb_typeof(e.value) = 'null' THEN true
                               WHEN jsonb_typeof(e.value) = 'number' THEN (e.value #>> '{}')::numeric >= 0
                               ELSE false END) THEN
        RAISE EXCEPTION 'Valor numerico invalido (use numero maior ou igual a zero).' USING ERRCODE = 'P0001';
      END IF;
      -- numero fora da escala da coluna (numeric(10,3) peso; (10,2) medidas; (12,2) preco anterior/atacado) = P0001, nunca 22003 cru;
      -- preco_venda nao tem escala fixa: mesma faixa de negocio do molde (10^10)
      IF EXISTS (SELECT 1 FROM jsonb_each(v_c) AS e(key, value)
                  WHERE jsonb_typeof(e.value) = 'number'
                    AND ((e.key = 'peso_kg' AND abs(round((e.value #>> '{}')::numeric, 3)) >= 10.0 ^ (10 - 3))
                      OR (e.key IN ('comprimento_cm', 'largura_cm', 'altura_cm')
                          AND abs(round((e.value #>> '{}')::numeric, 2)) >= 10.0 ^ (10 - 2))
                      OR (e.key IN ('preco_anterior', 'preco_atacado', 'preco_venda')
                          AND abs(round((e.value #>> '{}')::numeric, 2)) >= 10.0 ^ (12 - 2)))) THEN
        RAISE EXCEPTION 'Valor numerico fora da faixa permitida para este campo.' USING ERRCODE = 'P0001';
      END IF;
      -- data_shooting: DATA (ramo proprio, fora de v_txt/v_num/v_ids). null/''/so espaco limpa; senao string que parseia como date.
      -- Data invalida (ex.: 32/13/2026) = P0001 data_invalida: SO este item vira erro (relato parcial), nada grava.
      IF v_c ? 'data_shooting' THEN
        IF jsonb_typeof(v_c -> 'data_shooting') NOT IN ('string', 'null') THEN
          RAISE EXCEPTION 'data_invalida' USING ERRCODE = 'P0001';
        END IF;
        IF nullif(btrim(coalesce(v_c ->> 'data_shooting', '')), '') IS NOT NULL THEN
          BEGIN
            PERFORM btrim(v_c ->> 'data_shooting')::date;
          EXCEPTION WHEN SQLSTATE '22007' OR SQLSTATE '22008' OR SQLSTATE '22P02' THEN
            RAISE EXCEPTION 'data_invalida' USING ERRCODE = 'P0001';
          END;
        END IF;
      END IF;
      -- ids de taxonomia/colecao/linha: null/'' limpa; senao uuid valido E DESTA loja (a FK nao garante o tenant)
      FOR v_k IN SELECT k.k FROM jsonb_object_keys(v_c) AS k(k) WHERE k.k = ANY(v_ids) ORDER BY 1 LOOP
        IF jsonb_typeof(v_c -> v_k) = 'null' OR (v_c ->> v_k) = '' THEN
          CONTINUE;
        END IF;
        IF jsonb_typeof(v_c -> v_k) <> 'string'
           OR NOT ((v_c ->> v_k) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') THEN
          RAISE EXCEPTION 'Identificador invalido em %.', v_k USING ERRCODE = 'P0001';
        END IF;
        v_v := v_c ->> v_k;
        v_ok := CASE v_k
          WHEN 'categoria_principal_id' THEN EXISTS (SELECT 1 FROM public.categorias_produto t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'subcategoria1_id' THEN EXISTS (SELECT 1 FROM public.subcategorias1_produto t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'subcategoria2_id' THEN EXISTS (SELECT 1 FROM public.subcategorias2_produto t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'colecao_id' THEN EXISTS (SELECT 1 FROM public.colecoes t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          WHEN 'linha_id' THEN EXISTS (SELECT 1 FROM public.linhas t WHERE t.id = v_v::uuid AND t.tenant_id = v_tenant)
          ELSE false END;
        IF NOT v_ok THEN
          RAISE EXCEPTION 'Valor nao encontrado nesta loja em %.', v_k USING ERRCODE = 'P0001';
        END IF;
      END LOOP;

      -- ---- UPDATE: so as chaves enviadas (CASE WHEN v_c ? 'col'); as TRAVAS do servidor (gatilhos) recusam sozinhas ----
      UPDATE public.modelos SET
        nome = CASE WHEN v_c ? 'nome' THEN btrim(v_c ->> 'nome') ELSE nome END,
        preco_venda = CASE WHEN v_c ? 'preco_venda' THEN (v_c ->> 'preco_venda')::numeric ELSE preco_venda END,
        preco_atacado = CASE WHEN v_c ? 'preco_atacado' THEN (v_c ->> 'preco_atacado')::numeric ELSE preco_atacado END,
        preco_anterior = CASE WHEN v_c ? 'preco_anterior' THEN (v_c ->> 'preco_anterior')::numeric ELSE preco_anterior END,
        peso_kg = CASE WHEN v_c ? 'peso_kg' THEN (v_c ->> 'peso_kg')::numeric ELSE peso_kg END,
        ncm = CASE WHEN v_c ? 'ncm' THEN nullif(btrim(coalesce(v_c ->> 'ncm', '')), '') ELSE ncm END,
        titulo_pagina = CASE WHEN v_c ? 'titulo_pagina' THEN nullif(btrim(coalesce(v_c ->> 'titulo_pagina', '')), '') ELSE titulo_pagina END,
        descricao_produto = CASE WHEN v_c ? 'descricao_produto' THEN nullif(btrim(coalesce(v_c ->> 'descricao_produto', '')), '') ELSE descricao_produto END,
        comprimento_cm = CASE WHEN v_c ? 'comprimento_cm' THEN (v_c ->> 'comprimento_cm')::numeric ELSE comprimento_cm END,
        largura_cm = CASE WHEN v_c ? 'largura_cm' THEN (v_c ->> 'largura_cm')::numeric ELSE largura_cm END,
        altura_cm = CASE WHEN v_c ? 'altura_cm' THEN (v_c ->> 'altura_cm')::numeric ELSE altura_cm END,
        subcolecao = CASE WHEN v_c ? 'subcolecao' THEN nullif(btrim(coalesce(v_c ->> 'subcolecao', '')), '') ELSE subcolecao END,
        categoria_principal_id = CASE WHEN v_c ? 'categoria_principal_id' THEN nullif(v_c ->> 'categoria_principal_id', '')::uuid ELSE categoria_principal_id END,
        subcategoria1_id = CASE WHEN v_c ? 'subcategoria1_id' THEN nullif(v_c ->> 'subcategoria1_id', '')::uuid ELSE subcategoria1_id END,
        subcategoria2_id = CASE WHEN v_c ? 'subcategoria2_id' THEN nullif(v_c ->> 'subcategoria2_id', '')::uuid ELSE subcategoria2_id END,
        colecao = CASE WHEN v_c ? 'colecao' THEN nullif(btrim(coalesce(v_c ->> 'colecao', '')), '') ELSE colecao END,
        colecao_id = CASE WHEN v_c ? 'colecao_id' THEN nullif(v_c ->> 'colecao_id', '')::uuid ELSE colecao_id END,
        linha_id = CASE WHEN v_c ? 'linha_id' THEN nullif(v_c ->> 'linha_id', '')::uuid ELSE linha_id END,
        data_shooting = CASE WHEN v_c ? 'data_shooting' THEN nullif(btrim(coalesce(v_c ->> 'data_shooting', '')), '')::date ELSE data_shooting END
      WHERE id = r.modelo_id AND tenant_id = v_tenant;
      SELECT x.rev INTO v_rev FROM public.modelos x WHERE x.id = r.modelo_id;
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'salvo', 'rev_novo', v_rev);
    EXCEPTION
      -- SO as travas/validacoes esperadas (42501 permissao/trava; P0001 validacao/trava de negocio). Nada de WHEN OTHERS:
      -- erro de infra (55P03, 40P01, 23xxx, 53xxx...) propaga e aborta a chamada em vez de virar "erro do item".
      WHEN SQLSTATE '42501' OR SQLSTATE 'P0001' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', left(SQLERRM, 200));
    END;
  END LOOP;
  RETURN v_out;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.exportar_salvar_produtos(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exportar_salvar_produtos(jsonb) TO authenticated, service_role;

COMMENT ON FUNCTION public.exportar_salvar_produtos(jsonb) IS
  'Exportar dados editavel: grava em massa campos de produto ([{modelo_id, rev, campos}], max 50), lista fechada de colunas (inclui data_shooting, data validada), rev por item, relato parcial {modelo_id,status,rev_novo|motivo}; as travas do servidor recusam sozinhas.';

-- pos-condicoes: ACL, coluna e corpo novo
DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE')
     OR has_function_privilege('public', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'shooting_pos: ACL errada em exportar_salvar_produtos' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'modelos' AND column_name = 'data_shooting') THEN
    RAISE EXCEPTION 'shooting_pos: coluna modelos.data_shooting nao existe' USING ERRCODE = 'P0001';
  END IF;
  IF pg_get_functiondef('public.exportar_salvar_produtos(jsonb)'::regprocedure) NOT LIKE '%data_shooting%' THEN
    RAISE EXCEPTION 'shooting_pos: corpo novo nao aplicado' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;

NOTIFY pgrst, 'reload schema';
