-- exp_trava_passo0.sql - CONTAGEM SO-LEITURA do Passo 0 do Deploy F (71o), migration 20261231999930 (recebimento confirmado trava as etapas anteriores).
-- Rodar em PRODUCAO (e na copia local) ANTES da ida da 999930, uma vez dias antes (para levar os numeros ao dono) e de novo logo antes da ida. So SELECT, dentro de uma transacao READ ONLY:
--   PGOPTIONS='-c default_transaction_read_only=on' psql -X -v ON_ERROR_STOP=1 -P pager=off -f supabase/consultas/exp_trava_passo0.sql
-- NAO usa nenhuma funcao da 999930 (ela ainda nao existe no 70o puro): so tabelas. E SO CONTA: nenhuma linha daqui e PARE do Passo 0; os numeros vao ao dono (ele decide o que fazer com os casos que ja existem).
-- Uma linha por loja (todas as lojas, mesmo com tudo zero) e, no fim, a linha "(TOTAL)". So produto INTERNO (origem nula ou diferente de revenda/importado: a trava nao vale para comprado).
--   internos_confirmados          produto interno cujo recebimento (controle_qualidade.status) esta CONFIRMADO. Com a ida, as etapas anteriores dele ficam travadas ate desmarcar na Expedicao.
--   pre_nao_finalizado            desses, os que NAO passariam hoje pela cronologia do 1o Confirmar (E3): card sem ter voltado ao Desenvolvimento (modelos.enviado_cad = true), corte enviado (cad.enviado_corte), ao menos 1 servico ate a costura
--                                 ativo e TODOS os servicos ate a costura finalizados (data_entregue, enviada > 0 e recebida > 0 ou defeito > 0) - a mesma definicao da lista da Expedicao (expedicao.cq.index.tsx), mais o enviado_cad.
--                                 Servico ate a costura = ativo nao falso e categoria com etapa nula ou 'ate_costura' (como a lista). Eles JA estao confirmados: a ida nao muda nada neles; so se resolvem desmarcando na Expedicao
--                                 (pela ficha do produto, que abre mesmo fora da lista). Na copia local de 29/dez: 1 (a calca Elara, loja Ave Rara).
--   lista_pre_nao_finalizado      REF - nome de cada um desses (separados por " | "), para o dono saber quais sao.
--   cortado_sem_servico_pre       (D3) produto interno com o corte enviado, SEM nenhum servico ate a costura ativo e ainda NAO confirmado: com a ida ele NAO consegue confirmar o recebimento (a conferencia exige o servico finalizado),
--                                 igual a lista da Expedicao de hoje (que nem o mostra). Na copia local de 29/dez: 21. Nenhum desses esta confirmado, entao nada quebra: e so o que o dono precisa saber.
--   salvar_sem_mudanca_recusaria  blocos ate a costura, `detalhado`, de produto interno CONFIRMADO, cuja quantidade enviada, recebida ou defeito gravada DIFERE da soma da grade por tamanho (grade_detalhe -> enviada/recebida/defeito):
--                                 o Salvar da tela de Servicos recalcula as 3 quantidades pela soma da grade, entao com a ida ele seria recusado mesmo sem o usuario mudar nada naquele bloco. Na copia local de 29/dez: 0
--                                 (os blocos ate a costura dos 6 internos confirmados tem detalhado = false).
-- Regra do projeto: banco de producao so pelo kit; URL em ~/.sistrama/producao-db-url (nunca /tmp/dburl.txt).
BEGIN READ ONLY;

