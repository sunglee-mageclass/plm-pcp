-- DIAGNOSTICO GLOBAL DO CAD (SO LEITURA) - 09/dez/2026
-- Rodar:  psql "$(cat /tmp/dburl.txt)" -f diagnostico-global.sql 2>&1 | tee ~/saida-diag-cad.txt      (e colar o resultado inteiro, ERROS incluidos)
--         (~/saida-diag-cad.txt fica na sua pasta HOME, FORA do repositorio: tem dados da loja, nunca commitar)
--
-- O QUE E: uma varredura de "fantasmas/orfaos" na familia do CAD, loja por loja. NAO muda nada: a transacao e READ ONLY
-- (o proprio Postgres recusa qualquer escrita) e termina em ROLLBACK; no fim ele prova que nao gravou nada.
-- Lembrete: "SEGURO (candidato)" so quer dizer "nenhum sinal de uso achado" - NADA e apagado aqui; apagar so depois de o dono aprovar item a item.
--
-- BLOCOS: 0 contexto | A sobras do tecido-fantasma (1a limpeza) | B irmaos do CAD (B1 variantes de tecido, B2 aviamentos,
--         B3 insumos, B4 grades, B5 servicos sem linha de M.O.) | C inventario das tabelas _bkp_ | D outros candidatos | E prova de so-leitura.
--
-- CLASSES (B): "SEGURO (candidato)" = sem nenhum sinal de uso; "NAO SEGURO" = ha sinal de uso (corte, baixa, dado digitado...);
--              "SO REVISAO HUMANA" = nao da para provar pelo codigo que e lixo (ex.: Tecido 1, produto sem composicao, revenda).
-- id8 = os 8 primeiros caracteres do id da linha (para voce citar na aprovacao item a item); codigo_da_lista = md5 dos ids dos SEGUROS
-- (a limpeza futura deve mostrar o mesmo codigo na previa: se mudar, a lista mudou).
-- O resultado e deterministico (sem now(); tudo ordenado): rodar 2x sem mexer no banco da a MESMA saida.
-- Robustez: se um bloco falhar (ex.: producao com tabela/coluna que a copia local nao tem), o erro aparece e o resto continua
-- (ON_ERROR_ROLLBACK usa um savepoint por comando, que nao escreve nada). Erro de leitura e so aviso; nao muda nenhum dado.
\set ON_ERROR_STOP off
\set ON_ERROR_ROLLBACK on
\pset null '-'
\pset pager off
\pset footer on
BEGIN READ ONLY;
SET LOCAL statement_timeout = '240s';
SET LOCAL lock_timeout = '3s';

\echo ''
\echo '================================================================================'
\echo '== 0. CONTEXTO (somente leitura: transaction_read_only deve ser ''on'')'
\echo '================================================================================'
SELECT current_setting('transaction_read_only') AS transaction_read_only, current_database() AS banco;

\echo '0.1 Lojas (CAD cortado = enviado ao corte; NULL = situacao desconhecida, tratada como CORTADO pelas regras)'
SELECT t.nome AS loja,
       (SELECT count(*) FROM public.modelos m WHERE m.tenant_id = t.id) AS produtos,
       (SELECT count(*) FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id WHERE m.tenant_id = t.id) AS cads,
       (SELECT count(*) FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id WHERE m.tenant_id = t.id AND c.enviado_corte IS TRUE) AS cortados,
       (SELECT count(*) FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id WHERE m.tenant_id = t.id AND c.enviado_corte IS NULL) AS corte_null,
       COALESCE((SELECT to_jsonb(tc) ->> 'kanban_automatico' FROM public.tenant_config tc WHERE tc.tenant_id = t.id), '-') AS kanban_automatico
  FROM public.tenants t
 ORDER BY t.nome, t.id;

\echo '0.2 Idade dos dados desta base (se esta base for a COPIA LOCAL, os numeros dela NAO valem para producao)'
SELECT (SELECT max(created_at)::date FROM public.modelos) AS produto_mais_recente,
       (SELECT max(created_at)::date FROM public.cad) AS cad_mais_recente,
       (SELECT max(created_at)::date FROM public.cad_tecidos) AS tecido_do_cad_mais_recente;

\echo '0.3 Pecas opcionais: o que existe nesta base (o diagnostico se adapta; ''f'' = ainda nao existe aqui)'
SELECT to_regclass('public.estoque_mov_log') IS NOT NULL AS tem_log_de_movimentacao,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'producao_terceirizados' AND column_name = 'mo_linha_id') AS tem_mo_linha_id,
       to_regclass('public._bkp_cad_tecido_orfao_20261209') IS NOT NULL AS tem_backup_da_1a_limpeza,
       to_regprocedure('public._sku_variante_key(uuid,uuid)') IS NOT NULL AS tem_funcao_de_sku;
SELECT to_regclass('public._bkp_cad_tecido_orfao_20261209') IS NOT NULL AS tem_bkp_orfao,
       to_regprocedure('public._sku_variante_key(uuid,uuid)') IS NOT NULL AS tem_sku_fn,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'producao_terceirizados' AND column_name = 'mo_linha_id') AS tem_mo_col \gset

\echo '================================================================================'
\echo '== A. O QUE SOBROU DA 1a LIMPEZA em cad_tecidos (tecido/forro no CAD sem par na composicao)'
\echo '==    Mesmos criterios do limpar.sql: aqui so entra o que ele PRESERVA. Nada aqui e apagado.'
\echo '================================================================================'
\echo 'A.0 Conferencia da 1a limpeza'

