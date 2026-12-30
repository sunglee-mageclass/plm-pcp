# Medidas do CQ no Sheet + alinhamento da linha do Tecido — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar, só para leitura, a tabela de medidas do CQ do PCP no fim da seção 1 do Sheet do Planejamento, e alinhar a linha Tecido 1 / Consumo / % Loss / Custo Previsto (Planejamento e Desenvolvimento).

**Architecture:** Só tela. Uma lib pura monta colunas e estado a partir de `producao_cq_pcp`; um hook lê o registro do modelo (SELECT direto, RLS já filtra); um componente de leitura entra no fim de `InfoGeraisSecao.tsx`. O alinhamento é CSS na linha de 4 colunas dos dois blocos de tecido.

**Tech Stack:** React + TypeScript + TanStack Query + Supabase JS + Tailwind; Vitest (unit).

**Spec:** `docs/superpowers/specs/2026-12-30-cq-medidas-no-sheet-design.md` (aprovada pelo dono no painel, 30/dez 08h02). Pedido extra do dono (30/dez, print): "há desalinhamento de campos, veja que um campo está acima do outro sendo que era para ter alinhamento vertical" — linha Tecido 1 / Consumo / % Loss / Custo Previsto.

## Global Constraints

- Só tela: nenhuma migration, RPC, policy ou permissão nova.
- Bloco SÓ LEITURA, título exato "Medidas do CQ do PCP"; estado "Pendente" ou "Confirmado por {confirmado_por_nome} em {dd/MM/yyyy HH:mm}" (fuso local).
- Aparece só se existe o registro E há ≥1 `cm` em alguma linha; sem medida = nada renderizado.
- Erro de carga ≠ vazio: texto exato "Não consegui carregar as medidas do CQ." + botão "Tentar de novo" (nunca decidir vazio por `data ?? []`).
- Célula sem medida = "—"; número com vírgula decimal, 2 casas (reusar `cmParaTexto` de `src/lib/cq-pcp-ficha.ts` se der o mesmo formato).
- Só no Sheet do Planejamento (não no Desenvolvimento, Dialog de card novo, Exportar, Ficha Técnica).
- `queryKey` única: `["sheet-cq-pcp-medidas", modeloId]`; entra em `src/lib/realtime-invalidation-map.ts` na entrada `producao_cq_pcp`.
- Celular (360 px): a tabela rola de lado dentro do bloco; a página não ganha rolagem horizontal.
- Padrão visual: `docs/regras/ui-edicao.md` (teste anti-drift ativo). Manual: 1 frase em `src/lib/manual/conteudo/` na parte do Sheet do Planejamento, e 1 linha em `docs/regras/planejamento-sheet.md`.

## Review Focus

1. Usuário do Planejamento SEM permissão de ver o CQ do PCP: o SELECT volta vazio sem erro → bloco não aparece, sem mensagem de erro.
2. Linha manual com o mesmo tamanho fora da grade da loja (ex.: "GG" que a loja tirou): a coluna aparece no fim, não some.
3. Registro reaberto (status volta a "pendente" com `confirmado_*` preenchido antigo): mostra "Pendente", não "Confirmado por…".
4. Produto Acessório (tamanho "UN"): uma coluna "UN", sem quebrar.
5. Linha sem nenhuma medida (ex.: padrão vazia) entre linhas com medida: a linha aparece com "—" (mantém a ordem da ficha do PCP) — só some o bloco inteiro quando não há medida nenhuma.

---

### Task 1: Alinhamento da linha Tecido 1 / Consumo / % Loss / Custo Previsto

**Files:**
- Modify: `src/components/planejamento/planejamento-detail/ficha/TecidosBomSecao.tsx:427-463`
- Modify: `src/components/desenvolvimento/modelo-detail/ModeloTecidosSection.tsx:~363` (mesma linha de 4 colunas)
- Read: `ArtigoComEstoqueSelect` (rótulo próprio) e `Field` (`src/components/desenvolvimento/modelo-detail/shared`)

Causa medida no print do dono: (a) o rótulo do `ArtigoComEstoqueSelect` tem espaçamento até a caixa diferente do `Field`, então a caixa do Tecido fica mais alta; (b) no Consumo, a caixa está num `flex items-center` com o `InfoHover`/`ConsumoSugestao`, mais altos que a caixa, e desce.

- [ ] **Step 1:** Subir a prévia de conferência numa porta livre (5196) copiando o molde `banco-local/app-teste/subir-previa-deployf-5190.sh` para um script próprio desta worktree (mesmo `--mode local-copia`, config da prévia, `--strictPort`); NUNCA `vite` cru com o `.env`; não tocar 5173/5190/5191/5199. Medir com Playwright, a 1280 px, o `getBoundingClientRect().top` das 4 caixas (select do Tecido 1, input Consumo, input % Loss, input Custo Previsto) num card com Consumo travado pelo CAD (o "i" aparece) e num sem. Anotar os 4 números ANTES.
- [ ] **Step 2:** Corrigir: mesma distância rótulo→caixa nas 4 colunas (usar o mesmo espaçamento do `Field` no rótulo do tecido OU envolver o tecido num `Field`-equivalente, sem mudar o `ArtigoComEstoqueSelect` em outras telas) e, no Consumo, a caixa alinhada pelo topo (`items-start`, com o ícone centrado na altura da caixa). Nada de margem mágica em px.
- [ ] **Step 3:** Medir DEPOIS: os 4 `top` iguais (diferença ≤ 1 px) nos dois cards, no Planejamento e no Desenvolvimento; a 360 px nada estoura. Guardar prints em `.superpowers/sdd/2026-12-30-cq-medidas-no-sheet/`.
- [ ] **Step 4:** `npm run build`; `npx tsc --noEmit 2>&1 | grep TS2304` vazio; `tests/unit` de anti-drift de UI verde (`npx vitest run tests/unit/<arquivo anti-drift de ui-edicao> `).
- [ ] **Step 5:** Commit `fix(pos-f): alinhamento da linha Tecido/Consumo/%Loss/Custo no Sheet e no Desenvolvimento`.

