// @vitest-environment happy-dom
// loss-geral T9 — a linha NOVA de tecido, aviamento e insumo nasce com o "% Loss padrão" da loja (`tenant_config.loss_padrao`).
// Regras que não podem quebrar (spec §4.1–4.3, 4.5):
//   · o padrão entra SÓ onde a linha é CRIADA — nunca na carga (`Number(x ?? 0)` fica), nunca "0 vira padrão", nunca UPDATE em linha existente;
//   · o CAD (`loss_percent_cad`) NÃO recebe o padrão (nasce 0: loss do CAD > 0 sobrescreve o do BOM no Salvar);
//   · cópias (Replicar, Duplicar, Importar de modelo) mantêm o loss da ORIGEM;
//   · padrão ainda carregando / com erro / loja sem padrão = a linha nasce 0, como antes (e o campo continua editável).
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { rpcMock, maybeSingleMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(() => Promise.resolve({ data: null, error: null })),
  maybeSingleMock: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: maybeSingleMock }), in: () => Promise.resolve({ data: [], error: null }) }) }),
    rpc: rpcMock,
  },
}));
vi.mock("@/hooks/useActiveTenantId", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useActiveTenantId")>()),
  useActiveTenantId: () => "loja-1",
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { useLossPadrao } from "@/hooks/useLossPadrao";
import { useFichaBom } from "@/components/planejamento/planejamento-detail/ficha/useFichaBom";
import type { FichaDados } from "@/components/planejamento/planejamento-detail/ficha/useFichaDados";
import {
  aviamentoNovo, blocosTecidosIniciais, comLossDeNascimento, hidratarAviamentos, hidratarBlocos, hidratarEtiquetas, insumoNovo,
} from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import { sincronizarCadComBlocos, hidratarCad } from "@/components/planejamento/planejamento-detail/ficha/ficha-cad";
import { gravarBomCompletoDuplicado, gravarTecidosIniciais } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { construirCopia, type ModeloParaCopia, type Selecao } from "@/components/desenvolvimento/importar/importar-copia";
import {
  aplicarInsumosPadraoEmLote, linhasParaRascunho, payloadInsumosIniciais, validarInsumosRascunho,
} from "@/lib/insumos-iniciais";
import { matchesTable } from "@/lib/realtime-invalidation-map";
import { novoMaterial } from "@/components/plan-tecido/ModelCard";
import {
  makeEmptyBlocks, recomputeAviamento, recomputeEtiqueta,
  type AviamentoRow, type EtiquetaInfo, type ModeloEtiquetaRow, type TecidoBlock,
} from "@/components/desenvolvimento/modelo-detail/types";
import { IP_IDS } from "../fixtures/insumos-padrao-casos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const ROOT = process.cwd() + "/";
const ler = (p: string) => readFileSync(ROOT + p, "utf8");

const A1 = "artigo-1";
const A2 = "artigo-2";
const { E1, C1 } = IP_IDS;

const bloco = (tipo: TecidoBlock["tipo"], numero: number, patch: Partial<TecidoBlock> = {}): TecidoBlock => ({
  ...makeEmptyBlocks().find((b) => b.tipo === tipo && b.numero === numero)!, ...patch,
});

// ── 1. o hook ───────────────────────────────────────────────────────────────────────────────────────────────────────
describe("useLossPadrao — lê tenant_config.loss_padrao; undefined = ainda não sei (a linha nasce 0, como antes)", () => {
  let root: Root | null = null;
  afterEach(() => { act(() => { root?.unmount(); }); root = null; maybeSingleMock.mockReset(); });

  async function ler_(resposta: unknown): Promise<{ valor: () => number | undefined; qc: QueryClient }> {
    maybeSingleMock.mockImplementation(() => (resposta instanceof Promise ? resposta : Promise.resolve(resposta)));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let atual: number | undefined = -1;
    function Harness() { atual = useLossPadrao(); return null; }
    const el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness))); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    return { valor: () => atual, qc };
  }

  it("loja com padrão 5 → 5 (queryKey com a loja)", async () => {
    const r = await ler_({ data: { loss_padrao: 5 }, error: null });
    expect(r.valor()).toBe(5);
    expect(r.qc.getQueryCache().find({ queryKey: ["tenant_config", "loss_padrao", "loja-1"] })).toBeTruthy();
  });
  it("o numeric chega como texto: '5.50' → 5,5", async () => {
    expect((await ler_({ data: { loss_padrao: "5.50" }, error: null })).valor()).toBe(5.5);
  });
  it("padrão 0 explícito → 0; loja SEM padrão (null / sem linha) → 0 (igual a hoje)", async () => {
    expect((await ler_({ data: { loss_padrao: 0 }, error: null })).valor()).toBe(0);
    expect((await ler_({ data: { loss_padrao: null }, error: null })).valor()).toBe(0);
    expect((await ler_({ data: null, error: null })).valor()).toBe(0);
  });
  it("erro de rede → undefined (a linha nasce 0 e a tela nunca trava)", async () => {
    expect((await ler_({ data: null, error: { message: "rede" } })).valor()).toBeUndefined();
  });
  it("ainda carregando → undefined", async () => {
    const r = await ler_(new Promise(() => {}));
    expect(r.valor()).toBeUndefined();
  });
  it("a key `tenant_config` já casa no realtime (salvar a Config da Loja ou outra pessoa mexer refaz a leitura) — sem token extra", () => {
    expect(matchesTable("tenant_config", ["tenant_config", "loss_padrao", "loja-1"])).toBe(true);
  });
});