WITH cand AS (
  SELECT c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto, c.id AS cad_id, c.enviado_corte,
         ct.id AS cad_tecido_id, ct.tipo, ct.numero, a.nome AS artigo, ct.created_at::date AS no_cad_desde,
         COALESCE((SELECT sum(v.metragem_enviada) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS metragem_enviada,
         EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b JOIN public.cad_tecido_variantes v ON v.variante_tecido_id = b.variante_tecido_id
                  WHERE b.cad_id = c.id AND v.cad_tecido_id = ct.id) AS tem_baixa,
         (COALESCE(ct.consumo_cad,0) > 0 OR COALESCE(ct.tamanho_folha,0) > 0 OR COALESCE(ct.loss_percent_cad,0) > 0
          OR COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0) + COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id),0) > 0
         ) AS dado_digitado,
         EXISTS (SELECT 1 FROM public.modelo_tecidos x WHERE x.modelo_id = c.modelo_id) AS bom_tem_tecido,
         COALESCE(ct.consumo_cad,0) AS consumo_cad, COALESCE(ct.tamanho_folha,0) AS tamanho_folha, COALESCE(ct.loss_percent_cad,0) AS perda_cad,
         COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_folhas,
         COALESCE((SELECT sum(COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_metr_plan
    FROM public.cad_tecidos ct
    JOIN public.cad c ON c.id = ct.cad_id
    JOIN public.modelos m ON m.id = c.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
    LEFT JOIN public.artigos a ON a.id = ct.artigo_id
   WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
), alvo AS (
  SELECT * FROM cand
   WHERE NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa AND NOT dado_digitado
     AND NOT (tipo = 'tecido' AND numero = 1) AND bom_tem_tecido
), pres AS (
  SELECT c.*,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS TRUE THEN 'CAD ja cortado' WHEN c.enviado_corte IS NULL THEN 'situacao do corte desconhecida (NULL)' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'metragem enviada ' || trim_scale(c.metragem_enviada) || ' m' END,
           CASE WHEN c.tem_baixa THEN 'baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'dado digitado ('
                || concat_ws(', ',
                     CASE WHEN c.consumo_cad > 0 THEN 'consumo ' || trim_scale(c.consumo_cad) END,
                     CASE WHEN c.tamanho_folha > 0 THEN 'folha ' || trim_scale(c.tamanho_folha) END,
                     CASE WHEN c.perda_cad > 0 THEN 'perda ' || trim_scale(c.perda_cad) || '%' END,
                     CASE WHEN c.soma_folhas > 0 THEN 'qtd folhas ' || trim_scale(c.soma_folhas) END,
                     CASE WHEN c.soma_metr_plan > 0 THEN 'metr. planejada ' || trim_scale(c.soma_metr_plan) END)
                || ')' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'e o tecido 1' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'produto sem composicao' END) AS motivo,
         CASE
           WHEN c.enviado_corte IS NOT FALSE OR c.metragem_enviada > 0 OR c.tem_baixa OR (c.tipo = 'tecido' AND c.numero = 1) THEN 'ALTA'
           WHEN c.dado_digitado THEN 'MEDIA'
           ELSE 'REVISAR' END AS gravidade,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS NOT FALSE THEN 'o registro do que foi cortado' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'a metragem enviada ao corte' END,
           CASE WHEN c.tem_baixa THEN 'o rastro da baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'o consumo/folha/perda digitados no CAD' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'a base das cores e da grade do CAD' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'a unica copia dos tecidos do produto (BOM sem tecido)' END) AS o_que_perderia
    FROM cand c
   WHERE NOT EXISTS (SELECT 1 FROM alvo a WHERE a.cad_tecido_id = c.cad_tecido_id)
)
SELECT count(*) AS fantasmas_que_a_limpeza_1_ainda_apagaria FROM alvo;


WITH cand AS (
  SELECT c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto, c.id AS cad_id, c.enviado_corte,
         ct.id AS cad_tecido_id, ct.tipo, ct.numero, a.nome AS artigo, ct.created_at::date AS no_cad_desde,
         COALESCE((SELECT sum(v.metragem_enviada) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS metragem_enviada,
         EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b JOIN public.cad_tecido_variantes v ON v.variante_tecido_id = b.variante_tecido_id
                  WHERE b.cad_id = c.id AND v.cad_tecido_id = ct.id) AS tem_baixa,
         (COALESCE(ct.consumo_cad,0) > 0 OR COALESCE(ct.tamanho_folha,0) > 0 OR COALESCE(ct.loss_percent_cad,0) > 0
          OR COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0) + COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id),0) > 0
         ) AS dado_digitado,
         EXISTS (SELECT 1 FROM public.modelo_tecidos x WHERE x.modelo_id = c.modelo_id) AS bom_tem_tecido,
         COALESCE(ct.consumo_cad,0) AS consumo_cad, COALESCE(ct.tamanho_folha,0) AS tamanho_folha, COALESCE(ct.loss_percent_cad,0) AS perda_cad,
         COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_folhas,
         COALESCE((SELECT sum(COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_metr_plan
    FROM public.cad_tecidos ct
    JOIN public.cad c ON c.id = ct.cad_id
    JOIN public.modelos m ON m.id = c.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
    LEFT JOIN public.artigos a ON a.id = ct.artigo_id
   WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
), alvo AS (
  SELECT * FROM cand
   WHERE NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa AND NOT dado_digitado
     AND NOT (tipo = 'tecido' AND numero = 1) AND bom_tem_tecido
), pres AS (
  SELECT c.*,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS TRUE THEN 'CAD ja cortado' WHEN c.enviado_corte IS NULL THEN 'situacao do corte desconhecida (NULL)' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'metragem enviada ' || trim_scale(c.metragem_enviada) || ' m' END,
           CASE WHEN c.tem_baixa THEN 'baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'dado digitado ('
                || concat_ws(', ',
                     CASE WHEN c.consumo_cad > 0 THEN 'consumo ' || trim_scale(c.consumo_cad) END,
                     CASE WHEN c.tamanho_folha > 0 THEN 'folha ' || trim_scale(c.tamanho_folha) END,
                     CASE WHEN c.perda_cad > 0 THEN 'perda ' || trim_scale(c.perda_cad) || '%' END,
                     CASE WHEN c.soma_folhas > 0 THEN 'qtd folhas ' || trim_scale(c.soma_folhas) END,
                     CASE WHEN c.soma_metr_plan > 0 THEN 'metr. planejada ' || trim_scale(c.soma_metr_plan) END)
                || ')' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'e o tecido 1' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'produto sem composicao' END) AS motivo,
         CASE
           WHEN c.enviado_corte IS NOT FALSE OR c.metragem_enviada > 0 OR c.tem_baixa OR (c.tipo = 'tecido' AND c.numero = 1) THEN 'ALTA'
           WHEN c.dado_digitado THEN 'MEDIA'
           ELSE 'REVISAR' END AS gravidade,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS NOT FALSE THEN 'o registro do que foi cortado' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'a metragem enviada ao corte' END,
           CASE WHEN c.tem_baixa THEN 'o rastro da baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'o consumo/folha/perda digitados no CAD' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'a base das cores e da grade do CAD' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'a unica copia dos tecidos do produto (BOM sem tecido)' END) AS o_que_perderia
    FROM cand c
   WHERE NOT EXISTS (SELECT 1 FROM alvo a WHERE a.cad_tecido_id = c.cad_tecido_id)
)
SELECT loja, count(*) AS linhas, count(DISTINCT cad_id) AS produtos FROM alvo GROUP BY loja ORDER BY loja;

\if :tem_bkp_orfao
  \echo 'A.0b Backup da 1a limpeza (_bkp_cad_tecido_orfao_20261209): linhas guardadas por loja'
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, count(*) AS linhas_no_backup, min(b.apagado_em)::date AS primeira_data, max(b.apagado_em)::date AS ultima_data,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.cad_tecidos x WHERE x.id = b.cad_tecido_id)) AS ja_devolvidas_ao_cad
    FROM public._bkp_cad_tecido_orfao_20261209 b
    LEFT JOIN public.modelos m ON m.id = b.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
   GROUP BY 1 ORDER BY 1;
\else
  \echo 'A.0b (o backup _bkp_cad_tecido_orfao_20261209 NAO existe nesta base: a 1a limpeza nao rodou aqui)'
\endif

\echo 'A.1 Resumo por loja e gravidade das linhas PRESERVADAS (ALTA = ha corte/metragem/baixa/Tecido 1; MEDIA = so dado digitado; REVISAR = produto sem composicao)'

WITH cand AS (
  SELECT c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto, c.id AS cad_id, c.enviado_corte,
         ct.id AS cad_tecido_id, ct.tipo, ct.numero, a.nome AS artigo, ct.created_at::date AS no_cad_desde,
         COALESCE((SELECT sum(v.metragem_enviada) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS metragem_enviada,
         EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b JOIN public.cad_tecido_variantes v ON v.variante_tecido_id = b.variante_tecido_id
                  WHERE b.cad_id = c.id AND v.cad_tecido_id = ct.id) AS tem_baixa,
         (COALESCE(ct.consumo_cad,0) > 0 OR COALESCE(ct.tamanho_folha,0) > 0 OR COALESCE(ct.loss_percent_cad,0) > 0
          OR COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0) + COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id),0) > 0
         ) AS dado_digitado,
         EXISTS (SELECT 1 FROM public.modelo_tecidos x WHERE x.modelo_id = c.modelo_id) AS bom_tem_tecido,
         COALESCE(ct.consumo_cad,0) AS consumo_cad, COALESCE(ct.tamanho_folha,0) AS tamanho_folha, COALESCE(ct.loss_percent_cad,0) AS perda_cad,
         COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_folhas,
         COALESCE((SELECT sum(COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_metr_plan
    FROM public.cad_tecidos ct
    JOIN public.cad c ON c.id = ct.cad_id
    JOIN public.modelos m ON m.id = c.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
    LEFT JOIN public.artigos a ON a.id = ct.artigo_id
   WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
), alvo AS (
  SELECT * FROM cand
   WHERE NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa AND NOT dado_digitado
     AND NOT (tipo = 'tecido' AND numero = 1) AND bom_tem_tecido
), pres AS (
  SELECT c.*,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS TRUE THEN 'CAD ja cortado' WHEN c.enviado_corte IS NULL THEN 'situacao do corte desconhecida (NULL)' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'metragem enviada ' || trim_scale(c.metragem_enviada) || ' m' END,
           CASE WHEN c.tem_baixa THEN 'baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'dado digitado ('
                || concat_ws(', ',
                     CASE WHEN c.consumo_cad > 0 THEN 'consumo ' || trim_scale(c.consumo_cad) END,
                     CASE WHEN c.tamanho_folha > 0 THEN 'folha ' || trim_scale(c.tamanho_folha) END,
                     CASE WHEN c.perda_cad > 0 THEN 'perda ' || trim_scale(c.perda_cad) || '%' END,
                     CASE WHEN c.soma_folhas > 0 THEN 'qtd folhas ' || trim_scale(c.soma_folhas) END,
                     CASE WHEN c.soma_metr_plan > 0 THEN 'metr. planejada ' || trim_scale(c.soma_metr_plan) END)
                || ')' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'e o tecido 1' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'produto sem composicao' END) AS motivo,
         CASE
           WHEN c.enviado_corte IS NOT FALSE OR c.metragem_enviada > 0 OR c.tem_baixa OR (c.tipo = 'tecido' AND c.numero = 1) THEN 'ALTA'
           WHEN c.dado_digitado THEN 'MEDIA'
           ELSE 'REVISAR' END AS gravidade,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS NOT FALSE THEN 'o registro do que foi cortado' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'a metragem enviada ao corte' END,
           CASE WHEN c.tem_baixa THEN 'o rastro da baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'o consumo/folha/perda digitados no CAD' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'a base das cores e da grade do CAD' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'a unica copia dos tecidos do produto (BOM sem tecido)' END) AS o_que_perderia
    FROM cand c
   WHERE NOT EXISTS (SELECT 1 FROM alvo a WHERE a.cad_tecido_id = c.cad_tecido_id)
)
SELECT loja, gravidade, count(*) AS linhas, count(DISTINCT cad_id) AS produtos FROM pres GROUP BY loja, gravidade ORDER BY loja, CASE gravidade WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END;

\echo 'A.2 Lista item a item (REVISAR da limpeza 1): 1 linha por tecido/forro fantasma preservado'

WITH cand AS (
  SELECT c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto, c.id AS cad_id, c.enviado_corte,
         ct.id AS cad_tecido_id, ct.tipo, ct.numero, a.nome AS artigo, ct.created_at::date AS no_cad_desde,
         COALESCE((SELECT sum(v.metragem_enviada) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS metragem_enviada,
         EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b JOIN public.cad_tecido_variantes v ON v.variante_tecido_id = b.variante_tecido_id
                  WHERE b.cad_id = c.id AND v.cad_tecido_id = ct.id) AS tem_baixa,
         (COALESCE(ct.consumo_cad,0) > 0 OR COALESCE(ct.tamanho_folha,0) > 0 OR COALESCE(ct.loss_percent_cad,0) > 0
          OR COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0) + COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id),0) > 0
         ) AS dado_digitado,
         EXISTS (SELECT 1 FROM public.modelo_tecidos x WHERE x.modelo_id = c.modelo_id) AS bom_tem_tecido,
         COALESCE(ct.consumo_cad,0) AS consumo_cad, COALESCE(ct.tamanho_folha,0) AS tamanho_folha, COALESCE(ct.loss_percent_cad,0) AS perda_cad,
         COALESCE((SELECT sum(COALESCE(v.quantidade_folhas,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_folhas,
         COALESCE((SELECT sum(COALESCE(v.metragem_planejada,0)) FROM public.cad_tecido_variantes v WHERE v.cad_tecido_id = ct.id), 0) AS soma_metr_plan
    FROM public.cad_tecidos ct
    JOIN public.cad c ON c.id = ct.cad_id
    JOIN public.modelos m ON m.id = c.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
    LEFT JOIN public.artigos a ON a.id = ct.artigo_id
   WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
), alvo AS (
  SELECT * FROM cand
   WHERE NOT enviado_corte AND metragem_enviada = 0 AND NOT tem_baixa AND NOT dado_digitado
     AND NOT (tipo = 'tecido' AND numero = 1) AND bom_tem_tecido
), pres AS (
  SELECT c.*,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS TRUE THEN 'CAD ja cortado' WHEN c.enviado_corte IS NULL THEN 'situacao do corte desconhecida (NULL)' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'metragem enviada ' || trim_scale(c.metragem_enviada) || ' m' END,
           CASE WHEN c.tem_baixa THEN 'baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'dado digitado ('
                || concat_ws(', ',
                     CASE WHEN c.consumo_cad > 0 THEN 'consumo ' || trim_scale(c.consumo_cad) END,
                     CASE WHEN c.tamanho_folha > 0 THEN 'folha ' || trim_scale(c.tamanho_folha) END,
                     CASE WHEN c.perda_cad > 0 THEN 'perda ' || trim_scale(c.perda_cad) || '%' END,
                     CASE WHEN c.soma_folhas > 0 THEN 'qtd folhas ' || trim_scale(c.soma_folhas) END,
                     CASE WHEN c.soma_metr_plan > 0 THEN 'metr. planejada ' || trim_scale(c.soma_metr_plan) END)
                || ')' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'e o tecido 1' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'produto sem composicao' END) AS motivo,
         CASE
           WHEN c.enviado_corte IS NOT FALSE OR c.metragem_enviada > 0 OR c.tem_baixa OR (c.tipo = 'tecido' AND c.numero = 1) THEN 'ALTA'
           WHEN c.dado_digitado THEN 'MEDIA'
           ELSE 'REVISAR' END AS gravidade,
         concat_ws('; ',
           CASE WHEN c.enviado_corte IS NOT FALSE THEN 'o registro do que foi cortado' END,
           CASE WHEN c.metragem_enviada > 0 THEN 'a metragem enviada ao corte' END,
           CASE WHEN c.tem_baixa THEN 'o rastro da baixa de estoque' END,
           CASE WHEN c.dado_digitado THEN 'o consumo/folha/perda digitados no CAD' END,
           CASE WHEN c.tipo = 'tecido' AND c.numero = 1 THEN 'a base das cores e da grade do CAD' END,
           CASE WHEN NOT c.bom_tem_tecido THEN 'a unica copia dos tecidos do produto (BOM sem tecido)' END) AS o_que_perderia
    FROM cand c
   WHERE NOT EXISTS (SELECT 1 FROM alvo a WHERE a.cad_tecido_id = c.cad_tecido_id)
)
SELECT loja, ref, produto, tipo, numero AS n, left(artigo, 38) AS artigo, no_cad_desde AS desde,
       CASE enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado,
       motivo AS motivo_de_ter_ficado, gravidade, o_que_perderia, left(cad_tecido_id::text, 8) AS id8
  FROM pres
 ORDER BY loja, CASE gravidade WHEN 'ALTA' THEN 1 WHEN 'MEDIA' THEN 2 ELSE 3 END, ref NULLS LAST, produto, tipo, numero, cad_tecido_id;

\echo '================================================================================'
\echo '== B. A MESMA CLASSE DE ERRO NOS IRMAOS DO CAD (filho do CAD sem par no BOM do produto)'
\echo '==    Criterio de ''sem uso'' de cada tabela esta no cabecalho de cada bloco e no PLANO.md.'
\echo '================================================================================'
\echo '--------------------------------------------------------------------------------'
\echo 'B1. cad_tecido_variantes x modelo_tecido_variantes (cor do tecido no CAD que saiu do BOM; so tecidos que AINDA estao na composicao)'
\echo '    ''sem uso'' = CAD NAO cortado + folhas/metragens zeradas + sem baixa + nao citada em Servicos + nao complementada por outra cor.'
\echo '    Servico do CAD com formato inesperado em tecidos_enviados/grade_detalhe = SO REVISAO HUMANA (nao da para saber se cita a cor).'
\echo '    Tecido 1 NUNCA e seguro (a ordem da cor liga grade/direcionamento/CQ: a poda do proximo Salvar apaga tudo isso junto).'
\echo '--------------------------------------------------------------------------------'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b1 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ct.tipo, ct.numero, ctv.id AS ctv_id, ctv.ordem, ctv.variante_tecido_id,
         a.nome AS artigo,
         COALESCE(co.nome, '?') || COALESCE(' / ' || ap.nome, '') AS cor,
         COALESCE(ctv.quantidade_folhas, 0) AS folhas, COALESCE(ctv.metragem_planejada, 0) AS metr_plan, COALESCE(ctv.metragem_enviada, 0) AS metr_env,
         (ct.tipo = 'tecido' AND ct.numero = 1) AS eh_t1,
         (COALESCE(ctv.quantidade_folhas, 0) > 0 OR COALESCE(ctv.metragem_planejada, 0) > 0 OR COALESCE(ctv.metragem_enviada, 0) > 0) AS usa_dado,
         EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b WHERE b.cad_id = x.cad_id AND b.variante_tecido_id = ctv.variante_tecido_id) AS tem_baixa,
         COALESCE((SELECT bool_or(COALESCE(pt.tecidos_enviados ? ctv.variante_tecido_id::text, false) OR COALESCE(pt.grade_detalhe ? ctv.variante_tecido_id::text, false))
                     FROM public.producao_terceirizados pt WHERE pt.cad_id = x.cad_id), false) AS em_servico,
         -- servico do CAD com formato inesperado (esperado: tecidos_enviados = array de texto; grade_detalhe = objeto; SQL NULL e ignorado):
         -- nesse caso nao da para saber se o servico cita a cor -> nunca SEGURO
         EXISTS (SELECT 1 FROM public.producao_terceirizados pt
                  WHERE pt.cad_id = x.cad_id
                    AND ((pt.tecidos_enviados IS NOT NULL AND (jsonb_typeof(pt.tecidos_enviados) <> 'array'
                          OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pt.tecidos_enviados) = 'array' THEN pt.tecidos_enviados ELSE '[]'::jsonb END) e
                                      WHERE jsonb_typeof(e) <> 'string')))
                      OR (pt.grade_detalhe IS NOT NULL AND jsonb_typeof(pt.grade_detalhe) <> 'object'))) AS servico_formato_inesperado,
         EXISTS (SELECT 1 FROM public.cad_tecido_variantes o JOIN public.cad_tecidos oc ON oc.id = o.cad_tecido_id
                  WHERE oc.cad_id = x.cad_id AND o.id <> ctv.id AND ctv.variante_tecido_id = ANY (o.complementa_variante_ids)) AS complementada,
         (CASE WHEN ct.tipo = 'tecido' AND ct.numero = 1 THEN
            (SELECT count(*) FROM public.cad_grades g WHERE g.cad_id = x.cad_id AND g.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.direcionamento_lojas d WHERE d.cad_id = x.cad_id AND d.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.direcionamento d WHERE d.cad_id = x.cad_id AND d.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.cq_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.cq_pos_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = ctv.ordem)
          ELSE 0 END) AS dependentes_da_cor,
         (SELECT count(*) FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero) AS cores_no_bom
    FROM public.cad_tecido_variantes ctv
    JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
    JOIN cadx x ON x.cad_id = ct.cad_id
    LEFT JOIN public.artigos a ON a.id = ct.artigo_id
    LEFT JOIN public.variantes_tecido vt ON vt.id = ctv.variante_tecido_id
    LEFT JOIN public.cores co ON co.id = vt.cor_id
    LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
   WHERE EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
     AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero AND mtv.variante_tecido_id = ctv.variante_tecido_id)
), cls AS (
  SELECT b1.*,
         CASE
           WHEN cortado OR usa_dado OR tem_baixa OR em_servico OR complementada THEN 'NAO SEGURO'
           WHEN eh_t1 OR origem <> 'interno' OR cores_no_bom = 0 OR servico_formato_inesperado THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || ')' END,
           CASE WHEN eh_t1 THEN 'Tecido 1: a ordem ' || ordem || ' liga grade/direcionamento/CQ (dependentes=' || dependentes_da_cor || ')' END,
           CASE WHEN usa_dado THEN 'folhas/metragem preenchidas' END,
           CASE WHEN tem_baixa THEN 'tem baixa de estoque' END,
           CASE WHEN em_servico THEN 'citada em Servicos (tecido enviado/grade detalhada)' END,
           CASE WHEN complementada THEN 'outra cor do CAD a complementa' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN cores_no_bom = 0 THEN 'o tecido do BOM esta SEM nenhuma cor (o CAD pode ser a unica copia das cores)' END,
           CASE WHEN servico_formato_inesperado THEN 'servico do CAD com formato antigo/inesperado de tecidos_enviados/grade_detalhe (nao da para saber se ele cita a cor)' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b1
)
SELECT loja, classe, count(*) AS linhas, count(DISTINCT cad_id) AS produtos, CASE WHEN classe LIKE 'SEGURO%' THEN md5(string_agg(ctv_id::text, ',' ORDER BY ctv_id)) ELSE '-' END AS codigo_da_lista FROM cls GROUP BY loja, classe ORDER BY loja, classe;

