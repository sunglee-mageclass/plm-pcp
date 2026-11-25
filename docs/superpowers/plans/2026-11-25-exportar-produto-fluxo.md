# Exportar dados › Produto — campos do fluxo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar 16 campos de FLUXO (serviços, etapa do kanban, lançado, CQ, direcionamento, datas, custo previsto/real, MO) ao Exportar dados › Produto, como colunas-resumo por produto (1 linha por produto/cor/tamanho — sem multiplicar), mascarando os campos de custo (inclusive o `preco_custo` atual) para quem não tem permissão de ver custos.

**Architecture:** Front puro + 1 migration. O banco redefine `_exportar_produtos_core` por `CREATE OR REPLACE` (assinatura IDÊNTICA — grants/IDOR intactos): acrescenta as chaves novas ao catálogo-whitelist, pré-carrega em lote serviços/custo/etapa (como já faz para `preco_custo`), adiciona um `WHEN 'chave'` por campo no CASE do pai, e mascara os campos de custo por `_pode_ver_custos()`. O front acrescenta os 16 objetos a `CAMPOS_EXPORT`; o seletor (`ExportarDados.tsx`) já os renderiza chapados em `camposComuns` (todos `soVariante:false`). Serviços 1:N viram colunas de texto achatado (sem 4º eixo de expansão).

**Tech Stack:** Postgres (plpgsql, SECURITY DEFINER), Supabase RPC; React + TS + TanStack Query; Vitest (unit + integração txn revertida). Branch `feature/plan-tecido-a1`.

**Spec:** `docs/superpowers/specs/2026-11-25-exportar-produto-fluxo-design.md` (aprovada pelo dono, commit `abc2f397`). O plano argumenta a partir dela; executores leem os dois.

## Global Constraints

Valores verbatim da spec / dossiê de código / regras do projeto. Todo task herda esta seção.

- **Branch:** `feature/plan-tecido-a1`. Cópia local: `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (Docker PG17.6). DDL/migration SÓ nela, NUNCA produção (`/tmp/dburl.txt` = PRODUÇÃO). Em TODO comando de banco: `export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"` antes de psql/npm test.
- **Assinatura fixa:** `_exportar_produtos_core(_tenant uuid, _colecao text, _subcolecao text, _campos text[], _niveis text[], _limite integer)` e `exportar_produtos(_colecao text, _subcolecao text, _campos text[], _niveis text[], _limite integer DEFAULT NULL)` NÃO mudam de assinatura. `CREATE OR REPLACE` do `_core`; grants/REVOKE/pós-condição IDOR preservados byte-a-byte.
- **Whitelist:** o cliente só manda chaves; `_campos` validado contra `v_catalogo` (`exportar_campo_invalido: <chave>`, P0001). Nenhuma string do cliente entra no SQL como identificador/literal. Toda pré-carga filtra por loja/tenant (IDOR fechado).
- **Máscara de custo:** `_pode_ver_custos()` (sem parâmetro; usa `auth.uid()`; chamável de dentro do `_core` DEFINER — precedente `_modelo_mo_resumo_core`). TODO campo de custo retorna `null` quando `NOT v_pode_custo`: os NOVOS (`servicos_total`, `custo_previsto`, `custo_real`, `mao_obra_total`) **E o `preco_custo` existente** (muda, de propósito — decisão 4 da spec).
- **Serviços:** colunas-resumo achatadas (sep. `"; "`, ordenado por nome; vazio → `null`). Fonte `modelo_servico_mo` + `categorias_terceirizado` (NULL→"Geral (legado)") + `empresas.nome_fantasia`. Status geral = estado de `_modelo_mo_resumo_core` (sem_servico/pendente/reprovada/aprovada).
- **Etapa kanban:** rótulo via board da loja — `_kanban_status_rows(_tenant)` (lê `tenant_config.status_kanban`; fallback board padrão). Espelhar `_relatorio_dim_sql('etapa_kanban')`: `status_desenvolvimento` → `coalesce((SELECT lbl FROM _kanban_status_rows WHERE key=valor), initcap(replace(valor,'_',' ')))`. `lancado`/`data_*` são campos próprios (NÃO fazem parte da etapa).
- **Chaves novas são `soVariante:false`** (saem na linha do pai, herdam nas filhas). Entram em AMBOS os catálogos: `v_catalogo` (SQL) e `CAMPOS_EXPORT` (front) — anti-drift `tests/unit/exportar-campos-por-tipo.test.ts` casa os dois.
- **Mensagens de erro ASCII** no prefixo (P0001). Datas em dd/mm/aaaa no fuso da loja; vazio honesto quando não há data.
- **Deploy:** banco ANTES do site; `vite build`/`npm run build` ANTES do `wrangler deploy`. Pode ir em LOTE com a frente do relatório composto (mesma branch) ou sozinha.
- **Gates por task:** `npx tsc --noEmit` (0) + os testes tocados. Migration aplicada 1× na cópia local com `psql -v ON_ERROR_STOP=1 -f`, fora de txn de teste. Commit `git commit --only -- <arquivos>` (NUNCA `git add .`).
- **Guarda de dependências** no topo da migration (`DO $guarda$` com `to_regprocedure`): se o `_core` passar a chamar `_modelo_mo_resumo_core`/`_kanban_status_rows`/`_pode_ver_custos`, acrescentar essas assinaturas à lista.

