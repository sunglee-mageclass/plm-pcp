# Exportar / Visão Geral — Tamanhos como colunas de grade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Em "2. Colunas", dois campos-mestre ("Quantidade planejada (por tamanho)" e "Quantidade real (por tamanho)") fazem a prévia mostrar, na linha de COR, os tamanhos da loja como colunas de quantidade (2 colunas por tamanho: plan/real); ler para todos, editar a planejada só para `revenda` e salvar; real sempre só-leitura.

**Architecture:** 2 migrations + front. (1) `_exportar_produtos_core` aceita os 2 mestres em `_campos`, e no nível COR (nível 2) EXPANDE em colunas dinâmicas `gplan__<tam>`/`greal__<tam>` (uma por tamanho da loja presente na grade), lendo planejada de `modelo_grades.grades` e real de `cad_grades.grades_reais` por `(modelo, variante_ordem, tamanho)`. (2) RPC NOVA `exportar_salvar_grades(_itens jsonb)` DEFINER grava a grade PLANEJADA só de `revenda` (via `_salvar_grade_revenda_core`), relato por item. Front: catálogo dos 2 mestres + classificação de editabilidade das colunas dinâmicas + render (já data-driven) + aviso de nível cor + Salvar da grade (canal próprio).

**Tech Stack:** Postgres plpgsql DEFINER; React+TS, TanStack Query, shadcn; Vitest (unit + integração txn revertida). Branch `feature/plan-tecido-a1`, worktree `exportar-editavel`, por cima de `f5bd919d` (frente Visão Geral editável, SHIP).

**Spec:** `docs/superpowers/specs/2026-11-26-exportar-grade-tamanhos-colunas-design.md`

## Global Constraints

- **Branch:** `feature/plan-tecido-a1`. Cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (DDL só nela; `export DATABASE_URL=...54422...` antes de psql/npm test; NUNCA `/tmp/dburl.txt` = PRODUÇÃO).
- **Base do `_core`:** a migration viva mais recente é `20261215100000_exportar_linha_meta.sql` (assinatura `_exportar_produtos_core(uuid,text,text,text[],text[],integer,integer)`; wrapper `exportar_produtos` com `_offset DEFAULT 0`). As novas migrations (`20261216*`) são POSTERIORES. NÃO reaplicar anteriores depois.
- **Os 2 mestres** (chaves de catálogo, NÃO viram coluna própria): `grade_qtd_planejada`, `grade_qtd_real`. O `_core` os aceita em `_campos` (entram em `v_catalogo`) e os EXPANDE em colunas dinâmicas; `v_campos`/`colunas` do retorno lista as dinâmicas expandidas (não os mestres).
- **Colunas dinâmicas** (nível COR apenas): `gplan__<tamanho_key>` (planejada) e `greal__<tamanho_key>` (real), uma por tamanho da loja (`tenant_config.tamanhos_grade`, NA ORDEM dele) que exista na grade do produto. `<tamanho_key>` = o par `"Numero|Letra"` cru (ex. `gplan__40|M`). Rótulo = `ladoTamanho(tam, tamanho_tipo)` + `" (plan)"`/`" (real)"`.
- **Planejada** de `modelo_grades.grades->>tam` por `variante_numero` (= `variante_ordem`). **Real** de `cad_grades.grades_reais->>tam` por `variante_numero`; a real é DERIVADA (não editável). Produto/variante/tamanho sem valor = coluna vazia (null), não zero forçado.
- **Edição:** só `gplan__*`, e só quando `origem = 'revenda'` E não travado (Integração/enviado ao corte). Interno/importado = `gplan__*` só-leitura com motivo `grade_so_revenda`. `greal__*` NUNCA editável.
- **Escrita** só por RPC DEFINER `exportar_salvar_grades` (canal SEPARADO de `exportar_salvar_produtos`), que reusa `_salvar_grade_revenda_core`; tenant por `get_user_tenant_id()`; `_seg_exige_pagina('exportar_dados','criacao_planejamento','criacao_desenvolvimento')`; `rev IS DISTINCT FROM`→conflito; recusa `origem<>'revenda'` → item `erro`/`grade_so_revenda`; EXCEPTION só 42501/P0001; teto 50; mensagens ASCII; REVOKE dos 3 + GRANT authenticated/service_role; `NOTIFY pgrst`.
- **Linha = cor:** grade só expande no nível COR (nível 2). Marcar mestre de grade sem o nível cor = AVISO + botão (molde `servico-nivel.ts`), não erro.
- **`_core` com EXECUTE revogado dos 3**; guarda-por-marcador (md5 muda); IDOR: lê só a loja do modelo.
- **Deploy:** banco ANTES do site; `vite build` antes do `wrangler`; lote único com as outras frentes do Export. `20261216*` posteriores às `20261215*`.
- **Gates por task:** testes tocados + `npx tsc --noEmit` 0 + `npm run build`; migration aplicada 1× com `psql -v ON_ERROR_STOP=1 -f`; `git commit --only` (nunca `git add .`). PT-BR; `MoneyInput`/`DateField`; tokens; editar=Sheet/novo=Dialog não se aplica aqui.

