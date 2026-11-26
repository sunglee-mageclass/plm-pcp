# Exportar / Visão Geral — Tecido + Shooting (Fase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar 3 colunas ao Exportar/Visão Geral — "Tecido" (nome do Tecido 1, só-leitura), "Shooting" (Sim/Não por variante, nível Cor, editável na Visão Geral) e "Data de shooting" (coluna nova `modelos.data_shooting`, editável na Visão Geral) — visíveis no Exportar dados e editáveis (status/data) na Visão Geral.

**Architecture:** Banco: `_integracao_extras` passa a devolver o nome do Tecido 1 (`tecido`); `_exportar_produtos_core` emite `tecido` (escalar), `data_shooting` (escalar) e `shooting_status` (por variante, nível Cor, "Sim"/"Não" de `controle_qualidade.fotografado_variantes`) + traz `_cq_id` na linha de cor para a edição. Nova coluna `modelos.data_shooting date`; `data_shooting` entra na lista fechada de `exportar_salvar_produtos`. Front: 3 entradas no catálogo, render (DateField/toggle/texto) e edição (data pelo canal escalar; status por update direto em `controle_qualidade`, grant já existente).

**Tech Stack:** Postgres plpgsql DEFINER; React+TS, TanStack Query, shadcn, DateField; Vitest (unit + integração txn revertida). Branch `feature/plan-tecido-a1`, worktree `exportar-editavel`.

**Spec:** `docs/superpowers/specs/2026-11-26-exportar-tecido-shooting-design.md`

## Global Constraints

- **Branch:** `feature/plan-tecido-a1`. Cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (DDL só nela; `export DATABASE_URL=...54422...` antes de psql/npm test; NUNCA `/tmp/dburl.txt`).
- **`_core` vivo:** `20261216120000_exportar_grade_total_sku.sql`, md5 `69f6ccd0227ccf1529d86db3b9b43307`. Novas migrations `20261216130000+` POSTERIORES. Guarda-por-marcador (md5 muda) + round-trip + repinar testes de md5 legados (exportar-por-tipo/exportar-dados-permissao e os que pinam o md5).
- **Rótulos (verbatim):** coluna `tecido` = "Tecido" (grupo "Taxonomia"); `shooting_status` = "Shooting" (grupo "Shooting"); `data_shooting` = "Data de shooting" (grupo "Shooting"). Só no tipo PRODUTO.
- **Shooting por variante:** "Sim"/"Não" de `controle_qualidade.fotografado_variantes[variante_ordem] = true`. Aparece só no nível COR (como a grade). Editável SÓ na Visão Geral; no Exportar dados é só-leitura.
- **Edição do status:** o cliente já tem grant UPDATE em `controle_qualidade.fotografado_variantes` (confirmado) → a Visão Geral grava por UPDATE direto (`.eq("id", cqId)`), como `expedicao.lancamentos.tsx` faz. NÃO criar RPC para o status. A linha de cor precisa trazer `_cq_id`.
- **Data de shooting:** coluna NOVA `modelos.data_shooting date` (aditiva). Editável na Visão Geral pelo canal escalar (`exportar_salvar_produtos`, lista fechada). Formato ISO `yyyy-MM-dd` (DateField). NÃO dar grant de UPDATE ao cliente (vai pela RPC DEFINER).
- **Deploy:** banco ANTES do site; `NOTIFY pgrst` nas migrations; lote único. Volta: SITE antes do banco.
- **Fase 2 (fora):** renomear "Foto"→"Shooting" nas telas (Lançamentos, Sheet) + Data de shooting editável no Sheet do Desenvolvimento.
- **Gates por task:** testes tocados + `npx tsc --noEmit` 0 + `npm run build`; migration 1× com `psql -v ON_ERROR_STOP=1 -f`; `git commit --only`. PT-BR.

## Review Focus

