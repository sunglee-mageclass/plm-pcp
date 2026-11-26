# Shooting (foto + data) POR COR — remodelagem — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O shooting de cada produto tem, POR COR (variante), "foto feita? (sim/não)" + "data de shooting"; editável no Sheet (grade, linha da cor), na Visão Geral (nível cor) e em Lançamentos; refletido no Export (nível cor). A `data_shooting` escalar da Fase 1/2 (não publicada) é desfeita.

**Architecture:** `shooting_variantes jsonb` em `controle_qualidade` (`{ordem:{foto,data}}`) passa a ser a FONTE DA VERDADE de foto+data por variante; `fotografado_variantes` é mantida como PROJEÇÃO sincronizada (`shooting_variantes[o].foto`) para o motor de CQ e a trava não quebrarem durante a migração incremental dos leitores. RPC nova `shooting_definir` (DEFINER, gate Planejamento OU Lançamentos, merge estado-completo) é o único escritor novo. Export/Sheet leem foto+data por cor; a data escalar sai.

**Tech Stack:** Postgres plpgsql DEFINER; React+TS, TanStack Query, shadcn, DateField; Vitest (unit + integração txn revertida). Branch `feature/plan-tecido-a1`, worktree `exportar-editavel`.

**Spec:** `docs/superpowers/specs/2026-11-26-shooting-planejamento-design.md`

## Global Constraints

- **Branch:** `feature/plan-tecido-a1`. Cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (DDL só nela; `export DATABASE_URL=...54422...`; NUNCA `/tmp/dburl.txt`).
- **Fonte da verdade = `shooting_variantes`**; `fotografado_variantes` = projeção sincronizada (gerada de `shooting_variantes[o].foto`). Durante a migração, TODA escrita que mexe na foto mantém as DUAS em sincronia. Só dropar `fotografado_variantes` quando NENHUM leitor a usar (fora de escopo desta frente — fica legada/sincronizada).
- **Estrutura:** `shooting_variantes` = `{"<ordem>": {"foto": true, "data": "yyyy-mm-dd"}}` (só ordens com foto=true OU data não-nula; sem foto e sem data = ausente). `ordem` = variante_ordem (string).
- **RPC `shooting_definir(_modelo_id uuid, _por_variante jsonb) RETURNS jsonb`** DEFINER: merge estado-completo por variante (preserva cor não tocada), lendo o atual do servidor; gate `_seg_exige_pagina('criacao_planejamento','producao_lancamentos')`; tenant `get_user_tenant_id()`; 1 CQ por modelo via cad; sem CQ → `{erro:'sem_cq'}` (ASCII); grava shooting_variantes E sincroniza fotografado_variantes; REVOKE dos 3 + GRANT authenticated/service_role; NOTIFY pgrst.
- **md5 vivos (guarda+round-trip em cada CREATE OR REPLACE):** `_exportar_produtos_core`=590fdd4c, `exportar_salvar_produtos`=3d4fad0d, `salvar_card_planejamento`=c1efac6b, `_salvar_cq_core`=3e8dc987, `_salvar_cq_pos_core`=677a4272, `fn_seg_pagina_controle_qualidade`=7163f0ce.
- **A trava** `fn_seg_pagina_controle_qualidade` compara `fotografado_variantes` (exige página `producao_lancamentos`). Como `fotografado_variantes` segue sincronizada, a trava NÃO muda. A RPC `shooting_definir` é DEFINER (owner postgres) → passa pela trava (que só morde authenticated/anon) e faz o próprio gate (Planejamento OU Lançamentos).
- **Desfazer Fase 1/2 (não publicada):** DROP `modelos.data_shooting`; tirar `data_shooting` de `exportar_salvar_produtos` e `salvar_card_planejamento`; tirar o DateField escalar de `InfoGeraisSecao`; no `_core` a data vira nível COR (de shooting_variantes), não escalar.
- **Deploy:** banco ANTES do site; lote único. As migrations da remodelagem (`20261216150000+`) vêm DEPOIS das 20261216125000/130000/140000 e as ajustam (CREATE OR REPLACE / DROP COLUMN).
- **Gates por task:** testes tocados + `npx tsc --noEmit` 0 + `npm run build`; migration 1× `psql -v ON_ERROR_STOP=1 -f`; `git commit --only`. PT-BR; RAISE 5xx só ASCII.

