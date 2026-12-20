# Importar — Fase B: reimportar planilha do Exportar + comparação antes→depois — Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development. Steps: `- [ ]`.

**Goal:** a tela Importar Dados aceita TAMBÉM a planilha baixada do Exportar (produto revenda/importado), casando por REF; e todo item que casa (nos dois formatos) mostra, expandindo a linha, a comparação antes→depois do que será gravado, com os campos não-graváveis marcados "não alterável".

**Architecture:** front + 1 migration. A migration amplia `importar_produto_linha`/`importar_modelo_linha` a gravar preço/dimensões/título/descrição/preço anterior (hoje faltam). O detector de formato + adaptador Export→modelo interno da importação (puro) alimentam o MESMO `agregar`/`analisarBanco`/`identificar`/decisão/engine. Diff antes→depois puro, renderizado num expandir da linha.

**Tech Stack:** React + TanStack, Vitest (unit + integração txn revertida na cópia 54422), Supabase/Postgres (1 migration, guarda-por-md5).

**Spec:** `docs/superpowers/specs/2026-11-27-importar-fase-b-ida-volta-design.md`

## Global Constraints
- 1 migration (amplia as RPCs de importação; banco ANTES do site; campos novos = chaves opcionais do jsonb, site antigo não manda). Cópia local 54422; `psql -v ON_ERROR_STOP=1 -f`; NUNCA `/tmp/dburl.txt`. CREATE/DROP com guarda-por-md5 + `_down`, ACL/portão `_seg_exige_pagina('importar')` preservados.
- Preço do COMPRADO: gravar preço FIXO no produto (`preco_varejo_fixo`/`preco_atacado_fixo`) + recompute — NUNCA `modelos.preco_venda` direto (dá `42501 preco_comprado_derivado`). Preço de venda/atacado INTERNO: `importar_modelo_linha` (gate de permissão no complementar). `preco_anterior`/preço interno sem permissão → linha recusada com aviso. Dimensões/título/descrição: UPDATE direto em `modelos` (trava só Integração + CHECK). Vazio NÃO apaga.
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

### Task 0: Banco — ampliar importar_produto_linha / importar_modelo_linha (preço/dims/título/descrição/preço anterior)

**Files:**
- Create: `supabase/migrations/20261201100000_importar_campos_produto_modelo.sql` + `supabase/rollback/20261201100000_importar_campos_produto_modelo_down.sql`
- Test: `tests/integration/importar-campos-ampliados.test.ts`

**Interfaces:**
- Estado vivo (produção/cópia, md5 do 45º): `importar_produto_linha(jsonb,jsonb,text,uuid,boolean)` = f5191b6d; `importar_modelo_linha(jsonb,jsonb,uuid,boolean)` = c49bef6b. Confirmar antes.
- `importar_modelo_linha`: passa a aceitar no `_cabecalho` (criar E complementar) `preco_anterior`, `peso_kg`, `comprimento_cm`, `largura_cm`, `altura_cm`, `titulo_pagina`, `descricao_produto` (NCM já). `preco_venda`/`preco_atacado` já gravam. Regra: chave ausente/vazia = mantém (NULLIF+COALESCE); nome nunca muda no complementar (R3 da frente anterior); CHECK ≥0 nas dimensões; `preco_anterior`/`preco_venda` passam pelo gate de permissão (sem a seção → 42501, a RPC propaga, a linha vira erro no relato); Integração trava campo marcado.
- `importar_produto_linha`: no card espelho (`modelos`) grava os mesmos campos de catálogo (dims/título/descrição/preço anterior/NCM) — UPDATE direto, mesma regra. **Preço de venda/atacado do comprado:** aceitar `preco_varejo` / `preco_atacado` no `_cabecalho` e gravá-los como **preço FIXO no produto** reusando o `_salvar_precos_fixo_produto_acabado_core`/`_imp_...` (ou o mesmo UPDATE de `preco_*_fixo` + `PERFORM _pa_recomputar_precos_modelo`), que liga a GUC e recomputa o card. Vazio = não mexe (não zera o fixo). Exige a permissão de preço (as `_core` de preço fixo já têm o gate; chamar o `_core`, não o wrapper). ⚠️ NÃO gravar `modelos.preco_venda` direto (42501 derivado).
- [ ] Step 1: teste de integração (txn revertida): modelo complementar grava preço anterior/dims/título/descrição (vazio não apaga; nome não muda); sem permissão de preço → preço/preço_anterior dão 42501; produto comprado: `preco_varejo` vira `preco_varejo_fixo` no produto e o card recomputa (preco_venda do card = o valor); produto integrável com campo marcado → 42501 integracao_travado; chamada SEM os campos novos (formato antigo) segue funcionando.
- [ ] Steps 2-5: ver falhar; migration (DROP+CREATE com os campos novos, DEFAULT/opcionais; guarda md5; ACL/portão); `_down`; round-trip; repinar md5 em `importar-alvo-helpers.ts`/testes que pinam; verde + tsc; commit.

