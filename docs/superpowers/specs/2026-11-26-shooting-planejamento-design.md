# Shooting (foto + data) POR COR — remodelagem — Design

**Data:** 26/nov/2026 · **Frente:** o shooting (status "foto sim/não" + "data de shooting") é POR COR/variante; entra na GRADE do Sheet e no nível COR do Export/Visão Geral; a versão por produto/SKU sai · **Branch:** `feature/plan-tecido-a1` (worktree `exportar-editavel`)
**Tipo:** arquitetural, RISCO MÉDIO-ALTO (remodela o dado do shooting; refaz parte das Fases 1/2 ANTES de publicar; RPC nova de escrita com gate de página).
**Base:** Fases 1/2 (NÃO publicadas) criaram `data_shooting` ESCALAR em `modelos` + Export/Sheet/Lançamentos. Esta spec REORIENTA: a data é por cor, não por produto. Ver `.superpowers/sdd/2026-11-26-exportar-tecido-shooting/REORIENTACAO-shooting-por-cor.md`.

## 1. Problema e objetivo
O shooting tem DOIS atributos — "foto feita?" (sim/não) e "data de shooting" — e AMBOS são POR COR (variante), não por produto. Hoje: a foto já é por cor (`controle_qualidade.fotografado_variantes {ordem:true}`); a data foi criada ERRADA como escalar (`modelos.data_shooting`, Fase 1). Objetivo: unificar foto+data por cor, editável no Sheet (na grade, linha da cor) e em Lançamentos; refletido no Export/Visão Geral (nível cor). NÃO existe "data geral do produto".

## 2. Decisões do dono (travadas)
| # | Decisão |
|---|---------|
| 1 | **Foto (sim/não) e Data de shooting são POR COR** (variante). Juntas. Não há valor por produto. |
| 2 | **Onde mora:** expandir no CQ — a foto por variante passa de `{ordem:true}` para incluir a data: estrutura `{ordem: {foto:bool, data:date|null}}` (coluna nova `shooting_variantes` jsonb em `controle_qualidade`, para NÃO quebrar `fotografado_variantes` de uma vez; ver §4). Migra o dado de foto existente. |
| 3 | **Sheet:** foto + data por cor entram na GRADE, na LINHA da COR (não por tamanho/célula). 2 controles por cor (toggle foto + DateField). Editável. |
| 4 | **Export/Visão Geral:** Data de shooting e Shooting são colunas do **nível COR** (por variante). A versão por SKU/produto (escalar) **deixa de existir**. |
| 5 | **Edição do status/data fora de Lançamentos:** RPC nova DEFINER com gate `criacao_planejamento` OU `producao_lancamentos` (a trava `fn_seg_pagina_controle_qualidade` exige Lançamentos p/ escrita direta; a RPC DEFINER contorna e faz o próprio gate). Merge no servidor (estado completo por variante, não apaga cor não tocada). |
| 6 | **Edição em massa e aba Lista: FORA de escopo por ora.** Focar Sheet (grade por cor) + Export/Visão Geral (nível cor). |
| 7 | **Desfazer Fase 1/2 (não publicada):** remover `modelos.data_shooting` escalar e tudo que depende dela (Export escalar, `exportar_salvar_produtos.data_shooting`, `salvar_card_planejamento.c_header_ok.data_shooting`, InfoGeraisSecao DateField escalar). Nada em produção depende — é refazer migrations na branch. |

## 3. O que já existe e é REUSADO
- **Foto por variante:** `controle_qualidade.fotografado_variantes` {ordem:true}; 1 CQ por modelo via cad; agregado inline em Lançamentos (`expedicao.lancamentos.tsx:180-182,607-609`); grant UPDATE a authenticated + trava `fn_seg_pagina_controle_qualidade` (exige página `producao_lancamentos`).
- **Sheet grade/cor:** a grade do Sheet (cor×tamanho) + `FotoPorCorSecao` (variantes por `ordem`+cor). A data+foto por cor entram na LINHA de cor da grade (ou numa seção por cor). `_variante_ordem` = a chave.
- **Export nível cor:** `_core` (20261216130000) já põe `shooting_status` por variante no nível cor + `_cq_id` na linha de cor. A `data_shooting` por cor segue o MESMO caminho (nível cor, não escalar).
- **DateField** (ISO).
- **Fases 1/2 a desfazer:** migrations 20261216125000 (coluna+lista fechada), 20261216130000 (leitura — a parte escalar da data), 20261216140000 (c_header_ok) + front (InfoGeraisSecao DateField, catálogo data_shooting escalar).

