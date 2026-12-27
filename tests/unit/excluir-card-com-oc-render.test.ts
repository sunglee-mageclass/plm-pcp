// @vitest-environment happy-dom
// Deploy E (b) segurança, Tarefa 5 (rodada 1, M-4) — RENDER real do `ModelCard` com a leitura dos pedidos de compra entregue POR PROP (`cardsComOc`) nos 3 estados:
//   com OC (o "Limpar slot" fica desabilitado com a frase do dono e o "i" ao lado), carregando ("Conferindo…" e o diálogo não oferece o apagar) e com erro ("Não foi possível conferir…" +
//   "Tentar de novo"). Mais o caso do M-2: a leitura chega COM OC quando o diálogo já está aberto. Molde: lacrado-plan-tecido-render.test.ts. (O vitest só inclui `*.test.ts`: este arquivo não é `.tsx`.)
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ModelCard } from "@/components/plan-tecido/ModelCard";
import { toast } from "sonner";
import type { PtSlot } from "@/lib/plan-tecido/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/integrations/supabase/client", () => {
  const chain: any = new Proxy(() => chain, {
    get: (_t, p) => (p === "then" ? (res: (v: unknown) => void) => res({ data: [], error: null }) : chain),
    apply: () => chain,
  });
  return { supabase: { from: () => chain, rpc: () => Promise.resolve({ data: null, error: null }) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null, useIntegracaoEstados: () => ({}) }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));

const FRASE = (n: string) => `Este card tem produto em pedido de compra (OC nº ${n}). Para excluir o card, tire antes o produto da OC.`;
const recarregar = vi.fn(async () => undefined);
const leitura = (o: { oc?: string; pronto?: boolean; erro?: boolean } = {}) => ({
  porId: new Map<string, string>(o.oc !== undefined ? [["m1", o.oc]] : []),
  pronto: o.pronto ?? true,
  erro: o.erro ?? false,
  recarregando: false,
  recarregar,
});
const EM_DIA_SEM_OC = leitura();
const COM_OC = leitura({ oc: "DMARVE-00002" });
const CARREGANDO = leitura({ pronto: false });
const COM_ERRO = leitura({ pronto: false, erro: true });

const slot = (modeloId: string | null = "m1"): PtSlot => ({
  id: "s1", slot_index: 0, modelo_id: modeloId, nome: "VESTIDO X", ref: "VX1", proporcoes: null, tamanho_tipo: "letra",
  materiais: [{
    id: "mat1", tipo: "tecido", numero: 1, artigo_id: "art1", artigo_nome: "Crepe", consumo: 1.4, loss_percent: 0, ordem: 0,
    variantes: [{ variante_tecido_id: "vt1", cor_id: "c1", cor_apelido_id: null, ordem: 1, multiplicador: 1, grades: {}, grade_total: 40, label: "Azul", cor_nome: "Azul" }],
  }],
});

let desmontar: Array<() => void> = [];
function montar(props: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const renderiza = (p: Record<string, unknown>) => {
    act(() => {
      root.render(createElement(QueryClientProvider, { client: qc }, createElement(ModelCard, { onChange: () => {}, slot: slot(), colecaoId: "c1", open: true, onToggleOpen: () => {}, tamanhos: [], cardsComOc: EM_DIA_SEM_OC, ...p } as any)));
    });
  };
  renderiza(props);
  desmontar.push(() => { act(() => { root.unmount(); }); container.remove(); });
  return { c: container, rerender: renderiza };
}
afterEach(() => { desmontar.forEach((f) => f()); desmontar = []; recarregar.mockClear(); vi.mocked(toast.error).mockClear(); });

const abrirMenu = (c: HTMLElement) => { act(() => { (c.querySelector('[aria-label="Mais ações"]') as HTMLElement).click(); }); };
const botaoPorTexto = (t: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.includes(t)) as HTMLButtonElement | undefined;
const limparSlot = () => botaoPorTexto("Limpar slot");
const botaoApagar = () => botaoPorTexto("Apagar e voltar para vaga");
const tentarDeNovo = () => botaoPorTexto("Tentar de novo");
const avisoLeitura = () => document.body.querySelector('[data-testid="aviso-excluir-card-oc"]');
const avisoComOc = () => document.body.querySelector('[data-testid="aviso-excluir-card-com-oc"]');
const infoPorQueNaoLimpa = () => document.body.querySelector('[aria-label="Por que não limpa o slot"]');
const espera = () => new Promise((r) => setTimeout(r, 0));