// ── 2. fábricas puras ───────────────────────────────────────────────────────────────────────────────────────────────
describe("fábricas da linha nova: com padrão 5 → 5; sem padrão → 0 (como antes)", () => {
  it("Plan. Tecido — `novoMaterial` (+ tecido / + forro)", () => {
    expect(novoMaterial([], "tecido", 5)).toMatchObject({ tipo: "tecido", numero: 1, artigo_id: null, consumo: 0, loss_percent: 5 });
    expect(novoMaterial([], "forro", 5).loss_percent).toBe(5);
    expect(novoMaterial([], "tecido").loss_percent).toBe(0);
    expect(novoMaterial([], "tecido", undefined).loss_percent).toBe(0);
  });
  it("Sheet › Aviamentos / Insumos '+ linha' e o '+ insumo' do '+ Novo' (`aviamentoNovo` / `insumoNovo`)", () => {
    expect(aviamentoNovo(5)).toEqual({ aviamento_id: null, variante_aviamento_id: null, consumo: 0, loss_percent: 5, custo_previsto: 0 });
    expect(insumoNovo(5)).toEqual({ etiqueta_id: null, cor_id: null, consumo: 0, loss_percent: 5, custo_previsto: 0 });
    expect(aviamentoNovo().loss_percent).toBe(0);
    expect(insumoNovo(undefined).loss_percent).toBe(0);
    // valor ruim nunca vira perda estranha (mesma régua do `lossInicial`: 0..100, 2 casas)
    expect(insumoNovo(Number.NaN).loss_percent).toBe(0);
    expect(insumoNovo(-3).loss_percent).toBe(0);
    expect(insumoNovo(150).loss_percent).toBe(100);
  });
  it("'+ Novo' — BOM inicial dos tecidos planejados (`blocosTecidosIniciais`)", () => {
    expect(blocosTecidosIniciais([A1, "", A2], 5).map((t) => [t.artigo_id, t.numero, t.consumo, t.loss_percent])).toEqual([[A1, 1, 0, 5], [A2, 2, 0, 5]]);
    expect(blocosTecidosIniciais([A1, A2]).map((t) => t.loss_percent)).toEqual([0, 0]);
    expect(blocosTecidosIniciais([A1], undefined)[0].loss_percent).toBe(0);
  });
  it("'+ Novo' — insumos padrão no rascunho (`linhasParaRascunho`) nascem com o padrão e o custo previsto já sai COM a perda", () => {
    const catalogo: Record<string, EtiquetaInfo> = { [E1]: { id: E1, nome: "ETQ", formato_tamanho: "nenhum", preco: 2, variantes: [{ cor_id: C1, cor_nome: "c", preco: null }] } };
    const sem = linhasParaRascunho([{ etiqueta_id: E1, cor_id: C1, consumo: 3 }], catalogo);
    expect(sem.map((r) => [r.loss_percent, r.custo_previsto])).toEqual([[0, 6]]);
    const com = linhasParaRascunho([{ etiqueta_id: E1, cor_id: C1, consumo: 3 }], catalogo, 5);
    expect(com.map((r) => [r.loss_percent, r.custo_previsto])).toEqual([[5, 6.3]]);
    expect(payloadInsumosIniciais(com)[0].loss_percent).toBe(5);
  });
  it("'Criar vários cards' — `aplicarInsumosPadraoEmLote` manda o padrão em cada card; sem padrão conhecido OMITE a chave (o servidor aplica o dele)", async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    await aplicarInsumosPadraoEmLote(["a", "b"], [{ etiqueta_id: E1, cor_id: C1, consumo: 2 }], rpc, 5);
    expect(rpc).toHaveBeenNthCalledWith(1, "salvar_insumos_iniciais", { _modelo_id: "a", _linhas: [{ etiqueta_id: E1, cor_id: C1, consumo: 2, loss_percent: 5 }] });
    expect(rpc).toHaveBeenNthCalledWith(2, "salvar_insumos_iniciais", { _modelo_id: "b", _linhas: [{ etiqueta_id: E1, cor_id: C1, consumo: 2, loss_percent: 5 }] });
    rpc.mockClear();
    await aplicarInsumosPadraoEmLote(["a"], [{ etiqueta_id: E1, cor_id: C1, consumo: 2 }], rpc);
    expect(Object.keys(rpc.mock.calls[0][1]._linhas[0])).not.toContain("loss_percent"); // nunca 0 explícito sem saber o padrão (ver loss-padrao-corrida.test.ts)
  });
  it("o custo previsto da linha NOVA já sai com a perda (assim que a pessoa escolhe o item)", () => {
    const av = recomputeAviamento({ ...aviamentoNovo(5), aviamento_id: "av-1", consumo: 2 }, { "av-1": { preco: 10 } });
    expect(av.custo_previsto).toBe(21); // 10 × 2 × 1,05
    const etq: Record<string, EtiquetaInfo> = { [E1]: { id: E1, nome: "ETQ", formato_tamanho: "nenhum", preco: 4, variantes: [] } };
    const ins = recomputeEtiqueta({ ...insumoNovo(5), etiqueta_id: E1, consumo: 5 }, etq);
    expect(ins.custo_previsto).toBe(21); // 4 × 5 × 1,05
  });
});

