// @vitest-environment happy-dom
// Lupa de produto (componente compartilhado, T9): botão com a lupa → Popover com Command (shouldFilter={false}) → lista filtrada por
// `filtrarProdutos` (nome + REF, sem acento, multi-termo). A lupa LOCALIZA e DESTACA: só avisa o produto escolhido (`onEscolher`);
// quem usa (Plan. Tecido, Produto Acabado/Importado) decide o que fazer. Render real (react-dom + happy-dom).
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { LupaProduto, type ItemLupa } from "@/components/shared/LupaProduto";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Radix/cmdk usam ResizeObserver/scrollIntoView, que o happy-dom não traz.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

const ITENS: ItemLupa[] = [
  { id: "a1", nome: "Vestido Midi Algodão", ref: "VM12340001", sub: "Verão A", detalhe: "Linha Casual" },
  { id: "a2", nome: "Vestido Longo Seda", ref: "VL99990002", sub: "Verão B" },
  { id: "a3", nome: "Blusa Crepe", ref: "BL12340003", sub: null, reprovado: true },
  { id: "a4", nome: "Calça Pantalona", ref: null, sub: "Verão A", vaga: true },
];

let root: Root | null = null;
let host: HTMLElement | null = null;
const tick = async (ms = 0) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
async function montar(props: Partial<Parameters<typeof LupaProduto>[0]> = {}) {
  const onEscolher = props.onEscolher ?? vi.fn();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(LupaProduto, { itens: ITENS, ...props, onEscolher })); });
  return onEscolher as ReturnType<typeof vi.fn>;
}
const gatilho = () => host!.querySelector("button") as HTMLButtonElement;
const abrir = async () => { await act(async () => { gatilho().click(); }); await tick(5); };
const input = () => document.querySelector("[cmdk-input]") as HTMLInputElement | null;
const digitar = async (v: string) => {
  const el = input()!;
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await tick(5);
};
const resultados = () => Array.from(document.querySelectorAll("[cmdk-item]")) as HTMLElement[];
const idsAchados = () => resultados().map((r) => r.getAttribute("data-id"));
const textoPopover = () => document.body.textContent ?? "";

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe("LupaProduto — botão e abertura", () => {
  it("começa FECHADA: só o botão da lupa (rótulo acessível 'Localizar produto'); no celular o texto vira sr-only", async () => {
    await montar();
    expect(gatilho().getAttribute("aria-label")).toBe("Localizar produto");
    expect(gatilho().textContent).toContain("Localizar produto");
    expect(host!.querySelector("svg")).not.toBeNull(); // ícone Search
    const rotulo = Array.from(gatilho().querySelectorAll("span")).find((s) => s.className.includes("max-md:sr-only"));
    expect(rotulo?.textContent).toBe("Localizar produto");
    expect(input()).toBeNull();
  });

  it("clicar no botão abre o Popover com o campo de busca (placeholder padrão) e lista os produtos sem digitar", async () => {
    await montar();
    await abrir();
    expect(input()).not.toBeNull();
    expect(input()!.getAttribute("placeholder")).toBe("Localizar por nome ou REF…");
    expect(idsAchados()).toEqual(["a1", "a2", "a3", "a4"]);
  });

  it("rotulo e placeholder são configuráveis", async () => {
    await montar({ rotulo: "Localizar modelo", placeholder: "Nome ou REF do modelo…" });
    expect(gatilho().getAttribute("aria-label")).toBe("Localizar modelo");
    await abrir();
    expect(input()!.getAttribute("placeholder")).toBe("Nome ou REF do modelo…");
  });
});

