-- Inverso de supabase/migrations/20261225100000_direcionamento_plano_comprado.sql (Reforma do Direcionamento, rework T1).
-- Devolve o texto de ANTES de _direcionamento_plano_modelo_core (md5 f7d64d00d6219b56e2caec24252e3590): o comprado volta a plano NULL + motivo 'comprado'.
-- Guarda: so roda sobre o DEPOIS da ida (274161a52bf6f063cd174acb182e822a) ou sobre o proprio ANTES (idempotente).
-- Trava: SO CREATE OR REPLACE de funcao (nenhuma trava de tabela).
-- Aplicar fora de transacao: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';
SET LOCAL check_function_bodies = off;

DO $guarda$
DECLARE
  v text;
BEGIN
  v := md5(pg_get_functiondef(to_regprocedure('public._direcionamento_plano_modelo_core(uuid,uuid)')));
  IF v IS NULL OR v NOT IN ('274161a52bf6f063cd174acb182e822a', 'f7d64d00d6219b56e2caec24252e3590') THEN
    RAISE EXCEPTION 'direcionamento_plano_comprado_down: _direcionamento_plano_modelo_core com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

CREATE OR REPLACE FUNCTION public._direcionamento_plano_modelo_core(_modelo_id uuid, _tenant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_colecao text;
  v_colecao_id uuid;
  v_subcolecao text;
  v_origem text;
  v_tipo text;
  v_direcionados bigint := 0;
  v_base jsonb;
  v_slot uuid;
  v_tamanhos jsonb;
  v_plano jsonb;
BEGIN
  -- Distribuição por produto (20261006100000, spec R21/R38): o PLANO SALVO do Plan. Tecido para o Direcionamento, por
  -- modelo, só leitura. NÃO é gate de nada (invariante #10 — o Confirmar segue comparando com a Grade Real).
  SELECT NULLIF(btrim(m.colecao), ''), m.colecao_id, NULLIF(btrim(m.subcolecao), ''),
         COALESCE(NULLIF(m.origem, ''), 'interno'), CASE WHEN m.tamanho_tipo = 'numero' THEN 'numero' ELSE 'letra' END
    INTO v_colecao, v_colecao_id, v_subcolecao, v_origem, v_tipo
  FROM modelos m
  WHERE m.id = _modelo_id AND m.tenant_id = _tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Modelo não encontrado' USING ERRCODE = 'P0001';
  END IF;
  -- Coleção-texto sem colecao_id (legado): resolve como a RPC antiga (PR18 — nota N2 do G-plano).
  IF v_colecao_id IS NULL AND v_colecao IS NOT NULL THEN
    SELECT c.id INTO v_colecao_id FROM colecoes c
     WHERE c.tenant_id = _tenant AND public._import_nome_norm(c.nome) = public._import_nome_norm(v_colecao)
     ORDER BY c.created_at LIMIT 1;
  END IF;

  -- "X modelos direcionados" (P-16 = C): a mesma conta da RPC antiga direcionamento_resumo_subcolecao.
  IF v_subcolecao IS NOT NULL THEN
    SELECT count(DISTINCT m2.id) INTO v_direcionados
    FROM modelos m2
    JOIN cad c ON c.modelo_id = m2.id
    WHERE m2.tenant_id = _tenant
      AND NULLIF(btrim(m2.colecao), '') IS NOT DISTINCT FROM v_colecao
      AND NULLIF(btrim(m2.subcolecao), '') IS NOT DISTINCT FROM v_subcolecao
      AND c.direcionamento_status = 'separado';
  END IF;
  v_base := jsonb_build_object('subcolecao', v_subcolecao, 'direcionados', v_direcionados);

  IF NOT public.tenant_module_enabled('distribuicao') THEN
    RETURN v_base || jsonb_build_object('plano', NULL, 'motivo_sem_plano', 'modulo_desligado');
  END IF;
  IF v_origem IN ('revenda', 'importado') THEN
    RETURN v_base || jsonb_build_object('plano', NULL, 'motivo_sem_plano', 'comprado');
  END IF;

  -- Slot do plano da COLEÇÃO ATUAL do modelo (prefere o que tem distribuição).
  SELECT sl.id INTO v_slot
  FROM plan_tecido_slots sl
  JOIN plan_tecido_linhas l ON l.id = sl.linha_ref_id
  JOIN plan_tecido_subcolecoes s ON s.id = l.sub_id
  JOIN plan_tecido p ON p.id = s.plan_id
  WHERE sl.modelo_id = _modelo_id AND sl.tenant_id = _tenant AND p.colecao_id = v_colecao_id
  ORDER BY EXISTS (SELECT 1 FROM plan_tecido_materiais pm
                     JOIN plan_tecido_variantes pv ON pv.material_id = pm.id
                    WHERE pm.slot_id = sl.id AND pm.tipo = 'tecido' AND pm.numero = 1
                      AND pv.distribuicao <> '{}'::jsonb) DESC,
           sl.slot_index, sl.id
  LIMIT 1;
  IF v_slot IS NULL THEN
    RETURN v_base || jsonb_build_object('plano', NULL, 'motivo_sem_plano', 'sem_plano_tecido');
  END IF;

  SELECT tc.tamanhos_grade INTO v_tamanhos FROM tenant_config tc WHERE tc.tenant_id = _tenant;
  v_tamanhos := COALESCE(v_tamanhos, '["34|PPP","36|PP","38|P","40|M","42|G","44|GG"]'::jsonb);

  WITH t1 AS (   -- cores do Tecido 1 do plano COM distribuição; variante_numero = ordem da variante no Tecido 1 do BOM
    SELECT pv.variante_tecido_id, pv.ordem, pv.distribuicao,
           COALESCE(c1.nome, c2.nome)::text AS cor_nome, COALESCE(a1.nome, a2.nome)::text AS apelido_nome,
           (SELECT min(mv.ordem) FROM modelo_tecido_variantes mv
              JOIN modelo_tecidos mt ON mt.id = mv.modelo_tecido_id
             WHERE mt.modelo_id = _modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1
               AND mv.variante_tecido_id = pv.variante_tecido_id) AS variante_numero
    FROM plan_tecido_materiais pm
    JOIN plan_tecido_variantes pv ON pv.material_id = pm.id
    LEFT JOIN variantes_tecido vt ON vt.id = pv.variante_tecido_id
    LEFT JOIN cores c1 ON c1.id = vt.cor_id
    LEFT JOIN cores_apelido a1 ON a1.id = vt.cor_apelido_id
    LEFT JOIN cores c2 ON c2.id = pv.cor_id
    LEFT JOIN cores_apelido a2 ON a2.id = pv.cor_apelido_id
    WHERE pm.slot_id = v_slot AND pm.tipo = 'tecido' AND pm.numero = 1
      AND jsonb_typeof(pv.distribuicao) = 'object' AND pv.distribuicao <> '{}'::jsonb
  ), cel AS (   -- 1 linha por (cor × loja), grade saneada (inteiro >= 0, T4 fix1 · F2: até 9 dígitos —
                 -- cabe em int4 com folga; um valor MAIOR na célula é IGNORADO em vez de estourar a RPC inteira)
    SELECT t1.variante_numero, t1.ordem, t1.cor_nome, t1.apelido_nome,
           CASE WHEN d.key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (d.key)::uuid END AS loja_id, -- PR18/N3
           COALESCE((SELECT jsonb_object_agg(g.key, round((g.value)::numeric)::int)
                       FROM jsonb_each_text(CASE WHEN jsonb_typeof(d.value -> 'grades') = 'object'
                                                 THEN d.value -> 'grades' ELSE '{}'::jsonb END) g
                      WHERE g.value ~ '^[0-9]{1,9}([.][0-9]+)?$'), '{}'::jsonb) AS grades
    FROM t1
    CROSS JOIN LATERAL jsonb_each(t1.distribuicao) d
    WHERE d.key ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ), cel_ok AS (   -- só lojas desta loja (tenant) que ainda existem no cadastro
    SELECT cel.*, ld.nome AS loja_nome, ld.ativo, ld.is_default, ld.ordem AS loja_ordem,
           (SELECT COALESCE(sum((g.value)::int), 0) FROM jsonb_each_text(cel.grades) g) AS total
    FROM cel
    JOIN lojas_direcionamento ld ON ld.id = cel.loja_id AND ld.tenant_id = _tenant
  )
  SELECT jsonb_build_object(
    'tamanho_tipo', v_tipo,
    'tamanhos', v_tamanhos,
    'lojas', COALESCE((SELECT jsonb_agg(jsonb_build_object('loja_id', x.loja_id, 'nome', x.loja_nome, 'ativo', x.ativo,
                                                          'is_default', x.is_default, 'ordem', x.loja_ordem)
                                        ORDER BY x.is_default DESC, x.loja_ordem NULLS LAST, x.loja_nome)
                       FROM (SELECT DISTINCT loja_id, loja_nome, ativo, is_default, loja_ordem FROM cel_ok) x), '[]'::jsonb),
    'variantes', COALESCE((SELECT jsonb_agg(jsonb_build_object('variante_numero', t.variante_numero,
                                                              'variante_tecido_id', t.variante_tecido_id,
                                                              'cor_nome', t.cor_nome, 'apelido_nome', t.apelido_nome)
                                            ORDER BY t.variante_numero NULLS LAST, t.ordem)
                           FROM t1 t), '[]'::jsonb),
    'celulas', COALESCE((SELECT jsonb_agg(jsonb_build_object('loja_id', c.loja_id, 'variante_numero', c.variante_numero,
                                                            'grades', c.grades)
                                          ORDER BY c.variante_numero, c.is_default DESC, c.loja_ordem NULLS LAST)
                         FROM cel_ok c WHERE c.variante_numero IS NOT NULL), '[]'::jsonb),
    'sem_correspondencia', COALESCE((SELECT jsonb_agg(jsonb_build_object('cor_nome', s.cor_nome, 'apelido_nome', s.apelido_nome,
                                                                        'total', s.total) ORDER BY s.ordem)
                                     FROM (SELECT c.ordem, c.cor_nome, c.apelido_nome, sum(c.total) AS total
                                             FROM cel_ok c WHERE c.variante_numero IS NULL
                                            GROUP BY c.ordem, c.cor_nome, c.apelido_nome) s), '[]'::jsonb)
  ) INTO v_plano;

  IF jsonb_array_length(v_plano -> 'variantes') = 0 THEN
    RETURN v_base || jsonb_build_object('plano', NULL, 'motivo_sem_plano', 'sem_distribuicao');
  END IF;
  RETURN v_base || jsonb_build_object('plano', v_plano, 'motivo_sem_plano', NULL);
END $function$;

COMMIT;
