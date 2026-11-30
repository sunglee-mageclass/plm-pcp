# Importar — Fase B: reimportar planilha do Exportar + comparação antes→depois — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps: `- [ ]`.

**Goal:** a tela Importar Dados aceita TAMBÉM a planilha baixada do Exportar (produto revenda/importado), casando por REF; e todo item que casa (nos dois formatos) mostra, expandindo a linha, a comparação antes→depois do que será gravado, com os campos não-graváveis marcados "não alterável".

**Architecture:** SÓ FRONT. Detector de formato + adaptador Export→modelo interno da importação (puro) alimentam o MESMO `agregar`/`analisarBanco`/`identificar`/decisão/engine já no ar (45º deploy). Diff antes→depois puro, renderizado num expandir da linha.

**Tech Stack:** React + TanStack, Vitest (unit). Sem Supabase novo, sem migration.

**Spec:** `docs/superpowers/specs/2026-11-27-importar-fase-b-ida-volta-design.md`

## Global Constraints
- SÓ front. NENHUMA migration, nenhuma RPC nova (usa `importar_produto_linha` `_alvo_id`/complementar já no ar).
- Libs novas PURAS (sem React/Supabase): `formato.ts`, `export-adapter.ts`, `comparar.ts`. Testáveis isoladas.
- A reimportação do Export cobre PRODUTO (revenda/importado). "Origem" interno é ignorado (Export de modelo interno não entra). Grade/shooting/custo/fluxo/SKU/serviços = "não alterável" (não gravados).
- Casar por REF desmembrada de "REF / SKU" (parte do nível produto). Produto sem REF que case = novo/parecido (como hoje), com aviso.
- Comparação para TODO item `existe` nos DOIS formatos; nome NUNCA muda no complementar; vazio não apaga; keywords/NCM/tamanho_tipo só quando vêm.
- PT-BR. Commit `git commit --only <arqs> -m "..."` (o `-m` antes da lista; nunca `git add .`), terminando com `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.
- Gates por task: `npx tsc --noEmit` (0) + `npm run build` + os testes da task; a suíte só pode sobrar as 2 falhas pré-existentes de `integracao-tela-fonte`.

## Review Focus
1. Reimportar a MESMA planilha que o Export gerou (revenda + importado) → casa por REF, diff certo, complementa sem apagar.
2. Export só com aba "SKU" (cor×tamanho) → o adaptador reconstrói 1 linha por cor sem duplicar cor; grade vira "não alterável" (não grava).
3. Produto do Export sem REF revelada (ou REF manual que não casa) → vira novo/parecido, avisado — não quebra.
4. Item que casa mas nada muda → "nenhuma alteração" (vira inalterado), não polui o relatório.
5. Planilha do template normal (não-Export) → detector a trata como hoje; a comparação antes→depois também aparece nela para itens que casam.

---

### Task 1: Front — detector de formato + adaptador Export→import (puro)

**Files:**
- Create: `src/lib/import/formato.ts`, `src/lib/import/export-adapter.ts`
- Test: `tests/unit/import-formato.test.ts`, `tests/unit/import-export-adapter.test.ts`

**Interfaces:**
- `detectarFormato(wb): "template" | "export"` — por aba ("Produto"/"Modelo"/… = template; "SKU"/"Até cor" = export) + 1-2 cabeçalhos âncora (rótulos de `CAMPOS_EXPORT` vs `ColumnSpec.header`). Ambíguo/vazio → "template" (padrão seguro).
- `adaptarExportProduto(wb): RawRow[]` (o shape que `parseAba`/`agregar` do descritor de PRODUTO consomem): prefere aba "Até cor" (1 linha/cor); se só "SKU" (cor×tamanho), reconstrói 1 linha por cor (dedup por cor base+apelido) e monta a coluna "Grade" texto só quando a grade for importável (senão deixa vazio — grade não grava nesta fase). Mapeia rótulos→chaves do descritor (ver `MAPA_EXPORT` abaixo), "Origem"→Tipo (interno → descarta a linha), desmembra "REF / SKU"→REF (parte do produto). Colunas derivadas/fluxo entram num campo auxiliar `_exportSoLeitura: Record<rotulo,valor>` na RawRow (lista `COLUNAS_EXPORT_SO_LEITURA`) para a comparação (Task 3) marcar "não alterável".
- `MAPA_EXPORT: Record<rotuloExport, chaveDescritorProduto|null>` (null = só-leitura): Nome, REF/SKU→ref, Origem→tipo, Grupo/Categoria/Sub1/Sub2/Coleção/Subcoleção/Linha, "Categoria do Tecido Principal"→categoria_tecido, Keywords, NCM, Preço de venda/atacado/anterior, dimensões, Título/Descrição, Cor base/apelido; o resto null.
- [ ] Steps: testes (detectar template×export×ambíguo; adaptar "Até cor" e "SKU"; Origem interno descartada; REF desmembrada; derivados em `_exportSoLeitura`) → implementar → tsc+build+unit → commit.

### Task 2: Front — ligar o detector no fluxo de leitura

**Files:**
- Modify: `src/routes/_authenticated/cadastro.importar.tsx` (`lerWorkbook`), `src/lib/import/parse.ts` se preciso (aceitar `RawRow[]` já adaptadas sem reparsear)
- Test: `tests/unit/import-massa.test.ts` (acrescentar caso Export)

**Interfaces:**
- Em `lerWorkbook`: `detectarFormato(wb)`; se "export", roda `adaptarExportProduto(wb)` e injeta as `RawRow[]` no pipeline do descritor de PRODUTO (pulando o `parseAba` da aba "Produto", que não existe no arquivo do Export); os outros tipos ficam vazios (aviso "a planilha do Exportar traz só produtos"). Se "template", fluxo de hoje intacto.
- A UI mostra de qual formato veio (um aviso discreto "Planilha do Exportar — atualizando produtos existentes").
- [ ] Steps: teste (workbook do Export → entidades de produto no pipeline; template intacto) → implementar → tsc+build+unit → commit.

### Task 3: Front — comparação antes→depois (puro) + valores atuais no índice

**Files:**
- Create: `src/lib/import/comparar.ts`
- Modify: os 5 `entities/*.descriptor.ts` (`analisarBanco` passa a carregar os VALORES ATUAIS dos campos comparáveis no `ItemCadastro`, não só os identificadores; leitura em lote)
- Test: `tests/unit/import-comparar.test.ts`

**Interfaces:**
- `compararComAlvo(entidade, itemCadastroAlvo, descritor): { campo, rotulo, de, para, alteravel }[]` — `de` = valor atual; `para` = o que a RPC gravaria (complementar: vazio não muda, nome nunca, keywords/NCM/tamanho_tipo só quando vêm, resto COALESCE). Lista só `de !== para` + os `_exportSoLeitura` presentes como `alteravel:false`. `semAlteracao(diff)` → true quando só há não-alteráveis ou nada muda.
- `analisarBanco`: incluir no `ItemCadastro` os valores atuais (nome, preços, taxonomia [rótulos legíveis], keywords, ncm, dimensões, título/descrição conforme o tipo). Leitura em lote (reusa o que a Task 4 da frente anterior já carrega; só amplia as colunas do select).
- [ ] Steps: testes (só campos que mudam; nome nunca; complementar; não-alterável; semAlteração) → implementar → tsc+build+unit → commit.

### Task 4: Front — expandir a linha com a comparação (tela)

**Files:**
- Modify: `src/components/importar/TabelaAnalise.tsx` (expandir por item `existe`/alvo escolhido), `src/components/importar/IdentificacaoCelula.tsx` ou novo `ComparacaoItem.tsx`
- Test: `tests/unit/import-comparacao-render.test.ts`

**Interfaces:**
- Item `existe` (ou `conflito` após escolher alvo): botão/ícone de expandir → lista `rótulo: atual → novo` dos campos alterados; os "não alterável" em cinza no fim; "nenhuma alteração" quando `semAlteracao`. Usa `compararComAlvo` (Task 3) com o alvo da decisão. Novo/parecido não têm diff.
- Mobile: o expandir empilha; sem overflow novo.
- [ ] Steps: teste de render (expande, lista só alterados, não-alterável em cinza, nenhuma alteração) → implementar → tsc+build+unit → commit.

### Task 5: Verificação + manual

**Files:**
- Modify: `src/lib/manual/conteudo/` (Importar Dados: dá para reimportar a planilha do Exportar; a análise mostra o que muda em cada item que já existe)
- Test: ajustes finais em `tests/unit/import-massa.test.ts` (ida-e-volta Export→adaptar→identificar casa por REF)
- [ ] Steps: gates completos (`npx vitest run tests/unit/import-*` + `tsc` + `build`); manual; commit. Depois whole-branch Opus.
