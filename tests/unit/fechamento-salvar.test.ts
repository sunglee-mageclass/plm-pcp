// @vitest-environment happy-dom
// Fechamento de custo/preço — COMPORTAMENTO REAL do Salvar do Sheet (`usePlanejamentoSave`, dez/2026, Task 4):
//  - PREÇO fechado: a coluna sai do `_header` de `salvar_card_planejamento` (senão o gate do banco devolve `preco_fechado` e o Salvar INTEIRO falha), o rascunho
//    volta ao valor do servidor e o aviso é o do FECHAMENTO (não o da Integração); o outro canal (aberto) segue no payload.
//  - CUSTO fechado: a M.O. NÃO vai no Salvar (`_mo` null), mesmo com a linha alterada no rascunho.
//  - Nada fechado: o payload é o de sempre (preço e M.O. vão).
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { emptyDraft, type Draft } from "@/components/planejamento/modelo-shared";
import { usePlanejamentoSave } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcSpy = vi.hoisted(() => vi.fn((_nome: string, _args: unknown) => Promise.resolve({ data: null, error: null })));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcSpy, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) },
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const EM = "2026-12-03T15:30:00.000Z";

function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => { root.render(el); });
  return { unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

/** Salva UM card interno existente com o rascunho (preço de venda/atacado editados + 1 linha de M.O. alterada) e devolve o que foi à RPC. */
async function salvar(o: { linhaDoCard: Record<string, unknown>; touched?: string[] }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  qc.setQueryData(["modelo", "m1"], { id: "m1", rev: 1, ...o.linhaDoCard });
  const bomInerte: any = {
    estado: null, snapshot: "", gravar: false, sujoNaCaptura: false,
    flags: { grade: false, consumo: false, aviamentos: false },
    idsEtiquetasServidor: [], tecidosPlanejados: [], totais: null,
    cad: { gravar: false }, gradesPayload: null, gradeExterna: null, gradeConflito: false, enviadoNaCaptura: false,
  };
  const fichaStub: any = {
    podeGravarColunasDev: false, podeVerCustos: true,
    conflitoBomRef: { current: false }, verificandoBomRef: { current: false }, colecoesTouchadasRef: { current: false },
    setConflitoBom: () => {}, marcarSaveEmVoo: () => {}, bomMudouNoServidor: async () => false,
    capturar: () => bomInerte, cadGravado: () => {}, aposSalvar: () => ({ bomMudouEmVoo: false, edicoesPerdidas: false }),
    bomGravado: () => {}, invalidarBom: () => {}, bomPendenteDeGravar: () => false, etapas: {},
  };
  const base: Draft = { ...emptyDraft(), origem: "interno", nome: "Vestido", preco_venda: 100, preco_atacado: 70 };
  const draftRef = { current: { ...base, preco_venda: 120, preco_atacado: 80 } as Draft }; // a pessoa digitou os 2 preços
  const touchedRef = { current: new Set<string>(o.touched ?? ["preco_venda", "preco_atacado"]) };
  const baseRef = { current: { draft: base } };
  const moBase = [{ id: "mo1", categoria_terceirizado_id: "c1", valor: 10 }];
  const moRef = { current: [{ id: "mo1", categoria_terceirizado_id: "c1", valor: 15 }] }; // M.O. alterada no rascunho
  const moBaseRef = { current: moBase };

  rpcSpy.mockClear();
  toastMock.warning.mockClear();
  let args: any = null;
  rpcSpy.mockImplementation((nome: string, a: any) => {
    if (nome === "salvar_card_planejamento") args = a;
    return Promise.resolve({ data: nome === "salvar_card_planejamento" ? { modelo_id: "m1", rev: 2, revisao_marcada: {} } : null, error: null });
  });

  let api: ReturnType<typeof usePlanejamentoSave> | null = null;
  function Harness() {
    api = usePlanejamentoSave({
      modeloId: "m1", isEdit: true, isRevenda: false, paOn: false, piOn: false,
      podeEditarPreco: true, podeEditarPrecoAtacado: true, podeVerCustos: true, podeEditarMO: true, podeEditarDev: false, podeEditarPlanejamento: true,
      refEditavel: false, travaIntegracao: undefined, categorias: [],
      draft: draftRef.current, setDraft: (v: any) => { draftRef.current = typeof v === "function" ? v(draftRef.current) : v; },
      draftLiveRef: draftRef as any, touchedRef: touchedRef as any, baseRef: baseRef as any,
      revRef: { current: 1 } as any, retryRef: { current: false } as any, savingRef: { current: false } as any,
      conflitosRef: { current: [] } as any, setConflitos: () => {}, setUltimoMerge: () => {},
      setEnviada: () => {}, setLancado: () => {},
      moLinhasRef: moRef as any, moBaseRef: moBaseRef as any, setMoLinhasBase: () => {},
      gradeRevenda: {}, setGradeRevenda: () => {}, gradeRevendaDirty: false,
      gradeRevendaBaseRef: { current: "{}" } as any, gradeRevendaRevRef: { current: null } as any,
      buildLinhasGradeRevenda: () => [], gradeCompradoPeloBom: false,
      qc, onSaved: async () => {}, ficha: fichaStub, resetDraftBaseline: () => {},
    });
    return null;
  }
  const view = montar(createElement(QueryClientProvider, { client: qc }, createElement(Harness)));
  await act(async () => {
    api!.save.mutate();
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
  });
  view.unmount();
  return { args, draftFinal: draftRef.current, avisos: toastMock.warning.mock.calls.map((c) => String(c[0])) };
}

describe("Salvar do Sheet com fechamento (comportamento real)", () => {
  it("nada fechado: o preço (varejo e atacado) e a M.O. vão no Salvar (o payload de sempre)", async () => {
    const r = await salvar({ linhaDoCard: {} });
    expect(r.args).not.toBeNull();
    expect(r.args._header).toMatchObject({ preco_venda: 120, preco_atacado: 80 });
    expect(r.args._mo).toEqual([expect.objectContaining({ id: "mo1", valor: 15 })]);
    expect(r.avisos).toEqual([]);
  });

  it("preço VAREJO fechado: preco_venda SAI do _header (o atacado aberto segue), o rascunho volta ao servidor e o aviso é o do fechamento", async () => {
    const r = await salvar({ linhaDoCard: { custo_fechado_em: EM, custo_fechado_por_nome: "Ana", preco_varejo_fechado_em: EM, preco_varejo_fechado_por_nome: "Bia" } });
    expect(r.args).not.toBeNull();
    expect("preco_venda" in r.args._header).toBe(false);
    expect(r.args._header).toMatchObject({ preco_atacado: 80, nome: "Vestido" });
    expect(r.draftFinal.preco_venda).toBe(100); // restaurado ao valor do servidor
    expect(r.draftFinal.preco_atacado).toBe(80); // o atacado (aberto) segue como digitado
    expect(r.avisos).toEqual(["O preço de venda foi fechado enquanto você editava — essa alteração não foi salva."]);
    expect(r.avisos.join(" ")).not.toMatch(/Integra/);
  });

  it("os 2 preços fechados: nenhum dos dois vai; um aviso só, juntando os dois", async () => {
    const r = await salvar({
      linhaDoCard: {
        custo_fechado_em: EM, custo_fechado_por_nome: "Ana", preco_varejo_fechado_em: EM, preco_varejo_fechado_por_nome: "Bia",
        preco_atacado_fechado_em: EM, preco_atacado_fechado_por_nome: "Caio",
      },
    });
    expect("preco_venda" in r.args._header).toBe(false);
    expect("preco_atacado" in r.args._header).toBe(false);
    expect(r.draftFinal.preco_atacado).toBe(70);
    expect(r.avisos).toEqual(["O preço de venda e O preço de atacado foram fechados enquanto você editava — essa alteração não foi salva."]);
  });

  it("preço ATACADO fechado (Task 7): preco_atacado SAI do _header, o varejo aberto segue e o rascunho do atacado volta ao servidor", async () => {
    const r = await salvar({ linhaDoCard: { preco_atacado_fechado_em: EM, preco_atacado_fechado_por_nome: "Caio" } });
    expect(r.args).not.toBeNull();
    expect("preco_atacado" in r.args._header).toBe(false);
    expect(r.args._header).toMatchObject({ preco_venda: 120, nome: "Vestido" });
    expect(r.draftFinal.preco_atacado).toBe(70);
    expect(r.draftFinal.preco_venda).toBe(120);
    expect(r.avisos).toEqual(["O preço de atacado foi fechado enquanto você editava — essa alteração não foi salva."]);
  });

  it("preço fechado e NÃO editado nesta sessão: sai do payload em silêncio (sem aviso)", async () => {
    const r = await salvar({
      linhaDoCard: { custo_fechado_em: EM, custo_fechado_por_nome: "Ana", preco_varejo_fechado_em: EM, preco_varejo_fechado_por_nome: "Bia" },
      touched: ["nome"],
    });
    expect("preco_venda" in r.args._header).toBe(false);
    expect(r.avisos).toEqual([]);
  });

  it("CUSTO fechado: a M.O. NÃO vai no Salvar (_mo null), mesmo alterada no rascunho; o preço aberto segue", async () => {
    const r = await salvar({ linhaDoCard: { custo_fechado_em: EM, custo_fechado_por_nome: "Ana" } });
    expect(r.args).not.toBeNull();
    expect(r.args._mo).toBeNull();
    expect(r.args._bom).toBeNull();
    expect(r.args._header).toMatchObject({ preco_venda: 120, preco_atacado: 80 });
  });

  it("custo reaberto (card relido sem os flags): volta tudo a ir no Salvar", async () => {
    const r = await salvar({ linhaDoCard: { custo_fechado_em: null, custo_fechado_por_nome: null, preco_varejo_fechado_em: null, preco_varejo_fechado_por_nome: null } });
    expect(r.args._mo).toEqual([expect.objectContaining({ valor: 15 })]);
    expect(r.args._header).toMatchObject({ preco_venda: 120 });
  });
});
