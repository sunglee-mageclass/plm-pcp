// @vitest-environment happy-dom
// Busca de produtos da LOJA inteira (T9) — alimenta o bloco "Produtos" da lista de coleções do Plan. Tecido / Produto Acabado / Importado.
// Query leve (id, nome, ref, coleção, sub, status), paginada por `buscarTodas` (o PostgREST corta em 1.000), só liga com termo ≥ 2
// caracteres, guardada por (tela, loja) — o termo NÃO entra na key, então digitar mais não refaz a consulta; o filtro (nome + REF, sem
// acento) e o corte em 30 são locais. NUNCA pede `modelos.colecao` (anti-drift `colecao-rotulo-antidrift`).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  paginas: [] as { tabela: string; select: string; or: string | null; order: string[]; de: number; ate: number }[],
  froms: [] as string[],
  linhas: {} as Record<string, any[]>,
  erro: null as null | { message: string },
  tenant: "t1",
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      h.froms.push(tabela);
      const reg = { tabela, select: "", or: null as string | null, order: [] as string[] };
      const q: any = {
        select: (s: string) => { reg.select = s; return q; },
        or: (s: string) => { reg.or = s; return q; },
        order: (c: string) => { reg.order.push(c); return q; },
        range: (de: number, ate: number) => {
          h.paginas.push({ ...reg, order: [...reg.order], de, ate });
          if (h.erro) return Promise.resolve({ data: null, error: h.erro });
          return Promise.resolve({ data: (h.linhas[tabela] ?? []).slice(de, ate + 1), error: null });
        },
      };
      return q;
    },
  },
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => h.tenant }));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useBuscaProdutos, produtosAbriveis, LIMITE_BUSCA_PRODUTOS, type ItemLupaLoja } from "@/hooks/useBuscaProdutos";
import { TEXTO_NENHUMA_COLECAO, TEXTO_NENHUMA_COLECAO_VEJA_PRODUTOS, textoNenhumaColecao } from "@/lib/lista-colecoes-texto";
import { readFileSync } from "node:fs";

type Retorno = { itens: ItemLupaLoja[]; carregando: boolean; erro: boolean };
const out = { atual: null as null | Retorno };
function Probe({ tela, termo }: { tela: "plan-tecido" | "produto-acabado" | "produto-importado"; termo: string }) {
  out.atual = useBuscaProdutos(tela, termo);
  return null;
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let qc: QueryClient;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
async function renderizar(tela: "plan-tecido" | "produto-acabado" | "produto-importado", termo: string) {
  if (!host) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  }
  await act(async () => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe, { tela, termo })));
  });
  await tick(15);
}

/** 1.002 modelos em 2 páginas; o 1.001º (página 2) é o único "Zebra". */
function modelos1002() {
  const base = Array.from({ length: 1000 }, (_, i) => ({
    id: `m${String(i).padStart(4, "0")}`,
    nome: `Vestido ${i}`,
    ref: `VE${String(i).padStart(5, "0")}`,
    colecao_id: i % 2 ? "c1" : "c2",
    subcolecao: i % 2 ? "Verão A" : null,
    status_desenvolvimento: null,
    status_planejamento: null,
  }));
  base.push({ id: "m1000", nome: "Zebra Especial", ref: "ZE01000", colecao_id: "c1", subcolecao: "Verão A", status_desenvolvimento: null, status_planejamento: "reprovado" });
  base.push({ id: "m1001", nome: "Zebra Listrada", ref: "ZE01001", colecao_id: "c2", subcolecao: null, status_desenvolvimento: "Reprovado", status_planejamento: null });
  return base;
}

beforeEach(() => {
  h.paginas.length = 0;
  h.froms.length = 0;
  h.linhas = {};
  h.erro = null;
  h.tenant = "t1";
  out.atual = null;
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
});

