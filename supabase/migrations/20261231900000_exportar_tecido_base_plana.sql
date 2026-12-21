-- Deploy D Item 1: Exportar dados › Tecido — nivel "3" (Base plana por pedido) + filtro opcional por Entrada.
--   (1) `public._exportar_tecidos_core`: nova assinatura 6 args (`_entrada text DEFAULT NULL::text`), aceita nivel `'3'`
--       (Base plana: 1 linha = 1 combinacao variante x OC, excluindo OCs derivadas de separacao de rolo e status cancelado;
--       sem linha-pai, sem linha de mes e sem subtotal/total geral; cadastro completo repetido em toda linha; metricas
--       Recebido/A receber/Cancelado/CQ calculadas POR PEDIDO; estoque fisico/previsto/reservado devolvem NULL na base plana;
--       filtro `_entrada` sem acento/caixa aplicado SO no nivel `'3'`, sem alterar niveis `'1'` e `'2'`).
--   (2) `public.exportar_tecidos`: nova assinatura 5 args (`_entrada text DEFAULT NULL::text`), repassa `_entrada` ao `_core`.
--       Assinaturas antigas (4/5 args) sao dropadas dentro da mesma transacao (evita overloads ambiguos; chamadas antigas com
--       4 args no wrapper / 5 args no `_core` seguem funcionando pelo `DEFAULT NULL`).
-- ============================== TRAVA / HORARIO ==============================
-- SO CATALOGO (DROP FUNCTION + CREATE OR REPLACE FUNCTION + REVOKE/GRANT): zero trava de tabela de negocio, qualquer hora.
-- Requer `20261231830000_tonalidade_exportar_relatorio.sql` aplicada antes. Idempotente.
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._exportar_tecidos_core
--     ANTES (5 args): f59fbb1d419bae4def9f0d552e876a4c
--     DEPOIS (6 args): 88e5c565b03e5d1d56edd6455966a077
--   public.exportar_tecidos
--     ANTES (4 args): d7f4b1829d6786716b3e467cb2da7bf8
--     DEPOIS (5 args): 0de14c7188e526e7cb10d19c75593a84
-- ===================================================================================
-- Volta (LIFO): SITE -> `supabase/rollback/20261231900000_exportar_tecido_base_plana_down.sql` (antes da `830000_down`).
-- Aplicar: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

-- ======================================================================================================================================
-- 0) GUARDA: exatamente um overload (ANTES ou DEPOIS) de cada funcao e dependencias presentes
-- ======================================================================================================================================
DO $guarda$
DECLARE
  v text;
  c5 regprocedure := to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)');
  c6 regprocedure := to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)');
  w4 regprocedure := to_regprocedure('public.exportar_tecidos(text,text[],text[],integer)');
  w5 regprocedure := to_regprocedure('public.exportar_tecidos(text,text[],text[],integer,text)');
BEGIN
  IF c5 IS NOT NULL AND c6 IS NOT NULL THEN
    RAISE EXCEPTION 'base_plana900_dep: existem 2 overloads de _exportar_tecidos_core' USING ERRCODE = 'P0001';
  ELSIF c5 IS NOT NULL THEN
    v := md5(pg_get_functiondef(c5));
    IF v <> 'f59fbb1d419bae4def9f0d552e876a4c' THEN
      RAISE EXCEPTION 'base_plana900_dep: _exportar_tecidos_core (5 args) com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  ELSIF c6 IS NOT NULL THEN
    v := md5(pg_get_functiondef(c6));
    IF v <> '88e5c565b03e5d1d56edd6455966a077' THEN
      RAISE EXCEPTION 'base_plana900_dep: _exportar_tecidos_core (6 args) com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'base_plana900_dep: _exportar_tecidos_core ausente' USING ERRCODE = 'P0001';
  END IF;

  IF w4 IS NOT NULL AND w5 IS NOT NULL THEN
    RAISE EXCEPTION 'base_plana900_dep: existem 2 overloads de exportar_tecidos' USING ERRCODE = 'P0001';
  ELSIF w4 IS NOT NULL THEN
    v := md5(pg_get_functiondef(w4));
    IF v <> 'd7f4b1829d6786716b3e467cb2da7bf8' THEN
      RAISE EXCEPTION 'base_plana900_dep: exportar_tecidos (4 args) com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  ELSIF w5 IS NOT NULL THEN
    v := md5(pg_get_functiondef(w5));
    IF v <> '0de14c7188e526e7cb10d19c75593a84' THEN
      RAISE EXCEPTION 'base_plana900_dep: exportar_tecidos (5 args) com texto desconhecido (md5 %)', v USING ERRCODE = 'P0001';
    END IF;
  ELSE
    RAISE EXCEPTION 'base_plana900_dep: exportar_tecidos ausente' USING ERRCODE = 'P0001';
  END IF;

  IF to_regprocedure('public._exportar_exige()') IS NULL THEN
    RAISE EXCEPTION 'base_plana900_dep: public._exportar_exige() ausente' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._import_nome_norm(text)') IS NULL THEN
    RAISE EXCEPTION 'base_plana900_dep: public._import_nome_norm(text) ausente' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public._modelo_colecao_rotulo(uuid,uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'base_plana900_dep: public._modelo_colecao_rotulo(uuid,uuid,text) ausente' USING ERRCODE = 'P0001';
  END IF;
END
$guarda$;

-- ======================================================================================================================================
-- 1) TROCA DE ASSINATURA (drop das antigas na mesma transacao -> sem overloads duplicados)
-- ======================================================================================================================================
DROP FUNCTION IF EXISTS public.exportar_tecidos(text, text[], text[], integer);
DROP FUNCTION IF EXISTS public._exportar_tecidos_core(uuid, text, text[], text[], integer);

