-- Exportar dados > Produto EDITAVEL - Task 2 (ESCRITA). Cria public.exportar_salvar_produtos(_itens jsonb) RETURNS jsonb.
-- Spec/plano: .superpowers/sdd/2026-11-25-exportar-produto-editavel/. Molde (idioma copiado): integracao_salvar (20261007140000).
--   Entrada: [{modelo_id, rev, campos:{col: valor, ...}}] (teto 50). Saida: ARRAY jsonb, 1 objeto por item (ordenado por modelo_id):
--     {modelo_id, status:'salvo', rev_novo} | {modelo_id, status:'conflito'} | {modelo_id, status:'erro', motivo}.
--   Item sem campos ({}) e PULADO (sem linha no relato, sem rev novo) - igual ao molde.
--   1. Portao: tenant = get_user_tenant_id() (NUNCA vem do cliente); _seg_exige_pagina(exportar_dados | criacao_planejamento | criacao_desenvolvimento)
--      = OU entre paginas (quem pode EDITAR qualquer uma; super admin passa). O gatilho trg_aaa_seg_pagina de modelos NAO morde aqui
--      (roda como o dono da funcao, nao como authenticated): este portao e a unica checagem de pagina - por isso e obrigatorio.
--   2. LISTA FECHADA de colunas (18). Chave fora dela, chave nao-objeto ou tenant_id no item = RAISE P0001 exportar_campo_desconhecido,
--      conferido para TODOS os itens ANTES de qualquer escrita (a chamada inteira recusa, nada grava).
--   3. Por item (ordem de modelo_id = ordem estavel de locks): FOR UPDATE em modelos (tenant = o do usuario). Nao achou = erro
--      'nao_encontrado_nesta_loja' (igual para "de outra loja" e "inexistente": nao vaza). rev IS DISTINCT FROM rev_base (inclui ausente)
--      = status 'conflito' SEM raise (relato parcial; o P0409 do molde aqui vira status).
--   4. R3 - RELATO PARCIAL: o UPDATE (e as validacoes de valor) rodam num bloco BEGIN..EXCEPTION. Captura SO os sqlstates das travas e
--      validacoes esperadas: 42501 (integracao_travado, preco/atacado/anterior sem permissao, preco_comprado_derivado) e P0001
--      (validacao de valor desta funcao, categoria_acessorio_com_pedido e demais travas P0001). NAO ha WHEN OTHERS: erro de infra
--      (lock/deadlock 55P03/40P01, disco, 23xxx de FK/CHECK etc.) PROPAGA e aborta a chamada. Por isso as FKs de taxonomia/colecao/linha
--      sao conferidas ANTES (existe E e desta loja: a FK sozinha nao garante o tenant) e viram P0001 de item, nao 23503.
--      O bloco e um sub-savepoint: um item que erra desfaz o UPDATE dele (rev e gatilhos inclusos) sem desfazer os outros.
--   5. NAO liga GUC de sistema (app.custo_sistema / app.preco_comprado_sistema / app.explosao_sistema): as travas do servidor MORDEM:
--      fn_modelo_preco_venda_gate (preco de venda/atacado/anterior por secao; comprado = preco derivado), fn_integracao_trava_modelos
--      (campos travados de produto integravel/integrado), gatilhos de categoria. preco_venda NAO e filtrado por origem aqui (o brief
--      pedia CASE por origem, o que faria o comprado "salvar" em silencio sem mudar nada): o UPDATE e tentado e a trava
--      preco_comprado_derivado recusa o item com o motivo certo.
--   6. rev: o gatilho trg_colab_rev (BEFORE UPDATE) faz rev = rev + 1; rev_novo e lido depois do UPDATE.
-- ASSINATURA NOVA, sem substituir nada. Idempotente (CREATE OR REPLACE). Trava: so catalogo. Nada em auth/storage/realtime.
-- Volta: supabase/rollback/20261215110000_exportar_salvar_produtos_down.sql (DROP FUNCTION). Banco ANTES do site.
-- Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
-- Mensagens ASCII (RAISE com acento vira erro 5xx no PostgREST em alguns caminhos).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
BEGIN
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.fn_modelo_preco_venda_gate()') IS NULL
     OR to_regprocedure('public.fn_integracao_trava_modelos()') IS NULL
     OR to_regprocedure('public.fn_colab_touch_rev()') IS NULL THEN
    RAISE EXCEPTION 'exportar_salvar_dep: falta uma funcao da qual a gravacao depende' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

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
                              'categoria_principal_id', 'subcategoria1_id', 'subcategoria2_id', 'colecao', 'colecao_id', 'linha_id'];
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
        linha_id = CASE WHEN v_c ? 'linha_id' THEN nullif(v_c ->> 'linha_id', '')::uuid ELSE linha_id END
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
  'Exportar dados editavel: grava em massa campos de produto ([{modelo_id, rev, campos}], max 50), lista fechada de colunas, rev por item, relato parcial {modelo_id,status,rev_novo|motivo}; as travas do servidor recusam sozinhas.';

-- pos-condicoes (ACL)
DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE')
     OR has_function_privilege('public', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.exportar_salvar_produtos(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'exportar_salvar_pos: ACL errada em exportar_salvar_produtos' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;

NOTIFY pgrst, 'reload schema';
