-- e2_grade_passo0.sql - PASSO 0 SO-LEITURA da frente GRADE PA/PI <-> CARD EM MAO DUPLA (Deploy E, parte d; migrations 20261231999710 .. 20261231999760).
-- Rodar em PRODUCAO (e na copia local) ANTES da ida da 999710: uma vez dias antes, para levar os numeros ao dono, e DE NOVO logo antes da 999710, depois das partes (a) e (c) do Deploy E.
-- COMO RODAR (so SELECT; o cinto de seguranca e a sessao somente-leitura):
--   PGOPTIONS='-c default_transaction_read_only=on' psql -X -v ON_ERROR_STOP=1 -P pager=off -f supabase/consultas/e2_grade_passo0.sql
-- MOMENTO (opcional): sem a variavel e o Passo 0 de "dias antes" (comportamento de sempre). Logo antes da 999710 rode de novo com  -v momento=pre710 :
--   nesse momento as partes (a) e (c) do Deploy E JA TEM de ter entrado, entao funcao ainda em PRE_E (texto de producao de hoje) vira PARE. Gatilho trg_aac_e2_* ja existente com a E2 nao aplicada por inteiro e PARE em QUALQUER momento. So siga com o veredito "OK: todas no ANTES...".
--   Qualquer outro valor de momento da PARE.
-- As partes 1 e 2 NAO usam nenhuma funcao da E2 (so _pa_grade_variante, _grupo_eh_acessorio e _sku_variante_key, que ja existem): rodam ANTES da ida. As partes 3, 4 e 5 (lista) SO existem depois da 999760.
-- 6 resultados, cada um com a coluna "parte" (o 5 vem em dois: resumo e lista):
--   1 contagens   uma linha por contagem, colunas pa (Produto Acabado, cards de origem revenda) e pi (Produto Importado, cards de origem importado). Nota = o numero da Sondagem de 26/dez quando existe.
--                 Nenhuma contagem e PARE automatico (e foto do que o acerto vai encontrar): leve ao dono as de card x produto (30-35), OC x produto (40-45), item de OC invalido (53-60), Integracao (70-72),
--                 sem proporcao (80-82) e a 95 (card custo-fechado/lacrado cuja OC nao se aplicaria). Linhas 55-58 e 61 > 0: o acerto PULA esses itens (pula_oc_invalida) e o Reabrir lacre daquele item pode travar.
--   2 md5         o md5 vivo de cada funcao que a E2 redefine (25) ou cria (28), mais as 3 dependencias so conferidas (_pa_grade_variante, _split_maior_resto, _grupo_eh_acessorio): o ANTES e o DEPOIS de cada migration
--                 (cabecalhos das 999710..999760) e, onde as partes (a)/(c) do Deploy E trocam o texto ANTES da E2, o md5 de producao de HOJE (pre_deploy_e). Mais 2 funcoes que as guardas da 999720 exigem so EXISTIR
--                 (_e1_grade_gravar e _audit_acao: se faltar, PARE) e 1 linha dos gatilhos trg_aac_e2_* (algum ja existir sem a E2 aplicada por inteiro = PARE). A ultima linha e o VEREDITO (no texto da coluna "estado"):
--                   PARE...                     = md5 inesperado (OUTRO), funcao ausente, E2 pela metade, gatilho da E2 ja presente ou (momento=pre710) PRE_E: nada de ida, leve ao dono
--                   OK so ANTES das partes...   = producao de hoje; N funcoes ainda no texto de antes do Deploy E (estado PRE_E): normal ate a 999700 entrar; REPETIR logo antes da 999710 com -v momento=pre710
--                   OK: todas no ANTES...       = ponto de partida certo para a 999710 (as 28 novas ausentes)
--                   E2 JA APLICADA...           = copia local pronta (tudo no DEPOIS)
--   3 lista do acerto (resumo)  SELECT * FROM _e2_grade_acerto_lista() agrupado por acao e familia (so leitura; NUNCA o rodar). Copia 27/dez: acerta 32 (31 pa + 1 pi), pula_custo_fechado 1, pula_lacrado 1, pula_oc_invalida 1.
--   4 pulados     as linhas da lista com acao <> acerta (loja, REF, nome, estado, motivo, OC): isto vai ao dono ANTES do rodar('sim').
--   5 preco       (5a resumo e 5b lista) o que o acerto faria com o PRECO: para cada linha 'acerta', o modelos.preco_atacado/preco_venda gravado contra o que _pa_/_imp_recomputar_precos_modelo_core
--                 gravariam (a MESMA conta, em SELECT; nada e chamado que grave). O acerto roda sem login, entao a guarda de preco FECHADO nao barra: um preco fechado e defasado seria reescrito em silencio e o
--                 desfazer nao devolve preco. Linhas 22-24 > 0 = decisao do dono ANTES do rodar('sim'); a 5b lista REF + preco atual + preco esperado + motivo (ate 50, os de canal fechado primeiro). Linha 27 = PI/PA cujo item da OC e o produto ficam em lados diferentes do zero em qtd_total: o custo do PI usa qtd_total, entao o preco e imprevisivel e entra por cautela (motivo 'qtd_total passa pelo zero' na 5b). A linha 1 do resumo
--                 confere que as 4 funcoes da conta tem o texto da copia local (se nao, a conta da parte 5 pode estar velha: releia as funcoes em producao). Linhas 30-32 sao so informativas.
-- Depois da 999760 as partes 3, 4 e 5 mostram a lista de verdade; antes dela mostram "AUSENTE" (e a parte 1 ja da o retrato do que a lista vai encontrar).
-- Regra do projeto: banco de producao so pelo kit; URL em ~/.sistrama/producao-db-url (nunca /tmp/dburl.txt).

-- momento: sem -v momento=... vale 'padrao'
\if :{?momento}
\else
\set momento padrao
\endif

WITH
-- ===== relacoes de base (as 2 familias lado a lado) =====
prod AS (
  SELECT 'pa'::text AS fam, p.id AS pid, p.tenant_id, p.modelo_id, p.grupo_id, p.grade_proporcao AS prop, p.qtd_total FROM public.produtos_acabados p
  UNION ALL
  SELECT 'pi'::text, p.id, p.tenant_id, p.modelo_id, p.grupo_id, p.grade_proporcao, p.qtd_total FROM public.produtos_importados p),
pvar AS (
  SELECT 'pa'::text AS fam, v.produto_acabado_id AS pid, v.ordem, v.cor_id, v.cor_apelido_id, v.qtd, v.distribuicao FROM public.produto_acabado_variantes v
  UNION ALL
  SELECT 'pi'::text, v.produto_importado_id, v.ordem, v.cor_id, v.cor_apelido_id, v.qtd, v.distribuicao FROM public.produto_importado_variantes v),
item AS (
  SELECT 'pa'::text AS fam, i.id AS iid, i.tenant_id, i.produto_acabado_id AS pid, i.grupo_id, i.grade_proporcao AS prop, i.grade_detalhe, i.variantes, i.qtd_total, i.status, i.created_at FROM public.ocs_p_acabado_itens i
  UNION ALL
  SELECT 'pi'::text, i.id, i.tenant_id, i.produto_importado_id, i.grupo_id, i.grade_proporcao, i.grade_detalhe, i.variantes, i.qtd_total, i.status, i.created_at FROM public.ocs_importado_itens i),
-- ===== produto: proporcao canonica, acessorio, soma das cores =====
pp0 AS (
  SELECT p.fam, p.pid, p.tenant_id, p.modelo_id, p.grupo_id, p.qtd_total, pc.propc,
         coalesce(public._grupo_eh_acessorio(p.grupo_id), false) AS acess,
         (SELECT coalesce(sum(v.qtd), 0) FROM pvar v WHERE v.fam = p.fam AND v.pid = p.pid) AS soma_cores,
         EXISTS (SELECT 1 FROM pvar v WHERE v.fam = p.fam AND v.pid = p.pid AND v.qtd > 0) AS tem_pecas,
         EXISTS (SELECT 1 FROM pvar v WHERE v.fam = p.fam AND v.pid = p.pid AND v.distribuicao IS NOT NULL AND v.distribuicao NOT IN ('{}'::jsonb, '[]'::jsonb, 'null'::jsonb)) AS dist_uso,
         EXISTS (SELECT 1 FROM pvar v WHERE v.fam = p.fam AND v.pid = p.pid AND v.ordem < 1) AS ordem_menor1,
         EXISTS (SELECT 1 FROM pvar v WHERE v.fam = p.fam AND v.pid = p.pid AND v.ordem < 1 AND v.qtd > 0) AS ordem_menor1_pecas
    FROM prod p
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN (ce.value #>> '{}')::numeric WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN btrim(ce.value #>> '{}', E' \t\r\n')::numeric ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(p.prop) = 'object' THEN p.prop ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS propc) pc),
-- ===== grade do produto, cor a cor (a mesma conta da Sondagem: proporcao x quantidade por cor) =====
prodl AS (
  SELECT v.fam, v.pid, v.ordem, c.g
    FROM pvar v JOIN pp0 p ON p.fam = v.fam AND p.pid = v.pid
   CROSS JOIN LATERAL (SELECT CASE WHEN p.acess OR p.propc <> '{}'::jsonb THEN public._pa_grade_variante(p.grupo_id, p.propc, v.qtd) END AS raw) r
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(r.raw) = 'object' THEN r.raw ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS g) c
   WHERE v.qtd > 0 AND c.g <> '{}'::jsonb),
-- ===== grade do card, cor a cor (modelo_grades) =====
cardl AS (
  SELECT mg.modelo_id, mg.variante_numero AS vn, c.g
    FROM public.modelo_grades mg
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(mg.grades) = 'object' THEN mg.grades ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS g) c
   WHERE c.g <> '{}'::jsonb),