1. **Produto sem Tecido 1** (ex. revenda/importado) → coluna "Tecido" vazia, não erro. (Task 1.)
2. **Produto sem CQ / sem `fotografado_variantes`** → "Shooting" = "Não" por variante (não erro, não "Sim" falso). (Task 1.)
3. **Variante sem par no CQ** (cq por variante_ordem ausente) → "Não". (Task 1.)
4. **Data de shooting inválida/vazia** no salvar → vazio limpa (`null`); formato errado recusa o item (não grava lixo). (Task 2.)
5. **Status editado em produto sem linha de CQ** (sem `_cq_id`) → a célula de shooting não deixa editar (sem cqId não há onde gravar), fica só-leitura com indicação. (Task 4/5.)

---

> ⚠️ ORDEM DAS TASKS: a Task 1 (coluna `data_shooting` + lista fechada) roda ANTES da Task 2 (leitura `_core`), porque o `_core` lê `modelos.data_shooting`. A migration da coluna (`20261216125000`) tem timestamp MENOR que a do `_core` (`20261216130000`).

### Task 1: Banco — coluna `modelos.data_shooting` + lista fechada de `exportar_salvar_produtos`

**Files:**
- Create: `supabase/migrations/20261216125000_modelos_data_shooting.sql`
- Create: `supabase/rollback/20261216125000_modelos_data_shooting_down.sql`
- Test: `tests/integration/exportar-tecido-shooting.test.ts`

**Interfaces:**
- Consumes: `exportar_salvar_produtos` (`20261215110000`); `modelos`.
- Produces: coluna `modelos.data_shooting date`. `exportar_salvar_produtos` aceita `data_shooting` na lista fechada (`v_chaves_ok` += `data_shooting`; validar como data, vazio→null) e grava `UPDATE modelos SET data_shooting = CASE WHEN v_c ? 'data_shooting' THEN nullif(btrim(coalesce(v_c->>'data_shooting','')),'')::date ELSE data_shooting END`.

- [ ] **Step 1: Teste que falha.**

```ts
// tests/integration/exportar-tecido-shooting.test.ts
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
describe.skipIf(!ehBancoLocal())("exportar — data_shooting (escrita)", () => {
  it("exportar_salvar_produtos grava data_shooting; vazio limpa; data inválida = erro", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // semear modelo interno; pegar id e rev (reusar helpers de exportar-editavel.test.ts)
      const r = await um<{ j: any }>(c, `select public.exportar_salvar_produtos($1::jsonb) as j`,
        [JSON.stringify([{ modelo_id: "<id>", rev: 0, campos: { data_shooting: "2026-12-25" } }])]);
      expect(r.j[0].status).toBe("salvo");
      const d = await um<{ data_shooting: string }>(c, `select data_shooting::text as data_shooting from modelos where id = $1`, ["<id>"]);
      expect(d.data_shooting).toBe("2026-12-25");
    });
  });
});
```

- [ ] **Step 2: Ver falhar.** `export DATABASE_URL=...54422...; npx vitest run tests/integration/exportar-tecido-shooting.test.ts` — FAIL (coluna/campo não existe).

- [ ] **Step 3: Migrations.** `20261216125000`: `ALTER TABLE public.modelos ADD COLUMN IF NOT EXISTS data_shooting date;` (aditiva; SEM grant de UPDATE ao cliente — vai pela RPC DEFINER). CREATE OR REPLACE de `exportar_salvar_produtos` (copiar corpo vivo da `20261215110000`): `v_chaves_ok` += `'data_shooting'`; NÃO em `v_txt`/`v_num`/`v_ids` — ramo próprio: se `v_c ? 'data_shooting'` e valor não-vazio, validar `::date` (sub-bloco EXCEPTION → item `erro`, motivo `data_invalida`, se não parsear); `UPDATE ... data_shooting = CASE WHEN v_c ? 'data_shooting' THEN nullif(btrim(coalesce(v_c->>'data_shooting','')),'')::date ELSE data_shooting END`. Guarda md5 da RPC. `NOTIFY pgrst`. Rollback: CREATE OR REPLACE devolvendo o corpo vivo da `20261215110000`; a coluna FICA (aditiva; drop separado opcional).