\echo 'B1.a) SEGUROS (candidatos; so valem com a sua aprovacao item a item)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b1 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ct.tipo, ct.numero, ctv.id AS ctv_id, ctv.ordem, ctv.variante_tecido_id,
         a.nome AS artigo,
         COALESCE(co.nome, '?') || COALESCE(' / ' || ap.nome, '') AS cor,
         COALESCE(ctv.quantidade_folhas, 0) AS folhas, COALESCE(ctv.metragem_planejada, 0) AS metr_plan, COALESCE(ctv.metragem_enviada, 0) AS metr_env,
         (ct.tipo = 'tecido' AND ct.numero = 1) AS eh_t1,
         (COALESCE(ctv.quantidade_folhas, 0) > 0 OR COALESCE(ctv.metragem_planejada, 0) > 0 OR COALESCE(ctv.metragem_enviada, 0) > 0) AS usa_dado,
         EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b WHERE b.cad_id = x.cad_id AND b.variante_tecido_id = ctv.variante_tecido_id) AS tem_baixa,
         COALESCE((SELECT bool_or(COALESCE(pt.tecidos_enviados ? ctv.variante_tecido_id::text, false) OR COALESCE(pt.grade_detalhe ? ctv.variante_tecido_id::text, false))
                     FROM public.producao_terceirizados pt WHERE pt.cad_id = x.cad_id), false) AS em_servico,
         -- servico do CAD com formato inesperado (esperado: tecidos_enviados = array de texto; grade_detalhe = objeto; SQL NULL e ignorado):
         -- nesse caso nao da para saber se o servico cita a cor -> nunca SEGURO
         EXISTS (SELECT 1 FROM public.producao_terceirizados pt
                  WHERE pt.cad_id = x.cad_id
                    AND ((pt.tecidos_enviados IS NOT NULL AND (jsonb_typeof(pt.tecidos_enviados) <> 'array'
                          OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pt.tecidos_enviados) = 'array' THEN pt.tecidos_enviados ELSE '[]'::jsonb END) e
                                      WHERE jsonb_typeof(e) <> 'string')))
                      OR (pt.grade_detalhe IS NOT NULL AND jsonb_typeof(pt.grade_detalhe) <> 'object'))) AS servico_formato_inesperado,
         EXISTS (SELECT 1 FROM public.cad_tecido_variantes o JOIN public.cad_tecidos oc ON oc.id = o.cad_tecido_id
                  WHERE oc.cad_id = x.cad_id AND o.id <> ctv.id AND ctv.variante_tecido_id = ANY (o.complementa_variante_ids)) AS complementada,
         (CASE WHEN ct.tipo = 'tecido' AND ct.numero = 1 THEN
            (SELECT count(*) FROM public.cad_grades g WHERE g.cad_id = x.cad_id AND g.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.direcionamento_lojas d WHERE d.cad_id = x.cad_id AND d.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.direcionamento d WHERE d.cad_id = x.cad_id AND d.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.cq_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.cq_pos_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = ctv.ordem)
          ELSE 0 END) AS dependentes_da_cor,
         (SELECT count(*) FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero) AS cores_no_bom
    FROM public.cad_tecido_variantes ctv
    JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
    JOIN cadx x ON x.cad_id = ct.cad_id
    LEFT JOIN public.artigos a ON a.id = ct.artigo_id
    LEFT JOIN public.variantes_tecido vt ON vt.id = ctv.variante_tecido_id
    LEFT JOIN public.cores co ON co.id = vt.cor_id
    LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
   WHERE EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
     AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero AND mtv.variante_tecido_id = ctv.variante_tecido_id)
), cls AS (
  SELECT b1.*,
         CASE
           WHEN cortado OR usa_dado OR tem_baixa OR em_servico OR complementada THEN 'NAO SEGURO'
           WHEN eh_t1 OR origem <> 'interno' OR cores_no_bom = 0 OR servico_formato_inesperado THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || ')' END,
           CASE WHEN eh_t1 THEN 'Tecido 1: a ordem ' || ordem || ' liga grade/direcionamento/CQ (dependentes=' || dependentes_da_cor || ')' END,
           CASE WHEN usa_dado THEN 'folhas/metragem preenchidas' END,
           CASE WHEN tem_baixa THEN 'tem baixa de estoque' END,
           CASE WHEN em_servico THEN 'citada em Servicos (tecido enviado/grade detalhada)' END,
           CASE WHEN complementada THEN 'outra cor do CAD a complementa' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN cores_no_bom = 0 THEN 'o tecido do BOM esta SEM nenhuma cor (o CAD pode ser a unica copia das cores)' END,
           CASE WHEN servico_formato_inesperado THEN 'servico do CAD com formato antigo/inesperado de tecidos_enviados/grade_detalhe (nao da para saber se ele cita a cor)' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b1
)
SELECT loja, ref, produto, tipo, numero AS n, cor, left(artigo, 30) AS artigo, ordem, cores_no_bom, folhas, metr_plan, metr_env, cortado_txt AS cortado, motivos, left(ctv_id::text, 8) AS id8 FROM cls WHERE classe LIKE 'SEGURO%' ORDER BY loja, ref NULLS LAST, produto, tipo, numero, ordem, ctv_id;

\echo 'B1.b) NAO SEGUROS e SO REVISAO HUMANA (nunca limpar sozinho)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b1 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ct.tipo, ct.numero, ctv.id AS ctv_id, ctv.ordem, ctv.variante_tecido_id,
         a.nome AS artigo,
         COALESCE(co.nome, '?') || COALESCE(' / ' || ap.nome, '') AS cor,
         COALESCE(ctv.quantidade_folhas, 0) AS folhas, COALESCE(ctv.metragem_planejada, 0) AS metr_plan, COALESCE(ctv.metragem_enviada, 0) AS metr_env,
         (ct.tipo = 'tecido' AND ct.numero = 1) AS eh_t1,
         (COALESCE(ctv.quantidade_folhas, 0) > 0 OR COALESCE(ctv.metragem_planejada, 0) > 0 OR COALESCE(ctv.metragem_enviada, 0) > 0) AS usa_dado,
         EXISTS (SELECT 1 FROM public.estoque_tecido_baixas b WHERE b.cad_id = x.cad_id AND b.variante_tecido_id = ctv.variante_tecido_id) AS tem_baixa,
         COALESCE((SELECT bool_or(COALESCE(pt.tecidos_enviados ? ctv.variante_tecido_id::text, false) OR COALESCE(pt.grade_detalhe ? ctv.variante_tecido_id::text, false))
                     FROM public.producao_terceirizados pt WHERE pt.cad_id = x.cad_id), false) AS em_servico,
         -- servico do CAD com formato inesperado (esperado: tecidos_enviados = array de texto; grade_detalhe = objeto; SQL NULL e ignorado):
         -- nesse caso nao da para saber se o servico cita a cor -> nunca SEGURO
         EXISTS (SELECT 1 FROM public.producao_terceirizados pt
                  WHERE pt.cad_id = x.cad_id
                    AND ((pt.tecidos_enviados IS NOT NULL AND (jsonb_typeof(pt.tecidos_enviados) <> 'array'
                          OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pt.tecidos_enviados) = 'array' THEN pt.tecidos_enviados ELSE '[]'::jsonb END) e
                                      WHERE jsonb_typeof(e) <> 'string')))
                      OR (pt.grade_detalhe IS NOT NULL AND jsonb_typeof(pt.grade_detalhe) <> 'object'))) AS servico_formato_inesperado,
         EXISTS (SELECT 1 FROM public.cad_tecido_variantes o JOIN public.cad_tecidos oc ON oc.id = o.cad_tecido_id
                  WHERE oc.cad_id = x.cad_id AND o.id <> ctv.id AND ctv.variante_tecido_id = ANY (o.complementa_variante_ids)) AS complementada,
         (CASE WHEN ct.tipo = 'tecido' AND ct.numero = 1 THEN
            (SELECT count(*) FROM public.cad_grades g WHERE g.cad_id = x.cad_id AND g.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.direcionamento_lojas d WHERE d.cad_id = x.cad_id AND d.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.direcionamento d WHERE d.cad_id = x.cad_id AND d.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.cq_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = ctv.ordem)
          + (SELECT count(*) FROM public.cq_pos_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = ctv.ordem)
          ELSE 0 END) AS dependentes_da_cor,
         (SELECT count(*) FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero) AS cores_no_bom
    FROM public.cad_tecido_variantes ctv
    JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
    JOIN cadx x ON x.cad_id = ct.cad_id
    LEFT JOIN public.artigos a ON a.id = ct.artigo_id
    LEFT JOIN public.variantes_tecido vt ON vt.id = ctv.variante_tecido_id
    LEFT JOIN public.cores co ON co.id = vt.cor_id
    LEFT JOIN public.cores_apelido ap ON ap.id = vt.cor_apelido_id
   WHERE EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
     AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = x.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero AND mtv.variante_tecido_id = ctv.variante_tecido_id)
), cls AS (
  SELECT b1.*,
         CASE
           WHEN cortado OR usa_dado OR tem_baixa OR em_servico OR complementada THEN 'NAO SEGURO'
           WHEN eh_t1 OR origem <> 'interno' OR cores_no_bom = 0 OR servico_formato_inesperado THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || ')' END,
           CASE WHEN eh_t1 THEN 'Tecido 1: a ordem ' || ordem || ' liga grade/direcionamento/CQ (dependentes=' || dependentes_da_cor || ')' END,
           CASE WHEN usa_dado THEN 'folhas/metragem preenchidas' END,
           CASE WHEN tem_baixa THEN 'tem baixa de estoque' END,
           CASE WHEN em_servico THEN 'citada em Servicos (tecido enviado/grade detalhada)' END,
           CASE WHEN complementada THEN 'outra cor do CAD a complementa' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN cores_no_bom = 0 THEN 'o tecido do BOM esta SEM nenhuma cor (o CAD pode ser a unica copia das cores)' END,
           CASE WHEN servico_formato_inesperado THEN 'servico do CAD com formato antigo/inesperado de tecidos_enviados/grade_detalhe (nao da para saber se ele cita a cor)' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b1
)
SELECT classe, loja, ref, produto, tipo, numero AS n, cor, left(artigo, 30) AS artigo, ordem, cores_no_bom, folhas, metr_plan, metr_env, cortado_txt AS cortado, motivos, left(ctv_id::text, 8) AS id8 FROM cls WHERE classe NOT LIKE 'SEGURO%' ORDER BY classe, loja, ref NULLS LAST, produto, tipo, numero, ordem, ctv_id;

\echo 'B1.c Info: cores de CAD sob tecido-fantasma (ja contadas no bloco A, vao junto do tecido)'
SELECT COALESCE(t.nome, '(sem loja)') AS loja, count(*) AS cores_sob_tecido_fantasma
  FROM public.cad_tecido_variantes ctv
  JOIN public.cad_tecidos ct ON ct.id = ctv.cad_tecido_id
  JOIN public.cad c ON c.id = ct.cad_id
  JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = m.tenant_id
 WHERE NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = c.modelo_id AND mt.tipo = ct.tipo AND mt.numero = ct.numero)
 GROUP BY 1 ORDER BY 1;

\echo '--------------------------------------------------------------------------------'
\echo 'B2. cad_aviamentos x modelo_aviamentos (linha do CAD cujo aviamento nao esta mais no BOM)'
\echo '    ''sem uso'' = CAD NAO cortado (so CAD cortado baixa estoque/custo real) + ''a separar'' = padrao (nao mexido na Explosao)'
\echo '    + sem registro no log de movimentacao + nao citado nos aviamentos enviados a Servicos + produto interno com BOM de aviamento.'
\echo '    Servico do CAD com formato inesperado em aviamentos_enviados = SO REVISAO HUMANA (nao da para saber se cita o aviamento).'
\echo '    So a linha ''item saiu do BOM'' pode ser candidata; ''cor diferente'' = regravar, nao apagar.'
\echo '--------------------------------------------------------------------------------'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b2 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ca.id AS linha_id, ca.numero, ca.aviamento_id, ca.variante_aviamento_id,
         COALESCE(av.codigo_nome, '(aviamento nulo)') AS aviamento, va.nome_variante AS variante,
         ca.consumo, ca.quantidade_enviar, ca.quantidade_separar,
         CASE WHEN ca.aviamento_id IS NULL THEN 'linha sem aviamento (NULL)'
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id)
                THEN 'item saiu do BOM'
              ELSE 'cor/variante diferente do BOM' END AS tipo_orfao,
         NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id) AS bom_vazio,
         (ca.quantidade_separar IS DISTINCT FROM ca.quantidade_enviar) AS editado,
         CASE WHEN to_regclass('public.estoque_mov_log') IS NULL THEN NULL
              ELSE (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.estoque_mov_log where cad_id = %L and item_id = %L', ca.cad_id, ca.aviamento_id), false, true, '')))[1]::text::bigint
         END AS n_mov_log,
         COALESCE((SELECT bool_or(j #>> '{}' = ca.aviamento_id::text OR j ->> 'aviamento_id' = ca.aviamento_id::text)
                     FROM public.producao_terceirizados pt
                    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(pt.aviamentos_enviados) = 'array' THEN pt.aviamentos_enviados ELSE '[]'::jsonb END) j
                    WHERE pt.cad_id = x.cad_id), false) AS em_servico,
         -- servico do CAD com formato inesperado (esperado: aviamentos_enviados = array de texto ou de objeto com aviamento_id; SQL NULL e ignorado):
         -- nao da para saber se o servico cita o aviamento -> nunca SEGURO
         EXISTS (SELECT 1 FROM public.producao_terceirizados pt
                  WHERE pt.cad_id = x.cad_id AND pt.aviamentos_enviados IS NOT NULL
                    AND (jsonb_typeof(pt.aviamentos_enviados) <> 'array'
                         OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pt.aviamentos_enviados) = 'array' THEN pt.aviamentos_enviados ELSE '[]'::jsonb END) e
                                     WHERE jsonb_typeof(e) NOT IN ('object', 'string')
                                        OR (jsonb_typeof(e) = 'object' AND NOT (e ? 'aviamento_id'))))) AS servico_formato_inesperado,
         (COALESCE(ca.quantidade_separar, 0) > 0
          AND NOT (EXISTS (SELECT 1 FROM public.cad_tecido_variantes v2 JOIN public.cad_tecidos t2 ON t2.id = v2.cad_tecido_id WHERE t2.cad_id = x.cad_id AND COALESCE(v2.metragem_enviada, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_aviamentos a2 WHERE a2.cad_id = x.cad_id AND a2.id <> ca.id AND COALESCE(a2.quantidade_separar, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_etiquetas e2 WHERE e2.cad_id = x.cad_id AND COALESCE(e2.quantidade_enviar, 0) > 0))) AS sustenta_kanban
    FROM public.cad_aviamentos ca
    JOIN cadx x ON x.cad_id = ca.cad_id
    LEFT JOIN public.aviamentos av ON av.id = ca.aviamento_id
    LEFT JOIN public.variantes_aviamento va ON va.id = ca.variante_aviamento_id
   WHERE ca.aviamento_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id)
      OR (ca.variante_aviamento_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id
                             AND (ma.variante_aviamento_id IS NULL OR ma.variante_aviamento_id = ca.variante_aviamento_id)))
), cls AS (
  SELECT b2.*,
         CASE
           WHEN cortado OR editado OR COALESCE(n_mov_log, 0) > 0 OR em_servico THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR bom_vazio OR tipo_orfao <> 'item saiu do BOM' OR servico_formato_inesperado THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || '): a baixa de estoque usa esta linha' END,
           CASE WHEN editado THEN 'a separar (' || COALESCE(quantidade_separar::text, 'NULL') || ') difere do padrao (' || COALESCE(quantidade_enviar::text, 'NULL') || '): mexido na Explosao' END,
           CASE WHEN COALESCE(n_mov_log, 0) > 0 THEN n_mov_log || ' registro(s) no log de movimentacao de estoque' END,
           CASE WHEN em_servico THEN 'citada nos aviamentos enviados a um Servico' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN bom_vazio THEN 'BOM sem nenhum aviamento (o CAD pode ser a unica copia)' END,
           CASE WHEN tipo_orfao = 'cor/variante diferente do BOM' THEN 'a cor mudou no BOM: apagar deixaria o item sem linha no CAD (o certo e regravar, nao apagar)' END,
           CASE WHEN tipo_orfao = 'linha sem aviamento (NULL)' THEN 'linha sem aviamento: ver caso a caso' END,
           CASE WHEN servico_formato_inesperado THEN 'servico do CAD com formato antigo/inesperado de aviamentos_enviados (nao da para saber se ele cita o aviamento)' END,
           CASE WHEN sustenta_kanban THEN 'unica linha que sustenta a condicao "Separar/Enviar preenchido" do kanban' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b2
)
SELECT loja, classe, count(*) AS linhas, count(DISTINCT cad_id) AS produtos, CASE WHEN classe LIKE 'SEGURO%' THEN md5(string_agg(linha_id::text, ',' ORDER BY linha_id)) ELSE '-' END AS codigo_da_lista FROM cls GROUP BY loja, classe ORDER BY loja, classe;

