# LOSS do tecido no Plan. Tecido — Plano de construção (Deploy A)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A compra de tecido do Plan. Tecido (necessidade, Resumo, Modo Plano, Drawer, prévia e quantidade do "Fazer pedido", custo da vaga) passa a contar `consumo × (1 + perda/100)` com a MESMA perda do card; card já cortado conta pela metragem ENVIADA e a cobertura desconta o que ele já baixou — nada 2×, nada faltando. A baixa não muda.

**Architecture:** Uma função SQL pura nova (`_plan_tecido_metros_variante`) é a fonte única da conta de metros, espelhada em TS (`metrosVariante`) e provada por uma fixture compartilhada (anti-drift SQL ⇄ TS). O core da necessidade vira UNION ALL de 2 ramos (vaga não cortada pelo helper; vaga cortada pela `cad_tecido_variantes.metragem_enviada`); a prévia herda os dois e ganha as CTEs `cortado`/`cortado_nonsel` que creditam no déficit só a baixa que a pedida bruta NÃO cobre (rolo, OC fora do `oc_link`, OC aplicada pura), mais 2 chaves aditivas na `cobertura`. Tudo numa única migration de catálogo no fim da cadeia do Deploy A (`20261231370000`, gerada por script sobre o texto vivo da cópia, guarda md5 ANTES/DEPOIS, `_down` LIFO). A tela espelha: `metrosDaVariante` (enviada vence), campo "perda %" na vaga sem card, marcador "CORTADO · enviado", hover "já cortado (baixado)".

**Tech Stack:** PostgreSQL 15 (PL/pgSQL + SQL puro), Supabase (Postgres local 54422), TypeScript/React (Vite), Vitest (unit + integração em `withTx`), Python 3 (gerador da migration, fora do git), kit de deploy em bash.

**Spec:** `docs/superpowers/specs/2026-12-17-loss-tecido-design.md` (desenho APROVADO pelo dono; §9 = decisão final) + leitura conferida `.superpowers/sdd/2026-12-17-loss-tecido/leitura-conferida.md`. Molde da migration: `supabase/migrations/20261231350000_e1_plano_deriva_todos.sql` + `.superpowers/sdd/2026-12-16-e1-sobra-delta/c05x-fix-report.md`.

## Global Constraints

- **Banco: SÓ a cópia local** `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (já tem o Deploy A até a `350000` aplicado). **NUNCA** `/tmp/dburl.txt`, `~/.sistrama/producao-db-url`, `.env` do repo, produção. Todo teste de banco em `withTx` (BEGIN…ROLLBACK); o gerador prova os md5 DEPOIS numa transação REVERTIDA. A migration **não é aplicada de vez** pelo executor — o coordenador aplica depois, com a frente pronta. Nunca `\i` dentro de `BEGIN…ROLLBACK` (CLAUDE.md regra 1).
- **Funções que NÃO mudam** (invariante 4 do CLAUDE.md e §3.6 do desenho): `_estoque_tecido_core` (md5 pinado pelo extrato), `_baixar_estoque_tecido_corte_core` (decisão 2 do dono), `_plan_tecido_situacao_ocs_core`, `_plan_tecido_fazer_pedido_core`, `_e1_plano_derivar`, `_e1_card_gravar_do_plano`, `_salvar_plan_tecido_core` (36c7e23f — pino `deriva350_dep` da 350000), `_salvar_plan_tecido_cards_core`, `_replicar_cards_plan_tecido_core`, `_custo_linha`, `_completar_deficit_corte_variante`. Mexer em qualquer uma = PARE e avise o coordenador.
- **Invariante 15 (custo previsto no servidor):** o custo da vaga em TS espelha `_custo_linha` (preço × consumo × (1+perda/100), 2 casas; tolerância R-CD4 0,01) — o servidor segue dono do custo gravado; a tela só exibe.
- **Nenhum CHECK/RAISE de validação 0..100 no servidor** (§3.5): só `clampLoss` no cliente. Se o dono exigir, é outra migration (`380000`), fora deste plano.
- **Migration:** `supabase/migrations/20261231370000_loss_tecido_compra.sql` + `supabase/rollback/20261231370000_loss_tecido_compra_down.sql`; só catálogo (1 `CREATE FUNCTION` + 2 `CREATE OR REPLACE`), `SET client_encoding='UTF8'`, `BEGIN; SET LOCAL lock_timeout='1500ms'; SET LOCAL transaction_timeout='30s'; … COMMIT;`, cabeçalho `ACCEPTED-MD5` no formato que `savepoints/deploy-a-2026-12/kit/deriva-pins.pl` lê (função NOVA = linha `ANTES  (ausente: funcao NOVA)`; cada md5 DEPOIS aparece ≥ 2× no arquivo: cabeçalho + guarda); mensagens de RAISE **só ASCII** (`loss370_fn`, `loss370_pos`, `loss370_down`, ERRCODE P0001). ANTES pinados: nec `825a4b1b1cca8e3309f10b272fc8c76d`, prévia `149ccb37cd945baa9665fcb2217ecc51`. Ordem: … `350000` → **`370000`** → SITE; volta LIFO `370000_down` ANTES do `350000_down`. A `360000` fica RESERVADA (pacote "concorrência" do backlog) — não usar.
- **Vitest:** `DATABASE_URL` local fixada, **caminho LITERAL** do arquivo (`npx vitest run tests/unit/plan-tecido-loss.test.ts`), integração **um arquivo por vez** com `--no-file-parallelism` e a cópia quieta. Unit inteiro = **baseline de 20 falhas em 6 arquivos** (`armario-montagem` 13, `insumos-padrao` 1, `integracao-tela-fonte` 2, `modularidade-f2-puras` 1, `plan-tecido-distribuicao-fonte` 2, `ui-padroes-antidrift` 1) — nenhuma falha nova.
- **Build/tsc:** antes de cada commit `npm run build` (vite não roda tsc) e `npx tsc --noEmit` sem erro novo (hoje 0).
- **Git:** branch `grade/e1-grade-unica` na worktree `.claude/worktrees/grade-e1`; **`git commit --only <arquivos>`** (nunca `git add -A`, nunca `git stash`); trailer em TODO commit: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Arquivo novo: `git add <esse arquivo>` antes do `--only`. ⚠️ A worktree tem alterações alheias NÃO commitadas (`src/components/planejamento/…`): `--only` leva TODO hunk pendente do arquivo — antes de cada commit, `git diff -- <arquivo>` e PARE se aparecer hunk que não é desta frente.
- **Revisão (cadeia de modelos):** banco (T1–T3) revisado pelo **Opus**; telas (T4–T5) pelo **Sonnet**; revisão FINAL da frente (T7) pelo **Opus**. Nada vai para o painel do dono sem a revisão final.
- **Ordem de deploy / janela:** banco ANTES do site (§4 do desenho). Site velho + banco novo: o "a comprar ao vivo" subestima até recarregar; chaves novas ignoradas. Documentar no README do kit (T6).
- **Idioma:** comentários, mensagens de tela, Manual e commits em português (RAISE em ASCII).

## Review Focus

Casos que o desenho implica mas nenhum teste do §8 cobre de saída — cada um ganha teste na tarefa dona (marcado `[RF-n]` nos passos):

1. **[RF-1] Card cortado cuja Explosão tem cor FORA do BOM da vaga** (cor só no CAD): o servidor conta a enviada dessa cor (ramo b) mas a árvore da tela não tem a variante → a paridade ao vivo (8.f) tem de ser avaliada só nas variantes presentes nos dois lados e a cor extra tem de aparecer na `cobertura` do servidor (não some). → T3 (teste de paridade) e T4 (`necVivoPorVariante` ignora o que não tem).
2. **[RF-2] Card cortado com enviada > 0 em UMA cor e 0 nas outras**: SQL conta 0 para as outras (ramo b, `metragem_enviada > 0`); a tela tem de marcar `metragem_enviada = 0` nessas cores (não `null`), senão `metrosDaVariante` cai no ramo (a) e a paridade quebra. → T5 (`modelos-reais.ts`) + T4 (unit).
3. **[RF-3] Baixa sem `oc_tecido_item_id`** (origem manual/ajuste; 0 casos na cópia hoje): entra em `cortado_baixado_m`, crédito 0 (não há pedida que a cubra nem rolo). → T3.
4. **[RF-4] Perda digitada fora de 0..100 / vazia / negativa** na vaga sem card: `clampLoss` devolve 0..100, campo vazio = 0, o Salvar manda o valor clampado. → T5.
5. **[RF-5] Seleção de vagas (`_slot_ids`) em que a vaga cortada fica FORA da seleção**: `nonsel_net = greatest(0, nonsel − cortado_nonsel.credito)` — sem isto a vaga cortada fora da seleção come o pool próprio por metros que saíram de um rolo. Com `_slot_ids` NULL as CTEs `cortado_nonsel` ficam vazias e o resultado é o da coleção cheia. → T3.

---

### Task 0: Leitura, baseline e re-medição do §5 com a regra do §9

**Files:**
- Create: `.superpowers/sdd/2026-12-17-loss-tecido/t0-baseline.md` (fora do git; notas do executor)
- Read: desenho (inteiro), leitura conferida, `20261231350000_e1_plano_deriva_todos.sql` (cabeçalho + guarda + pós), `c05x-fix-report.md` §"Item 1", `tests/integration/e1-helpers.ts`, `tests/integration/db.ts:366-376`, `tests/integration/plan-tecido-reserva-outras.test.ts` (padrão `pg_temp`), `tests/fixtures/custo-bom-casos.ts`.

**Interfaces:**
- Produces: `t0-baseline.md` com (a) md5 vivos; (b) baseline unit; (c) os NÚMEROS do §9 para RESORT 27 que T2/T3 pinam (nec, déficit, nº linhas da cobertura, crédito novo) + a "impressão digital" dos dados (nº de vagas, variantes do plano, baixas de cortados) que o teste usa como guarda.

- [ ] **Step 1: Conferir os md5 vivos na cópia (só leitura)**

Run:
```bash
psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -At -c "select md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])'))), md5(pg_get_functiondef(to_regprocedure('public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])'))), md5(pg_get_functiondef(to_regprocedure('public._custo_linha(numeric,numeric,numeric)'))), to_regprocedure('public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)') is null, md5(pg_get_functiondef(to_regprocedure('public._salvar_plan_tecido_core(uuid,jsonb,integer)'))), md5(pg_get_functiondef(to_regprocedure('public._e1_plano_marcas_aplicar(uuid,jsonb,jsonb,boolean)')));"
```
Expected: `825a4b1b1cca8e3309f10b272fc8c76d|149ccb37cd945baa9665fcb2217ecc51|461a79844e15f336824e52aca4986f42|t|36c7e23f13c63474d32177d2226b9694|defbeb0622777f2ba69b49590116074d` (nec e prévia no ANTES; helper ausente; 350000 viva). Diferente = PARE e avise.

- [ ] **Step 2: Baseline unit**

Run: `DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres" npx vitest run tests/unit 2>&1 | tail -8`
Expected: `20 failed` em 6 arquivos (lista nas Global Constraints). Anotar o total de testes.

