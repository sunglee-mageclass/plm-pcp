// @vitest-environment happy-dom
// Exportar dados — tabela da prévia (Task 5): funções puras (offset sticky, congelar, largura) + render básico.
// Drag horizontal (dnd-kit) e resize por pointer ficam para o QA manual (happy-dom não tem layout).
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  PreviaTabela,
  alternarCongelada,
  larguraMap,
  larguraSerialize,
  offsetsCongeladas,
  LARGURA_MAX,
  LARGURA_MIN,
} from "@/components/exportar/PreviaTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe("offsetsCongeladas", () => {
  it("acumula o left das larguras das congeladas anteriores (default p/ sem largura)", () => {
    const larg = new Map([["a", 100], ["c", 50]]);
    const o = offsetsCongeladas(["a", "b", "c"], larg, 160);
    expect(o.get("a")).toBe(0);
    expect(o.get("b")).toBe(100);
    expect(o.get("c")).toBe(260);
    expect(o.size).toBe(3);
  });
  it("sem congeladas → mapa vazio", () => {
    expect(offsetsCongeladas([], new Map(), 160).size).toBe(0);
  });
});

describe("alternarCongelada", () => {
  it("liga e desliga sem mutar a entrada", () => {
    const base = ["a"];
    const ligada = alternarCongelada(base, "b");
    expect(ligada).toEqual(["a", "b"]);
    expect(base).toEqual(["a"]);
    expect(alternarCongelada(ligada, "a")).toEqual(["b"]);
  });
});

describe("larguraMap / larguraSerialize", () => {
  it("ida e volta", () => {
    const pref = ["sku:120", "nome:300"];
    expect(larguraSerialize(larguraMap(pref))).toEqual(pref);
  });
  it("aceita chave com ':' (usa o último) e ignora lixo; a última entrada vence; limita min/max", () => {
    const m = larguraMap(["a:b:200", "x", "y:abc", "z:0", "k:100", "k:150", "peq:5", "gr:99999"]);
    expect(m.get("a:b")).toBe(200);
    expect(m.has("x")).toBe(false);
    expect(m.has("y")).toBe(false);
    expect(m.has("z")).toBe(false);
    expect(m.get("k")).toBe(150);
    expect(m.get("peq")).toBe(LARGURA_MIN);
    expect(m.get("gr")).toBe(LARGURA_MAX);
  });
});

describe("PreviaTabela (render)", () => {
  const montados: { unmount: () => void; el: HTMLElement }[] = [];
  afterEach(() => {
    montados.splice(0).forEach((m) => { m.unmount(); m.el.remove(); });
  });
  async function montar(over: Partial<Parameters<typeof PreviaTabela>[0]> = {}) {
    const props = {
      colunas: ["nome", "sku", "cor"],
      linhas: [{ nome: "Vestido", sku: "V1", cor: "Azul" }, { nome: "Saia", sku: "S1", cor: "Rosa" }],
      rotulos: new Map([["nome", "Nome"], ["sku", "SKU"], ["cor", "Cor"]]),
      setOrdem: vi.fn(),
      largura: ["sku:100"],
      setLargura: vi.fn(),
      congeladas: ["sku"],
      setCongeladas: vi.fn(),
      ...over,
    };
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    montados.push({ unmount: () => act(() => root.unmount()), el });
    await act(async () => { root.render(createElement(PreviaTabela, props)); });
    return { el, props };
  }

  it("1 th por coluna, na ordem recebida; separador (border-r) em th e td; linhas e valores certos", async () => {
    const { el } = await montar();
    const ths = Array.from(el.querySelectorAll("thead th"));
    expect(ths.map((t) => t.textContent?.trim())).toEqual(["Nome", "SKU", "Cor"]);
    expect(ths.every((t) => t.className.includes("border-r"))).toBe(true);
    const linhas = el.querySelectorAll("tbody tr");
    expect(linhas.length).toBe(2);
    expect(Array.from(linhas[0].querySelectorAll("td")).map((c) => c.textContent)).toEqual(["Vestido", "V1", "Azul"]);
    expect(Array.from(el.querySelectorAll("tbody td")).every((c) => c.className.includes("border-r"))).toBe(true);
  });

  it("1ª linha congelada: todo th é sticky top-0; só as congeladas ganham left acumulado", async () => {
    const { el } = await montar({ congeladas: ["cor", "nome"], largura: ["nome:100"] });
    const ths = Array.from(el.querySelectorAll("thead th")) as HTMLElement[];
    expect(ths.every((t) => t.className.includes("sticky") && t.className.includes("top-0"))).toBe(true);
    // ordem da tabela: nome, sku, cor → nome congelada 1ª (left 0), cor depois (left = largura do nome = 100)
    expect(ths[0].style.left).toBe("0px");
    expect(ths[1].style.left).toBe("");
    expect(ths[2].style.left).toBe("100px");
    const celulas = Array.from(el.querySelectorAll("tbody tr:first-child td")) as HTMLElement[];
    expect(celulas[0].className).toContain("sticky");
    expect(celulas[1].className).not.toContain("sticky");
    expect(celulas[2].style.left).toBe("100px");
  });

  it("largura da pref vira style width; sem pref usa o default", async () => {
    const { el } = await montar();
    const ths = Array.from(el.querySelectorAll("thead th")) as HTMLElement[];
    expect(ths[1].style.width).toBe("100px");
    expect(ths[0].style.width).toBe("160px");
  });

  it("clicar no pino alterna a congelada via setCongeladas", async () => {
    const { el, props } = await montar({ congeladas: ["sku"] });
    const pinoCor = el.querySelector('button[aria-label="Congelar a coluna Cor"]') as HTMLButtonElement;
    await act(async () => { pinoCor.click(); });
    expect(props.setCongeladas).toHaveBeenCalledWith(["sku", "cor"]);
    const pinoSku = el.querySelector('button[aria-label="Descongelar a coluna SKU"]') as HTMLButtonElement;
    await act(async () => { pinoSku.click(); });
    expect(props.setCongeladas).toHaveBeenLastCalledWith([]);
  });
});
