// @vitest-environment happy-dom
// Deploy E (b) segurança, Tarefa 5 — card com produto (Acabado/Importado) em PEDIDO DE COMPRA não se exclui. O banco recusa (`42501 card_com_oc`, DETAIL = nº da OC; Tarefa 4);
// as telas não deixam chegar lá: o Excluir do Sheet e da lista ficam desabilitados com o motivo, o lote separa os "com OC" ANTES do DELETE e o "Limpar slot" do Plan. Tecido
// também. Decisão do dono (27/dez): a frase é exata e vale OC encomendada e recebida. Leitura que falha NUNCA vira "sem OC": o Excluir fica travado com "Tentar de novo".
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import {
  TEXTO_EXCLUIR_LACRADO, TEXTO_OC_CONFERINDO, TEXTO_OC_NAO_CONFERIDA, TEXTO_SO_LEITURA,
  aoFalharExcluirEmLote, aoRecusarCardComOc, dividirParaExcluir, ehRecusaCardComOc, excluirCardsEmLote, motivoExcluirTravado,
  portaoConferenciaOc, textoCardComOc, textoConfirmarExclusaoEmLote, textoNaoExcluidos,
} from "@/lib/lacrado-excluir";
import { mensagemErro } from "@/lib/erro-mensagem";
import { textoExcluirTravado } from "@/lib/integracao/trava";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ler = (p: string) => readFileSync(p, "utf8");
const ids = (...x: string[]) => (id: string) => x.includes(id);
const FRASE = (n: string) => `Este card tem produto em pedido de compra (OC nº ${n}). Para excluir o card, tire antes o produto da OC.`;

describe("textoCardComOc — a frase EXATA do dono", () => {
  it("com número", () => {
    expect(textoCardComOc("12")).toBe("Este card tem produto em pedido de compra (OC nº 12). Para excluir o card, tire antes o produto da OC.");
    expect(textoCardComOc("DMARVE-00002")).toBe(FRASE("DMARVE-00002"));
  });
  it("sem número (null, vazio ou só espaço): a mesma frase sem o parêntese", () => {
    const sem = "Este card tem produto em pedido de compra. Para excluir o card, tire antes o produto da OC.";
    expect(textoCardComOc(null)).toBe(sem);
    expect(textoCardComOc(undefined)).toBe(sem);
    expect(textoCardComOc("")).toBe(sem);
    expect(textoCardComOc("  ")).toBe(sem);
  });
});

describe("mensagemErro — `42501 card_com_oc` lê o número no DETAIL", () => {
  it("com o DETAIL: a frase com o número", () => {
    expect(mensagemErro({ code: "42501", message: "card_com_oc", details: "DMARVE-00002", hint: "Vestido Lia" }, "x")).toBe(FRASE("DMARVE-00002"));
  });
  it("o PostgREST pode devolver o erro dentro de `error`", () => {
    expect(mensagemErro({ error: { code: "42501", message: "card_com_oc", details: "7" } }, "x")).toBe(FRASE("7"));
  });
  it("sem DETAIL (card de outra loja / função antiga): a frase sem o parêntese, nunca o texto genérico de permissão", () => {
    const t = mensagemErro({ code: "42501", message: "card_com_oc", details: "" }, "x");
    expect(t).toBe(textoCardComOc(null));
    expect(t).not.toMatch(/permissão/i);
  });
  it("outro 42501 continua com o texto de sempre; o do Lacrado não muda", () => {
    expect(mensagemErro({ code: "42501", message: "algo_novo" }, "x")).toBe("Você não tem permissão para esta ação.");
    expect(mensagemErro({ code: "42501", message: "lacrado_card_excluir", details: "Bia", hint: "Vestido Lia" }, "x")).toMatch(/fechado \(Lacrado\)/);
  });
  it("ehRecusaCardComOc reconhece só essa recusa", () => {
    expect(ehRecusaCardComOc({ code: "42501", message: "card_com_oc", details: "1" })).toBe(true);
    expect(ehRecusaCardComOc({ error: { code: "42501", message: "card_com_oc" } })).toBe(true);
    expect(ehRecusaCardComOc({ code: "42501", message: "lacrado_card_excluir" })).toBe(false);
    expect(ehRecusaCardComOc({ code: "P0001", message: "card_com_oc" })).toBe(false);
    expect(ehRecusaCardComOc(null)).toBe(false);
  });
});