describe("validarInsumosRascunho — a linha '+ insumo' que nasceu com o padrão e ficou VAZIA não trava o Salvar do card novo", () => {
  const vazia = (loss: number, consumo = 0): ModeloEtiquetaRow => ({ ...insumoNovo(loss), consumo });
  it("sem o padrão informado, a regra de sempre vale (perda ≠ 0 sem insumo escolhido = problema)", () => {
    expect(validarInsumosRascunho([vazia(5)]).problemas).toHaveLength(1);
    expect(validarInsumosRascunho([vazia(0)]).problemas).toEqual([]);
  });
  it("com o padrão 5, a linha vazia que ficou com 5 (o valor de nascimento) é descartada em silêncio, como a de 0 era", () => {
    expect(validarInsumosRascunho([vazia(5)], 5)).toEqual({ linhas: [], problemas: [] });
  });
  it("mas valor DIGITADO numa linha sem insumo continua pedindo o insumo (outra perda, ou qualquer consumo)", () => {
    expect(validarInsumosRascunho([vazia(7)], 5).problemas).toHaveLength(1);
    expect(validarInsumosRascunho([vazia(5, 2)], 5).problemas).toHaveLength(1);
  });
  it("linha COM insumo e perda do padrão segue o caminho normal (vai ao payload)", () => {
    const r = validarInsumosRascunho([{ ...insumoNovo(5), etiqueta_id: E1, cor_id: C1, consumo: 1 }], 5);
    expect(r.problemas).toEqual([]);
    expect(r.linhas.map((l) => l.loss_percent)).toEqual([5]);
  });
});

