-- lossg_passo0_linhas.sql - a LISTA das linhas que a guarda lossg_baixa_mudaria (440000) conta. SO LEITURA (um unico SELECT, sem ponto e virgula, sem meta-comando; pode rodar como postgres).
-- Rode quando lossg_passo0.sql der baixa_mudaria > 0, ou quando a ida da 440000 recusar com "lossg_baixa_mudaria: N linhas": o numero de linhas desta consulta = o N da guarda (mesma conta).
-- Uma linha por linha de aviamento de CAD JA ENVIADO AO CORTE cuja baixa de estoque MUDARIA com a regra nova (so o numero informado):
--   baixa_hoje = COALESCE(NULLIF(a_separar, 0), planejada, 0)   (0 e vazio caem na planejada)        baixa_nova = COALESCE(a_separar, 0)   (0 e vazio baixam 0)
--   loja, ref, modelo        o card (REF e nome)             aviamento, cor      o material e a cor da variante (so o nome da variante quando ela nao tem cor)
--   linha                    o numero da linha no card       a_separar, planejada  o que esta gravado (a_separar NULL = vazio; 0 = zero gravado)
--   situacao                 'zero' (a_separar = 0) ou 'vazio' (a_separar NULL)
--   outra_linha_tem_numero   outra linha do MESMO grupo (CAD x aviamento x variante) tem a_separar > 0: e o formato que a Explosao grava (total na 1a linha, 0 nas demais; ex.: planejadas
--                            10 e 6, digitado 16 -> grava 16 e 0 - hoje o 0 cai na planejada e o estoque baixa 22; com a regra nova baixa 16). Ninguem digitou aquele 0.
--   cad_id, linha_id         ids (para conferir/atualizar com cuidado)
-- DECISAO DO DONO (nao do deploy): (a) MANTER o estoque de hoje = supabase/consultas/lossg_manter_estoque.sql (UPDATE comentado; so com o OK dele e ANTES da ida da 440000); (b) aceitar que o
-- estoque mude = corrigir os dados antes da ida. Rode em producao DIAS ANTES do deploy.
-- Ordem: loja, REF, aviamento, cor, linha.
SELECT
  t.nome AS loja,
  m.ref AS ref,
  m.nome AS modelo,
  av.codigo_nome AS aviamento,
  coalesce(co.nome, va.nome_variante) AS cor,
  ca.numero AS linha,
  ca.quantidade_separar AS a_separar,
  ca.quantidade_enviar AS planejada,
  COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) AS baixa_hoje,
  COALESCE(ca.quantidade_separar, 0) AS baixa_nova,
  CASE WHEN ca.quantidade_separar IS NULL THEN 'vazio' ELSE 'zero' END AS situacao,
  EXISTS (SELECT 1 FROM public.cad_aviamentos o
           WHERE o.cad_id = ca.cad_id AND o.aviamento_id = ca.aviamento_id AND o.variante_aviamento_id IS NOT DISTINCT FROM ca.variante_aviamento_id
             AND o.id <> ca.id AND o.quantidade_separar > 0) AS outra_linha_tem_numero,
  ca.cad_id,
  ca.id AS linha_id
  FROM public.cad_aviamentos ca
  JOIN public.cad c ON c.id = ca.cad_id AND c.enviado_corte
  LEFT JOIN public.tenants t ON t.id = c.tenant_id
  LEFT JOIN public.modelos m ON m.id = c.modelo_id
  LEFT JOIN public.aviamentos av ON av.id = ca.aviamento_id
  LEFT JOIN public.variantes_aviamento va ON va.id = ca.variante_aviamento_id
  LEFT JOIN public.cores co ON co.id = va.cor_id
 WHERE ca.aviamento_id IS NOT NULL
   AND COALESCE(NULLIF(ca.quantidade_separar, 0), ca.quantidade_enviar, 0) <> COALESCE(ca.quantidade_separar, 0)
 ORDER BY t.nome, m.ref, av.codigo_nome, coalesce(co.nome, va.nome_variante), ca.numero, ca.id
