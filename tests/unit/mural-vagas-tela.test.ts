// @vitest-environment happy-dom
// Mural — Task 10: as VAGAS na tela. Desenho § 5.5; plano D8–D10 e D21; mockup (os 2 diálogos: "Deseja criar este card?" e "Card criado"). Molde: `mural-troca-tela.test.ts` (happy-dom, `createElement`, sem testing-library).
//  · "+ vaga" no fim da fila de tecido (e um por grupo, com seletor de tecido); a vaga tracejada NÃO leva `data-mural-pega` (arrastar sobre ela move o quadro);
//  · quem não tem a opção Vagas (o leitor inclusive) não vê "+ vaga" nem "×"; com a opção e sem a BASE (editar o Planejamento ou o Desenvolvimento) os controles aparecem DESLIGADOS (aria-disabled) e o clique avisa (toast "mural-perm");
//    a vaga de Repetição abre para quem tem Vagas OU Duplicar, e a criação só vale com Duplicar (Editar do Mural + Editar do Planejamento); coleção só em texto, painel de subcoleção só em texto e filas Acabado/Importado/Sem tecido não têm "+ vaga"; "×" só de quem criou ou do administrador;
//  · Novidade: "Deseja criar este card?" → `mural_vaga_virar_card` (com a vaga do Plan. Tecido, se houver; a única já vem marcada) → "Card criado": Ficar no Mural (padrão) ou Ir para o Plan. Tecido;
//  · Repetição: "Card base" (só internos; o mesmo tecido primeiro; aviso quando o tecido difere) → `duplicarCardPorId` com o destino da vaga → `mural_vaga_concluir`; o duplicar não se refaz.
// ⚠️ O cliente do supabase e `duplicarCardPorId` são SEMPRE de mentira aqui (o `.env` aponta para produção): nenhum teste deste arquivo chega ao banco.
// O `Select` do Radix não abre em happy-dom: o mock o troca por um <select> nativo (mesma API value/onValueChange; o aria-label do SelectTrigger vai para o <select>).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LANCAMENTOS_PADRAO } from "@/lib/lancamentos-opcoes";
import { organizarMural } from "@/lib/mural/organizar";
import type { EntradaMural, MuralCard, MuralColecao, MuralSubcolecao, MuralVaga } from "@/lib/mural/tipos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As setas ao vivo (Task 13L) usam o Supabase (canal Realtime): aqui a presença é inerte, nenhum teste desta tela abre canal nem consulta o banco. O teste próprio delas é `mural-cursores.test.ts`.
vi.mock("@/hooks/useCursoresAoVivo", () => ({ useCursoresAoVivo: () => ({ cursores: [], mover: () => {}, outros: 0 }) }));

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  dados: { faixas: [] as unknown[], entrada: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {}, pedidosPendentes: {} as Record<string, unknown>, resultadosTroca: {} as Record<string, unknown> },
  colecoes: { opcoes: null as unknown, carregando: false, erro: false, tentarDeNovo: () => {} },
  pref: { valor: [] as string[] },
  auth: { user: { id: "u1" } as { id: string } | null, isTenantAdmin: false, isSuperAdmin: false },
  /** QUEM está olhando: `canEdit` liga/desliga TUDO; `concede` (quando existe) = as ÚNICAS chaves que a pessoa edita; `nega` = chaves tiradas de quem edita tudo. Ver vale tudo menos `negaVer`. */
  perm: { canView: true, canEdit: true, concede: null as Set<string> | null, nega: new Set<string>(), negaVer: new Set<string>() },
  modulos: new Set<string>(),
  rpc: vi.fn(),
  resp: {} as Record<string, unknown>,                 // resposta do rpc por nome: { data, error } (função = chamada na hora)
  duplicar: vi.fn(),
  navigate: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  tabelas: {} as Record<string, Array<Record<string, unknown>>>,
  falha: {} as Record<string, { message: string; code?: string } | undefined>,
  ordem: [] as string[],
}));

vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("@/hooks/useMuralDados", () => ({ useMuralDados: () => m.dados, chaveMuralDados: () => ["mural-dados"] }));
vi.mock("@/hooks/useMuralColecoes", () => ({ useMuralColecoes: () => m.colecoes }));
vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => ({ etapas: null, carregando: false, erro: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useMuralPedidos", () => ({ useMuralPedidos: () => ({ itens: [], carregando: false, erro: false, tentarDeNovo: () => {} }) }));
vi.mock("@/hooks/useUiPrefs", () => ({ useUserPref: () => [m.pref.valor, () => {}] }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    ...m.auth, session: null, loading: false,
    canView: (chave: string) => m.perm.canView && !m.perm.negaVer.has(chave),
    canEdit: (chave: string) => (m.perm.concede ? m.perm.concede.has(chave) : m.perm.canEdit && !m.perm.nega.has(chave)),
  }),
}));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({ modules: {}, isModuleEnabled: (k: string) => m.modulos.has(k), pronto: true, erro: false, isFetched: true, isLoading: false }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("@/lib/duplicar-card", () => ({ duplicarCardPorId: (...a: unknown[]) => { m.ordem.push("duplicar"); return m.duplicar(...a); } }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never), useNavigate: () => m.navigate };
});
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    const filtros: Array<[string, string, unknown]> = [];
    const b: any = {
      select() { return b; },
      in(col: string, v: unknown[]) { filtros.push(["in", col, v]); return b; },
      is(col: string, v: unknown) { filtros.push(["is", col, v]); return b; },
      eq(col: string, v: unknown) { filtros.push(["eq", col, v]); return b; },
      order() { return b; },
      range() { return b; },
      then(ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) {
        const falha = m.falha[tabela];
        if (falha) return Promise.resolve({ data: null, error: falha }).then(ok, ko);
        let rows = m.tabelas[tabela] ?? [];
        for (const [op, col, v] of filtros) rows = rows.filter((r) => (op === "in" ? (v as unknown[]).includes(r[col]) : op === "eq" ? r[col] === v : r[col] == null));
        return Promise.resolve({ data: rows, error: null }).then(ok, ko);
      },
    };
    return b;
  };
  return { supabase: { from, rpc: (...a: unknown[]) => m.rpc(...a) } };
});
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
const { AVISO_DUPLICAR, AVISO_FALTA_BASE, CHAVE_MURAL, CHAVE_VAGAS } = await import("@/lib/mural/permissoes");

// ───────────────────────── fixtures ─────────────────────────
const col = (id: string, nome: string, extra: Partial<MuralColecao> = {}): MuralColecao => ({ chave: `id:${id}`, id, nome, tipo: "poder_venda", semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null, ...extra });
const COL1 = col("c1", "FALL 27");
const COL_TEXTO: MuralColecao = { chave: "txt:Verão 26", id: null, nome: "Verão 26", tipo: null, semanasSoltas: [], datasSoltas: {}, anoMesCadastro: null };
const sub = (id: string, colecaoId: string, nome: string, ordem: number, semanas: string[]): MuralSubcolecao => ({
  id, colecaoId, nome, ordem, semanas, datas: Object.fromEntries(semanas.map((s, i) => [s, `2026-0${i + 2}-18`])), dataPadrao: null,
});
const SUBS = [sub("s1", "c1", "Fall 1", 1, ["1", "2"])];
const LANCS = [...LANCAMENTOS_PADRAO.slice(0, 2).map((l, i) => ({ ...l, nome: i === 0 ? "Verão" : "Outono" }))];   // 1 = Verão, 2 = Outono
function card(over: Partial<MuralCard> = {}): MuralCard {
  return {
    id: "k1", nome: "Blusa Lis", ref: "1234", origem: "interno", versao: 1, colecaoChave: "id:c1", subcolecao: "Fall 1", semana: "1", artigoTecido1: "art-1",
    reprovado: false, lacrado: false, lacradoEm: null, lancado: false, dataLancamento: "2026-02-18", dataLancamentoReal: null,
    dataDesenhoTecnico: null, dataAprovacao: null, dataPiloto1: null, statusDesenvolvimento: null, statusEtapaPl: null, fontesFoto: {}, fotosReferencia: [], ...over,
  };
}
const vaga = (over: Partial<MuralVaga> = {}): MuralVaga => ({
  id: "v1", colecaoId: "c1", subcolecaoId: "s1", semana: "2", grupo: "novidade", artigoId: "art-1", nomeProvisorio: null, criadoPor: "u1", criadoPorNome: "Ana", ...over,
});
function entrada(cards: MuralCard[], vagas: MuralVaga[] = [], colecoes: MuralColecao[] = [COL1]): EntradaMural {
  return { colecoes, subcolecoes: SUBS, cards, vagas, artigos: { "art-1": "Algodão", "art-2": "Viscose" }, lancamentos: LANCS, mostrarReprovados: false };
}
function carregou(cards: MuralCard[], vagas: MuralVaga[] = [], colecoes: MuralColecao[] = [COL1]) {
  const e = entrada(cards, vagas, colecoes);
  Object.assign(m.dados, { faixas: organizarMural(e), entrada: e, carregando: false, erro: false, pedidosPendentes: {}, resultadosTroca: {} });
  m.colecoes.opcoes = colecoes;
}

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
let qc: QueryClient;
let leitorAtual = false;
function montar(el: ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } } });
  act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
