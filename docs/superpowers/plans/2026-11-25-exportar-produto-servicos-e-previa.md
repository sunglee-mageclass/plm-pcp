# Exportar Produto — serviços em linhas + UI da prévia — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Adicionar 4 colunas de serviço que expandem o produto em 1 linha por serviço (com valor por serviço, mascarado) + tornar a tabela da prévia reordenável/congelável/separada/redimensionável, com ordem/largura/congeladas/campos salvos por usuário.

**Architecture:** 1 migration (`CREATE OR REPLACE _exportar_produtos_core`, assinatura idêntica) que acrescenta 4 chaves de serviço ao catálogo e, quando alguma está marcada, emite N linhas no nível do PAI (uma por serviço). Front: a ordem das colunas passa a vir de uma pref `ordem` (propaga para prévia E arquivo via `colunasSel`), e a tabela da prévia troca o `<Table>` shadcn por `<table>` cru com sticky header/coluna (padrão `TabelaAnalise.tsx`), largura por `useResizableWidth`, reordenar por dnd-kit horizontal, tudo persistido por usuário via `useUserPref`.

**Tech Stack:** Postgres (plpgsql, SECURITY DEFINER); React+TS, TanStack Query, `@dnd-kit` (horizontal), `useResizableWidth`, `useUserPref` (`user_ui_prefs`); Vitest. Branch `feature/plan-tecido-a1`.

**Spec:** `docs/superpowers/specs/2026-11-25-exportar-produto-servicos-e-previa-design.md` (aprovada, commit `a2c42bcb`).

## Global Constraints

- **Branch:** `feature/plan-tecido-a1`. Cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (DDL só nela; `export DATABASE_URL=...54422...` antes de psql/npm test; NUNCA `/tmp/dburl.txt`).
- **Assinatura fixa** de `_exportar_produtos_core(_tenant,_colecao,_subcolecao,_campos,_niveis,_limite)` — `CREATE OR REPLACE`; grants/REVOKE/pós-condição IDOR byte-a-byte da `20261122100000`.
- **Ordem das migrations:** a nova (`20261214100000`) tem de ser POSTERIOR a toda que trava o md5 do `_core` (`20261201130000`, `20261213100000`). A guarda da nova aceita o md5 `cfc482d7dcffb0ed23faa3b0d7baf108` (DEPOIS da leva anterior) OU um marcador novo `'1 linha por servico'` que o corpo passa a conter. Rollback devolve o corpo da `20261213100000` (md5 `cfc482d7`). ⚠️ NÃO reaplicar migrations anteriores depois dela.
- **4 chaves novas** (`soVariante:false`), em AMBOS os catálogos (v_catalogo SQL + CAMPOS_EXPORT front) — anti-drift front×SQL cobre: `servico_nome`, `servico_fornecedor`, `servico_valor`, `servico_status`.
- **Máscara:** `servico_valor` só preenche com `_pode_ver_custos()`; senão `null`.
- **Expansão ortogonal (decisão 4 da spec):** a expansão por serviço vale na linha do PAI (nível 1) — N cópias de v_pai, uma por serviço. As filhas de cor/tamanho (níveis 2/3) continuam como hoje, com as 4 colunas de serviço vazias. NÃO multiplica cor×tamanho×serviço.
- **Dados do produto repetidos** nas linhas de serviço (cada linha autônoma).
- **Injeção fechada** (whitelist `v_catalogo`); IDOR (pré-cargas por `_tenant`). Mensagens ASCII.
- **Ordem das colunas** vale na prévia E no arquivo, controlada por `colunasSel` (pref `ordem`), sem tocar SQL nem `export.ts`.
- **Persistência por usuário** via `useUserPref("export", prefScreen, <key>, string[])` (valores sempre `string[]`): `colunas` (já existe), `ordem`, `largura` (`"<key>:<px>"`), `congeladas`.
- **Gates por task:** testes tocados + `npx tsc --noEmit` 0; migration aplicada 1× com `psql -v ON_ERROR_STOP=1 -f`; `git commit --only` (nunca `git add .`). Deploy: banco antes do site; `vite build` antes do `wrangler`; vai no deploy único em lote.

