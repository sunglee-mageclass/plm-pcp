// @vitest-environment happy-dom
// Pai por cor (T5) — o que as telas da Integração dizem do pai, cada uma pela SUA fonte:
//   • `resumoPaisGerarJson`/`contagemJsonGerado` (gerar-json.ts, puros): a linha nova do resultado do Gerar JSON;
//   • IntegrarDialog: "Pais por cor N · Sublinhas M" (o dado SALVO do `integracao_previa`);
//   • GerarJsonDialog (resultado): "N produtos · M pais por cor" (contados do JSON que a API entregou);
//   • ApiAba › Acessos recentes: o cabeçalho "Linhas (produto + pais + sublinhas)" (Ruling P12: a contagem é o `count(*)` de integracao_linhas — inclui a linha do produto).
// Fica num arquivo PRÓPRIO (e não em integracao-gerar-json.test.ts) porque aquele arquivo é da T4 (revisada em paralelo).
// Componente = `createRoot` + `act` (mesmo molde de integracao-trava-tela.test.ts); Testing Library NÃO está instalada.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { contagemJsonGerado, resumoPaisGerarJson } from "@/lib/integracao/gerar-json";
import { lerLista } from "@/lib/integracao/produtos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// ── mocks (hoisted): nenhum I/O de verdade ──────────────────────────────────────────────────────────────────────────
const rpcSpy = vi.hoisted(() => vi.fn());
const gerarSpy = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcSpy } }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn, createServerFn: () => ({}) }));
vi.mock("@/lib/integracao/gerar-json.functions", () => ({ gerarJsonIntegracao: gerarSpy }));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ history: { back: () => {} } }),
  useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  Link: ({ children }: { children: ReactNode }) => h("a", null, children),
}));
vi.mock("@/components/RequirePermission", () => ({ useReadOnly: () => false }));
// `useIntegracao` real traria o TanStack Query de verdade da lista/config; aqui só o que os diálogos/aba importam.
vi.mock("@/components/integracao/useIntegracao", () => ({
  TEXTO_LOJA_INDISPONIVEL: "indisponivel", TEXTO_LOJA_MUDOU: "mudou", chaveConfig: (t: string) => ["integracao-config", t],
  confirmarLojaAtiva: vi.fn(async () => ({ tenantId: "t1", nome: "Loja Teste" })),
  invalidarIntegracao: vi.fn(),
  useIntegracaoConfig: () => ({ data: undefined, isError: false, isLoading: true, isFetching: false, refetch: vi.fn() }),
}));

/** Monta num <div> do body (happy-dom) dentro de um QueryClientProvider; `esperar` deixa as promises/queries assentarem. */
async function montar(el: ReturnType<typeof h>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(h(QueryClientProvider, { client: qc }, el)); });
  const esperar = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
  await esperar();
  return { container, esperar, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}
/** O diálogo mora num portal do body (Radix), não no container. */
const textoDaTela = () => document.body.textContent ?? "";
const achar = (re: RegExp, tag = "button") =>
  Array.from(document.body.querySelectorAll<HTMLElement>(tag)).find((b) => re.test(b.textContent ?? ""));

beforeEach(() => {
  rpcSpy.mockReset();
  gerarSpy.mockReset();
  document.body.replaceChildren();
});

describe("resumoPaisGerarJson — linha nova do resultado do Gerar JSON (concordância 1 / N)", () => {
  it("'N produtos · M pais por cor'; singular em 1 (produto, pai)", () => {
    expect(resumoPaisGerarJson(2, 3)).toBe("2 produtos · 3 pais por cor");
    expect(resumoPaisGerarJson(1, 3)).toBe("1 produto · 3 pais por cor");
    expect(resumoPaisGerarJson(1, 1)).toBe("1 produto · 1 pai por cor");
    expect(resumoPaisGerarJson(5, 1)).toBe("5 produtos · 1 pai por cor");
    expect(resumoPaisGerarJson(0, 0)).toBe("0 produtos · 0 pais por cor");
  });
});

