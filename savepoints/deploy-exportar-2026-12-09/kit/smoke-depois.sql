-- DEPLOY DO EXPORTAR DADOS (09/dez) — SMOKE DEPOIS DA IDA (SÓ LEITURA: transação READ ONLY + ROLLBACK).
-- Chama as 2 funções novas de verdade e confere que as colunas novas voltam (o md5 prova o TEXTO; isto prova que RODA).
--   produto: na loja com mais produtos (limite 20).
--   tecido : (1) na loja com mais itens de OC que o export CONTA (com variante, não cancelados, em OC que não é rolo) - é a que exercita o cálculo de pedido/cancelado/nº de OCs/
--            última entrega - e exige que algum artigo do nível 1 venha com oc_qtd > 0 (só quando a loja tem esse tipo de item: sem item, sem exigência);
--            (2) na loja com mais artigos, se for outra. Os dois casos SEM limite (todos os artigos), imprimem "SMOKE tecido OK|FALHOU (...)".
-- Rodado pelo ./ida-exportar.sh no fim (e, se quiser, à mão:  psql "$(cat /tmp/dburl.txt)" -X -v ON_ERROR_STOP=1 -f smoke-depois.sql).
-- Sai com 'SMOKE produto OK|FALHOU|SKIP' e 'SMOKE tecido OK|FALHOU|SKIP'. FALHOU (ou erro SQL) = NÃO publique o site: rode ./volta-exportar.sh.
\set ON_ERROR_STOP on
\pset pager off
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';

-- lojas dos testes (vazio = nenhuma): tid_oc = mais itens de OC contáveis; tid_art = mais artigos; tid_prod = mais produtos
SELECT coalesce((SELECT o.tenant_id::text
                   FROM public.ocs_tecido_itens it
                   JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id
                   JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = o.tenant_id
                  WHERE NOT coalesce(it.cancelado, false) AND NOT coalesce(o.is_rolo, false)
                  GROUP BY o.tenant_id ORDER BY count(*) DESC, o.tenant_id LIMIT 1), '') AS tid_oc,
       coalesce((SELECT t.id::text FROM public.tenants t WHERE EXISTS (SELECT 1 FROM public.artigos a WHERE a.tenant_id = t.id)
                  ORDER BY (SELECT count(*) FROM public.artigos a WHERE a.tenant_id = t.id) DESC, t.id LIMIT 1), '') AS tid_art,
       coalesce((SELECT t.id::text FROM public.tenants t WHERE EXISTS (SELECT 1 FROM public.modelos m WHERE m.tenant_id = t.id)
                  ORDER BY (SELECT count(*) FROM public.modelos m WHERE m.tenant_id = t.id) DESC, t.id LIMIT 1), '') AS tid_prod
\gset
SELECT (:'tid_oc' <> '' OR :'tid_art' <> '') AS rodar_tec, (:'tid_prod' <> '') AS rodar_prod
\gset

\if :rodar_prod
  SELECT
    CASE WHEN (r -> 'colunas') @> '["nome","lancamento"]'::jsonb
          AND jsonb_array_length(r -> 'niveis' -> '1') > 0
          AND (r -> 'niveis' -> '1' -> 0) ? 'lancamento'
         THEN 'OK' ELSE 'FALHOU' END AS st,
    coalesce(r ->> 'total', '?') AS total,
    jsonb_array_length(r -> 'niveis' -> '1') AS n1,
    jsonb_array_length(r -> 'niveis' -> '2') AS n2
  FROM (SELECT public._exportar_produtos_core(:'tid_prod'::uuid, NULL, NULL, ARRAY['nome', 'lancamento'], ARRAY['1', '2'], 20, 0) AS r) x
  \gset prod_
  \echo SMOKE produto :prod_st (loja :tid_prod ; total :prod_total ; linhas nivel 1 = :prod_n1 ; nivel 2 = :prod_n2)
