# Exportar dados › Produto EDITÁVEL (gravar no banco, por permissão) — Design

**Data:** 25/nov/2026 · **Frente:** aba lateral "Exportar dados", tipo Produto — tornar a prévia editável · **Branch:** `feature/plan-tecido-a1`
**Tipo:** arquitetural, RISCO ALTO (escrita em massa em `modelos`). Última da série Exportar; vai no deploy ÚNICO com as outras.
**Base:** as 3 levas anteriores do Exportar (fluxo, serviços+prévia, UX) prontas na branch. Esta redefine o `_core` de novo e cria 1 RPC de escrita.

## 1. Problema e objetivo
A tela "Exportar dados" é SÓ LEITURA (prévia + baixar CSV/XLSX). O dono quer EDITAR valores do produto direto numa grade e
GRAVAR no banco, respeitando VER/EDITAR por permissão. Edição em massa estilo planilha. Sucesso = o gestor corrige nome/preço/
medidas/NCM/taxonomia de vários produtos e salva, com segurança (travas respeitadas) e sem sobrescrever edição alheia.

### ⚠️ MUDANÇA DE RUMO (25/nov, aprovada): aba NOVA "Visão Geral", Exportar dados INTOCADO
O dono decidiu **NÃO** tornar "Exportar dados" editável. A tela "Exportar dados" fica EXATAMENTE como está (só-leitura +
Baixar). A edição/gravação nasce numa **aba NOVA "Visão Geral"** — a MESMA tela (mesmo seletor tipo/colunas/níveis/coleção +
prévia), porém **sem botão Baixar** e **com edição inline (tipo Produto) + botão Salvar**. É a cópia funcional do Exportar
dados trocando "Baixar" por "editar+Salvar". Implementação: `ExportarDados` ganha um prop `modo: "exportar" | "visao-geral"`
(modo exportar = Baixar + só-leitura; modo visao-geral = editável no tipo Produto + Salvar, sem Baixar). Banco (T1/T2) e o
catálogo/edição inline (T3/T4) servem os dois sem mudança — T3/T4 já deixaram a `PreviaTabela` com props de edição OPCIONAIS.
- **Sidebar:** novo item "Visão Geral" ENTRE "Expedição & Logística" e "Financeiro" (grupo Operação). Novo `ModuleDef`
  `visao_geral` em `permissions-catalog.ts` (página própria, permissão separada de ver/editar, bypass normal de admin), entrada
  em `nav.ts` (`MODULE_META`, sem `PAGE_URLS` = link direto), rota nova `src/routes/_authenticated/visao-geral.tsx`, página
  `VisaoGeralPage` (irmã da `ExportarDadosPage`) chamando `<ExportarDados modo="visao-geral" />`.
- **FUTURA (não esta frente):** editor do side menu em Config da Loja (seções/ordem/separadores/distribuição) — registrado na
  memória, NÃO implementar aqui.

## 2. Decisões do dono (travadas)
| # | Decisão |
|---|---------|
| 1 | **Editável = campos de PRODUTO (nível 1/SKU)** de `modelos`: nome, preco_venda, preco_atacado, preco_anterior, peso_kg, ncm, titulo_pagina, descricao_produto, comprimento_cm, largura_cm, altura_cm, subcolecao **+ TAXONOMIA** (categoria_principal_id, subcategoria1_id, subcategoria2_id, colecao/colecao_id, linha_id). Variante (cor/tamanho), serviços, derivados (custo/fluxo/status) = SÓ LEITURA. |
| 2 | **Salvar = botão** que manda SÓ o tocado; relato "N salvos / N conflito / N erro". |
| 3 | **Concorrência = rev/P0409 POR produto** (não "último vence"). |
| 4 | **Prévia = 50 itens COM PAGINAÇÃO**; o Salvar grava só o tocado. |
| 5 | **Célula travada** (Integração travada, preço comprado derivado, preço sem permissão) = esmaecida/só-leitura com motivo (tooltip); servidor recusa como rede. |

