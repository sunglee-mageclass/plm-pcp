// @vitest-environment happy-dom
// Lacrado (dez/2026) — OC do produto COMPRADO (Acabado) espelha o pedido travado no banco (migration 20261231510000, D12 a D14).
// O banco recusa mudar a PEDIDA e a quantidade total do item da OC cujo produto tem card lacrado (`lacrado_pedido_travado`, 42501) e recusa um
// pedido que nasceria diferente da grade lacrada (`lacrado_pedido_difere`, P0001). Aqui só a tela: textos, leitura do lacre, o que fica cinza,
// o que segue livre, o payload do Salvar e o que acontece quando o lacre chega com a aba aberta (nada fica preso: só a pedida e a quantidade voltam).
// Importado: `lacrado-oc-importado.test.ts`.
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
const { mensagemErro, mensagemLacrado } = await import("@/lib/erro-mensagem");
const ocLib = await import("@/lib/lacrado-oc");
const multi = await import("@/lib/oc-multi-itens");
const itens = await import("@/components/oc-p-acabado/itens");
const queriesPa = await import("@/components/oc-p-acabado/queries");
const colab = await import("@/components/oc-p-acabado/colab-itens");
const { OcPaItem } = await import("@/components/oc-p-acabado/OcPaItem");
const { OcPaDialog } = await import("@/components/oc-p-acabado/OcPaDialog");
const { OcVinculadaSecao } = await import("@/components/shared/OcVinculadaProduto");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

const ler = (p: string) => readFileSync(p, "utf8");

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────
const grade = (rec = 0) => ({ "1": { "36|PP": { pedida: 5, recebida: rec, defeito: 0 }, "38|P": { pedida: 5, recebida: rec, defeito: 0 } } });
const LACRE_ANA = { lacrado: true, lacrado_por_nome: "Ana" };
const itemRow = (id: string, nome: string, ordem: number, over: Record<string, unknown> = {}, modelo: Record<string, unknown> = { fotos_modelo: [] }) => ({
  id, ordem, produto_acabado_id: `prod-${id}`, nome_produto: nome, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1, "38|P": 1 },
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }],
  qtd_total: 10, valor_unitario: 50, desconto_pct: 0, grade_detalhe: grade(), status: "encomendado",
  data_entrega: null, nota_fiscal: null, responsavel_recebimento_id: null, devolucao: null, revisao: null,
  produto: { ref: `REF-${id}`, modelo }, ...over,
});
const itemLacrado = (id: string, nome: string, ordem: number, over: Record<string, unknown> = {}, lac: Record<string, unknown> = LACRE_ANA) =>
  itemRow(id, nome, ordem, over, { fotos_modelo: [], ...lac });