WITH internos AS (
  SELECT c.id AS cad_id, m.tenant_id, m.ref, m.nome, m.enviado_cad, c.enviado_corte,
         EXISTS (SELECT 1 FROM public.controle_qualidade q WHERE q.cad_id = c.id AND q.status = 'confirmado') AS confirmado
    FROM public.cad c
    JOIN public.modelos m ON m.id = c.modelo_id
   WHERE COALESCE(m.origem, 'interno') NOT IN ('revenda', 'importado')
),
pre AS (
  -- os servicos ate a costura ativos de cada CAD, com a regra "finalizado" da lista da Expedicao
  SELECT pt.cad_id,
         count(*) AS n,
         count(*) FILTER (WHERE NOT (pt.data_entregue IS NOT NULL AND COALESCE(pt.quantidade_enviada, 0) > 0
                                     AND (COALESCE(pt.quantidade_recebida, 0) > 0 OR COALESCE(pt.quantidade_defeito, 0) > 0))) AS n_nao_finalizado
    FROM public.producao_terceirizados pt
    LEFT JOIN public.categorias_terceirizado ct ON ct.id = pt.categoria_terceirizado_id
   WHERE pt.ativo IS DISTINCT FROM false
     AND COALESCE(ct.etapa, 'ate_costura') = 'ate_costura'
   GROUP BY pt.cad_id
),
cad_marcado AS (
  SELECT i.*, COALESCE(p.n, 0) AS n_pre, COALESCE(p.n_nao_finalizado, 0) AS n_pre_nao_fin,
         (i.confirmado AND NOT (i.enviado_cad IS TRUE AND i.enviado_corte IS TRUE AND COALESCE(p.n, 0) > 0 AND COALESCE(p.n_nao_finalizado, 0) = 0)) AS conf_sem_pre,
         (NOT i.confirmado AND i.enviado_corte IS TRUE AND COALESCE(p.n, 0) = 0) AS cortado_sem_pre
    FROM internos i
    LEFT JOIN pre p ON p.cad_id = i.cad_id
),
recusaria AS (
  -- blocos ate a costura, detalhados, de interno confirmado, com a quantidade gravada diferente da soma da grade
  SELECT pt.cad_id, count(*) AS n
    FROM public.producao_terceirizados pt
    JOIN internos i ON i.cad_id = pt.cad_id AND i.confirmado
    LEFT JOIN public.categorias_terceirizado ct ON ct.id = pt.categoria_terceirizado_id
   CROSS JOIN LATERAL (
         SELECT COALESCE(sum(CASE WHEN jsonb_typeof(t.value -> 'enviada') = 'number' THEN (t.value ->> 'enviada')::numeric ELSE 0 END), 0) AS env,
                COALESCE(sum(CASE WHEN jsonb_typeof(t.value -> 'recebida') = 'number' THEN (t.value ->> 'recebida')::numeric ELSE 0 END), 0) AS rec,
                COALESCE(sum(CASE WHEN jsonb_typeof(t.value -> 'defeito') = 'number' THEN (t.value ->> 'defeito')::numeric ELSE 0 END), 0) AS def
           FROM jsonb_each(CASE WHEN jsonb_typeof(pt.grade_detalhe) = 'object' THEN pt.grade_detalhe ELSE '{}'::jsonb END) v
           CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(v.value) = 'object' THEN v.value ELSE '{}'::jsonb END) t
          WHERE jsonb_typeof(t.value) = 'object') s
   WHERE pt.ativo IS DISTINCT FROM false
     AND COALESCE(ct.etapa, 'ate_costura') = 'ate_costura'
     AND COALESCE(pt.detalhado, false)
     AND (COALESCE(pt.quantidade_enviada, 0) <> s.env OR COALESCE(pt.quantidade_recebida, 0) <> s.rec OR COALESCE(pt.quantidade_defeito, 0) <> s.def)
   GROUP BY pt.cad_id
),
por_loja AS (
  SELECT t.id AS tenant_id, t.nome AS loja,
         count(*) FILTER (WHERE c.confirmado) AS internos_confirmados,
         count(*) FILTER (WHERE c.conf_sem_pre) AS pre_nao_finalizado,
         COALESCE(string_agg(c.ref || ' - ' || c.nome, ' | ' ORDER BY c.ref) FILTER (WHERE c.conf_sem_pre), '') AS lista_pre_nao_finalizado,
         count(*) FILTER (WHERE c.cortado_sem_pre) AS cortado_sem_servico_pre,
         COALESCE(sum(r.n) FILTER (WHERE c.confirmado), 0)::bigint AS salvar_sem_mudanca_recusaria
    FROM public.tenants t
    LEFT JOIN cad_marcado c ON c.tenant_id = t.id
    LEFT JOIN recusaria r ON r.cad_id = c.cad_id
   GROUP BY t.id, t.nome
)
SELECT loja, internos_confirmados, pre_nao_finalizado, lista_pre_nao_finalizado, cortado_sem_servico_pre, salvar_sem_mudanca_recusaria
  FROM (
    SELECT 0 AS ordem, loja, internos_confirmados, pre_nao_finalizado, lista_pre_nao_finalizado, cortado_sem_servico_pre, salvar_sem_mudanca_recusaria FROM por_loja
    UNION ALL
    SELECT 1, '(TOTAL)', sum(internos_confirmados), sum(pre_nao_finalizado), '', sum(cortado_sem_servico_pre), sum(salvar_sem_mudanca_recusaria) FROM por_loja
  ) x
 ORDER BY ordem, loja;

ROLLBACK;