\echo 'B2.a) SEGUROS (candidatos; so valem com a sua aprovacao item a item)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b2 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ca.id AS linha_id, ca.numero, ca.aviamento_id, ca.variante_aviamento_id,
         COALESCE(av.codigo_nome, '(aviamento nulo)') AS aviamento, va.nome_variante AS variante,
         ca.consumo, ca.quantidade_enviar, ca.quantidade_separar,
         CASE WHEN ca.aviamento_id IS NULL THEN 'linha sem aviamento (NULL)'
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id)
                THEN 'item saiu do BOM'
              ELSE 'cor/variante diferente do BOM' END AS tipo_orfao,
         NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id) AS bom_vazio,
         (ca.quantidade_separar IS DISTINCT FROM ca.quantidade_enviar) AS editado,
         CASE WHEN to_regclass('public.estoque_mov_log') IS NULL THEN NULL
              ELSE (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.estoque_mov_log where cad_id = %L and item_id = %L', ca.cad_id, ca.aviamento_id), false, true, '')))[1]::text::bigint
         END AS n_mov_log,
         COALESCE((SELECT bool_or(j #>> '{}' = ca.aviamento_id::text OR j ->> 'aviamento_id' = ca.aviamento_id::text)
                     FROM public.producao_terceirizados pt
                    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(pt.aviamentos_enviados) = 'array' THEN pt.aviamentos_enviados ELSE '[]'::jsonb END) j
                    WHERE pt.cad_id = x.cad_id), false) AS em_servico,
         -- servico do CAD com formato inesperado (esperado: aviamentos_enviados = array de texto ou de objeto com aviamento_id; SQL NULL e ignorado):
         -- nao da para saber se o servico cita o aviamento -> nunca SEGURO
         EXISTS (SELECT 1 FROM public.producao_terceirizados pt
                  WHERE pt.cad_id = x.cad_id AND pt.aviamentos_enviados IS NOT NULL
                    AND (jsonb_typeof(pt.aviamentos_enviados) <> 'array'
                         OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pt.aviamentos_enviados) = 'array' THEN pt.aviamentos_enviados ELSE '[]'::jsonb END) e
                                     WHERE jsonb_typeof(e) NOT IN ('object', 'string')
                                        OR (jsonb_typeof(e) = 'object' AND NOT (e ? 'aviamento_id'))))) AS servico_formato_inesperado,
         (COALESCE(ca.quantidade_separar, 0) > 0
          AND NOT (EXISTS (SELECT 1 FROM public.cad_tecido_variantes v2 JOIN public.cad_tecidos t2 ON t2.id = v2.cad_tecido_id WHERE t2.cad_id = x.cad_id AND COALESCE(v2.metragem_enviada, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_aviamentos a2 WHERE a2.cad_id = x.cad_id AND a2.id <> ca.id AND COALESCE(a2.quantidade_separar, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_etiquetas e2 WHERE e2.cad_id = x.cad_id AND COALESCE(e2.quantidade_enviar, 0) > 0))) AS sustenta_kanban
    FROM public.cad_aviamentos ca
    JOIN cadx x ON x.cad_id = ca.cad_id
    LEFT JOIN public.aviamentos av ON av.id = ca.aviamento_id
    LEFT JOIN public.variantes_aviamento va ON va.id = ca.variante_aviamento_id
   WHERE ca.aviamento_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id)
      OR (ca.variante_aviamento_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id
                             AND (ma.variante_aviamento_id IS NULL OR ma.variante_aviamento_id = ca.variante_aviamento_id)))
), cls AS (
  SELECT b2.*,
         CASE
           WHEN cortado OR editado OR COALESCE(n_mov_log, 0) > 0 OR em_servico THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR bom_vazio OR tipo_orfao <> 'item saiu do BOM' OR servico_formato_inesperado THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || '): a baixa de estoque usa esta linha' END,
           CASE WHEN editado THEN 'a separar (' || COALESCE(quantidade_separar::text, 'NULL') || ') difere do padrao (' || COALESCE(quantidade_enviar::text, 'NULL') || '): mexido na Explosao' END,
           CASE WHEN COALESCE(n_mov_log, 0) > 0 THEN n_mov_log || ' registro(s) no log de movimentacao de estoque' END,
           CASE WHEN em_servico THEN 'citada nos aviamentos enviados a um Servico' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN bom_vazio THEN 'BOM sem nenhum aviamento (o CAD pode ser a unica copia)' END,
           CASE WHEN tipo_orfao = 'cor/variante diferente do BOM' THEN 'a cor mudou no BOM: apagar deixaria o item sem linha no CAD (o certo e regravar, nao apagar)' END,
           CASE WHEN tipo_orfao = 'linha sem aviamento (NULL)' THEN 'linha sem aviamento: ver caso a caso' END,
           CASE WHEN servico_formato_inesperado THEN 'servico do CAD com formato antigo/inesperado de aviamentos_enviados (nao da para saber se ele cita o aviamento)' END,
           CASE WHEN sustenta_kanban THEN 'unica linha que sustenta a condicao "Separar/Enviar preenchido" do kanban' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b2
)
SELECT loja, ref, produto, aviamento, variante, tipo_orfao, consumo, quantidade_enviar AS padrao, quantidade_separar AS a_separar, cortado_txt AS cortado, n_mov_log AS mov_log, motivos, left(linha_id::text, 8) AS id8 FROM cls WHERE classe LIKE 'SEGURO%' ORDER BY loja, ref NULLS LAST, produto, aviamento, numero, linha_id;

\echo 'B2.b) NAO SEGUROS e SO REVISAO HUMANA (nunca limpar sozinho)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b2 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ca.id AS linha_id, ca.numero, ca.aviamento_id, ca.variante_aviamento_id,
         COALESCE(av.codigo_nome, '(aviamento nulo)') AS aviamento, va.nome_variante AS variante,
         ca.consumo, ca.quantidade_enviar, ca.quantidade_separar,
         CASE WHEN ca.aviamento_id IS NULL THEN 'linha sem aviamento (NULL)'
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id)
                THEN 'item saiu do BOM'
              ELSE 'cor/variante diferente do BOM' END AS tipo_orfao,
         NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id) AS bom_vazio,
         (ca.quantidade_separar IS DISTINCT FROM ca.quantidade_enviar) AS editado,
         CASE WHEN to_regclass('public.estoque_mov_log') IS NULL THEN NULL
              ELSE (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.estoque_mov_log where cad_id = %L and item_id = %L', ca.cad_id, ca.aviamento_id), false, true, '')))[1]::text::bigint
         END AS n_mov_log,
         COALESCE((SELECT bool_or(j #>> '{}' = ca.aviamento_id::text OR j ->> 'aviamento_id' = ca.aviamento_id::text)
                     FROM public.producao_terceirizados pt
                    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(pt.aviamentos_enviados) = 'array' THEN pt.aviamentos_enviados ELSE '[]'::jsonb END) j
                    WHERE pt.cad_id = x.cad_id), false) AS em_servico,
         -- servico do CAD com formato inesperado (esperado: aviamentos_enviados = array de texto ou de objeto com aviamento_id; SQL NULL e ignorado):
         -- nao da para saber se o servico cita o aviamento -> nunca SEGURO
         EXISTS (SELECT 1 FROM public.producao_terceirizados pt
                  WHERE pt.cad_id = x.cad_id AND pt.aviamentos_enviados IS NOT NULL
                    AND (jsonb_typeof(pt.aviamentos_enviados) <> 'array'
                         OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pt.aviamentos_enviados) = 'array' THEN pt.aviamentos_enviados ELSE '[]'::jsonb END) e
                                     WHERE jsonb_typeof(e) NOT IN ('object', 'string')
                                        OR (jsonb_typeof(e) = 'object' AND NOT (e ? 'aviamento_id'))))) AS servico_formato_inesperado,
         (COALESCE(ca.quantidade_separar, 0) > 0
          AND NOT (EXISTS (SELECT 1 FROM public.cad_tecido_variantes v2 JOIN public.cad_tecidos t2 ON t2.id = v2.cad_tecido_id WHERE t2.cad_id = x.cad_id AND COALESCE(v2.metragem_enviada, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_aviamentos a2 WHERE a2.cad_id = x.cad_id AND a2.id <> ca.id AND COALESCE(a2.quantidade_separar, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_etiquetas e2 WHERE e2.cad_id = x.cad_id AND COALESCE(e2.quantidade_enviar, 0) > 0))) AS sustenta_kanban
    FROM public.cad_aviamentos ca
    JOIN cadx x ON x.cad_id = ca.cad_id
    LEFT JOIN public.aviamentos av ON av.id = ca.aviamento_id
    LEFT JOIN public.variantes_aviamento va ON va.id = ca.variante_aviamento_id
   WHERE ca.aviamento_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id)
      OR (ca.variante_aviamento_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.modelo_aviamentos ma WHERE ma.modelo_id = x.modelo_id AND ma.aviamento_id = ca.aviamento_id
                             AND (ma.variante_aviamento_id IS NULL OR ma.variante_aviamento_id = ca.variante_aviamento_id)))
), cls AS (
  SELECT b2.*,
         CASE
           WHEN cortado OR editado OR COALESCE(n_mov_log, 0) > 0 OR em_servico THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR bom_vazio OR tipo_orfao <> 'item saiu do BOM' OR servico_formato_inesperado THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || '): a baixa de estoque usa esta linha' END,
           CASE WHEN editado THEN 'a separar (' || COALESCE(quantidade_separar::text, 'NULL') || ') difere do padrao (' || COALESCE(quantidade_enviar::text, 'NULL') || '): mexido na Explosao' END,
           CASE WHEN COALESCE(n_mov_log, 0) > 0 THEN n_mov_log || ' registro(s) no log de movimentacao de estoque' END,
           CASE WHEN em_servico THEN 'citada nos aviamentos enviados a um Servico' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN bom_vazio THEN 'BOM sem nenhum aviamento (o CAD pode ser a unica copia)' END,
           CASE WHEN tipo_orfao = 'cor/variante diferente do BOM' THEN 'a cor mudou no BOM: apagar deixaria o item sem linha no CAD (o certo e regravar, nao apagar)' END,
           CASE WHEN tipo_orfao = 'linha sem aviamento (NULL)' THEN 'linha sem aviamento: ver caso a caso' END,
           CASE WHEN servico_formato_inesperado THEN 'servico do CAD com formato antigo/inesperado de aviamentos_enviados (nao da para saber se ele cita o aviamento)' END,
           CASE WHEN sustenta_kanban THEN 'unica linha que sustenta a condicao "Separar/Enviar preenchido" do kanban' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b2
)
SELECT classe, loja, ref, produto, aviamento, variante, tipo_orfao, consumo, quantidade_enviar AS padrao, quantidade_separar AS a_separar, cortado_txt AS cortado, n_mov_log AS mov_log, motivos, left(linha_id::text, 8) AS id8 FROM cls WHERE classe NOT LIKE 'SEGURO%' ORDER BY classe, loja, ref NULLS LAST, produto, aviamento, numero, linha_id;

\echo 'B2.c Info (o CONTRARIO, nao e lixo): aviamento do BOM sem linha no CAD NAO cortado = CAD ainda nao regravado'
SELECT COALESCE(t.nome, '(sem loja)') AS loja, count(*) AS aviamentos_do_bom_sem_linha_no_cad
  FROM public.modelo_aviamentos ma
  JOIN public.cad c ON c.modelo_id = ma.modelo_id
  JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = m.tenant_id
 WHERE c.enviado_corte IS FALSE AND ma.aviamento_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.cad_aviamentos ca WHERE ca.cad_id = c.id AND ca.aviamento_id = ma.aviamento_id)
 GROUP BY 1 ORDER BY 1;