## Review Focus

Inputs/modos de falha que a spec implica e que precisam de teste no task dono.

1. **Usuário SEM permissão de custos** — `servicos_total`, `custo_previsto`, `custo_real`, `mao_obra_total` E `preco_custo` saem `null`; os não-custo (serviços nomes, status, etapa, datas) saem preenchidos. (Task 7 testa os dois perfis.)
2. **Produto com vários serviços** — `servicos`/`servicos_fornecedores`/`servicos_status` achatam na ordem por nome; sem serviço → `null` e `servico_status_geral='sem_servico'`. (Task 2.)
3. **Etapa do kanban com board customizado da loja** — rótulo vem de `tenant_config.status_kanban`; chave fora do board → `initcap(replace(_,' '))`; sem status → "— (sem etapa)" ou null. (Task 4.)
4. **Produto sem datas / sem CQ / sem CAD** — `data_*` vazias, `status_cq`/`direcionamento` honestos (null/"pendente"), sem quebrar. (Task 5.)
5. **Campo novo inválido / anti-drift front×SQL** — chave fora do catálogo → `exportar_campo_invalido`; front e `v_catalogo` com o MESMO conjunto novo. (Task 6 + Task 1.)

---

### Task 1: Migration base — chaves no catálogo + máscara de custo (preco_custo) + esqueleto das pré-cargas

**Files:**
- Create: `supabase/migrations/20261213100000_exportar_produto_fluxo.sql`
- Create: `supabase/rollback/20261213100000_exportar_produto_fluxo_down.sql`
- Test: `tests/integration/exportar-produto-fluxo.test.ts`

**Interfaces:**
- Consumes: corpo vivo de `_exportar_produtos_core` (`supabase/migrations/20261122100000_exportar_dados.sql:75-384`); `_pode_ver_custos()`; `_custo_unitario_modelos_core(uuid[])`.
- Produces: migration que faz `CREATE OR REPLACE _exportar_produtos_core` com (a) `v_catalogo` acrescido das 16 chaves novas; (b) `v_pode_custo boolean := public._pode_ver_custos();` no início; (c) o `WHEN 'preco_custo'` passa a `CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num(v_custo, 2)::numeric) ELSE NULL END`. As demais chaves novas entram como `WHEN '<k>' THEN NULL` nesta task (placeholders INERTES preenchidos nas Tasks 2-5 — mas já no catálogo para o anti-drift). Rollback devolve o corpo EXATO da 20261122100000.

> Esta task estabelece a base: a migration existe, aplica na cópia local, o `preco_custo` passa a ser mascarado, e as 16 chaves são aceitas pelo catálogo (ainda retornando null). As Tasks 2-5 preenchem cada `WHEN`. O implementador COPIA o corpo vivo inteiro de `_exportar_produtos_core` (linhas 75-384 da 20261122100000) e aplica as mudanças cirúrgicas.

As 16 chaves novas (ordem no catálogo, depois das 28 atuais): `servicos`, `servicos_fornecedores`, `servicos_status`, `servico_status_geral`, `servicos_total`, `status_kanban`, `lancado`, `status_cq`, `direcionamento`, `data_desenho_tecnico`, `data_piloto`, `data_aprovacao`, `data_lancamento`, `custo_previsto`, `custo_real`, `mao_obra_total`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/integration/exportar-produto-fluxo.test.ts
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";

