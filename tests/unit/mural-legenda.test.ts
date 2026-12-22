// @vitest-environment happy-dom
// Mural — Task 16E, item 6 (dono, 22/dez, "legenda com as cores novas = sim"): a LEGENDA do quadro ganha as cores do contorno da peça — amarelo = pedido esperando; verde = troca aprovada (até quem pediu confirmar);
// vermelho = troca recusada (até confirmar); borda verde grossa à esquerda = lacrada. Cada item tem a amostra da cor E o texto (o estado nunca é só cor: ui-padroes R3; vermelho × verde é o par pior para daltonismo).
// As amostras usam as MESMAS classes da peça (`TROCA_DA_PECA`, `CONTORNO_LACRADA`): mudou a cor da peça, a legenda muda junto. Molde: `mural-etapas-peca.test.ts` (happy-dom, `createElement`, sem testing-library).
import { describe, it, expect, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MuralLegenda } from "@/components/mural/MuralCabecalho";
import { CONTORNO_LACRADA, TROCA_DA_PECA } from "@/components/mural/MuralPeca";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLElement | null = null;
function montar() {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => { root!.render(createElement(MuralLegenda)); });
}
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
});

const item = (id: string) => container!.querySelector<HTMLElement>(`[data-mural-legenda-item="${id}"]`);
const amostra = (id: string) => item(id)!.querySelector<HTMLElement>("[data-mural-legenda-amostra]")!;

describe("Mural — a legenda do quadro (Task 16E)", () => {
  it("segue com NOVIDADES, REPETIÇÕES e as 3 origens (nada do que já existia saiu)", () => {
    montar();
    const t = container!.textContent ?? "";
    expect(t).toContain("NOVIDADES");
    expect(t).toContain("REPETIÇÕES");
    for (const sigla of ["INT", "PA", "PI"]) expect(t).toContain(sigla);
  });

  it("ganha 5 itens novos, na ordem: pedido esperando, troca aprovada, troca recusada, lacrada, vaga (Task 10a, M1)", () => {
    montar();
    const ids = Array.from(container!.querySelectorAll<HTMLElement>("[data-mural-legenda-item]")).map((e) => e.getAttribute("data-mural-legenda-item"));
    expect(ids).toEqual(["pedido", "aprovada", "recusada", "lacrada", "vaga"]);
  });

  it("cada item diz o estado em PALAVRAS (nunca só cor)", () => {
    montar();
    expect(item("pedido")!.textContent).toBe("Amarelo = pedido de troca esperando");
    expect(item("aprovada")!.textContent).toBe("Verde = troca aprovada (até quem pediu confirmar)");
    expect(item("recusada")!.textContent).toBe("Vermelho = troca recusada (até quem pediu confirmar)");
    expect(item("lacrada")!.textContent).toBe("Borda verde grossa à esquerda = peça lacrada");
    expect(item("vaga")!.textContent).toBe("Tracejado = vaga (peça que ainda não existe)");
  });

  it("a amostra de cada item usa as MESMAS classes do contorno da peça (um só lugar)", () => {
    montar();
    expect(amostra("pedido").className).toContain(TROCA_DA_PECA.pendente.contorno);
    expect(amostra("aprovada").className).toContain(TROCA_DA_PECA.aprovado.contorno);
    expect(amostra("recusada").className).toContain(TROCA_DA_PECA.recusado.contorno);
    for (const c of CONTORNO_LACRADA.split(" ")) expect(amostra("lacrada").className).toContain(c);
    // e são os tokens do tema: o amarelo ESCURO do pedido (não o âmbar da REF), o verde e o vermelho de feedback
    expect(TROCA_DA_PECA.pendente.contorno).toBe("border-mural-pedido");
    expect(TROCA_DA_PECA.aprovado.contorno).toBe("border-success");
    expect(TROCA_DA_PECA.recusado.contorno).toBe("border-destructive");
    expect(CONTORNO_LACRADA).toBe("border-l-4 border-l-success");
    // a vaga: o MESMO traço da vaga do quadro (tracejado, cor da borda do tema)
    expect(amostra("vaga").className).toContain("border-dashed");
    expect(amostra("vaga").className).toContain("border-border");
  });

  it("a amostra é só enfeite para o leitor de tela (o texto do item já diz tudo) e só usa tokens (nada de cor solta)", () => {
    montar();
    for (const id of ["pedido", "aprovada", "recusada", "lacrada", "vaga"]) {
      expect(amostra(id).getAttribute("aria-hidden"), id).toBe("true");
      expect(amostra(id).className, id).not.toMatch(/#[0-9a-f]{3,6}|oklch|hsl|rgb\(|bg-\[|border-\[|(red|green|yellow|amber)-\d/i);
    }
  });

  it("o texto da legenda tem 11px ou mais (o piso do projeto)", () => {
    montar();
    expect(container!.innerHTML).not.toMatch(/text-\[(8|9|10)px\]/);
  });
});