## Review Focus

1. **Produto sem CQ** → `shooting_definir` retorna `sem_cq` (não cria CQ, não erra 500); leitura mostra foto="Não"/data vazia por cor. (Task 2, Task 3.)
2. **Variante não tocada** no merge → preservada (foto e data); só a cor editada muda. (Task 2.)
3. **Sincronia `fotografado_variantes`** → toda escrita de foto (shooting_definir E o motor de CQ, se tocar) mantém as duas consistentes; a trava e o CQ pós não quebram. (Task 2, Task 5.)
4. **data_shooting escalar removida** → nada no Export/Sheet/salvar ainda referencia a coluna escalar depois do DROP; migrations da Fase 1/2 ajustadas, não órfãs. (Task 4, Task 7, Task 8.)
5. **Migração de dados** `fotografado_variantes`→`shooting_variantes` idempotente (reaplicar não duplica/perde). (Task 1.)

---

### Task 1: Banco — coluna `shooting_variantes` + migração + sincronização (gatilho)

**Files:**
- Create: `supabase/migrations/20261216150000_shooting_variantes.sql`
- Create: `supabase/rollback/20261216150000_shooting_variantes_down.sql`
- Test: `tests/integration/shooting-por-cor.test.ts`

**Interfaces:**
- Produces: coluna `controle_qualidade.shooting_variantes jsonb NOT NULL DEFAULT '{}'`; backfill `shooting_variantes[o] = {foto:true}` para cada `o` em `fotografado_variantes` que seja true; gatilho/função que mantém `fotografado_variantes` em sincronia a partir de `shooting_variantes` (projeção: `fotografado_variantes = {o:true | shooting_variantes[o].foto=true}`). A sincronia é na direção shooting_variantes→fotografado_variantes (fonte→projeção). ⚠️ Decidir a direção: como vários escritores ainda gravam `fotografado_variantes` direto (motor de CQ, Lançamentos ainda não migrado), o gatilho deve ser BIDIRECIONAL OU os escritores de foto passam a gravar shooting_variantes. Para esta task (mínimo que não quebra): gatilho BEFORE UPDATE em controle_qualidade que, quando `fotografado_variantes` muda e `shooting_variantes` NÃO, projeta fotografado_variantes→shooting_variantes (preservando as datas existentes); quando `shooting_variantes` muda, projeta shooting_variantes→fotografado_variantes. Assim os dois lados ficam consistentes qualquer que seja o escritor. Documentar a regra.

- [ ] **Step 1: Teste que falha** (cópia local, txn revertida; reusar helpers de `tests/integration/exportar-editavel.test.ts`/`exportar-tecido-shooting.test.ts`):

```ts
// tests/integration/shooting-por-cor.test.ts
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";
describe.skipIf(!ehBancoLocal())("shooting por cor — coluna + sincronia", () => {
  it("backfill: fotografado_variantes {1:true} vira shooting_variantes {1:{foto:true}}", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // achar um CQ com fotografado_variantes não vazio OU semear um; conferir shooting_variantes após o backfill da migration
      const r = await um<{ sv: any }>(c, `select shooting_variantes as sv from controle_qualidade where fotografado_variantes <> '{}'::jsonb limit 1`);
      // para cada ordem true em fotografado_variantes, shooting_variantes[ordem].foto === true
      expect(r?.sv).toBeTruthy();
    });
  });
  it("sincronia: UPDATE fotografado_variantes reflete em shooting_variantes e vice-versa (gatilho)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE); // precisa de permissão; usar super admin ou semear
      // setar shooting_variantes {2:{foto:true,data:'2026-12-01'}} direto → fotografado_variantes deve passar a ter {2:true}
    });
  });
});
```

