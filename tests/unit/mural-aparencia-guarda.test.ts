// @vitest-environment happy-dom
// Mural — revisão final (final-B B2, 12C M10): o rascunho da APARÊNCIA não se perde calado. A janela não é modal, então o menu, as abas (Quadro/Aprovações), o Voltar do navegador e o FILTRO de coleção seguem à mão com ela aberta.
//  · menu, abas e Voltar do navegador: a janela pede `blockNav` ao `useBlocker` (rota): o teste captura o `shouldBlockFn` e confere que bloqueia COM mudança e deixa passar SEM mudança;
//  · filtro de coleção: trocar o filtro remonta o quadro (`key={chavePref}`) e a janela some junto. Aqui a PÁGINA (`MuralPage` › `AbaQuadro` › `MuralCabecalho`) é a de verdade: com mudança não salva o filtro pergunta "Descartar alterações?"
//    antes de trocar; sem mudança (ou depois de descartar/salvar) troca direto. Só o botão de filtro (um popover do Radix) é de mentira: um botão por coleção que chama o `onChange` que o cabeçalho entrega.
// Molde: `mural-etapas-pagina.test.ts` e `mural-aparencia-tela.test.ts` (happy-dom, `createElement`, sem testing-library).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { etapasDoQuadro, type EtapasDoQuadro } from "@/lib/mural/etapas";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  dados: { faixas: [] as unknown[], entrada: null as unknown, adesivos: [] as unknown[], referencias: [] as unknown[], arranjos: [] as unknown[], aparencias: [] as unknown[], carregando: false, erro: false, tentarDeNovo: vi.fn(), pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: vi.fn() },
  etapas: { etapas: null as unknown, carregando: false, erro: false, tentarDeNovo: vi.fn() },
  /** O filtro de coleção que a pessoa tem guardado (a pref `filtro:mural:colecoes`); o mock guarda de verdade (um `useState`) para a troca remontar o quadro como no sistema. */
  filtroInicial: [] as string[],
  /** Os `useBlocker` montados agora: cada um com as opções mais recentes (`shouldBlockFn`). */
  blockers: new Set<{ current: { shouldBlockFn?: (a?: unknown) => boolean } }>(),
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => m.dados }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => m.etapas }));
vi.mock("@/hooks/useMuralPedidos", () => ({ useMuralPedidos: () => ({ itens: [] }) }));
vi.mock("@/hooks/useUiPrefs", async () => {
  const { useState } = await import("react");
  return {
    // o filtro de coleção é guardado de verdade (troca de valor = nova vista); as outras prefs (adesivos recolhidos…) ficam como vieram
    useUserPref: (_s: string, _t: string, chave: string, initial: string[]) => {
      const [v, set] = useState<string[]>(m.filtroInicial);
      return chave === "colecoes" ? [v, set] : [initial, () => {}];
    },
  };
});
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false, canView: () => true, canEdit: () => true, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: m.rpc, from: vi.fn(), storage: { from: () => ({ remove: vi.fn() }) } } }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h, useRef, useEffect } = await import("react");
  return {
    ...actual,
    Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never),
    useNavigate: () => vi.fn(),
    // o roteador de mentira só guarda as opções mais recentes de cada `useBlocker` montado: o teste pergunta "bloqueia esta navegação?"
    useBlocker: (opcoes: { shouldBlockFn?: (a?: unknown) => boolean }) => {
      const ref = useRef(opcoes);
      ref.current = opcoes;
      useEffect(() => { m.blockers.add(ref); return () => { m.blockers.delete(ref); }; }, []);
      return { status: "idle" as const, proceed: vi.fn(), reset: vi.fn() };
    },
  };
});
// o botão de filtro é um popover do Radix: aqui um botão por coleção, que chama o `onChange` que o cabeçalho entrega (a ligação cabeçalho → página é a de verdade)
vi.mock("@/components/shared/filters", async () => {
  const { createElement: h } = await import("react");
  return {
    FilterButton: ({ filters }: { filters: Array<{ options: Array<{ id: string; nome: string }>; onChange: (v: string[]) => void }> }) =>
      h("div", { "data-filtro": "" }, filters[0].options.map((o) => h("button", { key: o.id, type: "button", "data-filtro-opcao": o.id, onClick: () => filters[0].onChange([o.id]) }, o.nome))),
  };
});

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

