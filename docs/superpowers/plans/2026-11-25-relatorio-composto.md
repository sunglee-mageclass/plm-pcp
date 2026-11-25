# Relatório COMPOSTO (documento com N blocos) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Evoluir a aba "Relatórios" do Dashboard de UM cruzamento por vez para um DOCUMENTO com N blocos reordenáveis (cada bloco = um cruzamento completo), com filtros globais do documento + override por bloco, geração sob demanda, impressão/download do documento inteiro, salvar/abrir o documento e migração dos salvos antigos.

**Architecture:** Front puro sobre o motor existente — cada bloco gera por 1 chamada a `relatorio_executar` (N chamadas sequenciais), e o documento concatena as seções (impressão) e as abas XLSX (download) dos blocos. O banco muda MÍNIMO: só a validação interna de `_relatorio_salvar_core` passa a aceitar o envelope `{v,titulo,periodo,filtros,blocos[]}` (a assinatura `_config jsonb` NÃO muda), + backfill único que converte os salvos antigos em documento de 1 bloco. Motor de execução (`relatorio_executar`/`_relatorio_executar_core`) e as outras 6 RPCs de salvos ficam INTOCADOS.

**Tech Stack:** Vite + React + TypeScript, TanStack Query, Supabase (Postgres/RLS), zod, `@dnd-kit` (reordenar), XLSX (`xlsx`), recharts (via `PBar`/`RelatorioPrint`). Vitest (unit + integração txn revertida). Branch `feature/plan-tecido-a1`.

**Spec:** `docs/superpowers/specs/2026-11-25-relatorio-composto-design.md` (aprovada pelo dono, commit `1bb7b324`). O plano argumenta a partir dela; executores leem os dois.

## Global Constraints

Valores copiados verbatim da spec e das regras do projeto (CLAUDE.md / memórias). Todo task herda implicitamente esta seção.

- **Branch:** `feature/plan-tecido-a1`. Cópia local do banco: `postgresql://postgres:postgres@127.0.0.1:54422/postgres` (Docker PG17.6; DDL de teste SÓ nela, NUNCA em produção).
- **Teto de blocos:** `MAX_BLOCOS = 20` (front e banco).
- **Título do documento:** 1..120 caracteres (front e banco).
- **Dois níveis de versão:** o documento tem `v: 1`; cada `config` de bloco mantém o seu `v: 1` da 1ª entrega, intacto.
- **Motor por bloco:** `relatorio_executar(_config)` é chamado 1× por bloco (teto 2.000 linhas + timeout 8s PRÓPRIOS por chamada). NÃO alterar o motor nem `_relatorio_executar_core`.
- **Assinatura SQL fixa:** `relatorio_salvar(_id uuid, _nome text, _descricao text, _config jsonb, _compartilhado boolean)` e `_relatorio_salvar_core(_tenant, _user, _id, _nome, _descricao, _config jsonb, _compartilhado)` NÃO mudam de assinatura (a migration `20261125110000` tem guarda de `pg_get_function_identity_arguments` EXATO — mudar a assinatura faz a nova migration conflitar). Só a validação INTERNA do core aprende o envelope.
- **RAISE 5xx só ASCII:** toda mensagem de `RAISE … USING ERRCODE` que o PostgREST devolve como 5xx (P0409, P0002) tem de ser só ASCII (sem acento/—/…). P0001 (400) e 42501 (403) não sofrem disso, mas mantemos ASCII no prefixo por consistência (`relatorio_documento_invalido: <campo>`, `relatorio_blocos_demais`). Regex no Postgres: fronteira de palavra é `\y`, não `\b`.
- **Banco ANTES do site**; **`vite build`/`npm run build` ANTES do `wrangler deploy`** quando o código mudou (lição do 43º: "No updated asset files to upload" = build velho). Deploy EM LOTE com o fix da ordenação já commitado em `a410ba59`.
- **Migration destrutiva** (o backfill faz UPDATE em `relatorios_salvos`): envolver em `BEGIN; … COMMIT;`, idempotente (guards), backup `_bkp_relatorio_documento_backfill`.
- **Gates por task:** `npx tsc --noEmit` (o `vite build` NÃO roda tsc) + `npm test -- <arquivo>` dos testes tocados. Lint só nos arquivos tocados (débito pré-existente ~9k).
- **UI:** editar = Sheet, novo = Dialog (regra dura). Cor de gráfico só via `src/lib/chart-colors.ts`/tokens `--chart-*`. Datas `<DateField>`, dinheiro `<MoneyInput>`. Respostas/painel em PT-BR.
- **Mensagens de erro:** PT-BR via `mensagemErro(e, fallback)` / `src/lib/erro-mensagem.ts`; `validarDocumento` devolve `erro` já em PT-BR (como `validarConfig`).

## Review Focus

Inputs/modos de falha que a spec implica mas que nenhum teste de task exercita por padrão — os cinco mais prováveis de morder, com o teste pinado no task dono.

1. **Documento com 20 blocos no limite de bytes do `_config`** — o teto SQL atual é `length(_config::text) > 20000` (Task 6 sobe para 220.000). Teste de integração em Task 6: salvar documento de 20 blocos cheios NÃO estoura; 21 blocos → `relatorio_blocos_demais`.
2. **Bloco com `herdaFiltros=true` cujo próprio `config.filtros/periodo` tem lixo** — `configEfetiva` deve IGNORAR o filtro/período do bloco e usar o do documento (Task 2 testa: bloco herdeiro com filtros próprios diferentes → resultado efetivo usa os do documento).
3. **Salvo antigo (1 `ConfigRelatorio`) aberto pela tela nova** — `migrarParaDocumento` deve embrulhar em documento de 1 bloco sem perder nada; e o backfill SQL (Task 6) idempotente só toca os antigos (sem `blocos`). Teste em Task 2 (migrar config antiga) + Task 6 (backfill converte e re-rodar é no-op).
4. **Download CSV de documento com 2+ blocos** — CSV é mono-aba; a UI deve cair para XLSX com 2+ blocos e só oferecer CSV em documento de 1 bloco/1 nível. Teste em Task 4 (`abasDoDocumento`: 2 blocos → só XLSX; nomes de aba ≤31 chars e únicos).
5. **Reordenar blocos muda a ordem em TUDO** — prévia, impressão (seções) e download (abas) seguem a ordem de `documento.blocos`. Teste em Task 3 (`secoesDoDocumento` concatena na ordem) e Task 7 (reordenar via ↑↓ reflete no array; o teste de arrastar fica no QA manual).

---

### Task 1: Modelo do documento — tipos + `DOCUMENTO_PADRAO` + `MAX_BLOCOS`

**Files:**
- Create: `src/lib/relatorio/documento.ts`
- Test: `tests/unit/relatorio-documento.test.ts`

**Interfaces:**
- Consumes: `ConfigRelatorio`, `Filtros`, `Periodo`, `CONFIG_PADRAO` de `@/lib/relatorio/config`.
- Produces: `type DocumentoRelatorio = { v: 1; titulo: string; periodo: Periodo; filtros: Filtros; blocos: BlocoRelatorio[] }`; `type BlocoRelatorio = { id: string; titulo?: string; herdaFiltros: boolean; config: ConfigRelatorio }`; `const MAX_BLOCOS = 20`; `const DOCUMENTO_PADRAO: DocumentoRelatorio`; `function novoBloco(config?: ConfigRelatorio): BlocoRelatorio`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/relatorio-documento.test.ts
import { describe, it, expect } from "vitest";
import { DOCUMENTO_PADRAO, MAX_BLOCOS, novoBloco } from "@/lib/relatorio/documento";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";