- [ ] **Step 2: Ver falhar.** `export DATABASE_URL=...54422...; npx vitest run tests/integration/shooting-por-cor.test.ts` — FAIL (coluna não existe).
- [ ] **Step 3: Migration.** `ALTER TABLE public.controle_qualidade ADD COLUMN IF NOT EXISTS shooting_variantes jsonb NOT NULL DEFAULT '{}'::jsonb;`. Backfill idempotente: `UPDATE controle_qualidade SET shooting_variantes = (SELECT coalesce(jsonb_object_agg(k, jsonb_build_object('foto', true)), '{}') FROM jsonb_object_keys(fotografado_variantes) k WHERE (fotografado_variantes->>k)::boolean) WHERE fotografado_variantes <> '{}'::jsonb AND shooting_variantes = '{}'::jsonb;` (só preenche se ainda vazio — idempotente). Função+gatilho `fn_cq_shooting_sync` (BEFORE INSERT/UPDATE): se `shooting_variantes IS DISTINCT FROM OLD.shooting_variantes` → `NEW.fotografado_variantes := projeção(NEW.shooting_variantes)`; senão se `fotografado_variantes IS DISTINCT FROM OLD.fotografado_variantes` → `NEW.shooting_variantes := merge(preserva datas de OLD.shooting_variantes, foto de NEW.fotografado_variantes)`. ⚠️ o gatilho roda ANTES da trava de página? a ordem alfabética importa (`trg_aaa_seg_pagina` roda primeiro pelo nome). Como a trava só LÊ e RAISE, e este gatilho só ajusta NEW, não há conflito — mas garanta que o nome deste gatilho NÃO interfere na ordem da trava (use um nome que rode DEPOIS da trava, ex. `trg_zz_shooting_sync`, OU confirme que a ordem não quebra). NOTIFY pgrst. REVOKE/grant do gatilho conforme padrão (gatilho DEFINER sem EXECUTE a PUBLIC — ver S1).
- [ ] **Step 4: Aplicar + ver passar.** Testes: backfill preserva as fotos; sincronia bidirecional (RF5, RF3). md5 — este é coluna+gatilho novos, não CREATE OR REPLACE de função existente (o gatilho é função nova).
- [ ] **Step 5: Commit.**

```bash
git add supabase/migrations/20261216150000_shooting_variantes.sql supabase/rollback/20261216150000_shooting_variantes_down.sql tests/integration/shooting-por-cor.test.ts
git commit -m "feat(shooting): coluna shooting_variantes {foto,data} + backfill + sincronia com fotografado_variantes (task 1)"
```

---

### Task 2: Banco — RPC `shooting_definir` (escrita por cor, gate Planejamento OU Lançamentos)

**Files:**
- Create: `supabase/migrations/20261216160000_shooting_definir.sql`
- Create: `supabase/rollback/20261216160000_shooting_definir_down.sql`
- Test: `tests/integration/shooting-por-cor.test.ts` (acrescentar)

**Interfaces:**
- Consumes: `controle_qualidade.shooting_variantes` (Task 1); `_seg_exige_pagina`; `get_user_tenant_id`; cad→CQ.
- Produces: `shooting_definir(_modelo_id uuid, _por_variante jsonb) RETURNS jsonb`. `_por_variante` = `{"<ordem>": {"foto": bool, "data": "yyyy-mm-dd"|null}}` (só as cores tocadas). Retorno `{status:'ok'}` | `{status:'erro', motivo:'sem_cq'|...}`. Merge estado-completo: lê `shooting_variantes` atual, aplica por variante (foto e/ou data; remover ordem que fica foto=false E data=null), grava; o gatilho da Task 1 sincroniza `fotografado_variantes`.

- [ ] **Step 1: Teste que falha.** 

```ts
it("shooting_definir grava foto+data por cor, merge preserva cor não tocada, sem CQ=erro", async () => {
  await withTx(async (c) => {
    await comoUsuario(c, USER_TESTE);
    // semear modelo com CQ e 2 variantes; setar shooting_variantes inicial {1:{foto:true}}
    // chamar shooting_definir(modelo, {"2":{foto:true,data:"2026-12-05"}}) → ordem 1 preservada, ordem 2 criada
    const r = await um<{ j: any }>(c, `select public.shooting_definir($1,$2::jsonb) as j`, ["<modelo>", JSON.stringify({ "2": { foto: true, data: "2026-12-05" } })]);
    expect(r.j.status).toBe("ok");
    // conferir shooting_variantes do CQ: {1:{foto:true}, 2:{foto:true,data:2026-12-05}}
    // e fotografado_variantes sincronizada {1:true,2:true}
  });
});
```

