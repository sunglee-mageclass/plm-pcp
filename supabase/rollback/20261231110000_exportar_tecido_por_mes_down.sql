-- Inverso de supabase/migrations/20261231110000_exportar_tecido_por_mes.sql (Exportar tecido por mes + tipo).
-- GERADO por .superpowers/sdd/2026-12-14-exportar-lupa-copiar-historico/mig/gen_tecido_mes.py (nunca editar a mao).
-- O que faz: devolve o texto de ANTES de public._exportar_tecidos_core (md5 a9b86fc21fef64bd9058b4c9c91c4a17): sem a chave `tipo`, sem a ordem por Tipo, sem as chaves de meta e sem as
-- linhas de mes. Nenhum dado, tabela ou coluna: nada a perder. O wrapper exportar_tecidos nao mudou.
-- Guarda: so roda sobre o DEPOIS da ida (ou sobre o proprio ANTES, idempotente: 2a vez = no-op); recusa se outra frente mexeu no texto - em especial a
-- 20261231111000 (numero do pedido), que usa o DEPOIS desta como ANTES: desfaca-a ANTES (LIFO).
-- Trava: SO catalogo (CREATE OR REPLACE; nenhuma trava de tabela, nada em auth/storage/realtime). Qualquer hora.
-- ORDEM (LIFO): SITE PRIMEIRO (site novo + core de antes = a coluna Tipo marcada dispara exportar_campo_invalido e o modo por mes some), depois a 111000_down
-- (se aplicada), depois este arquivo, ANTES de 20261226110000_export_tecido_colunas_down.sql (este RECUSA com a 110000 viva) e de
-- 20261212100000_exportar_por_tipo_down.sql (DROPa o core sem guarda).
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
  v := md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)')));
  IF v IS NULL OR v NOT IN ('a9b86fc21fef64bd9058b4c9c91c4a17', '2790ed75c124bfb21dfebb59c9fee2d1') THEN
    RAISE EXCEPTION 'tecmes_down: public._exportar_tecidos_core(uuid,text,text[],text[],integer) com texto inesperado (md5 %) - outra frente mexeu; desfaca-a antes', coalesce(v, 'ausente') USING ERRCODE = 'P0001';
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
    'largura', 'fornecedor', 'mes', 'ano', 'categorias', 'subcategoria_tecido', 'cor_base', 'cor_apelido', 'codigo_variante',
    'oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m',
    'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega'];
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
  -- [export-tecido-colunas 09/dez] colunas de OC / estoque / CQ / compras (12 chaves): so viram calculo quando alguma e pedida
  v_mov_chaves constant text[] := ARRAY['oc_pedido_m', 'oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m', 'oc_qtd', 'oc_cancelado_m', 'oc_ultima_entrega'];
  v_tem_est boolean;
  v_tem_oc boolean;
  v_tem_mov boolean;
  v_mov jsonb := '{}'::jsonb;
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

  -- [export-tecido-colunas 09/dez] OC / estoque / CQ / compras: UMA pre-carga, so do que foi pedido. O mapa e por uuid (variante OU artigo: coalesce(vid, aid);
  -- ids de tabelas diferentes nunca colidem). Recebido / a receber / estoque / CQ vem do _estoque_tecido_core (fonte unica da tela de Estoque, inv. #4):
  -- oc_recebido_m = recebido_m (LIQUIDO da separacao de rolo), oc_a_receber_m = prev_receb_m; 1 chamada para a loja toda, NUNCA por artigo.
  -- Pedido / cancelado / no de OCs / ultima entrega = sub-agregado de ocs_tecido_itens com a MESMA conversao kg->m do core (rendimento do artigo do item;
  -- kg sem rendimento = 0 m), sem a OC de rolo DERIVADA de separacao (tem origem OU o core a netra do item de origem, ver rolo_der; transferencia interna, nao compra);
  -- o rolo AVULSO (sem origem e sem baixa de separacao) conta como compra, coerente com o Recebido. O total do ARTIGO sai do proprio GROUPING SETS
  -- (oc_qtd e distinct e a ultima entrega e max: nao se derivam da soma das variantes).
  v_tem_est := v_campos && ARRAY['oc_recebido_m', 'oc_a_receber_m', 'est_fisico_m', 'est_previsto_m', 'est_reservado_m', 'cq_ok_m', 'cq_pendente_m', 'cq_alerta_m']::text[];
  v_tem_oc := v_campos && ARRAY['oc_pedido_m', 'oc_cancelado_m', 'oc_qtd', 'oc_ultima_entrega']::text[];
  v_tem_mov := v_tem_est OR v_tem_oc;
  IF v_tem_mov THEN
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
        rolo_der AS (
          -- OC de rolo DERIVADA de separacao = (a) a que tem rolo_origem_item_id - inclusive a que o "Cancelar rolo" deixou SEM baixa (o item vira cancelado e a baixa
          -- e apagada, mas a origem fica; o item cancelado do rolo NAO e compra cancelada) - OU (b) a que o _estoque_tecido_core netra (CTE separado/sep_item): baixa
          -- 'separacao_rolo' ligada ao rolo (rolo_id) cujo item de ORIGEM o core conta (nao cancelado, com variante, de OC recebida da loja). Rolo AVULSO (sem origem e
          -- sem baixa) nao entra aqui: conta como compra.
          SELECT ro0.id
            FROM public.ocs_tecido ro0
           WHERE v_tem_oc AND ro0.tenant_id = _tenant AND ro0.is_rolo AND ro0.rolo_origem_item_id IS NOT NULL
          UNION
          SELECT b.rolo_id AS id
            FROM public.estoque_tecido_baixas b
            JOIN public.ocs_tecido_itens oi ON oi.id = b.oc_tecido_item_id AND oi.variante_tecido_id IS NOT NULL AND NOT coalesce(oi.cancelado, false)
            JOIN public.ocs_tecido oo ON oo.id = oi.oc_tecido_id AND oo.tenant_id = _tenant AND oo.status = 'recebido'
            JOIN public.ocs_tecido ro ON ro.id = b.rolo_id AND ro.tenant_id = _tenant AND ro.is_rolo
           WHERE v_tem_oc AND b.origem = 'separacao_rolo'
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
            LEFT JOIN public.artigos a ON a.id = it.artigo_id
           WHERE v_tem_oc AND vt.artigo_id = ANY (v_ids) AND NOT EXISTS (SELECT 1 FROM rolo_der d WHERE d.id = o.id)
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
        ELSE (CASE WHEN c = ANY (v_mov_chaves) THEN
                 -- [export-tecido-colunas] total do ARTIGO (soma das variantes; oc_qtd distinct; ultima entrega max). Sem OC/estoque = 0 (ultima entrega = null)
                 coalesce(v_mov -> r.id::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END)
               END)  -- cor_base / cor_apelido / codigo_variante: so nas linhas de variante (NULL)
      END;
      v_pai := v_pai || jsonb_build_object(c, coalesce(v_val, 'null'::jsonb));
    END LOOP;

    IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
    IF v_n2 THEN
      v_l2 := v_l2 || v_pai;
      -- filhas: 1 linha por variante (cor base + apelido) do tecido, da loja
      FOR s IN
        SELECT co.nome::text AS cor_nome, ap.nome::text AS apelido_nome, vt.codigo_variante::text AS codigo, vt.id AS vid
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
        IF v_tem_mov THEN
          -- [export-tecido-colunas] a filha comeca como copia do pai (total do artigo): sobrescreve cada nova com o da PROPRIA variante (sem OC/estoque = 0)
          FOREACH c IN ARRAY v_campos LOOP
            IF c = ANY (v_mov_chaves) THEN
              v_fil := v_fil || jsonb_build_object(c, coalesce(v_mov -> s.vid::text -> c, CASE WHEN c = 'oc_ultima_entrega' THEN 'null'::jsonb ELSE '0'::jsonb END));
            END IF;
          END LOOP;
        END IF;
        v_l2 := v_l2 || v_fil;
      END LOOP;
    END IF;
  END LOOP;

  IF v_n1 THEN v_niv := v_niv || jsonb_build_object('1', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l1) AS x), '[]'::jsonb)); END IF;
  IF v_n2 THEN v_niv := v_niv || jsonb_build_object('2', coalesce((SELECT jsonb_agg(x) FROM unnest(v_l2) AS x), '[]'::jsonb)); END IF;

  RETURN jsonb_build_object('colunas', to_jsonb(v_campos), 'total', v_total, 'niveis', v_niv);
END
$function$;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef(to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'))) IS DISTINCT FROM 'a9b86fc21fef64bd9058b4c9c91c4a17' THEN
    RAISE EXCEPTION 'tecmes_down: pos-condicao falhou em public._exportar_tecidos_core(uuid,text,text[],text[],integer) (esperado a9b86fc21fef64bd9058b4c9c91c4a17)' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public._exportar_tecidos_core(uuid,text,text[],text[],integer)') AND coalesce(p.proacl::text, '') = '{postgres=X/postgres,service_role=X/postgres}'
                    AND p.prosecdef AND p.provolatile = 's' AND p.proconfig = ARRAY['search_path=public'] AND p.prorettype = 'jsonb'::regtype) THEN
    RAISE EXCEPTION 'tecmes_down: ACL/atributos de public._exportar_tecidos_core(uuid,text,text[],text[],integer) mudaram' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

NOTIFY pgrst, 'reload schema';

COMMIT;