// ── 3. bloco de tecido da ficha: o 1º artigo num bloco VAZIO ─────────────────────────────────────────────────────────
describe("comLossDeNascimento — escolher o 1º artigo num bloco vazio leva o padrão; o resto fica como está", () => {
  const vazio = bloco("tecido", 1);
  it("bloco vazio + escolhe artigo → o patch ganha o padrão", () => {
    expect(comLossDeNascimento(vazio, { artigo_id: A1, variantes: [] as any }, 5)).toMatchObject({ artigo_id: A1, loss_percent: 5 });
  });
  it("trocar o artigo de um bloco JÁ preenchido → o loss não muda (o patch segue igual, mesma referência)", () => {
    const cheio = bloco("tecido", 1, { artigo_id: A1, loss_percent: 2 });
    const patch = { artigo_id: A2 };
    expect(comLossDeNascimento(cheio, patch, 5)).toBe(patch);
  });
  it("bloco vazio que JÁ tem perda digitada (o campo é editável antes do artigo) → o digitado vale, o padrão não passa por cima", () => {
    const patch = { artigo_id: A1 };
    expect(comLossDeNascimento(bloco("tecido", 1, { loss_percent: 3 }), patch, 5)).toBe(patch);
  });
  it("o patch já traz loss_percent → ele manda", () => {
    const patch = { artigo_id: A1, loss_percent: 1 };
    expect(comLossDeNascimento(vazio, patch, 5)).toBe(patch);
  });
  it("sem padrão (undefined / 0) o patch é EXATAMENTE o de hoje (mesma referência: nenhum efeito colateral novo)", () => {
    const patch = { artigo_id: A1 };
    expect(comLossDeNascimento(vazio, patch, undefined)).toBe(patch);
    expect(comLossDeNascimento(vazio, patch, 0)).toBe(patch);
  });
  it("patch que NÃO escolhe artigo (consumo, limpar artigo, substitutos) fica intocado", () => {
    for (const patch of [{ consumo: 2 }, { artigo_id: null }, { artigoIdsExtra: [A2] }] as Partial<TecidoBlock>[]) {
      expect(comLossDeNascimento(vazio, patch, 5)).toBe(patch);
    }
  });
  it("'ocultar bloco' (`hideBlock`) continua zerando: o código manda loss_percent 0 e não passa pelo padrão", () => {
    const fonte = ler("src/components/planejamento/planejamento-detail/ficha/TecidosBomSecao.tsx");
    const ocultar = fonte.slice(fonte.indexOf("const hideBlock"), fonte.indexOf("return (", fonte.indexOf("const hideBlock")));
    expect(ocultar).toContain("loss_percent: 0");
    expect(ocultar).not.toMatch(/lossPadrao|lossInicial/);
  });
});

// ── 4. wiring no hook do Sheet (useFichaBom de verdade) ────────────────────────────────────────────────────────────────
function dadosMinimos(): FichaDados {
  return {
    artigos: [], artigoMap: {}, artigosForro: [], artigosEntretela: [],
    aviamentos: [], aviamentoMap: {}, etiquetaOpts: [], etiquetaMap: {},
    tamanhos: ["P"], tenantCfg: null, revendaCfg: {} as any,
    tecidosData: undefined, ocLinksData: undefined, frozenPrecos: {},
    aviamentosData: undefined, etiquetasData: undefined, etiquetasDataRef: { current: undefined } as any,
    gradesData: undefined, bomFetching: false, condicoes: {},
    cadExiste: false, cadFetched: false, cadErro: false, cadData: undefined,
  } as unknown as FichaDados;
}

