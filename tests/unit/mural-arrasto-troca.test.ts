// @vitest-environment happy-dom
// Mural — Task 15B: o que acontece DEPOIS de soltar a peça sobre outro lançamento — o `MuralTrocaDialog` (pedir a troca) e a ligação na página (`MuralPage` › `AbaQuadro`).
// Complementa `mural-arrasto-quadro.test.ts` (o gesto) e `mural-troca-tela.test.ts` (o formulário do painel). Molde: o do segundo (happy-dom, `createElement`, sem testing-library).
// Task 16E: o motivo é OBRIGATÓRIO (o botão só liga com texto), a peça LACRADA pede como qualquer outra, a data de lançamento REAL trava (como `lancado`), e soltar FORA de um lançamento vale: sobre o painel
// da subcoleção = essa subcoleção sem lançamento; sobre a faixa da coleção = essa coleção sem subcoleção e sem lançamento; fora de qualquer faixa = nada.
// ⚠️ O cliente do supabase é SEMPRE de mentira aqui (o `.env` aponta para produção): nenhum teste deste arquivo chega ao banco.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO, nomeLancamento } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, FaixaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";
import { CHAVE_APROVAR_TROCA, CHAVE_MOVER, CHAVE_MURAL, AVISO_SEM_MOVER } from "@/lib/mural/permissoes";
import { AVISO_PEGA, destinosDeTroca, type DestinoTroca, type PedidoTroca } from "@/lib/mural/troca";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[] },
  /** QUEM está olhando: `concede` (quando existe) = as ÚNICAS chaves que a pessoa edita; sem ele, edita tudo menos `nega`, e `leitor` (o `comPerfil`) tira o editar de tudo. Ver vale tudo menos `negaVer`. */
  perfil: { leitor: false, concede: null as Set<string> | null, nega: new Set<string>(), negaVer: new Set<string>() },
  /** As `pecas` que a `MuralPage` entregou ao quadro na última vez (o espião do `MuralQuadro` logo abaixo): dão acesso direto às travas `destinoValido`/`aoSoltar`, sem passar pelo gesto. */
  capturado: { pecas: null as { destinoValido(blocoChave: string, pecaId: string): boolean; aoSoltar(pecaId: string, blocoChave: string): void } | null },
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => m.dados }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => ({ etapas: null, carregando: false, erro: false, tentarDeNovo: () => {} }) }));   // Task 16E: a config das etapas da peça não é o assunto deste arquivo (o supabase de mentira daqui não a lê)
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, session: null, loading: false,
    canView: (chave: string) => !m.perfil.negaVer.has(chave),
    canEdit: (chave: string) => (m.perfil.concede ? m.perfil.concede.has(chave) : !m.perfil.leitor && !m.perfil.nega.has(chave)),
  }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("sonner", () => ({ toast: m.toast }));
