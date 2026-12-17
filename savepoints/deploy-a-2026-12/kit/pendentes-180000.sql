-- DEPLOY A — o que a trava (20261231180000) RECUSARIA hoje (SÓ LEITURA; chamado pelo ida.sh depois da correção e antes da 180000; pode rodar sozinho).
-- A guarda de dados da 180000 aborta se (a) alguma linha de modelo_grades tem total (NULL = 0) <> soma dos tamanhos E não é uma sobra confirmada válida (`correcao_pendente: N linhas`) ou (b) existe bloco
-- repetido em modelo_tecidos (`bloco_duplicado: N grupos`). Este arquivo faz as MESMAS contas, ANTES, para o kit parar com uma mensagem clara (e a lista dos cards) em vez do erro cru da migration.
-- Só vale com a 175000 + 176000 aplicadas (usa `_e1_sobra_aceita` e `_e1_tamanhos_loja`).
--   psql "$DB" -X -q -v ON_ERROR_STOP=1 -f pendentes-180000.sql      (o ida.sh passa PGOPTIONS='-c default_transaction_read_only=on')
\set ON_ERROR_STOP on
\pset null '(nulo)'
\pset pager off
\set somag 'CASE WHEN jsonb_typeof(g.grades) = ''object'' THEN coalesce((SELECT sum(CASE jsonb_typeof(ce.value) WHEN ''number'' THEN greatest(round((ce.value #>> ''{}'')::numeric), 0) WHEN ''string'' THEN (CASE WHEN btrim(ce.value #>> ''{}'', E'' \\t\\r\\n'') ~ ''^[+-]?([0-9]+(\\.[0-9]*)?|\\.[0-9]+)$'' THEN greatest(round(btrim(ce.value #>> ''{}'', E'' \\t\\r\\n'')::numeric), 0) ELSE 0 END) ELSE 0 END) FROM jsonb_each(g.grades) AS ce), 0) ELSE 0 END'
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';
SELECT count(*) AS pendentes, count(DISTINCT g.modelo_id) AS cards
  FROM public.modelo_grades g
 WHERE coalesce(g.grade_total, 0) <> :somag
   AND NOT (g.sobra_confirmada_em IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.modelos m
          WHERE m.id = g.modelo_id AND coalesce(m.origem, 'interno') = 'interno'
            AND public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), coalesce(m.proporcoes, '{}'::jsonb), public._e1_tamanhos_loja(m.tenant_id), m.tamanho_tipo)))
\gset
SELECT count(*) AS blocos_dup FROM (SELECT 1 FROM public.modelo_tecidos WHERE modelo_id IS NOT NULL GROUP BY modelo_id, tipo, numero HAVING count(*) > 1) d
\gset
\echo '   Linhas de grade que a trava RECUSARIA (os cards, com o motivo de a correção não os ter tratado):'
SELECT t.nome AS loja, coalesce(nullif(m.ref, ''), '(sem REF)') AS ref, m.nome AS card, coalesce(m.origem, 'interno') AS origem,
       CASE WHEN m.custo_fechado_em IS NOT NULL THEN 'CUSTO FECHADO em ' || m.custo_fechado_em::date::text || ' por ' || coalesce(m.custo_fechado_por_nome, '?') ELSE '' END AS custo,
       count(*) AS linhas, string_agg('v' || g.variante_numero || ' total ' || coalesce(g.grade_total, 0) || ' soma ' || (:somag), '; ' ORDER BY g.variante_numero) AS detalhe
  FROM public.modelo_grades g JOIN public.modelos m ON m.id = g.modelo_id JOIN public.tenants t ON t.id = m.tenant_id
 WHERE coalesce(g.grade_total, 0) <> :somag
   AND NOT (g.sobra_confirmada_em IS NOT NULL AND coalesce(m.origem, 'interno') = 'interno'
            AND public._e1_sobra_aceita(g.grades, coalesce(g.grade_total, 0), coalesce(m.proporcoes, '{}'::jsonb), public._e1_tamanhos_loja(m.tenant_id), m.tamanho_tipo))
 GROUP BY 1, 2, 3, 4, 5 ORDER BY 1, 3 LIMIT 40;
\echo RESULTADO pendentes_180000 :pendentes
\echo RESULTADO pendentes_cards :cards
\echo RESULTADO blocos_duplicados :blocos_dup
ROLLBACK;