function montarBom(lossPadrao: number | undefined) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let atual!: ReturnType<typeof useFichaBom>;
  function Harness() {
    atual = useFichaBom({ modeloId: null, habilitada: false, dados: dadosMinimos(), tecidosPlanejados: [], proporcoes: {}, setDraftTracked: vi.fn(), lossPadrao });
    return null;
  }
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Harness))); });
  return { bom: () => atual, unmount: () => { act(() => { root.unmount(); }); el.remove(); } };
}
const idxT1 = (b: ReturnType<typeof useFichaBom>) => b.blocks.findIndex((x) => x.tipo === "tecido" && x.numero === 1);

describe("useFichaBom — as 3 linhas novas do Sheet nascem com o padrão", () => {
  it("'+ linha' de Aviamentos e de Insumos", () => {
    const m = montarBom(5);
    act(() => { m.bom().handlers.addAviamento(); });
    act(() => { m.bom().handlers.addEtiqueta(); });
    expect(m.bom().aviamentosState).toEqual([{ aviamento_id: null, variante_aviamento_id: null, consumo: 0, loss_percent: 5, custo_previsto: 0 }]);
    expect(m.bom().etiquetasState).toEqual([{ etiqueta_id: null, cor_id: null, consumo: 0, loss_percent: 5, custo_previsto: 0 }]);
    m.unmount();
  });
  it("sem padrão (carregando / loja sem padrão) as linhas nascem 0, como hoje", () => {
    const m = montarBom(undefined);
    act(() => { m.bom().handlers.addAviamento(); });
    act(() => { m.bom().handlers.addEtiqueta(); });
    expect(m.bom().aviamentosState[0].loss_percent).toBe(0);
    expect(m.bom().etiquetasState[0].loss_percent).toBe(0);
    m.unmount();
  });
  it("1º artigo no bloco vazio → loss 5; trocar depois o artigo (bloco já preenchido) → loss não muda; o digitado vale", () => {
    const m = montarBom(5);
    const i = idxT1(m.bom());
    expect(m.bom().blocks[i].loss_percent).toBe(0);
    act(() => { m.bom().handlers.updateBlock(i, { artigo_id: A1 }); });
    expect(m.bom().blocks[i]).toMatchObject({ artigo_id: A1, loss_percent: 5 });
    act(() => { m.bom().handlers.updateBlock(i, { loss_percent: 2 }); });
    act(() => { m.bom().handlers.updateBlock(i, { artigo_id: A2 }); });
    expect(m.bom().blocks[i]).toMatchObject({ artigo_id: A2, loss_percent: 2 });
    m.unmount();
  });
  it("escolher o artigo NÃO acende o marcador de consumo (#Erro nas etapas seguintes) só porque o padrão entrou — igual a hoje", () => {
    const m = montarBom(5);
    const i = idxT1(m.bom());
    act(() => { m.bom().handlers.updateBlock(i, { artigo_id: A1 }); });
    expect(m.bom().flagsRef.current.consumo).toBe(false);
    act(() => { m.bom().handlers.updateBlock(i, { loss_percent: 3 }); }); // editar a perda de verdade acende, como sempre
    expect(m.bom().flagsRef.current.consumo).toBe(true);
    m.unmount();
  });
  it("loja sem padrão: escolher o artigo deixa loss 0", () => {
    const m = montarBom(undefined);
    const i = idxT1(m.bom());
    act(() => { m.bom().handlers.updateBlock(i, { artigo_id: A1 }); });
    expect(m.bom().blocks[i]).toMatchObject({ artigo_id: A1, loss_percent: 0 });
    m.unmount();
  });
});

