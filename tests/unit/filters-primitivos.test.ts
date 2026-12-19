// @vitest-environment happy-dom
// Primitivos compartilhados de filtro (`src/components/shared/filters.tsx`, usado por ~35 telas):
// SearchToggle (ariaLabel, onSubmit, expandir só quando a tela pede sem roubar foco) e FilterButton (htmlFor ⇄ id em SingleFilter e MultiFilter, limpar).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

const h = vi.hoisted(() => ({ mobile: false }));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => h.mobile }));
vi.mock("@/hooks/useFilterUsage", () => ({ useFilterUsage: () => ({ counts: {}, record: vi.fn() }) }));

import { createElement, useState } from "react";
import { montar, esperar, aguardar, clicar, digitar, botaoPorTexto } from "./_fix_hidratacao/dom-helpers";
import { FilterButton, SearchToggle, type FilterConfig } from "@/components/shared/filters";

const q = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);
const qa = <T extends Element = HTMLElement>(s: string) => Array.from(document.querySelectorAll<T>(s));
const tecla = async (el: HTMLElement, key: string) => {
  await esperar(0);
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  await esperar(30);
};
const campoPorRotulo = (rotulo: string) => {
  const l = qa<HTMLLabelElement>("label").find((x) => (x.textContent ?? "").trim() === rotulo);
  return l && l.htmlFor ? document.getElementById(l.htmlFor) : null;
};

let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => { h.mobile = false; });
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("SearchToggle (M-9)", () => {
  it("padrão ariaLabel='Buscar', clicar na lupa abre e foca o campo, Enter dispara onSubmit e X limpa e recolhe", async () => {
    const onSubmit = vi.fn();
    function Wrapper() {
      const [v, setV] = useState("");
      return createElement(SearchToggle, { value: v, onChange: setV, onSubmit });
    }
    desmontar = (await montar(createElement(Wrapper))).desmontar;
    const lupa = q('button[aria-label="Buscar"]')!;
    expect(lupa).toBeTruthy();
    expect(q('input[aria-label="Buscar"]')).toBeNull();

    await clicar(lupa);
    await aguardar(() => !!q('input[aria-label="Buscar"]'), "input aberto");
    const inp = q<HTMLInputElement>('input[aria-label="Buscar"]')!;
    expect(document.activeElement).toBe(inp);

    await digitar(inp, "camisa");
    await tecla(inp, "Enter");
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await clicar(q('button[aria-label="Limpar busca"]')!);
    await aguardar(() => q('input[aria-label="Buscar"]') === null, "recolhido após limpar");
  });

  it("M-9: por padrão (sem expandOnValue), valor que chega de fora depois da montagem NÃO abre o campo nem rouba o foco (protege as outras 15 telas)", async () => {
    function Wrapper() {
      const [v, setV] = useState("");
      return createElement(
        "div",
        null,
        createElement("button", { type: "button", id: "outro-botao" }, "Outro"),
        createElement("button", { type: "button", id: "preencher", onClick: () => setV("camisa") }, "Preencher"),
        createElement(SearchToggle, { value: v, onChange: setV, ariaLabel: "Buscar itens" }),
      );
    }
    desmontar = (await montar(createElement(Wrapper))).desmontar;
    const outro = q<HTMLButtonElement>("#outro-botao")!;
    outro.focus();
    expect(document.activeElement).toBe(outro);

    // dispara mudança externa sem mover o foco via clique de mouse do usuário
    q<HTMLButtonElement>("#preencher")!.click();
    await esperar(40);
    expect(q('input[aria-label="Buscar itens"]')).toBeNull();
    expect(document.activeElement).toBe(outro);
  });

  it("M-9: com expandOnValue=true, valor que chega de fora abre o campo para mostrar a busca ativa, SEM roubar o foco", async () => {
    function Wrapper() {
      const [v, setV] = useState("");
      return createElement(
        "div",
        null,
        createElement("button", { type: "button", id: "outro-botao" }, "Outro"),
        createElement("button", { type: "button", id: "preencher", onClick: () => setV("REF 4821") }, "Preencher"),
        createElement(SearchToggle, { value: v, onChange: setV, ariaLabel: "Buscar na Auditoria", expandOnValue: true }),
      );
    }
    desmontar = (await montar(createElement(Wrapper))).desmontar;
    const outro = q<HTMLButtonElement>("#outro-botao")!;
    outro.focus();
    expect(document.activeElement).toBe(outro);

    q<HTMLButtonElement>("#preencher")!.click();
    await aguardar(() => !!q('input[aria-label="Buscar na Auditoria"]'), "campo aberto por valor externo");
    expect((q<HTMLInputElement>('input[aria-label="Buscar na Auditoria"]')!).value).toBe("REF 4821");
    expect(document.activeElement).toBe(outro); // não roubou o foco!
  });

  it("mobile: abre Dialog ao clicar na lupa e Enter dispara onSubmit e fecha", async () => {
    h.mobile = true;
    const onSubmit = vi.fn();
    function Wrapper() {
      const [v, setV] = useState("");
      return createElement(SearchToggle, { value: v, onChange: setV, onSubmit, ariaLabel: "Buscar móvel" });
    }
    desmontar = (await montar(createElement(Wrapper))).desmontar;
    await clicar(q('button[aria-label="Buscar móvel"]')!);
    await aguardar(() => !!q('input[aria-label="Buscar móvel"]'), "input no dialog");
    const inp = q<HTMLInputElement>('input[aria-label="Buscar móvel"]')!;
    await digitar(inp, "abc");
    await tecla(inp, "Enter");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await aguardar(() => q('input[aria-label="Buscar móvel"]') === null, "dialog fechou no Enter");
  });
});