- [ ] **Step 2: Ver falhar** (função não existe).
- [ ] **Step 3: Migration.** `shooting_definir` DEFINER no molde das RPCs do Export (gate, tenant, merge, EXCEPTION, ASCII). Acha o CQ do modelo (cad mais recente → controle_qualidade); sem CQ → `{status:'erro',motivo:'sem_cq'}`. Merge: `v_atual := shooting_variantes`; para cada ordem em `_por_variante`, aplicar foto/data; se resultado da ordem é `foto=false/ausente E data=null` → remover a chave; UPDATE controle_qualidade SET shooting_variantes = v_novo (o gatilho sincroniza fotografado_variantes). Validar data `::date` (inválida → erro ASCII; mas aqui a RPC pode validar e pular, decidir). REVOKE dos 3 + GRANT authenticated/service_role. `NOTIFY pgrst`.
- [ ] **Step 4: Aplicar + ver passar.** Testes: grava foto+data; merge preserva cor não tocada (RF2); sem CQ=erro (RF1); fotografado_variantes sincronizada (RF3); gate — usuário só com `criacao_planejamento` consegue (não precisa de `producao_lancamentos`); usuário sem nenhum dos dois → `sem_permissao_pagina`.
- [ ] **Step 5: Commit** `git commit -m "feat(shooting): RPC shooting_definir (foto+data por cor, gate planejamento ou lancamentos, merge) (task 2)"`.

---

### Task 3: Banco — leitura por cor no `_core` do Export + desfazer a data escalar

**Files:**
- Create: `supabase/migrations/20261216170000_export_shooting_por_cor.sql`
- Create: `supabase/rollback/20261216170000_export_shooting_por_cor_down.sql`
- Test: `tests/integration/shooting-por-cor.test.ts` (acrescentar)

**Interfaces:**
- Consumes: `_exportar_produtos_core` (590fdd4c); `shooting_variantes`.
- Produces: `_core` — `shooting_status` (foto Sim/Não) e `shooting_data` (data ISO) são colunas do NÍVEL COR, lidas de `shooting_variantes[variante_ordem]` (`.foto`→Sim/Não; `.data`→ISO). REMOVER o `data_shooting` escalar (nível 1) que a Fase 1 pôs. `shooting_status` passa a ler de `shooting_variantes.foto` (antes lia `fotografado_variantes`). `v_catalogo` troca `data_shooting`→`shooting_data` (ou mantém o nome, mas por cor). `_cq_id` na linha de cor permanece.

- [ ] **Step 1..5:** Teste: nível cor traz `shooting_status` (de shooting_variantes.foto) e `shooting_data` (de shooting_variantes.data); nível 1 NÃO traz data escalar. Migration CREATE OR REPLACE do `_core` (guarda md5 590fdd4c→novo; round-trip). Repinar md5 legados. Commit.

---

### Task 4: Banco — desfazer `data_shooting` escalar (RPCs de salvar + DROP coluna)

**Files:**
- Create: `supabase/migrations/20261216180000_drop_data_shooting_escalar.sql`
- Create: `supabase/rollback/20261216180000_drop_data_shooting_escalar_down.sql`
- Test: `tests/integration/exportar-tecido-shooting.test.ts` (ajustar os testes da data escalar)

**Interfaces:**
- Consumes: `exportar_salvar_produtos` (3d4fad0d), `salvar_card_planejamento` (c1efac6b), `modelos.data_shooting`.
- Produces: `exportar_salvar_produtos` sem `data_shooting` na lista fechada; `salvar_card_planejamento` sem `data_shooting` em `c_header_ok`; `DROP COLUMN modelos.data_shooting` (aditiva reversível; como não publicou, DROP é limpo). CREATE OR REPLACE das 2 RPCs (guarda md5). 

