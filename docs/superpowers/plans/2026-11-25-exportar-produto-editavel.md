# Exportar dados › Produto EDITÁVEL Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar uma aba NOVA "Visão Geral" (cópia funcional do "Exportar dados", porém SEM Baixar e COM editar+Salvar) onde o usuário corrige campos de produto (nome, preços, medidas, NCM, título, descrição, subcoleção, taxonomia) direto na grade e grava com um "Salvar" que manda só o tocado, com rev/P0409 por produto, respeitando as travas do servidor. "Exportar dados" fica INTOCADO (só-leitura + Baixar). Ver ⚠️ MUDANÇA DE RUMO na spec §1.

**Architecture:** 2 migrations + front. (1) a RPC de leitura `_exportar_produtos_core` passa a devolver, por linha do nível 1, chaves reservadas `_modelo_id`/`_rev`/`_origem`/`_integracao_estado` (que a grade usa para saber qual produto gravar e qual célula travar) + aceita `_offset` (paginação 50). (2) RPC NOVA `exportar_salvar_produtos(_itens jsonb)` DEFINER no idioma de `integracao_salvar` (loop por produto, FOR UPDATE, rev→P0409, UPDATE de lista fechada), com gate de página próprio e SEM ligar GUC (as travas de preço/Integração/categoria disparam sozinhas e recusam só o campo travado). Front: grade editável na `PreviaTabela` (molde da Lista tipo Excel de Tecidos), dropdowns de taxonomia, paginação, Salvar com relato parcial.

**Tech Stack:** Postgres (plpgsql DEFINER); React+TS, TanStack Query, shadcn, `MoneyInput`/`DateField`; Vitest (unit + integração txn revertida). Branch `feature/plan-tecido-a1`.

**Spec:** `docs/superpowers/specs/2026-11-25-exportar-produto-editavel-design.md` (aprovada, commit `3aa2abda`).

## Global Constraints

- **Branch:** `feature/plan-tecido-a1`. Cópia local `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (DDL só nela; `export DATABASE_URL=...54422...` antes de psql/npm test; NUNCA `/tmp/dburl.txt`).
- **Base do `_core`:** a migration viva mais recente que o define é `20261214100000_exportar_servico_linhas.sql` (md5 `cfc482d7...` ou marcador `'campos de FLUXO'`). As novas migrations (`20261215*`) são POSTERIORES a ela e à `20261201130000` (permissão). NÃO reaplicar anteriores depois.
- **Escrita só por RPC DEFINER** (UPDATE cru de `modelos` é barrado pelo S3d `trg_aaa_seg_pagina`). O wrapper resolve o tenant por `get_user_tenant_id()` (NUNCA recebe tenant/modelo_id de outra loja — IDOR); chama `_seg_exige_pagina('exportar_dados','criacao_planejamento','criacao_desenvolvimento')` (OU entre páginas; admins furam). `_core` recebe tenant por parâmetro → REVOKE dos 3 + pós-condição IDOR (padrão da `20261214100000`).
- **NÃO ligar GUC** (`app.custo_sistema`/`app.preco_comprado_sistema`) na RPC de escrita — para `fn_modelo_preco_venda_gate` e a trava de comprado derivado morderem.
- **Lista FECHADA de colunas editáveis** (grava só estas): `nome, preco_venda, preco_atacado, preco_anterior, peso_kg, ncm, titulo_pagina, descricao_produto, comprimento_cm, largura_cm, altura_cm, subcolecao, categoria_principal_id, subcategoria1_id, subcategoria2_id, colecao, colecao_id, linha_id`. `preco_venda` só grava direto quando `origem NOT IN ('revenda','importado')` (comprado = só-leitura na grade).
- **Travas disparam sozinhas (NÃO reimplementar, NÃO furar):** `fn_modelo_preco_venda_gate` (42501), `trg_zz_integracao_trava*` (42501 `integracao_travado: <campo>`), `trg_modelo_espelho_categoria` (P0001 `categoria_acessorio_com_pedido:`). A RPC captura EXCEPTION por item → `status:erro, motivo` (não aborta os outros).
- **Concorrência:** `rev IS DISTINCT FROM r.rev_base` → `RAISE 'conflito_versao: ...' USING ERRCODE='P0409'` (ASCII — PostgREST devolve 5xx se não-ASCII). Mensagens de erro de 5xx/P0409/P0002 **só ASCII**.
- **Teto 50** itens por chamada; 1 produto por item; salva só o tocado.
- **Reserved keys** (`_modelo_id` etc.) NÃO entram em `v_campos` → não viram coluna visível (o front filtra por `previa.colunas`).
- **Deploy:** banco ANTES do site; `vite build` antes do `wrangler`; no deploy ÚNICO com as outras frentes. `NOTIFY pgrst, 'reload schema'` no fim da migration de escrita.
- **Gates por task:** testes tocados + `npx tsc --noEmit` 0; migration aplicada 1× com `psql -v ON_ERROR_STOP=1 -f`; `git commit --only` (nunca `git add .`). editar=Sheet/novo=Dialog, `MoneyInput`/`DateField`, tokens, PT-BR.

## Review Focus

1. **Produto INTEGRADO** → célula travada esmaecida na grade; se mesmo assim enviado, a RPC recebe `integracao_travado` e marca o item `erro` com motivo (não aborta os outros). (Task 2 + Task 4.)
2. **Preço de COMPRADO** (revenda/importado) → só-leitura na grade; a RPC não grava `preco_venda` direto (o gate de comprado derivado morde se tentar). (Task 2 + Task 3.)
3. **rev velho** entre ler e salvar → P0409 por produto; a linha vira "conflito", o relato conta, os outros salvam. (Task 2 + Task 7.)
4. **Trocar categoria em comprado com pedido** → `categoria_acessorio_com_pedido`; pré-checar no front e a RPC recusa só esse item. (Task 5 + Task 2.)
5. **Multi-tenant** → `modelo_id` de outra loja no payload = "Produto não encontrado nesta loja" (não vaza nem grava). (Task 2.)

---

### Task 1: Leitura — `_modelo_id`/`_rev`/`_origem`/`_integracao_estado` no nível 1 + `_offset`

**Files:**
- Create: `supabase/migrations/20261215100000_exportar_linha_meta.sql`
- Create: `supabase/rollback/20261215100000_exportar_linha_meta_down.sql`
- Test: `tests/integration/exportar-editavel.test.ts`

**Interfaces:**
- Consumes: corpo vivo de `_exportar_produtos_core` (`20261214100000_exportar_servico_linhas.sql`); `integracao_produtos.estado`; wrapper `exportar_produtos`.
- Produces: `_core` acrescenta `_offset integer DEFAULT 0` à assinatura; nas linhas do nível 1, um `v_meta jsonb` com `{_modelo_id, _rev, _origem, _integracao_estado}` somado a `v_pai`/`v_lin` (nível 1 só); `OFFSET _offset` no `v_ids`. Wrapper `exportar_produtos` ganha `_offset`.

> O implementador COPIA o corpo vivo inteiro de `_exportar_produtos_core` (da `20261214100000`) e aplica mudanças cirúrgicas. ⚠️ Acrescentar `_offset` muda a assinatura → precisa também atualizar o wrapper `exportar_produtos` e os REVOKE/GRANT/pós-condição que citam a assinatura literal. Decisão: **mudar a assinatura do `_core` E do wrapper** (não criar sobrecarga, para não duplicar).

- [ ] **Step 1: Write the failing test**

```ts
// tests/integration/exportar-editavel.test.ts
import { describe, it, expect } from "vitest";
import { withTx, comoUsuario, um, USER_TESTE, ehBancoLocal } from "./db";

