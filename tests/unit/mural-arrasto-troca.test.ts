// @vitest-environment happy-dom
// Mural — Task 15B: o que acontece DEPOIS de soltar a peça sobre outro lançamento — o `MuralTrocaDialog` (pedir a troca) e a ligação na página (`MuralPage` › `AbaQuadro`).
// Complementa `mural-arrasto-quadro.test.ts` (o gesto) e `mural-troca-tela.test.ts` (o formulário do painel). Molde: o do segundo (happy-dom, `createElement`, sem testing-library).
// ⚠️ O cliente do supabase é SEMPRE de mentira aqui (o `.env` aponta para produção): nenhum teste deste arquivo chega ao banco.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO, nomeLancamento } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, FaixaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";
import { AVISO_PEGA, destinosDeTroca, type DestinoTroca } from "@/lib/mural/troca";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[] },
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => m.dados }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, canView: () => true, canEdit: () => true, session: null, loading: false }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never), useNavigate: () => vi.fn() };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => m.rpc(...a) } }));

class IOFalso {
  cb: (e: unknown[]) => void;
  constructor(cb: (e: unknown[]) => void) { this.cb = cb; }
  observe(el: Element) { this.cb([{ target: el, isIntersecting: true }]); }
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralPage } = await import("@/components/mural/MuralPage");
const { MuralTrocaDialog } = await import("@/components/mural/MuralTrocaDialog");
const { ReadOnlyScope } = await import("@/components/RequirePermission");

// ───────────────────────── fixtures ─────────────────────────
const col = (id: string, nome: string): MuralColecao => ({ chave: `id:${id}`, id, nome, tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });
const COL1 = col("c1", "FALL 27");
const COL2 = col("c2", "SPRING 27");
const sub = (id: string, colecaoId: string, nome: string, ordem: number, semanas: string[]): MuralSubcolecao => ({
  id, colecaoId, nome, ordem, semanas, datas: Object.fromEntries(semanas.map((s, i) => [s, `2026-0${i + 2}-18`])), dataPadrao: null,
});
const SUBS = [sub("s1", "c1", "Fall 1", 1, ["1", "2"]), sub("s3", "c2", "Spring 1", 1, ["1", "3"])];
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: null,
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
function entrada(cards: MuralCard[]): EntradaMural {
  return { colecoes: [COL1, COL2], subcolecoes: SUBS, cards, vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
}
const CARDS = [card(), card({ id: "k2", ref: "2000", semana: "2" }), card({ id: "k3", ref: "3000", lacrado: true }), card({ id: "k4", ref: "4000", lancado: true })];
function carregou(cards: MuralCard[]): { faixas: FaixaMural[]; destinos: Map<string, DestinoTroca> } {
  const e = entrada(cards);
  const faixas = organizarMural(e);
  Object.assign(m.dados, { faixas, entrada: e, carregando: false, erro: false, pedidosPendentes: {} });
  return { faixas, destinos: destinosDeTroca(faixas) };
}
/** O destino (bloco `normal`) da coleção, subcoleção e lançamento dados — por texto legível, só nos testes. */
function destinoDe(destinos: Map<string, DestinoTroca>, colecao: string, subcolecao: string, semana: string): DestinoTroca {
  const d = [...destinos.values()].find((x) => x.colecao === colecao && x.subcolecao === subcolecao && x.semana === semana);
  if (!d) throw new Error(`sem destino ${colecao}/${subcolecao}/${semana}`);
  return d;
}

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
let qc: QueryClient;
function montar(el: ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
const comPerfil = (leitor: boolean, filho: ReactNode) => createElement(ReadOnlyScope, { value: leitor }, filho);
const pagina = (leitor = false) => comPerfil(leitor, createElement(MuralPage, { aba: "quadro", onAba: () => {} }));
const montarPagina = (leitor = false) => montar(pagina(leitor));

const dialogo = () => document.querySelector<HTMLElement>('[data-mural-troca-dialog]');
const botao = (texto: string) => Array.from(dialogo()?.querySelectorAll<HTMLButtonElement>("button") ?? []).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
const peca = (id = "k1") => container!.querySelector<HTMLElement>(`button[data-mural-peca="${id}"]`)!;
const blocos = () => Array.from(container!.querySelectorAll<HTMLElement>("[data-mural-bloco]"));
const blocoDe = (d: DestinoTroca) => blocos().find((b) => b.getAttribute("data-mural-bloco") === d.blocoChave)!;
const conteudo = () => container!.querySelector<HTMLElement>('[data-testid="mural-conteudo"]')!;
const x = () => Number(/translate\((-?[\d.e-]+)px/.exec(conteudo().style.transform)![1]);
function ponteiro(el: Element, tipo: "pointerdown" | "pointermove" | "pointerup", px: number, py: number) {
  act(() => {
    el.dispatchEvent(new PointerEvent(tipo, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, buttons: tipo === "pointerup" ? 0 : 1, isPrimary: true, clientX: px, clientY: py }));
  });
}
/** Arrasta a peça `id` com o mouse e solta com o ponteiro "sobre" `alvo` (o elemento que o `elementFromPoint` devolve). */
function arrastar(id: string, alvo: Element | null) {
  sob.el = alvo;
  ponteiro(peca(id), "pointerdown", 100, 100);
  ponteiro(peca(id), "pointermove", 140, 100);
  ponteiro(peca(id), "pointermove", 300, 100);
  ponteiro(peca(id), "pointerup", 300, 100);
}
const digitar = (el: HTMLTextAreaElement, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => { set.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const tick = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
/** O TanStack Query avisa os componentes num `setTimeout(0)`: o estado "enviando" só aparece depois de um tique de verdade. */
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 10)); });
const sob = { el: null as Element | null };
let elementFromPointOriginal: PropertyDescriptor | undefined;

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  elementFromPointOriginal = Object.getOwnPropertyDescriptor(document, "elementFromPoint");
  Object.defineProperty(document, "elementFromPoint", { configurable: true, writable: true, value: () => sob.el });
  sob.el = null;
  m.pref.valor = ["id:c1", "id:c2"];
  Object.assign(m.colecoes, { opcoes: [COL1, COL2], carregando: false, erro: false });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false, pedidosPendentes: {} });
  m.rpc.mockReset().mockResolvedValue({ data: "pedido-novo", error: null });
  m.toast.success.mockReset(); m.toast.error.mockReset(); m.toast.info.mockReset();
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
  if (elementFromPointOriginal) Object.defineProperty(document, "elementFromPoint", elementFromPointOriginal); else delete (document as any).elementFromPoint;
});

