// @vitest-environment happy-dom
// Lacrado (dez/2026) — OC do produto IMPORTADO espelha o pedido travado no banco (migration 20261231510000, D12 a D14). Espelho de `lacrado-oc.test.ts` (Acabado):
// o banco trava a PEDIDA e a quantidade total do item da OC cujo produto tem card lacrado; valor (M1), peso, transporte, moeda, desconto, nome, recebimento e o
// resto seguem livres. A tela também trava cor/variantes, quantidade por cor, peso e proporção (o banco as aceita; só a tela protege). Textos e contas puras
// (`lacrado.ts`, `lacrado-oc.ts`, `erro-mensagem.ts`, `oc-multi-itens.ts`) são os mesmos e estão no arquivo do Acabado.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));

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
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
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
vi.mock("@tanstack/react-router", async (importOriginal) => ({ ...(await importOriginal<any>()), useNavigate: () => vi.fn() }));

const lacrado = await import("@/lib/lacrado");
const { mensagemErro } = await import("@/lib/erro-mensagem");
const ocLib = await import("@/lib/lacrado-oc");
const multi = await import("@/lib/oc-multi-itens");
const itens = await import("@/components/oc-p-importado/itens");
const queriesImp = await import("@/components/oc-p-importado/queries");
const colab = await import("@/components/oc-p-importado/colab-itens");
const { OcImpItem } = await import("@/components/oc-p-importado/OcImpItem");
const { OcImpDialog } = await import("@/components/oc-p-importado/OcImpDialog");
const { OcVinculadaSecao } = await import("@/components/shared/OcVinculadaProduto");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const ler = (p: string) => readFileSync(p, "utf8");

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────
const grade = (rec = 0) => ({ "1": { "36|PP": { pedida: 5, recebida: rec, defeito: 0 }, "38|P": { pedida: 5, recebida: rec, defeito: 0 } } });
const LACRE_ANA = { lacrado: true, lacrado_por_nome: "Ana" };
const ETAPAS = [
  { id: "e1", ordem: 1, rotulo: "Sinal", base: "mercadoria", percentual: 30, data_vencimento: "2026-10-10", cotacao: 5 },
  { id: "e2", ordem: 2, rotulo: "Saldo", base: "mercadoria", percentual: 70, data_vencimento: "2026-11-10", cotacao: 5 },
];
const itemRow = (id: string, nome: string, ordem: number, over: Record<string, unknown> = {}, modelo: Record<string, unknown> = { fotos_modelo: [] }) => ({
  id, ordem, produto_importado_id: `prod-${id}`, nome_produto: nome, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1, "38|P": 1 },
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }],
  qtd_total: 10, valor_unitario_m1: 50, peso_kg: 0.4, transporte_m2: 12, desconto_pct: 0, custo_unitario_landed_real: 21.5, grade_detalhe: grade(), status: "encomendado",
  data_entrega: null, nota_fiscal: null, responsavel_recebimento_id: null, devolucao: null, revisao: null,
  produto: { ref: `REF-${id}`, foto_url: null, modelo }, ...over,
});
const itemLacrado = (id: string, nome: string, ordem: number, over: Record<string, unknown> = {}, lac: Record<string, unknown> = LACRE_ANA) =>
  itemRow(id, nome, ordem, over, { fotos_modelo: [], ...lac });
const ocBase = (its: unknown[], over: Record<string, unknown> = {}) => ({
  id: "oc1", numero: "SHEDIV-00123", status: "encomendado", rev: 5, empresa_id: "f1", representante_id: null,
  data_pedido: "2026-10-02", data_prevista: "2026-10-20", data_entrega: null, moeda_compra: "RMB", moeda_intermediaria: "USD", cotacao_ref: 5, cotacao_final: 5.5,
  custo_unitario_landed_real: 21.5, data_nota_entrada: "2026-10-05", anexo_pedido_url: null, etapas: ETAPAS, itens: its, ...over,
});
const chamadas = (nome: string) => rpcMock.mock.calls.filter((c) => c[0] === nome);

// ── utilitários de render ───────────────────────────────────────────────────────────────────────────────────────────
let root: Root | null = null;
let host: HTMLElement | null = null;
const onClose = vi.fn(); const onSaved = vi.fn(); const onDelete = vi.fn();
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const botoes = () => Array.from(document.querySelectorAll("button")) as HTMLButtonElement[];
const botao = (txt: string) => botoes().find((b) => b.textContent?.trim().includes(txt));
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
  await tick(10);
};
const texto = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const cabecalhoItem = (nome: string) => botoes().find((b) => b.hasAttribute("aria-expanded") && b.textContent?.includes(nome));
const abrir = async (nome: string) => { await clicar(cabecalhoItem(nome)); };
const campo = (path: string) => document.querySelector(`[data-colab-path="${path}"]`) as HTMLInputElement | HTMLButtonElement | null;
const digitar = async (el: HTMLInputElement, valor: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
async function montarDialog(ocId: string | null = "oc1") {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const empresas = [{ id: "f1", nome_fantasia: "Shenzhen Co", representantes: [] }];
  await act(async () => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement(OcImpDialog, { ocId, empresas, onClose, onSaved, onDelete })));
  });
  await tick(20);
  return qc;
}
async function montarEl(el: any) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
  await tick(20);
  return qc;
}

beforeEach(() => {
  rpcMock.mockReset(); onClose.mockReset(); onSaved.mockReset(); onDelete.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
  dados.tabelas = {};
  rpcMock.mockImplementation(async (nome: string) => (nome === "get_user_tenant_id" ? { data: null, error: null } : { data: "oc1", error: null }));
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(a) leitura do lacre no embed da OC do Importado", () => {
  it("SELECT_OC pede lacrado e lacrado_por_nome dentro de modelo:modelo_id(...), junto das fotos e das etapas", () => {
    const m = /modelo:modelo_id\(([^)]*)\)/.exec(queriesImp.SELECT_OC);
    expect(m).toBeTruthy();
    expect(m![1]).toContain("lacrado");
    expect(m![1]).toContain("lacrado_por_nome");
    expect(m![1]).toContain("fotos_modelo");
    expect(queriesImp.SELECT_OC).toContain("etapas:ocs_importado_etapas(*)");
  });
  it("itemDeRow lê o lacre de produto.modelo; sem produto, sem card ou card aberto = aberto; lacrado antigo = sem nome", () => {
    expect(itens.itemDeRow(itemLacrado("A", "V", 1)).lacre).toEqual({ lacrado: true, em: null, porNome: "Ana" });
    expect(itens.itemDeRow(itemLacrado("A", "V", 1, {}, { lacrado: true, lacrado_por_nome: null })).lacre).toEqual({ lacrado: true, em: null, porNome: null });
    expect(itens.itemDeRow(itemRow("A", "V", 1, {}, { lacrado: false, lacrado_por_nome: "Ana" })).lacre.lacrado).toBe(false);
    expect(itens.itemDeRow(itemRow("A", "V", 1)).lacre.lacrado).toBe(false);
    expect(itens.itemDeRow({ ...itemRow("A", "V", 1), produto: null }).lacre.lacrado).toBe(false);
    expect(itens.itemAvulsoVazio().lacre.lacrado).toBe(false);
  });
  it("a linha que o merge compara não leva o lacre", () => {
    expect(Object.keys(itens.linhaDeItem(itens.itemDeRow(itemLacrado("A", "V", 1))))).not.toContain("lacre");
  });
});

