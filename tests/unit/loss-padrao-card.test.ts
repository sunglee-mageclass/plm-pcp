// @vitest-environment happy-dom
// % Loss padrão da loja (loss-geral T8) — Config da Loja: a regra texto → valor (PURA, `src/lib/loss-padrao.ts`) e o card (`LossPadraoCard`).
// Vazio ≠ 0: campo vazio = `null` ("sem padrão", a linha nova nasce 0); "0" = `0` (padrão zero explícito); acima de 100 trava em 100; até 2 casas
// (= numeric(5,2) do banco: o usuário nunca chega ao P0001 do servidor). Sem rede, sem Supabase.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LossPadraoCard } from "@/components/configuracoes/LossPadraoCard";
import { descricaoLossPadrao, lossPadraoDeTexto, lossPadraoDoServidor, textoDoLossPadrao } from "@/lib/loss-padrao";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

describe("lossPadraoDeTexto — o que a pessoa digita vira { texto, valor }", () => {
  it("vazio (ou só espaços) = null: SEM padrão — nunca 0", () => {
    expect(lossPadraoDeTexto("")).toEqual({ texto: "", valor: null });
    expect(lossPadraoDeTexto("   ")).toEqual({ texto: "", valor: null });
  });
  it('"0" = 0 (padrão zero explícito, distinto de vazio)', () => {
    expect(lossPadraoDeTexto("0")).toEqual({ texto: "0", valor: 0 });
    expect(lossPadraoDeTexto("0,0")).toEqual({ texto: "0,0", valor: 0 });
  });
  it("números comuns, com vírgula ou ponto", () => {
    expect(lossPadraoDeTexto("5")).toEqual({ texto: "5", valor: 5 });
    expect(lossPadraoDeTexto("5,5")).toEqual({ texto: "5,5", valor: 5.5 });
    expect(lossPadraoDeTexto("5.5")).toEqual({ texto: "5.5", valor: 5.5 });
    expect(lossPadraoDeTexto("0,25")).toEqual({ texto: "0,25", valor: 0.25 });
    expect(lossPadraoDeTexto("100")).toEqual({ texto: "100", valor: 100 });
  });
  it("acima de 100 trava em 100 (150 → 100)", () => {
    expect(lossPadraoDeTexto("150")).toEqual({ texto: "100", valor: 100 });
    expect(lossPadraoDeTexto("100,5")).toEqual({ texto: "100", valor: 100 });
    expect(lossPadraoDeTexto("999")).toEqual({ texto: "100", valor: 100 });
  });
  it("no máximo 2 casas (corta, não arredonda)", () => {
    expect(lossPadraoDeTexto("5,123")).toEqual({ texto: "5,12", valor: 5.12 });
    expect(lossPadraoDeTexto("5.999")).toEqual({ texto: "5.99", valor: 5.99 });
  });
  it("lixo é descartado: letras, sinal de menos, 2º separador, espaços", () => {
    expect(lossPadraoDeTexto("abc")).toEqual({ texto: "", valor: null });
    expect(lossPadraoDeTexto("5a")).toEqual({ texto: "5", valor: 5 });
    expect(lossPadraoDeTexto("-3")).toEqual({ texto: "3", valor: 3 });
    expect(lossPadraoDeTexto("1,2,3")).toEqual({ texto: "1,2", valor: 1.2 });
    expect(lossPadraoDeTexto(" 7 ")).toEqual({ texto: "7", valor: 7 });
  });
  it("meio da digitação: '5,' vale 5; ',' sozinho ainda é vazio", () => {
    expect(lossPadraoDeTexto("5,")).toEqual({ texto: "5,", valor: 5 });
    expect(lossPadraoDeTexto(",")).toEqual({ texto: ",", valor: null });
    expect(lossPadraoDeTexto(",5")).toEqual({ texto: ",5", valor: 0.5 });
  });
});

describe("textoDoLossPadrao / descricaoLossPadrao / lossPadraoDoServidor", () => {
  it("valor → texto do campo (vírgula decimal); vazio e 0 são DIFERENTES", () => {
    expect(textoDoLossPadrao(null)).toBe("");
    expect(textoDoLossPadrao(undefined)).toBe("");
    expect(textoDoLossPadrao(0)).toBe("0");
    expect(textoDoLossPadrao(5)).toBe("5");
    expect(textoDoLossPadrao(5.5)).toBe("5,5");
    expect(textoDoLossPadrao(12.34)).toBe("12,34");
  });
  it("descrição: null = 'sem padrão'; 0 = '0%'", () => {
    expect(descricaoLossPadrao(null)).toBe("sem padrão");
    expect(descricaoLossPadrao(undefined)).toBe("sem padrão");
    expect(descricaoLossPadrao(0)).toBe("0%");
    expect(descricaoLossPadrao(5)).toBe("5%");
    expect(descricaoLossPadrao(5.5)).toBe("5,5%");
  });
  it("leitura da linha do servidor: NUNCA vira 0 por falta de valor (`?? 0` seria bug)", () => {
    expect(lossPadraoDoServidor(null)).toBeNull();
    expect(lossPadraoDoServidor(undefined)).toBeNull();
    expect(lossPadraoDoServidor("")).toBeNull();
    expect(lossPadraoDoServidor("abc")).toBeNull();
    expect(lossPadraoDoServidor(Number.NaN)).toBeNull();
    expect(lossPadraoDoServidor(0)).toBe(0);
    expect(lossPadraoDoServidor(5)).toBe(5);
    expect(lossPadraoDoServidor("5.00")).toBe(5); // numeric cru do PostgREST pode vir como texto
    expect(lossPadraoDoServidor(12.34)).toBe(12.34);
  });
});