## Review Focus

1. **Produto com N serviços** → N linhas de pai, dados repetidos, cada uma com nome/fornecedor/valor/status do SEU serviço; produto sem serviço marcado → 1 linha com serviço vazio. (Task 2.)
2. **servico_valor sem permissão de custos** → null; demais colunas de serviço preenchidas. (Task 2.)
3. **Serviço + níveis 2/3 juntos** → pai expande por serviço, cor/tamanho sem serviço; sem produto×cor×tam×serviço. (Task 2.)
4. **Ordem escolhida reflete no ARQUIVO** (não só na prévia) — baixar após reordenar traz as colunas na ordem. (Task 4.)
5. **Persistência por usuário** de ordem/largura/congeladas sobrevive a recarregar (e por `prefScreen` do tipo). (Task 5/6.)

---

### Task 1: Migration base — 4 chaves de serviço no catálogo (WHEN inertes) + rollback

**Files:**
- Create: `supabase/migrations/20261214100000_exportar_servico_linhas.sql`
- Create: `supabase/rollback/20261214100000_exportar_servico_linhas_down.sql`
- Test: `tests/integration/exportar-servico-linhas.test.ts`

**Interfaces:**
- Consumes: corpo vivo de `_exportar_produtos_core` (migration `20261213100000`, md5 `cfc482d7`); guarda por marcador `'campos de FLUXO'`.
- Produces: `CREATE OR REPLACE` com `v_catalogo` += `servico_nome, servico_fornecedor, servico_valor, servico_status`; no CASE do pai, 4 `WHEN '<k>' THEN NULL` (inertes nesta task); marcador novo `'1 linha por servico'` num comentário do corpo; guarda aceita md5 `cfc482d7` OU marcador `'campos de FLUXO'`. Rollback devolve o corpo da `20261213100000`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/integration/exportar-servico-linhas.test.ts
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";

describe.skipIf(!ehBancoLocal())("exportar_produtos — colunas de serviço (base)", () => {
  it("aceita as 4 chaves de serviço no catálogo", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const campos = ["nome", "servico_nome", "servico_fornecedor", "servico_valor", "servico_status"];
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3) as j", [campos, ["1"]]);
      expect(r.j.colunas).toEqual(expect.arrayContaining(campos));
    });
  });
});
```

- [ ] **Step 2: Ver falhar (antes da migration)**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/integration/exportar-servico-linhas.test.ts
```
Expected: FAIL — `exportar_campo_invalido: servico_nome`.

- [ ] **Step 3: Escrever a migration**

Copiar o corpo vivo de `_exportar_produtos_core` (da `20261213100000`) e aplicar:
- `v_catalogo` += `'servico_nome','servico_fornecedor','servico_valor','servico_status'`.
- No DECLARE (após `v_fluxo jsonb := '{}'::jsonb;`): `v_servico_linhas jsonb := '{}'::jsonb; v_svl jsonb; v_lin jsonb; v_srow jsonb;`.
- No comentário do corpo, acrescentar o marcador `-- 1 linha por servico (NAO remover: guarda da migration)`.
- No CASE do pai, antes do `ELSE NULL`: `WHEN 'servico_nome' THEN NULL  WHEN 'servico_fornecedor' THEN NULL  WHEN 'servico_valor' THEN NULL  WHEN 'servico_status' THEN NULL` (inertes).
- Guarda `DO $guarda$`: aceitar `v_md5 = 'cfc482d7dcffb0ed23faa3b0d7baf108'` OU `position('campos de FLUXO' IN ...) > 0`.
- `BEGIN; SET LOCAL lock_timeout='3s'; … COMMIT;`. Grants/REVOKE/pós-condição IDOR byte-a-byte.
Rollback: `CREATE OR REPLACE` com o corpo EXATO da `20261213100000` (md5 `cfc482d7`); cabeçalho com md5.

