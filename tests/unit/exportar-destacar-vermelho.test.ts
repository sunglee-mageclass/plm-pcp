// @vitest-environment happy-dom
// Exportar › Produto — "Destacar em vermelho o que falta preencher (obrigatórios da Integração)" (T6): o CHECKBOX (seção "4. Arquivo" do Configurar, só
// tipo Produto e só modo exportar, pref `export/integracao/destacar`: ausente = ligado, ["off"] = desligado) e o BAIXAR (busca `exportar_obrigatorios`
// ANTES de gerar o arquivo; com destaque o arquivo sai SEMPRE .xlsx e a célula obrigatória vazia vem pintada; RPC falhou = erro visível e NADA baixa).
// O `baixarExport` aqui é o REAL (só o `writeFile` do fork é capturado): o que se confere é o workbook que iria para o disco. Sem JSX (arquivo .ts).
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as XLSX from "xlsx";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rpc = vi.fn();
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
const writeFile = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { tenant_id: "t1" }, error: null }),
          order: async () => ({ data: [], error: null }),
        }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null, loading: false, canView: () => true, canEdit: () => true }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("sonner", () => ({ toast }));
// `baixarExport` grava com o fork `xlsx-js-style` (CJS: o namespace só tem `default`); só o `writeFile` é capturado, o resto do fork é o real.
vi.mock("xlsx-js-style", async (orig) => {
  const m = (await orig()) as { default?: Record<string, unknown> };
  const real = m.default ?? (m as Record<string, unknown>);
  return { default: { ...real, writeFile } };
});

import { ExportarDados } from "@/components/exportar/ExportarDados";
import { lerObrigatorios } from "@/lib/exportar/obrigatorios";

// O 1º `import()` do fork no clique de Baixar é trabalho de verdade: aquece o módulo (mockado) para o clique resolver em poucas voltas.
beforeAll(async () => { await import("xlsx-js-style"); }, 30_000);

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function folgar(n = 4) {
  for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function montar(modo?: "exportar" | "visao-geral") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  montados.push({ unmount: () => root.unmount(), el: container });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(ExportarDados, modo ? { modo } : {})));
  });
  await folgar(6);
  return container;
}
const botaoPorTexto = (raiz: ParentNode, re: RegExp) =>
  Array.from(raiz.querySelectorAll("button")).find((b) => re.test(b.textContent ?? "")) as HTMLButtonElement | undefined;
async function clicar(el: HTMLElement | null | undefined) {
  expect(el).toBeTruthy();
  await act(async () => { el!.click(); });
  await folgar(3);
}
async function abrirConfig(c: HTMLElement): Promise<HTMLElement> {
  await clicar(botaoPorTexto(c, /configurar/i));
  return document.body;
}
const caixaDestacar = () => document.body.querySelector("#exportar-destacar") as HTMLButtonElement | null;

const PREFIXO = "wish360:uipref:export:anon:";
const lerPref = (tela: string, chave: string): string[] | null => {
  const raw = localStorage.getItem(`${PREFIXO}${tela}:${chave}`);
  return raw === null ? null : JSON.parse(raw);
};
const semear = (tela: string, chave: string, valor: string[]) => localStorage.setItem(`${PREFIXO}${tela}:${chave}`, JSON.stringify(valor));
const semearProduto = (colunas: string[], niveis: string[]) => {
  semear("integracao", "colecao", ["Verão"]);
  semear("integracao", "colunas", colunas);
  semear("integracao", "niveis", niveis);
};

const ROTULO = "Destacar em vermelho o que falta preencher (obrigatórios da Integração)";
const AJUDA = "Com isso ligado, o arquivo sai em Excel (.xlsx), mesmo com um nível só.";
const TEXTO_FALHA = "Não foi possível ler os campos obrigatórios da Integração. Nada foi baixado.";

/** Resposta de `exportar_obrigatorios` (configurável por teste). */
let obrigatorios: { data: unknown; error: unknown } = { data: ["nome", "ncm"], error: null };
/** Linhas do nível (a 1ª tem NCM vazio; a 2ª, preenchido). */
let linhas: Record<string, unknown>[] = [];
/** O servidor de mentira: `exportar_produtos` devolve as colunas pedidas e as `linhas` nos 2 níveis; `exportar_obrigatorios` devolve `obrigatorios`. */
function bancoFake() {
  rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    if (nome === "opcoes_colecao_modelos") return { data: { colecoes: ["Verão"], subcolecoes: [] }, error: null };
    if (nome === "exportar_subcolecoes") return { data: [], error: null };
    if (nome === "exportar_produtos") {
      return { data: { colunas: args._campos as string[], total: linhas.length, niveis: { "1": linhas, "2": linhas } }, error: null };
    }
    if (nome === "exportar_obrigatorios") return obrigatorios;
    return { data: null, error: null };
  });
}
const chamadas = (nome: string) => rpc.mock.calls.filter((a) => a[0] === nome);

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  rpc.mockReset();
  toast.success.mockReset(); toast.error.mockReset(); toast.warning.mockReset();
  writeFile.mockReset();
  localStorage.clear();
  obrigatorios = { data: ["nome", "ncm"], error: null };
  linhas = [{ nome: "Vestido A", ncm: null }, { nome: "Vestido B", ncm: "61091000" }];
  vi.spyOn(console, "error").mockImplementation(() => {}); // mensagemErro loga o erro cru em DEV
  bancoFake();
});