## Review Focus

1. **Produto sem grade / variante sem aquele tamanho** → célula vazia (null), nunca `0` nem erro; a coluna só aparece se ≥1 produto da página tem o tamanho. (Task 1.)
2. **Produto INTEGRADO ou enviado ao corte** (revenda) → `gplan__*` esmaecida na grade; se mesmo assim enviado, `exportar_salvar_grades` recebe a trava e marca o item `erro` com motivo, outros salvam. (Task 2 + Task 4.)
3. **Interno/importado** → `gplan__*` só-leitura com motivo `grade_so_revenda`; a RPC recusa só esse item (não aborta os outros). (Task 2 + Task 4.)
4. **rev velho** entre ler e salvar a grade → P0409 por produto; a linha vira conflito; o relato conta. (Task 2 + Task 5.)
5. **Marcar grade fora do nível cor** → aviso + botão "Mostrar Cor", não linhas vazias nem erro. (Task 4.)

---

### Task 1: Banco — leitura: 2 mestres + colunas dinâmicas de grade (plan/real) no nível cor

**Files:**
- Create: `supabase/migrations/20261216100000_exportar_grade_colunas.sql`
- Create: `supabase/rollback/20261216100000_exportar_grade_colunas_down.sql`
- Test: `tests/integration/exportar-grade.test.ts`

**Interfaces:**
- Consumes: corpo vivo de `_exportar_produtos_core` (`20261215100000`); `modelo_grades(modelo_id, variante_numero, grades jsonb)`; `cad_grades(cad_id, variante_numero, grades_reais jsonb)` via o `cad` do modelo; `tenant_config.tamanhos_grade`; `_skus_calc_ref_tipo` (dá `variante_ordem`, `tamanho_key`).
- Produces: `v_catalogo` passa a aceitar `grade_qtd_planejada`/`grade_qtd_real`; quando presentes em `_campos` E o nível 2 (cor) está em `_niveis`, cada linha de cor ganha chaves `gplan__<tam>`/`greal__<tam>` (uma por tamanho da loja presente na grade daquele produto, na ordem de `tamanhos_grade`); `v_campos`/`colunas` do retorno lista essas chaves dinâmicas expandidas (NÃO os mestres). Mestres sem o nível 2 = nenhuma coluna de grade (o front avisa). Assinatura do `_core`/wrapper INALTERADA.

- [ ] **Step 1: Escrever o teste que falha** (cópia local, txn revertida)

```ts
// tests/integration/exportar-grade.test.ts
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";

describe.skipIf(!ehBancoLocal())("exportar_produtos — grade como colunas (nivel cor)", () => {
  it("mestre planejada expande gplan__<tam> na linha de cor com a qtd de modelo_grades", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // semear: 1 modelo interno com 1 variante (ordem 1) e modelo_grades grades {"40|M":12,"42|G":8}
      // (reusar os helpers de seed ja usados em exportar-editavel.test.ts; obter tenant/colecao do USER_TESTE)
      const r = await um<{ j: any }>(c,
        `select public.exportar_produtos($1,$2,$3::text[],$4::text[],$5) as j`,
        [/*_colecao*/ null, /*_subcolecao*/ null, ["cor_base","grade_qtd_planejada"], ["2"], 50]);
      const linhasCor = r.j.niveis["2"];
      const linha = linhasCor.find((l: any) => "gplan__40|M" in l);
      expect(linha).toBeTruthy();
      expect(Number(linha["gplan__40|M"])).toBe(12);
      expect(Number(linha["gplan__42|G"])).toBe(8);
      expect(r.j.colunas).toContain("gplan__40|M"); // coluna dinamica listada
      expect(r.j.colunas).not.toContain("grade_qtd_planejada"); // mestre NAO vira coluna
    });
  });
});
```