describe.skipIf(!ehBancoLocal())("exportar_produtos — meta por linha (nível 1)", () => {
  it("cada linha do nível 1 traz _modelo_id, _rev, _origem, _integracao_estado", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3, 0) as j",
        [["nome"], ["1"]]);
      const linhas = r.j.niveis?.["1"] ?? [];
      expect(linhas.length).toBeGreaterThan(0);
      for (const l of linhas) {
        expect(typeof l._modelo_id).toBe("string");
        expect(typeof l._rev).toBe("number");
        expect(["interno","revenda","importado"]).toContain(l._origem);
        expect(["nao_integravel","integravel","integrado"]).toContain(l._integracao_estado);
      }
      // as reservadas NÃO entram em colunas
      expect(r.j.colunas).not.toContain("_modelo_id");
    });
  });
  it("_offset pagina: offset 0 e offset 1 trazem produtos diferentes (recorte com 2+)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const p0 = await um<{ j: any }>(c, "select exportar_produtos(null,null,$1::text[],$2::text[],1,0) as j", [["nome"],["1"]]);
      const p1 = await um<{ j: any }>(c, "select exportar_produtos(null,null,$1::text[],$2::text[],1,1) as j", [["nome"],["1"]]);
      const id0 = p0.j.niveis["1"][0]?._modelo_id;
      const id1 = p1.j.niveis["1"][0]?._modelo_id;
      if (id0 && id1) expect(id0).not.toBe(id1);
    });
  });
});
```

- [ ] **Step 2: Ver falhar**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
npm test -- tests/integration/exportar-editavel.test.ts
```
Expected: FAIL — `exportar_produtos(...,integer,integer)` não existe (6 args hoje) e as linhas não têm `_modelo_id`.

- [ ] **Step 3: Escrever a migration**

Copiar o corpo de `_exportar_produtos_core` da `20261214100000` e:
- assinatura: `..., _limite integer, _offset integer DEFAULT 0)`.
- `v_ids`: após `LIMIT _limite` acrescentar `OFFSET coalesce(_offset, 0)`.
- No SELECT do `FOR r`, acrescentar: `LEFT JOIN public.integracao_produtos ip ON ip.modelo_id = m.id` e selecionar `coalesce(ip.estado,'nao_integravel') AS ie`.
- Após o FOREACH que fecha `v_pai` (antes do bloco de emissão nível 1), montar:
  `v_meta := jsonb_build_object('_modelo_id', (r.mo).id, '_rev', (r.mo).rev, '_origem', coalesce((r.mo).origem,'interno'), '_integracao_estado', r.ie);`
