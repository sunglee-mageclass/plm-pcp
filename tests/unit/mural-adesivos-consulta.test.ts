// @vitest-environment happy-dom
// Mural — Task 12: a LEITURA dos adesivos (`mural_adesivos`; migration 20261231950000). `buscarMural` lê os adesivos das coleções CADASTRADAS do filtro (consulta direta paginada, erro SOBE, linha torta SOBE) e
// `useMuralDados` os devolve FORA da `EntradaMural` (que continua só com o que a função pura usa), sempre com a mesma lista vazia enquanto não há dado.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BrutoMural, ClienteMural } from "@/lib/mural/consulta";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const tenant = { tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: vi.fn() };
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => tenant }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
const buscar = vi.fn();
vi.mock("@/lib/mural/consulta", async (original) => ({ ...(await original<typeof import("@/lib/mural/consulta")>()), buscarMural: (...a: unknown[]) => buscar(...a) }));
// o módulo de verdade (o `vi.mock` acima troca só o `buscarMural` que o HOOK importa; as leituras abaixo testam o `buscarMural` real)
const { COLUNAS_ADESIVO, buscarMural, montarEntradaMural } = await vi.importActual<typeof import("@/lib/mural/consulta")>("@/lib/mural/consulta");
const { useMuralDados } = await import("@/hooks/useMuralDados");

type Linha = Record<string, unknown>;
type Chamada = { tabela: string; select: string | null; filtros: Array<[string, string, unknown]>; ordens: string[]; range: [number, number] | null };

/** O mesmo cliente falso de `mural-consulta.test.ts` (`in`/`is`/`eq` aplicados sobre as linhas, `range` fatiando). */
function clienteFalso(dados: Record<string, Linha[]>, falhas: Record<string, { message: string }> = {}) {
  const chamadas: Chamada[] = [];
  const from = (tabela: string) => {
    const c: Chamada = { tabela, select: null, filtros: [], ordens: [], range: null };
    chamadas.push(c);
    const b: any = {
      select(s: string) { c.select = s; return b; },
      in(col: string, v: unknown[]) { c.filtros.push(["in", col, v]); return b; },
      is(col: string, v: unknown) { c.filtros.push(["is", col, v]); return b; },
      eq(col: string, v: unknown) { c.filtros.push(["eq", col, v]); return b; },
      order(col: string) { c.ordens.push(col); return b; },
      range(de: number, ate: number) { c.range = [de, ate]; return b; },
      then(ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) {
        if (falhas[tabela]) return Promise.resolve({ data: null, error: falhas[tabela] }).then(ok, ko);
        let rows = dados[tabela] ?? [];
        for (const [op, col, v] of c.filtros) rows = rows.filter((r) => (op === "in" ? (v as unknown[]).includes(r[col]) : op === "eq" ? r[col] === v : r[col] == null));
        if (c.range) rows = rows.slice(c.range[0], c.range[1] + 1);
        return Promise.resolve({ data: rows, error: null }).then(ok, ko);
      },
    };
    return b;
  };
  return { cliente: { from } as ClienteMural, chamadas };
}

const COL = [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }];
const FILTRO = { colecaoIds: ["c1"], textos: [] };
const linha = (id: string, over: Linha = {}): Linha => ({
  id, tenant_id: "t1", colecao_id: "c1", subcolecao_id: "s1", x: 50, y: 30, texto: "Trocar o botão", cor: "amarelo", autor_id: "u1", autor_nome: "Ana",
  criado_em: "2026-12-22T10:00:00+00:00", atualizado_em: "2026-12-22T10:00:00+00:00", rev: 1, ...over,
});