- [ ] **Step 1..5:** Teste: `exportar_salvar_produtos` com `data_shooting` → agora `campo_desconhecido` (não grava); `salvar_card_planejamento` idem; coluna removida. Ajustar/remover os testes da Fase 1/2 que gravavam a data escalar (eles passam a não existir ou mudam para a RPC nova). Migration + round-trip. Commit.

---

### Task 5: Front — Lançamentos migra para shooting_variantes (foto via RPC/estrutura nova)

**Files:**
- Modify: `src/routes/_authenticated/expedicao.lancamentos.tsx`
- Test: unit do agregado (se houver) / conferência

**Interfaces:**
- Consumes: `shooting_definir` (Task 2); `shooting_variantes`.
- Produces: Lançamentos lê `shooting_variantes` (foto por `ordem`) no select (`:124`) e grava a foto via `shooting_definir` (em vez do UPDATE direto de `fotografado_variantes` em `:607-616`). O agregado (`:180-182`, `:607-609`) lê de `shooting_variantes[ordem].foto`. Rótulos de shooting (Fase 2) mantidos. ⚠️ como o gatilho (Task 1) sincroniza, mesmo que Lançamentos ainda gravasse `fotografado_variantes` funcionaria; mas o certo é migrar p/ shooting_definir (gate já cobre `producao_lancamentos`).

- [ ] **Step 1..5:** Ajustar select + saveFoto (usar shooting_definir com `{ordem:{foto}}`) + agregado. tsc + build. Conferir na prévia (ou teste se houver). Commit.

---

### Task 6: Front — Sheet: foto + data por cor na grade/seção de cor

**Files:**
- Modify: `src/components/planejamento/planejamento-detail/FotoPorCorSecao.tsx`
- Modify: `src/components/planejamento/PlanejamentoDetail.tsx` (query `["plan-cq"]` estende p/ `id, shooting_variantes`)
- Modify: `src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx` (REMOVER o DateField escalar da Fase 2)
- Test: unit/render se viável

**Interfaces:**
- Consumes: `shooting_definir` (Task 2); `shooting_variantes` por `ordem`.
- Produces: na `FotoPorCorSecao` (lista por cor/`ordem`), por cor: um toggle "foto feita" + um `DateField` "data de shooting", lendo `shooting_variantes[ordem]` e gravando via `shooting_definir({ordem:{foto,data}})`. `InfoGeraisSecao` perde o DateField escalar (Fase 2). A query `plan-cq` traz `shooting_variantes`.

- [ ] **Step 1..5:** Estender query; render por cor (toggle+DateField); remover DateField escalar; gravar via shooting_definir. tsc + build. Commit.

---

### Task 7: Front — catálogo + render do Export/Visão Geral (shooting_status + shooting_data por cor; data escalar sai)

**Files:**
- Modify: `src/lib/integracao/campos-export.ts` (data_shooting escalar → shooting_data por cor; ou renomear)
- Modify: `src/lib/exportar/colunas-editaveis.ts`
- Modify: `src/components/exportar/PreviaTabela.tsx` (render shooting_data por cor)
- Modify: `src/lib/exportar/salvar-shooting.ts` (migra de fotografado_variantes → shooting_variantes/shooting_definir; + data)
- Modify: `src/components/exportar/ExportarDados.tsx` (canal shooting usa shooting_definir, inclui data)
- Test: `tests/unit/exportar-salvar-shooting.test.ts`, `exportar-tecido-shooting-colunas.test.ts`, `exportar-tecido-shooting-render.test.ts` (ajustar)

**Interfaces:**
- Consumes: `shooting_definir` (Task 2); `_core` por cor (Task 3).
- Produces: catálogo — `shooting_status` (foto) e `shooting_data` (data) no grupo "Shooting", ambos por cor (soVariante=false, nível cor, como shooting_status já é). REMOVER `data_shooting` escalar do catálogo. `colunas-editaveis`: shooting_data = entrada "data" editável por cor; shooting_status = "simnao". `salvar-shooting.ts`: `salvarShooting` grava via `shooting_definir` (foto + data) lendo o estado do servidor; chave sujas `shooting__<cq_id>__<ordem>` passa a carregar foto E data (ou duas chaves). `ExportarDados`: o canal shooting manda foto+data por cor.

