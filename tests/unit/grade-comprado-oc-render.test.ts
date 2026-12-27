// @vitest-environment happy-dom
// E2 (grade do Produto Acabado ↔ card em mão dupla, Deploy E parte d, Task 12): a TELA da OC confere a proporção da pedida por cor (marca, sugere, trava o Salvar), refaz a cor pelo total, avisa custo fechado
// e peso, traduz as recusas do servidor e relê o produto e a grade do card depois de salvar. Harness (supabase falso, react-dom/client) copiado de `r13-t7-oc-pa-dialog-render.test.ts`.
// [urg R13 T7] A tela da OC de Produto Acabado COM VÁRIOS produtos — RENDER real (react-dom/client + happy-dom) com o supabase mockado:
//   - topo "X de N produtos recebidos"; Excluir desabilitado com produto recebido;
//   - TIRAR da OC (confirmação; recebido e único produto desabilitados; salva junto, UM Salvar, item ausente, `_rev_base`);
//   - ADICIONAR produto (picker → `{produto_acabado_id, do_produto:true}` no Salvar);
//   - RECEBER um produto (`receber_item_oc_p_acabado` com o estado completo + `item_*`);
//   - colaboração: P0409 → merge → retry com o rev novo e o estado MESCLADO (refs vivos); conflito real trava o Salvar.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));
const modulo = vi.hoisted(() => ({ ok: true }));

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
vi.mock("@/hooks/useRequerModulo", () => ({
  useRequerModulo: () => (modulo.ok ? { ok: true, faltam: [], motivo: "" } : { ok: false, faltam: ["producao"], motivo: "Precisa do módulo Produção — fale com o administrador do sistema." }),
}));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
vi.mock("@/lib/print", () => ({ printWithImages: vi.fn() }));
vi.mock("@/components/shared/UnsavedChangesGuard", () => ({
  useUnsavedGuard: ({ onClose }: { onClose?: () => void }) => ({ requestClose: () => onClose?.(), requestAction: (fn: () => void) => fn(), confirm: null }),
  UnsavedChangesGuard: () => null,
}));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: () => null }));

const { OcPaDialog } = await import("@/components/oc-p-acabado/OcPaDialog");
const oc = await import("@/lib/oc-multi-itens");
const fech = await import("@/lib/fechamento");
const gc = await import("@/lib/grade-comprado");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

// ── utilitários ─────────────────────────────────────────────────────────────────────────────────────────────────────
let root: Root | null = null;
let host: HTMLElement | null = null;
const onClose = vi.fn(); const onSaved = vi.fn(); const onDelete = vi.fn();
async function montar(ocId: string | null = "oc1") {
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
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const botoes = () => Array.from(document.querySelectorAll("button")) as HTMLButtonElement[];
const botao = (txt: string) => botoes().find((b) => b.textContent?.trim().includes(txt));
const clicar = async (b: Element | null | undefined) => {
  if (!b) throw new Error("elemento não encontrado");
  await act(async () => { (b as HTMLElement).click(); });
  await tick(10);
};
const texto = () => (document.body.textContent ?? "").replace(/\u00a0/g, " "); // brl() usa espaço sem quebra
const cabecalhoItem = (nome: string) => botoes().find((b) => b.hasAttribute("aria-expanded") && b.textContent?.includes(nome));
const abrir = async (nome: string) => { await clicar(cabecalhoItem(nome)); };
const digitar = async (el: HTMLInputElement, valor: string) => {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const campoPorRotulo = (rotulo: string) => {
  const l = Array.from(document.querySelectorAll("label")).find((x) => x.textContent?.trim().startsWith(rotulo));
  return l?.parentElement?.querySelector("input") as HTMLInputElement | null;
};

beforeEach(() => {
  rpcMock.mockReset(); onClose.mockReset(); onSaved.mockReset(); onDelete.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
  dados.tabelas = {};
  modulo.ok = true;
  rpcMock.mockImplementation(async (nome: string) => (nome === "get_user_tenant_id" ? { data: null, error: null } : { data: "oc1", error: null }));
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

// ── fixtures ────────────────────────────────────────────────────────────────────────────────────────────────────────
const grade = (rec = 0) => ({ "1": { "36|PP": { pedida: 5, recebida: rec, defeito: 0 }, "38|P": { pedida: 5, recebida: rec, defeito: 0 } } });
const itemRow = (id: string, nome: string, ordem: number, over: Record<string, unknown> = {}) => ({
  id, ordem, produto_acabado_id: `prod-${id}`, nome_produto: nome, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1, "38|P": 1 },
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }],
  qtd_total: 10, valor_unitario: 50, desconto_pct: 0, grade_detalhe: grade(), status: "encomendado",
  data_entrega: null, nota_fiscal: null, responsavel_recebimento_id: null, devolucao: null, revisao: null,
  produto: { ref: `REF-${id}`, modelo: { fotos_modelo: [] } }, ...over,
});
const ocBase = (itens: unknown[], over: Record<string, unknown> = {}) => ({
  id: "oc1", numero: "BELDIV-00123", status: "encomendado", rev: 5, empresa_id: "f1", representante_id: null,
  data_pedido: "2026-10-02", data_prevista: "2026-10-20", data_entrega: null, prazo_pagamento: "30", parcelas_entrega: 1,
  data_nota_entrada: "2026-10-05", anexo_pedido_url: null, itens, ...over,
});
const tres = () => [itemRow("A", "Vestido Midi", 1), itemRow("B", "Blusa Lia", 2), itemRow("C", "Short Zoe", 3, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: grade(5) })];
const chamadas = (nome: string) => rpcMock.mock.calls.filter((c) => c[0] === nome);