describe.skipIf(!ehBancoLocal())("exportar_produtos — campos de fluxo", () => {
  it("aceita as chaves novas no catálogo (sem erro de campo inválido)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // chaves novas + 1 antiga; _colecao null = loja inteira; nível 1; limite pequeno
      const campos = ["nome", "servicos", "status_kanban", "lancado", "data_lancamento", "custo_previsto"];
      const r = await um<{ exportar_produtos: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 5) as exportar_produtos",
        [campos, ["1"]],
      );
      const resp = r.exportar_produtos;
      // as colunas pedidas aparecem na resposta
      expect(Array.isArray(resp.colunas)).toBe(true);
      expect(resp.colunas).toEqual(expect.arrayContaining(campos));
    });
  });

  it("preco_custo é MASCARADO (null) quando o usuário não vê custos, e preenchível quando vê", async () => {
    await withTx(async (c) => {
      // Usuário da Loja Teste: confirme se vê custos; o teste checa a COERÊNCIA:
      // se _pode_ver_custos()=false, toda linha tem preco_custo null.
      await comoUsuario(c, USER_TESTE);
      const vePreco = await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok");
      const r = await um<{ j: any }>(
        c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3) as j",
        [["nome", "preco_custo"], ["1"]],
      );
      const linhas = r.j.niveis?.["1"] ?? [];
      if (!vePreco.ok && linhas.length) {
        expect(linhas.every((l: any) => l.preco_custo === null)).toBe(true);
      }
      expect(true).toBe(false); // placeholder — o implementador troca por asserção real conforme o perfil do USER_TESTE (ver Step 3)
    });
  });
});
```

> ⚠️ O 2º teste traz um `expect(true).toBe(false)` INTENCIONAL só para forçar o implementador a determinar o perfil real do `USER_TESTE` (vê custos ou não) e escrever a asserção definitiva (sem placeholder) no Step 3/4. Não deixe esse `expect(true)` no commit final.

- [ ] **Step 2: Ver falhar (antes da migration)**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/integration/exportar-produto-fluxo.test.ts
```
Expected: FAIL — `exportar_campo_invalido: servicos` (o catálogo atual não tem as chaves novas).

- [ ] **Step 3: Escrever a migration (catálogo + máscara do preco_custo + WHENs inertes)**

Copiar o corpo vivo de `_exportar_produtos_core` (20261122100000:75-384) e aplicar:
- `v_catalogo` (era 28 chaves): acrescentar as 16 novas ao final do ARRAY.
- No bloco DECLARE, acrescentar: `v_pode_custo boolean;` (e os buffers das próximas tasks: `v_servicos jsonb := '{}'::jsonb;`, `v_mo jsonb := '{}'::jsonb;`).
- Logo após a guarda de `_tenant`: `v_pode_custo := public._pode_ver_custos();`.
- No CASE do pai, trocar o `WHEN 'preco_custo'` para:
  `WHEN 'preco_custo' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num(v_custo, 2)::numeric) ELSE NULL END`
- Acrescentar ao CASE, antes do `ELSE NULL`, um `WHEN '<k>' THEN NULL` para cada uma das 16 chaves novas (inertes nesta task).
- Guarda de dependências (DO $guarda$): acrescentar `'public._pode_ver_custos()'`, `'public._modelo_mo_resumo_core(uuid[])'`, `'public._kanban_status_rows(uuid)'` à lista de `to_regprocedure` (as 2 últimas serão usadas nas Tasks 2/4; declarar já evita 2ª edição da guarda).
- Grants/REVOKE/pós-condição IDOR: COPIAR byte-a-byte da 20261122100000 (assinatura idêntica).
- Envolver em `BEGIN; SET LOCAL lock_timeout='3s'; … COMMIT;`.

Rollback `..._down.sql`: `CREATE OR REPLACE _exportar_produtos_core` com o corpo EXATO da 20261122100000 (preco_custo SEM máscara). Guardar o md5 do `pg_get_functiondef` vivo antes/depois no cabeçalho (comentário).

- [ ] **Step 4: Aplicar na cópia local + testar**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261213100000_exportar_produto_fluxo.sql
npm test -- tests/integration/exportar-produto-fluxo.test.ts
```
Expected: PASS (as chaves novas aceitas; preco_custo coerente com o perfil do USER_TESTE). Substituir o `expect(true).toBe(false)` pela asserção real.

- [ ] **Step 5: Commit**

```bash
git add -- supabase/migrations/20261213100000_exportar_produto_fluxo.sql supabase/rollback/20261213100000_exportar_produto_fluxo_down.sql tests/integration/exportar-produto-fluxo.test.ts
git commit --only -m "feat(exportar): base — catálogo de fluxo + máscara de custo no preco_custo (task 1)" -- supabase/migrations/20261213100000_exportar_produto_fluxo.sql supabase/rollback/20261213100000_exportar_produto_fluxo_down.sql tests/integration/exportar-produto-fluxo.test.ts
```

---

### Task 2: Serviços (5 campos achatados) + máscara de servicos_total

**Files:**
- Modify: `supabase/migrations/20261213100000_exportar_produto_fluxo.sql`
- Test: `tests/integration/exportar-produto-fluxo.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `modelo_servico_mo(modelo_id, categoria_terceirizado_id, valor, aprovado, empresa_id)`, `categorias_terceirizado(id, nome)`, `empresas(id, nome_fantasia, tenant_id)`; `v_ids uuid[]`; `v_pode_custo` (Task 1).
- Produces: pré-carga `v_servicos jsonb` = `{modelo_id::text: {nomes, fornecedores, status_por, estado, total}}` por lote de `v_ids`; os 5 `WHEN` preenchidos: `servicos`, `servicos_fornecedores`, `servicos_status`, `servico_status_geral`, `servicos_total` (este mascarado por `v_pode_custo`).