const U1 = "c0a00001-0000-4000-8000-000000000001";
const U2 = "c0a00002-0000-4000-8000-000000000002";
const US = "50b00001-0000-4000-8000-000000000001";
const COL1: MuralColecao = { chave: `id:${U1}`, id: U1, nome: "FALL 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const COL2: MuralColecao = { chave: `id:${U2}`, id: U2, nome: "SUMMER 27", tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const SUB: MuralSubcolecao = { id: US, colecaoId: U1, nome: "Fall 1", ordem: 1, semanas: ["1"], datas: { "1": "2026-02-18" }, dataPadrao: null };
const card = (over: Partial<MuralCard> = {}): MuralCard => ({
  id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: COL1.chave, subcolecao: "Fall 1", semana: "1", artigoTecido1: null,
  reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
  dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: {}, fotosReferencia: [], statusDesenvolvimento: null, statusEtapaPl: null, ...over,
});

let root: Root | null = null;
let container: HTMLElement | null = null;
const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); });
async function pagina() {
  const entrada: EntradaMural = { colecoes: [COL1, COL2], subcolecoes: [SUB], cards: [card()], vagas: [], artigos: {}, lancamentos: [...LANCAMENTOS_PADRAO], mostrarReprovados: false };
  Object.assign(m.dados, { faixas: organizarMural(entrada), entrada });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, createElement(ReadOnlyScope, { value: false }, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
  await esperar();
}

const janela = () => document.querySelector<HTMLElement>("[data-mural-aparencia-dialog]");
const alerta = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const botaoDe = (raiz: ParentNode, texto: string) => Array.from(raiz.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
const pincel = () => container!.querySelector<HTMLButtonElement>('[data-mural-pincel][aria-label="Aparência de Fall 1: mudar cores e letra"]')!;
const filtro = (u: string) => container!.querySelector<HTMLButtonElement>(`[data-filtro-opcao="id:${u}"]`)!;
const resumoDoFiltro = () => Array.from(container!.querySelectorAll("span")).map((e) => e.textContent ?? "").find((t) => t.startsWith("Coleção: ")) ?? "";
const clicar = (el: Element | null) => { expect(el).not.toBeNull(); act(() => { (el as HTMLElement).click(); }); };
const abrirAparencia = async () => { clicar(pincel()); await esperar(); expect(janela()).not.toBeNull(); };
const tamanho = (t: "M" | "G") => botaoDe(janela()!.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Tamanho do título"]')!, t);
const mexer = () => clicar(tamanho("G"));
/** Alguma guarda de rota (o `useBlocker` da janela) bloquearia a navegação para outra tela agora? */
const rotaBloqueada = () => Array.from(m.blockers).some((r) => r.current.shouldBlockFn?.({ next: { pathname: "/criacao/planejamento" } }) === true);
/** E a troca de ABA (Quadro ↔ Aprovações)? Ela é um `navigate` na MESMA rota, só mudando `?aba=` (ver `criacao.mural.tsx`): nenhuma exceção (`navPermitida`) pode deixá-la passar com rascunho. */
const abaBloqueada = () => Array.from(m.blockers).some((r) => r.current.shouldBlockFn?.({ next: { pathname: "/criacao/mural", search: { aba: "aprovacoes" } } }) === true);

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.filtroInicial = [COL1.chave];
  m.blockers.clear();
  m.rpc.mockReset();
  m.dados.aparencias = [];
  Object.assign(m.colecoes, { opcoes: [COL1, COL2], carregando: false, erro: false });
  Object.assign(m.etapas, { etapas: etapasDoQuadro({ status_kanban: ["Em Modelagem"], etapas_pl_kanban: [] }, false) as EtapasDoQuadro, carregando: false, erro: false });
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

describe("Mural — o rascunho da Aparência não se perde calado (B2): rota", () => {
  it("menu, abas e Voltar do navegador: a guarda de rota bloqueia COM mudança e deixa passar SEM mudança", async () => {
    await pagina();
    expect(rotaBloqueada()).toBe(false);          // sem janela: nada a perder
    await abrirAparencia();
    expect(rotaBloqueada()).toBe(false);          // janela aberta, sem mudança
    expect(abaBloqueada()).toBe(false);
    mexer();
    expect(rotaBloqueada()).toBe(true);           // com mudança: pergunta antes de sair
    expect(abaBloqueada()).toBe(true);            // e a troca de aba (mesma rota, só `?aba=`) também
    clicar(botaoDe(janela()!, "Voltar"));
    clicar(botaoDe(alerta()!, "Descartar"));
    await esperar();
    expect(janela()).toBeNull();
    expect(rotaBloqueada()).toBe(false);
  });
});

describe("Mural — o rascunho da Aparência não se perde calado (B2): filtro de coleção", () => {
  it("com mudança não salva, trocar o filtro PERGUNTA; 'Continuar editando' deixa tudo como está", async () => {
    await pagina();
    await abrirAparencia();
    mexer();
    clicar(filtro(U2));
    await esperar();
    expect(alerta()).not.toBeNull();
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    expect(resumoDoFiltro()).toBe("Coleção: FALL 27");   // o filtro ainda não trocou
    clicar(botaoDe(alerta()!, "Continuar editando"));
    await esperar();
    expect(alerta()).toBeNull();
    expect(janela()).not.toBeNull();
    expect(resumoDoFiltro()).toBe("Coleção: FALL 27");
    expect(tamanho("G")!.getAttribute("aria-checked")).toBe("true");   // o rascunho continua
  });

  it("'Descartar': o filtro troca, a janela some sem gravar nada, e o corpo não fica travado (pointer-events)", async () => {
    await pagina();
    await abrirAparencia();
    mexer();
    clicar(filtro(U2));
    await esperar();
    clicar(botaoDe(alerta()!, "Descartar"));
    await esperar();
    await esperar();
    expect(alerta()).toBeNull();
    expect(resumoDoFiltro()).toBe("Coleção: SUMMER 27");
    expect(janela()).toBeNull();
    expect(m.rpc).not.toHaveBeenCalled();
    expect(document.body.style.pointerEvents).not.toBe("none");
  });

  it("depois de descartar, o aviso da janela se desfaz: o filtro seguinte troca direto, sem pergunta", async () => {
    await pagina();
    await abrirAparencia();
    mexer();
    clicar(filtro(U2));
    await esperar();
    clicar(botaoDe(alerta()!, "Descartar"));
    await esperar();
    await esperar();
    clicar(filtro(U1));
    await esperar();
    expect(alerta()).toBeNull();
    expect(resumoDoFiltro()).toBe("Coleção: FALL 27");
  });

  it("janela aberta SEM mudança, ou sem janela: o filtro troca direto, sem pergunta", async () => {
    await pagina();
    clicar(filtro(U2));
    await esperar();
    expect(alerta()).toBeNull();
    expect(resumoDoFiltro()).toBe("Coleção: SUMMER 27");
    clicar(filtro(U1));
    await esperar();
    await abrirAparencia();
    clicar(filtro(U2));
    await esperar();
    expect(alerta()).toBeNull();
    expect(resumoDoFiltro()).toBe("Coleção: SUMMER 27");
  });

  it("voltar o rascunho ao que estava limpa a pergunta (nada a perder): o filtro troca direto", async () => {
    await pagina();
    await abrirAparencia();
    mexer();
    clicar(tamanho("M"));                           // de volta ao padrão: igual ao gravado
    clicar(filtro(U2));
    await esperar();
    expect(alerta()).toBeNull();
    expect(resumoDoFiltro()).toBe("Coleção: SUMMER 27");
  });
});