// ── 5. [RF-5] a CARGA não reescreve (0 continua 0) ────────────────────────────────────────────────────────────────────
describe("[RF-5] carga: linha gravada com loss 0 continua 0 mesmo com padrão 5 na loja (o padrão nunca entra na hidratação)", () => {
  it("hidratarBlocos / hidratarAviamentos / hidratarEtiquetas", () => {
    const tec = hidratarBlocos({
      tecidos: [{ id: "t1", tipo: "tecido", numero: 1, artigo_id: A1, consumo: 1.5, loss_percent: 0, custo_previsto: 0 }, { id: "t2", tipo: "forro", numero: 1, artigo_id: A2, consumo: 1, loss_percent: null, custo_previsto: 0 }],
      variantes: [], ocLinks: [], planejados: [],
    } as any);
    expect(tec.filter((b) => b.artigo_id).map((b) => b.loss_percent)).toEqual([0, 0]);
    expect(hidratarAviamentos([{ id: "a", aviamento_id: "x", variante_aviamento_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }, { id: "b", aviamento_id: "y", variante_aviamento_id: null, consumo: 1, loss_percent: null, custo_previsto: 0 }]).map((r) => r.loss_percent)).toEqual([0, 0]);
    expect(hidratarEtiquetas([{ id: "e", etiqueta_id: E1, cor_id: null, consumo: 1, loss_percent: 0, custo_previsto: 0 }]).map((r) => r.loss_percent)).toEqual([0]);
  });
  it("o pré-preenchimento do bloco vazio com `tecidos_planejados` (carga, BOM vazio) também fica 0", () => {
    const tec = hidratarBlocos({ tecidos: [], variantes: [], ocLinks: [], planejados: [A1, A2] } as any);
    expect(tec.filter((b) => b.artigo_id).map((b) => b.loss_percent)).toEqual([0, 0]);
  });
  it("as funções de carga não conhecem o padrão (nada de `lossInicial`/`lossPadrao` nelas)", () => {
    const fonte = ler("src/components/planejamento/planejamento-detail/ficha/ficha-calc.ts");
    const carga = fonte.slice(fonte.indexOf("export function hidratarBlocos"), fonte.indexOf("// ── Grade (Dev :1430-1468)"));
    expect(carga.length).toBeGreaterThan(500);
    expect(carga).not.toMatch(/lossInicial|lossPadrao|useLossPadrao/);
  });
});

// ── 6. [RF-6] o CAD nasce 0 ───────────────────────────────────────────────────────────────────────────────────────────
describe("[RF-6] CAD: `loss_percent_cad` nasce 0 (o padrão não entra — loss do CAD > 0 sobrescreve o do BOM no Salvar)", () => {
  const ctx = { artigoMap: { [A1]: { nome: "Linho", preco_por_metro: 30, largura_estimada: 1.4 } }, frozen: {} as Record<string, number> };
  it("bloco do BOM com loss 5 sem linha no CAD → a linha nova do CAD nasce 0/0/0", () => {
    const blocks = makeEmptyBlocks().map((b) => (b.tipo === "tecido" && b.numero === 1 ? { ...b, artigo_id: A1, loss_percent: 5, consumo: 1.2 } : b));
    const out = sincronizarCadComBlocos([], blocks, {}, ctx);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ consumo_cad: 0, loss_percent_cad: 0, custo_cad: 0 });
  });
  it("CAD semeado do BOM (sem CAD no servidor) também nasce 0, mesmo com o BOM em 5%", () => {
    const out = hidratarCad({ cad: null, bomTecidos: [{ id: "t1", tipo: "tecido", numero: 1, artigo_id: A1, consumo: 1.2, loss_percent: 5, custo_previsto: 0 }], bomVariantes: [], artigoMap: ctx.artigoMap, frozen: {} });
    expect(out[0]).toMatchObject({ consumo_cad: 0, loss_percent_cad: 0 });
  });
  it("o código do CAD (ficha-cad.ts) não conhece o padrão", () => {
    expect(ler("src/components/planejamento/planejamento-detail/ficha/ficha-cad.ts")).not.toMatch(/lossInicial|lossPadrao|useLossPadrao/);
  });
});