- No ramo do nível 1: somar `v_meta` tanto ao `v_lin` (ramo de serviço) quanto ao `v_pai` do ELSE antes de `v_l1 := v_l1 || ...`. NÃO somar a `v_l2`/`v_l3`.
- Declarar `v_meta jsonb;` no DECLARE.
- Wrapper `exportar_produtos`: acrescentar `_offset integer DEFAULT 0` e repassar ao `_core`.
- Guarda md5 (aceita `cfc482d7` OU marcador `'campos de FLUXO'`) + REVOKE/GRANT/pós-condição IDOR **para a NOVA assinatura** `(uuid,text,text,text[],text[],integer,integer)` e a wrapper `(text,text,text[],text[],integer,integer)`. `BEGIN; SET LOCAL lock_timeout='3s'; … COMMIT;`.
Rollback: CREATE OR REPLACE devolvendo o corpo da `20261214100000` (6 args) + DROP das sobrecargas de 7 args (`_core` e wrapper), se a abordagem mudar a assinatura — o `_down` recria as de 6 args.

- [ ] **Step 4: Aplicar + testar**

```bash
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54422/postgres"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/20261215100000_exportar_linha_meta.sql
npm test -- tests/integration/exportar-editavel.test.ts
```
Expected: PASS. Anotar o md5 novo do `_core`.

- [ ] **Step 5: Commit**

```bash
git add -- supabase/migrations/20261215100000_exportar_linha_meta.sql supabase/rollback/20261215100000_exportar_linha_meta_down.sql tests/integration/exportar-editavel.test.ts
git commit --only -m "feat(exportar): leitura traz _modelo_id/_rev/_origem/_integracao_estado + offset (task 1)" -- supabase/migrations/20261215100000_exportar_linha_meta.sql supabase/rollback/20261215100000_exportar_linha_meta_down.sql tests/integration/exportar-editavel.test.ts
```

---

### Task 2: Escrita — RPC `exportar_salvar_produtos`

