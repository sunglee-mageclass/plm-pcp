-- Exportar dados > Visao Geral - grade de tamanhos editavel - Task 2 (ESCRITA). Cria public.exportar_salvar_grades(_itens jsonb) RETURNS jsonb.
-- Spec/plano: .superpowers/sdd/2026-11-26-exportar-grade-tamanhos-colunas/ (spec 4b, task-2-brief.md). Molde: exportar_salvar_produtos (20261215110000).
--   Grava a QUANTIDADE PLANEJADA (modelo_grades) por cor x tamanho, SO de produtos de REVENDA (interno/importado = frente futura).
--   Entrada: [{modelo_id, rev, grades:[{variante_numero, grades:{<tam>:qtd}}]}] (teto 50). Saida: ARRAY jsonb, 1 objeto por item (ordem de modelo_id):
--     {modelo_id, status:'salvo', rev_novo} | {modelo_id, status:'conflito'} | {modelo_id, status:'erro', motivo}.
--     motivos fixos (ASCII, o front traduz): 'nao_encontrado_nesta_loja', 'grade_so_revenda', 'variante_inexistente'; qualquer trava P0001/42501
--     que o _core ou os gatilhos levantem sai como left(SQLERRM, 200).
--   REUSA _salvar_grade_revenda_core (20260811130000 / 20261121100000): ele faz o DELETE + reinsert de modelo_grades, a trava de rev (P0409) e a
--   auditoria "Grade (revenda)". Esta RPC so (1) faz o portao, (2) valida a estrutura, (3) pre-checa cada item para um relato limpo e
--   (4) normaliza as celulas antes de chamar o _core. O _core revalida rev/origem/loja (redundancia segura).
--   1. Portao: tenant = get_user_tenant_id() (NUNCA vem do cliente); modulo produto_acabado ligado (mesmo portao do wrapper salvar_grade_revenda,
--      42501); _seg_exige_pagina(exportar_dados | criacao_planejamento | criacao_desenvolvimento) = OU entre paginas. Antes de qualquer escrita.
--   2. Estrutura (a chamada INTEIRA recusa, P0001 ASCII, nada grava): array, max 50, modelo_id uuid, sem repetido, rev inteiro, e por item
--      `grades` = ARRAY NAO VAZIO de {variante_numero inteiro >= 1 (sem repetir no item), grades objeto}; celula = inteiro >= 0, null ou ''.
--      (grades ausente/vazio recusa: o _core apaga TODA a grade antes de reinserir - um payload quebrado nao pode zerar o produto.)
--   3. Por item (ordem de modelo_id = ordem estavel de locks): FOR UPDATE em modelos da loja. Nao achou = erro 'nao_encontrado_nesta_loja'
--      (igual p/ outra loja e inexistente). rev IS DISTINCT FROM rev_base (inclui ausente) = 'conflito' SEM raise. origem <> 'revenda' =
--      erro 'grade_so_revenda' (nada tocado). variante_numero que nao e variante (ordem) do produto acabado do modelo = 'variante_inexistente'.
--   4. 0/vazio/null num tamanho ZERA aquele tamanho: as celulas sao normalizadas para so as > 0 (+ grade_total = soma) e o _core apaga/regrava a
--      linha da variante inteira; variante so com zeros nao deixa linha. Tamanho que o cliente nao manda tambem some (estado COMPLETO por save).
--   5. Relato parcial: o _core roda num bloco BEGIN..EXCEPTION (sub-savepoint). Captura SO P0409 (conflito), 42501 e P0001 (travas/validacoes
--      esperadas). NAO ha WHEN OTHERS: erro de infra (55P03/40P01/23xxx) PROPAGA e aborta a chamada.
--   6. NAO liga GUC de sistema. rev: o gatilho trg_colab_rev faz rev + 1; rev_novo e lido depois.
-- ASSINATURA NOVA, sem substituir nada. Idempotente (CREATE OR REPLACE). Trava: so catalogo. Nada em auth/storage/realtime.
-- Volta: supabase/rollback/20261216110000_exportar_salvar_grades_down.sql (DROP FUNCTION). Banco ANTES do site.
-- Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '3s';