- [ ] **Step 4: Aplicar + ver passar.** psql -f + vitest. Testes: grava data válida; vazio `""`/null → limpa (null); data inválida "32/13/2026" → item `erro` (não grava lixo — RF4).

- [ ] **Step 5: Commit.**

```bash
git add supabase/migrations/20261216125000_modelos_data_shooting.sql supabase/rollback/20261216125000_modelos_data_shooting_down.sql tests/integration/exportar-tecido-shooting.test.ts
git commit -m "feat(exportar): coluna modelos.data_shooting + data_shooting na lista fechada do salvar (task 1)"
```

---

### Task 2: Banco — leitura: `tecido`, `shooting_status` (nível Cor) + `_cq_id`, e `data_shooting` (escalar) no `_core`/`_integracao_extras`

**Files:**
- Create: `supabase/migrations/20261216130000_exportar_tecido_shooting.sql`
- Create: `supabase/rollback/20261216130000_exportar_tecido_shooting_down.sql`
- Test: `tests/integration/exportar-tecido-shooting.test.ts` (acrescentar)

**Interfaces:**
- Consumes: `_integracao_extras` (`20261030110000`); `_exportar_produtos_core` (`20261216120000`, md5 `69f6ccd0`); `controle_qualidade.fotografado_variantes`; `modelos.data_shooting` (Task 1 já criou a coluna).
- Produces: `_integracao_extras` retorna `tecido` (= `artigos.nome` do Tecido 1; vazio p/ comprado). `_core` aceita `tecido`/`shooting_status`/`data_shooting` no `v_catalogo`. `tecido` e `data_shooting` = escalares (nível 1 + repetidos nos filhos). `shooting_status` = por variante no nível COR: "Sim"/"Não". A linha de COR ganha `_cq_id` (uuid do `controle_qualidade` do cad, ou null). `data_shooting` escalar = `modelos.data_shooting` ISO.

- [ ] **Step 1: Teste que falha** (cópia local, txn revertida)

```ts
// tests/integration/exportar-tecido-shooting.test.ts
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
describe.skipIf(!ehBancoLocal())("exportar — tecido + shooting", () => {
  it("tecido = nome do Tecido 1; shooting por variante no nível cor; data_shooting escalar", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // semear: modelo interno com Tecido 1 (modelo_tecidos tipo=tecido numero=1 -> artigo com nome "Malha X"),
      // 1 variante, controle_qualidade com fotografado_variantes {"1": true}, modelos.data_shooting = '2026-12-01'
      // (reusar helpers de seed de exportar-editavel/exportar-grade .test.ts)
      const r = await um<{ j: any }>(c, `select public.exportar_produtos($1,$2,$3::text[],$4::text[],$5) as j`,
        [null, null, ["nome","tecido","data_shooting"], ["1"], 1]);
      const l1 = r.j.niveis["1"][0];
      expect(l1.tecido).toBe("Malha X");
      expect(l1.data_shooting).toBe("2026-12-01");
      const r2 = await um<{ j: any }>(c, `select public.exportar_produtos($1,$2,$3::text[],$4::text[],$5) as j`,
        [null, null, ["cor_base","shooting_status"], ["2"], 1]);
      const cor = r2.j.niveis["2"].find((x: any) => "shooting_status" in x);
      expect(cor.shooting_status).toBe("Sim"); // variante 1 fotografada
      expect(cor._cq_id).toBeTruthy(); // linha de cor traz o cq_id p/ edição
    });
  });
});
```

- [ ] **Step 2: Ver falhar.** `export DATABASE_URL=...54422...; npx vitest run tests/integration/exportar-tecido-shooting.test.ts` — FAIL (`tecido`/`shooting_status` não no catálogo).

