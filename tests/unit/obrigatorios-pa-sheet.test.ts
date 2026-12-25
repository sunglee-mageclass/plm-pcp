// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II, turno 2-PA) — o Salvar em LOTE do `ProdutoAcabadoSheet` com a prévia e a recusa do banco.
//   1. A prévia bloqueia o produto com campo exigido vazio: ele NÃO é enviado, fica "editado" e o aviso diz o produto e os campos; os demais gravam; "Produtos salvos." só se algum gravou.
//   2. A recusa do BANCO (P0001 obrigatorios_faltando) mostra o mesmo aviso, sem toast de erro genérico nem de conflito (P0409).
//   3. Config ainda não pronta = nada é bloqueado (o banco decide). O aviso some ao desfazer a edição.
//   4. Depois do Salvar de um card a leitura das condições é refeita; enquanto ela não chega a prévia deste card NÃO decide (sem bloqueio falso).
// RENDER real (react-dom/client + happy-dom) com o supabase mockado — a lógica sob teste é 100% código de produção.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const navegarMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));
const integ = vi.hoisted(() => ({ mapa: {} as Record<string, any> }));
const obrig = vi.hoisted(() => ({ estado: { cfg: null as any, pronto: true, erro: false } }));
/** As condições dos cards (`avaliar_condicoes_kanban`): o teste muda o que o "servidor" devolve; `espera` segura a resposta (leitura que ainda não chegou). */
const cond = vi.hoisted(() => ({ mapa: {} as Record<string, Record<string, boolean>>, espera: null as null | Promise<void>, chamadas: 0 }));

vi.mock("@/integrations/supabase/client", () => {
  const unico = (t: string) => { const v = dados.tabelas[t]; return Array.isArray(v) ? (v[0] ?? null) : (v ?? null); };
  const builder = (tabela: string) => {
    const b: any = new Proxy({}, {
      get(_, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve({ data: dados.tabelas[tabela] ?? [], error: null }).then(res, rej);
        if (prop === "maybeSingle" || prop === "single") return () => Promise.resolve({ data: unico(tabela), error: null });
        return () => b;
      },
    });
    return b;
  };
  return { supabase: { rpc: rpcMock, from: builder, channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }), removeChannel: () => {} } };
});
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return { ...actual, useNavigate: () => navegarMock };
});
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ canView: () => true, canEdit: () => true, user: { id: "u1" }, session: null, loading: false }),
}));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("@/hooks/useMaoObraModelo", () => ({
  useMaoObraModelo: () => ({ linhas: [], catsServico: [], setLinhas: () => {}, aprovar: { mutate: () => {}, isPending: false }, linhasPersistidas: [], dirty: false, total: 0, salvar: { mutate: () => {}, isPending: false } }),
}));
vi.mock("@/hooks/useIntegracaoEstado", () => ({
  useIntegracaoEstado: (modeloId: string | null) => (modeloId ? integ.mapa[modeloId] ?? null : null),
  useIntegracaoEstados: () => integ.mapa,
}));
vi.mock("@/lib/integracao/trava", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/integracao/trava")>();
  return { ...actual, estadoIntegracaoFresco: async () => integ.mapa };
});
vi.mock("@/hooks/useObrigConfig", () => ({ useObrigConfig: () => obrig.estado }));
vi.mock("@/hooks/useActiveTenantId", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useActiveTenantId")>();
  return { ...actual, useActiveTenantId: () => "t1" }; // só o id da loja do Sheet (config do kanban + obrigatórios); o resto do hook segue o de verdade
});
vi.mock("@/hooks/useColabRegistro", () => ({ useColabRegistro: () => ({ presentes: [] }) }));
vi.mock("@/hooks/useAgrupamentoState", () => ({ useAgrupamentoState: () => ({ isOn: () => false, set: () => {} }) }));
vi.mock("@/components/otb/orcamento", () => ({ useOrcamento: () => ({ subcolecao: () => null }) }));
vi.mock("@/components/shared/UnsavedChangesGuard", () => ({
  useUnsavedGuard: () => ({ requestClose: () => {}, requestAction: (fn: () => void) => fn(), confirm: null }),
  UnsavedChangesGuard: () => null,
}));
vi.mock("@/components/shared/ColabBanner", () => ({ ColabBanner: () => null }));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));
vi.mock("@/components/planejamento/PlanejamentoDetail", () => ({ PlanejamentoDetail: () => null }));
vi.mock("@/components/plan-tecido/EditarMixDialog", () => ({ EditarMixDialog: () => null }));

