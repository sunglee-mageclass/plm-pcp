// @vitest-environment happy-dom
// Exportar dados › Produto editável (Task 4): célula editável / só-leitura / travada na PreviaTabela + função pura do motivo.
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PreviaTabela, estadoCelula, motivoTravado } from "@/components/exportar/PreviaTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const rotulos = new Map([
  ["ncm", "NCM"],
  ["preco_venda", "Preço de venda"],
  ["preco_atacado", "Preço de atacado"],
  ["cor_base", "Cor base"],
  ["categoria", "Categoria"],
]);

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function montar(extra: Record<string, unknown>, linhas: Record<string, unknown>[], colunas: string[]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      createElement(PreviaTabela, {
        colunas,
        linhas,
        rotulos,
        setOrdem: () => {},
        largura: [],
        setLargura: () => {},
        congeladas: [],
        setCongeladas: () => {},
        ...extra,
      } as any),
    );
  });
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function digitar(input: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const base = { _modelo_id: "m1", _rev: 3, _origem: "interno", _integracao_estado: "nao_integravel" };

describe("motivoTravado / estadoCelula (puras)", () => {
  it("integravel e integrado → motivo da Integração, em qualquer coluna editável", () => {
    expect(motivoTravado("ncm", "interno", "integrado", true, true)).toBe("Produto na Integração (bloqueado)");
    expect(motivoTravado("preco_venda", "interno", "integravel", true, true)).toBe("Produto na Integração (bloqueado)");
  });
  it("preço de venda de comprado → derivado; vale também sem permissão (o motivo estrutural vem antes)", () => {
    expect(motivoTravado("preco_venda", "revenda", "nao_integravel", true, true)).toBe("Preço de compra (derivado)");
    expect(motivoTravado("preco_venda", "importado", "", false, false)).toBe("Preço de compra (derivado)");
  });
  it("preço sem permissão → motivo de permissão; atacado checa só a permissão de atacado", () => {
    expect(motivoTravado("preco_venda", "interno", "", false, true)).toBe("Sem permissão para editar preço");
    expect(motivoTravado("preco_atacado", "interno", "", true, false)).toBe("Sem permissão para editar preço");
    expect(motivoTravado("preco_atacado", "interno", "", false, true)).toBeNull();
  });
  it("editável liberado → null; coluna só-leitura nunca é 'travada'", () => {
    expect(motivoTravado("ncm", "interno", "nao_integravel", false, false)).toBeNull();
    expect(motivoTravado("cor_base", "interno", "integrado", true, true)).toBeNull();
    expect(estadoCelula("cor_base", "interno", "integrado", true, true)).toEqual({ tipo: "leitura" });
  });
  it("estadoCelula: texto/money editáveis; taxonomia (dropdown) é leitura até a T5, mas travada se a linha está travada", () => {
    expect(estadoCelula("ncm", "interno", "", false, false)).toEqual({ tipo: "editavel", entrada: "texto" });
    expect(estadoCelula("preco_venda", "interno", "", true, false)).toEqual({ tipo: "editavel", entrada: "money" });
    expect(estadoCelula("categoria", "interno", "", true, true)).toEqual({ tipo: "leitura" });
    expect(estadoCelula("categoria", "interno", "integrado", true, true)).toEqual({
      tipo: "travada",
      motivo: "Produto na Integração (bloqueado)",
    });
  });
});

describe("PreviaTabela — edição inline", () => {
  it("(a) célula editável (ncm) mostra input e digitar chama onEditarCelula(modeloId, key, valor)", () => {
    const onEditarCelula = vi.fn();
    const el = montar({ editavel: true, onEditarCelula }, [{ ...base, ncm: "6204" }], ["ncm"]);
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe("6204");
    digitar(input, "123");
    expect(onEditarCelula).toHaveBeenCalledTimes(1);
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "ncm", "123");
  });

  it("mostra o valor sujo (editado) no lugar do valor da linha", () => {
    const sujas = new Map([["m1", { ncm: "9999" }]]);
    const el = montar({ editavel: true, sujas }, [{ ...base, ncm: "6204" }], ["ncm"]);
    expect((el.querySelector("td input") as HTMLInputElement).value).toBe("9999");
  });

  it("preço editável usa o MoneyInput e emite o valor canônico", () => {
    const onEditarCelula = vi.fn();
    const el = montar(
      { editavel: true, onEditarCelula, podeEditarPrecoVarejo: true },
      [{ ...base, preco_venda: "10" }],
      ["preco_venda"],
    );
    const input = el.querySelector("td input") as HTMLInputElement;
    expect(input).not.toBeNull();
    digitar(input, "129,90");
    expect(onEditarCelula).toHaveBeenLastCalledWith("m1", "preco_venda", "129.90");
  });

  it("(b) preco_venda com _origem=revenda: esmaecida, sem input, title com o motivo", () => {
    const el = montar(
      { editavel: true, podeEditarPrecoVarejo: true },
      [{ ...base, _origem: "revenda", preco_venda: "50" }],
      ["preco_venda"],
    );
    const td = el.querySelector("td") as HTMLElement;
    expect(td.querySelector("input")).toBeNull();
    expect(td.textContent).toBe("50");
    expect(td.getAttribute("title")).toBe("Preço de compra (derivado)");
    expect(td.className).toContain("opacity-60");
    expect(td.className).toContain("text-muted-foreground");
  });

  it("preço sem permissão: esmaecido com motivo de permissão", () => {
    const el = montar({ editavel: true }, [{ ...base, preco_atacado: "30" }], ["preco_atacado"]);
    const td = el.querySelector("td") as HTMLElement;
    expect(td.querySelector("input")).toBeNull();
    expect(td.getAttribute("title")).toBe("Sem permissão para editar preço");
  });

  it("(c) _integracao_estado=integrado: esmaecida, sem input", () => {
    const el = montar({ editavel: true }, [{ ...base, _integracao_estado: "integrado", ncm: "6204" }], ["ncm"]);
    const td = el.querySelector("td") as HTMLElement;
    expect(td.querySelector("input")).toBeNull();
    expect(td.textContent).toBe("6204");
    expect(td.getAttribute("title")).toBe("Produto na Integração (bloqueado)");
    expect(td.className).toContain("opacity-60");
  });

  it("célula só-leitura por natureza (variante) e taxonomia (T5 pendente): texto normal, NÃO esmaecido, sem input", () => {
    const el = montar({ editavel: true }, [{ ...base, cor_base: "Azul", categoria: "Vestido" }], ["cor_base", "categoria"]);
    const tds = Array.from(el.querySelectorAll("td")) as HTMLElement[];
    expect(el.querySelector("input")).toBeNull();
    expect(tds.map((t) => t.textContent)).toEqual(["Azul", "Vestido"]);
    for (const t of tds) expect(t.className).not.toContain("opacity-60");
  });

  it("(d) editavel=false (tecido/aviamento/insumo): nenhuma célula vira input, nem esmaece", () => {
    const el = montar(
      { editavel: false, podeEditarPrecoVarejo: true },
      [{ ...base, _integracao_estado: "integrado", ncm: "6204", preco_venda: "10" }],
      ["ncm", "preco_venda"],
    );
    expect(el.querySelector("input")).toBeNull();
    const tds = Array.from(el.querySelectorAll("td")) as HTMLElement[];
    expect(tds.map((t) => t.textContent)).toEqual(["6204", "10"]);
    for (const t of tds) {
      expect(t.className).not.toContain("opacity-60");
      expect(t.getAttribute("title")).toBe(t.textContent);
    }
  });

  it("editavel=true mas linha sem _modelo_id (nível 2/3): texto puro, sem input", () => {
    const el = montar({ editavel: true }, [{ ncm: "6204" }], ["ncm"]);
    expect(el.querySelector("input")).toBeNull();
    expect(el.querySelector("td")!.textContent).toBe("6204");
  });
});
