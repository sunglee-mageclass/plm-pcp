// @vitest-environment happy-dom
// Task 8 · DocumentoAcoes: Baixar/Imprimir do DOCUMENTO inteiro (render real react-dom + happy-dom, sem @testing-library).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const printMock = vi.hoisted(() => ({ printWithImages: vi.fn() }));
const xlsxMock = vi.hoisted(() => ({
  utils: { book_new: vi.fn(() => ({})), aoa_to_sheet: vi.fn(() => ({})), book_append_sheet: vi.fn() },
  writeFile: vi.fn(),
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));

vi.mock("@/lib/print", () => printMock);
vi.mock("xlsx", () => ({ ...xlsxMock, default: xlsxMock }));
vi.mock("sonner", () => ({ toast: toastMock }));
// RelatorioPrint lê a identidade da loja (react-query + auth): fora do escopo, stub sem provider.
vi.mock("@/hooks/useTenantBranding", () => ({ useTenantBranding: () => ({ nome: null, cnpj: null, contato: null, logoUrl: null }) }));
vi.mock("@/hooks/useStoreTimezone", () => ({ useStoreTimezone: () => "America/Sao_Paulo" }));

import { DocumentoAcoes } from "@/components/dashboard/relatorio/DocumentoAcoes";
import { CONFIG_PADRAO } from "@/lib/relatorio/config";
import type { ResultadoGerado } from "@/lib/relatorio/resultado";

function resultadoFake(): ResultadoGerado {
  return {
    config: structuredClone(CONFIG_PADRAO),
    dados: {
      colunas: [{ key: "categoria", rotulo: "Categoria", tipo: "texto", papel: "eixo" },
                { key: "n_produtos", rotulo: "Nº de produtos", tipo: "inteiro", papel: "medida" }],
      linhas: [{ nivel: 0, chaves: [], rotulos: [], m: { n_produtos: 5 } }] as any,
      total_base: 5, truncado: false, avisos: [], gerado_em: "2026-11-25T00:00:00Z",
    },
  };
}

const bloco = (id: string, titulo: string) => ({ id, titulo, herdaFiltros: true, config: structuredClone(CONFIG_PADRAO) });
const doc1 = { v: 1 as const, titulo: "Painel", periodo: { base: "mes_ano_card" as const }, filtros: {}, blocos: [bloco("a", "Mix")] };
const doc2 = { ...doc1, blocos: [bloco("a", "Mix"), bloco("b", "Cores")] };

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const botao = (re: RegExp) => Array.from(container.querySelectorAll("button")).find((b) => re.test(b.textContent ?? ""))!;

describe("DocumentoAcoes", () => {
  it("mostra Baixar e Imprimir habilitados no desktop com 1 bloco + resultado", () => {
    act(() => root.render(createElement(DocumentoAcoes, { documento: doc1, resultados: new Map([["a", resultadoFake()]]), isMobile: false })));
    expect(botao(/baixar/i)).toBeTruthy();
    expect(botao(/imprimir/i)).toBeTruthy();
    expect(botao(/baixar/i).disabled).toBe(false);
    expect(botao(/imprimir/i).disabled).toBe(false);
  });

  it("Imprimir dispara printWithImages", () => {
    act(() => root.render(createElement(DocumentoAcoes, { documento: doc1, resultados: new Map([["a", resultadoFake()]]), isMobile: false })));
    act(() => { botao(/imprimir/i).click(); });
    expect(printMock.printWithImages).toHaveBeenCalledTimes(1);
  });

  it("Baixar com 2 blocos gera XLSX multi-aba (writeFile), não CSV", () => {
    act(() => root.render(createElement(DocumentoAcoes, {
      documento: doc2, resultados: new Map([["a", resultadoFake()], ["b", resultadoFake()]]), isMobile: false,
    })));
    act(() => { botao(/baixar/i).click(); });
    expect(xlsxMock.writeFile).toHaveBeenCalledTimes(1);
    expect(xlsxMock.utils.book_append_sheet).toHaveBeenCalledTimes(2);
    expect(String(xlsxMock.writeFile.mock.calls[0][1])).toMatch(/^relatorio-painel-\d{8}-\d{4}\.xlsx$/);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("sem resultados os botões ficam desabilitados", () => {
    act(() => root.render(createElement(DocumentoAcoes, { documento: doc1, resultados: new Map(), isMobile: false })));
    expect(botao(/baixar/i).disabled).toBe(true);
    expect(botao(/imprimir/i).disabled).toBe(true);
  });

  it("mobile: Imprimir desabilitado (não monta impressão) mas Baixar continua disponível", () => {
    act(() => root.render(createElement(DocumentoAcoes, { documento: doc1, resultados: new Map([["a", resultadoFake()]]), isMobile: true })));
    expect(botao(/imprimir/i).disabled).toBe(true);
    expect(botao(/baixar/i).disabled).toBe(false);
  });
});