## 3. O que já existe e é REUSADO
- **Leitura:** `_exportar_produtos_core` (migration mais recente que o define: `20261214100000`) já tem `(r.mo).id` e `(r.mo).rev` no loop — só não os expõe por linha. `modelos.rev`/`modelos.origem` existem.
- **Molde da RPC de escrita:** `integracao_salvar(_itens jsonb)` (`20261007140000`) — loop `{modelo_id, rev, campos}`, `FOR UPDATE`, `rev IS DISTINCT FROM` → P0409, UPDATE só das colunas presentes, teto 50. NÃO liga GUC → os gates de preço mordem (o que queremos).
- **Portão da aba:** `_integracao_exige`/`_exportar_exige` (a aba exige `exportar_dados`). **Page-guard:** `_seg_exige_pagina(...)` (S3d) — a RPC DEFINER chama ela mesma (o gatilho `trg_aaa_seg_pagina` só morde cliente).
- **Travas que disparam sozinhas (NÃO reimplementar):** `fn_modelo_preco_venda_gate` (preço, 42501), `trg_zz_integracao_trava*` (42501 integracao_travado), `trg_modelo_espelho_categoria` (P0001 categoria_acessorio_com_pedido), B1b preço comprado derivado (42501 preco_comprado_derivado).
- **Molde UI+save:** "Lista tipo Excel" de Cadastro › Tecidos — `src/lib/tecido-grade/colunas.ts` (`ColunaGrade` com `escopo`+`editavel`), `src/lib/tecido-grade/salvar.ts` (`salvarEmOrdem` lote parcial + `textoResultadoSalvar` "N salvos/N conflito/N erro" + P0409_LOCAL).
- **Merge/P0409:** `src/lib/integracao/rascunho.ts` + `src/lib/colab/merge.ts` (mergeDraft).
- **Permissão front:** `canView`/`canEdit` (useAuth), `src/lib/preco-permissao.ts`, `_pode_ver_custos()`, `ReadOnlyScope`.
- **Dropdowns taxonomia:** `buscarOpcoesColecao` (`src/lib/opcoes-colecao.ts`) + selects de categoria/linha já existentes; pré-checagem `conferirCategoriaAcessorioPedido` (`src/lib/categoria-card-produto.ts`).
- **Grade:** `src/components/exportar/PreviaTabela.tsx` (reordenável/congelável/largura, prefs por usuário) — a edição inline encaixa NELA.

## 4. Banco
### 4a. Leitura — migration `20261215100000_exportar_linha_id_rev.sql` (CREATE OR REPLACE do `_core`)
- Nas linhas do NÍVEL 1 (v_pai), acrescentar chaves reservadas: `_modelo_id` (`(r.mo).id`), `_rev` (`(r.mo).rev`), `_origem` (`(r.mo).origem`), `_integracao_estado` (travado/integravel/integrado/livre — fonte: a função/coluna que a Integração usa; confirmar na implementação). Não altera `colunas`/campos pedidos; a grade lê as reservadas para id/rev/trava. Níveis 2/3 NÃO recebem (edição é por produto).
- Acrescentar parâmetro `_offset integer DEFAULT 0` (paginação); ORDER BY estável no `v_ids` (já existe — manter/garantir). `_limite`+`_offset`.
- Guarda-por-marcador (md5 muda) + grants/IDOR byte-a-byte; posterior à `20261214100000`.
### 4b. Escrita — migration `20261215110000_exportar_salvar_produtos.sql`
- `exportar_salvar_produtos(_itens jsonb) RETURNS jsonb`, DEFINER, search_path=public, REVOKE dos 3 + GRANT service_role/authenticated conforme padrão; no molde de `integracao_salvar`:
  - Portão: `_exportar_exige(true)` (ou o que a aba usa) + `_seg_exige_pagina('criacao_planejamento','criacao_desenvolvimento')`.
  - Loop `FOR v_item IN jsonb_array_elements(_itens)`: valida `modelo_id` (uuid da loja), `FOR UPDATE` em `modelos`, `rev IS DISTINCT FROM` → marca item como `conflito` (P0409 por item, NÃO aborta os outros); UPDATE só das colunas da **lista FECHADA** (campos editáveis do dono) presentes em `campos`.
  - **NÃO liga GUC**; **NÃO pré-checa** integração/preço/categoria — deixa os GATILHOS recusarem (captura EXCEPTION por item → `status:erro, motivo:<sqlstate/mensagem ASCII>`). Teto 50 itens/chamada.
  - Taxonomia: valida FK na mesma loja antes do UPDATE; o espelho/acessório (gatilho) recusa o que precisar.
  - Retorno: `jsonb_agg({modelo_id, status: salvo|conflito|erro, rev_novo?, motivo?})`. Mensagens ASCII.
