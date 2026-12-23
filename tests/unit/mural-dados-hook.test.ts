// @vitest-environment happy-dom
// Mural — `useMuralDados` (Task 3): a leitura do quadro como hook. O que se trava aqui:
//  • queryKey = ["mural-dados", loja, ids ordenados, textos ordenados] (o token que o Realtime invalida);
//  • `enabled` só com loja resolvida E filtro não vazio (sem loja/filtro não lê nada e NÃO finge "quadro vazio": `entrada` fica null);
//  • "Mostrar reprovados" não entra na key: alternar NÃO relê, só reorganiza (useMemo sobre os dados);
//  • 1ª carga com erro = `erro` + "Tentar de novo"; refetch que falha MANTÉM o último quadro bom (docs/regras/colaboracao-e-carga.md).
// Sem @testing-library no projeto: react-dom/client + act (mesmo padrão de card-drafts.test.ts).
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { BrutoMural } from "@/lib/mural/consulta";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const tenant = { tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: vi.fn() };
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => tenant }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
const buscarMural = vi.fn();
vi.mock("@/lib/mural/consulta", async (original) => ({ ...(await original<typeof import("@/lib/mural/consulta")>()), buscarMural: (...a: unknown[]) => buscarMural(...a) }));

import { chaveMuralDados, useMuralDados } from "@/hooks/useMuralDados";

const modeloBruto = (id: string, extra: Record<string, unknown> = {}) => ({
  id, nome: `Peça ${id}`, ref: id, ref_auto: null, origem: "interno", colecao: null, colecao_id: "c1", colecoes: { nome: "FALL 27" },
  subcolecao: null, semana: null, versao: 1, status_planejamento: "em_planejamento", status_desenvolvimento: null,
  lacrado: false, lacrado_em: null, lancado: false, data_lancamento: null, data_lancamento_real: null,
  data_desenho_tecnico: null, data_aprovacao: null, data_piloto1: null,
  fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, fotos_referencia: null, modelo_tecidos: [], ...extra,
});
const BRUTO: BrutoMural = {
  colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda" }], textos: [], subcolecoes: [], semanasSoltas: [],
  modelos: [modeloBruto("ok"), modeloBruto("rep", { status_desenvolvimento: "reprovado" })] as any, artigos: [], lancamentos: [], pedidos: [], resultados: [],
};
const pedido = (id: string, modeloId: string) => ({
  id, modeloId, de: { colecao: "FALL 27", subcolecao: "A", semana: "1" },
  para: { colecaoId: "c1", colecao: "FALL 27", subcolecaoId: "sB", subcolecao: "B", semana: "2" },
  motivo: null, status: "pendente" as const, pedidoPor: "u1", pedidoPorNome: "Ana", pedidoEm: "2026-12-22T10:00:00+00:00",
  decididoPorNome: null, decididoEm: null, motivoDecisao: null, vistoEm: null, vistoPorNome: null,
});

type Filtro = { colecaoIds: string[]; textos: string[] };
function montar(filtroInicial: Filtro, reprovadosInicial = false, vistaInicial?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retryDelay: 0, gcTime: Infinity } } });
  const estado = { filtro: filtroInicial, reprovados: reprovadosInicial, vista: vistaInicial };
  const saida: { atual: ReturnType<typeof useMuralDados>; historico: Array<ReturnType<typeof useMuralDados>> } = { atual: undefined as never, historico: [] };
  function Probe() {
    saida.atual = useMuralDados(estado.filtro, estado.reprovados, estado.vista);
    saida.historico.push(saida.atual);
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = () => act(() => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))); });
  render();
  return {
    saida, qc,
    mudar: (p: Partial<typeof estado>) => { Object.assign(estado, p); render(); },
    esperar: (cond: () => boolean) => act(async () => { await vi.waitFor(() => { if (!cond()) throw new Error("ainda não"); }); }),
    desmontar: () => { act(() => { root.unmount(); }); container.remove(); qc.clear(); },
  };
}
beforeEach(() => {
  buscarMural.mockReset();
  Object.assign(tenant, { tenantId: "loja-1", resolvido: true, erro: false, tentando: false });
  tenant.tentarDeNovo = vi.fn();
});