-- ===== item de OC: proporcao, lista de cores (so array) =====
itn AS (
  SELECT i.fam, i.iid, i.pid, i.status, i.created_at, i.grade_detalhe, i.qtd_total AS iqtd, i.grupo_id AS igrupo,
         p.grupo_id AS pgrupo, p.tenant_id AS ptenant, p.modelo_id AS pmodelo, p.propc AS ppropc, p.qtd_total AS pqtd,
         ic.propc AS ipropc, vv.var_arr
    FROM item i JOIN pp0 p ON p.fam = i.fam AND p.pid = i.pid
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN (ce.value #>> '{}')::numeric WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN btrim(ce.value #>> '{}', E' \t\r\n')::numeric ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(i.prop) = 'object' THEN i.prop ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS propc) ic
   CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(i.variantes) = 'array' THEN i.variantes ELSE '[]'::jsonb END AS var_arr) vv),
-- ===== pedida do item, cor a cor (le grade_detalhe sem nunca estourar; a esperada vem da proporcao do PRODUTO) =====
pedl AS (
  SELECT t.iid, CASE WHEN o.key ~ '^[0-9]{1,9}$' THEN o.key::integer END AS ordem, c.g, s.soma, e.esp
    FROM itn t
   CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(t.grade_detalhe) = 'object' THEN t.grade_detalhe ELSE '{}'::jsonb END) o
   CROSS JOIN LATERAL (SELECT coalesce(jsonb_object_agg(k.key, CASE WHEN (k.value ->> 'pedida') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN (k.value ->> 'pedida')::numeric ELSE 0 END), '{}'::jsonb) AS raw
                         FROM jsonb_each(CASE WHEN jsonb_typeof(o.value) = 'object' THEN o.value ELSE '{}'::jsonb END) k) r
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(r.raw) = 'object' THEN r.raw ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS g) c
   CROSS JOIN LATERAL (SELECT coalesce(sum((x.value #>> '{}')::numeric), 0) AS soma FROM jsonb_each(c.g) x) s
   CROSS JOIN LATERAL (SELECT CASE WHEN s.soma > 0 AND s.soma <= 2147483647 THEN public._pa_grade_variante(t.pgrupo, t.ipropc, s.soma::integer) END AS raw2) r2
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(r2.raw2) = 'object' THEN r2.raw2 ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS esp) e
   WHERE o.key ~ '^[0-9]{1,9}$'),
-- ===== flags por item =====
itf AS (
  SELECT t.fam, t.iid, t.pid, t.pmodelo, t.status, t.created_at,
         (t.igrupo IS NOT NULL AND t.igrupo IS DISTINCT FROM t.pgrupo) AS grupo_dif,
         (jsonb_array_length(t.var_arr) = 0) AS sem_cor,
         (t.igrupo IS NULL) AS grupo_nulo,
         f.uuid_ruim, f.ordem_ruim, f.ped_mal, f.cor_outra_loja, f.cor_sem_var,
         (f.fora_prop_bruto AND NOT (coalesce(t.igrupo IS NOT NULL AND t.igrupo IS DISTINCT FROM t.pgrupo, false) OR jsonb_array_length(t.var_arr) = 0
                                     OR f.uuid_ruim OR f.ordem_ruim OR f.ped_mal OR f.cor_outra_loja OR f.cor_sem_var OR t.iqtd::numeric IS DISTINCT FROM f.soma_pedida)) AS fora_prop,
         (NOT f.ped_mal AND t.iqtd::numeric IS DISTINCT FROM f.soma_pedida) AS total_dif,
         (t.iqtd IS DISTINCT FROM t.pqtd) AS qtd_dif,
         (t.ipropc IS DISTINCT FROM t.ppropc) AS prop_dif,
         (im.img_it IS NULL OR im.img_it IS DISTINCT FROM im.img_p) AS cor_dif,
         (t.ipropc IS DISTINCT FROM t.ppropc OR t.iqtd IS DISTINCT FROM t.pqtd OR im.img_it IS NULL OR im.img_it IS DISTINCT FROM im.img_p) AS oc_dif,
         EXISTS (SELECT 1 FROM public.integracao_produtos ip WHERE ip.modelo_id = t.pmodelo AND ip.tenant_id = t.ptenant AND ip.estado IN ('integravel', 'integrado')) AS integ_flag,
         CASE WHEN NOT (f.uuid_ruim OR f.ordem_ruim) THEN
              EXISTS (SELECT 1 FROM public.integracao_produtos ip
                       WHERE ip.modelo_id = t.pmodelo AND ip.tenant_id = t.ptenant AND ip.estado IN ('integravel', 'integrado') AND ip.variantes_chaves IS NOT NULL
                         AND ARRAY(SELECT DISTINCT public._sku_variante_key(nullif(e ->> 'cor_id', '')::uuid, nullif(e ->> 'cor_apelido_id', '')::uuid)
                                     FROM jsonb_array_elements(t.var_arr) e ORDER BY 1) IS DISTINCT FROM ip.variantes_chaves) END AS integ_dif
    FROM itn t
   CROSS JOIN LATERAL (SELECT
       EXISTS (SELECT 1 FROM jsonb_array_elements(t.var_arr) e WHERE nullif(e ->> 'cor_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR nullif(e ->> 'cor_apelido_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') AS uuid_ruim,
       EXISTS (SELECT 1 FROM jsonb_array_elements(t.var_arr) e WHERE jsonb_typeof(e) <> 'object' OR coalesce(e ->> 'ordem', '') !~ '^[0-9]{1,9}$') AS ordem_ruim,
       NOT (jsonb_typeof(coalesce(t.grade_detalhe, '{}'::jsonb)) = 'object' AND NOT EXISTS (
              SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(t.grade_detalhe) = 'object' THEN t.grade_detalhe ELSE '{}'::jsonb END) o
               WHERE jsonb_typeof(o.value) <> 'object'
                  OR EXISTS (SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(o.value) = 'object' THEN o.value ELSE '{}'::jsonb END) k
                              WHERE coalesce(k.value ->> 'pedida', '') !~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$'  AND coalesce(k.value ->> 'pedida', '') <> ''))) AS ped_mal,
       EXISTS (SELECT 1 FROM jsonb_array_elements(t.var_arr) e
                WHERE (CASE WHEN nullif(e ->> 'cor_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN NOT EXISTS (SELECT 1 FROM public.cores c WHERE c.id = (e ->> 'cor_id')::uuid AND c.tenant_id = t.ptenant) ELSE false END)
                   OR (CASE WHEN nullif(e ->> 'cor_apelido_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN NOT EXISTS (SELECT 1 FROM public.cores_apelido ap WHERE ap.id = (e ->> 'cor_apelido_id')::uuid AND ap.tenant_id = t.ptenant) ELSE false END)) AS cor_outra_loja,
       coalesce((SELECT sum(l.soma) FROM pedl l WHERE l.iid = t.iid), 0) AS soma_pedida,
       EXISTS (SELECT 1 FROM pedl l WHERE l.iid = t.iid AND l.esp IS NOT NULL AND l.g IS DISTINCT FROM l.esp) AS fora_prop_bruto,
       EXISTS (SELECT 1 FROM pedl l WHERE l.iid = t.iid AND l.soma > 0
                AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(t.var_arr) e WHERE CASE WHEN coalesce(e ->> 'ordem', '') ~ '^[0-9]{1,9}$' THEN (e ->> 'ordem')::integer END = l.ordem)) AS cor_sem_var) f
   CROSS JOIN LATERAL (SELECT
       CASE WHEN f.uuid_ruim OR f.ordem_ruim OR f.ped_mal THEN NULL ELSE
         (SELECT coalesce(jsonb_agg(jsonb_build_array((e ->> 'ordem')::integer, lower(nullif(e ->> 'cor_id', '')), lower(nullif(e ->> 'cor_apelido_id', '')),
                    (SELECT coalesce(sum(CASE WHEN (k.value ->> 'pedida') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN (k.value ->> 'pedida')::numeric ELSE 0 END), 0)
                       FROM jsonb_each(CASE WHEN jsonb_typeof(t.grade_detalhe -> (e ->> 'ordem')) = 'object' THEN t.grade_detalhe -> (e ->> 'ordem') ELSE '{}'::jsonb END) k))
                    ORDER BY (e ->> 'ordem')::integer), '[]'::jsonb)
            FROM jsonb_array_elements(t.var_arr) e) END AS img_it,
       (SELECT coalesce(jsonb_agg(jsonb_build_array(v.ordem, lower(v.cor_id::text), lower(v.cor_apelido_id::text), v.qtd::numeric) ORDER BY v.ordem), '[]'::jsonb)
          FROM pvar v WHERE v.fam = t.fam AND v.pid = t.pid) AS img_p) im),
-- ===== o item que manda no produto (o recebido primeiro, depois o mais novo: a mesma regra de _grade_comprado_dono) =====
dono AS (
  SELECT DISTINCT ON (x.fam, x.pid) x.* FROM itf x ORDER BY x.fam, x.pid, (x.status = 'recebido') DESC, x.created_at DESC, x.iid),
-- ===== linhas do card contra a proporcao do produto =====
cardx AS (
  SELECT p.fam, p.pid, l.vn, (l.g IS DISTINCT FROM c.esp) AS fora
    FROM pp0 p JOIN cardl l ON l.modelo_id = p.modelo_id
   CROSS JOIN LATERAL (SELECT coalesce(sum((e.value #>> '{}')::numeric), 0) AS soma FROM jsonb_each(l.g) e) s
   CROSS JOIN LATERAL (SELECT CASE WHEN s.soma > 0 AND s.soma <= 2147483647 THEN public._pa_grade_variante(p.grupo_id, p.propc, s.soma::integer) END AS raw) r
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(r.raw) = 'object' THEN r.raw ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS esp) c),
-- ===== 1 linha por produto, com tudo que as contagens precisam =====
pp AS (
  SELECT p.fam, p.pid, p.modelo_id, (p.modelo_id IS NOT NULL) AS tem_card, p.acess, p.tem_pecas, p.dist_uso, p.ordem_menor1, p.ordem_menor1_pecas,
         (p.soma_cores IS DISTINCT FROM coalesce(p.qtd_total, 0)) AS soma_dif,
         (NOT p.acess AND p.propc = '{}'::jsonb AND p.tem_pecas) AS sem_prop,
         (p.modelo_id IS NOT NULL AND coalesce((SELECT jsonb_object_agg(l.vn::text, l.g) FROM cardl l WHERE l.modelo_id = p.modelo_id), '{}'::jsonb)
              IS DISTINCT FROM coalesce((SELECT jsonb_object_agg(l.ordem::text, l.g) FROM prodl l WHERE l.fam = p.fam AND l.pid = p.pid), '{}'::jsonb)) AS card_dif,
         coalesce(m.custo_fechado_em IS NOT NULL, false) AS fechado,
         coalesce(m.lacrado, false) AS lacrado,
         (p.modelo_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.cad c JOIN public.controle_qualidade q ON q.cad_id = c.id WHERE c.modelo_id = p.modelo_id AND q.status = 'confirmado')) AS cq_conf,
         (d.iid IS NOT NULL) AS tem_item,
         EXISTS (SELECT 1 FROM itf x WHERE x.fam = p.fam AND x.pid = p.pid AND x.status = 'recebido') AS item_recebido,
         EXISTS (SELECT 1 FROM itf x WHERE x.fam = p.fam AND x.pid = p.pid AND x.status = 'encomendado') AS item_encomendado,
         coalesce(d.oc_dif, false) AS oc_dif, coalesce(d.qtd_dif, false) AS oc_qtd_dif, coalesce(d.prop_dif, false) AS oc_prop_dif, coalesce(d.cor_dif, false) AS oc_cor_dif,
         coalesce(d.integ_flag, false) AS integ, coalesce(d.integ_dif, false) AS integ_dif,
         coalesce(d.grupo_dif OR d.sem_cor OR d.uuid_ruim OR d.ordem_ruim OR d.ped_mal OR d.cor_outra_loja OR d.cor_sem_var OR d.total_dif, false) AS oc_invalida,
         coalesce(d.fora_prop, false) AS oc_fora_prop,
         (SELECT count(*) FROM cardx x WHERE x.fam = p.fam AND x.pid = p.pid AND x.fora) AS linhas_fora
    FROM pp0 p
    LEFT JOIN public.modelos m ON m.id = p.modelo_id
    LEFT JOIN dono d ON d.fam = p.fam AND d.pid = p.pid),
-- ===== cards (modelos) e a Explosao =====
cgl AS (
  SELECT g.cad_id, (a.g IS NOT DISTINCT FROM b.g) AS igual
    FROM public.cad_grades g
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(g.grades_reais) = 'object' THEN g.grades_reais ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS g) a
   CROSS JOIN LATERAL (SELECT (SELECT coalesce(jsonb_object_agg(x.k, x.n), '{}'::jsonb) FROM (SELECT ce.key AS k, CASE jsonb_typeof(ce.value) WHEN 'number' THEN greatest(round((ce.value #>> '{}')::numeric), 0) WHEN 'string' THEN (CASE WHEN btrim(ce.value #>> '{}', E' \t\r\n') ~ '^\s*[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)\s*$' THEN greatest(round(btrim(ce.value #>> '{}', E' \t\r\n')::numeric), 0) ELSE 0 END) ELSE 0 END AS n FROM jsonb_each(CASE WHEN jsonb_typeof(g.grades_planejadas) = 'object' THEN g.grades_planejadas ELSE '{}'::jsonb END) ce) x WHERE x.n > 0) AS g) b),
cd AS (
  SELECT m.id AS mid, CASE m.origem WHEN 'revenda' THEN 'pa' WHEN 'importado' THEN 'pi' ELSE 'interno' END AS fam,
         (m.origem IN ('revenda', 'importado')) AS comprado,
         coalesce(m.enviado_cad, false) AS enviado_cad,
         (m.ordem_criacao_enviada_at IS NOT NULL AND m.ordem_criacao_enviada_at = m.created_at) AS ordem_igual_criado,
         EXISTS (SELECT 1 FROM public.produtos_acabados x WHERE x.modelo_id = m.id) AS tem_pa,
         EXISTS (SELECT 1 FROM public.produtos_importados x WHERE x.modelo_id = m.id) AS tem_pi,
         EXISTS (SELECT 1 FROM itf x WHERE x.pmodelo = m.id AND x.status = 'recebido') AS recebido,
         EXISTS (SELECT 1 FROM public.cad c JOIN public.controle_qualidade q ON q.cad_id = c.id WHERE c.modelo_id = m.id AND q.status = 'confirmado') AS cq_conf,
         EXISTS (SELECT 1 FROM public.cad c WHERE c.modelo_id = m.id AND coalesce(c.enviado_corte, false)) AS enviado_corte,
         (EXISTS (SELECT 1 FROM public.cad c JOIN cgl l ON l.cad_id = c.id WHERE c.modelo_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM public.cad c JOIN cgl l ON l.cad_id = c.id WHERE c.modelo_id = m.id AND NOT l.igual)) AS real_igual_plan
    FROM public.modelos m)
SELECT '1 contagens' AS parte, o AS n, contagem, pa, pi, nota FROM (
  SELECT 10 AS o, 'produtos' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (true)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (true)) AS pi, 'Sondagem: 327 / 9' AS nota FROM pp
UNION ALL
  SELECT 11 AS o, 'produtos com card' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_card)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_card)) AS pi, 'Sondagem: 312 / 8' AS nota FROM pp
UNION ALL
  SELECT 12 AS o, 'produtos SEM card' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (NOT tem_card)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (NOT tem_card)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 13 AS o, 'produtos com OC (item encomendado ou recebido)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item)) AS pi, 'Sondagem: 140 / 6 (so os COM card; aqui entram tambem os da linha 19)' AS nota FROM pp
UNION ALL
  SELECT 14 AS o, 'produtos SEM OC' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (NOT tem_item)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (NOT tem_item)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 15 AS o, 'produtos com item de OC encomendado (OC aberta)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (item_encomendado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (item_encomendado)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 16 AS o, 'produtos com item de OC recebido' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (item_recebido)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (item_recebido)) AS pi, 'Sondagem: 64 / 2' AS nota FROM pp
UNION ALL
  SELECT 17 AS o, 'produtos em estado real (recebido ou CQ confirmado)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_card AND (item_recebido OR cq_conf))) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_card AND (item_recebido OR cq_conf))) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 18 AS o, 'produtos em real SEM nenhuma OC (CQ confirmado sem item)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_card AND cq_conf AND NOT tem_item)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_card AND cq_conf AND NOT tem_item)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 19 AS o, 'produtos com OC e SEM card' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND NOT tem_card)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND NOT tem_card)) AS pi, 'o pedido ficaria sem card: lista do dono' AS nota FROM pp
UNION ALL
  SELECT 20 AS o, 'produtos com card lacrado' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (lacrado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (lacrado)) AS pi, 'Sondagem: 5 / 3' AS nota FROM pp
UNION ALL
  SELECT 21 AS o, '  lacrado com OC aberta (item encomendado)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (lacrado AND item_encomendado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (lacrado AND item_encomendado)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 22 AS o, 'produtos com custo fechado' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (fechado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (fechado)) AS pi, 'Sondagem: 82 / 0' AS nota FROM pp
UNION ALL
  SELECT 23 AS o, '  custo fechado com OC aberta (item encomendado)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (fechado AND item_encomendado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (fechado AND item_encomendado)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 24 AS o, '  custo fechado com OC so recebida' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (fechado AND item_recebido AND NOT item_encomendado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (fechado AND item_recebido AND NOT item_encomendado)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 25 AS o, '  custo fechado SEM OC' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (fechado AND NOT tem_item)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (fechado AND NOT tem_item)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 30 AS o, 'card DIFERENTE do produto' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (card_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (card_dif)) AS pi, 'Sondagem: 29 / 0' AS nota FROM pp
UNION ALL
  SELECT 31 AS o, '  card diferente, com OC' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (card_dif AND tem_item)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (card_dif AND tem_item)) AS pi, 'Sondagem: 23 com OC' AS nota FROM pp
UNION ALL
  SELECT 32 AS o, '  card diferente, ja recebido' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (card_dif AND item_recebido)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (card_dif AND item_recebido)) AS pi, 'Sondagem: 14 ja recebidos' AS nota FROM pp
UNION ALL
  SELECT 33 AS o, '  card diferente, com custo fechado' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (card_dif AND fechado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (card_dif AND fechado)) AS pi, 'Sondagem: 1 com custo fechado' AS nota FROM pp
UNION ALL
  SELECT 34 AS o, '  card diferente, lacrado' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (card_dif AND lacrado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (card_dif AND lacrado)) AS pi, 'Sondagem: 0 lacrados' AS nota FROM pp
UNION ALL
  SELECT 35 AS o, '  card diferente, SEM OC' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (card_dif AND NOT tem_item)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (card_dif AND NOT tem_item)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 40 AS o, 'OC DIFERENTE do produto (quantidade, proporcao ou cor)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND oc_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND oc_dif)) AS pi, 'lista do acerto (oc_difere): 5 / 1' AS nota FROM pp
UNION ALL
  SELECT 41 AS o, '  OC diferente na quantidade' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND oc_qtd_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND oc_qtd_dif)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 42 AS o, '  OC diferente na proporcao' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND oc_prop_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND oc_prop_dif)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 43 AS o, '  OC diferente nas cores (ordem, cor, apelido ou quantidade por cor)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND oc_cor_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND oc_cor_dif)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 44 AS o, '  OC diferente, item recebido' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND oc_dif AND item_recebido)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND oc_dif AND item_recebido)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 45 AS o, 'o que o acerto avalia: card OU OC diferente do produto' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (card_dif OR (tem_item AND oc_dif))) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (card_dif OR (tem_item AND oc_dif))) AS pi, 'lista do acerto: 35 linhas = 32 acerta + 3 pulam' AS nota FROM pp
UNION ALL
  SELECT 50 AS o, 'itens de OC com produto' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (true)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (true)) AS pi, '' AS nota FROM itf
UNION ALL
  SELECT 51 AS o, '  itens ENCOMENDADOS' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (status = 'encomendado')) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (status = 'encomendado')) AS pi, 'Sondagem: 78 / 5' AS nota FROM itf
UNION ALL
  SELECT 52 AS o, '  itens RECEBIDOS' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (status = 'recebido')) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (status = 'recebido')) AS pi, 'Sondagem: 64 / 2' AS nota FROM itf
