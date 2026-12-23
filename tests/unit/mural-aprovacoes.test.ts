// @vitest-environment happy-dom
// Mural — Task 16: a aba APROVAÇÕES (`MuralAprovacoes` + `useMuralPedidos`): a lista dos pedidos de troca de lançamento da loja inteira (Esperando / Aprovados / Recusados), com foto, REF,
// "de → para" (a coleção só quando muda), quem pediu, quando e o motivo; Aprovar (com confirmação) e Recusar (com motivo obrigatório) só para quem tem a seção "Aprovar troca de lançamento".
// Desenho § 6.4; mockup `Aprovacoes.dc.html`. Molde: `mural-troca-tela.test.ts` (happy-dom, `createElement`, sem testing-library).
// ⚠️ O cliente do supabase é SEMPRE de mentira aqui (o `.env` aponta para produção): nenhum teste deste arquivo chega ao banco.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// ───────────────────────── mocks ─────────────────────────
const m = vi.hoisted(() => ({
  auth: { user: { id: "u1" } as { id: string } | null, podeAprovar: true, /** quando existe, as ÚNICAS chaves que a pessoa edita (`podeAprovar` deixa de valer) */ concede: null as Set<string> | null },
  rpc: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  tabelas: {} as Record<string, Array<Record<string, unknown>>>,
  /** quantas leituras seguintes falham (a do retry conta) */
  falhas: 0,
  /** segura TODA leitura até `liberar()` (para ver o estado "carregando") */
  segurar: false,
  liberar: null as null | (() => void),
  consultas: [] as Array<{ tabela: string; select: string; filtros: Array<[string, unknown]>; ordens: Array<[string, boolean]> }>,
}));