**Files:**
- Create: `supabase/migrations/20261215110000_exportar_salvar_produtos.sql`
- Create: `supabase/rollback/20261215110000_exportar_salvar_produtos_down.sql`
- Test: `tests/integration/exportar-editavel.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `modelos` (rev/origem/colunas da lista fechada); `_seg_exige_pagina` (`20261101100000:183`); `get_user_tenant_id()`; os gatilhos de trava (disparam sozinhos). Molde: `integracao_salvar` (`20261007140000:459`).
- Produces: `exportar_salvar_produtos(_itens jsonb) RETURNS jsonb` DEFINER; retorna `jsonb_agg({modelo_id, status: 'salvo'|'conflito'|'erro', rev_novo?, motivo?})`.

- [ ] **Step 1: Write the failing test**

```ts
// append em tests/integration/exportar-editavel.test.ts
describe.skipIf(!ehBancoLocal())("exportar_salvar_produtos", () => {
  it("grava campo editável e avança o rev", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      // pega um modelo INTERNO não integrado da Loja Teste + seu rev
      const m = await um<{ id: string; rev: number }>(c,
        "select id, rev from modelos where tenant_id = (select tenant_id from users where id=$1) and coalesce(origem,'interno')='interno' and not exists (select 1 from integracao_produtos ip where ip.modelo_id=modelos.id and ip.estado in ('integravel','integrado')) limit 1", [USER_TESTE]);
      const itens = [{ modelo_id: m.id, rev: m.rev, campos: { ncm: "61091000" } }];
      const r = await um<{ j: any }>(c, "select exportar_salvar_produtos($1::jsonb) as j", [JSON.stringify(itens)]);
      expect(r.j[0].status).toBe("salvo");
      const depois = await um<{ ncm: string; rev: number }>(c, "select ncm, rev from modelos where id=$1", [m.id]);
      expect(depois.ncm).toBe("61091000");
      expect(depois.rev).toBeGreaterThan(m.rev);
    });
  });
  it("rev divergente → status conflito (não aborta os outros)", async () => {
    // envia rev errado p/ um; rev certo p/ outro → [conflito, salvo]
    // (implementador escreve com 2 ids semeados)
    expect(true).toBe(false); // placeholder — substituir por asserção real
  });
  it("modelo_id de OUTRA loja → status erro 'nao encontrado nesta loja' (não vaza)", async () => {
    expect(true).toBe(false); // placeholder
  });
  it("campo fora da lista fechada → rejeitado (campo desconhecido)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const m = await um<{ id: string; rev: number }>(c, "select id, rev from modelos where tenant_id=(select tenant_id from users where id=$1) limit 1", [USER_TESTE]);
      await expect(um(c, "select exportar_salvar_produtos($1::jsonb)", [JSON.stringify([{ modelo_id: m.id, rev: m.rev, campos: { lancado: true } }])]))
        .rejects.toThrow(/campo desconhecido|exportar_campo/i);
    });
  });
});
```
> ⚠️ Substituir os `expect(true)` por asserções reais com ids semeados (SAVEPOINT p/ modelo). Zero `expect(true)` no commit.

- [ ] **Step 2: Ver falhar** (`-t exportar_salvar_produtos`). Expected: função não existe.

- [ ] **Step 3: Implementar a RPC**

Esqueleto (idioma de `integracao_salvar`, adaptado):
```sql
CREATE OR REPLACE FUNCTION public.exportar_salvar_produtos(_itens jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  v_tenant uuid := get_user_tenant_id();
  v_itens jsonb := coalesce(_itens, '[]'::jsonb);
  v_chaves_ok text[] := ARRAY['nome','preco_venda','preco_atacado','preco_anterior','peso_kg','ncm','titulo_pagina',
     'descricao_produto','comprimento_cm','largura_cm','altura_cm','subcolecao','categoria_principal_id',
     'subcategoria1_id','subcategoria2_id','colecao','colecao_id','linha_id'];
  m public.modelos%ROWTYPE; r record; v_c jsonb; v_out jsonb := '[]'::jsonb; v_rev integer;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'exportar_sem_loja' USING ERRCODE='P0001'; END IF;
  PERFORM public._seg_exige_pagina('exportar_dados','criacao_planejamento','criacao_desenvolvimento');
  IF jsonb_typeof(v_itens) <> 'array' OR jsonb_array_length(v_itens) > 50 THEN
    RAISE EXCEPTION 'Envie no maximo 50 produtos por vez.' USING ERRCODE='P0001'; END IF;
  FOR r IN SELECT DISTINCT ON ((e.x->>'modelo_id')::uuid) (e.x->>'modelo_id')::uuid AS modelo_id,
             (e.x->>'rev')::numeric::integer AS rev_base, coalesce(e.x->'campos','{}'::jsonb) AS campos
           FROM jsonb_array_elements(v_itens) AS e(x) ORDER BY (e.x->>'modelo_id')::uuid LOOP
    v_c := r.campos;
    IF jsonb_typeof(v_c)<>'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(v_c) k(k) WHERE k.k <> ALL(v_chaves_ok)) THEN
      RAISE EXCEPTION 'exportar_campo_desconhecido' USING ERRCODE='P0001'; END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_object_keys(v_c)) THEN CONTINUE; END IF;
    BEGIN  -- captura por item (não aborta os outros)
      SELECT * INTO m FROM public.modelos x WHERE x.id = r.modelo_id AND x.tenant_id = v_tenant FOR UPDATE;
      IF NOT FOUND THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status','erro','motivo','nao_encontrado_nesta_loja'); CONTINUE; END IF;
      IF m.rev IS DISTINCT FROM r.rev_base THEN
        v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status','conflito'); CONTINUE; END IF;
      -- validações de valor (nome não-vazio; numéricos >=0) — como integracao_salvar
      UPDATE public.modelos SET
        nome = CASE WHEN v_c ? 'nome' THEN btrim(v_c->>'nome') ELSE nome END,
        ncm = CASE WHEN v_c ? 'ncm' THEN nullif(btrim(v_c->>'ncm'),'') ELSE ncm END,
        preco_venda = CASE WHEN v_c ? 'preco_venda' AND coalesce(m.origem,'interno') NOT IN ('revenda','importado')
                           THEN (v_c->>'preco_venda')::numeric ELSE preco_venda END,
        preco_atacado = CASE WHEN v_c ? 'preco_atacado' THEN (v_c->>'preco_atacado')::numeric ELSE preco_atacado END,
        preco_anterior = CASE WHEN v_c ? 'preco_anterior' THEN (v_c->>'preco_anterior')::numeric ELSE preco_anterior END,
        peso_kg = CASE WHEN v_c ? 'peso_kg' THEN (v_c->>'peso_kg')::numeric ELSE peso_kg END,
        comprimento_cm = CASE WHEN v_c ? 'comprimento_cm' THEN (v_c->>'comprimento_cm')::numeric ELSE comprimento_cm END,
        largura_cm = CASE WHEN v_c ? 'largura_cm' THEN (v_c->>'largura_cm')::numeric ELSE largura_cm END,
        altura_cm = CASE WHEN v_c ? 'altura_cm' THEN (v_c->>'altura_cm')::numeric ELSE altura_cm END,
        titulo_pagina = CASE WHEN v_c ? 'titulo_pagina' THEN nullif(btrim(v_c->>'titulo_pagina'),'') ELSE titulo_pagina END,
        descricao_produto = CASE WHEN v_c ? 'descricao_produto' THEN nullif(btrim(v_c->>'descricao_produto'),'') ELSE descricao_produto END,
        subcolecao = CASE WHEN v_c ? 'subcolecao' THEN nullif(btrim(v_c->>'subcolecao'),'') ELSE subcolecao END,
        categoria_principal_id = CASE WHEN v_c ? 'categoria_principal_id' THEN (v_c->>'categoria_principal_id')::uuid ELSE categoria_principal_id END,
        subcategoria1_id = CASE WHEN v_c ? 'subcategoria1_id' THEN nullif(v_c->>'subcategoria1_id','')::uuid ELSE subcategoria1_id END,
        subcategoria2_id = CASE WHEN v_c ? 'subcategoria2_id' THEN nullif(v_c->>'subcategoria2_id','')::uuid ELSE subcategoria2_id END,
        colecao = CASE WHEN v_c ? 'colecao' THEN nullif(btrim(v_c->>'colecao'),'') ELSE colecao END,
        colecao_id = CASE WHEN v_c ? 'colecao_id' THEN nullif(v_c->>'colecao_id','')::uuid ELSE colecao_id END,
        linha_id = CASE WHEN v_c ? 'linha_id' THEN nullif(v_c->>'linha_id','')::uuid ELSE linha_id END
      WHERE id = r.modelo_id;
      SELECT rev INTO v_rev FROM public.modelos WHERE id = r.modelo_id;
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status','salvo','rev_novo', v_rev);
    EXCEPTION WHEN OTHERS THEN
      -- trava (integracao_travado/preco/categoria) ou validação → erro por item, ASCII
      v_out := v_out || jsonb_build_object('modelo_id', r.modelo_id, 'status','erro','motivo', left(SQLERRM, 200));
    END;
  END LOOP;
  RETURN v_out;
