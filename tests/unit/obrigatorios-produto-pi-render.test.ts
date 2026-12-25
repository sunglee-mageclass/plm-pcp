// @vitest-environment happy-dom
/**
 * Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II, turno 2-PI) — a PRÉVIA do Salvar no ProdutoImportadoSheet, em RENDER real (react-dom/client + happy-dom, supabase mockado).
 * A conta (`previaProduto`) é provada em obrigatorios-produto.test.ts; aqui, que a TELA a liga do jeito certo: o produto bloqueado não vai ao servidor (o resto do lote vai), o aviso diz o produto e os
 * campos, a recusa do BANCO vira o mesmo aviso (sem toast genérico), e NADA bloqueia no escuro (config/condições não prontas, leitura fresca falhou).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
/** `falha`: a tabela cuja leitura volta com erro (leitura que falha = a prévia não decide); `leituras`: as tabelas lidas (`from`), na ordem. */
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any>, falha: null as string | null, leituras: [] as string[] }));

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
  return { ...actual, useNavigate: () => vi.fn() };
});
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ canView: () => true, canEdit: () => true, user: { id: "u1" }, session: null, loading: false }),
}));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("@/hooks/useMaoObraModelo", () => ({
  useMaoObraModelo: () => ({ linhas: [], catsServico: [], setLinhas: () => {}, aprovar: { mutate: () => {}, isPending: false }, linhasPersistidas: [], dirty: false, total: 0, salvar: { mutate: () => {}, isPending: false } }),
}));
vi.mock("@/hooks/useIntegracaoEstado", () => ({ useIntegracaoEstado: () => null, useIntegracaoEstados: () => ({}) }));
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

const { ProdutoImportadoSheet } = await import("@/components/produto-importado/ProdutoImportadoSheet");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
import { ATRASO_CLIQUE_MS } from "@/lib/selecao-texto";