CREATE OR REPLACE FUNCTION public._exportar_tecidos_core(_tenant uuid, _categoria text, _campos text[], _niveis text[], _limite integer, _entrada text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_catalogo constant text[] := ARRAY['nome', 'unidade', 'composicao', 'rendimento', 'ncm', 'preco', 'preco_por_metro',
    'largura', 'fornecedor', 'mes', 'ano', 'categorias', 'subcategoria_tecido', 'tipo', 'cor_base', 'cor_apelido', 'tonalidade', 'codigo_variante',
    'oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m',
    'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega', 'oc_numero_pedido', 'oc_entrada', 'oc_entrada_colecao', 'oc_entrada_subcolecao', 'oc_entrada_mes', 'oc_entrada_ano'];
  v_ruim text;
  v_campos text[];
  v_niveis text[];
  v_cat text := nullif(btrim(coalesce(_categoria, '')), '');
  v_filtro uuid;
  v_n1 boolean;
  v_n2 boolean;
  v_n3 boolean;
  v_total integer := 0;
  v_ids uuid[] := '{}'::uuid[];
  v_ids_3 uuid[] := '{}'::uuid[];
  v_ids_tipos uuid[] := '{}'::uuid[];
  v_tem_cor boolean;
  v_tem_apelido boolean;
  v_tem_tonalidade boolean;
  v_tem_cod boolean;
  v_tem_cats boolean;
  v_tem_subs boolean;
  r record;
  s record;
  fp record;
  c text;
  v_val jsonb;
  v_pai jsonb;
  v_fil jsonb;
  v_plana jsonb;
  v_l1 jsonb[] := '{}'::jsonb[];
  v_l2 jsonb[] := '{}'::jsonb[];
  v_l3 jsonb[] := '{}'::jsonb[];
  v_niv jsonb := '{}'::jsonb;
  -- [export-tecido-colunas 09/dez] colunas de OC / estoque / CQ / compras (12 chaves): so viram calculo quando alguma e pedida
  v_mov_chaves constant text[] := ARRAY['oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m', 'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega'];
  v_tem_est boolean;
  v_tem_oc boolean;
  v_tem_mov boolean;
  v_mov jsonb := '{}'::jsonb;
  -- [exportar tecido por mes, 14/dez] chave `tipo` (v_tem_tipo) e MODO POR MES (v_mes): ver o gatilho antes do recorte
  v_tem_tipo boolean;
  v_mes boolean;
  v_tipos jsonb := '{}'::jsonb;
  v_meses jsonb := '{}'::jsonb;
  v_meses_pt constant text[] := ARRAY['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  m jsonb;
  v_lm jsonb;
  v_la jsonb;
  v_nulos jsonb;
  v_soma_rec numeric;
  v_aj numeric;
  v_rolo_der uuid[] := '{}'::uuid[];
  -- [exportar tecido por pedido, 14/dez, opcao A] MODO POR PEDIDO (v_ped): uma linha por OC; v_pedidos = mapa por variante (so nesse modo)
  v_ped boolean;
  v_pedidos jsonb := '{}'::jsonb;
  pz jsonb;
  v_lp jsonb;
  v_soma_pend numeric;
  v_aj_pend numeric;
  -- [exportar tecido, Entrada da OC, 20261231260000] as 5 colunas de Entrada: so viram calculo quando alguma e pedida (v_tem_ent)
  v_ent_chaves constant text[] := ARRAY['oc_entrada', 'oc_entrada_colecao', 'oc_entrada_subcolecao', 'oc_entrada_mes', 'oc_entrada_ano'];
  v_tem_ent boolean;
  -- [exportar tecido base plana, 20261231900000] filtro opcional por Entrada (normalizado sem acento/caixa; aplicado SO no nivel '3')
  v_ent_norm text := nullif(public._import_nome_norm(coalesce(_entrada, '')), '');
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

  -- niveis: '1' (cabecalho) | '2' (ate variante) | '3' (base plana por pedido)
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

  v_tem_tipo := 'tipo' = ANY (v_campos);
  v_mes := v_n2 AND v_campos @> ARRAY['mes', 'ano']::text[] AND (v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m']::text[]);
  v_ped := v_n2 AND 'oc_numero_pedido' = ANY (v_campos) AND (v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m']::text[]);
  v_tem_ent := v_campos && v_ent_chaves;

  v_tem_cor := 'cor_base' = ANY (v_campos);
  v_tem_apelido := 'cor_apelido' = ANY (v_campos);
  v_tem_tonalidade := 'tonalidade' = ANY (v_campos);
  v_tem_cod := 'codigo_variante' = ANY (v_campos);
  v_tem_cats := 'categorias' = ANY (v_campos);
  v_tem_subs := 'subcategoria_tecido' = ANY (v_campos);

  v_tem_est := v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m']::text[];
  v_tem_oc := v_campos && ARRAY['oc_pedido_m', 'oc_cancelado_m', 'oc_qtd', 'oc_ultima_entrega']::text[];
  v_tem_mov := v_tem_est OR v_tem_oc;

  -- OC de rolo DERIVADA de separacao: materializada UMA vez (usada em v_mov, v_meses, v_pedidos e nivel '3' Base plana)
  IF v_tem_oc OR v_mes OR v_ped OR v_n3 THEN
    v_rolo_der := ARRAY(
      SELECT ro0.id
        FROM public.ocs_tecido ro0
       WHERE ro0.tenant_id = _tenant AND ro0.is_rolo AND ro0.rolo_origem_item_id IS NOT NULL
      UNION
      SELECT b.rolo_id AS id
        FROM public.estoque_tecido_baixas b
        JOIN public.ocs_tecido_itens oi ON oi.id = b.oc_tecido_item_id AND oi.variante_tecido_id IS NOT NULL AND NOT coalesce(oi.cancelado, false)
        JOIN public.ocs_tecido oo ON oo.id = oi.oc_tecido_id AND oo.tenant_id = _tenant AND oo.status = 'recebido'
        JOIN public.ocs_tecido ro ON ro.id = b.rolo_id AND ro.tenant_id = _tenant AND ro.is_rolo
       WHERE b.origem = 'separacao_rolo');
  END IF;

  -- RECORTE para niveis '1' e '2' (intocado; NUNCA filtrado por `_entrada`)
  IF v_n1 OR v_n2 THEN
    SELECT count(*) INTO v_total
      FROM public.artigos a
     WHERE a.tenant_id = _tenant
       AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                         WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro));

    IF v_mes THEN
      v_ids := ARRAY(
        SELECT a.id
          FROM public.artigos a
         WHERE a.tenant_id = _tenant
           AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                             WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
         ORDER BY COALESCE((SELECT CASE mt.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
                              FROM public.modelo_tecidos mt
                              JOIN public.modelos mo ON mo.id = mt.modelo_id AND mo.tenant_id = _tenant
                             WHERE mt.artigo_id = a.id
                             GROUP BY mt.tipo
                             ORDER BY count(*) DESC, CASE mt.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
                             LIMIT 1), 4),
                  (SELECT string_agg(DISTINCT ct.nome::text, ' | ' ORDER BY ct.nome::text)
                     FROM public.artigo_categorias_tecido act
                     JOIN public.categorias_tecido ct ON ct.id = act.categoria_tecido_id AND ct.tenant_id = a.tenant_id
                    WHERE act.artigo_id = a.id) NULLS LAST,
                  (SELECT string_agg(DISTINCT st.nome::text, ' | ' ORDER BY st.nome::text)
                     FROM public.artigo_categorias_tecido act
                     JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = a.tenant_id
                    WHERE act.artigo_id = a.id) NULLS LAST,
                  a.nome, a.id
         LIMIT _limite);
    ELSE
      v_ids := ARRAY(
        SELECT a.id
          FROM public.artigos a
         WHERE a.tenant_id = _tenant
           AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                             WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
         ORDER BY a.nome, a.id
         LIMIT _limite);
    END IF;
  END IF;

  -- RECORTE para nivel '3' (Base plana): artigos com >= 1 OC elegivel (exclui rolo derivado e status cancelado; aplica `_entrada` se informado).
  -- Quando SO '3' e pedido, v_total reflete esse recorte (senao a previa cortada ou sem match mostraria contagem enganosa).
  IF v_n3 THEN
    IF NOT v_n1 AND NOT v_n2 THEN
      SELECT count(DISTINCT a.id) INTO v_total
        FROM public.ocs_tecido_itens it
        JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
        JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
        JOIN public.artigos a ON a.id = vt.artigo_id AND a.tenant_id = _tenant
       WHERE NOT (o.id = ANY (v_rolo_der))
         AND coalesce(o.status, '') <> 'cancelado'
         AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                           WHERE act.artigo_id = a.id AND act.categoria_tecido_id = v_filtro))
         AND (v_ent_norm IS NULL OR strpos(
               public._import_nome_norm(concat_ws(' ',
                 nullif(btrim(coalesce(o.entrada, '')), ''),
                 public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao),
                 nullif(btrim(coalesce(o.entrada_subcolecao, '')), ''),
                 coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]),
                 CASE WHEN o.entrada_mes BETWEEN 1 AND 12 THEN v_meses_pt[o.entrada_mes] END,
                 nullif(btrim(coalesce(o.entrada_ano, '')), '')
               )), v_ent_norm) > 0);
    END IF;

    v_ids_3 := ARRAY(
      SELECT a.id
        FROM (
          SELECT DISTINCT vt.artigo_id AS aid
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
           WHERE NOT (o.id = ANY (v_rolo_der))
             AND coalesce(o.status, '') <> 'cancelado'
             AND (v_filtro IS NULL OR EXISTS (SELECT 1 FROM public.artigo_categorias_tecido act
                                               WHERE act.artigo_id = vt.artigo_id AND act.categoria_tecido_id = v_filtro))
             AND (v_ent_norm IS NULL OR strpos(
                   public._import_nome_norm(concat_ws(' ',
                     nullif(btrim(coalesce(o.entrada, '')), ''),
                     public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao),
                     nullif(btrim(coalesce(o.entrada_subcolecao, '')), ''),
                     coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]),
                     CASE WHEN o.entrada_mes BETWEEN 1 AND 12 THEN v_meses_pt[o.entrada_mes] END,
                     nullif(btrim(coalesce(o.entrada_ano, '')), '')
                   )), v_ent_norm) > 0)
        ) q
        JOIN public.artigos a ON a.id = q.aid AND a.tenant_id = _tenant
       ORDER BY a.nome, a.id
       LIMIT _limite);
  END IF;

  -- Tipo de cada artigo do recorte (niveis 1/2 e/ou 3), quando preciso
  IF v_tem_tipo OR v_mes OR v_ped THEN
    v_ids_tipos := v_ids || v_ids_3;
    IF cardinality(v_ids_tipos) > 0 THEN
      SELECT coalesce(jsonb_object_agg(x.aid::text, x.rotulo), '{}'::jsonb) INTO v_tipos
        FROM (
          SELECT DISTINCT ON (g.aid) g.aid, CASE g.tipo WHEN 'tecido' THEN 'Tecido' WHEN 'forro' THEN 'Forro' ELSE 'Entretela' END AS rotulo
            FROM (SELECT mt.artigo_id AS aid, mt.tipo, count(*) AS n
                    FROM public.modelo_tecidos mt
                    JOIN public.modelos mo ON mo.id = mt.modelo_id AND mo.tenant_id = _tenant
                   WHERE mt.artigo_id = ANY (v_ids_tipos)
                   GROUP BY mt.artigo_id, mt.tipo) g
           ORDER BY g.aid, g.n DESC, CASE g.tipo WHEN 'tecido' THEN 1 WHEN 'forro' THEN 2 ELSE 3 END
        ) x;
    END IF;
  END IF;

  -- [export-tecido-colunas 09/dez] pre-carga de OC / estoque / CQ / compras para niveis 1 e 2
  IF v_tem_mov AND (v_n1 OR v_n2) THEN
    SELECT coalesce(jsonb_object_agg(x.k::text, x.j), '{}'::jsonb) INTO v_mov
      FROM (
        WITH est AS (
          SELECT coalesce(e.variante_tecido_id, e.artigo_id) AS k,
                 sum(e.recebido_m) AS recebido, sum(e.prev_receb_m) AS a_receber, sum(e.fisico) AS fisico, sum(e.previsto) AS previsto,
                 sum(e.reservado) AS reservado, sum(e.recebido_cq_ok_m) AS cq_ok, sum(e.recebido_cq_pendente_m) AS cq_pendente,
                 sum(e.recebido_cq_alerta_m) AS cq_alerta
            FROM public._estoque_tecido_core(_tenant) e
           WHERE v_tem_est AND e.artigo_id = ANY (v_ids)
           GROUP BY GROUPING SETS ((e.artigo_id, e.variante_tecido_id), (e.artigo_id))
        ),
        oc AS (
          SELECT coalesce(it.variante_tecido_id, vt.artigo_id) AS k,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) FILTER (WHERE NOT coalesce(it.cancelado, false)) AS pedido,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) FILTER (WHERE coalesce(it.cancelado, false)) AS cancelado,
                 count(DISTINCT o.id) FILTER (WHERE NOT coalesce(it.cancelado, false)) AS qtd,
                 max(o.data_entrega) FILTER (WHERE o.status = 'recebido' AND NOT coalesce(it.cancelado, false)) AS ultima
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE v_tem_oc AND vt.artigo_id = ANY (v_ids) AND NOT (o.id = ANY (v_rolo_der))
           GROUP BY GROUPING SETS ((vt.artigo_id, it.variante_tecido_id), (vt.artigo_id))
        )
        SELECT coalesce(est.k, oc.k) AS k,
               jsonb_build_object(
                 'oc_pedido_m', trim_scale(round(coalesce(oc.pedido, 0), 2)),
                 'oc_recebido_m', trim_scale(round(coalesce(est.recebido, 0), 2)),
                 'oc_a_receber_m', trim_scale(round(coalesce(est.a_receber, 0), 2)),
                 'est_fisico_m', trim_scale(round(coalesce(est.fisico, 0), 2)),
                 'est_previsto_m', trim_scale(round(coalesce(est.previsto, 0), 2)),
                 'est_reservado_m', trim_scale(round(coalesce(est.reservado, 0), 2)),
                 'cq_ok_m', trim_scale(round(coalesce(est.cq_ok, 0), 2)),
                 'cq_pendente_m', trim_scale(round(coalesce(est.cq_pendente, 0), 2)),
                 'cq_alerta_m', trim_scale(round(coalesce(est.cq_alerta, 0), 2)),
                 'oc_qtd', coalesce(oc.qtd, 0),
                 'oc_cancelado_m', trim_scale(round(coalesce(oc.cancelado, 0), 2)),
                 'oc_ultima_entrega', to_char(oc.ultima, 'DD/MM/YYYY')) AS j
          FROM est FULL JOIN oc ON oc.k = est.k
      ) x;
  END IF;

  -- [exportar tecido por mes] MESES por variante (so no modo por mes, nivel 2)
  IF v_mes THEN
    v_nulos := (SELECT jsonb_object_agg(u.k, 'null'::jsonb) FROM unnest(v_campos) AS u(k));
    SELECT coalesce(jsonb_object_agg(z.vid::text, z.arr), '{}'::jsonb) INTO v_meses
      FROM (
        WITH ped AS (
          SELECT it.variante_tecido_id AS vid,
                 CASE WHEN o.data_pedido BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', o.data_pedido::timestamp)::date END AS b,
                 sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_pedida, 0) END) AS v
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false) AND o.status = 'encomendado'
           GROUP BY 1, 2
        ),
        rec AS (
          SELECT it.variante_tecido_id AS vid,
                 CASE WHEN o.data_entrega BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', o.data_entrega::timestamp)::date END AS b,
                 sum(CASE WHEN a.unidade_medida = 'kg'
                          THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(a.rendimento, 0)
                          ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END) AS v
            FROM public.ocs_tecido_itens it
            JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant AND o.status = 'recebido'
            JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
            LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
           WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false) AND NOT (o.id = ANY (v_rolo_der))
           GROUP BY 1, 2
        ),
        uniao AS (
          SELECT vid, b FROM ped
          UNION
          SELECT vid, b FROM rec
        ),
        todos AS (
          SELECT vid, b FROM uniao
        ),
        lin AS (
          SELECT t.vid, t.b, coalesce(rc.v, 0) AS rv, coalesce(pd.v, 0) AS pv
            FROM todos t
            LEFT JOIN ped pd ON pd.vid = t.vid AND pd.b IS NOT DISTINCT FROM t.b
            LEFT JOIN rec rc ON rc.vid = t.vid AND rc.b IS NOT DISTINCT FROM t.b
        ),
        acum AS (
          SELECT l.vid, l.b, l.rv, l.pv,
                 sum(l.rv) OVER (PARTITION BY l.vid ORDER BY l.b NULLS LAST) AS crv,
                 sum(l.pv) OVER (PARTITION BY l.vid ORDER BY l.b NULLS LAST) AS cpv
            FROM lin l
        )
        SELECT k.vid,
               jsonb_agg(jsonb_build_object(
                 'mes', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE v_meses_pt[extract(month FROM k.b)::int] END,
                 'ano', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE to_char(k.b, 'YYYY') END,
                 'recebido', trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)),
                 'a_receber', trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2))) ORDER BY k.b NULLS LAST) AS arr
          FROM acum k
         WHERE ('oc_recebido_m' = ANY (v_campos) AND trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)) <> 0)
            OR ('oc_a_receber_m' = ANY (v_campos) AND trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2)) <> 0)
         GROUP BY k.vid
      ) z;
  END IF;

  -- [exportar tecido por pedido, 14/dez, opcao A] PEDIDOS por variante (so no modo por pedido, nivel 2)
  IF v_ped THEN
    v_nulos := (SELECT jsonb_object_agg(u.k, 'null'::jsonb) FROM unnest(v_campos) AS u(k));
    IF v_mes THEN
      SELECT coalesce(jsonb_object_agg(z.vid::text, z.arr), '{}'::jsonb) INTO v_pedidos
        FROM (
          WITH po AS (
            SELECT it.variante_tecido_id AS vid, o.id AS oc, o.status AS st, o.data_pedido AS dp, o.data_entrega AS de, nullif(btrim(o.numero_pedido), '') AS num,
                   sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_pedida, 0) END) AS pv,
                   sum(CASE WHEN o.id = ANY (v_rolo_der) THEN 0::numeric
                            WHEN a.unidade_medida = 'kg'
                            THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END) AS rv,
                   CASE WHEN v_tem_ent THEN jsonb_build_object(
                          'oc_entrada', nullif(btrim(o.entrada), ''),
                          'oc_entrada_colecao', public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao),
                          'oc_entrada_subcolecao', nullif(btrim(o.entrada_subcolecao), ''),
                          'oc_entrada_mes', coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]),
                          'oc_entrada_ano', nullif(btrim(o.entrada_ano), '')) END AS ent
              FROM public.ocs_tecido_itens it
              JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
              JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
              LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
             WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false)
             GROUP BY it.variante_tecido_id, o.id, o.status, o.data_pedido, o.data_entrega, nullif(btrim(o.numero_pedido), '')
          ),
          mov AS (
            SELECT p.vid, p.oc, p.dp, p.num,
                   CASE WHEN p.dp BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', p.dp::timestamp)::date END AS b,
                   p.pv, 0::numeric AS rv, p.ent
              FROM po p
             WHERE p.st = 'encomendado'
            UNION ALL
            SELECT p.vid, p.oc, p.dp, p.num,
                   CASE WHEN p.de BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN date_trunc('month', p.de::timestamp)::date END,
                   0::numeric, p.rv, p.ent
              FROM po p
             WHERE p.st = 'recebido'
          ),
          lin AS (
            SELECT x.vid, x.oc, x.b, x.dp, x.num, sum(x.pv) AS pv, sum(x.rv) AS rv, x.ent
              FROM mov x
             GROUP BY x.vid, x.oc, x.b, x.dp, x.num, x.ent
          ),
          acum AS (
            SELECT l.vid, l.oc, l.b, l.dp, l.num, l.pv, l.rv, l.ent,
                   sum(l.rv) OVER w AS crv,
                   sum(l.pv) OVER w AS cpv
              FROM lin l
            WINDOW w AS (PARTITION BY l.vid ORDER BY l.b NULLS LAST, l.dp, l.num, l.oc ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
          )
          SELECT k.vid,
                 jsonb_agg(jsonb_build_object(
                   'mes', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE v_meses_pt[extract(month FROM k.b)::int] END,
                   'ano', CASE WHEN k.b IS NULL THEN 'Sem data' ELSE to_char(k.b, 'YYYY') END,
                   'numero', coalesce(k.num, '(sem nº)'),
                   'ent', k.ent,
                   'recebido', trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)),
                   'a_receber', trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2))) ORDER BY k.b NULLS LAST, k.dp, k.num, k.oc) AS arr
            FROM acum k
           WHERE ('oc_recebido_m' = ANY (v_campos) AND trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)) <> 0)
              OR ('oc_a_receber_m' = ANY (v_campos) AND trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2)) <> 0)
           GROUP BY k.vid
        ) z;
    ELSE
      SELECT coalesce(jsonb_object_agg(z.vid::text, z.arr), '{}'::jsonb) INTO v_pedidos
        FROM (
          WITH po AS (
            SELECT it.variante_tecido_id AS vid, o.id AS oc, o.status AS st, o.data_pedido AS dp, nullif(btrim(o.numero_pedido), '') AS num,
                   sum(CASE WHEN a.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_pedida, 0) END) AS pv,
                   sum(CASE WHEN o.id = ANY (v_rolo_der) THEN 0::numeric
                            WHEN a.unidade_medida = 'kg'
                            THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(a.rendimento, 0)
                            ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END) AS rv,
                   CASE WHEN v_tem_ent THEN jsonb_build_object(
                          'oc_entrada', nullif(btrim(o.entrada), ''),
                          'oc_entrada_colecao', public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao),
                          'oc_entrada_subcolecao', nullif(btrim(o.entrada_subcolecao), ''),
                          'oc_entrada_mes', coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]),
                          'oc_entrada_ano', nullif(btrim(o.entrada_ano), '')) END AS ent
              FROM public.ocs_tecido_itens it
              JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
              JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
              LEFT JOIN public.artigos a ON a.id = it.artigo_id AND a.tenant_id = _tenant
             WHERE vt.artigo_id = ANY (v_ids) AND NOT coalesce(it.cancelado, false)
             GROUP BY it.variante_tecido_id, o.id, o.status, o.data_pedido, nullif(btrim(o.numero_pedido), '')
          ),
          lin AS (
            SELECT p.vid, p.oc, p.dp, p.num,
                   CASE WHEN p.st = 'encomendado' THEN p.pv ELSE 0::numeric END AS pv,
                   CASE WHEN p.st = 'recebido' THEN p.rv ELSE 0::numeric END AS rv, p.ent
              FROM po p
          ),
          acum AS (
            SELECT l.vid, l.oc, l.dp, l.num, l.pv, l.rv, l.ent,
                   sum(l.rv) OVER w AS crv,
                   sum(l.pv) OVER w AS cpv
              FROM lin l
            WINDOW w AS (PARTITION BY l.vid ORDER BY l.dp, l.num, l.oc ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
          )
          SELECT k.vid,
                 jsonb_agg(jsonb_build_object(
                   'numero', coalesce(k.num, '(sem nº)'),
                   'ent', k.ent,
                   'recebido', trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)),
                   'a_receber', trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2))) ORDER BY k.dp, k.num, k.oc) AS arr
            FROM acum k
           WHERE ('oc_recebido_m' = ANY (v_campos) AND trim_scale(round(k.crv, 2) - round(k.crv - k.rv, 2)) <> 0)
              OR ('oc_a_receber_m' = ANY (v_campos) AND trim_scale(round(k.cpv, 2) - round(k.cpv - k.pv, 2)) <> 0)
           GROUP BY k.vid
        ) z;
    END IF;
  END IF;

  -- NIVEIS '1' e '2'
  IF v_n1 OR v_n2 THEN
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
          WHEN 'tipo' THEN to_jsonb(coalesce(v_tipos ->> r.id::text, 'Sem uso nas fichas'))
          ELSE (CASE WHEN c = ANY (v_mov_chaves) THEN
                   coalesce(v_mov -> r.id::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END)
                 END)
        END;
        v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
      END LOOP;
      IF v_mes OR v_ped THEN
        v_pai := v_pai || jsonb_build_object('_linha', 'artigo', '_tipo', coalesce(v_tipos ->> r.id::text, 'Sem uso nas fichas'));
      END IF;
      IF v_mes THEN
        v_pai := v_pai || jsonb_build_object('mes', 'null'::jsonb, 'ano', 'null'::jsonb);
      END IF;

      IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
      IF v_n2 THEN
        v_l2 := v_l2 || v_pai;
        FOR s IN
          SELECT co.nome::text AS cor_nome, ap.nome::text AS apelido_nome,
                 CASE ap.tonalidade WHEN 'claro' THEN 'Claro' WHEN 'medio' THEN 'Médio' WHEN 'escuro' THEN 'Escuro' ELSE NULL END AS tonalidade,
                 vt.codigo_variante::text AS codigo, vt.id AS vid
            FROM public.variantes_tecido vt
            LEFT JOIN public.cores co ON co.id = vt.cor_id AND co.tenant_id = _tenant
            LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id AND ap.tenant_id = _tenant
           WHERE vt.artigo_id = r.id AND vt.tenant_id = _tenant
           ORDER BY co.nome NULLS LAST, ap.nome NULLS LAST, vt.created_at, vt.id
        LOOP
          v_fil := v_pai;
          IF v_tem_cor THEN v_fil := v_fil || jsonb_build_object('cor_base', coalesce(to_jsonb(nullif(btrim(coalesce(s.cor_nome, '')), '')), 'null'::jsonb)); END IF;
          IF v_tem_apelido THEN v_fil := v_fil || jsonb_build_object('cor_apelido', coalesce(to_jsonb(nullif(btrim(coalesce(s.apelido_nome, '')), '')), 'null'::jsonb)); END IF;
          IF v_tem_tonalidade THEN v_fil := v_fil || jsonb_build_object('tonalidade', coalesce(to_jsonb(s.tonalidade), 'null'::jsonb)); END IF;
          IF v_tem_cod THEN v_fil := v_fil || jsonb_build_object('codigo_variante', coalesce(to_jsonb(nullif(btrim(coalesce(s.codigo, '')), '')), 'null'::jsonb)); END IF;
          IF v_tem_mov THEN
            FOREACH c IN ARRAY v_campos LOOP
              IF c = ANY (v_mov_chaves) THEN
                v_fil := v_fil || jsonb_build_object(c, coalesce(v_mov -> s.vid::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END));
              END IF;
            END LOOP;
          END IF;
          IF v_mes OR v_ped THEN v_fil := v_fil || jsonb_build_object('_linha', 'variante'); END IF;
          v_l2 := v_l2 || v_fil;
          IF v_ped AND NOT v_mes THEN
            v_soma_rec := 0;
            v_soma_pend := 0;
            FOR pz IN SELECT x.value FROM jsonb_array_elements(coalesce(v_pedidos -> s.vid::text, '[]'::jsonb)) WITH ORDINALITY AS x(value, ord) ORDER BY x.ord LOOP
              v_lp := v_nulos || jsonb_build_object('oc_numero_pedido', pz -> 'numero');
              IF v_tem_ent THEN
                FOREACH c IN ARRAY v_ent_chaves LOOP
                  IF c = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object(c, coalesce(pz -> 'ent' -> c, 'null'::jsonb)); END IF;
                END LOOP;
              END IF;
              IF 'oc_recebido_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_recebido_m', pz -> 'recebido'); END IF;
              IF 'oc_a_receber_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_a_receber_m', pz -> 'a_receber'); END IF;
              v_lp := v_lp || jsonb_build_object('_linha', 'pedido', '_tipo', v_pai -> '_tipo');
              v_l2 := v_l2 || v_lp;
              v_soma_rec := v_soma_rec + (pz ->> 'recebido')::numeric;
              v_soma_pend := v_soma_pend + (pz ->> 'a_receber')::numeric;
            END LOOP;
            v_aj := CASE WHEN 'oc_recebido_m' = ANY (v_campos) THEN coalesce((v_mov -> s.vid::text ->> 'oc_recebido_m')::numeric, 0) - v_soma_rec ELSE 0 END;
            v_aj_pend := CASE WHEN 'oc_a_receber_m' = ANY (v_campos) THEN coalesce((v_mov -> s.vid::text ->> 'oc_a_receber_m')::numeric, 0) - v_soma_pend ELSE 0 END;
            IF v_aj <> 0 OR v_aj_pend <> 0 THEN
              v_la := v_nulos || jsonb_build_object('oc_numero_pedido', 'Ajuste de rolo');
              IF 'oc_recebido_m' = ANY (v_campos) THEN v_la := v_la || jsonb_build_object('oc_recebido_m', trim_scale(v_aj)); END IF;
              IF 'oc_a_receber_m' = ANY (v_campos) THEN v_la := v_la || jsonb_build_object('oc_a_receber_m', trim_scale(v_aj_pend)); END IF;
              v_la := v_la || jsonb_build_object('_linha', 'pedido', '_tipo', v_pai -> '_tipo');
              v_l2 := v_l2 || v_la;
            END IF;
          END IF;
          IF v_mes THEN
            v_soma_rec := 0;
            FOR m IN SELECT value FROM jsonb_array_elements(coalesce(v_meses -> s.vid::text, '[]'::jsonb)) LOOP
              v_lm := v_nulos || jsonb_build_object('mes', m -> 'mes', 'ano', m -> 'ano');
              IF 'oc_recebido_m' = ANY (v_campos) THEN v_lm := v_lm || jsonb_build_object('oc_recebido_m', m -> 'recebido'); END IF;
              IF 'oc_a_receber_m' = ANY (v_campos) THEN v_lm := v_lm || jsonb_build_object('oc_a_receber_m', m -> 'a_receber'); END IF;
              v_lm := v_lm || jsonb_build_object('_linha', 'mes', '_tipo', v_pai -> '_tipo');
              v_l2 := v_l2 || v_lm;
              IF v_ped THEN
                FOR pz IN SELECT x.value FROM jsonb_array_elements(coalesce(v_pedidos -> s.vid::text, '[]'::jsonb)) WITH ORDINALITY AS x(value, ord)
                           WHERE x.value ->> 'mes' = m ->> 'mes' AND x.value ->> 'ano' = m ->> 'ano' ORDER BY x.ord LOOP
                  v_lp := v_nulos || jsonb_build_object('oc_numero_pedido', pz -> 'numero');
                  IF v_tem_ent THEN
                    FOREACH c IN ARRAY v_ent_chaves LOOP
                      IF c = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object(c, coalesce(pz -> 'ent' -> c, 'null'::jsonb)); END IF;
                    END LOOP;
                  END IF;
                  IF 'oc_recebido_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_recebido_m', pz -> 'recebido'); END IF;
                  IF 'oc_a_receber_m' = ANY (v_campos) THEN v_lp := v_lp || jsonb_build_object('oc_a_receber_m', pz -> 'a_receber'); END IF;
                  v_lp := v_lp || jsonb_build_object('_linha', 'pedido', '_tipo', v_pai -> '_tipo');
                  v_l2 := v_l2 || v_lp;
                END LOOP;
              END IF;
              v_soma_rec := v_soma_rec + (m ->> 'recebido')::numeric;
            END LOOP;
            IF 'oc_recebido_m' = ANY (v_campos) THEN
              v_aj := coalesce((v_mov -> s.vid::text ->> 'oc_recebido_m')::numeric, 0) - v_soma_rec;
              IF v_aj <> 0 THEN
                v_la := v_nulos || jsonb_build_object('mes', 'Ajuste de rolo', 'ano', '', 'oc_recebido_m', trim_scale(v_aj));
                IF 'oc_a_receber_m' = ANY (v_campos) THEN v_la := v_la || jsonb_build_object('oc_a_receber_m', 0); END IF;
                v_la := v_la || jsonb_build_object('_linha', 'mes', '_tipo', v_pai -> '_tipo');
                v_l2 := v_l2 || v_la;
              END IF;
            END IF;
          END IF;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- NIVEL '3' (Base plana por pedido): 1 linha = 1 combinacao variante x OC (sem linha-pai, sem linha de mes, sem subtotal/total, sem estoque fisico)
  IF v_n3 AND cardinality(v_ids_3) > 0 THEN
    FOR fp IN
      WITH oc_flat AS (
        SELECT vt.artigo_id AS aid,
               vt.id AS vid,
               o.id AS oc_id,
               o.status AS oc_status,
               o.data_pedido,
               o.data_entrega,
               coalesce(nullif(btrim(o.numero_pedido), ''), '(sem nº)') AS oc_numero_pedido,
               CASE WHEN o.status = 'recebido' THEN coalesce(o.data_entrega, o.data_pedido) ELSE o.data_pedido END AS dt_ref,
               CASE WHEN v_tem_ent THEN nullif(btrim(o.entrada), '') END AS oc_entrada,
               CASE WHEN v_tem_ent THEN public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao) END AS oc_entrada_colecao,
               CASE WHEN v_tem_ent THEN nullif(btrim(o.entrada_subcolecao), '') END AS oc_entrada_subcolecao,
               CASE WHEN v_tem_ent THEN coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]) END AS oc_entrada_mes,
               CASE WHEN v_tem_ent THEN nullif(btrim(o.entrada_ano), '') END AS oc_entrada_ano,
               sum(CASE WHEN ai.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(ai.rendimento, 0)
                        ELSE coalesce(it.quantidade_pedida, 0) END) FILTER (WHERE NOT coalesce(it.cancelado, false)) AS pedido_m,
               sum(CASE WHEN ai.unidade_medida = 'kg'
                        THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(ai.rendimento, 0)
                        ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END)
                   FILTER (WHERE o.status = 'recebido' AND NOT coalesce(it.cancelado, false)) AS recebido_m,
               sum(CASE WHEN ai.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(ai.rendimento, 0)
                        ELSE coalesce(it.quantidade_pedida, 0) END)
                   FILTER (WHERE o.status = 'encomendado' AND NOT coalesce(it.cancelado, false)) AS a_receber_m,
               sum(CASE WHEN ai.unidade_medida = 'kg' THEN coalesce(it.quantidade_pedida, 0) * coalesce(ai.rendimento, 0)
                        ELSE coalesce(it.quantidade_pedida, 0) END)
                   FILTER (WHERE coalesce(it.cancelado, false)) AS cancelado_m,
               sum(CASE WHEN ai.unidade_medida = 'kg'
                        THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(ai.rendimento, 0)
                        ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END)
                   FILTER (WHERE o.status = 'recebido' AND NOT coalesce(it.cancelado, false)
                             AND coalesce(it.cq_alerta_status::text, '') NOT IN ('alertado', 'troca_pendente')
                             AND coalesce(it.cq_ok, false)) AS cq_ok_m,
               sum(CASE WHEN ai.unidade_medida = 'kg'
                        THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(ai.rendimento, 0)
                        ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END)
                   FILTER (WHERE o.status = 'recebido' AND NOT coalesce(it.cancelado, false)
                             AND coalesce(it.cq_alerta_status::text, '') IN ('alertado', 'troca_pendente')) AS cq_alerta_m,
               sum(CASE WHEN ai.unidade_medida = 'kg'
                        THEN coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) * coalesce(ai.rendimento, 0)
                        ELSE coalesce(it.quantidade_recebida, CASE WHEN it.substitui_item_id IS NOT NULL THEN 0 ELSE it.quantidade_pedida END, 0) END)
                   FILTER (WHERE o.status = 'recebido' AND NOT coalesce(it.cancelado, false)
                             AND coalesce(it.cq_alerta_status::text, '') NOT IN ('alertado', 'troca_pendente')
                             AND NOT coalesce(it.cq_ok, false)) AS cq_pendente_m,
               bool_or(NOT coalesce(it.cancelado, false)) AS tem_ativo
          FROM public.ocs_tecido_itens it
          JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = _tenant
          JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = _tenant
          LEFT JOIN public.artigos ai ON ai.id = it.artigo_id AND ai.tenant_id = _tenant
         WHERE vt.artigo_id = ANY (v_ids_3)
           AND NOT (o.id = ANY (v_rolo_der))
           AND coalesce(o.status, '') <> 'cancelado'
           AND (v_ent_norm IS NULL OR strpos(
                 public._import_nome_norm(concat_ws(' ',
                   nullif(btrim(coalesce(o.entrada, '')), ''),
                   public._modelo_colecao_rotulo(o.tenant_id, o.entrada_colecao_id, o.entrada_colecao),
                   nullif(btrim(coalesce(o.entrada_subcolecao, '')), ''),
                   coalesce((SELECT me.mes::text FROM public.meses me WHERE me.tenant_id = o.tenant_id AND me.ordem = o.entrada_mes), v_meses_pt[o.entrada_mes]),
                   CASE WHEN o.entrada_mes BETWEEN 1 AND 12 THEN v_meses_pt[o.entrada_mes] END,
                   nullif(btrim(coalesce(o.entrada_ano, '')), '')
                 )), v_ent_norm) > 0)
         GROUP BY vt.artigo_id, vt.id, o.id, o.tenant_id, o.status, o.data_pedido, o.data_entrega, o.numero_pedido,
                  o.entrada, o.entrada_colecao_id, o.entrada_colecao, o.entrada_subcolecao, o.entrada_mes, o.entrada_ano
      )
      SELECT a.id AS aid, a.nome::text AS nome, a.unidade_medida::text AS unidade, a.composicao, a.rendimento, a.ncm, a.preco,
             a.preco_por_metro, a.largura_estimada,
             nullif(concat_ws(' - ', nullif(btrim(e.nome_fantasia::text), ''), nullif(btrim(rp.nome::text), '')), '') AS fornecedor,
             CASE WHEN v_tem_cats THEN
               (SELECT string_agg(DISTINCT ct.nome::text, ' | ' ORDER BY ct.nome::text)
                  FROM public.artigo_categorias_tecido act
                  JOIN public.categorias_tecido ct ON ct.id = act.categoria_tecido_id AND ct.tenant_id = a.tenant_id
                 WHERE act.artigo_id = a.id) END AS categorias,
             CASE WHEN v_tem_subs THEN
               (SELECT string_agg(DISTINCT st.nome::text, ' | ' ORDER BY st.nome::text)
                  FROM public.artigo_categorias_tecido act
                  JOIN public.subcategorias_tecido st ON st.id = act.subcategoria_tecido_id AND st.tenant_id = a.tenant_id
                 WHERE act.artigo_id = a.id) END AS subcategorias,
             co.nome::text AS cor_nome, ap.nome::text AS apelido_nome,
             CASE ap.tonalidade WHEN 'claro' THEN 'Claro' WHEN 'medio' THEN 'Médio' WHEN 'escuro' THEN 'Escuro' ELSE NULL END AS tonalidade,
             vt.codigo_variante::text AS codigo,
             f.oc_status, f.data_entrega, f.oc_numero_pedido, f.dt_ref,
             f.oc_entrada, f.oc_entrada_colecao, f.oc_entrada_subcolecao, f.oc_entrada_mes, f.oc_entrada_ano,
             f.pedido_m, f.recebido_m, f.a_receber_m, f.cancelado_m, f.cq_ok_m, f.cq_pendente_m, f.cq_alerta_m, f.tem_ativo
        FROM oc_flat f
        JOIN public.artigos a ON a.id = f.aid AND a.tenant_id = _tenant
        JOIN public.variantes_tecido vt ON vt.id = f.vid AND vt.tenant_id = _tenant
        LEFT JOIN public.empresas e ON e.id = a.empresa_id AND e.tenant_id = a.tenant_id
        LEFT JOIN public.representantes rp ON rp.id = a.representante_id AND rp.tenant_id = a.tenant_id
        LEFT JOIN public.cores co ON co.id = vt.cor_id AND co.tenant_id = _tenant
        LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id AND ap.tenant_id = _tenant
       ORDER BY a.nome, a.id, co.nome NULLS LAST, ap.nome NULLS LAST, vt.created_at, vt.id,
                f.data_pedido NULLS LAST, nullif(btrim(f.oc_numero_pedido), '') NULLS LAST, f.oc_id
    LOOP
      v_plana := '{}'::jsonb;
      FOREACH c IN ARRAY v_campos LOOP
        v_val := CASE c
          WHEN 'nome' THEN to_jsonb(nullif(btrim(coalesce(fp.nome, '')), ''))
          WHEN 'unidade' THEN to_jsonb(nullif(btrim(coalesce(fp.unidade, '')), ''))
          WHEN 'composicao' THEN to_jsonb(nullif(btrim(coalesce(fp.composicao, '')), ''))
          WHEN 'rendimento' THEN to_jsonb(public._integracao_num(fp.rendimento, NULL)::numeric)
          WHEN 'ncm' THEN to_jsonb(nullif(btrim(coalesce(fp.ncm, '')), ''))
          WHEN 'preco' THEN to_jsonb(public._integracao_num(fp.preco, 2)::numeric)
          WHEN 'preco_por_metro' THEN to_jsonb(public._integracao_num(fp.preco_por_metro, 2)::numeric)
          WHEN 'largura' THEN to_jsonb(public._integracao_num(fp.largura_estimada, NULL)::numeric)
          WHEN 'fornecedor' THEN to_jsonb(fp.fornecedor)
          WHEN 'mes' THEN to_jsonb(CASE WHEN fp.dt_ref BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN v_meses_pt[extract(month FROM fp.dt_ref)::int] ELSE 'Sem data' END)
          WHEN 'ano' THEN to_jsonb(CASE WHEN fp.dt_ref BETWEEN DATE '1900-01-01' AND DATE '2100-12-31' THEN to_char(fp.dt_ref, 'YYYY') ELSE 'Sem data' END)
          WHEN 'categorias' THEN to_jsonb(nullif(btrim(coalesce(fp.categorias, '')), ''))
          WHEN 'subcategoria_tecido' THEN to_jsonb(nullif(btrim(coalesce(fp.subcategorias, '')), ''))
          WHEN 'tipo' THEN to_jsonb(coalesce(v_tipos ->> fp.aid::text, 'Sem uso nas fichas'))
          WHEN 'cor_base' THEN to_jsonb(nullif(btrim(coalesce(fp.cor_nome, '')), ''))
          WHEN 'cor_apelido' THEN to_jsonb(nullif(btrim(coalesce(fp.apelido_nome, '')), ''))
          WHEN 'tonalidade' THEN to_jsonb(fp.tonalidade)
          WHEN 'codigo_variante' THEN to_jsonb(nullif(btrim(coalesce(fp.codigo, '')), ''))
          WHEN 'oc_pedido_m' THEN to_jsonb(trim_scale(round(coalesce(fp.pedido_m, 0), 2)))
          WHEN 'oc_recebido_m' THEN to_jsonb(trim_scale(round(coalesce(fp.recebido_m, 0), 2)))
          WHEN 'oc_a_receber_m' THEN to_jsonb(trim_scale(round(coalesce(fp.a_receber_m, 0), 2)))
          WHEN 'est_fisico_m' THEN 'null'::jsonb
          WHEN 'est_previsto_m' THEN 'null'::jsonb
          WHEN 'est_reservado_m' THEN 'null'::jsonb
          WHEN 'cq_ok_m' THEN to_jsonb(trim_scale(round(coalesce(fp.cq_ok_m, 0), 2)))
          WHEN 'cq_pendente_m' THEN to_jsonb(trim_scale(round(coalesce(fp.cq_pendente_m, 0), 2)))
          WHEN 'cq_alerta_m' THEN to_jsonb(trim_scale(round(coalesce(fp.cq_alerta_m, 0), 2)))
          WHEN 'oc_qtd' THEN to_jsonb(CASE WHEN fp.tem_ativo THEN 1 ELSE 0 END)
          WHEN 'oc_cancelado_m' THEN to_jsonb(trim_scale(round(coalesce(fp.cancelado_m, 0), 2)))
          WHEN 'oc_ultima_entrega' THEN to_jsonb(CASE WHEN fp.oc_status = 'recebido' AND fp.tem_ativo THEN to_char(fp.data_entrega, 'DD/MM/YYYY') ELSE NULL END)
          WHEN 'oc_numero_pedido' THEN to_jsonb(fp.oc_numero_pedido)
          WHEN 'oc_entrada' THEN to_jsonb(fp.oc_entrada)
          WHEN 'oc_entrada_colecao' THEN to_jsonb(fp.oc_entrada_colecao)
          WHEN 'oc_entrada_subcolecao' THEN to_jsonb(fp.oc_entrada_subcolecao)
          WHEN 'oc_entrada_mes' THEN to_jsonb(fp.oc_entrada_mes)
          WHEN 'oc_entrada_ano' THEN to_jsonb(fp.oc_entrada_ano)
          ELSE 'null'::jsonb
        END;
        v_plana := v_plana || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
      END LOOP;
      v_l3 := v_l3 || v_plana;
    END LOOP;
  END IF;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;
  IF v_n3 THEN v_niv := v_niv || jsonb_build_object('3', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l3) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos), 'total', v_total, 'niveis', v_niv);
