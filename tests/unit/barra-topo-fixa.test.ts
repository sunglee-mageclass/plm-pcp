// @vitest-environment happy-dom
// Barra de título + pesquisa/filtros FIXA ao rolar (`src/components/shared/BarraTopoFixa.tsx`) — pedido do dono (29/dez):
// no Planejamento de Produto a linha da lupa/filtros/botões tinha de ficar à vista ao rolar. O componente nasceu no Planejamento
// de Tecido (nov/2026) e foi extraído sem mudar o comportamento. Aqui: (a) render real do componente com IntersectionObserver
// simulado (gruda/solta, título some ao grudar, slot mantém a altura); (b) a FONTE das duas telas usa o componente compartilhado.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

type Entrada = { isIntersecting: boolean; boundingClientRect: { top: number }; rootBounds: { top: number } | null };
const io = { cb: null as null | ((e: Entrada[]) => void), opcoes: null as any, vivos: 0, observados: 0 };

(globalThis as any).IntersectionObserver = class {
  constructor(cb: (e: Entrada[]) => void, opcoes: any) { io.cb = cb; io.opcoes = opcoes; io.vivos++; }
  observe() { io.observados++; }
  unobserve() {}
  disconnect() { io.vivos--; }
};
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import "./_fix_hidratacao/dom-helpers"; // liga IS_REACT_ACT_ENVIRONMENT
import { BarraTopoFixa } from "@/components/shared/BarraTopoFixa";

const q = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s);
const emitir = async (e: Entrada) => { await act(async () => { io.cb!([e]); }); };

let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => { io.cb = null; io.opcoes = null; io.vivos = 0; io.observados = 0; });
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

async function montarBarra(props: Record<string, unknown> = {}) {
  // `<main>` como no layout: a barra mede left/width dele.
  const main = document.createElement("main");
  document.body.appendChild(main);
  const root = createRoot(main);
  await act(async () => {
    root.render(
      createElement(
        BarraTopoFixa,
        { titulo: createElement("h1", { "data-testid": "titulo" }, "Planejamento"), ...props },
        createElement("button", { "data-testid": "lupa" }, "lupa"),
        createElement("button", { "data-testid": "filtros" }, "filtros"),
      ),
    );
  });
  desmontar = async () => { await act(async () => root.unmount()); main.remove(); };
  return main;
}