- Rollback: DROP da RPC de escrita; o `_down` da leitura devolve o corpo da `20261214100000`.

## 5. Front
- **T3 Catálogo editável** `src/lib/exportar/colunas-editaveis.ts`: por chave de `CAMPOS_EXPORT`, `{editavel, escopo:"produto"|"variante"|"servico"|"derivado"}` — só produto-nível-1 editável; dropdown nos de taxonomia.
- **T4 Edição inline** na `PreviaTabela.tsx`: 3 estados de célula — editável (input/`DateField`/`MoneyInput`), só-leitura, travada (esmaecida + tooltip do motivo de `_integracao_estado`/origem/permissão). "Linhas sujas" (Set de modelo_id tocados + campos).
- **T5 Dropdowns taxonomia** reusando `buscarOpcoesColecao` + selects existentes; pré-checar `conferirCategoriaAcessorioPedido` ao trocar categoria (aviso).
- **T6 Paginação 50** (usa `_offset`); navegação por páginas na prévia.
- **T7 Salvar + relato**: botão manda só o tocado (`{modelo_id, rev, campos}`) via `exportar_salvar_produtos`; `salvarEmOrdem`/`textoResultadoSalvar`; P0409 por linha (linha avisa "recarregue", merge opcional); re-lê rev após salvar.
- Permissão: `canEdit`/`preco-permissao.ts`/`_pode_ver_custos()` escondem/travam na tela; servidor é a rede.

## 6. Verificação
- Integração (cópia local 54422, txn revertida): `exportar_salvar_produtos` grava campo editável (rev avança); recusa campo travado (integracao_travado/preço/categoria_acessorio_com_pedido) com motivo por item; P0409 quando rev diverge; multi-tenant (id de outra loja = erro, não vaza); teto 50.
- Front: build + tsc; prévia 5190 — editar nome/preço/ncm/categoria em produtos, salvar, ver relato "N salvos/N conflito"; célula travada esmaecida; sem permissão de preço → preço só-leitura; paginação de 50.
- Deploy: banco ANTES do site; `vite build` antes do `wrangler`; no deploy ÚNICO com as outras frentes. Migrations 20261215* posteriores às 20261213/14.

## 7. Segurança / limites
- Escrita só por RPC DEFINER (UPDATE cru é barrado pelo S3d). Portão aba + página; multi-tenant por `get_user_tenant_id()` (não confiar em id de parâmetro). Travas disparam sozinhas (defesa em profundidade). Teto 50/chamada, 1 produto/item, salva só o tocado.
- Preço de comprado = só-leitura na grade (origem revenda/importado). `preco_anterior` exige a seção de preço. Custo/derivados nunca no payload.

## 8. Entregas / fora de escopo
- **Esta:** editar campos de produto nível-1 + taxonomia na prévia, salvar o tocado com rev/P0409, prévia 50 paginada, célula travada.
- **Fora:** editar variante (cor/tamanho/SKU), serviços (`modelo_servico_mo`), colar TSV/linhas novas (a grade de Tecidos tem; aqui não), editar derivados.
- **Anotado (não desta frente):** duas migrations com timestamp `20261213100000` (uma untracked `_carga_subcategorias_tecido_averara.sql`) — renomear antes do próximo deploy.

## 9. Riscos / limites aceitos
- Preço de comprado derivado "parece editável" → só-leitura na grade. Trava de Integração por produto → `_integracao_estado` por linha. rev velho entre ler e salvar → P0409 por produto. Dropdown de categoria dispara espelho PA/PI → pré-checar + gatilho recusa. Teto de escrita 50.