\else
  \echo SMOKE produto SKIP (nenhuma loja com produto)
\endif

\if :rodar_tec
  -- uma linha de saída por loja (tuples-only/unaligned: a linha sai como está, sem cabeçalho); sem limite (NULL) = todos os artigos
  \pset tuples_only on
  \pset format unaligned
  WITH lojas(tid, papel) AS (
    SELECT :'tid_oc', 'loja com mais itens de OC' WHERE :'tid_oc' <> ''
    UNION ALL
    SELECT :'tid_art', 'loja com mais artigos' WHERE :'tid_art' <> '' AND :'tid_art' <> :'tid_oc'
  ), x AS (
    SELECT l.tid, l.papel,
           -- esta loja tem item de OC que o export conta? (com variante, não cancelado, em OC que não é rolo: nunca é "rolo derivado")
           EXISTS (SELECT 1 FROM public.ocs_tecido_itens it
                     JOIN public.ocs_tecido o ON o.id = it.oc_tecido_id AND o.tenant_id = l.tid::uuid
                     JOIN public.variantes_tecido vt ON vt.id = it.variante_tecido_id AND vt.tenant_id = o.tenant_id
                    WHERE NOT coalesce(it.cancelado, false) AND NOT coalesce(o.is_rolo, false)) AS tem_oc,
           public._exportar_tecidos_core(l.tid::uuid, NULL,
             ARRAY['nome','oc_pedido_m','oc_recebido_m','oc_a_receber_m','est_fisico_m','est_previsto_m','est_reservado_m','cq_ok_m','cq_pendente_m','cq_alerta_m','oc_qtd','oc_cancelado_m','oc_ultima_entrega'],
             ARRAY['1', '2'], NULL) AS r
      FROM lojas l
  ), y AS (
    SELECT x.*,
           (SELECT count(*) FROM jsonb_array_elements(x.r -> 'niveis' -> '1') e WHERE coalesce((e ->> 'oc_qtd')::numeric, 0) > 0) AS n_oc
      FROM x
  )
  SELECT 'SMOKE tecido '
         || CASE WHEN (r -> 'colunas') @> '["nome","oc_pedido_m","oc_recebido_m","oc_a_receber_m","est_fisico_m","est_previsto_m","est_reservado_m","cq_ok_m","cq_pendente_m","cq_alerta_m","oc_qtd","oc_cancelado_m","oc_ultima_entrega"]'::jsonb
                  AND jsonb_array_length(r -> 'niveis' -> '1') > 0
                  AND jsonb_array_length(r -> 'niveis' -> '2') > 0
                  AND (SELECT bool_and((r -> 'niveis' -> '1' -> 0) ? k)
                         FROM unnest(ARRAY['oc_pedido_m','oc_recebido_m','oc_a_receber_m','est_fisico_m','est_previsto_m','est_reservado_m','cq_ok_m','cq_pendente_m','cq_alerta_m','oc_qtd','oc_cancelado_m','oc_ultima_entrega']) AS k)
                  AND (NOT tem_oc OR n_oc > 0)
                 THEN 'OK' ELSE 'FALHOU' END
         || ' (' || papel || ': loja ' || tid || ' ; total ' || coalesce(r ->> 'total', '?')
         || ' ; linhas nivel 1 = ' || jsonb_array_length(r -> 'niveis' -> '1') || ' ; nivel 2 = ' || jsonb_array_length(r -> 'niveis' -> '2')
         || ' ; ' || CASE WHEN tem_oc THEN 'artigos com oc_qtd > 0 = ' || n_oc || ' (exigido pelo menos 1)'
                          ELSE 'sem item de OC contavel nesta loja: o calculo de OC rodou vazio, so as chaves foram conferidas' END || ')'
    FROM y
   ORDER BY papel DESC;
  \pset format aligned
  \pset tuples_only off
\else
  \echo SMOKE tecido SKIP (nenhuma loja com tecido)
\endif

ROLLBACK;