/** Aceita o RGB de 6 dígitos ("FFC7CE") ou o ARGB que o XML devolve ("FFFFC7CE"). */
const ehVermelho = (rgb: unknown) => typeof rgb === "string" && /^(FF)?FFC7CE$/i.test(rgb);
type Celula = { s?: { fill?: { fgColor?: { rgb?: string } } } & Record<string, unknown> };
const celulaDe = (wb: { Sheets: Record<string, Record<string, unknown>> }, aba: string, endereco: string) => wb.Sheets[aba][endereco] as Celula | undefined;
const algumaCelulaComEstilo = (wb: { Sheets: Record<string, Record<string, unknown>> }, aba: string) =>
  Object.entries(wb.Sheets[aba]).some(([k, v]) => !k.startsWith("!") && (v as Celula)?.s !== undefined);

describe("o checkbox 'Destacar em vermelho' no Configurar", () => {
  it("tipo Produto, modo exportar: seção '4. Arquivo' com o checkbox LIGADO por padrão, o rótulo e a ajuda exatos", async () => {
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar();
    await abrirConfig(c);
    const caixa = caixaDestacar();
    expect(caixa).toBeTruthy();
    expect(caixa!.getAttribute("aria-checked")).toBe("true"); // pref ausente = ligado
    expect(document.body.querySelector('label[for="exportar-destacar"]')?.textContent).toBe(ROTULO);
    expect(document.body.textContent).toContain(AJUDA);
    expect(Array.from(document.body.querySelectorAll("h2")).map((h) => h.textContent)).toContain("4. Arquivo");
    expect(lerPref("integracao", "destacar")).toBeNull(); // só abrir não grava nada
  });

  it("só no tipo Produto: tecido (e os demais tipos) não têm o checkbox nem a seção", async () => {
    semear("tipo", "tipo", ["tecido"]);
    const c = await montar();
    await abrirConfig(c);
    const titulos = Array.from(document.body.querySelectorAll("h2")).map((h) => h.textContent);
    expect(titulos).toContain("1. Recorte"); // o Dialog abriu de verdade (a ausência abaixo não é por ele não ter renderizado)
    expect(caixaDestacar()).toBeNull();
    expect(document.body.textContent).not.toContain(AJUDA);
    expect(titulos).not.toContain("4. Arquivo");
  });

  it("só no modo exportar: na Visão Geral (sem Baixar) o checkbox não existe", async () => {
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar("visao-geral");
    await abrirConfig(c);
    const titulos = Array.from(document.body.querySelectorAll("h2")).map((h) => h.textContent);
    expect(titulos).toContain("3. Colunas"); // o Dialog abriu de verdade (a ausência abaixo não é por ele não ter renderizado)
    expect(caixaDestacar()).toBeNull();
    expect(document.body.textContent).not.toContain(AJUDA);
    expect(titulos).not.toContain("4. Arquivo");
  });

  it("desmarcar grava [\"off\"] e remarcar grava [] (ausente/[] = ligado)", async () => {
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar();
    await abrirConfig(c);
    await clicar(caixaDestacar());
    expect(lerPref("integracao", "destacar")).toEqual(["off"]);
    expect(caixaDestacar()!.getAttribute("aria-checked")).toBe("false");
    await clicar(caixaDestacar());
    expect(lerPref("integracao", "destacar")).toEqual([]);
    expect(caixaDestacar()!.getAttribute("aria-checked")).toBe("true");
  });

  it("a pref [\"off\"] já guardada abre o checkbox DESLIGADO", async () => {
    semearProduto(["nome", "ncm"], ["1"]);
    semear("integracao", "destacar", ["off"]);
    const c = await montar();
    await abrirConfig(c);
    expect(caixaDestacar()!.getAttribute("aria-checked")).toBe("false");
  });
});

