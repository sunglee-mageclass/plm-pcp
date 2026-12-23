// @vitest-environment happy-dom
// Mural — Task 11 (permissão própria, 23/dez): ADESIVOS, FOTOS DE REFERÊNCIA e APARÊNCIA, cada um pela PRÓPRIA opção (`criacao_mural:adesivos` / `:referencias` / `:aparencia`) + a BASE (editar o Planejamento de Produto OU o Desenvolvimento),
// com a `MuralPage` DE VERDADE montada (é ela que liga cada área à bandeira certa: os testes de cada área montam o Host, o quadro ou a janela direto e não pegariam uma bandeira trocada).
// Os 3 estados de cada área:
//  · SEM a opção: o controle some (ferramenta "Adesivo", pincel) ou a janela abre só para olhar (fotos), sem aviso: exatamente como o leitor de antes;
//  · COM a opção e SEM a BASE: o controle fica à vista, DESLIGADO (`aria-disabled`), o clique mostra `AVISO_FALTA_BASE` (toast de id "mural-perm") e nada abre; na janela das fotos o aviso fica no topo e a grade só olha;
//  · COM a opção e a BASE: funciona, MESMO sem Editar da página (a página inteira em "somente leitura", o `fieldset disabled` que os `Dialog` herdam, não desliga a janela que grava).
// Molde: `mural-vagas-tela.test.ts` (happy-dom, `createElement`, sem testing-library; o cliente do supabase é SEMPRE de mentira: nenhum teste chega ao banco).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, adesivos: [] as unknown[], referencias: [] as unknown[], arranjos: [] as unknown[], aparencias: [] as unknown[], carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  /** QUEM está olhando: as ÚNICAS chaves que a pessoa edita (`concede`); ver vale tudo. Admin = `isTenantAdmin`. */
  perm: { concede: new Set<string>() },
  auth: { user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false },
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => m.dados, chaveMuralDados: () => ["mural-dados"] }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => ({ etapas: null, carregando: false, erro: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useMuralPedidos", () => ({ useMuralPedidos: () => ({ itens: [], carregando: false, erro: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: (_s: string, _t: string, _k: string, initial: string[]) => [initial.length > 0 ? initial : ["id:c1"], () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ ...m.auth, session: null, loading: false, canView: () => true, canEdit: (chave: string) => m.perm.concede.has(chave) }),
}));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({ modules: {}, isModuleEnabled: () => true, pronto: true, erro: false, isFetched: true, isLoading: false }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never), useNavigate: () => vi.fn(), useBlocker: () => ({ status: "idle" }) };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => m.rpc(...a), from: () => { const b: any = { select: () => b, in: () => b, eq: () => b, is: () => b, order: () => b, range: () => b, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) }; return b; }, storage: { from: () => ({ remove: vi.fn() }) } },
}));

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
const { AVISO_FALTA_BASE, CHAVE_ADESIVOS, CHAVE_APARENCIA, CHAVE_MURAL, CHAVE_REFERENCIAS } = await import("@/lib/mural/permissoes");

// ───────────────────────── fixtures ─────────────────────────
const COL1: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1", "2"], datas: { "1": "2026-02-18", "2": "2026-03-04" }, dataPadrao: null };
const LANCS = [...LANCAMENTOS_PADRAO.slice(0, 2).map((l, i) => ({ ...l, nome: i === 0 ? "Verão" : "Outono" }))];
const CARD: MuralCard = {
  id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "art-1",
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
  dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: ["loja/c1.jpg"],
};
function carregou() {
  const e: EntradaMural = { colecoes: [COL1], subcolecoes: [SUB], cards: [CARD], vagas: [], artigos: { "art-1": "Algodão" }, lancamentos: LANCS, mostrarReprovados: false };
  Object.assign(m.dados, { faixas: organizarMural(e), entrada: e });
  m.colecoes.opcoes = [COL1];
}

