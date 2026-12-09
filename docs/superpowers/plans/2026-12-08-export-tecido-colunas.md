# Export de Tecido — colunas de OC/estoque/CQ — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Acrescentar ao Exportar dados › Tecido colunas selecionáveis de OC (pedido/recebido/a-receber), estoque, CQ e compras, agregadas por artigo e por variante, pela regra canônica.

**Architecture:** O seletor de colunas já é genérico. A mudança é dados: acrescentar as chaves ao catálogo (TS `CAMPOS_TECIDO` ⇄ SQL `v_catalogo`) e fazer o `_exportar_tecidos_core` calcular os agregados — OC/compras por sub-agregado de `ocs_tecido_itens` (regra canônica), estoque/CQ juntando o `_estoque_tecido_core` (que já ganhou os 3 buckets de CQ no plano de CQ). Por artigo (nível 1) e variante (nível 2).

**Tech Stack:** PostgreSQL (CREATE OR REPLACE `_exportar_tecidos_core`), TS (catálogo + anti-drift), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-export-tecido-colunas-design.md`

## Global Constraints

- Grão: AGREGADO nos 2 níveis (nível 1 = total do artigo; nível 2 = da variante). NÃO criar nível por item de OC.
- Regra canônica (inv.#4): recebido = só OC `status='recebido'`, kg→m por rendimento, sem cancelado, reposição=0; a-receber = pedido ainda não recebido (inclui encomendada); pedido = total pedido (kg→m). NÃO reimplementar — reusar a mesma fórmula de `saldo_oc_item_m` com teste de paridade.
- Estoque/CQ vêm do `_estoque_tecido_core` (físico/previsto/reservado + os 3 buckets `recebido_cq_*_m` do plano de CQ). ⚠️ DEPENDE do plano de CQ já ter os buckets no core.
- Catálogo TS (`CAMPOS_TECIDO`, `src/lib/exportar/campos-por-tipo.ts`) DEVE casar byte-a-byte com o `v_catalogo` do core (anti-drift `tests/unit/exportar-campos-por-tipo.test.ts`).
- `_exportar_tecidos_core(uuid,text,text[],text[],integer)` hoje md5 `c924f282` (igual local/prod) — gerar sobre o vivo, guarda md5 ANTES=c924f282.
- Colunas só computadas/retornadas quando selecionadas (o core já valida chave contra `v_catalogo`; chave fora = `exportar_campo_invalido`).
- Banco ANTES do site. Build gate = build + tsc.

## Review Focus

- Recebido/a-receber do export divergir do Estoque/Plan.Tecido do mesmo tecido → teste de paridade contra `saldo_oc_item_m`/`_estoque_tecido_core`. (Task 2.)
- Soma das colunas por VARIANTE (nível 2) ≠ total do ARTIGO (nível 1) → bug de agregação. (Task 2.)
- Tecido em kg sem rendimento → a conversão kg→m não pode dividir por zero/NULL (fallback como no `receb`). (Task 2.)
- Chave nova no catálogo TS sem a par no SQL (ou vice-versa) → anti-drift deve pegar. (Task 1.)
- Export com as colunas DESLIGADAS não deve pesar (não computar o sub-agregado). (Task 2.)

---

## File structure
- **Modify** `src/lib/exportar/campos-por-tipo.ts` (`CAMPOS_TECIDO`) + `tests/unit/exportar-campos-por-tipo.test.ts`. (Task 1)
- **Modify** `_exportar_tecidos_core` via migration `supabase/migrations/<ts>_export_tecido_colunas.sql` (+ `_down`). (Task 2)
- Opcional: `src/components/exportar/drivers/tecido.tsx` / `agrupar-campos.ts` se precisar agrupar as novas por seção no seletor. (Task 1)

⚠️ Esta migration roda DEPOIS da migration do plano de CQ (consome `recebido_cq_*_m`). No kit, ordem: CQ-core → export-core.

---

## Task 1: Catálogo (TS ⇄ SQL) das 12 colunas novas

**Files:**
- Modify: `src/lib/exportar/campos-por-tipo.ts`, `tests/unit/exportar-campos-por-tipo.test.ts`
- (o `v_catalogo` do SQL entra na Task 2, mas as CHAVES são decididas aqui e o anti-drift liga as duas)

**Interfaces:**
- Produces: 12 chaves novas em `CAMPOS_TECIDO`, com rótulo PT-BR, `soVariante` onde fizer sentido e `grupo` (OC / Estoque / CQ / Compras):
  `oc_pedido_m`, `oc_recebido_m`, `oc_a_receber_m`, `est_fisico_m`, `est_previsto_m`, `est_reservado_m`, `cq_ok_m`, `cq_pendente_m`, `cq_alerta_m`, `oc_qtd`, `oc_cancelado_m`, `oc_ultima_entrega`.

- [ ] **Step 1: Atualizar o anti-drift** `tests/unit/exportar-campos-por-tipo.test.ts` para exigir as 12 chaves novas no catálogo do tecido (e o casamento TS==SQL — o SQL vem na Task 2; o teste falha até lá, é o esperado do TDD entre tarefas, ou pinar as chaves esperadas).
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Adicionar as 12 entradas** a `CAMPOS_TECIDO` (chave/rótulo/soVariante/grupo). Agrupar por seção no seletor via `grupo` (hoje só produto usa; tecido passa a usar — conferir `agrupar-campos.ts`).
- [ ] **Step 4: Rodar** (o lado TS passa; o casamento com SQL fecha na Task 2) + `tsc`.
- [ ] **Step 5: Commit.**

---

## Task 2: Agregados no `_exportar_tecidos_core`

**Files:**
- Create: `supabase/migrations/<ts>_export_tecido_colunas.sql` (+ `_down`)
- Test: `tests/integration/export-tecido-colunas.test.ts` (cópia local)

**Interfaces:**
- Consumes: `saldo_oc_item_m`/regra canônica (inv.#4); `_estoque_tecido_core` com os buckets (plano de CQ). As 12 chaves da Task 1.
- Produces: `_exportar_tecidos_core` calcula e devolve as 12 colunas (nível 1 por artigo, nível 2 por variante) quando selecionadas; `v_catalogo` ganha as 12 chaves (casa com `CAMPOS_TECIDO`).

- [ ] **Step 1: Escrever o teste SQL** (cópia local, txn revertida): num tecido com OCs em estados variados, conferir pedido/recebido/a-receber/cancelado/nº OCs/última entrega (nível 1 e 2) + estoque/CQ vindos do core; PARIDADE: recebido do export = `saldo_oc_item_m` somado; soma nível 2 = nível 1; kg sem rendimento não quebra.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Gerar a migration** sobre o vivo do `_exportar_tecidos_core` (md5 ANTES `c924f282`): sub-agregado de `ocs_tecido_itens` por artigo e por variante (regra canônica — reusar a fórmula do `saldo_oc_item_m`, não reescrever a semântica); join aos campos de `_estoque_tecido_core` por `variante_tecido_id` (nível 2) e somados por artigo (nível 1); `v_catalogo` += 12 chaves; montagem condicional (só quando selecionada); guarda md5 ANTES/DEPOIS; EXECUTE preservado. Aplicar na cópia local.
- [ ] **Step 4: Rodar o teste SQL + o anti-drift do catálogo** (agora TS==SQL) e ver passar.
- [ ] **Step 5: `npm run build` + `npx tsc --noEmit`.**
- [ ] **Step 6: Commit** (migration + `_down` + teste, por caminho).

---

## Verificação final
- Prévia 5190: exportar tecido com as colunas ligadas; recebido/a-receber/estoque batem com a tela de Estoque e o Plan.Tecido.
- Teste SQL: paridade com `saldo_oc_item_m`/core; soma variante = artigo. Anti-drift catálogo. build + tsc.

## Deploy
- Banco ANTES do site. 1 migration (core export + catálogo), DEPOIS da migration de CQ no kit único.