// ═════════════════════════════ o Dialog ═════════════════════════════
describe("Mural — MuralTrocaDialog", () => {
  function abrirDialog(c: MuralCard, d: DestinoTroca | null, onFechar = vi.fn()) {
    const e = entrada(CARDS);
    montar(createElement(MuralTrocaDialog, { card: c, destino: d, onFechar, entrada: e }));
    return onFechar;
  }

  it("sem peça ou sem destino não monta nada", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    abrirDialog(card(), null);
    expect(dialogo()).toBeNull();
    act(() => { root!.unmount(); }); container!.remove();
    montar(createElement(MuralTrocaDialog, { card: null, destino: d, onFechar: () => {} }));
    expect(dialogo()).toBeNull();
  });

  it("mostra a peça, o texto fixo e o de → para na MESMA coleção (a coleção não aparece)", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    abrirDialog(card(), d);
    expect(dialogo()).not.toBeNull();
    const texto = dialogo()!.textContent ?? "";
    expect(texto).toContain("Pedir troca de lançamento");
    expect(texto).toContain("A peça só muda de lugar depois que o pedido for aprovado.");
    expect(texto).toContain("1234");
    expect(texto).toContain("Blusa Lis");
    expect(dialogo()!.querySelector("[data-mural-troca-de]")!.textContent).toBe(`De: Fall 1 · Lançamento ${nomeLancamento(LANCAMENTOS_PADRAO, "1")}`);
    expect(dialogo()!.querySelector("[data-mural-troca-para]")!.textContent).toBe(`Para: Fall 1 · ${d.titulo} (18/03)`);
    expect(texto).toContain("Motivo (opcional)");
    expect(dialogo()!.querySelector<HTMLTextAreaElement>("textarea")!.maxLength).toBe(500);
    expect(botao("Cancelar")).not.toBeNull();
    expect(botao("Enviar pedido")).not.toBeNull();
  });

  it("outra coleção: o de e o para levam o nome da coleção", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "SPRING 27", "Spring 1", "3");
    abrirDialog(card(), d);
    expect(dialogo()!.querySelector("[data-mural-troca-de]")!.textContent).toBe(`De: FALL 27 · Fall 1 · Lançamento ${nomeLancamento(LANCAMENTOS_PADRAO, "1")}`);
    expect(dialogo()!.querySelector("[data-mural-troca-para]")!.textContent).toBe(`Para: SPRING 27 · Spring 1 · ${d.titulo} (18/03)`);
  });

  it("peça sem subcoleção e sem lançamento: 'Sem subcoleção' e 'Sem lançamento'", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    abrirDialog(card({ subcolecao: null, semana: null }), d);
    expect(dialogo()!.querySelector("[data-mural-troca-de]")!.textContent).toBe("De: Sem subcoleção · Sem lançamento");
  });

  it("Enviar chama mural_pedir_troca com o destino do bloco e o motivo; sucesso = toast e fecha", async () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    const onFechar = abrirDialog(card(), d);
    digitar(dialogo()!.querySelector<HTMLTextAreaElement>("textarea")!, "  o cliente pediu  ");
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: "s1", _para_semana: "2", _motivo: "o cliente pediu" });
    expect(m.toast.success).toHaveBeenCalledWith("Pedido de troca enviado para aprovação.");
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("o motivo é opcional: vai vazio quando não escreveu", async () => {
    const { destinos } = carregou(CARDS);
    abrirDialog(card(), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc.mock.calls[0][1]).toMatchObject({ _motivo: "" });
  });

  it("erro do servidor: toast em PT e o Dialog CONTINUA aberto (nada fecha)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "mural_troca_integracao", code: "P0001" } });
    const { destinos } = carregou(CARDS);
    const onFechar = abrirDialog(card(), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Esta peça já foi enviada à Integração. Desfaça o envio antes de pedir a troca.");
    expect(m.toast.success).not.toHaveBeenCalled();
    expect(onFechar).not.toHaveBeenCalled();
    expect(dialogo()).not.toBeNull();
    expect(botao("Enviar pedido")!.disabled).toBe(false); // dá para tentar de novo
  });

  it("enquanto envia, os botões ficam travados e o pedido vai UMA vez", async () => {
    let resolver: (v: unknown) => void = () => {};
    m.rpc.mockReturnValue(new Promise((r) => { resolver = r; }));
    const { destinos } = carregou(CARDS);
    const onFechar = abrirDialog(card(), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    act(() => { botao("Enviar pedido")!.click(); });
    act(() => { botao("Enviar pedido")!.click(); }); // duplo clique antes do render seguinte
    await esperar();
    expect(botao("Enviar pedido")!.disabled).toBe(true);
    expect(botao("Cancelar")!.disabled).toBe(true);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    await act(async () => { resolver({ data: "pedido-novo", error: null }); await Promise.resolve(); await Promise.resolve(); });
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("Cancelar não chama nada e fecha", () => {
    const { destinos } = carregou(CARDS);
    const onFechar = abrirDialog(card(), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    act(() => { botao("Cancelar")!.click(); });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(onFechar).toHaveBeenCalledTimes(1);
    expect(m.toast.success).not.toHaveBeenCalled();
  });
});

// ═════════════════════════════ a página ═════════════════════════════
describe("Mural — soltar a peça sobre outro lançamento (página)", () => {
  it("soltar sobre o OUTRO lançamento abre o Dialog com o destino; Enviar pede a troca com o destino do bloco", async () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    montarPagina();
    expect(dialogo()).toBeNull();
    arrastar("k1", blocoDe(d).querySelector("header"));
    expect(dialogo()).not.toBeNull();
    expect(dialogo()!.querySelector("[data-mural-troca-para]")!.textContent).toBe(`Para: Fall 1 · ${d.titulo} (18/03)`);
    expect(m.rpc).not.toHaveBeenCalled(); // soltar só ABRE o pedido: nada grava antes do Enviar
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: "s1", _para_semana: "2", _motivo: "" });
    expect(dialogo()).toBeNull(); // sucesso fecha
  });

  it("soltar sobre outra COLEÇÃO: o Dialog mostra a coleção de destino", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "SPRING 27", "Spring 1", "3");
    montarPagina();
    arrastar("k1", blocoDe(d).querySelector("header"));
    expect(dialogo()!.querySelector("[data-mural-troca-para]")!.textContent).toContain("SPRING 27 · Spring 1");
  });

  it("soltar sobre o bloco em que a peça já está (mesmoLugar), no fundo ou fora do quadro NÃO abre o Dialog", () => {
    const { destinos } = carregou(CARDS);
    const origem = destinoDe(destinos, "FALL 27", "Fall 1", "1");
    montarPagina();
    arrastar("k1", blocoDe(origem).querySelector("header"));
    expect(dialogo()).toBeNull();
    arrastar("k1", container!.querySelector('[data-testid="mural-quadro"]'));
    expect(dialogo()).toBeNull();
    arrastar("k1", document.body);
    expect(dialogo()).toBeNull();
    arrastar("k1", null);
    expect(dialogo()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("peça de origem 'Sem lançamento' (bloco fora da lista de destinos): soltar nele não abre o Dialog", () => {
    const { faixas, destinos } = carregou([...CARDS, card({ id: "k5", ref: "5000", semana: null })]);
    const semLanc = faixas.flatMap((f) => f.paineis.flatMap((p) => p.blocos)).find((b) => b.tipo === "sem_lancamento")!;
    expect(destinos.has(semLanc.chave)).toBe(false);
    montarPagina();
    arrastar("k1", container!.querySelector(`[data-mural-bloco="${semLanc.chave}"] header`));
    expect(dialogo()).toBeNull();
  });

  it("peça lacrada ou lançada: aviso (toast.info com id fixo), o quadro não anda e nada abre", () => {
    carregou(CARDS);
    montarPagina();
    for (const id of ["k3", "k4"] as const) {
      const antes = x();
      ponteiro(peca(id), "pointerdown", 100, 100);
      ponteiro(peca(id), "pointermove", 160, 100);
      ponteiro(peca(id), "pointermove", 260, 100);
      ponteiro(peca(id), "pointerup", 260, 100);
      expect(x()).toBe(antes);
    }
    expect(m.toast.info).toHaveBeenCalledTimes(2);
    expect(m.toast.info).toHaveBeenNthCalledWith(1, AVISO_PEGA.lacrada, { id: "mural-pega" });
    expect(m.toast.info).toHaveBeenNthCalledWith(2, AVISO_PEGA.lancada, { id: "mural-pega" });
    expect(dialogo()).toBeNull();
  });

  it("peça com pedido pendente: aviso 'já tem um pedido'", () => {
    carregou(CARDS);
    Object.assign(m.dados, { pedidosPendentes: { k1: { id: "p1", modeloId: "k1" } } });
    montarPagina();
    expect(peca("k1").getAttribute("data-mural-pega")).toBe("pendente");
    ponteiro(peca("k1"), "pointerdown", 100, 100);
    ponteiro(peca("k1"), "pointermove", 160, 100);
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_PEGA.pendente, { id: "mural-pega" });
  });

  it("LEITOR: a peça não leva a marca, arrastar sobre ela move o quadro e nunca abre o Dialog", () => {
    const { destinos } = carregou(CARDS);
    montarPagina(true);
    expect(container!.querySelectorAll("[data-mural-pega]").length).toBe(0);
    const antes = x();
    sob.el = blocoDe(destinoDe(destinos, "FALL 27", "Fall 1", "2")).querySelector("header");
    ponteiro(peca("k1"), "pointerdown", 100, 100);
    ponteiro(peca("k1"), "pointermove", 160, 100);
    ponteiro(peca("k1"), "pointerup", 160, 100);
    expect(x()).toBe(antes + 60);
    expect(dialogo()).toBeNull();
    expect(m.toast.info).not.toHaveBeenCalled();
  });

  it("a peça sumiu da leitura com o Dialog aberto: o Dialog fecha", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    montarPagina();
    arrastar("k1", blocoDe(d).querySelector("header"));
    expect(dialogo()).not.toBeNull();
    carregou(CARDS.filter((c) => c.id !== "k1"));
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, pagina())); });
    expect(dialogo()).toBeNull();
  });

  it("soltar de novo depois de cancelar: o motivo da vez anterior não vaza", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    montarPagina();
    arrastar("k1", blocoDe(d).querySelector("header"));
    digitar(dialogo()!.querySelector<HTMLTextAreaElement>("textarea")!, "rascunho");
    act(() => { botao("Cancelar")!.click(); });
    expect(dialogo()).toBeNull();
    arrastar("k1", blocoDe(d).querySelector("header"));
    expect(dialogo()!.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("");
  });
});