describe("DocumentoRelatorio — modelo", () => {
  it("MAX_BLOCOS é 20", () => {
    expect(MAX_BLOCOS).toBe(20);
  });
  it("DOCUMENTO_PADRAO tem 1 bloco herdeiro com CONFIG_PADRAO", () => {
    const d = DOCUMENTO_PADRAO;
    expect(d.v).toBe(1);
    expect(d.blocos).toHaveLength(1);
    expect(d.blocos[0].herdaFiltros).toBe(true);
    expect(d.blocos[0].config.eixos).toEqual(CONFIG_PADRAO.eixos);
  });
  it("DOCUMENTO_PADRAO é imutável (cópia funda por chamada de novoBloco)", () => {
    const b1 = novoBloco();
    const b2 = novoBloco();
    expect(b1.id).not.toBe(b2.id);
    b1.config.eixos.push("linha");
    expect(b2.config.eixos).toEqual(CONFIG_PADRAO.eixos);
  });
  it("novoBloco aceita uma config e a clona", () => {
    const cfg = { ...CONFIG_PADRAO, eixos: ["categoria", "linha"] as any };
    const b = novoBloco(cfg);
    expect(b.config.eixos).toEqual(["categoria", "linha"]);
    cfg.eixos.push("grupo" as any);
    expect(b.config.eixos).toEqual(["categoria", "linha"]); // não compartilha referência
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-documento.test.ts`
Expected: FAIL com "Cannot find module '@/lib/relatorio/documento'".

- [ ] **Step 3: Write minimal implementation**

```ts
// src/lib/relatorio/documento.ts
import { CONFIG_PADRAO, type ConfigRelatorio, type Filtros, type Periodo } from "@/lib/relatorio/config";

export const MAX_BLOCOS = 20;

export type BlocoRelatorio = {
  id: string;
  titulo?: string;
  herdaFiltros: boolean;
  config: ConfigRelatorio;
};

export type DocumentoRelatorio = {
  v: 1;
  titulo: string;
  periodo: Periodo;
  filtros: Filtros;
  blocos: BlocoRelatorio[];
};

/** id estável por bloco (não precisa ser uuid do banco; só único no documento em memória). */
function gerarId(): string {
  return `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function novoBloco(config?: ConfigRelatorio): BlocoRelatorio {
  return {
    id: gerarId(),
    herdaFiltros: true,
    config: structuredClone(config ?? CONFIG_PADRAO),
  };
}

export const DOCUMENTO_PADRAO: DocumentoRelatorio = {
  v: 1,
  titulo: "",
  periodo: structuredClone(CONFIG_PADRAO.periodo),
  filtros: {},
  blocos: [novoBloco()],
};
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-documento.test.ts && npx tsc --noEmit`
Expected: PASS; tsc 0 erros.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): modelo DocumentoRelatorio + DOCUMENTO_PADRAO (2a entrega task 1)" -- src/lib/relatorio/documento.ts tests/unit/relatorio-documento.test.ts
```

---

### Task 2: `validarDocumento` + `configEfetiva` + `migrarParaDocumento`

**Files:**
- Modify: `src/lib/relatorio/documento.ts`
- Test: `tests/unit/relatorio-documento.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `validarConfig` de `@/lib/relatorio/config` (retorna `{ok:true,config}|{ok:false,erro}`); `normalizarConfig` de `@/lib/relatorio/gates` (⚠️ NÃO está em config.ts). `MAX_BLOCOS`, `DocumentoRelatorio`, `BlocoRelatorio`, `novoBloco` da Task 1.
- Produces: `function validarDocumento(raw: unknown): { ok: true; doc: DocumentoRelatorio } | { ok: false; erro: string }`; `function configEfetiva(doc: DocumentoRelatorio, bloco: BlocoRelatorio): ConfigRelatorio`; `function migrarParaDocumento(raw: unknown): { ok: true; doc: DocumentoRelatorio } | { ok: false; erro: string }`.

- [ ] **Step 1: Write the failing test**

```ts
// append em tests/unit/relatorio-documento.test.ts
import { validarDocumento, configEfetiva, migrarParaDocumento } from "@/lib/relatorio/documento";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";

const cfgOk = () => structuredClone(CONFIG_PADRAO);
const docOk = () => ({
  v: 1, titulo: "Meu doc",
  periodo: { base: "mes_ano_card" },
  filtros: { linhas: ["x"] },
  blocos: [{ id: "a", herdaFiltros: true, config: cfgOk() }],
});

describe("validarDocumento", () => {
  it("aceita documento válido", () => {
    const r = validarDocumento(docOk());
    expect(r.ok).toBe(true);
  });
  it("recusa titulo vazio e >120", () => {
    expect(validarDocumento({ ...docOk(), titulo: "" }).ok).toBe(false);
    expect(validarDocumento({ ...docOk(), titulo: "a".repeat(121) }).ok).toBe(false);
  });
  it("recusa 0 blocos e >20 blocos", () => {
    expect(validarDocumento({ ...docOk(), blocos: [] }).ok).toBe(false);
    const muitos = Array.from({ length: 21 }, (_, i) => ({ id: `b${i}`, herdaFiltros: true, config: cfgOk() }));
    expect(validarDocumento({ ...docOk(), blocos: muitos }).ok).toBe(false);
  });
  it("recusa ids de bloco repetidos", () => {
    const r = validarDocumento({ ...docOk(), blocos: [
      { id: "x", herdaFiltros: true, config: cfgOk() },
      { id: "x", herdaFiltros: false, config: cfgOk() },
    ]});
    expect(r.ok).toBe(false);
  });
  it("recusa bloco com config inválida (reusa validarConfig)", () => {
    const r = validarDocumento({ ...docOk(), blocos: [
      { id: "x", herdaFiltros: true, config: { ...cfgOk(), medidas: [] } },
    ]});
    expect(r.ok).toBe(false);
  });
});

describe("configEfetiva", () => {
  it("herda periodo/filtros do documento quando herdaFiltros=true", () => {
    const doc = { v: 1 as const, titulo: "d", periodo: { base: "data_lancamento" as const }, filtros: { grupos: ["G"] },
      blocos: [{ id: "a", herdaFiltros: true, config: { ...cfgOk(), periodo: { base: "created_at" as const }, filtros: { linhas: ["L"] } } }] };
    const eff = configEfetiva(doc, doc.blocos[0]);
    expect(eff.periodo).toEqual({ base: "data_lancamento" });
    expect(eff.filtros).toEqual({ grupos: ["G"] });
  });
  it("usa os próprios quando herdaFiltros=false", () => {
    const doc = { v: 1 as const, titulo: "d", periodo: { base: "data_lancamento" as const }, filtros: { grupos: ["G"] },
      blocos: [{ id: "a", herdaFiltros: false, config: { ...cfgOk(), periodo: { base: "created_at" as const }, filtros: { linhas: ["L"] } } }] };
    const eff = configEfetiva(doc, doc.blocos[0]);
    expect(eff.periodo).toEqual({ base: "created_at" });
    expect(eff.filtros).toEqual({ linhas: ["L"] });
  });
});

describe("migrarParaDocumento", () => {
  it("embrulha uma ConfigRelatorio antiga em documento de 1 bloco", () => {
    const r = migrarParaDocumento(cfgOk());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doc.blocos).toHaveLength(1);
      expect(r.doc.blocos[0].herdaFiltros).toBe(true);
      expect(r.doc.periodo).toEqual(CONFIG_PADRAO.periodo);
    }
  });
  it("aceita um documento já no formato novo", () => {
    const r = migrarParaDocumento(docOk());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.doc.titulo).toBe("Meu doc");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-documento.test.ts`
Expected: FAIL com "validarDocumento is not a function" (ou import undefined).

- [ ] **Step 3: Write minimal implementation**

```ts
// append em src/lib/relatorio/documento.ts
import { validarConfig, type ConfigRelatorio } from "@/lib/relatorio/config";
import { normalizarConfig } from "@/lib/relatorio/gates";

function ehDocumento(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && Array.isArray((raw as { blocos?: unknown }).blocos);
}

export function validarDocumento(raw: unknown):
  { ok: true; doc: DocumentoRelatorio } | { ok: false; erro: string } {
  if (!ehDocumento(raw)) return { ok: false, erro: "documento: formato inválido" };
  const o = raw as Record<string, unknown>;
  if (o.v !== 1) return { ok: false, erro: "documento.v: versão inválida" };
  const titulo = typeof o.titulo === "string" ? o.titulo.trim() : "";
  if (titulo.length < 1 || titulo.length > 120) return { ok: false, erro: "documento.titulo: 1 a 120 caracteres" };
  const blocos = o.blocos as unknown[];
  if (blocos.length < 1 || blocos.length > MAX_BLOCOS) return { ok: false, erro: `documento.blocos: 1 a ${MAX_BLOCOS}` };
  const ids = new Set<string>();
  const validos: BlocoRelatorio[] = [];
  for (let i = 0; i < blocos.length; i++) {
    const b = blocos[i] as Record<string, unknown>;
    if (typeof b?.id !== "string" || b.id === "") return { ok: false, erro: `documento.blocos[${i}].id: inválido` };
    if (ids.has(b.id)) return { ok: false, erro: `documento.blocos[${i}].id: repetido` };
    ids.add(b.id);
    if (typeof b.herdaFiltros !== "boolean") return { ok: false, erro: `documento.blocos[${i}].herdaFiltros: inválido` };
    const v = validarConfig(b.config);
    if (!v.ok) return { ok: false, erro: `documento.blocos[${i}].config.${v.erro}` };
    validos.push({ id: b.id, titulo: typeof b.titulo === "string" ? b.titulo : undefined, herdaFiltros: b.herdaFiltros, config: v.config });
  }
  // periodo/filtros do documento: validados por um bloco "casca" (reusa validarConfig).
  const casca = validarConfig({ ...validos[0].config, periodo: o.periodo, filtros: o.filtros });
  if (!casca.ok) return { ok: false, erro: `documento.${casca.erro}` };
  return { ok: true, doc: { v: 1, titulo, periodo: casca.config.periodo, filtros: casca.config.filtros, blocos: validos } };
}

export function configEfetiva(doc: DocumentoRelatorio, bloco: BlocoRelatorio): ConfigRelatorio {
  const base = bloco.herdaFiltros
    ? { ...bloco.config, periodo: doc.periodo, filtros: doc.filtros }
    : bloco.config;
  return normalizarConfig(structuredClone(base));
}

export function migrarParaDocumento(raw: unknown):
  { ok: true; doc: DocumentoRelatorio } | { ok: false; erro: string } {
  if (ehDocumento(raw)) return validarDocumento(raw);
  const v = validarConfig(raw);
  if (!v.ok) return { ok: false, erro: v.erro };
  return {
    ok: true,
    doc: {
      v: 1,
      titulo: "Relatório",
      periodo: structuredClone(v.config.periodo),
      filtros: structuredClone(v.config.filtros),
      blocos: [{ ...novoBloco(v.config), herdaFiltros: true }],
    },
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-documento.test.ts && npx tsc --noEmit`
Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): validarDocumento/configEfetiva/migrarParaDocumento (task 2)" -- src/lib/relatorio/documento.ts tests/unit/relatorio-documento.test.ts
```

---

### Task 3: `compor.ts` — `secoesDoDocumento` (impressão na ordem dos blocos)

**Files:**
- Create: `src/lib/relatorio/compor.ts`
- Test: `tests/unit/relatorio-compor.test.ts`

**Interfaces:**
- Consumes: `tabelaImpressao`, `serieImpressao`, `avisosRelatorio`, `resumoFiltros` de `@/lib/relatorio/exportar`; `formatarMedida` de `@/lib/relatorio/formatar`; `MEDIDA_BY_KEY` de `@/lib/relatorio/catalogo`; `RelSecao`, `RelKpi` de `@/components/shared/RelatorioPrint`; `ResultadoGerado` de `@/lib/relatorio/resultado`; `DocumentoRelatorio`, `BlocoRelatorio` da Task 1.
- Produces: `type ResultadosPorBloco = Map<string, ResultadoGerado>`; `function secoesDoDocumento(doc: DocumentoRelatorio, resultados: ResultadosPorBloco, renderGrafico: (r: ResultadoGerado) => import("react").ReactNode): RelSecao[]`. Observação: o render do gráfico (`<PBar/>`) exige React/JSX; `secoesDoDocumento` recebe um CALLBACK `renderGrafico` para ficar pura/testável sem JSX (o teste passa um stub).

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/relatorio-compor.test.ts
import { describe, it, expect } from "vitest";
import { secoesDoDocumento } from "@/lib/relatorio/compor";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";

function resultadoFake(rotulo: string): ResultadoGerado {
  return {
    config: structuredClone(CONFIG_PADRAO),
    dados: {
      colunas: [{ key: "categoria", rotulo: "Categoria", tipo: "texto", papel: "eixo" },
                { key: "n_produtos", rotulo: "Nº de produtos", tipo: "inteiro", papel: "medida" }],
      linhas: [
        { nivel: 0, chaves: [], rotulos: [], m: { n_produtos: 10 } },
        { nivel: 1, chaves: [rotulo], rotulos: [rotulo], m: { n_produtos: 10 } },
      ] as any,
      total_base: 10, truncado: false, avisos: [], gerado_em: "2026-11-25T00:00:00Z",
    },
  };
}

describe("secoesDoDocumento", () => {
  const doc = {
    v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {},
    blocos: [
      { id: "a", titulo: "Primeiro", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      { id: "b", titulo: "Segundo", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    ],
  };
  const resultados = new Map([["a", resultadoFake("A")], ["b", resultadoFake("B")]]);

  it("concatena seções na ORDEM dos blocos, cada bloco começa por uma seção-título", () => {
    const secoes = secoesDoDocumento(doc, resultados, () => null);
    // a 1ª seção de cada bloco carrega o título do bloco
    const titulos = secoes.filter((s) => s.titulo === "Primeiro" || s.titulo === "Segundo").map((s) => s.titulo);
    expect(titulos).toEqual(["Primeiro", "Segundo"]); // ordem = a do array
  });
  it("pula bloco sem resultado gerado (não quebra)", () => {
    const parcial = new Map([["a", resultadoFake("A")]]);
    const secoes = secoesDoDocumento(doc, parcial, () => null);
    expect(secoes.some((s) => s.titulo === "Primeiro")).toBe(true);
    expect(secoes.some((s) => s.titulo === "Segundo")).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-compor.test.ts`
Expected: FAIL com "Cannot find module '@/lib/relatorio/compor'".

- [ ] **Step 3: Write minimal implementation**

```ts
// src/lib/relatorio/compor.ts
import type { ReactNode } from "react";
import { avisosRelatorio, resumoFiltros, tabelaImpressao } from "@/lib/relatorio/exportar";
import { formatarMedida } from "@/lib/relatorio/formatar";
import { MEDIDA_BY_KEY } from "@/lib/relatorio/catalogo";
import type { RelSecao, RelKpi } from "@/components/shared/RelatorioPrint";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";
import type { DocumentoRelatorio } from "@/lib/relatorio/documento";

export type ResultadosPorBloco = Map<string, ResultadoGerado>;

const LINHAS_POR_SECAO = 38;

function kpisDoBloco(r: ResultadoGerado): RelKpi[] {
  const total = r.dados.linhas.find((l) => l.chaves.length === 0);
  if (!total) return [];
  return r.config.medidas.map((k) => ({
    label: MEDIDA_BY_KEY[k]?.rotulo ?? k,
    valor: formatarMedida(k, total.m[k]),
  }));
}

/** renderGrafico vem de fora para manter este módulo sem JSX (testável). */
export function secoesDoDocumento(
  doc: DocumentoRelatorio,
  resultados: ResultadosPorBloco,
  renderGrafico: (r: ResultadoGerado) => ReactNode,
): RelSecao[] {
  const out: RelSecao[] = [];
  doc.blocos.forEach((bloco, i) => {
    const r = resultados.get(bloco.id);
    if (!r) return; // bloco ainda não gerado → não entra na impressão
    const tituloBloco = bloco.titulo?.trim() || `Bloco ${i + 1}`;
    const avisos = avisosRelatorio(r);
    const descricao = [resumoFiltros(r.config), ...avisos.map((a) => `Aviso: ${a}`)].filter(Boolean).join(" · ");
    // Seção-título do bloco: carrega o gráfico + KPIs do bloco.
    const kpis = kpisDoBloco(r);
    out.push({
      titulo: tituloBloco,
      descricao: descricao || undefined,
      grafico: renderGrafico(r),
      // KPIs do bloco viram linhas simples de rótulo→valor na própria seção-título.
      colunas: kpis.length ? [{ key: "k", label: "Indicador" }, { key: "v", label: "Valor", align: "right" }] : undefined,
      linhas: kpis.length ? kpis.map((kpi) => ({ k: kpi.label, v: kpi.valor })) : undefined,
    });
    // Seções da tabela em árvore, fatiadas.
    const tab = tabelaImpressao(r);
    for (let off = 0; off < tab.linhas.length; off += LINHAS_POR_SECAO) {
      const fatia = tab.linhas.slice(off, off + LINHAS_POR_SECAO);
      out.push({
        titulo: off === 0 ? `${tituloBloco} — tabela` : `${tituloBloco} — tabela (continuação)`,
        colunas: tab.colunas.map((c) => ({ key: c.key, label: c.label, align: c.align })),
        linhas: fatia.map((l) => Object.fromEntries(Object.entries(l.cel).map(([k, v]) => [k, l.negrito ? `**${v}**` : v]))),
        zebra: true,
      });
    }
  });
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-compor.test.ts && npx tsc --noEmit`
Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): compor.ts secoesDoDocumento (impressão por bloco na ordem) (task 3)" -- src/lib/relatorio/compor.ts tests/unit/relatorio-compor.test.ts
```

---

### Task 4: `compor.ts` — `abasDoDocumento` (XLSX multi-aba) + `podeCsv`

**Files:**
- Modify: `src/lib/relatorio/compor.ts`
- Test: `tests/unit/relatorio-compor.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: `planoExport`, `matrizAba`, `type AbaExport`, `type PlanoExport` de `@/lib/relatorio/exportar`. `DocumentoRelatorio`, `ResultadosPorBloco` (Task 3).
- Produces: `type AbaDocumento = { nome: string; matriz: (string | number)[][] }`; `function abasDoDocumento(doc: DocumentoRelatorio, resultados: ResultadosPorBloco): AbaDocumento[]`; `function podeCsv(doc: DocumentoRelatorio, resultados: ResultadosPorBloco): boolean`. Regra: nome de aba XLSX ≤ 31 chars e único (prefixo `B{n} ` + truncamento + sufixo numérico em colisão). `matrizAba` é chamada com `plano.rotulos`/`plano.keysValidas` DAQUELE bloco (não há Map/Set global).

- [ ] **Step 1: Write the failing test**

```ts
// append em tests/unit/relatorio-compor.test.ts
import { abasDoDocumento, podeCsv } from "@/lib/relatorio/compor";

describe("abasDoDocumento", () => {
  const doc = {
    v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {},
    blocos: [
      { id: "a", titulo: "Mix por categoria", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      { id: "b", titulo: "Cores por coleção", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    ],
  };
  const resultados = new Map([["a", resultadoFake("A")], ["b", resultadoFake("B")]]);

  it("gera abas na ordem dos blocos, nomes ≤31 chars e únicos", () => {
    const abas = abasDoDocumento(doc, resultados);
    expect(abas.length).toBeGreaterThanOrEqual(2);
    const nomes = abas.map((x) => x.nome);
    expect(nomes.every((n) => n.length <= 31)).toBe(true);
    expect(new Set(nomes).size).toBe(nomes.length); // todos únicos
    // prefixo por bloco preserva a ordem
    expect(nomes[0].startsWith("B1")).toBe(true);
  });
  it("cada aba tem matriz com cabeçalho (1+ linhas)", () => {
    const abas = abasDoDocumento(doc, resultados);
    expect(abas[0].matriz.length).toBeGreaterThanOrEqual(1);
  });
});

describe("podeCsv", () => {
  it("documento de 2+ blocos NÃO permite CSV", () => {
    const doc2 = { v: 1 as const, titulo: "d", periodo: { base: "mes_ano_card" as const }, filtros: {},
      blocos: [
        { id: "a", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
        { id: "b", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
      ] };
    const r = new Map([["a", resultadoFake("A")], ["b", resultadoFake("B")]]);
    expect(podeCsv(doc2, r)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-compor.test.ts`
Expected: FAIL com "abasDoDocumento is not a function".

- [ ] **Step 3: Write minimal implementation**

```ts
// append em src/lib/relatorio/compor.ts
import { planoExport, matrizAba } from "@/lib/relatorio/exportar";

export type AbaDocumento = { nome: string; matriz: (string | number)[][] };

function nomeAbaSeguro(bruto: string, usados: Set<string>): string {
  // XLSX: máx 31 chars, sem : \ / ? * [ ]
  let base = bruto.replace(/[:\\/?*[\]]/g, " ").slice(0, 31).trim() || "Aba";
  let nome = base;
  let n = 2;
  while (usados.has(nome)) {
    const sufixo = ` ${n}`;
    nome = base.slice(0, 31 - sufixo.length) + sufixo;
    n++;
  }
  usados.add(nome);
  return nome;
}

export function abasDoDocumento(doc: DocumentoRelatorio, resultados: ResultadosPorBloco): AbaDocumento[] {
  const out: AbaDocumento[] = [];
  const usados = new Set<string>();
  doc.blocos.forEach((bloco, i) => {
    const r = resultados.get(bloco.id);
    if (!r) return;
    const plano = planoExport(r);
    const rotulo = bloco.titulo?.trim() || `Bloco ${i + 1}`;
    for (const aba of plano.abas) {
      const nome = nomeAbaSeguro(`B${i + 1} ${rotulo} ${aba.nome}`, usados);
      out.push({ nome, matriz: matrizAba(aba, plano.rotulos, plano.keysValidas) });
    }
  });
  return out;
}

/** CSV é mono-aba: só documento com 1 bloco e 1 aba de plano (sem subtotais). */
export function podeCsv(doc: DocumentoRelatorio, resultados: ResultadosPorBloco): boolean {
  if (doc.blocos.length !== 1) return false;
  const r = resultados.get(doc.blocos[0].id);
  if (!r) return false;
  return planoExport(r).formato === "csv";
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-compor.test.ts && npx tsc --noEmit`
Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): compor.ts abasDoDocumento (XLSX multi-aba) + podeCsv (task 4)" -- src/lib/relatorio/compor.ts tests/unit/relatorio-compor.test.ts
```

---

### Task 5: Banco — validação do envelope em `_relatorio_salvar_core` (migration)

**Files:**
- Create: `supabase/migrations/20261125130000_relatorio_documento.sql`
- Create: `supabase/rollback/20261125130000_relatorio_documento_down.sql`
- Test: `tests/integration/relatorio-documento.test.ts`

**Interfaces:**
- Consumes: `_relatorio_catalogo()` (catálogo vivo); a assinatura FIXA `_relatorio_salvar_core(_tenant uuid, _user uuid, _id uuid, _nome text, _descricao text, _config jsonb, _compartilhado boolean)` (NÃO muda).
- Produces: `_relatorio_salvar_core` passa a: detectar envelope (`_config ? 'blocos'`), subir o teto de bytes para 220.000, validar `titulo`/`periodo`/`filtros`/`blocos[]` (1..20, ids únicos, cada bloco pela MESMA whitelist de hoje). Mantém o caminho antigo (config sem `blocos`) funcionando (retrocompat até o backfill da Task 6 rodar). Erros ASCII: `relatorio_documento_invalido: <campo>`, `relatorio_blocos_demais`.

⚠️ Aplicar/rodar SOMENTE na cópia local (54422). Gerar a migration por CREATE OR REPLACE do `_relatorio_salvar_core` vivo (copiar o corpo atual de `supabase/migrations/20261125110000_relatorios_salvos.sql:140-258` e inserir o ramo do envelope ANTES da whitelist atual). Extrair a validação de 1 config num sub-trecho reusável dentro da função (loop sobre `blocos`).

- [ ] **Step 1: Write the failing test**

```ts
// tests/integration/relatorio-documento.test.ts
import { describe, it, expect } from "vitest";
import { comConexao, comoUsuario } from "./db"; // helpers padrão (txn revertida + set_config jwt)

// Documento válido mínimo (1 bloco com CONFIG_PADRAO).
const docValido = (nBlocos = 1) => ({
  v: 1, titulo: "Doc de teste", periodo: { base: "mes_ano_card" }, filtros: {},
  blocos: Array.from({ length: nBlocos }, (_, i) => ({
    id: `b${i}`, herdaFiltros: true,
    config: { v: 1, eixos: ["categoria"], medidas: ["n_produtos"], filtros: {}, periodo: { base: "mes_ano_card" }, grafico: { tipo: "barras" }, opcoes: { subtotais: true } },
  })),
});

describe("relatorio_salvar aceita envelope de documento", () => {
  it("salva documento de 20 blocos (no limite) e recusa 21", async () => {
    await comoUsuario(async (sql, ctx) => {
      const id = await sql`select relatorio_salvar(null, ${"Doc 20"}, null, ${JSON.stringify(docValido(20))}::jsonb, false)`;
      expect(id[0].relatorio_salvar).toBeTruthy();
      await expect(
        sql`select relatorio_salvar(null, ${"Doc 21"}, null, ${JSON.stringify(docValido(21))}::jsonb, false)`
      ).rejects.toThrow(/relatorio_blocos_demais/);
    });
  });
  it("recusa bloco com chave de eixo fora do catálogo (ASCII)", async () => {
    await comoUsuario(async (sql) => {
      const d = docValido(1);
      d.blocos[0].config.eixos = ["NAO_EXISTE"] as any;
      await expect(
        sql`select relatorio_salvar(null, ${"Doc ruim"}, null, ${JSON.stringify(d)}::jsonb, false)`
      ).rejects.toThrow(/relatorio_documento_invalido|relatorio_config_invalida/);
    });
  });
  it("recusa titulo >120", async () => {
    await comoUsuario(async (sql) => {
      const d = docValido(1); d.titulo = "x".repeat(121);
      await expect(
        sql`select relatorio_salvar(null, ${"ignorado"}, null, ${JSON.stringify(d)}::jsonb, false)`
      ).rejects.toThrow(/relatorio_documento_invalido/);
    });
  });
  it("relatorio_abrir devolve o envelope salvo", async () => {
    await comoUsuario(async (sql) => {
      const r = await sql`select relatorio_salvar(null, ${"Doc ok"}, null, ${JSON.stringify(docValido(2))}::jsonb, false)`;
      const id = r[0].relatorio_salvar;
      const aberto = await sql`select relatorio_abrir(${id}) as doc`;
      const cfg = aberto[0].doc.config;
      expect(Array.isArray(cfg.blocos)).toBe(true);
      expect(cfg.blocos.length).toBe(2);
    });
  });
});
```

> Executor: ajuste os nomes dos helpers (`comConexao`/`comoUsuario`) ao que `tests/integration/db.ts` já expõe — o padrão do projeto é `BEGIN; SET LOCAL request.jwt.claims …; … ; ROLLBACK;`. NÃO rode DDL/`\i` dentro da txn de teste; a migration é aplicada ANTES, uma vez, na cópia local.

- [ ] **Step 2: Aplicar a migration na CÓPIA LOCAL e rodar o teste para ver passar**

```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp"
psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/20261125130000_relatorio_documento.sql
npm test -- tests/integration/relatorio-documento.test.ts
```
Expected ANTES de escrever a migration: o teste FALHA (o core atual recusa `blocos` por whitelist top-level). Depois de aplicar: PASS.

- [ ] **Step 3: Escrever a migration (CREATE OR REPLACE do core com o ramo do envelope)**

Estrutura obrigatória do arquivo:

```sql
-- supabase/migrations/20261125130000_relatorio_documento.sql
BEGIN;
SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public._relatorio_salvar_core(
  _tenant uuid, _user uuid, _id uuid, _nome text, _descricao text, _config jsonb, _compartilhado boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_cat jsonb;
  v_bloco jsonb;
  v_cfg jsonb;
  v_i int := 0;
  -- (demais DECLAREs copiados do corpo vivo: v_nome, v_desc, v_comp, v_n, v_novo, v_j…)
BEGIN
  -- [copiar verbatim de 20261125110000:L142-163 a validação de loja/nome/descricao/compartilhado]

  -- ENVELOPE DE DOCUMENTO: detecta `blocos`.
  IF _config IS NOT NULL AND jsonb_typeof(_config) = 'object' AND _config ? 'blocos' THEN
    IF length(_config::text) > 220000 THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: tamanho' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(_config) k WHERE k NOT IN ('v','titulo','periodo','filtros','blocos')) THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: chave_desconhecida' USING ERRCODE = 'P0001';
    END IF;
    IF _config -> 'v' IS DISTINCT FROM '1'::jsonb THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: v' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_typeof(_config -> 'titulo') <> 'string'
       OR char_length(_config ->> 'titulo') < 1 OR char_length(_config ->> 'titulo') > 120 THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: titulo' USING ERRCODE = 'P0001';
    END IF;
    -- periodo/filtros do documento (mesma whitelist do bloco)
    IF _config -> 'periodo' IS NOT NULL
       AND (jsonb_typeof(_config -> 'periodo') <> 'object'
            OR EXISTS (SELECT 1 FROM jsonb_object_keys(_config -> 'periodo') k WHERE k NOT IN ('base','de','ate'))) THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: periodo' USING ERRCODE = 'P0001';
    END IF;
    v_cat := public._relatorio_catalogo();
    IF _config -> 'filtros' IS NOT NULL
       AND (jsonb_typeof(_config -> 'filtros') <> 'object'
            OR EXISTS (SELECT 1 FROM jsonb_object_keys(_config -> 'filtros') k
                        WHERE k = 'periodo' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(v_cat -> 'filtros') f WHERE f = k))) THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: filtros' USING ERRCODE = 'P0001';
    END IF;
    -- blocos
    IF jsonb_typeof(_config -> 'blocos') <> 'array'
       OR jsonb_array_length(_config -> 'blocos') < 1 THEN
      RAISE EXCEPTION 'relatorio_documento_invalido: blocos' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_array_length(_config -> 'blocos') > 20 THEN
      RAISE EXCEPTION 'relatorio_blocos_demais' USING ERRCODE = 'P0001';
    END IF;
    FOR v_bloco IN SELECT * FROM jsonb_array_elements(_config -> 'blocos') LOOP
      v_i := v_i + 1;
      IF jsonb_typeof(v_bloco -> 'id') <> 'string' OR jsonb_typeof(v_bloco -> 'herdaFiltros') <> 'boolean' THEN
        RAISE EXCEPTION 'relatorio_documento_invalido: bloco_meta' USING ERRCODE = 'P0001';
      END IF;
      v_cfg := v_bloco -> 'config';
      -- [copiar verbatim de 20261125110000:L168-208 a validação de 1 config,
      --  trocando `_config` por `v_cfg` e `v_cat` já carregado; mensagem:
      --  RAISE 'relatorio_documento_invalido: bloco' em vez de 'relatorio_config_invalida: <campo>'
      --  OU manter 'relatorio_config_invalida' — ambas ASCII; o teste aceita as duas.]
    END LOOP;
  ELSE
    -- CAMINHO ANTIGO (config sem blocos): bloco de validação de 20261125110000:L164-208 verbatim.
  END IF;

  -- [copiar verbatim de 20261125110000:L210-fim: teto por usuário, INSERT/UPDATE, RETURN]
END;
$fn$;

-- NÃO mexer em grants (o core já tem REVOKE dos 3 + GRANT service_role da 110000).
COMMIT;
```

O `_down` devolve o core de validação de 1 config (texto da 110000 verbatim):

```sql
-- supabase/rollback/20261125130000_relatorio_documento_down.sql
BEGIN;
-- CREATE OR REPLACE FUNCTION public._relatorio_salvar_core(...) — corpo EXATO de 20261125110000.
-- (O backfill da Task 6 NÃO se desfaz sozinho — documentado; backup preservado.)
COMMIT;
```

- [ ] **Step 4: Rodar o teste de integração + conferir o diff da função**

```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp"
npm test -- tests/integration/relatorio-documento.test.ts
psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -c "select pg_get_functiondef('public._relatorio_salvar_core(uuid,uuid,uuid,text,text,jsonb,boolean)'::regprocedure);" | head -40
```
Expected: PASS; o diff mostra o ramo do envelope + o caminho antigo preservado.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): _relatorio_salvar_core valida envelope de documento (task 5)" -- supabase/migrations/20261125130000_relatorio_documento.sql supabase/rollback/20261125130000_relatorio_documento_down.sql tests/integration/relatorio-documento.test.ts
```

---

### Task 6: Banco — backfill único dos salvos antigos → documento de 1 bloco

**Files:**
- Modify: `supabase/migrations/20261125130000_relatorio_documento.sql` (acrescenta o backfill no MESMO arquivo, depois do CREATE OR REPLACE, dentro do mesmo `BEGIN; … COMMIT;`)
- Modify: `supabase/rollback/20261125130000_relatorio_documento_down.sql` (documenta que o backfill não reverte; backup fica)
- Test: `tests/integration/relatorio-documento.test.ts` (acrescenta describe)

**Interfaces:**
- Consumes: tabela `relatorios_salvos(config jsonb, nome, tenant_id, …)`.
- Produces: UPDATE idempotente que converte toda linha cujo `config` ainda é 1 `ConfigRelatorio` (ausência de `blocos`) em `{v:1, titulo:<nome truncado a 120>, periodo:<config.periodo ?? {base:'mes_ano_card'}>, filtros:<config.filtros ?? {}>, blocos:[{id:gen_random_uuid()::text, herdaFiltros:true, config:<antigo>}]}`. Backup `_bkp_relatorio_documento_backfill` (RLS sem policy + REVOKE ALL). Detecta pela ausência de `blocos` → re-rodar é no-op.

- [ ] **Step 1: Write the failing test**

```ts
// append em tests/integration/relatorio-documento.test.ts
describe("backfill documento (idempotente)", () => {
  it("salvo antigo (1 config) vira documento de 1 bloco ao reaplicar o backfill", async () => {
    await comoUsuario(async (sql, ctx) => {
      // 1) semeia um salvo no formato ANTIGO direto na tabela (simula pré-backfill)
      const cfgAntiga = { v: 1, eixos: ["categoria"], medidas: ["n_produtos"], filtros: {}, periodo: { base: "mes_ano_card" }, grafico: { tipo: "barras" }, opcoes: {} };
      const ins = await sql`insert into relatorios_salvos (tenant_id, user_id, nome, config, compartilhado)
        values (${ctx.tenant}, ${ctx.user}, ${"Antigo"}, ${JSON.stringify(cfgAntiga)}::jsonb, false) returning id`;
      const id = ins[0].id;
      // 2) roda o backfill (função auxiliar criada pela migration; ver Step 3)
      await sql`select _relatorio_documento_backfill()`;
      const linha = await sql`select config from relatorios_salvos where id = ${id}`;
      expect(Array.isArray(linha[0].config.blocos)).toBe(true);
      expect(linha[0].config.blocos.length).toBe(1);
      expect(linha[0].config.titulo).toBe("Antigo");
      // 3) re-rodar é no-op (já tem blocos)
      const antes = linha[0].config;
      await sql`select _relatorio_documento_backfill()`;
      const depois = await sql`select config from relatorios_salvos where id = ${id}`;
      expect(depois[0].config).toEqual(antes);
    });
  });
});
```

- [ ] **Step 2: Ver falhar (função de backfill não existe)**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/integration/relatorio-documento.test.ts -t backfill`
Expected: FAIL com "function _relatorio_documento_backfill() does not exist".

- [ ] **Step 3: Escrever o backfill na migration**

```sql
-- acrescentar em 20261125130000_relatorio_documento.sql, dentro do MESMO BEGIN/COMMIT,
-- depois do CREATE OR REPLACE do core:

-- backup único (idempotente: cria vazia; preenche só o que converter)
CREATE TABLE IF NOT EXISTS public._bkp_relatorio_documento_backfill (
  id uuid PRIMARY KEY, config_antes jsonb NOT NULL, convertido_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public._bkp_relatorio_documento_backfill ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public._bkp_relatorio_documento_backfill FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._relatorio_documento_backfill() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $bf$
DECLARE v_n int := 0;
BEGIN
  WITH antigos AS (
    SELECT id, nome, config FROM public.relatorios_salvos
     WHERE jsonb_typeof(config) = 'object' AND NOT (config ? 'blocos')
     FOR UPDATE
  ), bkp AS (
    INSERT INTO public._bkp_relatorio_documento_backfill (id, config_antes)
    SELECT id, config FROM antigos
    ON CONFLICT (id) DO NOTHING
  )
  UPDATE public.relatorios_salvos s SET config = jsonb_build_object(
    'v', 1,
    'titulo', left(coalesce(nullif(btrim(a.nome), ''), 'Relatorio'), 120),
    'periodo', coalesce(a.config -> 'periodo', jsonb_build_object('base', 'mes_ano_card')),
    'filtros', coalesce(a.config -> 'filtros', '{}'::jsonb),
    'blocos', jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid()::text, 'herdaFiltros', true, 'config', a.config))
  )
  FROM antigos a WHERE s.id = a.id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$bf$;
