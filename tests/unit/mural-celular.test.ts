// @vitest-environment happy-dom
// Mural — Task 12R3: o Mural NÃO existe no celular (decisão do dono, 22/dez: "não deve existir a tela do mural em celular"). Rodada 1: o corte é pelo APARELHO, não pela largura da janela: celular = o MENOR lado da tela física
// (`screen.width` e `screen.height`) abaixo de 600 px (`useEhCelular`). Assim o celular DEITADO continua bloqueado, o tablet pequeno em retrato (744 px) abre e a janela estreita de um computador abre. Aqui o `screen` e o `matchMedia` são de mentira,
// separados: o `matchMedia` responde pela largura da JANELA (é o que o `useIsMobile` das outras telas lê) e o `screen` pelo aparelho; o Mural só olha o `screen`.
//  · a rota mostra só o aviso "O Mural só abre no computador ou no tablet." com o Voltar para Estilo & Engenharia, e NADA do Mural é montado nem consultado (nenhum dos 4 hooks de leitura roda);
//  · o item "Mural" sai do menu lateral (a barra DE VERDADE, montada) e do hub do setor; o tablet e o computador abrem o Mural normalmente.
// Molde: `mural-etapas-pagina.test.ts` (happy-dom, `createElement`, sem testing-library).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { etapasDoQuadro, type EtapasDoQuadro } from "@/lib/mural/etapas";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";
import { LINKS_EXTRAS, linksExtrasVisiveis } from "@/lib/nav";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, adesivos: [] as unknown[], carregando: false, erro: false, tentarDeNovo: vi.fn(), pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: vi.fn() },
  etapas: { etapas: null as unknown, carregando: false, erro: false, tentarDeNovo: vi.fn() },
  pedidos: { itens: [] as unknown[] },
  chamadas: { dados: vi.fn(), colecoes: vi.fn(), etapas: vi.fn(), pedidos: vi.fn() },
  pref: { valor: [] as string[] },
  /** Largura da JANELA de mentira (px): é o que o `matchMedia` responde (o `useIsMobile` das outras telas). O Mural não olha isto. */
  janela: 1280,
  /** A tela do APARELHO de mentira (px CSS): é o que o `screen` responde. */
  tela: { width: 1920, height: 1080 },
  /** O caminho atual do roteador de mentira. */
  caminho: "/criacao/planejamento",
}));

// os 4 hooks de leitura do Mural: cada chamada é anotada (no celular nenhum pode rodar)
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => { m.chamadas.dados(); return m.dados; } }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => { m.chamadas.colecoes(); return m.colecoes; } }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => { m.chamadas.etapas(); return m.etapas; } }));
vi.mock("@/hooks/useMuralPedidos", () => ({ useMuralPedidos: () => { m.chamadas.pedidos(); return m.pedidos; } }));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (p: string | null | undefined, bucket?: string) => (p ? `https://assinada/${bucket}/${p}` : null) }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1" }, isAdmin: true, isTenantAdmin: true, isSuperAdmin: false, canView: () => true, canEdit: () => true, session: null, loading: false }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({ modules: {}, isModuleEnabled: () => true, isStockOnly: false, isLoading: false, pronto: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("@/hooks/useSidebarBadges", () => ({ useSidebarBadges: () => ({ data: {}, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useTabLabels", () => ({ useTabLabels: () => ({}) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return {
    ...actual,
    Link: (p: { to?: string; children?: unknown; className?: string }) => h("a", { href: p.to, className: p.className }, p.children as never),
    useNavigate: () => vi.fn(),
    useBlocker: () => ({ status: "idle" as const, proceed: vi.fn(), reset: vi.fn() }),   // o diálogo de trocar a senha da barra pede o guarda de "alterações não salvas"
    useRouterState: (o?: { select?: (s: unknown) => unknown }) => { const estado = { location: { pathname: m.caminho } }; return o?.select ? o.select(estado) : estado; },
  };
});
// a barra lateral DE VERDADE é montada (o teste do menu): o que ela puxa de fora vira mentira simples
vi.mock("@/hooks/useTheme", () => ({ useTheme: () => ({ theme: "light", toggleTheme: () => {} }) }));
vi.mock("@/hooks/useSystemIdentity", () => ({ useSystemIdentity: () => ({ nome_sistema: "WISH360", subtitulo: "", logoSignedUrl: null }) }));
vi.mock("@/hooks/useAcessoAuditoria", () => ({ useAcessoAuditoria: () => ({ pode: false }) }));
vi.mock("@/components/admin/TenantSwitcher", () => ({ TenantSwitcher: () => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: () => ({}) } }));