\echo '--------------------------------------------------------------------------------'
\echo 'B3. cad_etiquetas x modelo_etiquetas (insumo/etiqueta do CAD que saiu do BOM)'
\echo '    ''sem uso'' = CAD NAO cortado + ''a enviar'' = planejado e sem quantidade por tamanho (nao mexido na Explosao) + sem log de movimentacao'
\echo '    + produto interno com BOM de insumo (revenda/importado: a linha vem do recebimento da OC -> so revisao humana).'
\echo '--------------------------------------------------------------------------------'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b3 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ce.id AS linha_id, ce.etiqueta_id, ce.cor_id,
         COALESCE(e.nome, '(insumo nulo)') AS insumo, co.nome AS cor,
         ce.consumo, ce.quantidade_planejada, ce.quantidade_enviar, ce.enviar_por_tamanho,
         CASE WHEN ce.etiqueta_id IS NULL THEN 'linha sem insumo (NULL)'
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id)
                THEN 'item saiu do BOM'
              ELSE 'cor diferente do BOM' END AS tipo_orfao,
         NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id) AS bom_vazio,
         (ce.quantidade_enviar IS DISTINCT FROM ce.quantidade_planejada OR COALESCE(ce.enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb) AS editado,
         CASE WHEN to_regclass('public.estoque_mov_log') IS NULL THEN NULL
              ELSE (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.estoque_mov_log where cad_id = %L and item_id = %L', ce.cad_id, ce.etiqueta_id), false, true, '')))[1]::text::bigint
         END AS n_mov_log,
         (COALESCE(ce.quantidade_enviar, 0) > 0
          AND NOT (EXISTS (SELECT 1 FROM public.cad_tecido_variantes v2 JOIN public.cad_tecidos t2 ON t2.id = v2.cad_tecido_id WHERE t2.cad_id = x.cad_id AND COALESCE(v2.metragem_enviada, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_aviamentos a2 WHERE a2.cad_id = x.cad_id AND COALESCE(a2.quantidade_separar, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_etiquetas e2 WHERE e2.cad_id = x.cad_id AND e2.id <> ce.id AND COALESCE(e2.quantidade_enviar, 0) > 0))) AS sustenta_kanban
    FROM public.cad_etiquetas ce
    JOIN cadx x ON x.cad_id = ce.cad_id
    LEFT JOIN public.etiquetas e ON e.id = ce.etiqueta_id
    LEFT JOIN public.cores co ON co.id = ce.cor_id
   WHERE ce.etiqueta_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id)
      OR (ce.cor_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id
                             AND (me.cor_id IS NULL OR me.cor_id = ce.cor_id)))
), cls AS (
  SELECT b3.*,
         CASE
           WHEN cortado OR editado OR COALESCE(n_mov_log, 0) > 0 THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR bom_vazio OR tipo_orfao <> 'item saiu do BOM' THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || '): a baixa de estoque usa esta linha' END,
           CASE WHEN quantidade_enviar IS DISTINCT FROM quantidade_planejada THEN 'a enviar (' || COALESCE(quantidade_enviar::text, 'NULL') || ') difere do planejado (' || COALESCE(quantidade_planejada::text, 'NULL') || '): mexido na Explosao OU corrigido pela R1b (insumo vinculado a um tamanho)' END,
           CASE WHEN COALESCE(enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb THEN 'tem quantidade por tamanho preenchida na Explosao' END,
           CASE WHEN COALESCE(n_mov_log, 0) > 0 THEN n_mov_log || ' registro(s) no log de movimentacao de estoque' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem || ' (a linha nasce do recebimento da OC, nao do BOM)' END,
           CASE WHEN bom_vazio THEN 'BOM sem nenhum insumo (o CAD pode ser a unica copia)' END,
           CASE WHEN tipo_orfao = 'cor diferente do BOM' THEN 'a cor mudou no BOM: apagar deixaria o insumo sem linha no CAD (o certo e regravar, nao apagar)' END,
           CASE WHEN tipo_orfao = 'linha sem insumo (NULL)' THEN 'linha sem insumo: ver caso a caso' END,
           CASE WHEN sustenta_kanban THEN 'unica linha que sustenta a condicao "Separar/Enviar preenchido" do kanban' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b3
)
SELECT loja, classe, count(*) AS linhas, count(DISTINCT cad_id) AS produtos, CASE WHEN classe LIKE 'SEGURO%' THEN md5(string_agg(linha_id::text, ',' ORDER BY linha_id)) ELSE '-' END AS codigo_da_lista FROM cls GROUP BY loja, classe ORDER BY loja, classe;

\echo 'B3.a) SEGUROS (candidatos; so valem com a sua aprovacao item a item)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b3 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ce.id AS linha_id, ce.etiqueta_id, ce.cor_id,
         COALESCE(e.nome, '(insumo nulo)') AS insumo, co.nome AS cor,
         ce.consumo, ce.quantidade_planejada, ce.quantidade_enviar, ce.enviar_por_tamanho,
         CASE WHEN ce.etiqueta_id IS NULL THEN 'linha sem insumo (NULL)'
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id)
                THEN 'item saiu do BOM'
              ELSE 'cor diferente do BOM' END AS tipo_orfao,
         NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id) AS bom_vazio,
         (ce.quantidade_enviar IS DISTINCT FROM ce.quantidade_planejada OR COALESCE(ce.enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb) AS editado,
         CASE WHEN to_regclass('public.estoque_mov_log') IS NULL THEN NULL
              ELSE (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.estoque_mov_log where cad_id = %L and item_id = %L', ce.cad_id, ce.etiqueta_id), false, true, '')))[1]::text::bigint
         END AS n_mov_log,
         (COALESCE(ce.quantidade_enviar, 0) > 0
          AND NOT (EXISTS (SELECT 1 FROM public.cad_tecido_variantes v2 JOIN public.cad_tecidos t2 ON t2.id = v2.cad_tecido_id WHERE t2.cad_id = x.cad_id AND COALESCE(v2.metragem_enviada, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_aviamentos a2 WHERE a2.cad_id = x.cad_id AND COALESCE(a2.quantidade_separar, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_etiquetas e2 WHERE e2.cad_id = x.cad_id AND e2.id <> ce.id AND COALESCE(e2.quantidade_enviar, 0) > 0))) AS sustenta_kanban
    FROM public.cad_etiquetas ce
    JOIN cadx x ON x.cad_id = ce.cad_id
    LEFT JOIN public.etiquetas e ON e.id = ce.etiqueta_id
    LEFT JOIN public.cores co ON co.id = ce.cor_id
   WHERE ce.etiqueta_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id)
      OR (ce.cor_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id
                             AND (me.cor_id IS NULL OR me.cor_id = ce.cor_id)))
), cls AS (
  SELECT b3.*,
         CASE
           WHEN cortado OR editado OR COALESCE(n_mov_log, 0) > 0 THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR bom_vazio OR tipo_orfao <> 'item saiu do BOM' THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || '): a baixa de estoque usa esta linha' END,
           CASE WHEN quantidade_enviar IS DISTINCT FROM quantidade_planejada THEN 'a enviar (' || COALESCE(quantidade_enviar::text, 'NULL') || ') difere do planejado (' || COALESCE(quantidade_planejada::text, 'NULL') || '): mexido na Explosao OU corrigido pela R1b (insumo vinculado a um tamanho)' END,
           CASE WHEN COALESCE(enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb THEN 'tem quantidade por tamanho preenchida na Explosao' END,
           CASE WHEN COALESCE(n_mov_log, 0) > 0 THEN n_mov_log || ' registro(s) no log de movimentacao de estoque' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem || ' (a linha nasce do recebimento da OC, nao do BOM)' END,
           CASE WHEN bom_vazio THEN 'BOM sem nenhum insumo (o CAD pode ser a unica copia)' END,
           CASE WHEN tipo_orfao = 'cor diferente do BOM' THEN 'a cor mudou no BOM: apagar deixaria o insumo sem linha no CAD (o certo e regravar, nao apagar)' END,
           CASE WHEN tipo_orfao = 'linha sem insumo (NULL)' THEN 'linha sem insumo: ver caso a caso' END,
           CASE WHEN sustenta_kanban THEN 'unica linha que sustenta a condicao "Separar/Enviar preenchido" do kanban' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b3
)
SELECT loja, ref, produto, insumo, cor, tipo_orfao, consumo, quantidade_planejada AS planejado, quantidade_enviar AS a_enviar, cortado_txt AS cortado, n_mov_log AS mov_log, motivos, left(linha_id::text, 8) AS id8 FROM cls WHERE classe LIKE 'SEGURO%' ORDER BY loja, ref NULLS LAST, produto, insumo, linha_id;

\echo 'B3.b) NAO SEGUROS e SO REVISAO HUMANA (nunca limpar sozinho)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
b3 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         ce.id AS linha_id, ce.etiqueta_id, ce.cor_id,
         COALESCE(e.nome, '(insumo nulo)') AS insumo, co.nome AS cor,
         ce.consumo, ce.quantidade_planejada, ce.quantidade_enviar, ce.enviar_por_tamanho,
         CASE WHEN ce.etiqueta_id IS NULL THEN 'linha sem insumo (NULL)'
              WHEN NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id)
                THEN 'item saiu do BOM'
              ELSE 'cor diferente do BOM' END AS tipo_orfao,
         NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id) AS bom_vazio,
         (ce.quantidade_enviar IS DISTINCT FROM ce.quantidade_planejada OR COALESCE(ce.enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb) AS editado,
         CASE WHEN to_regclass('public.estoque_mov_log') IS NULL THEN NULL
              ELSE (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.estoque_mov_log where cad_id = %L and item_id = %L', ce.cad_id, ce.etiqueta_id), false, true, '')))[1]::text::bigint
         END AS n_mov_log,
         (COALESCE(ce.quantidade_enviar, 0) > 0
          AND NOT (EXISTS (SELECT 1 FROM public.cad_tecido_variantes v2 JOIN public.cad_tecidos t2 ON t2.id = v2.cad_tecido_id WHERE t2.cad_id = x.cad_id AND COALESCE(v2.metragem_enviada, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_aviamentos a2 WHERE a2.cad_id = x.cad_id AND COALESCE(a2.quantidade_separar, 0) > 0)
                   OR EXISTS (SELECT 1 FROM public.cad_etiquetas e2 WHERE e2.cad_id = x.cad_id AND e2.id <> ce.id AND COALESCE(e2.quantidade_enviar, 0) > 0))) AS sustenta_kanban
    FROM public.cad_etiquetas ce
    JOIN cadx x ON x.cad_id = ce.cad_id
    LEFT JOIN public.etiquetas e ON e.id = ce.etiqueta_id
    LEFT JOIN public.cores co ON co.id = ce.cor_id
   WHERE ce.etiqueta_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id)
      OR (ce.cor_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.modelo_etiquetas me WHERE me.modelo_id = x.modelo_id AND me.etiqueta_id = ce.etiqueta_id
                             AND (me.cor_id IS NULL OR me.cor_id = ce.cor_id)))
), cls AS (
  SELECT b3.*,
         CASE
           WHEN cortado OR editado OR COALESCE(n_mov_log, 0) > 0 THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR bom_vazio OR tipo_orfao <> 'item saiu do BOM' THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || '): a baixa de estoque usa esta linha' END,
           CASE WHEN quantidade_enviar IS DISTINCT FROM quantidade_planejada THEN 'a enviar (' || COALESCE(quantidade_enviar::text, 'NULL') || ') difere do planejado (' || COALESCE(quantidade_planejada::text, 'NULL') || '): mexido na Explosao OU corrigido pela R1b (insumo vinculado a um tamanho)' END,
           CASE WHEN COALESCE(enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb THEN 'tem quantidade por tamanho preenchida na Explosao' END,
           CASE WHEN COALESCE(n_mov_log, 0) > 0 THEN n_mov_log || ' registro(s) no log de movimentacao de estoque' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem || ' (a linha nasce do recebimento da OC, nao do BOM)' END,
           CASE WHEN bom_vazio THEN 'BOM sem nenhum insumo (o CAD pode ser a unica copia)' END,
           CASE WHEN tipo_orfao = 'cor diferente do BOM' THEN 'a cor mudou no BOM: apagar deixaria o insumo sem linha no CAD (o certo e regravar, nao apagar)' END,
           CASE WHEN tipo_orfao = 'linha sem insumo (NULL)' THEN 'linha sem insumo: ver caso a caso' END,
           CASE WHEN sustenta_kanban THEN 'unica linha que sustenta a condicao "Separar/Enviar preenchido" do kanban' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b3
)
SELECT classe, loja, ref, produto, insumo, cor, tipo_orfao, consumo, quantidade_planejada AS planejado, quantidade_enviar AS a_enviar, cortado_txt AS cortado, n_mov_log AS mov_log, motivos, left(linha_id::text, 8) AS id8 FROM cls WHERE classe NOT LIKE 'SEGURO%' ORDER BY classe, loja, ref NULLS LAST, produto, insumo, linha_id;

\echo 'B3.c Info (o CONTRARIO, nao e lixo): insumo do BOM sem linha no CAD NAO cortado = CAD ainda nao regravado pelo Sheet'
SELECT COALESCE(t.nome, '(sem loja)') AS loja, count(*) AS insumos_do_bom_sem_linha_no_cad
  FROM public.modelo_etiquetas me
  JOIN public.cad c ON c.modelo_id = me.modelo_id
  JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = m.tenant_id
 WHERE c.enviado_corte IS FALSE AND me.etiqueta_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.cad_etiquetas ce WHERE ce.cad_id = c.id AND ce.etiqueta_id = me.etiqueta_id)
 GROUP BY 1 ORDER BY 1;

\echo '--------------------------------------------------------------------------------'
\echo 'B4. cad_grades (grade de uma cor que NAO esta mais no Tecido 1 do CAD - a regra de ''cor valida'' do proprio sistema)'
\echo '    A grade NAO e comparada com modelo_grades de proposito: em varios produtos a grade so existe no CAD (ver D9) e apagar perderia a unica copia.'
\echo '    ''sem uso'' (unico seguro) = linha VAZIA (0 pecas planejadas e reais) + CAD NAO cortado + sem CQ/Direcionamento nessa cor + real = planejada.'
\echo '    Qualquer linha com pecas = SO REVISAO HUMANA. CAD sem Tecido 1 (revenda/importado/vazio) nao e avaliavel e nao entra.'
\echo '--------------------------------------------------------------------------------'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
b4 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         cg.id AS linha_id, cg.variante_numero, cg.grade_total_planejada, cg.grade_total_real,
         t1.ordens,
         (cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada) AS real_difere,
         COALESCE((SELECT sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric ELSE 0 END)
                     FROM jsonb_each_text(CASE WHEN jsonb_typeof(cg.grades_planejadas) = 'object' THEN cg.grades_planejadas ELSE '{}'::jsonb END) e), 0) AS soma_plan,
         COALESCE((SELECT sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric ELSE 0 END)
                     FROM jsonb_each_text(CASE WHEN jsonb_typeof(cg.grades_reais) = 'object' THEN cg.grades_reais ELSE '{}'::jsonb END) e), 0) AS soma_real,
         (SELECT count(*) FROM public.cq_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = cg.variante_numero)
         + (SELECT count(*) FROM public.cq_pos_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = cg.variante_numero) AS n_cq,
         (SELECT count(*) FROM public.direcionamento_lojas d WHERE d.cad_id = x.cad_id AND d.variante_numero = cg.variante_numero)
         + (SELECT count(*) FROM public.direcionamento d WHERE d.cad_id = x.cad_id AND d.variante_numero = cg.variante_numero) AS n_dir,
         EXISTS (SELECT 1 FROM public.controle_qualidade cq WHERE cq.cad_id = x.cad_id AND (cq.status = 'confirmado' OR cq.status_pos = 'confirmado')) AS cq_confirmado
    FROM public.cad_grades cg
    JOIN cadx x ON x.cad_id = cg.cad_id
    JOIN t1 ON t1.cad_id = cg.cad_id
   WHERE NOT (cg.variante_numero = ANY (t1.ordens))
), cls AS (
  SELECT b4.*,
         CASE
           WHEN cortado OR real_difere OR n_cq > 0 OR n_dir > 0 OR cq_confirmado THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR COALESCE(grade_total_planejada, 0) <> 0 OR COALESCE(grade_total_real, 0) <> 0 OR soma_plan <> 0 OR soma_real <> 0 THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || ')' END,
           CASE WHEN real_difere THEN 'grade real difere da planejada (contagem do CQ/PCP)' END,
           CASE WHEN n_cq > 0 THEN n_cq || ' linha(s) de CQ nesta cor' END,
           CASE WHEN n_dir > 0 THEN n_dir || ' linha(s) de Direcionamento nesta cor' END,
           CASE WHEN cq_confirmado THEN 'CQ do CAD confirmado' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN COALESCE(grade_total_planejada, 0) <> 0 OR soma_plan <> 0 THEN 'tem grade planejada (' || COALESCE(grade_total_planejada, 0) || ' pecas)' END,
           CASE WHEN COALESCE(grade_total_real, 0) <> 0 OR soma_real <> 0 THEN 'tem grade real (' || COALESCE(grade_total_real, 0) || ' pecas)' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b4
)
SELECT loja, classe, count(*) AS linhas, count(DISTINCT cad_id) AS produtos, CASE WHEN classe LIKE 'SEGURO%' THEN md5(string_agg(linha_id::text, ',' ORDER BY linha_id)) ELSE '-' END AS codigo_da_lista FROM cls GROUP BY loja, classe ORDER BY loja, classe;