- [ ] **Step 1: Write the failing test**

```ts
// append em tests/integration/exportar-produto-fluxo.test.ts
describe.skipIf(!ehBancoLocal())("exportar_produtos — serviços achatados", () => {
  it("achata nomes/status e deriva o estado; sem serviço → null + sem_servico", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // semeia 1 modelo com 2 serviços (um aprovado, um pendente) via INSERT direto (txn revertida).
      // (o implementador cria o modelo num SAVEPOINT e 2 linhas em modelo_servico_mo;
      //  usa categorias_terceirizado existentes da Loja Teste ou cria.)
      // Exporta nível 1 pedindo os 5 campos de serviço e verifica:
      //  - servicos = "A; B" (ordem por nome)
      //  - servico_status_geral = "pendente" (há 1 aprovado=null)
      //  - um modelo SEM serviço: servicos === null && servico_status_geral === "sem_servico"
      expect(true).toBe(false); // placeholder — implementador escreve a asserção real com os ids semeados
    });
  });
});
```

> O implementador substitui o placeholder por asserções reais usando dados semeados na txn (ver CLAUDE.md: SAVEPOINT para o modelo, filhas fora dele; txn revertida). Zero `expect(true)` no commit.

- [ ] **Step 2: Ver falhar**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/integration/exportar-produto-fluxo.test.ts -t "serviços achatados"
```
Expected: FAIL — os campos de serviço voltam null (WHEN inerte da Task 1).

- [ ] **Step 3: Implementar a pré-carga + os 5 WHEN**

Pré-carga (depois da de custo, só quando alguma chave de serviço está em `v_campos`):
```sql
IF v_campos && ARRAY['servicos','servicos_fornecedores','servicos_status','servico_status_geral','servicos_total']::text[]
   AND cardinality(v_ids) > 0 THEN
  SELECT coalesce(jsonb_object_agg(x.modelo_id::text, x.obj), '{}'::jsonb) INTO v_servicos
  FROM (
    SELECT m.id AS modelo_id, jsonb_build_object(
      'nomes', (SELECT string_agg(coalesce(ct.nome,'Geral (legado)'), '; ' ORDER BY coalesce(ct.nome,'Geral (legado)'))
                FROM modelo_servico_mo s LEFT JOIN categorias_terceirizado ct ON ct.id = s.categoria_terceirizado_id
                WHERE s.modelo_id = m.id),
      'fornecedores', (SELECT string_agg(coalesce(ct.nome,'Geral (legado)') || ': ' || coalesce(e.nome_fantasia,'—'), '; '
                         ORDER BY coalesce(ct.nome,'Geral (legado)'))
                FROM modelo_servico_mo s LEFT JOIN categorias_terceirizado ct ON ct.id = s.categoria_terceirizado_id
                LEFT JOIN empresas e ON e.id = s.empresa_id AND e.tenant_id = s.tenant_id
                WHERE s.modelo_id = m.id),
      'status_por', (SELECT string_agg(coalesce(ct.nome,'Geral (legado)') || ': ' ||
                        CASE WHEN s.aprovado IS TRUE THEN 'aprovado' WHEN s.aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END, '; '
                        ORDER BY coalesce(ct.nome,'Geral (legado)'))
                FROM modelo_servico_mo s LEFT JOIN categorias_terceirizado ct ON ct.id = s.categoria_terceirizado_id
                WHERE s.modelo_id = m.id),
      'estado', CASE
          WHEN NOT EXISTS (SELECT 1 FROM modelo_servico_mo s WHERE s.modelo_id = m.id) THEN 'sem_servico'
          WHEN EXISTS (SELECT 1 FROM modelo_servico_mo s WHERE s.modelo_id = m.id AND s.aprovado = false) THEN 'reprovada'
          WHEN EXISTS (SELECT 1 FROM modelo_servico_mo s WHERE s.modelo_id = m.id AND s.aprovado IS NULL) THEN 'pendente'
          ELSE 'aprovada' END,
      'total', (SELECT sum(s.valor) FROM modelo_servico_mo s WHERE s.modelo_id = m.id)
    ) AS obj
    FROM unnest(v_ids) AS u(id) JOIN modelos m ON m.id = u.id AND m.tenant_id = _tenant
  ) x;
