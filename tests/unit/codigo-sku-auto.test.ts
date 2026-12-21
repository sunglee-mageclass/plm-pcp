// @vitest-environment happy-dom
// Deploy D Item 0 — Códigos SKU automáticos de 2 caracteres (Fornecedor e Cor apelido) + unicidade nos 3 cadastros.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import path from "node:path";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const insertSpy = vi.fn();
const updateSpy = vi.fn();
const mockRows: Record<string, unknown>[] = [];
let mockExtraCores: Record<string, unknown>[] | null = [{ id: "cor-1", nome: "Azul" }];

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        order: async () => ({
          data: table === "cores" && mockExtraCores !== null ? mockExtraCores : mockRows,
          error: null,
        }),
        eq: () => ({
          order: async () => ({ data: mockRows, error: null }),
        }),
      }),
      insert: async (payload: unknown) => {
        insertSpy(payload);
        return { error: null };
      },
      update: (payload: unknown) => ({
        eq: (_col: string, id: string) => ({
          select: async () => {
            updateSpy({ id, payload });
            return { data: [{ id }], error: null };
          },
        }),
      }),
      delete: () => ({
        eq: () => ({ select: async () => ({ data: [{ id: "1" }], error: null }) }),
      }),
    }),
  },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ isAdmin: true, isTenantAdmin: true, isSuperAdmin: false, canEdit: () => true }),
}));
vi.mock("@tanstack/react-router", () => ({
  useBlocker: () => ({ status: "idle", proceed: vi.fn(), reset: vi.fn() }),
}));
vi.mock("@/components/RequirePermission", () => ({
  useReadOnly: () => false,
}));
const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    error: (...a: unknown[]) => toastError(...a),
    success: (...a: unknown[]) => toastSuccess(...a),
  },
}));

import {
  SKU_CODIGO2_TOTAL,
  MSG_CODIGO_SKU_ESGOTADO,
  MSG_CODIGO_SKU_TAM_MAX,
  codigoSku2PorIndice,
  gerarSequenciaCodigoSku2,
  proximoCodigoSku2,
  validarCodigoSku2,
  encontrarConflitoCodigoSku,
  textoCodigoSkuDuplicado,
  mensagemCodigoSku,
} from "@/lib/codigo-sku-auto";
import { mensagemErro } from "@/lib/erro-mensagem";
import { AttributeTab, type AttributeTabConfig } from "@/components/attribute-tab";
import { TONALIDADES } from "@/lib/tonalidade";
import { conteudoDaTela } from "@/lib/manual/tipos-conteudo";

const fonte = (rel: string) => readFileSync(path.resolve(process.cwd(), rel), "utf8");

const CONFIG_APELIDO: AttributeTabConfig = {
  table: "cores_apelido",
  nameField: "nome",
  singular: "Cor apelido",
  plural: "Cores apelido",
  extraText: {
    field: "sigla_sku",
    label: "Sigla SKU",
    placeholder: "Automático",
    maxLength: 2,
    autoCodigo2: true,
    unicoNaLoja: true,
    origemCodigoSku: "cores_apelido",
  },
  extraEnum: { field: "tonalidade", label: "Tonalidade", options: [...TONALIDADES], requiredOnCreate: true },
  extra: { field: "cor_base_id", label: "Cor base", from: "cores", optionLabel: "nome", required: false },
  extraFirst: true,
  usage: [],
};

const CONFIG_COR_BASE: AttributeTabConfig = {
  table: "cores",
  nameField: "nome",
  singular: "Cor base",
  plural: "Cores base",
  extraText: {
    field: "sigla_sku",
    label: "Sigla SKU",
    placeholder: "Ex.: AM",
    maxLength: 10,
    unicoNaLoja: true,
    origemCodigoSku: "cores",
  },
  usage: [],
};

const montados: { unmount: () => void; el: HTMLElement }[] = [];
async function montarTab(cfg: AttributeTabConfig) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  montados.push({ unmount: () => root.unmount(), el });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: qc }, createElement(AttributeTab, { config: cfg })));
  });
  for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return el;
}