describe("BarraTopoFixa — comportamento (extraída do Plan. Tecido, sem mudança)", () => {
  it("solta no topo; ao sentinela sair por CIMA do header vira `fixed top-14`, o título some e o slot guarda a altura", async () => {
    await montarBarra();
    expect(io.observados).toBe(1);
    // desconta o header do layout (56px) do recorte da viewport
    expect(io.opcoes.rootMargin).toBe("-56px 0px 0px 0px");

    const barra = q('[data-testid="lupa"]')!.parentElement!.parentElement!;
    const slot = barra.parentElement!;
    expect(barra.className).not.toContain("fixed");
    expect(slot.className).toContain("mb-5");
    expect(slot.style.height).toBe("");
    expect(q('[data-testid="titulo"]')!.parentElement!.className).not.toContain("hidden");

    // rolou: a sentinela saiu pelo topo
    await emitir({ isIntersecting: false, boundingClientRect: { top: -120 }, rootBounds: { top: 56 } });
    expect(barra.className).toContain("fixed");
    expect(barra.className).toContain("top-14");
    expect(barra.className).toContain("z-20");
    expect(barra.className).toContain("bg-background");
    expect(q('[data-testid="titulo"]')!.parentElement!.className).toContain("hidden");
    expect(slot.style.height).not.toBe(""); // sem pulo: o espaço continua reservado
    // os controles continuam no DOM (são os mesmos elementos; o foco/estado da lupa não é remontado)
    expect(q('[data-testid="lupa"]')).toBeTruthy();
    expect(q('[data-testid="filtros"]')).toBeTruthy();

    // voltou ao topo (sentinela visível): solta
    await emitir({ isIntersecting: true, boundingClientRect: { top: 80 }, rootBounds: { top: 56 } });
    expect(barra.className).not.toContain("fixed");
    expect(slot.style.height).toBe("");
    expect(q('[data-testid="titulo"]')!.parentElement!.className).not.toContain("hidden");
  });

  it("sentinela fora da tela mas ABAIXO do topo (ainda não chegou) NÃO gruda", async () => {
    await montarBarra();
    await emitir({ isIntersecting: false, boundingClientRect: { top: 900 }, rootBounds: { top: 56 } });
    const barra = q('[data-testid="lupa"]')!.parentElement!.parentElement!;
    expect(barra.className).not.toContain("fixed");
  });

  it("props opcionais: `className`, `controlesClassName` e `slotClassName` entram sem mexer no padrão; ao grudar a barra fixa vence", async () => {
    await montarBarra({ className: "items-center", controlesClassName: "flex-wrap w-full sm:w-auto max-sm:justify-end", slotClassName: "mb-0", fixaClassName: "z-[25]" });
    const controles = q('[data-testid="lupa"]')!.parentElement!;
    const barra = controles.parentElement!;
    const slot = barra.parentElement!;
    expect(slot.className).toBe("mb-0");
    expect(controles.className).toContain("flex-wrap");
    expect(controles.className).toContain("max-sm:justify-end");
    expect(controles.className).toContain("gap-2");
    expect(barra.className).toContain("items-center"); // some o `items-end` do padrão (twMerge)
    expect(barra.className).not.toContain("items-end");

    await emitir({ isIntersecting: false, boundingClientRect: { top: -50 }, rootBounds: { top: 56 } });
    expect(barra.className).toContain("fixed");
    expect(barra.className).toContain("justify-end"); // o da barra fixa, não o `justify-between` solto
    expect(barra.className).not.toContain("justify-between");
    // `fixaClassName` só vale grudada e vence o z-20 do padrão (a Lista tem `thead sticky z-20` mais adiante no DOM)
    expect(barra.className).toContain("z-[25]");
    expect(barra.className).not.toContain("z-20");
    await emitir({ isIntersecting: true, boundingClientRect: { top: 80 }, rootBounds: { top: 56 } });
    expect(barra.className).not.toContain("z-[25]");
  });

  it("ao desmontar, o observador é desligado (sem vazamento)", async () => {
    await montarBarra();
    expect(io.vivos).toBe(1);
    await desmontar!();
    desmontar = null;
    expect(io.vivos).toBe(0);
  });
});

describe("BarraTopoFixa — uso nas telas (fonte)", () => {
  const ler = (rel: string) => readFileSync(rel, "utf8");
  const tecido = ler("src/routes/_authenticated/criacao.plan-tecido.tsx");
  const produto = ler("src/routes/_authenticated/criacao.planejamento.tsx");

  it("Plan. Tecido importa o componente compartilhado e não guarda cópia local", () => {
    expect(tecido).toContain('import { BarraTopoFixa } from "@/components/shared/BarraTopoFixa"');
    expect(tecido).not.toMatch(/function\s+BarraTopoFixa/);
    expect(tecido).not.toMatch(/function\s+acharScrollContainer/);
    expect(tecido).toContain("<BarraTopoFixa");
  });

  it("Planejamento de Produto envolve título + pesquisa/filtros/botões na barra fixa (e não sobra o <header> solto)", () => {
    expect(produto).toContain('import { BarraTopoFixa } from "@/components/shared/BarraTopoFixa"');
    const a = produto.indexOf("<BarraTopoFixa");
    const b = produto.indexOf("</BarraTopoFixa>");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    const bloco = produto.slice(a, b);
    // título dentro; a lupa, o Agrupar, os Filtros, o Editar Fam. e os botões de criação dentro da MESMA barra
    for (const trecho of ["Planejamento de Produto", "<SearchToggle", "<AgrupamentoButton", "<FilterButton", "Editar Família de Produtos", "Novo Modelo"]) {
      expect(bloco, trecho).toContain(trecho);
    }
    // o resumo de venda / "Ordenar por" ficam FORA da barra (continuam rolando com a lista)
    expect(bloco).not.toContain("<ResumoVenda");
    expect(bloco).not.toContain("Ordenar por");
    expect(produto).not.toMatch(/<header\s+className="flex flex-col gap-3 sm:flex-row/);
    // z acima do `thead sticky z-20` da Lista; a Lista continua com z-20 (se mudar, reveja a barra)
    expect(produto).toContain('fixaClassName="z-[25]"');
    expect(ler("src/components/planejamento/grade/ProdutosGradeTabela.tsx")).toContain('<thead className="sticky top-0 z-20');
  });
});