- [ ] **Step 3: Re-medir RESORT 27 (Ave Rara, tenant `20c84a36-b7a0-4c26-ac59-52cb11e9d979`, coleção `890e16dc-0926-4cf4-adf4-cdb82d28205a`) HOJE e com a regra do §9, em `BEGIN READ ONLY … ROLLBACK`**

Script (adaptar a réplica das CTEs da prévia que o desenho §5 já usou; a parte nova é o ramo (b) e as CTEs `cortado`): hoje = `select sum(nec_m), sum(deficit_m), count(*) from jsonb_array_elements((previa)->'cobertura')` → esperado `97417.25 | 29247.66 | 202`. Depois (réplica): nec por variante = ramo (a) com `(1+loss/100)` para vagas NÃO cortadas **e para vagas cortadas sem nenhuma `metragem_enviada > 0`** (§9: OPVL1520 volta ao ramo a = 736,512 m; ACBR0334 não tem variante no plano → 0) + ramo (b) `Σ metragem_enviada` para as demais 16 cortadas; crédito = baixas FIFO em rolo dos cortados (427,22 m) + baixas em OC fora do `oc_link`/aplicada pura (medir: hoje há 5 baixas FIFO em OC não-rolo, 450,90 m — classificar cada uma pelo `oc_link`).
Expected (ordem de grandeza, a CONFIRMAR pelo script): nec ≈ 100.599,83 + 736,51 = **≈ 101.336,34 m**; déficit ≥ 30.289,15 (o do §5 era com OPVL1520 = 0); linhas da cobertura 202 (ACBR0334 some? não — ele nunca teve variante no plano; conferir quantas linhas). Registrar os 4 números com 2 casas + a impressão digital: `count(slots)`, `count(plan_tecido_variantes com variante_tecido_id)`, `count(estoque_tecido_baixas de CAD cortado da coleção)` = hoje 46 baixas (5 fifo OC + 4 fifo rolo + 37 vínculo).

- [ ] **Step 4: Conferir os 3 cards-exemplo com `_slot_ids` do card** (só leitura): BTCC0541 ramo (a) = **187,824**; OPVC1596 enviada **541,80** (baixou 541,80 da OC 000001654 em `oc_link` `has_card` → crédito 0); OPVC1616 enviada **432,00**, baixas 288,00 = 206,22 em 3 rolos FORA + 81,78 em OC vinculada → crédito 206,22. Anotar os `slot_id` e `variante_tecido_id` de cada um no `t0-baseline.md` (os testes de T2/T3 usam `ref` + coleção para achá-los, não ids fixos).

- [ ] **Step 5: Gravar `t0-baseline.md`** (sem commit — fora do git).

**Estimativa:** 0,5 h de agente.

---

### Task 1: Fonte única da conta de metros — helper SQL + `metrosVariante` TS + fixture anti-drift

**Files:**
- Create: `tests/fixtures/loss-tecido-casos.ts`
- Create: `tests/unit/plan-tecido-loss.test.ts`
- Create: `tests/integration/loss-tecido.test.ts` (nasce com o bloco "helper"; T2/T3 acrescentam blocos)
- Create (fora do git): `.superpowers/sdd/2026-12-17-loss-tecido/mig-370000/gen.py`, `mig.tpl`, `down.tpl`, `helper.sql`
- Create: `supabase/migrations/20261231370000_loss_tecido_compra.sql` + `supabase/rollback/20261231370000_loss_tecido_compra_down.sql` (versão 1: só o helper; T2 e T3 regeneram)
- Modify: `src/lib/plan-tecido/calc.ts:35-37` (`necessidadeVariante`) + novo `metrosVariante`, `clampLoss`

**Interfaces:**
- Produces (SQL): `public._plan_tecido_metros_variante(_consumo numeric, _loss numeric, _grade numeric, _mult numeric) RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public` = `coalesce(_consumo,0) * (1 + coalesce(_loss,0)/100.0) * coalesce(_grade,0) * coalesce(_mult,1)`; sem `round`; `REVOKE EXECUTE ON FUNCTION public._plan_tecido_metros_variante(numeric, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated;` (cópia literal do padrão `_custo_linha` em `20261019300000:882`).
- Produces (TS, `calc.ts`): `export const metrosVariante = (consumo: number, loss: number, grade: number, mult: number): number` — **mesma ordem de parâmetros do SQL**; `export const necessidadeVariante = (consumo: number, gradeTotal: number, mult: number, loss = 0): number => metrosVariante(consumo, loss, gradeTotal, mult)` (4º parâmetro opcional, chamadores antigos intactos); `export const clampLoss = (n: unknown): number => Math.min(100, Math.max(0, Number(n) || 0))`.
- Produces (fixture): `export type CasoMetros = { nome: string; consumo: number; loss: number; grade: number; mult: number; esperado: number }`, `export const CASOS_METROS: CasoMetros[]` (loss 0 / 5 / 18 / consumo 0 / mult 2 / grade 0 / BTCC0541 `1.72,5,104,1 → 187.824`), `export type CasoCusto = { nome: string; preco: number; consumo: number; loss: number; esperado: number }`, `export const CASOS_CUSTO: CasoCusto[]` (com meio centavo: `20.04, 1.72, 5 → 36.19`; `1, 1.005, 0 → 1.01` SQL), `export const TOLERANCIA_CUSTO = 0.01` (só no custo; metros são exatos a 1e-9).
- Produces (gerador): `python3 gen.py` escreve os 2 arquivos BYTE A BYTE a partir de `mig.tpl`/`down.tpl` + os `*.sql` de corpo, lê o texto VIVO da cópia (`pg_get_functiondef`) para os ANTES, PARA se o md5 vivo ≠ ANTES pinado (ou se a 370000 já estiver viva), e PROVA os md5 DEPOIS aplicando a migration numa txn revertida (padrão `c05x-fix-report.md`).

- [ ] **Step 1: Escrever a fixture `tests/fixtures/loss-tecido-casos.ts`** (cabeçalho no padrão de `custo-bom-casos.ts`: "mudou a regra? mude TS, SQL e AQUI").