REVOKE ALL ON FUNCTION public._relatorio_documento_backfill() FROM PUBLIC, anon, authenticated;

-- roda o backfill na aplicação (idempotente)
SELECT public._relatorio_documento_backfill();
```

- [ ] **Step 4: Reaplicar a migration na cópia + rodar o teste**

```bash
cd "/Users/sunglee/PLM + Criação/plm-pcp"
psql "postgresql://postgres:postgres@127.0.0.1:54422/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/20261125130000_relatorio_documento.sql
npm test -- tests/integration/relatorio-documento.test.ts
```
Expected: PASS (todos os describes).

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): backfill salvos antigos -> documento de 1 bloco (task 6)" -- supabase/migrations/20261125130000_relatorio_documento.sql supabase/rollback/20261125130000_relatorio_documento_down.sql tests/integration/relatorio-documento.test.ts
```

---

### Task 7: `BlocosDoDocumento.tsx` — lista reordenável (arrastar + ↑↓)

**Files:**
- Create: `src/components/dashboard/relatorio/BlocosDoDocumento.tsx`
- Test: `tests/unit/blocos-do-documento.test.tsx`

**Interfaces:**
- Consumes: `@dnd-kit/core` (`DndContext`, `closestCenter`, `PointerSensor`, `useSensor`, `useSensors`, `DragEndEvent`), `@dnd-kit/sortable` (`SortableContext`, `arrayMove`, `useSortable`, `verticalListSortingStrategy`), `@dnd-kit/utilities` (`CSS`) — MESMO padrão de `src/components/admin/SortableListCard.tsx`. `DocumentoRelatorio`, `BlocoRelatorio` da Task 1; `DIM_BY_KEY`/`MEDIDA_BY_KEY` de `@/lib/relatorio/catalogo`.
- Produces: `function BlocosDoDocumento(props: { documento: DocumentoRelatorio; resultados: Map<string, unknown>; desatualizados: Set<string>; onReordenar: (blocos: BlocoRelatorio[]) => void; onEditar: (id: string) => void; onDuplicar: (id: string) => void; onRemover: (id: string) => void; onRenomear: (id: string, titulo: string) => void }): JSX.Element`. Cada item: título editável, resumo (eixos × medidas), selo "desatualizado" quando `desatualizados.has(bloco.id)`, ações editar/duplicar/remover, handle de arraste (`GripVertical`) + botões ↑↓ (acessibilidade/mobile). A ORDEM de `documento.blocos` manda em tudo.