UNION ALL
  SELECT 53 AS o, 'itens com grupo DIFERENTE do produto (grupo preenchido)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (grupo_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (grupo_dif)) AS pi, '' AS nota FROM itf
UNION ALL
  SELECT 53.1 AS o, 'itens com grupo NULO (tolerado: vale o grupo do produto)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (grupo_nulo)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (grupo_nulo)) AS pi, 'o "1 / 142" do ledger (T4-c1) e ESTE grupo nulo; grupo diferente de verdade = 0' AS nota FROM itf
UNION ALL
  SELECT 53.2 AS o, 'itens com grupo diferente OU nulo (o IS DISTINCT FROM do ledger)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (grupo_dif OR grupo_nulo)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (grupo_dif OR grupo_nulo)) AS pi, '' AS nota FROM itf
UNION ALL
  SELECT 54 AS o, 'itens SEM nenhuma cor' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (sem_cor)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (sem_cor)) AS pi, 'o item de 0 pecas (encomendado, vazio) e o recebido sem variantes (vira pula_oc_invalida/sem_cores)' AS nota FROM itf
UNION ALL
  SELECT 55 AS o, 'itens com cor_id/cor_apelido_id fora do formato uuid' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (uuid_ruim)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (uuid_ruim)) AS pi, 'ledger T4-m1b: 0' AS nota FROM itf