describe("adesivos do Mural: leitura (Task 12)", () => {
  it("lê mural_adesivos das coleções do filtro: colunas fixas, .in(colecao_id) e ordem estável (criado_em, id: o mais novo fica por cima)", async () => {
    expect(COLUNAS_ADESIVO).toBe("id, colecao_id, subcolecao_id, x, y, texto, cor, autor_id, autor_nome, rev, largura, altura, criado_em");
    const { cliente, chamadas } = clienteFalso({ colecoes: COL, mural_adesivos: [linha("a1"), linha("a2", { colecao_id: "c-outra" })] });
    const r = await buscarMural(cliente, FILTRO);
    const q = chamadas.find((c) => c.tabela === "mural_adesivos")!;
    expect(q.select).toBe(COLUNAS_ADESIVO);
    expect(q.filtros).toEqual([["in", "colecao_id", ["c1"]]]);
    expect(q.ordens).toEqual(["criado_em", "id"]);
    expect(q.range).toEqual([0, 999]);
    expect(r.adesivos).toEqual([
      { id: "a1", colecaoId: "c1", subcolecaoId: "s1", x: 50, y: 30, texto: "Trocar o botão", cor: "amarelo", autorId: "u1", autorNome: "Ana", rev: 1, largura: null, altura: null, criadoEm: "2026-12-22T10:00:00+00:00" },
    ]);
  });

  it("a idade (Task 12R3, rodada 1): `criado_em` chega como `criadoEm` (o texto do banco); linha sem a coluna (cache de antes) = null", async () => {
    const { cliente } = clienteFalso({ colecoes: COL, mural_adesivos: [linha("a1", { criado_em: "2026-12-20T08:15:30.123456+00:00" }), linha("a2", { criado_em: undefined }), linha("a3", { criado_em: null })] });
    const lista = (await buscarMural(cliente, FILTRO)).adesivos;
    expect(lista.map((a) => [a.id, a.criadoEm])).toEqual([["a1", "2026-12-20T08:15:30.123456+00:00"], ["a2", null], ["a3", null]]);
  });

  it("o tamanho (Task 12R): as duas colunas nulas = o padrão (null/null); as duas preenchidas chegam como número ou texto (numeric); linha de antes da migration (sem as colunas) também é o padrão", async () => {
    const { cliente } = clienteFalso({
      colecoes: COL,
      mural_adesivos: [linha("a1", { largura: 200, altura: 150 }), linha("a2", { largura: "128", altura: "480" }), linha("a3", { largura: null, altura: null }), linha("a4")],
    });
    const lista = (await buscarMural(cliente, FILTRO)).adesivos;
    expect(lista.map((a) => [a.id, a.largura, a.altura])).toEqual([["a1", 200, 150], ["a2", 128, 480], ["a3", null, null], ["a4", null, null]]);
  });

  it("tamanho torto SOBE (só uma das medidas, fora dos limites, sem sentido): o adesivo calado sumiria do quadro", async () => {
    for (const torta of [
      linha("a1", { largura: 200, altura: null }), linha("a1", { largura: null, altura: 150 }), linha("a1", { largura: 127, altura: 150 }), linha("a1", { largura: 481, altura: 150 }),
      linha("a1", { largura: 200, altura: 95 }), linha("a1", { largura: 200, altura: 481 }), linha("a1", { largura: "abc", altura: 150 }), linha("a1", { largura: 200.5, altura: 150 }),
    ]) {
      const { cliente } = clienteFalso({ colecoes: COL, mural_adesivos: [torta] });
      await expect(buscarMural(cliente, FILTRO), JSON.stringify(torta)).rejects.toThrow();
    }
  });

  it("x e y chegam como número ou texto (numeric do Postgres); subcoleção apagada (SET NULL) = null; autor sem nome fica nulo", async () => {
    const { cliente } = clienteFalso({
      colecoes: COL,
      mural_adesivos: [linha("a1", { x: "12.5", y: "-3", subcolecao_id: null, autor_nome: "   ", autor_id: null, rev: 4 })],
    });
    const [a] = (await buscarMural(cliente, FILTRO)).adesivos;
    expect(a).toMatchObject({ x: 12.5, y: -3, subcolecaoId: null, autorNome: null, autorId: null, rev: 4 });
  });

  it("coleção só em TEXTO não tem adesivo (sem id para a FK): não lê mural_adesivos; filtro vazio também não", async () => {
    const t = clienteFalso({ mural_adesivos: [linha("a1")] });
    const r = await buscarMural(t.cliente, { colecaoIds: [], textos: ["Verão 26"] });
    expect(t.chamadas.some((c) => c.tabela === "mural_adesivos")).toBe(false);
    expect(r.adesivos).toEqual([]);
    expect((await buscarMural(clienteFalso({}).cliente, { colecaoIds: [], textos: [] })).adesivos).toEqual([]);
  });

  it("mais de 1.000 adesivos: junta todas as páginas", async () => {
    const lista = Array.from({ length: 1250 }, (_, i) => linha(`a${i}`));
    const { cliente, chamadas } = clienteFalso({ colecoes: COL, mural_adesivos: lista });
    expect((await buscarMural(cliente, FILTRO)).adesivos).toHaveLength(1250);
    expect(chamadas.filter((c) => c.tabela === "mural_adesivos").map((c) => c.range)).toEqual([[0, 999], [1000, 1999]]);
  });

  it("erro na leitura SOBE (nunca vira 'sem adesivos'); linha torta também (sem id, cor fora da lista, posição, texto ou versão sem sentido)", async () => {
    const f = clienteFalso({ colecoes: COL }, { mural_adesivos: { message: "falha adesivos" } });
    await expect(buscarMural(f.cliente, FILTRO)).rejects.toMatchObject({ message: "falha adesivos" });
    for (const torta of [linha(""), linha("a1", { cor: "roxo" }), linha("a1", { cor: null }), linha("a1", { x: "abc" }), linha("a1", { y: null }), linha("a1", { texto: null }), linha("a1", { rev: "x" }), linha("a1", { rev: 0 })]) {
      const { cliente } = clienteFalso({ colecoes: COL, mural_adesivos: [torta] });
      await expect(buscarMural(cliente, FILTRO), JSON.stringify(torta)).rejects.toThrow();
    }
  });

  it("montarEntradaMural NÃO leva os adesivos (a EntradaMural segue só com o que a função pura usa); cache de antes dos adesivos não quebra", () => {
    const bruto: BrutoMural = {
      colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }], textos: [], subcolecoes: [], semanasSoltas: [], modelos: [], artigos: [], lancamentos: [],
      pedidos: [], resultados: [], vagas: [], adesivos: [{ id: "a1", colecaoId: "c1", subcolecaoId: null, x: 1, y: 2, texto: "x", cor: "azul", autorId: null, autorNome: null, rev: 1, largura: null, altura: null }],
    };
    expect(montarEntradaMural(bruto, false)).not.toHaveProperty("adesivos");
    const antigo = { ...bruto } as Partial<BrutoMural>;
    delete antigo.adesivos;
    expect(() => montarEntradaMural(antigo as BrutoMural, false)).not.toThrow();
  });
});