- [ ] **Step 2: Escrever o teste unit RED `tests/unit/plan-tecido-loss.test.ts`**

```ts
import { CASOS_METROS, CASOS_CUSTO, TOLERANCIA_CUSTO } from "../fixtures/loss-tecido-casos";
import { metrosVariante, necessidadeVariante, clampLoss } from "@/lib/plan-tecido/calc";
it.each(CASOS_METROS)("metrosVariante $nome", (c) => expect(metrosVariante(c.consumo, c.loss, c.grade, c.mult)).toBeCloseTo(c.esperado, 9));
it("necessidadeVariante sem o 4º parâmetro = sem perda (chamadores antigos)", () => expect(necessidadeVariante(1.4, 90, 1)).toBeCloseTo(126, 9));
it("necessidadeVariante(…, loss) delega", () => expect(necessidadeVariante(1.72, 104, 1, 5)).toBeCloseTo(187.824, 9));
it.each([[-3, 0], [150, 100], [NaN, 0], ["", 0], [5, 5]])("clampLoss(%p) = %p", (i, o) => expect(clampLoss(i)).toBe(o));
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres" npx vitest run tests/unit/plan-tecido-loss.test.ts`
Expected: FAIL — `metrosVariante`/`clampLoss` não exportados.

- [ ] **Step 4: Implementar em `calc.ts`** `metrosVariante`, `necessidadeVariante` com 4º parâmetro, `clampLoss` (assinaturas acima; `slotMetros`/`necessidadePorTecido` NÃO mudam ainda — é a T4).

- [ ] **Step 5: Rodar e ver passar** (mesmo comando). Expected: PASS. Rodar também `tests/unit/plan-tecido-calc.test.ts` e `tests/unit/plan-tecido-resumo-ao-vivo.test.ts`: PASS (sem regressão).

- [ ] **Step 6: Escrever o bloco "helper" do teste de integração RED `tests/integration/loss-tecido.test.ts`** (`withTx`, `RODA = hasDb && ehBancoLocal()`; aplica `supabase/migrations/20261231370000_loss_tecido_compra.sql` com `aplicarArquivo` de `./mig-txn` dentro da txn):

```ts
it.each(CASOS_METROS)("SQL _plan_tecido_metros_variante $nome == fixture", async (c) => { /* select public._plan_tecido_metros_variante($1,$2,$3,$4) → toBeCloseTo(c.esperado, 9) */ });
it.each(CASOS_CUSTO)("SQL _custo_linha $nome == fixture (tolerância 0,01)", …);
it("helper: IMMUTABLE, search_path=public, SEM execute para PUBLIC/anon/authenticated", …); // has_function_privilege × 3 = false; provolatile = 'i'
it("helper: nullos viram 0/1 (consumo null → 0; mult null → 1)", …);
```

- [ ] **Step 7: Rodar e ver falhar**: `… npx vitest run tests/integration/loss-tecido.test.ts --no-file-parallelism` → FAIL (arquivo da migration não existe).

- [ ] **Step 8: Escrever `helper.sql`, `mig.tpl`, `down.tpl`, `gen.py`** (fora do git) e gerar a versão 1 da migration + `_down`. Nesta versão: guarda = helper ausente ou no DEPOIS (`loss370_fn`); pós = md5 DEPOIS do helper + ACL (`loss370_pos`); `_down` = `DROP FUNCTION` só se nenhum `prosrc` de `public` o cita (senão P0001 `loss370_down`). Cabeçalho ACCEPTED-MD5: `public._plan_tecido_metros_variante(numeric,numeric,numeric,numeric)` / `ANTES  (ausente: funcao NOVA)` / `DEPOIS <md5>`.

- [ ] **Step 9: Rodar e ver passar** (Step 7). Depois `perl savepoints/deploy-a-2026-12/kit/deriva-pins.pl . 370000:20261231370000_loss_tecido_compra.sql` → imprime 1 linha `FN|370000|…|-|<md5>` sem `PARE`.

- [ ] **Step 10: Build + tsc + commit**

```bash
npm run build && npx tsc --noEmit
git add tests/fixtures/loss-tecido-casos.ts tests/unit/plan-tecido-loss.test.ts tests/integration/loss-tecido.test.ts supabase/migrations/20261231370000_loss_tecido_compra.sql supabase/rollback/20261231370000_loss_tecido_compra_down.sql
git commit --only src/lib/plan-tecido/calc.ts tests/fixtures/loss-tecido-casos.ts tests/unit/plan-tecido-loss.test.ts tests/integration/loss-tecido.test.ts supabase/migrations/20261231370000_loss_tecido_compra.sql supabase/rollback/20261231370000_loss_tecido_compra_down.sql -m "feat(loss): fonte unica da conta de metros (helper SQL + metrosVariante TS + fixture anti-drift)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**Estimativa:** 1,5 h.

---

### Task 2: `_plan_tecido_nec_variante_core` com 2 ramos + regra do §9

**Files:**
- Create (fora do git): `mig-370000/nec_antes.sql` (texto vivo, lido pelo gerador), `nec_depois.sql`
- Modify: `supabase/migrations/20261231370000_loss_tecido_compra.sql` + `_down` (regenerados: helper + nec)
- Modify: `tests/integration/loss-tecido.test.ts` (bloco "nec")

**Interfaces:**
- Produces: `public._plan_tecido_nec_variante_core(_tenant uuid, _colecao_id uuid, _slot_ids uuid[] DEFAULT NULL)` — MESMA assinatura, retorno `TABLE(artigo_id uuid, variante_tecido_id uuid, nec_m numeric)`, `LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'`, mesma ACL. Corpo = `select artigo_id, variante_tecido_id, sum(m)::numeric as nec_m from ( (a) union all (b) ) x group by 1,2`:
  - **(a)** os joins/filtros de HOJE (reprovado sai salvo se cortado; vaga sem card conta; `_slot_ids`), `m = public._plan_tecido_metros_variante(mt.consumo, mt.loss_percent, vv.grade_total, vv.multiplicador)`, artigo `coalesce(vt.artigo_id, mt.artigo_id)`, **mais** o filtro `and not exists (select 1 from cad c join cad_tecidos ct on ct.cad_id = c.id join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id where c.modelo_id = sl.modelo_id and c.enviado_corte and ctv.metragem_enviada > 0 and ctv.variante_tecido_id is not null)` (§9: só sai do ramo (a) quando alguma cor tem enviada > 0).
  - **(b)** `from plan_tecido p … join plan_tecido_slots sl … join cad c on c.modelo_id = sl.modelo_id and c.enviado_corte join cad_tecidos ct on ct.cad_id = c.id join cad_tecido_variantes ctv on ctv.cad_tecido_id = ct.id and ctv.metragem_enviada > 0 and ctv.variante_tecido_id is not null join variantes_tecido vt on vt.id = ctv.variante_tecido_id where p.colecao_id = _colecao_id and p.tenant_id = _tenant and (_slot_ids is null or sl.id = any(_slot_ids)) and vt.artigo_id is not null`; `m = ctv.metragem_enviada`, artigo `vt.artigo_id`. Sem loss, sem multiplicador. (Reprovado cortado entra — como hoje.)
- Consumes: helper da T1. md5 DEPOIS do nec = definitivo nesta tarefa (T3 não o altera).

- [ ] **Step 1: Escrever os testes RED (bloco "nec" em `loss-tecido.test.ts`)** — todos em `withTx` + `aplicarArquivo(c, MIG)`; alvo por `ref` na coleção RESORT 27 (`modelos.ref`, `colecao_id` da coleção `RESORT 27` do tenant `Ave Rara`, achados por nome), `slot_id` pelo `plan_tecido_slots.modelo_id`:

