// @vitest-environment happy-dom
// Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II, turno 2-PA) — o Salvar em LOTE do `ProdutoAcabadoSheet` com a prévia e a recusa do banco.
//   1. A prévia bloqueia o produto com campo exigido vazio: ele NÃO é enviado, fica "editado" e o aviso diz o produto e os campos; os demais gravam; "Produtos salvos." só se algum gravou.
//   2. A recusa do BANCO (P0001 obrigatorios_faltando) mostra o mesmo aviso, sem toast de erro genérico nem de conflito (P0409).
//   3. Config ainda não pronta = nada é bloqueado (o banco decide). O aviso some ao desfazer a edição.
//   4. O mapa de condições da tela é só o PORTÃO: a conta decisiva lê o card AGORA (condição E posição, UMA ida para o lote) — mapa velho (Salvar anterior, merge de P0409, outra pessoa) nunca gera bloqueio falso;
//      leitura que falha, card fora do mapa ou config não pronta = a prévia não decide e o banco julga. O aviso guarda o que a prévia usou (não pisca) e tem teto de altura.
// RENDER real (react-dom/client + happy-dom) com o supabase mockado — a lógica sob teste é 100% código de produção.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const navegarMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
/** `falha`: a tabela cuja leitura volta com erro; `leituras`: as tabelas lidas (`from`), na ordem. */
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any>, falha: null as string | null, leituras: [] as string[] }));
const integ = vi.hoisted(() => ({ mapa: {} as Record<string, any> }));
const obrig = vi.hoisted(() => ({ estado: { cfg: null as any, pronto: true, erro: false } }));
/** As condições dos cards (`avaliar_condicoes_kanban`): o teste muda o que o "servidor" devolve; `espera` segura a resposta (leitura que ainda não chegou). */
/** `falha`: a leitura das condições volta com erro; `omitir`: ids que o avaliador não devolve (card fora da leitura). */
const cond = vi.hoisted(() => ({ mapa: {} as Record<string, Record<string, boolean>>, espera: null as null | Promise<void>, chamadas: 0, falha: false, omitir: new Set<string>() }));