class IOFalso {
  cb: (e: unknown[]) => void;
  constructor(cb: (e: unknown[]) => void) { this.cb = cb; }
  observe(el: Element) { this.cb([{ target: el, isIntersecting: true }]); }
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

const { MuralPage } = await import("@/components/mural/MuralPage");
const { SectionHub } = await import("@/components/SectionHub");
const { AppSidebar } = await import("@/components/app-sidebar");
const { SidebarProvider } = await import("@/components/ui/sidebar");
const { ehCelularPelaTela, useEhCelular, CELULAR_LADO_MENOR_PX } = await import("@/hooks/useEhCelular");
const { ReadOnlyScope } = await import("@/components/RequirePermission");

const COL1: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-02-18" }, dataPadrao: null };
const card = (): MuralCard => ({
  id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: null,
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
  dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: {}, fotosReferencia: [], statusDesenvolvimento: "corte_piloto_1", statusEtapaPl: "costura",
});
const AVISO = "O Mural só abre no computador ou no tablet.";
const LOJA = { status_kanban: ["Em Modelagem", "Corte de Piloto I", "Aprovado"], etapas_pl_kanban: ["Corte", "Costura"] };

/** A janela de mentira: `matchMedia("(max-width: Npx)")` responde pela largura da JANELA de agora (o `useIsMobile` de verdade pergunta por `max-width: 767px`). */
function instalarMatchMedia() {
  (window as any).matchMedia = (q: string) => {
    const max = /max-width:\s*(\d+)px/.exec(q);
    return { media: q, matches: max ? m.janela <= Number(max[1]) : false, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as unknown as MediaQueryList;
  };
}
/** O aparelho de mentira: `window.screen` responde `m.tela` (lido a cada desenho, como o hook faz). */
const telaOriginal = Object.getOwnPropertyDescriptor(window, "screen");
function instalarTela() {
  Object.defineProperty(window, "screen", { configurable: true, get: () => m.tela });
}
/** O aparelho de agora: a tela física e a largura da janela (independentes, de propósito). */
function aparelho(tela: { width: number; height: number }, janela: number = tela.width) { m.tela = tela; m.janela = janela; }
const CELULAR = { width: 390, height: 844 };              // retrato
const CELULAR_DEITADO = { width: 844, height: 390 };      // a janela passa de 768 px, a tela física não
const CELULAR_PEQUENO = { width: 360, height: 640 };
const TABLET_PEQUENO = { width: 744, height: 1133 };      // iPad mini em retrato: a janela (744) é < 768 e mesmo assim abre
const TABLET_DEITADO = { width: 1133, height: 744 };
const COMPUTADOR = { width: 1920, height: 1080 };

let root: Root | null = null;
let container: HTMLElement | null = null;
function desenhar(el: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
const pagina = () => desenhar(createElement(ReadOnlyScope, { value: false }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));
const quadro = () => container!.querySelector('[data-testid="mural-quadro"]');
const total = () => m.chamadas.dados.mock.calls.length + m.chamadas.colecoes.mock.calls.length + m.chamadas.etapas.mock.calls.length + m.chamadas.pedidos.mock.calls.length;

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  instalarMatchMedia();
  instalarTela();
  aparelho(COMPUTADOR, 1280);
  m.caminho = "/criacao/planejamento";
  for (const f of Object.values(m.chamadas)) f.mockReset();
  m.pref.valor = ["id:c1"];
  const e: EntradaMural = { colecoes: [COL1], subcolecoes: [SUB], cards: [card()], vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
  Object.assign(m.dados, { faixas: organizarMural(e), entrada: e, adesivos: [], carregando: false, erro: false, pedidosPendentes: {}, resultadosTroca: {} });
  Object.assign(m.colecoes, { opcoes: [COL1], carregando: false, erro: false });
  Object.assign(m.etapas, { etapas: etapasDoQuadro(LOJA, true) as EtapasDoQuadro, carregando: false, erro: false });
  m.pedidos.itens = [];
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
  if (telaOriginal) Object.defineProperty(window, "screen", telaOriginal); else delete (window as any).screen;
});

describe("Mural — a página no celular (Task 12R3)", () => {
  it("no celular (390 × 844) a página mostra SÓ o aviso e o Voltar para Estilo & Engenharia; nada do quadro, do título ou das abas é montado", () => {
    aparelho(CELULAR);
    pagina();
    expect(container!.textContent).toContain(AVISO);
    expect(container!.querySelector('[data-testid="mural-so-computador"]')).not.toBeNull();
    const voltar = Array.from(container!.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Voltar") as HTMLAnchorElement | undefined;
    expect(voltar).toBeDefined();
    expect(voltar!.getAttribute("href")).toBe("/criacao");
    expect(quadro()).toBeNull();
    expect(container!.querySelector("h1")).toBeNull();                       // sem o título "Mural"
    expect(container!.querySelector('[role="tablist"]')).toBeNull();         // sem as abas Quadro/Aprovações
    expect(container!.querySelector("[data-mural-bloco]")).toBeNull();
    expect(container!.querySelector("button")).toBeNull();                   // só um link: quem só lê (fieldset desabilitado) também sai
  });

  it("no celular NENHUMA leitura do Mural roda: nem o quadro, nem as coleções, nem as etapas, nem as Aprovações (o número da aba)", () => {
    aparelho(CELULAR);
    pagina();
    expect(m.chamadas.dados).not.toHaveBeenCalled();
    expect(m.chamadas.colecoes).not.toHaveBeenCalled();
    expect(m.chamadas.etapas).not.toHaveBeenCalled();
    expect(m.chamadas.pedidos).not.toHaveBeenCalled();
    expect(total()).toBe(0);
  });

  it("o aviso também vale para quem só lê a página (o `fieldset disabled` não prende o link do Voltar)", () => {
    aparelho(CELULAR_PEQUENO);
    desenhar(createElement(ReadOnlyScope, { value: true }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));
    const voltar = Array.from(container!.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Voltar")!;
    expect(voltar.getAttribute("href")).toBe("/criacao");
    expect(voltar.hasAttribute("disabled")).toBe(false);
  });

  it("o celular DEITADO continua celular: a janela passa de 768 px (844) mas o menor lado da tela é 390 — aviso, nenhuma leitura", () => {
    aparelho(CELULAR_DEITADO);
    pagina();
    expect(container!.textContent).toContain(AVISO);
    expect(quadro()).toBeNull();
    expect(total()).toBe(0);
  });

  it("o limite é o menor lado da TELA do aparelho: 599 px é celular (aviso); 600 px abre o Mural, nos dois sentidos da tela", () => {
    expect(CELULAR_LADO_MENOR_PX).toBe(600);
    aparelho({ width: 599, height: 1200 });
    pagina();
    expect(container!.textContent).toContain(AVISO);
    expect(quadro()).toBeNull();
    act(() => { root!.unmount(); }); container!.remove();
    aparelho({ width: 1200, height: 599 });   // deitado: o menor lado é o mesmo
    pagina();
    expect(container!.textContent).toContain(AVISO);
    act(() => { root!.unmount(); }); container!.remove();
    aparelho({ width: 600, height: 1200 });
    pagina();
    expect(container!.textContent).not.toContain(AVISO);
    expect(quadro()).not.toBeNull();
  });

  it("o tablet pequeno em retrato (744 × 1133, janela de 744 px: menor que os 768 antigos) ABRE o Mural, e deitado também", () => {
    aparelho(TABLET_PEQUENO);
    pagina();
    expect(container!.textContent).not.toContain(AVISO);
    expect(quadro()).not.toBeNull();
    expect(total()).toBeGreaterThan(0);
    act(() => { root!.unmount(); }); container!.remove();
    aparelho(TABLET_DEITADO);
    pagina();
    expect(container!.textContent).not.toContain(AVISO);
    expect(quadro()).not.toBeNull();
  });

  it("a largura da JANELA não conta: no computador com a janela bem estreita (matchMedia diz 375 px) o Mural abre; no celular com a janela larga (site para computador, 1200 px) o aviso continua", () => {
    aparelho(COMPUTADOR, 375);
    pagina();
    expect(container!.textContent).not.toContain(AVISO);
    expect(quadro()).not.toBeNull();
    act(() => { root!.unmount(); }); container!.remove();
    for (const f of Object.values(m.chamadas)) f.mockReset();
    aparelho(CELULAR, 1200);
    pagina();
    expect(container!.textContent).toContain(AVISO);
    expect(quadro()).toBeNull();
    expect(total()).toBe(0);
  });

  it("no computador (1920 × 1080) o Mural monta: título, abas, o quadro e as 4 leituras rodam; nenhum aviso", () => {
    pagina();
    expect(container!.textContent).not.toContain(AVISO);
    expect(container!.querySelector('[data-testid="mural-so-computador"]')).toBeNull();
    expect(container!.querySelector("h1")?.textContent).toBe("Mural");
    expect(container!.querySelector('[role="tablist"]')).not.toBeNull();
    expect(quadro()).not.toBeNull();
    expect(m.chamadas.dados).toHaveBeenCalled();
    expect(m.chamadas.colecoes).toHaveBeenCalled();
    expect(m.chamadas.etapas).toHaveBeenCalled();
    expect(m.chamadas.pedidos).toHaveBeenCalled();
  });
});

describe("Mural — o hook `useEhCelular` (Task 12R3, rodada 1)", () => {
  it("`ehCelularPelaTela`: o menor lado abaixo de 600 é celular; medida ausente ou sem sentido (zero, NaN, texto) NÃO é celular", () => {
    expect(ehCelularPelaTela({ width: 390, height: 844 })).toBe(true);
    expect(ehCelularPelaTela({ width: 844, height: 390 })).toBe(true);
    expect(ehCelularPelaTela({ width: 599, height: 599 })).toBe(true);
    expect(ehCelularPelaTela({ width: 600, height: 600 })).toBe(false);
    expect(ehCelularPelaTela({ width: 744, height: 1133 })).toBe(false);
    expect(ehCelularPelaTela({ width: 1920, height: 1080 })).toBe(false);
    expect(ehCelularPelaTela(null)).toBe(false);
    expect(ehCelularPelaTela(undefined)).toBe(false);
    expect(ehCelularPelaTela({})).toBe(false);
    expect(ehCelularPelaTela({ width: 0, height: 0 })).toBe(false);
    expect(ehCelularPelaTela({ width: Number.NaN, height: 800 })).toBe(false);
    expect(ehCelularPelaTela({ width: "390", height: "844" })).toBe(false);
  });

  it("o hook lê o `screen` do aparelho a cada desenho e ignora o `matchMedia`", () => {
    const Sonda = () => createElement("span", { "data-celular": String(useEhCelular()) });
    const lido = () => container!.querySelector("span")!.getAttribute("data-celular");
    aparelho(CELULAR, 1920);
    desenhar(createElement(Sonda));
    expect(lido()).toBe("true");
    act(() => { root!.unmount(); }); container!.remove();
    aparelho(COMPUTADOR, 320);
    desenhar(createElement(Sonda));
    expect(lido()).toBe("false");
  });
});

describe("Mural — o item do menu e do hub no celular (Task 12R3)", () => {
  it("o link do Mural é 'só computador' e `linksExtrasVisiveis(…, celular)` o tira; sem o 3º argumento (ou com false) ele aparece como antes", () => {
    expect(LINKS_EXTRAS.find((l) => l.key === "mural")!.soComputador).toBe(true);
    const sempre = () => true;
    expect(linksExtrasVisiveis("criacao", sempre, true)).toEqual([]);
    expect(linksExtrasVisiveis("criacao", sempre, false).map((l) => l.url)).toEqual(["/criacao/mural"]);
    expect(linksExtrasVisiveis("criacao", sempre).map((l) => l.url)).toEqual(["/criacao/mural"]);
    expect(linksExtrasVisiveis("criacao", () => false, false)).toEqual([]);
    expect(linksExtrasVisiveis("pcp", sempre, true)).toEqual([]);
  });

  const hrefs = () => Array.from(container!.querySelectorAll("a")).map((a) => a.getAttribute("href"));

  it("o hub de Estilo & Engenharia mostra o cartão do Mural no computador e NÃO o mostra no celular, nem no celular deitado (os outros cartões ficam); no tablet pequeno em retrato ele aparece", () => {
    desenhar(createElement(SectionHub, { module: "criacao" }));
    expect(hrefs()).toContain("/criacao/mural");
    const outros = hrefs().filter((h) => h !== "/criacao/mural");
    expect(outros.length).toBeGreaterThan(0);
    for (const tela of [CELULAR, CELULAR_DEITADO]) {
      act(() => { root!.unmount(); }); container!.remove();
      aparelho(tela);
      desenhar(createElement(SectionHub, { module: "criacao" }));
      expect(hrefs(), JSON.stringify(tela)).not.toContain("/criacao/mural");
      expect(hrefs()).toEqual(outros);
    }
    act(() => { root!.unmount(); }); container!.remove();
    aparelho(TABLET_PEQUENO);
    desenhar(createElement(SectionHub, { module: "criacao" }));
    expect(hrefs()).toContain("/criacao/mural");
  });

  const menu = () => createElement(SidebarProvider, null, createElement(AppSidebar));

  it("o MENU LATERAL de verdade (a barra montada, com o módulo Estilo & Engenharia aberto) mostra o Mural no computador e NÃO o mostra no celular, nem no celular deitado; no tablet pequeno em retrato ele aparece", () => {
    desenhar(menu());
    // sem isto o teste passaria vazio: o item do Mural só existe se a barra montou o módulo aberto, e o resto do menu está lá
    expect(hrefs()).toContain("/home");
    expect(hrefs()).toContain("/criacao/planejamento");
    expect(hrefs()).toContain("/criacao/mural");
    const outros = hrefs().filter((h) => h !== "/criacao/mural");
    for (const tela of [CELULAR, CELULAR_DEITADO]) {
      act(() => { root!.unmount(); }); container!.remove();
      aparelho(tela, 1280);   // a janela larga: a barra não vira a gaveta do celular, só o aparelho muda
      desenhar(menu());
      expect(hrefs(), JSON.stringify(tela)).toContain("/criacao/planejamento");   // o resto do menu continua
      expect(hrefs(), JSON.stringify(tela)).not.toContain("/criacao/mural");
      expect(hrefs()).toEqual(outros);
    }
    act(() => { root!.unmount(); }); container!.remove();
    aparelho(TABLET_PEQUENO, 1280);
    desenhar(menu());
    expect(hrefs()).toContain("/criacao/mural");
  });
});