```ts
it("BTCC0541 (não cortado, 1,72 m × 104 pç × 1,05) nec = 187,824", …); // nec_variante_core(tenant, col, [slot]) → soma toBeCloseTo(187.824, 6)
it("OPVC1596 (cortado, enviada em 3 cores) nec = 541,80 e NÃO 630 pela grade", …);
it("OPVC1616 (cortado) nec = 432,00 (a enviada inclui o déficit de corte 144)", …);
it("§9: OPVL1520 (cortado, NENHUMA enviada > 0) fica no ramo (a) = 736,512", …);
it("§9: ao dar enviada > 0 a UMA cor de OPVL1520, o card inteiro passa ao ramo (b): as outras cores contam 0", …); // update cad_tecido_variantes set metragem_enviada = 10 where … limit 1 (na txn) → nec = 10 e só 1 variante
it("[RF-1] cor da Explosão FORA do BOM da vaga entra pela enviada", …); // insert cad_tecido_variantes (cor nova, enviada 7) na txn → aparece com 7
it("reprovado NÃO cortado sai; vaga sem card conta com loss; _slot_ids NULL = coleção inteira", …);
it("reflexo (8.b): por variante de RESORT 27 cujas vagas são TODAS de cards não cortados com plano == card, nec == espelho de reserva_mod", …); // reusar SQL_RESERVA_POR_COLECAO de plan-tecido-reserva-outras.test.ts (exportar a const ou copiar com comentário de origem)
it("RESORT 27 inteira: nec == valor do t0-baseline (±0,01) e nec_depois − nec_hoje == Σ loss das não cortadas + Σ(enviada − grade) das cortadas em (b)", …); // guarda: impressão digital dos dados (contagens do T0) senão `return` com console.warn
it("md5 DEPOIS do nec == E1_MD5-like do cabeçalho; ACL igual ao ANTES; 1 assinatura por nome; texto cita metragem_enviada", …);
```

- [ ] **Step 2: Rodar e ver falhar**: `… npx vitest run tests/integration/loss-tecido.test.ts --no-file-parallelism` → FAIL (nec continua 178,88 / 630 / 405,12).

- [ ] **Step 3: Escrever `nec_depois.sql`** com o corpo acima (comentários em PT sem acento no RAISE — o corpo é SQL puro, sem RAISE). Estender `gen.py`: lê o ANTES vivo (`825a4b1b…`), guarda `loss370_fn` (nec no ANTES ou no DEPOIS), pós-condição md5/ACL/1 assinatura/`position('metragem_enviada' in prosrc) > 0`; `_down` devolve o texto ANTES (guarda: DEPOIS ou ANTES). Regenerar.

- [ ] **Step 4: Rodar e ver passar** (Step 2). Expected: PASS em todos; anotar o md5 DEPOIS do nec no `t0-baseline.md`.

- [ ] **Step 5: Medir o custo** (txn revertida): `explain analyze select * from _plan_tecido_nec_variante_core(tenant, RESORT 27)` antes/depois → anotar (esperado: mesma ordem de ms).

- [ ] **Step 6: Commit**