// ───────────────────────── as pessoas ─────────────────────────
const DEV = "criacao_desenvolvimento";
const PLAN = "criacao_planejamento";
/** Só VÊ o Mural (e edita o Planejamento, a BASE): nenhuma opção. */
const SO_BASE = [CHAVE_MURAL, PLAN, DEV];
/** Tem a opção e NÃO tem a BASE (nem o Planejamento nem o Desenvolvimento). */
const opcaoSemBase = (opcao: string) => [opcao];
/** Tem a opção e a BASE só pelo Desenvolvimento, SEM Editar do Mural e SEM Editar do Planejamento: a página inteira fica em "somente leitura". */
const opcaoComBase = (opcao: string) => [opcao, DEV];

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
function pagina(chaves: string[], paginaTravada = false) {
  m.perm.concede = new Set(chaves);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const tela: ReactElement = createElement(ReadOnlyScope, { value: paginaTravada }, createElement(MuralPage, { aba: "quadro", onAba: () => {} }));
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, tela)); });
}
const clicar = (el: Element | null) => { expect(el).not.toBeNull(); act(() => { (el as HTMLElement).click(); }); };
const ferramentaAdesivo = () => container!.querySelector<HTMLButtonElement>('button[aria-label="Adesivo: clique no quadro para colar"]');
const pinceis = () => Array.from(container!.querySelectorAll<HTMLButtonElement>("button[data-mural-pincel]"));
const areaDasFotos = () => container!.querySelector<HTMLElement>("[data-mural-referencias]");
const janelaFotos = () => document.querySelector<HTMLElement>("[data-mural-referencias-dialog]");
const janelaAparencia = () => document.querySelector<HTMLElement>("[data-mural-aparencia-dialog]");
const avisoDasFotos = () => janelaFotos()?.querySelector<HTMLElement>("[data-mural-referencias-aviso]") ?? null;

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.perm.concede = new Set();
  Object.assign(m.auth, { user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false });
  Object.assign(m.dados, { faixas: [], entrada: null, adesivos: [], referencias: [], arranjos: [], aparencias: [], carregando: false, erro: false, pedidosPendentes: {}, resultadosTroca: {} });
  m.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  for (const f of Object.values(m.toast)) f.mockReset();
  carregou();
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

// ───────────────────────── adesivos ─────────────────────────
describe("Mural — a ferramenta Adesivo obedece a opção Adesivos (+ a BASE)", () => {
  it("SEM a opção: a ferramenta some da barra (mesmo editando o Mural, o Planejamento e o Desenvolvimento)", () => {
    pagina(SO_BASE);
    expect(container!.querySelector('[role="toolbar"]')).not.toBeNull();
    expect(ferramentaAdesivo()).toBeNull();
  });

  it("COM a opção e SEM a BASE: a ferramenta fica à vista, desligada (aria-disabled), o clique avisa e NÃO liga a colagem", () => {
    pagina(opcaoSemBase(CHAVE_ADESIVOS));
    const b = ferramentaAdesivo()!;
    expect(b).not.toBeNull();
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.disabled).toBe(false);   // `aria-disabled`, nunca `disabled`: o clique precisa chegar para mostrar o aviso
    expect(b.getAttribute("title")).toContain(AVISO_FALTA_BASE);
    expect(b.className).toContain("aria-disabled:cursor-not-allowed");
    expect(b.className).toContain("aria-disabled:bg-muted");   // sólido de token, nunca `opacity` (ui-padroes Q10)
    expect(b.className).not.toMatch(/aria-disabled:opacity/);
    clicar(b);
    expect(m.toast.info).toHaveBeenCalledTimes(1);
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_FALTA_BASE, { id: "mural-perm" });
    expect(b.getAttribute("aria-pressed")).toBe("false");
    expect(container!.querySelector('[role="status"]')).toBeNull();   // "Clique no quadro para colar o adesivo" não aparece
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("COM a opção e a BASE só pelo Desenvolvimento, e a página inteira em 'somente leitura': a ferramenta funciona (liga a colagem), sem aviso", () => {
    pagina(opcaoComBase(CHAVE_ADESIVOS), true);
    const b = ferramentaAdesivo()!;
    expect(b.getAttribute("aria-disabled")).toBeNull();
    clicar(b);
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(container!.querySelector('[role="status"]')?.textContent).toContain("Clique no quadro para colar o adesivo");
    expect(m.toast.info).not.toHaveBeenCalled();
  });
});