END $fn$;
REVOKE EXECUTE ON FUNCTION public.exportar_salvar_produtos(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.exportar_salvar_produtos(jsonb) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
```
⚠️ **Cuidado com a captura EXCEPTION + P0409:** o P0409 por `rev` é tratado ANTES (CONTINUE), não dentro do EXCEPTION. O EXCEPTION pega só as travas do servidor (integracao_travado/preço/categoria/validação). ⚠️ Rever se capturar `OTHERS` esconde erro de sistema — restringir se possível (mas o pedido é "servidor recusa como rede" → por item é aceitável; documentar). Validações de valor (nome não-vazio, numérico ≥0, faixa) antes do UPDATE, como `integracao_salvar:573-611`.
Rollback: `DROP FUNCTION public.exportar_salvar_produtos(jsonb);`.

- [ ] **Step 4: Aplicar + testar** (migration + `npm test -- tests/integration/exportar-editavel.test.ts`). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): RPC exportar_salvar_produtos (loop rev/P0409, lista fechada, travas) (task 2)" -- supabase/migrations/20261215110000_exportar_salvar_produtos.sql supabase/rollback/20261215110000_exportar_salvar_produtos_down.sql tests/integration/exportar-editavel.test.ts
```

---

### Task 3: Front — catálogo de colunas editáveis

**Files:**
- Create: `src/lib/exportar/colunas-editaveis.ts`
- Test: `tests/unit/exportar-colunas-editaveis.test.ts`

**Interfaces:**
- Consumes: `CAMPOS_EXPORT` (`src/lib/integracao/campos-export.ts`). Molde: `src/lib/tecido-grade/colunas.ts`.
- Produces: `type EscopoExport = "produto"|"variante"|"servico"|"derivado"`; `type EditavelExport = { key: string; escopo: EscopoExport; editavel: boolean; entrada: "texto"|"money"|"dropdown" }`; `const EDITAVEL_BY_KEY: Map<string, EditavelExport>`; `function ehEditavel(key: string, origem: string, integracaoEstado: string, podeEditarPrecoVarejo: boolean, podeEditarPrecoAtacado: boolean): boolean`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/exportar-colunas-editaveis.test.ts
import { describe, it, expect } from "vitest";
import { EDITAVEL_BY_KEY, ehEditavel } from "@/lib/exportar/colunas-editaveis";

describe("colunas editáveis do Exportar", () => {
  it("campos de produto são editáveis; derivados/variante/serviço não", () => {
    expect(EDITAVEL_BY_KEY.get("nome")!.editavel).toBe(true);
    expect(EDITAVEL_BY_KEY.get("ncm")!.editavel).toBe(true);
    expect(EDITAVEL_BY_KEY.get("cor_base")!.escopo).toBe("variante");
    expect(EDITAVEL_BY_KEY.get("servico_nome")!.escopo).toBe("servico");
    expect(EDITAVEL_BY_KEY.get("custo_previsto")!.editavel).toBe(false);
    expect(EDITAVEL_BY_KEY.get("status_kanban")!.editavel).toBe(false);
  });
  it("preço de comprado (revenda/importado) não é editável", () => {
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("preco_venda", "revenda", "nao_integravel", true, true)).toBe(false);
  });
  it("produto integrado trava os campos; sem permissão de preço trava preço", () => {
    expect(ehEditavel("nome", "interno", "integrado", true, true)).toBe(false);
    expect(ehEditavel("preco_venda", "interno", "nao_integravel", false, true)).toBe(false);
    expect(ehEditavel("preco_atacado", "interno", "nao_integravel", true, false)).toBe(false);
  });
});
```

- [ ] **Step 2: Ver falhar** (módulo não existe).

- [ ] **Step 3: Implementar** `colunas-editaveis.ts`: mapa das chaves de `CAMPOS_EXPORT` por escopo/editável/entrada (produto-nível-1 editável; taxonomia = `entrada:"dropdown"`; preços = `"money"`; demais texto; variante/serviço/derivado = `editavel:false`). `ehEditavel(key,...)`: começa do `EDITAVEL_BY_KEY`, e aplica: `preco_venda` → false se origem comprado; `preco_venda`/`preco_anterior` → false se `!podeEditarPrecoVarejo`; `preco_atacado` → false se `!podeEditarPrecoAtacado`; qualquer campo → false se `integracaoEstado in ('integravel','integrado')` (simplificação: trava tudo quando integrado; o servidor refina por campo).

- [ ] **Step 4: Ver passar + tsc.** Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): catálogo de colunas editáveis + ehEditavel (task 3)" -- src/lib/exportar/colunas-editaveis.ts tests/unit/exportar-colunas-editaveis.test.ts
```