- [ ] **Step 3: Migrations.**
  - `_integracao_extras` (CREATE OR REPLACE, copiar corpo vivo da `20261030110000`): acrescentar ao `jsonb_build_object` a chave `'tecido'` = subselect do MESMO JOIN de `categoria_tecido` mas retornando `a.nome` (Tecido 1: `modelo_tecidos` tipo='tecido' numero=1 → `artigos a` da loja; ORDER BY created_at,id LIMIT 1). Comprado (revenda/importado) = null (não têm Tecido 1 interno). Guarda md5 do `_integracao_extras`.
  - `_core` (CREATE OR REPLACE, copiar corpo da `20261216120000`): 
    - `v_catalogo` += `'tecido'`, `'shooting_status'`, `'data_shooting'`.
    - `v_precisa_extras` passa a incluir `'tecido'` (já tem colecao/categoria_tecido/linha); `WHEN 'tecido' THEN to_jsonb(v_extras ->> 'tecido')` no bloco escalar do pai.
    - `data_shooting` escalar: `WHEN 'data_shooting' THEN to_jsonb(to_char(m.data_shooting, 'YYYY-MM-DD'))` (ou `to_jsonb(m.data_shooting)` — ISO; null se vazio) no mesmo bloco do pai. (A coluna `m.data_shooting` já existe: a migration da Task 1 (`20261216125000`) roda ANTES desta.)
    - `shooting_status` (por variante, nível COR): pré-carregar o `controle_qualidade` do cad do modelo (reusar o padrão do bloco CQ ~linha 318-328: `LEFT JOIN controle_qualidade cq ON cq.cad_id = cad.id`, cad mais recente) guardando `{modelo_id: {cq_id, fotografado_variantes}}`. Na linha de COR (`v_fil2`), se `shooting_status` ∈ campos: `shooting_status` = CASE WHEN `(fotografado_variantes ->> variante_ordem::text) = 'true'` THEN 'Sim' ELSE 'Nao' END (ASCII no banco? o rótulo exibido é do front; aqui pode ser 'Sim'/'Nao' ou boolean — DECIDA: retorne o texto "Sim"/"Não" direto, mas atenção a acento em RAISE — aqui é VALOR jsonb, não RAISE, então "Não" com acento é OK). Acrescentar `_cq_id` (uuid do CQ) à linha de COR (chave reservada, NÃO entra em `colunas`).
    - `shooting_status` NÃO é coluna de nível 1 (é por variante); se marcado sem nível 2, não aparece (como a grade — mas agora SEM aviso, decisão anterior).
    - Guarda md5 (antes `69f6ccd0`, depois novo) + `NOTIFY pgrst`. REVOKE/GRANT/IDOR preservados.
  - Rollback: CREATE OR REPLACE devolvendo os corpos EXATOS de `_core` (`20261216120000`) e `_integracao_extras` (`20261030110000`).

- [ ] **Step 4: Aplicar + ver passar.** psql -f + vitest. Testes: tecido do Tecido 1; tecido vazio p/ produto sem Tecido 1 (RF1); shooting "Sim"/"Não" por variante; produto sem CQ → "Não" (RF2); variante sem par → "Não" (RF3); `_cq_id` na linha de cor; `data_shooting` escalar. Repinar md5 legados.

- [ ] **Step 5: Commit.**

```bash
git add supabase/migrations/20261216130000_exportar_tecido_shooting.sql supabase/rollback/20261216130000_exportar_tecido_shooting_down.sql tests/integration/exportar-tecido-shooting.test.ts
git commit -m "feat(exportar): leitura tecido (nome) + shooting por variante (_cq_id) + data_shooting no _core (task 2)"
```

---

### Task 3: Front — catálogo das 3 colunas + editabilidade

**Files:**
- Modify: `src/lib/integracao/campos-export.ts`
- Modify: `src/lib/exportar/colunas-editaveis.ts`
- Test: `tests/unit/exportar-tecido-shooting-colunas.test.ts`