function montar(value: number | null, extra: Partial<Parameters<typeof LossPadraoCard>[0]> = {}) {
  const onChange = vi.fn();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const render = (v: number | null, ex: Partial<Parameters<typeof LossPadraoCard>[0]> = {}) =>
    act(() => {
      root.render(createElement(LossPadraoCard, { value: v, onChange, ...extra, ...ex }));
    });
  render(value);
  const input = () => container.querySelector("input") as HTMLInputElement;
  const digitar = (txt: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      input().focus();
      setter.call(input(), txt);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  return { container, onChange, input, digitar, render, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

describe("LossPadraoCard", () => {
  it("título, ajuda e marca de presença por bloco (`data-colab-path=cfg:loss_padrao`)", () => {
    const { container, unmount } = montar(null);
    expect(container.textContent).toContain("% Loss padrão");
    expect(container.querySelector('[data-colab-path="cfg:loss_padrao"]')).not.toBeNull();
    unmount();
  });

  it("[vazio ≠ 0] campo vazio mostra 'sem padrão'; com 0 mostra '0' e NÃO diz 'sem padrão'; com 5 mostra 5", () => {
    const a = montar(null);
    expect(a.input().value).toBe("");
    expect(a.container.textContent).toContain("sem padrão");
    a.unmount();
    const b = montar(0);
    expect(b.input().value).toBe("0");
    expect(b.container.textContent).not.toContain("sem padrão");
    b.unmount();
    const c = montar(5);
    expect(c.input().value).toBe("5");
    expect(c.container.textContent).not.toContain("sem padrão");
    c.unmount();
  });

  it("digitar 5 → onChange(5); digitar 0 → onChange(0); apagar → onChange(null)", () => {
    const { onChange, digitar, unmount } = montar(null);
    digitar("5");
    expect(onChange).toHaveBeenLastCalledWith(5);
    digitar("0");
    expect(onChange).toHaveBeenLastCalledWith(0);
    digitar("");
    expect(onChange).toHaveBeenLastCalledWith(null);
    unmount();
  });

  it("digitar 150 → onChange(100) e o campo mostra 100; 3 casas cortam em 2", () => {
    const { onChange, digitar, input, unmount } = montar(null);
    digitar("150");
    expect(onChange).toHaveBeenLastCalledWith(100);
    expect(input().value).toBe("100");
    digitar("5,123");
    expect(onChange).toHaveBeenLastCalledWith(5.12);
    expect(input().value).toBe("5,12");
    unmount();
  });

  it("o valor que vem de fora (conflito resolvido, eco do Realtime) aparece no campo quando ele NÃO está em foco", () => {
    const { input, render, unmount } = montar(5);
    expect(input().value).toBe("5");
    render(8);
    expect(input().value).toBe("8");
    render(null);
    expect(input().value).toBe("");
    unmount();
  });

  it("[duas pessoas] com o campo em FOCO e sem digitar, o valor novo de outra pessoa entra no campo (não dá para digitar em cima do antigo)", () => {
    const { input, render, unmount } = montar(5);
    act(() => input().focus());
    expect(document.activeElement).toBe(input());
    render(7);
    expect(input().value).toBe("7");
    render(null);
    expect(input().value).toBe("");
    render(0);
    expect(input().value).toBe("0");
    unmount();
  });

  it("no meio da digitação o texto da própria pessoa não é reescrito: '5,' e '5,0' ficam quando o valor volta igual", () => {
    const { digitar, input, render, unmount } = montar(null);
    digitar("5,");
    render(5);
    expect(input().value).toBe("5,");
    digitar("5,0");
    render(5);
    expect(input().value).toBe("5,0");
    unmount();
  });

  it("desabilitado (carregando/só leitura): o campo não aceita digitação", () => {
    const { input, unmount } = montar(5, { disabled: true });
    expect(input().disabled).toBe(true);
    unmount();
  });

  it("o anel de conflito/presença chega no card", () => {
    const { container, unmount } = montar(null, { anelClassName: "ring-amber-400" });
    expect(container.querySelector('[data-colab-path="cfg:loss_padrao"]')!.className).toContain("ring-amber-400");
    unmount();
  });
});

// Fiação na tela (fonte): o que o teste de render não vê — estado inicial, leitura da linha, bloco do anel e condição de exibição.
describe("Config da Loja — fiação do % Loss padrão (fonte de configuracoes.tsx)", () => {
  const fonte = readFileSync(join(process.cwd(), "src/routes/_authenticated/admin/configuracoes.tsx"), "utf8");

  it("estado inicial `null` (sem padrão) e leitura da linha pelo `lossPadraoDoServidor` — nunca `?? 0` / `|| 0` / Number(...)", () => {
    expect(fonte).toContain("loss_padrao: null as number | null");
    expect(fonte).toContain("loss_padrao: lossPadraoDoServidor((r as any).loss_padrao)");
    expect(fonte).not.toMatch(/loss_padrao[^\n]*(\?\?|\|\|)\s*0\b/);
  });
  it("anel de presença por bloco e o card ao lado do InsumosPadraoCard (mesma condição: Criação ligada, fora do só-estoque)", () => {
    expect(fonte).toContain('loss_padrao: "cfg:loss_padrao"');
    expect(fonte).toContain('anelConflito("cfg:loss_padrao")');
    const i = fonte.indexOf("<LossPadraoCard");
    expect(i).toBeGreaterThan(0);
    expect(fonte.slice(Math.max(0, i - 80), i)).toContain("mostrarInsumosPadrao &&");
    expect(i).toBeLessThan(fonte.indexOf("<InsumosPadraoCard"));
    expect(fonte).toContain("value={cfg.loss_padrao}");
    expect(fonte).toContain("disabled={!hydrated}");
  });
});
