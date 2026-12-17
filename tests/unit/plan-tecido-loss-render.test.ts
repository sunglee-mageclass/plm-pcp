// @vitest-environment happy-dom
// LOSS do tecido no Plan. Tecido — T4 (telas): o hover "já cortado (baixado) X m" do Modo Plano (render real da `TabelaVariantes`, Radix Tooltip de verdade) e a
// presença da mesma linha no Resumo e no Drawer (a conta pura está em plan-tecido-loss.test.ts: `linhaResumoAoVivo`/`estoqueDoArtigo`).
// Padrão do projeto (createElement + act, sem Testing Library): ver oc-tecido-entrada-campo.test.ts.
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
// Radix (Tooltip/Popper) usa ResizeObserver/scrollIntoView, que o happy-dom não traz.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
(Element.prototype as any).scrollIntoView ??= () => {};

// O módulo da tela importa o cliente do Supabase e filhos pesados; aqui só interessa a tabela do resumo.
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const { TabelaVariantes, agruparPorFornecedor } = await import("@/components/plan-tecido/ModoPlanoView");
import type { PreviaCoberturaRpc } from "@/components/plan-tecido/FazerPedidoWizard";

const lerFonte = (rel: string) => readFileSync(resolve(__dirname, "../../", rel), "utf8");

let host: HTMLElement | null = null;
let root: Root | null = null;
afterEach(() => {
  if (root) act(() => { root!.unmount(); });
  root = null; host?.remove(); host = null;
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

/** Uma linha da cobertura da prévia (RESORT 27): cor Azul, estoque real 100 m, nada a chegar. */
const linhaCob = (extra: Partial<PreviaCoberturaRpc> = {}): PreviaCoberturaRpc & { fornecedor: string } => ({
  artigo_id: "a1", artigo_nome: "Jersey", variante_tecido_id: "v1", label: "Azul - Royal", nec_m: 432, estoque_m: 100, deficit_m: 44,
  recebido_m: 100, prev_receb_m: 0, fisico_m: 100, reserva_outras_m: 0, fornecedor: "Malharia X", ...extra,
});

async function montar(cob: PreviaCoberturaRpc & { fornecedor: string }) {
  // PLAN ao vivo = 432 (a enviada do card cortado, bruta); cobertura completa (`rascunhoCompleto`)
  const grupos = agruparPorFornecedor([cob], new Map([["v1", 432]]), true);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(TabelaVariantes, { grupos })); });
  return { grupos };
}
const infoEstoque = () => document.querySelector('[role="button"][aria-label="Detalhe do estoque da variante"]') as HTMLElement | null;
const abrirHover = async () => {
  await act(async () => { infoEstoque()!.click(); }); // sem pointerdown = clique do teclado: alterna o `open` do InfoHover
  await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
};
const celulaCompr = () => Array.from(document.querySelectorAll("span")).find((s) => s.className.includes("tabular-nums") && s.getAttribute("title")?.includes("já cortado"));

describe("Modo Plano — hover 'já cortado (baixado)' (LOSS T4)", () => {
  it("faixa com cortado_baixado_m 288: Plan 432 (bruto), Compr 44 (432 − 288 = 144 em aberto − 100 de estoque) e o hover mostra 'já cortado (baixado) 288 m'", async () => {
    const { grupos } = await montar(linhaCob({ cortado_baixado_m: 288, cortado_credito_m: 0 }));
    const item = grupos[0].itens[0];
    expect([item.plan, item.est, item.sob, item.compr, item.cortado]).toEqual([432, 100, 0, 44, 288]);
    expect(infoEstoque()).not.toBeNull();
    await abrirHover();
    expect(document.body.textContent).toContain("já cortado (baixado) 288 m");
    // o hover do Compr (title) diz o mesmo e a coluna mostra 44
    expect(celulaCompr()?.getAttribute("title")).toContain("já cortado (baixado) 288 m");
    expect(celulaCompr()?.textContent).toBe("44");
  });

  it("sem a chave (prévia de servidor antigo): a conta de hoje (Compr 332) e NENHUM texto 'já cortado'", async () => {
    const { grupos } = await montar(linhaCob());
    const item = grupos[0].itens[0];
    expect([item.plan, item.compr, item.cortado]).toEqual([432, 332, 0]);
    await abrirHover();
    expect(document.body.textContent).toContain("Disponível (real)"); // o hover abriu...
    expect(document.body.textContent).not.toContain("já cortado");     // ...e não tem a linha nova
    expect(celulaCompr()).toBeUndefined();
  });

  it("cortado_baixado_m 0 também não mostra a linha", async () => {
    await montar(linhaCob({ cortado_baixado_m: 0 }));
    await abrirHover();
    expect(document.body.textContent).not.toContain("já cortado");
  });
});

describe("Resumo e Drawer — a mesma linha no hover (fonte)", () => {
  it("ResumoPanel soma `cortadoBaixado` do estoqueDoArtigo e mostra 'já cortado (baixado)' no hover do estoque, só quando > 0", () => {
    const f = lerFonte("src/components/plan-tecido/ResumoPanel.tsx");
    expect(f).toContain("cortadoBaixado: a.cortadoBaixado + e.cortadoBaixado");
    expect(f).toMatch(/est\.cortadoBaixado > 0 && <div>\{`já cortado \(baixado\) \$\{nMet\(est\.cortadoBaixado\)\} m`\}/);
  });
  it("PlanTecidoDrawer lê `cortado_baixado_m` da cobertura e põe 'já cortado (baixado)' no hover do 'A comprar', só quando > 0", () => {
    const f = lerFonte("src/components/plan-tecido/PlanTecidoDrawer.tsx");
    expect(f).toContain("cortadoBaixado: Number(r.cortado_baixado_m) || 0");
    expect(f).toMatch(/\(v\.cortadoBaixado \?\? 0\) > 0 \? `já cortado \(baixado\) \$\{nMet\(v\.cortadoBaixado \?\? 0\)\} m/);
  });
});
