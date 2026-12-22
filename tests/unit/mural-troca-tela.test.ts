// @vitest-environment happy-dom
// Mural — Task 15: o PEDIDO DE TROCA de lançamento pelo painel da peça (`MuralTrocaArea`), a borda vermelha da peça com pedido pendente e a permissão nova
// "Aprovar troca de lançamento". Desenho § 5.3 e § 6.4; plano D31. Molde: `mural-peca-sheet-leitor.test.ts` (happy-dom, `createElement`, sem testing-library).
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

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[] },
  real: false,                        // true = o `useMuralDados` de verdade, lendo o cliente de mentira
  auth: { user: { id: "u1" } as { id: string } | null, isTenantAdmin: false, isSuperAdmin: false },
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
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ ...m.auth, canView: () => true, canEdit: () => true, session: null, loading: false }),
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
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, fontesFoto: {}, fotosReferencia: [], ...over,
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
    decididoPorNome: null, decididoEm: null, motivoDecisao: null, ...over,
  };
}
function carregou(cards: MuralCard[], pedidos: PedidoTroca[] = []): FaixaMural[] {
  const e = entrada(cards);
  const faixas = organizarMural(e);
  Object.assign(m.dados, { faixas, entrada: e, carregando: false, erro: false, pedidosPendentes: Object.fromEntries(pedidos.map((p) => [p.modeloId, p])) });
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
const comPerfil = (leitor: boolean, filho: ReactNode) => createElement(ReadOnlyScope, { value: leitor }, filho);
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
const dois = (n: number) => String(n).padStart(2, "0");
/** "dd/mm/aaaa hh:mm" em HORA LOCAL (o esperado sai dos getters locais: o teste vale em qualquer fuso). */
const emHoraLocal = (iso: string) => { const d = new Date(iso); return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`; };

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.real = false;
  m.pref.valor = ["id:c1", "id:c2"];
  Object.assign(m.colecoes, { opcoes: [COL1, COL2], carregando: false, erro: false });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false, pedidosPendentes: {} });
  Object.assign(m.auth, { user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false });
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
  it("a secao nova esta no catalogo e em ALL_PAGE_KEYS", () => {
    expect(CHAVE_APROVAR_TROCA).toBe("criacao_planejamento:aprovar_troca_lancamento");
    const pagina = PAGES_CATALOG.flatMap((mod) => mod.pages).find((p) => p.key === "criacao_planejamento")!;
    const chaves = (pagina.sections ?? []).map((s) => s.key);
    expect(chaves).toContain(CHAVE_APROVAR_TROCA);
    expect(chaves.indexOf(CHAVE_APROVAR_TROCA)).toBe(chaves.indexOf("criacao_planejamento:fechar_lacrado") + 1);   // logo depois de "Fechar/reabrir lacrado"
    expect(pagina.sections!.find((s) => s.key === CHAVE_APROVAR_TROCA)).toEqual({
      key: CHAVE_APROVAR_TROCA, label: "Aprovar troca de lançamento", hint: "Editor aprova ou recusa os pedidos de troca feitos no Mural.",
    });
    expect(ALL_PAGE_KEYS).toContain(CHAVE_APROVAR_TROCA);
    expect(ALL_PAGE_KEYS.filter((k) => k === CHAVE_APROVAR_TROCA)).toHaveLength(1);
  });
});

// ───────────────────────── a borda vermelha ─────────────────────────
describe("Mural — peça com pedido de troca pendente", () => {
  it("peca com pedido pendente tem borda vermelha (classe border-destructive) e o aria-label diz pendente", () => {
    carregou([card(), card({ id: "k2", ref: "2000" })], [pedido()]);
    pagina();
    const comPedido = pecaDoQuadro("k1");
    const semPedido = pecaDoQuadro("k2");
    expect(comPedido.className).toContain("border-destructive");
    expect(comPedido.getAttribute("aria-label")).toContain("com pedido de troca pendente");
    expect(semPedido.className).not.toContain("border-destructive");
    expect(semPedido.getAttribute("aria-label")).not.toContain("pendente");
  });

  it("quando o pedido some da leitura (aprovado, recusado, cancelado), a borda vermelha sai", () => {
    carregou([card()], [pedido()]);
    pagina(true);
    expect(pecaDoQuadro("k1").className).toContain("border-destructive");
    carregou([card()], []);
    act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, comPerfil(true, createElement(MuralPage, { aba: "quadro", onAba: () => {} })))); });
    expect(pecaDoQuadro("k1").className).not.toContain("border-destructive");
  });
});

// ───────────────────────── a área "Mover para outro lançamento" ─────────────────────────
describe("Mural — área 'Mover para outro lançamento' no painel da peça", () => {
  it("lacrada, lancada e pendente mostram o aviso e nao o formulario", () => {
    carregou(
      [card({ id: "k1", lacrado: true }), card({ id: "k2", ref: "2", lancado: true, lacrado: true }), card({ id: "k3", ref: "3" })],
      [pedido({ modeloId: "k3", id: "p3" })],
    );
    pagina();
    const casos: Array<[string, string]> = [["k1", AVISO_PEGA.lacrada], ["k2", AVISO_PEGA.lancada], ["k3", AVISO_PEGA.pendente]];
    for (const [id, aviso] of casos) {
      abrir(id);
      expect(area(), id).not.toBeNull();
      expect(textoDaArea(), id).toContain(aviso);
      expect(area()!.querySelector("select, textarea"), id).toBeNull();
      expect(botao("Pedir troca"), id).toBeNull();
      act(() => { porTexto(dialogo()!, "button", "Close")!.click(); });
    }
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
    expect(opcoes("Subcoleção de destino")).toEqual(["s1", "s2"]);
    expect(textosDasOpcoes("Subcoleção de destino")).toEqual(["Fall 1", "Fall 2"]);
    expect(campo("Lançamento de destino").value).toBe("");
    expect(area()!.querySelector("textarea")).not.toBeNull();
    expect(Object.values(AVISO_PEGA).some((a) => textoDaArea().includes(a))).toBe(false);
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
    expect(textosDasOpcoes("Lançamento de destino")).toEqual(["Lançamento 1 (18/02/2026)", "Lançamento 2 (18/03/2026)"]);
  });

  it("pedir chama mural_pedir_troca com _para_colecao_id, _para_subcolecao_id, _para_semana e _motivo; motivo vazio passa", async () => {
    carregou([card()]);
    pagina();
    abrir();
    escolher("Coleção de destino", "c2");
    expect(campo("Subcoleção de destino").value).toBe("s3");   // coleção com uma subcoleção só: já vem escolhida
    expect(botao("Pedir troca")!.disabled).toBe(true);          // falta o lançamento
    const lancamentos = opcoes("Lançamento de destino");
    expect(lancamentos).toHaveLength(2);
    escolher("Lançamento de destino", lancamentos[1]);          // Spring 1 › lançamento 3
    expect(botao("Pedir troca")!.disabled).toBe(false);
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c2", _para_subcolecao_id: "s3", _para_semana: "3", _motivo: "" });
    expect(m.toast.success).toHaveBeenCalledWith("Pedido de troca enviado para aprovação.");
    expect(m.toast.error).not.toHaveBeenCalled();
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
    expect(lancamentos).toHaveLength(1);
    expect(campo("Lançamento de destino").value).toBe("");   // o lançamento nunca vem escolhido sozinho
    escolher("Lançamento de destino", lancamentos[0]);
    await act(async () => { botao("Pedir troca")!.click(); });
    await tick();
    expect(m.rpc).toHaveBeenCalledWith("mural_pedir_troca", { _modelo_id: "k1", _para_colecao_id: "c1", _para_subcolecao_id: null, _para_semana: "2", _motivo: "" });
  });

  it("recusa do servidor: o texto em PT-BR vai para o toast de erro e o formulário continua (nada de sucesso)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_integracao" } });
    carregou([card()]);
    pagina();
    abrir();
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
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
    expect(botao("Pedir troca")!.disabled).toBe(true);
    expect(textoDaArea()).toContain("A peça já está nesse lançamento.");
    escolher("Lançamento de destino", opcoes("Lançamento de destino")[1]);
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

  it("peça lacrada com pedido preso: o aviso é o do lacre, mas os detalhes e o Cancelar do pedido continuam (não fica preso)", () => {
    carregou([card({ lacrado: true })], [pedido({ pedidoPor: "u1" })]);
    pagina();
    abrir();
    expect(textoDaArea()).toContain(AVISO_PEGA.lacrada);
    expect(textoDaArea()).toContain("Para: SPRING 27 · Spring 1 · Lançamento 3");
    expect(botao("Cancelar pedido")).not.toBeNull();
    expect(botao("Pedir troca")).toBeNull();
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

  it("leitor ainda vê a borda vermelha da peça com pedido (só a área some)", () => {
    carregou([card()], [pedido()]);
    pagina(true);
    expect(pecaDoQuadro("k1").className).toContain("border-destructive");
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

  it("lê só os pedidos pendentes da loja e o quadro mostra a borda vermelha só nas peças deles", async () => {
    base();
    pagina();
    await esperar(() => container!.querySelector("[data-mural-peca]") !== null);
    expect(m.lidas).toContain("mural_pedidos_troca");
    expect(pecaDoQuadro("k1").className).toContain("border-destructive");
    expect(pecaDoQuadro("k2").className).not.toContain("border-destructive");   // pedido já aprovado não conta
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
    expect(pecaDoQuadro("k1").className).toContain("border-destructive");
  });
});