### Task 1: Front — detector de formato + adaptador Export→import (puro)

**Files:**
- Create: `src/lib/import/formato.ts`, `src/lib/import/export-adapter.ts`
- Test: `tests/unit/import-formato.test.ts`, `tests/unit/import-export-adapter.test.ts`

**Interfaces:**
- `detectarFormato(wb): "template" | "export"` — por aba ("Produto"/"Modelo"/… = template; "SKU"/"Até cor" = export) + 1-2 cabeçalhos âncora (rótulos de `CAMPOS_EXPORT` vs `ColumnSpec.header`). Ambíguo/vazio → "template" (padrão seguro).
- `adaptarExportProduto(wb): RawRow[]` (o shape que `parseAba`/`agregar` do descritor de PRODUTO consomem): prefere aba "Até cor" (1 linha/cor); se só "SKU" (cor×tamanho), reconstrói 1 linha por cor (dedup por cor base+apelido) e monta a coluna "Grade" texto só quando a grade for importável (senão deixa vazio — grade não grava nesta fase). Mapeia rótulos→chaves do descritor (ver `MAPA_EXPORT` abaixo), "Origem"→Tipo (interno → descarta a linha), desmembra "REF / SKU"→REF (parte do produto). Colunas derivadas/fluxo entram num campo auxiliar `_exportSoLeitura: Record<rotulo,valor>` na RawRow (lista `COLUNAS_EXPORT_SO_LEITURA`) para a comparação (Task 3) marcar "não alterável".
- `MAPA_EXPORT: Record<rotuloExport, chaveDescritorProduto|null>` (null = só-leitura): Nome, "REF / SKU"→ref, Origem→tipo, Grupo/Categoria/Sub1/Sub2/Coleção/Subcoleção/Linha, "Categoria do Tecido Principal"→categoria_tecido, Keywords, NCM, **Preço de venda→preco_varejo, Preço de atacado→preco_atacado, Preço anterior→preco_anterior, Peso/Comprimento/Largura/Altura→dims, Título para a página→titulo_pagina, Descrição→descricao_produto** (todos graváveis pela Task 0 agora), Cor base/apelido; o resto (custo/fluxo/SKU/serviços/shooting/Tecido/grade) → null = só-leitura. ⚠️ O descritor de produto precisa ganhar essas colunas (header + escrita) — a Task 4 amplia; a Task 1 só define o mapa.
- [ ] Steps: testes (detectar template×export×ambíguo; adaptar "Até cor" e "SKU"; Origem interno descartada; REF desmembrada; derivados em `_exportSoLeitura`) → implementar → tsc+build+unit → commit.

### Task 2: Front — ligar o detector no fluxo de leitura

**Files:**
- Modify: `src/routes/_authenticated/cadastro.importar.tsx` (`lerWorkbook`), `src/lib/import/parse.ts` se preciso (aceitar `RawRow[]` já adaptadas sem reparsear)
- Test: `tests/unit/import-massa.test.ts` (acrescentar caso Export)

**Interfaces:**
- Em `lerWorkbook`: `detectarFormato(wb)`; se "export", roda `adaptarExportProduto(wb)` e injeta as `RawRow[]` no pipeline do descritor de PRODUTO (pulando o `parseAba` da aba "Produto", que não existe no arquivo do Export); os outros tipos ficam vazios (aviso "a planilha do Exportar traz só produtos"). Se "template", fluxo de hoje intacto.
- A UI mostra de qual formato veio (um aviso discreto "Planilha do Exportar — atualizando produtos existentes").
- [ ] Steps: teste (workbook do Export → entidades de produto no pipeline; template intacto) → implementar → tsc+build+unit → commit.