dados.tabelas = {};

const campo = (path: string) => document.querySelector<HTMLInputElement>(`[data-colab-path="${path}"]`);
const porId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const salvarBtn = () => botoes().find((b) => (b.textContent ?? "").trim() === "Salvar") as HTMLButtonElement;
const dois = (over: Record<string, unknown> = {}) => [itemRow("A", "Vestido Midi", 1, over), itemRow("B", "Blusa Lia", 2)];

describe("E2 — a OC confere a proporção da pedida por cor", () => {
  it("fora da proporção: cor marcada, sugestão com 'Usar sugestão', Salvar travado com 'Verifique a proporção.'; a sugestão destrava e manda a linha certa; depois de salvar relê o produto e a grade do card", async () => {
    dados.tabelas.ocs_p_acabado = ocBase(dois());
    const qc = await montar();
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await abrir("Vestido Midi");
    expect(salvarBtn().disabled).toBe(false);
    await digitar(campo("item:A:grade:pedida:1:36|PP")!, "7"); // 7 + 5 = 12, proporção 1:1 => 6 e 6
    expect(porId("proporcao-cor-1")?.textContent).toContain("Verifique a proporção.");
    expect(porId("proporcao-cor-1")?.textContent).toContain("Sugestão: PP 6 · P 6");
    expect(salvarBtn().disabled).toBe(true);
    expect(texto()).toContain(gc.TEXTO_VERIFIQUE_PROPORCAO);
    await clicar(botao("Usar sugestão"));
    expect(porId("proporcao-cor-1")).toBeNull();
    expect(salvarBtn().disabled).toBe(false);
    await clicar(salvarBtn());
    await tick(20);
    const c = chamadas("salvar_oc_p_acabado_itens");
    expect(c).toHaveLength(1);
    expect(c[0][1]._itens[0].grade_detalhe["1"]["36|PP"].pedida).toBe(6);
    expect(c[0][1]._itens[0].grade_detalhe["1"]["38|P"].pedida).toBe(6);
    expect(c[0][1]._itens[0].qtd_total).toBe(12);
    const chaves = invalida.mock.calls.map((x) => JSON.stringify((x[0] as any)?.queryKey));
    for (const k of [["produtos-acabados"], ["modelo-grades-revenda"], ["plan-comprado-produto"]]) expect(chaves).toContain(JSON.stringify(k));
  });
  it("o total por cor refaz a pedida da cor pela proporção (e a quantidade total do item acompanha)", async () => {
    dados.tabelas.ocs_p_acabado = ocBase(dois());
    await montar();
    await abrir("Vestido Midi");
    await digitar(porId("total-cor-1") as HTMLInputElement, "20");
    expect(campo("item:A:grade:pedida:1:36|PP")!.value).toBe("10");
    expect(campo("item:A:grade:pedida:1:38|P")!.value).toBe("10");
    expect(campo("item:A:qtd_total")!.value).toBe("20");
    expect(porId("proporcao-cor-1")).toBeNull();
    expect(salvarBtn().disabled).toBe(false);
  });
  it("item recebido não confere; item que ninguém mexeu (divergência antiga) também não trava", async () => {
    const torta = { 1: { "36|PP": { pedida: 7, recebida: 0, defeito: 0 }, "38|P": { pedida: 5, recebida: 0, defeito: 0 } } };
    dados.tabelas.ocs_p_acabado = ocBase([itemRow("A", "Vestido Midi", 1, { status: "recebido", data_entrega: "2026-10-05", grade_detalhe: torta, qtd_total: 12 }), itemRow("B", "Blusa Lia", 2, { grade_detalhe: torta, qtd_total: 12 })]);
    await montar();
    await abrir("Vestido Midi"); await abrir("Blusa Lia");
    expect(porId("proporcao-cor-1")).toBeNull();
    expect(salvarBtn().disabled).toBe(false);
    await digitar(campo("item:B:valor_unitario")!, "60"); // mexer em outra coisa não torna o item "tocado"
    expect(salvarBtn().disabled).toBe(false);
  });
  it("custo fechado: avisa que a OC difere do produto (e só quando difere)", async () => {
    const prod = (qtd: number) => ({ ref: "R1", qtd_total: qtd, grade_proporcao: { "36|PP": 1, "38|P": 1 }, variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd }], modelo: { fotos_modelo: [], custo_fechado_em: "2026-12-01T10:00:00Z" } });
    dados.tabelas.ocs_p_acabado = ocBase(dois({ produto: prod(8) }));
    await montar();
    await abrir("Vestido Midi");
    expect(porId("aviso-oc-difere-custo-fechado")?.textContent).toBe(gc.TEXTO_OC_DIFERE_CUSTO_FECHADO);
    await act(async () => { root?.unmount(); }); root = null; host?.remove(); host = null;
    dados.tabelas.ocs_p_acabado = ocBase(dois({ produto: prod(10) }));
    await montar();
    await abrir("Vestido Midi");
    expect(porId("aviso-oc-difere-custo-fechado")).toBeNull();
  });
  it("mudar o peso de uma cor que o produto já tem avisa que a OC não o muda", async () => {
    const produto = { ref: "R1", qtd_total: 10, grade_proporcao: { "36|PP": 1, "38|P": 1 }, variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }], modelo: { fotos_modelo: [] } };
    dados.tabelas.ocs_p_acabado = ocBase(dois({ produto }));
    await montar();
    await abrir("Vestido Midi");
    expect(porId("aviso-peso-nao-muda")).toBeNull();
    await digitar(campo("item:A:variante:1:peso")!, "3");
    expect(porId("aviso-peso-nao-muda")?.textContent).toBe(oc.TEXTO_PESO_NAO_MUDA_PELA_OC);
  });
  it("as recusas grade_fora_proporcao e integracao_travado: variantes chegam traduzidas", async () => {
    dados.tabelas.ocs_p_acabado = ocBase(dois());
    await montar();
    await abrir("Vestido Midi");
    await digitar(campo("item:A:valor_unitario")!, "61");
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "P0001", message: 'grade_fora_proporcao: v1 esperado {"36|PP": 6, "38|P": 6}' } }));
    await clicar(salvarBtn()); await tick(30);
    expect(String(toastMock.error.mock.calls[0]?.[0])).toContain("Cor 1");
    expect(String(toastMock.error.mock.calls[0]?.[0])).toContain("Verifique a proporção.");
    rpcMock.mockImplementationOnce(async () => ({ data: null, error: { code: "42501", message: "integracao_travado: variantes" } }));
    await clicar(salvarBtn()); await tick(30);
    expect(String(toastMock.error.mock.calls[1]?.[0])).toContain("Integração");
  });
});