const ocBase = (its: unknown[], over: Record<string, unknown> = {}) => ({
  id: "oc1", numero: "BELDIV-00123", status: "encomendado", rev: 5, empresa_id: "f1", representante_id: null,
  data_pedido: "2026-10-02", data_prevista: "2026-10-20", data_entrega: null, prazo_pagamento: "30", parcelas_entrega: 1,
  data_nota_entrada: "2026-10-05", anexo_pedido_url: null, itens: its, ...over,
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
  const empresas = [{ id: "f1", nome_fantasia: "Bella Malhas", representantes: [] }];
  await act(async () => {
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement(OcPaDialog, { ocId, empresas, onClose, onSaved, onDelete })));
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
describe("textos do pedido travado (lacrado.ts)", () => {
  it("textoPedidoLacrado: com e sem o nome de quem lacrou (lacrado antigo)", () => {
    expect(lacrado.textoPedidoLacrado({ porNome: "Fulano" })).toBe("Pedido travado: produto lacrado por Fulano. Para mudar o pedido, reabra o lacrado.");
    expect(lacrado.textoPedidoLacrado({ porNome: null })).toBe("Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
    expect(lacrado.textoPedidoLacrado({ porNome: "  " })).toBe("Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
  });
  it("textoPedidoDifere: com e sem o nome do produto", () => {
    expect(lacrado.textoPedidoDifere("Vestido X")).toBe("O pedido de Vestido X sairia diferente da grade lacrada. Reabra o lacrado, acerte a quantidade do produto ou a grade e feche de novo.");
    expect(lacrado.textoPedidoDifere(null)).toBe("O pedido deste produto sairia diferente da grade lacrada. Reabra o lacrado, acerte a quantidade do produto ou a grade e feche de novo.");
    expect(lacrado.textoPedidoDifere("")).toContain("O pedido deste produto sairia");
  });
  it("motivos de tirar o produto e de excluir a OC", () => {
    expect(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC).toBe("Produto lacrado: reabra o lacrado para tirar da OC");
    expect(lacrado.MOTIVO_LACRADO_NAO_EXCLUI_OC).toBe("Há produto lacrado: reabra o lacrado para excluir a OC");
  });
  it("aviso quando o lacre chega e a tela devolve só a pedida: nomeia o produto e, se houver, quem fechou", () => {
    expect(lacrado.textoPedidoDesfeitoPeloLacre("Vestido X", null)).toBe("Vestido X foi lacrado: as mudanças no pedido dele foram desfeitas.");
    expect(lacrado.textoPedidoDesfeitoPeloLacre("Vestido X", "Ana")).toBe("Vestido X foi lacrado por Ana: as mudanças no pedido dele foram desfeitas.");
    expect(lacrado.textoPedidoDesfeitoPeloLacre("", null)).toBe("O produto foi lacrado: as mudanças no pedido dele foram desfeitas.");
  });
});

describe("lacrado_card_excluir (480000): texto de quem tenta excluir o card de um produto lacrado", () => {
  const excluir = (over: Record<string, unknown> = {}) => ({ code: "42501", message: "lacrado_card_excluir", details: "Ana", hint: "Vestido X", ...over });
  it("textoCardLacradoNaoExclui: com e sem o nome de quem fechou", () => {
    expect(lacrado.textoCardLacradoNaoExclui({ porNome: "Ana" })).toBe("Este produto está fechado (Lacrado) por Ana. Reabra o lacrado para excluir.");
    expect(lacrado.textoCardLacradoNaoExclui({ porNome: null })).toBe("Este produto está fechado (Lacrado). Reabra o lacrado para excluir.");
    expect(lacrado.textoCardLacradoNaoExclui({ porNome: " " })).toBe("Este produto está fechado (Lacrado). Reabra o lacrado para excluir.");
  });
  it("o nome do produto (HINT) vem na frente e quem fechou (DETAIL) entra no texto; DETAIL e HINT podem vir vazios", () => {
    expect(mensagemLacrado(excluir())).toBe("Vestido X: Este produto está fechado (Lacrado) por Ana. Reabra o lacrado para excluir.");
    expect(mensagemErro(excluir(), "Erro ao excluir")).toBe("Vestido X: Este produto está fechado (Lacrado) por Ana. Reabra o lacrado para excluir.");
    expect(mensagemLacrado(excluir({ details: "" }))).toBe("Vestido X: Este produto está fechado (Lacrado). Reabra o lacrado para excluir.");
    expect(mensagemLacrado(excluir({ hint: "" }))).toBe("Este produto está fechado (Lacrado) por Ana. Reabra o lacrado para excluir.");
    expect(mensagemLacrado(excluir({ details: null, hint: null }))).toBe("Este produto está fechado (Lacrado). Reabra o lacrado para excluir.");
  });
  it("embrulhado em error.details/hint também traduz; código errado ou nome parecido não", () => {
    expect(mensagemLacrado({ error: { code: "42501", message: "lacrado_card_excluir", details: "Ana", hint: "Vestido X" } })).toContain("Vestido X: Este produto está fechado");
    expect(mensagemLacrado({ code: "P0001", message: "lacrado_card_excluir" })).toBeNull();
    expect(mensagemLacrado({ code: "42501", message: "lacrado_card_excluir_x" })).toBeNull();
  });
});

describe("recusas do banco da 510000 viram texto em português", () => {
  const travado = (over: Record<string, unknown> = {}) => ({ code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "Vestido X", ...over });
  const difere = (over: Record<string, unknown> = {}) => ({ code: "P0001", message: "lacrado_pedido_difere", details: "Ana", hint: "Vestido X", ...over });
  it("lacrado_pedido_travado: nome do produto (HINT) na frente e quem lacrou (DETAIL) no texto", () => {
    expect(mensagemLacrado(travado())).toBe("Vestido X: Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.");
    expect(mensagemErro(travado(), "Erro ao salvar")).toBe("Vestido X: Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.");
  });
  it("lacrado_pedido_travado: lacrado antigo (DETAIL vazio) e sem HINT", () => {
    expect(mensagemLacrado(travado({ details: "" }))).toBe("Vestido X: Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
    expect(mensagemLacrado(travado({ hint: "" }))).toBe("Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.");
    expect(mensagemLacrado(travado({ details: null, hint: null }))).toBe("Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
  });
  it("lacrado_pedido_difere: o nome do produto vem do HINT", () => {
    expect(mensagemLacrado(difere())).toBe(lacrado.textoPedidoDifere("Vestido X"));
    expect(mensagemErro(difere(), "Erro")).toBe(lacrado.textoPedidoDifere("Vestido X"));
    expect(mensagemLacrado(difere({ hint: "" }))).toBe(lacrado.textoPedidoDifere(null));
  });
  it("o erro pode vir embrulhado (error.details/hint) e o código errado não traduz", () => {
    expect(mensagemLacrado({ error: { code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "Vestido X" } })).toContain("Vestido X: Pedido travado");
    expect(mensagemLacrado({ code: "P0001", message: "lacrado_pedido_travado" })).toBeNull();   // é 42501
    expect(mensagemLacrado({ code: "42501", message: "lacrado_pedido_difere" })).toBeNull();    // é P0001
    expect(mensagemLacrado({ code: "42501", message: "lacrado_pedido_travado_x" })).toBeNull();
  });
  it("as recusas antigas continuam iguais", () => {
    expect(mensagemLacrado({ code: "42501", message: "lacrado_grade_travada", details: "Ana" })).toBe(lacrado.textoGradeLacrada({ porNome: "Ana" }));
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("lacrado-oc.ts — contas puras da pedida", () => {
  const g = (c: Record<string, Record<string, number>>, rec = 0) =>
    Object.fromEntries(Object.entries(c).map(([o, t]) => [o, Object.fromEntries(Object.entries(t).map(([k, n]) => [k, { pedida: n, recebida: rec, defeito: 0 }]))]));
  it("itemTemPecaPedida: quantidade total OU alguma célula pedida > 0", () => {
    expect(ocLib.itemTemPecaPedida({ qtd_total: 10, grade: {} })).toBe(true);
    expect(ocLib.itemTemPecaPedida({ qtd_total: 0, grade: g({ "1": { P: 3 } }) })).toBe(true);
    expect(ocLib.itemTemPecaPedida({ qtd_total: 0, grade: g({ "1": { P: 0 } }) })).toBe(false);
    expect(ocLib.itemTemPecaPedida({ qtd_total: null })).toBe(false);
    expect(ocLib.itemTemPecaPedida({})).toBe(false);
  });
  it("gradeComPedidaDaBase: pedida da base, recebida e defeito do rascunho; célula que sumiu volta inteira; célula nova some da pedida", () => {
    const base = g({ "1": { "36|PP": 5, "38|P": 5 } });
    const rascunho = {
      "1": { "36|PP": { pedida: 9, recebida: 3, defeito: 1 } },                         // mexeu na pedida e digitou recebida/defeito; "38|P" sumiu
      "2": { "36|PP": { pedida: 4, recebida: 2, defeito: 0 } },                         // variante nova com pedida
    };
    const r = ocLib.gradeComPedidaDaBase(rascunho as any, base as any) as any;
    expect(r["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 3, defeito: 1 });
    expect(r["1"]["38|P"]).toEqual({ pedida: 5, recebida: 0, defeito: 0 });
    expect(r["2"]["36|PP"]).toEqual({ pedida: 0, recebida: 2, defeito: 0 });
  });
  it("gradeComPedidaDaBase não muda os objetos de entrada", () => {
    const base = g({ "1": { P: 5 } }); const rasc = g({ "1": { P: 8 } }, 2);
    const b0 = JSON.stringify(base); const r0 = JSON.stringify(rasc);
    ocLib.gradeComPedidaDaBase(rasc as any, base as any);
    expect(JSON.stringify(base)).toBe(b0); expect(JSON.stringify(rasc)).toBe(r0);
  });
  it("estruturaDifere: cor, apelido, peso e quantidade por cor das variantes + proporção por tamanho (proporção 0 = ausente)", () => {
    const v = (over: Record<string, unknown> = {}) => [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10, ...over }];
    const a = { variantes: v(), grade_proporcao: { "36|PP": 1, "38|P": 1 } };
    expect(ocLib.estruturaDifere(a, { variantes: v(), grade_proporcao: { "36|PP": 1, "38|P": 1, "40|M": 0 } })).toBe(false);
    expect(ocLib.estruturaDifere(a, { variantes: v({ cor_id: "verde" }), grade_proporcao: a.grade_proporcao })).toBe(true);
    expect(ocLib.estruturaDifere(a, { variantes: v({ cor_apelido_id: "x" }), grade_proporcao: a.grade_proporcao })).toBe(true);
    expect(ocLib.estruturaDifere(a, { variantes: v({ peso: 2 }), grade_proporcao: a.grade_proporcao })).toBe(true);
    expect(ocLib.estruturaDifere(a, { variantes: v({ qtd: 11 }), grade_proporcao: a.grade_proporcao })).toBe(true);
    expect(ocLib.estruturaDifere(a, { variantes: [...v(), { ordem: 2, cor_id: "x", cor_apelido_id: null, peso: 1, qtd: 0 }], grade_proporcao: a.grade_proporcao })).toBe(true);
    expect(ocLib.estruturaDifere(a, { variantes: v(), grade_proporcao: { "36|PP": 2, "38|P": 1 } })).toBe(true);
  });
  it("pedidoDifere: compara a quantidade e a pedida (célula 0 e recebida/defeito não contam)", () => {
    const a = { qtd_total: 10, grade: g({ "1": { P: 5, M: 5 } }) };
    expect(ocLib.pedidoDifere(a, { qtd_total: 10, grade: g({ "1": { P: 5, M: 5, G: 0 } }, 7) })).toBe(false);
    expect(ocLib.pedidoDifere(a, { qtd_total: 11, grade: a.grade })).toBe(true);
    expect(ocLib.pedidoDifere(a, { qtd_total: 10, grade: g({ "1": { P: 6, M: 5 } }) })).toBe(true);
    expect(ocLib.pedidoDifere(a, { qtd_total: 10, grade: g({ "2": { P: 5, M: 5 } }) })).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(a) leitura do lacre no embed da OC", () => {
  it("SELECT_OC pede lacrado e lacrado_por_nome dentro de modelo:modelo_id(...) (Acabado e Importado)", () => {
    const m = /modelo:modelo_id\(([^)]*)\)/.exec(queriesPa.SELECT_OC);
    expect(m).toBeTruthy();
    expect(m![1]).toContain("lacrado");
    expect(m![1]).toContain("lacrado_por_nome");
    expect(m![1]).toContain("fotos_modelo"); // a hierarquia de foto segue
    expect(ler("src/components/oc-p-importado/queries.ts")).toMatch(/modelo:modelo_id\([^)]*lacrado, lacrado_por_nome[^)]*\)/);
  });
  it("itemDeRow lê o lacre de produto.modelo; sem produto, sem card ou card aberto = aberto; lacrado antigo = sem nome", () => {
    expect(itens.itemDeRow(itemLacrado("A", "V", 1)).lacre).toEqual({ lacrado: true, em: null, porNome: "Ana" });
    expect(itens.itemDeRow(itemLacrado("A", "V", 1, {}, { lacrado: true, lacrado_por_nome: null })).lacre).toEqual({ lacrado: true, em: null, porNome: null });
    expect(itens.itemDeRow(itemRow("A", "V", 1, {}, { lacrado: false, lacrado_por_nome: "Ana" })).lacre.lacrado).toBe(false);
    expect(itens.itemDeRow(itemRow("A", "V", 1)).lacre.lacrado).toBe(false);
    expect(itens.itemDeRow({ ...itemRow("A", "V", 1), produto: null }).lacre.lacrado).toBe(false);
    expect(itens.itemDeRow({ ...itemRow("A", "V", 1), produto: { ref: "R", modelo: null } }).lacre.lacrado).toBe(false);
    expect(itens.itemAvulsoVazio().lacre.lacrado).toBe(false);
  });
});

describe("(f) itemParaPayload: item lacrado manda a pedida e a quantidade da BASE", () => {
  const base = itens.itemDeRow(itemLacrado("A", "Vestido", 1));
  const mexido = (): any => {
    const it = itens.itemDeRow(itemLacrado("A", "Vestido", 1));
    return {
      ...it, qtd_total: 14, valor_unitario: 55, desconto_pct: 5, nome_produto: "Vestido Novo",
      grade: { "1": { "36|PP": { pedida: 9, recebida: 4, defeito: 1 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } },
    };
  };
  it("lacrado + base: grade_detalhe.pedida e qtd_total da base; recebida, defeito, valor, desconto e nome do rascunho", () => {
    const p: any = itens.itemParaPayload(mexido(), base);
    expect(p.qtd_total).toBe(10);
    expect(p.grade_detalhe["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 4, defeito: 1 });
    expect(p.grade_detalhe["1"]["38|P"].pedida).toBe(5);
    expect(p.valor_unitario).toBe(55); expect(p.desconto_pct).toBe(5); expect(p.nome_produto).toBe("Vestido Novo");
  });
  it("lacrado + base: cor/variantes, quantidade por cor, peso e proporção também vão como o servidor tem (a tela os trava junto)", () => {
    const it: any = mexido();
    it.variantes = [{ ordem: 1, cor_id: "verde", cor_apelido_id: "ap", peso: 3, qtd: 99 }];
    it.grade_proporcao = { "36|PP": 5, "38|P": 0 };
    const p: any = itens.itemParaPayload(it, base);
    expect(p.variantes).toEqual([{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }]);
    expect(p.grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
  });
  it("Salvar sem mudança num item lacrado: nada do pedido sai diferente do servidor (variantes, proporção, quantidade, pedida)", () => {
    const igual: any = itens.itemParaPayload(itens.itemDeRow(itemLacrado("A", "Vestido", 1)), base);
    const semBase: any = itens.itemParaPayload(itens.itemDeRow(itemLacrado("A", "Vestido", 1)));
    for (const k of ["variantes", "grade_proporcao", "qtd_total", "grade_detalhe"]) expect(igual[k], k).toEqual(semBase[k]);
    expect(igual.qtd_total).toBe(10);
  });
  it("sem base, ou item aberto: manda o rascunho como sempre", () => {
    const sem: any = itens.itemParaPayload(mexido());
    expect(sem.qtd_total).toBe(14); expect(sem.grade_detalhe["1"]["36|PP"].pedida).toBe(9);
    const aberto: any = { ...mexido(), lacre: { lacrado: false, em: null, porNome: null } };
    const p: any = itens.itemParaPayload(aberto, base);
    expect(p.qtd_total).toBe(14); expect(p.grade_detalhe["1"]["36|PP"].pedida).toBe(9);
  });
  it("itensParaPayload acha a base pelo id; item de outra linha não é tocado", () => {
    const outro: any = { ...itens.itemDeRow(itemRow("B", "Blusa", 2)), qtd_total: 33 };
    const r: any[] = itens.itensParaPayload([mexido(), outro], [base, itens.itemDeRow(itemRow("B", "Blusa", 2))]);
    expect(r[0].qtd_total).toBe(10);
    expect(r[1].qtd_total).toBe(33);
  });
  it("item pendente do picker segue mandando só {produto_acabado_id, do_produto}", () => {
    const pend: any = { ...itens.itemAvulsoVazio(), doProduto: true, produto_acabado_id: "px" };
    expect(itens.itemParaPayload(pend, base)).toEqual({ produto_acabado_id: "px", do_produto: true });
  });
  it("a linha que o merge compara não leva o lacre", () => {
    expect(Object.keys(itens.linhaDeItem(base))).not.toContain("lacre");
  });
});

describe("oc-multi-itens: tirar o produto e excluir a OC", () => {
  const lac = { lacrado: true, em: null, porNome: "Ana" };
  it("motivoNaoTirar: produto lacrado COM peça pedida não sai (vence o 'único produto'); sem peça segue as regras de hoje", () => {
    expect(multi.motivoNaoTirar({ status: "encomendado", lacre: lac, qtd_total: 10 }, 3)).toBe(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC);
    expect(multi.motivoNaoTirar({ status: "encomendado", lacre: lac, qtd_total: 10 }, 1)).toBe(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC);
    expect(multi.motivoNaoTirar({ status: "encomendado", lacre: lac, qtd_total: 0, grade: {} }, 3)).toBeNull();
    expect(multi.motivoNaoTirar({ status: "encomendado", lacre: lac, qtd_total: 0 }, 1)).toBe("Único produto — exclua a OC para desvincular");
    expect(multi.motivoNaoTirar({ status: "encomendado", lacre: { lacrado: false, em: null, porNome: null }, qtd_total: 10 }, 3)).toBeNull();
  });
  it("as regras de hoje não mudam sem lacre (e recebido continua dizendo 'já recebido')", () => {
    expect(multi.motivoNaoTirar({ status: "recebido" }, 3)).toBe("Já recebido — não sai da OC");
    expect(multi.motivoNaoTirar({ status: "encomendado" }, 1)).toBe("Único produto — exclua a OC para desvincular");
    expect(multi.motivoNaoTirar({ status: "encomendado" }, 2)).toBeNull();
    expect(multi.motivoNaoTirar({ status: "recebido", lacre: lac, qtd_total: 10 }, 3)).toBe("Já recebido — não sai da OC");
  });
  it("motivoNaoExcluirOc: algum produto lacrado com peça pedida bloqueia; recebido segue valendo", () => {
    const a = { status: "encomendado" as const };
    expect(multi.motivoNaoExcluirOc([a, { status: "encomendado", lacre: lac, qtd_total: 10 }])).toBe(lacrado.MOTIVO_LACRADO_NAO_EXCLUI_OC);
    expect(multi.motivoNaoExcluirOc([a, { status: "encomendado", lacre: lac, qtd_total: 0 }])).toBeNull();
    expect(multi.motivoNaoExcluirOc([a, { status: "recebido" }])).toBe("Há produto recebido — não dá para excluir a OC");
    expect(multi.motivoNaoExcluirOc([a])).toBeNull();
    expect(multi.motivoNaoExcluirOc([])).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(g) o lacre chega com a aba aberta: só a pedida e a quantidade voltam (merge puro)", () => {
  const cab = { numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", prazo_pagamento: "30", parcelas_entrega: 1, data_nota_entrada: "", anexo_pedido_url: null } as any;
  const montar = () => {
    const A0 = itens.itemDeRow(itemRow("A", "Vestido Midi", 1));
    const B0 = itens.itemDeRow(itemRow("B", "Blusa Lia", 2));
    const base = colab.baseDe(cab, [A0, B0]);
    // a pessoa mexeu em A: quantidade, uma célula da pedida, uma da recebida, valor e nome; e em B: valor
    const A: any = {
      ...A0, qtd_total: 12, valor_unitario: 55, nome_produto: "Vestido Midi 2",
      grade: { "1": { "36|PP": { pedida: 7, recebida: 3, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } },
    };
    const B: any = { ...B0, valor_unitario: 70 };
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
  it("a pedida e a quantidade de A voltam ao servidor; recebida, valor, nome de A e os valores de B ficam como a pessoa digitou", () => {
    const r = rodar(montar());
    const A: any = r.items.find((i) => i.id === "A"); const B: any = r.items.find((i) => i.id === "B");
    expect(A.qtd_total).toBe(10);
    expect(A.grade["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 3, defeito: 0 });
    expect(A.valor_unitario).toBe(55); expect(A.nome_produto).toBe("Vestido Midi 2");
    expect(A.lacre).toEqual({ lacrado: true, em: null, porNome: "Ana" });
    expect(B.valor_unitario).toBe(70); expect(B.lacre.lacrado).toBe(false);
    expect(r.mudouItens).toBe(true);
  });
  it("devolve quem foi desfeito e quais marcas de 'tocado' limpar: só as células da pedida (a da recebida continua)", () => {
    const r = rodar(montar());
    expect(r.desfeitos).toEqual([{ id: "A", nome: "Vestido Midi 2", porNome: "Ana" }]);
    expect(r.limparCelulas).toEqual(["item:A:grade:1:36|PP:pedida"]);
    expect(r.limparIds).toEqual([]);  // valor e nome seguem diferentes do servidor: A continua 'tocado'
  });
  it("variantes e proporção digitadas antes do lacre também voltam ao servidor (a tela as trava com o lacre)", () => {
    const m = montar();
    const A: any = {
      ...itens.itemDeRow(itemRow("A", "Vestido Midi", 1)),
      variantes: [{ ordem: 1, cor_id: "verde", cor_apelido_id: null, peso: 2, qtd: 7 }], grade_proporcao: { "36|PP": 3, "38|P": 1 },
    };
    m.live.items[0] = A;
    const r = rodar(m, { touchedIds: new Set(["A"]), touchedGrade: new Set() });
    const a: any = r.items[0];
    expect(a.variantes).toEqual([{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }]);
    expect(a.grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
    expect(r.desfeitos.map((d) => d.id)).toEqual(["A"]);
    expect(r.limparIds).toEqual(["A"]);
  });
  it("se a única mudança de A era a quantidade, A deixa de ser 'tocado'", () => {
    const m = montar();
    const A: any = { ...itens.itemDeRow(itemRow("A", "Vestido Midi", 1)), qtd_total: 12 };
    m.live.items[0] = A;
    const r = rodar(m, { touchedIds: new Set(["A"]), touchedGrade: new Set() });
    expect((r.items[0] as any).qtd_total).toBe(10);
    expect(r.limparIds).toEqual(["A"]);
    expect(r.desfeitos.map((d) => d.id)).toEqual(["A"]);
  });
  it("sem mudança de pedida: nada é desfeito, mas o lacre novo chega (a tela passa a mostrar a faixa)", () => {
    const m = montar();
    m.live.items[0] = { ...m.live.items[0], qtd_total: 10, grade: itens.itemDeRow(itemRow("A", "V", 1)).grade } as any;
    const r = rodar(m);
    expect(r.desfeitos).toEqual([]);
    expect(r.limparCelulas).toEqual([]);
    expect((r.items[0] as any).lacre.lacrado).toBe(true);
    expect(r.mudouItens).toBe(true);
  });
  it("conflito de célula da PEDIDA do item lacrado some (vale o servidor); conflito de outro campo fica", () => {
    const m = montar();
    // o servidor também mexeu na célula (5 → 6) depois da base: sem o lacre seria conflito
    (m.fresh.items[0] as any).grade = { "1": { "36|PP": { pedida: 6, recebida: 0, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } };
    const r = rodar(m);
    expect(r.conflitos.some((c) => c.path === "item:A:grade:1:36|PP:pedida")).toBe(false);
    expect((r.items[0] as any).grade["1"]["36|PP"].pedida).toBe(6);
  });
  it("item que já era lacrado na tela e segue lacrado: nada a desfazer", () => {
    const m = montar();
    const A0 = itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1));
    const base = colab.baseDe(cab, [A0]);
    const r = colab.mesclarOcItens({ base, live: { draft: cab, items: [A0] }, fresh: { draft: cab, items: [A0] }, touched: new Set(), touchedIds: new Set(), touchedGrade: new Set() });
    expect(r.desfeitos).toEqual([]);
    expect(r.mudouItens).toBe(false);
    void m;
  });
  it("'usar o novo' num conflito de linha com o servidor lacrado devolve a pedida ao servidor", () => {
    const local: any = { ...itens.itemDeRow(itemRow("A", "V", 1)), grade: { "1": { "36|PP": { pedida: 9, recebida: 2, defeito: 0 } } } };
    const fresh = itens.itemDeRow(itemLacrado("A", "V", 1));
    const r = colab.resolverConflitoLinha({ items: [local], id: "A", escolha: "dele", fresh });
    expect((r.items[0] as any).grade["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 2, defeito: 0 });
    expect((r.items[0] as any).lacre.lacrado).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(b)(c)(d)(e)(k) o corpo do item da OC", () => {
  const OPCOES = {
    grupos: [{ id: "g1", nome: "Feminino" }], categorias: [{ id: "c1", nome: "Vestido", grupo_id: "g1" }], subcats1: [], subcats2: [],
    cores: [{ id: "azul", nome: "Azul" }], coresApelido: [], tamanhos: ["36|PP", "38|P"], colaboradores: [{ id: "u1", nome: "Rita" }],
  };
  const montarItem = async (it: any, extra: Record<string, unknown> = {}) =>
    montarEl(createElement(OcPaItem as any, {
      item: it, onItemChange: () => {}, ...OPCOES, isEdit: true, motivoNaoTira: null, onTirar: () => {}, motivoNaoRecebe: null, onReceber: () => {}, ...extra,
    }));
  const desab = (path: string) => (campo(path) as HTMLInputElement | null)?.disabled;
  const CINZA = (id: string) => [
    `item:${id}:qtd_total`, `item:${id}:peso:36|PP`, `item:${id}:peso:38|P`,
    `item:${id}:variante:1:cor`, `item:${id}:variante:1:apelido`, `item:${id}:variante:1:peso`, `item:${id}:variante:1:qtd`,
    `item:${id}:grade:pedida:1:36|PP`, `item:${id}:grade:pedida:1:38|P`,
  ];
  const LIVRES = (id: string) => [
    `item:${id}:valor_unitario`, `item:${id}:desconto_pct`, `item:${id}:nome_produto`, `item:${id}:ref_fornecedor`, `item:${id}:composicao`,
    `item:${id}:grupo_id`, `item:${id}:categoria_id`,
    `item:${id}:data_entrega`, `item:${id}:nota_fiscal`, `item:${id}:responsavel_recebimento_id`, `item:${id}:revisao`, `item:${id}:devolucao`,
    `item:${id}:grade:recebida:1:36|PP`, `item:${id}:grade:defeito:1:36|PP`,
  ];
  it("(b) item lacrado mostra a faixa com o texto do lacre e fica CINZA em pedida, quantidade, redistribuir, proporção e variantes", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1)));
    const faixa = document.querySelector('[data-testid="aviso-pedido-lacrado"]');
    expect(faixa?.textContent).toBe(lacrado.textoPedidoLacrado({ porNome: "Ana" }));
    for (const p of CINZA("A")) expect(desab(p), p).toBe(true);
    expect(botao("Redistribuir por peso")!.disabled).toBe(true);
    expect(botao("Adicionar variante")!.disabled).toBe(true);
    expect(document.querySelector('[aria-label="Remover variante"]')).toBeNull(); // remover some (como no item bloqueado)
  });
  it("(c) no mesmo item seguem EDITÁVEIS valor, desconto, nome, REF, composição, categoria e todo o recebimento (com o botão de marcar recebido)", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1)));
    for (const p of LIVRES("A")) expect(campo(p), p).toBeTruthy();
    for (const p of LIVRES("A")) expect(desab(p), p).toBe(false);
    const marcar = botao("Marcar este produto como recebido")!;
    expect(marcar.disabled).toBe(false);
  });
  it("(d) item sem lacre não muda nada, nem mostra a faixa (e o lacrado de outro item não vaza)", async () => {
    await montarItem(itens.itemDeRow(itemRow("B", "Blusa", 2)));
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeNull();
    for (const p of [...CINZA("B"), ...LIVRES("B")]) expect(desab(p), p).toBe(false);
    expect(botao("Redistribuir por peso")!.disabled).toBe(false);
    expect(botao("Adicionar variante")!.disabled).toBe(false);
  });
  it("(e) 'Tirar da OC' desabilitado com o motivo que a tela da OC manda", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1)), { motivoNaoTira: lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC });
    expect(botao("Tirar da OC")!.disabled).toBe(true);
    expect(botao("Tirar da OC")!.title).toBe("Produto lacrado: reabra o lacrado para tirar da OC");
    expect(texto()).toContain("Produto lacrado: reabra o lacrado para tirar da OC");
  });
  it("(k) lacrado antigo (sem nome): a faixa não diz 'por Fulano'", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1, {}, { lacrado: true, lacrado_por_nome: null })));
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')?.textContent).toBe("Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
  });
  it("produto lacrado e já RECEBIDO: o 'recebido' já congela tudo; a faixa do lacre não aparece (reabrir não ajudaria)", async () => {
    await montarItem(itens.itemDeRow(itemLacrado("A", "Vestido", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5) })));
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeNull();
    expect(desab("item:A:qtd_total")).toBe(true);
    expect(desab("item:A:valor_unitario")).toBe(true);
  });
  it("item pendente do picker não mostra a faixa (o servidor monta o pedido igual à grade)", async () => {
    const pend: any = { ...itens.itemDeRow(itemLacrado("A", "Vestido", 1)), id: null, tempId: "novo-1", doProduto: true, lacre: { lacrado: false, em: null, porNome: null } };
    await montarItem(pend);
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("a tela da OC com produto lacrado (Acabado)", () => {
  it("(e) 'Tirar da OC' do item lacrado com peça fica desabilitado com o motivo, mesmo com vários produtos; o do outro item segue habilitado", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2), itemRow("C", "Short Zoe", 3)]);
    await montarDialog();
    await abrir("Vestido Midi");
    expect(texto()).toContain("Produto lacrado: reabra o lacrado para tirar da OC");
    expect(botao("Tirar da OC")!.disabled).toBe(true);
    await abrir("Vestido Midi");
    await abrir("Blusa Lia");
    expect(botao("Tirar da OC")!.disabled).toBe(false);
  });
  it("(e) Excluir OC desabilitado com o motivo enquanto houver produto lacrado com peça", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    const excluir = botao("Excluir")!;
    expect(excluir.disabled).toBe(true);
    expect(excluir.title).toBe("Há produto lacrado: reabra o lacrado para excluir a OC");
  });
  it("(d) o Salvar dos OUTROS produtos passa: o lacrado vai com a pedida e a quantidade do servidor", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    await abrir("Blusa Lia");
    await (async () => { const el = campo("item:B:valor_unitario") as HTMLInputElement; await digitar(el, "77"); })();
    await clicar(botao("Salvar"));
    await tick(20);
    const c = chamadas("salvar_oc_p_acabado_itens");
    expect(c).toHaveLength(1);
    const its = c[0][1]._itens;
    expect(its[0].qtd_total).toBe(10);
    expect(its[0].grade_detalhe["1"]["36|PP"].pedida).toBe(5);
    expect(its[0].variantes).toEqual([{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }]);   // o lacrado não manda cor/variante/peso/proporção alterados
    expect(its[0].grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
    expect(its[1].valor_unitario).toBe(77);
    expect(onSaved).toHaveBeenCalled();
  });
  it("(h) recusa lacrado_pedido_travado no Salvar: toast com o texto, relê a OC, a pedida volta, o resto do rascunho fica, e o 2º Salvar passa", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await abrir("Vestido Midi");
    await digitar(campo("item:A:qtd_total") as HTMLInputElement, "12");
    await digitar(campo("item:A:valor_unitario") as HTMLInputElement, "60");
    // (E2) a pedida digitada segue a proporção 1:1 do item (6+6 = 12 = a quantidade total): fora dela o Salvar fica travado na própria tela e a recusa do lacre nem seria alcançada
    await digitar(campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement, "6");
    await digitar(campo("item:A:grade:pedida:1:38|P") as HTMLInputElement, "6");
    // enquanto isso, outra pessoa lacrou o produto
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "Vestido Midi" } }));
    await clicar(botao("Salvar"));
    await tick(60);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido Midi: Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.");
    expect(invalida.mock.calls.some((c) => JSON.stringify((c[0] as any)?.queryKey) === JSON.stringify(["oc-p-acabado", "oc1"]))).toBe(true);
    // a releitura trouxe o lacre: a pedida e a quantidade voltaram; o valor que a pessoa digitou ficou
    expect((campo("item:A:qtd_total") as HTMLInputElement).value).toBe("10");
    expect((campo("item:A:qtd_total") as HTMLInputElement).disabled).toBe(true);
    expect((campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement).value).toBe("5");
    expect((campo("item:A:valor_unitario") as HTMLInputElement).value).toMatch(/60/);
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')?.textContent).toBe(lacrado.textoPedidoLacrado({ porNome: "Ana" }));
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning).toHaveBeenCalledWith("Vestido Midi foi lacrado por Ana: as mudanças no pedido dele foram desfeitas.");
    expect(onClose).not.toHaveBeenCalled();
    // o 2º Salvar manda a pedida do servidor, com o valor digitado
    await clicar(botao("Salvar"));
    await tick(40);
    const c = chamadas("salvar_oc_p_acabado_itens");
    expect(c).toHaveLength(2);
    expect(c[1][1]._itens[0].qtd_total).toBe(10);
    expect(c[1][1]._itens[0].grade_detalhe["1"]["36|PP"].pedida).toBe(5);
    expect(c[1][1]._itens[0].valor_unitario).toBe(60);
    expect(onSaved).toHaveBeenCalled();
  });
  it("(g) a OC é relida por outro motivo (outra pessoa salvou): o lacre novo desfaz só a pedida, com 1 aviso", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:qtd_total") as HTMLInputElement, "15");
    await digitar(campo("item:A:nome_produto") as HTMLInputElement, "Vestido Midi Novo");
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-p-acabado", "oc1"] }); });
    await tick(40);
    expect((campo("item:A:qtd_total") as HTMLInputElement).value).toBe("10");
    expect((campo("item:A:nome_produto") as HTMLInputElement).value).toBe("Vestido Midi Novo");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning.mock.calls[0][0]).toContain("Vestido Midi Novo foi lacrado por Ana");
    expect(chamadas("salvar_oc_p_acabado_itens")).toHaveLength(0);
  });
  it("(g) sem mudança na pedida o lacre novo só liga a faixa: nenhum aviso", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:valor_unitario") as HTMLInputElement, "61");
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-p-acabado", "oc1"] }); });
    await tick(40);
    expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeTruthy();
    expect(toastMock.warning).not.toHaveBeenCalled();
    expect((campo("item:A:valor_unitario") as HTMLInputElement).value).toMatch(/61/);
  });
  it("(h) recusa lacrado_pedido_travado no RECEBER: mesmo caminho (toast com o texto e a releitura)", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1, { data_entrega: "2026-10-06", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:qtd_total") as HTMLInputElement, "12");
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1, { data_entrega: "2026-10-06", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2)]);
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "42501", message: "lacrado_pedido_travado", details: "", hint: "Vestido Midi" } }));
    await clicar(botao("Marcar este produto como recebido"));
    await clicar(botao("Confirmar recebimento"));
    await tick(60);
    expect(chamadas("receber_item_oc_p_acabado")).toHaveLength(1);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido Midi: Pedido travado: produto lacrado. Para mudar o pedido, reabra o lacrado.");
    expect((campo("item:A:qtd_total") as HTMLInputElement).value).toBe("10");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
  });
  it("(i) 'Adicionar produto' lista produto lacrado normalmente; a recusa lacrado_pedido_difere vira toast e o item pendente continua na lista", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const pa = (id: string, nome: string, over: Record<string, unknown> = {}) => ({
      id, nome, ref: `R-${id}`, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null, empresa_id: "f1", representante_id: null,
      ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1, "38|P": 1 }, qtd_total: 20, valor_unitario: 40, desconto_pct: 0,
      grupo: { nome: "Feminino" }, modelo: { fotos_modelo: [], ...LACRE_ANA }, produto_acabado_variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 20 }],
      ocs_p_acabado_itens: [], ...over,
    });
    dados.tabelas.produtos_acabados = [pa("px", "Short Zoe")];
    await montarDialog();
    await clicar(botao("Adicionar produto"));
    expect(texto()).toContain("Short Zoe");
    expect(botoes().find((b) => b.textContent?.trim() === "Adicionar")!.disabled).toBe(true); // ainda sem seleção
    await clicar(document.querySelector('button[role="checkbox"][aria-label="Adicionar Short Zoe"]'));
    await clicar(botao("Adicionar 1 produto"));
    expect(cabecalhoItem("Short Zoe")).toBeTruthy();
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "P0001", message: "lacrado_pedido_difere", details: "Ana", hint: "Short Zoe" } }));
    await clicar(botao("Salvar"));
    await tick(40);
    expect(toastMock.error).toHaveBeenCalledWith(lacrado.textoPedidoDifere("Short Zoe"));
    expect(cabecalhoItem("Short Zoe")).toBeTruthy();   // continua na lista, para ser removido
    expect(onClose).not.toHaveBeenCalled();
    expect(toastMock.warning).not.toHaveBeenCalled();
  });
  it("o picker não filtra produto lacrado", () => {
    expect(ler("src/components/oc-p-acabado/ProdutoAcabadoPicker.tsx")).not.toMatch(/lacrad/i);
    expect(ler("src/components/oc-p-importado/ProdutoImportadoPicker.tsx")).not.toMatch(/lacrad/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(j) card do produto: desvincular da OC", () => {
  const oc = (over: Record<string, unknown> = {}) => ({
    id: "oc1", numero: "BELDIV-00123", status: "encomendado" as const, nProdutos: 1, qtd_total: 10, valor_unitario_real: 50,
    grade_detalhe: grade(), ...over,
  });
  const props = (o: Record<string, unknown> = {}) => ({
    familia: "acabado" as const, produto: { id: "prod-A", empresaId: "f1" }, oc: oc(), podeVerValor: true, onFazerPedido: vi.fn(), onVinculada: vi.fn(), ...o,
  });
  it("produto lacrado com pedido: 'Desvincular OC' desabilitado com o motivo", async () => {
    await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: true, em: null, porNome: "Ana" } })));
    const b = botao("Desvincular OC")!;
    expect(b.disabled).toBe(true);
    expect(b.title).toBe(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC);
    expect(texto()).toContain(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC);
  });
  it("produto aberto, ou lacrado sem peça pedida: desvincula como hoje", async () => {
    await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: false, em: null, porNome: null } })));
    expect(botao("Desvincular OC")!.disabled).toBe(false);
    await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null;
    await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: true, em: null, porNome: "Ana" }, oc: oc({ qtd_total: 0, grade_detalhe: {} }) })));
    expect(botao("Desvincular OC")!.disabled).toBe(false);
  });
  it("sem a prop o lacre vale como aberto e a seção NÃO consulta o banco (o card é quem passa o lacre)", async () => {
    dados.tabelas.produtos_acabados = { modelo: { lacrado: true, lacrado_por_nome: "Ana" } };
    await montarEl(createElement(OcVinculadaSecao as any, props()));
    await tick(20);
    expect(botao("Desvincular OC")!.disabled).toBe(false);
    expect(ler("src/components/shared/OcVinculadaProduto.tsx")).not.toContain("lacre-do-produto");
  });
  it("(fix 8b M3) o Produto Acabado e o Importado passam o lacre do produto para a seção 'OC vinculada'", () => {
    const pa = ler("src/components/produto-acabado/ProdutoCard.tsx");
    expect(pa.slice(pa.indexOf("<OcVinculadaSecao"))).toMatch(/^[\s\S]{0,600}?lacre=\{produto\.modeloLacre\}/);
    const pi = ler("src/components/produto-importado/ProdutoImportadoCard.tsx");
    expect(pi.slice(pi.indexOf("<OcVinculadaSecao"))).toMatch(/^[\s\S]{0,800}?lacre=\{draft\.modeloLacre\}/);
  });
  it("(fix 8b M2/M4) tela com o lacre velho: o banco recusa o Desvincular — o texto é o de 'tirar da OC' e o cache da OC/produto é refeito", async () => {
    rpcMock.mockImplementation(async (nome: string) =>
      nome === "vincular_oc_p_acabado" ? { data: null, error: { code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "Vestido" } } : { data: null, error: null });
    const qc = await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: false, em: null, porNome: null } })));
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await clicar(botao("Desvincular OC"));
    await tick(20);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido está lacrado por Ana. Reabra o lacrado para tirar da OC.");
    expect(invalida.mock.calls.some((c) => JSON.stringify((c[0] as any)?.queryKey) === JSON.stringify(["ocs_p_acabado"]))).toBe(true);
  });
  it("(fix 8b M4) outro erro ao desvincular segue com a mensagem de sempre", async () => {
    rpcMock.mockImplementation(async (nome: string) =>
      nome === "vincular_oc_p_acabado" ? { data: null, error: { code: "P0001", message: "oc_varios_produtos" } } : { data: null, error: null });
    await montarEl(createElement(OcVinculadaSecao as any, props({ lacre: { lacrado: false, em: null, porNome: null } })));
    await clicar(botao("Desvincular OC"));
    await tick(20);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(toastMock.error.mock.calls[0][0]).not.toBe(lacrado.MOTIVO_LACRADO_NAO_SAI_DA_OC);
  });
  it("'Vincular a uma OC existente' segue habilitado com o produto lacrado e sem OC; 'Fazer pedido' também", async () => {
    await montarEl(createElement(OcVinculadaSecao as any, props({ oc: null, lacre: { lacrado: true, em: null, porNome: "Ana" } })));
    expect(botao("Vincular a uma OC existente")!.disabled).toBe(false);
    expect(botao("Fazer pedido deste produto")!.disabled).toBe(false);
  });
  it("OC com vários produtos: segue 'Abra a OC para tirar o produto' (sem botão)", async () => {
    await montarEl(createElement(OcVinculadaSecao as any, props({ oc: oc({ nProdutos: 3 }), lacre: { lacrado: true, em: null, porNome: "Ana" } })));
    expect(botao("Desvincular OC")).toBeUndefined();
    expect(texto()).toContain("Abra a OC para tirar o produto.");
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe("(e) a lista de OCs: Excluir com produto lacrado", () => {
  it("o resumo dos itens da lista carrega o lacre e a quantidade; sem produto ou card = aberto", () => {
    const r = ocLib.resumoDeItemDaLista({ id: "i1", ordem: 1, nome_produto: "V", status: "encomendado", qtd_total: 10, produto: { modelo: { lacrado: true, lacrado_por_nome: "Ana" } } });
    expect(r).toEqual({ id: "i1", ordem: 1, nome_produto: "V", status: "encomendado", qtd_total: 10, lacre: { lacrado: true, em: null, porNome: "Ana" } });
    expect(ocLib.resumoDeItemDaLista({ id: "i2", ordem: 2, nome_produto: "W", status: "recebido", qtd_total: 3, produto: null }).lacre.lacrado).toBe(false);
    expect(ocLib.resumoDeItemDaLista({ id: "i3", ordem: 3, nome_produto: "X", status: "encomendado", qtd_total: "4", produto: { modelo: null } }).qtd_total).toBe(4);
  });
  it("com o resumo, motivoNaoExcluirOc bloqueia a OC com produto lacrado", () => {
    const itensLista = [
      ocLib.resumoDeItemDaLista({ id: "i1", ordem: 1, nome_produto: "V", status: "encomendado", qtd_total: 10, produto: { modelo: { lacrado: true, lacrado_por_nome: "Ana" } } }),
      ocLib.resumoDeItemDaLista({ id: "i2", ordem: 2, nome_produto: "W", status: "encomendado", qtd_total: 3, produto: null }),
    ];
    expect(multi.motivoNaoExcluirOc(itensLista)).toBe(lacrado.MOTIVO_LACRADO_NAO_EXCLUI_OC);
  });
  it("(fix 8b M2/M4) mensagemRecusaTirarDaOc: só a recusa do pedido travado vira o motivo da ação; qualquer outro erro = null", async () => {
    const { mensagemRecusaTirarDaOc } = await import("@/lib/erro-mensagem");
    expect(mensagemRecusaTirarDaOc({ code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: "V" }, "MOTIVO")).toBe("V está lacrado por Ana. Reabra o lacrado para tirar da OC.");
    expect(mensagemRecusaTirarDaOc({ code: "42501", message: "lacrado_pedido_travado", details: "", hint: "V" }, "MOTIVO")).toBe("V está lacrado. Reabra o lacrado para tirar da OC.");
    expect(mensagemRecusaTirarDaOc({ code: "42501", message: "lacrado_pedido_travado", details: "Ana", hint: " " }, "MOTIVO")).toBe("MOTIVO");
    expect(mensagemRecusaTirarDaOc({ code: "42501", message: "lacrado_card_excluir" }, "MOTIVO")).toBeNull();
    expect(mensagemRecusaTirarDaOc({ code: "P0001", message: "lacrado_pedido_travado" }, "MOTIVO")).toBeNull();
    expect(mensagemRecusaTirarDaOc(null, "MOTIVO")).toBeNull();
  });
  // (as listas ao excluir com a recusa do lacre: ver "(M0 e M1)" no fim do arquivo — o texto agora nomeia o produto e quem lacrou)
  it("(fix 8b M6) erro-mensagem.ts importa de @/lib/lacrado numa linha só", () => {
    expect(ler("src/lib/erro-mensagem.ts").match(/from "@\/lib\/lacrado"/g)).toHaveLength(1);
  });
  it("as listas (Acabado e Importado) pedem o lacre do card no embed dos itens e mantêm motivoNaoExcluirOc(o.itens ?? [])", () => {
    for (const [arq, tab] of [["entrada-saida.oc-p-acabado.tsx", "ocs_p_acabado_itens"], ["entrada-saida.oc-p-importado.tsx", "ocs_importado_itens"]] as const) {
      const rota = ler(`src/routes/_authenticated/${arq}`);
      const sel = rota.slice(rota.indexOf("const SELECT_LISTA"), rota.indexOf("function Oc"));
      expect(sel).toContain(`itens:${tab}(id, ordem, nome_produto, status, qtd_total, produto:`);
      expect(sel).toMatch(/modelo:modelo_id\(lacrado, lacrado_por_nome\)/);
      expect(rota).toContain("resumoDeItemDaLista");
      expect(rota).toContain("motivoNaoExcluirOc(o.itens ?? [])");
    }
  });
});

describe("assistente de pedido em lote: a recusa vira o texto traduzido", () => {
  it("o assistente passa o erro por mensagemErro (a recusa chega traduzida, com o nome do produto do HINT)", () => {
    const fonte = ler("src/components/shared/PedidoOcLoteWizard.tsx");
    expect(fonte).toContain('mensagemErro(e, "Não foi possível criar os pedidos.")');
    expect(mensagemErro({ code: "P0001", message: "lacrado_pedido_difere", details: "Ana", hint: "Short Zoe" }, "Não foi possível criar os pedidos."))
      .toBe(lacrado.textoPedidoDifere("Short Zoe"));
  });
  it("o pedido (Fazer pedido / seleção em lote) segue habilitado para produto lacrado: nada no assistente nem nas chamadas olha o lacre", () => {
    for (const f of ["src/components/shared/PedidoOcLoteWizard.tsx", "src/lib/pedido-oc-lote.ts", "src/components/produto-acabado/pedido.ts"]) {
      expect(ler(f)).not.toMatch(/lacrad/i);
    }
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Correções da 8B (revisão I1 + M1): produto lacrado com o item JÁ RECEBIDO.
// O banco trava só a pedida e a quantidade total (em qualquer status); cor, apelido, peso, quantidade por cor e proporção ele aceita, e a tela
// já deixava editá-los no item recebido. Então SÓ essas duas metades se separam: pedida/quantidade voltam ao servidor sempre; variantes e
// proporção do item RECEBIDO ficam como a pessoa digitou (no payload e no merge).
describe("fix 8b I1: item lacrado JÁ RECEBIDO — variantes e proporção livres; pedida e quantidade seguem voltando", () => {
  const rec = (over: Record<string, unknown> = {}) =>
    itens.itemDeRow(itemLacrado("A", "Vestido", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5), ...over }));
  const VERDE = [{ ordem: 1, cor_id: "verde", cor_apelido_id: "ap", peso: 3, qtd: 99 }];
  const AZUL = [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }];
  const PROP = { "36|PP": 5, "38|P": 0 };

  describe("payload (itemParaPayload)", () => {
    const base = rec();
    const mexido = (): any => ({
      ...rec(), variantes: VERDE, grade_proporcao: PROP, qtd_total: 14,
      grade: { "1": { "36|PP": { pedida: 9, recebida: 4, defeito: 1 }, "38|P": { pedida: 5, recebida: 5, defeito: 0 } } },
    });
    it("recebido + lacrado: cor, apelido, peso, quantidade por cor e proporção saem como a pessoa digitou", () => {
      const p: any = itens.itemParaPayload(mexido(), base);
      expect(p.variantes).toEqual(VERDE);
      expect(p.grade_proporcao).toEqual(PROP);
    });
    it("recebido + lacrado: a quantidade total e a pedida de cada célula seguem saindo como o servidor tem (recebida e defeito, os do rascunho)", () => {
      const p: any = itens.itemParaPayload(mexido(), base);
      expect(p.qtd_total).toBe(10);
      expect(p.grade_detalhe["1"]["36|PP"]).toEqual({ pedida: 5, recebida: 4, defeito: 1 });
      expect(p.grade_detalhe["1"]["38|P"]).toEqual({ pedida: 5, recebida: 5, defeito: 0 });
    });
    it("a outra metade, no mesmo código: o item lacrado ainda ENCOMENDADO segue mandando variantes e proporção do servidor", () => {
      const enc = itens.itemDeRow(itemLacrado("A", "Vestido", 1));
      const p: any = itens.itemParaPayload({ ...enc, variantes: VERDE, grade_proporcao: PROP } as any, enc);
      expect(p.variantes).toEqual(AZUL);
      expect(p.grade_proporcao).toEqual({ "36|PP": 1, "38|P": 1 });
    });
    it("Salvar sem mexer no item recebido e lacrado: nada sai diferente do que o servidor tem", () => {
      const igual: any = itens.itemParaPayload(rec(), base);
      const semBase: any = itens.itemParaPayload(rec());
      for (const k of ["variantes", "grade_proporcao", "qtd_total", "grade_detalhe"]) expect(igual[k], k).toEqual(semBase[k]);
    });
  });

  describe("devolverPedidaAoServidor com { estrutura: false }", () => {
    const srv = rec();
    it("só variantes/proporção diferentes: nada volta (desfeito = false), a cor digitada fica", () => {
      const meu: any = { ...rec(), variantes: VERDE, grade_proporcao: PROP };
      const r = ocLib.devolverPedidaAoServidor(meu, srv, { estrutura: false });
      expect(r.desfeito).toBe(false);
      expect(r.item.variantes).toEqual(VERDE);
      expect(r.item.grade_proporcao).toEqual(PROP);
    });
    it("pedida/quantidade diferentes: voltam ao servidor e a cor digitada fica", () => {
      const meu: any = { ...rec(), variantes: VERDE, qtd_total: 14, grade: { "1": { "36|PP": { pedida: 9, recebida: 5, defeito: 0 }, "38|P": { pedida: 5, recebida: 5, defeito: 0 } } } };
      const r = ocLib.devolverPedidaAoServidor(meu, srv, { estrutura: false });
      expect(r.desfeito).toBe(true);
      expect(r.item.qtd_total).toBe(10);
      expect(r.item.grade["1"]["36|PP"].pedida).toBe(5);
      expect(r.item.variantes).toEqual(VERDE);
      expect(r.celulas).toEqual(["item:A:grade:1:36|PP:pedida"]);
    });
    it("sem a opção (padrão), a estrutura continua voltando junto (item ainda não recebido)", () => {
      const meu: any = { ...rec(), variantes: VERDE };
      const r = ocLib.devolverPedidaAoServidor(meu, srv);
      expect(r.desfeito).toBe(true);
      expect(r.item.variantes).toEqual(AZUL);
    });
  });

  describe("merge (mesclarOcItens): o servidor traz o item recebido e lacrado", () => {
    const cab = { numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", prazo_pagamento: "30", parcelas_entrega: 1, data_nota_entrada: "", anexo_pedido_url: null } as any;
    const rodar = (live: any, over: { touchedGrade?: string[] } = {}) => {
      const base = colab.baseDe(cab, [rec()]);
      return colab.mesclarOcItens({
        base, live: { draft: cab, items: [live] }, fresh: { draft: cab, items: [rec()] },
        touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set(over.touchedGrade ?? []),
      });
    };
    it("a cor/peso/proporção que a pessoa digitou ficam, sem aviso de 'desfeito'", () => {
      const r = rodar({ ...rec(), variantes: VERDE, grade_proporcao: PROP });
      const a: any = r.items[0];
      expect(a.variantes).toEqual(VERDE);
      expect(a.grade_proporcao).toEqual(PROP);
      expect(r.desfeitos).toEqual([]);
      expect(r.limparIds).toEqual([]);
    });
    it("com a pedida e a quantidade mexidas também: elas voltam, a cor digitada fica, 1 aviso", () => {
      const r = rodar(
        { ...rec(), variantes: VERDE, qtd_total: 14, grade: { "1": { "36|PP": { pedida: 9, recebida: 5, defeito: 0 }, "38|P": { pedida: 5, recebida: 5, defeito: 0 } } } },
        { touchedGrade: ["item:A:grade:1:36|PP:pedida"] },
      );
      const a: any = r.items[0];
      expect(a.qtd_total).toBe(10);
      expect(a.grade["1"]["36|PP"].pedida).toBe(5);
      expect(a.variantes).toEqual(VERDE);
      expect(r.limparCelulas).toEqual(["item:A:grade:1:36|PP:pedida"]);
    });
    it("a outra metade: item lacrado ENCOMENDADO segue devolvendo variantes e proporção ao servidor", () => {
      const enc = itens.itemDeRow(itemLacrado("A", "Vestido", 1));
      const base = colab.baseDe(cab, [itens.itemDeRow(itemRow("A", "Vestido", 1))]);
      const r = colab.mesclarOcItens({
        base, live: { draft: cab, items: [{ ...itens.itemDeRow(itemRow("A", "Vestido", 1)), variantes: VERDE } as any] }, fresh: { draft: cab, items: [enc] },
        touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
      });
      expect((r.items[0] as any).variantes).toEqual(AZUL);
      expect(r.desfeitos.map((d) => d.id)).toEqual(["A"]);
    });
  });

  describe("a tela da OC", () => {
    const abrirRecebido = async () => {
      dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2)]);
      const qc = await montarDialog();
      await abrir("Vestido Midi");
      return qc;
    };
    it("no item recebido e lacrado as variantes seguem habilitadas (como hoje) e a quantidade e a pedida seguem cinza", async () => {
      await abrirRecebido();
      expect((campo("item:A:variante:1:peso") as HTMLInputElement).disabled).toBe(false);
      expect((campo("item:A:variante:1:qtd") as HTMLInputElement).disabled).toBe(false);
      expect((campo("item:A:qtd_total") as HTMLInputElement).disabled).toBe(true);
    });
    it("trocar o peso da variante e salvar: o Salvar manda o peso digitado; a quantidade e a pedida saem como o servidor tem", async () => {
      await abrirRecebido();
      await digitar(campo("item:A:variante:1:peso") as HTMLInputElement, "3");
      await clicar(botao("Salvar"));
      await tick(20);
      const c = chamadas("salvar_oc_p_acabado_itens");
      expect(c).toHaveLength(1);
      const a = c[0][1]._itens[0];
      expect(a.variantes[0].peso).toBe(3);
      expect(a.qtd_total).toBe(10);
      expect(a.grade_detalhe["1"]["36|PP"].pedida).toBe(5);
    });
    it("o peso digitado sobrevive a uma releitura da OC (outra pessoa salvou): nada é desfeito e nenhum aviso aparece", async () => {
      const qc = await abrirRecebido();
      await digitar(campo("item:A:variante:1:peso") as HTMLInputElement, "3");
      dados.tabelas.ocs_p_acabado = ocBase(
        [itemLacrado("A", "Vestido Midi", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5) }), itemRow("B", "Blusa Lia", 2, { valor_unitario: 51 })],
        { rev: 6 },
      );
      await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-p-acabado", "oc1"] }); });
      await tick(40);
      expect((campo("item:A:variante:1:peso") as HTMLInputElement).value).toBe("3");
      expect(toastMock.warning).not.toHaveBeenCalled();
    });
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// Correções da 8B (M1): quando o lacre chega, o conflito pendente SÓ da pedida e da quantidade desse item some (elas voltaram ao salvo).
describe("fix 8b M1: o lacre chega com conflito pendente da pedida/quantidade", () => {
  const cab = { numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", prazo_pagamento: "30", parcelas_entrega: 1, data_nota_entrada: "", anexo_pedido_url: null } as any;
  const A0 = () => itens.itemDeRow(itemRow("A", "Vestido Midi", 1));
  it("semConflitosDaPedidaDeLacrados tira só `item:<id>:grade:*:pedida` dos ids dados; recebida, defeito, outro item e conflito de linha ficam", () => {
    const pend = [
      { path: "item:A:grade:1:36|PP:pedida", meu: 7, dele: 6 },
      { path: "item:A:grade:1:36|PP:recebida", meu: 1, dele: 2 },
      { path: "item:B:grade:1:36|PP:pedida", meu: 7, dele: 6 },
      { path: "linha:A", meu: {}, dele: {} },
      { path: "data_prevista", meu: "a", dele: "b" },
    ];
    expect(ocLib.semConflitosDaPedidaDeLacrados(pend, ["A"]).map((c) => c.path)).toEqual([
      "item:A:grade:1:36|PP:recebida", "item:B:grade:1:36|PP:pedida", "linha:A", "data_prevista",
    ]);
    expect(ocLib.semConflitosDaPedidaDeLacrados(pend, [])).toHaveLength(5);
  });
  it("o merge devolve os ids dos itens cuja pedida voltou ao servidor (pedidaDevolvidaIds)", () => {
    const base = colab.baseDe(cab, [A0()]);
    const r = colab.mesclarOcItens({
      base, live: { draft: cab, items: [{ ...A0(), qtd_total: 12 } as any] }, fresh: { draft: cab, items: [itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1))] },
      touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
    });
    expect(r.pedidaDevolvidaIds).toEqual(["A"]);
  });
  it("conflito de LINHA cuja única diferença era a quantidade: some (a quantidade voltou ao salvo)", () => {
    const base = colab.baseDe(cab, [A0()]);
    const fresh: any = { ...itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1)), qtd_total: 15 };   // o servidor mudou a quantidade e lacrou
    const r = colab.mesclarOcItens({
      base, live: { draft: cab, items: [{ ...A0(), qtd_total: 12 } as any] }, fresh: { draft: cab, items: [fresh] },
      touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
    });
    expect((r.items[0] as any).qtd_total).toBe(15);
    expect(r.conflitos.some((c) => c.path === "linha:A")).toBe(false);
  });
  it("conflito de LINHA com OUTRO campo ainda diferente (valor): fica — nenhum outro conflito some", () => {
    const base = colab.baseDe(cab, [A0()]);
    const fresh: any = { ...itens.itemDeRow(itemLacrado("A", "Vestido Midi", 1)), qtd_total: 15 };
    const r = colab.mesclarOcItens({
      base, live: { draft: cab, items: [{ ...A0(), qtd_total: 12, valor_unitario: 55 } as any] }, fresh: { draft: cab, items: [fresh] },
      touched: new Set<string>(), touchedIds: new Set(["A"]), touchedGrade: new Set<string>(),
    });
    expect((r.items[0] as any).qtd_total).toBe(15);
    expect((r.items[0] as any).valor_unitario).toBe(55);
    expect(r.conflitos.some((c) => c.path === "linha:A")).toBe(true);
  });
  it("a tela: conflito de célula da pedida pendente antes do lacre some com ele e o Salvar destrava", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    const qc = await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement, "7");
    // 1) outra pessoa mexeu na MESMA célula (6) e salvou: conflito
    const gradeSrv = { "1": { "36|PP": { pedida: 6, recebida: 0, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } };
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1, { grade_detalhe: gradeSrv, qtd_total: 11 }), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-p-acabado", "oc1"] }); });
    await tick(40);
    expect(botao("Salvar")!.disabled).toBe(true);   // conflito pendente
    // 2) o produto é lacrado: a pedida e a quantidade valem o servidor, o conflito não tem mais o que decidir
    dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1, { grade_detalhe: gradeSrv, qtd_total: 11 }), itemRow("B", "Blusa Lia", 2)], { rev: 7 });
    await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-p-acabado", "oc1"] }); });
    await tick(40);
    expect((campo("item:A:grade:pedida:1:36|PP") as HTMLInputElement).value).toBe("6");
    expect(botao("Salvar")!.disabled).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 2ª rodada da 8B (re-revisão): em produto lacrado a cor COM PEDIDO não sai nem no item já recebido (lixinho escondido + rede de segurança no payload e na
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

  describe("contas puras", () => {
    it("pedidaDaVariante: soma a pedida da linha da variante; sem linha ou sem pedida = 0", () => {
      expect(ocLib.pedidaDaVariante(gradeDuas(), 2)).toBe(5);
      expect(ocLib.pedidaDaVariante(gradeDuas(), 1)).toBe(10);
      expect(ocLib.pedidaDaVariante(gradeDuas(), 3)).toBe(0);
      expect(ocLib.pedidaDaVariante({ "3": celulas([0, 0], 4) }, 3)).toBe(0);
      expect(ocLib.pedidaDaVariante(null, 1)).toBe(0);
    });
    it("comVariantesDePedida: a variante do servidor com pedida que sumiu volta (em ordem); a sem pedida que sumiu NÃO volta; nada a devolver = a mesma lista", () => {
      const srv = [VAR1, VAR2, VAR3];
      const gradeSrv = { ...gradeDuas(), "3": celulas([0, 0], 0) };
      const meu = [VAR1];
      expect(ocLib.comVariantesDePedida(meu, srv, gradeSrv)).toEqual([VAR1, VAR2]);
      const mexida = { ...VAR1, peso: 3 };
      expect(ocLib.comVariantesDePedida([mexida], srv, gradeSrv)).toEqual([mexida, VAR2]);
      const completa = [VAR1, VAR2];
      expect(ocLib.comVariantesDePedida(completa, srv, gradeSrv)).toBe(completa);
      expect(ocLib.comVariantesDePedida(undefined, srv, gradeSrv)).toEqual([VAR1, VAR2]);
      expect(ocLib.comVariantesDePedida(meu, undefined, gradeSrv)).toBe(meu);
    });
    it("gradeComPedidaDaBase com as variantes finais: a linha que a pessoa tirou e não tem pedida NÃO volta; com pedida, ou com variante, volta", () => {
      const srv = { ...gradeDuas(), "3": celulas([0, 0], 4) };
      const meu = { "1": celulas([5, 5], 5) };   // tirou a 2 (com pedida) e a 3 (sem pedida)
      const sem = ocLib.gradeComPedidaDaBase(meu as any, srv as any, { ordensComVariante: new Set(["1"]) });
      expect(Object.keys(sem).sort()).toEqual(["1", "2"]);
      expect(sem["2"]).toEqual(celulas([3, 2], 5));
      const comVar = ocLib.gradeComPedidaDaBase(meu as any, srv as any, { ordensComVariante: new Set(["1", "3"]) });
      expect(Object.keys(comVar).sort()).toEqual(["1", "2", "3"]);
      const antigo = ocLib.gradeComPedidaDaBase(meu as any, srv as any);   // sem a opção, o de sempre: tudo volta
      expect(Object.keys(antigo).sort()).toEqual(["1", "2", "3"]);
    });
    it("devolverPedidaAoServidor { estrutura: false }: a variante com pedida que sumiu volta e conta como desfeito; a sem pedida fica fora, sem linha solta na grade", () => {
      const srv = recComSemPedido();
      const srvDuas = recDuas();
      const meu: any = { ...srvDuas, variantes: [{ ...VAR1, peso: 3 }], grade: { "1": celulas([5, 5], 5) }, qtd_total: 10 };
      const r = ocLib.devolverPedidaAoServidor(meu, srvDuas, { estrutura: false });
      expect(r.desfeito).toBe(true);
      expect(r.item.variantes).toEqual([{ ...VAR1, peso: 3 }, VAR2]);
      expect(r.item.qtd_total).toBe(15);
      expect(Object.keys(r.item.grade).sort()).toEqual(["1", "2"]);
      // a cor SEM pedido que a pessoa tirou: continua fora, nada desfeito, nenhuma linha solta
      const meu2: any = { ...srv, variantes: [VAR1], grade: grade(5) };
      const r2 = ocLib.devolverPedidaAoServidor(meu2, srv, { estrutura: false });
      expect(r2.desfeito).toBe(false);
      expect(r2.item).toBe(meu2);
    });
  });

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
    const cab = { numero: "", empresa_id: "f1", representante_id: null, data_pedido: "2026-10-02", data_prevista: "", prazo_pagamento: "30", parcelas_entrega: 1, data_nota_entrada: "", anexo_pedido_url: null } as any;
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
      dados.tabelas.ocs_p_acabado = ocBase([item, itemRow("B", "Blusa Lia", 2)]);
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
      const a = chamadas("salvar_oc_p_acabado_itens")[0][1]._itens[0];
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
      const a = chamadas("salvar_oc_p_acabado_itens")[0][1]._itens[0];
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
      dados.tabelas.ocs_p_acabado = ocBase([itemLacrado("A", "Vestido Midi", 1, { ...RECEBIDO, ...DUAS }), itemRow("B", "Blusa Lia", 2)], { rev: 6 });
      await act(async () => { await qc.invalidateQueries({ queryKey: ["oc-p-acabado", "oc1"] }); });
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
  it("textoLacradoNaoExcluiOc: com produto e quem lacrou, só o produto, só quem lacrou, nenhum", () => {
    expect(lacrado.textoLacradoNaoExcluiOc({ produto: "Vestido Midi", porNome: "Ana" })).toBe("Vestido Midi está lacrado por Ana. Reabra o lacrado para excluir a OC.");
    expect(lacrado.textoLacradoNaoExcluiOc({ produto: "Vestido Midi" })).toBe("Vestido Midi está lacrado. Reabra o lacrado para excluir a OC.");
    expect(lacrado.textoLacradoNaoExcluiOc({ porNome: "Ana" })).toBe("Há produto lacrado por Ana. Reabra o lacrado para excluir a OC.");
    expect(lacrado.textoLacradoNaoExcluiOc({ produto: " ", porNome: "" })).toBe("Há produto lacrado. Reabra o lacrado para excluir a OC.");
  });
  it("mensagemRecusaExcluirOc: a recusa do pedido travado vira o texto de excluir com o nome do produto (HINT) e de quem lacrou (DETAIL); lacrado antigo sem DETAIL; outro erro = null", async () => {
    const { mensagemRecusaExcluirOc } = await import("@/lib/erro-mensagem");
    expect(mensagemRecusaExcluirOc(ERRO)).toBe("Vestido Midi está lacrado por Ana. Reabra o lacrado para excluir a OC.");
    expect(mensagemRecusaExcluirOc({ ...ERRO, details: "" })).toBe("Vestido Midi está lacrado. Reabra o lacrado para excluir a OC.");
    expect(mensagemRecusaExcluirOc({ code: "42501", message: "lacrado_pedido_travado" })).toBe("Há produto lacrado. Reabra o lacrado para excluir a OC.");
    expect(mensagemRecusaExcluirOc({ error: { ...ERRO } })).toBe("Vestido Midi está lacrado por Ana. Reabra o lacrado para excluir a OC.");
    expect(mensagemRecusaExcluirOc({ code: "42501", message: "lacrado_card_excluir" })).toBeNull();
    expect(mensagemRecusaExcluirOc({ code: "P0001", message: "lacrado_pedido_travado" })).toBeNull();
    expect(mensagemRecusaExcluirOc(null)).toBeNull();
  });
  it("(M0 e M1) as listas, ao excluir com a recusa do lacre, usam o texto com produto e quem lacrou e refazem a lista E a consulta da OC aberta", () => {
    for (const [arq, lista, oc] of [["entrada-saida.oc-p-acabado.tsx", "ocs_p_acabado", "oc-p-acabado"], ["entrada-saida.oc-p-importado.tsx", "ocs_importado", "oc-importado"]] as const) {
      const rota = ler(`src/routes/_authenticated/${arq}`);
      const mut = rota.slice(rota.indexOf("const deleteMutation"), rota.indexOf("const pedirExcluir"));
      expect(mut).toContain("mensagemRecusaExcluirOc(e)");
      expect(mut).toMatch(new RegExp(`if \\(recusa\\) \\{[\\s\\S]*?queryKey: \\["${lista}"\\][\\s\\S]*?queryKey: \\["${oc}"\\]`));
      expect(mut).toContain('toast.error(recusa ?? mensagemErro(e, "Erro ao excluir."))');
    }
  });
  it("(M2) 'Tirar da OC' recusado pelo lacre (a tela estava com o lacre velho): o toast é o de tirar, não o de mudar o pedido; a OC é relida", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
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
    expect(invalida.mock.calls.some((c) => JSON.stringify((c[0] as any)?.queryKey) === JSON.stringify(["oc-p-acabado", "oc1"]))).toBe(true);
  });
  it("(M2) o mesmo erro no Salvar comum segue com o texto de mudar o pedido", async () => {
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2)]);
    await montarDialog();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:valor_unitario") as HTMLInputElement, "60");
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: ERRO }));
    await clicar(botao("Salvar"));
    await tick(40);
    expect(toastMock.error).toHaveBeenCalledWith("Vestido Midi: Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.");
  });
});