describe("motivoExcluirTravado — ordem: só leitura → Integração → Lacrado → OC", () => {
  const integracao = textoExcluirTravado("integrado");
  it("só OC: a frase da OC com o número", () => expect(motivoExcluirTravado({ integracao: null, fechado: false, comOc: "12" })).toBe(FRASE("12")));
  it("OC com número vazio AINDA é OC (não vira 'sem OC'): a frase sem o parêntese", () => {
    expect(motivoExcluirTravado({ integracao: null, fechado: false, comOc: "" })).toBe(textoCardComOc(null));
  });
  it("sem OC (null/undefined): nada muda", () => {
    expect(motivoExcluirTravado({ integracao: null, fechado: false, comOc: null })).toBeNull();
    expect(motivoExcluirTravado({ integracao: null, fechado: false })).toBeNull();
    expect(motivoExcluirTravado({ integracao: null, fechado: true })).toBe(TEXTO_EXCLUIR_LACRADO);
  });
  it("o Lacrado vence a OC; a Integração vence os dois; só leitura vence tudo", () => {
    expect(motivoExcluirTravado({ integracao: null, fechado: true, comOc: "12" })).toBe(TEXTO_EXCLUIR_LACRADO);
    expect(motivoExcluirTravado({ integracao, fechado: true, comOc: "12" })).toBe(integracao);
    expect(motivoExcluirTravado({ integracao, fechado: true, comOc: "12", leitura: true })).toBe(TEXTO_SO_LEITURA);
    expect(motivoExcluirTravado({ integracao: null, fechado: false, comOc: "12", leitura: true })).toBe(TEXTO_SO_LEITURA);
  });
});

describe("dividirParaExcluir — o grupo `comOc` (cada card uma vez, na ordem dos motivos)", () => {
  it("separa o que exclui, a Integração, o fechado e o com OC", () => {
    const d = dividirParaExcluir(["a", "b", "c", "d", "e"], { integracao: ids("b"), fechado: ids("c"), comOc: ids("d") });
    expect(d).toEqual({ excluir: ["a", "e"], travadosIntegracao: ["b"], fechados: ["c"], comOc: ["d"] });
  });
  it("card lacrado E com OC conta SÓ como fechado; Integração E OC conta só como Integração; id repetido conta uma vez", () => {
    const d = dividirParaExcluir(["a", "a", "b", "c"], { integracao: ids("c"), fechado: ids("a"), comOc: ids("a", "b", "c") });
    expect(d).toEqual({ excluir: [], travadosIntegracao: ["c"], fechados: ["a"], comOc: ["b"] });
  });
  it("ninguém com OC: o grupo vem vazio", () => {
    expect(dividirParaExcluir(["a"], { integracao: ids(), fechado: ids(), comOc: ids() })).toEqual({ excluir: ["a"], travadosIntegracao: [], fechados: [], comOc: [] });
  });
});

describe("os 2 textos do lote contam os cards com produto em pedido de compra", () => {
  it("textoNaoExcluidos: o aviso do fim do lote", () => {
    expect(textoNaoExcluidos({ travadosIntegracao: [], fechados: [], comOc: ["a", "b"] })).toBe("2 card(s) com produto em pedido de compra não foram excluídos (tire antes o produto da OC).");
    expect(textoNaoExcluidos({ travadosIntegracao: ["a"], fechados: ["b"], comOc: ["c"] })).toBe(
      "1 produto(s) integrável/integrado não foram excluídos (travados pela Integração). 1 produto(s) fechado(s) (lacrado) não foram excluídos: reabra o lacrado para excluir. 1 card(s) com produto em pedido de compra não foram excluídos (tire antes o produto da OC).",
    );
    expect(textoNaoExcluidos({ travadosIntegracao: [], fechados: [], comOc: [] })).toBeNull();
  });
  it("textoConfirmarExclusaoEmLote: parte fica → diz quantos e por quê", () => {
    const t = textoConfirmarExclusaoEmLote({ excluir: ["a"], travadosIntegracao: [], fechados: [], comOc: ["b", "c"] });
    expect(t.podeExcluir).toBe(true);
    expect(t.titulo).toBe("Excluir 1 card(s)?");
    expect(t.descricao).toContain("2 com produto em pedido de compra (tire antes o produto da OC)");
    expect(t.descricao).toMatch(/Não serão excluídos/);
  });
  it("textoConfirmarExclusaoEmLote: só com OC → sem botão Excluir, o motivo à vista", () => {
    const t = textoConfirmarExclusaoEmLote({ excluir: [], travadosIntegracao: [], fechados: [], comOc: ["b"] });
    expect(t.podeExcluir).toBe(false);
    expect(t.titulo).not.toMatch(/Excluir \d/);
    expect(t.descricao).toContain("1 com produto em pedido de compra (tire antes o produto da OC)");
    expect(t.cancelar).toBe("Fechar");
  });
  it("sem ninguém com OC o diálogo não menciona pedido de compra", () => {
    const t = textoConfirmarExclusaoEmLote({ excluir: ["a"], travadosIntegracao: [], fechados: ["b"], comOc: [] });
    expect(t.descricao).not.toMatch(/pedido de compra/);
  });
});