describe("Baixar com destaque ligado", () => {
  it("chama exportar_obrigatorios ANTES de writeFile e o arquivo sai .xlsx com a célula obrigatória VAZIA pintada (e só ela)", async () => {
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar();
    expect(chamadas("exportar_obrigatorios")).toHaveLength(0); // a prévia/montar não busca a lista: só o Baixar
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(chamadas("exportar_obrigatorios")).toHaveLength(1);
    expect(chamadas("exportar_obrigatorios")[0]).toEqual(["exportar_obrigatorios"]); // sem argumentos: a loja vem da sessão
    expect(writeFile).toHaveBeenCalledTimes(1);
    const idxObrig = rpc.mock.calls.findIndex((a) => a[0] === "exportar_obrigatorios");
    expect(rpc.mock.invocationCallOrder[idxObrig]).toBeLessThan(writeFile.mock.invocationCallOrder[0]);
    const [wb, nome] = writeFile.mock.calls[0];
    expect(nome).toMatch(/^produtos-\d{8}-\d{4}\.xlsx$/); // 1 nível só e MESMO ASSIM Excel
    expect(wb.SheetNames).toEqual(["SKU"]);
    // linha 2 da planilha = 1º produto (NCM vazio, obrigatório) → pintada; a célula VAZIA nem existia: foi criada para receber a cor
    expect(celulaDe(wb, "SKU", "B2")?.s?.fill).toEqual({ patternType: "solid", fgColor: { rgb: "FFC7CE" } });
    expect(ehVermelho(celulaDe(wb, "SKU", "B2")?.s?.fill?.fgColor?.rgb)).toBe(true);
    // nada mais: o NCM preenchido (B3), o nome (A2/A3) e o cabeçalho (A1/B1) ficam sem estilo
    for (const e of ["A1", "B1", "A2", "A3", "B3"]) expect(celulaDe(wb, "SKU", e)?.s).toBeUndefined();
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Arquivo gerado com 2 produtos.");
    // o toast de sucesso só vem DEPOIS de o arquivo ser gerado (o Baixar aguarda o `baixarExport`, que agora é assíncrono)
    expect(toast.success.mock.invocationCallOrder[0]).toBeGreaterThan(writeFile.mock.invocationCallOrder[0]);
  });

  it("a cor chega ao ARQUIVO: gravado pelo fork e lido de volta com cellStyles, só o NCM vazio tem preenchimento", async () => {
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    const [wb] = writeFile.mock.calls[0];
    const atual = await vi.importActual<{ default?: typeof XLSX }>("xlsx-js-style");
    const buf = (atual.default ?? (atual as unknown as typeof XLSX)).write(wb, { type: "buffer", bookType: "xlsx" });
    const lido = XLSX.read(buf, { type: "buffer", cellStyles: true });
    const ws = lido.Sheets["SKU"] as Record<string, { s?: { fgColor?: { rgb?: string } } }>;
    expect(ehVermelho(ws["B2"].s?.fgColor?.rgb)).toBe(true);
    expect(ws["B3"].s?.fgColor).toBeUndefined();
    expect(ws["B1"].s?.fgColor).toBeUndefined();
    expect(ws["A2"].s?.fgColor).toBeUndefined();
  });

  it("Review Focus 1 — lista de obrigatórios VAZIA ([]): sai .xlsx, SEM nenhuma célula pintada, sem erro, com o toast de sucesso", async () => {
    obrigatorios = { data: [], error: null };
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(writeFile).toHaveBeenCalledTimes(1);
    const [wb, nome] = writeFile.mock.calls[0];
    expect(nome).toMatch(/^produtos-\d{8}-\d{4}\.xlsx$/);
    expect(algumaCelulaComEstilo(wb, "SKU")).toBe(false);
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("Arquivo gerado com 2 produtos.");
  });

  it("cinto e suspensório: chave que o servidor mandaria por engano e que NUNCA pinta (cor_apelido, tamanho, foto) é descartada na tela", async () => {
    obrigatorios = { data: ["nome", "ncm", "cor_apelido", "tamanho", "foto"], error: null };
    linhas = [{ nome: "Vestido A", ncm: null, cor_apelido: null }, { nome: "Vestido B", ncm: "61091000", cor_apelido: null }];
    semearProduto(["nome", "ncm", "cor_apelido"], ["2"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    const [wb, nome] = writeFile.mock.calls[0];
    expect(nome).toMatch(/^produtos-\d{8}-\d{4}\.xlsx$/);
    expect(wb.SheetNames).toEqual(["Até cor"]);
    // a ordem das colunas é a do catálogo (nome, cor_apelido, ncm): acha a letra de cada uma pelo CABEÇALHO, sem supor posição
    const letra = (rotulo: string) => ["A", "B", "C"].find((l) => (wb.Sheets["Até cor"][`${l}1`] as { v?: string } | undefined)?.v === rotulo)!;
    expect(["A", "B", "C"].map((l) => (wb.Sheets["Até cor"][`${l}1`] as { v?: string }).v).sort()).toEqual(["Cor apelido", "NCM", "Nome"]);
    expect(celulaDe(wb, "Até cor", `${letra("NCM")}2`)?.s?.fill).toEqual({ patternType: "solid", fgColor: { rgb: "FFC7CE" } }); // ncm vazio: pinta
    expect(celulaDe(wb, "Até cor", `${letra("NCM")}3`)?.s).toBeUndefined(); // ncm preenchido: não pinta
    expect(celulaDe(wb, "Até cor", `${letra("Cor apelido")}2`)?.s).toBeUndefined(); // cor_apelido vazio, mas a Integração nunca cobra: não pinta
    expect(celulaDe(wb, "Até cor", `${letra("Cor apelido")}3`)?.s).toBeUndefined();
  });

  it("RPC falha: toast de erro com 'Nada foi baixado' e writeFile NÃO é chamado (nunca baixa sem o vermelho fingindo que está tudo certo)", async () => {
    obrigatorios = { data: null, error: { code: "XX000", message: "boom" } };
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(chamadas("exportar_obrigatorios")).toHaveLength(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(TEXTO_FALHA);
    expect(writeFile).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
    // o botão volta a funcionar (a mutação terminou em erro, não ficou presa em "Gerando…")
    expect(botaoPorTexto(c, /baixar/i)?.disabled).toBe(false);
  });

  it("resposta SEM lista (nulo, sem erro) também é falha: o servidor não disse o que é obrigatório, então nada é baixado", async () => {
    obrigatorios = { data: null, error: null };
    semearProduto(["nome", "ncm"], ["1"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(toast.error).toHaveBeenCalledWith(TEXTO_FALHA);
    expect(writeFile).not.toHaveBeenCalled();
  });
});

describe("Baixar com o destaque DESLIGADO", () => {
  it("CSV de 1 nível como sempre, exportar_obrigatorios NÃO é chamado e nada vai pintado", async () => {
    semearProduto(["nome", "ncm"], ["1"]);
    semear("integracao", "destacar", ["off"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(chamadas("exportar_obrigatorios")).toHaveLength(0);
    expect(writeFile).toHaveBeenCalledTimes(1);
    const [wb, nome] = writeFile.mock.calls[0];
    expect(nome).toMatch(/^produtos-\d{8}-\d{4}\.csv$/);
    expect(algumaCelulaComEstilo(wb, "SKU")).toBe(false);
    expect(toast.success).toHaveBeenCalledWith("Arquivo gerado com 2 produtos.");
  });

  it("desligado, a falha da lista nem é percebida (a lista não é pedida) e 2 níveis seguem em Excel como antes", async () => {
    obrigatorios = { data: null, error: { code: "XX000", message: "boom" } };
    semearProduto(["nome", "ncm"], ["1", "2"]);
    semear("integracao", "destacar", ["off"]);
    const c = await montar();
    await clicar(botaoPorTexto(c, /baixar/i));
    expect(chamadas("exportar_obrigatorios")).toHaveLength(0);
    expect(toast.error).not.toHaveBeenCalled();
    const [wb, nome] = writeFile.mock.calls[0];
    expect(nome).toMatch(/^produtos-\d{8}-\d{4}\.xlsx$/);
    expect(wb.SheetNames).toEqual(["SKU", "Até cor"]);
    expect(algumaCelulaComEstilo(wb, "SKU")).toBe(false);
  });
});

describe("lerObrigatorios — o retorno de exportar_obrigatorios como conjunto de chaves a pintar", () => {
  it("lista de textos vira conjunto; o que nunca pinta (foto, aviamentos, cor_apelido, tamanho) sai mesmo que o servidor mande", () => {
    expect([...lerObrigatorios(["nome", "ncm", "preco_venda"])!]).toEqual(["nome", "ncm", "preco_venda"]);
    expect([...lerObrigatorios(["nome", "foto", "aviamentos", "cor_apelido", "tamanho", "ncm"])!]).toEqual(["nome", "ncm"]);
  });

  it("lista VAZIA é resposta válida (conjunto vazio = ninguém pintado)", () => {
    expect(lerObrigatorios([])).toEqual(new Set());
  });

  it.each([[null], [undefined], ["nome"], [{ 0: "nome" }], [[1, 2]], [["nome", null]]])(
    "%j não é lista de textos: resposta INVÁLIDA (null) — quem chama não baixa",
    (resposta) => {
      expect(lerObrigatorios(resposta)).toBeNull();
    },
  );
});