// ── utilitários ─────────────────────────────────────────────────────────────────────────────────────────────────────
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
const clicar = async (el: Element | null | undefined, init: MouseEventInit = {}) => {
  if (!el) throw new Error("elemento não encontrado");
  await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init })); });
};
const digitar = async (el: HTMLInputElement, valor: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const botaoSalvar = () => Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Salvar" || b.textContent?.trim() === "Salvo") as HTMLButtonElement;
const avisos = () => Array.from(document.querySelectorAll('[data-testid="aviso-obrigatorios"]')).map((n) => n.textContent ?? "");
const salvarCalls = () => rpcMock.mock.calls.filter((c) => c[0] === "salvar_produto_importado");
const avaliarCalls = () => rpcMock.mock.calls.filter((c) => c[0] === "avaliar_condicoes_kanban");
/** As leituras de condições feitas pelo Salvar: só as ANTERIORES ao `salvar_produto_importado` (a invalidação do mapa depois do Salvar refaz a leitura da tela, que é outra coisa). `desde` = `rpcMock.mock.calls.length` antes do clique. */
const leiturasDoSalvar = (desde: number) => {
  const resto = rpcMock.mock.calls.slice(desde);
  const i = resto.findIndex((c) => c[0] === "salvar_produto_importado");
  return (i < 0 ? resto : resto.slice(0, i)).filter((c) => c[0] === "avaliar_condicoes_kanban");
};
const leiturasDeModelos = () => dados.leituras.filter((t) => t === "modelos").length;

/** Abre o card (clique no cabeçalho, atrasado) e troca a Composição — uma edição "de outro campo", que o Salvar manda. */
async function editarComposicao(id: string, valor: string) {
  const wrapper = document.querySelector(`#produto-card-${id}`) as HTMLElement;
  const cab = wrapper.querySelector('[role="button"][aria-expanded]') as HTMLElement;
  if (cab.getAttribute("aria-expanded") !== "true") {
    await clicar(cab, { detail: 1 });
    await tick(ATRASO_CLIQUE_MS + 80);
  }
  let input = wrapper.querySelector(`input[data-colab-path="card:${id}:composicao"]`) as HTMLInputElement | null;
  if (!input) {
    // a seção "1 · Identificação" começa recolhida
    const sec = Array.from(wrapper.querySelectorAll('button, [role="button"]')).find((x) => (x.textContent ?? "").includes("Identificação"));
    await clicar(sec);
    await tick(ATRASO_CLIQUE_MS + 80);
    input = wrapper.querySelector(`input[data-colab-path="card:${id}:composicao"]`) as HTMLInputElement | null;
  }
  expect(input).toBeTruthy();
  await digitar(input!, valor);
}

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────
const FLUXO = ["a", "b", "c", "d", "e"];
/** `tenant_config` (um objeto só serve aos 2 selects: o do kanban `*` e o `obrig_colunas`): Fornecedor exigido a partir da coluna "c" no fluxo comprado. */
const lojaCfg = (colunas: Record<string, string>) => ({
  tenant_id: "t1", kanban_automatico: false, status_kanban: FLUXO.map((k) => ({ key: k, label: k })), kanban_requisitos: {}, kanban_requisitos_excecoes: {},
  revenda_kanban_colunas: [], revenda_kanban_requisitos: {}, obrig_colunas: { proprio: {}, comprado: colunas }, obrig_exige_envio: true,
});
const modeloEnviado = (over: Record<string, unknown> = {}) => ({
  preco_venda: null, tamanho_tipo: "letra", linha_id: null, modelo_skus: [{ count: 0 }], status_desenvolvimento: "c", status_planejamento: null,
  ordem_criacao_enviada: true, origem: "importado", lancado: false, lacrado: false, lacrado_em: null, lacrado_por_nome: null,
  fotos_modelo: [], croqui_url: null, desenho_tecnico_url: null, fotos_referencia: [], ...over,
});
const rowPI = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
  id, rev: 1, nome, ref: `IMP-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  categoria_tecido_id: null, material_aviamento_id: null, colecao_id: "col1", subcolecao: "Resort", semana: null,
  empresa_id: null, representante_id: null, ref_fornecedor: null, composicao: null, foto_url: null,
  data_pedido: null, data_prevista: null, data_entrega: null, grade_proporcao: { P: 1 }, qtd_total: 5,
  moeda_compra: "RMB", moeda_intermediaria: "USD", valor_unitario_m1: 9, cotacao_ref: 0.14, peso_kg: 0, transporte_m2: 0, desconto_pct: 0,
  cotacao_final: 5.5, markup_atacado: null, markup_varejo: null, preco_atacado_fixo: null, preco_varejo_fixo: null,
  modelo_id: null, mix_id: null, tamanho_tipo: "letra", modelo: null, oc_item: [],
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 5 }],
  etapas: [
    { ordem: 1, rotulo: "Sinal", base: "mercadoria", percentual: 30, data_vencimento: null, cotacao: 0.14 },
    { ordem: 2, rotulo: "Saldo", base: "mercadoria", percentual: 70, data_vencimento: null, cotacao: 0.14 },
    { ordem: 3, rotulo: "Frete", base: "frete", percentual: 100, data_vencimento: null, cotacao: 1 },
  ],
  ...over,
});
/** Produto COM card (enviado, coluna "c"). */
const comCard = (id: string, nome: string, over: Record<string, unknown> = {}) => rowPI(id, nome, { modelo_id: `m-${id}`, modelo: modeloEnviado(), ...over });

type Cenario = { produtos: any[]; colunas?: Record<string, string>; permitidos?: string[]; cond?: Record<string, Record<string, boolean>>; salvar?: (args: any) => any };
/** A posição do card AGORA (`modelos`): a que o servidor devolve na leitura fresca, derivada do embed do produto (o teste muda `dados.tabelas.modelos` para simular o card que andou). */
const modelosDe = (produtos: any[]) => produtos.filter((p) => p.modelo_id).map((p) => ({
  id: p.modelo_id, status_desenvolvimento: p.modelo?.status_desenvolvimento ?? null, status_planejamento: p.modelo?.status_planejamento ?? null,
  ordem_criacao_enviada: p.modelo?.ordem_criacao_enviada === true, origem: p.modelo?.origem ?? null, lancado: p.modelo?.lancado === true,
}));
let cond: Record<string, Record<string, boolean>> = {};
let avaliarFalha = false;
let salvarImpl: (args: any) => any = (a) => ({ data: a._id, error: null });
function banco(c: Cenario) {
  dados.tabelas = {
    colecoes: { id: "col1", nome: "Verão 2027" },
    colecao_subcolecoes: [{ id: "s1", nome: "Resort", ordem: 1 }],
    produtos_importados: c.produtos,
    grupos_produto: [{ id: "g1", nome: "Casacos" }],
    categorias_produto: [{ id: "c1", nome: "Jaqueta", grupo_id: "g1" }],
    cores: [{ id: "azul", nome: "Azul" }],
    empresas: [{ id: "f1", nome_fantasia: "Yiwu", representantes: [] }],
    ocs_importado: [],
    modelos: modelosDe(c.produtos),
    users: { tenant_id: "t1" },
    tenant_config: lojaCfg(c.colunas ?? { fornecedor_definido: "c" }),
    tenant_config_obrig_permitidos: { campos: c.permitidos ?? ["fornecedor_definido", "ncm_preenchido"] },
  };
  cond = c.cond ?? {};
  avaliarFalha = false;
  salvarImpl = c.salvar ?? ((a) => ({ data: a._id, error: null }));
  rpcMock.mockImplementation(async (nome: string, args: any) => {
    if (nome === "get_user_tenant_id") return { data: "t1", error: null };
    if (nome === "avaliar_condicoes_kanban") {
      if (avaliarFalha) return { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
      return { data: Object.fromEntries((args._ids as string[]).filter((i) => i in cond).map((i) => [i, cond[i]])), error: null };
    }
    if (nome === "salvar_produto_importado") return salvarImpl(args);
    return { data: null, error: null };
  });
}
async function abrir() {
  await montar(createElement(ProdutoImportadoSheet, { colecaoId: "col1", subInicial: "s1", onClose: () => {} }));
  await tick(40);
}

beforeEach(() => {
  dados.falha = null;
  dados.leituras = [];
  rpcMock.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
  dados.tabelas = {};
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null;
  host?.remove();
  host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

const SEM_FORNECEDOR = { fornecedor_definido: false, ncm_preenchido: true };
const COM_FORNECEDOR = { fornecedor_definido: true, ncm_preenchido: true };
const COM_FORNECEDOR_SEM_NCM = { fornecedor_definido: true, ncm_preenchido: false };

describe("ProdutoImportadoSheet — a prévia do Salvar (campos obrigatórios)", () => {
  it("CONTROLE: Fornecedor exigido e vazio + outra mudança → o produto NÃO vai ao servidor, o aviso diz o produto e o campo, o toast avisa e a tela fica 'editada'", async () => {
    banco({ produtos: [comCard("a", "Casaco A")], cond: { "m-a": SEM_FORNECEDOR } });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(0);
    expect(avisos().join("|")).toMatch(/Casaco A.*Fornecedor/);
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringMatching(/1 produto\(s\) não foram salvos: faltam campos obrigatórios/));
    expect(toastMock.success).not.toHaveBeenCalled(); // NENHUM gravou: sem "Produtos importados salvos."
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(botaoSalvar().textContent?.trim()).toBe("Salvar"); // segue editado
  });

  it("2 produtos sujos e 1 bloqueado: o outro grava, só o bloqueado fica no aviso; sai o aviso do bloqueado E a confirmação de quem gravou", async () => {
    banco({
      produtos: [comCard("a", "Casaco A"), comCard("b", "Casaco B", { empresa_id: "f1" })],
      cond: { "m-a": SEM_FORNECEDOR, "m-b": COM_FORNECEDOR },
    });
    await abrir();
    await editarComposicao("a", "Linho");
    await editarComposicao("b", "Seda");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().map((c) => c[1]._id)).toEqual(["b"]);
    expect(avisos().join("|")).toMatch(/Casaco A/);
    expect(avisos().join("|")).not.toMatch(/Casaco B/);
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringMatching(/1 produto\(s\) não foram salvos/));
    // I-3: o outro GRAVOU, então a confirmação dele sai (só some quando NENHUM gravou)
    expect(toastMock.success).toHaveBeenCalledWith("Produtos importados salvos.");
  });

  it("Fornecedor já cumprido no card: passa e grava, sem aviso", async () => {
    banco({ produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": COM_FORNECEDOR } });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(avisos()).toEqual([]);
    expect(toastMock.success).toHaveBeenCalledWith("Produtos importados salvos.");
  });

  it("ARMADILHA A: o mapa de condições da tela está VELHO (Fornecedor falso) mas o card já tem fornecedor — a leitura FRESCA no Salvar libera (a prévia nunca é mais apertada que o banco)", async () => {
    banco({ produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": SEM_FORNECEDOR } });
    await abrir(); // o mapa carregado diz "sem fornecedor"
    cond = { "m-a": COM_FORNECEDOR }; // outra pessoa (ou o Salvar anterior) já preencheu: o banco agora diz que cumpre
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(avisos()).toEqual([]);
  });

  it("produto SEM card (nada a conferir): grava sem ler as condições", async () => {
    banco({ produtos: [rowPI("a", "Casaco A")], cond: {} });
    await abrir();
    await editarComposicao("a", "Linho");
    const antes = rpcMock.mock.calls.length;
    const modelosAntes = leiturasDeModelos();
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(leiturasDoSalvar(antes)).toEqual([]);
    expect(leiturasDeModelos()).toBe(modelosAntes);
  });

  it("a loja não exige nada: grava sem ler as condições do Salvar (nem aviso)", async () => {
    banco({ produtos: [comCard("a", "Casaco A")], cond: { "m-a": SEM_FORNECEDOR }, permitidos: [] });
    await abrir();
    await editarComposicao("a", "Linho");
    const antes = rpcMock.mock.calls.length;
    const modelosAntes = leiturasDeModelos();
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(leiturasDoSalvar(antes)).toEqual([]);
    expect(leiturasDeModelos()).toBe(modelosAntes);
    expect(avisos()).toEqual([]);
  });

  it("a leitura fresca das condições FALHA: não decide no escuro — vai ao servidor", async () => {
    banco({ produtos: [comCard("a", "Casaco A")], cond: { "m-a": SEM_FORNECEDOR } });
    await abrir();
    avaliarFalha = true;
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(avisos()).toEqual([]);
  });

  it("a config da loja não carregou (tabela de permitidos com erro de leitura): não decide — vai ao servidor", async () => {
    banco({ produtos: [comCard("a", "Casaco A")], cond: { "m-a": SEM_FORNECEDOR } });
    dados.tabelas.users = null; // sem loja ativa → `useObrigConfig` nunca fica pronto
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(avisos()).toEqual([]);
  });

  it("recusa do BANCO (P0001 obrigatorios_faltando): vira o mesmo aviso, 'no card do produto', sem toast genérico; o produto segue editado", async () => {
    banco({
      produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": COM_FORNECEDOR }, permitidos: [],
      salvar: () => ({ data: null, error: { code: "P0001", message: "obrigatorios_faltando: m-a=ncm_preenchido" } }),
    });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(avisos().join("|")).toMatch(/Casaco A.*preencha no card do produto: NCM/);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledWith(expect.stringMatching(/1 produto\(s\) não foram salvos/));
    expect(botaoSalvar().textContent?.trim()).toBe("Salvar");
  });

  it("o aviso da PRÉVIA some quando o rascunho volta ao valor salvo (nada mais a gravar)", async () => {
    banco({ produtos: [comCard("a", "Casaco A")], cond: { "m-a": SEM_FORNECEDOR } });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(avisos().length).toBe(1);
    await editarComposicao("a", ""); // de volta ao salvo (composição vazia)
    expect(avisos()).toEqual([]);
  });

  it("o aviso da recusa do BANCO some quando a pessoa mexe de novo no produto (a conta velha não vale mais)", async () => {
    banco({
      produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": COM_FORNECEDOR }, permitidos: [],
      salvar: () => ({ data: null, error: { code: "P0001", message: "obrigatorios_faltando: m-a=ncm_preenchido" } }),
    });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(avisos().length).toBe(1);
    await editarComposicao("a", "Linho 100%");
    expect(avisos()).toEqual([]);
  });

  it("sucesso depois da recusa: o aviso do produto sai", async () => {
    let n = 0;
    banco({
      produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": COM_FORNECEDOR }, permitidos: [],
      salvar: (a) => (n++ === 0 ? { data: null, error: { code: "P0001", message: "obrigatorios_faltando: m-a=ncm_preenchido" } } : { data: a._id, error: null }),
    });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(avisos().length).toBe(1);
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(2);
    expect(avisos()).toEqual([]);
    expect(toastMock.success).toHaveBeenCalledWith("Produtos importados salvos.");
  });
});

describe("ProdutoImportadoSheet — a leitura fresca do card no Salvar (condição E posição, uma ida para o lote)", () => {
  it("LOTE = 1 chamada: 3 produtos editados com algo exigido leem as condições numa ida só (todos os ids) e a posição num SELECT só", async () => {
    banco({
      produtos: [comCard("a", "Casaco A"), comCard("b", "Casaco B"), comCard("c", "Casaco C", { empresa_id: "f1" })],
      cond: { "m-a": SEM_FORNECEDOR, "m-b": SEM_FORNECEDOR, "m-c": COM_FORNECEDOR },
    });
    await abrir();
    await editarComposicao("a", "Linho");
    await editarComposicao("b", "Seda");
    await editarComposicao("c", "Lã");
    const antes = rpcMock.mock.calls.length;
    const modelosAntes = leiturasDeModelos();
    await clicar(botaoSalvar());
    await tick(30);
    const leituras = leiturasDoSalvar(antes);
    expect(leituras.length).toBe(1);
    expect([...(leituras[0][1]._ids as string[])].sort()).toEqual(["m-a", "m-b", "m-c"]);
    expect(leiturasDeModelos() - modelosAntes).toBe(1);
    expect(salvarCalls().map((x) => x[1]._id)).toEqual(["c"]); // a e b bloqueados, c grava
    expect(avisos().length).toBe(2);
  });

  it("POSIÇÃO FRESCA: o embed diz coluna 'c' (exige o Fornecedor) mas o card AGORA está na 'b' (não exige): grava, a prévia nunca recusa o que o banco aceitaria", async () => {
    banco({ produtos: [comCard("a", "Casaco A")], cond: { "m-a": SEM_FORNECEDOR } });
    await abrir(); // o embed (e o mapa) dizem "c"
    dados.tabelas.modelos = [{ ...modelosDe([comCard("a", "Casaco A")])[0], status_desenvolvimento: "b" }]; // o card voltou uma coluna
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(avisos()).toEqual([]);
  });

  it("POSIÇÃO FRESCA: o embed diz 'c' mas o card AGORA está na 'e', onde o NCM também é exigido: a conta usa a coluna NOVA e recusa", async () => {
    banco({
      produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": COM_FORNECEDOR_SEM_NCM },
      colunas: { fornecedor_definido: "c", ncm_preenchido: "e" },
    });
    await abrir();
    dados.tabelas.modelos = [{ ...modelosDe([comCard("a", "Casaco A")])[0], status_desenvolvimento: "e" }];
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(0);
    expect(avisos().join("|")).toMatch(/Casaco A.*preencha no card do produto: NCM/);
  });

  it("a leitura da POSIÇÃO (SELECT em modelos) FALHA: não decide — vai ao servidor", async () => {
    banco({ produtos: [comCard("a", "Casaco A")], cond: { "m-a": SEM_FORNECEDOR } });
    await abrir();
    dados.falha = "modelos";
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(salvarCalls().length).toBe(1);
    expect(avisos()).toEqual([]);
  });

  it("CARD FORA DO MAPA (card ainda não enviado ao kanban): não lê nada e o banco decide", async () => {
    banco({ produtos: [comCard("a", "Casaco A", { modelo: modeloEnviado({ ordem_criacao_enviada: false }) })], cond: { "m-a": SEM_FORNECEDOR } });
    await abrir();
    await editarComposicao("a", "Linho");
    const antes = rpcMock.mock.calls.length;
    const modelosAntes = leiturasDeModelos();
    await clicar(botaoSalvar());
    await tick(30);
    expect(leiturasDoSalvar(antes)).toEqual([]);
    expect(leiturasDeModelos()).toBe(modelosAntes);
    expect(salvarCalls().length).toBe(1);
    expect(avisos()).toEqual([]);
  });

  it("M-3: depois do Salvar o mapa de condições da tela é refeito (só para o selo)", async () => {
    banco({ produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": COM_FORNECEDOR }, permitidos: [] });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(60);
    const iSalvar = rpcMock.mock.calls.findIndex((c) => c[0] === "salvar_produto_importado");
    expect(iSalvar).toBeGreaterThan(-1);
    expect(rpcMock.mock.calls.slice(iSalvar + 1).filter((c) => c[0] === "avaliar_condicoes_kanban").length).toBeGreaterThan(0);
  });

  it("M-1: recusa do banco SEM lista de campos (P0001 obrigatorios_faltando vazio) não vira aviso vazio: segue o caminho de erro de sempre", async () => {
    banco({
      produtos: [comCard("a", "Casaco A", { empresa_id: "f1" })], cond: { "m-a": COM_FORNECEDOR }, permitidos: [],
      salvar: () => ({ data: null, error: { code: "P0001", message: "obrigatorios_faltando: " } }),
    });
    await abrir();
    await editarComposicao("a", "Linho");
    await clicar(botaoSalvar());
    await tick(30);
    expect(avisos()).toEqual([]);
    expect(toastMock.error).toHaveBeenCalled();
  });
});