UNION ALL
  SELECT 56 AS o, 'itens com "ordem" de cor invalida' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (ordem_ruim)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (ordem_ruim)) AS pi, '' AS nota FROM itf
UNION ALL
  SELECT 57 AS o, 'itens com pedida MALFORMADA (daria 22P02)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (ped_mal)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (ped_mal)) AS pi, 'ledger T4-m1: 0 (se > 0: trava o Reabrir lacre daquele item; o acerto pula como pula_oc_invalida)' AS nota FROM itf
UNION ALL
  SELECT 58 AS o, 'itens com cor/apelido de OUTRA loja' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (cor_outra_loja)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (cor_outra_loja)) AS pi, '' AS nota FROM itf
UNION ALL
  SELECT 59 AS o, 'itens com qtd_total DIFERENTE da soma da pedida' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (total_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (total_dif)) AS pi, '' AS nota FROM itf
UNION ALL
  SELECT 59.5 AS o, 'itens com linha de pedida SEM a cor correspondente em variantes' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (cor_sem_var)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (cor_sem_var)) AS pi, '' AS nota FROM itf
UNION ALL
  SELECT 60 AS o, 'itens FORA da proporcao do produto (so item valido: os invalidos ja estao nas linhas acima)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (fora_prop)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (fora_prop)) AS pi, 'Sondagem: 0 / 0' AS nota FROM itf
UNION ALL
  SELECT 70 AS o, 'produtos integravel/integrado com item de OC (encomendado ou recebido)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND integ)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND integ)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 71 AS o, '  ... com as cores do item DIFERENTES das chaves da Integracao' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND integ AND integ_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND integ AND integ_dif)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 72 AS o, '  ... com as cores do item DIFERENTES das cores do produto' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_item AND integ AND oc_cor_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_item AND integ AND oc_cor_dif)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 80 AS o, 'produto nao-acessorio SEM proporcao e COM pecas' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (sem_prop)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (sem_prop)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 81 AS o, '  ... com card' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (sem_prop AND tem_card)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (sem_prop AND tem_card)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 82 AS o, '  ... sem card' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (sem_prop AND NOT tem_card)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (sem_prop AND NOT tem_card)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 83 AS o, 'produtos com card com alguma LINHA do card fora da proporcao do produto' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_card AND linhas_fora > 0)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_card AND linhas_fora > 0)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 90 AS o, 'soma das cores DIFERENTE de qtd_total' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (soma_dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (soma_dif)) AS pi, 'Sondagem: 0 / 0' AS nota FROM pp
UNION ALL
  SELECT 91 AS o, 'distribuicao por loja EM USO nas variantes' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dist_uso)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dist_uso)) AS pi, 'Sondagem: 0 / 0' AS nota FROM pp
UNION ALL
  SELECT 92 AS o, 'produtos com card e variante de ordem < 1 (o Exportar recusaria)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_card AND ordem_menor1)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_card AND ordem_menor1)) AS pi, 'so PA e exportado por exportar_salvar_grades' AS nota FROM pp
UNION ALL
  SELECT 93 AS o, '  ... com pecas (qtd > 0) na variante de ordem < 1' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (tem_card AND ordem_menor1_pecas)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (tem_card AND ordem_menor1_pecas)) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 95 AS o, 'cards custo-fechado ou lacrados cuja OC NAO se aplicaria (item invalido, fora da proporcao ou cor x Integracao)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND ((fechado OR lacrado) AND tem_item AND (oc_invalida OR oc_fora_prop OR integ_dif))) AS pa, count(*) FILTER (WHERE fam = 'pi' AND ((fechado OR lacrado) AND tem_item AND (oc_invalida OR oc_fora_prop OR integ_dif))) AS pi, '' AS nota FROM pp
UNION ALL
  SELECT 61, 'itens de OC SEM produto (produto_*_id nulo)', count(*) FILTER (WHERE fam = 'pa'), count(*) FILTER (WHERE fam = 'pi'), 'ledger: 0' FROM item WHERE pid IS NULL
UNION ALL
  SELECT 84, 'LINHAS do card fora da proporcao do produto', coalesce(sum(linhas_fora) FILTER (WHERE fam = 'pa'), 0), coalesce(sum(linhas_fora) FILTER (WHERE fam = 'pi'), 0), 'Sondagem: 1' FROM pp
UNION ALL
  SELECT 100, 'cards COMPRADOS (origem revenda = PA, importado = PI)', count(*) FILTER (WHERE fam = 'pa' AND (comprado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado)) AS pi, '' AS nota FROM cd
UNION ALL
  SELECT 101, '  card comprado SEM produto', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND NOT tem_pa AND NOT tem_pi)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND NOT tem_pa AND NOT tem_pi)) AS pi, 'Sondagem: 1 (e um card importado = coluna pi)' AS nota FROM cd
UNION ALL
  SELECT 102, '  card comprado com produto da OUTRA familia', count(*) FILTER (WHERE fam = 'pa' AND ((fam = 'pa' AND tem_pi AND NOT tem_pa) OR (fam = 'pi' AND tem_pa AND NOT tem_pi))) AS pa, count(*) FILTER (WHERE fam = 'pi' AND ((fam = 'pa' AND tem_pi AND NOT tem_pa) OR (fam = 'pi' AND tem_pa AND NOT tem_pi))) AS pi, '' AS nota FROM cd
UNION ALL
  SELECT 103, 'cards comprados enviados a Explosao (enviado_cad)', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND enviado_cad)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND enviado_cad)) AS pi, 'Sondagem: 93 enviados' AS nota FROM cd
UNION ALL
  SELECT 104, '  ... SEM recebimento (nenhum item recebido)', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND enviado_cad AND NOT recebido)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND enviado_cad AND NOT recebido)) AS pi, 'E-d4: 85 cards, todos real = planejada' AS nota FROM cd
UNION ALL
  SELECT 105, '  ... sem recebimento e com real = planejada', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND enviado_cad AND NOT recebido AND real_igual_plan)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND enviado_cad AND NOT recebido AND real_igual_plan)) AS pi, 'Sondagem: 85' AS nota FROM cd
UNION ALL
  SELECT 106, '  ... sem recebimento e com CQ confirmado', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND enviado_cad AND NOT recebido AND cq_conf)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND enviado_cad AND NOT recebido AND cq_conf)) AS pi, '' AS nota FROM cd
UNION ALL
  SELECT 107, 'cards comprados "Enviado para PCP" (cad.enviado_corte)', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND enviado_corte)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND enviado_corte)) AS pi, '' AS nota FROM cd
UNION ALL
  SELECT 108, '  ... SEM recebimento (o caso P2)', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND enviado_corte AND NOT recebido)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND enviado_corte AND NOT recebido)) AS pi, '' AS nota FROM cd
UNION ALL
  SELECT 109, 'cards comprados com ordem_criacao_enviada_at = created_at', count(*) FILTER (WHERE fam = 'pa' AND (comprado AND ordem_igual_criado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (comprado AND ordem_igual_criado)) AS pi, '' AS nota FROM cd
UNION ALL
  SELECT 109.5, 'cards INTERNOS com ordem_criacao_enviada_at = created_at (so informativo; fora da E2)', count(*) FILTER (WHERE fam = 'interno' AND ordem_igual_criado), NULL::bigint, 'um numero so (coluna pa)' FROM cd
UNION ALL
  SELECT 102.5, 'cards com PA E PI ao mesmo tempo (viola um produto por card; total, nao por familia)', count(*) FILTER (WHERE tem_pa AND tem_pi), NULL::bigint, 'um numero so (coluna pa)' FROM cd
UNION ALL
  SELECT 110, 'vagas do Plan. Tecido ligadas a card comprado', count(*) FILTER (WHERE m.origem = 'revenda'), count(*) FILTER (WHERE m.origem = 'importado'), 'Sondagem: 0' FROM public.plan_tecido_slots s JOIN public.modelos m ON m.id = s.modelo_id
) q ORDER BY o;