---

### Task 4: Front — edição inline na PreviaTabela (3 estados de célula)

**Files:**
- Modify: `src/components/exportar/PreviaTabela.tsx`
- Modify: `src/components/exportar/ExportarDados.tsx` (passar callbacks de edição + estado "sujas")
- Test: `tests/unit/exportar-previa-editar.test.ts`

**Interfaces:**
- Consumes: `ehEditavel`/`EDITAVEL_BY_KEY` (Task 3); cada linha tem `_modelo_id`/`_rev`/`_origem`/`_integracao_estado` (Task 1). `MoneyInput`, `DateField`.
- Produces: `PreviaTabela` recebe `editavel: boolean`, `onEditarCelula(modeloId, key, valor)`, `sujas: Map<string, Record<string,unknown>>`; célula vira: editável (input/MoneyInput), só-leitura (texto), travada (esmaecida + `title` com motivo). Estado de "linhas sujas" em `ExportarDados.tsx` (Map por `_modelo_id`).

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/exportar-previa-editar.test.ts (happy-dom + react-dom/client)
// render PreviaTabela com 1 linha editável e 1 travada:
//  (a) célula editável mostra input; digitar chama onEditarCelula(modeloId, "ncm", "123");
//  (b) célula travada (integracao_estado=integrado) mostra texto esmaecido + title com motivo, sem input;
//  (c) célula de preco_venda com origem=revenda = só-leitura.
// Asserções reais; sem expect(true). O drag/sticky já é coberto pelo teste da PreviaTabela existente.
```

- [ ] **Step 2: Ver falhar.**

- [ ] **Step 3: Implementar.** Na `<td>` (PreviaTabela.tsx:171-188): se `!editavel` → render atual (só texto). Se `editavel`: computar `podeEditar = ehEditavel(k, l._origem, l._integracao_estado, podeVar, podeAta)` e `editCol = EDITAVEL_BY_KEY.get(k)`. Se `editCol?.editavel && podeEditar` → `<input>`/`<MoneyInput>` (dropdown vem na Task 5) ligado a `onEditarCelula(l._modelo_id, k, valor)`; senão → texto com classe esmaecida (`text-muted-foreground opacity-60`) e `title` = motivo (integrado/comprado/sem permissão). `ExportarDados.tsx`: estado `sujas` (Map `_modelo_id` → campos tocados), `onEditarCelula` atualiza.

- [ ] **Step 4: Ver passar + tsc + build.**

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(exportar): edição inline na prévia (célula editável/leitura/travada) (task 4)" -- src/components/exportar/PreviaTabela.tsx src/components/exportar/ExportarDados.tsx tests/unit/exportar-previa-editar.test.ts
```

---

### Task 5: Front — dropdowns de taxonomia + pré-checagem categoria

**Files:**
- Create: `src/components/exportar/TaxonomiaDropdowns.tsx`
- Modify: `src/components/exportar/PreviaTabela.tsx` (usar dropdown nas células de taxonomia)
- Test: `tests/unit/exportar-taxonomia.test.ts`

**Interfaces:**
- Consumes: `buscarOpcoesColecao` (`src/lib/opcoes-colecao.ts`); queries LOCAIS de categoria/subcategoria/linha (não há select shared — criar queries com `supabase.from("categorias_produto")`/`subcategorias1_produto`/`linhas` filtrando por tenant, queryKeys próprias); `conferirCategoriaAcessorioPedido` (`src/lib/categoria-card-produto.ts:129`).
- Produces: componentes de dropdown por campo de taxonomia (categoria/sub1/sub2/coleção/linha) que gravam o id via `onEditarCelula`; ao trocar categoria, chamar `conferirCategoriaAcessorioPedido` e avisar se bloqueado (não grava o id que bloquearia).

- [ ] **Step 1..5:** Teste: o dropdown de categoria lista as categorias da loja; selecionar grava `categoria_principal_id`; trocar categoria que cruza Acessórios↔outro com pedido mostra aviso e não marca. (Asserções reais com mock de supabase.) Implementar as queries locais + os `<Select>` do shadcn + a pré-checagem. Commit `git commit --only -- src/components/exportar/TaxonomiaDropdowns.tsx src/components/exportar/PreviaTabela.tsx tests/unit/exportar-taxonomia.test.ts`.

> Esta task precisa de leitura do projeto para as queries de categoria/linha (não há select shared). O executor cria as queries locais no padrão TanStack Query do projeto.

---

### Task 6: Front — paginação de 50