DO $guarda$
BEGIN
  IF to_regprocedure('public.get_user_tenant_id()') IS NULL
     OR to_regprocedure('public._seg_exige_pagina(text[])') IS NULL
     OR to_regprocedure('public.tenant_module_enabled(text)') IS NULL
     OR to_regprocedure('public._salvar_grade_revenda_core(uuid,jsonb,integer)') IS NULL THEN
    RAISE EXCEPTION 'exportar_salvar_grades_dep: falta uma funcao da qual a gravacao depende' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public.exportar_salvar_grades(_itens jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public.get_user_tenant_id();
  v_itens jsonb := coalesce(_itens, '[]'::jsonb);
  m record;
  r record;
  it record;
  g jsonb;
  c record;
  v_norm jsonb;
  v_vn integer;
  v_out jsonb := '[]'::jsonb;
  v_rev_novo integer;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE = 'P0001';
  END IF;
  IF NOT public.tenant_module_enabled('produto_acabado') THEN
    RAISE EXCEPTION 'modulo_desligado: produto_acabado' USING ERRCODE = '42501';
  END IF;
  PERFORM public._seg_exige_pagina('exportar_dados', 'criacao_planejamento', 'criacao_desenvolvimento');

  IF jsonb_typeof(v_itens) <> 'array' OR jsonb_array_length(v_itens) > 50 THEN
    RAISE EXCEPTION 'Envie no maximo 50 produtos por vez.' USING ERRCODE = 'P0001';
  END IF;
  -- modelo_id de cada item: string com cara de uuid, ANTES de qualquer cast
  IF jsonb_array_length(v_itens) > 0
     AND (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'modelo_id') IS DISTINCT FROM 'string'
                                       OR NOT (e.x ->> 'modelo_id' ~* '^(\{[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}|[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})$'))
            FROM jsonb_array_elements(v_itens) AS e(x)) > 0 THEN
    RAISE EXCEPTION 'Envie o modelo_id de cada produto.' USING ERRCODE = 'P0001';
  END IF;
  IF jsonb_array_length(v_itens) > 0 AND (SELECT count(*) FROM jsonb_array_elements(v_itens) AS e(x)) <>
     (SELECT count(DISTINCT (e.x ->> 'modelo_id')::uuid) FROM jsonb_array_elements(v_itens) AS e(x)) THEN
    RAISE EXCEPTION 'Produto repetido na lista - envie cada produto uma vez so.' USING ERRCODE = 'P0001';
  END IF;
  -- rev, quando presente e nao-null: inteiro dentro do range de int32
  IF (SELECT count(*) FILTER (WHERE jsonb_typeof(e.x -> 'rev') NOT IN ('null')
                                  AND (jsonb_typeof(e.x -> 'rev') <> 'number'
                                       OR (e.x -> 'rev')::text::numeric NOT BETWEEN -2147483648 AND 2147483647
                                       OR trunc((e.x -> 'rev')::text::numeric) <> (e.x -> 'rev')::text::numeric))
        FROM jsonb_array_elements(v_itens) AS e(x)
       WHERE e.x ? 'rev') > 0 THEN
    RAISE EXCEPTION 'A revisao (rev) precisa ser um numero inteiro.' USING ERRCODE = 'P0001';
  END IF;

  -- estrutura das grades de TODOS os itens, antes de qualquer escrita
  FOR it IN SELECT e.x AS x FROM jsonb_array_elements(v_itens) AS e(x) LOOP
    IF jsonb_typeof(it.x -> 'grades') IS DISTINCT FROM 'array' OR jsonb_array_length(it.x -> 'grades') = 0 THEN
      RAISE EXCEPTION 'exportar_grades_invalidas: envie grades (lista de variantes) em cada produto' USING ERRCODE = 'P0001';
    END IF;
    FOR g IN SELECT value FROM jsonb_array_elements(it.x -> 'grades') LOOP
      IF jsonb_typeof(g) <> 'object'
         OR jsonb_typeof(g -> 'variante_numero') IS DISTINCT FROM 'number'
         OR (g -> 'variante_numero')::text::numeric < 1
         OR (g -> 'variante_numero')::text::numeric > 1000
         OR trunc((g -> 'variante_numero')::text::numeric) <> (g -> 'variante_numero')::text::numeric
         OR jsonb_typeof(g -> 'grades') IS DISTINCT FROM 'object' THEN
        RAISE EXCEPTION 'exportar_grades_invalidas: variante_numero/grades invalidos' USING ERRCODE = 'P0001';
      END IF;
      FOR c IN SELECT k.key, k.value FROM jsonb_each(g -> 'grades') AS k(key, value) LOOP
        IF NOT (jsonb_typeof(c.value) = 'null'
                OR (jsonb_typeof(c.value) = 'string' AND c.value #>> '{}' = '')
                OR (jsonb_typeof(c.value) = 'number'
                    AND (c.value #>> '{}')::numeric BETWEEN 0 AND 10000000
                    AND trunc((c.value #>> '{}')::numeric) = (c.value #>> '{}')::numeric)) THEN
          RAISE EXCEPTION 'exportar_grades_invalidas: quantidade invalida em %', c.key USING ERRCODE = 'P0001';
        END IF;
      END LOOP;
    END LOOP;
    IF (SELECT count(*) FROM jsonb_array_elements(it.x -> 'grades')) <>
       (SELECT count(DISTINCT (e.value -> 'variante_numero')::text::numeric) FROM jsonb_array_elements(it.x -> 'grades') AS e(value)) THEN
      RAISE EXCEPTION 'exportar_grades_invalidas: variante repetida no produto' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  FOR r IN
    SELECT (e.x ->> 'modelo_id')::uuid AS modelo_id,
           (e.x ->> 'rev')::numeric::integer AS rev_base, e.x -> 'grades' AS grades
      FROM jsonb_array_elements(v_itens) AS e(x)
     ORDER BY (e.x ->> 'modelo_id')::uuid
  LOOP
    SELECT x.rev, x.origem INTO m FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant FOR UPDATE;
    IF NOT FOUND THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'nao_encontrado_nesta_loja');
      CONTINUE;
    END IF;
    IF m.rev IS DISTINCT FROM r.rev_base THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      CONTINUE;
    END IF;
    IF m.origem IS DISTINCT FROM 'revenda' THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'grade_so_revenda');
      CONTINUE;
    END IF;
    -- toda variante enviada tem de ser uma cor (ordem) do produto acabado deste modelo
    v_vn := NULL;
    SELECT (e.value -> 'variante_numero')::text::numeric::integer INTO v_vn
      FROM jsonb_array_elements(r.grades) AS e(value)
     WHERE NOT EXISTS (SELECT 1 FROM public.produtos_acabados pa
                         JOIN public.produto_acabado_variantes v ON v.produto_acabado_id = pa.id
                        WHERE pa.modelo_id = r.modelo_id AND pa.tenant_id = v_tenant
                          AND v.ordem = (e.value -> 'variante_numero')::text::numeric::integer)
     LIMIT 1;
    IF v_vn IS NOT NULL THEN
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', 'variante_inexistente');
      CONTINUE;
    END IF;

    -- normaliza: so celulas > 0 (zero/vazio/null ZERA o tamanho) + grade_total = soma
    SELECT coalesce(jsonb_agg(jsonb_build_object('variante_numero', n.vn, 'grades', n.cel, 'grade_total', n.tot) ORDER BY n.vn), '[]'::jsonb)
      INTO v_norm
      FROM (SELECT (e.value -> 'variante_numero')::text::numeric::integer AS vn,
                   coalesce((SELECT jsonb_object_agg(k.key, k.value) FROM jsonb_each(e.value -> 'grades') AS k(key, value)
                              WHERE jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric > 0), '{}'::jsonb) AS cel,
                   coalesce((SELECT sum((k.value #>> '{}')::numeric) FROM jsonb_each(e.value -> 'grades') AS k(key, value)
                              WHERE jsonb_typeof(k.value) = 'number' AND (k.value #>> '{}')::numeric > 0), 0) AS tot
              FROM jsonb_array_elements(r.grades) AS e(value)) n;

    BEGIN  -- sub-savepoint por item: uma trava recusa SO este item (relato parcial)
      PERFORM public._salvar_grade_revenda_core(r.modelo_id, v_norm, r.rev_base);
      SELECT x.rev INTO v_rev_novo FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant;
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'salvo', 'rev_novo', v_rev_novo);
    EXCEPTION
      -- SO as esperadas. Nada de WHEN OTHERS: erro de infra (55P03, 40P01, 23xxx...) propaga e aborta a chamada.
      WHEN SQLSTATE 'P0409' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'conflito');
      WHEN SQLSTATE '42501' OR SQLSTATE 'P0001' THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status', 'erro', 'motivo', left(SQLERRM, 200));
    END;
  END LOOP;
  RETURN coalesce(v_out, '[]'::jsonb);
END
$function$;

REVOKE EXECUTE ON FUNCTION public.exportar_salvar_grades(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exportar_salvar_grades(jsonb) TO authenticated, service_role;

COMMENT ON FUNCTION public.exportar_salvar_grades(jsonb) IS
  'Exportar dados editavel: grava a grade PLANEJADA por cor x tamanho de produtos de REVENDA ([{modelo_id, rev, grades:[{variante_numero, grades}]}], max 50), reusa _salvar_grade_revenda_core, rev por item, relato parcial {modelo_id,status,rev_novo|motivo}.';

DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public.exportar_salvar_grades(jsonb)', 'EXECUTE')
     OR has_function_privilege('public', 'public.exportar_salvar_grades(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.exportar_salvar_grades(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'exportar_salvar_grades_pos: ACL errada em exportar_salvar_grades' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;

NOTIFY pgrst, 'reload schema';