// ── o hook ──
const adesivo = (id: string, over: Partial<BrutoMural["adesivos"][number]> = {}): BrutoMural["adesivos"][number] => ({
  id, colecaoId: "c1", subcolecaoId: null, x: 1, y: 2, texto: "oi", cor: "amarelo", autorId: "u1", autorNome: "Ana", rev: 1, largura: null, altura: null, ...over,
});
const bruto = (adesivos?: BrutoMural["adesivos"]): BrutoMural => ({
  colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }], textos: [], subcolecoes: [], semanasSoltas: [], modelos: [], artigos: [], lancamentos: [], pedidos: [], resultados: [], vagas: [],
  ...(adesivos ? { adesivos } : {}),
}) as BrutoMural;

function montar(filtro = FILTRO) {
  const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });
  const saida: { atual: ReturnType<typeof useMuralDados>; todos: Array<ReturnType<typeof useMuralDados>> } = { atual: undefined as never, todos: [] };
  function Probe() { saida.atual = useMuralDados(filtro, false); saida.todos.push(saida.atual); return null; }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))); });
  return { saida, qc, esperar: (c: () => boolean) => act(async () => { await vi.waitFor(() => { if (!c()) throw new Error("ainda não"); }); }), fim: () => { act(() => { root.unmount(); }); container.remove(); qc.clear(); } };
}
beforeEach(() => { buscar.mockReset(); Object.assign(tenant, { tenantId: "loja-1", resolvido: true, erro: false, tentando: false }); });

describe("useMuralDados: `adesivos`", () => {
  it("antes da leitura é a MESMA lista vazia (referência estável); depois, os adesivos lidos; cache antigo sem o campo = vazio", async () => {
    buscar.mockResolvedValueOnce(bruto([adesivo("a1"), adesivo("a2", { cor: "rosa" })]));
    const h = montar();
    const vazia = h.saida.atual.adesivos;
    expect(vazia).toEqual([]);
    expect(h.saida.todos.every((d) => d.adesivos === vazia || d.adesivos.length > 0)).toBe(true);
    await h.esperar(() => h.saida.atual.entrada !== null);
    expect(h.saida.atual.adesivos.map((a) => [a.id, a.cor])).toEqual([["a1", "amarelo"], ["a2", "rosa"]]);
    h.fim();

    buscar.mockResolvedValueOnce(bruto());   // bruto de cache de antes dos adesivos (HMR / cache velho)
    const velho = montar();
    await velho.esperar(() => velho.saida.atual.entrada !== null);
    expect(velho.saida.atual.adesivos).toEqual([]);
    expect(velho.saida.atual.adesivos).toBe(vazia);
    velho.fim();
  });

  it("a lista só muda de referência quando a leitura muda (o quadro depende dela)", async () => {
    buscar.mockResolvedValue(bruto([adesivo("a1")]));
    const h = montar();
    await h.esperar(() => h.saida.atual.adesivos.length === 1);
    const lista = h.saida.atual.adesivos;
    act(() => { /* re-render sem dado novo */ });
    expect(h.saida.atual.adesivos).toBe(lista);
    h.fim();
  });

  it("M9: mover, editar ou redimensionar um adesivo (o cache troca só `adesivos`) NÃO refaz a organização do quadro: `entrada` e `faixas` seguem as mesmas referências", async () => {
    buscar.mockResolvedValue(bruto([adesivo("a1")]));
    const h = montar();
    await h.esperar(() => h.saida.atual.entrada !== null);
    const { entrada, faixas } = h.saida.atual;
    const chave = h.qc.getQueryCache().getAll().find((q) => q.queryKey[0] === "mural-dados")!.queryKey;
    await act(async () => { h.qc.setQueryData(chave, (antigo: BrutoMural) => ({ ...antigo, adesivos: [adesivo("a1", { x: 99, rev: 2, largura: 300, altura: 200 })] })); });
    await h.esperar(() => h.saida.atual.adesivos[0]?.rev === 2);
    expect(h.saida.atual.adesivos[0]).toMatchObject({ x: 99, rev: 2, largura: 300, altura: 200 });   // a lista nova chegou…
    expect(h.saida.atual.entrada).toBe(entrada);                                                      // …e o quadro não foi refeito
    expect(h.saida.atual.faixas).toBe(faixas);
    h.fim();
  });
});