const comPerfil = (leitor: boolean, filho: ReactNode) => createElement(ReadOnlyScope, { value: leitor }, filho);
const arvore = () => comPerfil(leitorAtual, createElement(MuralPage, { aba: "quadro", onAba: () => {} }));
const pagina = (leitor = false) => { leitorAtual = leitor; m.perm.canEdit = !leitor; montar(arvore()); };
const redesenhar = () => act(() => { root!.render(createElement(QueryClientProvider, { client: qc }, arvore())); });

// O react-query avisa o React por `setTimeout(0)` (e a 2ª tentativa de uma leitura que falhou espera outro `setTimeout(0)`): só microtarefas não bastam, cada volta deixa os dois tipos correr.
const tick = () => act(async () => { for (let i = 0; i < 6; i++) { await Promise.resolve(); await new Promise<void>((r) => setTimeout(r, 0)); } });
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const textoDoDialogo = () => dialogo()?.textContent ?? "";
const vagaNoQuadro = (id = "v1") => container!.querySelector<HTMLElement>(`[data-mural-vaga="${id}"]`);
const botaoDaVaga = (id = "v1") => container!.querySelector<HTMLButtonElement>(`button[data-mural-vaga-abrir="${id}"]`);
const excluirDaVaga = (id = "v1") => container!.querySelector<HTMLButtonElement>(`button[data-mural-vaga-excluir="${id}"]`);
const novasVagas = () => Array.from(container!.querySelectorAll<HTMLButtonElement>("button[data-mural-nova-vaga]"));
const novaVagaDaFila = () => novasVagas().filter((b) => b.getAttribute("data-mural-nova-vaga")!.startsWith("fila:"));
const novaVagaDoGrupo = () => novasVagas().filter((b) => b.getAttribute("data-mural-nova-vaga")!.startsWith("grupo:"));
const porTexto = (escopo: ParentNode, seletor: string, texto: string) =>
  Array.from(escopo.querySelectorAll<HTMLElement>(seletor)).find((e) => (e.textContent ?? "").trim() === texto) ?? null;