describe("(f) itemParaPayload do Importado: item lacrado manda a pedida e a quantidade da BASE", () => {
  const base = itens.itemDeRow(itemLacrado("A", "Vestido", 1));
  const mexido = (): any => ({
    ...itens.itemDeRow(itemLacrado("A", "Vestido", 1)),
    qtd_total: 14, valor_unitario_m1: 55, peso_kg: 0.9, transporte_m2: 20, desconto_pct: 5, nome_produto: "Vestido Novo",
    grade: { "1": { "36|PP": { pedida: 9, recebida: 4, defeito: 1 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } },
  });
  it("lacrado + base: pedida e quantidade da base; recebida, defeito, valor (M1), peso, transporte, desconto e nome do rascunho", () => {
    const p: any = itens.itemParaPayload(mexido(), base);
    expect(p.qtd_total).toBe(10);
    expect(p.grade_detalhe["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 4, defeito: 1 });
    expect(p.valor_unitario_m1).toBe(55); expect(p.peso_kg).toBe(0.9); expect(p.transporte_m2).toBe(20);
    expect(p.desconto_pct).toBe(5); expect(p.nome_produto).toBe("Vestido Novo");
  });
  it("variantes (cor, peso, quantidade por cor) e proporção também vão como o servidor tem", () => {
    const it = mexido();
    it.variantes = [{ ordem: 1, cor_id: "verde", cor_apelido_id: "ap", peso: 3, qtd: 99 }];
    it.grade_proporcao = { "36|PP": 5, "38|P": 0 };
    const p: any = itens.itemParaPayload(it, base);
    expect(p.variantes).toEqual([{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }]);
    expect(p.grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
  });
  it("Salvar sem mudança: nada do pedido sai diferente do servidor", () => {
    const igual: any = itens.itemParaPayload(itens.itemDeRow(itemLacrado("A", "Vestido", 1)), base);
    const semBase: any = itens.itemParaPayload(itens.itemDeRow(itemLacrado("A", "Vestido", 1)));
    for (const k of ["variantes", "grade_proporcao", "qtd_total", "grade_detalhe"]) expect(igual[k], k).toEqual(semBase[k]);
  });
  it("sem base, ou item aberto: manda o rascunho; item pendente do picker segue mandando só {produto_importado_id, do_produto}", () => {
    const sem: any = itens.itemParaPayload(mexido());
    expect(sem.qtd_total).toBe(14); expect(sem.grade_detalhe["1"]["36|PP"].pedida).toBe(9);
    const aberto: any = itens.itemParaPayload({ ...mexido(), lacre: { lacrado: false, em: null, porNome: null } }, base);
    expect(aberto.qtd_total).toBe(14);
    const pend: any = { ...itens.itemAvulsoVazio(), doProduto: true, produto_importado_id: "px" };
    expect(itens.itemParaPayload(pend, base)).toEqual({ produto_importado_id: "px", do_produto: true });
  });
  it("itensParaPayload acha a base pelo id; item de outra linha não é tocado", () => {
    const outro: any = { ...itens.itemDeRow(itemRow("B", "Blusa", 2)), qtd_total: 33 };
    const r: any[] = itens.itensParaPayload([mexido(), outro], [base, itens.itemDeRow(itemRow("B", "Blusa", 2))]);
    expect(r[0].qtd_total).toBe(10);
    expect(r[1].qtd_total).toBe(33);
  });
});

describe("oc-multi-itens com itens do Importado", () => {
  it("o item do Importado (com lacre, quantidade e grade) alimenta motivoNaoTirar e motivoNaoExcluirOc", () => {
    const a = itens.itemDeRow(itemLacrado("A", "V", 1));
    const b = itens.itemDeRow(itemRow("B", "W", 2));
    expect(multi.motivoNaoTirar(a, 3)).toBe(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC);
    expect(multi.motivoNaoTirar(b, 3)).toBeNull();
    expect(multi.motivoNaoExcluirOc([a, b])).toBe(lacrado.MOTIVO_LACRADO_NAO_EXCLUI_OC);
    expect(multi.motivoNaoExcluirOc([b])).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(g) o lacre chega com a aba aberta: só o pedido volta (merge puro do Importado)", () => {
  const cab = {
    numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", moeda_compra: "RMB", moeda_intermediaria: "USD",
    cotacao_ref: 5, cotacao_final: 5.5, etapas: [], data_nota_entrada: "", anexo_pedido_url: null,
  } as any;
  const montar = () => {
    const A0 = itens.itemDeRow(itemRow("A", "Vestido Midi", 1));
    const B0 = itens.itemDeRow(itemRow("B", "Blusa Lia", 2));
    const base = colab.baseDe(cab, [A0, B0]);
    const A: any = {
      ...A0, qtd_total: 12, valor_unitario_m1: 55, peso_kg: 0.8, nome_produto: "Vestido Midi 2",
      grade: { "1": { "36|PP": { pedida: 7, recebida: 3, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } },
    };
    const B: any = { ...B0, valor_unitario_m1: 70 };
    const freshA = itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1));
    const freshB = itens.itemDeRow(itemRow("B", "Blusa Lia", 2));
    return { base, live: { draft: cab, items: [A, B] }, fresh: { draft: cab, items: [freshA, freshB] } };
  };
  const rodar = (m: ReturnType<typeof montar>, extra: Partial<{ touchedIds: Set<string>; touchedGrade: Set<string> }> = {}) =>
    colab.mesclarOcItens({
      ...m, touched: new Set<string>(),
      touchedIds: extra.touchedIds ?? new Set(["A", "B"]),
      touchedGrade: extra.touchedGrade ?? new Set(["item:A:grade:1:36|PP:pedida", "item:A:grade:1:36|PP:recebida"]),
    });
  it("a pedida e a quantidade de A voltam ao servidor; recebida, valor, peso, nome de A e os valores de B ficam como a pessoa digitou", () => {
    const r = rodar(montar());
    const A: any = r.items.find((i) => i.id === "A"); const B: any = r.items.find((i) => i.id === "B");
    expect(A.qtd_total).toBe(10);
    expect(A.grade["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 3, defeito: 0 });
    expect(A.valor_unitario_m1).toBe(55); expect(A.peso_kg).toBe(0.8); expect(A.nome_produto).toBe("Vestido Midi 2");
    expect(A.lacre).toEqual({ lacrado: true, em: null, porNome: "Ana" });
    expect(B.valor_unitario_m1).toBe(70); expect(B.lacre.lacrado).toBe(false);
    expect(r.mudouItens).toBe(true);
    expect(r.desfeitos).toEqual([{ id: "A", nome: "Vestido Midi 2", porNome: "Ana" }]);
    expect(r.limparCelulas).toEqual(["item:A:grade:1:36|PP:pedida"]);
    expect(r.limparIds).toEqual([]);
  });
  it("variantes e proporção digitadas antes do lacre também voltam; se era só isso, o item deixa de ser 'tocado'", () => {
    const m = montar();
    m.live.items[0] = {
      ...itens.itemDeRow(itemRow("A", "Vestido Midi", 1)),
      variantes: [{ ordem: 1, cor_id: "verde", cor_apelido_id: null, peso: 2, qtd: 7 }], grade_proporcao: { "36|PP": 3, "38|P": 1 },
    } as any;
    const r = rodar(m, { touchedIds: new Set(["A"]), touchedGrade: new Set() });
    const a: any = r.items[0];
    expect(a.variantes).toEqual([{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }]);
    expect(a.grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
    expect(r.limparIds).toEqual(["A"]);
  });
  it("sem mudança de pedida: nada é desfeito, mas o lacre novo chega; item que já era lacrado: nada a desfazer", () => {
    const m = montar();
    m.live.items[0] = { ...m.live.items[0], qtd_total: 10, grade: itens.itemDeRow(itemRow("A", "V", 1)).grade } as any;
    const r = rodar(m);
    expect(r.desfeitos).toEqual([]);
    expect((r.items[0] as any).lacre.lacrado).toBe(true);
    expect(r.mudouItens).toBe(true);
    const A0 = itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1));
    const r2 = colab.mesclarOcItens({ base: colab.baseDe(cab, [A0]), live: { draft: cab, items: [A0] }, fresh: { draft: cab, items: [A0] }, touched: new Set(), touchedIds: new Set(), touchedGrade: new Set() });
    expect(r2.desfeitos).toEqual([]);
    expect(r2.mudouItens).toBe(false);
  });
  it("conflito de célula da PEDIDA do item lacrado some (vale o servidor)", () => {
    const m = montar();
    (m.fresh.items[0] as any).grade = { "1": { "36|PP": { pedida: 6, recebida: 0, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } };
    const r = rodar(m);
    expect(r.conflitos.some((c) => c.path === "item:A:grade:1:36|PP:pedida")).toBe(false);
    expect((r.items[0] as any).grade["1"]["36|PP"].pedida).toBe(6);
  });
  it("'usar o novo' num conflito de linha com o servidor lacrado devolve a pedida ao servidor", () => {
    const local: any = { ...itens.itemDeRow(itemRow("A", "V", 1)), grade: { "1": { "36|PP": { pedida: 9, recebida: 2, defeito: 0 } } } };
    const r = colab.resolverConflitoLinha({ items: [local], id: "A", escolha: "dele", fresh: itens.itemDeRow(itemLacrado("A", "V", 1)) });
    expect((r.items[0] as any).grade["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 2, defeito: 0 });
    expect((r.items[0] as any).lacre.lacrado).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(b)(c)(d)(e)(k) o corpo do item da OC do Importado", () => {
  const OPCOES = {
    grupos: [{ id: "g1", nome: "Feminino" }], categorias: [{ id: "c1", nome: "Vestido", grupo_id: "g1" }], subcats1: [], subcats2: [],
    cores: [{ id: "azul", nome: "Azul" }], coresApelido: [], tamanhos: ["36|PP", "38|P"], colaboradores: [{ id: "u1", nome: "Rita" }],
  };
  const montarItem = async (it: any, extra: Record<string, unknown> = {}) =>
    montarEl(createElement(OcImpItem as any, {
      item: it, onItemChange: () => {}, ...OPCOES, moedaCompra: "RMB", moedaIntermediaria: "USD", cotacaoRef: 5,
      isEdit: true, motivoNaoTira: null, onTirar: () => {}, motivoNaoRecebe: null, onReceber: () => {}, ...extra,
    }));
  const desab = (path: string) => (campo(path) as HTMLInputElement | null)?.disabled;
  const CINZA = (id: string) => [
    `item:${id}:qtd_total`, `item:${id}:peso:36|PP`, `item:${id}:peso:38|P`,
    `item:${id}:variante:1:cor`, `item:${id}:variante:1:apelido`, `item:${id}:variante:1:peso`, `item:${id}:variante:1:qtd`,
    `item:${id}:grade:pedida:1:36|PP`, `item:${id}:grade:pedida:1:38|P`,
  ];
  const LIVRES = (id: string) => [
    `item:${id}:valor_unitario_m1`, `item:${id}:peso_kg`, `item:${id}:transporte_m2`, `item:${id}:desconto_pct`, `item:${id}:nome_produto`,
    `item:${id}:ref_fornecedor`, `item:${id}:composicao`, `item:${id}:grupo_id`, `item:${id}:categoria_id`,
    `item:${id}:data_entrega`, `item:${id}:nota_fiscal`, `item:${id}:responsavel_recebimento_id`, `item:${id}:revisao`, `item:${id}:devolucao`,
    `item:${id}:grade:recebida:1:36|PP`, `item:${id}:grade:defeito:1:36|PP`,
  ];
  it("(b) item lacrado mostra a faixa e fica CINZA em pedida, quantidade, redistribuir, proporção e variantes (sem 'Remover variante')", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1)));
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')?.textContent).toBe(lacrado.textoPedidoLacrado({ porNome: "Ana" }));
    for (const p of CINZA("A")) expect(desab(p), p).toBe(true);
    expect(botao("Redistribuir por peso")!.disabled).toBe(true);
    expect(botao("Adicionar variante")!.disabled).toBe(true);
    expect(document.querySelector('[aria-label="Remover variante"]')).toBeNull();
  });
  it("(c) no mesmo item seguem EDITÁVEIS valor (M1), peso, transporte, moeda, desconto, nome, REF, composição, categoria e todo o recebimento", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1)));
    for (const p of LIVRES("A")) expect(campo(p), p).toBeTruthy();
    for (const p of LIVRES("A")) expect(desab(p), p).toBe(false);
    expect((document.querySelector('[aria-label="Moeda do valor unitário"]') as HTMLButtonElement | null)?.disabled ?? false).toBe(false);
    expect(botao("Marcar este produto como recebido")!.disabled).toBe(false);
  });
  it("(d) item sem lacre não muda nada, nem mostra a faixa", async () => {
    await montarItem(itens.itemDeRow(itemRow("B", "Blusa", 2)));
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeNull();
    for (const p of [...CINZA("B"), ...LIVRES("B")]) expect(desab(p), p).toBe(false);
    expect(botao("Redistribuir por peso")!.disabled).toBe(false);
    expect(botao("Adicionar variante")!.disabled).toBe(false);
  });
  it("(e) 'Tirar da OC' desabilitado com o motivo que a tela da OC manda; (k) lacrado antigo: faixa sem 'por Fulano'", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1, {}, { lacrado: true, lacrado_por_nome: null })), { motivoNaoTira: lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC });
    expect(botao("Tirar da OC")!.disabled).toBe(true);
    expect(botao("Tirar da OC")!.title).toBe("Produto lacrado: reabra o lacrado para tirar da OC");
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')?.textContent).toBe("Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
  });
  it("produto lacrado e já RECEBIDO: sem faixa (o 'recebido' já congela tudo); item pendente do picker: sem faixa", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5) })));
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeNull();
    expect(desab("item:A:qtd_total")).toBe(true);
    expect(desab("item:A:valor_unitario_m1")).toBe(true);
    await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null;
    const pend: any = { ...itens.itemDeRow(itemLacrado("A", "Vestido", 1)), id: null, tempId: "novo-1", doProduto: true, lacre: { lacrado: false, em: null, porNome: null } };
    await montarItem(pend);
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("a tela da OC com produto lacrado (Importado)", () => {
  it("(e) 'Tirar da OC' do item lacrado fica desabilitado com o motivo, mesmo com vários produtos; o do outro item segue habilitado", async () => {
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2), itemRow("C", "Short Zoe", 3)]);
    await montarDialog();
    await abrir("Vestido Midi");
    expect(texto()).toContain("Produto lacrado: reabra o lacrado para tirar da OC");
    expect(botao("Tirar da OC")!.disabled).toBe(true);
    await abrir("Vestido Midi");
    await abrir("Blusa Lia");
    expect(botao("Tirar da OC")!.disabled).toBe(false);
  });
  it("(e) Excluir OC desabilitado com o motivo enquanto houver produto lacrado com peça", async () => {
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    const excluir = botao("Excluir")!;
    expect(excluir.disabled).toBe(true);
    expect(excluir.title).toBe("Há produto lacrado: reabra o lacrado para excluir a OC");
  });
  it("(d) o Salvar dos OUTROS produtos passa: o lacrado vai com a pedida, a quantidade e as variantes do servidor; as etapas seguem", async () => {
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    await abrir("Blusa Lia");
    await digitar(campo("item:B:valor_unitario_m1") as HTMLInputElement, "77");
    await clicar(botao("Salvar"));
    await tick(20);
    const c = chamadas("salvar_oc_importado_itens");
    expect(c).toHaveLength(1);
    const its = c[0][1]._itens;
    expect(its[0].qtd_total).toBe(10);
    expect(its[0].grade_detalhe["1"]["36|PP"].pedida).toBe(5);
    expect(its[0].variantes).toEqual([{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }]);
    expect(its[0].grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
    expect(its[1].valor_unitario_m1).toBe(77);
    expect(c[0][1]._etapas).toHaveLength(2);
    expect(onSaved).toHaveBeenCalled();
  });
  it("(h) recusa lacrado_pedido_travado no Salvar: toast com o texto, relê a OC, a pedida volta, o resto do rascunho fica, e o 2º Salvar passa", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await abrir("Vestido Midi");
    await digitar(campo("item:A:qtd_total") as HTMLInputElement, "12");
    await digitar(campo("item:A:peso_kg") as HTMLInputElement, "0,9");
    // (E2) a pedida digitada segue a proporção 1:1 do item (6+6 = 12 = a quantidade total): fora dela o Salvar fica travado na própria tela e a recusa do lacre nem seria alcançada
    await digitar(campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement, "6");
    await digitar(campo("item:A:grade:pedida:1:38|P") as HTMLInputElement, "6");
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "Vestido Midi" } }));
    await clicar(botao("Salvar"));
    await tick(60);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido Midi: Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.");
    expect(invalida.mock.calls.some((c) => JSON.stringify((c[0] as any)?.queryKey) === JSON.stringify(["oc-importado", "oc1"]))).toBe(true);
    expect((campo("item:A:qtd_total") as HTMLInputElement).value).toBe("10");
    expect((campo("item:A:qtd_total") as HTMLInputElement).disabled).toBe(true);
    expect((campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement).value).toBe("5");
    expect((campo("item:A:peso_kg") as HTMLInputElement).value).toMatch(/0[,.]9/);
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')?.textContent).toBe(lacrado.textoPedidoLacrado({ porNome: "Ana" }));
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning).toHaveBeenCalledWith("Vestido Midi foi lacrado por Ana: as mudanças no pedido dele foram desfeitas.");
    expect(onClose).not.toHaveBeenCalled();
    await clicar(botao("Salvar"));
    await tick(40);
    const c = chamadas("salvar_oc_importado_itens");
    expect(c).toHaveLength(2);
    expect(c[1][1]._itens[0].qtd_total).toBe(10);
    expect(c[1][1]._itens[0].grade_detalhe["1"]["36|PP"].pedida).toBe(5);
    expect(c[1][1]._itens[0].peso_kg).toBe(0.9);
    expect(onSaved).toHaveBeenCalled();
  });
  it("(g) a OC é relida por outro motivo: o lacre novo desfaz só a pedida, com 1 aviso; sem mudança de pedida só liga a faixa", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:qtd_total") as HTMLInputElement, "15");
    await digitar(campo("item:A:nome_produto") as HTMLInputElement, "Vestido Midi Novo");
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-importado", "oc1"] }); });
    await tick(40);
    expect((campo("item:A:qtd_total") as HTMLInputElement).value).toBe("10");
    expect((campo("item:A:nome_produto") as HTMLInputElement).value).toBe("Vestido Midi Novo");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning.mock.calls[0][0]).toContain("Vestido Midi Novo foi lacrado por Ana");
    expect(chamadas("salvar_oc_importado_itens")).toHaveLength(0);
  });
  it("(g) sem mudança na pedida o lacre novo só liga a faixa: nenhum aviso", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:desconto_pct") as HTMLInputElement, "3");
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-importado", "oc1"] }); });
    await tick(40);
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeTruthy();
    expect(toastMock.warning).not.toHaveBeenCalled();
    expect((campo("item:A:desconto_pct") as HTMLInputElement).value).toMatch(/3/);
  });
  it("(h) recusa lacrado_pedido_travado no RECEBER: mesmo caminho (toast com o texto e a releitura)", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1, { data_entrega: "2026-10-06", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:qtd_total") as HTMLInputElement, "12");
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1, { data_entrega: "2026-10-06", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2)]);
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "42501", message: "lacrado_pedido_travado", details: "", hint: "Vestido Midi" } }));
    await clicar(botao("Marcar este produto como recebido"));
    await clicar(botao("Confirmar recebimento"));
    await tick(60);
    expect(chamadas("receber_item_oc_importado")).toHaveLength(1);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido Midi: Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
    expect((campo("item:A:qtd_total") as HTMLInputElement).value).toBe("10");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
  });
  it("(i) 'Adicionar produto' lista produto lacrado normalmente; a recusa lacrado_pedido_difere vira toast e o item pendente continua na lista", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    dados.tabelas.produtos_importados = [{
      id: "px", nome: "Short Zoe", ref: "R-px", grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null, empresa_id: "f1", representante_id: null,
      ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1, "38|P": 1 }, qtd_total: 20, moeda_compra: "RMB", moeda_intermediaria: "USD",
      valor_unitario_m1: 40, cotacao_ref: 5, peso_kg: 0.3, transporte_m2: 10, desconto_pct: 0, cotacao_final: 5.5, foto_url: null,
      grupo: { nome: "Feminino" }, modelo: { fotos_modelo: [], ...LACRE_ANA },
      produto_importado_variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 20 }],
      produto_importado_etapas: [{ ordem: 1, rotulo: "Total", base: "mercadoria", percentual: 100, data_vencimento: null, cotacao: 5 }],
      ocs_importado_itens: [],
    }];
    await montarDialog();
    await clicar(botao("Adicionar produto"));
    expect(texto()).toContain("Short Zoe");
    await clicar(document.querySelector('button[role="checkbox"][aria-label="Adicionar Short Zoe"]'));
    await clicar(botao("Adicionar 1 produto"));
    expect(cabecalhoItem("Short Zoe")).toBeTruthy();
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "P0001", message: "lacrado_pedido_difere", details: "Ana", hint: "Short Zoe" } }));
    await clicar(botao("Salvar"));
    await tick(40);
    expect(toastMock.error).toHaveBeenCalledWith(lacrado.textoPedidoDifere("Short Zoe"));
    expect(cabecalhoItem("Short Zoe")).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(toastMock.warning).not.toHaveBeenCalled();
  });
  it("o assistente de pedido em lote do Importado passa o erro por mensagemErro (a recusa chega traduzida)", () => {
    expect(ler("src/components/shared/PedidoOcLoteWizard.tsx")).toContain('mensagemErro(e, "Não foi possível criar os pedidos.")');
    expect(mensagemErro({ code: "P0001", message: "lacrado_pedido_difere", details: "Ana", hint: "Short Zoe" }, "Não foi possível criar os pedidos.")).toBe(lacrado.textoPedidoDifere("Short Zoe"));
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(j) card do produto Importado: desvincular da OC", () => {
  const oc = (over: Record<string, unknown> = {}) => ({
    id: "oc1", numero: "SHEDIV-00123", status: "encomendado" as const, nProdutos: 1, qtd_total: 10, valor_unitario_real: 50, grade_detalhe: grade(), ...over,
  });
  const props = (o: Record<string, unknown> = {}) => ({
    familia: "importado" as const, produto: { id: "prod-A", empresaId: "f1" }, oc: oc(), podeVerValor: true, onFazerPedido: vi.fn(), onVinculada: vi.fn(), ...o,
  });
  it("produto lacrado com pedido: 'Desvincular OC' desabilitado com o motivo; sem a prop, lê o lacre do card do produto importado", async () => {
    await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: true, em: null, porNome: "Ana" } })));
    expect(botao("Desvincular OC")!.disabled).toBe(true);
    expect(botao("Desvincular OC")!.title).toBe(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC);
    await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null;
    // sem a prop o lacre vale como aberto e a seção não consulta o banco (o card passa o lacre — fix 8b M3)
    dados.tabelas.produtos_importados = { modelo: { lacrado: true, lacrado_por_nome: "Ana" } };
    await montarEl(createElement(OcVinculadaSecao as any, props()));
    await tick(20);
    expect(botao("Desvincular OC")!.disabled).toBe(false);
  });
  it("(fix 8b M2/M4) tela com o lacre velho: o banco recusa o Desvincular — o texto é o de 'tirar da OC' e o cache é refeito", async () => {
    rpcMock.mockImplementation(async (nome: string) =>
      nome === "vincular_oc_importado" ? { data: null, error: { code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "Vestido" } } : { data: null, error: null });
    const qc = await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: false, em: null, porNome: null } })));
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await clicar(botao("Desvincular OC"));
    await tick(20);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido está lacrado por Ana. Reabra o lacrado para tirar da OC.");
    expect(invalida.mock.calls.some((c) => JSON.stringify((c[0] as any)?.queryKey) === JSON.stringify(["ocs_importado"]))).toBe(true);
  });
  it("produto aberto, ou lacrado sem peça pedida: desvincula como hoje; 'Vincular' e 'Fazer pedido' seguem habilitados", async () => {
    await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: false, em: null, porNome: null } })));
    expect(botao("Desvincular OC")!.disabled).toBe(false);
    await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null;
    await montarEl(createElement(OcVinculadaSecao as any, props({ oc: null, lacre: { lacrado: true, em: null, porNome: "Ana" } })));
    expect(botao("Vincular a uma OC existente")!.disabled).toBe(false);
    expect(botao("Fazer pedido deste produto")!.disabled).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Correções da 8B (revisão I1 + M1), espelho do Acabado: produto lacrado com o item JÁ RECEBIDO.