- [ ] **Step 4: Aplicar + testar**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261214100000_exportar_servico_linhas.sql
npm test -- tests/integration/exportar-servico-linhas.test.ts
```
Expected: PASS. Anote o md5 novo do `_core`.

- [ ] **Step 5: Commit**

```bash
git add -- supabase/migrations/20261214100000_exportar_servico_linhas.sql supabase/rollback/20261214100000_exportar_servico_linhas_down.sql tests/integration/exportar-servico-linhas.test.ts
git commit --only -m "feat(exportar): base — 4 colunas de serviço no catálogo (WHEN inertes) (task 1)" -- supabase/migrations/20261214100000_exportar_servico_linhas.sql supabase/rollback/20261214100000_exportar_servico_linhas_down.sql tests/integration/exportar-servico-linhas.test.ts
```

---

### Task 2: Expansão 1 linha por serviço (pré-carga + loop no pai + máscara)

**Files:**
- Modify: `supabase/migrations/20261214100000_exportar_servico_linhas.sql`
- Test: `tests/integration/exportar-servico-linhas.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `modelo_servico_mo`+`categorias_terceirizado`+`empresas` (os MESMOS joins da pré-carga `v_servicos`); `v_ids`, `v_pode_custo`, `v_pai`, `v_l1/v_l2/v_l3`, `v_sv`, os `WHEN` inertes da Task 1.
- Produces: pré-carga `v_servico_linhas = {modelo_id::text: [{nome,fornecedor,valor,status}]}` (condicional); `v_svl := v_servico_linhas -> (r.mo).id::text;` no topo do loop; o bloco `IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF; …` passa a: se há chave de serviço marcada E `v_svl` tem itens, emitir N linhas (v_pai + 4 colunas de serviço preenchidas por item) nos acumuladores; senão, 1 linha como hoje. Os 4 `WHEN` continuam `NULL` no CASE (as colunas de serviço são preenchidas na expansão, como cor/tamanho).

- [ ] **Step 1: Write the failing test**

```ts
// append
describe.skipIf(!ehBancoLocal())("exportar_produtos — 1 linha por serviço", () => {
  it("produto com 2 serviços vira 2 linhas de pai, dados repetidos, valor por serviço; sem serviço = 1 linha vazia", async () => {
    await withTx(async (c) => {
      // semeia (SAVEPOINT) 1 modelo com 2 serviços (A valor 10 aprovado, B valor 5 pendente)
      // + 1 modelo SEM serviço. Exporta nível 1 pedindo nome, servico_nome, servico_valor, servico_status.
      // Verifica: o modelo com serviços tem 2 linhas (nome repetido); servico_nome ∈ {A,B}; servico_valor do A=10;
      //           o modelo sem serviço tem 1 linha com servico_nome null.
      expect(true).toBe(false); // placeholder — implementador escreve com ids semeados (sem expect(true) no commit)
    });
  });
  it("servico_valor mascarado sem permissão (semJwt); servico_nome/status preenchidos", async () => {
    // semJwt → _pode_ver_custos()=false → servico_valor null em toda linha; servico_nome/status não-null.
    expect(true).toBe(false); // placeholder
  });
  it("níveis 2/3 não multiplicam serviço: filhas de cor/tamanho têm servico_* vazio", async () => {
    expect(true).toBe(false); // placeholder
  });
});
```
> ⚠️ Substituir os `expect(true)` por asserções reais com dados semeados na txn (SAVEPOINT p/ o modelo, filhas fora). Nenhum `expect(true)` no commit.

- [ ] **Step 2: Ver falhar** (`-t "1 linha por serviço"`). Expected: as colunas de serviço voltam null, produto não expande.

- [ ] **Step 3: Implementar**