describe("contagemJsonGerado — lê o texto do arquivo (a API entrega 1 objeto por cor)", () => {
  it("produtos = pagina.produtos; pais por cor = produtos.length", () => {
    const j = { versao: 1, pagina: { limite: 50, maximo: 50, produtos: 2 }, produtos: [{ cor_chave: "a" }, { cor_chave: "b" }, { cor_chave: "c" }] };
    expect(contagemJsonGerado(JSON.stringify(j, null, 2))).toEqual({ produtos: 2, pais: 3 });
  });
  it("sem pagina.produtos (arquivo antigo/legado) = 0 produtos; produtos ausente/ilegível = 0 pais; JSON inválido = 0/0", () => {
    expect(contagemJsonGerado(JSON.stringify({ pagina: {}, produtos: [{}, {}] }))).toEqual({ produtos: 0, pais: 2 });
    expect(contagemJsonGerado(JSON.stringify({ pagina: { produtos: "x" }, produtos: "lixo" }))).toEqual({ produtos: 0, pais: 0 });
    expect(contagemJsonGerado("não é json")).toEqual({ produtos: 0, pais: 0 });
    expect(contagemJsonGerado("null")).toEqual({ produtos: 0, pais: 0 });
  });
});

describe("IntegrarDialog — 'Pais por cor N · Sublinhas M'", () => {
  const ASS = "a".repeat(64);
  const previa = (linhas: unknown[]) => ({
    campos: ["nome"], precisa_ver_custos: false, pode_ver_custos: true,
    produtos: [{ modelo_id: "m1", nome: "Blusa Brisa", ref: "BLBR0087", estado: "nao_integravel", reprovado: false, completo: true,
      faltas: [], assinatura: ASS, retrato: { v: 6, campos: ["nome"], linhas } }],
  });
  const L = (tipo: string, nome: string) => ({ tipo, ordem: 0, valores: { nome }, fotos: [] });

  it("conta os pais e as sublinhas do dado SALVO (o pai não entra nas sublinhas)", async () => {
    rpcSpy.mockResolvedValue({ data: previa([
      L("produto", "Blusa Brisa"), L("pai", "Blusa Brisa Branco"), L("variante", "Blusa Brisa Branco P"), L("variante", "Blusa Brisa Branco M"),
      L("pai", "Blusa Brisa Preto"), L("variante", "Blusa Brisa Preto P")]), error: null });
    const { IntegrarDialog } = await import("@/components/integracao/IntegrarDialog");
    const v = await montar(h(IntegrarDialog, { ids: ["m1"], onFechar: () => {}, onFeito: () => {} }));
    expect(rpcSpy).toHaveBeenCalledWith("integracao_previa", { _modelo_ids: ["m1"] });
    const t = textoDaTela();
    expect(t).toContain("Pais por cor 2 · Sublinhas 3");
    expect(t).not.toContain("Sublinhas (variante × tamanho)"); // o texto de antes saiu: a contagem agora é a do plano
    expect(t).toContain("Blusa Brisa Branco"); // a linha do pai aparece na tabela do resumo
    v.unmount();
  });
  it("a linha do PAI tem visual PRÓPRIO: nem o tracejado/cinza da sublinha nem o do produto (revisão final M4; só tokens de tema)", async () => {
    rpcSpy.mockResolvedValue({ data: previa([
      L("produto", "Blusa Brisa"), L("pai", "Blusa Brisa Branco"), L("variante", "Blusa Brisa Branco P")]), error: null });
    const { IntegrarDialog } = await import("@/components/integracao/IntegrarDialog");
    const v = await montar(h(IntegrarDialog, { ids: ["m1"], onFechar: () => {}, onFeito: () => {} }));
    const linhas = Array.from(document.body.querySelectorAll<HTMLElement>("table tbody tr"));
    expect(linhas).toHaveLength(3); // produto · pai · sublinha, nessa ordem (ordem do retrato)
    const [produto, pai, sub] = linhas.map((tr) => tr.className);
    expect(sub).toContain("border-dashed");           // a sublinha segue tracejada e cinza
    expect(sub).toContain("text-muted-foreground");
    expect(pai).not.toContain("border-dashed");       // o pai NÃO é mais igual à sublinha (T5 m4)
    expect(pai).not.toContain("text-muted-foreground");
    expect(pai).toContain("bg-muted");                // faixa de tema = "cabeçalho da cor"
    expect(pai).toContain("font-medium");
    expect(pai).not.toBe(produto);                    // e também não é igual à linha do produto
    // só tokens de tema (sem cor solta): nenhuma classe de cor literal/arbitrária no pai
    expect(pai).not.toMatch(/#[0-9a-f]{3,8}|\[(?:#|rgb|hsl|oklch)|(?:bg|text|border)-(?:red|green|blue|amber|yellow|gray|slate|zinc|neutral|stone|orange|purple|pink)-\d/i);
    v.unmount();
  });
  it("retrato sem linha pai (produto antigo/sem cor×tamanho): 'Pais por cor 0 · Sublinhas N'", async () => {
    rpcSpy.mockResolvedValue({ data: previa([L("produto", "Blusa Brisa"), L("variante", "Blusa Brisa P")]), error: null });
    const { IntegrarDialog } = await import("@/components/integracao/IntegrarDialog");
    const v = await montar(h(IntegrarDialog, { ids: ["m1"], onFechar: () => {}, onFeito: () => {} }));
    expect(textoDaTela()).toContain("Pais por cor 0 · Sublinhas 1");
    v.unmount();
  });
});

describe("GerarJsonDialog — o resultado mostra 'N produtos · M pais por cor'", () => {
  const produtoIntegravel = lerLista({
    pagina: 1, por_pagina: 50, total: 1, contagens: { nao_integrados: 0, integrados: 0, todos: 1 }, campos: ["nome"], opcoes: { colecoes: [], etapas: [] },
    pode: { editar: true, ver_custos: true, super: false, keywords: true }, keywords: null,
    produtos: [{ modelo_id: "m1", origem: "interno", estado: "integravel", rev: 1, raw: { nome: "Blusa Brisa", ref: "BLBR0087" }, completo: true,
      retrato: { v: 6, campos: ["nome"], linhas: [] }, gates: {} }],
  }).produtos;

  it("conta produtos e pais do JSON que a API entregou (texto do arquivo) e mantém a linha de contagem de estado", async () => {
    const json = { versao: 1, modo: "manual", pagina: { limite: 50, maximo: 50, produtos: 2 },
      produtos: [{ cor_chave: "a", variantes: [] }, { cor_chave: "b", variantes: [] }, { cor_chave: "c", variantes: [] }] };
    gerarSpy.mockResolvedValue({ ok: true, vazio: false, texto: JSON.stringify(json, null, 2), geradoEm: "2026-12-16T20:00:00Z",
      novos: 2, relidos: 0, fora: [], validadeFotoDias: 5 });
    const { GerarJsonDialog } = await import("@/components/integracao/GerarJsonDialog");
    const v = await montar(h(GerarJsonDialog, { produtos: produtoIntegravel, podeVerCustos: true, onFechar: () => {}, onFeito: () => {} }));
    const confirmar = achar(/Tenho certeza — gerar JSON/);
    expect(confirmar, "botão do passo 1").toBeTruthy();
    await act(async () => { confirmar!.click(); });
    await v.esperar();
    expect(gerarSpy).toHaveBeenCalledTimes(1);
    const t = textoDaTela();
    expect(t).toContain("JSON gerado");
    expect(t).toContain("2 passaram a Integrado · 0 reexportados · 0 fora"); // resumoResultadoGerarJson INALTERADA
    expect(t).toContain("2 produtos · 3 pais por cor");
    v.unmount();
  });
});

describe("ApiAba › Acessos recentes — cabeçalho 'Linhas (produto + pais + sublinhas)'", () => {
  it("a coluna de linhas entregues diz o que conta de verdade: produto + pais + sublinhas (o rótulo anterior omitia a linha do produto)", async () => {
    rpcSpy.mockImplementation(async (nome: string) => ({ data: nome === "integracao_acessos_listar" ? [] : null, error: null }));
    const { ApiAba } = await import("@/components/integracao/ApiAba");
    const v = await montar(h(ApiAba));
    // Radix Tabs ativa no `mousedown` (botão principal, sem ctrl) — não no click
    const aba = achar(/Acessos recentes/, '[role="tab"]');
    expect(aba, "sub-aba Acessos recentes").toBeTruthy();
    await act(async () => { aba!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, ctrlKey: false })); });
    await v.esperar();
    const cabecalhos = Array.from(document.body.querySelectorAll("th")).map((th) => th.textContent);
    expect(cabecalhos).toContain("Linhas (produto + pais + sublinhas)");
    expect(cabecalhos).not.toContain("Linhas");
    expect(cabecalhos).not.toContain("Linhas (pais + sublinhas)"); // o rótulo que mentia (não contava o produto)
    v.unmount();
  });
});