describe("excluirCardsEmLote — separa os 'com OC' ANTES do DELETE", () => {
  it("manda ao banco só os que saem e devolve as 4 contas", async () => {
    const deletar = vi.fn(async () => ({ error: null as unknown }));
    const r = await excluirCardsEmLote({ ids: ["a", "b", "c", "d"], integracao: ids("b"), fechado: ids("c"), comOc: ids("d"), deletar });
    expect(deletar).toHaveBeenCalledWith(["a"]);
    expect(r).toEqual({ excluidos: 1, travados: ["b"], fechados: ["c"], comOc: ["d"] });
  });
  it("todos com OC: NÃO chama o banco", async () => {
    const deletar = vi.fn(async () => ({ error: null as unknown }));
    const r = await excluirCardsEmLote({ ids: ["a", "b"], integracao: ids(), fechado: ids(), comOc: ids("a", "b"), deletar });
    expect(deletar).not.toHaveBeenCalled();
    expect(r).toEqual({ excluidos: 0, travados: [], fechados: [], comOc: ["a", "b"] });
  });
  it("CORRIDA: a OC nasceu entre a leitura e o DELETE — o banco recusa o lote inteiro e o MESMO erro sobe (a tela traduz com o nº da OC)", async () => {
    const recusa = { code: "42501", message: "card_com_oc", details: "DMARVE-00002", hint: "Vestido Lia" };
    const deletar = vi.fn(async () => ({ error: recusa as unknown }));
    await expect(excluirCardsEmLote({ ids: ["a", "b"], integracao: ids(), fechado: ids(), comOc: ids(), deletar })).rejects.toBe(recusa);
    expect(mensagemErro(recusa, "Erro ao excluir os cards")).toBe(FRASE("DMARVE-00002"));
  });
});

describe("a recusa relê o que a tela mostra", () => {
  it("aoRecusarCardComOc invalida o prefixo das consultas de pedido de compra (todas as telas)", () => {
    const qc = { invalidateQueries: vi.fn() };
    aoRecusarCardComOc(qc as never);
    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["cards-com-oc"] });
  });
  it("aoFalharExcluirEmLote relê a lista E o pedido de compra (a OC pode ter chegado no meio)", () => {
    const qc = { invalidateQueries: vi.fn() };
    aoFalharExcluirEmLote(qc as never);
    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["modelos-planejamento"] });
    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["cards-com-oc"] });
  });
});

describe("portaoConferenciaOc — leitura que não chegou NÃO libera o Excluir", () => {
  it("pronto: libera, sem aviso", () => {
    expect(portaoConferenciaOc({ pronto: true, erro: false })).toEqual({ liberado: true, aviso: null, tentarDeNovo: false });
  });
  it("carregando: trava, 'Conferindo…', sem 'Tentar de novo'", () => {
    expect(TEXTO_OC_CONFERINDO).toBe("Conferindo os pedidos de compra…");
    expect(portaoConferenciaOc({ pronto: false, erro: false })).toEqual({ liberado: false, aviso: TEXTO_OC_CONFERINDO, tentarDeNovo: false });
  });
  it("erro: trava, o texto do dono e 'Tentar de novo'", () => {
    expect(TEXTO_OC_NAO_CONFERIDA).toBe("Não foi possível conferir os pedidos de compra.");
    expect(portaoConferenciaOc({ pronto: false, erro: true })).toEqual({ liberado: false, aviso: TEXTO_OC_NAO_CONFERIDA, tentarDeNovo: true });
  });
  it("erro vence 'pronto' (nunca libera com a leitura quebrada)", () => {
    expect(portaoConferenciaOc({ pronto: true, erro: true }).liberado).toBe(false);
  });
});

