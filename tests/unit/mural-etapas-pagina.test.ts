// @vitest-environment happy-dom
// Mural — Task 16E: a LIGAÇÃO das etapas da peça na página (`MuralPage` › `AbaQuadro`): a config da loja é lida UMA vez (`useMuralEtapas`) e vai às peças por contexto; enquanto não chega, o quadro espera
// ("carregando", sem mudar de altura depois); se a leitura FALHA, o quadro mostra o erro com "Tentar de novo" (nunca peças sem a etapa, caladas), e o "Tentar de novo" refaz a leitura das etapas.
// Molde: `mural-troca-tela.test.ts` (happy-dom, `createElement`, sem testing-library; o `useMuralDados` e o `useMuralColecoes` são de mentira, só o das etapas é o assunto).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { etapasDoQuadro, type EtapasDoQuadro } from "@/lib/mural/etapas";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: vi.fn(), pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: vi.fn() },
  etapas: { etapas: null as unknown, carregando: false, erro: false, tentarDeNovo: vi.fn() },
  pref: { valor: [] as string[] },
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => m.dados }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => m.etapas }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never), useNavigate: () => vi.fn() };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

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

const COL1: MuralColecao = { chave: "id:c1", id: "c1", nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: "s1", colecaoId: "c1", nome: "Fall 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-02-18" }, dataPadrao: null };
const card = (over: Partial<MuralCard> = {}): MuralCard => ({
  id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: null,
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
  dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: {}, fotosReferencia: [],
  statusDesenvolvimento: "corte_piloto_1", statusEtapaPl: "costura", ...over,
});
const LOJA = { status_kanban: ["Em Modelagem", "Corte de Piloto I", "Aprovado"], etapas_pl_kanban: ["Corte", "Costura"] };
function carregou(cards: MuralCard[]) {
  const e: EntradaMural = { colecoes: [COL1], subcolecoes: [SUB], cards, vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
  Object.assign(m.dados, { faixas: organizarMural(e), entrada: e, carregando: false, erro: false, pedidosPendentes: {}, resultadosTroca: {} });
}

let root: Root | null = null;
let container: HTMLElement | null = null;
const pagina = () => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(ReadOnlyScope, { value: false }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
};
const linhas = (tipo: "dev" | "pl") => Array.from(container!.querySelectorAll<HTMLElement>(`[data-mural-etapa="${tipo}"]`)).map((e) => e.textContent);
const porTexto = (escopo: ParentNode, seletor: string, texto: string) =>
  Array.from(escopo.querySelectorAll<HTMLElement>(seletor)).find((e) => (e.textContent ?? "").trim() === texto) ?? null;

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.pref.valor = ["id:c1"];
  Object.assign(m.colecoes, { opcoes: [COL1], carregando: false, erro: false });
  Object.assign(m.etapas, { etapas: etapasDoQuadro(LOJA, true) as EtapasDoQuadro, carregando: false, erro: false });
  m.etapas.tentarDeNovo.mockReset(); m.dados.tentarDeNovo.mockReset();
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

describe("Mural — as etapas da peça na página (Task 16E)", () => {
  it("com a config lida, cada peça mostra 'Dev: …' e 'PL: …' com o nome que a loja dá às colunas", () => {
    carregou([card(), card({ id: "k2", ref: "2000", statusDesenvolvimento: "aprovado", statusEtapaPl: null })]);
    pagina();
    expect(linhas("dev")).toEqual(["Dev: Corte de Piloto I", "Dev: Aprovado"]);
    expect(linhas("pl")).toEqual(["PL: Costura"]);   // a 2ª peça não tem etapa PL: sem linha
  });

  it("módulo Etapas PL desligado na loja: só o Dev", () => {
    carregou([card()]);
    m.etapas.etapas = etapasDoQuadro(LOJA, false);
    pagina();
    expect(linhas("dev")).toEqual(["Dev: Corte de Piloto I"]);
    expect(linhas("pl")).toEqual([]);
  });

  it("a config ainda NÃO chegou: o quadro espera (carregando), sem peças sem a etapa", () => {
    carregou([card()]);
    Object.assign(m.etapas, { etapas: null, carregando: true });
    pagina();
    expect(container!.querySelector("button[data-mural-peca]")).toBeNull();
    expect(linhas("dev")).toEqual([]);
  });

  it("a leitura das etapas FALHOU: o quadro mostra o erro com 'Tentar de novo' (nunca peças sem a etapa, caladas) e o botão refaz SÓ a leitura que falhou", () => {
    carregou([card()]);
    Object.assign(m.etapas, { etapas: null, carregando: false, erro: true });
    pagina();
    expect(container!.querySelector("button[data-mural-peca]")).toBeNull();
    const tentar = porTexto(container!, "button", "Tentar de novo");
    expect(tentar).not.toBeNull();
    act(() => { tentar!.click(); });
    expect(m.etapas.tentarDeNovo).toHaveBeenCalledTimes(1);
    expect(m.dados.tentarDeNovo).not.toHaveBeenCalled();
  });

  it("o erro das etapas e o dos dados juntos: o 'Tentar de novo' refaz os dois", () => {
    carregou([card()]);
    Object.assign(m.etapas, { etapas: null, erro: true });
    m.dados.erro = true;
    pagina();
    act(() => { porTexto(container!, "button", "Tentar de novo")!.click(); });
    expect(m.etapas.tentarDeNovo).toHaveBeenCalledTimes(1);
    expect(m.dados.tentarDeNovo).toHaveBeenCalledTimes(1);
  });

  // ── o painel lateral da peça (Task 16E, rodada 1): na peça de 80 px o nome pode ser cortado em 2 linhas, e no toque não há `title`: o painel escreve o NOME INTEIRO ──
  const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const abrirPainel = () => act(() => { container!.querySelector<HTMLElement>("button[data-mural-peca]")!.click(); });

  it("o painel lateral da peça escreve a etapa no Desenvolvimento e a etapa PL, com o nome INTEIRO da loja (a config vem do mesmo hook do quadro)", () => {
    carregou([card()]);
    pagina();
    abrirPainel();
    expect(dialogo()).not.toBeNull();
    const t = dialogo()!.textContent ?? "";
    expect(t).toContain("Etapa no Desenvolvimento: Corte de Piloto I");
    expect(t).toContain("Etapa PL: Costura");
  });

  it("painel: sem etapa PL (módulo desligado ou peça fora do PL) não escreve 'Etapa PL'; sem status de desenvolvimento escreve '—'", () => {
    carregou([card({ statusDesenvolvimento: null })]);
    m.etapas.etapas = etapasDoQuadro(LOJA, false);
    pagina();
    abrirPainel();
    const t = dialogo()!.textContent ?? "";
    expect(t).toContain("Etapa no Desenvolvimento: —");
    expect(t).not.toContain("Etapa PL");
    act(() => { root!.unmount(); }); container!.remove(); document.body.textContent = "";
    carregou([card({ statusEtapaPl: null })]);
    m.etapas.etapas = etapasDoQuadro(LOJA, true);
    pagina();
    abrirPainel();
    expect(dialogo()!.textContent).toContain("Etapa no Desenvolvimento: Corte de Piloto I");
    expect(dialogo()!.textContent).not.toContain("Etapa PL");
  });
});