WITH esperado(mig, sig, tipo, md5_antes, md5_depois, md5_pre_e) AS (VALUES
    ('710', '_grade_comprado_produto_do_card(uuid)', 'nova', NULL, 'fb670e69d4b8a7079b936f185d25486a', NULL),
    ('710', '_grade_comprado_dono(text,uuid)', 'nova', NULL, '03b53cc325a82bf94da070af5671e03c', NULL),
    ('710', '_grade_comprado_canon(jsonb)', 'nova', NULL, 'b1c2a7b7b49f1c7a941891ac90952ecf', NULL),
    ('710', '_grade_comprado_prop_canon(jsonb)', 'nova', NULL, '838f25850400f0ea7c4d94a02ff1abf2', NULL),
    ('710', '_grade_comprado_confere(uuid,jsonb,jsonb)', 'nova', NULL, 'cba41b826c1d5519f3c86dcfe2c94ecc', NULL),
    ('710', '_grade_comprado_linhas_do_produto(text,uuid)', 'nova', NULL, '37ca44a6ed631d7598e4f21dfca7d119', NULL),
    ('710', '_grade_comprado_travar(uuid[],text,uuid[])', 'nova', NULL, '94c7861e896800225a44483c124ff6ba', NULL),
    ('710', '_pa_grade_variante(uuid,jsonb,integer)', 'dependencia', 'bbcbab97fe46eb61bb764cbdf3411c7b', 'bbcbab97fe46eb61bb764cbdf3411c7b', NULL),
    ('710', '_split_maior_resto(integer,jsonb)', 'dependencia', '29e39014e3c099a2235452c9b8051524', '29e39014e3c099a2235452c9b8051524', NULL),
    ('710', '_grupo_eh_acessorio(uuid)', 'dependencia', '359584cea22810caa21985c2c1a4b18a', '359584cea22810caa21985c2c1a4b18a', NULL),
    ('720', 'salvar_produto_acabado(uuid,jsonb,jsonb)', 'redefinida', '7bcc5588010aa5a69381125e1a702f47', '12c4f8fbdc620871bb7b6bbedabc58a4', 'b5c221a6ed46d43da732e411d523dd98'),
    ('720', 'salvar_produto_acabado(uuid,jsonb,jsonb,integer)', 'redefinida', 'd7ddc947bf1b6f5dac71047e9c6ac1a1', 'a36946c6782c9fbf9a237c5f02d1ff1c', '0c49981e9b459662cc2c6eda97de66d1'),
    ('720', 'salvar_produto_importado(uuid,jsonb,jsonb,jsonb)', 'redefinida', '75c7c3692f3c5cc2a9401532d37c952b', 'c5c35ad97f4fc5dacea074efda618c04', '6fa4c5eeb72d6464d4b89a4027613c63'),
    ('720', 'salvar_produto_importado(uuid,jsonb,jsonb,jsonb,integer)', 'redefinida', '4508a20893864993bbb40b9d6765b3f6', '09bd2e9dfb84de6bc98971b1c7c9a06a', '22232a0b47eb0a23e3b464029fc84bbe'),
    ('720', '_salvar_produto_acabado_com_preco_core(uuid,jsonb,jsonb,integer,jsonb)', 'redefinida', '7f998632f702dd5ba276d1ddebe9f245', '4e60caec376022b368ff60e59b4082fc', 'AUSENTE'),
    ('720', '_salvar_produto_acabado_core(uuid,jsonb,jsonb)', 'redefinida', 'dfe00a468a421b75e84a3c7f092fff24', '56b6973824abe1deced20d8b023d5442', NULL),
    ('720', '_salvar_produto_importado_core(uuid,jsonb,jsonb,jsonb)', 'redefinida', 'cdab275333f699b98b7a1380ce780a6e', 'bed58cba6d0781a23d6803d4e2163535', NULL),
    ('720', 'importar_produto_linha(jsonb,jsonb,text,uuid,boolean)', 'redefinida', '2f9cba23c715142a5dabceec885e49ed', 'dcf34d609f5c62dc5706981e026243ac', '93b5aab53b2761f38d888a66517218f0'),
    ('720', 'salvar_explosao(uuid,jsonb,jsonb,jsonb,integer,boolean)', 'redefinida', 'e88bbaacbe0f36571dcbb9ab826dfe97', '5ae9379a08a446a1c13ad3a1f6c2a3c6', '220e8dc770609975faa51f15d21a226b'),
    ('720', '_grade_comprado_explosao_difere(uuid)', 'nova', NULL, '2cde629e74fe8d25b60e4ed52dda5241', NULL),
    ('720', '_grade_comprado_diff(jsonb,jsonb)', 'nova', NULL, 'f41be9c8af4c7209661a60226446bfe0', NULL),
    ('720', '_grade_comprado_explosao(uuid,boolean)', 'nova', NULL, '0e06df5333b68377e205775fa483e816', NULL),
    ('720', '_grade_comprado_produto_foto(text,uuid)', 'nova', NULL, 'def694a70e25f99b725d0b0aed52456f', NULL),
    ('720', '_grade_comprado_exige_livre(text,uuid)', 'nova', NULL, '29d0737fedaa4351c6fd3eed26edb36e', NULL),
    ('720', '_grade_comprado_produto_para_card(text,uuid,text)', 'nova', NULL, 'fd1b674f89ded2afbb654f0dae6990ce', NULL),
    ('730', '_salvar_grade_revenda_core(uuid,jsonb,integer)', 'redefinida', '5b28bacde0a2b66db319627430892206', 'fd9fc52896cc4fec8072371a8edd7193', NULL),
    ('730', '_salvar_modelo_bom_core(uuid,jsonb,jsonb,jsonb,integer)', 'redefinida', '75c452b668becb51a3e873c831ac8478', '7c3c0fbc506952e1f338806a6eef1c8f', NULL),
    ('730', '_salvar_cad_completo_core(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,date)', 'redefinida', 'bfdc37242949bbdfe027edadad6bede9', 'a2770de6fd9b977e923df8ee86d8c52d', NULL),
    ('730', '_aplicar_sim_no_modelo_core(uuid,uuid,jsonb,jsonb)', 'redefinida', '8cf90aad9010a88fc10cdd60d10c221c', '3b665f6b4fe47366cf785a119106541d', NULL),
    ('730', 'salvar_grade_revenda(uuid,jsonb,integer)', 'redefinida', '2172a08c7047499bee90e50db9a7bb9b', '14c47d17a808c6799e966a2f8690430f', 'c994305f2f9b4045a7631f4835f75602'),
    ('730', 'exportar_salvar_grades(jsonb)', 'redefinida', '164a69f858507805bdb2123c9cbaaaee', '0758c950ef7cbb11d56eb94342b5d21d', NULL),
    ('730', 'salvar_modelo_bom(uuid,jsonb,jsonb,jsonb,integer)', 'redefinida', 'ecd24d9a56e543d4a9588cf68c3c248a', '52dea1d74aefeb293904fb22782ed541', '42d05bcf0f41a517ab73c7beb37d5c99'),
    ('730', 'salvar_grade_revenda_inicial(uuid,jsonb,integer)', 'redefinida', '6aa7dcfb2bf754e404f4b0233c55bbb7', 'b0e134aa6f0081abd0a0053267669d97', 'AUSENTE'),
    ('730', 'salvar_card_planejamento(uuid,jsonb,integer,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb)', 'redefinida', 'c62fcd83a40dbb270cb23e7d50ce875e', '16e639b95b1c66c3d6120a4b951c0256', 'f00b92ca43be2f2141087abe18eaecfc'),
    ('730', '_grade_comprado_foto_card(uuid)', 'nova', NULL, 'f7af90656d38a82c34c4bbd13edebf6f', NULL),
    ('730', '_grade_comprado_estado_card(uuid)', 'nova', NULL, '04929fd020a551c9c232596734d2f885', NULL),
    ('730', '_grade_comprado_travar_card(uuid)', 'nova', NULL, 'e091c270bb729a698c24cde9974e579f', NULL),
    ('730', '_grade_comprado_card_para_produto(uuid,jsonb,text,boolean)', 'nova', NULL, '7fa5019d199f99eebf0016539469293e', NULL),
    ('730', '_grade_comprado_exige_linhas(jsonb)', 'nova', NULL, '7e6b8030af6b99ffd0115986fa75cf71', NULL),
    ('730', '_grade_comprado_origem_trava()', 'nova', NULL, '7748bb5daf59ccb436343ea647b7004a', NULL),
    ('740', '_salvar_oc_p_acabado_itens_core(uuid,jsonb,jsonb,integer)', 'redefinida', 'b7965b2e1bc88602b6a0599bb7d590eb', '1b665d371106aaeb574364cb8e8d5397', NULL),
    ('740', '_salvar_oc_importado_itens_core(uuid,jsonb,jsonb,jsonb,integer)', 'redefinida', 'bb1b85d5e55e15bf62468f83ef6396c8', '83deb9b5974778bde7aa834317fcb12d', NULL),
    ('740', '_vincular_oc_p_acabado_core(uuid,uuid)', 'redefinida', '68df0a0954571d756a62f3e3c570893b', 'da612d20909589fc28b17a9a3db10e58', NULL),
    ('740', '_vincular_oc_importado_core(uuid,uuid)', 'redefinida', '191ea33250d7de6b3b9fc7610c356af6', '64210d182ed3bd7dd911a8cd37ac7337', NULL),
    ('740', '_reabrir_custo_core(uuid)', 'redefinida', '49246c02994ba431499e1a59e2a7ef5d', '2196c9f51c9a952ac090efb2afdac39b', NULL),
    ('740', '_reabrir_lacrado_core(uuid)', 'redefinida', 'f2264de02d78e2f97f0bde818ef93ba2', '1f5ffa44ac136670135e0aabc77716bd', NULL),
    ('740', '_grade_comprado_item_foto(jsonb,jsonb,jsonb,integer)', 'nova', NULL, 'cf597db25b1ef389e88c6a3696430953', NULL),
    ('740', '_grade_comprado_oc_para_produto(text,uuid,text,boolean)', 'nova', NULL, '223211bef9699d6afc3d2e229e908a12', NULL),
    ('750', '_aplicar_produto_ao_modelo_core(uuid)', 'redefinida', '24c3488391ac79b8d9646517eaf97b44', 'e390be31844a06aa20e3ea92f2710567', NULL),
    ('755', '_grade_comprado_vinculo_trava()', 'nova', NULL, 'b52bda423fc26cc22337a380425f9b1f', NULL),
    ('755', '_grade_comprado_um_produto_trava()', 'nova', NULL, 'b5ea3c396281af559fcf8fc6a89974d1', NULL),
    ('760', '_e2_grade_acerto_lista_core(text,uuid)', 'nova', NULL, '9fc1e8dae014c5827cf511d541a7d600', NULL),
    ('760', '_e2_grade_acerto_lista()', 'nova', NULL, 'bde96d31e8ad6271bafd6c3c02ac22ab', NULL),
    ('760', '_e2_grade_acerto_foto(text,uuid)', 'nova', NULL, '3182669047bdb1e7d047cd434f53f0d4', NULL),
    ('760', '_e2_grade_acerto_rodar(text)', 'nova', NULL, 'fbf816a26bf8f0713a992b57dcbdd17f', NULL),
    ('760', '_e2_grade_acerto_desfazer()', 'nova', NULL, '71f94d605364c5c5456f3f3a2db2927a', NULL),
    -- so EXISTIR (a guarda da 999720 confere to_regprocedure, nao o texto; existem desde os Deploys A e B e mudam de texto nos deploys seguintes): ausente = PARE
    ('720', '_e1_grade_gravar(uuid,jsonb,jsonb,text)', 'existe', NULL, NULL, NULL),
    ('720', '_audit_acao(text,text,text,uuid,uuid,text,jsonb,boolean)', 'existe', NULL, NULL, NULL)),