// ── 7. [RF-7] cópias mantêm o loss da ORIGEM (com padrão diferente) ────────────────────────────────────────────────────
describe("[RF-7] cópias mantêm o loss da origem, qualquer que seja o padrão da loja", () => {
  const origem = (): ModeloParaCopia => ({
    observacoes_tecnicas: "", custos_adicionais: [], proporcoes: {}, obsBlocoLinhas: [], grades: [], gradesComSobraConfirmada: [],
    blocks: makeEmptyBlocks().map((b) => (b.tipo === "tecido" && b.numero === 1 ? { ...b, artigo_id: A1, consumo: 1.5, loss_percent: 5 } : b)),
    aviamentos: [{ aviamento_id: "av-1", variante_aviamento_id: null, consumo: 2, loss_percent: 7, custo_previsto: 0 }] as AviamentoRow[],
    etiquetas: [{ etiqueta_id: E1, cor_id: null, consumo: 1, loss_percent: 3, custo_previsto: 0 }],
  });
  it("Importar de modelo (`construirCopia`): tecido, aviamento e insumo trazem o loss da origem", () => {
    const sel: Selecao = {
      obsTecnica: false, grade: false, custosAdicionais: false, obsBloco: false, aviamentos: true, etiquetas: true,
      tecidos: { tecido: { artigo: true, consumo: true, variantes: false }, forro: { artigo: false, consumo: false, variantes: false }, entretela: { artigo: false, consumo: false, variantes: false } },
    };
    const { patch } = construirCopia(origem(), makeEmptyBlocks(), sel);
    expect(patch.blocks!.find((b) => b.tipo === "tecido" && b.numero === 1)!.loss_percent).toBe(5);
    expect(patch.aviamentos![0].loss_percent).toBe(7);
    expect(patch.etiquetas![0].loss_percent).toBe(3);
  });
  it("Duplicar (`gravarBomCompletoDuplicado`): o payload leva o loss da origem; o fallback sem origem não recebe padrão", async () => {
    rpcMock.mockClear();
    await gravarBomCompletoDuplicado("novo-id", origem());
    const [nome, args] = rpcMock.mock.calls[0] as unknown as [string, any];
    expect(nome).toBe("salvar_card_planejamento_inicial"); // Task 9 (campos obrigatórios), item B: a cópia grava pela porta de criação
    expect(args._bom.tecidos.map((t: any) => t.loss_percent)).toEqual([5]);
    expect(args._bom.aviamentos.map((a: any) => a.loss_percent)).toEqual([7]);
    expect(args._etiquetas.map((e: any) => e.loss_percent)).toEqual([3]);
    // o corpo do Duplicar mora em `@/lib/duplicar-card` (compartilhado com o Mural)
    expect(ler("src/lib/duplicar-card.ts")).toContain("await gravarTecidosIniciais(novo.id, tecidosDaCopia); // fallback");
  });
  it("`gravarTecidosIniciais` ('+ Novo') recebe o padrão e grava os blocos com ele; sem padrão grava 0", async () => {
    rpcMock.mockClear();
    await gravarTecidosIniciais("novo-id", [A1, A2], 5);
    expect((rpcMock.mock.calls[0] as any)[1]._tecidos.map((t: any) => t.loss_percent)).toEqual([5, 5]);
    rpcMock.mockClear();
    await gravarTecidosIniciais("novo-id", [A1]);
    expect((rpcMock.mock.calls[0] as any)[1]._tecidos.map((t: any) => t.loss_percent)).toEqual([0]);
  });
});

