-- DEPLOY DO EXPORTAR DADOS (09/dez) — SMOKE DEPOIS DA IDA (SÓ LEITURA: transação READ ONLY + ROLLBACK).
-- Chama as 2 funções novas de verdade, 1 vez cada, na loja com mais dado, e confere que as colunas novas voltam (o md5 prova o TEXTO; isto prova que RODA).
-- Rodado pelo ./ida-exportar.sh no fim (e, se quiser, à mão:  psql "$(cat /tmp/dburl.txt)" -X -v ON_ERROR_STOP=1 -f smoke-depois.sql).
-- Sai com 'SMOKE produto OK|FALHOU|SKIP' e 'SMOKE tecido OK|FALHOU|SKIP'. FALHOU (ou erro SQL) = NÃO publique o site: rode ./volta-exportar.sh.
\set ON_ERROR_STOP on
\pset pager off
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';

-- loja do teste de tecido = a com mais artigos; loja do teste de produto = a com mais produtos (vazio = nenhuma)
SELECT coalesce((SELECT t.id::text FROM public.tenants t WHERE EXISTS (SELECT 1 FROM public.artigos a WHERE a.tenant_id = t.id)
                  ORDER BY (SELECT count(*) FROM public.artigos a WHERE a.tenant_id = t.id) DESC, t.id LIMIT 1), '') AS tid_tec,
       coalesce((SELECT t.id::text FROM public.tenants t WHERE EXISTS (SELECT 1 FROM public.modelos m WHERE m.tenant_id = t.id)
                  ORDER BY (SELECT count(*) FROM public.modelos m WHERE m.tenant_id = t.id) DESC, t.id LIMIT 1), '') AS tid_prod
\gset
SELECT (:'tid_tec' <> '') AS rodar_tec, (:'tid_prod' <> '') AS rodar_prod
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
  SELECT
    CASE WHEN (r -> 'colunas') @> '["nome","oc_pedido_m","oc_recebido_m","oc_a_receber_m","est_fisico_m","est_previsto_m","est_reservado_m","cq_ok_m","cq_pendente_m","cq_alerta_m","oc_qtd","oc_cancelado_m","oc_ultima_entrega"]'::jsonb
          AND jsonb_array_length(r -> 'niveis' -> '1') > 0
          AND jsonb_array_length(r -> 'niveis' -> '2') > 0
          AND (SELECT bool_and((r -> 'niveis' -> '1' -> 0) ? k)
                 FROM unnest(ARRAY['oc_pedido_m','oc_recebido_m','oc_a_receber_m','est_fisico_m','est_previsto_m','est_reservado_m','cq_ok_m','cq_pendente_m','cq_alerta_m','oc_qtd','oc_cancelado_m','oc_ultima_entrega']) AS k)
         THEN 'OK' ELSE 'FALHOU' END AS st,
    coalesce(r ->> 'total', '?') AS total,
    jsonb_array_length(r -> 'niveis' -> '1') AS n1,
    jsonb_array_length(r -> 'niveis' -> '2') AS n2
  FROM (SELECT public._exportar_tecidos_core(:'tid_tec'::uuid, NULL,
          ARRAY['nome','oc_pedido_m','oc_recebido_m','oc_a_receber_m','est_fisico_m','est_previsto_m','est_reservado_m','cq_ok_m','cq_pendente_m','cq_alerta_m','oc_qtd','oc_cancelado_m','oc_ultima_entrega'],
          ARRAY['1', '2'], 20) AS r) x
  \gset tec_
  \echo SMOKE tecido :tec_st (loja :tid_tec ; total :tec_total ; linhas nivel 1 = :tec_n1 ; nivel 2 = :tec_n2)
\else
  \echo SMOKE tecido SKIP (nenhuma loja com tecido)
\endif

ROLLBACK;
