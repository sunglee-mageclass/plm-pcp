-- Exportar dados > Tecido: 12 colunas NOVAS de OC / estoque / CQ / compras (nivel 1 = total do ARTIGO, nivel 2 = por VARIANTE; a linha-pai do nivel 2 tambem e o total do artigo).
-- Pedido do dono 09/dez (entra na frente do Exportar; deploy junto com a 20261226100000_exportar_lancamento). Plano: docs/superpowers/plans/2026-12-08-export-tecido-colunas.md (Task 2).
-- GERADO por troca de texto EXATA (6 ancoras, 1x cada) sobre o pg_get_functiondef VIVO de public._exportar_tecidos_core (5 args); nunca editar a mao.
-- Chaves novas (v_catalogo, DEPOIS das 16 atuais, nesta ordem): oc_pedido_m, oc_recebido_m, oc_a_receber_m | est_fisico_m, est_previsto_m, est_reservado_m |
--   cq_ok_m, cq_pendente_m, cq_alerta_m | oc_qtd, oc_cancelado_m, oc_ultima_entrega. As 16 de antes seguem iguais; chave invalida continua exportar_campo_invalido.
-- FONTE DOS NUMEROS (inv. #4, nenhuma conta nova): recebido / a receber / fisico / previsto / reservado / CQ ok-pendente-alerta = colunas do _estoque_tecido_core
--   (recebido_m, prev_receb_m, fisico, previsto, reservado, recebido_cq_*_m) - a MESMA fonte da tela de Estoque; 1 chamada para a loja toda (nunca por artigo), e so
--   quando alguma dessas 8 colunas e pedida. Pedido / cancelado / no de OCs / ultima entrega = sub-agregado de ocs_tecido_itens (so quando alguma das 4 e pedida) com a
--   conversao kg->m do core (rendimento do ARTIGO do item; kg sem rendimento = 0 m, sem divisao).
-- RULINGS (decisoes de regra que o spec nao fechava):
--   R1 recebido = recebido_m do core = LIQUIDO da separacao de rolo (o "Recebido" da tela de Estoque); bruto contaria 2x o rolo separado (a OC de rolo e uma OC recebida).
--      Soma por item de OC recebida e nao cancelada de (saldo_oc_item_m + baixas que NAO sao separacao_rolo) = recebido (testado).
--   R2 a receber = prev_receb_m do core = pedida (kg->m) dos itens nao cancelados de OC ENCOMENDADA (inclui a pedida da reposicao de troca). OC RECEBIDA com
--      recebida < pedida (recebimento parcial): a diferenca NAO e a receber (a OC esta fechada, como no previsto do Estoque); OC encomendada com recebida digitada: ainda a receber.
--   R3 (ruling do coordenador, 09/dez) so a OC de rolo DERIVADA de separacao fica FORA de pedido, cancelado, no de OCs e ultima entrega (e transferencia interna, nao compra; contaria 2x).
--      Derivada = (a) a OC de rolo com rolo_origem_item_id preenchido OU (b) a que o _estoque_tecido_core netra por baixa 'separacao_rolo' (rolo_id = a OC de rolo, de item de ORIGEM que o
--      core conta: nao cancelado, com variante, de OC recebida da loja). O caso (a) cobre o botao "Cancelar rolo" (_cancelar_rolo_core): ele marca os itens do rolo cancelado=true e APAGA a
--      baixa de separacao (o _reabrir_rolo_core a recoloca), deixando so a origem - o item cancelado do rolo e a separacao desfeita, NAO uma compra cancelada, e nao entra no Recebido.
--      O rolo AVULSO (sem origem e sem baixa; estoque inicial lancado direto) entra no Recebido/Fisico/CQ e, por isso, TAMBEM conta como compra normal em Pedido, Cancelado, no de OCs e
--      Ultima entrega (senao Recebido > Pedido, com Pedido 0 / OCs 0 / sem data). Um avulso cancelado conta em Cancelado como qualquer compra cancelada.
--      Na copia: Ave Rara 11 rolos avulsos (2.758,9 m) e 1 rolo derivado cancelado pelo Cancelar rolo (190,1 kg = 384 m, R0-2611120000000065), Loja Teste 2 avulsos, French 1 avulso.
--   R4 pedido = pedida (kg->m) dos itens NAO cancelados de OC que nao seja rolo derivado (R3), qualquer status (encomendado ou recebido); a reposicao de troca conta pela pedida (como no previsto do core).
--      cancelado = pedida (kg->m) dos itens cancelados em OC que nao seja rolo derivado (pedido + cancelado = o que foi pedido no total).
--   R5 no de OCs = OCs (sem o rolo derivado) DISTINTAS com pelo menos 1 item nao cancelado da variante/artigo (OC so com item cancelado nao conta); ultima entrega = max(data_entrega)
--      das OCs RECEBIDAS (sem o rolo derivado) com item nao cancelado, formato DD/MM/AAAA como as outras datas do export (null = nenhuma).
--   R6 nivel do artigo: soma das variantes nas colunas aditivas (pedido, recebido, a receber, cancelado, estoque, CQ); oc_qtd = distinct de OCs e ultima entrega = max (NAO somam).
--      Itens de OC sem variante_tecido_id nao entram (igual ao core do Estoque, que os ignora).
--   R7 numeros em metros com 2 casas (round(..., 2), sem zeros a direita); sem OC/estoque = 0 (ultima entrega = null). Previsto pode ser negativo (reserva > fisico), como no Estoque.
-- O wrapper exportar_tecidos NAO muda. ACL do _core preservada (so service_role; sem EXECUTE para PUBLIC/anon/authenticated).
-- Nenhum dado, tabela ou policy muda. Sem trava de tabela (so CREATE OR REPLACE de funcao). Idempotente (a guarda aceita o texto de antes OU o de depois).
-- ============================== ACCEPTED-MD5 (guarda) ==============================
--   public._exportar_tecidos_core(uuid,text,text[],text[],integer)
--     ANTES  c924f282a9d67caa796c8b5c3c06720d  (20261212100000_exportar_por_tipo; igual na copia local e em producao)
--     DEPOIS a9b86fc21fef64bd9058b4c9c91c4a17
--   (md5 do pg_get_functiondef da COPIA LOCAL; confira a producao no Passo 0 do kit - se difere, gere de novo)
-- ====================================================================================
-- DEPENDENCIA: o _estoque_tecido_core com os 3 buckets de CQ (20261224200000_cq_tecido_estoque_buckets) tem de estar VIVO - a ida RECUSA sem as colunas recebido_cq_*_m
--   (o corpo plpgsql so consulta o core na hora de exportar; a guarda evita quebrar so la). LIFO: o _down desta migration roda ANTES do 20261224200000_down.
-- NAO liga check_function_bodies=off: o validador do plpgsql confere a sintaxe do corpo ja no CREATE (um erro de sintaxe aborta a ida, nao so a primeira exportacao).
-- Lado TS (proxima tarefa): espelhar as 12 chaves em CAMPOS_TECIDO (mesma ordem, grupos OC / Estoque / CQ / Compras) e apontar o anti-drift
--   tests/unit/exportar-campos-por-tipo.test.ts (que hoje le o v_catalogo de 20261212100000) para o v_catalogo DESTA migration (a lista e simples, sem comentario).
-- Volta: supabase/rollback/20261226110000_export_tecido_colunas_down.sql (devolve o texto de antes). Banco ANTES do site (site novo + banco velho: a coluna marcada dispara exportar_campo_invalido).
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
  IF v IS NULL OR v NOT IN ('c924f282a9d67caa796c8b5c3c06720d', 'a9b86fc21fef64bd9058b4c9c91c4a17') THEN
    RAISE EXCEPTION 'export_tecido_colunas: _exportar_tecidos_core com texto inesperado (md5 %) - outra frente mexeu; gere de novo', coalesce(v, 'ausente')
      USING ERRCODE = 'P0001';
  END IF;
  -- dependencia: o core de estoque com os 3 buckets de CQ (20261224200000)
  IF to_regprocedure('public._estoque_tecido_core(uuid)') IS NULL
     OR pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) NOT LIKE '%recebido_cq_ok_m%'
     OR pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) NOT LIKE '%recebido_cq_pendente_m%'
     OR pg_get_function_result(to_regprocedure('public._estoque_tecido_core(uuid)')) NOT LIKE '%recebido_cq_alerta_m%' THEN
    RAISE EXCEPTION 'export_tecido_colunas: _estoque_tecido_core sem as colunas recebido_cq_*_m - aplicar 20261224200000_cq_tecido_estoque_buckets antes'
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
$function$
;

REVOKE EXECUTE ON FUNCTION public._exportar_tecidos_core(uuid,text,text[],text[],integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._exportar_tecidos_core(uuid,text,text[],text[],integer) TO service_role;

DO $pos$
BEGIN
  IF md5(pg_get_functiondef('public._exportar_tecidos_core(uuid,text,text[],text[],integer)'::regprocedure)) <> 'a9b86fc21fef64bd9058b4c9c91c4a17' THEN
    RAISE EXCEPTION 'export_tecido_colunas: md5 do _core inesperado depois do CREATE OR REPLACE' USING ERRCODE = 'P0001';
  END IF;
  IF has_function_privilege('anon', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE') OR has_function_privilege('authenticated', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE')
     OR EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 WHERE p.oid = 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)'::regprocedure AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
    RAISE EXCEPTION 'export_tecido_colunas: o _core esta executavel por anon/authenticated/PUBLIC' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('service_role', 'public._exportar_tecidos_core(uuid,text,text[],text[],integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'export_tecido_colunas: service_role perdeu o EXECUTE do _core' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = '_exportar_tecidos_core') <> 1 THEN
    RAISE EXCEPTION 'export_tecido_colunas: sobrecarga residual de _exportar_tecidos_core' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

COMMIT;