describe("chaveMuralDados", () => {
  it("['mural-dados', loja, ids ordenados, textos ordenados] — sem alterar o filtro de entrada", () => {
    const f = { colecaoIds: ["b", "a"], textos: ["z", "y"] };
    expect(chaveMuralDados("loja-1", f)).toEqual(["mural-dados", "loja-1", ["a", "b"], ["y", "z"]]);
    expect(f).toEqual({ colecaoIds: ["b", "a"], textos: ["z", "y"] });
    // mesma seleção em outra ordem = mesma key (um só cache)
    expect(chaveMuralDados("loja-1", { colecaoIds: ["a", "b"], textos: ["y", "z"] })).toEqual(chaveMuralDados("loja-1", f));
  });
});

describe("useMuralDados", () => {
  it("filtro vazio: não lê nada e NÃO decide 'quadro vazio' (entrada null, sem carregando, sem erro)", async () => {
    const h = montar({ colecaoIds: [], textos: [] });
    await act(async () => { await Promise.resolve(); });
    expect(buscarMural).not.toHaveBeenCalled();
    expect(h.saida.atual).toMatchObject({ entrada: null, faixas: [], carregando: false, erro: false });
    h.desmontar();
  });

  it("loja ainda não resolvida: não lê e mostra 'carregando'; sem loja resolvida e sem erro, não lê e não carrega", async () => {
    Object.assign(tenant, { tenantId: "", resolvido: false });
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    await act(async () => { await Promise.resolve(); });
    expect(buscarMural).not.toHaveBeenCalled();
    expect(h.saida.atual).toMatchObject({ entrada: null, carregando: true, erro: false });
    Object.assign(tenant, { resolvido: true });
    h.mudar({});
    expect(h.saida.atual).toMatchObject({ entrada: null, carregando: false, erro: false });
    h.desmontar();
  });

  it("falha ao ler a loja = erro (com 'Tentar de novo' da loja)", async () => {
    Object.assign(tenant, { tenantId: "", resolvido: true, erro: true });
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    expect(h.saida.atual).toMatchObject({ entrada: null, carregando: false, erro: true });
    act(() => h.saida.atual.tentarDeNovo());
    expect(tenant.tentarDeNovo).toHaveBeenCalledTimes(1);
    h.desmontar();
  });

  it("carrega: entrada + faixas; reprovado some do quadro e volta com 'Mostrar reprovados' SEM reler", async () => {
    buscarMural.mockResolvedValue(BRUTO);
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    expect(h.saida.atual).toMatchObject({ entrada: null, carregando: true, erro: false });
    await h.esperar(() => h.saida.atual.entrada !== null);
    expect(h.saida.atual.carregando).toBe(false);
    expect(h.saida.atual.entrada!.cards.map((c) => c.id)).toEqual(["ok", "rep"]); // a entrada traz todos (organizarMural filtra)
    expect(h.saida.atual.faixas.map((f) => f.nome)).toEqual(["FALL 27"]);
    expect(buscarMural).toHaveBeenCalledTimes(1);
    expect(buscarMural.mock.calls[0][1]).toEqual({ colecaoIds: ["c1"], textos: [] });

    const so = (s: ReturnType<typeof useMuralDados>) =>
      s.faixas.flatMap((f) => f.paineis.flatMap((p) => p.blocos.flatMap((b) => [...b.novidades.filas, ...b.repeticoes.filas]))).flatMap((fi) => fi.cards.map((c) => c.id)).sort();
    expect(so(h.saida.atual)).toEqual(["ok"]);
    h.mudar({ reprovados: true });
    expect(so(h.saida.atual)).toEqual(["ok", "rep"]);
    expect(h.saida.atual.entrada!.mostrarReprovados).toBe(true);
    expect(buscarMural).toHaveBeenCalledTimes(1); // não releu
    h.desmontar();
  });

  it("pedidosPendentes: {} (sempre o MESMO objeto) enquanto não carregou; depois, os pedidos pendentes por modelo_id — alternar reprovados NÃO refaz o objeto", async () => {
    buscarMural.mockResolvedValue({ ...BRUTO, pedidos: [pedido("p1", "ok"), pedido("p2", "rep")] });
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    const vazio = h.saida.atual.pedidosPendentes;
    expect(vazio).toEqual({});
    await h.esperar(() => h.saida.atual.entrada !== null);
    const lidos = h.saida.atual.pedidosPendentes;
    expect(Object.keys(lidos).sort()).toEqual(["ok", "rep"]);
    expect(lidos.ok).toMatchObject({ id: "p1", modeloId: "ok", status: "pendente" });
    h.mudar({ reprovados: true });
    expect(h.saida.atual.pedidosPendentes).toBe(lidos);   // o mesmo objeto: o contexto do quadro não muda à toa
    h.desmontar();

    // sem filtro (nada lido): o MESMO {} de antes (referência estável entre montagens)
    const h2 = montar({ colecaoIds: [], textos: [] });
    expect(h2.saida.atual.pedidosPendentes).toBe(vazio);
    h2.desmontar();
  });

  it("cache no formato antigo (sem `pedidos`, como o do HMR da prévia) não derruba o quadro: vale {}", async () => {
    const { pedidos: _fora, ...antigo } = BRUTO;
    buscarMural.mockResolvedValue(antigo);
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    await h.esperar(() => h.saida.atual.entrada !== null);
    expect(h.saida.atual.pedidosPendentes).toEqual({});
    h.desmontar();
  });

  it("resultadosTroca (Task 16C): {} (sempre o MESMO objeto) enquanto não carregou; depois, a LISTA de resultados não confirmados por modelo_id (do mais recente ao mais antigo) — alternar reprovados NÃO refaz o objeto", async () => {
    const resultado = (id: string, modeloId: string, status: "aprovado" | "recusado") => ({ ...pedido(id, modeloId), status, decididoPorNome: "Bia", decididoEm: "2026-12-22T11:00:00+00:00" });
    buscarMural.mockResolvedValue({
      ...BRUTO,
      pedidos: [pedido("p9", "rep")],   // o pendente continua no seu campo
      resultados: [resultado("p1", "ok", "recusado"), resultado("p2", "ok", "aprovado"), resultado("p3", "rep", "recusado")],
    });
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    const vazio = h.saida.atual.resultadosTroca;
    expect(vazio).toEqual({});
    await h.esperar(() => h.saida.atual.entrada !== null);
    const lidos = h.saida.atual.resultadosTroca;
    expect(Object.keys(lidos).sort()).toEqual(["ok", "rep"]);
    expect(lidos.ok.map((x) => [x.id, x.status])).toEqual([["p2", "aprovado"], ["p1", "recusado"]]);   // dois no mesmo card: os DOIS, o mais recente (o último da consulta) primeiro
    expect(lidos.rep.map((x) => x.id)).toEqual(["p3"]);
    expect(Object.keys(h.saida.atual.pedidosPendentes)).toEqual(["rep"]);   // pendente e resultado não se misturam
    h.mudar({ reprovados: true });
    expect(h.saida.atual.resultadosTroca).toBe(lidos);
    h.desmontar();

    const h2 = montar({ colecaoIds: [], textos: [] });
    expect(h2.saida.atual.resultadosTroca).toBe(vazio);   // sem filtro (nada lido): o MESMO {} de antes
    h2.desmontar();
  });

  it("cache no formato antigo (sem `resultados`) também vale {}", async () => {
    const { resultados: _fora, ...antigo } = BRUTO;
    buscarMural.mockResolvedValue(antigo);
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    await h.esperar(() => h.saida.atual.entrada !== null);
    expect(h.saida.atual.resultadosTroca).toEqual({});
    h.desmontar();
  });

  it("ordem dos ids no filtro não refaz a leitura (mesma key)", async () => {
    buscarMural.mockResolvedValue(BRUTO);
    const h = montar({ colecaoIds: ["a", "b"], textos: [] });
    await h.esperar(() => h.saida.atual.entrada !== null);
    h.mudar({ filtro: { colecaoIds: ["b", "a"], textos: [] } });
    await act(async () => { await Promise.resolve(); });
    expect(buscarMural).toHaveBeenCalledTimes(1);
    h.desmontar();
  });

  it("1ª carga com erro: erro = true (não vira quadro vazio); 'Tentar de novo' lê de novo e recupera", async () => {
    buscarMural.mockRejectedValueOnce(new Error("rede")).mockRejectedValueOnce(new Error("rede")).mockResolvedValue(BRUTO);
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    await h.esperar(() => h.saida.atual.erro);
    expect(h.saida.atual).toMatchObject({ entrada: null, faixas: [], carregando: false, erro: true });
    act(() => h.saida.atual.tentarDeNovo());
    await h.esperar(() => h.saida.atual.entrada !== null);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });

  it("refetch que falha MANTÉM o último quadro bom (sem erro na tela)", async () => {
    buscarMural.mockResolvedValueOnce(BRUTO).mockRejectedValue(new Error("rede"));
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    await h.esperar(() => h.saida.atual.entrada !== null);
    await act(async () => { await h.qc.refetchQueries({ queryKey: ["mural-dados"] }); });
    expect(h.saida.atual.entrada).not.toBeNull();
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });
});