const botaoDoDialogo = (texto: string) => porTexto(dialogo()!, "button", texto) as HTMLButtonElement | null;
const clicar = (el: Element | null) => { act(() => { (el as HTMLElement).click(); }); };
const digitar = (el: HTMLInputElement, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => { set.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const escolher = (rotulo: string, valor: string) => {
  const s = dialogo()!.querySelector<HTMLSelectElement>(`select[aria-label="${rotulo}"]`)!;
  act(() => { s.value = valor; s.dispatchEvent(new Event("change", { bubbles: true })); });
};
const chamadas = (nome: string) => m.rpc.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  m.pref.valor = ["id:c1"];
  Object.assign(m.colecoes, { opcoes: [COL1], carregando: false, erro: false });
  Object.assign(m.dados, { faixas: [], entrada: null, carregando: false, erro: false, pedidosPendentes: {}, resultadosTroca: {} });
  Object.assign(m.auth, { user: { id: "u1" }, isTenantAdmin: false, isSuperAdmin: false });
  Object.assign(m.perm, { canView: true, canEdit: true, concede: null, nega: new Set<string>(), negaVer: new Set<string>() });
  m.modulos = new Set(["otb"]);
  m.resp = {};
  m.ordem = [];
  m.rpc.mockReset().mockImplementation(async (nome: string) => {
    m.ordem.push(`rpc:${nome}`);
    const r = m.resp[nome];
    if (typeof r === "function") return (r as () => unknown)();
    if (r !== undefined) return r;
    if (nome === "mural_vagas_plano") return { data: [], error: null };
    if (nome === "mural_criar_vaga") return { data: "vaga-nova", error: null };
    if (nome === "mural_vaga_virar_card") return { data: "card-novo", error: null };
    return { data: null, error: null };
  });
  m.duplicar.mockReset().mockResolvedValue({ id: "novo-1" });
  m.navigate.mockReset();
  for (const f of Object.values(m.toast)) f.mockReset();
  m.tabelas = {
    artigos: [{ id: "art-1", nome: "Algodão" }, { id: "art-2", nome: "Viscose" }, { id: "art-3", nome: "Linho" }],
    colecoes: [{ id: "c1", nome: "FALL 27", mes_id: "mes-9", ano_id: "ano-7" }],
    colecao_subcolecoes: [{ id: "s1", nome: "Fall 1" }],
    mural_vagas: [{ id: "v1", colecao_id: "c1", subcolecao_id: "s1", semana: "2" }, { id: "v-rep", colecao_id: "c1", subcolecao_id: "s1", semana: "2" }],
    modelos: [{ id: "k-base", ncm: "61091000" }],
  };
  m.falha = {};
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

// ───────────────────────── a vaga no quadro ─────────────────────────
describe("Mural — a vaga no quadro", () => {
  it("a vaga aparece na fila do tecido, tracejada, com o texto 'vaga' e o nome provisório; NÃO leva data-mural-pega nem data-mural-peca (arrastar sobre ela move o quadro)", () => {
    carregou([card()], [vaga({ nomeProvisorio: "Vestido longo" })]);
    pagina();
    const v = vagaNoQuadro()!;
    expect(v).not.toBeNull();
    expect(v.textContent).toContain("vaga");
    expect(v.textContent).toContain("Vestido longo");
    expect(botaoDaVaga()!.className).toContain("border-dashed");
    // quem edita ARRASTA a peça (data-mural-pega) — a vaga nunca
    expect(container!.querySelector("button[data-mural-peca]")!.hasAttribute("data-mural-pega")).toBe(true);
    expect(v.hasAttribute("data-mural-pega")).toBe(false);
    expect(v.querySelector("[data-mural-pega]")).toBeNull();
    expect(v.querySelector("[data-mural-peca]")).toBeNull();
    // a peça abre o painel pelo botão `button[data-mural-peca]`: a vaga não pode entrar nessa busca
    expect(container!.querySelectorAll("button[data-mural-peca]")).toHaveLength(1);
  });

  it("a vaga fica na fila do TECIDO dela, no grupo certo (Novidades ou Repetições) e no lançamento certo", () => {
    carregou([card()], [vaga(), vaga({ id: "v2", grupo: "repeticao", semana: "1" })]);
    pagina();
    const grupoDe = (id: string) => vagaNoQuadro(id)!.closest("[data-mural-grupo]")!.getAttribute("data-mural-grupo");
    const blocoDe = (id: string) => vagaNoQuadro(id)!.closest("[data-mural-bloco]")!.getAttribute("data-mural-bloco");
    expect(grupoDe("v1")).toBe("novidades");
    expect(grupoDe("v2")).toBe("repeticoes");
    expect(blocoDe("v1")).toBe("sub:s1:lanc:2");
    expect(blocoDe("v2")).toBe("sub:s1:lanc:1");
    expect(vagaNoQuadro("v1")!.closest("[data-mural-fila]")!.textContent).toContain("Algodão");
  });

  it("o leitor VÊ a vaga, mas não a abre, não vê '+ vaga' e não vê o '×'", () => {
    carregou([card()], [vaga()]);
    pagina(true);
    expect(vagaNoQuadro()).not.toBeNull();
    expect(novasVagas()).toHaveLength(0);
    expect(excluirDaVaga()).toBeNull();
    expect(container!.querySelector("button[data-mural-vaga-abrir]")).toBeNull();   // sem botão: a vaga é só para olhar
    clicar(vagaNoQuadro());
    expect(dialogo()).toBeNull();
  });

  it("quem não tem a opção Vagas não vê '+ vaga' nem o '×', mesmo sendo o autor da vaga e editando o Mural, o Planejamento e o Desenvolvimento", () => {
    carregou([card()], [vaga({ criadoPor: "u1" })]);
    m.perm.nega = new Set([CHAVE_VAGAS]);   // edita tudo, menos a opção Vagas; a página NÃO está travada
    pagina();
    expect(novasVagas()).toHaveLength(0);
    expect(excluirDaVaga()).toBeNull();
    expect(container!.querySelector("button[data-mural-vaga-abrir]")).toBeNull();
  });

  it("quem edita vê '+ vaga' no fim da fila de tecido e um '+ vaga' de outro tecido em cada grupo", () => {
    carregou([card()], [vaga()]);
    pagina();
    // Algodão: novidades do lançamento 1 (tem o card) e do 2 (tem a vaga) ≠ filas sem nada; só as filas de TECIDO existentes levam o botão da fila
    expect(novaVagaDaFila().length).toBeGreaterThanOrEqual(2);
    for (const b of novaVagaDaFila()) expect(b.closest("[data-mural-fila]")).not.toBeNull();
    // cada grupo (Novidades/Repetições) de cada bloco tem o seu
    const grupos = container!.querySelectorAll("[data-mural-grupo]");
    expect(novaVagaDoGrupo()).toHaveLength(grupos.length);
    expect(novaVagaDaFila()[0].textContent).toContain("+ vaga");
  });

  it("todo botão '+ vaga' tem fundo próprio de token (bg-card): o texto não depende da cor que a pessoa escolheu para o painel (Task 12C, correção 1)", () => {
    carregou([card()], [vaga()]);
    pagina();
    expect(novasVagas().length).toBeGreaterThan(0);
    for (const b of novasVagas()) {
      expect(b.classList.contains("bg-card"), b.getAttribute("data-mural-nova-vaga")!).toBe(true);
      expect(b.classList.contains("text-muted-foreground")).toBe(true);
      expect(b.classList.contains("border-dashed")).toBe(true);
    }
  });

  it("colecao so em texto nao tem + vaga (sem id para a FK), nem o painel de subcoleção só em texto", () => {
    carregou(
      [card({ id: "t1", colecaoChave: "txt:Verão 26", subcolecao: "Praia", artigoTecido1: "art-1" }), card({ id: "k2", subcolecao: "Solta", ref: "9" })],
      [],
      [COL1, COL_TEXTO],
    );
    pagina();
    const faixaTexto = container!.querySelector('[data-mural-tipo="faixa"][data-mural-ancora="faixa:txt:Verão 26"]')!;
    expect(faixaTexto).not.toBeNull();
    expect(faixaTexto.querySelectorAll("button[data-mural-nova-vaga]")).toHaveLength(0);
    // painel "Solta" (subcoleção que não está cadastrada na coleção): a vaga cairia em "Sem subcoleção", o lugar errado
    const solta = container!.querySelector('[data-mural-ancora="solta:id:c1:Solta"]')!;
    expect(solta).not.toBeNull();
    expect(solta.querySelectorAll("button[data-mural-nova-vaga]")).toHaveLength(0);
    // e o painel cadastrado da mesma coleção TEM
    expect(container!.querySelector('[data-mural-ancora="sub:s1"]')!.querySelectorAll("button[data-mural-nova-vaga]").length).toBeGreaterThan(0);
  });

  it("as filas Acabado, Importado e Sem tecido nao tem + vaga; a de tecido tem", () => {
    carregou([
      card({ id: "a1", origem: "revenda", artigoTecido1: null, ref: "1" }),
      card({ id: "i1", origem: "importado", artigoTecido1: null, ref: "2" }),
      card({ id: "s0", artigoTecido1: null, ref: "3" }),
      card({ id: "t1", artigoTecido1: "art-1", ref: "4" }),
    ]);
    pagina();
    const filas = Array.from(container!.querySelectorAll<HTMLElement>("[data-mural-fila]"));
    const nomeDa = (f: HTMLElement) => f.querySelector("p")!.textContent;
    expect(filas.map(nomeDa).sort()).toEqual(["Acabado", "Algodão", "Importado", "Sem tecido"]);
    for (const f of filas) {
      const tem = f.querySelectorAll("button[data-mural-nova-vaga]").length;
      expect(tem, nomeDa(f) ?? "").toBe(nomeDa(f) === "Algodão" ? 1 : 0);
    }
  });

  it("o 'x' da vaga só aparece para quem criou ou para o administrador", () => {
    carregou([card()], [vaga({ id: "v1", criadoPor: "u1" }), vaga({ id: "v2", criadoPor: "u2", criadoPorNome: "Bia" })]);
    pagina();
    expect(excluirDaVaga("v1")).not.toBeNull();   // u1 é o autor
    expect(excluirDaVaga("v2")).toBeNull();
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.isTenantAdmin = true;
    pagina();
    expect(excluirDaVaga("v1")).not.toBeNull();
    expect(excluirDaVaga("v2")).not.toBeNull();
    act(() => { root!.unmount(); }); container!.remove();
    m.auth.isTenantAdmin = false; m.auth.isSuperAdmin = true;
    pagina();
    expect(excluirDaVaga("v2")).not.toBeNull();
  });

  it("excluir a vaga: o x pergunta antes; confirmar chama mural_excluir_vaga e avisa", async () => {
    carregou([card()], [vaga()]);
    pagina();
    clicar(excluirDaVaga());
    expect(chamadas("mural_excluir_vaga")).toHaveLength(0);   // nada acontece sem o sim
    const alerta = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
    expect(alerta).not.toBeNull();
    clicar(porTexto(alerta, "button", "Excluir vaga"));
    await tick();
    expect(chamadas("mural_excluir_vaga")).toEqual([["mural_excluir_vaga", { _vaga_id: "v1" }]]);
    expect(m.toast.success).toHaveBeenCalledWith("Vaga excluída.");
  });

  it("excluir: o servidor recusa (outra pessoa já usou a vaga) = o texto em português e nenhum aviso de sucesso", async () => {
    carregou([card()], [vaga()]);
    m.resp.mural_excluir_vaga = { data: null, error: { code: "P0002", message: "nao_encontrado: mural_vaga" } };
    pagina();
    clicar(excluirDaVaga());
    clicar(porTexto(document.querySelector<HTMLElement>('[role="alertdialog"]')!, "button", "Excluir vaga"));
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Esta vaga não existe mais (outra pessoa pode tê-la usado). Atualize o Mural.");
    expect(m.toast.success).not.toHaveBeenCalled();
  });
});

// ───────────────────────── criar a vaga ─────────────────────────
describe("Mural — criar a vaga ('+ vaga')", () => {
  it("'+ vaga' da fila abre 'Nova vaga' com o tecido da fila FIXO; Criar chama mural_criar_vaga com coleção, subcoleção, lançamento, grupo e tecido da fila", async () => {
    carregou([card()]);   // card no lançamento 1; o botão da fila do lançamento 1
    pagina();
    const botao = novaVagaDaFila().find((b) => b.closest("[data-mural-bloco]")!.getAttribute("data-mural-bloco") === "sub:s1:lanc:1")!;
    clicar(botao);
    expect(dialogo()).not.toBeNull();
    expect(textoDoDialogo()).toContain("Nova vaga");
    expect(textoDoDialogo()).toContain("Algodão");
    expect(dialogo()!.querySelector("select")).toBeNull();   // o tecido veio da fila: não se escolhe
    clicar(botaoDoDialogo("Criar vaga"));
    await tick();
    expect(chamadas("mural_criar_vaga")).toEqual([["mural_criar_vaga", { _colecao_id: "c1", _subcolecao_id: "s1", _semana: "1", _grupo: "novidade", _artigo_id: "art-1", _nome_provisorio: null }]]);
    expect(m.toast.success).toHaveBeenCalledWith("Vaga criada.");
    expect(dialogo()).toBeNull();
  });

  it("o nome provisório (opcional) vai aparado; vazio vira null", async () => {
    carregou([card()]);
    pagina();
    clicar(novaVagaDaFila()[0]);
    digitar(dialogo()!.querySelector<HTMLInputElement>("input")!, "  Vestido longo  ");
    clicar(botaoDoDialogo("Criar vaga"));
    await tick();
    expect(chamadas("mural_criar_vaga")[0][1]).toMatchObject({ _nome_provisorio: "Vestido longo" });
  });

  it("'+ vaga' do GRUPO pede o tecido (a lista dos tecidos da loja) e só cria com tecido escolhido; no grupo Repetições a vaga nasce como repetição", async () => {
    carregou([card()]);
    pagina();
    const doGrupo = novaVagaDoGrupo().find((b) => b.closest("[data-mural-grupo]")!.getAttribute("data-mural-grupo") === "repeticoes" && b.closest("[data-mural-bloco]")!.getAttribute("data-mural-bloco") === "sub:s1:lanc:2")!;
    clicar(doGrupo);
    await tick();
    const opcoes = Array.from(dialogo()!.querySelectorAll<HTMLSelectElement>('select[aria-label="Tecido da vaga"] option')).filter((o) => o.value).map((o) => o.textContent);
    expect(opcoes).toEqual(["Algodão", "Linho", "Viscose"]);   // por nome
    expect(botaoDoDialogo("Criar vaga")!.disabled).toBe(true);
    escolher("Tecido da vaga", "art-3");
    expect(botaoDoDialogo("Criar vaga")!.disabled).toBe(false);
    clicar(botaoDoDialogo("Criar vaga"));
    await tick();
    expect(chamadas("mural_criar_vaga")[0][1]).toEqual({ _colecao_id: "c1", _subcolecao_id: "s1", _semana: "2", _grupo: "repeticao", _artigo_id: "art-3", _nome_provisorio: null });
  });

  it("no painel 'Sem subcoleção' da coleção cadastrada a vaga nasce sem subcoleção; no bloco 'Sem lançamento', sem lançamento", async () => {
    carregou([card({ id: "k9", subcolecao: null, semana: null, ref: "9" })]);
    pagina();
    const doBloco = novaVagaDaFila().find((b) => b.closest("[data-mural-bloco]")!.getAttribute("data-mural-bloco") === "faixa:id:c1:sem-lancamento")!;
    expect(doBloco).toBeTruthy();
    clicar(doBloco);
    clicar(botaoDoDialogo("Criar vaga"));
    await tick();
    expect(chamadas("mural_criar_vaga")[0][1]).toMatchObject({ _colecao_id: "c1", _subcolecao_id: null, _semana: null, _grupo: "novidade", _artigo_id: "art-1" });
  });

  it("o servidor recusa: o texto em português, o diálogo continua aberto e nenhum aviso de sucesso", async () => {
    carregou([card()]);
    m.resp.mural_criar_vaga = { data: null, error: { code: "P0001", message: "mural_vaga_invalida: subcolecao" } };
    pagina();
    clicar(novaVagaDaFila()[0]);
    clicar(botaoDoDialogo("Criar vaga"));
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("A subcoleção desta vaga não existe mais. Atualize o Mural.");
    expect(m.toast.success).not.toHaveBeenCalled();
    expect(dialogo()).not.toBeNull();
  });

  it("clique duplo em 'Criar vaga' cria UMA vaga só", async () => {
    carregou([card()]);
    let liberar!: (v: unknown) => void;
    m.resp.mural_criar_vaga = () => new Promise((r) => { liberar = r; });
    pagina();
    clicar(novaVagaDaFila()[0]);
    const criar = botaoDoDialogo("Criar vaga")!;
    clicar(criar); clicar(criar);
    await tick();
    expect(chamadas("mural_criar_vaga")).toHaveLength(1);
    liberar({ data: "vaga-nova", error: null });
    await tick();
    expect(chamadas("mural_criar_vaga")).toHaveLength(1);
  });
});

// ───────────────────────── Novidade: Deseja criar este card? ─────────────────────────
describe("Mural — vaga de Novidade: 'Deseja criar este card?'", () => {
  it("clicar na vaga abre o diálogo com o que o card nasce tendo (coleção, subcoleção, lançamento com data, grupo e Tecido 1)", async () => {
    carregou([card()], [vaga({ nomeProvisorio: "Vestido longo" })]);
    pagina();
    clicar(botaoDaVaga());
    await tick();
    const t = textoDoDialogo();
    expect(t).toContain("Deseja criar este card?");
    expect(t).toContain("FALL 27");
    expect(t).toContain("Fall 1");
    expect(t).toContain("Lançamento Outono");
    expect(t).toContain("18/03");
    expect(t).toContain("Novidade");
    expect(t).toContain("Algodão");
    expect(t).toContain("Vestido longo");
    expect(botaoDoDialogo("Sim, criar o card")).not.toBeNull();
    expect(botaoDoDialogo("Cancelar")).not.toBeNull();
  });

  it("Cancelar fecha sem criar nada", async () => {
    carregou([card()], [vaga()]);
    pagina();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Cancelar"));
    expect(dialogo()).toBeNull();
    expect(chamadas("mural_vaga_virar_card")).toHaveLength(0);
  });

  it("sem vaga no Plan. Tecido: confirmar chama mural_vaga_virar_card SEM vaga do plano, e mostra 'Card criado'", async () => {
    carregou([card()], [vaga()]);
    pagina();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(chamadas("mural_vaga_virar_card")).toEqual([["mural_vaga_virar_card", { _vaga_id: "v1", _slot_plano_id: null }]]);
    expect(textoDoDialogo()).toContain("Card criado");
    expect(textoDoDialogo()).toContain("Fall 1");
    expect(botaoDoDialogo("Ficar no Mural")).not.toBeNull();
    expect(botaoDoDialogo("Ir para o Plan. Tecido")).not.toBeNull();
  });

  it("a lista do Plan. Tecido é pedida com a coleção e o tecido da vaga", async () => {
    carregou([card()], [vaga()]);
    pagina();
    clicar(botaoDaVaga());
    await tick();
    expect(chamadas("mural_vagas_plano")).toEqual([["mural_vagas_plano", { _colecao_id: "c1", _artigo_id: "art-1" }]]);
  });

  it("novidade com 1 vaga do plano: a opcao de ocupar ja vem marcada; confirmar chama mural_vaga_virar_card com o slot", async () => {
    carregou([card()], [vaga()]);
    m.resp.mural_vagas_plano = { data: [{ slot_id: "slot-9", nome: "Look 3", subcolecao_id: "s1", subcolecao_nome: "Fall 1", posicao: 3 }], error: null };
    pagina();
    clicar(botaoDaVaga());
    await tick();
    const radios = Array.from(dialogo()!.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(radios).toHaveLength(2);   // "ocupar" e "criar sem usar"
    expect(radios.find((r) => r.value === "slot-9")!.checked).toBe(true);
    expect(radios.find((r) => r.value === "")!.checked).toBe(false);
    expect(textoDoDialogo()).toContain("Look 3");
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(chamadas("mural_vaga_virar_card")).toEqual([["mural_vaga_virar_card", { _vaga_id: "v1", _slot_plano_id: "slot-9" }]]);
  });

  it("várias vagas do plano: nenhuma vem marcada ('criar sem usar vaga do plano'); a pessoa escolhe", async () => {
    carregou([card()], [vaga()]);
    m.resp.mural_vagas_plano = { data: [
      { slot_id: "slot-1", nome: "Look 1", subcolecao_id: "s1", subcolecao_nome: "Fall 1", posicao: 1 },
      { slot_id: "slot-2", nome: "Look 2", subcolecao_id: "s1", subcolecao_nome: "Fall 1", posicao: 2 },
    ], error: null };
    pagina();
    clicar(botaoDaVaga());
    await tick();
    const radios = Array.from(dialogo()!.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    expect(radios).toHaveLength(3);
    expect(radios.find((r) => r.value === "")!.checked).toBe(true);
    clicar(radios.find((r) => r.value === "slot-2")!);
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(chamadas("mural_vaga_virar_card")[0][1]).toEqual({ _vaga_id: "v1", _slot_plano_id: "slot-2" });
  });

  it("enquanto a lista do plano não chegou, 'Sim, criar o card' fica desligado (senão a vaga única não valeria)", async () => {
    carregou([card()], [vaga()]);
    let liberar!: (v: unknown) => void;
    m.resp.mural_vagas_plano = () => new Promise((r) => { liberar = r; });
    pagina();
    clicar(botaoDaVaga());
    await tick();
    expect(botaoDoDialogo("Sim, criar o card")!.disabled).toBe(true);
    expect(textoDoDialogo()).toContain("Verificando as vagas do Plan. Tecido");
    liberar({ data: [], error: null });
    await tick();
    expect(botaoDoDialogo("Sim, criar o card")!.disabled).toBe(false);
  });

  it("a lista do plano FALHA: aviso com 'Tentar de novo' (erro não é lista vazia); dá para criar sem usar vaga do plano", async () => {
    carregou([card()], [vaga()]);
    m.resp.mural_vagas_plano = { data: null, error: { code: "XX000", message: "caiu" } };
    pagina();
    clicar(botaoDaVaga());
    await tick();
    expect(textoDoDialogo()).toContain("Não foi possível ver as vagas do Plan. Tecido");
    expect(botaoDoDialogo("Tentar de novo")).not.toBeNull();
    m.resp.mural_vagas_plano = { data: [{ slot_id: "slot-9", nome: "Look 3", subcolecao_id: null, subcolecao_nome: null, posicao: 3 }], error: null };
    clicar(botaoDoDialogo("Tentar de novo"));
    await tick();
    expect(textoDoDialogo()).not.toContain("Não foi possível ver as vagas");
    expect(dialogo()!.querySelectorAll('input[type="radio"]')).toHaveLength(2);
  });

  it("sem o módulo otb (ou sem editar o Plan. Tecido) a lista nem é pedida e o card nasce sem vaga do plano", async () => {
    carregou([card()], [vaga()]);
    m.modulos = new Set();
    pagina();
    clicar(botaoDaVaga());
    await tick();
    expect(chamadas("mural_vagas_plano")).toHaveLength(0);
    expect(botaoDoDialogo("Sim, criar o card")!.disabled).toBe(false);
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(chamadas("mural_vaga_virar_card")[0][1]).toEqual({ _vaga_id: "v1", _slot_plano_id: null });
  });

  it("a vaga do plano que já não está livre: o texto do servidor, o diálogo continua aberto e a lista é pedida de novo", async () => {
    carregou([card()], [vaga()]);
    m.resp.mural_vagas_plano = { data: [{ slot_id: "slot-9", nome: "Look 3", subcolecao_id: null, subcolecao_nome: null, posicao: 3 }], error: null };
    m.resp.mural_vaga_virar_card = { data: null, error: { code: "P0001", message: "mural_plano_vaga_indisponivel" } };
    pagina();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Essa vaga do Plan. Tecido não está mais livre. Escolha outra ou crie sem usar vaga do plano.");
    expect(textoDoDialogo()).toContain("Deseja criar este card?");
    expect(chamadas("mural_vagas_plano").length).toBeGreaterThanOrEqual(2);
  });

  it("clique duplo em 'Sim, criar o card' cria UM card só", async () => {
    carregou([card()], [vaga()]);
    let liberar!: (v: unknown) => void;
    m.resp.mural_vaga_virar_card = () => new Promise((r) => { liberar = r; });
    pagina();
    clicar(botaoDaVaga());
    await tick();
    const criar = botaoDoDialogo("Sim, criar o card")!;
    clicar(criar); clicar(criar);
    await tick();
    expect(chamadas("mural_vaga_virar_card")).toHaveLength(1);
    liberar({ data: "card-novo", error: null });
    await tick();
    expect(chamadas("mural_vaga_virar_card")).toHaveLength(1);
  });

  it("a vaga sumiu enquanto a pergunta estava aberta (outra pessoa a usou): o diálogo fecha e avisa", async () => {
    carregou([card()], [vaga()]);
    pagina();
    clicar(botaoDaVaga());
    await tick();
    expect(dialogo()).not.toBeNull();
    carregou([card()], []);
    redesenhar();
    await tick();
    expect(dialogo()).toBeNull();
    expect(m.toast.info).toHaveBeenCalled();
  });

  it("o servidor diz que a vaga não existe mais (P0002): o texto em português", async () => {
    carregou([card()], [vaga()]);
    m.resp.mural_vaga_virar_card = { data: null, error: { code: "P0002", message: "nao_encontrado: mural_vaga" } };
    pagina();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Esta vaga não existe mais (outra pessoa pode tê-la usado). Atualize o Mural.");
  });
});

// ───────────────────────── depois de criar ─────────────────────────
describe("Mural — depois de criar o card: ficar no Mural (padrão) ou ir para o Plan. Tecido", () => {
  async function criarNovidade() {
    carregou([card()], [vaga()]);
    pagina();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
  }

  it("depois de criar, fica no Mural por padrao e so navega no clique de Ir para o Plan. Tecido", async () => {
    await criarNovidade();
    expect(textoDoDialogo()).toContain("Deseja ir para o Plan. Tecido agora");
    expect(m.navigate).not.toHaveBeenCalled();   // nunca navega sem o sim
    clicar(botaoDoDialogo("Ir para o Plan. Tecido"));
    expect(m.navigate).toHaveBeenCalledTimes(1);
    expect(m.navigate).toHaveBeenCalledWith({ to: "/criacao/plan-tecido", search: { colecao: "c1", focoModelo: "card-novo" } });
    expect(dialogo()).toBeNull();
  });

  it("'Ficar no Mural' fecha sem navegar; Esc também (fica no Mural)", async () => {
    await criarNovidade();
    clicar(botaoDoDialogo("Ficar no Mural"));
    expect(dialogo()).toBeNull();
    expect(m.navigate).not.toHaveBeenCalled();
  });

  it("'Ficar no Mural' é o botão em foco ao abrir o 'Card criado' (o Enter não leva ninguém ao Plan. Tecido)", async () => {
    await criarNovidade();
    expect(document.activeElement).toBe(botaoDoDialogo("Ficar no Mural"));
  });

  it("sem modulo otb o botao Ir para o Plan. Tecido nao aparece (e a pergunta some do texto)", async () => {
    carregou([card()], [vaga()]);
    m.modulos = new Set();
    pagina();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(textoDoDialogo()).toContain("Card criado");
    expect(botaoDoDialogo("Ir para o Plan. Tecido")).toBeNull();
    expect(textoDoDialogo()).not.toContain("Deseja ir para o Plan. Tecido");
    expect(botaoDoDialogo("Ficar no Mural")).not.toBeNull();
  });

  it("sem permissão de VER o Plan. Tecido o botão também não aparece", async () => {
    carregou([card()], [vaga()]);
    m.perm.canView = false;
    pagina();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(botaoDoDialogo("Ir para o Plan. Tecido")).toBeNull();
    expect(botaoDoDialogo("Ficar no Mural")).not.toBeNull();
  });

  it("o 'Card criado' SOBREVIVE à releitura que apaga a vaga do quadro (a vaga some, o diálogo não)", async () => {
    await criarNovidade();
    carregou([card(), card({ id: "card-novo", ref: null, nome: "Novo — Algodão", semana: "2" })], []);
    redesenhar();
    await tick();
    expect(textoDoDialogo()).toContain("Card criado");
    expect(m.toast.info).not.toHaveBeenCalled();
    clicar(botaoDoDialogo("Ir para o Plan. Tecido"));
    expect(m.navigate).toHaveBeenCalledWith({ to: "/criacao/plan-tecido", search: { colecao: "c1", focoModelo: "card-novo" } });
  });
});

// ───────────────────────── Plan. Tecido sem cache velho (Task 10a, I1) ─────────────────────────
// "Ir para o Plan. Tecido" abre a tela com `?focoModelo=<card novo>`. Se a lista de cards (`plan-tecido-modelos`) ou a árvore (`plan-tecido-arvore`) dessa coleção ficou em cache de uma visita de poucos
// minutos atrás, o Plan. Tecido monta com a lista VELHA, não acha o card, mostra "não está mais nesta coleção" e gasta o foco. `invalidateQueries` não basta (query inativa serve o dado velho no 1º render):
// depois de CRIAR o card (Novidade ou Repetição) as duas chaves da coleção da vaga saem do cache.
describe("Mural — depois de criar o card, o Plan. Tecido não serve cache velho (Task 10a, I1)", () => {
  const CHAVES_C1 = [["plan-tecido-modelos", "c1"], ["plan-tecido-arvore", "c1"]] as const;
  const VIZINHAS = [["plan-tecido-modelos", "c-outra"], ["plan-tecido-arvore", "c-outra"], ["plan-tecido-modelos-da-oc", "c1"]] as const;
  const noCache = (chave: readonly unknown[]) => qc.getQueryCache().find({ queryKey: chave as unknown[], exact: true }) !== undefined;
  const semearCache = () => {
    for (const c of [...CHAVES_C1, ...VIZINHAS]) qc.setQueryData(c as unknown as unknown[], [{ id: "velho" }]);
    for (const c of [...CHAVES_C1, ...VIZINHAS]) expect(noCache(c), `semente ${JSON.stringify(c)}`).toBe(true);
  };
  const BASES_REP = [card({ id: "k-base", nome: "Blusa Lis", ref: "100", artigoTecido1: "art-1" })];

  it("Novidade: criar o card tira do cache as 2 chaves da coleção da vaga (e só elas)", async () => {
    carregou([card()], [vaga()]);
    pagina();
    semearCache();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(textoDoDialogo()).toContain("Card criado");
    for (const c of CHAVES_C1) expect(noCache(c), JSON.stringify(c)).toBe(false);
    for (const c of VIZINHAS) expect(noCache(c), JSON.stringify(c)).toBe(true);   // outra coleção / outra consulta: intactas
  });

  it("Repetição: criar a repetição tira do cache as 2 chaves da coleção da vaga (e só elas)", async () => {
    carregou(BASES_REP, [vaga({ id: "v-rep", grupo: "repeticao" })]);
    pagina();
    semearCache();
    clicar(botaoDaVaga("v-rep"));
    await tick();
    clicar(dialogo()!.querySelector<HTMLElement>('[role="option"][data-mural-base="k-base"]'));
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(textoDoDialogo()).toContain("Repetição criada");
    for (const c of CHAVES_C1) expect(noCache(c), JSON.stringify(c)).toBe(false);
    for (const c of VIZINHAS) expect(noCache(c), JSON.stringify(c)).toBe(true);
  });

  it("o card NÃO nasceu (o servidor recusou): o cache do Plan. Tecido fica como estava", async () => {
    carregou([card()], [vaga()]);
    m.resp.mural_vaga_virar_card = { data: null, error: { code: "P0002", message: "nao_encontrado: mural_vaga" } };
    pagina();
    semearCache();
    clicar(botaoDaVaga());
    await tick();
    clicar(botaoDoDialogo("Sim, criar o card"));
    await tick();
    expect(textoDoDialogo()).not.toContain("Card criado");
    for (const c of [...CHAVES_C1, ...VIZINHAS]) expect(noCache(c), JSON.stringify(c)).toBe(true);
  });

  it("o card nasceu mas a vaga não concluiu: o cache sai também (o card já existe no banco)", async () => {
    carregou(BASES_REP, [vaga({ id: "v-rep", grupo: "repeticao" })]);
    m.resp.mural_vaga_concluir = { data: null, error: { code: "P0001", message: "mural_vaga_invalida: lancamento" } };
    pagina();
    semearCache();
    clicar(botaoDaVaga("v-rep"));
    await tick();
    clicar(dialogo()!.querySelector<HTMLElement>('[role="option"][data-mural-base="k-base"]'));
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(botaoDoDialogo("Concluir a vaga")).not.toBeNull();   // o card existe, a vaga não fechou
    for (const c of CHAVES_C1) expect(noCache(c), JSON.stringify(c)).toBe(false);
    for (const c of VIZINHAS) expect(noCache(c), JSON.stringify(c)).toBe(true);
  });
});

// ───────────────────────── Repetição ─────────────────────────
describe("Mural — vaga de Repetição: o card base e a cópia", () => {
  const BASES = [
    card({ id: "k-base", nome: "Blusa Lis", ref: "100", artigoTecido1: "art-1" }),
    card({ id: "k-outro", nome: "Saia Mar", ref: "50", artigoTecido1: "art-2" }),
    card({ id: "k-pa", nome: "Bolsa", ref: "7", origem: "revenda", artigoTecido1: null }),
    card({ id: "k-pi", nome: "Cinto", ref: "8", origem: "importado", artigoTecido1: null }),
  ];
  const VAGA_REP = vaga({ id: "v-rep", grupo: "repeticao" });
  const opcaoDe = (id: string) => dialogo()!.querySelector<HTMLElement>(`[role="option"][data-mural-base="${id}"]`);
  async function abrirRepeticao() {
    carregou(BASES, [VAGA_REP]);
    pagina();
    clicar(botaoDaVaga("v-rep"));
    await tick();
  }
  const escolherBase = (id: string) => clicar(opcaoDe(id));

  it("o diálogo da repetição pede o 'Card base' e mostra o lugar da vaga; confirmar fica desligado até escolher", async () => {
    await abrirRepeticao();
    const t = textoDoDialogo();
    expect(t).toContain("Deseja criar esta repetição?");
    expect(t).toContain("Card base");
    expect(t).toContain("Repetição");
    expect(t).toContain("Fall 1");
    expect(botaoDoDialogo("Sim, criar a repetição")!.disabled).toBe(true);
    expect(chamadas("mural_vagas_plano")).toHaveLength(0);   // a repetição não usa vaga do plano
    escolherBase("k-base");
    expect(botaoDoDialogo("Sim, criar a repetição")!.disabled).toBe(false);
  });

  it("o 'Card base' só oferece cards INTERNOS (Acabado e Importado ficam de fora); o do mesmo tecido da vaga vem primeiro", async () => {
    await abrirRepeticao();
    const ids = Array.from(dialogo()!.querySelectorAll('[role="option"]')).map((o) => o.getAttribute("data-mural-base"));
    expect(ids).toEqual(["k-base", "k-outro"]);   // k-base = Algodão (o tecido da vaga) antes do k-outro (Viscose)
    expect(opcaoDe("k-pa")).toBeNull();
    expect(opcaoDe("k-pi")).toBeNull();
  });

  it("buscar por nome ou REF reduz a lista", async () => {
    await abrirRepeticao();
    digitar(dialogo()!.querySelector<HTMLInputElement>('input[aria-label="Buscar card base"]')!, "saia");
    expect(Array.from(dialogo()!.querySelectorAll('[role="option"]')).map((o) => o.getAttribute("data-mural-base"))).toEqual(["k-outro"]);
  });

  it("avisa quando o card base usa OUTRO tecido (D21): a cópia vai para a fila do tecido dele", async () => {
    await abrirRepeticao();
    escolherBase("k-base");
    expect(textoDoDialogo()).not.toContain("outro tecido");
    escolherBase("k-outro");
    expect(textoDoDialogo()).toContain("Viscose");
    expect(textoDoDialogo()).toMatch(/outro tecido/i);
  });

  it("repeticao exige o card base; confirmar chama duplicarCardPorId com o destino da vaga e depois mural_vaga_concluir", async () => {
    await abrirRepeticao();
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(1);
    // o destino: a coleção da vaga (id e nome), a subcoleção e o lançamento COMO ESTÃO na vaga, a data do lançamento e o mês/ano DA coleção
    expect(m.duplicar).toHaveBeenCalledWith("k-base", {
      colecao_id: "c1", colecao: "FALL 27", subcolecao: "Fall 1", semana: "2", data_lancamento: "2026-03-18", mes_id: "mes-9", ano_id: "ano-7",
    });
    expect(chamadas("mural_vaga_concluir")).toEqual([["mural_vaga_concluir", { _vaga_id: "v-rep", _modelo_id: "novo-1" }]]);
    // primeiro o card, depois a vaga sai
    expect(m.ordem.indexOf("duplicar")).toBeLessThan(m.ordem.indexOf("rpc:mural_vaga_concluir"));
    expect(textoDoDialogo()).toContain("Repetição criada");
    expect(botaoDoDialogo("Ficar no Mural")).not.toBeNull();
  });

  it("vaga sem subcoleção e sem lançamento: o destino leva subcoleção e semana nulas (null fica null) e sem data", async () => {
    carregou(BASES, [vaga({ id: "v-rep", grupo: "repeticao", subcolecaoId: null, semana: null })]);
    m.tabelas.mural_vagas = [{ id: "v-rep", colecao_id: "c1", subcolecao_id: null, semana: null }];
    pagina();
    clicar(botaoDaVaga("v-rep"));
    await tick();
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.duplicar).toHaveBeenCalledWith("k-base", { colecao_id: "c1", colecao: "FALL 27", subcolecao: null, semana: null, data_lancamento: null, mes_id: "mes-9", ano_id: "ano-7" });
  });

  it("a vaga já não existe quando o botão é apertado (outra pessoa a usou): NENHUM card é criado", async () => {
    await abrirRepeticao();
    m.tabelas.mural_vagas = [];   // sumiu do banco no meio
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.duplicar).not.toHaveBeenCalled();
    expect(chamadas("mural_vaga_concluir")).toHaveLength(0);
    expect(m.toast.error).toHaveBeenCalledWith("Esta vaga não existe mais (outra pessoa pode tê-la usado). Atualize o Mural.");
  });

  it("a leitura da coleção ou da subcoleção falha: nada é duplicado", async () => {
    await abrirRepeticao();
    m.falha.colecoes = { message: "caiu" };
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.duplicar).not.toHaveBeenCalled();
    expect(m.toast.error).toHaveBeenCalled();
    expect(textoDoDialogo()).toContain("Deseja criar esta repetição?");
  });

  it("o duplicar falha (antes de existir o card): nada de concluir; erro em português; dá para tentar de novo e duplica de novo", async () => {
    await abrirRepeticao();
    m.duplicar.mockRejectedValueOnce({ code: "P0001", message: "Informe a Data de Lançamento." });
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(chamadas("mural_vaga_concluir")).toHaveLength(0);
    expect(m.toast.error).toHaveBeenCalledWith("Informe a Data de Lançamento.");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(2);
    expect(chamadas("mural_vaga_concluir")).toHaveLength(1);
  });

  it("o card nasceu mas a vaga NÃO concluiu: avisa que o card existe e o 'tentar de novo' só refaz o concluir (nunca duplica outra vez)", async () => {
    await abrirRepeticao();
    m.resp.mural_vaga_concluir = { data: null, error: { code: "P0001", message: "mural_vaga_invalida: card" } };
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(1);
    expect(m.toast.error.mock.calls.at(-1)![0]).toMatch(/O card foi criado/);
    expect(m.toast.error.mock.calls.at(-1)![0]).toMatch(/Este card não serve para esta vaga/);
    expect(textoDoDialogo()).toContain("Deseja criar esta repetição?");
    // agora o botão só conclui
    m.resp.mural_vaga_concluir = { data: null, error: null };
    clicar(botaoDoDialogo("Concluir a vaga"));
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(1);
    expect(chamadas("mural_vaga_concluir")).toHaveLength(2);
    expect(chamadas("mural_vaga_concluir")[1][1]).toEqual({ _vaga_id: "v-rep", _modelo_id: "novo-1" });
    expect(textoDoDialogo()).toContain("Repetição criada");
  });

  it("a gravação da ficha (BOM) falhou DEPOIS de o card nascer: a vaga é concluída com o card que nasceu e o aviso diz o que falta", async () => {
    await abrirRepeticao();
    m.duplicar.mockRejectedValueOnce(Object.assign(new Error("falhou o BOM"), { etapaFalha: "tecidos", cardCriadoId: "novo-bom" }));
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(chamadas("mural_vaga_concluir")).toEqual([["mural_vaga_concluir", { _vaga_id: "v-rep", _modelo_id: "novo-bom" }]]);
    expect(m.toast.error).toHaveBeenCalledWith(expect.stringContaining("tecidos NÃO foram para a Ficha (BOM)"));
    expect(textoDoDialogo()).toContain("Repetição criada");
  });

  it("a PORTA de criação recusou por obrigatório (a janela do marcador venceu): o aviso LISTA os campos que faltam, no lugar do texto fixo dos tecidos (Task 9, B2)", async () => {
    await abrirRepeticao();
    m.duplicar.mockRejectedValueOnce(Object.assign(new Error("obrigatorios_faltando: novo-bom=ncm_preenchido,categoria_definida"), { code: "P0001", etapaFalha: "tecidos", cardCriadoId: "novo-bom" }));
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(chamadas("mural_vaga_concluir")).toEqual([["mural_vaga_concluir", { _vaga_id: "v-rep", _modelo_id: "novo-bom" }]]);
    expect(m.toast.error).toHaveBeenCalledWith("A nova versão foi criada, mas o BOM NÃO foi gravado — para gravar, preencha: NCM, Categoria. Abra a nova versão e salve pelo Sheet.");
    expect(m.toast.error).not.toHaveBeenCalledWith(expect.stringContaining("tecidos NÃO foram para a Ficha (BOM)"));
    expect(textoDoDialogo()).toContain("Repetição criada");
  });

  it("a recusa por obrigatório + a vaga que não concluiu: o 'Concluir a vaga' guarda os campos e o aviso do BOM não se perde na nova tentativa (B2)", async () => {
    await abrirRepeticao();
    m.duplicar.mockRejectedValueOnce(Object.assign(new Error("obrigatorios_faltando: novo-bom=ncm_preenchido"), { code: "P0001", etapaFalha: "tecidos", cardCriadoId: "novo-bom" }));
    m.resp.mural_vaga_concluir = { data: null, error: { code: "P0001", message: "mural_vaga_invalida: card" } };
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(textoDoDialogo()).toContain("Deseja criar esta repetição?");
    m.toast.error.mockClear();
    m.resp.mural_vaga_concluir = { data: null, error: null };
    clicar(botaoDoDialogo("Concluir a vaga"));
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(1);
    expect(m.toast.error).toHaveBeenCalledWith("A nova versão foi criada, mas o BOM NÃO foi gravado — para gravar, preencha: NCM. Abra a nova versão e salve pelo Sheet.");
    expect(textoDoDialogo()).toContain("Repetição criada");
  });

  it("o NCM do card base que não fecha 8 números: o card nasceu sem NCM e a pessoa é avisada (o mesmo aviso do Duplicar do Sheet)", async () => {
    await abrirRepeticao();
    m.tabelas.modelos = [{ id: "k-base", ncm: "111111" }];
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.toast.warning).toHaveBeenCalledWith("O NCM do card de origem (111111) não tem 8 números e não foi copiado. Preencha o NCM no card novo.");
  });

  it("NCM bom ou vazio: nenhum aviso; e a leitura do NCM falhar não derruba a repetição", async () => {
    await abrirRepeticao();
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.toast.warning).not.toHaveBeenCalled();
    act(() => { root!.unmount(); }); container!.remove();
    m.duplicar.mockClear(); m.falha.modelos = { message: "caiu" };
    await abrirRepeticao();
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(1);
    expect(textoDoDialogo()).toContain("Repetição criada");
  });

  it("clique duplo em 'Sim, criar a repetição' duplica UMA vez só (as duplicações rodam uma de cada vez)", async () => {
    await abrirRepeticao();
    let liberar!: (v: unknown) => void;
    m.duplicar.mockReturnValueOnce(new Promise((r) => { liberar = r; }));
    escolherBase("k-base");
    const criar = botaoDoDialogo("Sim, criar a repetição")!;
    clicar(criar); clicar(criar);
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(1);
    liberar({ id: "novo-1" });
    await tick();
    expect(m.duplicar).toHaveBeenCalledTimes(1);
    expect(chamadas("mural_vaga_concluir")).toHaveLength(1);
  });

  it("depois da repetição, fica no Mural por padrão e só navega no clique de Ir para o Plan. Tecido (com o card que nasceu)", async () => {
    await abrirRepeticao();
    escolherBase("k-base");
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
    expect(m.navigate).not.toHaveBeenCalled();
    clicar(botaoDoDialogo("Ir para o Plan. Tecido"));
    expect(m.navigate).toHaveBeenCalledWith({ to: "/criacao/plan-tecido", search: { colecao: "c1", focoModelo: "novo-1" } });
  });
});