vi.mock("@/hooks/useMuralEtapas", () => ({ useMuralEtapas: () => ({ etapas: null, carregando: false, erro: false, tentarDeNovo: () => {} }) }));   // Task 16E: a config das etapas da peça não é o assunto deste arquivo (o supabase de mentira daqui não a lê)
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: m.auth.user, isTenantAdmin: false, isSuperAdmin: false, session: null, loading: false,
    canView: () => true, canEdit: (chave: string) => (m.auth.concede ? m.auth.concede.has(chave) : m.auth.podeAprovar && chave === "criacao_mural:aprovar_troca_lancamento"),
  }),
}));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
}));
vi.mock("@/hooks/useLancamentoOpcoes", async () => {
  const { LANCAMENTOS_PADRAO } = await import("@/lib/lancamentos-opcoes");
  return { useLancamentoOpcoes: () => ({ lista: [...LANCAMENTOS_PADRAO], pronto: true, erro: false }) };
});
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path: string | null | undefined, bucket?: string) => (path ? `https://assinada/${bucket}/${path}` : null) }));
vi.mock("sonner", () => ({ toast: m.toast }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return { ...actual, Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never), useNavigate: () => vi.fn() };
});
vi.mock("@/integrations/supabase/client", () => {
  // Imita só o que a leitura da aba usa do supabase-js (`from/select/eq/order/range` + `await`), APLICANDO o `eq` sobre as linhas de `m.tabelas` e REGISTRANDO cada consulta.
  const from = (tabela: string) => {
    const consulta = { tabela, select: "", filtros: [] as Array<[string, unknown]>, ordens: [] as Array<[string, boolean]> };
    m.consultas.push(consulta);
    let faixa: [number, number] | null = null;
    const b: any = {
      select(colunas: string) { consulta.select = colunas; return b; },
      eq(col: string, v: unknown) { consulta.filtros.push([col, v]); return b; },
      order(col: string, o?: { ascending?: boolean }) { consulta.ordens.push([col, o?.ascending !== false]); return b; },
      range(de: number, ate: number) { faixa = [de, ate]; return b; },
      then(ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) {
        const responder = () => {
          if (m.falhas > 0) { m.falhas -= 1; return Promise.resolve({ data: null, error: { message: "rede caiu" } }); }
          let rows = m.tabelas[tabela] ?? [];
          for (const [col, v] of consulta.filtros) rows = rows.filter((r) => r[col] === v);
          if (faixa) rows = rows.slice(faixa[0], faixa[1] + 1);
          return Promise.resolve({ data: rows, error: null });
        };
        if (m.segurar) return new Promise<unknown>((res) => { m.liberar = () => res(responder()); }).then(ok, ko);
        return responder().then(ok, ko);
      },
    };
    return b;
  };
  return { supabase: { from, rpc: (...a: unknown[]) => m.rpc(...a) } };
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

const { MuralAprovacoes } = await import("@/components/mural/MuralAprovacoes");
const { MuralPage } = await import("@/components/mural/MuralPage");
const { ReadOnlyScope } = await import("@/components/RequirePermission");

// ───────────────────────── fixtures ─────────────────────────
const dois = (n: number) => String(n).padStart(2, "0");
/** "dd/mm/aaaa hh:mm" em HORA LOCAL (o esperado sai dos getters locais: o teste vale em qualquer fuso). */
const emHoraLocal = (iso: string) => { const d = new Date(iso); return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`; };

const peca = (over: Record<string, unknown> = {}) => ({
  id: "k1", nome: "Vestido Royal", ref: "VC1402", ref_auto: null, versao: 2,
  fotos_modelo: ["loja/modelo.jpg"], croqui_url: "loja/croqui.jpg", desenho_tecnico_url: null, fotos_referencia: null, ...over,
});
const linha = (over: Record<string, unknown> = {}) => ({
  id: "p1", modelo_id: "k1",
  de_colecao_id: "c1", de_colecao_nome: "FALL 27", de_subcolecao_nome: "Fall 1", de_semana: "1",
  para_colecao_id: "c1", para_colecao_nome: "FALL 27", para_subcolecao_id: "s2", para_subcolecao_nome: "Fall 2", para_semana: "1",
  motivo: "O tule estampado chega só no fim de janeiro.", status: "pendente", pedido_por: "u2", pedido_por_nome: "Carla",
  pedido_em: "2026-12-21T08:40:00-03:00", decidido_por_nome: null, decidido_em: null, motivo_decisao: null, visto_em: null, visto_por_nome: null, modelos: peca(), ...over,
});
const aprovado = (over: Record<string, unknown> = {}) => linha({
  id: "p3", modelo_id: "k3", status: "aprovado", decidido_por_nome: "Ana (Estilo)", decidido_em: "2026-12-18T14:30:00-03:00", modelos: peca({ id: "k3", nome: "Blusa Lis", ref: "VC1530" }), ...over,
});
const recusado = (over: Record<string, unknown> = {}) => linha({
  id: "p4", modelo_id: "k4", status: "recusado", decidido_por_nome: "Diego (PCP)", decidido_em: "2026-12-19T09:00:00-03:00", motivo_decisao: "O fornecedor não entrega a tempo.",
  modelos: peca({ id: "k4", nome: "Camisa Areia", ref: "VC1671" }), ...over,
});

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
const aba = (leitorDaPagina = false) => montar(createElement(ReadOnlyScope, { value: leitorDaPagina }, createElement(MuralAprovacoes)));
const esperar = async (cond: () => boolean, ms = 2000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`esperei ${ms} ms e a condição não veio. Tela:\n${container?.textContent}`);
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  }
};
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 15)); });
const abrirAba = async () => { aba(); await esperar(() => !!container!.querySelector("article, [data-mural-aprovacoes-vazio], [role='alert']")); };

const cartao = (id: string) => container!.querySelector<HTMLElement>(`article[data-mural-pedido="${id}"]`);
const cartoes = () => Array.from(container!.querySelectorAll<HTMLElement>("article[data-mural-pedido]"));
const porTexto = (escopo: ParentNode, seletor: string, texto: string) =>
  Array.from(escopo.querySelectorAll<HTMLElement>(seletor)).find((e) => (e.textContent ?? "").trim() === texto) ?? null;
const botaoDe = (id: string, texto: string) => porTexto(cartao(id)!, "button", texto) as HTMLButtonElement | null;
const chip = (texto: string) => porTexto(container!, "button[aria-pressed]", texto) as HTMLButtonElement | null;
const confirmacao = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const digitar = (el: HTMLTextAreaElement, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => { set.call(el, valor); el.dispatchEvent(new Event("input", { bubbles: true })); });
};
const decisoes = () => m.rpc.mock.calls.filter((c) => c[0] === "mural_decidir_troca");

beforeEach(() => {
  (globalThis as any).IntersectionObserver = IOFalso;
  Object.assign(m.auth, { user: { id: "u1" }, podeAprovar: true, concede: null });
  m.rpc.mockReset().mockResolvedValue({ data: { status: "aprovado", aviso: null }, error: null });
  m.toast.success.mockReset(); m.toast.error.mockReset();
  m.tabelas = { mural_pedidos_troca: [linha()] };
  m.falhas = 0; m.segurar = false; m.liberar = null; m.consultas.length = 0;
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

// ───────────────────────── a permissão ─────────────────────────
describe("Mural › Aprovações — permissão 'Aprovar troca de lançamento'", () => {
  it("sem a permissão nao ha Aprovar nem Recusar (a lista aparece e o motivo de não haver botão também)", async () => {
    m.auth.podeAprovar = false;
    await abrirAba();
    expect(cartao("p1")).not.toBeNull();
    expect(container!.querySelectorAll("button:not([aria-pressed])")).toHaveLength(0);
    expect(porTexto(cartao("p1")!, "button", "Aprovar a troca")).toBeNull();
    expect(porTexto(cartao("p1")!, "button", "Recusar")).toBeNull();
    expect(container!.textContent).toContain('Só quem tem a permissão "Aprovar troca de lançamento" vê os botões Aprovar e Recusar.');
  });

  it("com a permissão: os botões aparecem e o aviso de falta de permissão não", async () => {
    await abrirAba();
    expect(botaoDe("p1", "Aprovar a troca")).not.toBeNull();
    expect(botaoDe("p1", "Recusar")).not.toBeNull();
    expect(container!.textContent).not.toContain("Só quem tem a permissão");
  });

  it("a chave ANTIGA (`criacao_planejamento:aprovar_troca_lancamento`) não aprova mais: nem Aprovar nem Recusar", async () => {
    m.auth.concede = new Set(["criacao_planejamento:aprovar_troca_lancamento", "criacao_planejamento", "criacao_desenvolvimento", "criacao_mural"]);
    await abrirAba();
    expect(cartao("p1")).not.toBeNull();
    expect(porTexto(cartao("p1")!, "button", "Aprovar a troca")).toBeNull();
    expect(porTexto(cartao("p1")!, "button", "Recusar")).toBeNull();
    expect(container!.textContent).toContain("Só quem tem a permissão");
  });

  it("só a opção MOVER (pedir/arrastar) não aprova: quem pede não aprova só por pedir", async () => {
    m.auth.concede = new Set(["criacao_mural:mover_lancamento"]);
    await abrirAba();
    expect(cartao("p1")).not.toBeNull();
    expect(porTexto(cartao("p1")!, "button", "Aprovar a troca")).toBeNull();
    expect(porTexto(cartao("p1")!, "button", "Recusar")).toBeNull();
  });

  it("com a opção APROVAR e SEM a opção Mover (nem Planejamento, nem Desenvolvimento, nem Editar do Mural): Aprovar e Recusar aparecem e valem", async () => {
    m.auth.concede = new Set(["criacao_mural:aprovar_troca_lancamento"]);
    await abrirAba();
    expect(botaoDe("p1", "Aprovar a troca")).not.toBeNull();
    expect(botaoDe("p1", "Recusar")).not.toBeNull();
    expect(botaoDe("p1", "Aprovar a troca")!.disabled).toBe(false);
    expect(container!.textContent).not.toContain("Só quem tem a permissão");
    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    await act(async () => { (porTexto(confirmacao()!, "button", "Aprovar a troca") as HTMLButtonElement).click(); });
    await tick();
    expect(decisoes()).toHaveLength(1);
  });

  it("quem só LÊ a página mas tem a seção decide (a seção não exige editar a página; o servidor também não exige)", async () => {
    aba(true);
    await esperar(() => cartao("p1") !== null);
    const aprovar = botaoDe("p1", "Aprovar a troca")!;
    expect(aprovar.disabled).toBe(false);
    act(() => { aprovar.click(); });
    const botaoConfirmar = porTexto(confirmacao()!, "button", "Aprovar a troca") as HTMLButtonElement;
    expect(botaoConfirmar.disabled).toBe(false);
    await act(async () => { botaoConfirmar.click(); });
    await tick();
    expect(decisoes()).toHaveLength(1);
  });
});

// ───────────────────────── aprovar ─────────────────────────
describe("Mural › Aprovações — aprovar", () => {
  it("com a permissão: aprovar pede confirmação e SÓ depois chama mural_decidir_troca(_aprovar true)", async () => {
    await abrirAba();
    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    expect(confirmacao()).not.toBeNull();
    expect(confirmacao()!.textContent).toContain("Vestido Royal");
    expect(decisoes()).toHaveLength(0);   // perguntou; nada foi ao servidor

    // Cancelar fecha sem decidir
    act(() => { porTexto(confirmacao()!, "button", "Cancelar")!.click(); });
    await tick();
    expect(confirmacao()).toBeNull();
    expect(decisoes()).toHaveLength(0);

    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    await act(async () => { porTexto(confirmacao()!, "button", "Aprovar a troca")!.click(); });
    await tick();
    expect(decisoes()).toEqual([["mural_decidir_troca", { _pedido_id: "p1", _aprovar: true, _motivo: "" }]]);
    expect(m.toast.success).toHaveBeenCalledWith("Troca aprovada.");
    expect(m.toast.error).not.toHaveBeenCalled();
  });

  it("aviso sem_data_no_destino vira o toast certo (a peça ficou com a data que já tinha)", async () => {
    m.rpc.mockResolvedValue({ data: { status: "aprovado", aviso: "sem_data_no_destino" }, error: null });
    await abrirAba();
    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    await act(async () => { porTexto(confirmacao()!, "button", "Aprovar a troca")!.click(); });
    await tick();
    expect(m.toast.success).toHaveBeenCalledWith("Troca aprovada. O lançamento de destino não tem data: a peça ficou com a data que já tinha.");
  });

  it("a recusa do servidor (o card mudou) aparece em PT-BR no toast e os botões do pedido voltam a valer", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_card_mudou" } });
    await abrirAba();
    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    await act(async () => { porTexto(confirmacao()!, "button", "Aprovar a troca")!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("O card mudou de lugar depois do pedido. Recuse este pedido.");   // quem APROVA lê a saída dele (Task 16C), não o 'peça a troca de novo' de quem pede
    expect(m.toast.success).not.toHaveBeenCalled();
    expect(botaoDe("p1", "Aprovar a troca")!.disabled).toBe(false);
    expect(botaoDe("p1", "Recusar")!.disabled).toBe(false);
  });

  it("depois do sucesso os botões do pedido ficam desabilitados até a lista reler (o 2º clique nem sai) e o pedido some quando ela relê", async () => {
    await abrirAba();
    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    await act(async () => { porTexto(confirmacao()!, "button", "Aprovar a troca")!.click(); });
    await tick();
    expect(m.toast.success).toHaveBeenCalledTimes(1);
    // a releitura trouxe a MESMA linha (ainda "pendente"): os botões não voltam a valer
    expect(cartao("p1")).not.toBeNull();
    expect(botaoDe("p1", "Aprovar a troca")!.disabled).toBe(true);
    expect(botaoDe("p1", "Recusar")!.disabled).toBe(true);
    await act(async () => { botaoDe("p1", "Aprovar a troca")!.click(); });
    expect(confirmacao()).toBeNull();
    expect(decisoes()).toHaveLength(1);
    // agora a leitura vem sem o pedido: ele sai da lista
    m.tabelas = { mural_pedidos_troca: [] };
    await act(async () => { await qc.invalidateQueries({ queryKey: ["mural-pedidos"] }); });
    await esperar(() => cartao("p1") === null);
    expect(container!.textContent).toContain("Nenhum pedido nesta aba.");
  });

  it("duas decisões ao mesmo tempo (clique duplo no Confirmar) mandam um pedido só", async () => {
    let responder!: (v: unknown) => void;
    m.rpc.mockReturnValue(new Promise((ok) => { responder = ok; }));
    await abrirAba();
    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    await act(async () => { const c = porTexto(confirmacao()!, "button", "Aprovar a troca")!; c.click(); c.click(); });
    expect(decisoes()).toHaveLength(1);
    await act(async () => { responder({ data: { status: "aprovado", aviso: null }, error: null }); });
    await tick();
    expect(m.toast.success).toHaveBeenCalledTimes(1);
  });
});

// ───────────────────────── recusar ─────────────────────────
describe("Mural › Aprovações — recusar", () => {
  const abrirRecusa = async () => {
    await abrirAba();
    act(() => { botaoDe("p1", "Recusar")!.click(); });
  };
  const botaoRecusar = () => porTexto(dialogo()!, "button", "Recusar pedido") as HTMLButtonElement;

  it("recusar sem motivo nao envia (nem com o motivo só de espaços)", async () => {
    await abrirRecusa();
    expect(dialogo()).not.toBeNull();
    expect(botaoRecusar().disabled).toBe(true);
    await act(async () => { botaoRecusar().click(); });
    digitar(dialogo()!.querySelector("textarea")!, "    ");
    expect(botaoRecusar().disabled).toBe(true);
    await act(async () => { botaoRecusar().click(); });
    await tick();
    expect(decisoes()).toHaveLength(0);
    expect(dialogo()).not.toBeNull();
  });

  it("com o motivo: chama mural_decidir_troca(_aprovar false, _motivo), avisa e fecha", async () => {
    m.rpc.mockResolvedValue({ data: { status: "recusado", aviso: null }, error: null });
    await abrirRecusa();
    digitar(dialogo()!.querySelector("textarea")!, "  O fornecedor não entrega a tempo.  ");
    expect(botaoRecusar().disabled).toBe(false);
    await act(async () => { botaoRecusar().click(); });
    await tick();
    expect(decisoes()).toEqual([["mural_decidir_troca", { _pedido_id: "p1", _aprovar: false, _motivo: "O fornecedor não entrega a tempo." }]]);
    expect(m.toast.success).toHaveBeenCalledWith("Pedido de troca recusado.");
    expect(dialogo()).toBeNull();
    expect(botaoDe("p1", "Recusar")!.disabled).toBe(true);   // até a lista reler
  });

  it("recusa do servidor: o texto em PT-BR vai para o toast e o diálogo CONTINUA com o motivo escrito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_ja_decidida" } });
    await abrirRecusa();
    digitar(dialogo()!.querySelector("textarea")!, "porque sim");
    await act(async () => { botaoRecusar().click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Este pedido já foi decidido ou cancelado. Atualize o Mural.");
    expect(dialogo()).not.toBeNull();
    expect(dialogo()!.querySelector("textarea")!.value).toBe("porque sim");
    expect(botaoRecusar().disabled).toBe(false);
  });

  it("Voltar fecha sem decidir e o próximo pedido recusado começa com o motivo limpo", async () => {
    await abrirRecusa();
    digitar(dialogo()!.querySelector("textarea")!, "rascunho");
    act(() => { porTexto(dialogo()!, "button", "Voltar")!.click(); });
    await tick();
    expect(dialogo()).toBeNull();
    expect(decisoes()).toHaveLength(0);
    act(() => { botaoDe("p1", "Recusar")!.click(); });
    expect(dialogo()!.querySelector("textarea")!.value).toBe("");
  });
});

// ───────────────────────── o cartão do pedido ─────────────────────────
describe("Mural › Aprovações — o cartão do pedido", () => {
  it("de → para mostra a colecao so quando ela muda", async () => {
    m.tabelas = { mural_pedidos_troca: [
      linha({ id: "p1" }),   // mesma coleção (c1 → c1)
      linha({ id: "p2", modelo_id: "k2", para_colecao_id: "c2", para_colecao_nome: "SPRING 27", para_subcolecao_id: "s9", para_subcolecao_nome: "Spring 1", para_semana: "3", modelos: peca({ id: "k2", ref: "VC9" }) }),
    ] };
    await abrirAba();
    const de = (id: string) => cartao(id)!.querySelector("[data-mural-pedido-de]")!.textContent;
    const para = (id: string) => cartao(id)!.querySelector("[data-mural-pedido-para]")!.textContent;
    expect(de("p1")).toBe("Fall 1 · Lançamento 1");
    expect(para("p1")).toBe("Fall 2 · Lançamento 1");
    expect(de("p2")).toBe("FALL 27 · Fall 1 · Lançamento 1");
    expect(para("p2")).toBe("SPRING 27 · Spring 1 · Lançamento 3");
  });

  it("destino vazio (Task 16E): sem lançamento = 'Sem lançamento'; sem subcoleção = 'Sem subcoleção' (nunca um espaço vazio nem 'null')", async () => {
    m.tabelas = { mural_pedidos_troca: [
      linha({ id: "p1", para_subcolecao_id: "s2", para_subcolecao_nome: "Fall 2", para_semana: null }),                                   // a subcoleção, sem lançamento
      linha({ id: "p2", modelo_id: "k2", para_subcolecao_id: null, para_subcolecao_nome: null, para_semana: "", modelos: peca({ id: "k2", ref: "VC9" }) }),   // a coleção, sem subcoleção e sem lançamento
      linha({ id: "p3", modelo_id: "k3", para_colecao_id: "c2", para_colecao_nome: "SPRING 27", para_subcolecao_id: null, para_subcolecao_nome: null, para_semana: null, modelos: peca({ id: "k3", ref: "VC8" }) }),
    ] };
    await abrirAba();
    const para = (id: string) => cartao(id)!.querySelector("[data-mural-pedido-para]")!.textContent;
    expect(para("p1")).toBe("Fall 2 · Sem lançamento");
    expect(para("p2")).toBe("Sem subcoleção · Sem lançamento");
    expect(para("p3")).toBe("SPRING 27 · Sem subcoleção · Sem lançamento");
    for (const id of ["p1", "p2", "p3"]) expect(cartao(id)!.textContent, id).not.toMatch(/null|undefined/);
  });

  it("foto, REF, nome, versão, quem pediu, quando (hora local) e o motivo", async () => {
    await abrirAba();
    const t = cartao("p1")!.textContent!;
    expect(t).toContain("VC1402");
    expect(t).toContain("Vestido Royal");
    expect(t).toContain("v2");
    expect(t).toContain("Pedido por Carla");
    expect(t).toContain(`em ${emHoraLocal("2026-12-21T08:40:00-03:00")}`);
    expect(t).toContain("Motivo: O tule estampado chega só no fim de janeiro.");
  });

  it("pedido sem motivo mostra 'sem motivo'", async () => {
    m.tabelas = { mural_pedidos_troca: [linha({ motivo: null })] };
    await abrirAba();
    expect(cartao("p1")!.textContent).toContain("Motivo: sem motivo");
    m.tabelas = { mural_pedidos_troca: [linha({ motivo: "   " })] };
    await act(async () => { await qc.invalidateQueries({ queryKey: ["mural-pedidos"] }); });
    await tick();
    expect(cartao("p1")!.textContent).toContain("Motivo: sem motivo");
  });

  it("a REF vem de ref_auto quando o card não tem REF própria, e 'sem REF' quando não tem nenhuma", async () => {
    m.tabelas = { mural_pedidos_troca: [
      linha({ id: "p1", modelos: peca({ ref: "  ", ref_auto: "A-77" }) }),
      linha({ id: "p2", modelo_id: "k2", modelos: peca({ id: "k2", ref: null, ref_auto: null }) }),
    ] };
    await abrirAba();
    expect(cartao("p1")!.textContent).toContain("A-77");
    expect(cartao("p2")!.textContent).toContain("sem REF");
  });

  it("pedido cuja peça não veio no embed continua na lista (quem decide não pode perder o pedido) e diz que a peça não está disponível", async () => {
    m.tabelas = { mural_pedidos_troca: [linha({ modelos: null })] };
    await abrirAba();
    expect(cartao("p1")).not.toBeNull();
    expect(cartao("p1")!.textContent).toContain("Peça indisponível");
    expect(botaoDe("p1", "Aprovar a troca")).not.toBeNull();
  });

  it("a foto é a da HIERARQUIA (foto do modelo antes do croqui), nunca escolhida na tela", async () => {
    await abrirAba();
    await esperar(() => cartao("p1")!.querySelector("img") !== null);
    expect(cartao("p1")!.querySelector("img")!.getAttribute("src")).toBe("https://assinada/modelos/loja/modelo.jpg");
    // sem foto do modelo, o croqui
    m.tabelas = { mural_pedidos_troca: [linha({ modelos: peca({ fotos_modelo: null }) })] };
    await act(async () => { await qc.invalidateQueries({ queryKey: ["mural-pedidos"] }); });
    await esperar(() => cartao("p1")!.querySelector("img")?.getAttribute("src") === "https://assinada/modelos/loja/croqui.jpg");
  });
});

// ───────────────────────── as 3 listas ─────────────────────────
describe("Mural › Aprovações — Esperando / Aprovados / Recusados", () => {
  beforeEach(() => {
    m.tabelas = { mural_pedidos_troca: [linha({ id: "p1" }), linha({ id: "p2", modelo_id: "k2", modelos: peca({ id: "k2" }) }), aprovado(), recusado()] };
  });

  it("a aba abre em Esperando e a leitura é da loja inteira: mural_pedidos_troca, status = pendente, do mais novo ao mais antigo, com o embed da peça", async () => {
    await abrirAba();
    expect(cartoes().map((c) => c.dataset.muralPedido)).toEqual(["p1", "p2"]);
    expect(chip("Esperando (2)")!.getAttribute("aria-pressed")).toBe("true");
    const c = m.consultas.find((q) => q.filtros.some(([k, v]) => k === "status" && v === "pendente"))!;
    expect(c.tabela).toBe("mural_pedidos_troca");
    expect(c.filtros).toEqual([["status", "pendente"]]);   // nenhum filtro de coleção: a aba lista TODOS os pedidos da loja
    expect(c.ordens).toEqual([["pedido_em", false], ["id", true]]);   // pedido_em desc + desempate estável para a paginação
    expect(c.select).toContain("modelos(id, nome, ref, ref_auto, versao, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia)");
    expect(c.select).toContain("de_colecao_id");
    expect(c.select).toContain("visto_em, visto_por_nome");   // Task 16C: a aba diz se quem pediu já confirmou o resultado
  });

  it("Aprovados mostra quem aprovou e quando, e que a peça já está no novo lançamento; sem botões", async () => {
    await abrirAba();
    act(() => { chip("Aprovados")!.click(); });
    await esperar(() => cartao("p3") !== null);
    expect(cartoes().map((c) => c.dataset.muralPedido)).toEqual(["p3"]);
    expect(m.consultas.some((q) => q.filtros.some(([k, v]) => k === "status" && v === "aprovado"))).toBe(true);
    const t = cartao("p3")!.textContent!;
    expect(t).toContain(`Aprovado por Ana (Estilo) em ${emHoraLocal("2026-12-18T14:30:00-03:00")} — a peça já está no novo lançamento.`);
    expect(container!.querySelectorAll("article button")).toHaveLength(0);
  });

  it("Recusados mostra quem recusou, o motivo da recusa e que a peça ficou onde estava", async () => {
    await abrirAba();
    act(() => { chip("Recusados")!.click(); });
    await esperar(() => cartao("p4") !== null);
    const t = cartao("p4")!.textContent!;
    expect(t).toContain(`Recusado por Diego (PCP) em ${emHoraLocal("2026-12-19T09:00:00-03:00")} — a peça ficou onde estava.`);
    expect(t).toContain("Motivo da recusa: O fornecedor não entrega a tempo.");
  });

  it("o contador só aparece no Esperando, e só com a lista lida (nunca '(0)' sem dado)", async () => {
    m.segurar = true;
    aba();
    await tick();
    expect(chip("Esperando")).not.toBeNull();
    expect(container!.textContent).not.toContain("Esperando (");
    m.segurar = false;
    await act(async () => { m.liberar?.(); });
    await esperar(() => chip("Esperando (2)") !== null);
    expect(chip("Aprovados")).not.toBeNull();   // sem número: a lista de quem já foi decidido só carrega quando se abre
  });

  it("lista vazia de verdade (carregou e não há pedido) diz 'Nenhum pedido nesta aba.'", async () => {
    m.tabelas = { mural_pedidos_troca: [] };
    await abrirAba();
    expect(container!.textContent).toContain("Nenhum pedido nesta aba.");
    expect(chip("Esperando (0)")).not.toBeNull();
  });
});

// ───────────────────────── carga ─────────────────────────
describe("Mural › Aprovações — o resultado foi confirmado por quem pediu? (Task 16C)", () => {
  beforeEach(() => {
    m.tabelas = {
      mural_pedidos_troca: [
        linha({ id: "p1" }),
        aprovado({ id: "p3" }),
        aprovado({ id: "p5", modelo_id: "k5", visto_em: "2026-12-19T10:15:00-03:00", visto_por_nome: "Carla", modelos: peca({ id: "k5", nome: "Saia Mar", ref: "VC1888" }) }),
        recusado({ id: "p4" }),
        recusado({ id: "p6", modelo_id: "k6", visto_em: "2026-12-20T16:45:00-03:00", visto_por_nome: "Carla", modelos: peca({ id: "k6", nome: "Short Sol", ref: "VC1999" }) }),
        recusado({ id: "p7", modelo_id: "k7", visto_em: "2026-12-20T17:00:00-03:00", visto_por_nome: null, modelos: peca({ id: "k7", nome: "Calça Pó", ref: "VC2000" }) }),
      ],
    };
  });
  const confirmacaoDe = (id: string) => cartao(id)!.querySelector<HTMLElement>("[data-mural-pedido-confirmacao]");

  it("Aprovados: 'Aguardando quem pediu confirmar' sem visto_em; 'Confirmado por <nome>' com ele", async () => {
    await abrirAba();
    act(() => { chip("Aprovados")!.click(); });
    await esperar(() => cartao("p3") !== null);
    expect(confirmacaoDe("p3")!.textContent).toBe("Aguardando quem pediu confirmar");
    expect(confirmacaoDe("p3")!.getAttribute("data-mural-pedido-confirmacao")).toBe("aguardando");
    expect(confirmacaoDe("p5")!.textContent).toBe(`Confirmado por Carla em ${emHoraLocal("2026-12-19T10:15:00-03:00")}`);
    expect(confirmacaoDe("p5")!.getAttribute("data-mural-pedido-confirmacao")).toBe("confirmado");
  });

  it("Recusados: idem, e a data de confirmação decide (confirmado por pedido novo da peça, sem nome, não vira 'Aguardando')", async () => {
    await abrirAba();
    act(() => { chip("Recusados")!.click(); });
    await esperar(() => cartao("p4") !== null);
    expect(confirmacaoDe("p4")!.textContent).toBe("Aguardando quem pediu confirmar");
    expect(confirmacaoDe("p6")!.textContent).toBe(`Confirmado por Carla em ${emHoraLocal("2026-12-20T16:45:00-03:00")}`);
    expect(confirmacaoDe("p7")!.textContent).toBe(`Confirmado em ${emHoraLocal("2026-12-20T17:00:00-03:00")}`);
    expect(confirmacaoDe("p7")!.getAttribute("data-mural-pedido-confirmacao")).toBe("confirmado");
    expect(cartao("p4")!.textContent).toContain("Motivo da recusa: O fornecedor não entrega a tempo.");   // o motivo segue à mostra
  });

  it("cada cartão decidido tem UMA só linha de confirmação, depois das linhas do resultado (a linha não se repete por ramo)", async () => {
    await abrirAba();
    act(() => { chip("Aprovados")!.click(); });
    await esperar(() => cartao("p3") !== null);
    for (const id of ["p3", "p5"]) expect(cartao(id)!.querySelectorAll("[data-mural-pedido-confirmacao]"), id).toHaveLength(1);
    act(() => { chip("Recusados")!.click(); });
    await esperar(() => cartao("p4") !== null);
    for (const id of ["p4", "p6", "p7"]) expect(cartao(id)!.querySelectorAll("[data-mural-pedido-confirmacao]"), id).toHaveLength(1);
    const textos = Array.from(cartao("p4")!.querySelectorAll("p")).map((p) => p.textContent ?? "");   // a confirmação vem por último, depois do motivo da recusa
    expect(textos.at(-1)).toBe("Aguardando quem pediu confirmar");
    expect(textos.findIndex((t) => t.startsWith("Motivo da recusa"))).toBe(textos.length - 2);
  });

  it("Esperando não tem linha de confirmação (pendente não tem resultado)", async () => {
    await abrirAba();
    expect(cartao("p1")).not.toBeNull();
    expect(confirmacaoDe("p1")).toBeNull();
    expect(cartao("p1")!.textContent).not.toContain("confirm");
  });
});

describe("Mural › Aprovações — a cor do estado na seta e na etiqueta 'para' (Task 16C)", () => {
  beforeEach(() => {
    m.tabelas = { mural_pedidos_troca: [linha({ id: "p1" }), aprovado({ id: "p3" }), recusado({ id: "p4" })] };
  });
  const cores = (id: string) => {
    const seta = cartao(id)!.querySelector<SVGElement>('svg[aria-label="para"]')!;
    const para = cartao(id)!.querySelector<HTMLElement>("[data-mural-pedido-para]")!;
    return { seta: (seta as unknown as HTMLElement).style.color, fundo: para.style.backgroundColor, texto: para.style.color, classe: `${seta.getAttribute("class") ?? ""} ${para.className}` };
  };

  it("Esperando = amarelo, Aprovados = verde, Recusados = vermelho (tons semânticos do tema, texto legível); nada fica vermelho em todos", async () => {
    await abrirAba();
    expect(cores("p1")).toMatchObject({ seta: "var(--tone-warning-fg)", fundo: "var(--tone-warning-bg)", texto: "var(--tone-warning-fg)" });
    act(() => { chip("Aprovados")!.click(); });
    await esperar(() => cartao("p3") !== null);
    expect(cores("p3")).toMatchObject({ seta: "var(--tone-success-fg)", fundo: "var(--tone-success-bg)", texto: "var(--tone-success-fg)" });
    act(() => { chip("Recusados")!.click(); });
    await esperar(() => cartao("p4") !== null);
    expect(cores("p4")).toMatchObject({ seta: "var(--tone-danger-fg)", fundo: "var(--tone-danger-bg)", texto: "var(--tone-danger-fg)" });
  });

  it("a seta e a etiqueta não carregam mais o vermelho fixo (destructive) em todos os pedidos", async () => {
    await abrirAba();
    expect(cores("p1").classe).not.toContain("destructive");
    act(() => { chip("Aprovados")!.click(); });
    await esperar(() => cartao("p3") !== null);
    expect(cores("p3").classe).not.toContain("destructive");
  });
});

describe("Mural › Aprovações — a recusa do servidor ao APROVAR é lida por quem aprova (Task 16C)", () => {
  const CASOS: Array<[string, string]> = [
    ["mural_troca_lacrado", "A peça foi lacrada depois do pedido. Recuse o pedido ou peça para reabrirem o lacrado."],
    ["mural_troca_lancado", "A peça já foi lançada. Recuse o pedido."],
    ["mural_troca_integracao", "A peça foi enviada à Integração depois do pedido. Recuse o pedido ou desfaça o envio."],
    ["mural_troca_card_mudou", "O card mudou de lugar depois do pedido. Recuse este pedido."],
    ["mural_troca_destino_invalido", "O lançamento de destino não existe mais. Recuse este pedido."],
  ];

  it("cada um dos 5 códigos mostra a saída de quem aprova (recusar o pedido…), e o botão volta a valer", async () => {
    await abrirAba();
    for (const [codigo, texto] of CASOS) {
      m.toast.error.mockReset();
      m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: codigo } });
      act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
      await act(async () => { porTexto(confirmacao()!, "button", "Aprovar a troca")!.click(); });
      await tick();
      expect(m.toast.error, codigo).toHaveBeenCalledWith(texto);
      expect(botaoDe("p1", "Aprovar a troca")!.disabled, codigo).toBe(false);
    }
  });

  it("os outros erros ao aprovar seguem como antes (o pedido que sumiu, o já decidido)", async () => {
    await abrirAba();
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_ja_decidida" } });
    act(() => { botaoDe("p1", "Aprovar a troca")!.click(); });
    await act(async () => { porTexto(confirmacao()!, "button", "Aprovar a troca")!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Este pedido já foi decidido ou cancelado. Atualize o Mural.");
  });

  it("ao RECUSAR o texto é o de sempre (a recusa do servidor ao recusar nunca é 'peça lacrada')", async () => {
    await abrirAba();
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "mural_troca_ja_decidida" } });
    act(() => { botaoDe("p1", "Recusar")!.click(); });
    digitar(dialogo()!.querySelector("textarea")!, "sem prazo");
    await act(async () => { porTexto(dialogo()!, "button", "Recusar pedido")!.click(); });
    await tick();
    expect(m.toast.error).toHaveBeenCalledWith("Este pedido já foi decidido ou cancelado. Atualize o Mural.");
  });
});

describe("Mural › Aprovações — carga sem enganar", () => {
  it("carregando NÃO mostra 'Nenhum pedido' (nem 'Tentar de novo')", async () => {
    m.segurar = true;
    aba();
    await tick();
    expect(container!.textContent).toContain("Carregando os pedidos…");
    expect(container!.textContent).not.toContain("Nenhum pedido");
    expect(porTexto(container!, "button", "Tentar de novo")).toBeNull();
    await act(async () => { m.segurar = false; m.liberar?.(); });
    await esperar(() => cartao("p1") !== null);
  });

  it("erro de carga mostra Tentar de novo, nao Nenhum pedido; e tentar de novo traz a lista", async () => {
    m.falhas = 2;   // a leitura e o retry falham
    aba();
    await esperar(() => porTexto(container!, "button", "Tentar de novo") !== null);
    expect(container!.querySelector("[role='alert']")!.textContent).toContain("Não foi possível carregar os pedidos");
    expect(container!.textContent).not.toContain("Nenhum pedido");
    expect(cartoes()).toHaveLength(0);
    act(() => { porTexto(container!, "button", "Tentar de novo")!.click(); });
    await esperar(() => cartao("p1") !== null);
    expect(container!.textContent).not.toContain("Não foi possível carregar os pedidos");
  });

  it("linha torta do banco (sem modelo_id) é erro de carga com Tentar de novo — nunca uma lista calada", async () => {
    m.tabelas = { mural_pedidos_troca: [linha({ modelo_id: null })] };
    aba();
    await esperar(() => porTexto(container!, "button", "Tentar de novo") !== null);
    expect(container!.textContent).not.toContain("Nenhum pedido");
    expect(cartoes()).toHaveLength(0);
  });
});

// ───────────────────────── a página ─────────────────────────
describe("Mural › Aprovações — dentro do MuralPage", () => {
  const pagina = (a: "quadro" | "aprovacoes") => montar(createElement(ReadOnlyScope, { value: false }, createElement(MuralPage, { aba: a, onAba: () => {} })));
  const gatilho = () => Array.from(container!.querySelectorAll<HTMLElement>('[role="tab"]')).find((t) => (t.textContent ?? "").startsWith("Aprovações"))!;

  it("a aba Aprovações mostra a lista (não mais 'Em construção')", async () => {
    pagina("aprovacoes");
    await esperar(() => cartao("p1") !== null);
    expect(container!.textContent).not.toContain("Em construção");
  });

  it("o contador de pendentes aparece no nome da aba; sem pendente, só 'Aprovações'", async () => {
    m.tabelas = { mural_pedidos_troca: [linha({ id: "p1" }), linha({ id: "p2", modelo_id: "k2", modelos: peca({ id: "k2" }) })] };
    pagina("aprovacoes");
    await esperar(() => gatilho().textContent === "Aprovações (2)");
    act(() => { root?.unmount(); }); container!.remove(); document.body.textContent = "";
    m.tabelas = { mural_pedidos_troca: [] };
    pagina("aprovacoes");
    await tick();
    expect(gatilho().textContent).toBe("Aprovações");
  });

  it("sem dado (carregando ou com erro) o nome da aba não ganha número", async () => {
    m.falhas = 4;
    pagina("aprovacoes");
    await tick(); await tick();
    expect(gatilho().textContent).toBe("Aprovações");
  });
});