// ── 8. ligação nas telas (fonte) ───────────────────────────────────────────────────────────────────────────────────────
describe("ligação nas telas: um hook por tela, valor passado por parâmetro", () => {
  it("Plan. Tecido: a Sheet lê o padrão uma vez e passa a cada ModelCard e ao 'Aplicar tecido/forro'", () => {
    const sheet = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
    expect(sheet).toContain("useLossPadrao()");
    expect(sheet).toMatch(/<ModelCard [\s\S]{0,6000}?lossPadrao=\{lossPadrao\}/);
    expect(sheet).toMatch(/<FormAplicarTecido[\s\S]{0,400}?lossPadrao=\{lossPadrao\}/);
    expect(sheet).toContain("loss_percent: lossInicial(lossPadrao)");
    const card = ler("src/components/plan-tecido/ModelCard.tsx");
    expect(card).toContain('novoMaterial(slot.materiais, "tecido", lossPadrao)');
    expect(card).toContain('novoMaterial(slot.materiais, "forro", lossPadrao)');
    expect(card).not.toContain("useLossPadrao"); // o card só recebe o número (testes que montam o card não precisam de loja)
  });
  it("Planejamento: o Sheet lê UMA vez e leva à ficha, ao rascunho de insumos, ao '+ insumo' e ao Salvar do card novo", () => {
    const det = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(det.match(/useLossPadraoEstado\(\)/g)).toHaveLength(1); // o número sai de `lossEstado.valor`; o estado (resolvido/garantir) vai ao rascunho e ao Salvar
    expect(det).toContain("insumoNovo(lossPadrao)");
    expect(det).toMatch(/useInsumosNovosRascunho\([^)]*lossEstado\)/);
    expect(det).toMatch(/useFichaTecnica\(\{[\s\S]{0,3500}?lossPadrao,/);
    expect(det).toContain("lossPadraoRef");
    const save = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
    expect(save).toContain("gravarTecidosIniciaisComPadrao(idCriado, d.tecidos_planejados, async () => lossDosTecidos)");
    // Task 9 (campos obrigatórios), item B: a leitura do padrão acontece ANTES do INSERT (as portas de criação vão logo depois dele), e o passo dos tecidos só recebe o valor já resolvido.
    expect(save).toContain("await lossParaOSalvar(lossSementeRef?.current, lossPadraoRef?.current?.garantir)");
    expect(save.indexOf("await lossParaOSalvar(lossSementeRef?.current")).toBeLessThan(save.indexOf('supabase.from("modelos").insert(payload)'));
    expect(save).toContain("validarInsumosRascunho(insumosIniciaisRef?.current ?? [], lossPadraoRef?.current?.vistos)");
    const fichaTec = ler("src/components/planejamento/planejamento-detail/ficha/useFichaTecnica.ts");
    expect(fichaTec).toContain("lossPadrao");
    expect(fichaTec).not.toContain("useLossPadrao()");
    expect(ler("src/components/planejamento/planejamento-detail/ficha/useFichaBom.ts")).not.toContain("useLossPadrao()");
  });
  it("'Criar vários cards' lê o padrão e o leva ao lote", () => {
    const rota = ler("src/routes/_authenticated/criacao.planejamento.tsx");
    expect(rota).toContain("useLossPadraoEstado()");
    // Task 9 (campos obrigatórios), item B: o padrão é lido ANTES do INSERT em lote (`lerLossPadraoAntesDoInsert(…, lossEstado.garantir)`) e o lote recebe o valor já resolvido.
    expect(rota).toContain("lerLossPadraoAntesDoInsert(insumosPadrao.linhas.length > 0, lossEstado.garantir)");
    expect(rota).toMatch(/aplicarInsumosPadraoEmLote\(ids, insumosPadrao\.linhas, [^\n]*, lossPadrao\)/);
  });
  it("lugares que FICAM com 0 não conhecem o padrão (Dev só leitura, mini da Peça Teste, makeEmptyBlocks)", () => {
    for (const p of [
      "src/components/desenvolvimento/ModeloDetailPanel.tsx",
      "src/components/desenvolvimento/modelo-detail/ModeloTecidosSection.tsx",
      "src/components/desenvolvimento/modelo-detail/types.ts",
      "src/lib/peca-teste-mini.ts",
    ]) expect(ler(p), p).not.toMatch(/lossInicial|lossPadrao|useLossPadrao/);
  });
});