- [ ] **Step 1: Write the failing test**

```tsx
// tests/unit/blocos-do-documento.test.tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { BlocosDoDocumento } from "@/components/dashboard/relatorio/BlocosDoDocumento";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";

const doc = {
  v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {},
  blocos: [
    { id: "a", titulo: "Primeiro", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
    { id: "b", titulo: "Segundo", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) },
  ],
};

describe("BlocosDoDocumento", () => {
  it("renderiza os blocos na ordem e mostra selo desatualizado", () => {
    render(<BlocosDoDocumento documento={doc} resultados={new Map()} desatualizados={new Set(["b"])}
      onReordenar={() => {}} onEditar={() => {}} onDuplicar={() => {}} onRemover={() => {}} onRenomear={() => {}} />);
    expect(screen.getByText("Primeiro")).toBeTruthy();
    expect(screen.getByText("Segundo")).toBeTruthy();
    expect(screen.getByText(/desatualizado/i)).toBeTruthy();
  });
  it("seta ↓ no 1º bloco chama onReordenar com a ordem trocada", () => {
    const onReordenar = vi.fn();
    render(<BlocosDoDocumento documento={doc} resultados={new Map()} desatualizados={new Set()}
      onReordenar={onReordenar} onEditar={() => {}} onDuplicar={() => {}} onRemover={() => {}} onRenomear={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /mover.*baixo.*Primeiro/i }));
    expect(onReordenar).toHaveBeenCalledWith([doc.blocos[1], doc.blocos[0]]);
  });
  it("Remover chama onRemover com o id do bloco", () => {
    const onRemover = vi.fn();
    render(<BlocosDoDocumento documento={doc} resultados={new Map()} desatualizados={new Set()}
      onReordenar={() => {}} onEditar={() => {}} onDuplicar={() => {}} onRemover={onRemover} onRenomear={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /remover.*Primeiro/i }));
    expect(onRemover).toHaveBeenCalledWith("a");
  });
});
```