Pré-carga (após a de `v_servicos`, condicional):
```sql
IF v_campos && ARRAY['servico_nome','servico_fornecedor','servico_valor','servico_status']::text[]
   AND cardinality(v_ids) > 0 THEN
  SELECT coalesce(jsonb_object_agg(x.modelo_id::text, x.arr), '{}'::jsonb) INTO v_servico_linhas
  FROM (
    SELECT m.id AS modelo_id, (
      SELECT jsonb_agg(jsonb_build_object(
        'nome', coalesce(ct.nome, 'Geral (legado)'),
        'fornecedor', coalesce(e.nome_fantasia, '—'),
        'valor', sm.valor,
        'status', CASE WHEN sm.aprovado IS TRUE THEN 'aprovado' WHEN sm.aprovado IS FALSE THEN 'reprovado' ELSE 'pendente' END
      ) ORDER BY coalesce(ct.nome, 'Geral (legado)'), sm.id)
      FROM public.modelo_servico_mo sm
      LEFT JOIN public.categorias_terceirizado ct ON ct.id = sm.categoria_terceirizado_id
      LEFT JOIN public.empresas e ON e.id = sm.empresa_id AND e.tenant_id = sm.tenant_id
      WHERE sm.modelo_id = m.id
    ) AS arr
    FROM unnest(v_ids) AS u(id) JOIN public.modelos m ON m.id = u.id AND m.tenant_id = _tenant
  ) x;
END IF;
```
No topo do loop (após `v_sv := …`): `v_svl := v_servico_linhas -> (r.mo).id::text;`.
Substituir o bloco `IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF; IF v_n2 … IF v_n3 …` por:
```sql
IF v_campos && ARRAY['servico_nome','servico_fornecedor','servico_valor','servico_status']::text[]
   AND jsonb_typeof(v_svl) = 'array' AND jsonb_array_length(v_svl) > 0 THEN
  -- expande o PAI em 1 linha por serviço
  FOR v_srow IN SELECT value FROM jsonb_array_elements(v_svl) LOOP
    v_lin := v_pai
      || jsonb_build_object('servico_nome', coalesce(to_jsonb(v_srow ->> 'nome'), 'null'::jsonb))
      || jsonb_build_object('servico_fornecedor', coalesce(to_jsonb(v_srow ->> 'fornecedor'), 'null'::jsonb))
      || jsonb_build_object('servico_status', coalesce(to_jsonb(v_srow ->> 'status'), 'null'::jsonb))
      || jsonb_build_object('servico_valor', CASE WHEN v_pode_custo THEN to_jsonb(public._integracao_num((v_srow ->> 'valor')::numeric, 2)::numeric) ELSE 'null'::jsonb END);
    IF v_n1 THEN v_l1 := v_l1 || v_lin; END IF;
  END LOOP;
ELSE
  IF v_n1 THEN v_l1 := v_l1 || v_pai; END IF;
END IF;
-- níveis 2/3 seguem como hoje (filhas de cor/tamanho com servico_* vazio herdado do v_pai WHEN NULL)
```
(v_n2/v_n3 e o bloco de filhas de cor/tamanho permanecem IGUAIS — as 4 colunas de serviço nelas ficam null, como os WHEN inertes.)