describe("FilterButton — SingleFilter e MultiFilter (M-9)", () => {
  it("liga <label htmlFor> ao controle nos dois tipos, alterna multi/single e 'Limpar filtros' zera os dois", async () => {
    function Wrapper() {
      const [status, setStatus] = useState("all");
      const [areas, setAreas] = useState<string[]>([]);
      const filters: FilterConfig[] = [
        {
          label: "Status",
          single: true,
          value: status,
          emptyValue: "all",
          options: [{ id: "all", nome: "Todos" }, { id: "ativo", nome: "Ativo" }],
          onChange: setStatus,
        },
        {
          label: "Área",
          value: areas,
          options: [{ id: "a", nome: "Compras" }, { id: "b", nome: "Estoque" }],
          onChange: setAreas,
        },
      ];
      return createElement(FilterButton, { filters });
    }
    desmontar = (await montar(createElement(Wrapper))).desmontar;
    await clicar(q('button[aria-label="Filtros"]')!);
    await aguardar(() => !!campoPorRotulo("Status"), "painel aberto");

    const ctrlStatus = campoPorRotulo("Status")!;
    const ctrlArea = campoPorRotulo("Área")!;
    expect(ctrlStatus).toBeTruthy();
    expect(ctrlArea).toBeTruthy();
    expect(ctrlArea.textContent).toContain("Todos");

    // marcar 2 itens no MultiFilter
    await clicar(ctrlArea);
    await aguardar(() => qa<HTMLLabelElement>("label").some((l) => (l.textContent ?? "").trim() === "Compras"), "opções multi");
    const marcar = async (nome: string) => {
      const l = qa<HTMLLabelElement>("label").find((x) => (x.textContent ?? "").trim() === nome)!;
      await clicar(l.querySelector<HTMLElement>('button[role="checkbox"]')!);
    };
    await marcar("Compras");
    await aguardar(() => (campoPorRotulo("Área")!.textContent ?? "").includes("Compras"), "resumo com 1 item");
    await marcar("Estoque");
    await aguardar(() => (campoPorRotulo("Área")!.textContent ?? "").includes("2 selecionados"), "resumo com 2 itens");

    // fechar popover interno e limpar filtros
    await clicar(ctrlArea);
    await aguardar(() => !!botaoPorTexto("Limpar filtros"), "botão limpar");
    await clicar(botaoPorTexto("Limpar filtros")!);
    await aguardar(() => (campoPorRotulo("Área")!.textContent ?? "").includes("Todos"), "limpo");
  });
});