// O quadro de verdade, só com um espião nas `pecas` (para provar a 2ª trava do Mover direto, sem o gesto).
vi.mock("@/components/mural/MuralQuadro", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/mural/MuralQuadro")>();
  const { createElement: h } = await import("react");
  return { ...real, MuralQuadro: (p: Parameters<typeof real.MuralQuadro>[0]) => { m.capturado.pecas = (p.pecas ?? null) as typeof m.capturado.pecas; return h(real.MuralQuadro, p); } };
});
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
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: { fotos_modelo: ["loja/lis.jpg"] }, fotosReferencia: [], ...over,
  };
}
function entrada(cards: MuralCard[]): EntradaMural {
  return { colecoes: [COL1, COL2], subcolecoes: SUBS, cards, vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
}
const CARDS = [
  card(), card({ id: "k2", ref: "2000", semana: "2" }), card({ id: "k3", ref: "3000", lacrado: true }), card({ id: "k4", ref: "4000", lancado: true }),
  card({ id: "k6", ref: "6000", dataLancamentoReal: "2026-02-20" }),
];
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
/** A dica do botão "Mover o quadro": com Mover (as peças arrastam e pedem a troca) e sem Mover (as peças só avisam; o fundo move o quadro). */
const DICA_COM_PECAS = "Arraste o fundo para mover. Arraste uma peça até outro lançamento para pedir a troca. Pinça ou Ctrl/⌘ + roda para aproximar.";
const DICA_SO_FUNDO = "Arraste o fundo para mover. Pinça ou Ctrl/⌘ + roda para aproximar.";
/** `leitor` = só VÊ (a trava da página e nenhuma chave de edição). Para cruzar os eixos (a trava da página × a opção Mover), monte o `ReadOnlyScope` na mão e mexa em `m.perfil`. */
const comPerfil = (leitor: boolean, filho: ReactNode) => { m.perfil.leitor = leitor; return createElement(ReadOnlyScope, { value: leitor }, filho); };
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
const motivoDoDialogo = () => dialogo()!.querySelector<HTMLTextAreaElement>("textarea")!;
/** O motivo é obrigatório (Task 16E): quem pede escreve algum. */
const escrever = (texto = "o cliente pediu") => digitar(motivoDoDialogo(), texto);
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
  m.capturado.pecas = null;
  Object.assign(m.perfil, { leitor: false, concede: null, nega: new Set<string>(), negaVer: new Set<string>() });
  Object.assign(m.colecoes, { opcoes: [COL1, COL2], carregando: false, erro: false });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false, pedidosPendentes: {}, resultadosTroca: {} });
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
    expect(dialogo()!.querySelector('label[for="mural-troca-dialog-motivo"]')!.textContent).toBe("Motivo (obrigatório)");
    expect(texto).not.toContain("(opcional)");   // o motivo é obrigatório (Task 16E)
    expect(dialogo()!.querySelector<HTMLTextAreaElement>("textarea")!.maxLength).toBe(500);
    expect(dialogo()!.querySelector<HTMLTextAreaElement>("textarea")!.required).toBe(true);
    expect(botao("Cancelar")).not.toBeNull();
    expect(botao("Enviar pedido")).not.toBeNull();
    expect(botao("Enviar pedido")!.disabled).toBe(true);   // sem motivo o botão nasce desligado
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

  it("destino 'Sem lançamento' (semana nula): o para diz 'Sem lançamento' e o pedido leva _para_semana nulo", async () => {
    const { destinos } = carregou(CARDS);
    const d = destinos.get("sub:s1:sem-lancamento")!;
    expect(d.semana).toBeNull();
    abrirDialog(card(), d);
    expect(dialogo()!.querySelector("[data-mural-troca-para]")!.textContent).toBe("Para: Fall 1 · Sem lançamento");
    escrever();
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: "s1", _para_semana: null, _motivo: "o cliente pediu" });
  });

  it("destino 'Sem subcoleção · Sem lançamento' (a coleção): o para diz os dois e o pedido leva subcoleção e semana nulas", async () => {
    const { destinos } = carregou(CARDS);
    const d = destinos.get("faixa:id:c1:sem-lancamento")!;
    abrirDialog(card(), d);
    expect(dialogo()!.querySelector("[data-mural-troca-para]")!.textContent).toBe("Para: Sem subcoleção · Sem lançamento");
    escrever();
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: null, _para_semana: null, _motivo: "o cliente pediu" });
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

  it("o motivo é OBRIGATÓRIO: vazio ou só espaços desliga o 'Enviar pedido' e nada é pedido; com texto liga", async () => {
    const { destinos } = carregou(CARDS);
    abrirDialog(card(), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    expect(botao("Enviar pedido")!.disabled).toBe(true);
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).not.toHaveBeenCalled();
    escrever("    ");
    expect(botao("Enviar pedido")!.disabled).toBe(true);   // espaços não valem
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).not.toHaveBeenCalled();
    escrever("  porque sim  ");
    expect(botao("Enviar pedido")!.disabled).toBe(false);
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc.mock.calls[0][1]).toMatchObject({ _motivo: "porque sim" });
  });

  it("apagar o texto desliga o botão de novo", () => {
    const { destinos } = carregou(CARDS);
    abrirDialog(card(), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    escrever("algum motivo");
    expect(botao("Enviar pedido")!.disabled).toBe(false);
    escrever("");
    expect(botao("Enviar pedido")!.disabled).toBe(true);
  });

  it("a peça LACRADA pede a troca como qualquer outra (Task 16E: só o lançamento real trava)", async () => {
    const { destinos } = carregou(CARDS);
    abrirDialog(card({ lacrado: true }), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    escrever();
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", expect.objectContaining({ _modelo_id: "k1" }));
  });

  it("erro do servidor: toast em PT e o Dialog CONTINUA aberto (nada fecha)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "mural_troca_integracao", code: "P0001" } });
    const { destinos } = carregou(CARDS);
    const onFechar = abrirDialog(card(), destinoDe(destinos, "FALL 27", "Fall 1", "2"));
    escrever();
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
    escrever();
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
    escrever();
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: "s1", _para_semana: "2", _motivo: "o cliente pediu" });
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

  it("o bloco 'Sem lançamento' é destino (Task 16E): soltar nele abre o Dialog 'Para: … Sem lançamento'; a peça que JÁ está nele não abre nada", () => {
    const { faixas, destinos } = carregou([...CARDS, card({ id: "k5", ref: "5000", semana: null })]);
    const semLanc = faixas.flatMap((f) => f.paineis.flatMap((p) => p.blocos)).find((b) => b.tipo === "sem_lancamento")!;
    expect(destinos.has(semLanc.chave)).toBe(true);   // antes (limitação D31) o bloco 'Sem lançamento' não era destino
    montarPagina();
    arrastar("k1", container!.querySelector(`[data-mural-bloco="${semLanc.chave}"] header`));
    expect(dialogo()).not.toBeNull();
    expect(dialogo()!.querySelector("[data-mural-troca-para]")!.textContent).toBe("Para: Fall 1 · Sem lançamento");
    act(() => { botao("Cancelar")!.click(); });
    arrastar("k5", container!.querySelector(`[data-mural-bloco="${semLanc.chave}"] header`));   // já está ali: mesmo lugar
    expect(dialogo()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("peça LANÇADA (flag) ou com data de lançamento REAL: aviso (toast.info com id fixo), o quadro não anda e nada abre", () => {
    carregou(CARDS);
    montarPagina();
    for (const id of ["k4", "k6"] as const) {
      expect(peca(id).getAttribute("data-mural-pega"), id).toBe("lancada");
      const antes = x();
      ponteiro(peca(id), "pointerdown", 100, 100);
      ponteiro(peca(id), "pointermove", 160, 100);
      ponteiro(peca(id), "pointermove", 260, 100);
      ponteiro(peca(id), "pointerup", 260, 100);
      expect(x()).toBe(antes);
    }
    expect(m.toast.info).toHaveBeenCalledTimes(2);
    expect(m.toast.info).toHaveBeenNthCalledWith(1, AVISO_PEGA.lancada, { id: "mural-pega" });
    expect(m.toast.info).toHaveBeenNthCalledWith(2, AVISO_PEGA.lancada, { id: "mural-pega" });
    expect(dialogo()).toBeNull();
  });

  it("peça LACRADA arrasta e pede como qualquer outra (Task 16E): pega 'livre', sem aviso, e soltar abre o Dialog", () => {
    const { destinos } = carregou(CARDS);
    montarPagina();
    expect(peca("k3").getAttribute("data-mural-pega")).toBe("livre");
    arrastar("k3", blocoDe(destinoDe(destinos, "FALL 27", "Fall 1", "2")).querySelector("header"));
    expect(m.toast.info).not.toHaveBeenCalled();
    expect(dialogo()).not.toBeNull();
    expect(dialogo()!.textContent).toContain("3000");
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

  it("só VÊ o Mural (sem Mover): a peça leva a marca `sem_permissao`, arrastar NÃO move o quadro, avisa (id fixo) e nunca abre o Dialog", () => {
    const { destinos } = carregou(CARDS);
    montarPagina(true);
    expect(peca("k1").getAttribute("data-mural-pega")).toBe("sem_permissao");
    const antes = x();
    sob.el = blocoDe(destinoDe(destinos, "FALL 27", "Fall 1", "2")).querySelector("header");
    ponteiro(peca("k1"), "pointerdown", 100, 100);
    ponteiro(peca("k1"), "pointermove", 160, 100);
    ponteiro(peca("k1"), "pointerup", 160, 100);
    expect(x()).toBe(antes);
    expect(dialogo()).toBeNull();
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_SEM_MOVER, { id: "mural-perm" });
    expect(m.rpc).not.toHaveBeenCalled();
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

// ═════════════════════════════ soltar FORA de um lançamento (Task 16E) ═════════════════════════════
describe("Mural — soltar fora de um lançamento: painel = subcoleção sem lançamento; faixa = coleção sem subcoleção e sem lançamento (Task 16E)", () => {
  const zona = (chave: string) => container!.querySelector<HTMLElement>(`[data-mural-zona="${chave}"]`)!;
  const tituloDoPainel = (chave: string) => zona(chave).querySelector<HTMLElement>("h3")!;
  const tituloDaFaixa = (chave: string) => zona(chave).querySelector<HTMLElement>("h2")!;
  const para = () => dialogo()!.querySelector("[data-mural-troca-para]")!.textContent;

  it("sobre o PAINEL da subcoleção, fora dos blocos: pede 'essa subcoleção, sem lançamento' (_para_semana nulo)", async () => {
    carregou(CARDS);
    montarPagina();
    arrastar("k1", tituloDoPainel("sub:s1:sem-lancamento"));
    expect(dialogo()).not.toBeNull();
    expect(para()).toBe("Para: Fall 1 · Sem lançamento");
    expect(dialogo()!.querySelector("[data-mural-troca-de]")!.textContent).toBe(`De: Fall 1 · Lançamento ${nomeLancamento(LANCAMENTOS_PADRAO, "1")}`);
    expect(m.rpc).not.toHaveBeenCalled();   // soltar só abre o pedido
    escrever();
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: "s1", _para_semana: null, _motivo: "o cliente pediu" });
  });

  it("sobre a FAIXA da coleção, fora dos painéis: pede 'essa coleção, sem subcoleção e sem lançamento' (_para_subcolecao_id e _para_semana nulos)", async () => {
    carregou(CARDS);
    montarPagina();
    arrastar("k1", tituloDaFaixa("faixa:id:c1:sem-lancamento"));
    expect(dialogo()).not.toBeNull();
    expect(para()).toBe("Para: Sem subcoleção · Sem lançamento");
    escrever();
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: null, _para_semana: null, _motivo: "o cliente pediu" });
  });

  it("a faixa de OUTRA coleção: o para leva o nome da coleção", () => {
    carregou(CARDS);
    montarPagina();
    arrastar("k1", tituloDaFaixa("faixa:id:c2:sem-lancamento"));
    expect(para()).toBe("Para: SPRING 27 · Sem subcoleção · Sem lançamento");
  });

  it("o painel de OUTRA coleção: a subcoleção dela, sem lançamento", () => {
    carregou(CARDS);
    montarPagina();
    arrastar("k1", tituloDoPainel("sub:s3:sem-lancamento"));
    expect(para()).toBe("Para: SPRING 27 · Spring 1 · Sem lançamento");
  });

  it("fora de qualquer faixa (o fundo do conteúdo, a janela, a página) NÃO abre nada", () => {
    carregou(CARDS);
    montarPagina();
    arrastar("k1", conteudo());
    expect(dialogo()).toBeNull();
    arrastar("k1", container!.querySelector('[data-testid="mural-quadro"]'));
    expect(dialogo()).toBeNull();
    arrastar("k1", document.body);
    expect(dialogo()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("destino igual à origem não faz nada: peça já 'sem lançamento' solta no painel dela; peça 'sem subcoleção e sem lançamento' solta na faixa dela", () => {
    carregou([...CARDS, card({ id: "k5", ref: "5000", semana: null }), card({ id: "k7", ref: "7000", subcolecao: null, semana: null })]);
    montarPagina();
    arrastar("k5", tituloDoPainel("sub:s1:sem-lancamento"));
    expect(dialogo()).toBeNull();
    arrastar("k7", tituloDaFaixa("faixa:id:c1:sem-lancamento"));
    expect(dialogo()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
    // …mas a peça 'sem lançamento' solta na FAIXA muda de subcoleção (sai de Fall 1 para Sem subcoleção): pede
    arrastar("k5", tituloDaFaixa("faixa:id:c1:sem-lancamento"));
    expect(para()).toBe("Para: Sem subcoleção · Sem lançamento");
  });

  it("a moldura azul de destino vai para o painel (e depois para a faixa) enquanto a peça está na mão; no mesmo lugar da origem, nenhuma", () => {
    carregou([...CARDS, card({ id: "k5", ref: "5000", semana: null })]);
    montarPagina();
    const marcado = () => container!.querySelectorAll('[data-mural-destino="true"]').length;
    ponteiro(peca("k1"), "pointerdown", 100, 100);
    sob.el = tituloDoPainel("sub:s1:sem-lancamento");
    ponteiro(peca("k1"), "pointermove", 160, 130);
    expect(zona("sub:s1:sem-lancamento").getAttribute("data-mural-destino")).toBe("true");
    sob.el = tituloDaFaixa("faixa:id:c1:sem-lancamento");
    ponteiro(peca("k1"), "pointermove", 170, 130);
    expect(zona("sub:s1:sem-lancamento").getAttribute("data-mural-destino")).toBeNull();
    expect(zona("faixa:id:c1:sem-lancamento").getAttribute("data-mural-destino")).toBe("true");
    ponteiro(peca("k1"), "pointerup", 170, 130);
    act(() => { botao("Cancelar")!.click(); });
    expect(marcado()).toBe(0);
    // a peça que já está 'sem lançamento' na subcoleção: o painel dela NÃO é destino (mesmo lugar) — nenhuma moldura
    ponteiro(peca("k5"), "pointerdown", 100, 100);
    sob.el = tituloDoPainel("sub:s1:sem-lancamento");
    ponteiro(peca("k5"), "pointermove", 160, 130);
    expect(marcado()).toBe(0);
    ponteiro(peca("k5"), "pointerup", 160, 130);
    expect(dialogo()).toBeNull();
  });
});


// ═════════════════════════════ Mover é uma opção PRÓPRIA (23/dez): Ver/Editar do Mural não bastam, e o Planejamento não é exigido ═════════════════════════════
describe("Mural — arrastar e pedir a troca dependem SÓ da opção Mover", () => {
  const PEDIDO_PENDENTE: PedidoTroca = {
    id: "p1", modeloId: "k1", de: { colecao: "FALL 27", subcolecao: "Fall 1", semana: "1" },
    para: { colecaoId: "c2", colecao: "SPRING 27", subcolecaoId: "s3", subcolecao: "Spring 1", semana: "3" },
    motivo: "o cliente pediu", status: "pendente", pedidoPor: "u1", pedidoPorNome: "Eu", pedidoEm: "2026-12-22T10:05:00-03:00",
    decididoPorNome: null, decididoEm: null, motivoDecisao: null, vistoEm: null, vistoPorNome: null,
  };
  const marcados = () => container!.querySelectorAll('[data-mural-destino="true"]').length;
  const pecasMarcadas = () => Array.from(container!.querySelectorAll("button[data-mural-peca]")).map((p) => p.getAttribute("data-mural-pega"));
  const rodapeDoPainel = () => document.querySelector<HTMLElement>("[data-mural-rodape]");
  const abrirPainel = (id = "k1") => { act(() => { peca(id).click(); }); };
  /** Editar do Mural, do Planejamento e do Desenvolvimento, MAS NÃO a opção Mover. */
  const editaTudoMenosMover = () => { m.perfil.nega = new Set([CHAVE_MOVER]); };
  /** SÓ a opção Mover (nada do Planejamento nem do Desenvolvimento; nem o Editar do Mural). */
  const soMover = () => { m.perfil.concede = new Set([CHAVE_MOVER]); };

  it("com Editar do Mural, do Planejamento e do Desenvolvimento, SEM Mover: toda peça leva `sem_permissao` e o quadro segue recebendo `pecas`, mas nada vira destino (nenhuma moldura azul)", () => {
    const { destinos } = carregou(CARDS);
    editaTudoMenosMover();
    montarPagina(false);   // a trava da PÁGINA está livre: quem decide é a opção
    expect(pecasMarcadas()).toEqual(CARDS.map(() => "sem_permissao"));
    // o quadro recebeu `pecas` (as peças avisam), mas quem não tem Mover NÃO lê "Arraste uma peça… para pedir a troca": só o fundo move o quadro
    expect(container!.querySelector('[aria-label="Mover o quadro"]')?.getAttribute("title")).toBe(DICA_SO_FUNDO);
    sob.el = blocoDe(destinoDe(destinos, "FALL 27", "Fall 1", "2")).querySelector("header");
    ponteiro(peca("k1"), "pointerdown", 100, 100);
    ponteiro(peca("k1"), "pointermove", 160, 100);
    ponteiro(peca("k1"), "pointermove", 300, 100);
    expect(marcados()).toBe(0);
    expect(container!.querySelector('[data-testid="mural-sombra"]')!.children.length).toBe(0);   // nem sombra
    ponteiro(peca("k1"), "pointerup", 300, 100);
  });

  it("a dica do botão 'Mover o quadro' diz 'Arraste uma peça…' só para quem tem Mover; sem Mover só o fundo move o quadro", () => {
    carregou(CARDS);
    soMover();
    montarPagina(false);
    const titulo = () => container!.querySelector('[aria-label="Mover o quadro"]')?.getAttribute("title");
    expect(titulo()).toBe(DICA_COM_PECAS);
    expect(titulo()).toContain("Arraste uma peça até outro lançamento para pedir a troca");
    act(() => { root!.unmount(); }); container!.remove();
    m.perfil.concede = null;
    editaTudoMenosMover();
    montarPagina(false);
    expect(titulo()).toBe(DICA_SO_FUNDO);
    expect(titulo()).not.toContain("Arraste uma peça");
    expect(titulo()).not.toContain("pedir a troca");
    act(() => { root!.unmount(); }); container!.remove();
    m.perfil.nega = new Set<string>();
    montarPagina(true);   // só VÊ (a trava da página e nenhuma chave de edição)
    expect(titulo()).toBe(DICA_SO_FUNDO);
  });

  it("sem Mover: o gesto de arrastar avisa UMA vez por gesto com `toast.info(AVISO_SEM_MOVER, { id: \"mural-perm\" })`, o quadro não anda, nenhum Dialog abre e nenhuma RPC é chamada", () => {
    const { destinos } = carregou(CARDS);
    editaTudoMenosMover();
    montarPagina(false);
    const antes = x();
    arrastar("k1", blocoDe(destinoDe(destinos, "FALL 27", "Fall 1", "2")).querySelector("header"));
    expect(x()).toBe(antes);
    expect(m.toast.info).toHaveBeenCalledTimes(1);
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_SEM_MOVER, { id: "mural-perm" });
    expect(dialogo()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sem Mover, a peça LANÇADA e a com pedido também recebem o aviso de PERMISSÃO (a falta da opção vem antes do motivo da peça)", () => {
    carregou(CARDS);
    Object.assign(m.dados, { pedidosPendentes: { k2: PEDIDO_PENDENTE } });
    editaTudoMenosMover();
    montarPagina(false);
    for (const id of ["k4", "k6", "k2"]) {
      expect(peca(id).getAttribute("data-mural-pega"), id).toBe("sem_permissao");
      ponteiro(peca(id), "pointerdown", 100, 100);
      ponteiro(peca(id), "pointermove", 160, 100);
      ponteiro(peca(id), "pointerup", 160, 100);
    }
    expect(m.toast.info).toHaveBeenCalledTimes(3);
    for (const [texto, opcoes] of m.toast.info.mock.calls) {
      expect(texto).toBe(AVISO_SEM_MOVER);
      expect(opcoes).toEqual({ id: "mural-perm" });
    }
    expect(m.toast.info).not.toHaveBeenCalledWith(AVISO_PEGA.lancada, expect.anything());
  });

  it("sem Mover, o rodapé da peça é o de LEITURA: mostra o pedido esperando, sem 'Pedir troca' nem 'Cancelar pedido' e sem a área de troca", () => {
    carregou(CARDS);
    Object.assign(m.dados, { pedidosPendentes: { k1: PEDIDO_PENDENTE } });
    editaTudoMenosMover();
    montarPagina(false);
    abrirPainel("k1");
    expect(rodapeDoPainel()).not.toBeNull();
    expect(rodapeDoPainel()!.querySelector("[data-mural-troca-leitura]")).not.toBeNull();
    expect(document.querySelector("[data-mural-troca]")).toBeNull();
    const botoes = Array.from(rodapeDoPainel()!.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim());
    expect(botoes).toEqual([]);
    expect(rodapeDoPainel()!.querySelector('[role="button"]:not([aria-disabled="true"])')).toBeNull();
  });

  it("sem Mover e sem pedido nem resultado: a peça aberta nem tem rodapé", () => {
    carregou(CARDS);
    editaTudoMenosMover();
    montarPagina(false);
    abrirPainel("k1");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(rodapeDoPainel()).toBeNull();
    expect(document.querySelector("[data-mural-troca]")).toBeNull();
  });

  it("COM Mover e SEM Editar da página (nem Planejamento nem Desenvolvimento): a peça é 'livre', soltar abre o Dialog e o pedido sai", async () => {
    const { destinos } = carregou(CARDS);
    soMover();
    montarPagina(false);
    expect(peca("k1").getAttribute("data-mural-pega")).toBe("livre");
    arrastar("k1", blocoDe(destinoDe(destinos, "FALL 27", "Fall 1", "2")).querySelector("header"));
    expect(dialogo()).not.toBeNull();
    expect(botao("Enviar pedido")!.closest("fieldset[disabled]")).toBeNull();
    escrever();
    expect(botao("Enviar pedido")!.disabled).toBe(false);
    act(() => { botao("Enviar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", expect.objectContaining({ _modelo_id: "k1", _para_semana: "2" }));
    expect(m.toast.info).not.toHaveBeenCalled();
  });

  it("COM Mover e SEM Editar da página: a área de troca do painel aparece e os botões estão habilitados", () => {
    carregou(CARDS);
    soMover();
    montarPagina(false);
    abrirPainel("k1");
    const area = document.querySelector<HTMLElement>("[data-mural-troca]");
    expect(area).not.toBeNull();
    expect(area!.closest("fieldset[disabled]")).toBeNull();
    const pedir = Array.from(area!.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === "Pedir troca")!;
    expect(pedir).toBeDefined();
    expect(pedir.closest("fieldset[disabled]")).toBeNull();
  });

  it("COM Mover mesmo sob a trava de 'somente leitura' da PÁGINA (eixos cruzados): a opção manda — a área do painel está viva, arrasta e o Dialog vale", () => {
    const { destinos } = carregou(CARDS);
    soMover();
    montar(createElement(ReadOnlyScope, { value: true }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));
    abrirPainel("k1");
    const area = document.querySelector<HTMLElement>("[data-mural-troca]")!;
    expect(area).not.toBeNull();
    expect(area.closest("fieldset[disabled]")).toBeNull();
    expect(Array.from(area.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === "Pedir troca")!.closest("fieldset[disabled]")).toBeNull();
    act(() => { Array.from(document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => (b.textContent ?? "").trim() === "Close")!.click(); });
    expect(peca("k1").getAttribute("data-mural-pega")).toBe("livre");
    arrastar("k1", blocoDe(destinoDe(destinos, "FALL 27", "Fall 1", "2")).querySelector("header"));
    expect(dialogo()).not.toBeNull();
    expect(botao("Cancelar")!.closest("fieldset[disabled]")).toBeNull();
    escrever();
    expect(botao("Enviar pedido")!.disabled).toBe(false);
  });

  it("SEM Mover mesmo com a página livre (Editar do Mural): o rodapé da peça fica TRAVADO (o pedido esperando aparece só para ler), não decidido pela trava da página", () => {
    carregou(CARDS);
    Object.assign(m.dados, { pedidosPendentes: { k1: PEDIDO_PENDENTE } });
    m.perfil.concede = new Set([CHAVE_MURAL]);   // Editar do Mural, e só
    montarPagina(false);
    abrirPainel("k1");
    const rodape = rodapeDoPainel()!;
    expect(rodape.querySelector("fieldset[disabled]")).not.toBeNull();   // a trava é a da opção, não a da página (que está livre)
    expect(document.querySelector("[data-mural-troca]")).toBeNull();
  });

  it("SÓ Ver + Aprovar (sem Mover): o resultado que a própria pessoa pediu aparece só para ler — nem 'Confirmar' nem 'Pedir troca' — e nenhuma RPC sai", () => {
    carregou(CARDS);
    // o pedido é de `u1` (quem está olhando): com Mover ele veria o "Confirmar"; Aprovar é outra opção e NÃO o dá
    const resultado: PedidoTroca = { ...PEDIDO_PENDENTE, id: "r1", status: "aprovado", decididoPorNome: "Bia", decididoEm: "2026-12-22T14:30:00-03:00" };
    Object.assign(m.dados, { resultadosTroca: { k1: [resultado] } });
    m.perfil.concede = new Set([CHAVE_APROVAR_TROCA]);
    montarPagina(false);
    abrirPainel("k1");
    const rodape = rodapeDoPainel()!;
    expect(rodape.querySelector("[data-mural-troca-leitura]")).not.toBeNull();
    expect(rodape.textContent).toContain("Troca aprovada");
    expect(document.querySelector("[data-mural-troca]")).toBeNull();
    const textos = Array.from(rodape.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim());
    expect(textos).not.toContain("Confirmar");
    expect(textos).not.toContain("Pedir troca");
    expect(rodape.textContent).toContain("Aguardando Eu confirmar o resultado.");
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("2ª trava do Mover: sem a opção, chamar `aoSoltar` direto (sem o gesto) NÃO abre o Dialog, e `destinoValido` diz que nada é destino", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    editaTudoMenosMover();
    montarPagina(false);
    const pecas = m.capturado.pecas!;
    expect(pecas).not.toBeNull();
    expect(pecas.destinoValido(d.blocoChave, "k1")).toBe(false);
    act(() => { pecas.aoSoltar("k1", d.blocoChave); });
    expect(dialogo()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("... e com Mover os MESMOS dois chamados valem (o teste de cima enxerga a trava, não um destino inválido)", () => {
    const { destinos } = carregou(CARDS);
    const d = destinoDe(destinos, "FALL 27", "Fall 1", "2");
    soMover();
    montarPagina(false);
    const pecas = m.capturado.pecas!;
    expect(pecas.destinoValido(d.blocoChave, "k1")).toBe(true);
    act(() => { pecas.aoSoltar("k1", d.blocoChave); });
    expect(dialogo()).not.toBeNull();
  });
});
