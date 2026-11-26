# Exportar / Visão Geral — Tamanhos como COLUNAS de grade (quantidade) — Design

**Data:** 26/nov/2026 · **Frente:** Exportar dados + Visão Geral — tamanhos viram colunas de quantidade (planejada e real) por cor · **Branch:** `feature/plan-tecido-a1` (worktree `exportar-editavel`, por cima da frente "Visão Geral editável")
**Tipo:** arquitetural, RISCO MÉDIO-ALTO (muda o shape da leitura do Export com colunas DINÂMICAS; escrita de grade só para revenda nesta frente).
**Base:** a frente "Exportar dados › Produto EDITÁVEL / Visão Geral" (spec `2026-11-25-exportar-produto-editavel-design.md`) — PRONTA, SHIP, não publicada. Esta é a continuação natural (o terreno editável já existe).

## 1. Problema e objetivo
Hoje a prévia do Export tem 3 níveis (1 produto / 2 até cor / 3 até tamanho), e tamanho vira 1 LINHA. O dono quer ver a **grade**: tamanhos como COLUNAS de QUANTIDADE, uma linha por cor. Sucesso = o gestor marca "Quantidade planejada/real" em "2. Colunas", vê a grade cor×tamanho com as quantidades ao lado das colunas de produto que escolheu, exporta (Exportar dados) e, na Visão Geral, edita a quantidade PLANEJADA (onde o caminho existe) e salva.

## 2. Decisões do dono (travadas)
| # | Decisão |
|---|---------|
| 1 | **Quantidade = planejada E real** (as duas). |
| 2 | **Vale nas DUAS telas:** Exportar dados (leitura/baixar) E Visão Geral (editável). |
| 3 | **Grade NÃO é nível nem modo** — são **campos selecionáveis em "2. Colunas"**. |
| 4 | **Linha = cor + tamanhos (quantidade) + as colunas de produto escolhidas** (preço, NCM, taxonomia…), repetidas por cor. |
| 5 | **Seletor enxuto = 2 MESTRES** no grupo "Grade": "Quantidade planejada (por tamanho)" e "Quantidade real (por tamanho)". Marcar um expande as colunas de tamanho daquele tipo. |
| 6 | **Plan e real juntas = DUAS colunas por tamanho** (`38 (plan)` / `38 (real)`), cada valor na sua coluna (bom p/ exportar). |
| 7 | **Edição:** só a PLANEJADA é editável, e SÓ para produto `revenda` (caminho pronto `_salvar_grade_revenda_core`). Interno/importado = planejada só-leitura **com motivo** ("edição de grade por aqui só para revenda") até uma frente futura de RPC de grade geral. **A REAL é SEMPRE só-leitura** (derivada da produção/CQ). |
| 8 | **Ler para TODOS** (planejada+real como colunas em qualquer produto); **editar só onde dá** (revenda, planejada). |

## 3. O que já existe e é REUSADO
- **Planejada:** `modelo_grades.grades` jsonb `{tamanho: qtd}` por `variante_numero` (= `ordem` da variante). `grade_total`.
- **Real (DERIVADA, não editável):** `cad_grades.grades_reais` jsonb por `variante_numero`, derivada de `producao_terceirizados.grade_detalhe` via `_aplicar_reais_do_grade_detalhe` (`max(0, recebida−defeito)`). Fonte canônica = `grade_detalhe`; a tela lê o espelho `cad_grades.grades_reais`.
- **Tamanhos:** catálogo POR LOJA `tenant_config.tamanhos_grade` (array ordenado de `"Numero|Letra"`); a ORDEM define a ordem das colunas. Chave = o par `"40|M"`. `tamanho_tipo` (letra|número) por modelo escolhe o lado exibido. Parser `src/lib/tamanho.ts` (`parseTamanho`/`ladoTamanho`).
- **Escrita planejada (revenda):** `salvar_grade_revenda(_modelo_id, _grades, _rev_base)` / `_salvar_grade_revenda_core` (`20260811130000`) — payload `[{variante_numero, grades, grade_total}]`, DELETE+reinsert da grade do modelo, trava `rev` (P0409), só `origem='revenda'`.
- **Export (leitura):** `_exportar_produtos_core` (`20261215100000`) — o nível 2/3 já itera cor×tamanho (`_skus_calc_ref_tipo` dá `variante_ordem`/`tamanho_key`); NÃO traz quantidade hoje. Retorno `{colunas, total, niveis}`; o front renderiza data-driven por `previa.colunas` + `rotulos: Map`.
- **Export (escrita editável):** `exportar_salvar_produtos` (`20261215110000`) — lista FECHADA de colunas de `modelos` (NÃO comporta grade); relato por item {salvo|conflito|erro}. A grade terá CANAL PRÓPRIO.
- **Front editável:** `colunas-editaveis.ts` (`EDITAVEL_BY_KEY`, `ehEditavel`, `CHAVE_ESCRITA_EXPORT`), `PreviaTabela.tsx` (render data-driven, edição inline 3 estados), `salvar-produtos.ts` (`montarItens`/`salvarProdutos`/`normalizarNumerico`). Aviso de nível (molde "serviço só no nível SKU", `servico-nivel.ts`). Grupos de "2. Colunas" (`CampoExport.grupo`).
- **Padrão de grade editável (referência):** `useGradeComprado.ts` (`gradeRevenda`, `setCelulaGradeRevenda`, totais, seed de `modelo_grades`) + `ProdutosGradeTabela.tsx`.