```bash
git commit --only supabase/migrations/20261231370000_loss_tecido_compra.sql supabase/rollback/20261231370000_loss_tecido_compra_down.sql tests/integration/loss-tecido.test.ts -m "feat(loss): necessidade com perda e card cortado pela metragem enviada (2 ramos; §9)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**Estimativa:** 2 h.

---

### Task 3: Prévia com `cortado`/`cortado_nonsel`/`outras_col` + chaves novas, harness `LOSS_TXN`, pinos de md5 (§8.j)

**Files:**
- Create (fora do git): `mig-370000/previa_antes.sql`, `previa_depois.sql`
- Modify: migration + `_down` (versão final: helper + nec + prévia)
- Create: `tests/integration/loss-helpers.ts`
- Modify: `tests/integration/db.ts:376` (gancho `LOSS_TXN=1` logo após o bloco `E1_DERIVA_TXN`)
- Modify: `tests/integration/loss-tecido.test.ts` (blocos "prévia", "migration ida/volta/LIFO", "paridade 8.f", "aditivo 8.g")
- Modify (pinos §8.j): `tests/integration/plan-tecido-reprovado.test.ts:19-22,116-126`, `tests/integration/plan-tecido-f3-transparencia.test.ts:16,68`, `tests/integration/saldo-item-regra-core.test.ts:404`, `tests/integration/plan-tecido-reserva-outras.test.ts:98-115`

**Interfaces:**
- Produces (SQL): `public._plan_tecido_previa_pedido_core(uuid,uuid,uuid[])` mesma assinatura/ACL/atributos. Mudanças no texto vivo (âncoras ÚNICAS que o gerador troca por substituição exata, parando se a âncora não ocorrer exatamente 1×):
  1. Nova CTE **`cortado`** após `nonsel`: `select vt.artigo_id, b.variante_tecido_id, sum(b.quantidade) as baixado_m, sum(b.quantidade) filter (where <credita>) as credito_m from plan_tecido p … join plan_tecido_slots sl … join cad c on c.modelo_id = sl.modelo_id and c.enviado_corte join estoque_tecido_baixas b on b.cad_id = c.id and b.tenant_id = _tenant left join ocs_tecido_itens it on it.id = b.oc_tecido_item_id left join ocs_tecido oc on oc.id = it.oc_tecido_id left join oc_link ol on ol.oc_tecido_id = oc.id join variantes_tecido vt on vt.id = b.variante_tecido_id where p.colecao_id = _colecao_id and p.tenant_id = _tenant and (_slot_ids is null or sl.id = any(_slot_ids)) and <mesma elegibilidade do core: só vagas com alguma enviada > 0> group by 1,2`; `<credita>` = `oc.id is not null and (coalesce(oc.is_rolo,false) or ol.oc_tecido_id is null or not (ol.owned or ol.has_card))`. **[RF-3]** baixa com `oc_tecido_item_id` nulo: `oc.id is null` → entra em `baixado_m`, crédito 0.
  2. CTE **`cortado_nonsel`**: a mesma conta para `not (sl.id = any(_slot_ids))`, `where _slot_ids is not null`; na `base`: `left join cortado_nonsel cns on …` e `nonsel_net = greatest(0, coalesce(ns.nec_m,0) − coalesce(cns.credito_m,0))` substitui `coalesce(ns.nec_m,0)` dentro do `greatest(0, own_m + rolo_own_m − …)`.
  3. `deficit_m` (âncora: `- (coalesce(rs.rolo_m,0) - coalesce(rs.rolo_own_m,0))`) ganha a linha `- coalesce(ct.credito_m,0)` (com `left join cortado ct on ct.artigo_id = n.artigo_id and ct.variante_tecido_id = n.variante_tecido_id`); segue `round(greatest(0, …)::numeric, 4)`.
  4. `base` expõe `coalesce(ct.baixado_m,0) as cortado_baixado_m, coalesce(ct.credito_m,0) as cortado_credito_m`; a `cobertura` (âncora `'reserva_outras_m', c.reserva_outras_m)  -- [EST] aditivo (so exibicao)`) ganha `, 'cortado_baixado_m', c.cortado_baixado_m, 'cortado_credito_m', c.cortado_credito_m`.
  5. `outras_col`: a travessia própria vira UNION ALL dos 2 ramos da T2 (helper + enviada), mantendo `papel` (no ramo (b) `papel` = `case when ct.artigo_id is not null and vt.artigo_id <> ct.artigo_id then 'substituto' else 'principal' end` com `ct` = `cad_tecidos` da própria linha — o artigo que o corte usou; na cópia 51/51 `cad_tecidos` de CAD cortado têm `artigo_id`; sem re-join em `plan_tecido_materiais`); `having sum(m) > 0`.
  6. `estoque_m`, `fisico_m`, `recebido_m`, `prev_receb_m`, `reserva_outras_m`, `qtd`, `fornecedores`, `sem_fornecedor`, `bloqueios` **intocados**.
- Produces (harness `loss-helpers.ts`): `export const LOSS_MIG`, `LOSS_DOWN`, `LOSS_SENTINELA = "public._plan_tecido_nec_variante_core(uuid,uuid,uuid[])"`, `export const LOSS_MD5: Record<string, { antes: string | null; depois: string }>` (helper `antes: null`), `export async function lossViva(c): Promise<boolean>` (md5 do sentinela == DEPOIS), `aplicaLoss(c)` (no-op se viva; `exigeBancoLocal`; `zeraTravas` como e1-helpers), `voltaLossSePreciso(c)`, `export function md5LossSucessor(sig: string, pinado: string): string[]` (pino ANTES da nec/prévia aceita também o DEPOIS), e **`export async function marcadoresCortadoDo(c: Client, colecaoId: string, arv: PtArvore): Promise<PtArvore>`** — carimba `metragem_enviada` na árvore do `_plan_tecido_arvore_core` com a MESMA regra da T5 ([RF-2]: card com alguma `cad_tecido_variantes.metragem_enviada > 0` em CAD `enviado_corte` → toda variante do material recebe o número, 0 sem linha; demais → `null`). Fonte única para os testes de paridade (este arquivo e `plan-tecido-reprovado.test.ts`).
- Produces (db.ts): bloco `if (process.env.LOSS_TXN === "1") { const { aplicaLoss } = await import("./loss-helpers"); await client.query("SET LOCAL lock_timeout = '3s'"); await aplicaLoss(client); }` DEPOIS do `E1_DERIVA_TXN` e ANTES de `await fn(client)`.
- Consumes: T2 (ramo b, md5 DEPOIS do nec).

- [ ] **Step 1: Escrever os testes RED (blocos "prévia"/"migration"/"paridade"/"aditivo")**

```ts
// prévia (valores do T0/§5; alvo por ref)
it("OPVC1596: cortado_baixado_m = 541,80 e cortado_credito_m = 0 (OC em oc_link has_card: a pedida bruta já cobre)", …);
it("OPVC1616: cortado_credito_m = 206,22 (3 rolos FORA); deficit_m desconta 206,22; o déficit de corte 144 segue 'a comprar'", …);
it("[RF-3] baixa sem oc_tecido_item_id: soma em baixado, crédito 0", …); // insert estoque_tecido_baixas (origem 'ajuste', item null) na txn
it("[RF-5] seleção: vaga cortada FORA da seleção → nonsel_net = nec_nonsel − crédito; _slot_ids NULL == coleção cheia", …);
it("outras_col (8.e): Σ nec_m por (artigo, coleção) == Σ nec_variante_core daquela coleção, para TODAS as coleções de Ave Rara", …);
it("RESORT 27 inteira: Σ nec_m, Σ deficit_m, nº de linhas e Σ cortado_credito_m == t0-baseline (±0,01); crédito novo == 427,22 + <OCs fora do oc_link medidas no T0>", …);
it("aditivo (8.g): estoque_m/fisico_m/recebido_m/prev_receb_m/reserva_outras_m/qtd(quando deficit igual) IGUAIS ao ANTES — cópia pg_temp do texto do _down (padrão reserva-outras)", …);
// migration
it("ida idempotente (2ª vez no-op); guarda recusa texto estranho (loss370_fn) sem mudar nada; pós: md5 DEPOIS das 3, ACL igual, 1 assinatura por nome, texto cita cortado_credito_m", …);
it("_down volta aos ANTES (825a4b1b/149ccb37) e DROPA o helper; _down idempotente; re-ida", …);
it("LIFO: com a 370000 viva, 20261117100000_est_reserva_outras_down e 20261025400000_plan_tecido_reprovado_down RECUSAM; depois do 370000_down passam", …);
it("350000 segue viva com a 370000 (pinos independentes): _e1_plano_marcas_aplicar == defbeb06 e _salvar_plan_tecido_core == 36c7e23f", …);
it("registro: LOSS_MD5 == cabeçalho ACCEPTED-MD5 do arquivo; ASCII nos RAISE; 1 BEGIN/1 COMMIT; lossViva/aplicaLoss/voltaLossSePreciso", …);
// paridade ao vivo (8.f + [RF-1]) — árvore do banco + marcadores; só variantes presentes nos 2 lados
it("aComprarVivoPorArtigo(cobertura, necVivoPorVariante(árvore com metragem_enviada)) == Σ deficit_m por artigo em RESORT 27 (coleção COM corte); cor só-do-CAD aparece na cobertura", …);
```
A paridade usa `metrosDaVariante`/`necVivoPorVariante` da T4 — marcar `it.todo` até a T4 e ativar na T4 (Step 7 dela).

- [ ] **Step 2: Rodar e ver falhar** (`loss-tecido.test.ts`): FAIL (chaves `cortado_*` ausentes; déficit sem crédito).

- [ ] **Step 3: Escrever `previa_depois.sql`** aplicando as 6 mudanças sobre `previa_antes.sql` (texto vivo); estender `gen.py` (guarda das 3; pós das 3; `_down` das 2 + DROP do helper). Regenerar; conferir `perl deriva-pins.pl . 370000:…` (3 linhas FN: helper `-`, nec `825a4b1b…`, prévia `149ccb37…`).

- [ ] **Step 4: Escrever `loss-helpers.ts` e o gancho em `db.ts`.**

- [ ] **Step 5: Rodar e ver passar** (Step 2) — Expected: PASS (menos os `it.todo`). Medir `explain analyze` da prévia de RESORT 27 antes/depois (anotar; esperado ~ms).

- [ ] **Step 6: Pinos (§8.j), um arquivo por vez, RED→GREEN com `LOSS_TXN=1` e sem:**
  - `plan-tecido-reprovado.test.ts:19-22`: `MD5_DEPOIS` do NEC/PREVIA aceitos via `md5LossSucessor` (`expect(md5LossSucessor(f, md5)).toContain(r.md5)`). **E o caso `:219` ("anti-drift TS×SQL …")**: a árvore vem do `_plan_tecido_arvore_core` SEM marcadores — com a 370000 viva e um card cortado com enviada > 0 na coleção `alvo(c)`, `vivo.get(vid) ≈ nec_m` fica vermelho. Conferir qual coleção `alvo(c)` devolve; envolver a árvore em `marcadoresCortadoDo(c, a.colecao, arv)` quando `await lossViva(c)` (o helper acima) e restringir a igualdade por variante às presentes na árvore ([RF-1]). Rodar nos 2 modos AQUI (não só na T7).
  - `plan-tecido-f3-transparencia.test.ts:68`: `[MD5_F31, MD5_EST, ...md5LossSucessor(PREVIA, MD5_EST)]`.
  - `saldo-item-regra-core.test.ts:404`: acrescentar o md5 DEPOIS da prévia à lista (string literal) com comentário `-- loss 370000`.
  - `plan-tecido-reserva-outras.test.ts:98`: no início do `(b)`: `if (await lossViva(c)) { console.warn("(b) só vale sem a 370000 viva: o déficit muda de propósito"); return; }` — `reserva_outras_m` segue testada nos outros casos.
  Run cada um: `… npx vitest run tests/integration/<arquivo> --no-file-parallelism` e `LOSS_TXN=1 …` → PASS nos 2 modos.

- [ ] **Step 7: Rodar com `LOSS_TXN=1` os arquivos que leem a prévia/nec** (um por vez): `plan-tecido.test.ts`, `plan-tecido-aplicar`, `plan-tecido-pedido-vinculo`, `plan-tecido-vinculo-oc`, `plan-tecido-slot-status`, `deficit-corte-completar`, `urg-a3-extrato-reconcilia` (prova que `_estoque_tecido_core` ficou intacto), `e1-plano-deriva-todos`. Expected: mesmos vermelhos pré-existentes (se houver) com e sem o gancho — anotar.

- [ ] **Step 8: Commit**

```bash
git add tests/integration/loss-helpers.ts
git commit --only supabase/migrations/20261231370000_loss_tecido_compra.sql supabase/rollback/20261231370000_loss_tecido_compra_down.sql tests/integration/loss-helpers.ts tests/integration/db.ts tests/integration/loss-tecido.test.ts tests/integration/plan-tecido-reprovado.test.ts tests/integration/plan-tecido-f3-transparencia.test.ts tests/integration/saldo-item-regra-core.test.ts tests/integration/plan-tecido-reserva-outras.test.ts -m "feat(loss): previa com credito do cortado (cortado/cortado_nonsel), outras_col em 2 ramos, chaves cortado_*; harness LOSS_TXN; pinos" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**Revisão (Opus) ao fim da T3:** ler a migration gerada inteira contra o §3.2/3.3, o `_down`, o gancho e a lista do §3.6 (nenhuma função intocável no diff do catálogo: `select proname from pg_proc` antes/depois em txn).

**Estimativa:** 4 h.

---

### Task 4: Telas — `calc.ts` (metros, custo, Resumo ao vivo), Resumo, Modo Plano, Drawer, wizard (tipos)

**Files:**
- Modify: `src/lib/plan-tecido/calc.ts` (`custoMateriaisPrevisto:22`, `slotMetros:39`, `necessidadePorVarianteDaArvore:205`, `necessidadePorTecido:264`, `CoberturaVarRow:734`, `estoqueDoArtigo:792`, `linhaResumoAoVivo:878`, novo `metrosDaVariante`)
- Modify: `src/lib/plan-tecido/types.ts:8` (`PtVariante.metragem_enviada?: number | null` — comentário "SÓ de tela, como `consumo_cad`; o Salvar não a manda")
- Modify: `src/components/plan-tecido/FazerPedidoWizard.tsx:28-35` (`PreviaCoberturaRpc` + `cortado_baixado_m?: number; cortado_credito_m?: number`)
- Modify: `src/components/plan-tecido/ModoPlanoView.tsx:66-83` (passa `cortado_baixado_m` a `linhaResumoAoVivo`; hover do COMPR/EST ganha "já cortado (baixado) X m" quando > 0)
- Modify: `src/components/plan-tecido/ResumoPanel.tsx:365` (`estoqueDoArtigo` devolve também `cortadoBaixado`; linha no hover), `PlanTecidoDrawer.tsx` (linha "já cortado (baixado)" no hover do "comprar")
- Test: `tests/unit/plan-tecido-loss.test.ts` (+ casos), `tests/unit/plan-tecido-calc.test.ts`, `tests/unit/plan-tecido-resumo-ao-vivo.test.ts`, `tests/unit/custo-bom-antidrift.test.ts` (só leitura, para reusar `recomputeBlock`)