const { ProdutoAcabadoSheet } = await import("@/components/produto-acabado/ProdutoAcabadoSheet");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
const { lerObrigConfig } = await import("@/lib/obrigatorios/regra");

// ── utilitários ──
let root: Root | null = null;
let host: HTMLElement | null = null;
async function montar(el: ReturnType<typeof createElement>) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
}
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const botaoExato = (txt: string) =>
  Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === txt) as HTMLButtonElement | undefined;
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
};
const digitar = async (el: HTMLInputElement, valor: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, valor);
    el.setSelectionRange(valor.length, valor.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const chamadas = (nome: string) => rpcMock.mock.calls.filter((c) => c[0] === nome);
const avisos = () => Array.from(document.querySelectorAll('[data-testid="aviso-obrigatorios"]')).map((e) => e.textContent ?? "");

beforeEach(() => {
  rpcMock.mockReset();
  navegarMock.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
  dados.tabelas = {};
  integ.mapa = {};
  cond.mapa = {}; cond.espera = null; cond.chamadas = 0;
  // a loja exige o Fornecedor na coluna "c" do fluxo do comprado
  obrig.estado = { cfg: lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: { fornecedor_definido: "c" } } }, ["fornecedor_definido"]), pronto: true, erro: false };
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null;
  host?.remove();
  host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// ── fixtures: produtos COM card em revenda, na coluna "c" do kanban, enviados e não lançados ──
const modeloEmbed = {
  preco_venda: null, preco_atacado: null, linha_id: null, fotos_modelo: [], desenho_tecnico_url: null, croqui_url: null, tamanho_tipo: "letra", modelo_skus: [{ count: 0 }],
  origem: "revenda", status_desenvolvimento: "c", status_planejamento: null, ordem_criacao_enviada: true, lancado: false,
};
const rowPA = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
  id, rev: 1, nome, ref: `REF-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, colecao_id: "col1", subcolecao: "Resort", semana: null,
  empresa_id: null, representante_id: null, ref_fornecedor: "", composicao: null, grade_proporcao: { P: 1, M: 1 },
  qtd_total: 10, valor_unitario: 20, desconto_pct: 0, insumos_total: 0, markup_atacado: null, markup_varejo: null,
  preco_atacado_fixo: null, preco_varejo_fixo: null, modelo_id: `m-${id}`, mix_id: null, foto_url: null, tamanho_tipo: "letra",
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }], modelo: modeloEmbed, oc_item: [], ...over,
});
function banco(produtos: any[]) {
  const FLUXO = ["a", "b", "c", "d", "e"].map((k) => ({ key: k, label: k }));
  dados.tabelas = {
    colecoes: { id: "col1", nome: "Verão 2027" },
    colecao_subcolecoes: [{ id: "s1", nome: "Resort", ordem: 1 }],
    produtos_acabados: produtos,
    grupos_produto: [{ id: "g1", nome: "Feminino" }],
    categorias_produto: [{ id: "c1", nome: "Blusa", grupo_id: "g1" }],
    cores: [{ id: "azul", nome: "Azul" }],
    empresas: [{ id: "f1", nome_fantasia: "Bella Malhas", representantes: [] }],
    ocs_p_acabado: [],
    tenant_config: { kanban_automatico: false, status_kanban: FLUXO, kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {} },
  };
  rpcMock.mockImplementation(async (nome: string, args: any) => {
    if (nome === "get_user_tenant_id") return { data: "t1", error: null };
    if (nome === "avaliar_condicoes_kanban") {
      cond.chamadas += 1;
      const ids: string[] = args._ids ?? [];
      const espera = cond.espera;
      if (espera) await espera;
      return { data: Object.fromEntries(ids.map((i) => [i, cond.mapa[i] ?? {}])), error: null };
    }
    if (nome === "salvar_produto_acabado" || nome === "salvar_precos_fixo_produto_acabado") {
      const id = args._id ?? args._produto_id;
      dados.tabelas.produtos_acabados = dados.tabelas.produtos_acabados.map((r: any) => (r.id === id ? { ...r, rev: r.rev + 1 } : r));
      return { data: nome === "salvar_produto_acabado" ? id : null, error: null };
    }
    return { data: null, error: null };
  });
}
async function abrir(...ids: string[]) {
  await montar(createElement(ProdutoAcabadoSheet, { colecaoId: "col1", subInicial: "s1", onClose: () => {} }));
  await tick(40);
  for (const id of ids) {
    await clicar(document.querySelector(`#produto-card-${id} [role="button"][aria-expanded]`));
    await tick(250); // o clique simples do cabeçalho é atrasado (~220 ms, `onClickSemSelecao`)
  }
}
const refForn = (id: string) => document.querySelector(`input[data-colab-path="card:${id}:ref-forn"]`) as HTMLInputElement;
const salvar = async () => { await clicar(botaoExato("Salvar")); await tick(60); };