// ── useCardsComOc ───────────────────────────────────────────────────────────────────────────────────────────────────
const sb = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => sb.rpc(...a) } }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));

import { buscarCardsComOc, TAMANHO_BLOCO_CARDS_COM_OC, useCardsComOc } from "@/hooks/useCardsComOc";

describe("buscarCardsComOc — blocos de até 1.000; erro SOBE", () => {
  it("o bloco é 1.000 (o PostgREST corta a resposta em 1.000 linhas sem erro; o banco aceitaria 2.000)", () => expect(TAMANHO_BLOCO_CARDS_COM_OC).toBe(1000));
  it("5.000 ids = 5 chamadas de 1.000 e o mapa junta tudo", async () => {
    const todos = Array.from({ length: 5000 }, (_, i) => `id${String(i).padStart(4, "0")}`);
    const chamar = vi.fn(async (bloco: string[]) => ({ data: bloco.filter((x) => x.endsWith("7")).map((x) => ({ modelo_id: x, oc_numero: `OC-${x}` })), error: null }));
    const m = await buscarCardsComOc(todos, chamar);
    expect(chamar.mock.calls.map((c) => c[0].length)).toEqual([1000, 1000, 1000, 1000, 1000]);
    expect(m.size).toBe(500);
    expect(m.get("id0007")).toBe("OC-id0007");
  });
  it("sem ids: nem chama o banco", async () => {
    const chamar = vi.fn();
    expect((await buscarCardsComOc([], chamar as never)).size).toBe(0);
    expect(chamar).not.toHaveBeenCalled();
  });
  it("UM bloco com erro derruba tudo (nunca devolve o mapa parcial como se fosse 'sem OC')", async () => {
    const erro = { code: "42501", message: "nao_autenticado" };
    const chamar = vi.fn(async (bloco: string[]) => (bloco.includes("z") ? { data: null, error: erro } : { data: [], error: null }));
    const todos = ["a", ...Array.from({ length: 2000 }, (_, i) => `b${i}`), "z"];
    await expect(buscarCardsComOc(todos, chamar)).rejects.toBe(erro);
  });
  it("resposta que não é lista também é erro (nunca 'vazio')", async () => {
    await expect(buscarCardsComOc(["a"], async () => ({ data: null, error: null }))).rejects.toBeInstanceOf(Error);
  });
  it("oc_numero nulo continua sendo OC (vira texto vazio, que a frase mostra sem o parêntese)", async () => {
    const m = await buscarCardsComOc(["a"], async () => ({ data: [{ modelo_id: "a", oc_numero: null }], error: null }));
    expect(m.has("a")).toBe(true);
    expect(m.get("a")).toBe("");
  });
});

let desmontar: Array<() => void> = [];
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; sb.rpc.mockReset(); });

type Leitura = ReturnType<typeof useCardsComOc>;
async function montarHook(listaIds: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const visto: { atual: Leitura | null; todas: Leitura[] } = { atual: null, todas: [] };
  function Sonda({ lista }: { lista: string[] }) {
    const r = useCardsComOc(lista);
    visto.atual = r;
    visto.todas.push(r);
    return null;
  }
  const container = document.createElement("div");
  const root: Root = createRoot(container);
  const renderiza = (lista: string[]) => act(async () => { root.render(createElement(QueryClientProvider, { client: qc }, createElement(Sonda, { lista }))); });
  await renderiza(listaIds);
  desmontar.push(() => { act(() => { root.unmount(); }); });
  // o hook tenta 1 vez a mais (retry: 1, ~1 s) antes de dar erro: quem espera o ERRO passa `1300`
  const espera = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  return { visto, qc, renderiza, espera };
}