- [ ] **Step 2: Ver falhar**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/blocos-do-documento.test.tsx`
Expected: FAIL com "Cannot find module '.../BlocosDoDocumento'".

- [ ] **Step 3: Implementar (padrão dnd-kit do `SortableListCard`, item = objeto com id próprio)**

Pontos obrigatórios (copiar o padrão de `src/components/admin/SortableListCard.tsx:4-18,56-67,116-187`):
- `useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))`.
- `DndContext collisionDetection={closestCenter} onDragEnd={...}` + `SortableContext items={doc.blocos.map(b=>b.id)} strategy={verticalListSortingStrategy}`.
- `onDragEnd`: `arrayMove(doc.blocos, oldIndex, newIndex)` → `onReordenar(...)`. Usar `bloco.id` como id do sortable (NÃO `${idx}::label`).
- Cada item (`<li ref={setNodeRef} style={{transform: CSS.Transform.toString(transform), transition, opacity: isDragging?0.6:1}}>`): handle `<button {...attributes} {...listeners} aria-label={`Arrastar ${titulo}`}><GripVertical/></button>` + botões `↑`/`↓` (`aria-label={`Mover ${titulo} para cima/baixo`}`, desabilitados nas pontas, chamam `onReordenar(arrayMove(...))`) + título editável (`<input>` → `onRenomear(id, valor)` no blur) + resumo `eixos.map(e=>DIM_BY_KEY[e]?.rotulo).join(" › ")` × `medidas.map(m=>MEDIDA_BY_KEY[m]?.rotulo).join(", ")` + selo `desatualizados.has(id)` ("desatualizado") + ações editar (`onEditar(id)`)/duplicar (`onDuplicar(id)`)/remover (`onRemover(id)`, `aria-label={`Remover ${titulo}`}`).
- Respeitar tokens (sem hex/hsl cru). Botões `size="iconSm"` nas ações de linha (tabela compacta).

- [ ] **Step 4: Ver passar**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/blocos-do-documento.test.tsx && npx tsc --noEmit`
Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): BlocosDoDocumento reordenável (arrastar + ↑↓) (task 7)" -- src/components/dashboard/relatorio/BlocosDoDocumento.tsx tests/unit/blocos-do-documento.test.tsx
```

---

### Task 8: `DocumentoAcoes.tsx` — imprimir/baixar o documento inteiro

**Files:**
- Create: `src/components/dashboard/relatorio/DocumentoAcoes.tsx`
- Test: `tests/unit/documento-acoes.test.tsx`

**Interfaces:**
- Consumes: `secoesDoDocumento`, `abasDoDocumento`, `podeCsv`, `type ResultadosPorBloco` (Tasks 3/4); `RelatorioPrint` (`titulo`, `subtitulo`, `dataStr`, `secoes`) de `@/components/shared/RelatorioPrint`; `PBar` + `serieImpressao` (padrão do `ResultadoAcoes`); `matrizParaCsv`/`nomeArquivoRelatorio` de `@/lib/relatorio/exportar`; `printWithImages` de `@/lib/print`; `mensagemErro` de `@/lib/erro-mensagem`; `DocumentoRelatorio` (Task 1). XLSX (`xlsx`).
- Produces: `function DocumentoAcoes(props: { documento: DocumentoRelatorio; resultados: ResultadosPorBloco; isMobile: boolean }): JSX.Element`. Molde = `ResultadoAcoes` (L21-85): `RelatorioPrint` sempre montado quando há seções; botão Baixar → XLSX (abas por bloco via `abasDoDocumento`; `book_append_sheet` por aba) ou CSV só quando `podeCsv`; botão Imprimir → `printWithImages`, só desktop. O gráfico das seções usa o MESMO `renderGrafico` (PBar) que o `ResultadoAcoes` usa hoje.

- [ ] **Step 1: Write the failing test**

```tsx
// tests/unit/documento-acoes.test.tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { DocumentoAcoes } from "@/components/dashboard/relatorio/DocumentoAcoes";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";