- [ ] **Step 2: Ver falhar.** Run: `export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"; npx vitest run tests/integration/exportar-grade.test.ts` — FAIL (`exportar_campo_invalido` ou chave ausente: o `_core` velho não conhece `grade_qtd_planejada`).

- [ ] **Step 3: Escrever a migration.** COPIAR o corpo vivo inteiro de `_exportar_produtos_core` (da `20261215100000`) e aplicar mudanças cirúrgicas:
  1. Acrescentar `'grade_qtd_planejada'` e `'grade_qtd_real'` ao `v_catalogo` (array de chaves válidas).
  2. `v_tem_gplan := 'grade_qtd_planejada' = ANY (v_campos); v_tem_greal := 'grade_qtd_real' = ANY (v_campos);`. Remover os 2 mestres de `v_campos` (eles não são coluna) ANTES de montar `colunas` — mas lembrar deles nas flags.
  3. Ler `tamanhos_grade` da loja: `SELECT coalesce(tamanhos_grade, '[]'::jsonb) INTO v_tamanhos FROM tenant_config WHERE tenant_id = _tenant;` (array ordenado de strings).
  4. No bloco do nível 2 (cor, `v_n2`): para cada linha de cor (que já tem `variante_ordem`), se `v_tem_gplan` ou `v_tem_greal`, montar um `v_grade jsonb` com, para cada `tam` em `v_tamanhos` NA ORDEM, `gplan__<tam>` = `(modelo_grades.grades ->> tam)::numeric` (NULL se ausente) quando `v_tem_gplan`, e `greal__<tam>` = `(cad_grades.grades_reais ->> tam)::numeric` quando `v_tem_greal`. `modelo_grades` por `(modelo_id, variante_numero = variante_ordem)`; `cad_grades` pelo `cad` do modelo (`cad.modelo_id = modelo_id`) e `variante_numero = variante_ordem`. Concatenar `v_grade` em `v_lin` da cor.
  5. Acumular as chaves dinâmicas EFETIVAMENTE emitidas num `v_cols_grade text[]` (dedup, na ordem de `v_tamanhos` × [plan, real]) — só as que ao menos 1 produto da página tem. Concatenar `v_cols_grade` ao `v_campos` do retorno (`colunas`), DEPOIS das colunas normais.
  6. Guarda-por-marcador: comentário `-- grade: colunas dinamicas gplan__/greal__ (nivel cor)` no topo; a migration confere o md5 ANTES (do corpo vivo `20261215100000`) e DEPOIS. `NOTIFY pgrst, 'reload schema';` no fim.
  - REVOKE dos 3 do `_core` + GRANT authenticated/service_role (igual ao vivo); pós-condição IDOR byte-a-byte (copiar do arquivo vivo).
  - Rollback: `CREATE OR REPLACE` devolvendo o corpo EXATO da `20261215100000` (md5 de volta).