describe("ModelCard com a leitura dos pedidos de compra por prop — COM OC", () => {
  it("'Limpar slot' desabilitado com a frase do dono (com o nº da OC) e o 'i' ao lado", () => {
    const { c } = montar({ cardsComOc: COM_OC });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(true);
    expect(limparSlot()!.title).toBe(FRASE("DMARVE-00002"));
    expect(infoPorQueNaoLimpa()).not.toBeNull();
  });

  it("OC sem número (`\"\"`) também trava, com a frase sem o parêntese", () => {
    const { c } = montar({ cardsComOc: leitura({ oc: "" }) });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(true);
    expect(limparSlot()!.title).toBe("Este card tem produto em pedido de compra. Para excluir o card, tire antes o produto da OC.");
  });

  it("a OC é de OUTRO card da lista: este segue livre (a leitura é da tela inteira)", () => {
    const { c } = montar({ cardsComOc: COM_OC, slot: slot("m2") });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(false);
    expect(limparSlot()!.title).toBe("");
    expect(infoPorQueNaoLimpa()).toBeNull();
  });
});

describe("ModelCard — sem OC e em dia (controle)", () => {
  it("'Limpar slot' livre, sem 'i', e o diálogo oferece o apagar sem aviso", () => {
    const { c } = montar({});
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(false);
    expect(infoPorQueNaoLimpa()).toBeNull();
    act(() => { limparSlot()!.click(); });
    expect(botaoApagar()!.disabled).toBe(false);
    expect(avisoLeitura()).toBeNull();
    expect(avisoComOc()).toBeNull();
  });
});