### Task 2: Bloco "Medidas do CQ do PCP" na seção 1 do Sheet do Planejamento

**Files:**
- Create: `src/lib/sheet-cq-medidas.ts`, `src/hooks/useSheetCqMedidas.ts`, `src/components/planejamento/planejamento-detail/CqMedidasBloco.tsx`
- Modify: `src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx` (fim da seção, depois do bloco de Peso/medidas), `src/lib/realtime-invalidation-map.ts` (entrada `producao_cq_pcp`), Manual, `docs/regras/planejamento-sheet.md`
- Test: `tests/unit/sheet-cq-medidas.test.ts`

**Interfaces:**
- Consumes: `CqPcpLinha`, `CqPcpStatus` de `src/lib/cq-pcp.ts`; `cmParaTexto` de `src/lib/cq-pcp-ficha.ts`.
- Produces:
  - `temMedidaNoCq(linhas: CqPcpLinha[]): boolean`
  - `colunasDasMedidas(linhas: CqPcpLinha[], ordemLoja: string[]): string[]` — tamanhos que aparecem em alguma medida; primeiro os da `ordemLoja` na ordem dela, depois os de fora na ordem da primeira aparição.
  - `estadoDoCq(r: { status: CqPcpStatus; confirmado_por_nome: string | null; confirmado_em: string | null }): string` — "Pendente" ou "Confirmado por {nome} em {dd/MM/yyyy HH:mm}"; status pendente → "Pendente" mesmo com `confirmado_*` preenchido; confirmado sem nome → "Confirmado em {data}".
  - `useSheetCqMedidas(modeloId: string | null)` → query `["sheet-cq-pcp-medidas", modeloId]`, `from("producao_cq_pcp").select("status, linhas, confirmado_em, confirmado_por_nome").eq("modelo_id", modeloId)`, primeira linha ou `null` (a FK não é UNIQUE: tratar como lista).

- [ ] **Step 1: Testes que falham** em `tests/unit/sheet-cq-medidas.test.ts`:
  - `temMedidaNoCq: lista vazia e linhas sem medidas = false; uma cm em qualquer linha = true`
  - `colunasDasMedidas: ordemLoja ["P","M","G"] e medidas em G e P → ["P","G"]`
  - `colunasDasMedidas: "GG" fora da loja vai ao fim; "UN" sozinho → ["UN"]`
  - `estadoDoCq: pendente com confirmado_* antigo → "Pendente"`
  - `estadoDoCq: confirmado → "Confirmado por Ana em 30/12/2026 08:05"` (montar a data em hora local no teste)
- [ ] **Step 2:** Rodar `npx vitest run tests/unit/sheet-cq-medidas.test.ts` → FAIL (módulo não existe).
- [ ] **Step 3:** Implementar `src/lib/sheet-cq-medidas.ts` e o hook. `ordemLoja` = a mesma lista de tamanhos que o Sheet já usa para a grade do card (tamanhos visíveis da loja no "Tamanho em" do modelo); se o Sheet não tiver isso à mão em `InfoGeraisSecao`, passar por prop do pai que já tem.
- [ ] **Step 4:** `CqMedidasBloco.tsx`: carregando = nada (sem salto de layout grande); erro = texto exato + "Tentar de novo" (`refetch`); `null` ou `!temMedidaNoCq` = nada; senão título + estado + tabela (linhas na ordem gravada, "—" na célula vazia, `overflow-x-auto` no contêiner). Entra em `InfoGeraisSecao.tsx` depois do grid de Peso/Comprimento/Largura/Altura, só no Sheet do Planejamento (não no Dialog de card novo: sem `modeloId` = nada).
- [ ] **Step 5:** Realtime: acrescentar `"sheet-cq-pcp-medidas"` à entrada `producao_cq_pcp` do mapa. Manual + `planejamento-sheet.md` (1 frase cada: o bloco, quando aparece, que é só leitura e que quem editou está no Histórico do produto, Seção "CQ do PCP").
- [ ] **Step 6:** Rodar o teste novo → PASS; `npm run build`; `tsc` TS2304 vazio; testes unit do mapa de realtime e do anti-drift de UI verdes (um arquivo por vez, caminho literal).
- [ ] **Step 7:** Conferir na prévia da Task 1 (porta 5196, loja de teste — nunca Ave Rara): um produto com CQ do PCP pendente com medidas (bloco aparece "Pendente"), um confirmado, um sem registro (nada); a 360 px a tabela rola dentro do bloco. Prints na pasta do ledger.
- [ ] **Step 8:** Commit `feat(pos-f): medidas do CQ do PCP no Sheet do Planejamento (só leitura)`.
