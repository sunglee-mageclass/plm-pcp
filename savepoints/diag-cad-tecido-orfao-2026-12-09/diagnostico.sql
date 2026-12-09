-- DIAGNÓSTICO (SÓ LEITURA): tecido/forro no CAD que NÃO está mais na composição (BOM) do produto — "tecido fantasma".
-- Rodar:  psql "$(cat /tmp/dburl.txt)" -f diagnostico.sql      (é SELECT puro; não muda nada)
-- Um "fantasma" = linha de cad_tecidos sem (tipo, numero) correspondente em modelo_tecidos do MESMO modelo.
-- "Seguro de limpar" (proposta, só com a SUA aprovação item a item) = CAD ainda NÃO cortado (enviado_corte=false), sem metragem enviada
-- e sem baixa de estoque. Os demais (já cortados / com metragem / com baixa) são só LISTADOS para você decidir.
\pset null '-'

\echo '== 1. O produto OPVC1640: composição (BOM) x CAD =='
SELECT 'BOM' AS onde, mt.tipo, mt.numero, a.nome AS artigo, mt.created_at::date AS desde
FROM modelos m JOIN modelo_tecidos mt ON mt.modelo_id = m.id LEFT JOIN artigos a ON a.id = mt.artigo_id
WHERE m.ref = 'OPVC1640'
UNION ALL
SELECT 'CAD', ct.tipo, ct.numero, a.nome, ct.created_at::date
FROM modelos m JOIN cad c ON c.modelo_id = m.id JOIN cad_tecidos ct ON ct.cad_id = c.id LEFT JOIN artigos a ON a.id = ct.artigo_id
WHERE m.ref = 'OPVC1640'
ORDER BY 1 DESC, 2, 3;

\echo
\echo '== 2. Resumo dos fantasmas por situação do CAD =='
WITH f AS (
  SELECT m.tenant_id, m.id AS modelo_id, m.ref, m.nome AS produto, c.id AS cad_id, c.enviado_corte, ct.id AS cad_tecido_id, ct.tipo, ct.numero,
         a.nome AS artigo, ct.created_at,
         COALESCE((SELECT sum(ctv.metragem_enviada) FROM cad_tecido_variantes ctv WHERE ctv.cad_tecido_id = ct.id), 0) AS metragem_enviada,
         EXISTS (SELECT 1 FROM estoque_tecido_baixas b JOIN cad_tecido_variantes ctv ON ctv.variante_tecido_id = b.variante_tecido_id
                  WHERE b.cad_id = c.id AND ctv.cad_tecido_id = ct.id) AS tem_baixa,
         (COALESCE(ct.consumo_cad,0) > 0 OR COALESCE(ct.tamanho_folha,0) > 0 OR COALESCE(ct.loss_percent_cad,0) > 0
          OR COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0) + COALESCE(v.metragem_planejada,0)) FROM cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id),0) > 0) AS dado_digitado
  FROM cad_tecidos ct
  JOIN cad c ON c.id = ct.cad_id
  JOIN modelos m ON m.id = c.modelo_id
  LEFT JOIN artigos a ON a.id = ct.artigo_id
  WHERE NOT EXISTS (SELECT 1 FROM modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
)
SELECT CASE WHEN NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa AND NOT dado_digitado AND NOT (tipo='tecido' AND numero=1)
              THEN 'A) nao cortado, sem metragem/baixa/dado digitado (a limpeza.sql apaga)'
            WHEN NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa
              THEN 'B) nao cortado, mas com dado digitado no CAD (revisar)'
            ELSE 'C) JA CORTADO ou com metragem/baixa (so listar; decisao sua)' END AS grupo,
       count(*) AS linhas_fantasma, count(DISTINCT modelo_id) AS produtos
FROM f GROUP BY 1 ORDER BY 1;

\echo
\echo '== 3. Lista completa (1 linha por tecido fantasma) =='
WITH f AS (
  SELECT t.nome AS loja, m.ref, m.nome AS produto, c.enviado_corte, m.lancado, ct.tipo, ct.numero, a.nome AS artigo, ct.created_at::date AS no_cad_desde,
         COALESCE((SELECT sum(ctv.metragem_enviada) FROM cad_tecido_variantes ctv WHERE ctv.cad_tecido_id = ct.id), 0) AS metragem_enviada,
         EXISTS (SELECT 1 FROM estoque_tecido_baixas b JOIN cad_tecido_variantes ctv ON ctv.variante_tecido_id = b.variante_tecido_id
                  WHERE b.cad_id = c.id AND ctv.cad_tecido_id = ct.id) AS tem_baixa
  FROM cad_tecidos ct
  JOIN cad c ON c.id = ct.cad_id
  JOIN modelos m ON m.id = c.modelo_id
  JOIN tenants t ON t.id = m.tenant_id
  LEFT JOIN artigos a ON a.id = ct.artigo_id
  WHERE NOT EXISTS (SELECT 1 FROM modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
)
SELECT loja, ref, produto, enviado_corte AS cortado, tipo, numero AS n, artigo, no_cad_desde, metragem_enviada, tem_baixa AS baixou_estoque
FROM f ORDER BY (NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa) DESC, loja, ref, tipo, numero;