describe("useCardsComOc — o que a tela recebe", () => {
  it("sucesso: porId com o nº da OC; pronto; sem erro; chave própria com a loja e os ids ORDENADOS", async () => {
    sb.rpc.mockResolvedValue({ data: [{ modelo_id: "b", oc_numero: "12" }], error: null });
    const { visto, qc, espera } = await montarHook(["c", "b", "a"]);
    await espera();
    expect(visto.atual!.pronto).toBe(true);
    expect(visto.atual!.erro).toBe(false);
    expect(visto.atual!.porId.get("b")).toBe("12");
    expect(visto.atual!.porId.has("a")).toBe(false);
    expect(sb.rpc).toHaveBeenCalledWith("cards_com_oc", { _modelo_ids: ["a", "b", "c"] });
    expect(qc.getQueryCache().getAll().map((q) => q.queryKey)).toEqual([["cards-com-oc", "t1", ["a", "b", "c"]]]);
  });
  it("ainda carregando: NÃO pronto (vazio de 'ainda não sei' não é 'sem OC')", async () => {
    sb.rpc.mockReturnValue(new Promise(() => {}));
    const { visto } = await montarHook(["a"]);
    expect(visto.atual!.pronto).toBe(false);
    expect(visto.atual!.erro).toBe(false);
  });
  it("ERRO de leitura: erro=true, pronto=false, mapa vazio — e o portão trava o Excluir", async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { code: "500", message: "boom" } });
    const { visto, espera } = await montarHook(["a"]);
    await espera(1300);
    expect(visto.atual!.erro).toBe(true);
    expect(visto.atual!.pronto).toBe(false);
    expect(visto.atual!.porId.size).toBe(0);
    expect(portaoConferenciaOc(visto.atual!).liberado).toBe(false);
    expect(portaoConferenciaOc(visto.atual!).tentarDeNovo).toBe(true);
  });
  it("'Tentar de novo' (recarregar) lê outra vez e, dando certo, libera", async () => {
    // 2 falhas seguidas (a 1ª leitura + a tentativa extra do hook) = erro; depois o "Tentar de novo" encontra o banco de volta
    sb.rpc.mockResolvedValueOnce({ data: null, error: { code: "500", message: "boom" } });
    sb.rpc.mockResolvedValueOnce({ data: null, error: { code: "500", message: "boom" } });
    sb.rpc.mockResolvedValue({ data: [], error: null });
    const { visto, espera } = await montarHook(["a"]);
    await espera(1300);
    expect(visto.atual!.erro).toBe(true);
    await act(async () => { await visto.atual!.recarregar(); });
    await espera();
    expect(visto.atual!.erro).toBe(false);
    expect(visto.atual!.pronto).toBe(true);
    expect(portaoConferenciaOc(visto.atual!).liberado).toBe(true);
  });
  it("sem ids (Dialog 'Novo card', vaga sem card): pronto sem consultar o banco", async () => {
    const { visto, espera } = await montarHook([]);
    await espera();
    expect(visto.atual!.pronto).toBe(true);
    expect(visto.atual!.porId.size).toBe(0);
    expect(sb.rpc).not.toHaveBeenCalled();
  });
  it("trocar os ids = outra chave: a leitura da lista antiga NÃO vale para a nova (volta a 'não pronto')", async () => {
    sb.rpc.mockResolvedValueOnce({ data: [{ modelo_id: "a", oc_numero: "1" }], error: null });
    sb.rpc.mockReturnValueOnce(new Promise(() => {}));
    const { visto, renderiza, espera } = await montarHook(["a"]);
    await espera();
    expect(visto.atual!.pronto).toBe(true);
    await renderiza(["a", "novo"]);
    expect(visto.atual!.pronto).toBe(false);
    expect(visto.atual!.porId.size).toBe(0);
  });
});