vivo AS (
  SELECT e.*, CASE WHEN to_regprocedure('public.' || e.sig) IS NULL THEN NULL
                   ELSE md5(pg_get_functiondef(to_regprocedure('public.' || e.sig))) END AS md5_vivo
    FROM esperado e),
est AS (
  SELECT v.*,
         CASE
           WHEN v.md5_vivo IS NULL AND v.md5_pre_e = 'AUSENTE' THEN 'PRE_E'
           WHEN v.md5_vivo IS NULL THEN 'AUSENTE'
           WHEN v.tipo = 'existe' THEN 'EXISTE'
           WHEN v.md5_vivo = v.md5_depois AND v.tipo = 'redefinida' THEN 'DEPOIS'
           WHEN v.md5_vivo = v.md5_depois AND v.tipo = 'nova' THEN 'NOVA_PRESENTE'
           WHEN v.md5_vivo = v.md5_antes THEN 'ANTES'
           WHEN v.md5_vivo = v.md5_pre_e THEN 'PRE_E'
           ELSE 'OUTRO' END AS estado
    FROM vivo v),
-- gatilhos da E2 (999730 e 999755): antes da 999710 nenhum pode existir
gat AS (
  SELECT count(*) AS n, string_agg(DISTINCT t.tgname, ', ') AS nomes FROM pg_trigger t WHERE t.tgname ~ '^trg_aac_e2_' AND NOT t.tgisinternal)
SELECT '2 md5' AS parte, mig, funcao, tipo, estado, md5_vivo, md5_antes AS antes_e2, md5_depois AS depois_e2, md5_pre_e AS pre_deploy_e
  FROM (
    SELECT mig, 1 AS g, sig AS funcao, tipo, estado, md5_vivo, left(md5_antes, 8) AS md5_antes, left(md5_depois, 8) AS md5_depois, left(md5_pre_e, 8) AS md5_pre_e FROM est
    UNION ALL
    SELECT '730/755', 1, 'gatilhos trg_aac_e2_* ja existentes (antes da 999710 nenhum pode existir)', 'gatilho',
           CASE WHEN n = 0 THEN 'AUSENTE (ok)' ELSE 'PRESENTE ' || nomes || ' (so e normal com a E2 ja aplicada por inteiro; senao o veredito da ultima linha e PARE)' END, NULL, NULL, NULL, NULL FROM gat
    UNION ALL
    SELECT 'ZZZ', 2, '>>> VEREDITO', '', CASE
             WHEN :'momento' NOT IN ('padrao', 'pre710') THEN 'PARE: -v momento so aceita pre710 (ou fica sem a variavel); veio ' || :'momento'
             WHEN count(*) FILTER (WHERE estado = 'AUSENTE' AND tipo <> 'nova') > 0 THEN 'PARE: ' || count(*) FILTER (WHERE estado = 'AUSENTE' AND tipo <> 'nova') || ' funcao(oes) que a E2 redefine ou de que depende NAO existe (veja as linhas AUSENTE); nada de ida'
             WHEN count(*) FILTER (WHERE estado = 'OUTRO') > 0 THEN 'PARE: md5 INESPERADO em ' || count(*) FILTER (WHERE estado = 'OUTRO') || ' funcao(oes) (veja as linhas OUTRO); nada de ida'
             WHEN count(*) FILTER (WHERE tipo IN ('nova', 'redefinida') AND estado IN ('DEPOIS', 'NOVA_PRESENTE')) > 0 AND count(*) FILTER (WHERE tipo IN ('nova', 'redefinida') AND estado IN ('ANTES', 'AUSENTE', 'PRE_E')) > 0 THEN 'PARE: E2 PELA METADE (' || count(*) FILTER (WHERE tipo IN ('nova', 'redefinida') AND estado IN ('DEPOIS', 'NOVA_PRESENTE')) || ' ja no texto novo, ' || count(*) FILTER (WHERE tipo IN ('nova', 'redefinida') AND estado IN ('ANTES', 'AUSENTE', 'PRE_E')) || ' no antigo); nada de ida'
             WHEN count(*) FILTER (WHERE tipo IN ('nova', 'redefinida') AND estado IN ('DEPOIS', 'NOVA_PRESENTE')) = count(*) FILTER (WHERE tipo IN ('nova', 'redefinida')) THEN 'E2 JA APLICADA por inteiro (copia pronta ou ida ja feita); nao e ponto de partida'
             WHEN (SELECT n FROM gat) > 0 THEN 'PARE: ja existe gatilho da E2 (' || (SELECT nomes FROM gat) || ') antes da 999710; nada de ida'
             WHEN :'momento' = 'pre710' AND count(*) FILTER (WHERE estado = 'PRE_E') > 0 THEN 'PARE: as partes (a)/(c) do Deploy E nao entraram por inteiro (' || count(*) FILTER (WHERE estado = 'PRE_E') || ' funcao(oes) ainda no texto de producao de hoje, estado PRE_E); nada de ida'
             WHEN count(*) FILTER (WHERE estado = 'PRE_E') > 0 THEN 'OK so ANTES das partes (a) e (c) do Deploy E: ' || count(*) FILTER (WHERE estado = 'PRE_E') || ' funcao(oes) ainda no texto de producao de hoje; repetir o md5 logo antes da 999710 com -v momento=pre710'
             ELSE 'OK: todas no ANTES da E2 (e as novas ausentes); pode aplicar a 999710'
           END, NULL, NULL, NULL, NULL FROM est
  ) q
 ORDER BY g, mig, funcao;

WITH ex AS (SELECT to_regprocedure('public._e2_grade_acerto_lista()') IS NOT NULL AS tem),
x AS (SELECT tem, CASE WHEN tem THEN query_to_xml('SELECT acao, familia, count(*)::text AS n FROM public._e2_grade_acerto_lista() GROUP BY 1, 2', false, false, '') END AS doc FROM ex)
SELECT '3 lista do acerto (resumo)' AS parte, t.acao, t.familia, t.n
  FROM x CROSS JOIN LATERAL xmltable('/table/row' PASSING x.doc COLUMNS acao text PATH 'acao', familia text PATH 'familia', n int PATH 'n') t
UNION ALL
SELECT '3 lista do acerto (resumo)', 'AUSENTE: a lista so existe depois da 999760 (rode esta parte DEPOIS da ida e ANTES do rodar)', NULL, NULL FROM x WHERE NOT tem
ORDER BY 2, 3;

WITH ex AS (SELECT to_regprocedure('public._e2_grade_acerto_lista()') IS NOT NULL AS tem),
x AS (SELECT tem, CASE WHEN tem THEN query_to_xml('SELECT loja, familia, ref, nome, estado, acao, muda ->> ''motivo'' AS motivo, muda ->> ''oc_numero'' AS oc FROM public._e2_grade_acerto_lista() WHERE acao <> ''acerta'' ORDER BY acao, loja, familia, ref', false, false, '') END AS doc FROM ex)
SELECT '4 pulados (levar ao dono ANTES do rodar)' AS parte, t.acao, t.motivo, t.loja, t.familia, t.ref, t.nome, t.estado, t.oc
  FROM x CROSS JOIN LATERAL xmltable('/table/row' PASSING x.doc COLUMNS loja text PATH 'loja', familia text PATH 'familia', ref text PATH 'ref', nome text PATH 'nome', estado text PATH 'estado', acao text PATH 'acao', motivo text PATH 'motivo', oc text PATH 'oc') t