// Só a pedida e a quantidade voltam ao servidor em qualquer status; variantes e proporção do item RECEBIDO ficam como a pessoa digitou.
describe("fix 8b I1: item lacrado JÁ RECEBIDO (Importado) — variantes e proporção livres; pedida e quantidade seguem voltando", () => {
  const rec = (over: Record<string, unknown> = {}) =>
    itens.itemDeRow(itemLacrado("A", "Vestido", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5), ...over }));
  const VERDE = [{ ordem: 1, cor_id: "verde", cor_apelido_id: "ap", peso: 3, qtd: 99 }];
  const AZUL = [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }];
  const PROP = { "36|PP": 5, "38|P": 0 };
  const cab = {
    numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", moeda_compra: "RMB", moeda_intermediaria: "USD",
    cotacao_ref: 5, cotacao_final: 5.5, etapas: [], data_nota_entrada: "", anexo_pedido_url: null,
  } as any;

  it("payload: recebido + lacrado manda cor/peso/proporção digitados; quantidade e pedida saem como o servidor tem", () => {
    const mexido: any = {
      ...rec(), variantes: VERDE, grade_proporcao: PROP, qtd_total: 14,
      grade: { "1": { "36|PP": { pedida: 9, recebida: 4, defeito: 1 }, "38|P": { pedida: 5, recebida: 5, defeito: 0 } } },
    };
    const p: any = itens.itemParaPayload(mexido, rec());
    expect(p.variantes).toEqual(VERDE);
    expect(p.grade_proporcao).toEqual(PROP);
    expect(p.qtd_total).toBe(10);
    expect(p.grade_detalhe["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 4, defeito: 1 });
  });
  it("payload: o item lacrado ainda ENCOMENDADO segue mandando variantes e proporção do servidor", () => {
    const enc = itens.itemDeRow(itemLacrado("A", "Vestido", 1));
    const p: any = itens.itemParaPayload({ ...enc, variantes: VERDE, grade_proporcao: PROP } as any, enc);
    expect(p.variantes).toEqual(AZUL);
    expect(p.grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
  });
  const rodar = (live: any, touchedGrade: string[] = []) =>
    colab.mesclarOcItens({
      base: colab.baseDe(cab, [rec()]), live: { draft: cab, items: [live] }, fresh: { draft: cab, items: [rec()] },
      touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set(touchedGrade),
    });
  it("merge: a cor/peso/proporção digitados ficam, sem aviso", () => {
    const r = rodar({ ...rec(), variantes: VERDE, grade_proporcao: PROP });
    expect((r.items[0] as any).variantes).toEqual(VERDE);
    expect((r.items[0] as any).grade_proporcao).toEqual(PROP);
    expect(r.desfeitos).toEqual([]);
  });
  it("merge: com a pedida e a quantidade mexidas também, elas voltam e a cor digitada fica", () => {
    const r = rodar(
      { ...rec(), variantes: VERDE, qtd_total: 14, grade: { "1": { "36|PP": { pedida: 9, recebida: 5, defeito: 0 }, "38|P": { pedida: 5, recebida: 5, defeito: 0 } } } },
      ["item:A:grade:1:36|PP:pedida"],
    );
    const a: any = r.items[0];
    expect(a.qtd_total).toBe(10);
    expect(a.grade["1"]["36|PP"].pedida).toBe(5);
    expect(a.variantes).toEqual(VERDE);
    expect(r.limparCelulas).toEqual(["item:A:grade:1:36|PP:pedida"]);
  });
  it("merge: o item lacrado ENCOMENDADO segue devolvendo variantes e proporção ao servidor", () => {
    const aberto = itens.itemDeRow(itemRow("A", "Vestido", 1));
    const r = colab.mesclarOcItens({
      base: colab.baseDe(cab, [aberto]), live: { draft: cab, items: [{ ...aberto, variantes: VERDE } as any] },
      fresh: { draft: cab, items: [itens.itemDeRow(itemLacrado("A", "Vestido", 1))] },
      touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
    });
    expect((r.items[0] as any).variantes).toEqual(AZUL);
  });
  it("a tela: no item recebido e lacrado as variantes seguem habilitadas; o peso digitado vai no Salvar e sobrevive à releitura", async () => {
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    await abrir("Vestido Midi");
    expect((campo("item:A:variante:1:peso") as HTMLInputElement).disabled).toBe(false);
    expect((campo("item:A:qtd_total") as HTMLInputElement).disabled).toBe(true);
    await digitar(campo("item:A:variante:1:peso") as HTMLInputElement, "3");
    dados.tabelas.ocs_importado = ocBase(
      [itemLacrado("A", "Vestido Midi", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2, { valor_unitario_m1: 51 })],
      { rev: 6 },
    );
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-importado", "oc1"] }); });
    await tick(40);
    expect((campo("item:A:variante:1:peso") as HTMLInputElement).value).toBe("3");
    expect(toastMock.warning).not.toHaveBeenCalled();
    await clicar(botao("Salvar"));
    await tick(20);
    const c = chamadas("salvar_oc_importado_itens");
    expect(c).toHaveLength(1);
    const a = c[0][1]._itens[0];
    expect(a.variantes[0].peso).toBe(3);
    expect(a.qtd_total).toBe(10);
    expect(a.grade_detalhe["1"]["36|PP"].pedida).toBe(5);
  });
});

describe("fix 8b M1 (Importado): o lacre chega com conflito pendente da pedida/quantidade", () => {
  const cab = {
    numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", moeda_compra: "RMB", moeda_intermediaria: "USD",
    cotacao_ref: 5, cotacao_final: 5.5, etapas: [], data_nota_entrada: "", anexo_pedido_url: null,
  } as any;
  const A0 = () => itens.itemDeRow(itemRow("A", "Vestido Midi", 1));
  it("o merge devolve os ids cuja pedida voltou ao servidor", () => {
    const r = colab.mesclarOcItens({
      base: colab.baseDe(cab, [A0()]), live: { draft: cab, items: [{ ...A0(), qtd_total: 12 } as any] }, fresh: { draft: cab, items: [itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1))] },
      touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
    });
    expect(r.pedidaDevolvidaIds).toEqual(["A"]);
  });
  it("conflito de LINHA só pela quantidade some; com outro campo ainda diferente (valor) fica", () => {
    const fresh: any = { ...itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1)), qtd_total: 15 };
    const rodar = (live: any) => colab.mesclarOcItens({
      base: colab.baseDe(cab, [A0()]), live: { draft: cab, items: [live] }, fresh: { draft: cab, items: [fresh] },
      touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
    });
    expect(rodar({ ...A0(), qtd_total: 12 }).conflitos.some((c) => c.path === "linha:A")).toBe(false);
    expect(rodar({ ...A0(), qtd_total: 12, valor_unitario_m1: 55 }).conflitos.some((c) => c.path === "linha:A")).toBe(true);
  });
  it("a tela: conflito de célula da pedida pendente antes do lacre some com ele e o Salvar destrava", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement, "7");
    const gradeSrv = { "1": { "36|PP": { pedida: 6, recebida: 0, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } };
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1, { grade_detalhe: gradeSrv, qtd_total: 11 }), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-importado", "oc1"] }); });
    await tick(40);
    expect(botao("Salvar")!.disabled).toBe(true);
    dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1, { grade_detalhe: gradeSrv, qtd_total: 11 }), itemRow("B", "Blusa Lia", 2)], { rev: 7 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-importado", "oc1"] }); });
    await tick(40);
    expect((campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement).value).toBe("6");
    expect(botao("Salvar")!.disabled).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 2ª rodada da 8B (re-revisão, Importado — espelho do arquivo do Acabado): em produto lacrado a cor COM PEDIDO não sai nem no item já recebido (lixinho escondido + rede de segurança no payload e na
// releitura); "Adicionar variante" no recebido e lacrado vale o mesmo que sem lacre; Excluir/Tirar recusados pelo lacre dizem o certo.
describe("fix 8b 2ª rodada: item lacrado já recebido — a cor com pedido não sai", () => {
  const VAR1 = { ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 };
  const VAR2 = { ordem: 2, cor_id: "verde", cor_apelido_id: null, peso: 1, qtd: 5 };
  const VAR3 = { ordem: 3, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 0 };
  const celulas = (ped: [number, number], rec = 5) => ({ "36|PP": { pedida: ped[0], recebida: rec, defeito: 0 }, "38|P": { pedida: ped[1], recebida: rec, defeito: 0 } });
  const gradeDuas = (rec = 5) => ({ "1": celulas([5, 5], rec), "2": celulas([3, 2], rec) });
  const RECEBIDO = { status: "recebido", data_entrega: "2026-10-05" };
  /** Recebido com as cores 1 e 2, as duas com pedido. */
  const recDuas = (lacre = true, over: Record<string, unknown> = {}) =>
    itens.itemDeRow((lacre ? itemLacrado : itemRow)("A", "Vestido", 1, { ...RECEBIDO, variantes: [VAR1, VAR2], qtd_total: 15, grade_detalhe: gradeDuas(), ...over }));
  /** Recebido com a cor 1 (pedido) e a 3 (sem pedido nenhum, e sem linha na grade). */
  const recComSemPedido = (lacre = true, over: Record<string, unknown> = {}) =>
    itens.itemDeRow((lacre ? itemLacrado : itemRow)("A", "Vestido", 1, { ...RECEBIDO, variantes: [VAR1, VAR3], grade_detalhe: grade(5), ...over }));

  describe("payload (itemParaPayload)", () => {
    it("rede de segurança: a cor com pedido que sumiu do rascunho volta no payload, com a linha da grade (recebida da base) — e as outras cores digitadas ficam", () => {
      const meu: any = { ...recDuas(), variantes: [{ ...VAR1, peso: 3 }], grade: { "1": celulas([5, 5], 4) } };
      const p: any = itens.itemParaPayload(meu, recDuas());
      expect(p.variantes).toEqual([{ ...VAR1, peso: 3 }, VAR2]);
      expect(p.grade_detalhe["1"]).toEqual(celulas([5, 5], 4));
      expect(p.grade_detalhe["2"]).toEqual(celulas([3, 2], 5));
      expect(p.qtd_total).toBe(15);
    });
    it("tirar a cor SEM pedido: sai das variantes e da grade, igual a um item sem lacre (o lacre não segura nem solta mais)", () => {
      const rascunho = { variantes: [VAR1], grade: grade(5) } as any;
      const lac: any = itens.itemParaPayload({ ...recComSemPedido(), ...rascunho }, recComSemPedido());
      const aberto: any = itens.itemParaPayload({ ...recComSemPedido(false), ...rascunho }, recComSemPedido(false));
      expect(lac.variantes).toEqual([VAR1]);
      for (const k of ["variantes", "grade_detalhe", "qtd_total", "grade_proporcao"]) expect(lac[k], k).toEqual(aberto[k]);
      expect(Object.keys(lac.grade_detalhe)).toEqual(["1"]);
    });
    it("tirar a cor sem pedido cuja linha da grade existe zerada: a linha também sai (sem linha solta sem variante); o banco decide, como sem lacre", () => {
      const base = recComSemPedido(true, { grade_detalhe: { ...grade(5), "3": celulas([0, 0], 0) } });
      const baseAberto = recComSemPedido(false, { grade_detalhe: { ...grade(5), "3": celulas([0, 0], 0) } });
      const rascunho = { variantes: [VAR1], grade: grade(5) } as any;
      const lac: any = itens.itemParaPayload({ ...base, ...rascunho }, base);
      const aberto: any = itens.itemParaPayload({ ...baseAberto, ...rascunho }, baseAberto);
      expect(Object.keys(lac.grade_detalhe)).toEqual(["1"]);
      expect(lac.grade_detalhe).toEqual(aberto.grade_detalhe);
    });
    it("'Adicionar variante' no item recebido e lacrado: a cor nova vai sem pedida e sem linha na grade — o payload é igual ao do item sem lacre, e o pedido não muda", () => {
      const rascunho = { variantes: [VAR1, VAR2, VAR3] } as any;
      const lac: any = itens.itemParaPayload({ ...recDuas(), ...rascunho }, recDuas());
      const aberto: any = itens.itemParaPayload({ ...recDuas(false), ...rascunho }, recDuas(false));
      expect(lac.variantes).toEqual([VAR1, VAR2, VAR3]);
      for (const k of ["variantes", "grade_detalhe", "qtd_total", "grade_proporcao"]) expect(lac[k], k).toEqual(aberto[k]);
      expect(Object.keys(lac.grade_detalhe).sort()).toEqual(["1", "2"]);
      expect(ocLib.pedidoDifere({ qtd_total: lac.qtd_total, grade: lac.grade_detalhe }, recDuas())).toBe(false);
    });
    it("o lacrado ainda ENCOMENDADO segue mandando as variantes do servidor (a rede de segurança não muda a outra metade)", () => {
      const enc = itens.itemDeRow(itemLacrado("A", "Vestido", 1, { variantes: [VAR1, VAR2], qtd_total: 15, grade_detalhe: gradeDuas(0) }));
      const p: any = itens.itemParaPayload({ ...enc, variantes: [VAR1] } as any, enc);
      expect(p.variantes).toEqual([VAR1, VAR2]);
    });
  });

  describe("merge (mesclarOcItens): o servidor traz o item recebido e lacrado", () => {
    const cab = {
      numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", moeda_compra: "RMB", moeda_intermediaria: "USD",
      cotacao_ref: 5, cotacao_final: 5.5, etapas: [], data_nota_entrada: "", anexo_pedido_url: null,
    } as any;
    const rodar = (live: any, over: { baseItem?: any; fresh?: any; lacrouAgora?: boolean } = {}) => {
      const aberto = recDuas(false);
      return colab.mesclarOcItens({
        base: colab.baseDe(cab, [over.baseItem ?? aberto]), live: { draft: cab, items: [live] }, fresh: { draft: cab, items: [over.fresh ?? recDuas(true)] },
        touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
      });
    };
    it("o lacre chega e a pessoa tinha tirado a cor com pedido: ela volta, a outra cor digitada fica, e conta como 'desfeito' (1 aviso)", () => {
      const live: any = { ...recDuas(false), variantes: [{ ...VAR1, peso: 3 }], grade: { "1": celulas([5, 5], 5) } };
      const r = rodar(live);
      const a: any = r.items[0];
      expect(a.variantes).toEqual([{ ...VAR1, peso: 3 }, VAR2]);
      expect(a.grade["2"]).toEqual(celulas([3, 2], 5));
      expect(r.desfeitos.map((d) => d.id)).toEqual(["A"]);
      expect(r.pedidaDevolvidaIds).toEqual(["A"]);
    });
    it("a cor com pedido sumiu mas o lacre JÁ estava na tela: volta em silêncio (sem novo aviso)", () => {
      const live: any = { ...recDuas(true), variantes: [VAR1], grade: { "1": celulas([5, 5], 5) } };
      const r = rodar(live, { baseItem: recDuas(true) });
      expect((r.items[0] as any).variantes).toEqual([VAR1, VAR2]);
      expect(r.desfeitos).toEqual([]);
    });
    it("cor nova (sem pedido) que a pessoa adicionou no recebido e lacrado: fica, sem aviso", () => {
      const live: any = { ...recDuas(true), variantes: [VAR1, VAR2, VAR3] };
      const r = rodar(live, { baseItem: recDuas(true) });
      expect((r.items[0] as any).variantes).toEqual([VAR1, VAR2, VAR3]);
      expect(r.desfeitos).toEqual([]);
    });
  });

  describe("a tela da OC", () => {
    const lixos = () => Array.from(document.querySelectorAll('[aria-label="Remover variante"]'));
    const abrirA = async (lacre: boolean, its: Record<string, unknown> = {}) => {
      const item = (lacre ? itemLacrado : itemRow)("A", "Vestido Midi", 1, { ...RECEBIDO, ...its });
      dados.tabelas.ocs_importado = ocBase([item, itemRow("B", "Blusa Lia", 2)]);
      const qc = await montarDialog();
      await abrir("Vestido Midi");
      return qc;
    };
    const DUAS = { variantes: [VAR1, VAR2], qtd_total: 15, grade_detalhe: gradeDuas() };
    const COM_SEM = { variantes: [VAR1, VAR3], grade_detalhe: grade(5) };
    it("recebido e lacrado: a cor COM pedido não tem lixinho (e diz por quê); a cor sem pedido tem", async () => {
      await abrirA(true, COM_SEM);
      expect(lixos()).toHaveLength(1);
      expect(campo("item:A:variante:3:peso")!.closest("[data-testid=linha-variante]")!.querySelector('[aria-label="Remover variante"]')).not.toBeNull();
      const marca = document.querySelectorAll('[data-testid="variante-lacrada"]');
      expect(marca).toHaveLength(1);
      expect(campo("item:A:variante:1:peso")!.closest("[data-testid=linha-variante]")!.contains(marca[0])).toBe(true);
      expect((marca[0] as HTMLElement).title).toBe(lacrado.MOTIVO_LACRADO_VARIANTE_NAO_SAI);
    });
    it("recebido e lacrado com as DUAS cores com pedido: nenhum lixinho; os campos de cor/peso seguem habilitados como hoje", async () => {
      await abrirA(true, DUAS);
      expect(lixos()).toHaveLength(0);
      expect(document.querySelectorAll('[data-testid="variante-lacrada"]')).toHaveLength(2);
      expect((campo("item:A:variante:2:peso") as HTMLInputElement).disabled).toBe(false);
    });
    it("recebido SEM lacre: lixinho em todas as cores, sem a marca (nada muda sem lacre)", async () => {
      await abrirA(false, DUAS);
      expect(lixos()).toHaveLength(2);
      expect(document.querySelectorAll('[data-testid="variante-lacrada"]')).toHaveLength(0);
    });
    it("lacrado e ainda encomendado: sem lixinho (tudo cinza, como já era) e sem a marca extra", async () => {
      await abrirA(true, { ...DUAS, status: "encomendado", data_entrega: null, grade_detalhe: gradeDuas(0) });
      expect(lixos()).toHaveLength(0);
      expect(document.querySelectorAll('[data-testid="variante-lacrada"]')).toHaveLength(0);
    });
    it("tirar a cor sem pedido e Salvar: sai das variantes e da grade; a cor com pedido, a quantidade e a pedida seguem como o servidor tem", async () => {
      await abrirA(true, COM_SEM);
      await clicar(campo("item:A:variante:3:peso")!.closest("[data-testid=linha-variante]")!.querySelector('[aria-label="Remover variante"]'));
      expect(campo("item:A:variante:3:peso")).toBeNull();
      await clicar(botao("Salvar"));
      await tick(20);
      const a = chamadas("salvar_oc_importado_itens")[0][1]._itens[0];
      expect(a.variantes.map((v: any) => v.ordem)).toEqual([1]);
      expect(Object.keys(a.grade_detalhe)).toEqual(["1"]);
      expect(a.qtd_total).toBe(10);
    });
    it("'Adicionar variante' no recebido e lacrado: habilitado como sem lacre; a cor nova entra sem pedido e o Salvar não muda o pedido", async () => {
      await abrirA(true, DUAS);
      expect(botao("Adicionar variante")!.disabled).toBe(false);
      await clicar(botao("Adicionar variante"));
      expect(campo("item:A:variante:3:peso")).not.toBeNull();
      expect((campo("item:A:variante:3:peso") as HTMLInputElement).disabled).toBe(false);
      // a cor nova ainda não tem pedido: pode sair
      expect(campo("item:A:variante:3:peso")!.closest("[data-testid=linha-variante]")!.querySelector('[aria-label="Remover variante"]')).not.toBeNull();
      await clicar(botao("Salvar"));
      await tick(20);
      const a = chamadas("salvar_oc_importado_itens")[0][1]._itens[0];
      expect(a.variantes.map((v: any) => v.ordem)).toEqual([1, 2, 3]);
      expect(a.qtd_total).toBe(15);
      expect(a.grade_detalhe["2"]).toEqual(celulas([3, 2], 5));
      expect(Object.keys(a.grade_detalhe).sort()).toEqual(["1", "2"]);
    });
    it("o lacre chega com a cor com pedido já tirada (recebido): a cor volta na tela, a outra cor digitada fica e 1 aviso diz que o pedido foi desfeito", async () => {
      const qc = await abrirA(false, DUAS);
      await clicar(campo("item:A:variante:2:peso")!.closest("[data-testid=linha-variante]")!.querySelector('[aria-label="Remover variante"]'));
      await digitar(campo("item:A:variante:1:peso") as HTMLInputElement, "3");
      expect(campo("item:A:variante:2:peso")).toBeNull();
      dados.tabelas.ocs_importado = ocBase([itemLacrado("A", "Vestido Midi", 1, { ...RECEBIDO, ...DUAS }), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
      await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-importado", "oc1"] }); });
      await tick(40);
      expect(campo("item:A:variante:2:peso")).not.toBeNull();
      expect((campo("item:A:variante:1:peso") as HTMLInputElement).value).toBe("3");
      expect(toastMock.warning).toHaveBeenCalledTimes(1);
      expect(toastMock.warning).toHaveBeenCalledWith("Vestido Midi foi lacrado por Ana: as mudanças no pedido dele foram desfeitas.");
      expect(lixos()).toHaveLength(0);
    });
  });
});

describe("fix 8b 2ª rodada: textos de Excluir OC e de Tirar da OC recusados pelo lacre", () => {
  const ERRO = { code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "Vestido Midi" };
  it("(M0 e M1) as listas, ao excluir com a recusa do lacre, usam o texto com produto e quem lacrou e refazem a lista E a consulta da OC aberta", () => {
    for (const [arq, lista, oc] of [["entrada-saida.oc-p-importado.tsx", "ocs_importado", "oc-importado"]] as const) {
      const rota = ler(`src/routes/_authenticated/${arq}`);
      const mut = rota.slice(rota.indexOf("const deleteMutation"), rota.indexOf("const pedirExcluir"));
      expect(mut).toContain("mensagemRecusaExcluirOc(e)");
      expect(mut).toMatch(new RegExp(`if \\(recusa\\) \\{[\\s\\S]*?queryKey: \\["${lista}"\\][\\s\\S]*?queryKey: \\["${oc}"\\]`));
      expect(mut).toContain('toast.error(recusa ?? mensagemErro(e, "Erro ao excluir."))');
    }
  });
  it("(M2) 'Tirar da OC' recusado pelo lacre (a tela estava com o lacre velho): o toast é o de tirar, não o de mudar o pedido; a OC é relida", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await abrir("Vestido Midi");
    await clicar(botao("Tirar da OC"));
    const confirmar = botoes().filter((b) => b.textContent?.trim() === "Tirar da OC").pop()!;
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: ERRO }));
    await clicar(confirmar);
    await tick(40);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido Midi está lacrado por Ana. Reabra o lacrado para tirar da OC.");
    expect(invalida.mock.calls.some((c) => JSON.stringify((c[0] as any)?.queryKey) === JSON.stringify(["oc-importado", "oc1"]))).toBe(true);
  });
  it("(M2) o mesmo erro no Salvar comum segue com o texto de mudar o pedido", async () => {
    dados.tabelas.ocs_importado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:valor_unitario_m1") as HTMLInputElement, "60");
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: ERRO }));
    await clicar(botao("Salvar"));
    await tick(40);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido Midi: Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.");
  });
});
