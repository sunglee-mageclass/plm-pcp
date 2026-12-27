// @vitest-environment happy-dom
// [Debugger 64º · NAV-C2 S1] OC de Produto Acabado e de Importado COM 2+ produtos, aberta por quem só VÊ a página (somente leitura):
// o leitor tem de conseguir ABRIR o cabeçalho de cada produto (lá mora o aviso "Pedido travado: produto lacrado por …") e VOLTAR — e NADA que grava pode ficar habilitado.
// Antes: o cabeçalho era um <button> e o Voltar também, os dois dentro do <fieldset disabled> do Sheet (ui/sheet.tsx) = mortos para o leitor.
// Conserto local (padrão C-056, `shared/leitura-navegavel.tsx`): só para quem só VÊ, o cabeçalho do acordeão vira `BotaoNavegacao` e o Voltar das 2 OCs vira `BotaoLeitura`
// (`div role="button"`, que nenhum fieldset desabilita). O fieldset do Sheet fica como está: campo, Salvar, Excluir, Tirar da OC, Receber, Imprimir… seguem travados.
// A varredura abaixo é a barreira: com TODOS os produtos abertos, os únicos controles habilitados são o Close do Sheet, os cabeçalhos dos produtos e o Voltar (+ navegação de
// leitura conhecida: "i"/zoom). "Imprimir pedido" fica DESABILITADO de propósito (o dono ainda vai decidir). Para quem edita nada muda (continua <button>).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpcMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const dados = vi.hoisted(() => ({ tabelas: {} as Record<string, any> }));
const escritas = vi.hoisted(() => ({ lista: [] as string[] }));