### Task 2b: Front — descritor de produto ganha preço/dims/título/descrição (headers + envio)

**Files:**
- Modify: `src/lib/import/entities/produto.descriptor.ts` (novos `ColumnSpec`: "Preço de venda", "Preço de atacado", "Preço anterior", "Peso (kg)", "Comprimento (cm)", "Largura (cm)", "Altura (cm)", "Título para a página", "Descrição"; template e `toRpcArgs`/`_cabecalho`), e `modelo.descriptor.ts` se precisar dos mesmos p/ interno; `src/lib/import/template.ts` (colunas no template baixável)
- Test: `tests/unit/import-produto.test.ts`, `import-modelo.test.ts`

**Interfaces:**
- Consumes: as RPCs ampliadas da Task 0 (`_cabecalho` aceita os campos). Produces: o descritor serializa esses campos no `_cabecalho`; preço do COMPRADO vai nas chaves `preco_varejo`/`preco_atacado` (a Task 0 grava como fixo); vazio = não enviado (não apaga). Esses campos deixam de ser `_exportSoLeitura` no adapter (Task 1 já mapeou) — o descritor os reconhece como colunas normais.
- ⚠️ Peso: o descritor de produto já tem "Peso" (peso da COR na grade). O peso do PRODUTO (`peso_kg`, dimensão) é OUTRO — use header distinto ("Peso (kg)") e chave distinta para não colidir.
- [ ] Steps: teste (colunas no template; `_cabecalho` leva preço/dims/título/descrição; preço comprado→chaves de fixo; vazio não enviado; peso-produto ≠ peso-cor) → implementar → tsc+build+unit → commit.

### Task 3: Front — comparação antes→depois (puro) + valores atuais no índice

**Files:**
- Create: `src/lib/import/comparar.ts`
- Modify: os 5 `entities/*.descriptor.ts` (`analisarBanco` passa a carregar os VALORES ATUAIS dos campos comparáveis no `ItemCadastro`, não só os identificadores; leitura em lote)
- Test: `tests/unit/import-comparar.test.ts`

**Interfaces:**
- `compararComAlvo(entidade, itemCadastroAlvo, descritor): { campo, rotulo, de, para, alteravel }[]` — `de` = valor EFETIVO atual do item; `para` = o que a RPC gravaria (complementar: vazio não muda, nome nunca, keywords/NCM/tamanho_tipo só quando vêm, resto COALESCE). Lista só `de !== para` + os `_exportSoLeitura` presentes como `alteravel:false`. `semAlteracao(diff)` → true quando só há não-alteráveis ou nada muda.
- ⚠️ **Ruling R3 (resolve P1 — bug de dado):** `titulo_pagina`, `preco_anterior` e `keywords` têm valor AUTOMÁTICO/HERDADO (a planilha do Export traz o valor JÁ RESOLVIDO). O `de` desses campos tem de ser o EFETIVO (automático/herdado), não o gravado (NULL). Se `para` (valor da planilha) == `de` (efetivo), NÃO é alteração → não entra no diff E **não vai ao `_cabecalho`** (senão o card iria de NULL=herdado para literal, quebrando a herança). A DECISÃO DE ENVIAR passa a usar o resultado de `compararComAlvo`: só os campos realmente alterados vão à RPC (reaproveite isso no `toRpcArgs`/decisão de complementar — o envio deixa de mandar "tudo preenchido" e passa a mandar "só o que difere do efetivo", para itens que casam).
- `analisarBanco`: incluir no `ItemCadastro` os valores atuais E O EFETIVO desses 3 campos (nome, preços, taxonomia [rótulos legíveis], keywords [efetivo = próprio ?? padrão da loja], ncm, dimensões, título [efetivo = `titulo_pagina` ?? automático] / descrição, preço anterior [efetivo = próprio ?? automático da versão] conforme o tipo). Leitura em lote (reusa o que já carrega; amplia as colunas do select; o efetivo do título/preço anterior pode vir do próprio Export na entidade — documente de onde tira o efetivo sem N+1).
- [ ] Steps: testes (só campos que mudam; nome nunca; complementar; não-alterável; semAlteração; **P1: planilha com título/preço anterior/keywords == efetivo → NÃO entra no diff nem no envio**) → implementar → tsc+build+unit → commit.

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
