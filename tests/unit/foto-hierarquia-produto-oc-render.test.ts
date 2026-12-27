// @vitest-environment happy-dom
// Hierarquia de foto — T4, RENDER real das OCs de Produto Acabado/Importado e dos pickers (react-dom/client + happy-dom, supabase mockado):
//   • a foto do item/linha = foto_url do PRÓPRIO produto, senão a hierarquia do modelo espelho (croqui etc.), senão placeholder [RF-4];
//   • TODA foto de produto é assinada no bucket "modelos" — a OC de Produto IMPORTADO lia "oc-tecido" (o card sobe em `modelos/fotos_modelo`).
// O mock de `useSignedUrl` registra (caminho, bucket) e devolve uma URL que carrega o bucket: dá para provar o 2º argumento E a imagem na tela.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));
const assinadas = vi.hoisted(() => ({ chamadas: [] as Array<[string | null | undefined, string | undefined]> }));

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
  return { supabase: { rpc: rpcMock, from: builder, channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }), removeChannel: () => {}, storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: null } }) }) } } };
});
vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ canView: () => true, canEdit: () => true, user: { id: "u1" }, session: null, loading: false }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/useSignedUrl", () => ({
  useSignedUrl: (path: string | null | undefined, bucket?: string) => {
    assinadas.chamadas.push([path, bucket]);
    return path ? `https://assinada/${bucket}/${path}` : null;
  },
}));
vi.mock("@/hooks/useColabRegistro", () => ({ useColabRegistro: () => ({ presentes: [] }) }));
vi.mock("@/hooks/useRequerModulo", () => ({ useRequerModulo: () => ({ ok: true, faltam: [], motivo: "" }) }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
vi.mock("@/lib/print", () => ({ printWithImages: vi.fn() }));
vi.mock("@/components/shared/UnsavedChangesGuard", () => ({
  useUnsavedGuard: ({ onClose }: { onClose?: () => void }) => ({ requestClose: () => onClose?.(), requestAction: (fn: () => void) => fn(), confirm: null }),
  UnsavedChangesGuard: () => null,
}));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));
vi.mock("@/components/shared/CursoresDoRegistro", () => ({ CursoresDoRegistro: () => null }));   // as setas ao vivo abrem canal de verdade (o hook chama `supabase.getChannels`); aqui só interessa a tela

const { OcPaDialog } = await import("@/components/oc-p-acabado/OcPaDialog");
const { OcImpDialog } = await import("@/components/oc-p-importado/OcImpDialog");
const { ProdutoAcabadoPicker } = await import("@/components/oc-p-acabado/ProdutoAcabadoPicker");
const { ProdutoImportadoPicker } = await import("@/components/oc-p-importado/ProdutoImportadoPicker");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const LEGADO_PI = "11111111-2222-3333-4444-555555555555/produto-importado/1700000000-foto.jpg";
const LEGADO_PA = "11111111-2222-3333-4444-555555555555/produto-acabado/1700000000-foto.jpg";

let root: Root | null = null;
let host: HTMLElement | null = null;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
async function montarEl(el: ReturnType<typeof createElement>) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
  await tick(30);
}
const noop = () => {};
const imgs = () => Array.from(document.querySelectorAll("img")) as HTMLImageElement[];
const imgDe = (alt: string) => imgs().find((i) => i.alt === alt);

