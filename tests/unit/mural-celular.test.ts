// @vitest-environment happy-dom
// Mural — Task 12R3: o Mural NÃO existe no celular (decisão do dono, 22/dez: "não deve existir a tela do mural em celular"). Abaixo de 768 px (`useIsMobile`, o de verdade: aqui só o `matchMedia` é de mentira, por largura):
//  · a rota mostra só o aviso "O Mural só abre no computador ou no tablet." com o Voltar para Estilo & Engenharia, e NADA do Mural é montado nem consultado (nenhum dos 4 hooks de leitura roda);
//  · o item "Mural" sai do menu lateral e do hub do setor; o tablet (768 px ou mais) abre o Mural normalmente.
// Molde: `mural-etapas-pagina.test.ts` (happy-dom, `createElement`, sem testing-library).
import fs from "node:fs";
import path from "node:path";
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
  /** Largura da janela de mentira (px): é o que o `matchMedia` responde. */
  largura: 1280,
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
  return { ...actual, Link: (p: { to?: string; children?: unknown; className?: string }) => h("a", { href: p.to, className: p.className }, p.children as never), useNavigate: () => vi.fn() };
});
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

/** A janela de mentira: `matchMedia("(max-width: Npx)")` responde pela largura de agora (o `useIsMobile` de verdade pergunta por `max-width: 767px`). */
function instalarMatchMedia() {
  (window as any).matchMedia = (q: string) => {
    const max = /max-width:\s*(\d+)px/.exec(q);
    return { media: q, matches: max ? m.largura <= Number(max[1]) : false, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as unknown as MediaQueryList;
  };
}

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
  m.largura = 1280;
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
});

describe("Mural — a página no celular (Task 12R3)", () => {
  it("no celular (375 px) a página mostra SÓ o aviso e o Voltar para Estilo & Engenharia; nada do quadro, do título ou das abas é montado", () => {
    m.largura = 375;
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
    m.largura = 375;
    pagina();
    expect(m.chamadas.dados).not.toHaveBeenCalled();
    expect(m.chamadas.colecoes).not.toHaveBeenCalled();
    expect(m.chamadas.etapas).not.toHaveBeenCalled();
    expect(m.chamadas.pedidos).not.toHaveBeenCalled();
    expect(total()).toBe(0);
  });

  it("o aviso também vale para quem só lê a página (o `fieldset disabled` não prende o link do Voltar)", () => {
    m.largura = 360;
    desenhar(createElement(ReadOnlyScope, { value: true }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })));
    const voltar = Array.from(container!.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Voltar")!;
    expect(voltar.getAttribute("href")).toBe("/criacao");
    expect(voltar.hasAttribute("disabled")).toBe(false);
  });

  it("o limite é 768 px: 767 px ainda é celular (aviso); 768 px é tablet e abre o Mural", () => {
    m.largura = 767;
    pagina();
    expect(container!.textContent).toContain(AVISO);
    expect(quadro()).toBeNull();
    expect(total()).toBe(0);
    act(() => { root!.unmount(); }); container!.remove();
    m.largura = 768;
    pagina();
    expect(container!.textContent).not.toContain(AVISO);
    expect(quadro()).not.toBeNull();
  });

  it("no computador (1280 px) o Mural monta: título, abas, o quadro e as 4 leituras rodam; nenhum aviso", () => {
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

  it("o hub de Estilo & Engenharia mostra o cartão do Mural no computador e NÃO o mostra no celular (os outros cartões ficam)", () => {
    desenhar(createElement(SectionHub, { module: "criacao" }));
    const hrefs = () => Array.from(container!.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs()).toContain("/criacao/mural");
    const outros = hrefs().filter((h) => h !== "/criacao/mural");
    expect(outros.length).toBeGreaterThan(0);
    act(() => { root!.unmount(); }); container!.remove();
    m.largura = 390;
    desenhar(createElement(SectionHub, { module: "criacao" }));
    expect(hrefs()).not.toContain("/criacao/mural");
    expect(hrefs()).toEqual(outros);
  });

  it("o menu lateral e o hub passam `useIsMobile()` a `linksExtrasVisiveis` (conferido no código: montar a barra inteira não cabe aqui)", () => {
    for (const arq of ["src/components/app-sidebar.tsx", "src/components/SectionHub.tsx"]) {
      const fonte = fs.readFileSync(path.resolve(__dirname, "../..", arq), "utf8");
      // `.test()` + `toBe(true)`: se falhar, a mensagem não despeja o arquivo inteiro
      expect(/import \{ useIsMobile \} from "@\/hooks\/use-mobile"/.test(fonte), `${arq}: import`).toBe(true);
      expect(/const celular = useIsMobile\(\)/.test(fonte), `${arq}: const celular`).toBe(true);
      expect(/linksExtrasVisiveis\([^\n]*canView\(k\), celular\)/.test(fonte), `${arq}: linksExtrasVisiveis(…, celular)`).toBe(true);
    }
  });
});