describe("LupaProduto — busca por nome + REF, sem acento, multi-termo", () => {
  it("'vest 1234' casa nome E REF juntos (só o Vestido Midi; a Blusa tem 1234 mas não 'vest')", async () => {
    await montar();
    await abrir();
    await digitar("vest 1234");
    expect(idsAchados()).toEqual(["a1"]);
  });

  it("sem acento e sem caixa: 'algodao' acha 'Algodão'; 'CALCA' acha 'Calça'; REF parcial acha pela REF", async () => {
    await montar();
    await abrir();
    await digitar("algodao");
    expect(idsAchados()).toEqual(["a1"]);
    await digitar("CALCA");
    expect(idsAchados()).toEqual(["a4"]);
    await digitar("bl1234");
    expect(idsAchados()).toEqual(["a3"]);
  });

  it("produto sem REF (vaga) ainda é achado pelo nome", async () => {
    await montar();
    await abrir();
    await digitar("pantalona");
    expect(idsAchados()).toEqual(["a4"]);
  });

  it("nada casa: mostra 'Nenhum produto com esse nome ou REF.' e nenhum item", async () => {
    await montar();
    await abrir();
    await digitar("zzzz");
    expect(idsAchados()).toEqual([]);
    expect(textoPopover()).toContain("Nenhum produto com esse nome ou REF.");
  });

  it("lista vazia de entrada também mostra o aviso de vazio", async () => {
    await montar({ itens: [] });
    await abrir();
    expect(idsAchados()).toEqual([]);
    expect(textoPopover()).toContain("Nenhum produto com esse nome ou REF.");
  });

  it("maxResultados corta a lista (padrão 30) e avisa para refinar", async () => {
    const muitos: ItemLupa[] = Array.from({ length: 45 }, (_, i) => ({ id: `p${i}`, nome: `Modelo ${i}`, ref: `MD${String(i).padStart(4, "0")}`, sub: null }));
    await montar({ itens: muitos });
    await abrir();
    expect(resultados()).toHaveLength(30);
    expect(textoPopover()).toContain("30 de 45");
    await digitar("md004"); // MD0040..MD0044
    expect(resultados()).toHaveLength(5);
    expect(textoPopover()).not.toMatch(/\d+ de \d+/); // sem corte, sem aviso
  });

  it("maxResultados customizado", async () => {
    await montar({ maxResultados: 2 });
    await abrir();
    expect(idsAchados()).toEqual(["a1", "a2"]);
    expect(textoPopover()).toContain("2 de 4");
  });
});

describe("LupaProduto — o que cada resultado mostra", () => {
  it("nome · REF · sub · detalhe", async () => {
    await montar();
    await abrir();
    const a1 = resultados().find((r) => r.getAttribute("data-id") === "a1")!;
    const txt = a1.textContent ?? "";
    expect(txt).toContain("Vestido Midi Algodão");
    expect(txt).toContain("VM12340001");
    expect(txt).toContain("Verão A");
    expect(txt).toContain("Linha Casual");
  });

  it("selo 'Reprovado' só no reprovado; selo 'Vaga' só na vaga", async () => {
    await montar();
    await abrir();
    const por = (id: string) => resultados().find((r) => r.getAttribute("data-id") === id)!.textContent ?? "";
    expect(por("a3")).toContain("Reprovado");
    expect(por("a1")).not.toContain("Reprovado");
    expect(por("a2")).not.toContain("Reprovado");
    expect(por("a4")).toContain("Vaga");
    expect(por("a1")).not.toContain("Vaga");
    expect(por("a3")).not.toContain("Vaga");
  });

  it("sem REF não escreve 'null'/'undefined' (mostra '—')", async () => {
    await montar();
    await abrir();
    const a4 = resultados().find((r) => r.getAttribute("data-id") === "a4")!.textContent ?? "";
    expect(a4).not.toMatch(/null|undefined/);
    expect(a4).toContain("—");
  });
});