// ───────────────────────── 7d: coleção nova não derruba o quadro ─────────────────────────
describe("useMuralDados — coleção nova em 'todas' mantém o desenho anterior (7d, item 4)", () => {
  const TODAS = "vista:todas";
  const BRUTO2: BrutoMural = {
    ...BRUTO,
    colecoes: [...BRUTO.colecoes, { id: "c2", nome: "WINTER 27", tipo: "poder_venda" }],
    modelos: [...(BRUTO.modelos as any[]), modeloBruto("novo", { colecao_id: "c2", colecoes: { nome: "WINTER 27" } })] as any,
  };
  /** Uma leitura que só termina quando o teste manda (para ver o que a tela mostra ENQUANTO ela anda). */
  function leituraManual(resultado: BrutoMural | Error) {
    let termina!: () => void;
    const espera = new Promise<void>((r) => { termina = r; });
    buscarMural.mockImplementationOnce(async () => { await espera; if (resultado instanceof Error) throw resultado; return resultado; });
    return () => act(async () => { termina(); await Promise.resolve(); });
  }

  it("a lista de coleções cresce com o quadro pronto: NUNCA volta a 'carregando', mostra o mesmo desenho até a leitura nova chegar, e então troca", async () => {
    buscarMural.mockResolvedValueOnce(BRUTO);
    const h = montar({ colecaoIds: ["c1"], textos: [] }, false, TODAS);
    await h.esperar(() => h.saida.atual.entrada !== null);
    const antes = h.saida.atual;
    const rendersAntes = h.saida.historico.length;

    const terminar = leituraManual(BRUTO2);
    h.mudar({ filtro: { colecaoIds: ["c1", "c2"], textos: [] } });
    expect(buscarMural).toHaveBeenCalledTimes(2); // pediu a leitura nova
    expect(h.saida.atual.carregando).toBe(false);
    expect(h.saida.atual.erro).toBe(false);
    expect(h.saida.atual.entrada).toBe(antes.entrada); // o MESMO desenho, não uma cópia
    expect(h.saida.atual.faixas).toBe(antes.faixas);

    await terminar();
    await h.esperar(() => h.saida.atual.entrada !== antes.entrada);
    expect(h.saida.atual.entrada!.cards.map((c) => c.id).sort()).toEqual(["novo", "ok", "rep"]);
    expect(h.saida.atual.faixas.map((f) => f.nome)).toEqual(["FALL 27", "WINTER 27"]);
    // em nenhum render do caminho o quadro passou por "carregando" ou ficou sem desenho
    expect(h.saida.historico.slice(rendersAntes - 1).every((e) => !e.carregando && !e.erro && e.entrada !== null)).toBe(true);
    h.desmontar();
  });

  it("a 1ª carga continua mostrando 'carregando' (com a chave da vista passada) e o erro da 1ª carga continua erro", async () => {
    buscarMural.mockResolvedValueOnce(BRUTO);
    const h = montar({ colecaoIds: ["c1"], textos: [] }, false, TODAS);
    expect(h.saida.atual).toMatchObject({ entrada: null, carregando: true, erro: false });
    await h.esperar(() => h.saida.atual.entrada !== null);
    h.desmontar();

    buscarMural.mockReset();
    buscarMural.mockRejectedValue(new Error("rede"));
    const h2 = montar({ colecaoIds: ["c1"], textos: [] }, false, TODAS);
    await h2.esperar(() => h2.saida.atual.erro);
    expect(h2.saida.atual).toMatchObject({ entrada: null, faixas: [], carregando: false, erro: true });
    h2.desmontar();
  });

  it("trocar de seleção (outra chave da vista) NÃO mantém o desenho de outra seleção: volta a 'carregando'", async () => {
    buscarMural.mockResolvedValueOnce(BRUTO);
    const h = montar({ colecaoIds: ["c1"], textos: [] }, false, "vista:id:c1");
    await h.esperar(() => h.saida.atual.entrada !== null);
    leituraManual(BRUTO2);
    h.mudar({ filtro: { colecaoIds: ["c1", "c2"], textos: [] }, vista: "vista:id:c1,id:c2" });
    expect(h.saida.atual).toMatchObject({ entrada: null, faixas: [], carregando: true, erro: false });
    h.desmontar();
  });

  it("sem a chave da vista o comportamento é o de sempre (quem não pede não ganha o desenho antigo)", async () => {
    buscarMural.mockResolvedValueOnce(BRUTO);
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    await h.esperar(() => h.saida.atual.entrada !== null);
    leituraManual(BRUTO2);
    h.mudar({ filtro: { colecaoIds: ["c1", "c2"], textos: [] } });
    expect(h.saida.atual).toMatchObject({ entrada: null, carregando: true });
    h.desmontar();
  });

  it("outra loja com a mesma chave da vista NUNCA mostra o desenho da loja anterior", async () => {
    buscarMural.mockResolvedValueOnce(BRUTO);
    const h = montar({ colecaoIds: ["c1"], textos: [] }, false, TODAS);
    await h.esperar(() => h.saida.atual.entrada !== null);
    leituraManual(BRUTO2);
    Object.assign(tenant, { tenantId: "loja-2" });
    h.mudar({ filtro: { colecaoIds: ["x1"], textos: [] } });
    expect(h.saida.atual).toMatchObject({ entrada: null, faixas: [], carregando: true });
    Object.assign(tenant, { tenantId: "loja-1" });
    h.desmontar();
  });

  it("a leitura nova FALHA: o desenho antigo vale só enquanto ela anda; falhou = erro com 'Tentar de novo', e o erro NÃO some durante a nova tentativa (o quadro velho não volta); recuperou = quadro novo", async () => {
    buscarMural.mockResolvedValueOnce(BRUTO).mockRejectedValueOnce(new Error("rede")).mockRejectedValueOnce(new Error("rede"));
    const terminar = leituraManual(BRUTO2); // a 4ª leitura (a nova tentativa do "Tentar de novo") só termina quando o teste manda
    const h = montar({ colecaoIds: ["c1"], textos: [] }, false, TODAS);
    await h.esperar(() => h.saida.atual.entrada !== null);
    h.mudar({ filtro: { colecaoIds: ["c1", "c2"], textos: [] } });
    await h.esperar(() => h.saida.atual.erro);
    expect(h.saida.atual).toMatchObject({ entrada: null, faixas: [], carregando: false, erro: true });

    const rendersAntes = h.saida.historico.length;
    act(() => h.saida.atual.tentarDeNovo());
    // O TanStack v5 avisa quem observa por `setTimeout(0)`: só uma MACROTAREFA mostra o estado da tentativa (um `await Promise.resolve()` ainda lê o estado de antes).
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(buscarMural).toHaveBeenCalledTimes(4); // a nova tentativa está ANDANDO (e não termina até o teste mandar)
    // durante a tentativa: o erro continua na tela e o desenho antigo NÃO volta calado, em NENHUM render desde o clique
    expect(h.saida.atual).toMatchObject({ entrada: null, faixas: [], carregando: false, erro: true });
    expect(h.saida.historico.slice(rendersAntes).every((e) => e.entrada === null && e.faixas.length === 0 && e.erro && !e.carregando)).toBe(true);

    await terminar();
    await h.esperar(() => h.saida.atual.faixas.length === 2);
    expect(h.saida.atual.faixas.map((f) => f.nome)).toEqual(["FALL 27", "WINTER 27"]);
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });

  it("depois de uma falha RECUPERADA, uma coleção nova em 'todas' volta a manter o desenho anterior (o erro antigo não desliga o 'dado mantido' para sempre)", async () => {
    const BRUTO3: BrutoMural = {
      ...BRUTO2,
      colecoes: [...BRUTO2.colecoes, { id: "c3", nome: "SPRING 28", tipo: "poder_venda" }],
      modelos: [...(BRUTO2.modelos as any[]), modeloBruto("outro", { colecao_id: "c3", colecoes: { nome: "SPRING 28" } })] as any,
    };
    // 1ª leitura ok; a 2ª (coleção nova) falha 2× (leitura + 1 retry); o "Tentar de novo" dá certo; a 5ª (outra coleção nova) só termina quando o teste manda
    buscarMural.mockResolvedValueOnce(BRUTO).mockRejectedValueOnce(new Error("rede")).mockRejectedValueOnce(new Error("rede")).mockResolvedValueOnce(BRUTO2);
    const terminar = leituraManual(BRUTO3);
    const h = montar({ colecaoIds: ["c1"], textos: [] }, false, TODAS);
    await h.esperar(() => h.saida.atual.entrada !== null);
    h.mudar({ filtro: { colecaoIds: ["c1", "c2"], textos: [] } });
    await h.esperar(() => h.saida.atual.erro);
    act(() => h.saida.atual.tentarDeNovo());
    await h.esperar(() => h.saida.atual.faixas.length === 2); // recuperou: quadro com as 2 coleções
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    const recuperado = h.saida.atual;
    const rendersAntes = h.saida.historico.length;

    h.mudar({ filtro: { colecaoIds: ["c1", "c2", "c3"], textos: [] } }); // chegou mais uma coleção, com o quadro pronto
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(buscarMural).toHaveBeenCalledTimes(5); // a leitura da chave nova está ANDANDO
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    expect(h.saida.atual.entrada).toBe(recuperado.entrada); // o MESMO desenho, sem passar por "carregando" nem por erro
    expect(h.saida.atual.faixas).toBe(recuperado.faixas);
    expect(h.saida.historico.slice(rendersAntes).every((e) => !e.carregando && !e.erro && e.entrada === recuperado.entrada)).toBe(true);

    await terminar();
    await h.esperar(() => h.saida.atual.faixas.length === 3);
    expect(h.saida.atual.faixas.map((f) => f.nome)).toEqual(["FALL 27", "SPRING 28", "WINTER 27"]); // a ordem das faixas é alfabética
    expect(h.saida.atual).toMatchObject({ carregando: false, erro: false });
    h.desmontar();
  });
});