\echo 'B4.a) SEGUROS (candidatos; so valem com a sua aprovacao item a item)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
b4 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         cg.id AS linha_id, cg.variante_numero, cg.grade_total_planejada, cg.grade_total_real,
         t1.ordens,
         (cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada) AS real_difere,
         COALESCE((SELECT sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric ELSE 0 END)
                     FROM jsonb_each_text(CASE WHEN jsonb_typeof(cg.grades_planejadas) = 'object' THEN cg.grades_planejadas ELSE '{}'::jsonb END) e), 0) AS soma_plan,
         COALESCE((SELECT sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric ELSE 0 END)
                     FROM jsonb_each_text(CASE WHEN jsonb_typeof(cg.grades_reais) = 'object' THEN cg.grades_reais ELSE '{}'::jsonb END) e), 0) AS soma_real,
         (SELECT count(*) FROM public.cq_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = cg.variante_numero)
         + (SELECT count(*) FROM public.cq_pos_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = cg.variante_numero) AS n_cq,
         (SELECT count(*) FROM public.direcionamento_lojas d WHERE d.cad_id = x.cad_id AND d.variante_numero = cg.variante_numero)
         + (SELECT count(*) FROM public.direcionamento d WHERE d.cad_id = x.cad_id AND d.variante_numero = cg.variante_numero) AS n_dir,
         EXISTS (SELECT 1 FROM public.controle_qualidade cq WHERE cq.cad_id = x.cad_id AND (cq.status = 'confirmado' OR cq.status_pos = 'confirmado')) AS cq_confirmado
    FROM public.cad_grades cg
    JOIN cadx x ON x.cad_id = cg.cad_id
    JOIN t1 ON t1.cad_id = cg.cad_id
   WHERE NOT (cg.variante_numero = ANY (t1.ordens))
), cls AS (
  SELECT b4.*,
         CASE
           WHEN cortado OR real_difere OR n_cq > 0 OR n_dir > 0 OR cq_confirmado THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR COALESCE(grade_total_planejada, 0) <> 0 OR COALESCE(grade_total_real, 0) <> 0 OR soma_plan <> 0 OR soma_real <> 0 THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || ')' END,
           CASE WHEN real_difere THEN 'grade real difere da planejada (contagem do CQ/PCP)' END,
           CASE WHEN n_cq > 0 THEN n_cq || ' linha(s) de CQ nesta cor' END,
           CASE WHEN n_dir > 0 THEN n_dir || ' linha(s) de Direcionamento nesta cor' END,
           CASE WHEN cq_confirmado THEN 'CQ do CAD confirmado' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN COALESCE(grade_total_planejada, 0) <> 0 OR soma_plan <> 0 THEN 'tem grade planejada (' || COALESCE(grade_total_planejada, 0) || ' pecas)' END,
           CASE WHEN COALESCE(grade_total_real, 0) <> 0 OR soma_real <> 0 THEN 'tem grade real (' || COALESCE(grade_total_real, 0) || ' pecas)' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b4
)
SELECT loja, ref, produto, variante_numero AS cor_n, ordens AS cores_do_tecido1, grade_total_planejada AS pecas_plan, grade_total_real AS pecas_real, n_cq, n_dir, cortado_txt AS cortado, motivos, left(linha_id::text, 8) AS id8 FROM cls WHERE classe LIKE 'SEGURO%' ORDER BY loja, ref NULLS LAST, produto, variante_numero, linha_id;

\echo 'B4.b) NAO SEGUROS e SO REVISAO HUMANA (nunca limpar sozinho)'

WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
b4 AS (
  SELECT x.loja, x.ref, x.produto, x.origem, x.cad_id, x.cortado, x.cortado_txt,
         cg.id AS linha_id, cg.variante_numero, cg.grade_total_planejada, cg.grade_total_real,
         t1.ordens,
         (cg.grades_reais IS DISTINCT FROM cg.grades_planejadas OR cg.grade_total_real IS DISTINCT FROM cg.grade_total_planejada) AS real_difere,
         COALESCE((SELECT sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric ELSE 0 END)
                     FROM jsonb_each_text(CASE WHEN jsonb_typeof(cg.grades_planejadas) = 'object' THEN cg.grades_planejadas ELSE '{}'::jsonb END) e), 0) AS soma_plan,
         COALESCE((SELECT sum(CASE WHEN e.value ~ '^-?[0-9]+(\.[0-9]+)?$' THEN e.value::numeric ELSE 0 END)
                     FROM jsonb_each_text(CASE WHEN jsonb_typeof(cg.grades_reais) = 'object' THEN cg.grades_reais ELSE '{}'::jsonb END) e), 0) AS soma_real,
         (SELECT count(*) FROM public.cq_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = cg.variante_numero)
         + (SELECT count(*) FROM public.cq_pos_variantes q JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id WHERE cq.cad_id = x.cad_id AND q.variante_numero = cg.variante_numero) AS n_cq,
         (SELECT count(*) FROM public.direcionamento_lojas d WHERE d.cad_id = x.cad_id AND d.variante_numero = cg.variante_numero)
         + (SELECT count(*) FROM public.direcionamento d WHERE d.cad_id = x.cad_id AND d.variante_numero = cg.variante_numero) AS n_dir,
         EXISTS (SELECT 1 FROM public.controle_qualidade cq WHERE cq.cad_id = x.cad_id AND (cq.status = 'confirmado' OR cq.status_pos = 'confirmado')) AS cq_confirmado
    FROM public.cad_grades cg
    JOIN cadx x ON x.cad_id = cg.cad_id
    JOIN t1 ON t1.cad_id = cg.cad_id
   WHERE NOT (cg.variante_numero = ANY (t1.ordens))
), cls AS (
  SELECT b4.*,
         CASE
           WHEN cortado OR real_difere OR n_cq > 0 OR n_dir > 0 OR cq_confirmado THEN 'NAO SEGURO'
           WHEN origem <> 'interno' OR COALESCE(grade_total_planejada, 0) <> 0 OR COALESCE(grade_total_real, 0) <> 0 OR soma_plan <> 0 OR soma_real <> 0 THEN 'SO REVISAO HUMANA'
           ELSE 'SEGURO (candidato)' END AS classe,
         COALESCE(NULLIF(concat_ws('; ',
           CASE WHEN cortado THEN 'CAD cortado (corte=' || cortado_txt || ')' END,
           CASE WHEN real_difere THEN 'grade real difere da planejada (contagem do CQ/PCP)' END,
           CASE WHEN n_cq > 0 THEN n_cq || ' linha(s) de CQ nesta cor' END,
           CASE WHEN n_dir > 0 THEN n_dir || ' linha(s) de Direcionamento nesta cor' END,
           CASE WHEN cq_confirmado THEN 'CQ do CAD confirmado' END,
           CASE WHEN origem <> 'interno' THEN 'produto de ' || origem END,
           CASE WHEN COALESCE(grade_total_planejada, 0) <> 0 OR soma_plan <> 0 THEN 'tem grade planejada (' || COALESCE(grade_total_planejada, 0) || ' pecas)' END,
           CASE WHEN COALESCE(grade_total_real, 0) <> 0 OR soma_real <> 0 THEN 'tem grade real (' || COALESCE(grade_total_real, 0) || ' pecas)' END), ''), 'nenhum impedimento achado') AS motivos
    FROM b4
)
SELECT classe, loja, ref, produto, variante_numero AS cor_n, ordens AS cores_do_tecido1, grade_total_planejada AS pecas_plan, grade_total_real AS pecas_real, n_cq, n_dir, cortado_txt AS cortado, motivos, left(linha_id::text, 8) AS id8 FROM cls WHERE classe NOT LIKE 'SEGURO%' ORDER BY classe, loja, ref NULLS LAST, produto, variante_numero, linha_id;

\echo 'B4.c Info: linhas de grade de CAD SEM Tecido 1 (revenda/importado/CAD vazio): nao avaliaveis, nunca entram na limpeza'
SELECT COALESCE(t.nome, '(sem loja)') AS loja, count(*) AS linhas_de_grade_em_cad_sem_tecido1, count(DISTINCT c.id) AS cads
  FROM public.cad_grades cg
  JOIN public.cad c ON c.id = cg.cad_id
  JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.tenants t ON t.id = m.tenant_id
 WHERE NOT EXISTS (SELECT 1 FROM public.cad_tecidos ct JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
                    WHERE ct.cad_id = c.id AND ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL)
 GROUP BY 1 ORDER BY 1;

\echo '--------------------------------------------------------------------------------'
\echo 'B5. producao_terceirizados (Servico) com mo_linha_id NULO - SO LISTA, sem julgamento (NUNCA limpar automatico)'
\echo '    NULO e normal em servico criado a mao no PCP ou antes da R4; ''linha de M.O. apagada'' nao deixa rastro (FK ON DELETE SET NULL).'
\echo '--------------------------------------------------------------------------------'
\if :tem_mo_col
  WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto
      FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id LEFT JOIN public.tenants t ON t.id = m.tenant_id
  )
  SELECT x.loja, count(*) AS servicos_sem_linha_de_mo,
         count(*) FILTER (WHERE pt.ativo) AS ativos,
         count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.parcelas_servico ps WHERE ps.producao_terceirizado_id = pt.id AND (ps.status = 'pago' OR ps.data_pagamento IS NOT NULL))) AS com_parcela_paga
    FROM public.producao_terceirizados pt JOIN cadx x ON x.cad_id = pt.cad_id
   WHERE NULLIF(to_jsonb(pt) ->> 'mo_linha_id', '') IS NULL
   GROUP BY x.loja ORDER BY x.loja;
  \echo 'B5.a Lista item a item'
  WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto
      FROM public.cad c JOIN public.modelos m ON m.id = c.modelo_id LEFT JOIN public.tenants t ON t.id = m.tenant_id
  )
  SELECT x.loja, x.ref, x.produto, COALESCE(cat.nome, '(sem categoria)') AS servico, COALESCE(emp.nome_fantasia, '-') AS fornecedor,
         pt.ativo, pt.interno, pt.preco_metro_unidade AS preco, pt.quantidade_enviada AS qtd_env, pt.data_enviado, pt.data_entregue, pt.created_at::date AS criado_em,
         (SELECT count(*) FROM public.modelo_servico_mo mo WHERE mo.modelo_id = x.modelo_id) AS linhas_mo_do_produto,
         (SELECT count(*) FROM public.modelo_servico_mo mo WHERE mo.modelo_id = x.modelo_id AND mo.categoria_terceirizado_id IS NOT DISTINCT FROM pt.categoria_terceirizado_id) AS linhas_mo_da_mesma_categoria,
         EXISTS (SELECT 1 FROM public.parcelas_servico ps WHERE ps.producao_terceirizado_id = pt.id AND (ps.status = 'pago' OR ps.data_pagamento IS NOT NULL)) AS tem_parcela_paga,
         left(pt.id::text, 8) AS id8
    FROM public.producao_terceirizados pt
    JOIN cadx x ON x.cad_id = pt.cad_id
    LEFT JOIN public.categorias_terceirizado cat ON cat.id = pt.categoria_terceirizado_id
    LEFT JOIN public.empresas emp ON emp.id = pt.empresa_id
   WHERE NULLIF(to_jsonb(pt) ->> 'mo_linha_id', '') IS NULL
   ORDER BY x.loja, x.ref NULLS LAST, x.produto, cat.nome, pt.created_at, pt.id;
  \echo 'B5.b Inconsistencia inversa: servico ligado a linha de M.O. de OUTRO produto (deve ser 0)'
  SELECT count(*) AS ligados_a_mo_de_outro_produto
    FROM public.producao_terceirizados pt
    JOIN public.cad c ON c.id = pt.cad_id
    JOIN public.modelo_servico_mo mo ON mo.id = NULLIF(to_jsonb(pt) ->> 'mo_linha_id', '')::uuid
   WHERE mo.modelo_id <> c.modelo_id;
\else
  \echo 'B5 (a coluna producao_terceirizados.mo_linha_id AINDA NAO existe nesta base: a R4 nao foi aplicada aqui; nada a listar)'
\endif

\echo '================================================================================'
\echo '== C. INVENTARIO DAS TABELAS _bkp_ (faxina parte 4). SO LISTA - nada de DROP.'
\echo '==    ''data_na_tabela'' = maior data de uma coluna de data da propria tabela (pode ser a da linha ORIGINAL, nao a do backup).'
\echo '==    ''funcoes_que_citam'' conta o NOME da tabela em pg_proc.prosrc (inclui comentarios). ''em_rollback'' = citada em arquivo de volta/desfazer.'
\echo '================================================================================'
\echo 'C.1 Resumo'
WITH bkp AS (SELECT c.relname, pg_total_relation_size(c.oid) AS bytes FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND left(c.relname, 5) = '_bkp_') SELECT count(*) AS tabelas_bkp, pg_size_pretty(COALESCE(sum(bytes), 0)) AS tamanho_total FROM bkp;

\echo 'C.2 Outras tabelas com nome de backup que NAO comecam por _bkp_ (so listar)'
SELECT c.relname AS tabela, pg_size_pretty(pg_total_relation_size(c.oid)) AS tamanho
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND left(c.relname, 5) <> '_bkp_'
   AND (c.relname ILIKE '%bkp%' OR c.relname ILIKE '%backup%' OR c.relname ILIKE '%\_old' OR c.relname ILIKE '%\_copia%')
 ORDER BY c.relname;

\echo 'C.3 Inventario (uma linha por tabela _bkp_)'