END IF;
```
No topo do loop (ao lado de `v_c`/`v_custo`): `v_sv := v_servicos -> (r.mo).id::text;` (declare `v_sv jsonb;`).
No CASE do pai, trocar os 5 `WHEN … THEN NULL` por:
```sql
WHEN 'servicos' THEN to_jsonb(nullif(v_sv ->> 'nomes', ''))
WHEN 'servicos_fornecedores' THEN to_jsonb(nullif(v_sv ->> 'fornecedores', ''))
WHEN 'servicos_status' THEN to_jsonb(nullif(v_sv ->> 'status_por', ''))
WHEN 'servico_status_geral' THEN to_jsonb(coalesce(v_sv ->> 'estado', 'sem_servico'))
WHEN 'servicos_total' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_sv ->> 'total')::numeric, 2)::numeric) ELSE NULL END
```

- [ ] **Step 4: Reaplicar + testar**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261213100000_exportar_produto_fluxo.sql
npm test -- tests/integration/exportar-produto-fluxo.test.ts
```
Expected: PASS (serviços achatados corretos; servicos_total mascarado conforme perfil).

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): serviços achatados (nomes/fornecedores/status/total) (task 2)" -- supabase/migrations/20261213100000_exportar_produto_fluxo.sql tests/integration/exportar-produto-fluxo.test.ts
```

---

### Task 3: Custo previsto/real + mão de obra total (mascarados)

**Files:**
- Modify: `supabase/migrations/20261213100000_exportar_produto_fluxo.sql`
- Test: `tests/integration/exportar-produto-fluxo.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `v_custos jsonb` (já pré-carregada para `preco_custo` quando `'preco_custo' ∈ v_campos`); chaves do `_custo_unitario_modelos_core`: `previsto`, `real`, `mao_obra_previsto`, `confirmado`. `v_servicos` (Task 2, p/ MO = Σ valor) e `v_pode_custo`.
- Produces: pré-carga estendida de `v_custos` para cobrir também os campos novos; 3 `WHEN`: `custo_previsto`, `custo_real`, `mao_obra_total` (todos mascarados).

- [ ] **Step 1: Write the failing test**

```ts
// append
describe.skipIf(!ehBancoLocal())("exportar_produtos — custo e MO", () => {
  it("custo_previsto/custo_real/mao_obra_total mascarados sem permissão; preenchíveis com", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const vePreco = await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok");
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 5) as j",
        [["nome", "custo_previsto", "custo_real", "mao_obra_total"], ["1"]]);
      const linhas = r.j.niveis?.["1"] ?? [];
      if (!vePreco.ok && linhas.length) {
        expect(linhas.every((l: any) =>
          l.custo_previsto === null && l.custo_real === null && l.mao_obra_total === null)).toBe(true);
      } else {
        // com permissão: pelo menos os campos existem nas colunas
        expect(r.j.colunas).toEqual(expect.arrayContaining(["custo_previsto", "custo_real", "mao_obra_total"]));
      }
    });
  });
});
```

- [ ] **Step 2: Ver falhar**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/integration/exportar-produto-fluxo.test.ts -t "custo e MO"
```
Expected: FAIL (WHEN inerte → os 3 campos null mesmo com permissão).

- [ ] **Step 3: Implementar**

Estender a condição de pré-carga de custo (hoje só `'preco_custo'`): carregar `v_custos` quando QUALQUER chave de custo estiver em `v_campos`:
```sql
IF v_campos && ARRAY['preco_custo','custo_previsto','custo_real']::text[] AND cardinality(v_ids) > 0 THEN
  v_custos := coalesce(public._custo_unitario_modelos_core(v_ids), '{}'::jsonb);
END IF;
```
No CASE do pai, trocar os 3 `WHEN … THEN NULL` (usar `v_c := v_custos -> (r.mo).id::text;` já disponível no loop):
```sql
WHEN 'custo_previsto' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'previsto')::numeric, 2)::numeric) ELSE NULL END
WHEN 'custo_real'     THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_c ->> 'real')::numeric, 2)::numeric) ELSE NULL END
WHEN 'mao_obra_total' THEN CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_sv ->> 'total')::numeric, 2)::numeric) ELSE NULL END
```
(MO total = Σ dos serviços — reusa `v_sv` da Task 2; carrega `v_servicos` também quando `mao_obra_total ∈ v_campos`: incluir `'mao_obra_total'` na condição da pré-carga de serviços da Task 2.)

- [ ] **Step 4: Reaplicar + testar** (mesmo comando da Task 2 Step 4). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): custo previsto/real + MO total (mascarados) (task 3)" -- supabase/migrations/20261213100000_exportar_produto_fluxo.sql tests/integration/exportar-produto-fluxo.test.ts
```

---

### Task 4: Etapa do kanban + lançado