// ───────────────────────── a permissão própria das vagas e do Duplicar (23/dez) ─────────────────────────
describe("Mural — vagas e Duplicar pela permissão própria (a opção Vagas, a BASE e o Duplicar)", () => {
  const PLAN = "criacao_planejamento";
  const DEV = "criacao_desenvolvimento";
  /** As ÚNICAS chaves que a pessoa edita (as outras ela só vê). */
  const edita = (...chaves: string[]) => { m.perm.concede = new Set(chaves); };
  const BASES = [
    card({ id: "k-base", nome: "Blusa Lis", ref: "100", artigoTecido1: "art-1" }),
    card({ id: "k-outro", nome: "Saia Mar", ref: "50", artigoTecido1: "art-2" }),
  ];
  const VAGA_REP = vaga({ id: "v-rep", grupo: "repeticao" });
  const comVagas = () => carregou(BASES, [vaga(), VAGA_REP]);
  const todosDesligados = (els: Element[]) => els.every((e) => e.getAttribute("aria-disabled") === "true");
  const nenhumDesligado = (els: Element[]) => els.every((e) => !e.hasAttribute("aria-disabled"));
  const opcaoDe = (id: string) => dialogo()!.querySelector<HTMLElement>(`[role="option"][data-mural-base="${id}"]`);
  const criarRepeticaoOk = async () => {
    clicar(botaoDaVaga("v-rep"));
    await tick();
    clicar(opcaoDe("k-base"));
    clicar(botaoDoDialogo("Sim, criar a repetição"));
    await tick();
  };
  const AVISO_DUPLICAR_SEM_MURAL = "Duplicar exige poder editar o Mural e o Planejamento de Produto. Peça a quem administra a loja.";

  describe("sem a opção Vagas = os controles somem", () => {
    it("(a) '+ vaga' e '×' não existem e a vaga não é botão (como o leitor de antes), mesmo editando o Mural, o Planejamento e o Desenvolvimento", () => {
      comVagas();
      edita("criacao_mural", PLAN, DEV);
      pagina();
      expect(vagaNoQuadro("v1")).not.toBeNull();
      expect(novasVagas()).toHaveLength(0);
      expect(excluirDaVaga("v1")).toBeNull();
      expect(botaoDaVaga("v1")).toBeNull();
      clicar(vagaNoQuadro("v1"));
      expect(dialogo()).toBeNull();
      expect(m.toast.info).not.toHaveBeenCalled();
    });
  });

  describe("com a opção Vagas e SEM a BASE = visíveis, desligados e com o aviso", () => {
    it("(b) '+ vaga' (da fila e do grupo), '×' e a vaga têm aria-disabled=\"true\"; o clique mostra AVISO_FALTA_BASE (id fixo) e não abre nada nem chama o banco", async () => {
      comVagas();
      edita(CHAVE_VAGAS);
      pagina();
      expect(novasVagas().length).toBeGreaterThan(0);
      expect(novaVagaDaFila().length).toBeGreaterThan(0);
      expect(novaVagaDoGrupo().length).toBeGreaterThan(0);
      expect(todosDesligados(novasVagas())).toBe(true);
      expect(botaoDaVaga("v1")!.getAttribute("aria-disabled")).toBe("true");
      expect(botaoDaVaga("v-rep")!.getAttribute("aria-disabled")).toBe("true");
      expect(excluirDaVaga("v1")!.getAttribute("aria-disabled")).toBe("true");
      // "+ vaga" da fila
      clicar(novaVagaDaFila()[0]);
      expect(m.toast.info).toHaveBeenLastCalledWith(AVISO_FALTA_BASE, { id: "mural-perm" });
      expect(dialogo()).toBeNull();
      // "+ vaga" do grupo
      clicar(novaVagaDoGrupo()[0]);
      expect(m.toast.info).toHaveBeenCalledTimes(2);
      expect(dialogo()).toBeNull();
      // a vaga de Novidade e a de Repetição
      clicar(botaoDaVaga("v1"));
      clicar(botaoDaVaga("v-rep"));
      expect(m.toast.info).toHaveBeenCalledTimes(4);
      expect(dialogo()).toBeNull();
      // o "×"
      clicar(excluirDaVaga("v1"));
      expect(m.toast.info).toHaveBeenCalledTimes(5);
      for (const [texto, opcoes] of m.toast.info.mock.calls) { expect(texto).toBe(AVISO_FALTA_BASE); expect(opcoes).toEqual({ id: "mural-perm" }); }
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
      await tick();
      expect(m.rpc).not.toHaveBeenCalled();
    });

    it("o '×' desligado continua só de quem criou a vaga ou do administrador", () => {
      carregou([card()], [vaga({ id: "v1", criadoPor: "u1" }), vaga({ id: "v2", criadoPor: "u2", criadoPorNome: "Bia" })]);
      edita(CHAVE_VAGAS);
      pagina();
      expect(excluirDaVaga("v1")).not.toBeNull();
      expect(excluirDaVaga("v2")).toBeNull();
    });
  });

  describe("com a opção Vagas e a BASE (Planejamento OU Desenvolvimento) = tudo vivo", () => {
    it.each([["o Desenvolvimento", DEV], ["o Planejamento", PLAN]])("BASE = editar %s: nenhum controle fica desligado; '+ vaga' abre 'Nova vaga' e a vaga abre a pergunta", async (_nome, base) => {
      comVagas();
      edita(CHAVE_VAGAS, base);
      pagina();
      expect(novasVagas().length).toBeGreaterThan(0);
      expect(nenhumDesligado([...novasVagas(), botaoDaVaga("v1")!, botaoDaVaga("v-rep")!, excluirDaVaga("v1")!])).toBe(true);
      clicar(novaVagaDaFila()[0]);
      expect(textoDoDialogo()).toContain("Nova vaga");
      expect(m.toast.info).not.toHaveBeenCalled();
    });

    it("(c) vaga de Novidade: 'Sim, criar o card' está habilitado e cria (só a opção Vagas + a BASE; sem Editar do Mural)", async () => {
      comVagas();
      edita(CHAVE_VAGAS, DEV);
      pagina();
      clicar(botaoDaVaga("v1"));
      await tick();
      const criar = botaoDoDialogo("Sim, criar o card")!;
      expect(criar.disabled).toBe(false);
      clicar(criar);
      await tick();
      expect(chamadas("mural_vaga_virar_card")).toHaveLength(1);
      expect(textoDoDialogo()).toContain("Card criado");
    });

    it("a trava da PÁGINA não desliga os diálogos da vaga: com a página travada e a opção Vagas + a BASE, o '+ vaga' abre 'Nova vaga' e 'Criar vaga' cria", async () => {
      carregou([card()], [vaga()]);
      edita(CHAVE_VAGAS, DEV);
      pagina(true);   // página somente leitura (ReadOnlyScope true), mas a pessoa tem a opção
      clicar(novaVagaDaFila()[0]);
      expect(textoDoDialogo()).toContain("Nova vaga");
      expect(dialogo()!.querySelector("fieldset[disabled]")).toBeNull();   // o `Dialog` herdaria a trava da página e desligaria o formulário inteiro
      clicar(botaoDoDialogo("Criar vaga"));
      await tick();
      expect(chamadas("mural_criar_vaga")).toHaveLength(1);
    });

    it("idem para a pergunta da vaga e o 'Tem certeza?' do '×': nenhum fica sob a trava da página", async () => {
      comVagas();
      edita(CHAVE_VAGAS, DEV);
      pagina(true);
      clicar(botaoDaVaga("v1"));
      await tick();
      expect(textoDoDialogo()).toContain("Deseja criar este card?");
      expect(dialogo()!.querySelector("fieldset[disabled]")).toBeNull();
      clicar(botaoDoDialogo("Cancelar"));
      clicar(excluirDaVaga("v1"));
      const alerta = document.querySelector<HTMLElement>('[role="alertdialog"]')!;
      expect(alerta).not.toBeNull();
      expect(alerta.querySelector("fieldset[disabled]")).toBeNull();
    });
  });

  describe("a vaga de Repetição e o Duplicar (Editar do Mural + BASE + Editar do Planejamento)", () => {
    it("(d) SEM Duplicar por falta do Planejamento (Editar do Mural + Vagas + Desenvolvimento): o diálogo abre, mostra AVISO_DUPLICAR, o botão fica desligado e NADA é gravado", async () => {
      comVagas();
      edita(CHAVE_VAGAS, "criacao_mural", DEV);
      pagina();
      clicar(botaoDaVaga("v-rep"));
      await tick();
      expect(textoDoDialogo()).toContain("Deseja criar esta repetição?");
      expect(textoDoDialogo()).toContain(AVISO_DUPLICAR);
      clicar(opcaoDe("k-base"));
      const criar = botaoDoDialogo("Sim, criar a repetição")!;
      expect(criar.disabled).toBe(true);
      clicar(criar);
      await tick();
      expect(m.duplicar).not.toHaveBeenCalled();
      expect(chamadas("mural_vaga_concluir")).toHaveLength(0);
      expect(m.rpc).not.toHaveBeenCalledWith("mural_vaga_concluir", expect.anything());
    });

    it("SEM Duplicar por falta do Editar do Mural (Vagas + Planejamento): botão desligado, aviso que cita o Mural (não o do Planejamento, que a pessoa já tem) e nada é gravado", async () => {
      comVagas();
      edita(CHAVE_VAGAS, PLAN);
      pagina();
      clicar(botaoDaVaga("v-rep"));
      await tick();
      expect(textoDoDialogo()).toContain(AVISO_DUPLICAR_SEM_MURAL);
      expect(textoDoDialogo()).not.toContain(AVISO_DUPLICAR);
      clicar(opcaoDe("k-base"));
      const criar = botaoDoDialogo("Sim, criar a repetição")!;
      expect(criar.disabled).toBe(true);
      clicar(criar);
      await tick();
      expect(m.duplicar).not.toHaveBeenCalled();
      expect(chamadas("mural_vaga_concluir")).toHaveLength(0);
    });

    it("a trava INTERNA do Duplicar: se o clique chegasse ao handler (botão desligado contornado), `criarRepeticao` sai antes de duplicar e de concluir a vaga", async () => {
      comVagas();
      edita(CHAVE_VAGAS, "criacao_mural", DEV);   // sem Editar do Planejamento: não pode duplicar
      pagina();
      clicar(botaoDaVaga("v-rep"));
      await tick();
      clicar(opcaoDe("k-base"));
      const criar = botaoDoDialogo("Sim, criar a repetição")!;
      expect(criar.disabled).toBe(true);
      // o React não entrega clique a botão `disabled`: chamamos o `onClick` do botão direto, como se a trava de fora tivesse falhado
      const props = (criar as unknown as Record<string, { onClick: () => unknown }>)[Object.keys(criar).find((k) => k.startsWith("__reactProps"))!];
      await act(async () => { await props.onClick(); });
      await tick();
      expect(m.duplicar).not.toHaveBeenCalled();
      expect(chamadas("mural_vaga_concluir")).toHaveLength(0);
      expect(textoDoDialogo()).toContain("Deseja criar esta repetição?");   // nada mudou: o diálogo segue na pergunta
    });

    it("COM Duplicar (Vagas + Editar do Mural + Editar do Planejamento): sem aviso e o fluxo de hoje segue igual (duplica e depois conclui a vaga)", async () => {
      comVagas();
      edita(CHAVE_VAGAS, "criacao_mural", PLAN);
      pagina();
      clicar(botaoDaVaga("v-rep"));
      await tick();
      expect(textoDoDialogo()).not.toContain(AVISO_DUPLICAR);
      expect(textoDoDialogo()).not.toContain(AVISO_DUPLICAR_SEM_MURAL);
      clicar(opcaoDe("k-base"));
      expect(botaoDoDialogo("Sim, criar a repetição")!.disabled).toBe(false);
      clicar(botaoDoDialogo("Sim, criar a repetição"));
      await tick();
      expect(m.duplicar).toHaveBeenCalledTimes(1);
      expect(chamadas("mural_vaga_concluir")).toEqual([["mural_vaga_concluir", { _vaga_id: "v-rep", _modelo_id: "novo-1" }]]);
      expect(textoDoDialogo()).toContain("Repetição criada");
    });

    it("(e) 'Concluir a vaga' (o card já nasceu, a vaga não concluiu) obedece ao Duplicar: sem ele fica desligado com o aviso; com ele só refaz o concluir", async () => {
      comVagas();
      edita(CHAVE_VAGAS, "criacao_mural", PLAN);
      pagina();
      m.resp.mural_vaga_concluir = { data: null, error: { code: "P0001", message: "mural_vaga_invalida: card" } };
      await criarRepeticaoOk();
      expect(m.duplicar).toHaveBeenCalledTimes(1);
      expect(botaoDoDialogo("Concluir a vaga")).not.toBeNull();
      // a pessoa perde o Editar do Planejamento (o Desenvolvimento garante a BASE): o botão apaga e o aviso aparece
      edita(CHAVE_VAGAS, "criacao_mural", DEV);
      redesenhar();
      await tick();
      expect(botaoDoDialogo("Concluir a vaga")!.disabled).toBe(true);
      expect(textoDoDialogo()).toContain(AVISO_DUPLICAR);
      clicar(botaoDoDialogo("Concluir a vaga"));
      await tick();
      expect(chamadas("mural_vaga_concluir")).toHaveLength(1);
      // volta o Planejamento: refaz SÓ o concluir
      edita(CHAVE_VAGAS, "criacao_mural", PLAN);
      m.resp.mural_vaga_concluir = { data: null, error: null };
      redesenhar();
      await tick();
      expect(botaoDoDialogo("Concluir a vaga")!.disabled).toBe(false);
      clicar(botaoDoDialogo("Concluir a vaga"));
      await tick();
      expect(m.duplicar).toHaveBeenCalledTimes(1);
      expect(chamadas("mural_vaga_concluir")).toHaveLength(2);
      expect(textoDoDialogo()).toContain("Repetição criada");
    });

    it("(f) SÓ o Duplicar (Editar do Mural + Planejamento, sem a opção Vagas): a vaga de Repetição abre e duplica; a de Novidade não abre; '+ vaga' e '×' não existem", async () => {
      comVagas();
      edita("criacao_mural", PLAN);
      pagina();
      expect(novasVagas()).toHaveLength(0);
      expect(excluirDaVaga("v1")).toBeNull();
      expect(excluirDaVaga("v-rep")).toBeNull();
      expect(botaoDaVaga("v1")).toBeNull();                       // a de Novidade não é botão
      clicar(vagaNoQuadro("v1"));
      expect(dialogo()).toBeNull();
      expect(botaoDaVaga("v-rep")).not.toBeNull();                 // a de Repetição abre
      expect(botaoDaVaga("v-rep")!.hasAttribute("aria-disabled")).toBe(false);
      await criarRepeticaoOk();
      expect(m.duplicar).toHaveBeenCalledTimes(1);
      expect(chamadas("mural_vaga_concluir")).toHaveLength(1);
      expect(textoDoDialogo()).toContain("Repetição criada");
      expect(m.toast.info).not.toHaveBeenCalled();
    });

    it("com a opção Vagas e SEM a BASE a vaga de Repetição também fica desligada (nem Vagas nem Duplicar a abrem): aviso da BASE", () => {
      comVagas();
      edita(CHAVE_VAGAS, "criacao_mural");   // Editar do Mural sozinho não é Duplicar (falta o Planejamento)
      pagina();
      expect(botaoDaVaga("v-rep")!.getAttribute("aria-disabled")).toBe("true");
      clicar(botaoDaVaga("v-rep"));
      expect(dialogo()).toBeNull();
      expect(m.toast.info).toHaveBeenCalledWith(AVISO_FALTA_BASE, { id: "mural-perm" });
    });

    it("só Editar do Mural (sem a opção Vagas e sem o Planejamento): nem a vaga de Repetição abre e nada avisa", () => {
      comVagas();
      edita("criacao_mural");
      pagina();
      expect(botaoDaVaga("v-rep")).toBeNull();
      clicar(vagaNoQuadro("v-rep"));
      expect(dialogo()).toBeNull();
      expect(m.toast.info).not.toHaveBeenCalled();
    });
  });
});