vi.mock("@/integrations/supabase/client", () => {
  const unico = (t: string) => { const v = dados.tabelas[t]; return Array.isArray(v) ? (v[0] ?? null) : (v ?? null); };
  const builder = (tabela: string) => {
    const b: any = new Proxy({}, {
      get(_, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve(dados.falha === tabela ? { data: null, error: { code: "57014", message: "falha simulada" } } : { data: dados.tabelas[tabela] ?? [], error: null }).then(res, rej);
        if (prop === "maybeSingle" || prop === "single") return () => Promise.resolve({ data: unico(tabela), error: null });
        return () => b;
      },
    });
    return b;
  };
  return { supabase: { rpc: rpcMock, from: (t: string) => { dados.leituras.push(t); return builder(t); }, channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }), removeChannel: () => {} } };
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
  dados.tabelas = {}; dados.falha = null; dados.leituras = [];
  integ.mapa = {};
  cond.mapa = {}; cond.espera = null; cond.chamadas = 0; cond.falha = false; cond.omitir = new Set();
  aoSalvar = null;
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
/** Gancho do "servidor" ao receber `salvar_produto_acabado` (o teste muda o que o card tem naquele instante); devolve um erro para recusar a chamada. */
let aoSalvar: ((id: string, chamada: number) => { code: string; message: string } | void) | null = null;
/** As linhas de `modelos` (a posição do card AGORA), derivadas do embed dos produtos. */
const modelosDe = (produtos: any[]) => produtos.filter((p) => p.modelo_id).map((p) => ({
  id: p.modelo_id, status_desenvolvimento: p.modelo?.status_desenvolvimento ?? null, status_planejamento: p.modelo?.status_planejamento ?? null,
  ordem_criacao_enviada: p.modelo?.ordem_criacao_enviada === true, origem: p.modelo?.origem ?? null, lancado: p.modelo?.lancado === true,
}));
/** As leituras de condições feitas pelo Salvar: só as ANTERIORES ao `salvar_produto_acabado` (a invalidação do mapa depois do Salvar refaz a leitura da tela, que é outra coisa). */
const leiturasDoSalvar = (desde: number) => {
  const resto = rpcMock.mock.calls.slice(desde);
  const i = resto.findIndex((c) => c[0] === "salvar_produto_acabado");
  return (i < 0 ? resto : resto.slice(0, i)).filter((c) => c[0] === "avaliar_condicoes_kanban");
};
const leiturasDeModelos = () => dados.leituras.filter((t) => t === "modelos").length;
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
    modelos: modelosDe(produtos),
    tenant_config: { kanban_automatico: false, status_kanban: FLUXO, kanban_requisitos: {}, kanban_requisitos_excecoes: {}, revenda_kanban_colunas: [], revenda_kanban_requisitos: {} },
  };
  rpcMock.mockImplementation(async (nome: string, args: any) => {
    if (nome === "get_user_tenant_id") return { data: "t1", error: null };
    if (nome === "avaliar_condicoes_kanban") {
      cond.chamadas += 1;
      const ids: string[] = args._ids ?? [];
      const espera = cond.espera;
      if (espera) await espera;
      if (cond.falha) return { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
      return { data: Object.fromEntries(ids.filter((i) => !cond.omitir.has(i)).map((i) => [i, cond.mapa[i] ?? {}])), error: null };
    }
    if (nome === "salvar_produto_acabado" || nome === "salvar_precos_fixo_produto_acabado") {
      const id = args._id ?? args._produto_id;
      if (nome === "salvar_produto_acabado") {
        const erro = aoSalvar?.(id, chamadas("salvar_produto_acabado").length);
        if (erro) return { data: null, error: erro };
      }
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

describe("Produto Acabado — a leitura FRESCA do card no Salvar (o mapa da tela é só o portão)", () => {
  const COM = { fornecedor_definido: true };
  const SEM = { fornecedor_definido: false };

  it("ARMADILHA A: o mapa da tela está VELHO (Fornecedor falso) mas o card já tem fornecedor — a leitura fresca libera (a prévia nunca é mais apertada que o banco)", async () => {
    banco([rowPA("a", "Vestido", { empresa_id: "f1" })]);
    cond.mapa = { "m-a": SEM };
    await abrir("a"); // o mapa carregado diz "sem fornecedor"
    cond.mapa = { "m-a": COM }; // outra pessoa (ou o Salvar anterior) já preencheu: o banco agora diz que cumpre
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
  });

  it("I-1: Salvar → P0409 (outra pessoa preencheu o Fornecedor) → merge → salvar de novo, com o mapa da tela velho: NÃO recusa (as duas idas chegam ao servidor)", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": SEM };
    await abrir("a");
    cond.mapa = { "m-a": COM }; // o João salvou o Fornecedor; o mapa da tela da Maria segue velho
    aoSalvar = (id, n) => {
      if (n > 1) return;
      dados.tabelas.produtos_acabados = dados.tabelas.produtos_acabados.map((r: any) => (r.id === id ? { ...r, empresa_id: "f1", rev: r.rev + 1 } : r));
      return { code: "P0409", message: "rev_conflito" };
    };
    await digitar(refForn("a"), "X-1");
    await salvar();
    await salvar(); // o merge trouxe o Fornecedor do João para o rascunho
    expect(chamadas("salvar_produto_acabado")).toHaveLength(2);
    expect(avisos()).toHaveLength(0);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalledWith("Produtos salvos.");
  });

  it("a leitura fresca das condições FALHA: não decide no escuro — vai ao servidor", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": SEM };
    await abrir("a");
    cond.falha = true;
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
  });

  it("a leitura da POSIÇÃO (SELECT em modelos) FALHA: não decide — vai ao servidor", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": SEM };
    await abrir("a");
    dados.falha = "modelos";
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
  });

  it("o card some da leitura fresca (o avaliador não o devolve): não decide — vai ao servidor", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": SEM };
    await abrir("a");
    cond.omitir = new Set(["m-a"]);
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
  });

  it("CARD FORA DO MAPA (card ainda não enviado ao kanban): não lê nada e o banco decide", async () => {
    banco([rowPA("a", "Vestido", { modelo: { ...modeloEmbed, ordem_criacao_enviada: false } })]);
    cond.mapa = { "m-a": SEM };
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    const antes = rpcMock.mock.calls.length;
    const modelosAntes = leiturasDeModelos();
    await salvar();
    expect(leiturasDoSalvar(antes)).toEqual([]);
    expect(leiturasDeModelos()).toBe(modelosAntes);
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
  });

  it("LOTE = 1 chamada: 3 produtos editados com algo exigido leem as condições numa ida só (todos os ids) e a posição num SELECT só", async () => {
    banco([rowPA("a", "Vestido"), rowPA("b", "Blusa"), rowPA("c", "Saia", { empresa_id: "f1" })]);
    cond.mapa = { "m-a": SEM, "m-b": SEM, "m-c": COM };
    await abrir("a", "b", "c");
    await digitar(refForn("a"), "X-1");
    await digitar(refForn("b"), "X-2");
    await digitar(refForn("c"), "X-3");
    const antes = rpcMock.mock.calls.length;
    const modelosAntes = leiturasDeModelos();
    await salvar();
    const leituras = leiturasDoSalvar(antes);
    expect(leituras).toHaveLength(1);
    expect([...(leituras[0][1]._ids as string[])].sort()).toEqual(["m-a", "m-b", "m-c"]);
    expect(leiturasDeModelos() - modelosAntes).toBe(1);
    expect(chamadas("salvar_produto_acabado").map((c) => c[1]._id)).toEqual(["c"]);
    expect(avisos()).toHaveLength(2);
  });

  it("POSIÇÃO FRESCA: o embed diz coluna 'c' (exige o Fornecedor) mas o card AGORA está na 'b' (não exige): grava", async () => {
    banco([rowPA("a", "Vestido")]);
    cond.mapa = { "m-a": SEM };
    await abrir("a");
    dados.tabelas.modelos = [{ ...modelosDe([rowPA("a", "Vestido")])[0], status_desenvolvimento: "b" }]; // o card voltou uma coluna
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(1);
    expect(avisos()).toHaveLength(0);
  });

  it("POSIÇÃO FRESCA: o embed diz 'c' mas o card AGORA está na 'e', onde o NCM também é exigido: a conta usa a coluna NOVA e recusa", async () => {
    banco([rowPA("a", "Vestido", { empresa_id: "f1" })]);
    obrig.estado = { cfg: lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: { fornecedor_definido: "c", ncm_preenchido: "e" } } }, ["fornecedor_definido", "ncm_preenchido"]), pronto: true, erro: false };
    cond.mapa = { "m-a": { fornecedor_definido: true, ncm_preenchido: false } };
    await abrir("a");
    dados.tabelas.modelos = [{ ...modelosDe([rowPA("a", "Vestido")])[0], status_desenvolvimento: "e" }];
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(0);
    expect(avisos().join(" ")).toContain("NCM");
  });

  it("NCM exigido e vazio (campo que só se preenche no card do produto): a PRÉVIA decide e recusa, sem ir ao servidor", async () => {
    banco([rowPA("a", "Vestido", { empresa_id: "f1" })]);
    obrig.estado = { cfg: lerObrigConfig({ obrig_colunas: { proprio: {}, comprado: { ncm_preenchido: "c" } } }, ["ncm_preenchido"]), pronto: true, erro: false };
    cond.mapa = { "m-a": { ncm_preenchido: false } };
    await abrir("a");
    await digitar(refForn("a"), "X-1");
    await salvar();
    expect(chamadas("salvar_produto_acabado")).toHaveLength(0);
    expect(avisos().join(" ")).toMatch(/preencha no card do produto.*NCM/);
  });

  it("o aviso da prévia NÃO pisca quando o mapa da tela muda depois (guarda o que a conta usou): o Salvar de outro produto refaz o mapa e o aviso fica", async () => {
    banco([rowPA("a", "Vestido"), rowPA("b", "Blusa", { empresa_id: "f1" })]);
    cond.mapa = { "m-a": SEM, "m-b": COM };
    await abrir("a", "b");
    aoSalvar = () => { cond.mapa = { "m-a": COM, "m-b": COM }; }; // quando o servidor recebe o Salvar do B, o mapa refeito já diz que o A cumpre
    await digitar(refForn("a"), "X-1");
    await digitar(refForn("b"), "X-2");
    await salvar();
    await tick(60);
    expect(chamadas("salvar_produto_acabado").map((c) => c[1]._id)).toEqual(["b"]);
    const a = avisos();
    expect(a).toHaveLength(1);
    expect(a[0]).toContain("Fornecedor");
  });

  it("I-2: com vários produtos bloqueados os avisos ficam num contêiner com teto de altura e rolagem (o canvas não some)", async () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    banco(ids.map((i) => rowPA(i, `Produto ${i}`)));
    cond.mapa = Object.fromEntries(ids.map((i) => [`m-${i}`, SEM]));
    await abrir(...ids);
    for (const i of ids) await digitar(refForn(i), `X-${i}`);
    await salvar();
    const cont = document.querySelector('[data-testid="avisos-obrigatorios-produtos"]') as HTMLElement;
    expect(cont).toBeTruthy();
    expect(cont.className).toContain("max-h-32");
    expect(cont.className).toContain("overflow-y-auto");
    expect(cont.querySelectorAll('[data-testid="aviso-obrigatorios"]')).toHaveLength(6);
  }, 30000);
});