beforeEach(() => {
  rpcMock.mockReset();
  dados.tabelas = {};
  assinadas.chamadas.length = 0;
  rpcMock.mockImplementation(async (nome: string) => (nome === "get_user_tenant_id" ? { data: null, error: null } : { data: "oc1", error: null }));
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────
const grade = { "1": { "36|PP": { pedida: 5, recebida: 0, defeito: 0 } } };
const itemBase = {
  ordem: 1, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null, ref_fornecedor: null, composicao: null,
  grade_proporcao: { "36|PP": 1 }, variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }], qtd_total: 10,
  grade_detalhe: grade, status: "encomendado", data_entrega: null, nota_fiscal: null, responsavel_recebimento_id: null, devolucao: null, revisao: null,
};
const itemPa = (id: string, nome: string, produto: unknown) => ({ ...itemBase, id, produto_acabado_id: `prod-${id}`, nome_produto: nome, valor_unitario: 50, desconto_pct: 0, produto });
const itemPi = (id: string, nome: string, produto: unknown) => ({
  ...itemBase, id, produto_importado_id: `prod-${id}`, nome_produto: nome, valor_unitario_m1: 50, peso_kg: 0.4, transporte_m2: 12, desconto_pct: 0, custo_unitario_landed_real: 21.5, produto,
});
const ocPa = (itens: unknown[]) => ({
  id: "oc1", numero: "BELDIV-00123", status: "encomendado", rev: 5, empresa_id: "f1", representante_id: null,
  data_pedido: "2026-10-02", data_prevista: "2026-10-20", data_entrega: null, prazo_pagamento: "30", parcelas_entrega: 1, data_nota_entrada: "2026-10-05", anexo_pedido_url: null, itens,
});
const ocPi = (itens: unknown[]) => ({
  id: "oc1", numero: "SHEDIV-00123", status: "encomendado", rev: 5, empresa_id: "f1", representante_id: null,
  data_pedido: "2026-10-02", data_prevista: "2026-10-20", data_entrega: null, moeda_compra: "RMB", moeda_intermediaria: "USD", cotacao_ref: 5, cotacao_final: 5.5,
  custo_unitario_landed_real: 21.5, data_nota_entrada: "2026-10-05", anexo_pedido_url: null,
  etapas: [{ id: "e1", ordem: 1, rotulo: "Total", base: "mercadoria", percentual: 100, data_vencimento: "2026-10-10", cotacao: 5 }], itens,
});
const montarOcPa = () => montarEl(createElement(OcPaDialog, { ocId: "oc1", empresas: [{ id: "f1", nome_fantasia: "Bella Malhas", representantes: [] }], onClose: noop, onSaved: noop, onDelete: noop } as any));
const montarOcPi = () => montarEl(createElement(OcImpDialog, { ocId: "oc1", empresas: [{ id: "f1", nome_fantasia: "Shenzhen Co", representantes: [] }], onClose: noop, onSaved: noop, onDelete: noop } as any));
/** Nenhuma assinatura DESTE caminho em outro bucket que não `modelos`. */
const soEmModelos = (path: string) => assinadas.chamadas.filter(([p]) => p === path).every(([, b]) => b === "modelos");
const algumaCom = (path: string) => assinadas.chamadas.some(([p]) => p === path);
/** A LINHA do item/produto RENDEROU: o texto está no diálogo (como texto ou como valor de campo). Sem esta prova, "nenhuma imagem" passaria também com o item nem montado. */
const linhaMontada = (texto: string) =>
  (document.body.textContent ?? "").includes(texto) || Array.from(document.querySelectorAll("input,textarea")).some((e) => (e as HTMLInputElement).value === texto);