describe("LupaProduto — escolher", () => {
  it("escolher chama onEscolher UMA vez com o item inteiro e FECHA o Popover", async () => {
    const onEscolher = await montar();
    await abrir();
    const alvo = resultados().find((r) => r.getAttribute("data-id") === "a3")!;
    await act(async () => { alvo.click(); });
    await tick(5);
    expect(onEscolher).toHaveBeenCalledTimes(1);
    expect(onEscolher).toHaveBeenCalledWith(ITENS[2]);
    expect(input()).toBeNull();
  });

  it("reabrir começa limpo: o termo digitado antes não fica", async () => {
    await montar();
    await abrir();
    await digitar("blusa");
    expect(idsAchados()).toEqual(["a3"]);
    await act(async () => { gatilho().click(); }); // fecha
    await tick(5);
    expect(input()).toBeNull();
    await abrir();
    expect(input()!.value).toBe("");
    expect(idsAchados()).toEqual(["a1", "a2", "a3", "a4"]);
  });

  it("escolher a vaga também entrega o item (vaga:true) — quem usa decide casar pelo nome", async () => {
    const onEscolher = await montar();
    await abrir();
    await digitar("pantalona");
    await act(async () => { resultados()[0].click(); });
    await tick(5);
    expect(onEscolher).toHaveBeenCalledWith(expect.objectContaining({ id: "a4", vaga: true, ref: null }));
  });
});

describe("LupaProduto — rolagem dentro de Sheet (bug Radix primitives#1159)", () => {
  // O Sheet (Radix Dialog) instala o `react-remove-scroll`, que escuta wheel/touch no document e come o scroll do popover portado
  // para o body. A lista PARA a propagação (como `MoverEtapaMenu`/`FilterButton`), então nada chega ao document.
  const lista = () => document.querySelector("[cmdk-list]") as HTMLElement;
  const disparar = async (alvo: Element, tipo: string) => {
    const ev = new Event(tipo, { bubbles: true, cancelable: true });
    await act(async () => { alvo.dispatchEvent(ev); });
    return ev;
  };

  it("a lista tem o teto de altura e as classes de contenção de scroll", async () => {
    await montar();
    await abrir();
    const cls = lista().className;
    expect(cls).toContain("overscroll-contain");
    expect(cls).toContain("touch-pan-y");
    expect(cls).toContain("max-h-[min(60vh,var(--radix-popover-content-available-height,60vh))]");
    expect(cls).toContain("overflow-y-auto"); // continua rolável (o max-h do shadcn foi trocado, o overflow não)
    expect(cls).not.toContain("max-h-72"); // twMerge: o teto antigo cedeu lugar ao novo
  });

  it("wheel e touchmove disparados na lista NÃO chegam ao document (o remove-scroll do Sheet não os captura)", async () => {
    await montar();
    await abrir();
    const noDocument = vi.fn();
    document.addEventListener("wheel", noDocument);
    document.addEventListener("touchmove", noDocument);
    try {
      await disparar(lista(), "wheel");
      await disparar(lista(), "touchmove");
      // também vindo de um item dentro da lista (o alvo real do dedo/roda)
      await disparar(resultados()[0], "wheel");
      await disparar(resultados()[0], "touchmove");
      expect(noDocument).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("wheel", noDocument);
      document.removeEventListener("touchmove", noDocument);
    }
  });

  it("controle: o mesmo evento disparado FORA da lista (o campo de busca) chega ao document — o spy enxerga a propagação", async () => {
    await montar();
    await abrir();
    const noDocument = vi.fn();
    document.addEventListener("wheel", noDocument);
    try {
      await disparar(input()!, "wheel");
      expect(noDocument).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener("wheel", noDocument);
    }
  });

  it("a rolagem nativa não é cancelada (stopPropagation, nunca preventDefault)", async () => {
    await montar();
    await abrir();
    const ev = await disparar(lista(), "wheel");
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe("LupaProduto — fonte (padrões do projeto)", () => {
  const fonte = readFileSync("src/components/shared/LupaProduto.tsx", "utf8");
  it("usa a regra única de busca (filtrarProdutos) e o Command sem filtro próprio (shouldFilter={false})", () => {
    expect(fonte).toContain("filtrarProdutos");
    expect(fonte).toContain("shouldFilter={false}");
  });
  it("sem cor solta: só tokens/primitivos (StatusBadge) — a regra a do anti-drift cobre; aqui só o selo", () => {
    expect(fonte).toContain('<StatusBadge tone="danger">');
    expect(fonte).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