**Files:**
- Modify: `supabase/migrations/20261213100000_exportar_produto_fluxo.sql`
- Test: `tests/integration/exportar-produto-fluxo.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `_kanban_status_rows(_tenant uuid)` → TABLE(ord, key, lbl) (lê `tenant_config.status_kanban`); `modelos.status_desenvolvimento`, `modelos.lancado`. `r.mo` no loop.
- Produces: 2 `WHEN`: `status_kanban` (rótulo via board), `lancado` ("Sim"/"Não").

- [ ] **Step 1: Write the failing test**

```ts
// append
describe.skipIf(!ehBancoLocal())("exportar_produtos — etapa kanban + lançado", () => {
  it("status_kanban traduz a chave pelo board; lancado vira Sim/Não", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // semeia (SAVEPOINT) um modelo com status_desenvolvimento conhecido e lancado=true
      // exporta nível 1 pedindo status_kanban, lancado
      // verifica: status_kanban === rótulo esperado do board (ou initcap da chave); lancado === "Sim"
      expect(true).toBe(false); // placeholder — implementador escreve com o id semeado e o board da Loja Teste
    });
  });
});
```

- [ ] **Step 2: Ver falhar** (`-t "etapa kanban"`). Expected: FAIL (null).

- [ ] **Step 3: Implementar**

No CASE do pai:
```sql
WHEN 'status_kanban' THEN to_jsonb(
  CASE WHEN nullif(btrim(coalesce((r.mo).status_desenvolvimento, '')), '') IS NULL THEN NULL
       ELSE coalesce(
         (SELECT k.lbl FROM public._kanban_status_rows(_tenant) k WHERE k.key = btrim((r.mo).status_desenvolvimento) LIMIT 1),
         initcap(replace(btrim((r.mo).status_desenvolvimento), '_', ' '))) END)
WHEN 'lancado' THEN to_jsonb(CASE WHEN (r.mo).lancado IS TRUE THEN 'Sim' ELSE 'Não' END)
```
> Nota: `_kanban_status_rows(_tenant)` é STABLE; chamá-la por linha é aceitável para o volume do export (mesmo padrão do relatório). Se o reviewer achar custoso, pré-carregar o board num `jsonb`/temp map antes do loop (opcional, não bloqueante).

- [ ] **Step 4: Reaplicar + testar.** Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): etapa do kanban (board da loja) + lançado (task 4)" -- supabase/migrations/20261213100000_exportar_produto_fluxo.sql tests/integration/exportar-produto-fluxo.test.ts
```

---

### Task 5: CQ, direcionamento e datas do fluxo

**Files:**
- Modify: `supabase/migrations/20261213100000_exportar_produto_fluxo.sql`
- Test: `tests/integration/exportar-produto-fluxo.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `controle_qualidade(status, status_pos, cad_id)`, `cad(id, modelo_id, direcionamento_status, sem_acabamento)`; `modelos.data_desenho_tecnico/data_piloto1/data_aprovacao/data_lancamento`. Fuso da loja (função de timezone do projeto, se houver — senão date puro dd/mm/aaaa).
- Produces: pré-carga `v_fluxo jsonb` (CQ/direcionamento por modelo via cad) + 2 `WHEN` (`status_cq`, `direcionamento`) e 4 `WHEN` de data.

- [ ] **Step 1: Write the failing test**

```ts
// append
describe.skipIf(!ehBancoLocal())("exportar_produtos — CQ, direcionamento, datas", () => {
  it("datas vazias quando não há; status_cq/direcionamento honestos", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 5) as j",
        [["nome","status_cq","direcionamento","data_desenho_tecnico","data_piloto","data_aprovacao","data_lancamento"], ["1"]]);
      const linhas = r.j.niveis?.["1"] ?? [];
      // sem quebrar; colunas presentes; valores null ou string — nunca lança
      expect(r.j.colunas).toEqual(expect.arrayContaining(
        ["status_cq","direcionamento","data_desenho_tecnico","data_piloto","data_aprovacao","data_lancamento"]));
      expect(Array.isArray(linhas)).toBe(true);
    });
  });
});
```

- [ ] **Step 2: Ver falhar** (`-t "CQ, direcionamento"`). Expected: FAIL (as colunas voltam null — mas o teste exige que a coluna EXISTA e não quebre; se o WHEN inerte já devolve null, ajuste o teste para exigir um valor derivado real em um modelo semeado com CQ/data). O implementador semeia 1 modelo com cad+CQ+data e asserta o valor.

- [ ] **Step 3: Implementar**

Pré-carga (quando `status_cq`/`direcionamento ∈ v_campos`):
```sql
IF v_campos && ARRAY['status_cq','direcionamento']::text[] AND cardinality(v_ids) > 0 THEN
  SELECT coalesce(jsonb_object_agg(cd.modelo_id::text, jsonb_build_object(
    'cq', CASE WHEN cd.sem_acabamento THEN 'Pré: ' || coalesce(cd.status,'pendente') || '; sem acabamento'
               ELSE 'Pré: ' || coalesce(cd.status,'pendente') || '; Pós: ' || coalesce(cd.status_pos,'pendente') END,
    'dir', nullif(cd.direcionamento_status, '')
  )), '{}'::jsonb) INTO v_fluxo
  FROM (
    SELECT cad.modelo_id, cad.sem_acabamento, cad.direcionamento_status, cq.status, cq.status_pos
    FROM unnest(v_ids) AS u(id) JOIN cad ON cad.modelo_id = u.id AND cad.tenant_id = _tenant
    LEFT JOIN controle_qualidade cq ON cq.cad_id = cad.id
  ) cd;