UNION ALL
SELECT '4 pulados (levar ao dono ANTES do rodar)', 'AUSENTE: a lista so existe depois da 999760', NULL, NULL, NULL, NULL, NULL, NULL, NULL FROM x WHERE NOT tem
ORDER BY 2, 3, 4, 5, 6;

-- ===== PARTE 5 (preco): so leitura. 5a e 5b repetem o MESMO encadeamento de CTEs (gerado do mesmo texto); mexeu em um, mexa no outro. =====
-- A conta e a de _pa_recomputar_precos_modelo_core e _imp_recomputar_precos_modelo_core (as 2 que o recalculo do acerto chama): SELECT puro; so entram funcoes STABLE (_imp_custo_landed, _integracao_campo_travado).
WITH ex AS (SELECT to_regprocedure('public._e2_grade_acerto_lista()') IS NOT NULL AS tem),
x AS (SELECT tem, CASE WHEN tem THEN query_to_xml('SELECT familia, produto_id::text AS pid, loja, ref, nome, fonte, muda ->> ''oc_difere'' AS ocd, muda ->> ''qtd_total_item'' AS qti, muda ->> ''qtd_total_produto'' AS qtp FROM public._e2_grade_acerto_lista() WHERE acao = ''acerta''', false, false, '') END AS doc FROM ex),
ac AS (
  SELECT t.familia AS fam, t.pid::uuid AS pid, t.loja, t.ref, t.nome, t.fonte, t.ocd, t.qti, t.qtp
    FROM x CROSS JOIN LATERAL xmltable('/table/row' PASSING x.doc COLUMNS familia text PATH 'familia', pid text PATH 'pid', loja text PATH 'loja', ref text PATH 'ref', nome text PATH 'nome', fonte text PATH 'fonte', ocd boolean PATH 'ocd', qti numeric PATH 'qti', qtp numeric PATH 'qtp') t),
-- custo de cada produto COM card: a MESMA conta de _pa_recomputar_precos_modelo_core (PA: valor unitario com desconto + insumos do card + mao de obra) e de _imp_recomputar_precos_modelo_core (PI: custo landed + mao de obra)
pr AS (
  SELECT 'pa'::text AS fam, p.id AS pid, p.modelo_id, p.markup_atacado, p.markup_varejo, p.preco_atacado_fixo, p.preco_varejo_fixo,
         coalesce(p.valor_unitario, 0) * (1 - coalesce(p.desconto_pct, 0) / 100.0)
           + (SELECT coalesce(sum(coalesce(me.custo_previsto, 0)), 0) FROM public.modelo_etiquetas me WHERE me.modelo_id = p.modelo_id)
           + (SELECT coalesce(sum(s.valor), 0) FROM public.modelo_servico_mo s WHERE s.modelo_id = p.modelo_id) AS custo
    FROM public.produtos_acabados p WHERE p.modelo_id IS NOT NULL
  UNION ALL
  SELECT 'pi'::text, p.id, p.modelo_id, p.markup_atacado, p.markup_varejo, p.preco_atacado_fixo, p.preco_varejo_fixo,
         public._imp_custo_landed(p.id) + (SELECT coalesce(sum(s.valor), 0) FROM public.modelo_servico_mo s WHERE s.modelo_id = p.modelo_id) AS custo
    FROM public.produtos_importados p WHERE p.modelo_id IS NOT NULL),
-- preco esperado por canal (fixo manda; senao custo x markup > 0; senao NULL; varejo congelado pela Integracao fica o atual) contra o gravado em modelos
pe AS (
  SELECT r.fam, r.pid, r.modelo_id, m.preco_atacado AS atac_atual, m.preco_venda AS venda_atual,
         CASE WHEN r.preco_atacado_fixo IS NOT NULL THEN r.preco_atacado_fixo WHEN r.markup_atacado > 0 THEN round(r.custo * r.markup_atacado, 2) END AS atac_esp,
         CASE WHEN public._integracao_campo_travado(r.modelo_id, 'preco_venda') THEN m.preco_venda
              WHEN r.preco_varejo_fixo IS NOT NULL THEN r.preco_varejo_fixo WHEN r.markup_varejo > 0 THEN round(r.custo * r.markup_varejo, 2) END AS venda_esp,
         (m.preco_atacado_fechado_em IS NOT NULL) AS atac_fechado, (m.preco_varejo_fechado_em IS NOT NULL) AS varejo_fechado
    FROM pr r JOIN public.modelos m ON m.id = r.modelo_id),
-- "toca" = a mesma comparacao que a guarda de preco fechado faz (atacado em 2 casas; varejo sem arredondar)
pd AS (
  SELECT e.*, (round(e.atac_esp, 2) IS DISTINCT FROM round(e.atac_atual, 2)) AS toca_atac, (e.venda_esp IS DISTINCT FROM e.venda_atual) AS toca_varejo FROM pe e),
pf AS (
  SELECT d.*, (d.toca_atac OR d.toca_varejo) AS dif, ((d.toca_atac AND d.atac_fechado) OR (d.toca_varejo AND d.varejo_fechado)) AS dif_fechado FROM pd d),
-- cruza = a quantidade do ITEM da OC e a do PRODUTO ficam em lados diferentes do zero (uma <= 0, a outra > 0): _imp_custo_landed devolve 0 com qtd_total <= 0, entao o recalculo do PI muda o custo e o preco
-- sem que a conta acima (feita com a qtd de HOJE do produto) veja; conta como "diferente" por cautela, nos dois canais (se algum for fechado, entra como canal fechado). So vale com card (fpid) e com o item presente (fonte = oc).
av AS (
  SELECT a.fam, a.pid, a.loja, a.ref, a.nome, a.fonte, a.ocd, a.qti, a.qtp, f.pid AS fpid, z.cruza,
         (f.toca_atac OR f.toca_varejo OR z.cruza) AS dif,
         (((f.toca_atac OR z.cruza) AND f.atac_fechado) OR ((f.toca_varejo OR z.cruza) AND f.varejo_fechado)) AS dif_fechado,
         f.toca_atac, f.toca_varejo, f.atac_fechado, f.varejo_fechado, f.atac_atual, f.atac_esp, f.venda_atual, f.venda_esp
    FROM ac a LEFT JOIN pf f ON f.fam = a.fam AND f.pid = a.pid
   CROSS JOIN LATERAL (SELECT (f.pid IS NOT NULL AND a.qti IS NOT NULL AND ((a.qti > 0) <> (coalesce(a.qtp, 0) > 0))) AS cruza) z),
fm AS (
  SELECT count(*) FILTER (WHERE to_regprocedure('public.' || v.sig) IS NOT NULL AND md5(pg_get_functiondef(to_regprocedure('public.' || v.sig))) = v.h) AS n_igual
    FROM (VALUES ('_pa_recomputar_precos_modelo_core(uuid,boolean)', 'f2b0090f94d79816db15869bfe3ac825'),
                 ('_imp_recomputar_precos_modelo_core(uuid,boolean)', '3ad768b3b8984263cea16816a9a286a4'),
                 ('_imp_custo_landed(uuid)', '47744a97ff682fd3d0fc7faa640786e9'),
                 ('_integracao_campo_travado(uuid,text)', '798bcba30f1f75be96ae55079bc19767')) v(sig, h))
SELECT '5a preco (resumo)' AS parte, o AS n, contagem, pa, pi, nota FROM (
  SELECT 0 AS o, 'AUSENTE: a lista do acerto so existe depois da 999760 (as linhas 10-26 ficam em 0; a 1 e as 30-32 valem desde ja)' AS contagem, NULL::bigint AS pa, NULL::bigint AS pi, '' AS nota FROM ex WHERE NOT tem
UNION ALL
  SELECT 1, 'funcoes da conta de preco com o MESMO texto da copia local (de 4)', n_igual, NULL::bigint, CASE WHEN n_igual = 4 THEN 'ok' ELSE 'PARE: a conta da parte 5 foi escrita sobre o texto da copia local; releia _pa_/_imp_recomputar_precos_modelo_core, _imp_custo_landed e _integracao_campo_travado em producao e ajuste a conta' END FROM fm
UNION ALL
  SELECT 10 AS o, 'linhas ACERTA da lista do acerto' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (true)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (true)) AS pi, '' AS nota FROM av
UNION ALL
  SELECT 11 AS o, '  ... produto SEM card (modelo_id nulo): o recalculo sai sem mexer em preco, fora da conta' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (fpid IS NULL)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (fpid IS NULL)) AS pi, 'sao os produtos com OC e sem card da linha 19 da parte 1' AS nota FROM av
UNION ALL
  SELECT 20 AS o, 'preco gravado DIFERENTE do que o recalculo daria (qualquer canal)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif)) AS pi, 'o acerto roda sem login: nada barra a troca do preco' AS nota FROM av
UNION ALL
  SELECT 21 AS o, '  ... so em canal SEM fechamento (o recalculo so acerta um preco defasado)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif AND NOT dif_fechado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif AND NOT dif_fechado)) AS pi, '' AS nota FROM av
UNION ALL
  SELECT 22 AS o, '  ... em canal COM PRECO FECHADO: o recalculo reescreveria um preco fechado (decisao do dono ANTES do rodar)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif_fechado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif_fechado)) AS pi, 'se > 0: o desfazer NAO devolve preco; levar a lista da 5b ao dono' AS nota FROM av
UNION ALL
  SELECT 23 AS o, '      varejo (preco_venda) fechado e diferente' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND ((toca_varejo OR cruza) AND varejo_fechado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND ((toca_varejo OR cruza) AND varejo_fechado)) AS pi, 'inclui as da linha 27' AS nota FROM av
UNION ALL
  SELECT 24 AS o, '      atacado fechado e diferente' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND ((toca_atac OR cruza) AND atac_fechado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND ((toca_atac OR cruza) AND atac_fechado)) AS pi, 'inclui as da linha 27' AS nota FROM av