describe("Produto Acabado — Salvar em lote com campo obrigatório vazio (prévia)", () => {
  it("o produto com o Fornecedor exigido vazio NÃO é enviado e ganha o aviso; o outro grava; sai 'N não foram salvos' e também 'Produtos salvos.'", async () => {
    banco([rowPA("a", "Vestido"), rowPA("b", "Blusa", { empresa_id: "f1" })]);
    cond.mapa = { "m-a": { fornecedor_definido: false }, "m-b": { fornecedor_definido: true } };
    await abrir("a", "b");
    await digitar(refForn("a"), "X-1");
    await digitar(refForn("b"), "X-2");
    await salvar();
    expect(chamadas("salvar_produto_acabado").map((c) => c[1]._id)).toEqual(["b"]);
    expect(toastMock.warning).toHaveBeenCalledWith("1 produto(s) não foram salvos: faltam campos obrigatórios (veja o aviso).");
    expect(toastMock.success).toHaveBeenCalledWith("Produtos salvos.");
    expect(toastMock.error).not.toHaveBeenCalled();
    const a = avisos();
    expect(a).toHaveLength(1);
    expect(a[0]).toContain('"Vestido"');
    expect(a[0]).toContain("Fornecedor");
    expect(botaoExato("Salvar")).toBeTruthy(); // o Vestido segue "editado"
  });

  it("só havia o produto bloqueado: nada é enviado e NÃO aparece 'Produtos salvos.'", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": { fornecedor_definido: false } };
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(0);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith("1 produto(s) não foram salvos: faltam campos obrigatórios (veja o aviso).");
    expect(avisos()).toHaveLength(1);
  });

  it("o aviso some quando a pessoa desfaz a edição (a conta ao vivo da prévia dá `[]`) e o Salvar volta a 'Salvo'", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": { fornecedor_definido: false } };
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(avisos()).toHaveLength(1);
    await digitar(refForn("a"), "");
    expect(avisos()).toHaveLength(0);
    expect(botaoExato("Salvo")).toBeTruthy();
  });

  it("config da loja ainda NÃO pronta (ou com erro de leitura): a prévia não decide e o produto vai ao banco", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": { fornecedor_definido: false } };
    obrig.estado = { ...obrig.estado, pronto: false };
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
    expect(toastMock.success).toHaveBeenCalledWith("Produtos salvos.");
  });

  it("a loja não exige nada nesta coluna: salva normal", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": { fornecedor_definido: false } };
    obrig.estado = { cfg: lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: {} } }, []), pronto: true, erro: false };
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
  });
});