**Interfaces:**
- Consumes: `CAMPOS_EXPORT`; `EDITAVEL_BY_KEY`/`ehEditavel`.
- Produces: `CAMPOS_EXPORT` += `{key:"tecido",rotulo:"Tecido",soVariante:false,grupo:"Taxonomia"}`, `{key:"shooting_status",rotulo:"Shooting",soVariante:true,grupo:"Shooting"}` (soVariante=true: só preenche na linha de cor), `{key:"data_shooting",rotulo:"Data de shooting",soVariante:false,grupo:"Shooting"}`. `colunas-editaveis.ts`: `tecido` = `ro("derivado")` (só-leitura); `data_shooting` = `ed(...,"data")` (nova entrada "data", editável produto); `shooting_status` = editável por variante (nova entrada "simnao"). `EntradaExport` += `"data" | "simnao"`. `ehEditavel`: `data_shooting` editável (produto, não travado por integração); `shooting_status` editável (só na linha de cor — tratado no front por ter `_cq_id`); `tecido` nunca.

- [ ] **Step 1: Teste que falha** — asserções: os 3 no catálogo com grupo certo; `EntradaExport` aceita "data"/"simnao"; `ehEditavel("data_shooting","interno","nao_integravel",true,true)===true`; `ehEditavel("tecido",...)===false`; `EDITAVEL_BY_KEY.get("shooting_status")?.entrada === "simnao"`.
- [ ] **Step 2: Ver falhar.**
- [ ] **Step 3: Implementar.** Acrescentar ao catálogo + classificar. ⚠️ anti-drift `campos-export.test.ts` lê a migration do `_core` p/ validar chaves ∈ `v_catalogo`: apontar p/ `20261216130000` e ajustar contagens (+3). `exportar-campos-por-tipo` cobre só os outros tipos (sem mudança).
- [ ] **Step 4: Ver passar** + tsc.
- [ ] **Step 5: Commit** `git commit --only -- src/lib/integracao/campos-export.ts src/lib/exportar/colunas-editaveis.ts tests/unit/exportar-tecido-shooting-colunas.test.ts tests/unit/campos-export.test.ts`.

---

### Task 4: Front — render das 3 colunas na PreviaTabela

**Files:**
- Modify: `src/components/exportar/PreviaTabela.tsx`
- Test: `tests/unit/exportar-tecido-shooting-render.test.ts`

**Interfaces:**
- Consumes: `estadoCelula`/`EDITAVEL_BY_KEY` (entradas "data"/"simnao"); linha de cor com `_cq_id`/`_variante_ordem`; `DateField`.
- Produces: célula `data_shooting` = `DateField` (editável Visão Geral) / texto dd/mm/aaaa (só-leitura/Export); `shooting_status` = toggle "Sim"/"Não" clicável (Visão Geral, só com `_cq_id`) / texto (Export); `tecido` = texto. `onEditarCelula(modeloId, "data_shooting", isoString)` (escalar); o status chama um novo callback `onEditarShooting(cqId, varianteOrdem, novo)` (ver Task 5) — ou `onEditarCelula` com chave especial `shooting__<cq_id>__<variante_ordem>`. Decidir e documentar.

- [ ] **Step 1: Teste que falha** — render: Visão Geral, linha de cor com `_cq_id` e `shooting_status="Não"` → clicar no toggle chama o callback com (cqId, ordem, true); `data_shooting` vira DateField e editar chama onEditarCelula(modeloId,"data_shooting",iso); Export (editavel=false) → tudo texto; `tecido` sempre texto.
- [ ] **Step 2: Ver falhar.**
- [ ] **Step 3: Implementar.** No `estadoCelula`/render: `entrada==="data"` → DateField; `entrada==="simnao"` → botão/checkbox Sim-Não; tratar `tecido` como leitura. Shooting editável só com `l._cq_id != null` (RF5: sem CQ → só-leitura). Export = só-leitura (texto "Sim"/"Não", data dd/mm/aaaa).
- [ ] **Step 4: Ver passar** + tsc + build. Regressão: `exportar-previa-tabela`/`exportar-previa-editar`/`exportar-grade-render`.
- [ ] **Step 5: Commit.**

---

### Task 5: Front — salvar: data (canal escalar) + status do shooting (update direto em CQ)