// ───────────────────────── aparência ─────────────────────────
describe("Mural — o pincel da aparência obedece a opção Aparência (+ a BASE)", () => {
  it("SEM a opção: nenhum pincel (o quadro segue mostrando a aparência gravada a todos)", () => {
    pagina(SO_BASE);
    expect(pinceis()).toHaveLength(0);
    expect(container!.querySelector("style[data-mural-aparencia]")).not.toBeNull();
  });

  it("COM a opção e SEM a BASE: os pincéis ficam à vista, desligados (aria-disabled), o clique avisa e nenhuma janela abre", () => {
    pagina(opcaoSemBase(CHAVE_APARENCIA));
    expect(pinceis().length).toBeGreaterThanOrEqual(2);   // a faixa e o painel
    for (const p of pinceis()) {
      expect(p.getAttribute("aria-disabled")).toBe("true");
      expect(p.disabled).toBe(false);
      expect(p.getAttribute("title")).toContain(AVISO_FALTA_BASE);
      expect(p.className).toContain("aria-disabled:bg-muted");
      expect(p.className).toContain("aria-disabled:text-muted-foreground");
      expect(p.getAttribute("style")).toBeNull();   // sem a cor inline do título: o `text-muted-foreground` pega
    }
    clicar(pinceis()[0]);
    expect(m.toast.info).toHaveBeenCalledWith(AVISO_FALTA_BASE, { id: "mural-perm" });
    expect(janelaAparencia()).toBeNull();
  });

  it("COM a opção e a BASE só pelo Desenvolvimento, e a página inteira em 'somente leitura': o pincel abre a janela e ela NÃO fica sob o fieldset desligado", () => {
    pagina(opcaoComBase(CHAVE_APARENCIA), true);
    for (const p of pinceis()) { expect(p.getAttribute("aria-disabled")).toBeNull(); expect(p.getAttribute("style")).toContain("color"); }   // ligado: a cor do título
    clicar(pinceis()[0]);
    expect(janelaAparencia()).not.toBeNull();
    expect(janelaAparencia()!.closest("fieldset[disabled]")).toBeNull();
    expect(janelaAparencia()!.querySelector("fieldset[disabled]")).toBeNull();
    expect(m.toast.info).not.toHaveBeenCalled();
  });
});

// ───────────────────────── fotos de referência ─────────────────────────
describe("Mural — a janela das fotos obedece a opção Fotos de referência (+ a BASE)", () => {
  it("SEM a opção: abre só para olhar, sem aviso (todos veem as fotos)", () => {
    pagina(SO_BASE);
    clicar(areaDasFotos());
    expect(janelaFotos()).not.toBeNull();
    expect(janelaFotos()!.hasAttribute("data-mural-referencias-leitura")).toBe(true);
    expect(avisoDasFotos()).toBeNull();
    expect(janelaFotos()!.querySelector('input[type="file"]')).toBeNull();
  });

  it("COM a opção e SEM a BASE: abre só para olhar, com o aviso no topo", () => {
    pagina(opcaoSemBase(CHAVE_REFERENCIAS));
    clicar(areaDasFotos());
    expect(janelaFotos()!.hasAttribute("data-mural-referencias-leitura")).toBe(true);
    expect(avisoDasFotos()!.textContent).toBe(AVISO_FALTA_BASE);
    expect(janelaFotos()!.querySelector('input[type="file"]')).toBeNull();
    expect(Array.from(janelaFotos()!.querySelectorAll("button")).some((b) => (b.textContent ?? "").trim() === "Salvar")).toBe(false);
  });

  it("COM a opção e a BASE só pelo Desenvolvimento, e a página inteira em 'somente leitura': abre para EDITAR (Adicionar fotos e Salvar) e fora do fieldset desligado", () => {
    pagina(opcaoComBase(CHAVE_REFERENCIAS), true);
    clicar(areaDasFotos());
    const j = janelaFotos()!;
    expect(j.hasAttribute("data-mural-referencias-leitura")).toBe(false);
    expect(avisoDasFotos()).toBeNull();
    expect(j.querySelector('input[type="file"]')).not.toBeNull();
    expect(j.closest("fieldset[disabled]")).toBeNull();
    expect(j.querySelector("fieldset[disabled]")).toBeNull();
    const salvar = Array.from(j.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === "Salvar");
    expect(salvar).toBeDefined();
  });
});
