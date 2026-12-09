// @vitest-environment happy-dom
// Importar Dados — a página com as abas "Planilha | Fotos por cor": a aba de fotos só existe para quem pode gravar foto de
// cor, monta só a aba ativa e as duas abas ficam desabilitadas (mas visíveis) enquanto a aba ativa tem trabalho em andamento.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({
  permissoes: [] as string[],
  modules: {} as Record<string, boolean>,
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { fake: true } }));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ canEdit: (p: string) => h.permissoes.includes(p), canView: () => true }),
}));
vi.mock("@/hooks/useTenantModules", () => ({
  useTenantModules: () => ({ modules: h.modules, pronto: true }),
}));
vi.mock("@/components/RequirePermission", () => ({
  RequirePermission: ({ children }: { children: unknown }) => children,
  useReadOnly: () => false,
}));
vi.mock("@/components/shared/PageActionBar", async () => {
  const { createElement: ce } = await import("react");
  return {
    PageActionBar: ({ children }: { children: unknown }) =>
      ce("div", { "data-barra": "" }, children as never),
  };
});
// A aba de fotos tem teste próprio (fotos-cor-importar-fluxo-render): aqui ela é só um marcador que pode "ocupar" a página.
vi.mock("@/components/importar/fotos-cor/ImportarFotosPorCor", async () => {
  const { createElement: ce } = await import("react");
  return {
    ImportarFotosPorCor: ({ onOcupado }: { onOcupado: (b: boolean) => void }) => {
      useEffect(() => {
        onOcupado(false);
        return () => onOcupado(false);
      }, [onOcupado]);
      return ce(
        "div",
        { "data-teste": "aba-fotos" },
        ce("button", { onClick: () => onOcupado(true) }, "ocupar"),
        ce("button", { onClick: () => onOcupado(false) }, "liberar"),
      );
    },
  };
});

import { Route } from "@/routes/_authenticated/cadastro.importar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Pagina = (Route as unknown as { options: { component: () => unknown } }).options
  .component as () => never;

const TODAS = ["importar", "criacao_planejamento", "criacao_desenvolvimento"];

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render() {
  const qc = new QueryClient();
  act(() =>
    root!.render(createElement(QueryClientProvider, { client: qc }, createElement(Pagina))),
  );
}

function montar(permissoes: string[], modules: Record<string, boolean> = { criacao: true }) {
  h.permissoes = permissoes;
  h.modules = modules;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  render();
}

beforeEach(() => {
  h.permissoes = [];
  h.modules = {};
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  host?.remove();
  root = null;
  host = null;
});

const texto = () => (host?.textContent ?? "").replace(/\s+/g, " ").trim();
const abas = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
const aba = (rotulo: string) => abas().find((b) => (b.textContent ?? "").trim() === rotulo)!;
const botao = (rotulo: string) =>
  Array.from(host!.querySelectorAll<HTMLButtonElement>("button")).find(
    (b) => (b.textContent ?? "").trim() === rotulo,
  );
/** O Radix troca de aba no `mousedown` do botão (não no `click`). */
const irPara = (b: HTMLButtonElement) =>
  act(() => {
    b.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  });
const noPlanilha = () => botao("Baixar Modelo") !== undefined;
const noFotos = () => host!.querySelector('[data-teste="aba-fotos"]') !== null;

describe("Importar Dados — quem vê a aba Fotos por cor", () => {
  it("o título da página continua, e sem permissão só existe a planilha (sem abas)", () => {
    montar([]);
    expect(texto()).toContain("Importar Dados");
    expect(abas().length).toBe(0);
    expect(texto()).not.toContain("Fotos por cor");
    expect(noPlanilha()).toBe(true);
  });

  it.each([
    ["sem o módulo Criação", TODAS, { criacao: false }],
    [
      "sem editar a página Importar",
      ["criacao_planejamento", "criacao_desenvolvimento"],
      { criacao: true },
    ],
    ["sem editar o Planejamento nem o Desenvolvimento", ["importar"], { criacao: true }],
  ])("%s: não mostra a aba", (_nome, permissoes, modules) => {
    montar(permissoes, modules);
    expect(abas().length).toBe(0);
    expect(noPlanilha()).toBe(true);
    expect(noFotos()).toBe(false);
  });

  it.each([
    ["Planejamento", ["importar", "criacao_planejamento"]],
    ["Desenvolvimento", ["importar", "criacao_desenvolvimento"]],
  ])(
    "com Criação, Importar e só o %s: mostra as duas abas, com a planilha ativa",
    (_nome, permissoes) => {
      montar(permissoes);
      expect(abas().map((b) => b.textContent)).toEqual(["Planilha", "Fotos por cor"]);
      expect(aba("Planilha").getAttribute("data-state")).toBe("active");
      expect(aba("Fotos por cor").getAttribute("data-state")).toBe("inactive");
      expect(noPlanilha()).toBe(true);
      expect(noFotos()).toBe(false);
    },
  );
});

describe("Importar Dados — trocar de aba", () => {
  it("monta só a aba ativa: ir para Fotos por cor tira a planilha, e voltar tira as fotos", () => {
    montar(TODAS);
    irPara(aba("Fotos por cor"));
    expect(noFotos()).toBe(true);
    expect(noPlanilha()).toBe(false);
    expect(aba("Fotos por cor").getAttribute("data-state")).toBe("active");
    irPara(aba("Planilha"));
    expect(noPlanilha()).toBe(true);
    expect(noFotos()).toBe(false);
  });

  it("enquanto a aba de fotos está ocupada, as DUAS abas continuam na tela, desabilitadas; ao liberar, voltam", () => {
    montar(TODAS);
    irPara(aba("Fotos por cor"));
    expect(abas().every((b) => !b.disabled)).toBe(true);
    act(() => botao("ocupar")!.click());
    expect(abas().length).toBe(2);
    expect(abas().every((b) => b.disabled)).toBe(true);
    irPara(aba("Planilha")); // desabilitada: nada acontece
    expect(noFotos()).toBe(true);
    expect(noPlanilha()).toBe(false);
    act(() => botao("liberar")!.click());
    expect(abas().every((b) => !b.disabled)).toBe(true);
    irPara(aba("Planilha"));
    expect(noPlanilha()).toBe(true);
  });

  it("enquanto analisa a planilha, as duas abas ficam desabilitadas (e a planilha segue na tela)", async () => {
    montar(TODAS);
    const xlsx = host!.querySelector<HTMLInputElement>('input[type="file"][accept=".xlsx,.xls"]')!;
    const arquivo = new File(["x"], "modelo.xlsx");
    Object.defineProperty(arquivo, "arrayBuffer", { value: () => new Promise(() => {}) }); // análise que não termina
    Object.defineProperty(xlsx, "files", { value: [arquivo], configurable: true });
    await act(async () => {
      xlsx.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(texto()).toContain("Analisando a planilha…");
    expect(abas().length).toBe(2);
    expect(abas().every((b) => b.disabled)).toBe(true);
    irPara(aba("Fotos por cor"));
    expect(noFotos()).toBe(false);
  });

  it("perder a permissão com a aba de fotos aberta volta para a planilha", () => {
    montar(TODAS);
    irPara(aba("Fotos por cor"));
    expect(noFotos()).toBe(true);
    h.permissoes = ["importar"];
    render();
    expect(abas().length).toBe(0);
    expect(noFotos()).toBe(false);
    expect(noPlanilha()).toBe(true);
  });
});