UNION ALL
  SELECT 25 AS o, 'das da linha 20, com fonte = oc E oc_difere (so essas passam por _grade_comprado_oc_para_produto com o produto mudando, que e quando chama o recalculo)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif AND fonte = 'oc' AND ocd)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif AND fonte = 'oc' AND ocd)) AS pi, 'as de fonte = produto (produto para o card) e as oc so com card_difere nao chamam o recalculo; entram nas linhas 20-24 por cautela' AS nota FROM av
UNION ALL
  SELECT 26 AS o, '  ... com canal fechado' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif_fechado AND fonte = 'oc' AND ocd)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif_fechado AND fonte = 'oc' AND ocd)) AS pi, '' AS nota FROM av
UNION ALL
  SELECT 27 AS o, 'das da linha 20, ENTRAM POR CAUTELA: qtd_total do item da OC e do produto em lados diferentes do zero (preco imprevisivel)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (cruza)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (cruza)) AS pi, 'o custo do PI usa qtd_total (<= 0 vale 0): conferir cada uma na 5b (motivo); com canal fechado entram nas linhas 22-24' AS nota FROM av
UNION ALL
  SELECT 30 AS o, 'INFORMATIVO: todos os produtos com card cujo preco difere do recalculo (dentro ou fora do acerto)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif)) AS pi, '' AS nota FROM pf
UNION ALL
  SELECT 31 AS o, '  ... com canal fechado' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif_fechado)) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif_fechado)) AS pi, '' AS nota FROM pf
UNION ALL
  SELECT 32 AS o, '  ... FORA da lista do acerto (o acerto nao mexe)' AS contagem, count(*) FILTER (WHERE fam = 'pa' AND (dif AND NOT EXISTS (SELECT 1 FROM ac a WHERE a.fam = pf.fam AND a.pid = pf.pid))) AS pa, count(*) FILTER (WHERE fam = 'pi' AND (dif AND NOT EXISTS (SELECT 1 FROM ac a WHERE a.fam = pf.fam AND a.pid = pf.pid))) AS pi, '' AS nota FROM pf
) q ORDER BY o;

WITH ex AS (SELECT to_regprocedure('public._e2_grade_acerto_lista()') IS NOT NULL AS tem),
x AS (SELECT tem, CASE WHEN tem THEN query_to_xml('SELECT familia, produto_id::text AS pid, loja, ref, nome, fonte, muda ->> ''oc_difere'' AS ocd, muda ->> ''qtd_total_item'' AS qti, muda ->> ''qtd_total_produto'' AS qtp FROM public._e2_grade_acerto_lista() WHERE acao = ''acerta''', false, false, '') END AS doc FROM ex),
ac AS (
  SELECT t.familia AS fam, t.pid::uuid AS pid, t.loja, t.ref, t.nome, t.fonte, t.ocd, t.qti, t.qtp
    FROM x CROSS JOIN LATERAL xmltable('/table/row' PASSING x.doc COLUMNS familia text PATH 'familia', pid text PATH 'pid', loja text PATH 'loja', ref text PATH 'ref', nome text PATH 'nome', fonte text PATH 'fonte', ocd boolean PATH 'ocd', qti numeric PATH 'qti', qtp numeric PATH 'qtp') t),
-- custo de cada produto COM card: a MESMA conta de _pa_recomputar_precos_modelo_core (PA: valor unitario com desconto + insumos do card + mao de obra) e de _imp_recomputar_precos_modelo_core (PI: custo landed + mao de obra)
pr AS (
  SELECT 'pa'::text AS fam, p.id AS pid, p.modelo_id, p.markup_atacado, p.markup_varejo, p.preco_atacado_fixo, p.preco_varejo_fixo,
         coalesce(p.valor_unitario, 0) * (1 - coalesce(p.desconto_pct, 0) / 100.0)
           + (SELECT coalesce(sum(coalesce(me.custo_previsto, 0)), 0) FROM public.modelo_etiquetas me WHERE me.modelo_id = p.modelo_id)
           + (SELECT coalesce(sum(s.valor), 0) FROM public.modelo_servico_mo s WHERE s.modelo_id = p.modelo_id) AS custo
    FROM public.produtos_acabados p WHERE p.modelo_id IS NOT NULL
  UNION ALL
  SELECT 'pi'::text, p.id, p.modelo_id, p.markup_atacado, p.markup_varejo, p.preco_atacado_fixo, p.preco_varejo_fixo,
         public._imp_custo_landed(p.id) + (SELECT coalesce(sum(s.valor), 0) FROM public.modelo_servico_mo s WHERE s.modelo_id = p.modelo_id) AS custo
    FROM public.produtos_importados p WHERE p.modelo_id IS NOT NULL),
-- preco esperado por canal (fixo manda; senao custo x markup > 0; senao NULL; varejo congelado pela Integracao fica o atual) contra o gravado em modelos
pe AS (
  SELECT r.fam, r.pid, r.modelo_id, m.preco_atacado AS atac_atual, m.preco_venda AS venda_atual,
         CASE WHEN r.preco_atacado_fixo IS NOT NULL THEN r.preco_atacado_fixo WHEN r.markup_atacado > 0 THEN round(r.custo * r.markup_atacado, 2) END AS atac_esp,
         CASE WHEN public._integracao_campo_travado(r.modelo_id, 'preco_venda') THEN m.preco_venda
              WHEN r.preco_varejo_fixo IS NOT NULL THEN r.preco_varejo_fixo WHEN r.markup_varejo > 0 THEN round(r.custo * r.markup_varejo, 2) END AS venda_esp,
         (m.preco_atacado_fechado_em IS NOT NULL) AS atac_fechado, (m.preco_varejo_fechado_em IS NOT NULL) AS varejo_fechado
    FROM pr r JOIN public.modelos m ON m.id = r.modelo_id),
-- "toca" = a mesma comparacao que a guarda de preco fechado faz (atacado em 2 casas; varejo sem arredondar)
pd AS (
  SELECT e.*, (round(e.atac_esp, 2) IS DISTINCT FROM round(e.atac_atual, 2)) AS toca_atac, (e.venda_esp IS DISTINCT FROM e.venda_atual) AS toca_varejo FROM pe e),
pf AS (
  SELECT d.*, (d.toca_atac OR d.toca_varejo) AS dif, ((d.toca_atac AND d.atac_fechado) OR (d.toca_varejo AND d.varejo_fechado)) AS dif_fechado FROM pd d),
-- cruza = a quantidade do ITEM da OC e a do PRODUTO ficam em lados diferentes do zero (uma <= 0, a outra > 0): _imp_custo_landed devolve 0 com qtd_total <= 0, entao o recalculo do PI muda o custo e o preco
-- sem que a conta acima (feita com a qtd de HOJE do produto) veja; conta como "diferente" por cautela, nos dois canais (se algum for fechado, entra como canal fechado). So vale com card (fpid) e com o item presente (fonte = oc).
av AS (
  SELECT a.fam, a.pid, a.loja, a.ref, a.nome, a.fonte, a.ocd, a.qti, a.qtp, f.pid AS fpid, z.cruza,
         (f.toca_atac OR f.toca_varejo OR z.cruza) AS dif,
         (((f.toca_atac OR z.cruza) AND f.atac_fechado) OR ((f.toca_varejo OR z.cruza) AND f.varejo_fechado)) AS dif_fechado,
         f.toca_atac, f.toca_varejo, f.atac_fechado, f.varejo_fechado, f.atac_atual, f.atac_esp, f.venda_atual, f.venda_esp
    FROM ac a LEFT JOIN pf f ON f.fam = a.fam AND f.pid = a.pid
   CROSS JOIN LATERAL (SELECT (f.pid IS NOT NULL AND a.qti IS NOT NULL AND ((a.qti > 0) <> (coalesce(a.qtp, 0) > 0))) AS cruza) z)
SELECT parte, fam, loja, ref, nome, fonte, canal, fechado, atacado_atual, atacado_esperado, varejo_atual, varejo_esperado, motivo FROM (
  (SELECT '5b preco (lista: o que o recalculo mudaria; ate 50, canal fechado primeiro)' AS parte, 1 AS g, (CASE WHEN dif_fechado THEN 0 ELSE 1 END) AS ord_f, fam, loja, ref, nome, fonte,
          CASE WHEN toca_atac AND toca_varejo THEN 'atacado+varejo' WHEN toca_atac THEN 'atacado' WHEN toca_varejo THEN 'varejo' ELSE 'a conferir' END AS canal,
          CASE WHEN dif_fechado THEN 'FECHADO ' || concat_ws('+', CASE WHEN (toca_atac OR cruza) AND atac_fechado THEN 'atacado' END, CASE WHEN (toca_varejo OR cruza) AND varejo_fechado THEN 'varejo' END) ELSE '' END AS fechado,
          coalesce(atac_atual::text, '-') AS atacado_atual, coalesce(atac_esp::text, '-') AS atacado_esperado, coalesce(venda_atual::text, '-') AS varejo_atual, coalesce(venda_esp::text, '-') AS varejo_esperado,
          CASE WHEN cruza THEN 'qtd_total passa pelo zero (item ' || qti::text || ', produto ' || coalesce(qtp, 0)::text || '): preco imprevisivel; os valores esperados usam a qtd de hoje do produto; conferir' ELSE '' END AS motivo
     FROM av WHERE dif ORDER BY (CASE WHEN dif_fechado THEN 0 ELSE 1 END), loja, fam, ref LIMIT 50)
  UNION ALL
  SELECT '5b preco (lista: o que o recalculo mudaria; ate 50, canal fechado primeiro)', 0, 0, 'AUSENTE: a lista so existe depois da 999760', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL FROM ex WHERE NOT tem
) z ORDER BY g, ord_f, loja, fam, ref;