vi.mock("@/integrations/supabase/client", () => {
  const unico = (t: string) => { const v = dados.tabelas[t]; return Array.isArray(v) ? (v[0] ?? null) : (v ?? null); };
  const builder = (tabela: string) => {
    const b: any = new Proxy({}, {
      get(_, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve({ data: dados.tabelas[tabela] ?? [], error: null }).then(res, rej);
        if (prop === "maybeSingle" || prop === "single") return () => Promise.resolve({ data: unico(tabela), error: null });
        // qualquer escrita direta na tabela (insert/update/upsert/delete) fica registrada: o leitor não pode gerar nenhuma
        if (prop === "insert" || prop === "update" || prop === "upsert" || prop === "delete") return () => { escritas.lista.push(`${tabela}.${prop}`); return b; };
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

const { OcPaDialog } = await import("@/components/oc-p-acabado/OcPaDialog");
const { OcImpDialog } = await import("@/components/oc-p-importado/OcImpDialog");
const { ReadOnlyScope } = await import("@/components/RequirePermission");
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");

// ── fixtures (as mesmas dos testes do lacrado: 2 produtos, o 1º lacrado por "Ana") ──────────────────────────────────────────────────────────────────────
const grade = (rec = 0) => ({ "1": { "36|PP": { pedida: 5, recebida: rec, defeito: 0 }, "38|P": { pedida: 5, recebida: rec, defeito: 0 } } });
const LACRE_ANA = { lacrado: true, lacrado_por_nome: "Ana" };
const AVISO_ANA = "Pedido travado: produto lacrado por Ana. Para mudar o pedido, reabra o lacrado.";
const itemBase = (id: string, nome: string, ordem: number) => ({
  id, ordem, nome_produto: nome, grupo_id: "g1", categoria_id: "c1", subcategoria1_id: null, subcategoria2_id: null,
  ref_fornecedor: null, composicao: null, grade_proporcao: { "36|PP": 1, "38|P": 1 },
  variantes: [{ ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 10 }],
  qtd_total: 10, desconto_pct: 0, grade_detalhe: grade(), status: "encomendado",
  data_entrega: null, nota_fiscal: null, responsavel_recebimento_id: null, devolucao: null, revisao: null,
});
const itemPa = (id: string, nome: string, ordem: number, modelo: Record<string, unknown>) => ({
  ...itemBase(id, nome, ordem), produto_acabado_id: `prod-${id}`, valor_unitario: 50, produto: { ref: `REF-${id}`, modelo: { fotos_modelo: [], ...modelo } },
});
const ocPa = () => ({
  id: "oc1", numero: "BELDIV-00123", status: "encomendado", rev: 5, empresa_id: "f1", representante_id: null,
  data_pedido: "2026-10-02", data_prevista: "2026-10-20", data_entrega: null, prazo_pagamento: "30", parcelas_entrega: 1,
  data_nota_entrada: "2026-10-05", anexo_pedido_url: null,
  itens: [itemPa("A", "Vestido Midi", 1, LACRE_ANA), itemPa("B", "Blusa Lia", 2, {})],
});
const ETAPAS = [
  { id: "e1", ordem: 1, rotulo: "Sinal", base: "mercadoria", percentual: 30, data_vencimento: "2026-10-10", cotacao: 5 },
  { id: "e2", ordem: 2, rotulo: "Saldo", base: "mercadoria", percentual: 70, data_vencimento: "2026-11-10", cotacao: 5 },
];
const itemImp = (id: string, nome: string, ordem: number, modelo: Record<string, unknown>) => ({
  ...itemBase(id, nome, ordem), produto_importado_id: `prod-${id}`, valor_unitario_m1: 50, peso_kg: 0.4, transporte_m2: 12, custo_unitario_landed_real: 21.5,
  produto: { ref: `REF-${id}`, foto_url: null, modelo: { fotos_modelo: [], ...modelo } },
});
const ocImp = () => ({
  id: "oc1", numero: "SHEDIV-00123", status: "encomendado", rev: 5, empresa_id: "f1", representante_id: null,
  data_pedido: "2026-10-02", data_prevista: "2026-10-20", data_entrega: null, moeda_compra: "RMB", moeda_intermediaria: "USD", cotacao_ref: 5, cotacao_final: 5.5,
  custo_unitario_landed_real: 21.5, data_nota_entrada: "2026-10-05", anexo_pedido_url: null, etapas: ETAPAS,
  itens: [itemImp("A", "Vestido Midi", 1, LACRE_ANA), itemImp("B", "Blusa Lia", 2, {})],
});

// ── utilitários ─────────────────────────────────────────────────────────────────────────────────────────────────────
let root: Root | null = null;
let host: HTMLElement | null = null;
const onClose = vi.fn(); const onSaved = vi.fn(); const onDelete = vi.fn();
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const clicar = async (el: Element | null | undefined) => {
  if (!el) throw new Error("elemento não encontrado");
  await act(async () => { (el as HTMLElement).click(); });
  await tick(10);
};
const texto = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const nomeDe = (el: Element) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().replace(/\s+/g, " ");

// regras do navegador que o happy-dom não aplica: controle de formulário dentro de `fieldset[disabled]` está desabilitado
const ehControle = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
const travado = (el: Element) => ehControle(el) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
const vivo = (el: Element | null | undefined): el is HTMLElement => !!el && !travado(el) && el.getAttribute("aria-disabled") !== "true";

/** Os cabeçalhos dos produtos: o `OcItemAcordeao` (id do DOM = "oc-item-…" não existe; casa pelo `aria-expanded` + o nome do produto no cabeçalho). */
const cabecalho = (nome: string) => Array.from(document.querySelectorAll<HTMLElement>("[aria-expanded]")).find((b) => (b.textContent ?? "").includes(nome) && b.closest("[class*='rounded-lg']"));
const voltar = () => Array.from(document.querySelectorAll<HTMLElement>('[aria-label="Voltar"]'))[0];
const porRotulo = (rotulo: string) => Array.from(document.querySelectorAll<HTMLElement>(`[aria-label="${rotulo}"]`));
const botaoPorTexto = (txt: string) => Array.from(document.querySelectorAll<HTMLElement>("button, [role='button']")).find((b) => (b.textContent ?? "").trim().includes(txt));

// ── a varredura (a barreira da regra dura: nenhum controle que GRAVA fica habilitado para o leitor) ───────────────────────────────────────────────────────
// Habilitados = (1) form-controls nativos NÃO travados + (2) `[role="button"]` sem aria-disabled que NÃO seja navegação conhecida. Navegação conhecida = o cabeçalho do acordeão
// (1º filho do card do produto, com aria-expanded), o Voltar (rótulo exato, no rodapé) e o "i"/zoom de leitura. Controle novo com outro rótulo/lugar APARECE na lista e derruba o teste.
function ehNavegacaoConhecida(el: HTMLElement): boolean {
  const rotulo = el.getAttribute("aria-label");
  if (rotulo === "Voltar") return el.tagName === "DIV" && !el.hasAttribute("aria-expanded");
  if (el.hasAttribute("aria-expanded")) return el.tagName === "DIV" && el.parentElement?.firstElementChild === el && el.parentElement.className.includes("rounded-lg");
  if (el.getAttribute("data-testid") === "zoom-abrir") return el.tagName === "DIV";
  if (el.tagName === "SPAN" && el.children.length === 1 && el.querySelector(":scope > svg.lucide-info") !== null && (el.textContent ?? "").trim() === "") return true; // "i" (InfoHover/CondicaoInfo)
  return false;
}
const nativosHabilitados = () => Array.from(document.querySelectorAll("button, input, select, textarea")).filter((el) => !travado(el));
const roleButtonsHabilitados = () => Array.from(document.querySelectorAll<HTMLElement>('[role="button"]:not([aria-disabled="true"])'));
const habilitados = () => [...nativosHabilitados(), ...roleButtonsHabilitados().filter((el) => !ehNavegacaoConhecida(el))].map(nomeDe);
/** Outros jeitos de gravar que não são `<button>`/`<input>`: link, texto editável e widgets ARIA (switch, checkbox, combobox, aba, item de menu…) fora de qualquer trava. Nenhum pode estar vivo para o leitor. */
const outrosVivos = () =>
  Array.from(document.querySelectorAll<HTMLElement>(
    'a[href], [contenteditable]:not([contenteditable="false"]), summary, [role="switch"], [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"], [role="spinbutton"], [role="slider"], [role="tab"], [role="menuitem"], [role="option"]',
  )).filter((el) => vivo(el)).map(nomeDe);

async function montar(el: any, leitor: boolean) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const conteudo = leitor ? createElement(ReadOnlyScope, { value: true }, el) : el;
  await act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, conteudo)); });
  await tick(30);
}
const EMPRESAS_PA = [{ id: "f1", nome_fantasia: "Bella Malhas", representantes: [] }];
const EMPRESAS_IMP = [{ id: "f1", nome_fantasia: "Shenzhen Co", representantes: [] }];

beforeEach(() => {
  rpcMock.mockReset(); onClose.mockReset(); onSaved.mockReset(); onDelete.mockReset();
  Object.values(toastMock).forEach((f) => f.mockReset());
  escritas.lista = [];
  dados.tabelas = {};
  rpcMock.mockImplementation(async (nome: string) => (nome === "get_user_tenant_id" ? { data: null, error: null } : { data: "oc1", error: null }));
});
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

const CASOS = [
  { rotulo: "Produto Acabado", semear: () => { dados.tabelas.ocs_p_acabado = ocPa(); }, tela: () => createElement(OcPaDialog as any, { ocId: "oc1", empresas: EMPRESAS_PA, onClose, onSaved, onDelete }) },
  { rotulo: "Importado", semear: () => { dados.tabelas.ocs_importado = ocImp(); }, tela: () => createElement(OcImpDialog as any, { ocId: "oc1", empresas: EMPRESAS_IMP, onClose, onSaved, onDelete }) },
];

for (const c of CASOS) {
  describe(`OC de ${c.rotulo} com 2 produtos — quem só VÊ`, () => {
    it("abre e fecha o cabeçalho de cada produto e lê o aviso 'Pedido travado: produto lacrado por Ana'", async () => {
      c.semear();
      await montar(c.tela(), true);
      const a = cabecalho("Vestido Midi")!; const b = cabecalho("Blusa Lia")!;
      expect(a, "cabeçalho do produto lacrado").toBeTruthy();
      expect(b, "cabeçalho do outro produto").toBeTruthy();
      expect(vivo(a), "cabeçalho do produto lacrado não está travado para o leitor").toBe(true);
      expect(vivo(b)).toBe(true);
      expect(a.getAttribute("aria-expanded")).toBe("false");
      expect(texto()).not.toContain("Pedido travado");
      await clicar(a);
      expect(cabecalho("Vestido Midi")!.getAttribute("aria-expanded")).toBe("true");
      expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')?.textContent).toBe(AVISO_ANA);
      await clicar(b);
      expect(cabecalho("Blusa Lia")!.getAttribute("aria-expanded")).toBe("true");
      // o aviso é só do produto lacrado: 1 faixa só
      expect(document.querySelectorAll('[data-testid="aviso-pedido-lacrado"]')).toHaveLength(1);
      await clicar(cabecalho("Vestido Midi"));
      expect(cabecalho("Vestido Midi")!.getAttribute("aria-expanded")).toBe("false");
      expect(document.querySelector('[data-testid="aviso-pedido-lacrado"]')).toBeNull();
    });

    it("o cabeçalho também abre pelo teclado (Enter e Espaço), como um <button>", async () => {
      c.semear();
      await montar(c.tela(), true);
      const a = cabecalho("Vestido Midi")!;
      a.focus();
      await act(async () => { a.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
      await tick(10);
      expect(cabecalho("Vestido Midi")!.getAttribute("aria-expanded")).toBe("true");
      await act(async () => {
        const e = cabecalho("Vestido Midi")!;
        e.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
        e.dispatchEvent(new KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true }));
      });
      await tick(10);
      expect(cabecalho("Vestido Midi")!.getAttribute("aria-expanded")).toBe("false");
    });

    it("Voltar está habilitado e fecha a OC (o × some no celular: é o único jeito de sair)", async () => {
      c.semear();
      await montar(c.tela(), true);
      expect(porRotulo("Voltar")).toHaveLength(1);
      expect(vivo(voltar()), "Voltar vivo para o leitor").toBe(true);
      expect(onClose).not.toHaveBeenCalled();
      await clicar(voltar());
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("NADA que grava fica habilitado: com os 2 produtos abertos, só Close, os 2 cabeçalhos e o Voltar; Imprimir pedido segue desabilitado", async () => {
      c.semear();
      await montar(c.tela(), true);
      await clicar(cabecalho("Vestido Midi")); await clicar(cabecalho("Blusa Lia"));
      expect(document.querySelectorAll("input, select, textarea").length, "a varredura não é vazia: há campos na tela").toBeGreaterThan(10);
      expect(habilitados().sort()).toEqual(["Close"]); // só o × do Sheet entre os nativos; os role=button conhecidos (cabeçalhos, Voltar, "i") ficam fora da lista
      expect(outrosVivos()).toEqual([]);
      // os role=button conhecidos que estão vivos: exatamente os 2 cabeçalhos + o Voltar (+ "i"/zoom de leitura)
      const vivos = roleButtonsHabilitados().filter(ehNavegacaoConhecida).filter((el) => el.hasAttribute("aria-expanded") || el.getAttribute("aria-label") === "Voltar").map(nomeDe).sort();
      expect(vivos.filter((n) => n === "Voltar")).toHaveLength(1);
      expect(vivos.filter((n) => n !== "Voltar")).toHaveLength(2);
      // as escritas conhecidas estão TRAVADAS (existem na tela e estão travadas — não somem)
      for (const txt of ["Salvar", "Imprimir", "Excluir", "Tirar da OC", "Marcar este produto como recebido", "Redistribuir por peso", "Adicionar variante"]) {
        const el = botaoPorTexto(txt);
        expect(el, txt).toBeTruthy();
        expect(vivo(el), `${txt} deve estar travado para o leitor`).toBe(false);
      }
      expect(vivo(porRotulo("Imprimir pedido")[0])).toBe(false);
    });

    it("a navegação do leitor não grava nada: abrir/fechar os produtos e Voltar não chamam RPC de escrita nem escrevem em tabela", async () => {
      c.semear();
      await montar(c.tela(), true);
      await clicar(cabecalho("Vestido Midi")); await clicar(cabecalho("Blusa Lia")); await clicar(cabecalho("Vestido Midi")); await clicar(voltar());
      expect(escritas.lista).toEqual([]);
      const rpcsEscrita = rpcMock.mock.calls.map((x) => String(x[0])).filter((n) => /^(salvar|receber|excluir|fazer|vincular|desvincular|tirar|marcar|aprovar|baixar|enviar)/.test(n));
      expect(rpcsEscrita).toEqual([]);
    });

    it("quem EDITA: nada muda — cabeçalho e Voltar continuam <button> nativos e habilitados, e os campos ficam livres", async () => {
      c.semear();
      await montar(c.tela(), false);
      const a = cabecalho("Vestido Midi")!;
      expect(a.tagName).toBe("BUTTON");
      expect(voltar().tagName).toBe("BUTTON");
      expect(vivo(a)).toBe(true);
      expect(vivo(voltar())).toBe(true);
      await clicar(a);
      expect(cabecalho("Vestido Midi")!.getAttribute("aria-expanded")).toBe("true");
      // a varredura enxerga o que é de escrita: editor tem muitos controles habilitados (Imprimir, Salvar…); prova de que a lista do leitor não é vazia por defeito
      expect(habilitados().length).toBeGreaterThan(5);
      expect(vivo(porRotulo("Imprimir pedido")[0])).toBe(true);
    });
  });
}