## 4. Banco
### 4a. Estrutura por cor (foto + data)
- Nova coluna `controle_qualidade.shooting_variantes jsonb NOT NULL DEFAULT '{}'` = `{ "<ordem>": {"foto": true, "data": "yyyy-mm-dd"} }` (só entradas com foto true OU data; limpa o resto). Migrar o `fotografado_variantes` atual → `shooting_variantes[ordem].foto`. `fotografado_variantes` fica como está por ora (Lançamentos ainda a usa; sincronizar OU migrar Lançamentos também — decidir na task: o mais limpo é Lançamentos passar a ler/gravar `shooting_variantes.foto` e `fotografado_variantes` virar derivada/legada). ⚠️ avaliar o impacto em Lançamentos (o toggle de foto lá) — provavelmente Lançamentos também passa a usar a estrutura nova (foto), mantendo a data opcional.
- RPC `shooting_definir(_modelo_id uuid, _por_variante jsonb) RETURNS jsonb` DEFINER: `_por_variante` = `{ordem: {foto:bool, data:date|null}}` (toggles/valores); lê o estado atual do CQ, aplica (merge, estado completo por variante preservando cor não tocada), grava `shooting_variantes` (+ sincroniza `fotografado_variantes` se mantida). Gate `_seg_exige_pagina('criacao_planejamento','producao_lancamentos')`; tenant por `get_user_tenant_id`; 1 CQ por modelo; sem CQ → erro ASCII. REVOKE dos 3 + GRANT authenticated/service_role. NOTIFY pgrst.
### 4b. Leitura no `_core` (Export)
- Refazer a parte da data: remover `data_shooting` escalar (nível 1); acrescentar `shooting_data` (ou manter `data_shooting` mas por COR) no nível COR, de `shooting_variantes[ordem].data`. `shooting_status` (foto) já é nível cor — passa a ler de `shooting_variantes[ordem].foto` (ou segue de fotografado_variantes se mantida). `_cq_id` na linha de cor permanece.
### 4c. Desfazer o escalar
- `exportar_salvar_produtos`: remover `data_shooting` da lista fechada (não é mais coluna de modelos).
- `salvar_card_planejamento`: remover `data_shooting` de `c_header_ok`.
- `modelos.data_shooting`: DROP (ou deixar inerte e não usar — como não publicou, DROP é limpo). Decidir: DROP na migration da remodelagem.

## 5. Front
- **Sheet:** foto + data por cor na grade/seção por cor (toggle + DateField por variante), gravando via `shooting_definir`. Remover o DateField escalar de InfoGeraisSecao (Fase 2).
- **Export/Visão Geral:** `data_shooting`/`shooting_status` como colunas do nível cor (a data sai do produto). Catálogo: shooting_status + shooting_data no grupo "Shooting", soVariante (nível cor). Render: toggle (foto) + data (texto/DateField) por cor. Edição na Visão Geral via `shooting_definir` (status E data por cor).
- **Lançamentos:** se a estrutura nova substitui a foto, ajustar o toggle de Lançamentos para `shooting_variantes.foto` (e opcionalmente a data). Avaliar na task.
- Remover o que a Fase 1/2 pôs de escalar (BulkEdit não ganhou data ainda — não há o que remover lá; InfoGeraisSecao sim).

## 6. Verificação
- Integração (cópia local): `shooting_definir` grava foto+data por variante com permissão de Planejamento (passa a trava via DEFINER); merge preserva cor não tocada; sem CQ → erro. `_core` devolve foto+data no nível cor; data escalar SAI. Migração do fotografado_variantes → shooting_variantes preserva as fotos. Lançamentos continua marcando foto (via estrutura nova ou sincronizada).
- Front: Sheet edita foto+data por cor na grade; Export/Visão Geral mostram no nível cor; data sumiu do nível produto.
- Deploy: banco ANTES do site; lote único. A remodelagem substitui as migrations da Fase 1/2 (não publicadas) — o kit de deploy usa as novas.

## 7. Segurança / limites
- Escrita do shooting só por `shooting_definir` (gate Planejamento OU Lançamentos; merge estado-completo por variante); IDOR por `get_user_tenant_id`. `fotografado_variantes`/`shooting_variantes` só da loja (RLS do CQ).
- Limite: data por cor (não por tamanho). Massa/Lista fora por ora.

## 8. Fora de escopo
- Edição em massa e aba Lista (Fase futura).
- Data por cor×tamanho (é só por cor).