describe("Produto Acabado — recusa do BANCO por campo obrigatório", () => {
  const recusar = (msg = "obrigatorios_faltando: m-a=ncm_preenchido,fornecedor_definido") => {
    const impl = rpcMock.getMockImplementation()!;
    rpcMock.mockImplementation(async (nome: string, args: any) => (nome === "salvar_produto_acabado" ? { data: null, error: { code: "P0001", message: msg } } : impl(nome, args)));
  };

  it("mostra o aviso (campos do card no Sheet e fora dele), SEM toast de erro genérico e SEM o caminho de conflito (P0409)", async () => {
    banco([rowPA("a", "Vestido", { empresa_id: "f1" })]);
    cond.mapa = { "m-a": { fornecedor_definido: true } }; // a prévia deixa passar (o Fornecedor está cumprido): quem recusa é o banco
    recusar();
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith("1 produto(s) não foram salvos: faltam campos obrigatórios (veja o aviso).");
    expect(toastMock.warning).not.toHaveBeenCalledWith(expect.stringContaining("Alguém salvou"));
    const a = avisos();
    expect(a.join(" ")).toContain("NCM");
    expect(a.join(" ")).toContain("no card do produto");
    expect(a.join(" ")).toContain("Fornecedor");
    expect(botaoExato("Salvar")).toBeTruthy(); // segue "editado": o rascunho está intacto
  });

  it("o aviso do banco some quando a pessoa MUDA o rascunho (pode tentar de novo)", async () => {
    banco([rowPA("a", "Vestido", { empresa_id: "f1" })]);
    cond.mapa = { "m-a": { fornecedor_definido: true } };
    recusar();
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(avisos().length).toBeGreaterThan(0);
    await digitar(refForn("a"), "X-2");
    expect(avisos()).toHaveLength(0);
  });

  it("outro P0001 (que não é de obrigatório) segue o caminho de erro de sempre", async () => {
    banco([rowPA("a", "Vestido", { empresa_id: "f1" })]);
    cond.mapa = { "m-a": { fornecedor_definido: true } };
    recusar("card_reprovado_pcp: x");
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(avisos()).toHaveLength(0);
    expect(toastMock.error).toHaveBeenCalled();
  });
});

describe("Produto Acabado — a leitura das condições do card depois do próprio Salvar", () => {
  it("o Salvar refaz a leitura; enquanto a nova não chega a prévia deste card NÃO decide (sem bloqueio falso) e, quando chega, volta a decidir", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": { fornecedor_definido: false } };
    obrig.estado = { ...obrig.estado, pronto: false }; // o 1º Salvar passa (config ainda não lida): o banco decide
    await abrir("a");
    const lidasAntes = cond.chamadas;
    let soltar!: () => void;
    cond.espera = new Promise<void>((r) => { soltar = r; }); // a leitura refeita depois do Salvar demora a chegar
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(cond.chamadas).toBeGreaterThan(lidasAntes); // o Salvar mandou refazer a leitura das condições

    // com a config pronta, mas a leitura das condições ainda anterior ao Salvar: a prévia deste card não decide e o produto vai ao banco (nada de bloqueio falso)
    obrig.estado = { ...obrig.estado, pronto: true };
    await digitar(refForn("a"), "X-2");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(2);
    expect(avisos()).toHaveLength(0);

    // a leitura nova chega (o Fornecedor continua vazio): agora a prévia decide e bloqueia
    soltar();
    await tick(60);
    await digitar(refForn("a"), "X-3");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(2);
    expect(avisos().join(" ")).toContain("Fornecedor");
  });
});
