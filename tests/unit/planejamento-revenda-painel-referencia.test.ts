// @vitest-environment happy-dom
// Task 10 (melhorias no Planejamento) — Custo / Markup (linha) / Preço / Preço sugerido do bloco de preço do COMPRADO são REFERÊNCIA:
// aparecem num painel de leitura (rótulo → valor), NUNCA como campo (sem <input>/<label>/textbox) — o dono achava "campo editável travado".
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => { root.render(el); });
  return { container, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

async function bloco(piOver: Record<string, unknown> = {}, over: Record<string, unknown> = {}) {
  vi.resetModules();
  vi.doMock("@tanstack/react-router", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@tanstack/react-router")>();
    return { ...actual, useNavigate: () => () => {} };
  });
  const { PrecoRevendaBloco } = await import("@/components/planejamento/planejamento-detail/RevendaSetores");
  const rv = {
    produtoRevenda: { id: "p1" }, produtoRevendaLoading: false,
    markupAtacadoInput: 1.5, setMarkupAtacadoInput: () => {}, markupVarejoInput: 2.5, setMarkupVarejoInput: () => {},
    precoAtacadoDraft: "60", setPrecoAtacadoDraft: () => {}, precoVarejoDraft: "100", setPrecoVarejoDraft: () => {},
  };
  const piRevenda = { custo: 40, markupLinha: 2, markupAplicado: 2.5, preco: 100, sugerido: 129.9, efetivo: 100, markupReal: 2.5, markupExibir: 2.5, ...piOver };
  return montar(createElement(PrecoRevendaBloco as any, {
    rv, custoReal: false, piRevenda, draft: { preco_venda: 100, preco_atacado: 60 },
    podeEditarPreco: true, podeEditarPrecoComprado: true, podeEditarAtacado: true, veVarejo: true, veAtacado: true,
    planBloqueado: false, precoAnterior: null, onPrecoAnterior: () => {}, travaVarejo: false, travaPrecoAnterior: false,
    ...over,
  }));
}

/** Linhas do painel: { rótulo (dt) → valor (dd) }. */
function painel(c: HTMLElement) {
  const sec = c.querySelector('section[aria-label="Referência de cálculo"]') as HTMLElement | null;
  const linhas: Record<string, string> = {};
  sec?.querySelectorAll("dl > div").forEach((d) => { linhas[d.querySelector("dt")!.textContent!.trim()] = d.querySelector("dd")!.textContent!.trim(); });
  return { sec, linhas };
}
const norm = (s: string) => s.replace(/\s/g, " ");

describe("PrecoRevendaBloco — painel de referência (Task 10)", () => {
  it("mostra os 4 valores de referência (Custo, Markup (linha), Preço, Preço sugerido) em um painel dl", async () => {
    const m = await bloco();
    const { sec, linhas } = painel(m.container);
    expect(sec).not.toBeNull();
    expect(Object.keys(linhas)).toEqual(["Custo (previsto)", "Markup (linha)", "Preço", "Preço sugerido"]);
    expect(norm(linhas["Custo (previsto)"])).toBe("R$ 40,00");
    expect(linhas["Markup (linha)"]).toBe("2,5");
    expect(norm(linhas["Preço"])).toBe("R$ 100,00");
    expect(norm(linhas["Preço sugerido"])).toBe("R$ 129,90");
    m.unmount();
  });

  it("custo real troca o rótulo para 'Custo (real)'", async () => {
    const m = await bloco({}, { custoReal: true });
    expect(Object.keys(painel(m.container).linhas)[0]).toBe("Custo (real)");
    m.unmount();
  });

  it("valor <= 0 continua mostrando '—' nos 4", async () => {
    const m = await bloco({ custo: 0, markupAplicado: 0, preco: 0, sugerido: -1 });
    expect(Object.values(painel(m.container).linhas)).toEqual(["—", "—", "—", "—"]);
    m.unmount();
  });

  it("NÃO são campos editáveis: nenhum input/label/textbox dentro do painel; os rótulos de referência não viram <label>", async () => {
    const m = await bloco();
    const { sec } = painel(m.container);
    expect(sec!.querySelectorAll("input, textarea, select, label, [role=textbox]").length).toBe(0);
    const labels = [...m.container.querySelectorAll("label")].map((l) => l.textContent?.trim());
    for (const r of ["Custo (previsto)", "Markup (linha)", "Preço", "Preço sugerido"]) expect(labels).not.toContain(r);
    m.unmount();
  });

  it("os campos editáveis seguem como estavam (4 inputs, fora do painel)", async () => {
    const m = await bloco();
    const { sec } = painel(m.container);
    const inputs = [...m.container.querySelectorAll("input")];
    expect(inputs.length).toBeGreaterThanOrEqual(4);
    for (const i of inputs) expect(sec!.contains(i)).toBe(false);
    for (const r of ["Markup atacado", "Markup varejo", "Preço atacado", "Preço varejo"]) {
      expect([...m.container.querySelectorAll("label")].some((l) => l.textContent?.trim() === r), r).toBe(true);
    }
    m.unmount();
  });

  it("ordem (Task 10b): painel -> Preço anterior -> Markup atacado|varejo -> Preço atacado|varejo", async () => {
    const m = await bloco();
    const pos = (txt: string) => { const t = m.container.textContent ?? ""; const i = t.indexOf(txt); expect(i, txt).toBeGreaterThanOrEqual(0); return i; };
    const ordem = ["Referência de cálculo", "Preço anterior", "Markup atacado", "Markup varejo", "Preço atacado", "Preço varejo"].map(pos);
    expect(ordem).toEqual([...ordem].sort((a, b) => a - b));
    m.unmount();
    // as 2 outras variantes do Preço anterior também ficam acima dos markups
    for (const over of [{ veVarejo: false }, { podeEditarPreco: false }]) {
      const v = await bloco({}, over);
      const t = v.container.textContent ?? "";
      expect(t.indexOf("Preço anterior"), JSON.stringify(over)).toBeLessThan(t.indexOf("Markup atacado"));
      v.unmount();
    }
  });

  it("o painel é tokenizado (sem hex/px solto) e CampoRO continua exportado", () => {
    const fonte = readFileSync("src/components/planejamento/planejamento-detail/RevendaSetores.tsx", "utf8");
    const trecho = fonte.slice(fonte.indexOf("export function ReferenciaPrecoPainel"), fonte.indexOf("export function PrecoRevendaBloco"));
    expect(trecho).toContain("bg-muted/30");
    expect(trecho).not.toMatch(/#[0-9a-fA-F]{3,8}\b|oklch\(|hsl\(/);
    expect(readFileSync("src/components/planejamento/planejamento-detail/campos.tsx", "utf8")).toMatch(/export function CampoRO/);
  });
});