## 4. Banco
### 4a. Leitura — nova migration (CREATE OR REPLACE do `_core`)
- No nível COR (v_l2), juntar por `(modelo_id, variante_ordem, tamanho_key)`: `modelo_grades.grades->>tam` (planejada) e `cad_grades.grades_reais->>tam` (real). Mapear `variante_ordem` ↔ `modelo_grades.variante_numero` (= ordem) e ↔ `cad_grades.variante_numero`.
- Emitir COLUNAS DINÂMICAS só quando o campo-mestre vier em `_campos`: `gplan__<tam>` (planejada) e/ou `greal__<tam>` (real), 1 por tamanho da loja presente na grade do produto. As chaves entram em `colunas` e nos valores da linha-cor. Rótulo = o lado do `tamanho_tipo` + sufixo "(plan)"/"(real)".
- Os 2 mestres (`grade_qtd_planejada`, `grade_qtd_real`) são o que o front manda em `_campos`; o `_core` os EXPANDE nas colunas por tamanho (os mestres não viram coluna própria). `v_campos` do retorno lista as colunas dinâmicas expandidas (na ordem de `tamanhos_grade`).
- Guarda-por-marcador (md5 muda); posterior às `20261215*`. Grants/IDOR inalterados (lê só a loja do modelo).
### 4b. Escrita (planejada, revenda) — nova migration (RPC)
- `exportar_salvar_grades(_itens jsonb) RETURNS jsonb`, DEFINER, no idioma de `exportar_salvar_produtos`: `_itens = [{modelo_id, rev, grades:[{variante_numero, grades:{tam:qtd}}]}]`; por item: FOR UPDATE em `modelos` (tenant = `get_user_tenant_id()`), `rev IS DISTINCT FROM`→conflito; `_seg_exige_pagina(...)`; **recusa se `origem <> 'revenda'`** (motivo `grade_so_revenda`, status erro) e demais travas (enviado ao corte / Integração) disparam sozinhas; chama `_salvar_grade_revenda_core`. Relato por item {salvo|conflito|erro, motivo}. Teto 50. ASCII. REVOKE dos 3 + GRANT authenticated/service_role. NOTIFY pgrst.
- (Alternativa avaliada: estender `exportar_salvar_produtos` p/ aceitar `grades`. REJEITADA — mistura lista fechada de `modelos` com grade; canal próprio é mais limpo e testável.)

## 5. Front
- **Catálogo "2. Colunas":** grupo novo "Grade" com 2 campos-mestre (`grade_qtd_planejada`, `grade_qtd_real`) em `CAMPOS_EXPORT` (ou um catálogo paralelo do tipo produto). O front manda os mestres em `_campos`; a prévia volta com as colunas dinâmicas `gplan__*`/`greal__*` em `previa.colunas` (render data-driven já cobre).
- **Editabilidade:** `colunas-editaveis.ts` classifica `gplan__*` como editável (escopo "grade", entrada numérica) e `greal__*` como derivado/só-leitura. `ehEditavel` para `gplan__*`: editável só quando `origem==='revenda'` E não travado (Integração/enviado ao corte) — senão esmaecida com motivo. `greal__*` nunca editável.
- **Linha = cor:** marcar um mestre de grade exige a prévia no nível COR. Reusar o padrão de aviso + botão (como "Mostrar SKU"): se marcar grade sem o nível cor, avisar "A grade aparece no nível Cor" + botão que ajusta os níveis. Grade só no nível cor (níveis 1/3 não expandem grade).
- **Edição + Salvar:** a célula `gplan__*` editável grava em `sujas` uma estrutura de grade por (modelo_id, variante, tamanho); o Salvar da Visão Geral manda via `exportar_salvar_grades` (canal separado do `exportar_salvar_produtos`) — relato "N salvos / N conflito / N erro" somado. A real nunca entra no payload.
- **Permissão:** mesma da Visão Geral (ver tela) + a edição segue o servidor (page-guard + só revenda).

## 6. Verificação
- Integração (cópia local, txn revertida): leitura devolve `gplan__<tam>`/`greal__<tam>` na linha-cor com as quantidades certas (planejada de `modelo_grades`, real de `cad_grades.grades_reais`); produto sem grade = colunas vazias; `exportar_salvar_grades` grava a planejada de REVENDA (rev avança), RECUSA interno/importado (`grade_so_revenda`), recusa enviado ao corte / Integração (trava), P0409 em rev divergente, multi-tenant.
- Front: build + tsc; prévia 5190 — marcar "Qtd planejada"/"Qtd real", ver a grade cor×tamanho (2 colunas por tamanho), editar uma célula de revenda e salvar (relato), célula de interno esmaecida com motivo, real sempre só-leitura; aviso de nível cor.
- Deploy: banco ANTES do site; no lote único com as demais frentes do Export.

## 7. Segurança / limites
- Leitura por `_core` (REVOKE dos 3); lê só a loja do modelo. Escrita só por RPC DEFINER; page-guard; só `origem='revenda'` nesta frente; travas (corte/Integração) disparam sozinhas. Teto 50. A grade real nunca é escrita (derivada).

## 8. Entregas / fora de escopo
- **Esta:** tamanhos como colunas de quantidade (planejada+real, 2 col/tam) nas 2 telas; edição da planejada SÓ revenda; aviso de nível cor.
- **Fora (frente futura):** RPC de escrita de grade para INTERNO/IMPORTADO (precisa lidar com BOM/corte); editar grade real (não se aplica); grade no Exportar dados é só leitura/baixar (sem edição lá — edição é da Visão Geral).

## 9. Riscos / limites aceitos
- Colunas DINÂMICAS no `_core` (md5/guarda; mapeamento variante_ordem↔variante_numero↔tamanho). Interno/importado planejada só-leitura (limite aceito desta frente). Real derivada pode divergir de `cq_variantes` em casos legados (já documentado no CLAUDE.md). Marcar grade fora do nível cor = aviso, não erro.