**Interfaces:**
- Produces (`calc.ts`): `export const metrosDaVariante = (mat: Pick<PtMaterial, "consumo" | "loss_percent">, v: Pick<PtVariante, "grade_total" | "multiplicador" | "metragem_enviada">): number => v.metragem_enviada != null ? Number(v.metragem_enviada) || 0 : metrosVariante(mat.consumo, mat.loss_percent, v.grade_total, v.multiplicador)`; `slotMetros`, `necessidadePorVarianteDaArvore`, `necessidadePorTecido` (→ `necVivoPorVariante`) passam a chamá-la; `custoMateriaisPrevisto(slot)` = Σ `Math.round(preco_por_metro × consumo × (1 + loss_percent/100) × 100) / 100` por material com preço (espelho de `recomputeBlock`, `modelo-detail/types.ts:125-126`); `CoberturaVarRow` + `cortado_baixado_m?: number; cortado_credito_m?: number`; `estoqueDoArtigo` devolve `{ …, cortadoBaixado: number }`; `linhaResumoAoVivo(x: { planRascunho; fisico_m; prev_receb_m; reserva_outras_m; cortado_baixado_m?: number })` → `planAberto = max(0, plan − cortado)`, `sob = max(0, est − planAberto)`, `compr = max(0, planAberto − est)`, `plan` exibido continua o bruto; devolve também `cortado`.
- Consumes: T1 (`metrosVariante`), T3 (chaves `cortado_*` da prévia).
- Produces para T5: a tela lê `v.metragem_enviada` — T5 é quem a preenche (`modelos-reais.ts`/`engine.ts`).

- [ ] **Step 1: Testes RED (unit)**

```ts
// plan-tecido-loss.test.ts
it("metrosDaVariante: enviada (inclusive 0) vence; null → consumo×(1+loss)×grade×mult", () => {
  expect(metrosDaVariante({ consumo: 2.5, loss_percent: 5 }, { grade_total: 80, multiplicador: 1, metragem_enviada: 127.8 })).toBe(127.8);
  expect(metrosDaVariante({ consumo: 2.5, loss_percent: 5 }, { grade_total: 80, multiplicador: 1, metragem_enviada: 0 })).toBe(0);     // [RF-2]
  expect(metrosDaVariante({ consumo: 2.5, loss_percent: 5 }, { grade_total: 80, multiplicador: 1, metragem_enviada: null })).toBeCloseTo(210, 9);
});
it("slotMetros / necessidadePorTecido / necVivoPorVariante com loss e com cor cortada (OPVC1596: 127,8 + 247 + 167 = 541,8)", …);
it("custoMateriaisPrevisto == recomputeBlock (fixture CASOS_CUSTO; 20,04 × 1,72 × 1,05 → 36,19) e vale para vaga SEM card", …);
it("linhaResumoAoVivo com cortado_baixado_m: plan 432 bruto, cortado 288 → planAberto 144; est 100 → compr 44, sob 0; sem a chave = conta de hoje", …);
it("estoqueDoArtigo soma cortadoBaixado por artigo; linha sem a chave conta 0", …);
```
Ajustar em `plan-tecido-calc.test.ts` o título "necessidadeVariante (sem perda)" → segue verde (4º parâmetro default 0).

- [ ] **Step 2: Rodar e ver falhar**: `… npx vitest run tests/unit/plan-tecido-loss.test.ts` → FAIL.

- [ ] **Step 3: Implementar** em `calc.ts`/`types.ts`/`FazerPedidoWizard.tsx` (tipos) conforme Interfaces.

- [ ] **Step 4: Rodar e ver passar** + `tests/unit/plan-tecido-calc.test.ts`, `plan-tecido-resumo-ao-vivo.test.ts`, `plan-tecido-reprovado.test.ts` (unit), `plan-tecido-resumo-venda.test.ts`, `plan-tecido-preco-card.test.ts` (o custo da vaga mudou: ajustar valores esperados SÓ onde há loss > 0 na fixture do teste, com comentário "loss 17/dez").

- [ ] **Step 5: Telas** — `ModoPlanoView.tsx:76-83` (passa `cortado_baixado_m: Number(c.cortado_baixado_m) || 0`; hover: `title`/tooltip existente ganha a linha `já cortado (baixado) ${fmtMetros(cortado)} m` quando `cortado > 0`); `ResumoPanel.tsx:365` (idem no hover do EST/COMPR do artigo); `PlanTecidoDrawer.tsx` (hover do "comprar"). Teste de render: 1 caso em `tests/unit/plan-tecido-modoplano-indices.test.ts` ou novo `plan-tecido-loss-render.test.ts` (montagem como `plan-tecido-sobra.test.ts:353`) — "faixa com cortado_baixado_m 288 mostra 'já cortado (baixado) 288 m'; sem a chave não mostra".

- [ ] **Step 6: Rodar unit inteiro**: `… npx vitest run tests/unit 2>&1 | tail -8` → `20 failed` (baseline), total de testes ≥ T0 + novos.

- [ ] **Step 7: Ativar o `it.todo` de paridade (8.f) da T3** em `loss-tecido.test.ts`: monta a árvore pelo `_plan_tecido_arvore_core` + `marcadoresCortadoDo(c, colecao, arv)` (`loss-helpers.ts`, T3 — a MESMA regra da T5: todas as variantes de card com alguma enviada > 0 recebem o número, 0 quando sem linha; `null` nos demais) → `aComprarVivoPorArtigo(cob, necVivoPorVariante(arvoreDaDemanda(arv, reprovados)))` == Σ `deficit_m` por artigo; `vivo.get(vid) ≈ nec_m` só para `vid` presentes na árvore; cada `vid` da cobertura ausente na árvore pertence a `cad_tecido_variantes` de card cortado da coleção **[RF-1]**. Run: `… npx vitest run tests/integration/loss-tecido.test.ts --no-file-parallelism` → PASS.

- [ ] **Step 8: Build + tsc + commit**