WITH bkp AS (
  SELECT c.oid AS reloid, c.relname,
         pg_total_relation_size(c.oid) AS bytes,
         (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text::bigint AS linhas
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND left(c.relname, 5) = '_bkp_'
), datacol AS (
  SELECT DISTINCT ON (b.relname) b.relname, a.attname AS coluna
    FROM bkp b
    JOIN pg_attribute a ON a.attrelid = b.reloid AND a.attnum > 0 AND NOT a.attisdropped
    JOIN pg_type ty ON ty.oid = a.atttypid
   WHERE ty.typname IN ('timestamptz', 'timestamp', 'date')
   ORDER BY b.relname,
            CASE a.attname WHEN 'apagado_em' THEN 1 WHEN 'rodado_em' THEN 2 WHEN 'criado_em' THEN 3 WHEN 'created_at' THEN 4 WHEN 'backup_em' THEN 5 WHEN 'gerado_em' THEN 6 ELSE 9 END, a.attnum
), mx AS (
  SELECT d.relname, d.coluna,
         (xpath('/row/d/text()', query_to_xml(format('select max(%I)::date::text as d from public.%I', d.coluna, d.relname), false, true, '')))[1]::text AS maior_data
    FROM datacol d
), mapa(nome, frente, migration_criadora, em_rollback, outros_arquivos) AS (VALUES
    ('_bkp_cc_a1_vencimento_manual', 'Contas certas A1 - vencimento ajustado a mao (correcao unica)', '20261019200100_parcelas_vencimento_manual_correcao.sql', '20261019200100_..._correcao_down.sql', '-'),
    ('_bkp_cc_a2_valor_pago', 'Contas certas A2 - valor pago de parcela de servico (correcao unica)', '20261019210100_servico_valor_pago_correcao.sql', '20261019210100_..._correcao_down.sql', '-'),
    ('_bkp_consumo_limpeza_20261220', '55o deploy - limpeza do consumo/CAD divergente', '20261220100000_consumo_limpeza_divergentes.sql', '20261220100000_..._divergentes_down.sql', 'savepoints/deploy-lote-2026-12-09/kit/passo0-lote.sql; tests/integration/consumo-limpeza.test.ts'),
    ('_bkp_custo_previsto', 'Release 8 - correcao unica do custo previsto (P-166)', '20261019310000_custo_previsto_backfill.sql', '20261019310000_..._backfill_down.sql; ..._restaurar.sql', '20261025310000_completar_faltas_existentes.sql (cita); tests/integration/custo-previsto-backfill.test.ts'),
    ('_bkp_financeiro_servicos_backfill', 'F5c - backfill da permissao Financeiro > Servicos', '20261009100000_financeiro_servicos_backfill.sql', '20261009100000_..._backfill_down.sql', 'tests/integration/financeiro-servicos-backfill.test.ts'),
    ('_bkp_funcoes_contas_certas', 'Contas certas - foto das funcoes de ANTES (guarda de volta)', '20261019100000, 110000, 120000, 20261019210000 (4 migrations)', '4 arquivos _down das mesmas migrations', '-'),
    ('_bkp_i3c_reprocesso', 'Integracao I3c - reprocesso dos 3 campos informativos', '20261030120000_integracao_3_campos_reprocesso.sql', '20261030110000/120000 _down e _down_drop', 'tests/integration/integracao-9-tres-campos.test.ts'),
    ('_bkp_integracao_tecav_reprocesso', '53o deploy - Integracao +tecido/aviamento (reprocesso)', '20261220110000_integracao_tecav_reprocesso.sql', '20261220110000_..._reprocesso_down.sql', 'savepoints/deploy-lote-2026-12-09/kit/passo0-lote.sql; tests/integration/integracao-tecav-reprocesso.test.ts'),
    ('_bkp_l9_preco_congelado', 'L9 - preco da OC congelado (correcao unica)', '20261029110000_oc_preco_congelar_correcao_unica.sql', '20261029110000_..._unica_down.sql', '-'),
    ('_bkp_modelo_skus_avrara_20261113_1302', 'Backfill de SKU da Ave Rara (13/nov) - 1o backup', 'sem migration (script avulso de 13/nov)', '-', 'memoria project_backfill_sku_averara'),
    ('_bkp_modelo_skus_avrara_20261113_1303', 'Backfill de SKU da Ave Rara (13/nov) - 2o backup', 'sem migration (script avulso de 13/nov)', '-', 'memoria project_backfill_sku_averara'),
    ('_bkp_mpt_reforma_20261129', 'Reforma da Peca Teste por TIPO (29/nov)', '20261129100000_peca_teste_tipo_dados.sql', '20261129100000_..._dados_down.sql', 'savepoints/roteiro-deploy-unico-3-itens.md; tests/integration/peca-teste-tipo-dados.test.ts'),
    ('_bkp_msm_dup_20261113', 'Etapas PL - limpeza de M.O. duplicada (13/nov)', 'sem migration (supabase/consultas/etapas_pl_passo3_limpar_dup_mo.sql)', '-', 'supabase/consultas/etapas_pl_passo3_limpar_dup_mo.sql'),
    ('_bkp_p137_backfill', 'P-137 - categoria do card para o produto (backfill)', '20261017110000_categoria_card_para_produto_backfill.sql', '20261017100000_down; 20261017110000_..._backfill_down', 'tests/integration/categoria-card-produto.test.ts'),
    ('_bkp_p214_deficit', 'P-214 - completar faltas de corte existentes', '20261025310000_completar_faltas_existentes.sql', '20261025310000_..._down e _down_drop', 'tests/integration/p214-completar-faltas.test.ts'),
    ('_bkp_r13_oc_vinculo', 'R13 - OC com varios produtos (ponteiro do cabecalho)', '20261105100000_urg_r13_oc_itens.sql', '20261105100000_..._down_drop.sql', 'tests/integration/urg-r13-helpers.ts'),
    ('_bkp_r8_titulo_sublinha', 'R8 - titulo das sublinhas (reprocesso)', '20261103191000_urg_r8_titulo_sublinha_reprocesso.sql', '20261103191000_..._down e _down_drop', 'supabase/consultas/urg_r8b_passo0.sql; tests/integration/urgb-r8-reprocesso.test.ts'),
    ('_bkp_r9_exige_pl', 'R9 - servico legado exige PL (Etapas)', '20261103196000_urg_r9_pt_legado.sql', '20261103196000_..._legado_down e _down_drop', 'tests/integration/urgc-r9-dados.test.ts'),
    ('_bkp_r9_pt_legado', 'R9 - servico legado (Etapas)', '20261103196000_urg_r9_pt_legado.sql', '20261103196000_..._legado_down e _down_drop', 'tests/integration/urgc-r9-dados.test.ts'),
    ('_bkp_urg_r1_tamanho_legado', 'R1 - tamanho legado do insumo (correcao unica)', '20261103170500_urg_r1_tamanho_legado.sql', '20261103170500_..._legado_down e _down_drop', 'tests/integration/urg-a1b-tamanho-legado.test.ts'),
    ('_bkp_urg_r1b_enviar', 'R1b - "a enviar" do insumo vinculado a um tamanho', '20261103198000_urg_r1b_enviar_tamanho.sql', '20261103198000_..._tamanho_down e _down_drop', 'supabase/consultas/urg_r1b_enviar_rodar.sql'),
    ('_bkp_vagas_fantasma_2026_11_09_ids', 'Limpeza das 112 vagas-fantasma do Plan. Tecido da Ave Rara (09/nov)', 'sem migration (script avulso de 09/nov; o csv citado na memoria do projeto nao esta no repositorio)', '-', 'memoria project_deploy_cloudflare'),
    ('_bkp_vagas_fantasma_2026_11_09_materiais', 'Limpeza das vagas-fantasma do Plan. Tecido (09/nov)', 'sem migration (script avulso)', '-', 'memoria project_deploy_cloudflare'),
    ('_bkp_vagas_fantasma_2026_11_09_slots', 'Limpeza das vagas-fantasma do Plan. Tecido (09/nov)', 'sem migration (script avulso)', '-', 'memoria project_deploy_cloudflare'),
    ('_bkp_vagas_fantasma_2026_11_09_variantes', 'Limpeza das vagas-fantasma do Plan. Tecido (09/nov)', 'sem migration (script avulso)', '-', 'memoria project_deploy_cloudflare'),
    ('_bkp_cad_tecido_orfao_20261209', '1a limpeza do CAD (tecido fantasma, 09/dez) - esta frente', 'savepoints/diag-cad-tecido-orfao-2026-12-09/limpar.sql (nao e migration)', 'savepoints/diag-cad-tecido-orfao-2026-12-09/desfazer.sql', 'ESTE e o backup do desfazer.sql: NAO apagar enquanto houver chance de desfazer')
  )
SELECT b.relname AS tabela, b.linhas, pg_size_pretty(b.bytes) AS tamanho,
       COALESCE(mx.maior_data || ' (' || mx.coluna || ')', '-') AS data_na_tabela,
       COALESCE((regexp_match(b.relname, '(20[0-9]{2})_?([01][0-9])_?([0-3][0-9])'))[1] || '-' || (regexp_match(b.relname, '(20[0-9]{2})_?([01][0-9])_?([0-3][0-9])'))[2] || '-' || (regexp_match(b.relname, '(20[0-9]{2})_?([01][0-9])_?([0-3][0-9])'))[3], '-') AS data_no_nome,
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace pn ON pn.oid = p.pronamespace WHERE pn.nspname = 'public' AND position(b.relname IN p.prosrc) > 0) AS funcoes_que_citam,
       COALESCE((SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM (SELECT p2.proname FROM pg_proc p2 JOIN pg_namespace pn2 ON pn2.oid = p2.pronamespace WHERE pn2.nspname = 'public' AND position(b.relname IN p2.prosrc) > 0 ORDER BY p2.proname LIMIT 3) p), '-') AS quais_ate_3,
       (SELECT count(*) FROM pg_trigger tg WHERE tg.tgrelid = b.reloid AND NOT tg.tgisinternal) AS gatilhos_na_tabela,
       (SELECT count(*) FROM pg_constraint k WHERE k.confrelid = b.reloid) AS fks_apontando,
       (SELECT count(*) FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass WHERE d.refobjid = b.reloid AND r.ev_class <> b.reloid) AS views_que_usam,
       COALESCE(m.frente, 'FRENTE NAO MAPEADA (so existe em producao? ver PLANO.md)') AS frente,
       COALESCE(m.migration_criadora, '-') AS migration_criadora,
       COALESCE(m.em_rollback, '-') AS em_rollback,
       COALESCE(m.outros_arquivos, '-') AS outros_arquivos
  FROM bkp b
  LEFT JOIN mx ON mx.relname = b.relname
  LEFT JOIN mapa m ON m.nome = b.relname
 ORDER BY b.relname;