- [ ] **Step 4: Aplicar + ver passar.** Run: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261216100000_exportar_grade_colunas.sql` depois `npx vitest run tests/integration/exportar-grade.test.ts` — PASS. Adicionar também testes: (Review Focus 1) produto SEM grade → nenhuma `gplan__*` naquela linha e a coluna só aparece se outro produto a tem; mestre marcado SEM nível 2 → nenhuma coluna de grade; real de `cad_grades.grades_reais` aparece em `greal__<tam>`. Ajustar quaisquer testes de md5 legados do `_core` (exportar-por-tipo/exportar-dados-permissao/exportar-dados) para o novo md5.

- [ ] **Step 5: Commit.**

```bash
git add supabase/migrations/20261216100000_exportar_grade_colunas.sql supabase/rollback/20261216100000_exportar_grade_colunas_down.sql tests/integration/exportar-grade.test.ts
git commit -m "feat(exportar): leitura expande grade em colunas gplan__/greal__ no nivel cor (task 1)"
```

---

### Task 2: Banco — RPC `exportar_salvar_grades` (planejada, só revenda, relato parcial)

**Files:**
- Create: `supabase/migrations/20261216110000_exportar_salvar_grades.sql`
- Create: `supabase/rollback/20261216110000_exportar_salvar_grades_down.sql`
- Test: `tests/integration/exportar-grade.test.ts` (acrescentar)

**Interfaces:**
- Consumes: `_salvar_grade_revenda_core` (`20260811130000`); `_seg_exige_pagina`; `get_user_tenant_id`; `modelos(rev, origem)`.
- Produces: `exportar_salvar_grades(_itens jsonb) RETURNS jsonb`. Entrada `[{modelo_id, rev, grades:[{variante_numero, grades:{<tam>:qtd}}]}]` (teto 50). Saída ARRAY jsonb por item (ordenado por modelo_id): `{modelo_id, status:'salvo', rev_novo}` | `{modelo_id, status:'conflito'}` | `{modelo_id, status:'erro', motivo}` (motivo `grade_so_revenda` quando `origem<>'revenda'`; `nao_encontrado_nesta_loja`; ASCII).

- [ ] **Step 1: Teste que falha.**

```ts
// em tests/integration/exportar-grade.test.ts
it("exportar_salvar_grades grava planejada de REVENDA e recusa interno por grade_so_revenda", async () => {
  await withTx(async (c) => {
    await comoUsuario(c, USER_TESTE);
    // semear 1 revenda (origem='revenda') com variante ordem 1 e 1 interno; pegar rev de cada
    const r = await um<{ j: any }>(c, `select public.exportar_salvar_grades($1::jsonb) as j`, [JSON.stringify([
      { modelo_id: /*revenda*/ "", rev: 0, grades: [{ variante_numero: 1, grades: { "40|M": 5 } }] },
      { modelo_id: /*interno*/ "", rev: 0, grades: [{ variante_numero: 1, grades: { "40|M": 5 } }] },
    ])]);
    const porId = Object.fromEntries(r.j.map((x: any) => [x.modelo_id, x]));
    // revenda: salvo (ou conflito se rev errado) ; interno: erro grade_so_revenda
    // (preencher modelo_id/rev reais no seed; asserir status/motivo REAIS)
  });
});
```

- [ ] **Step 2: Ver falhar** (função não existe). Run: `npx vitest run tests/integration/exportar-grade.test.ts`.

- [ ] **Step 3: Escrever a migration.** `exportar_salvar_grades(_itens jsonb)` DEFINER, `search_path=public`, no idioma de `exportar_salvar_produtos` (`20261215110000`):
  - `v_tenant := get_user_tenant_id();` `PERFORM _seg_exige_pagina('exportar_dados','criacao_planejamento','criacao_desenvolvimento');`
  - validar `_itens` array, teto 50, `modelo_id` uuid; loop por item (ordem estável por modelo_id):
    - `SELECT rev, origem INTO m FROM modelos WHERE id = r.modelo_id AND tenant_id = v_tenant FOR UPDATE;` NOT FOUND → `{status:erro, motivo:'nao_encontrado_nesta_loja'}`.
    - `rev IS DISTINCT FROM r.rev` → `{status:conflito}`.
    - `origem <> 'revenda'` → `{status:erro, motivo:'grade_so_revenda'}` (sem tocar).
    - senão: sub-bloco `BEGIN ... EXCEPTION WHEN SQLSTATE '42501' OR SQLSTATE 'P0001' THEN v_out := ... {status:erro, motivo:left(SQLERRM,200)}; END;` chamando `PERFORM _salvar_grade_revenda_core(r.modelo_id, r.grades, r.rev, v_tenant);` (confira a assinatura REAL do `_core` em `20260811130000` — se receber tenant/rev por param, passe; senão use a que existir). Ler `rev` novo → `{status:salvo, rev_novo}`.
  - NÃO ligar GUC. Retorno `jsonb_agg(...)`. REVOKE PUBLIC/anon + GRANT authenticated/service_role. `NOTIFY pgrst, 'reload schema';`.
  - Rollback: `DROP FUNCTION IF EXISTS public.exportar_salvar_grades(jsonb);`.

- [ ] **Step 4: Aplicar + ver passar + travas.** Run psql + vitest. Acrescentar testes: enviado ao corte (revenda com `cad.enviado_corte`) → item `erro` com a trava; rev divergente → `conflito`; outro item do mesmo payload salva (relato parcial); multi-tenant (modelo de outra loja → `nao_encontrado_nesta_loja`). Zero `expect(true)`.

- [ ] **Step 5: Commit.**

```bash
git add supabase/migrations/20261216110000_exportar_salvar_grades.sql supabase/rollback/20261216110000_exportar_salvar_grades_down.sql tests/integration/exportar-grade.test.ts
git commit -m "feat(exportar): RPC exportar_salvar_grades (planejada, so revenda, relato parcial) (task 2)"
```

---

### Task 3: Front — catálogo dos 2 mestres + editabilidade das colunas dinâmicas

**Files:**
- Modify: `src/lib/integracao/campos-export.ts` (2 mestres no grupo "Grade", só tipo produto)
- Modify: `src/lib/exportar/colunas-editaveis.ts` (classificar `gplan__*`/`greal__*`)
- Test: `tests/unit/exportar-grade-colunas.test.ts`

**Interfaces:**
- Consumes: `CAMPOS_EXPORT` (`CampoExport{key,rotulo,soVariante,grupo?}`); `EDITAVEL_BY_KEY`/`ehEditavel` (frente anterior).
- Produces: `CAMPOS_EXPORT` ganha `{key:"grade_qtd_planejada", rotulo:"Quantidade planejada (por tamanho)", soVariante:false, grupo:"Grade"}` e `{key:"grade_qtd_real", rotulo:"Quantidade real (por tamanho)", soVariante:false, grupo:"Grade"}`. `colunas-editaveis.ts`: `ehColunaGradePlan(key)` = `key.startsWith("gplan__")`; `ehColunaGradeReal(key)` = `key.startsWith("greal__")`; `ehEditavel` para `gplan__*`: editável só quando `origem==='revenda'` e não travado (integravel/integrado → false); `greal__*` sempre false; função `motivoGradeTravada(key, origem, integracaoEstado): string|null` ("Produto na Integração (bloqueado)" | "Edição de grade só para revenda" | null).

- [ ] **Step 1: Teste que falha.**

```ts
// tests/unit/exportar-grade-colunas.test.ts
import { describe, it, expect } from "vitest";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { ehColunaGradePlan, ehColunaGradeReal, ehEditavel, motivoGradeTravada } from "@/lib/exportar/colunas-editaveis";