```bash
npm run build && npx tsc --noEmit
git commit --only src/lib/plan-tecido/calc.ts src/lib/plan-tecido/types.ts src/components/plan-tecido/FazerPedidoWizard.tsx src/components/plan-tecido/ModoPlanoView.tsx src/components/plan-tecido/ResumoPanel.tsx src/components/plan-tecido/PlanTecidoDrawer.tsx tests/unit/plan-tecido-loss.test.ts tests/unit/plan-tecido-calc.test.ts tests/unit/plan-tecido-resumo-ao-vivo.test.ts tests/integration/loss-tecido.test.ts <testes ajustados> -m "feat(loss): tela conta metros com perda e cor cortada pela enviada; custo da vaga = card; Resumo/Modo Plano/Drawer mostram 'ja cortado (baixado)'" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**Revisão (Sonnet):** paridade TS×SQL das assinaturas, nenhum chamador de `necessidadeVariante` esquecido (`grep -rn necessidadeVariante src`), hover nas 3 telas, tema claro.

**Estimativa:** 3 h.

---

### Task 5: Campo "perda %" na vaga, marcador CORTADO e select do Sheet

**Files:**
- Modify: `src/components/plan-tecido/PlanTecidoSheet.tsx:556` (select: `cad(enviado_corte, cad_tecidos(tipo, numero, consumo_cad, cad_tecido_variantes(variante_tecido_id, metragem_enviada)))`)
- Modify: `src/lib/plan-tecido/modelos-reais.ts:24-30,50-56` (mapa `tipo|numero|variante → enviada`, só quando `cad.enviado_corte` e alguma `metragem_enviada > 0`; tipo `ModeloRealMaterial`/variante ganha `metragem_enviada?: number | null`)
- Modify: `src/lib/plan-tecido/engine.ts:195-220` (carrega `metragem_enviada` nas variantes efetivas: card no ramo (b) → TODA variante do material recebe número (0 sem linha); senão `null`)
- Modify: `src/components/plan-tecido/MaterialBlock.tsx:358-360` (campo perda), `:547` (metros por cor → `metrosDaVariante`), chip "CORTADO · enviado" na linha da cor com `metragem_enviada != null`
- Modify: `src/lib/plan-tecido/colab-merge-arvore.ts` (conferir que `igual()` compara `loss_percent` — já compara o material inteiro; só teste) e o registro de prefixos de `data-colab-path` (`grep -rn "pt-consumo" src` → se houver lista, acrescentar `pt-loss`)
- Test: `tests/unit/plan-tecido-loss-render.test.ts` (novo, montagem de `MaterialBlock` como em `plan-tecido-sobra.test.ts:353`), `tests/unit/plan-tecido-engine.test.ts`, `tests/unit/plan-tecido-salvar-cards.test.ts`, `tests/unit/plan-tecido-colab-merge.test.ts`

**Interfaces:**
- Produces (`modelos-reais.ts`): `ModeloRealVariante.metragem_enviada?: number | null`; regra **[RF-2]**: `const cortado = !!m.cad?.[0]?.enviado_corte && enviadas.size > 0` onde `enviadas` = mapa `${tipo}|${numero}|${variante_tecido_id}` → `Number(metragem_enviada)` só com valor > 0; para card `cortado`, cada variante efetiva do material recebe `enviadas.get(chave) ?? 0`; card não cortado (ou cortado sem nenhuma enviada > 0) → `null`.
- Produces (`MaterialBlock.tsx`): ao lado de `consumo`: `<span>perda</span><NumberInput disabled={readOnly || comCard} blankZero placeholder="0" className="h-7 w-14 text-right" value={material.loss_percent} data-colab-path={`pt-loss:${material.id ?? `${material.tipo}#${material.numero}`}`} onChange={(e) => onChange({ ...material, loss_percent: clampLoss(e.target.value) })} /><span>%</span>`; `title` quando `comCard`: "a perda vem do card — edite no Planejamento". Linha 547: `fmtMetros(metrosDaVariante(material, fantasma ? { grade_total: 0, multiplicador: v.multiplicador, metragem_enviada: null } : v))`. Chip: `v.metragem_enviada != null` → `<span className="rounded bg-muted px-1 text-[10px]">CORTADO · {fmtMetros(v.metragem_enviada)} m</span>` (0 mostra "CORTADO · 0 m").
- Consumes: T1 `clampLoss`, T4 `metrosDaVariante`.
- NÃO muda: `salvar-cards.ts` (já manda `loss_percent`; `VarianteSalvar` é objeto explícito — `metragem_enviada` não vaza); seeds `loss_percent: 0` (`ModelCard.tsx:68`, `PlanTecidoSheet.tsx:187`).

- [ ] **Step 1: Testes RED**

```ts
// plan-tecido-loss-render.test.ts (render MaterialBlock)
it("vaga SEM card: campo perda editável, data-colab-path pt-loss:<id>, onChange clampa 150 → 100 e -3 → 0 [RF-4]", …);
it("vaga COM card: campo perda disabled com title 'a perda vem do card — edite no Planejamento'", …);
it("cor com metragem_enviada 127,8 mostra chip 'CORTADO · 127,8 m' e metros 127,8; cor com 0 mostra 'CORTADO · 0 m'; cor null mostra consumo×(1+perda)×grade", …);
// plan-tecido-engine.test.ts / modelos-reais
it("[RF-2] card cortado com enviada só em 1 cor: essa recebe o número, as outras 0; card não cortado: null em todas; cortado sem enviada > 0: null (§9)", …);
// plan-tecido-salvar-cards.test.ts
it("o payload do Salvar leva loss_percent (clampado) e NÃO leva metragem_enviada", …);
// plan-tecido-colab-merge.test.ts
it("loss_percent diferente = material diferente no merge (igual() enxerga)", …);
```

- [ ] **Step 2: Rodar e ver falhar** (4 arquivos, caminho literal cada um).

- [ ] **Step 3: Implementar** select do Sheet → `modelos-reais.ts` → `engine.ts` → `MaterialBlock.tsx` (+ prefixo `pt-loss` se houver registro).

- [ ] **Step 4: Rodar e ver passar** (os 4) + `plan-tecido-distribuicao-fonte.test.ts` (tem asserção de fonte sobre o literal do select — ajustar a string esperada com o `cad_tecido_variantes(...)`; as 2 falhas pré-existentes continuam 2, nem mais nem menos), `plan-tecido-lupa-render`, `plan-tecido-colab-lista-render`.

- [ ] **Step 5: Unit inteiro = baseline 20**; `npm run build && npx tsc --noEmit`.

- [ ] **Step 6: Prévia visual na 5190 NÃO é desta tarefa** (o coordenador sobe a prévia com o banco aplicado); registrar no handback o que conferir: campo perda na vaga sem card e com card (editável; trava junto com o consumo — emendas de 18/dez na spec); chip CORTADO em OPVC1596; hover "já cortado (baixado) 541,8 m".

- [ ] **Step 7: Commit**

```bash
git add tests/unit/plan-tecido-loss-render.test.ts
git commit --only src/components/plan-tecido/PlanTecidoSheet.tsx src/lib/plan-tecido/modelos-reais.ts src/lib/plan-tecido/engine.ts src/components/plan-tecido/MaterialBlock.tsx src/lib/plan-tecido/colab-merge-arvore.ts tests/unit/plan-tecido-loss-render.test.ts tests/unit/plan-tecido-engine.test.ts tests/unit/plan-tecido-salvar-cards.test.ts tests/unit/plan-tecido-colab-merge.test.ts tests/unit/plan-tecido-distribuicao-fonte.test.ts -m "feat(loss): campo perda % na vaga sem card (travado com card), marcador CORTADO pela metragem enviada, select do Sheet le cad_tecido_variantes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**Revisão (Sonnet):** regra [RF-2] no `modelos-reais.ts`; `metragem_enviada` não vaza no Salvar; mobile (campo `max-md:h-11`), tema claro; colab (`pt-loss`).

**Estimativa:** 2,5 h.

---

### Task 6: Manual, CLAUDE.md (bloco Deploy A), README e scripts do kit

**Files:**
- Modify: `src/lib/manual/conteudo/criacao.ts:153` (seção "bom"/tecidos: "a perda entra no custo E na necessidade/compra de tecido"), `:366` (pç/pedido: "…os 74 × consumo × (1 + perda)"), `:391` ("Necessidade (PLAN)"), `:394` ("A comprar (COMPR)"), `:400-402` (Modo Plano: citar a perda), + ajuda do campo novo `perda` na seção do card do Plan. Tecido ("a mesma do card; com card, edite no Planejamento"). `entrada-saida.ts:196` fica.
- Modify: `CLAUDE.md` (bloco Deploy A, após o parágrafo da 350000 ~:2693): parágrafo "LOSS do tecido (370000)" — o que muda, 2 ramos + §9, crédito, chaves novas, md5 ANTES → DEPOIS das 3, guardas, ordem (… 350000 → 370000 → SITE), LIFO, inversos antigos que recusam com ela viva (`20261117100000_est_reserva_outras_down`, `20261116100000`/`20261115100000`, `20261025400000_plan_tecido_reprovado_down`), harness `LOSS_TXN`, lista do §3.6 "quem NÃO muda", residual (OC não própria com sobra < baixa), testes.
- Modify (kit `savepoints/deploy-a-2026-12/kit/`): `lib-kit.sh:40` (`CHAVES_IDA` + ` 370000`), `:60` (`370000) echo "20261231370000_loss_tecido_compra"`), `ida.sh:5,45,50,226,248` (370000 "só catálogo — QUALQUER hora"; descrição "LOSS do tecido: necessidade com perda, card cortado pela enviada, crédito do cortado: 1 função nova + 2 funções (só catálogo)"), `volta.sh:3,66` (`370000_down` primeiro: "devolve o ANTES da necessidade e da prévia e apaga o helper (só catálogo, qualquer hora)"), `passo0.sh:40` (`m370000` como última), `passo0.sql` (as 3 funções na cadeia ANTES→DEPOIS — via `deriva-pins.pl`, nenhum md5 à mão), `README.md` (ordem única `… 350000 → 370000 → SITE`; tabela; volta LIFO; "Inversos ANTIGOS que RECUSAM"; "AVISOS DO DIA": +~3,3 % de necessidade e +~3,6 % de "a comprar" em RESORT 27 — números do T0; 88 linhas saem de déficit 0; janela site/banco; SMOKE: BTCC0541 187,82, OPVC1596 chip CORTADO), `pins.txt` via `./repin.sh` (FILE 38 → 40).

**Interfaces:**
- Consumes: md5 DEPOIS das 3 funções (T3), números do T0.

- [ ] **Step 1: Teste RED do Manual** — novo caso em `tests/unit/plan-tecido-loss.test.ts`, lendo direto o conteúdo (padrão de `tests/unit/manual-colaboracao.test.ts`, que importa `conteudoDaTela` de `@/lib/manual/tipos-conteudo`):

```ts
import { CRIACAO_CONTEUDO } from "@/lib/manual/conteudo/criacao";
const ajuda = (campo: string) => JSON.stringify(Object.values(CRIACAO_CONTEUDO).flat().flatMap((s: any) => s.campos ?? []).find((c: any) => c.campo === campo)?.ajuda ?? "");
it("Manual: Necessidade cita (1 + perda) e o enviado ao corte; A comprar cita o desconto do cortado", () => {
  expect(ajuda("necessidade")).toMatch(/1 \+ perda/); expect(ajuda("necessidade")).toMatch(/enviado ao corte/);
  expect(ajuda("comprar")).toMatch(/já tirou do estoque/); expect(ajuda("perda")).toMatch(/mesma do card/);
});
```
(Se `CRIACAO_CONTEUDO` não for iterável assim, usar `conteudoDaTela(<id da tela do Plan. Tecido>)` como o teste de colaboração faz.) Run → FAIL.

- [ ] **Step 2: Editar o Manual** (frases do §7 do desenho, em português simples). Run → PASS.

- [ ] **Step 3: CLAUDE.md** (parágrafo no bloco Deploy A; atualizar "ORDEM" e a frase "ATUAL = … volta" se citar a 350000 como última).

- [ ] **Step 4: Kit** — editar os 6 scripts/README; `./repin.sh` (só lê arquivos; NÃO toca banco); conferir: `perl deriva-pins.pl . <16 pares…> 370000:20261231370000_loss_tecido_compra.sql` sem `PARE`; `awk '$1=="FILE"' pins.txt | wc -l` = 40; `bash -n` nos 5 `.sh`.

- [ ] **Step 5: Commit**

```bash
git commit --only src/lib/manual/conteudo/criacao.ts CLAUDE.md savepoints/deploy-a-2026-12/kit/lib-kit.sh savepoints/deploy-a-2026-12/kit/ida.sh savepoints/deploy-a-2026-12/kit/volta.sh savepoints/deploy-a-2026-12/kit/passo0.sh savepoints/deploy-a-2026-12/kit/passo0.sql savepoints/deploy-a-2026-12/kit/README.md savepoints/deploy-a-2026-12/kit/pins.txt <teste do manual> -m "docs(loss): Manual (perda na necessidade/compra), CLAUDE.md bloco Deploy A e kit (370000 depois da 350000; volta 370000_down antes do 350000_down)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**Estimativa:** 1 h.