**Files:**
- Modify: `src/components/exportar/ExportarDados.tsx`
- Modify: `src/components/exportar/drivers/produto.tsx` (chamarExportar passa `_offset`)
- Modify: `src/components/exportar/drivers/tipos.ts` (contrato `chamarRpc` aceita offset)
- Test: `tests/unit/exportar-paginacao.test.ts`

**Interfaces:**
- Consumes: `exportar_produtos(..., _offset)` (Task 1); `previa.total`.
- Produces: `LIMITE_PREVIA = 50`; estado `pagina` (0-based); `_offset = pagina*50`; navegação "◀ Página N de M ▶" (M = `ceil(total/50)`); a queryKey inclui a página.

- [ ] **Step 1..5:** Teste: função pura `totalPaginas(total, porPagina)` e `offsetDaPagina(pagina, porPagina)`; render mostra "Página 1 de N" e o botão avança a página (muda o offset). Implementar. Commit.

---

### Task 7: Front — MODO (`exportar` vs `visao-geral`) + Salvar + relato parcial + P0409 por linha

> ⚠️ MUDANÇA DE RUMO (ver spec §1): "Exportar dados" NÃO vira editável. A edição mora na aba NOVA "Visão Geral" (Task 7b).
> `ExportarDados` ganha um prop `modo`. Modo `exportar` = como hoje (Baixar + `editavel={false}`). Modo `visao-geral` =
> SEM Baixar, `editavel` ligado (só tipo produto) + botão Salvar. **Esta task REVERTE** o `editavel={tipo === "produto"}`
> fixo que a Task 4 pôs em `ExportarDados.tsx`: passa a `editavel={modo === "visao-geral" && tipo === "produto"}`.

**Files:**
- Create: `src/lib/exportar/salvar-produtos.ts`
- Modify: `src/components/exportar/ExportarDados.tsx` (prop `modo`; Baixar só no modo exportar; Salvar só no modo visao-geral; `editavel` depende do modo)
- Test: `tests/unit/exportar-salvar-produtos.test.ts`
- Test: `tests/unit/exportar-modo.test.tsx` (render: modo exportar mostra Baixar e NÃO edita; modo visao-geral esconde Baixar, mostra Salvar e edita o tipo produto)

**Interfaces:**
- Consumes: `exportar_salvar_produtos` (Task 2); `sujas` (Task 4); molde `src/lib/tecido-grade/salvar.ts` (`textoResultadoSalvar`, classificação conflito/erro).
- Produces: `ExportarDados({ modo = "exportar" }: { modo?: "exportar" | "visao-geral" })`; `montarItens(sujas, linhasPorId): {modelo_id, rev, campos}[]`; `salvarProdutos(itens): Promise<{salvos, conflito, erro, porLinha}>` (chama a RPC, lê o `status` por item); `textoResultadoExport(r)` ("N salvos, N com conflito, N com erro"). Botão "Salvar" (só `modo === "visao-geral"`, visível só com `sujas.size>0`); após salvar, re-lê a prévia (rev novo) e limpa as sujas salvas; conflito/erro ficam marcados na linha. O botão "Baixar" só aparece com `modo === "exportar"`.

- [ ] **Step 1: prop `modo`.** Em `ExportarDados.tsx`: assinatura `export function ExportarDados({ modo = "exportar" }: { modo?: "exportar" | "visao-geral" } = {})`. `editavel={modo === "visao-geral" && tipo === "produto"}` (REVERTE o fixo da T4). Baixar envolto em `{modo === "exportar" && (…)}`. `ExportarDadosPage` segue chamando `<ExportarDados />` (default exportar).
- [ ] **Step 2: Salvar (lib pura + botão).** `montarItens`/`salvarProdutos`/`textoResultadoExport` em `src/lib/exportar/salvar-produtos.ts`; botão "Salvar" só no modo visao-geral, visível com `sujas.size>0`, chama `exportar_salvar_produtos`, mostra o relato, re-lê a prévia e limpa as sujas salvas.
- [ ] **Step 3: Testes** (asserções reais, zero expect(true)): `montarItens` só dos tocados; `textoResultadoExport` 2 salvos+1 conflito; mock da RPC `[{status:salvo},{status:conflito}]`; render modo exportar (Baixar presente, sem input) vs visao-geral (Salvar presente, Baixar ausente, input no tipo produto).
- [ ] **Step 4: Gates** `npm test -- tests/unit/exportar-salvar-produtos.test.ts tests/unit/exportar-modo.test.tsx tests/unit/exportar-previa-editar.test.ts` + `npx tsc --noEmit` + `npm run build`.
- [ ] **Step 5: Commit.**

---

### Task 7b: Aba NOVA "Visão Geral" (permissão + nav + rota + página)

> A aba nova reusa `ExportarDados` no `modo="visao-geral"`. É mudança de nav/rota/permissão — pequena e mecânica.

**Files:**
- Modify: `src/lib/permissions-catalog.ts` (novo `ModuleDef` `visao_geral` entre `expedicao` e `financeiro`)
- Modify: `src/lib/nav.ts` (`MODULE_META.visao_geral` = título "Visão Geral" + ícone; NÃO adicionar em `PAGE_URLS` → link direto)
- Create: `src/routes/_authenticated/visao-geral.tsx` (espelha `exportar-dados.tsx`, `RequirePermission page="visao_geral"`)
- Create: `src/components/exportar/VisaoGeralPage.tsx` (irmã da `ExportarDadosPage`: breadcrumb/título "Visão Geral" + `<ExportarDados modo="visao-geral" />`)

