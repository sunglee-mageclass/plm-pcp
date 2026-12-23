// @vitest-environment happy-dom
// Mural — Task 15: o PEDIDO DE TROCA de lançamento pelo painel da peça (`MuralTrocaArea`), o contorno da peça com pedido pendente (amarelo; Task 16C: vermelho/verde até quem pediu confirmar o
// resultado, lacrada com a borda esquerda verde grossa, e o bloco do resultado com o botão "Confirmar" no painel) e a permissão nova "Aprovar troca de lançamento". Desenho § 5.3 e § 6.4; plano D31. Molde: `mural-peca-sheet-leitor.test.ts` (happy-dom, `createElement`, sem testing-library).
// ⚠️ O cliente do supabase é SEMPRE de mentira aqui (o `.env` aponta para produção): nenhum teste deste arquivo chega ao banco.
// O `Select` do Radix não abre em happy-dom: o mock o troca por um <select> nativo (mesma API value/onValueChange; o aria-label do SelectTrigger vai para o <select>).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ALL_PAGE_KEYS, PAGES_CATALOG } from "@/lib/permissions-catalog";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import { CHAVE_APROVAR_TROCA, type EntradaMural, type FaixaMural, type MuralCard, type MuralColecao, type MuralSubcolecao } from "@/lib/mural/tipos";
import { AVISO_PEGA, type PedidoTroca } from "@/lib/mural/troca";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[] },
  real: false,                        // true = o `useMuralDados` de verdade, lendo o cliente de mentira
  auth: { user: { id: "u1" } as { id: string } | null, isTenantAdmin: false, isSuperAdmin: false },
  /** QUEM está olhando: `leitor` (o `comPerfil`) = só VÊ (nenhuma chave de edição); `nega` tira só as chaves nomeadas. */
  perfil: { leitor: false, nega: new Set<string>() },
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  tabelas: {} as Record<string, Array<Record<string, unknown>>>,
  falha: {} as Record<string, { message: string; code?: string } | undefined>,
  lidas: [] as string[],
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useMuralDados", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useMuralDados")>();
  return { ...real, useMuralDados: (...a: Parameters<typeof real.useMuralDados>) => (m.real ? real.useMuralDados(...a) : m.dados) };
});
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => ({ etapas: null, carregando: false, erro: false, tentarDeNovo: () => {} }) }));   // Task 16E: a config das etapas da peça não é o assunto deste arquivo (o supabase de mentira daqui não a lê)
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ ...m.auth, canView: () => true, canEdit: (chave: string) => !m.perfil.leitor && !m.perfil.nega.has(chave), session: null, loading: false }),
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
vi.mock("@/integrations/supabase/client", () => {
  // Imita só o que a leitura do Mural usa do supabase-js (`from/select/in/is/eq/order/range` + `await`), APLICANDO os filtros sobre as linhas de `m.tabelas`.
  const from = (tabela: string) => {
    m.lidas.push(tabela);
    const filtros: Array<[string, string, unknown]> = [];
    let faixa: [number, number] | null = null;
    const b: any = {
      select() { return b; },
      in(col: string, v: unknown[]) { filtros.push(["in", col, v]); return b; },
      is(col: string, v: unknown) { filtros.push(["is", col, v]); return b; },
      eq(col: string, v: unknown) { filtros.push(["eq", col, v]); return b; },
      order() { return b; },
      range(de: number, ate: number) { faixa = [de, ate]; return b; },
      then(ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) {
        const falha = m.falha[tabela];
        if (falha) return Promise.resolve({ data: null, error: falha }).then(ok, ko);
        let rows = m.tabelas[tabela] ?? [];
        for (const [op, col, v] of filtros) {
          rows = rows.filter((r) => (op === "in" ? (v as unknown[]).includes(r[col]) : op === "eq" ? r[col] === v : r[col] == null));
        }
        if (faixa) rows = rows.slice(faixa[0], faixa[1] + 1);
        return Promise.resolve({ data: rows, error: null }).then(ok, ko);
      },
    };
    return b;
  };
  return { supabase: { from, rpc: (...a: unknown[]) => m.rpc(...a) } };
});
// Select Radix não abre em happy-dom: <select> nativo. O aria-label real mora no SelectTrigger (filho); o mock o propaga para o <select>.
vi.mock("@/components/ui/select", () => {
  const React = require("react");
  const rotuloDoTrigger = (children: any): string | undefined => {
    let rotulo: string | undefined;
    React.Children.forEach(children, (ch: any) => { if (ch?.props && typeof ch.props["aria-label"] === "string") rotulo = ch.props["aria-label"]; });
    return rotulo;
  };
  return {
    Select: (p: any) => React.createElement("select", { "aria-label": rotuloDoTrigger(p.children), value: p.value, disabled: p.disabled, onChange: (e: any) => p.onValueChange(e.target.value) },
      React.createElement("option", { value: "" }, "—"), p.children),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: (p: any) => React.createElement(React.Fragment, null, p.children),
    SelectItem: (p: any) => React.createElement("option", { value: p.value }, p.children),
  };
});

// `IntersectionObserver` falso: marca tudo como perto na hora (o do happy-dom nunca dispara).
class IOFalso {
  cb: (e: unknown[]) => void;
  constructor(cb: (e: unknown[]) => void) { this.cb = cb; }
  observe(el: Element) { this.cb([{ target: el, isIntersecting: true }]); }
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralPage } = await import("@/components/mural/MuralPage");
const { ReadOnlyScope } = await import("@/components/RequirePermission");