describe("useBuscaProdutos — quando consulta", () => {
  it("termo de 1 caractere (ou só espaços) NÃO consulta nada e devolve lista vazia", async () => {
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "v");
    expect(h.froms).toEqual([]);
    expect(out.atual).toEqual({ itens: [], carregando: false, erro: false });
    await renderizar("plan-tecido", "  v  ");
    expect(h.froms).toEqual([]);
    await renderizar("plan-tecido", "");
    expect(h.froms).toEqual([]);
  });

  it("termo de 2 caracteres consulta; pagina por buscarTodas até a página curta (1000 + 2 linhas = 2 páginas)", async () => {
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "ze");
    expect(h.paginas.map((p) => [p.de, p.ate])).toEqual([[0, 999], [1000, 1999]]);
    expect(h.paginas.every((p) => p.tabela === "modelos")).toBe(true);
    // as 2 linhas da 2ª página chegaram ao filtro
    expect(out.atual!.itens.map((i) => i.id)).toEqual(["m1000", "m1001"]);
    expect(out.atual!.carregando).toBe(false);
    expect(out.atual!.erro).toBe(false);
  });

  it("a consulta é por (tela, loja), SEM o termo: digitar mais NÃO refaz; trocar de loja refaz", async () => {
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "ze");
    const n = h.paginas.length;
    await renderizar("plan-tecido", "zebra");
    expect(h.paginas.length).toBe(n);
    expect(out.atual!.itens.map((i) => i.id)).toEqual(["m1000", "m1001"]);
    expect(qc.getQueryCache().find({ queryKey: ["busca-produtos", "plan-tecido", "t1"] })).toBeDefined();
    // voltar a 1 caractere esconde o resultado (sem apagar o cache)
    await renderizar("plan-tecido", "z");
    expect(out.atual!.itens).toEqual([]);
    expect(h.paginas.length).toBe(n);
    // outra loja = outra key = nova consulta
    h.tenant = "t2";
    await renderizar("plan-tecido", "zebra");
    expect(h.paginas.length).toBeGreaterThan(n);
    expect(qc.getQueryCache().find({ queryKey: ["busca-produtos", "plan-tecido", "t2"] })).toBeDefined();
  });

  it("sem loja resolvida (tenantId vazio) não consulta", async () => {
    h.tenant = "";
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "zebra");
    expect(h.froms).toEqual([]);
  });
});

describe("useBuscaProdutos — Plan. Tecido (modelos)", () => {
  it("select de modelos: sem a coluna `colecao` (anti-drift), só interno/origem nula, ordem estável por id", async () => {
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "ze");
    const p = h.paginas[0];
    expect(p.select).toBe("id, nome, ref, colecao_id, subcolecao, status_desenvolvimento, status_planejamento");
    // A coluna crua `colecao` (token inteiro: o `subcolecao,` do select NÃO conta) — mesmo token do anti-drift.
    expect(p.select).not.toMatch(/(^|[\s,(])colecao(?=\s*(,|$|\)))/);
    expect(p.select.split(",").map((c) => c.trim())).not.toContain("colecao");
    expect(p.select).toContain("colecao_id");
    expect(p.or).toBe("origem.is.null,origem.eq.interno");
    expect(p.order).toEqual(["id"]);
  });

  it("mapeia o item: id/nome/ref, sub = texto da subcoleção, colecaoId, reprovado = Dev OU Planejamento (sem caixa)", async () => {
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "ze");
    const [a, b] = out.atual!.itens;
    expect(a).toEqual({ id: "m1000", nome: "Zebra Especial", ref: "ZE01000", sub: "Verão A", colecaoId: "c1", detalhe: null, reprovado: true });
    expect(b).toMatchObject({ id: "m1001", sub: null, colecaoId: "c2", reprovado: true }); // 'Reprovado' no Dev
  });

  it("não-reprovado fica reprovado:false", async () => {
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "vestido 7");
    const i = out.atual!.itens.find((x) => x.id === "m0007")!;
    expect(i.reprovado).toBe(false);
  });

  it("filtra por nome + REF sem acento e corta em 30", async () => {
    h.linhas.modelos = modelos1002();
    await renderizar("plan-tecido", "vestido");
    expect(out.atual!.itens).toHaveLength(LIMITE_BUSCA_PRODUTOS);
    expect(LIMITE_BUSCA_PRODUTOS).toBe(30);
    await renderizar("plan-tecido", "ve00123"); // por REF: VE00123
    expect(out.atual!.itens.map((i) => i.id)).toEqual(["m0123"]);
  });
});