describe("OC de Produto IMPORTADO — a foto do item é assinada no bucket `modelos` (antes: oc-tecido)", () => {
  it("foto_url própria do card (sobe em modelos/fotos_modelo) aparece na linha do produto", async () => {
    dados.tabelas.ocs_importado = ocPi([itemPi("A", "Vestido Midi", { ref: "R-A", foto_url: "loja/fotos_modelo/uuid-a.jpg", modelo: null })]);
    await montarOcPi();
    expect(imgDe("Vestido Midi")?.src).toBe("https://assinada/modelos/loja/fotos_modelo/uuid-a.jpg");
    expect(soEmModelos("loja/fotos_modelo/uuid-a.jpg")).toBe(true);
    expect(algumaCom("loja/fotos_modelo/uuid-a.jpg")).toBe(true);
  });
  it("sem foto_url e com croqui no modelo: mostra o croqui (hierarquia), em modelos [RF-4]", async () => {
    dados.tabelas.ocs_importado = ocPi([itemPi("A", "Vestido Midi", { ref: "R-A", foto_url: null, modelo: { croqui_url: "loja/croqui/a.jpg", desenho_tecnico_url: "loja/dt/a.jpg" } })]);
    await montarOcPi();
    expect(imgDe("Vestido Midi")?.src).toBe("https://assinada/modelos/loja/croqui/a.jpg");
    expect(soEmModelos("loja/croqui/a.jpg")).toBe(true);
  });
  it("foto_url LEGADA (produto-importado/, bucket antigo) não é assinada em nenhum bucket: cai no modelo; sem modelo = sem imagem", async () => {
    dados.tabelas.ocs_importado = ocPi([
      itemPi("A", "Vestido Midi", { ref: "R-A", foto_url: LEGADO_PI, modelo: { fotos_referencia: ["loja/ref/a.jpg"] } }),
      itemPi("B", "Blusa Lia", { ref: "R-B", foto_url: LEGADO_PI, modelo: null }),
    ]);
    await montarOcPi();
    expect(imgDe("Vestido Midi")?.src).toBe("https://assinada/modelos/loja/ref/a.jpg");
    expect(linhaMontada("Blusa Lia"), "a linha de Blusa Lia tem de ter renderizado").toBe(true);
    expect(imgDe("Blusa Lia")).toBeUndefined();
    expect(algumaCom(LEGADO_PI)).toBe(false);
  });
  it("sem foto_url, sem espelho = nenhuma imagem (placeholder) e nada é assinado para o item [RF-4]", async () => {
    dados.tabelas.ocs_importado = ocPi([itemPi("A", "Vestido Midi", { ref: "R-A", foto_url: null, modelo: null })]);
    await montarOcPi();
    expect(linhaMontada("Vestido Midi"), "a linha de Vestido Midi tem de ter renderizado").toBe(true);
    expect(imgDe("Vestido Midi")).toBeUndefined();
    expect(assinadas.chamadas.some(([p]) => typeof p === "string" && /\.(jpg|png)$/.test(p) && p !== "")).toBe(false);
  });
});

describe("OC de Produto ACABADO — a foto do item cai na hierarquia do modelo (antes: só fotos_modelo[0])", () => {
  it("sem foto_url e só croqui no modelo: mostra o croqui", async () => {
    dados.tabelas.ocs_p_acabado = ocPa([itemPa("A", "Vestido Midi", { ref: "R-A", foto_url: null, modelo: { fotos_modelo: [], croqui_url: "loja/croqui/a.jpg" } })]);
    await montarOcPa();
    expect(imgDe("Vestido Midi")?.src).toBe("https://assinada/modelos/loja/croqui/a.jpg");
    expect(soEmModelos("loja/croqui/a.jpg")).toBe(true);
  });
  it("foto_url própria vence a do modelo; a LEGADA (produto-acabado/) é ignorada e cai no modelo", async () => {
    dados.tabelas.ocs_p_acabado = ocPa([
      itemPa("A", "Vestido Midi", { ref: "R-A", foto_url: "loja/fotos_modelo/propria.jpg", modelo: { fotos_modelo: ["loja/m/a.jpg"] } }),
      itemPa("B", "Blusa Lia", { ref: "R-B", foto_url: LEGADO_PA, modelo: { fotos_modelo: ["loja/m/b.jpg"] } }),
    ]);
    await montarOcPa();
    expect(imgDe("Vestido Midi")?.src).toBe("https://assinada/modelos/loja/fotos_modelo/propria.jpg");
    expect(imgDe("Blusa Lia")?.src).toBe("https://assinada/modelos/loja/m/b.jpg");
    expect(algumaCom(LEGADO_PA)).toBe(false);
  });
  it("[RF-4] sem espelho e sem foto_url = nenhuma imagem (placeholder)", async () => {
    dados.tabelas.ocs_p_acabado = ocPa([itemPa("A", "Vestido Midi", { ref: "R-A", foto_url: null, modelo: null })]);
    await montarOcPa();
    expect(linhaMontada("Vestido Midi"), "a linha de Vestido Midi tem de ter renderizado").toBe(true);
    expect(imgDe("Vestido Midi")).toBeUndefined();
  });
});