describe("grade — catalogo e editabilidade", () => {
  it("os 2 mestres estao no grupo Grade", () => {
    const keys = CAMPOS_EXPORT.filter(c => c.grupo === "Grade").map(c => c.key);
    expect(keys).toEqual(["grade_qtd_planejada", "grade_qtd_real"]);
  });
  it("gplan editavel so em revenda e nao integrado; greal nunca", () => {
    expect(ehColunaGradePlan("gplan__40|M")).toBe(true);
    expect(ehColunaGradeReal("greal__40|M")).toBe(true);
    expect(ehEditavel("gplan__40|M", "revenda", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("gplan__40|M", "interno", "nao_integravel", true, true)).toBe(false);
    expect(ehEditavel("gplan__40|M", "revenda", "integrado", true, true)).toBe(false);
    expect(ehEditavel("greal__40|M", "revenda", "nao_integravel", true, true)).toBe(false);
    expect(motivoGradeTravada("gplan__40|M", "interno", "nao_integravel")).toBe("Edição de grade só para revenda");
  });
});
```

- [ ] **Step 2: Ver falhar.** Run: `npx vitest run tests/unit/exportar-grade-colunas.test.ts`.

- [ ] **Step 3: Implementar.** Acrescentar os 2 mestres a `CAMPOS_EXPORT` (só no catálogo do tipo produto — confira como os campos de produto são listados; a grade NÃO vale para tecido/aviamento/insumo). Em `colunas-editaveis.ts`: `ehColunaGradePlan`/`ehColunaGradeReal` por prefixo; estender `ehEditavel` para tratar `gplan__*` (revenda + não travado) e `greal__*` (false); `motivoGradeTravada` pura. Chave dinâmica desconhecida fora de `gplan__`/`greal__` segue o fallback atual (derivado/só-leitura).

- [ ] **Step 4: Ver passar.** Run vitest + `npx tsc --noEmit`.

- [ ] **Step 5: Commit.**

```bash
git add src/lib/integracao/campos-export.ts src/lib/exportar/colunas-editaveis.ts tests/unit/exportar-grade-colunas.test.ts
git commit -m "feat(exportar): catalogo dos 2 mestres de grade + editabilidade gplan/greal (task 3)"
```

---

### Task 4: Front — render da grade + aviso de nível cor

**Files:**
- Modify: `src/components/exportar/PreviaTabela.tsx` (célula das colunas de grade)
- Modify: `src/components/exportar/ExportarDados.tsx` (aviso de nível cor quando mestre de grade marcado)
- Create: `src/lib/exportar/grade-nivel.ts` (função pura do aviso)
- Test: `tests/unit/exportar-grade-render.test.ts`

**Interfaces:**
- Consumes: `previa.colunas` (já traz `gplan__*`/`greal__*`), `ehColunaGradePlan`/`ehColunaGradeReal`/`ehEditavel`/`motivoGradeTravada` (Task 3); `EDITAVEL_BY_KEY` (frente anterior). Níveis de `niveisSel`.
- Produces: `gradePrecisaNivelCor(colunasSel, niveisSel): boolean` (true quando ≥1 mestre de grade marcado E nível '2' NÃO ∈ niveisSel) em `grade-nivel.ts`; `niveisComCor(niveisSel, todos): string[]` (inclui '2'); na `PreviaTabela`, as células `gplan__*`/`greal__*` renderizam a quantidade (número) — `gplan__*` editável vira input numérico quando `ehEditavel`, senão esmaecida com `motivoGradeTravada`; `greal__*` sempre texto só-leitura.

- [ ] **Step 1: Teste que falha.**

```ts
// tests/unit/exportar-grade-render.test.ts  (+ parte pura em grade-nivel)
import { describe, it, expect } from "vitest";
import { gradePrecisaNivelCor, niveisComCor } from "@/lib/exportar/grade-nivel";
describe("grade — aviso de nivel cor", () => {
  it("avisa quando mestre de grade marcado sem nivel 2", () => {
    expect(gradePrecisaNivelCor(["grade_qtd_planejada"], ["1"])).toBe(true);
    expect(gradePrecisaNivelCor(["grade_qtd_planejada"], ["2"])).toBe(false);
    expect(gradePrecisaNivelCor(["cor_base"], ["1"])).toBe(false);
    expect(niveisComCor(["1"], ["1","2","3"])).toContain("2");
  });
});
```

- [ ] **Step 2: Ver falhar.** Run: `npx vitest run tests/unit/exportar-grade-render.test.ts`.

- [ ] **Step 3: Implementar.** `grade-nivel.ts` (puro, molde `servico-nivel.ts`). `ExportarDados.tsx`: quando `gradePrecisaNivelCor(colunasSel, niveisSel)`, mostrar aviso "As colunas de Grade só aparecem no nível Cor." + botão "Mostrar Cor" (`setNiveisPref(niveisComCor(...))`) — reusar o padrão do aviso de serviço. `PreviaTabela.tsx`: no ramo da célula editável, tratar `ehColunaGradePlan(k)`/`ehColunaGradeReal(k)`: `gplan__*` com `ehEditavel` → input numérico (molde do money/texto, `normalizarNumerico` no salvar) ligado a `onEditarCelula(modeloId, k, valor)`; `gplan__*` travada → texto esmaecido + `title` = `motivoGradeTravada`; `greal__*` → texto só-leitura. Fora do modo editável (Exportar dados / `editavel=false`) → sempre texto (número). Preservar sticky/largura/congelada.
  - ⚠️ **CONVENÇÃO DA CHAVE DE GRADE EM `sujas` (fixada aqui, consumida na Task 5):** `sujas` é por `modelo_id`, mas a grade é por (modelo_id, VARIANTE, tamanho). A linha de cor da prévia conhece seu `variante_ordem` (vem no objeto da linha — a Task 1 o traz, ou já existe). Ao editar uma célula `gplan__<tam>`, chame `onEditarCelula(modeloId, "gplan__<variante_ordem>__<tam>", valor)` — ou seja, a chave gravada em `sujas` CARREGA a variante (`gplan__<variante_ordem>__<tam>`), mesmo que a COLUNA da prévia seja `gplan__<tam>`. Assim a Task 5 reconstrói (variante, tamanho) a partir da chave. `greal__*` nunca é escrita. Documente a convenção escolhida no relatório; o teste da Task 5 segue exatamente ela.

- [ ] **Step 4: Ver passar.** Run vitest + `npx tsc --noEmit` + `npm run build`. Rodar regressão: `npx vitest run tests/unit/exportar-previa-tabela.test.ts tests/unit/exportar-previa-editar.test.ts`.

- [ ] **Step 5: Commit.**

```bash
git add src/lib/exportar/grade-nivel.ts src/components/exportar/PreviaTabela.tsx src/components/exportar/ExportarDados.tsx tests/unit/exportar-grade-render.test.ts
git commit -m "feat(exportar): render grade (plan editavel so revenda / real leitura) + aviso nivel cor (task 4)"
```

---

### Task 5: Front — Salvar da grade (canal próprio) + relato

**Files:**
- Create: `src/lib/exportar/salvar-grades.ts`
- Modify: `src/components/exportar/ExportarDados.tsx` (Salvar inclui grade no modo visao-geral)
- Test: `tests/unit/exportar-salvar-grades.test.ts`

**Interfaces:**
- Consumes: `exportar_salvar_grades` (Task 2); `sujas` (frente anterior — Map modelo_id→campos tocados, agora inclui `gplan__*`); `textoResultadoExport` (molde `salvar-produtos.ts`).
- Produces: `montarItensGrade(sujas, linhasPorId): {modelo_id, rev, grades:[{variante_numero, grades:{<tam>:qtd}}]}[]` — agrupa as chaves `gplan__<tam>` tocadas por modelo_id→variante (a linha de cor sabe seu `variante_ordem`→`variante_numero`), monta o jsonb de grade; `salvarGrades(itens): Promise<{salvos,conflito,erro,porLinha}>`. O Salvar da Visão Geral chama `exportar_salvar_produtos` (campos escalares) E `exportar_salvar_grades` (grades) quando houver grade tocada; relato somado.

- [ ] **Step 1: Teste que falha.**

```ts
// tests/unit/exportar-salvar-grades.test.ts
import { describe, it, expect } from "vitest";
import { montarItensGrade } from "@/lib/exportar/salvar-grades";
describe("grade — montar payload", () => {
  it("agrupa gplan__<variante>__<tam> tocados por modelo+variante", () => {
    // convencao fixada na Task 4: a chave em sujas carrega a variante (gplan__<variante_ordem>__<tam>)
    const sujas = new Map([["m1", { "gplan__1__40|M": "5", "gplan__1__42|G": "3" }]]);
    const linhasPorId = new Map([["m1", { rev: 7 }]]);
    const itens = montarItensGrade(sujas, linhasPorId);
    expect(itens).toEqual([{ modelo_id: "m1", rev: 7, grades: [{ variante_numero: 1, grades: { "40|M": 5, "42|G": 3 } }] }]);
  });
  it("duas variantes do mesmo modelo viram 2 entradas em grades", () => {
    const sujas = new Map([["m1", { "gplan__1__40|M": "5", "gplan__2__40|M": "4" }]]);
    const itens = montarItensGrade(sujas, new Map([["m1", { rev: 7 }]]));
    expect(itens[0].grades).toHaveLength(2);
  });
});
```

> ⚠️ Convenção fixada na Task 4: a chave em `sujas` é `gplan__<variante_ordem>__<tam>` (carrega a variante), embora a COLUNA da prévia seja `gplan__<tam>`. `montarItensGrade` faz o parse dessa chave para `{variante_numero, grades:{tam:qtd}}`, agrupando por variante dentro do modelo. `variante_ordem` = `variante_numero` (= ordem). Valores por `normalizarNumerico` (vírgula→ponto, vazio→null; célula vazia = qtd 0 ou omitida? decida: vazio → 0 na grade OU remove a chave — a RPC `_salvar_grade_revenda_core` só insere linhas com qtd>0, então 0/null pode significar "zerar aquele tamanho"; documente).

- [ ] **Step 2: Ver falhar.** Run: `npx vitest run tests/unit/exportar-salvar-grades.test.ts`.

- [ ] **Step 3: Implementar.** `salvar-grades.ts` (`montarItensGrade`/`salvarGrades`, `normalizarNumerico` reusado de `salvar-produtos.ts`). `ExportarDados.tsx`: no handler do Salvar (modo visao-geral), separar as chaves escalares (vão p/ `exportar_salvar_produtos` como hoje) das chaves de grade (`gplan__*` → `exportar_salvar_grades`); chamar as duas (sequencial), somar o relato ("N salvos / N conflito / N erro"); re-ler a prévia; limpar de `sujas` só o que salvou. `greal__*` nunca entra no payload.

- [ ] **Step 4: Ver passar.** Run vitest + `npx tsc --noEmit` + `npm run build`.

- [ ] **Step 5: Commit.**

```bash
git add src/lib/exportar/salvar-grades.ts src/components/exportar/ExportarDados.tsx tests/unit/exportar-salvar-grades.test.ts
git commit -m "feat(exportar): Salvar da grade (canal exportar_salvar_grades) + relato somado (task 5)"
```

---

### Task 6: Verificação de ponta a ponta

**Files:**
- Test: `tests/integration/exportar-grade.test.ts` (cenários finais) + unit existentes

- [ ] **Step 1: Integração (cópia local).** Confirmar de ponta a ponta: (a) leitura — planejada (`modelo_grades`) e real (`cad_grades.grades_reais`) aparecem em `gplan__*`/`greal__*` na linha de cor, na ordem de `tamanhos_grade`, produto sem grade = coluna vazia; (b) escrita — `exportar_salvar_grades` grava planejada de revenda (rev avança), recusa interno/importado (`grade_so_revenda`), recusa enviado ao corte / Integração (trava), P0409 em rev divergente, multi-tenant. Asserções reais.
- [ ] **Step 2: Regressão.** `editavel=false` (Exportar dados) → grade só leitura, sem input; tecido/aviamento/insumo não oferecem os mestres de grade. Rodar a suíte exportar completa.
- [ ] **Step 3: Gates.** `export DATABASE_URL=...54422...; npm test -- tests/integration/exportar-grade.test.ts tests/unit/exportar-grade-colunas.test.ts tests/unit/exportar-grade-render.test.ts tests/unit/exportar-salvar-grades.test.ts tests/unit/exportar-previa-tabela.test.ts tests/unit/exportar-modo.test.ts` + `npx tsc --noEmit` + `npm run build`.
- [ ] **Step 4: Commit.**

---

## Deploy (lote único)

1. Whole-branch review (Opus). Resolver achados.
2. Prévia 5190: marcar "Qtd planejada"/"Qtd real", ver a grade cor×tamanho (2 colunas por tamanho, na ordem da loja); editar célula de revenda e salvar (relato); célula de interno/importado esmaecida com motivo; real sempre só-leitura; aviso de nível cor; "Exportar dados" mostra a grade só-leitura e baixa.
3. Roteiro no PAINEL. Banco ANTES do site: `20261216100000` (leitura+grade) → `20261216110000` (RPC escrita de grade). Depois build + wrangler. Lote único com as outras frentes do Export. Posteriores às `20261215*`.
4. Pós-checagem: editar e salvar a grade de um produto de revenda real; conferir `modelo_grades` atualizado e rev avançou.
5. Anotar: renomear a migration untracked `20261213100000_carga_subcategorias_tecido_averara.sql` (timestamp duplicado).