describe("useBuscaProdutos — Produto Acabado / Importado", () => {
  const produtos = () => [
    { id: "p1", nome: "Bolsa Tote", ref: "BT00000001", colecao_id: "c1", subcolecao: "Acessórios", status: "reprovado" },
    { id: "p2", nome: "Bolsa Mini", ref: "BM00000002", colecao_id: "c2", subcolecao: null, status: "pendente" },
    { id: "p3", nome: "Bolsa Sem Status", ref: "BS00000003", colecao_id: null, subcolecao: null, status: null },
  ];

  it.each([
    ["produto-acabado", "produtos_acabados"],
    ["produto-importado", "produtos_importados"],
  ] as const)("%s lê %s: select com status, sem .or, ordem por id", async (tela, tabela) => {
    h.linhas[tabela] = produtos();
    await renderizar(tela, "bolsa");
    expect(h.froms.every((t) => t === tabela)).toBe(true);
    const p = h.paginas[0];
    // I2 (revisão final): na MESMA leitura vêm `modelo_id` e o embed do card (FK `<tabela>_modelo_id_fkey`): o selo "Reprovado" segue o CARD quando ele existe.
    expect(p.select).toBe(`id, nome, ref, colecao_id, subcolecao, status, modelo_id, modelo:modelos!${tabela}_modelo_id_fkey(status_desenvolvimento, status_planejamento)`);
    expect(p.select).toContain("status");
    // Nunca a coluna crua `modelos.colecao` (anti-drift `colecao-rotulo`): o embed só pede os 2 status.
    expect(p.select.split(",").map((c) => c.trim())).not.toContain("colecao");
    expect(p.or).toBeNull();
    expect(p.order).toEqual(["id"]);
    expect(qc.getQueryCache().find({ queryKey: ["busca-produtos", tela, "t1"] })).toBeDefined();
  });

  it("SEM card: reprovado = status === 'reprovado'; pendente/nulo não; colecaoId nulo vira null", async () => {
    h.linhas.produtos_acabados = produtos();
    await renderizar("produto-acabado", "bolsa");
    const por = Object.fromEntries(out.atual!.itens.map((i) => [i.id, i]));
    expect(por.p1).toMatchObject({ reprovado: true, sub: "Acessórios", colecaoId: "c1", ref: "BT00000001" });
    expect(por.p2).toMatchObject({ reprovado: false, sub: null, colecaoId: "c2" });
    expect(por.p3).toMatchObject({ reprovado: false, colecaoId: null });
  });

  // I2: `produtos_*.status` só vale SEM card; com card a posição é a do kanban (a mesma regra de `produtoPassaFiltroStatus`, que o Sheet usa).
  const comCard = () => [
    // card reprovado no kanban (Dev OU Planejamento, sem caixa) com a coluna do produto vazia → selo
    { id: "k1", nome: "Bolsa Card Reprovado Dev", ref: "K1", colecao_id: "c1", subcolecao: null, status: null, modelo_id: "m1", modelo: { status_desenvolvimento: "Reprovado", status_planejamento: null } },
    { id: "k2", nome: "Bolsa Card Reprovado Plan", ref: "K2", colecao_id: "c1", subcolecao: null, status: "pendente", modelo_id: "m2", modelo: { status_desenvolvimento: null, status_planejamento: "reprovado" } },
    // coluna `status` velha dizendo 'reprovado' mas o CARD não está reprovado → SEM selo (o card manda)
    { id: "k3", nome: "Bolsa Card Ok", ref: "K3", colecao_id: "c1", subcolecao: null, status: "reprovado", modelo_id: "m3", modelo: { status_desenvolvimento: "aprovado", status_planejamento: "planejado" } },
    // card sem nenhum status (recém-criado) também não é reprovado, apesar da coluna velha
    { id: "k4", nome: "Bolsa Card Sem Status", ref: "K4", colecao_id: "c1", subcolecao: null, status: "reprovado", modelo_id: "m4", modelo: { status_desenvolvimento: null, status_planejamento: null } },
    // sem card (modelo_id nulo, embed nulo): vale a coluna do produto
    { id: "k5", nome: "Bolsa Sem Card Reprovada", ref: "K5", colecao_id: "c1", subcolecao: null, status: "reprovado", modelo_id: null, modelo: null },
    { id: "k6", nome: "Bolsa Sem Card Pendente", ref: "K6", colecao_id: "c1", subcolecao: null, status: "pendente", modelo_id: null, modelo: null },
    // modelo_id preenchido mas o embed não veio (linha do card inacessível): cai na coluna do produto, nunca quebra
    { id: "k7", nome: "Bolsa Embed Ausente", ref: "K7", colecao_id: "c1", subcolecao: null, status: "reprovado", modelo_id: "m7", modelo: null },
  ];

  it.each([
    ["produto-acabado", "produtos_acabados"],
    ["produto-importado", "produtos_importados"],
  ] as const)("%s COM card: o selo 'Reprovado' segue o CARD (kanban), não a coluna `status` do produto", async (tela, tabela) => {
    h.linhas[tabela] = comCard();
    await renderizar(tela, "bolsa");
    const por = Object.fromEntries(out.atual!.itens.map((i) => [i.id, i.reprovado]));
    expect(por).toEqual({ k1: true, k2: true, k3: false, k4: false, k5: true, k6: false, k7: true });
  });
});