**Interfaces:**
- Consumes: `ExportarDados` com `modo="visao-geral"` (Task 7); padrão de `ModuleDef`/`PageDef` do `permissions-catalog.ts`; `RequirePermission`.
- Produces: módulo `visao_geral` no catálogo (página única `{ key: "visao_geral", label: "Visão Geral", modes: ["full"] }`, `basePath: "/visao-geral"`), POSICIONADO no array `PAGES_CATALOG` entre o bloco `expedicao` e o `financeiro`; a key entra sozinha em `ALL_PAGE_KEYS`. **NÃO** adicionar a `MODULOS_SEM_BYPASS_ADMIN` (bypass normal de admin). Rota `/visao-geral` (routeTree regenera no dev/build pelo plugin tanstackStart). Página `VisaoGeralPage`.

- [ ] **Step 1: Catálogo.** Inserir o `ModuleDef` `visao_geral` no `PAGES_CATALOG` ENTRE o objeto `expedicao` e o `financeiro` (preserva a ordem da sidebar → item nasce entre os dois no grupo Operação). `MODULE_META.visao_geral` em `nav.ts` (ícone p.ex. `LayoutGrid`/`Table`). Sem entrada em `PAGE_URLS`/`PAGE_ICONS` (link direto).
- [ ] **Step 2: Rota + página.** `src/routes/_authenticated/visao-geral.tsx` (copiar `exportar-dados.tsx`, trocar `exportar_dados`→`visao_geral` e `ExportarDadosPage`→`VisaoGeralPage`). `VisaoGeralPage` copiando `ExportarDadosPage` com breadcrumb `[{label:"Sistema"},{label:"Visão Geral"}]`, título "Visão Geral", `<ExportarDados modo="visao-geral" />`.
- [ ] **Step 3: Gates.** `npx tsc --noEmit` (0; confirma que o routeTree regenerou e a rota tipou) + `npm run build`. Subir o dev e conferir o item na sidebar entre Expedição e Financeiro (QA manual na prévia 5190).
- [ ] **Step 4: Commit.**

---

### Task 8: Verificação de ponta a ponta

**Files:**
- Test: `tests/integration/exportar-editavel.test.ts` (cenários de trava)

- [ ] **Step 1:** Integração (cópia local): (a) produto INTEGRADO → `exportar_salvar_produtos` retorna `status:erro` com motivo `integracao_travado` para aquele item, outros salvam; (b) trocar categoria de comprado com pedido → `status:erro` `categoria_acessorio_com_pedido`; (c) usuário SEM permissão de preço → gravar `preco_venda` retorna `erro` (gate). Semear os casos; asserções reais.
- [ ] **Step 2 (modo/regressão):** confirmar por teste que o modo `exportar` NÃO edita e mantém Baixar (regressão de "Exportar dados" intocado) e que o modo `visao-geral` edita + Salvar, sem Baixar (já coberto por `exportar-modo.test.tsx` da Task 7 — rodar aqui junto). A aba "Visão Geral" exige a permissão `visao_geral` (separada de `exportar_dados`).
- [ ] **Step 3:** Gates: `npm test -- tests/integration/exportar-editavel.test.ts tests/unit/exportar-colunas-editaveis.test.ts tests/unit/exportar-previa-editar.test.ts tests/unit/exportar-salvar-produtos.test.ts tests/unit/exportar-modo.test.tsx` + `npx tsc --noEmit` + `npm run build`.
- [ ] **Step 4:** Commit.

---

## Deploy (deploy único em lote)

1. Whole-branch review (Opus). Resolver achados.
2. Prévia 5190: **(a) "Exportar dados" INTOCADO** — prévia só-leitura + Baixar, como hoje (regressão). **(b) nova aba "Visão Geral"** (entre Expedição e Financeiro) — editar nome/preço/ncm/categoria em produtos (tipo Produto), salvar, ver relato "N salvos/N conflito"; célula travada esmaecida (produto integrado); sem permissão de preço → preço só-leitura; paginação de 50; produto de outra loja não aparece; SEM botão Baixar.
3. Roteiro no PAINEL. Banco ANTES do site: aplicar `20261215100000` (leitura+offset; muda assinatura do wrapper — site velho + banco novo: o front antigo chama `exportar_produtos` com 5 args, que deixa de existir → **banco e site vão JUNTOS no deploy**; ⚠️ conferir que a assinatura de 6 args continua funcionando OU que a mudança é compatível) → `20261215110000` (RPC de escrita). Depois build + wrangler. No deploy ÚNICO com as outras frentes. Posteriores à `20261214100000`/`20261201130000`.
4. Pós-checagem: editar e salvar um produto real; conferir rev avançou e trava respeitada.
5. Anotar: renomear a migration untracked `20261213100000_carga_subcategorias_tecido_averara.sql` (timestamp duplicado).