vi.mock("@/lib/print", () => ({ printWithImages: vi.fn() }));

function resultadoFake(): any {
  return { config: structuredClone(CONFIG_PADRAO), dados: {
    colunas: [{ key: "categoria", rotulo: "Categoria", tipo: "texto", papel: "eixo" }, { key: "n_produtos", rotulo: "Nº", tipo: "inteiro", papel: "medida" }],
    linhas: [{ nivel: 0, chaves: [], rotulos: [], m: { n_produtos: 5 } }],
    total_base: 5, truncado: false, avisos: [], gerado_em: "2026-11-25T00:00:00Z" } };
}

const doc = { v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {},
  blocos: [{ id: "a", titulo: "Mix", herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) }] };

describe("DocumentoAcoes", () => {
  it("mostra Baixar e Imprimir no desktop", () => {
    render(<DocumentoAcoes documento={doc} resultados={new Map([["a", resultadoFake()]])} isMobile={false} />);
    expect(screen.getByRole("button", { name: /baixar/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /imprimir/i })).toBeTruthy();
  });
  it("Imprimir dispara printWithImages", async () => {
    const { printWithImages } = await import("@/lib/print");
    render(<DocumentoAcoes documento={doc} resultados={new Map([["a", resultadoFake()]])} isMobile={false} />);
    screen.getByRole("button", { name: /imprimir/i }).click();
    expect(printWithImages).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Ver falhar**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/documento-acoes.test.tsx`
Expected: FAIL com "Cannot find module '.../DocumentoAcoes'".

- [ ] **Step 3: Implementar (espelho do `ResultadoAcoes`, iterando blocos)**

- `renderGrafico(r)` = o mesmo de `ResultadoAcoes` (serieImpressao → `<PBar horizontal={serie.horizontal || serie.dados.length>8} .../>`; null se não há série).
- `const secoes = useMemo(() => isMobile ? [] : secoesDoDocumento(documento, resultados, renderGrafico), [...])`.
- `RelatorioPrint` com `titulo={documento.titulo || "Relatório"}`, `subtitulo` (opcional: contagem de blocos), `dataStr={new Date().toLocaleDateString("pt-BR")}`, `secoes`.
- Baixar: se `podeCsv(documento, resultados)` → `matrizParaCsv(abasDoDocumento(...)[0].matriz)` em 1 arquivo; senão `XLSX.utils.book_new()` + `abasDoDocumento(...).forEach(a => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a.matriz), a.nome))` + `XLSX.writeFile(wb, nomeArquivoRelatorio(documento.titulo))`. try/catch + `toast.error(mensagemErro(e, "Falha ao baixar"))`.
- Imprimir: `printWithImages()`, botão `className="hidden md:inline-flex"`.

- [ ] **Step 4: Ver passar**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/documento-acoes.test.tsx && npx tsc --noEmit`
Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): DocumentoAcoes imprime/baixa o documento inteiro (task 8)" -- src/components/dashboard/relatorio/DocumentoAcoes.tsx tests/unit/documento-acoes.test.tsx
```

---

### Task 9: `RelatoriosTab` vira editor de DOCUMENTO (estado + gerar sob demanda/tudo + salvar/abrir)

**Files:**
- Modify: `src/components/dashboard/relatorio/RelatoriosTab.tsx`
- Modify: `src/components/dashboard/relatorio/SalvarRelatorioDialog.tsx`
- Modify: `src/components/dashboard/relatorio/ListaSalvos.tsx`
- Modify: `src/components/dashboard/relatorio/BarraPeriodoFiltros.tsx` (ou o componente onde hoje moram período/filtros do construtor — confirmar o nome real no arquivo)
- Test: `tests/unit/relatorios-tab-documento.test.tsx`

**Interfaces:**
- Consumes: `DocumentoRelatorio`, `BlocoRelatorio`, `DOCUMENTO_PADRAO`, `novoBloco`, `configEfetiva`, `validarDocumento`, `migrarParaDocumento`, `MAX_BLOCOS` (Tasks 1/2); `BlocosDoDocumento` (Task 7); `DocumentoAcoes` (Task 8); `normalizarConfig` de `@/lib/relatorio/gates`; `validarConfig` de `@/lib/relatorio/config`; `relatorio_executar`/`relatorio_salvar`/`relatorio_abrir` (RPCs).
- Produces: `RelatoriosTab` com estado `documento: DocumentoRelatorio` + `blocoEmEdicao: string | null` + `resultadosPorBloco: Map<string, ResultadoGerado>` + `desatualizados: Set<string>`. O construtor atual (período/filtros/eixos/medidas/gráfico/Gerar/Resultado) edita o bloco em edição; "Adicionar ao relatório" anexa/atualiza em `documento.blocos`. `BarraPeriodoFiltros` ganha o seletor "Filtros do relatório (todos os blocos)" vs "Filtrar só este bloco" (liga/desliga `herdaFiltros`). Botão "Gerar relatório todo" = N chamadas sequenciais a `relatorio_executar` (guarda `epoca` cobrindo N, cache por `bloco.id`). Mudar filtro GLOBAL marca blocos herdeiros como desatualizados. `SalvarRelatorioDialog`/`ListaSalvos` passam a gravar/abrir `DocumentoRelatorio` (validados por `validarDocumento`/`migrarParaDocumento`).

> Esta é a task de INTEGRAÇÃO — a maior. O executor deve ler `RelatoriosTab.tsx` inteiro antes. O `_config` enviado a `relatorio_salvar` passa a ser o documento; o `relatorio_abrir` devolve o documento (ou 1 config antiga, que `migrarParaDocumento` embrulha). O motor `relatorio_executar` recebe `configEfetiva(documento, bloco)` POR bloco (nunca o documento). O `epoca` ref já existente serve para descartar gerações obsoletas ao gerar N blocos.

- [ ] **Step 1: Write the failing test**

```tsx
// tests/unit/relatorios-tab-documento.test.tsx
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
// mock supabase.rpc para capturar _config enviado em relatorio_salvar e devolver resultado fake em relatorio_executar
// (seguir o padrão de mock de supabase já usado nos testes de componente do projeto)

describe("RelatoriosTab como documento", () => {
  it("renderiza com 1 bloco inicial (DOCUMENTO_PADRAO) e botão 'Adicionar ao relatório'", async () => {
    // render(<RelatoriosTab .../>) com QueryClientProvider
    // expect(screen.getByRole("button", { name: /adicionar ao relatório/i })).toBeTruthy();
    expect(true).toBe(true); // placeholder: o executor escreve as asserções reais ao ler o componente
  });
  it("Salvar envia um _config com 'blocos' (envelope de documento)", async () => {
    // acionar Salvar e inspecionar o mock de supabase.rpc("relatorio_salvar", { _config })
    // expect(configEnviado).toHaveProperty("blocos");
    expect(true).toBe(true);
  });
});
```

> ⚠️ Este teste nasce como esqueleto porque depende do shape de mock de supabase do projeto. O executor DEVE substituir os `expect(true)` por asserções reais: (a) "Adicionar ao relatório" existe; (b) o `_config` enviado a `relatorio_salvar` tem `blocos`; (c) "Gerar relatório todo" chama `relatorio_executar` 1× por bloco. Se não houver infra de mock de supabase para componente, cobrir (b)/(c) por um teste de função pura extraída (ex.: `montarConfigParaSalvar(documento)` e `planoDeGeracao(documento)`), e deixar o render para o QA manual.

- [ ] **Step 2: Ver falhar**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorios-tab-documento.test.tsx`
Expected: FAIL (asserções reais contra o componente ainda não existente).

- [ ] **Step 3: Implementar a integração**

Ler `RelatoriosTab.tsx:33-245` e trocar:
- `config: ConfigRelatorio` → `documento: DocumentoRelatorio` (inicial `structuredClone(DOCUMENTO_PADRAO)`) + `blocoEmEdicao: string | null` (default o id do 1º bloco).
- `resultado: ResultadoGerado | null` → `resultadosPorBloco: Map<string, ResultadoGerado>` + `desatualizados: Set<string>`.
- O construtor edita `documento.blocos.find(b=>b.id===blocoEmEdicao)!.config`. "Gerar" (bloco atual) = 1 chamada com `configEfetiva(documento, bloco)`. "Adicionar ao relatório" = anexa `novoBloco()` (ou atualiza o em edição). Teto `MAX_BLOCOS`.
- "Gerar relatório todo" = `for (const b of documento.blocos) { await relatorio_executar(configEfetiva(documento,b)) }` com guarda `epoca` cobrindo N; grava em `resultadosPorBloco`; limpa `desatualizados`.
- Mudar período/filtros GLOBAIS → marca `desatualizados` = ids dos blocos com `herdaFiltros`.
- `abrir(raw, meta)`: `migrarParaDocumento(raw)` (não mais `normalizarConfig` de 1 config). `SalvarRelatorioDialog` recebe `documento` e envia-o como `_config`. `ListaSalvos.onAbrir` entrega o documento validado (`validarDocumento`/`migrarParaDocumento`) em vez de `validarConfig`.
- Montar `<BlocosDoDocumento .../>` e `<DocumentoAcoes documento resultados isMobile />` no lugar de `<ResultadoAcoes .../>`.
- `BarraPeriodoFiltros`: seletor "Filtros do relatório" (global) vs "Filtrar só este bloco" (`herdaFiltros`).

- [ ] **Step 4: Gates**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorios-tab-documento.test.tsx && npx tsc --noEmit && npm run build`
Expected: testes verdes; tsc 0; build ok (gera o chunk do dashboard com a aba).

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): RelatoriosTab vira editor de documento composto (task 9)" -- src/components/dashboard/relatorio/RelatoriosTab.tsx src/components/dashboard/relatorio/SalvarRelatorioDialog.tsx src/components/dashboard/relatorio/ListaSalvos.tsx src/components/dashboard/relatorio/BarraPeriodoFiltros.tsx tests/unit/relatorios-tab-documento.test.tsx
```

---

### Task 10: Prontos de fábrica multi-bloco + Manual

**Files:**
- Modify: `src/lib/relatorio/fabrica.ts`
- Modify: (Manual) o arquivo do Manual dinâmico que descreve a aba Relatórios — confirmar o caminho real (`src/components/manual/…` ou equivalente).
- Test: `tests/unit/relatorio-fabrica-documento.test.ts`

**Interfaces:**
- Consumes: `validarDocumento` (Task 2); `fabrica.ts` (os 53 prontos de 1 bloco já existentes).
- Produces: os 53 prontos de 1 bloco expostos como documentos de 1 bloco (via `migrarParaDocumento`/adaptador) + 3 DOCUMENTOS multi-bloco de fábrica ("Panorama da coleção", "Saúde de custo", "Produção & prazo"), cada um passando por `validarDocumento`. Manual atualizado com o fluxo "Montar → Adicionar ao relatório → reordenar → Gerar tudo → imprimir/baixar".

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/relatorio-fabrica-documento.test.ts
import { describe, it, expect } from "vitest";
import { DOCUMENTOS_FABRICA } from "@/lib/relatorio/fabrica";
import { validarDocumento, MAX_BLOCOS } from "@/lib/relatorio/documento";

describe("documentos de fábrica", () => {
  it("todo documento de fábrica é válido e tem ≤20 blocos", () => {
    for (const d of DOCUMENTOS_FABRICA) {
      const r = validarDocumento(d);
      expect(r.ok, `${(d as any).titulo}: ${r.ok ? "" : r.erro}`).toBe(true);
      expect((d as any).blocos.length).toBeLessThanOrEqual(MAX_BLOCOS);
    }
  });
  it("existem os 3 documentos multi-bloco nomeados", () => {
    const titulos = DOCUMENTOS_FABRICA.map((d: any) => d.titulo);
    expect(titulos).toEqual(expect.arrayContaining(["Panorama da coleção", "Saúde de custo", "Produção & prazo"]));
  });
});
```

- [ ] **Step 2: Ver falhar**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-fabrica-documento.test.ts`
Expected: FAIL com "DOCUMENTOS_FABRICA is not exported".

- [ ] **Step 3: Implementar**

- Exportar `DOCUMENTOS_FABRICA: DocumentoRelatorio[]` em `fabrica.ts`: os 53 prontos de 1 bloco adaptados (cada config → documento de 1 bloco, `herdaFiltros:true`, `titulo` = nome do pronto) + os 3 multi-bloco da §7 da spec. Cada bloco com `id` estável (ex.: `${slug}-${i}`). Reusar as configs existentes dos prontos (não reescrever cruzamentos).
- Manual: acrescentar o passo a passo do documento composto.

- [ ] **Step 4: Ver passar + gates**

Run: `cd "/Users/sunglee/PLM + Criação/plm-pcp" && npm test -- tests/unit/relatorio-fabrica-documento.test.ts && npx tsc --noEmit`
Expected: PASS; tsc 0.

- [ ] **Step 5: Commit**

```bash
git commit --only -m "feat(relatorio): documentos de fábrica multi-bloco + Manual (task 10)" -- src/lib/relatorio/fabrica.ts tests/unit/relatorio-fabrica-documento.test.ts
```

---

## Deploy (em lote, após todas as tasks + prévia)

1. Whole-branch review (Opus) no fim do SDD. Resolver achados antes do deploy (regra: juntar pode, publicar só com achados resolvidos).
2. Prévia no `localhost:5190` — montar 3 blocos (1 com override de filtro), reordenar (arrastar + ↑↓), "Gerar tudo", imprimir (ordem correta), baixar XLSX com N abas na ordem, salvar/abrir, abrir um salvo ANTIGO (migra para 1 bloco). Portão: "prévia aprovada" do dono.
3. Roteiro no PAINEL (não no chat). Ordem: **banco ANTES do site**. (a) aplicar `20261125130000_relatorio_documento.sql` em produção (CREATE OR REPLACE do core + backfill; `lock_timeout`; só catálogo + UPDATE dos salvos da própria loja — NÃO prende auth/storage). (b) `npm run build` (⚠️ obrigatório — lição 43º). (c) dono roda `npx wrangler deploy`. Entra em LOTE com o fix da ordenação `a410ba59` (já na branch).
4. Pós-checagem: salvar/abrir um documento multi-bloco em produção; conferir que um salvo antigo abriu como 1 bloco.
5. Atualizar memória `project_relatorio_personalizavel.md` com a 2ª entrega + o painel (Sonnet).