- [ ] **Step 4: Reaplicar + testar** (`psql -f` + `npm test`). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): 1 linha por serviço (valor/status por serviço, mascarado) (task 2)" -- supabase/migrations/20261214100000_exportar_servico_linhas.sql tests/integration/exportar-servico-linhas.test.ts
```

---

### Task 3: Front — 4 campos de serviço no catálogo + anti-drift + md5

**Files:**
- Modify: `src/lib/integracao/campos-export.ts`
- Modify: `tests/unit/campos-export.test.ts`
- Modify: `tests/integration/exportar-dados-permissao.test.ts` (MD5_CORE) + `tests/integration/exportar-por-tipo.test.ts` (md5 do produto)

**Interfaces:**
- Consumes: `CampoExport = {key, rotulo, soVariante}`; o v_catalogo da migration da Task 1/2; o md5 novo do `_core`.
- Produces: `CAMPOS_EXPORT` += 4 entradas `soVariante:false`; anti-drift front×SQL (reforçado) inclui as 4; md5 do `_core` atualizado nos 2 testes de md5.

- [ ] **Step 1: Ajustar o teste**

```ts
// em tests/unit/campos-export.test.ts: acrescentar as 4 chaves a NOVAS/asserção
const SERVICO = ["servico_nome","servico_fornecedor","servico_valor","servico_status"];
it("CAMPOS_EXPORT tem as 4 colunas de serviço, soVariante=false", () => {
  for (const k of SERVICO) { expect(CAMPOS_EXPORT.map(c=>c.key)).toContain(k); expect(CAMPO_EXPORT_BY_KEY.get(k)!.soVariante).toBe(false); }
});
```

- [ ] **Step 2: Ver falhar** (`npm test -- tests/unit/campos-export.test.ts`). Expected: FAIL (chaves ausentes).

- [ ] **Step 3: Implementar**

Acrescentar a `CAMPOS_EXPORT` (depois das colunas-resumo de serviço, mantendo-as):
```ts
  // serviço — detalhe (1 linha por serviço quando marcado)
  { key: "servico_nome", rotulo: "Serviço", soVariante: false },
  { key: "servico_fornecedor", rotulo: "Serviço — fornecedor", soVariante: false },
  { key: "servico_valor", rotulo: "Serviço — valor (R$)", soVariante: false },
  { key: "servico_status", rotulo: "Serviço — status", soVariante: false },
```
Atualizar `MD5_CORE` em `exportar-dados-permissao.test.ts` e o md5 do produto em `exportar-por-tipo.test.ts` para o md5 novo (medido na Task 2) — mesmo padrão da leva anterior (o `viva()` já aplica a migration do fluxo; acrescentar a aplicação da `20261214100000` na ordem, depois dela). Atualizar o cabeçalho de `campos-export.ts` (contagem).

- [ ] **Step 4: Ver passar + gates**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/unit/campos-export.test.ts tests/integration/exportar-dados-permissao.test.ts tests/integration/exportar-por-tipo.test.ts
npx tsc --noEmit
```
Expected: verde; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): 4 campos de serviço no front + md5 (task 3)" -- src/lib/integracao/campos-export.ts tests/unit/campos-export.test.ts tests/integration/exportar-dados-permissao.test.ts tests/integration/exportar-por-tipo.test.ts
```

---

### Task 4: Front — ordem das colunas por usuário (prévia + arquivo)

**Files:**
- Modify: `src/components/exportar/ExportarDados.tsx`
- Test: `tests/unit/exportar-ordem-colunas.test.ts` (novo, função pura)

**Interfaces:**
- Consumes: `useUserPref("export", prefScreen, "ordem", [])`; `colunasPref` (campos marcados); `catalogo`.
- Produces: `colunasSel` passa a ordenar por `ordem` (pref), caindo no catálogo para chaves novas sem posição; função pura `ordenarColunas(marcadas: string[], ordem: string[], catalogo: string[]): string[]` testável. Como `colunasSel` vira `_campos` → a RPC preserva a ordem → `baixarExport` preserva `dados.colunas` → a ordem reflete em prévia E arquivo (sem tocar SQL/export.ts).

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/exportar-ordem-colunas.test.ts
import { describe, it, expect } from "vitest";
import { ordenarColunas } from "@/components/exportar/ordenar-colunas"; // extrair p/ módulo testável

describe("ordenarColunas", () => {
  it("usa a ordem da pref; chaves sem posição vão ao fim na ordem do catálogo", () => {
    const cat = ["nome","preco","servico_nome","servico_valor"];
    const marcadas = ["servico_valor","nome","preco"];
    const ordem = ["preco","nome"]; // usuário arrastou preco antes de nome
    expect(ordenarColunas(marcadas, ordem, cat)).toEqual(["preco","nome","servico_valor"]);
  });
  it("ordem vazia = ordem do catálogo (comportamento de hoje)", () => {
    expect(ordenarColunas(["servico_valor","nome"], [], ["nome","servico_valor"])).toEqual(["nome","servico_valor"]);
  });
});
```