describe("Pickers 'Adicionar produto' — mesma foto da OC", () => {
  const pi = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
    id, nome, ref: `R-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null, empresa_id: "f1", representante_id: null,
    ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1 }, qtd_total: 20, moeda_compra: "RMB", moeda_intermediaria: "USD",
    valor_unitario_m1: 40, cotacao_ref: 5, peso_kg: 0.3, transporte_m2: 10, desconto_pct: 0, cotacao_final: 5.5, foto_url: null, modelo: null, grupo: { nome: "Feminino" },
    produto_importado_variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 20 }],
    produto_importado_etapas: [{ ordem: 1, rotulo: "Total", base: "mercadoria", percentual: 100, data_vencimento: null, cotacao: 5 }],
    ocs_importado_itens: [], ...over,
  });
  const pa = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
    id, nome, ref: `R-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null, empresa_id: "f1", representante_id: null,
    ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1 }, qtd_total: 20, valor_unitario: 40, desconto_pct: 0, foto_url: null, modelo: null, grupo: { nome: "Feminino" },
    produto_acabado_variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 20 }], ocs_p_acabado_itens: [], ...over,
  });

  it("PI: foto própria (modelos), croqui do modelo e placeholder; nada sai pelo bucket oc-tecido", async () => {
    dados.tabelas.produtos_importados = [
      pi("a", "Com foto", { foto_url: "loja/fotos_modelo/a.jpg" }),
      pi("b", "Com croqui", { modelo: { croqui_url: "loja/croqui/b.jpg" } }),
      pi("c", "Legada", { foto_url: LEGADO_PI, modelo: { fotos_modelo: ["loja/m/c.jpg"] } }),
      pi("d", "Sem foto"),
    ];
    await montarEl(createElement(ProdutoImportadoPicker, { open: true, onOpenChange: noop, onAdicionar: noop, empresaId: "f1" } as any));
    expect(imgDe("R-a")?.src).toBe("https://assinada/modelos/loja/fotos_modelo/a.jpg");
    expect(imgDe("R-b")?.src).toBe("https://assinada/modelos/loja/croqui/b.jpg");
    expect(imgDe("R-c")?.src).toBe("https://assinada/modelos/loja/m/c.jpg");
    expect(linhaMontada("R-d"), "a linha de R-d tem de ter renderizado").toBe(true);
    expect(imgDe("R-d")).toBeUndefined();
    expect(assinadas.chamadas.some(([, b]) => b === "oc-tecido")).toBe(false);
    expect(algumaCom(LEGADO_PI)).toBe(false);
  });
  it("PA: foto própria, croqui do modelo (antes só fotos_modelo[0]) e placeholder [RF-4]", async () => {
    dados.tabelas.produtos_acabados = [
      pa("a", "Com foto", { foto_url: "loja/fotos_modelo/a.jpg" }),
      pa("b", "Com croqui", { modelo: { fotos_modelo: [], croqui_url: "loja/croqui/b.jpg" } }),
      pa("c", "Sem nada"),
    ];
    await montarEl(createElement(ProdutoAcabadoPicker, { open: true, onOpenChange: noop, onAdicionar: noop, empresaId: "f1" } as any));
    expect(imgDe("R-a")?.src).toBe("https://assinada/modelos/loja/fotos_modelo/a.jpg");
    expect(imgDe("R-b")?.src).toBe("https://assinada/modelos/loja/croqui/b.jpg");
    expect(linhaMontada("R-c"), "a linha de R-c tem de ter renderizado").toBe(true);
    expect(imgDe("R-c")).toBeUndefined();
  });
});
