# Export de Tecido — colunas de OC / estoque / CQ — Desenho

**Data:** 08/dez/2026 · **Status:** desenho (aguarda aprovação do dono → plano → código)
**Lote:** frente de TECIDO (item 1). Deploy em LOTE com CQ do tecido, Dashboard de tecido e a leva PDF+proporção.

## Intenção e porquê

O Exportar dados › Tecido hoje só extrai campos de CADASTRO (nome, composição, rendimento, preço,
categorias, variantes). O dono quer extrair também os números de movimentação do tecido —
**pedido / recebido / a-receber**, **estoque**, **CQ** e **visão de compras** — com o export
**configurável** (escolher quais colunas), para analisar fora do sistema. "Mais dados possíveis,
configurável nos dois tipos."

## Metas

- Acrescentar ao tipo TECIDO do export colunas DERIVADAS de OC/estoque/CQ, todas **selecionáveis**
  (o seletor de colunas já existe e é genérico).
- Colunas nos **dois níveis**: por ARTIGO (nível 1) e por VARIANTE/cor (nível 2).
- Números pela **regra canônica** do sistema (inv.#4) — bater com Estoque e Plan.Tecido.

## Não-metas / anti-metas

- NÃO criar um nível "por item de OC" (grão decidido: AGREGADO por artigo/variante).
- NÃO reimplementar a conta de recebido/saldo — reusar a regra canônica (inv.#4).
- NÃO mudar os outros 3 tipos de export (produto/aviamento/insumo).
- NÃO criar dado novo de banco (tudo derivável).

## Decisões travadas (dono, 08/dez)

1. **Grão: agregado nos DOIS níveis** — total por artigo (nível 1) e por cor (nível 2). As OCs de
   tecido têm `variante_tecido_id`, então dá pra somar por cor; o nível 1 soma todas as cores.
2. **Regra canônica (inv.#4 / `saldo_oc_item_m`):** `recebido` = só de OC `status='recebido'`,
   kg→m via rendimento, sem cancelado, reposição-de-troca = 0; `a-receber` = pedido ainda não
   recebido (inclui OC encomendada); `pedido` = total pedido (kg→m). Não diverge do estoque.
3. **Todas as colunas no seletor**, desligáveis (o dono escolhe na hora). Famílias:
   - **OC:** Pedido (m) · Recebido (m) · A receber (m)
   - **Estoque:** Físico (m) · Previsto (m) · Reservado (m) — do `_estoque_tecido_core`
   - **CQ:** CQ OK (m) · CQ Pendente (m) · CQ Alerta (m) — os 3 buckets da frente de CQ do tecido
   - **Compras:** Nº de OCs · Cancelado (m) · Última entrega (data)

## Como o sistema funciona hoje (levantado 08/dez)

- Exportar dados: `ExportarDados.tsx` (seletor de colunas genérico `:546-653`, checkbox por coluna +
  níveis, persistido por usuário via `useUserPref`). 4 tipos; tecido = `drivers/tecido.tsx` → RPC
  `exportar_tecidos`/`_exportar_tecidos_core` (migration `20261212100000_exportar_por_tipo.sql`).
- Catálogo de colunas do tecido = `CAMPOS_TECIDO` (`src/lib/exportar/campos-por-tipo.ts:14-31`),
  que DEVE casar byte-a-byte com o `v_catalogo` do core SQL (anti-drift
  `tests/unit/exportar-campos-por-tipo.test.ts`). Cada coluna: chave / rótulo / `soVariante?`.
- Níveis do tecido (`drivers/tecido.tsx:9-12`): 1 (artigo) / 2 (variante). Linha do export: nível 1 =
  1 por artigo; nível 2 = 1 por variante.
- Core = por ARTIGO (nível 1, EXISTS por categoria, nunca join → nunca duplica) e por VARIANTE
  (`variantes_tecido`). `ocs_tecido_itens` NÃO é lido hoje pelo export.
- Dado-fonte: `ocs_tecido_itens` (quantidade_pedida/recebida, variante_tecido_id, cancelado,
  substitui_item_id, cq_ok, cq_alerta_status) + `ocs_tecido` (status, data_entrega) + `artigos`
  (rendimento, unidade_medida). Regra canônica = `saldo_oc_item_m` (`20261021100000`). Estoque =
  `_estoque_tecido_core` (`20261025100000`), por variante. CQ = frente de CQ (3 buckets no core,
  spec `2026-12-08-cq-tecido-estado-design.md`).

## Abordagem (única sensível)

O seletor já é genérico → a mudança é **só dados**: acrescentar colunas ao catálogo (TS + SQL) e o
core passar a calcular os agregados. Decisão de onde vem cada número:

- **OC (pedido/recebido/a-receber) e Compras (nº OCs/cancelado/última entrega):** novo sub-agregado
  no `_exportar_tecidos_core` que soma `ocs_tecido_itens` por artigo (nível 1) e por variante
  (nível 2), aplicando a regra canônica. ⚠️ **Reusar a lógica de `saldo_oc_item_m`/inv.#4** (kg→m,
  status, cancelado, reposição) — não reescrever a conta (senão diverge). Se der, chamar o helper;
  senão, replicar a MESMA fórmula com teste de paridade contra o estoque.
- **Estoque (físico/previsto/reservado) e CQ (3 buckets):** vêm do `_estoque_tecido_core` (por
  variante). O export junta por `variante_tecido_id` (nível 2) e soma as variantes (nível 1).
  ⚠️ **Dependência de LOTE:** a frente de CQ já adiciona os 3 buckets de CQ ao core — o export
  consome esses mesmos campos. Coordenar no kit: o core sai numa CREATE OR REPLACE consolidada.

Rejeitada: calcular tudo no driver TS a partir de SELECTs crus → duplicaria contas do core/saldo
(drift, fere inv.#4). O cálculo fica no SQL, fonte única.

## Desenho

### Catálogo (TS ⇄ SQL)
Acrescentar a `CAMPOS_TECIDO` (`campos-por-tipo.ts`) e ao `v_catalogo` do core as chaves novas, com
`soVariante` onde fizer sentido (as colunas existem nos 2 níveis: nível 1 = total do artigo,
nível 2 = da variante). Atualizar o anti-drift `exportar-campos-por-tipo.test.ts`. Rótulos PT-BR.
Chaves propostas (nomes finais no plano): `oc_pedido_m`, `oc_recebido_m`, `oc_a_receber_m`,
`est_fisico_m`, `est_previsto_m`, `est_reservado_m`, `cq_ok_m`, `cq_pendente_m`, `cq_alerta_m`,
`oc_qtd`, `oc_cancelado_m`, `oc_ultima_entrega`.

### Core (`_exportar_tecidos_core`)
- Sub-agregado de OC por artigo e por variante (regra canônica), juntado ao SELECT dos 2 níveis.
- Join aos buckets de estoque/CQ do `_estoque_tecido_core` por `variante_tecido_id` (nível 2) e
  somados por artigo (nível 1).
- As colunas só são computadas/retornadas quando selecionadas (como o core já faz com o catálogo),
  pra não pesar o export quando a pessoa não pede.

### Driver / UI
`drivers/tecido.tsx` e `ExportarDados.tsx` não mudam de estrutura — só herdam as colunas novas do
catálogo. Agrupar as novas por seção no seletor (OC / Estoque / CQ / Compras) via o `grupo` que o
seletor já suporta (hoje só o produto usa; tecido passa a usar).

## O que fica para o builder
- Nomes/rótulos finais das 12 colunas e seus grupos no seletor.
- Reusar o helper `saldo_oc_item_m` vs replicar a fórmula com teste de paridade (decidir no plano
  pela forma que não duplica a conta).
- "Última entrega" = data da OC recebida mais recente do tecido/cor (confirmar formato de data).
- Coordenar a CREATE OR REPLACE do `_estoque_tecido_core` com a frente de CQ (um core consolidado).

## Verificação
- Prévia 5190: exportar tecido com as colunas novas ligadas; conferir que recebido/a-receber/estoque
  batem com a tela de Estoque e com o Plan.Tecido do mesmo tecido (regra canônica).
- Teste SQL (cópia local): paridade do recebido/saldo do export vs `saldo_oc_item_m`/estoque;
  soma por artigo = soma das variantes; nível 2 por cor correto.
- Anti-drift catálogo TS⇄SQL. build + tsc.

## Deploy
- Banco ANTES do site (core + RPC mudam). 1 migration (CREATE OR REPLACE `_exportar_tecidos_core`
  + catálogo). Vai no LOTE de tecido+PDF, coordenada com o core de CQ/estoque.