// ───────────────────────── fixtures ─────────────────────────
const col = (id: string, nome: string): MuralColecao => ({ chave: `id:${id}`, id, nome, tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null });
const COL1 = col("c1", "FALL 27");
const COL2 = col("c2", "SPRING 27");
const sub = (id: string, colecaoId: string, nome: string, ordem: number, semanas: string[]): MuralSubcolecao => ({
  id, colecaoId, nome, ordem, semanas, datas: Object.fromEntries(semanas.map((s, i) => [s, `2026-0${i + 2}-18`])), dataPadrao: null,
});
const SUBS = [sub("s1", "c1", "Fall 1", 1, ["1", "2"]), sub("s2", "c1", "Fall 2", 2, ["1"]), sub("s3", "c2", "Spring 1", 1, ["1", "3"])];
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: null,
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [], ...over,
  };
}
function entrada(cards: MuralCard[]): EntradaMural {
  return { colecoes: [COL1, COL2], subcolecoes: SUBS, cards, vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
}
function pedido(over: Partial<PedidoTroca> = {}): PedidoTroca {
  return {
    id: "p1", modeloId: "k1", de: { colecao: "FALL 27", subcolecao: "Fall 1", semana: "1" },
    para: { colecaoId: "c2", colecao: "SPRING 27", subcolecaoId: "s3", subcolecao: "Spring 1", semana: "3" },
    motivo: "o cliente pediu", status: "pendente", pedidoPor: "u2", pedidoPorNome: "Ana", pedidoEm: "2026-12-22T10:05:00-03:00",
    decididoPorNome: null, decididoEm: null, motivoDecisao: null, vistoEm: null, vistoPorNome: null, ...over,
  };
}
/** Um resultado ainda NÃO confirmado: pedido de `u2` (Ana), decidido por Bia. */
function resultado(status: "aprovado" | "recusado", over: Partial<PedidoTroca> = {}): PedidoTroca {
  return pedido({
    id: "r1", status, pedidoPor: "u2", pedidoPorNome: "Ana", decididoPorNome: "Bia", decididoEm: "2026-12-22T14:30:00-03:00",
    motivoDecisao: status === "recusado" ? "fora do prazo da fábrica" : null, ...over,
  });
}
/** `resultados` na ordem do `useMuralDados`: do MAIS RECENTE ao mais antigo (a lista de cada card sai na mesma ordem). */
function carregou(cards: MuralCard[], pedidos: PedidoTroca[] = [], resultados: PedidoTroca[] = []): FaixaMural[] {
  const e = entrada(cards);
  const faixas = organizarMural(e);
  const porCard: Record<string, PedidoTroca[]> = {};
  for (const r of resultados) (porCard[r.modeloId] ??= []).push(r);
  Object.assign(m.dados, {
    faixas, entrada: e, carregando: false, erro: false,
    pedidosPendentes: Object.fromEntries(pedidos.map((p) => [p.modeloId, p])), resultadosTroca: porCard,
  });
  return faixas;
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
/** `leitor` = só VÊ o Mural: a trava da página e nenhuma chave de edição (nem a opção Mover). */
const comPerfil = (leitor: boolean, filho: ReactNode) => { m.perfil.leitor = leitor; return createElement(ReadOnlyScope, { value: leitor }, filho); };
const pagina = (leitor = false) => montar(comPerfil(leitor, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));

const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const area = () => document.querySelector<HTMLElement>("[data-mural-troca]");
const textoDaArea = () => area()?.textContent ?? "";
const pecaDoQuadro = (id = "k1") => container!.querySelector<HTMLElement>(`button[data-mural-peca="${id}"]`)!;
const abrir = (id = "k1") => { act(() => { pecaDoQuadro(id).click(); }); };
const porTexto = (escopo: ParentNode, seletor: string, texto: string) =>
  Array.from(escopo.querySelectorAll<HTMLElement>(seletor)).find((e) => (e.textContent ?? "").trim() === texto) ?? null;
const campo = (rotulo: string) => area()!.querySelector<HTMLSelectElement>(`select[aria-label="${rotulo}"]`)!;
const botao = (texto: string) => porTexto(area()!, "button", texto) as HTMLButtonElement | null;
const escolher = (rotulo: string, valor: string) => {
  const s = campo(rotulo);
  act(() => { s.value = valor; s.dispatchEvent(new Event("change", { bubbles: true })); });
};
const digitar = (el: HTMLTextAreaElement, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => { set.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
/** O `value` das opções de um <select> (sem a opção vazia do mock). */
const opcoes = (rotulo: string) => Array.from(campo(rotulo).options).map((o) => o.value).filter(Boolean);
const textosDasOpcoes = (rotulo: string) => Array.from(campo(rotulo).options).filter((o) => o.value).map((o) => o.textContent);
/** O `value` da opção de `rotulo` cujo texto é `texto` (a chave interna da opção nunca é lida como texto pelo teste). */
const valorDe = (rotulo: string, texto: string): string => Array.from(campo(rotulo).options).find((o) => o.textContent === texto)!.value;
const tick = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
/** O motivo do pedido é OBRIGATÓRIO (Task 16E): o botão "Pedir troca" só liga com algum texto. */
const escrever = (texto = "o cliente pediu") => digitar(area()!.querySelector<HTMLTextAreaElement>("textarea")!, texto);
const dois = (n: number) => String(n).padStart(2, "0");
/** "dd/mm/aaaa hh:mm" em HORA LOCAL (o esperado sai dos getters locais: o teste vale em qualquer fuso). */
const emHoraLocal = (iso: string) => { const d = new Date(iso); return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`; };

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.real = false;
  m.pref.valor = ["id:c1", "id:c2"];
  Object.assign(m.colecoes, { opcoes: [COL1, COL2], carregando: false, erro: false });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false, pedidosPendentes: {}, resultadosTroca: {} });
  Object.assign(m.auth, { user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false });
  Object.assign(m.perfil, { leitor: false, nega: new Set<string>() });
  m.rpc.mockReset().mockResolvedValue({ data: "pedido-novo", error: null });
  m.toast.success.mockReset(); m.toast.error.mockReset();
  m.tabelas = {}; m.falha = {}; m.lidas.length = 0;
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

// ───────────────────────── a permissão nova ─────────────────────────
describe("Mural — permissão 'Aprovar troca de lançamento'", () => {
  it("a secao nova esta no catalogo (pagina criacao_mural) e em ALL_PAGE_KEYS", () => {
    expect(CHAVE_APROVAR_TROCA).toBe("criacao_mural:aprovar_troca_lancamento");
    const pagina = PAGES_CATALOG.flatMap((mod) => mod.pages).find((p) => p.key === "criacao_mural")!;
    const chaves = (pagina.sections ?? []).map((s) => s.key);
    expect(chaves).toContain(CHAVE_APROVAR_TROCA);
    expect(chaves.indexOf(CHAVE_APROVAR_TROCA)).toBe(chaves.indexOf("criacao_mural:mover_lancamento") + 1);   // logo depois de "Mover card para outro lançamento"
    expect(pagina.sections!.find((s) => s.key === CHAVE_APROVAR_TROCA)).toEqual({
      key: CHAVE_APROVAR_TROCA, label: "Aprovar troca de lançamento", soEdicao: true,
      hint: 'Aprova ou recusa os pedidos de troca feitos no Mural. É separada de "Mover card": quem pede não aprova só por pedir.',
    });
    expect(ALL_PAGE_KEYS).toContain(CHAVE_APROVAR_TROCA);
    expect(ALL_PAGE_KEYS.filter((k) => k === CHAVE_APROVAR_TROCA)).toHaveLength(1);
    // a chave antiga (na página do Planejamento) saiu do catálogo
    expect(ALL_PAGE_KEYS).not.toContain("criacao_planejamento:aprovar_troca_lancamento");
  });
});

// ───────────────────────── o contorno da peça ─────────────────────────
describe("Mural — peça com pedido de troca pendente", () => {
  it("peca com pedido pendente tem contorno AMARELO (border-mural-pedido) e o aria-label diz pendente", () => {
    carregou([card(), card({ id: "k2", ref: "2000" })], [pedido()]);
    pagina();
    const comPedido = pecaDoQuadro("k1");
    const semPedido = pecaDoQuadro("k2");
    expect(comPedido.className).toContain("border-mural-pedido");   // o amarelo ESCURO do tema (Task 16E), não o âmbar da REF
    expect(comPedido.className).not.toContain("border-warning");
    expect(comPedido.className).not.toContain("border-destructive");
    expect(comPedido.getAttribute("aria-label")).toContain("com pedido de troca pendente");
    expect(semPedido.className).toContain("border-border");
    expect(semPedido.className).not.toMatch(/border-(mural-pedido|destructive|success)/);
    expect(semPedido.getAttribute("aria-label")).not.toContain("pendente");
  });

  it("quando o pedido some da leitura (aprovado, recusado, cancelado), o contorno amarelo sai", () => {
    carregou([card()], [pedido()]);
    pagina(true);
    expect(pecaDoQuadro("k1").className).toContain("border-mural-pedido");
    carregou([card()], []);
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, comPerfil(true, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
    expect(pecaDoQuadro("k1").className).not.toContain("border-mural-pedido");
    expect(pecaDoQuadro("k1").className).toContain("border-border");
  });
});

describe("Mural — o resultado da troca na peça (Task 16C): recusado vermelho, aprovado verde, até quem pediu confirmar", () => {
  it("recusado = contorno vermelho (border-destructive) e aria-label 'troca recusada'", () => {
    carregou([card()], [], [resultado("recusado")]);
    pagina();
    const peca = pecaDoQuadro("k1");
    expect(peca.className).toContain("border-destructive");
    expect(peca.className).not.toMatch(/border-(mural-pedido|success)\b/);
    expect(peca.getAttribute("aria-label")).toBe("Blusa Lis (REF 1234), INT, troca recusada");
  });

  it("aprovado = contorno verde (border-success) e aria-label 'troca aprovada'", () => {
    carregou([card()], [], [resultado("aprovado")]);
    pagina();
    const peca = pecaDoQuadro("k1");
    expect(peca.className).toContain("border-success");
    expect(peca.className).not.toMatch(/border-(mural-pedido|destructive)\b/);
    expect(peca.getAttribute("aria-label")).toBe("Blusa Lis (REF 1234), INT, troca aprovada");
  });

  it("as 3 cores são de TOKEN do tema (nada de cor solta) e só pinta a peça do resultado: a vizinha segue com border-border", () => {
    carregou([card(), card({ id: "k2", ref: "2000" }), card({ id: "k3", ref: "3000" })], [pedido({ modeloId: "k3", id: "p3" })], [resultado("recusado")]);
    pagina();
    expect(pecaDoQuadro("k1").className).toContain("border-destructive");
    expect(pecaDoQuadro("k2").className).toContain("border-border");
    expect(pecaDoQuadro("k3").className).toContain("border-mural-pedido");
    for (const id of ["k1", "k2", "k3"]) expect(pecaDoQuadro(id).className, id).not.toMatch(/#[0-9a-f]{3,6}|oklch|hsl|rgb\(|bg-\[|border-\[|(red|green|yellow|amber)-\d/i);
  });

  it("o pedido PENDENTE vence o resultado antigo (um pedido novo já confirma o anterior): amarelo, aria 'pendente'", () => {
    carregou([card()], [pedido()], [resultado("recusado")]);
    pagina();
    const peca = pecaDoQuadro("k1");
    expect(peca.className).toContain("border-mural-pedido");
    expect(peca.className).not.toContain("border-destructive");
    expect(peca.getAttribute("aria-label")).toContain("pendente");
    expect(peca.getAttribute("aria-label")).not.toContain("recusada");
  });

  it("resultado confirmado (sai da leitura): a peça volta ao contorno normal", () => {
    carregou([card()], [], [resultado("aprovado")]);
    pagina(true);
    expect(pecaDoQuadro("k1").className).toContain("border-success");
    carregou([card()], [], []);
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, comPerfil(true, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
    expect(pecaDoQuadro("k1").className).toContain("border-border");
    expect(pecaDoQuadro("k1").className).not.toMatch(/border-(success|destructive|mural-pedido)\b/);
  });

  it("o leitor também vê a cor do resultado (só o painel muda para ele)", () => {
    carregou([card(), card({ id: "k2", ref: "2000" })], [], [resultado("recusado"), resultado("aprovado", { id: "r2", modeloId: "k2" })]);
    pagina(true);
    expect(pecaDoQuadro("k1").className).toContain("border-destructive");
    expect(pecaDoQuadro("k2").className).toContain("border-success");
  });

  it("a peça aberta no painel continua azul (primary) por cima, com o contorno do estado no className", () => {
    carregou([card()], [], [resultado("recusado")]);
    pagina();
    const peca = pecaDoQuadro("k1");
    expect(peca.className).toContain("data-[selecionada=true]:border-primary");   // a marca é posta pelo quadro direto no DOM; o azul vem desta classe (variante: vence a cor base)
    abrir();
    expect(peca.getAttribute("data-selecionada")).toBe("true");
    expect(peca.className).toContain("border-destructive");
  });
});

describe("Mural — peça LACRADA: borda esquerda mais grossa e verde (Task 16C)", () => {
  const esquerdaVerdeGrossa = (el: HTMLElement) => {
    const classes = el.className.split(/\s+/);
    return classes.includes("border-l-4") && classes.includes("border-l-success");
  };

  it("lacrada ganha border-l-4 + border-l-success; a que não está lacrada não", () => {
    carregou([card({ lacrado: true, lacradoEm: "2026-12-10T12:00:00-03:00" }), card({ id: "k2", ref: "2000" })]);
    pagina();
    expect(esquerdaVerdeGrossa(pecaDoQuadro("k1"))).toBe(true);
    expect(esquerdaVerdeGrossa(pecaDoQuadro("k2"))).toBe(false);
    expect(pecaDoQuadro("k2").className).not.toContain("border-l-");
  });

  it("SOMA com o contorno de cima: lacrada + pendente (amarelo), + recusado (vermelho), + aprovado (verde), + nada (cinza) — as classes dos dois valem juntas", () => {
    const casos: Array<[string, string, PedidoTroca[], PedidoTroca[]]> = [
      ["k1", "border-mural-pedido", [pedido()], []],
      ["k2", "border-destructive", [], [resultado("recusado", { modeloId: "k2", id: "r2" })]],
      ["k3", "border-success", [], [resultado("aprovado", { modeloId: "k3", id: "r3" })]],
      ["k4", "border-border", [], []],
    ];
    carregou(
      casos.map(([id]) => card({ id, ref: id, lacrado: true })),
      casos.flatMap(([, , pend]) => pend), casos.flatMap(([, , , res]) => res),
    );
    pagina();
    for (const [id, contorno] of casos) {
      const el = pecaDoQuadro(id);
      expect(el.className, id).toContain(contorno);
      expect(esquerdaVerdeGrossa(el), id).toBe(true);
      expect(el.className, id).toContain("border-2");
    }
  });

  it("o leitor também vê a lacrada", () => {
    carregou([card({ lacrado: true })]);
    pagina(true);
    expect(esquerdaVerdeGrossa(pecaDoQuadro("k1"))).toBe(true);
  });

  it("aberta: o azul continua por cima (a classe do estado selecionado segue no className junto da esquerda grossa)", () => {
    carregou([card({ lacrado: true })]);
    pagina();
    abrir();
    const peca = pecaDoQuadro("k1");
    expect(peca.getAttribute("data-selecionada")).toBe("true");
    expect(peca.className).toContain("data-[selecionada=true]:border-primary");
    expect(esquerdaVerdeGrossa(peca)).toBe(true);
  });
});

// ───────────────────────── a área "Mover para outro lançamento" ─────────────────────────
describe("Mural — área 'Mover para outro lançamento' no painel da peça", () => {
  it("lançada (flag), com data de lançamento REAL e com pedido pendente mostram o aviso e nao o formulario", () => {
    carregou(
      [card({ id: "k1", lancado: true }), card({ id: "k2", ref: "2", dataLancamentoReal: "2026-02-20" }), card({ id: "k3", ref: "3" })],
      [pedido({ modeloId: "k3", id: "p3" })],
    );
    pagina();
    const casos: Array<[string, string]> = [["k1", AVISO_PEGA.lancada], ["k2", AVISO_PEGA.lancada], ["k3", AVISO_PEGA.pendente]];
    for (const [id, aviso] of casos) {
      abrir(id);
      expect(area(), id).not.toBeNull();
      expect(textoDaArea(), id).toContain(aviso);
      expect(area()!.querySelector("select, textarea"), id).toBeNull();
      expect(botao("Pedir troca"), id).toBeNull();
      act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    }
  });

  it("a peça LACRADA pega e pede como qualquer outra (Task 16E): formulário e nenhum aviso; a borda verde grossa continua no quadro", async () => {
    carregou([card({ lacrado: true, lacradoEm: "2026-12-10T12:00:00-03:00" })]);
    pagina();
    expect(pecaDoQuadro("k1").className).toContain("border-l-4");
    abrir();
    expect(Object.values(AVISO_PEGA).some((a) => textoDaArea().includes(a))).toBe(false);
    expect(textoDaArea()).not.toContain("lacrad");   // nada de aviso de lacre
    expect(area()!.querySelector("textarea")).not.toBeNull();
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
    escrever();
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", expect.objectContaining({ _modelo_id: "k1", _para_semana: "2" }));
  });

  it("o aviso sobre as coleções do quadro é um InfoHover ao lado do rótulo 'Coleção' (nunca texto fixo embaixo do campo)", () => {
    carregou([card()]);
    pagina();
    abrir();
    expect(textoDaArea()).not.toContain("Só aparecem as coleções");
    const rotulo = area()!.querySelector<HTMLElement>('label[for="mural-troca-colecao"]')!;
    const info = rotulo.nextElementSibling as HTMLElement | null;
    expect(info?.getAttribute("aria-label")).toBe("Sobre as coleções de destino");
    expect(rotulo.contains(info)).toBe(false);   // ao lado do rótulo, não dentro dele (clicar no "i" não pode focar o campo)
    expect(rotulo.parentElement!.querySelector("p")).toBeNull();
    act(() => { info!.click(); });
    expect(document.body.textContent).toContain("Só aparecem as coleções que estão no quadro; para mandar a peça a outra, marque-a no filtro.");
  });

  it("peça livre: mostra o formulário (coleção, subcoleção, lançamento, motivo) já na coleção e na subcoleção de hoje, e nenhum aviso", () => {
    carregou([card()]);
    pagina();
    abrir();
    expect(textoDaArea()).toContain("Mover para outro lançamento");
    expect(opcoes("Coleção de destino")).toEqual(["c1", "c2"]);
    expect(campo("Coleção de destino").value).toBe("c1");
    expect(campo("Subcoleção de destino").value).toBe("s1");
    // toda coleção ganha "Sem subcoleção", mesmo sem peça lá (Task 16E: acaba a limitação D31)
    expect(textosDasOpcoes("Subcoleção de destino")).toEqual(["Fall 1", "Fall 2", "Sem subcoleção"]);
    expect(opcoes("Subcoleção de destino").slice(0, 2)).toEqual(["s1", "s2"]);
    expect(campo("Lançamento de destino").value).toBe("");
    expect(area()!.querySelector("textarea")).not.toBeNull();
    expect(Object.values(AVISO_PEGA).some((a) => textoDaArea().includes(a))).toBe(false);
    // o motivo é obrigatório (Task 16E): o rótulo diz "(obrigatório)" (o botão desligado sem motivo precisa de motivo visível), como o "Motivo da recusa (obrigatório)" da aba Aprovações
    expect(area()!.querySelector('label[for="mural-troca-motivo"]')!.textContent).toBe("Motivo (obrigatório)");
    expect(textoDaArea()).not.toContain("(opcional)");
    expect(area()!.querySelector<HTMLTextAreaElement>("textarea")!.required).toBe(true);
  });

  it("as opções saem SÓ do que está no quadro: coleção fora do quadro não aparece, 'Sem subcoleção' aparece quando há bloco nela", () => {
    const faixas = carregou([card(), card({ id: "k9", ref: "9", subcolecao: null, semana: "2" })]);
    expect(faixas.length).toBe(2);
    m.dados.faixas = faixas.filter((f) => f.colecaoId === "c1");   // a pessoa só marcou a coleção FALL 27 no filtro
    pagina();
    abrir();
    expect(opcoes("Coleção de destino")).toEqual(["c1"]);
    expect(textosDasOpcoes("Subcoleção de destino")).toEqual(["Fall 1", "Fall 2", "Sem subcoleção"]);
    escolher("Subcoleção de destino", "s1");
    expect(textosDasOpcoes("Lançamento de destino")?.[0]).toMatch(/^Lançamento 1/);
  });

  it("o lançamento aparece com nome e data (dd/mm/aaaa)", () => {
    carregou([card()]);
    pagina();
    abrir();
    // …e o último é "Sem lançamento" (a peça fica na subcoleção sem lançamento)
    expect(textosDasOpcoes("Lançamento de destino")).toEqual(["Lançamento 1 (18/02/2026)", "Lançamento 2 (18/03/2026)", "Sem lançamento"]);
  });

  it("pedir chama mural_pedir_troca com _para_colecao_id, _para_subcolecao_id, _para_semana e _motivo", async () => {
    carregou([card()]);
    pagina();
    abrir();
    escolher("Coleção de destino", "c2");
    expect(campo("Subcoleção de destino").value).toBe("");     // a coleção agora tem 2 opções (a subcoleção + "Sem subcoleção"): a pessoa escolhe
    escolher("Subcoleção de destino", "s3");
    expect(botao("Pedir troca")!.disabled).toBe(true);          // falta o lançamento
    const lancamentos = opcoes("Lançamento de destino");
    expect(lancamentos).toHaveLength(3);                        // dois lançamentos + "Sem lançamento"
    escolher("Lançamento de destino", lancamentos[1]);          // Spring 1 › lançamento 3
    expect(botao("Pedir troca")!.disabled).toBe(true);          // falta o motivo (obrigatório)
    escrever();
    expect(botao("Pedir troca")!.disabled).toBe(false);
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c2", _para_subcolecao_id: "s3", _para_semana: "3", _motivo: "o cliente pediu" });
    expect(m.toast.success).toHaveBeenCalledWith("Pedido de troca enviado para aprovação.");
    expect(m.toast.error).not.toHaveBeenCalled();
  });

  it("o motivo é OBRIGATÓRIO: sem texto (ou só espaços) o Pedir troca fica desligado e nada é pedido", async () => {
    carregou([card()]);
    pagina();
    abrir();
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
    expect(botao("Pedir troca")!.disabled).toBe(true);
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).not.toHaveBeenCalled();
    escrever("     ");
    expect(botao("Pedir troca")!.disabled).toBe(true);
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).not.toHaveBeenCalled();
    escrever("com texto");
    expect(botao("Pedir troca")!.disabled).toBe(false);
    escrever("");
    expect(botao("Pedir troca")!.disabled).toBe(true);   // apagar desliga de novo
  });

  it("o motivo digitado vai aparado (e o campo aceita no máximo 500 letras)", async () => {
    carregou([card()]);
    pagina();
    abrir();
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
    const motivo = area()!.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(motivo.maxLength).toBe(500);
    digitar(motivo, "  o cliente pediu  ");
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: "s1", _para_semana: "2", _motivo: "o cliente pediu" });
  });

  it("destino sem subcoleção manda _para_subcolecao_id nulo", async () => {
    carregou([card(), card({ id: "k9", ref: "9", subcolecao: null, semana: "2" })]);
    pagina();
    abrir();
    escolher("Subcoleção de destino", valorDe("Subcoleção de destino", "Sem subcoleção"));
    const lancamentos = opcoes("Lançamento de destino");
    expect(lancamentos).toHaveLength(2);                      // o lançamento 2 da peça sem subcoleção + "Sem lançamento"
    expect(campo("Lançamento de destino").value).toBe("");   // o lançamento nunca vem escolhido sozinho
    escolher("Lançamento de destino", lancamentos[0]);
    escrever();
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: null, _para_semana: "2", _motivo: "o cliente pediu" });
  });

  it("destino 'Sem lançamento' da subcoleção: pede com _para_semana nulo (a peça fica na subcoleção, sem lançamento)", async () => {
    carregou([card()]);
    pagina();
    abrir();
    const opcao = valorDe("Lançamento de destino", "Sem lançamento");
    escolher("Lançamento de destino", opcao);
    escrever();
    expect(botao("Pedir troca")!.disabled).toBe(false);
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: "s1", _para_semana: null, _motivo: "o cliente pediu" });
  });

  it("'Sem subcoleção' + 'Sem lançamento' existem para TODA coleção, mesmo sem peça nenhuma lá (a coleção SPRING 27 não tem peça)", async () => {
    carregou([card()]);
    pagina();
    abrir();
    escolher("Coleção de destino", "c2");
    expect(textosDasOpcoes("Subcoleção de destino")).toEqual(["Spring 1", "Sem subcoleção"]);
    escolher("Subcoleção de destino", valorDe("Subcoleção de destino", "Sem subcoleção"));
    expect(textosDasOpcoes("Lançamento de destino")).toEqual(["Sem lançamento"]);
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[0]);
    escrever();
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c2", _para_subcolecao_id: null, _para_semana: null, _motivo: "o cliente pediu" });
  });

  it("a peça que já está 'sem lançamento' na subcoleção: escolher 'Sem lançamento' dela é o mesmo lugar (botão desligado, aviso)", () => {
    carregou([card({ semana: null })]);
    pagina();
    abrir();
    escolher("Lançamento de destino", valorDe("Lançamento de destino", "Sem lançamento"));
    expect(botao("Pedir troca")!.disabled).toBe(true);
    expect(textoDaArea()).toContain("A peça já está nesse lançamento.");
  });

  it("recusa do servidor: o texto em PT-BR vai para o toast de erro e o formulário continua (nada de sucesso)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_integracao" } });
    carregou([card()]);
    pagina();
    abrir();
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
    escrever();
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Esta peça já foi enviada à Integração. Desfaça o envio antes de pedir a troca.");
    expect(m.toast.success).not.toHaveBeenCalled();
    expect(botao("Pedir troca")!.disabled).toBe(false);
  });

  it("pedir invalida a leitura do quadro e a lista de pedidos", async () => {
    carregou([card()]);
    pagina();
    const invalidar = vi.spyOn(qc, "invalidateQueries");
    abrir();
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
    escrever();
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    const chaves = invalidar.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(chaves).toContainEqual(["mural-dados"]);
    expect(chaves).toContainEqual(["mural-pedidos"]);
  });

  it("destino igual ao lugar atual: Pedir troca desabilitado e o motivo aparece", () => {
    carregou([card()]);
    pagina();
    abrir();
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[0]);   // Fall 1 › lançamento 1 = onde a peça já está
    escrever();   // com motivo: o que desliga o botão aqui é o MESMO lugar
    expect(botao("Pedir troca")!.disabled).toBe(true);
    expect(textoDaArea()).toContain("A peça já está nesse lançamento.");
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
    escrever();
    expect(botao("Pedir troca")!.disabled).toBe(false);
    expect(textoDaArea()).not.toContain("A peça já está nesse lançamento.");
  });

  it("trocar de peça com o painel aberto não leva o formulário da anterior (cada peça começa limpa)", () => {
    carregou([card(), card({ id: "k2", ref: "2000", subcolecao: "Fall 2", semana: "1" })]);
    pagina();
    abrir("k1");
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
    digitar(area()!.querySelector<HTMLTextAreaElement>("textarea")!, "texto da peça 1");
    abrir("k2");   // sem fechar o painel: a peça aberta muda e o formulário recomeça
    expect(campo("Subcoleção de destino").value).toBe("s2");
    expect(campo("Lançamento de destino").value).toBe("");
    expect(area()!.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("");
  });
});

describe("Mural — pedido pendente no painel: de → para, quem pediu e cancelar", () => {
  const comPedido = () => { carregou([card()], [pedido()]); };

  it("mostra de → para, quem pediu, quando e o motivo", () => {
    comPedido();
    pagina();
    abrir();
    const t = textoDaArea();
    expect(t).toContain(AVISO_PEGA.pendente);
    expect(t).toContain("De: FALL 27 · Fall 1 · Lançamento 1");
    expect(t).toContain("Para: SPRING 27 · Spring 1 · Lançamento 3");
    expect(t).toContain("Pedido por Ana");
    expect(t).toContain(`em ${emHoraLocal("2026-12-22T10:05:00-03:00")}`);
    expect(t).toContain("Motivo: o cliente pediu");
  });

  it("so quem pediu ou admin ve Cancelar pedido", () => {
    comPedido();
    // outra pessoa (nem autor nem admin): nada de Cancelar
    pagina();
    abrir();
    expect(botao("Cancelar pedido")).toBeNull();
    act(() => { root?.unmount(); }); container!.remove(); document.body.textContent = "";

    // o autor
    m.auth.user = { id: "u2" };
    pagina();
    abrir();
    expect(botao("Cancelar pedido")).not.toBeNull();
    act(() => { root?.unmount(); }); container!.remove(); document.body.textContent = "";

    // admin da loja
    Object.assign(m.auth, { user: { id: "u1" }, isTenantAdmin: true });
    pagina();
    abrir();
    expect(botao("Cancelar pedido")).not.toBeNull();
    act(() => { root?.unmount(); }); container!.remove(); document.body.textContent = "";

    // super admin
    Object.assign(m.auth, { isTenantAdmin: false, isSuperAdmin: true });
    pagina();
    abrir();
    expect(botao("Cancelar pedido")).not.toBeNull();
  });

  it("sem usuário logado ninguém cancela (nem pedido sem autor)", () => {
    carregou([card()], [pedido({ pedidoPor: null })]);
    m.auth.user = null;
    pagina();
    abrir();
    expect(botao("Cancelar pedido")).toBeNull();
  });

  it("Cancelar pedido chama mural_cancelar_troca com o id do pedido e avisa", async () => {
    comPedido();
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: null });
    pagina();
    abrir();
    await act(async () => { botao("Cancelar pedido")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_cancelar_troca", { _pedido_id: "p1" });
    expect(m.toast.success).toHaveBeenCalledWith("Pedido de troca cancelado.");
  });

  it("depois do sucesso o Cancelar pedido fica desabilitado até o quadro reler: o 2º clique nem sai (senão o servidor responde 'já decidido')", async () => {
    comPedido();
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: null });
    pagina();
    abrir();
    await act(async () => { botao("Cancelar pedido")!.click(); });
    await tick();
    expect(m.toast.success).toHaveBeenCalledWith("Pedido de troca cancelado.");
    // o quadro ainda não releu (o pedido segue na leitura): o botão não volta a valer
    expect(botao("Cancelar pedido")!.disabled).toBe(true);
    await act(async () => { botao("Cancelar pedido")!.click(); });
    await tick();
    expect(m.rpc.mock.calls.filter((c) => c[0] === "mural_cancelar_troca")).toHaveLength(1);
    expect(m.toast.error).not.toHaveBeenCalled();
    // o quadro releu e o pedido saiu: o bloco do pedido some e o formulário volta (peça livre)
    carregou([card()], []);
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, comPerfil(false, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
    expect(botao("Cancelar pedido")).toBeNull();
    expect(botao("Pedir troca")).not.toBeNull();
  });

  it("dois cliques no MESMO instante em Cancelar pedido mandam um pedido só (o isPending só aparece no render seguinte)", async () => {
    comPedido();
    m.auth.user = { id: "u2" };
    let responder!: (v: unknown) => void;
    m.rpc.mockReturnValue(new Promise((ok) => { responder = ok; }));
    pagina();
    abrir();
    await act(async () => { const b = botao("Cancelar pedido")!; b.click(); b.click(); });
    expect(m.rpc.mock.calls.filter((c) => c[0] === "mural_cancelar_troca")).toHaveLength(1);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });   // o TanStack avisa a tela num setTimeout(0)
    expect(botao("Cancelar pedido")!.disabled).toBe(true);   // durante o envio
    await act(async () => { responder({ data: null, error: null }); });
    await tick();
    expect(m.toast.success).toHaveBeenCalledTimes(1);
  });

  it("se o servidor recusa o cancelamento, o botão volta a valer (a pessoa pode tentar de novo)", async () => {
    comPedido();
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_ja_decidida" } });
    pagina();
    abrir();
    await act(async () => { botao("Cancelar pedido")!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalled();
    expect(botao("Cancelar pedido")!.disabled).toBe(false);
  });

  it("outro pedido da mesma peça (id novo) depois de um cancelado nasce com o botão vivo", async () => {
    comPedido();
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: null });
    pagina();
    abrir();
    await act(async () => { botao("Cancelar pedido")!.click(); });
    await tick();
    expect(botao("Cancelar pedido")!.disabled).toBe(true);
    carregou([card()], [pedido({ id: "p2", pedidoPor: "u2" })]);
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, comPerfil(false, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
    expect(botao("Cancelar pedido")!.disabled).toBe(false);
  });

  it("Cancelar que o servidor recusa mostra o texto em PT-BR (pedido que já não existe)", async () => {
    comPedido();
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "nao_encontrado: mural_pedido" } });
    pagina();
    abrir();
    await act(async () => { botao("Cancelar pedido")!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Este pedido de troca não existe mais. Atualize o Mural.");
  });

  it("peça LANÇADA depois do pedido (data real): o aviso é o da peça lançada, mas os detalhes e o Cancelar do pedido continuam (não fica preso)", () => {
    carregou([card({ dataLancamentoReal: "2026-02-20" })], [pedido({ pedidoPor: "u1" })]);
    pagina();
    abrir();
    expect(textoDaArea()).toContain(AVISO_PEGA.lancada);
    expect(textoDaArea()).toContain("Para: SPRING 27 · Spring 1 · Lançamento 3");
    expect(botao("Cancelar pedido")).not.toBeNull();
    expect(botao("Pedir troca")).toBeNull();
  });
});

// ───────────────────────── o resultado no painel + Confirmar ─────────────────────────
describe("Mural — resultado da troca no painel da peça e o botão Confirmar (Task 16C)", () => {
  const blocoResultado = () => document.querySelector<HTMLElement>("[data-mural-troca-resultado]");
  const botaoConfirmar = () => porTexto(blocoResultado()!, "button", "Confirmar") as HTMLButtonElement | null;
  const comResultado = (status: "aprovado" | "recusado" = "recusado", cardOver: Partial<MuralCard> = {}, resOver: Partial<PedidoTroca> = {}) => {
    carregou([card(cardOver)], [], [resultado(status, resOver)]);
  };
  const confirmadoNoServidor = () => m.rpc.mock.calls.filter((c) => c[0] === "mural_confirmar_resultado_troca");

  it("recusado: 'Troca recusada', de → para, quem decidiu e quando e o MOTIVO da recusa", () => {
    comResultado("recusado");
    pagina();
    abrir();
    expect(blocoResultado()).not.toBeNull();
    const t = blocoResultado()!.textContent ?? "";
    expect(t).toContain("Troca recusada");
    expect(t).not.toContain("Troca aprovada");
    expect(t).toContain("De: FALL 27 · Fall 1 · Lançamento 1");
    expect(t).toContain("Para: SPRING 27 · Spring 1 · Lançamento 3");
    expect(t).toContain(`Por Bia em ${emHoraLocal("2026-12-22T14:30:00-03:00")}`);
    expect(t).toContain("Motivo da recusa: fora do prazo da fábrica");
    expect(blocoResultado()!.getAttribute("data-mural-troca-resultado")).toBe("recusado");
  });

  it("recusa sem motivo gravado: o bloco diz 'sem motivo' (nunca some nem mostra 'null')", () => {
    comResultado("recusado", {}, { motivoDecisao: null });
    pagina();
    abrir();
    expect(blocoResultado()!.textContent).toContain("Motivo da recusa: sem motivo");
    expect(blocoResultado()!.textContent).not.toContain("null");
  });

  it("aprovado: 'Troca aprovada', de → para e quem decidiu; sem linha de motivo da recusa", () => {
    comResultado("aprovado");
    pagina();
    abrir();
    const t = blocoResultado()!.textContent ?? "";
    expect(t).toContain("Troca aprovada");
    expect(t).not.toContain("Troca recusada");
    expect(t).not.toContain("Motivo da recusa");
    expect(t).toContain("Para: SPRING 27 · Spring 1 · Lançamento 3");
    expect(t).toContain("Por Bia em");
    expect(blocoResultado()!.getAttribute("data-mural-troca-resultado")).toBe("aprovado");
  });

  it("peça sem resultado: nenhum bloco no painel", () => {
    carregou([card()]);
    pagina();
    abrir();
    expect(blocoResultado()).toBeNull();
    expect(porTexto(area()!, "button", "Confirmar")).toBeNull();
  });

  it("Confirmar aparece SÓ para quem pediu (o pedido é de u2) e para o admin; os outros veem o bloco sem o botão e com quem se espera", () => {
    comResultado("recusado");
    pagina();
    abrir();
    // u1 não pediu e não é admin
    expect(botaoConfirmar()).toBeNull();
    expect(blocoResultado()!.textContent).toContain("Aguardando Ana confirmar o resultado.");
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    act(() => { root!.unmount(); }); container!.remove();

    m.auth.user = { id: "u2" };   // quem pediu
    pagina(); abrir();
    expect(botaoConfirmar()).not.toBeNull();
    expect(blocoResultado()!.textContent).not.toContain("Aguardando");
    act(() => { root!.unmount(); }); container!.remove();

    m.auth.user = { id: "u9" }; m.auth.isTenantAdmin = true;   // admin da loja
    pagina(); abrir();
    expect(botaoConfirmar()).not.toBeNull();
    act(() => { root!.unmount(); }); container!.remove();

    m.auth.isTenantAdmin = false; m.auth.isSuperAdmin = true;   // super admin
    pagina(); abrir();
    expect(botaoConfirmar()).not.toBeNull();
  });

  it("sem usuário logado ninguém confirma (nem pedido sem autor)", () => {
    comResultado("aprovado", {}, { pedidoPor: null, pedidoPorNome: null });
    m.auth.user = null;
    pagina();
    abrir();
    expect(botaoConfirmar()).toBeNull();
    expect(blocoResultado()!.textContent).toContain("Aguardando quem pediu confirmar o resultado.");
  });

  it("Confirmar chama mural_confirmar_resultado_troca com _pedido_id, avisa 'Resultado confirmado.' e invalida o quadro e a lista de pedidos", async () => {
    comResultado("recusado");
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: null });
    pagina();
    const invalidar = vi.spyOn(qc, "invalidateQueries");
    abrir();
    await act(async () => { botaoConfirmar()!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_confirmar_resultado_troca", { _pedido_id: "r1" });
    expect(m.toast.success).toHaveBeenCalledWith("Resultado confirmado.");
    const chaves = invalidar.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(chaves).toContainEqual(["mural-dados"]);
    expect(chaves).toContainEqual(["mural-pedidos"]);
  });

  it("depois do sucesso o Confirmar fica desabilitado até o quadro reler: o 2º clique nem sai", async () => {
    comResultado("aprovado");
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: null });
    pagina();
    abrir();
    await act(async () => { botaoConfirmar()!.click(); });
    await tick();
    expect(botaoConfirmar()!.disabled).toBe(true);
    await act(async () => { botaoConfirmar()!.click(); });
    await tick();
    expect(confirmadoNoServidor()).toHaveLength(1);
    expect(m.toast.success).toHaveBeenCalledTimes(1);
  });

  it("dois cliques no MESMO instante em Confirmar mandam um pedido só, e o botão fica desabilitado durante o envio", async () => {
    comResultado("recusado");
    m.auth.user = { id: "u2" };
    let responder!: (v: unknown) => void;
    m.rpc.mockReturnValue(new Promise((ok) => { responder = ok; }));
    pagina();
    abrir();
    await act(async () => { const b = botaoConfirmar()!; b.click(); b.click(); });
    expect(confirmadoNoServidor()).toHaveLength(1);
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });   // o TanStack avisa a tela num setTimeout(0)
    expect(botaoConfirmar()!.disabled).toBe(true);
    await act(async () => { responder({ data: null, error: null }); });
    await tick();
    expect(m.toast.success).toHaveBeenCalledTimes(1);
  });

  it("o servidor recusa ('sem resultado'): o texto em PT-BR vai para o toast e o botão volta a valer", async () => {
    comResultado("aprovado");
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_sem_resultado" } });
    pagina();
    abrir();
    await act(async () => { botaoConfirmar()!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Este pedido ainda não tem resultado para confirmar.");
    expect(m.toast.success).not.toHaveBeenCalled();
    expect(botaoConfirmar()!.disabled).toBe(false);
  });

  it("sem pedido pendente o formulário de pedir continua abaixo do resultado (pedir de novo confirma sozinho)", () => {
    comResultado("recusado");
    pagina();
    abrir();
    expect(blocoResultado()).not.toBeNull();
    expect(botao("Pedir troca")).not.toBeNull();
    expect(area()!.querySelector('select[aria-label="Coleção de destino"]')).not.toBeNull();
  });

  it("com pedido pendente de OUTRA pessoa o resultado de quem pediu antes continua à mostra (e dá para confirmar); a cor da peça é a do pendente", () => {
    carregou([card()], [pedido({ id: "p9", pedidoPor: "u3", pedidoPorNome: "Caio" })], [resultado("recusado")]);
    m.auth.user = { id: "u2" };   // Ana pediu a troca antiga e ainda não confirmou
    pagina();
    expect(pecaDoQuadro("k1").className).toContain("border-mural-pedido");
    abrir();
    expect(blocoResultado()).not.toBeNull();
    expect(botaoConfirmar()).not.toBeNull();
    expect(textoDaArea()).toContain(AVISO_PEGA.pendente);
    expect(textoDaArea()).toContain("Pedido por Caio");
    expect(porTexto(area()!, "button", "Cancelar pedido")).toBeNull();   // o pedido pendente é do Caio: Ana não o cancela
  });

  it("caso MISTO: os DOIS blocos juntos no painel (resultado com motivo + Confirmar, e o pedido pendente com de → para) e o formulário de pedir fora", () => {
    carregou([card()], [pedido({ id: "p9", pedidoPor: "u3", pedidoPorNome: "Caio" })], [resultado("recusado")]);
    m.auth.user = { id: "u2" };
    pagina();
    abrir();
    const pendenteBloco = area()!.querySelector<HTMLElement>("[data-mural-troca-pedido]");
    expect(blocoResultado()).not.toBeNull();
    expect(pendenteBloco).not.toBeNull();
    expect(blocoResultado()!.contains(pendenteBloco)).toBe(false);
    expect(blocoResultado()!.textContent).toContain("Motivo da recusa: fora do prazo da fábrica");
    expect(pendenteBloco!.textContent).toContain("Para: SPRING 27 · Spring 1 · Lançamento 3");
    expect(botao("Pedir troca")).toBeNull();   // há pedido pendente: o formulário não aparece
    // quem confirma é quem pediu o RESULTADO (Ana), não o dono do pedido pendente (Caio) — a outra pessoa vê o resultado sem o botão
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.user = { id: "u3" };
    pagina(); abrir();
    expect(blocoResultado()).not.toBeNull();
    expect(porTexto(blocoResultado()!, "button", "Confirmar")).toBeNull();
    expect(porTexto(area()!, "button", "Cancelar pedido")).not.toBeNull();   // o pedido pendente é do Caio
  });

  it("peça aprovada e depois LANÇADA: o resultado continua à mostra (com o aviso de peça lançada), senão ficaria verde para sempre", () => {
    comResultado("aprovado", { lancado: true });
    m.auth.user = { id: "u2" };
    pagina();
    abrir();
    expect(blocoResultado()).not.toBeNull();
    expect(botaoConfirmar()).not.toBeNull();
    expect(textoDaArea()).toContain(AVISO_PEGA.lancada);
    expect(botao("Pedir troca")).toBeNull();
  });

  it("outro resultado da mesma peça (id novo) nasce com o botão vivo", async () => {
    comResultado("recusado");
    m.auth.user = { id: "u2" };
    m.rpc.mockResolvedValue({ data: null, error: null });
    pagina();
    abrir();
    await act(async () => { botaoConfirmar()!.click(); });
    await tick();
    expect(botaoConfirmar()!.disabled).toBe(true);
    carregou([card()], [], [resultado("aprovado", { id: "r2" })]);
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, comPerfil(false, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
    expect(blocoResultado()!.getAttribute("data-mural-troca-resultado")).toBe("aprovado");
    expect(botaoConfirmar()!.disabled).toBe(false);
  });

  it("LEITOR: vê o bloco do resultado (e o motivo da recusa) só para leitura — sem Confirmar, sem a área de pedir, sem campo nenhum", () => {
    comResultado("recusado");
    m.auth.user = { id: "u2" };   // mesmo sendo quem pediu: o leitor não confirma
    pagina(true);
    abrir();
    expect(blocoResultado()).not.toBeNull();
    const t = blocoResultado()!.textContent ?? "";
    expect(t).toContain("Troca recusada");
    expect(t).toContain("Motivo da recusa: fora do prazo da fábrica");
    expect(porTexto(dialogo()!, "button", "Confirmar")).toBeNull();
    expect(area()).toBeNull();
    expect(dialogo()!.textContent).not.toContain("Mover para outro lançamento");
    expect(dialogo()!.querySelector("select, textarea")).toBeNull();
    expect(dialogo()!.querySelector("[data-mural-rodape]")).not.toBeNull();
  });

  it("LEITOR: peça sem nada segue sem rodapé; só com pedido esperando (sem resultado) vê o bloco do pedido, só leitura; com resultado E pendente vê os DOIS blocos, só leitura", () => {
    carregou(
      [card(), card({ id: "k2", ref: "2" }), card({ id: "k3", ref: "3" })],
      [pedido({ modeloId: "k2", id: "p2" }), pedido({ modeloId: "k3", id: "p3" })], [resultado("recusado", { modeloId: "k3", id: "r3" })],
    );
    pagina(true);
    abrir("k1");
    expect(dialogo()!.querySelector("[data-mural-rodape]")).toBeNull();
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    abrir("k2");
    // só pedido esperando, sem resultado: o amarelo da peça tem explicação (o bloco do pedido), sem Cancelar, sem Confirmar, sem a área de pedir
    expect(dialogo()!.querySelector("[data-mural-rodape]")).not.toBeNull();
    const soPendente = dialogo()!.querySelector<HTMLElement>("[data-mural-troca-pedido]");
    expect(soPendente).not.toBeNull();
    expect(soPendente!.textContent).toContain("Pedido por Ana");
    expect(blocoResultado()).toBeNull();
    expect(area()).toBeNull();
    expect(dialogo()!.textContent).not.toContain("Mover para outro lançamento");
    expect(porTexto(dialogo()!, "button", "Cancelar pedido")).toBeNull();
    expect(porTexto(dialogo()!, "button", "Confirmar")).toBeNull();
    expect(dialogo()!.querySelector("select, textarea")).toBeNull();
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    abrir("k3");
    expect(blocoResultado()).not.toBeNull();
    // o amarelo da peça agora tem explicação para o leitor: o bloco do pedido esperando vem junto do resultado, sem Cancelar e sem a área de pedir
    const pendente = dialogo()!.querySelector<HTMLElement>("[data-mural-troca-pedido]");
    expect(pendente).not.toBeNull();
    expect(pendente!.textContent).toContain("Para: SPRING 27 · Spring 1 · Lançamento 3");
    expect(pendente!.textContent).toContain("Pedido por Ana");
    expect(area()).toBeNull();
    expect(dialogo()!.textContent).not.toContain("Mover para outro lançamento");
    expect(porTexto(dialogo()!, "button", "Confirmar")).toBeNull();
    expect(porTexto(dialogo()!, "button", "Cancelar pedido")).toBeNull();
    expect(dialogo()!.querySelector("select, textarea")).toBeNull();
  });
});

// ───────────────────────── vários resultados no mesmo card (rodada de correção 1) ─────────────────────────
describe("Mural — vários resultados não confirmados na MESMA peça (rodada de correção 1)", () => {
  const blocos = () => Array.from(document.querySelectorAll<HTMLElement>("[data-mural-troca-resultado]"));
  const idsDosBlocos = () => blocos().map((b) => b.getAttribute("data-mural-resultado-id"));
  const confirmarDe = (bloco: HTMLElement) => porTexto(bloco, "button", "Confirmar") as HTMLButtonElement | null;
  const doBloco = (id: string) => blocos().find((b) => b.getAttribute("data-mural-resultado-id") === id)!;
  const confirmadoNoServidor = () => m.rpc.mock.calls.filter((c) => c[0] === "mural_confirmar_resultado_troca");
  /** Ana (u2) foi recusada e não confirmou; depois Caio (u3) pediu a mesma peça e foi aprovado. */
  const ana = (status: "aprovado" | "recusado", over: Partial<PedidoTroca> = {}) => resultado(status, { id: "r1", pedidoPor: "u2", pedidoPorNome: "Ana", ...over });
  const caio = (status: "aprovado" | "recusado", over: Partial<PedidoTroca> = {}) =>
    resultado(status, { id: "r2", pedidoPor: "u3", pedidoPorNome: "Caio", decididoEm: "2026-12-22T16:00:00-03:00", motivoDecisao: status === "recusado" ? "sem verba" : null, ...over });

  it("Ana recusada e sem confirmar, depois Caio aprovado: os DOIS blocos aparecem (cada um com quem pediu, o resultado e o motivo) e a peça fica VERDE", () => {
    carregou([card()], [], [caio("aprovado"), ana("recusado")]);   // do mais recente ao mais antigo
    pagina();
    expect(pecaDoQuadro("k1").className).toContain("border-success");
    expect(pecaDoQuadro("k1").className).not.toMatch(/border-(mural-pedido|destructive)\b/);
    abrir();
    expect(idsDosBlocos()).toEqual(["r2", "r1"]);   // quem está logado (u1) não pediu nenhum: do mais recente ao mais antigo
    const [aprovado, recusado] = blocos();
    expect(aprovado.getAttribute("data-mural-troca-resultado")).toBe("aprovado");
    expect(aprovado.textContent).toContain("Troca aprovada");
    expect(aprovado.textContent).toContain("Pedido por Caio");
    expect(recusado.getAttribute("data-mural-troca-resultado")).toBe("recusado");
    expect(recusado.textContent).toContain("Troca recusada");
    expect(recusado.textContent).toContain("Pedido por Ana");
    expect(recusado.textContent).toContain("Motivo da recusa: fora do prazo da fábrica");
    // u1 não pediu nenhum e não é admin: nenhum botão, e cada bloco diz de quem espera a confirmação
    expect(confirmarDe(aprovado)).toBeNull();
    expect(confirmarDe(recusado)).toBeNull();
    expect(aprovado.textContent).toContain("Aguardando Caio confirmar o resultado.");
    expect(recusado.textContent).toContain("Aguardando Ana confirmar o resultado.");
  });

  it("os blocos de quem está logado vêm PRIMEIRO; os outros depois; cada grupo do mais recente ao mais antigo; e o Confirmar é só do bloco que a pessoa pediu", () => {
    const lista = [ana("aprovado", { id: "r3" }), caio("recusado", { id: "r2" }), ana("recusado", { id: "r1" })];   // do mais recente ao mais antigo
    carregou([card()], [], lista);
    m.auth.user = { id: "u3" };   // Caio
    pagina(); abrir();
    expect(idsDosBlocos()).toEqual(["r2", "r3", "r1"]);
    expect(confirmarDe(doBloco("r2"))).not.toBeNull();
    expect(confirmarDe(doBloco("r3"))).toBeNull();
    expect(confirmarDe(doBloco("r1"))).toBeNull();
    act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    act(() => { root!.unmount(); }); container!.remove();

    m.auth.user = { id: "u2" };   // Ana: os dois dela primeiro (r3 e r1, nessa ordem), depois o do Caio
    pagina(); abrir();
    expect(idsDosBlocos()).toEqual(["r3", "r1", "r2"]);
    expect(confirmarDe(doBloco("r3"))).not.toBeNull();
    expect(confirmarDe(doBloco("r1"))).not.toBeNull();
    expect(confirmarDe(doBloco("r2"))).toBeNull();
    expect(pecaDoQuadro("k1").className).toContain("border-success");   // a cor segue o mais recente (r3, aprovado), qualquer que seja a ordem dos blocos
  });

  it("o admin vê o Confirmar em TODOS os blocos; cada botão manda o _pedido_id do PRÓPRIO bloco e a trava de um não trava o outro", async () => {
    carregou([card()], [], [caio("aprovado"), ana("recusado")]);
    m.auth.user = { id: "u9" }; m.auth.isTenantAdmin = true;
    m.rpc.mockResolvedValue({ data: null, error: null });
    pagina(); abrir();
    expect(idsDosBlocos()).toEqual(["r2", "r1"]);
    expect(confirmarDe(doBloco("r2"))).not.toBeNull();
    expect(confirmarDe(doBloco("r1"))).not.toBeNull();
    await act(async () => { confirmarDe(doBloco("r1"))!.click(); });   // o 2º bloco (o mais antigo), não o primeiro
    await tick();
    expect(confirmadoNoServidor().map((c) => c[1])).toEqual([{ _pedido_id: "r1" }]);
    expect(confirmarDe(doBloco("r1"))!.disabled).toBe(true);
    expect(confirmarDe(doBloco("r2"))!.disabled).toBe(false);
    await act(async () => { confirmarDe(doBloco("r2"))!.click(); });
    await tick();
    expect(confirmadoNoServidor().map((c) => c[1])).toEqual([{ _pedido_id: "r1" }, { _pedido_id: "r2" }]);
    expect(m.toast.success).toHaveBeenCalledTimes(2);
  });

  it("a cor da peça é a do resultado MAIS RECENTE: recusado por último = vermelho; pedido esperando vence os dois = amarelo", () => {
    carregou([card()], [], [caio("recusado"), ana("aprovado")]);
    pagina();
    expect(pecaDoQuadro("k1").className).toContain("border-destructive");
    expect(pecaDoQuadro("k1").className).not.toMatch(/border-(mural-pedido|success)\b/);
    expect(pecaDoQuadro("k1").getAttribute("aria-label")).toContain("troca recusada");
    carregou([card()], [pedido({ id: "p9", pedidoPor: "u4", pedidoPorNome: "Dani" })], [caio("recusado"), ana("aprovado")]);
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, comPerfil(false, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
    expect(pecaDoQuadro("k1").className).toContain("border-mural-pedido");
    expect(pecaDoQuadro("k1").className).not.toMatch(/border-(destructive|success)\b/);
  });

  it("com pedido esperando: os dois resultados e o bloco do pedido juntos, e o formulário de pedir fora", () => {
    carregou([card()], [pedido({ id: "p9", pedidoPor: "u4", pedidoPorNome: "Dani" })], [caio("aprovado"), ana("recusado")]);
    pagina(); abrir();
    expect(idsDosBlocos()).toEqual(["r2", "r1"]);
    expect(area()!.querySelector("[data-mural-troca-pedido]")).not.toBeNull();
    expect(botao("Pedir troca")).toBeNull();
  });

  it("LEITOR: vê os dois resultados (os dele primeiro) e o pedido esperando, tudo só leitura: sem Confirmar, sem Cancelar, sem a área de pedir, sem campo", () => {
    carregou([card()], [pedido({ id: "p9", pedidoPor: "u4", pedidoPorNome: "Dani" })], [caio("aprovado"), ana("recusado")]);
    m.auth.user = { id: "u2" };   // Ana, que perdeu a edição: mesmo assim os dela vêm primeiro
    pagina(true); abrir();
    expect(pecaDoQuadro("k1").className).toContain("border-mural-pedido");
    expect(idsDosBlocos()).toEqual(["r1", "r2"]);
    expect(dialogo()!.querySelector("[data-mural-troca-pedido]")!.textContent).toContain("Pedido por Dani");
    for (const b of blocos()) expect(confirmarDe(b)).toBeNull();
    expect(porTexto(dialogo()!, "button", "Cancelar pedido")).toBeNull();
    expect(area()).toBeNull();
    expect(dialogo()!.querySelector("select, textarea")).toBeNull();
    // os únicos botões do painel do leitor são os do próprio painel (Close): a leitura não ganha controle novo
    const habilitados = Array.from(dialogo()!.querySelectorAll<HTMLButtonElement>("button")).filter((b) => !b.disabled).map((b) => (b.textContent ?? "").trim());
    expect(habilitados.filter((t) => t === "Confirmar" || t === "Cancelar pedido" || t === "Pedir troca")).toEqual([]);
  });
});

describe("Mural — leitor", () => {
  it("leitor: o painel da peca nao tem a area de troca (nem controle novo habilitado)", () => {
    carregou([card()]);
    pagina(true);
    abrir();
    expect(dialogo()).not.toBeNull();
    expect(area()).toBeNull();
    expect(dialogo()!.querySelector("[data-mural-rodape]")).toBeNull();
    expect(dialogo()!.textContent).not.toContain("Mover para outro lançamento");
    expect(dialogo()!.querySelector("select, textarea")).toBeNull();
  });

  it("quem edita vê a área (o mesmo painel, o mesmo card)", () => {
    carregou([card()]);
    pagina(false);
    abrir();
    expect(area()).not.toBeNull();
  });

  it("Editar do Mural, do Planejamento e do Desenvolvimento, mas SEM a opção Mover: o painel NÃO tem a área de troca (a opção é que decide)", () => {
    m.perfil.nega = new Set(["criacao_mural:mover_lancamento"]);
    carregou([card()]);
    pagina(false);   // a trava da página está livre
    abrir();
    expect(dialogo()).not.toBeNull();
    expect(area()).toBeNull();
    expect(dialogo()!.textContent).not.toContain("Mover para outro lançamento");
    expect(dialogo()!.querySelector("select, textarea")).toBeNull();
  });

  it("leitor ainda vê o contorno amarelo da peça com pedido (só a área some)", () => {
    carregou([card()], [pedido()]);
    pagina(true);
    expect(pecaDoQuadro("k1").className).toContain("border-mural-pedido");
  });
});

// ───────────────────────── a leitura dos pedidos ─────────────────────────
describe("Mural — a leitura dos pedidos de troca", () => {
  const modelo = (id: string) => ({
    id, nome: `Peça ${id}`, ref: id, ref_auto: null, origem: "interno", colecao: null, colecao_id: "c1", colecoes: { nome: "FALL 27" },
    subcolecao: "Fall 1", semana: "1", versao: 1, status_planejamento: "em_planejamento", status_desenvolvimento: null,
    lacrado: false, lacrado_em: null, lancado: false, data_lancamento: null, data_lancamento_real: null,
    data_desenho_tecnico: null, data_aprovacao: null, data_piloto1: null,
    fotos_modelo: null, croqui_url: null, desenho_tecnico_url: null, fotos_referencia: null, modelo_tecidos: [],
  });
  const linhaPedido = (over: Record<string, unknown> = {}) => ({
    id: "p1", modelo_id: "k1", de_colecao_nome: "FALL 27", de_subcolecao_nome: "Fall 1", de_semana: "1",
    para_colecao_id: "c1", para_colecao_nome: "FALL 27", para_subcolecao_id: "s1", para_subcolecao_nome: "Fall 1", para_semana: "2",
    motivo: null, status: "pendente", pedido_por: "u2", pedido_por_nome: "Ana", pedido_em: "2026-12-22T10:05:00+00:00",
    decidido_por_nome: null, decidido_em: null, motivo_decisao: null, ...over,
  });
  const base = () => {
    m.real = true;
    m.tabelas = {
      colecoes: [{ id: "c1", nome: "FALL 27", tipo: "poder_venda", anos: null, meses: null }],
      colecao_subcolecoes: [{ id: "s1", colecao_id: "c1", nome: "Fall 1", ordem: 1, semanas: [1, 2], datas_semanas: {}, data_lancamento: null, colecao_semanas: [] }],
      colecao_semanas: [], modelos: [modelo("k1"), modelo("k2")], artigos: [], lancamento_opcoes: [],
      mural_pedidos_troca: [linhaPedido(), linhaPedido({ id: "p9", modelo_id: "k2", status: "aprovado" })],
    };
    m.colecoes.opcoes = [COL1];
    m.pref.valor = ["id:c1"];
  };
  const esperar = (cond: () => boolean) => act(async () => { await vi.waitFor(() => { if (!cond()) throw new Error("ainda não"); }, { timeout: 4000 }); });

  it("lê os pedidos da loja: pendente = contorno amarelo; aprovado ainda não confirmado = verde; aprovado JÁ confirmado não pinta nada", async () => {
    base();
    m.tabelas.modelos.push(modelo("k3"));
    m.tabelas.mural_pedidos_troca.push(linhaPedido({ id: "p10", modelo_id: "k3", status: "aprovado", visto_em: "2026-12-22T15:00:00+00:00", visto_por_nome: "Ana" }));
    pagina();
    await esperar(() => container!.querySelector("[data-mural-peca]") !== null);
    expect(m.lidas).toContain("mural_pedidos_troca");
    expect(pecaDoQuadro("k1").className).toContain("border-mural-pedido");
    expect(pecaDoQuadro("k2").className).toContain("border-success");   // aprovado e ainda não confirmado: verde
    expect(pecaDoQuadro("k2").className).not.toContain("border-mural-pedido");
    expect(pecaDoQuadro("k3").className).toContain("border-border");    // aprovado e já confirmado: nada
  });

  it("a leitura dos pedidos falha: o quadro mostra o erro com Tentar de novo (nunca sem as bordas, calado)", async () => {
    base();
    m.falha.mural_pedidos_troca = { message: "boom", code: "XX000" };
    pagina();
    await esperar(() => porTexto(container!, "button", "Tentar de novo") !== null);
    expect(container!.querySelector("[data-mural-peca]")).toBeNull();   // nada de quadro sem as bordas
    // volta o banco: "Tentar de novo" recupera o quadro, já com a borda
    m.falha.mural_pedidos_troca = undefined;
    act(() => { porTexto(container!, "button", "Tentar de novo")!.click(); });
    await esperar(() => container!.querySelector("[data-mural-peca]") !== null);
    expect(pecaDoQuadro("k1").className).toContain("border-mural-pedido");
  });
});