describe("useMuralDados — aparência (Task 12C)", () => {
  const ap = (id: string, tamanhoTitulo: "P" | "M" | "G" | "GG", rev = 1) => ({
    id, colecaoId: "c1", subcolecaoId: "s1", alvo: "painel" as const, corFundo: null, corTitulo: null, fonteTitulo: null, tamanhoTitulo, rev,
  });

  it("aparencias: [] (sempre a MESMA lista) enquanto não carregou; depois, a lida; cache no formato antigo (sem o campo) também vale []", async () => {
    buscarMural.mockResolvedValue({ ...BRUTO, aparencias: [ap("a1", "G")] });
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    const vazia = h.saida.atual.aparencias;
    expect(vazia).toEqual([]);
    await h.esperar(() => h.saida.atual.entrada !== null);
    expect(h.saida.atual.aparencias).toEqual([ap("a1", "G")]);
    // a aparência fica FORA da EntradaMural
    expect(Object.keys(h.saida.atual.entrada!)).not.toContain("aparencias");
    h.desmontar();

    buscarMural.mockResolvedValue(BRUTO);   // sem o campo (cache de antes)
    const h2 = montar({ colecaoIds: ["c1"], textos: [] });
    await h2.esperar(() => h2.saida.atual.entrada !== null);
    expect(h2.saida.atual.aparencias).toEqual([]);
    expect(h2.saida.atual.aparencias).toBe(vazia);   // a MESMA lista vazia
    h2.desmontar();
  });

  it("uma releitura em que SÓ a aparência mudou mantém a MESMA referência de entrada e de faixas (o quadro não se refaz)", async () => {
    buscarMural.mockResolvedValue({ ...BRUTO, aparencias: [ap("a1", "P", 1)] });
    const h = montar({ colecaoIds: ["c1"], textos: [] });
    await h.esperar(() => h.saida.atual.entrada !== null);
    const antes = h.saida.atual;
    expect(antes.aparencias).toEqual([ap("a1", "P", 1)]);

    // a releitura traz objetos NOVOS para tudo (como o banco faz), com a aparência mudada; o React Query mantém a referência do que não mudou
    buscarMural.mockImplementation(async () => JSON.parse(JSON.stringify({ ...BRUTO, aparencias: [ap("a1", "GG", 2)] })));
    await act(async () => { await h.qc.invalidateQueries({ queryKey: ["mural-dados"] }); });
    await h.esperar(() => h.saida.atual.aparencias[0]?.rev === 2);
    expect(h.saida.atual.aparencias).toEqual([ap("a1", "GG", 2)]);
    expect(h.saida.atual.faixas).toBe(antes.faixas);
    expect(h.saida.atual.entrada).toBe(antes.entrada);
    expect(buscarMural).toHaveBeenCalledTimes(2);
    h.desmontar();
  });
});