END IF;
```
No loop: `v_fl := v_fluxo -> (r.mo).id::text;` (declare `v_fl jsonb;`).
CASE do pai:
```sql
WHEN 'status_cq' THEN to_jsonb(v_fl ->> 'cq')
WHEN 'direcionamento' THEN to_jsonb(v_fl ->> 'dir')
WHEN 'data_desenho_tecnico' THEN to_jsonb(to_char((r.mo).data_desenho_tecnico, 'DD/MM/YYYY'))
WHEN 'data_piloto' THEN to_jsonb(to_char((r.mo).data_piloto1, 'DD/MM/YYYY'))
WHEN 'data_aprovacao' THEN to_jsonb(to_char((r.mo).data_aprovacao, 'DD/MM/YYYY'))
WHEN 'data_lancamento' THEN to_jsonb(to_char((r.mo).data_lancamento, 'DD/MM/YYYY'))
```
(`to_char(date, 'DD/MM/YYYY')` devolve null para data null — vazio honesto.)

- [ ] **Step 4: Reaplicar + testar.** Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): CQ, direcionamento e datas do fluxo (task 5)" -- supabase/migrations/20261213100000_exportar_produto_fluxo.sql tests/integration/exportar-produto-fluxo.test.ts
```

---

### Task 6: Front — 16 campos em CAMPOS_EXPORT + anti-drift

**Files:**
- Modify: `src/lib/integracao/campos-export.ts`
- Test: `tests/unit/exportar-campos-por-tipo.test.ts` (ajustar) + `tests/unit/campos-export.test.ts` (se existir; senão criar asserção mínima)

**Interfaces:**
- Consumes: `CampoExport = { key, rotulo, soVariante }`; o `v_catalogo` do `_core` (Task 1) — as 16 chaves.
- Produces: `CAMPOS_EXPORT` com +16 entradas `{key, rotulo, soVariante:false}` na ordem da spec, depois das 27 atuais. `KEYS_VALIDAS`/`POSICAO`/`CAMPO_EXPORT_BY_KEY` derivam sozinhos.

- [ ] **Step 1: Ver o anti-drift atual + escrever/ajustar o teste**

Ler `tests/unit/exportar-campos-por-tipo.test.ts` e `src/lib/integracao/campos-por-tipo.ts` (o comentário diz que casa front×SQL). Ajustar o teste para esperar as 16 chaves novas no catálogo do produto (e, se o teste compara com uma lista espelho do `v_catalogo`, atualizar essa lista). Asserção real: `CAMPOS_EXPORT` contém as 16 keys na ordem e todas `soVariante===false`.

```ts
// exemplo de asserção a incluir
const NOVAS = ["servicos","servicos_fornecedores","servicos_status","servico_status_geral","servicos_total",
  "status_kanban","lancado","status_cq","direcionamento",
  "data_desenho_tecnico","data_piloto","data_aprovacao","data_lancamento",
  "custo_previsto","custo_real","mao_obra_total"];
it("CAMPOS_EXPORT tem os 16 campos de fluxo, todos soVariante=false", () => {
  const keys = CAMPOS_EXPORT.map((c) => c.key);
  for (const k of NOVAS) expect(keys).toContain(k);
  for (const k of NOVAS) expect(CAMPO_EXPORT_BY_KEY.get(k)!.soVariante).toBe(false);
});
```

- [ ] **Step 2: Ver falhar**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp/.claude/worktrees/..." && npm test -- tests/unit/exportar-campos-por-tipo.test.ts tests/unit/campos-export.test.ts`
Expected: FAIL (chaves ausentes em CAMPOS_EXPORT).

- [ ] **Step 3: Implementar**