describe("ModelCard — CARREGANDO a leitura (nunca vira 'sem OC')", () => {
  it("T5 N1 (T18): 'Limpar slot' fica em CINZA com o motivo 'Conferindo…' (title + 'i'), sem 'Tentar de novo'; clicar não abre o diálogo", () => {
    const { c } = montar({ cardsComOc: CARREGANDO });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(true);
    expect(limparSlot()!.title).toBe("Conferindo os pedidos de compra…");
    expect(infoPorQueNaoLimpa()).not.toBeNull();
    expect(tentarDeNovo()).toBeUndefined();
    act(() => { limparSlot()!.click(); });
    expect(botaoApagar()).toBeUndefined(); // o diálogo nem abriu
  });
  it("a leitura volta a carregar com o diálogo JÁ aberto: o aviso 'Conferindo…' aparece e o apagar desabilita (nunca vira 'sem OC')", async () => {
    const onChange = vi.fn();
    const { c, rerender } = montar({ cardsComOc: EM_DIA_SEM_OC, onChange });
    abrirMenu(c);
    act(() => { limparSlot()!.click(); });
    rerender({ cardsComOc: CARREGANDO, onChange });
    expect(avisoLeitura()!.textContent).toContain("Conferindo os pedidos de compra");
    expect(tentarDeNovo()).toBeUndefined();
    expect(botaoApagar()!.disabled).toBe(true);
    await act(async () => { botaoApagar()!.click(); await espera(); });
    expect(onChange).not.toHaveBeenCalled(); // nada foi apagado
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("ModelCard — ERRO na leitura (nunca vira 'sem OC')", () => {
  it("T5 N1 (T18): 'Limpar slot' em CINZA com 'Não foi possível conferir…' (title + 'i') e o 'Tentar de novo' no menu relê", async () => {
    const { c } = montar({ cardsComOc: COM_ERRO });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(true);
    expect(limparSlot()!.title).toBe("Não foi possível conferir os pedidos de compra.");
    expect(infoPorQueNaoLimpa()).not.toBeNull();
    const retry = document.body.querySelector<HTMLButtonElement>('[data-testid="limpar-slot-tentar-de-novo"]')!;
    expect(retry).not.toBeNull();
    await act(async () => { retry.click(); await espera(); });
    expect(recarregar).toHaveBeenCalledTimes(1);
  });
  it("T18 rodada 1 (item 3): o 'Tentar de novo' do menu fica em LINHA PRÓPRIA (fora da linha do 'Limpar slot' e do 'i'), para não se sobrepor no popover estreito", () => {
    const { c } = montar({ cardsComOc: COM_ERRO });
    abrirMenu(c);
    const retry = document.body.querySelector<HTMLButtonElement>('[data-testid="limpar-slot-tentar-de-novo"]')!;
    const linhaDoBotao = limparSlot()!.parentElement!;
    expect(linhaDoBotao.contains(retry)).toBe(false); // não é irmão do botão nem do "i"
    expect(linhaDoBotao.contains(infoPorQueNaoLimpa())).toBe(true);
    expect(retry.parentElement).not.toBe(linhaDoBotao);
  });
  it("T18 rodada 1 (item 1): card LACRADO com a leitura em erro mostra o motivo do LACRE e NÃO o 'Tentar de novo' (reler os pedidos não destrava o lacre)", () => {
    const { c } = montar({ cardsComOc: COM_ERRO, lacre: { lacrado: true, em: "2026-12-18T12:00:00Z", porNome: "Ana" } });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(true);
    expect(limparSlot()!.title).toBe("Produto fechado: reabra o lacrado para excluir");
    expect(infoPorQueNaoLimpa()).not.toBeNull();
    expect(document.body.querySelector('[data-testid="limpar-slot-tentar-de-novo"]')).toBeNull();
    expect(tentarDeNovo()).toBeUndefined();
  });
  it("T18 rodada 1 (item 1): card LANÇADO com a leitura em erro também não mostra o 'Tentar de novo' (o motivo vencedor é o do Lançado)", () => {
    const { c } = montar({ cardsComOc: COM_ERRO, lancado: true });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(true);
    expect(limparSlot()!.title).toBe("Produto lancado — nao pode virar vaga.");
    expect(document.body.querySelector('[data-testid="limpar-slot-tentar-de-novo"]')).toBeNull();
  });
  it("o erro chega com o diálogo JÁ aberto: o aviso, o apagar travado e o 'Tentar de novo' do diálogo relê", async () => {
    const onChange = vi.fn();
    const { c, rerender } = montar({ cardsComOc: EM_DIA_SEM_OC, onChange });
    abrirMenu(c);
    act(() => { limparSlot()!.click(); });
    rerender({ cardsComOc: COM_ERRO, onChange });
    expect(avisoLeitura()!.textContent).toContain("Não foi possível conferir os pedidos de compra.");
    expect(botaoApagar()!.disabled).toBe(true);
    const noDialogo = [...document.body.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent?.includes("Tentar de novo")) as HTMLButtonElement;
    expect(noDialogo).toBeDefined();
    await act(async () => { botaoApagar()!.click(); await espera(); });
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => { noDialogo.click(); await espera(); });
    expect(recarregar).toHaveBeenCalledTimes(1);
  });
});

describe("ModelCard — a leitura chega COM OC quando o diálogo já está aberto (M-2)", () => {
  it("o botão de apagar desabilita, a frase do dono aparece e o clique não apaga nada", async () => {
    const onChange = vi.fn();
    const { c, rerender } = montar({ cardsComOc: EM_DIA_SEM_OC, onChange });
    abrirMenu(c);
    act(() => { limparSlot()!.click(); });
    rerender({ cardsComOc: CARREGANDO, onChange });
    expect(botaoApagar()!.disabled).toBe(true); // ainda conferindo
    expect(avisoComOc()).toBeNull();
    rerender({ cardsComOc: COM_OC, onChange }); // a leitura voltou com OC
    expect(botaoApagar()!.disabled).toBe(true);
    expect(avisoComOc()!.textContent).toBe(FRASE("DMARVE-00002"));
    expect(avisoLeitura()).toBeNull(); // o "Conferindo…" sai
    await act(async () => { botaoApagar()!.click(); await espera(); });
    expect(onChange).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled(); // nem chegou ao banco
  });

  it("leitura em dia e SEM OC com o diálogo aberto: o apagar fica livre", () => {
    const { c, rerender } = montar({ cardsComOc: EM_DIA_SEM_OC });
    abrirMenu(c);
    act(() => { limparSlot()!.click(); });
    rerender({ cardsComOc: CARREGANDO });
    expect(botaoApagar()!.disabled).toBe(true);
    rerender({ cardsComOc: EM_DIA_SEM_OC });
    expect(botaoApagar()!.disabled).toBe(false);
    expect(avisoLeitura()).toBeNull();
  });
});

describe("ModelCard — vaga (slot sem card) não depende da leitura", () => {
  it.each([["carregando", CARREGANDO], ["com erro", COM_ERRO]])("'Limpar slot' livre com a leitura %s; o diálogo da vaga não mostra aviso de pedido de compra e o 'Limpar' está liberado", (_n, lei) => {
    const { c } = montar({ cardsComOc: lei, slot: slot(null) });
    abrirMenu(c);
    expect(limparSlot()!.disabled).toBe(false);
    expect(document.body.querySelector('[data-testid="limpar-slot-tentar-de-novo"]')).toBeNull(); // vaga: o "Tentar de novo" do menu é só do card (a vaga não depende da leitura)
    expect(tentarDeNovo()).toBeUndefined();
    act(() => { limparSlot()!.click(); });
    expect(avisoLeitura()).toBeNull();
    const limpar = [...document.body.querySelectorAll("button")].find((b) => b.textContent === "Limpar") as HTMLButtonElement | undefined;
    expect(limpar).toBeDefined();
    expect(limpar!.disabled).toBe(false);
  });
});