- [ ] **Step 2: Ver falhar** (módulo não existe).

- [ ] **Step 3: Implementar**

Criar `src/components/exportar/ordenar-colunas.ts`:
```ts
/** Ordena as colunas MARCADAS pela ordem do usuário; chaves sem posição na pref vão ao fim, na ordem do catálogo. */
export function ordenarColunas(marcadas: string[], ordem: string[], catalogo: string[]): string[] {
  const set = new Set(marcadas);
  const naOrdem = ordem.filter((k) => set.has(k));
  const resto = catalogo.filter((k) => set.has(k) && !ordem.includes(k));
  return [...naOrdem, ...resto];
}
```
Em `ExportarDados.tsx`: `const [ordemPref, setOrdemPref] = useUserPref("export", prefScreen, "ordem", [])`; trocar `colunasSel` (linha 94) para `ordenarColunas(colunasPref, ordemPref, catalogo.map(c=>c.key))`. (A UI de arrastar entra na Task 5; aqui a ordem já é respeitada se `ordemPref` existir.)

- [ ] **Step 4: Ver passar + gates** (`npm test -- tests/unit/exportar-ordem-colunas.test.ts && npx tsc --noEmit`). Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): ordem das colunas por usuário (prévia+arquivo) (task 4)" -- src/components/exportar/ordenar-colunas.ts src/components/exportar/ExportarDados.tsx tests/unit/exportar-ordem-colunas.test.ts
```

---

### Task 5: Front — tabela da prévia reordenável + congelar + separador + largura

**Files:**
- Modify: `src/components/exportar/ExportarDados.tsx`
- Create: `src/components/exportar/PreviaTabela.tsx`
- Test: `tests/unit/exportar-previa-tabela.test.tsx`

**Interfaces:**
- Consumes: `previa.colunas`, `linhasPrevia`, `rotulos`; `useUserPref` prefs `ordem`/`largura`/`congeladas`; `useResizableWidth` (largura), dnd-kit `horizontalListSortingStrategy` (reordenar), padrão sticky de `TabelaAnalise.tsx` (congelar).
- Produces: `PreviaTabela` (novo) com `<table className="border-separate border-spacing-0">`: header sticky-top (congela 1ª linha, sempre); colunas em `congeladas` com `sticky left` (offset acumulado); borda vertical entre colunas (separador); largura por coluna (arrastar a borda do header → grava em `largura`); arrastar o header para reordenar → grava em `ordem`. Marcar congelada = um controle (ex.: ícone de pino no header).

- [ ] **Step 1: Write the failing test**

```tsx
// tests/unit/exportar-previa-tabela.test.tsx (happy-dom + react-dom/client, padrão do projeto)
// render com colunas fixas + dados; asserções reais:
//  (a) renderiza um header por coluna na ORDEM recebida;
//  (b) coluna marcada congelada ganha classe sticky (position:sticky / left);
//  (c) separador: células têm borda direita;
//  (d) ↑ callback de reordenar/ congelar/ largura chamados com os args certos (dnd-kit é difícil de simular; cobrir a função pura de offset de sticky + o toggle de congelar).
```
> O executor escreve asserções reais (sem expect(true)); o drag dnd-kit e o resize por pointer ficam para o QA manual (difíceis em happy-dom) — cobrir por teste as funções PURAS: cálculo do offset `left` acumulado das colunas congeladas, e o toggle congelar/descongelar.

- [ ] **Step 2: Ver falhar** (componente não existe).

- [ ] **Step 3: Implementar**

- Extrair a tabela da prévia de `ExportarDados.tsx` para `PreviaTabela.tsx` (recebe `colunas`, `linhas`, `rotulos`, e as prefs + setters de `ordem`/`largura`/`congeladas`).
- `<table className="border-separate border-spacing-0 text-sm">`; `<thead>` com `[&>tr>th]:sticky [&>tr>th]:top-0 [&>tr>th]:z-[3] [&>tr>th]:bg-muted` (congela 1ª linha).
- Colunas congeladas: para cada coluna em `congeladas`, `className` com `sticky left-[<offset>px] z-[4] bg-card` + sombra na última congelada; offset = Σ larguras das congeladas anteriores (função pura `offsetsCongeladas(congeladas, larguraByKey)`).
- Separador: `border-r` nas `th`/`td`.
- Largura: por coluna, aplicar `style={{ width }}` onde `width` vem de `largura` (pref) ou default; a borda do header tem um handle `onPointerDown` que ajusta e, no `up`, grava em `largura` (via `useResizableWidth` adaptado OU pointer manual → `setLarguraPref`).
- Reordenar: `DndContext` + `SortableContext items={colunas} strategy={horizontalListSortingStrategy}`; cada `th` é `useSortable`; `onDragEnd` → `arrayMove` → `setOrdemPref(nova ordem)`.
- Congelar: um botão/ícone de pino em cada `th` → alterna a key em `congeladas` (`setCongeladasPref`).
- Tudo via `useUserPref` (persistência por usuário).

- [ ] **Step 4: Ver passar + gates**

```bash
npm test -- tests/unit/exportar-previa-tabela.test.tsx && npx tsc --noEmit && npm run build
```
Expected: verde; tsc 0; build ok.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): prévia reordenável + congelar linha/coluna + separador + largura (task 5)" -- src/components/exportar/PreviaTabela.tsx src/components/exportar/ExportarDados.tsx tests/unit/exportar-previa-tabela.test.tsx
```