describe("useBuscaProdutos — falha", () => {
  it("erro de carga: erro:true, sem itens, sem fingir lista vazia de sucesso", async () => {
    h.erro = { message: "boom" };
    await renderizar("plan-tecido", "zebra");
    expect(out.atual!.erro).toBe(false); // ainda tentando (1 retry, ~1 s)
    await tick(1300);
    expect(out.atual!.erro).toBe(true);
    expect(out.atual!.itens).toEqual([]);
    expect(out.atual!.carregando).toBe(false);
  });
});

describe("useBuscaProdutos — fonte", () => {
  const fonte = readFileSync("src/hooks/useBuscaProdutos.ts", "utf8");
  it("usa buscarTodas, filtrarProdutos e o predicado único de reprovado; nunca pede a coluna colecao", () => {
    expect(fonte).toContain("buscarTodas");
    expect(fonte).toContain("filtrarProdutos");
    expect(fonte).toContain("ehReprovadoStatus");
    expect(fonte).toContain("staleTime: 5 * 60 * 1000");
  });
});

describe("produtosAbriveis / textoNenhumaColecao (M3) — o bloco 'Produtos' e o texto do estado vazio da grade usam a MESMA regra", () => {
  const item = (id: string, colecaoId: string | null): ItemLupaLoja => ({ id, nome: id, ref: null, sub: null, detalhe: null, reprovado: false, colecaoId });
  it("abríveis = com coleção E coleção que a loja lista (sem coleção ou de coleção que sumiu não tem onde abrir)", () => {
    const todos = [item("a", "c1"), item("b", null), item("c", "c-apagada"), item("d", "c2")];
    expect(produtosAbriveis(todos, [{ id: "c1" }, { id: "c2" }]).map((i) => i.id)).toEqual(["a", "d"]);
    expect(produtosAbriveis(todos, [])).toEqual([]);
    expect(produtosAbriveis([], [{ id: "c1" }])).toEqual([]);
  });
  it("o texto: com produto abaixo manda olhar abaixo; sem produto mantém o de sempre", () => {
    expect(TEXTO_NENHUMA_COLECAO).toBe("Nenhuma coleção corresponde aos filtros.");
    expect(TEXTO_NENHUMA_COLECAO_VEJA_PRODUTOS).toBe("Nenhuma coleção com esse nome — veja os produtos abaixo.");
    expect(textoNenhumaColecao(true)).toBe(TEXTO_NENHUMA_COLECAO_VEJA_PRODUTOS);
    expect(textoNenhumaColecao(false)).toBe(TEXTO_NENHUMA_COLECAO);
  });
});