// ── âncoras de fonte das 3 telas ────────────────────────────────────────────────────────────────────────────────────
describe("o Sheet do Planejamento (âncoras de fonte)", () => {
  const fonte = ler("src/components/planejamento/PlanejamentoDetail.tsx");
  it("lê o pedido de compra do card aberto, com a chave de hook própria, e só em edição", () => {
    expect(fonte).toContain('import { useCardsComOc } from "@/hooks/useCardsComOc";');
    expect(fonte).toMatch(/const cardsComOc = useCardsComOc\(isEdit && modeloId \? \[modeloId\] : \[\]\);/);
  });
  it("o Excluir fica desabilitado com a OC e o 'i' dá o motivo (a OC é o último motivo)", () => {
    expect(fonte).toContain('disabled={!!estadoIntegracao || lacre.lacrado || ocDoCard !== null}');
    expect(fonte).toContain("comOc: ocDoCard })");
    expect(fonte).toMatch(/\(estadoIntegracao \|\| lacre\.lacrado \|\| ocDoCard !== null\) && \(\s*<InfoHover ariaLabel="Por que não exclui">/);
  });
  it("o diálogo só oferece Excluir com a leitura em dia; com erro, o texto do dono + 'Tentar de novo'", () => {
    const i = fonte.indexOf("<AlertDialog open={confirmDel}");
    const bloco = fonte.slice(i, fonte.indexOf("</AlertDialog>", i));
    expect(bloco).toContain("portaoOc.aviso");
    expect(bloco).toContain("cardsComOc.recarregar()");
    // M-2: a leitura que chega COM OC depois do diálogo aberto também trava o botão e mostra a frase do dono
    expect(bloco).toMatch(/disabled=\{del\.isPending \|\| !portaoOc\.liberado \|\| ocDoCard !== null\}/);
    expect(bloco).toMatch(/\{ocDoCard !== null && \(\s*<p role="status" data-testid="aviso-excluir-card-com-oc"[^>]*>\{textoCardComOc\(ocDoCard\)\}<\/p>/);
    expect(bloco).toMatch(/if \(!portaoOc\.liberado \|\| ocDoCard !== null\) \{ e\.preventDefault\(\); return; \}/);
  });
  it("a recusa `card_com_oc` relê o pedido de compra e o card", () => {
    const i = fonte.indexOf("const del = useMutation({");
    const bloco = fonte.slice(i, fonte.indexOf("// Condições que faltam p/ Enviar a Ordem", i));
    expect(bloco).toContain("ehRecusaCardComOc(e)");
    expect(bloco).toContain("aoRecusarCardComOc(qc)");
    expect(bloco).toContain("toast.error(mensagemErro(e))");
  });
});

describe("a lista do Planejamento (âncoras de fonte)", () => {
  const fonte = ler("src/routes/_authenticated/criacao.planejamento.tsx");
  it("lê o pedido de compra de TODOS os cards da lista numa chave só e separa o lote ANTES do DELETE", () => {
    expect(fonte).toContain("const cardsComOc = useCardsComOc(modeloIdsAll);");
    expect(fonte).toMatch(/comOc: \(id\) => cardsComOc\.porId\.has\(id\)/);
    const i = fonte.indexOf("const bulkDel = useMutation({");
    const bloco = fonte.slice(i, fonte.indexOf("// Mover a seleção para um mix", i));
    expect(bloco).toContain("excluirCardsEmLote(");
    expect(bloco).toContain("comOc: (id) => cardsComOc.porId.has(id)");
    expect(bloco).toContain("aoFalharExcluirEmLote(qc)");
    expect(bloco).toContain("textoNaoExcluidos({ travadosIntegracao: travados, fechados, comOc })");
    const onError = bloco.slice(bloco.indexOf("onError:"));
    expect(onError).not.toContain("clearSel");
  });
  it("o botão do lote (desktop e celular) fica DESABILITADO enquanto a leitura não está em dia, com o motivo e 'Tentar de novo' no erro", () => {
    const ocorrencias = fonte.match(/disabled=\{bulkDel\.isPending \|\| !portaoOc\.liberado\} title=\{portaoOc\.aviso \?\? undefined\}/g) ?? [];
    expect(ocorrencias.length).toBe(2);
    expect(fonte).toContain("portaoOc.tentarDeNovo");
    expect(fonte).toContain("cardsComOc.recarregar()");
  });
  it("M-1: o aviso do lote também sai VISÍVEL (role=status), no desktop e no celular, e some quando a leitura está em dia", () => {
    const ocorrencias = fonte.match(/\{portaoOc\.aviso && <span role="status" data-testid="aviso-lote-oc"[^>]*>\{portaoOc\.aviso\}<\/span>\}/g) ?? [];
    expect(ocorrencias.length).toBe(2);
  });
  it("o diálogo (que o Excluir de UM card também abre) só oferece Excluir com a leitura em dia", () => {
    const i = fonte.indexOf("<AlertDialog open={confirmBulkDel}");
    const bloco = fonte.slice(i, fonte.indexOf("</AlertDialog>", i));
    expect(bloco).toContain("portaoOc.aviso");
    expect(bloco).toMatch(/\{confirmarExclusao\.podeExcluir && \(\s*<AlertDialogAction/);
    expect(bloco).toMatch(/disabled=\{bulkDel\.isPending \|\| !portaoOc\.liberado\}/);
  });
  it("o Excluir de cada card segue o MESMO motivo (OC por último) e os 2 botões continuam desabilitados por excluirTravado", () => {
    expect(fonte).toMatch(/fechado: m\.lacrado === true, comOc: cardsComOc\.porId\.get\(m\.id\) \?\? null \}\)\}/);
    expect((fonte.match(/onClick=\{onExcluir\} disabled=\{!!excluirTravado\} title=\{excluirTravado \?\? undefined\}/g) ?? []).length).toBe(2);
  });
  it("M-1: o motivo do Excluir de cada card (compacto e cheio) também sai num 'i' ao lado do botão desabilitado", () => {
    expect((fonte.match(/\{excluirTravado && <InfoHover ariaLabel="Por que não exclui" className="mr-1">\{excluirTravado\}<\/InfoHover>\}/g) ?? []).length).toBe(2);
  });
});

describe("o Plan. Tecido — ModelCard (âncoras de fonte)", () => {
  const fonte = ler("src/components/plan-tecido/ModelCard.tsx");
  it("NÃO lê o pedido de compra por conta própria (nada de 1 RPC por card): recebe a leitura por prop OBRIGATÓRIA e põe a OC entre o Lacrado e a OC de tecido no motivo do 'Limpar slot'", () => {
    expect(fonte).not.toMatch(/useCardsComOc\(/);
    expect(fonte).not.toMatch(/import \{[^}]*useCardsComOc[^}]*\} from/);
    expect(fonte).toContain('import type { CardsComOc } from "@/hooks/useCardsComOc";');
    expect(fonte).toMatch(/\n  cardsComOc: CardsComOc;\n\}\) \{/); // sem `?`: obrigatória
    const i = fonte.indexOf("const motivoNaoVirarVaga");
    const bloco = fonte.slice(i, fonte.indexOf(": null;", i));
    expect(bloco.indexOf("gradeLacrada ?")).toBeGreaterThan(-1);
    expect(bloco.indexOf("ocDoCard !== null ? textoCardComOc(ocDoCard)")).toBeGreaterThan(bloco.indexOf("gradeLacrada ?"));
    expect(bloco.indexOf("temOcVinculada")).toBeGreaterThan(bloco.indexOf("ocDoCard !== null"));
  });
  it("a recusa `card_com_oc` mostra a frase, relê o pedido de compra e a lista de cards (como o Lacrado)", () => {
    const i = fonte.indexOf("const virarVaga = useMutation({");
    const bloco = fonte.slice(i, fonte.indexOf("// Guardas de UX do", i));
    expect(bloco).toMatch(/ehRecusaCardComOc\(e\)[\s\S]*toast\.error\(mensagemErro\(e,[\s\S]*aoRecusarCardComOc\(qc\)[\s\S]*plan-tecido-modelos/);
  });
  it("o diálogo de apagar só oferece o botão com a leitura em dia e dá 'Tentar de novo' no erro", () => {
    const i = fonte.indexOf("<AlertDialog open={confirmLimpar}");
    const bloco = fonte.slice(i, fonte.indexOf("</AlertDialog>", i));
    expect(bloco).toContain("portaoOc.aviso");
    expect(bloco).toContain("cardsComOc.recarregar()");
    // M-2: a leitura que chega COM OC depois do diálogo aberto também trava o botão e mostra a frase do dono
    expect(bloco).toMatch(/disabled=\{virarVaga\.isPending \|\| gradeLacrada \|\| !portaoOc\.liberado \|\| ocDoCard !== null\}/);
    expect(bloco).toMatch(/if \(gradeLacrada \|\| !portaoOc\.liberado \|\| ocDoCard !== null\) return;/);
    expect(bloco).toMatch(/\{slot\.modelo_id && ocDoCard !== null && \([\s\S]*?<p role="status" data-testid="aviso-excluir-card-com-oc"[^>]*>\{textoCardComOc\(ocDoCard\)\}<\/p>/);
  });
  it("M-1: o motivo do 'Limpar slot' desabilitado também sai num 'i' ao lado do botão", () => {
    expect(fonte).toMatch(/\{bloqueado && motivoTitulo && <InfoHover ariaLabel="Por que não limpa o slot" className="mr-1">\{motivoTitulo\}<\/InfoHover>\}/);
  });
});

describe("o Plan. Tecido — PlanTecidoSheet: UMA leitura para a tela inteira (I-1, âncoras de fonte)", () => {
  const fonte = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
  it("lê uma vez, com os ids dos SLOTS da árvore (únicos e ordenados) — não os de `modeloIdsDb`", () => {
    expect((fonte.match(/useCardsComOc\(/g) ?? []).length).toBe(1);
    expect(fonte).toContain("const cardsComOc = useCardsComOc(idsCardsDaArvore);");
    const i = fonte.indexOf("const idsCardsDaArvore = useMemo(");
    const bloco = fonte.slice(i, fonte.indexOf("}, [arvore]);", i));
    expect(bloco).toContain("for (const sub of arvore?.subcolecoes ?? []) for (const ln of sub.linhas) for (const sl of ln.slots) if (sl.modelo_id) ids.add(sl.modelo_id);");
    expect(bloco).toContain("return [...ids].sort();");
    expect(bloco).not.toContain("modeloIdsDb");
    expect(fonte).not.toMatch(/useCardsComOc\(modeloIdsDb\)/);
  });
  it("entrega o resultado a cada ModelCard pela prop `cardsComOc`", () => {
    const i = fonte.indexOf("<ModelCard key=");
    expect(fonte.slice(i, i + 3500)).toContain("cardsComOc={cardsComOc}");
  });
});

// Deploy E (b) segurança, Tarefa 12 (20261231999807) — PRODUTO (Acabado/Importado) com grade real (recebido ou CQ confirmado) não se exclui, mesmo sem OC. O banco recusa
// (`P0001 produto_com_grade_real`, HINT = nome do produto, vazio para outra loja); as telas do Excluir mostram `mensagemErro` (frase do dono, com o nome na frente quando vier).
describe("mensagemErro — `P0001 produto_com_grade_real` lê o nome do produto no HINT", () => {
  const FRASE_REAL = "Este produto já tem grade real (recebido ou com CQ confirmado) e não pode ser excluído.";
  it("com o HINT: o nome do produto na frente da frase", () => {
    expect(mensagemErro({ code: "P0001", message: "produto_com_grade_real", hint: "Vestido Lia" }, "x")).toBe(`Vestido Lia: ${FRASE_REAL}`);
  });
  it("sem HINT (outra loja, nome vazio ou só espaço): a frase sozinha, nunca o ASCII cru", () => {
    for (const hint of ["", "   ", undefined]) {
      const t = mensagemErro({ code: "P0001", message: "produto_com_grade_real", hint }, "x");
      expect(t).toBe(FRASE_REAL);
      expect(t).not.toMatch(/produto_com_grade_real/);
    }
  });
  it("o PostgREST pode devolver o erro dentro de `error`", () => {
    expect(mensagemErro({ error: { code: "P0001", message: "produto_com_grade_real", hint: "Bolsa Ana" } }, "x")).toBe(`Bolsa Ana: ${FRASE_REAL}`);
  });
  it("só esta recusa: a de OC de sempre, outro P0001 e o código errado seguem como eram", () => {
    expect(mensagemErro({ code: "P0001", message: "Desvincule a OC 7 antes de excluir." }, "x")).toBe("Desvincule a OC 7 antes de excluir.");
    expect(mensagemErro({ code: "P0001", message: "produto_com_grade_real_outra_coisa", hint: "Z" }, "x")).not.toContain(FRASE_REAL);
    expect(mensagemErro({ code: "42501", message: "produto_com_grade_real", hint: "Z" }, "x")).not.toContain(FRASE_REAL);
  });
});