---

### Task 6: Verificação ponta a ponta + persistência por usuário

**Files:**
- Test: `tests/integration/exportar-servico-linhas.test.ts` (cenário sem-custos) + `tests/unit/exportar-previa-tabela.test.tsx` (persistência)

**Interfaces:** Consumes tudo das Tasks 1-5.

- [ ] **Step 1: Cenário sem-custos (serviço)**

Teste de integração: usuário sem `_pode_ver_custos()` (semJwt) exportando com `servico_valor` marcado → toda linha de serviço com `servico_valor` null; `servico_nome`/`servico_status` preenchidos. (Asserção real.)

- [ ] **Step 2: Persistência por usuário**

Teste: setar `ordem`/`largura`/`congeladas` via `useUserPref` e confirmar que o valor persiste (mock do hook ou render + re-render) — asserção real sobre o que foi gravado.

- [ ] **Step 3: Gates completos**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/integration/exportar-servico-linhas.test.ts tests/unit/exportar-ordem-colunas.test.ts tests/unit/exportar-previa-tabela.test.tsx tests/unit/campos-export.test.ts
npx tsc --noEmit && npm run build
```
Expected: tudo verde; tsc 0; build ok.

- [ ] **Step 4: Commit**

```bash
git commit --only -m "test(exportar): sem-custos no serviço + persistência por usuário (task 6)" -- tests/integration/exportar-servico-linhas.test.ts tests/unit/exportar-previa-tabela.test.tsx
```

---

## Deploy (deploy único em lote, no fim)

1. Whole-branch review (Opus). Resolver achados.
2. Prévia 5190: marcar as 4 colunas de serviço (produto vira N linhas), reordenar colunas (confere no arquivo baixado), congelar linha + colunas, separador, largura; recarregar e confirmar persistência por usuário; testar sem permissão de custos (servico_valor vazio).
3. Roteiro no PAINEL. Banco ANTES do site: aplicar `20261214100000` (CREATE OR REPLACE; posterior à `20261213100000` e `20261201130000`; não reaplicar as anteriores depois). `npm run build` + `wrangler deploy`. Vai no deploy único em lote com as demais frentes.
4. Pós-checagem: exportar um produto com serviços; conferir N linhas + valor por serviço + máscara.
5. #1 (editar gravando no banco) é frente SEGUINTE (spec própria), mesmo deploy único.