describe("E2 — regras puras da OC (oc-multi-itens) e o aviso do reabrir", () => {
  const item = (grade: Record<string, Record<string, number>>, over: Record<string, unknown> = {}) => ({
    id: "A", status: "encomendado" as const, produtoId: "p1", grade_proporcao: { PP: 1, P: 1 }, qtd_total: 10,
    variantes: [{ ordem: 1, cor_id: "c", cor_apelido_id: null, peso: 1, qtd: 10 }],
    grade: Object.fromEntries(Object.entries(grade).map(([o, l]) => [o, Object.fromEntries(Object.entries(l).map(([t, p]) => [t, { pedida: p, recebida: 0, defeito: 0 }]))])), ...over,
  });
  it("só confere item tocado, com produto, não recebido", () => {
    const base = item({ 1: { PP: 7, P: 5 } }, { qtd_total: 12 });
    expect(oc.conferirProporcaoDoItem(base, base, false).aplica).toBe(false);                          // ninguém mexeu
    expect(oc.conferirProporcaoDoItem({ ...base, qtd_total: 13 }, base, false).foraDaProporcao).toHaveLength(1);
    expect(oc.conferirProporcaoDoItem({ ...base, status: "recebido" }, null, false).aplica).toBe(false);
    expect(oc.conferirProporcaoDoItem({ ...base, produtoId: null }, null, false).aplica).toBe(false);
    expect(oc.conferirProporcaoDoItem({ ...base, id: null, doProduto: true }, null, false).aplica).toBe(false);
  });
  it("Acessórios: a linha é só {UN: total}; total por cor e sugestão", () => {
    const a = item({ 1: { UN: 3 } }, { grade_proporcao: {}, qtd_total: 3 });
    expect(oc.conferirProporcaoDoItem(a, null, true).foraDaProporcao).toHaveLength(0);
    const r = oc.aplicarTotalDaCor({ ...a, grade: { "1": { UN: { pedida: 3, recebida: 2, defeito: 1 } } } }, 1, 8, true);
    expect(r.grade["1"].UN).toEqual({ pedida: 8, recebida: 2, defeito: 1 });
    expect(r.qtd_total).toBe(8);
    const sem = item({ 1: { PP: 4 } }, { grade_proporcao: {} });
    expect(oc.conferirProporcaoDoItem(sem, null, false).foraDaProporcao[0].esperado).toEqual({});
    expect(oc.aplicarTotalDaCor(sem, 1, 9, false)).toBe(sem); // sem proporção não há como repartir
  });
  it("avisoGradeOcDoRetorno: motivo traduzido, loja_diferente à parte, sem tradução = texto genérico, aplicou = nada", () => {
    expect(fech.avisoGradeOcDoRetorno({ grade_oc: { aplicou: false, motivo: "loja_diferente" } })).toBe("Este item é de outra loja e não pode ser usado aqui.");
    expect(fech.avisoGradeOcDoRetorno({ grade_oc: { aplicou: false, motivo: "grade_fora_proporcao" } })).toContain("Verifique a proporção.");
    expect(fech.avisoGradeOcDoRetorno({ grade_oc: { aplicou: false, motivo: "integracao_travado" } })).toContain("Integração");
    expect(fech.avisoGradeOcDoRetorno({ grade_oc: { aplicou: false, motivo: "sobra_nao_confirmada" } })).toBe("A grade da OC não pôde ser aplicada; ajuste pela OC.");
    expect(fech.avisoGradeOcDoRetorno({ grade_oc: { aplicou: false, pulou: "lacrado" } })).toBe("A grade da OC não pôde ser aplicada; ajuste pela OC.");
    expect(fech.avisoGradeOcDoRetorno({ grade_oc: { aplicou: true } })).toBeNull();
    expect(fech.avisoGradeOcDoRetorno({})).toBeNull();
    expect(fech.avisoGradeOcDoRetorno(null)).toBeNull();
  });
});