- [ ] **Step 1..5:** Ajustar catálogo/editabilidade/render/salvar; os testes da Fase 1 que usavam data_shooting escalar migram para shooting_data por cor. tsc + build. Commit.

---

### Task 8: Front — limpar resíduos da data escalar + CQ pós / audit

**Files:**
- Modify: `src/components/planejamento/modelo-shared.ts` (remover `data_shooting` do Draft)
- Modify: `src/components/planejamento/planejamento-detail/helpers.ts` (remover data_shooting do payload/rótulo)
- Modify: `tests/unit/salvar-card-nucleo.test.ts` (data_shooting não está mais em c_header_ok nem no Draft)
- Modify: `src/lib/audit-legivel.ts` / `src/components/producao/CqPosView.tsx` / `src/routes/_authenticated/expedicao.cq.$modeloId.tsx` (se leem fotografado_variantes e precisam do shooting_variantes — AVALIAR: como fotografado_variantes segue sincronizada, esses leitores podem ficar como estão; só migrar se mostrarem a DATA. Documentar.)
- Test: ajustados

**Interfaces:**
- Produces: Draft/payload/helpers sem `data_shooting` escalar; anti-drift do salvar-card ajustado; leitores de fotografado_variantes conferidos (mantidos via sincronia OU migrados se precisam da data).

- [ ] **Step 1..5:** Remover resíduos; conferir os 3 leitores (audit/CqPos/cq) — manter se só usam a foto (sincronizada). tsc + build + suíte. Commit.

---

### Task 9: Verificação de ponta a ponta

**Files:**
- Test: `tests/integration/shooting-por-cor.test.ts` + unit

- [ ] **Step 1:** Integração (cópia local): ponta a ponta — `shooting_definir` grava foto+data por cor (gate Planejamento), gatilho sincroniza `fotografado_variantes`, `_core` devolve foto+data no nível cor, data escalar removida; Lançamentos (motor de CQ `_salvar_cq_core`) continua funcionando (foto via fotografado_variantes sincronizada); CQ pós intacto.
- [ ] **Step 2:** Regressão: Export (modo exportar) e Visão Geral com shooting por cor (foto+data); Sheet por cor; nada referencia a data escalar.
- [ ] **Step 3:** Gates: `export DATABASE_URL=...54422...; npm test -- tests/integration/shooting-por-cor.test.ts tests/integration/exportar-tecido-shooting.test.ts tests/integration/exportar-editavel.test.ts tests/unit/exportar-salvar-shooting.test.ts tests/unit/exportar-tecido-shooting-colunas.test.ts tests/unit/exportar-tecido-shooting-render.test.ts tests/unit/salvar-card-nucleo.test.ts tests/unit/exportar-modo.test.ts` + `npx tsc --noEmit` + `npm run build`. Rodar também a suíte de CQ (`npm test -- tests/integration/` filtrando cq) para garantir que o motor de CQ não regrediu.
- [ ] **Step 4:** Commit.

---

## Deploy (lote único)
1. Whole-branch review (Opus) — foco: motor de CQ não regrediu; sincronia fotografado_variantes↔shooting_variantes; gate da RPC; data escalar removida sem órfãos.
2. Prévia 5190/5191: Sheet edita foto+data por cor; Visão Geral idem (nível cor); Lançamentos marca foto (sincroniza); Export mostra foto+data por cor; data sumiu do nível produto.
3. Banco ANTES do site: `20261216150000` (coluna+backfill+sync) → `160000` (shooting_definir) → `170000` (_core por cor) → `180000` (drop data_shooting escalar + RPCs). Depois build + wrangler. Lote único.
4. Pós-checagem: marcar foto+data de uma cor no Sheet; conferir em Lançamentos (mesma fonte) e no Export.
5. Nota: a remodelagem substitui conceitualmente a data escalar da Fase 1/2 (não publicada) — o kit usa as novas migrations; as 20261216125000/130000/140000 já aplicadas na cópia são ajustadas pelas novas (CREATE OR REPLACE / DROP COLUMN), não removidas do histórico.