async function digitar(input: HTMLInputElement, valor: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

afterEach(() => {
  for (const m of montados.splice(0)) { act(() => m.unmount()); m.el.remove(); }
});
beforeEach(() => {
  insertSpy.mockReset();
  updateSpy.mockReset();
  toastError.mockReset();
  toastSuccess.mockReset();
  mockRows.splice(0, mockRows.length);
  mockExtraCores = [{ id: "cor-1", nome: "Azul" }];
});

describe("codigo-sku-auto: sequência completa de 1.296 combinações e helpers puros", () => {
  it("gera exatamente 1.296 códigos únicos nas 4 faixas sem pular o zero", () => {
    const seq = gerarSequenciaCodigoSku2();
    expect(seq).toHaveLength(SKU_CODIGO2_TOTAL);
    expect(new Set(seq).size).toBe(1296);
    expect(seq.every((c) => /^[0-9A-Z]{2}$/.test(c))).toBe(true);

    // Fronteiras exatas das 4 faixas
    expect(codigoSku2PorIndice(0)).toBe("00");
    expect(codigoSku2PorIndice(1)).toBe("01");
    expect(codigoSku2PorIndice(9)).toBe("09");
    expect(codigoSku2PorIndice(10)).toBe("10");
    expect(codigoSku2PorIndice(99)).toBe("99");

    expect(codigoSku2PorIndice(100)).toBe("A0");
    expect(codigoSku2PorIndice(109)).toBe("A9");
    expect(codigoSku2PorIndice(110)).toBe("B0");
    expect(codigoSku2PorIndice(359)).toBe("Z9");

    expect(codigoSku2PorIndice(360)).toBe("AA");
    expect(codigoSku2PorIndice(385)).toBe("AZ");
    expect(codigoSku2PorIndice(386)).toBe("BA");
    expect(codigoSku2PorIndice(1035)).toBe("ZZ");

    expect(codigoSku2PorIndice(1036)).toBe("0A");
    expect(codigoSku2PorIndice(1061)).toBe("0Z");
    expect(codigoSku2PorIndice(1062)).toBe("1A");
    expect(codigoSku2PorIndice(1295)).toBe("9Z");

    // Fora da faixa
    expect(codigoSku2PorIndice(-1)).toBeNull();
    expect(codigoSku2PorIndice(1296)).toBeNull();
    expect(codigoSku2PorIndice(1.5)).toBeNull();
    expect(codigoSku2PorIndice(Number.NaN)).toBeNull();
  });

  it("proximoCodigoSku2 pula usados (normalizando), atravessa faixas, ignora legado 3 chars e retorna null ao esgotar", () => {
    expect(proximoCodigoSku2([])).toBe("00");
    expect(proximoCodigoSku2([" 00 ", "01", "CAN", null, ""])).toBe("02");

    const todos = gerarSequenciaCodigoSku2();
    // Preenchendo faixa 1 (00..99) -> próximo é A0
    expect(proximoCodigoSku2(todos.slice(0, 100))).toBe("A0");
    // Preenchendo faixas 1+2 (00..99, A0..Z9) -> próximo é AA
    expect(proximoCodigoSku2(todos.slice(0, 360))).toBe("AA");
    // Preenchendo faixas 1+2+3 -> próximo é 0A
    expect(proximoCodigoSku2(todos.slice(0, 1036))).toBe("0A");
    // Faltando apenas o último (9Z)
    expect(proximoCodigoSku2(todos.slice(0, 1295))).toBe("9Z");
    // Esgotado
    expect(proximoCodigoSku2(todos)).toBeNull();
  });

  it("validarCodigoSku2 normaliza e exige <= 2 caracteres", () => {
    expect(validarCodigoSku2(null)).toEqual({ ok: true, normalizado: null });
    expect(validarCodigoSku2("  ---  ")).toEqual({ ok: true, normalizado: null });
    expect(validarCodigoSku2(" ç-1 ")).toEqual({ ok: true, normalizado: "C1" });
    expect(validarCodigoSku2("0")).toEqual({ ok: true, normalizado: "0" });
    expect(validarCodigoSku2("ABC")).toEqual({ ok: false, erro: MSG_CODIGO_SKU_TAM_MAX });
    expect(validarCodigoSku2("têx-01")).toEqual({ ok: false, erro: MSG_CODIGO_SKU_TAM_MAX });
  });

  it("encontrarConflitoCodigoSku acha duplicidade normalizada e ignora o próprio registro", () => {
    const itens = [
      { id: "e1", nome_fantasia: "Texsul", sigla_sku: "01" },
      { id: "e2", nome_fantasia: "Alfa", sigla_sku: "A0" },
    ];
    expect(encontrarConflitoCodigoSku(itens, " 0-1 ")?.id).toBe("e1");
    expect(encontrarConflitoCodigoSku(itens, "01", "e1")).toBeNull();
    expect(encontrarConflitoCodigoSku(itens, "a0", "e1")?.id).toBe("e2");
    expect(encontrarConflitoCodigoSku(itens, "")).toBeNull();
  });

  it("erro-mensagem traduz P0001 codigo_sku_duplicado, codigo_sku_tam_max e codigo_sku_esgotado", () => {
    expect(textoCodigoSkuDuplicado("01", "Texsul", "empresas")).toBe('O código "01" já está em uso por "Texsul".');
    expect(textoCodigoSkuDuplicado("AZ", "Azul Marinho", "cores")).toBe('O código "AZ" já está em uso na cor "Azul Marinho".');
    expect(textoCodigoSkuDuplicado("05", "Canela", "cores_apelido")).toBe('O código "05" já está em uso na cor apelido "Canela".');

    expect(
      mensagemErro({ code: "P0001", message: "codigo_sku_duplicado: 01 | Texsul", details: "empresas" }),
    ).toBe('O código "01" já está em uso por "Texsul".');
    expect(
      mensagemErro({ code: "P0001", message: "codigo_sku_duplicado: AZ | Azul Marinho", details: "cores" }),
    ).toBe('O código "AZ" já está em uso na cor "Azul Marinho".');
    expect(
      mensagemErro({ code: "P0001", message: "codigo_sku_duplicado: 05 | Canela", details: "cores_apelido" }),
    ).toBe('O código "05" já está em uso na cor apelido "Canela".');
    expect(
      mensagemCodigoSku("P0001", "codigo_sku_duplicado: 01 | Texsul"),
    ).toBe('O código "01" já está em uso por "Texsul".');
    expect(
      mensagemErro({ code: "P0001", message: "codigo_sku_tam_max: empresas" }),
    ).toBe(MSG_CODIGO_SKU_TAM_MAX);
    expect(
      mensagemErro({ code: "P0001", message: "codigo_sku_esgotado: cores_apelido" }),
    ).toBe(MSG_CODIGO_SKU_ESGOTADO);
  });
});

describe("AttributeTab — UI de Cor apelido (auto 2 chars + legado 3 chars) e Cor base (manual + única)", () => {
  it("Cor apelido: mostra próximo livre ao criar, bloqueia duplicado com nome de quem usa e preserva legado 3 chars na edição", async () => {
    mockRows.push(
      { id: "a1", nome: "Canela", cor_base_id: "cor-1", tonalidade: "medio", sigla_sku: "00" },
      { id: "a-leg", nome: "Telha", cor_base_id: "cor-1", tonalidade: null, sigla_sku: "054" },
    );
    const el = await montarTab(CONFIG_APELIDO);

    // 1) Abrir dialog "Novo": sugere próximo livre "01" (pulou "00" e ignorou legado "054")
    const btnNovo = Array.from(el.querySelectorAll("button")).find((b) => /novo/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { btnNovo.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).toContain("próximo livre: 01");

    // Digitar código repetido "00" -> alerta imediato mostrando "Canela" e bloqueia insert
    const inputs = Array.from(dialog.querySelectorAll("input")) as HTMLInputElement[];
    const inputNome = inputs[0];
    const inputSigla = inputs[1];
    expect(inputSigla.maxLength).toBe(2);
    await digitar(inputNome, "Caramelo");
    await digitar(inputSigla, "00");
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe(
      'O código "00" já está em uso na cor apelido "Canela".',
    );
    const btnSalvar = Array.from(dialog.querySelectorAll("button")).find((b) => /salvar/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { btnSalvar.click(); });
    for (let i = 0; i < 2; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(insertSpy).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith('O código "00" já está em uso na cor apelido "Canela".');

    // Fecha o dialog
    await digitar(inputNome, "");
    await digitar(inputSigla, "");
    const btnVoltar = Array.from(dialog.querySelectorAll("button")).find((b) => /voltar/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { btnVoltar.click(); });
    for (let i = 0; i < 2; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    // 2) Editar legado 3 chars ("Telha" com "054") mudando apenas o nome -> NÃO trava e NÃO reenvia sigla_sku
    const linhaLeg = Array.from(el.querySelectorAll("tbody tr")).find((tr) => tr.textContent?.includes("Telha"))!;
    const btnLapis = linhaLeg.querySelector("td:last-child button") as HTMLButtonElement;
    await act(async () => { btnLapis.click(); });
    const inputNomeEd = linhaLeg.querySelector('input[data-colab-path="nome:a-leg"]') as HTMLInputElement;
    await digitar(inputNomeEd, "Telha Clara");
    expect(linhaLeg.querySelector('[role="alert"]')).toBeNull();
    const btnOk = linhaLeg.querySelector("td:last-child button") as HTMLButtonElement;
    await act(async () => { btnOk.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy.mock.calls[0][0].payload).toEqual({ nome: "Telha Clara", cor_base_id: "cor-1" });
  });

  it("Cor base: continua manual (sem auto-geração e aceita > 2 chars), mas bloqueia código repetido mostrando quem usa", async () => {
    mockExtraCores = null;
    mockRows.push({ id: "c1", nome: "Azul Marinho", sigla_sku: "AZM" });
    const el = await montarTab(CONFIG_COR_BASE);

    const btnNovo = Array.from(el.querySelectorAll("button")).find((b) => /novo/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { btnNovo.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.textContent).not.toContain("próximo livre");

    const [inputNome, inputSigla] = Array.from(dialog.querySelectorAll("input")) as HTMLInputElement[];
    expect(inputSigla.maxLength).toBe(10);
    await digitar(inputNome, "Azul Royal");
    await digitar(inputSigla, "azm");
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe(
      'O código "AZM" já está em uso na cor "Azul Marinho".',
    );
    const btnSalvar = Array.from(dialog.querySelectorAll("button")).find((b) => /salvar/i.test(b.textContent ?? "")) as HTMLButtonElement;
    await act(async () => { btnSalvar.click(); });
    for (let i = 0; i < 2; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(insertSpy).not.toHaveBeenCalled();

    // Trocando para código livre de 3 chars -> aceita normalmente (Cor base é manual)
    await digitar(inputSigla, "AZR");
    expect(dialog.querySelector('[role="alert"]')).toBeNull();
    await act(async () => { btnSalvar.click(); });
    for (let i = 0; i < 3; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(insertSpy).toHaveBeenCalledWith({ nome: "Azul Royal", sigla_sku: "AZR" });
  });
});

describe("Guardas de fonte e Manual — sem botão reorganizar/regerar em massa nos 3 cadastros", () => {
  it("cadastro.servico, cadastro.atributos e attribute-tab configuram 2 chars/unicidade e NÃO têm botão de reorganizar/regerar", () => {
    const serv = fonte("src/routes/_authenticated/cadastro.servico.tsx");
    const atrib = fonte("src/routes/_authenticated/cadastro.atributos.tsx");
    const tab = fonte("src/components/attribute-tab.tsx");

    expect(serv).toContain("maxLength={SKU_CODIGO2_MAX}");
    expect(serv).toContain("proximoCodigoSku2(");
    expect(serv).toContain("encontrarConflitoCodigoSku(");
    expect(atrib).toContain("autoCodigo2: true");
    expect(atrib).toContain('origemCodigoSku: "cores_apelido"');
    expect(atrib).toContain('origemCodigoSku: "cores"');

    // Proibido botão de reorganizar/regerar códigos em massa nos 3 cadastros!
    for (const [nome, src] of [
      ["cadastro.servico.tsx", serv],
      ["cadastro.atributos.tsx", atrib],
      ["attribute-tab.tsx", tab],
    ]) {
      expect(src, `${nome} não pode ter botão reorganizar`).not.toMatch(/reorganizar/i);
      expect(src, `${nome} não pode ter botão regerar códigos em massa`).not.toMatch(/regerar\s+c[oó]digo|regerar\s+todos/i);
    }
  });

  it("Manual documenta sequência de 2 caracteres (1.296) e unicidade em Fornecedores, Cor apelido e Cor base", () => {
    const forn = JSON.stringify(conteudoDaTela("cadastro_servico"));
    const atrib = JSON.stringify(conteudoDaTela("cadastro_atributos"));
    expect(forn).toContain("1.296");
    expect(forn).toContain("00–99, A0–Z9, AA–ZZ, 0A–9Z");
    expect(forn).toContain("único na loja");
    expect(atrib).toContain("1.296");
    expect(atrib).toContain("00–99, A0–Z9, AA–ZZ, 0A–9Z");
    expect(atrib).toContain("3 caracteres");
    expect(atrib).toContain("única na loja");
  });
});