Acrescentar ao final de `CAMPOS_EXPORT` (antes do fechamento do array), na ordem:
```ts
  // fluxo — serviços
  { key: "servicos", rotulo: "Serviços", soVariante: false },
  { key: "servicos_fornecedores", rotulo: "Serviços e fornecedores", soVariante: false },
  { key: "servicos_status", rotulo: "Status por serviço", soVariante: false },
  { key: "servico_status_geral", rotulo: "Status geral dos serviços", soVariante: false },
  { key: "servicos_total", rotulo: "Total serviços (R$)", soVariante: false },
  // fluxo — kanban
  { key: "status_kanban", rotulo: "Etapa (kanban)", soVariante: false },
  { key: "lancado", rotulo: "Lançado", soVariante: false },
  { key: "status_cq", rotulo: "Status CQ", soVariante: false },
  { key: "direcionamento", rotulo: "Direcionamento", soVariante: false },
  // fluxo — datas
  { key: "data_desenho_tecnico", rotulo: "Data do desenho técnico", soVariante: false },
  { key: "data_piloto", rotulo: "Data do piloto", soVariante: false },
  { key: "data_aprovacao", rotulo: "Data de aprovação", soVariante: false },
  { key: "data_lancamento", rotulo: "Data de lançamento", soVariante: false },
  // fluxo — custo (mascarados no servidor)
  { key: "custo_previsto", rotulo: "Custo previsto (peça)", soVariante: false },
  { key: "custo_real", rotulo: "Custo real (peça)", soVariante: false },
  { key: "mao_obra_total", rotulo: "Mão de obra total", soVariante: false },
```

- [ ] **Step 4: Ver passar + gates**

Run: `npm test -- tests/unit/exportar-campos-por-tipo.test.ts tests/unit/campos-export.test.ts && npx tsc --noEmit`
Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): 16 campos de fluxo no catálogo do front + anti-drift (task 6)" -- src/lib/integracao/campos-export.ts tests/unit/exportar-campos-por-tipo.test.ts
```

---

### Task 7: Verificação de ponta a ponta (perfil sem custos) + build

**Files:**
- Test: `tests/integration/exportar-produto-fluxo.test.ts` (acrescenta o cenário do perfil sem custos, se não coberto)

**Interfaces:**
- Consumes: tudo das Tasks 1-6.
- Produces: 1 teste de integração que, com um usuário SEM `_pode_ver_custos()`, confirma que os 5 campos de custo (`servicos_total`, `custo_previsto`, `custo_real`, `mao_obra_total`, `preco_custo`) saem `null` e os não-custo (serviços nomes/status, etapa, datas) saem preenchidos — tudo numa chamada.

- [ ] **Step 1: Write the failing test**

```ts
// append — perfil SEM custos
describe.skipIf(!ehBancoLocal())("exportar_produtos — máscara coerente de custo", () => {
  it("usuário sem permissão de custos: TODOS os campos de custo null, não-custo preenchidos", async () => {
    await withTx(async (c) => {
      // o implementador escolhe/semeia um usuário sem nenhuma das 5 permissões de _pode_ver_custos
      // (ou revoga na txn) e semeia 1 modelo com serviço+custo+etapa+data.
      // Verifica numa só chamada exportar_produtos(...):
      //   preco_custo/servicos_total/custo_previsto/custo_real/mao_obra_total === null
      //   servicos (nomes) !== null; status_kanban !== null; data_* conforme semeado
      expect(true).toBe(false); // placeholder — asserção real com o usuário/ids semeados
    });
  });
});
```

- [ ] **Step 2: Ver falhar / rodar** `-t "máscara coerente"`.

- [ ] **Step 3: Implementar o cenário** (semear o usuário sem permissão + dados; asserção real; sem `expect(true)`).

- [ ] **Step 4: Gates completos**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/integration/exportar-produto-fluxo.test.ts
npm test -- tests/unit/exportar-campos-por-tipo.test.ts
npx tsc --noEmit
npm run build
```
Expected: tudo verde; tsc 0; build gera o chunk.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "test(exportar): máscara de custo coerente ponta a ponta (task 7)" -- tests/integration/exportar-produto-fluxo.test.ts
```

---

## Deploy (banco antes do site; em lote ou sozinho)

1. Whole-branch review (Opus) ao fim do SDD; resolver achados.
2. Prévia no 5190 — marcar os campos de fluxo, baixar CSV/XLSX, conferir colunas; testar como usuário SEM permissão de custos (campos de custo vazios). Portão "prévia aprovada".
3. Roteiro no PAINEL. Banco ANTES do site: aplicar `20261213100000_exportar_produto_fluxo.sql` em produção (só CREATE OR REPLACE de função — não prende auth/storage; `lock_timeout`). Depois `npm run build` + `wrangler deploy`. Pode ir em LOTE com a frente do relatório composto (mesma branch) + o fix `a410ba59`.
4. Pós-checagem: exportar um produto real com campos de fluxo; conferir que quem não vê custos recebe custo vazio.
5. Atualizar memória da frente.