\echo '================================================================================'
\echo '== D. OUTRAS CLASSES DE ORFAO FORA DO CAD - CANDIDATO, NAO INVESTIGADO (so contagem e 3 exemplos por classe)'
\echo '================================================================================'
\echo 'D1. direcionamento_lojas de uma cor que nao esta mais no Tecido 1 do CAD (CANDIDATO, nao investigado)'
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
d AS (
  SELECT x.loja, dl.id AS id,
         x.ref || ' / ' || x.produto || ': direcionamento da cor n' || dl.variante_numero || ' (cores validas do tecido 1: ' || array_to_string(t1.ordens, ',') || ')' AS descricao
    FROM public.direcionamento_lojas dl
    JOIN cadx x ON x.cad_id = dl.cad_id
    JOIN t1 ON t1.cad_id = dl.cad_id
   WHERE NOT (dl.variante_numero = ANY (t1.ordens))
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
d AS (
  SELECT x.loja, dl.id AS id,
         x.ref || ' / ' || x.produto || ': direcionamento da cor n' || dl.variante_numero || ' (cores validas do tecido 1: ' || array_to_string(t1.ordens, ',') || ')' AS descricao
    FROM public.direcionamento_lojas dl
    JOIN cadx x ON x.cad_id = dl.cad_id
    JOIN t1 ON t1.cad_id = dl.cad_id
   WHERE NOT (dl.variante_numero = ANY (t1.ordens))
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo 'D2. direcionamento (tabela LEGADA, inerte) de uma cor que nao esta mais no Tecido 1 do CAD (CANDIDATO, nao investigado)'
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
d AS (
  SELECT x.loja, dl.id AS id,
         x.ref || ' / ' || x.produto || ': direcionamento LEGADO da cor n' || dl.variante_numero || ' (cores validas: ' || array_to_string(t1.ordens, ',') || ')' AS descricao
    FROM public.direcionamento dl
    JOIN cadx x ON x.cad_id = dl.cad_id
    JOIN t1 ON t1.cad_id = dl.cad_id
   WHERE NOT (dl.variante_numero = ANY (t1.ordens))
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
d AS (
  SELECT x.loja, dl.id AS id,
         x.ref || ' / ' || x.produto || ': direcionamento LEGADO da cor n' || dl.variante_numero || ' (cores validas: ' || array_to_string(t1.ordens, ',') || ')' AS descricao
    FROM public.direcionamento dl
    JOIN cadx x ON x.cad_id = dl.cad_id
    JOIN t1 ON t1.cad_id = dl.cad_id
   WHERE NOT (dl.variante_numero = ANY (t1.ordens))
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo 'D3. cq_variantes / cq_pos_variantes de uma cor que nao esta mais no Tecido 1 do CAD (CANDIDATO, nao investigado)'
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
d AS (
  SELECT x.loja, q.id AS id,
         x.ref || ' / ' || x.produto || ': CQ Pre (' || COALESCE(q.etapa, '-') || ') da cor n' || q.variante_numero || ' (cores validas: ' || array_to_string(t1.ordens, ',') || ')' AS descricao
    FROM public.cq_variantes q
    JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id
    JOIN cadx x ON x.cad_id = cq.cad_id
    JOIN t1 ON t1.cad_id = cq.cad_id
   WHERE NOT (q.variante_numero = ANY (t1.ordens))
  UNION ALL
  SELECT x.loja, q.id,
         x.ref || ' / ' || x.produto || ': CQ Pos (' || COALESCE(q.etapa, '-') || ') da cor n' || q.variante_numero || ' (cores validas: ' || array_to_string(t1.ordens, ',') || ')'
    FROM public.cq_pos_variantes q
    JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id
    JOIN cadx x ON x.cad_id = cq.cad_id
    JOIN t1 ON t1.cad_id = cq.cad_id
   WHERE NOT (q.variante_numero = ANY (t1.ordens))
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
t1 AS (
    SELECT ct.cad_id, array_agg(DISTINCT ctv.ordem) AS ordens
      FROM public.cad_tecidos ct
      JOIN public.cad_tecido_variantes ctv ON ctv.cad_tecido_id = ct.id
     WHERE ct.tipo = 'tecido' AND ct.numero = 1 AND ctv.ordem IS NOT NULL
     GROUP BY ct.cad_id
  ),
d AS (
  SELECT x.loja, q.id AS id,
         x.ref || ' / ' || x.produto || ': CQ Pre (' || COALESCE(q.etapa, '-') || ') da cor n' || q.variante_numero || ' (cores validas: ' || array_to_string(t1.ordens, ',') || ')' AS descricao
    FROM public.cq_variantes q
    JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id
    JOIN cadx x ON x.cad_id = cq.cad_id
    JOIN t1 ON t1.cad_id = cq.cad_id
   WHERE NOT (q.variante_numero = ANY (t1.ordens))
  UNION ALL
  SELECT x.loja, q.id,
         x.ref || ' / ' || x.produto || ': CQ Pos (' || COALESCE(q.etapa, '-') || ') da cor n' || q.variante_numero || ' (cores validas: ' || array_to_string(t1.ordens, ',') || ')'
    FROM public.cq_pos_variantes q
    JOIN public.controle_qualidade cq ON cq.id = q.controle_qualidade_id
    JOIN cadx x ON x.cad_id = cq.cad_id
    JOIN t1 ON t1.cad_id = cq.cad_id
   WHERE NOT (q.variante_numero = ANY (t1.ordens))
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\if :tem_sku_fn
\echo 'D4. modelo_skus de cor/tamanho que nao esta mais na grade do produto (CANDIDATO, nao investigado)'
WITH m AS (SELECT mo.id AS mid, COALESCE(mo.origem, 'interno') AS morigem FROM public.modelos mo),
va AS (
  SELECT m.mid, public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem
    FROM m
    JOIN public.modelo_tecidos mt ON mt.modelo_id = m.mid AND mt.tipo = 'tecido' AND mt.numero = 1
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
    JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE m.morigem = 'interno'
  UNION ALL
  SELECT m.mid, public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem
    FROM m JOIN public.produtos_acabados pa ON pa.modelo_id = m.mid
    JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
   WHERE m.morigem = 'revenda'
  UNION ALL
  SELECT m.mid, public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem
    FROM m JOIN public.produtos_importados pi ON pi.modelo_id = m.mid
    JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
   WHERE m.morigem = 'importado'
), tam AS (
  SELECT va.mid, va.vkey, e.key AS tkey
    FROM va
    JOIN public.modelo_grades g ON g.modelo_id = va.mid AND g.variante_numero = va.vordem
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(g.grades) = 'object' THEN g.grades ELSE '{}'::jsonb END) AS e
   GROUP BY va.mid, va.vkey, e.key
  HAVING sum(CASE WHEN jsonb_typeof(e.value) = 'number' THEN (e.value #>> '{}')::numeric
                  WHEN jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$' THEN btrim(e.value #>> '{}')::numeric
                  ELSE 0 END) > 0
), d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, s.id AS id,
         COALESCE(mo.ref, '-') || ' / ' || mo.nome || ': SKU ' || s.sku || ' (tamanho ' || s.tamanho_key || ') de uma cor/tamanho que nao esta mais na grade'
           || CASE WHEN s.manual THEN ' [SKU DIGITADO A MAO: nunca limpar sozinho]' ELSE '' END AS descricao
    FROM public.modelo_skus s
    JOIN public.modelos mo ON mo.id = s.modelo_id
    LEFT JOIN public.tenants t ON t.id = mo.tenant_id
   WHERE NOT EXISTS (SELECT 1 FROM tam WHERE tam.mid = s.modelo_id AND tam.vkey = s.variante_key AND tam.tkey = s.tamanho_key)
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH m AS (SELECT mo.id AS mid, COALESCE(mo.origem, 'interno') AS morigem FROM public.modelos mo),
va AS (
  SELECT m.mid, public._sku_variante_key(vt.cor_id, vt.cor_apelido_id) AS vkey, mtv.ordem AS vordem
    FROM m
    JOIN public.modelo_tecidos mt ON mt.modelo_id = m.mid AND mt.tipo = 'tecido' AND mt.numero = 1
    JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
    JOIN public.variantes_tecido vt ON vt.id = mtv.variante_tecido_id
   WHERE m.morigem = 'interno'
  UNION ALL
  SELECT m.mid, public._sku_variante_key(pv.cor_id, pv.cor_apelido_id), pv.ordem
    FROM m JOIN public.produtos_acabados pa ON pa.modelo_id = m.mid
    JOIN public.produto_acabado_variantes pv ON pv.produto_acabado_id = pa.id
   WHERE m.morigem = 'revenda'
  UNION ALL
  SELECT m.mid, public._sku_variante_key(iv.cor_id, iv.cor_apelido_id), iv.ordem
    FROM m JOIN public.produtos_importados pi ON pi.modelo_id = m.mid
    JOIN public.produto_importado_variantes iv ON iv.produto_importado_id = pi.id
   WHERE m.morigem = 'importado'
), tam AS (
  SELECT va.mid, va.vkey, e.key AS tkey
    FROM va
    JOIN public.modelo_grades g ON g.modelo_id = va.mid AND g.variante_numero = va.vordem
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(g.grades) = 'object' THEN g.grades ELSE '{}'::jsonb END) AS e
   GROUP BY va.mid, va.vkey, e.key
  HAVING sum(CASE WHEN jsonb_typeof(e.value) = 'number' THEN (e.value #>> '{}')::numeric
                  WHEN jsonb_typeof(e.value) = 'string' AND btrim(e.value #>> '{}') ~ '^[0-9]+(\.[0-9]+)?$' THEN btrim(e.value #>> '{}')::numeric
                  ELSE 0 END) > 0
), d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, s.id AS id,
         COALESCE(mo.ref, '-') || ' / ' || mo.nome || ': SKU ' || s.sku || ' (tamanho ' || s.tamanho_key || ') de uma cor/tamanho que nao esta mais na grade'
           || CASE WHEN s.manual THEN ' [SKU DIGITADO A MAO: nunca limpar sozinho]' ELSE '' END AS descricao
    FROM public.modelo_skus s
    JOIN public.modelos mo ON mo.id = s.modelo_id
    LEFT JOIN public.tenants t ON t.id = mo.tenant_id
   WHERE NOT EXISTS (SELECT 1 FROM tam WHERE tam.mid = s.modelo_id AND tam.vkey = s.variante_key AND tam.tkey = s.tamanho_key)
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\else
  \echo 'D4 (a funcao _sku_variante_key nao existe nesta base: pulado)'
\endif

\echo 'D5. plan_tecido_variantes incoerentes (cor de outro artigo, sem material ou sem vaga) (CANDIDATO, nao investigado)'
WITH d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, pv.id AS id,
         'material ' || COALESCE(pm.tipo, '?') || ' ' || COALESCE(pm.numero::text, '?') || ': a cor do plano pertence a outro artigo do que o material' AS descricao
    FROM public.plan_tecido_variantes pv
    JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
    LEFT JOIN public.variantes_tecido vt ON vt.id = pv.variante_tecido_id
    LEFT JOIN public.tenants t ON t.id = COALESCE(pv.tenant_id, pm.tenant_id)
   WHERE pv.variante_tecido_id IS NOT NULL AND pm.artigo_id IS NOT NULL AND vt.artigo_id IS DISTINCT FROM pm.artigo_id
  UNION ALL
  SELECT COALESCE(t.nome, '(sem loja)'), pv.id, 'cor do plano sem material (nao deveria existir: FK em cascata)'
    FROM public.plan_tecido_variantes pv
    LEFT JOIN public.tenants t ON t.id = pv.tenant_id
   WHERE NOT EXISTS (SELECT 1 FROM public.plan_tecido_materiais pm WHERE pm.id = pv.material_id)
  UNION ALL
  SELECT COALESCE(t.nome, '(sem loja)'), pm.id, 'material do plano sem vaga/slot (nao deveria existir: FK em cascata)'
    FROM public.plan_tecido_materiais pm
    LEFT JOIN public.tenants t ON t.id = pm.tenant_id
   WHERE NOT EXISTS (SELECT 1 FROM public.plan_tecido_slots s WHERE s.id = pm.slot_id)
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, pv.id AS id,
         'material ' || COALESCE(pm.tipo, '?') || ' ' || COALESCE(pm.numero::text, '?') || ': a cor do plano pertence a outro artigo do que o material' AS descricao
    FROM public.plan_tecido_variantes pv
    JOIN public.plan_tecido_materiais pm ON pm.id = pv.material_id
    LEFT JOIN public.variantes_tecido vt ON vt.id = pv.variante_tecido_id
    LEFT JOIN public.tenants t ON t.id = COALESCE(pv.tenant_id, pm.tenant_id)
   WHERE pv.variante_tecido_id IS NOT NULL AND pm.artigo_id IS NOT NULL AND vt.artigo_id IS DISTINCT FROM pm.artigo_id
  UNION ALL
  SELECT COALESCE(t.nome, '(sem loja)'), pv.id, 'cor do plano sem material (nao deveria existir: FK em cascata)'
    FROM public.plan_tecido_variantes pv
    LEFT JOIN public.tenants t ON t.id = pv.tenant_id
   WHERE NOT EXISTS (SELECT 1 FROM public.plan_tecido_materiais pm WHERE pm.id = pv.material_id)
  UNION ALL
  SELECT COALESCE(t.nome, '(sem loja)'), pm.id, 'material do plano sem vaga/slot (nao deveria existir: FK em cascata)'
    FROM public.plan_tecido_materiais pm
    LEFT JOIN public.tenants t ON t.id = pm.tenant_id
   WHERE NOT EXISTS (SELECT 1 FROM public.plan_tecido_slots s WHERE s.id = pm.slot_id)
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo 'D6. estoque_tecido_baixas (LEDGER) de CAD cuja cor nao esta mais no CAD (CANDIDATO; a poda do proximo Salvar do CAD apaga a baixa - risco, nao limpeza)'
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
d AS (
  SELECT x.loja, b.id AS id,
         x.ref || ' / ' || x.produto || ': baixa de ' || trim_scale(b.quantidade) || ' (' || b.origem || ') de uma cor que nao esta mais no CAD [LEDGER: nunca limpar]' AS descricao
    FROM public.estoque_tecido_baixas b
    JOIN cadx x ON x.cad_id = b.cad_id
   WHERE NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes v JOIN public.cad_tecidos ct ON ct.id = v.cad_tecido_id
                      WHERE ct.cad_id = b.cad_id AND v.variante_tecido_id = b.variante_tecido_id)
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
d AS (
  SELECT x.loja, b.id AS id,
         x.ref || ' / ' || x.produto || ': baixa de ' || trim_scale(b.quantidade) || ' (' || b.origem || ') de uma cor que nao esta mais no CAD [LEDGER: nunca limpar]' AS descricao
    FROM public.estoque_tecido_baixas b
    JOIN cadx x ON x.cad_id = b.cad_id
   WHERE NOT EXISTS (SELECT 1 FROM public.cad_tecido_variantes v JOIN public.cad_tecidos ct ON ct.id = v.cad_tecido_id
                      WHERE ct.cad_id = b.cad_id AND v.variante_tecido_id = b.variante_tecido_id)
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo 'D7. modelo_tecido_oc_links (vinculo de OC) de tecido/cor que saiu da composicao (CANDIDATO, nao investigado)'
WITH d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, l.id AS id,
         COALESCE(m.ref, '-') || ' / ' || COALESCE(m.nome, '-') || ': vinculo de OC no ' || l.tipo || ' ' || l.numero || CASE WHEN tecido_ok THEN ' com cor que saiu do BOM' ELSE ' que nao esta mais na composicao' END AS descricao
    FROM (
      SELECT l0.*, EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = l0.modelo_id AND mt.tipo = l0.tipo AND mt.numero = l0.numero) AS tecido_ok
        FROM public.modelo_tecido_oc_links l0
    ) l
    JOIN public.modelos m ON m.id = l.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
   WHERE NOT l.tecido_ok
      OR (l.variante_tecido_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
             WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id))
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, l.id AS id,
         COALESCE(m.ref, '-') || ' / ' || COALESCE(m.nome, '-') || ': vinculo de OC no ' || l.tipo || ' ' || l.numero || CASE WHEN tecido_ok THEN ' com cor que saiu do BOM' ELSE ' que nao esta mais na composicao' END AS descricao
    FROM (
      SELECT l0.*, EXISTS (SELECT 1 FROM public.modelo_tecidos mt WHERE mt.modelo_id = l0.modelo_id AND mt.tipo = l0.tipo AND mt.numero = l0.numero) AS tecido_ok
        FROM public.modelo_tecido_oc_links l0
    ) l
    JOIN public.modelos m ON m.id = l.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
   WHERE NOT l.tecido_ok
      OR (l.variante_tecido_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
             WHERE mt.modelo_id = l.modelo_id AND mt.tipo = l.tipo AND mt.numero = l.numero AND mtv.variante_tecido_id = l.variante_tecido_id))
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo 'D8. modelo_variante_fotos de cor do tecido 1 que saiu do BOM (CANDIDATO, nao investigado)'
WITH d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, f.id AS id,
         COALESCE(m.ref, '-') || ' / ' || m.nome || ': foto de uma cor do tecido 1 que nao esta mais no BOM (a imagem em disco continua)' AS descricao
    FROM public.modelo_variante_fotos f
    JOIN public.modelos m ON m.id = f.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
   WHERE f.variante_tecido_id IS NOT NULL AND COALESCE(m.origem, 'interno') = 'interno'
     AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = f.modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = f.variante_tecido_id)
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH d AS (
  SELECT COALESCE(t.nome, '(sem loja)') AS loja, f.id AS id,
         COALESCE(m.ref, '-') || ' / ' || m.nome || ': foto de uma cor do tecido 1 que nao esta mais no BOM (a imagem em disco continua)' AS descricao
    FROM public.modelo_variante_fotos f
    JOIN public.modelos m ON m.id = f.modelo_id
    LEFT JOIN public.tenants t ON t.id = m.tenant_id
   WHERE f.variante_tecido_id IS NOT NULL AND COALESCE(m.origem, 'interno') = 'interno'
     AND NOT EXISTS (SELECT 1 FROM public.modelo_tecidos mt JOIN public.modelo_tecido_variantes mtv ON mtv.modelo_tecido_id = mt.id
                      WHERE mt.modelo_id = f.modelo_id AND mt.tipo = 'tecido' AND mt.numero = 1 AND mtv.variante_tecido_id = f.variante_tecido_id)
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo 'D9. RISCO INVERSO: CAD com grade na cor mas o produto SEM grade nessa cor (nao e orfao; e perda de dado do lado do produto)'
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
d AS (
  SELECT x.loja, cg.id AS id,
         x.ref || ' / ' || x.produto || ': o CAD tem grade na cor n' || cg.variante_numero || ' (' || COALESCE(cg.grade_total_planejada, 0) || ' pecas) mas o produto NAO tem grade nessa cor [risco: SKU/custo/insumo usam a grade do produto]' AS descricao
    FROM public.cad_grades cg
    JOIN cadx x ON x.cad_id = cg.cad_id
   WHERE x.origem = 'interno' AND COALESCE(cg.grade_total_planejada, 0) > 0
     AND NOT EXISTS (SELECT 1 FROM public.modelo_grades mg WHERE mg.modelo_id = x.modelo_id AND mg.variante_numero = cg.variante_numero)
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
d AS (
  SELECT x.loja, cg.id AS id,
         x.ref || ' / ' || x.produto || ': o CAD tem grade na cor n' || cg.variante_numero || ' (' || COALESCE(cg.grade_total_planejada, 0) || ' pecas) mas o produto NAO tem grade nessa cor [risco: SKU/custo/insumo usam a grade do produto]' AS descricao
    FROM public.cad_grades cg
    JOIN cadx x ON x.cad_id = cg.cad_id
   WHERE x.origem = 'interno' AND COALESCE(cg.grade_total_planejada, 0) > 0
     AND NOT EXISTS (SELECT 1 FROM public.modelo_grades mg WHERE mg.modelo_id = x.modelo_id AND mg.variante_numero = cg.variante_numero)
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo 'D10. cad_tecidos repetido no mesmo CAD (mesmo tipo e numero 2x; CANDIDATO, nao investigado)'
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
d AS (
  SELECT x.loja, ct.id AS id,
         x.ref || ' / ' || x.produto || ': ' || ct.tipo || ' ' || ct.numero || ' aparece ' || g.n || ' vezes no mesmo CAD' AS descricao
    FROM public.cad_tecidos ct
    JOIN (SELECT cad_id, tipo, numero, count(*) AS n FROM public.cad_tecidos GROUP BY cad_id, tipo, numero HAVING count(*) > 1) g
      ON g.cad_id = ct.cad_id AND g.tipo = ct.tipo AND g.numero = ct.numero
    JOIN cadx x ON x.cad_id = ct.cad_id
)
SELECT loja, count(*) AS linhas FROM d GROUP BY loja ORDER BY loja;
WITH cadx AS (
    SELECT c.id AS cad_id, c.modelo_id, m.tenant_id, COALESCE(t.nome, '(sem loja)') AS loja, m.ref, m.nome AS produto,
           COALESCE(m.origem, 'interno') AS origem, c.enviado_corte,
           (c.enviado_corte IS NOT FALSE) AS cortado,
           CASE c.enviado_corte WHEN TRUE THEN 'SIM' WHEN FALSE THEN 'nao' ELSE 'NULL' END AS cortado_txt
      FROM public.cad c
      JOIN public.modelos m ON m.id = c.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
  ),
d AS (
  SELECT x.loja, ct.id AS id,
         x.ref || ' / ' || x.produto || ': ' || ct.tipo || ' ' || ct.numero || ' aparece ' || g.n || ' vezes no mesmo CAD' AS descricao
    FROM public.cad_tecidos ct
    JOIN (SELECT cad_id, tipo, numero, count(*) AS n FROM public.cad_tecidos GROUP BY cad_id, tipo, numero HAVING count(*) > 1) g
      ON g.cad_id = ct.cad_id AND g.tipo = ct.tipo AND g.numero = ct.numero
    JOIN cadx x ON x.cad_id = ct.cad_id
)
SELECT loja, descricao, left(id::text, 8) AS id8 FROM (SELECT d.*, row_number() OVER (ORDER BY loja, descricao, id) AS rn FROM d) q WHERE rn <= 3 ORDER BY rn;

\echo '================================================================================'
\echo '== E. PROVA DE SO-LEITURA (nesta transacao: nenhuma tabela recebeu insert/update/delete)'
\echo '================================================================================'
SELECT current_setting('transaction_read_only') AS transaction_read_only,
       (SELECT count(*) FROM pg_stat_xact_user_tables WHERE n_tup_ins + n_tup_upd + n_tup_del > 0) AS tabelas_com_escrita_nesta_sessao;
SELECT relname AS tabela_com_escrita, n_tup_ins AS ins, n_tup_upd AS upd, n_tup_del AS del
  FROM pg_stat_xact_user_tables WHERE n_tup_ins + n_tup_upd + n_tup_del > 0 ORDER BY relname;
ROLLBACK;
\echo 'FIM. Nada foi alterado (transacao READ ONLY + ROLLBACK). Cole o resultado acima na conversa. Se apareceu ERROR acima, aquele bloco NAO rodou: cole os erros tambem.'