---

### Task 7: Verificação final, revisão Opus e parte do kit

**Files:**
- Read: tudo que a frente tocou (`git diff 41f48714..HEAD --stat`)
- Create (fora do git): `.superpowers/sdd/2026-12-17-loss-tecido/relatorio-final.md`

**Interfaces:**
- Consumes: T1–T6.
- Produces: relatório para o coordenador + texto do card do painel (o coordenador publica).

- [ ] **Step 1: Cópia intacta**: Step 1 da T0 de novo → mesmos md5 (a 370000 NÃO foi aplicada de vez; nenhum dado mudou: `select count(*) from estoque_tecido_baixas` == T0).

- [ ] **Step 2: Unit inteiro**: `… npx vitest run tests/unit 2>&1 | tail -8` → `20 failed` / 6 arquivos (baseline), total = T0 + novos (anotar).

- [ ] **Step 3: Integração, um arquivo por vez, nos 2 modos** (padrão e `LOSS_TXN=1`): `loss-tecido`, `plan-tecido-reprovado`, `plan-tecido-f3-transparencia`, `plan-tecido-reserva-outras`, `saldo-item-regra-core`, `urg-a3-extrato-reconcilia`, `deficit-corte-completar`, `plan-tecido`, `e1-plano-deriva-todos`, `e1-sobra-gravar`. Expected: verdes, ou os mesmos vermelhos pré-existentes nos 2 modos (lista no relatório).

- [ ] **Step 4: Migration solta**: `psql -v ON_ERROR_STOP=1` da ida numa txn revertida a partir de um script (`BEGIN; \i` é PROIBIDO — usar `python3 gen.py --prova` que já aplica e reverte) → md5 DEPOIS das 3; 2ª aplicação no-op; `_down` → ANTES; `deriva-pins.pl` da cadeia inteira (17 pares) sem `PARE`.

- [ ] **Step 5: Build + tsc + lint dos arquivos tocados**: `npm run build`, `npx tsc --noEmit` (0), `npx eslint <arquivos .ts/.tsx tocados>` (nenhum erro novo; débito pré-existente registrado).

- [ ] **Step 6: Revisão FINAL pelo Opus** (report-only, com checklist): (a) §1 decisões do dono × código (baixa intocada: `git diff` não toca `_baixar_estoque_tecido_corte_core`); (b) §3.6 nenhuma função intocável no catálogo (diff de `pg_proc` em txn); (c) §9 nos 2 lados (SQL ramo a/b + TS `modelos-reais`); (d) paridade 8.f verde; (e) pinos 8.j; (f) kit (ordem, LIFO, pins 40); (g) Manual; (h) nenhuma referência a produção/`/tmp/dburl.txt` nos arquivos novos (`grep -rn "dburl\|sistrama" tests/integration/loss-*`). Achados → corrigir na tarefa dona, re-rodar o teste, commit `fix(loss): …`.

- [ ] **Step 7: Relatório final** (`relatorio-final.md`): commits, md5 ANTES→DEPOIS das 3, números do T0 × teste, custo medido (nec/prévia), lista de vermelhos pré-existentes, o que conferir na prévia 5190, texto do card do painel (6 linhas simples para o dono: "a compra de tecido agora conta a perda do card; produto já cortado conta pelo que foi enviado ao corte e desconta o que já saiu do estoque; RESORT 27 sobe ~X m / ~Y %; nada muda na baixa; banco antes do site; volta pronta").

**Estimativa:** 2 h.

---

## Estimativa total

| Tarefa | Horas de agente |
|---|---|
| T0 leitura/baseline/re-medição §9 | 0,5 |
| T1 helper + `metrosVariante` + fixture | 1,5 |
| T2 nec core 2 ramos + §9 | 2,0 |
| T3 prévia + harness + pinos | 4,0 |
| T4 calc/Resumo/Modo Plano/Drawer/wizard | 3,0 |
| T5 campo perda + CORTADO + select | 2,5 |
| T6 Manual + CLAUDE.md + kit | 1,0 |
| T7 verificação final + revisão Opus | 2,0 |
| **Total** | **≈ 16,5 h** (+ revisões Opus/Sonnet por tarefa, ~2 h) |

## Auto-revisão do plano (feita ao escrever)

- **Cobertura do desenho:** §1 (T2/T3/T4), §3.1 (T1), §3.2 (T2), §3.3 (T3), §3.4 (T4/T5), §3.5 (fora — Global Constraints), §3.6 (Global + T7-b), §4 (T6 README), §5 (T0 re-mede pelo §9; T2/T3 pinam), §6 (T1–T3 + T6 kit), §7 (T6), §8 a–j (a/c/d/e/g/h → T3; b → T2; f → T3+T4; i → T1/T4/T5; j → T3), §9 (T2 teste próprio + T5 [RF-2]), §10 (riscos: medição em T2/T3; janela em T6).
- **Mudança frente ao §5:** com a decisão §9, OPVL1520 (cortado, enviada 0) volta a contar pela grade × 1,05 = 736,51 m — os totais "100.599,83 / 30.289,15" do §5 **sobem**; por isso o T0 re-mede e os testes pinam o valor medido + a identidade estrutural, não o número do §5.
- **Tipos coerentes:** `metrosVariante(consumo, loss, grade, mult)` (T1) = ordem do SQL; `metrosDaVariante(mat, v)` (T4) usada em T5; `cortado_baixado_m`/`cortado_credito_m` (T3) lidos em T4; `lossViva`/`md5LossSucessor` (T3) usados nos pinos; `clampLoss` (T1) em T5.
- **Review Focus:** RF-1 → T3 Step 1 + T4 Step 7; RF-2 → T4 Step 1 + T5 Step 1; RF-3 → T3; RF-4 → T5; RF-5 → T3.
- **Proporção:** o plano é menor que a migration gerada; corpos de código só onde o desenho fixa a conta (helper, âncoras da prévia, `metrosDaVariante`).