END
$function$;

CREATE OR REPLACE FUNCTION public.exportar_tecidos(_categoria text, _campos text[], _niveis text[], _limite integer DEFAULT NULL::integer, _entrada text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_tenant uuid := public._exportar_exige();  -- login + loja ativa + permissao `exportar_dados`
BEGIN
  RETURN public._exportar_tecidos_core(v_tenant, _categoria, _campos, _niveis, _limite, _entrada);
END
$function$;

-- ======================================================================================================================================
-- 2) ACLs (inv. #9 / S1 / S5: _core revogado de PUBLIC, anon, authenticated; wrapper so authenticated e service_role)
-- ======================================================================================================================================
REVOKE ALL ON FUNCTION public._exportar_tecidos_core(uuid, text, text[], text[], integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_tecidos_core(uuid, text, text[], text[], integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.exportar_tecidos(text, text[], text[], integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exportar_tecidos(text, text[], text[], integer, text) TO authenticated, service_role;

-- ======================================================================================================================================
-- 3) POS-CONDICOES (sem overloads antigos, ACLs e md5 exatos)
-- ======================================================================================================================================
DO $pos$
DECLARE
  v text;
BEGIN
  IF to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'base_plana900_pos: overload antigo _exportar_tecidos_core(5 args) ainda existe' USING ERRCODE = 'P0001';
  END IF;
  IF to_regprocedure('public.exportar_tecidos(text,text[],text[],integer)') IS NOT NULL THEN
    RAISE EXCEPTION 'base_plana900_pos: overload antigo exportar_tecidos(4 args) ainda existe' USING ERRCODE = 'P0001';
  END IF;

  IF has_function_privilege('anon', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'base_plana900_pos: ACL invalida em _exportar_tecidos_core(6 args)' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public.exportar_tecidos(text,text[],text[],integer,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.exportar_tecidos(text,text[],text[],integer,text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.exportar_tecidos(text,text[],text[],integer,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'base_plana900_pos: ACL invalida em exportar_tecidos(5 args)' USING ERRCODE = 'P0001';
  END IF;

  v := md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer,text)')));
  IF v <> '88e5c565b03e5d1d56edd6455966a077' THEN
    RAISE EXCEPTION 'base_plana900_pos: _exportar_tecidos_core md5 % (esperado 88e5c565b03e5d1d56edd6455966a077)', v USING ERRCODE = 'P0001';
  END IF;
  v := md5(pg_get_functiondef(to_regprocedure('public.exportar_tecidos(text,text[],text[],integer,text)')));
  IF v <> '0de14c7188e526e7cb10d19c75593a84' THEN
    RAISE EXCEPTION 'base_plana900_pos: exportar_tecidos md5 % (esperado 0de14c7188e526e7cb10d19c75593a84)', v USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
