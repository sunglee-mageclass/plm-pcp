-- lossg_conferidos_antes_da_volta.sql - A LISTA do que esta CONFERIDO na Explosao, para GUARDAR ANTES de voltar (20261231450000_explosao_semente_vazia_liga_down). SO LEITURA (um unico SELECT, sem ponto e virgula,
-- sem meta-comando; pode rodar como postgres, todas as lojas). Rode ANTES do 450000_down e guarde a saida (CSV): depois da volta, um Salvar do Sheet ou o recebimento do comprado troca o numero CONFERIDO pelo planejado
-- (comportamento de antes da frente: o Sheet manda as sementes e a 430000 desligada as grava) e, em CAD ja cortado, o estoque muda - esta lista e o que permite refazer a conferencia.
-- Uma linha por item conferido:
--   loja, ref, produto        a loja e o card (REF e nome)
--   card_na_explosao          modelos.enviado_cad (falso = o card ainda esta no Desenvolvimento/Planejamento: o CAD ja existe, mas o card nao foi enviado)
--   cad_cortado               cad.enviado_corte (verdadeiro = a baixa de estoque ja conta o numero conferido; o estoque muda se ele for trocado)
--   tipo, item, variante_ou_cor   'aviamento' (material + variante/cor) ou 'insumo' (insumo + cor)
--   conferido                 o numero que alguem conferiu (0 = "conferi e nao vai"). Aviamento: a SOMA do grupo (CAD x aviamento x variante) - o numero fica na 1a linha e as demais levam 0;
--                             so entram grupos em que alguma linha tem numero (vazio = ninguem conferiu = fora da lista)
--   planejada_gravada         o que a planejada gravada vale (aviamento: soma das linhas; insumo: a quantidade planejada) - e o numero que a volta poria no lugar do conferido
--   por_tamanho               so insumo: o "a enviar por tamanho" (jsonb em texto), quando preenchido (ele conta como conferencia)
--   difere_da_planejada       verdadeiro quando conferido e planejada_gravada sao diferentes: e so uma pista (o Sheet grava a planejada RECALCULADA na hora, nao a gravada). Guarde a lista INTEIRA, sem filtrar por esta coluna
--   cad_id                    para conferir no banco
-- Ordem: loja, REF, tipo, item, variante/cor.
SELECT x.*
  FROM (
    SELECT t.nome AS loja,
           m.ref AS ref,
           m.nome AS produto,
           coalesce(m.enviado_cad, false) AS card_na_explosao,
           coalesce(k.enviado_corte, false) AS cad_cortado,
           'aviamento'::text AS tipo,
           a.codigo_nome AS item,
           nullif(concat_ws(' - ', nullif(btrim(va.nome_variante), ''), co.nome, ap.nome), '') AS variante_ou_cor,
           sum(ca.quantidade_separar)::numeric AS conferido,
           sum(ca.quantidade_enviar)::numeric AS planejada_gravada,
           NULL::text AS por_tamanho,
           (sum(ca.quantidade_separar) IS DISTINCT FROM sum(ca.quantidade_enviar)) AS difere_da_planejada,
           k.id AS cad_id
      FROM public.cad_aviamentos ca
      JOIN public.cad k ON k.id = ca.cad_id
      JOIN public.modelos m ON m.id = k.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
      JOIN public.aviamentos a ON a.id = ca.aviamento_id
      LEFT JOIN public.variantes_aviamento va ON va.id = ca.variante_aviamento_id
      LEFT JOIN public.cores co ON co.id = va.cor_id
      LEFT JOIN public.cores_apelido ap ON ap.id = va.cor_apelido_id
     WHERE ca.aviamento_id IS NOT NULL
     GROUP BY t.nome, m.ref, m.nome, m.enviado_cad, k.enviado_corte, k.id, a.codigo_nome, ca.aviamento_id, ca.variante_aviamento_id, va.nome_variante, co.nome, ap.nome
    HAVING count(ca.quantidade_separar) > 0
    UNION ALL
    SELECT t.nome,
           m.ref,
           m.nome,
           coalesce(m.enviado_cad, false),
           coalesce(k.enviado_corte, false),
           'insumo'::text,
           coalesce(e.nome, 'Insumo'),
           co2.nome,
           ce.quantidade_enviar::numeric,
           ce.quantidade_planejada::numeric,
           CASE WHEN coalesce(ce.enviar_por_tamanho, '{}'::jsonb) = '{}'::jsonb THEN NULL ELSE ce.enviar_por_tamanho::text END,
           (ce.quantidade_enviar IS DISTINCT FROM ce.quantidade_planejada),
           k.id
      FROM public.cad_etiquetas ce
      JOIN public.cad k ON k.id = ce.cad_id
      JOIN public.modelos m ON m.id = k.modelo_id
      LEFT JOIN public.tenants t ON t.id = m.tenant_id
      LEFT JOIN public.etiquetas e ON e.id = ce.etiqueta_id
      LEFT JOIN public.cores co2 ON co2.id = ce.cor_id
     WHERE ce.quantidade_enviar IS NOT NULL OR coalesce(ce.enviar_por_tamanho, '{}'::jsonb) <> '{}'::jsonb
  ) x
 ORDER BY x.loja, x.ref, x.tipo, x.item, x.variante_ou_cor, x.cad_id