**Files:**
- Modify: `src/components/exportar/ExportarDados.tsx`
- Modify: `src/lib/exportar/salvar-produtos.ts` (data_shooting já entra como escalar — confirmar que `montarItens` o inclui; `CHAVE_ESCRITA_EXPORT` identidade)
- Create: `src/lib/exportar/salvar-shooting.ts` (update direto em controle_qualidade)
- Test: `tests/unit/exportar-salvar-shooting.test.ts`

**Interfaces:**
- Consumes: `exportar_salvar_produtos` (data_shooting); grant UPDATE em `controle_qualidade.fotografado_variantes`.
- Produces: `data_shooting` vai no canal escalar (nada novo além de a chave estar na lista fechada — `montarItens` já manda qualquer chave suja escalar; confirmar `CHAVE_ESCRITA_EXPORT` não precisa mapear data_shooting, é identidade). `salvarShooting(edits): Promise<...>` em `salvar-shooting.ts`: agrupa por `cq_id`, lê o `fotografado_variantes` atual (da linha/estado), aplica os toggles, `supabase.from("controle_qualidade").update({ fotografado_variantes }).eq("id", cqId)` (merge: manter as outras variantes). O Salvar da Visão Geral chama os 3 canais (produtos escalar + grades + shooting) e soma o relato. Sujas do shooting: chave `shooting__<cq_id>__<variante_ordem>` em sujas (como a grade carrega variante).

- [ ] **Step 1: Teste que falha** — `salvarShooting` monta o update certo (merge do jsonb, preserva outras variantes); mock do supabase confirma `.update({fotografado_variantes:{...}}).eq("id",cqId)`.
- [ ] **Step 2: Ver falhar.**
- [ ] **Step 3: Implementar.** `salvar-shooting.ts` puro (montar o jsonb) + a mutation. No handler do Salvar, separar as chaves `shooting__*` das demais; chamar `salvarShooting`; somar relato; limpar sujas do que salvou. ⚠️ merge: o update de `fotografado_variantes` deve preservar as variantes não tocadas (ler o estado atual do produto, aplicar só os toggles).
- [ ] **Step 4: Ver passar** + tsc + build.
- [ ] **Step 5: Commit.**

---

### Task 6: Verificação de ponta a ponta

**Files:**
- Test: `tests/integration/exportar-tecido-shooting.test.ts` + unit

- [ ] **Step 1:** Integração (cópia local): leitura das 3 (tecido/shooting por variante/data_shooting); `exportar_salvar_produtos` grava data_shooting; update de `fotografado_variantes` reflete no shooting_status relido; produto sem Tecido 1 = tecido vazio; sem CQ = shooting "Não".
- [ ] **Step 2:** Regressão: Export (modo exportar) mostra as 3 só-leitura; Visão Geral edita data e status; Visão Geral só tipo produto; grade/escalares intactos.
- [ ] **Step 3:** Gates: `export DATABASE_URL=...54422...; npm test -- tests/integration/exportar-tecido-shooting.test.ts tests/unit/exportar-tecido-shooting-colunas.test.ts tests/unit/exportar-tecido-shooting-render.test.ts tests/unit/exportar-salvar-shooting.test.ts tests/unit/exportar-modo.test.ts` + `npx tsc --noEmit` + `npm run build`.
- [ ] **Step 4:** Commit.

---

## Deploy (lote único)
1. Whole-branch review (Opus). Resolver achados.
2. Prévia 5190/5191: Export mostra Tecido/Shooting/Data de shooting (só-leitura); Visão Geral edita a data (DateField) e o status (toggle Sim/Não por variante, nível Cor); Tecido só-leitura; produto sem CQ = shooting "Não" e não editável.
3. Banco ANTES do site: `20261216125000` (coluna data_shooting + lista fechada) → `20261216130000` (leitura tecido/shooting/_cq_id). Depois build + wrangler. Lote único.
4. Pós-checagem: marcar shooting de uma variante na Visão Geral e conferir em Lançamentos (mesma fonte); gravar uma data e conferir.
5. Renomear a migration untracked `20261213100000_carga_subcategorias_tecido_averara.sql` (timestamp duplicado).
