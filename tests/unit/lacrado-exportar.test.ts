// @vitest-environment happy-dom
// Lacrado (dez/2026) × Exportar dados: a grade PLANEJADA (colunas `gplan__*`, só revenda) deixa de ser editável quando o produto está lacrado — o banco recusaria com `lacrado_grade_travada`.
// A linha só sabe do lacre se a coluna "Lacrado" ("Sim"/"Não", SQL 500000) está na exportação (ou se o servidor mandar `_lacrado`); o resto da linha segue editável. Molde: exportar-grade-render.test.ts.
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ehEditavel, lacradoDaLinha, motivoGradeTravada } from "@/lib/exportar/colunas-editaveis";
import { textoGradeLacrada } from "@/lib/lacrado";
import { PreviaTabela, estadoCelula, motivoTravado } from "@/components/exportar/PreviaTabela";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const TEXTO = textoGradeLacrada({ porNome: null });

describe("lacradoDaLinha", () => {
  it("coluna 'Lacrado' = Sim (qualquer caixa/espaço) ou _lacrado = true", () => {
    expect(lacradoDaLinha({ lacrado: "Sim" })).toBe(true);
    expect(lacradoDaLinha({ lacrado: " sim " })).toBe(true);
    expect(lacradoDaLinha({ _lacrado: true })).toBe(true);
  });
  it("Não, vazio, ausente ou outro valor = aberto", () => {
    expect(lacradoDaLinha({ lacrado: "Não" })).toBe(false);
    expect(lacradoDaLinha({ lacrado: "" })).toBe(false);
    expect(lacradoDaLinha({ lacrado: null })).toBe(false);
    expect(lacradoDaLinha({})).toBe(false);
    expect(lacradoDaLinha({ _lacrado: false })).toBe(false);
    expect(lacradoDaLinha({ _lacrado: "true" })).toBe(false); // só o booleano (a coluna é que vem como texto)
  });
});

describe("ehEditavel / motivoGradeTravada com lacrado", () => {
  it("planejada de revenda: editável aberto; travada lacrada", () => {
    expect(ehEditavel("gplan__40|M", "revenda", "nao_integravel", true, true)).toBe(true);
    expect(ehEditavel("gplan__40|M", "revenda", "nao_integravel", true, true, false)).toBe(true);
    expect(ehEditavel("gplan__40|M", "revenda", "nao_integravel", true, true, true)).toBe(false);
  });
  it("o lacre trava SÓ a grade: os outros campos da mesma linha seguem editáveis", () => {
    expect(ehEditavel("nome", "revenda", "nao_integravel", true, true, true)).toBe(true);
    expect(ehEditavel("preco_atacado", "revenda", "nao_integravel", true, true, true)).toBe(true);
    expect(ehEditavel("keywords", "revenda", "nao_integravel", true, true, true)).toBe(true);
  });
  it("a grade REAL segue só leitura, lacrada ou não (sem motivo)", () => {
    expect(ehEditavel("greal__40|M", "revenda", "nao_integravel", true, true, true)).toBe(false);
    expect(motivoGradeTravada("greal__40|M", "revenda", "nao_integravel", true)).toBeNull();
  });
  it("motivo: o texto do lacre (sem nome) só quando é o único motivo", () => {
    expect(motivoGradeTravada("gplan__40|M", "revenda", "nao_integravel", true)).toBe(TEXTO);
    expect(motivoGradeTravada("gplan__40|M", "revenda", "nao_integravel", false)).toBeNull();
    expect(motivoGradeTravada("gplan__40|M", "revenda", "nao_integravel")).toBeNull();
  });
  it("ordem dos motivos: Integração, depois 'só revenda', depois lacrado", () => {
    expect(motivoGradeTravada("gplan__40|M", "revenda", "integrado", true)).toBe("Produto na Integração (bloqueado)");
    expect(motivoGradeTravada("gplan__40|M", "interno", "nao_integravel", true)).toBe("Edição de grade só para revenda");
    expect(motivoGradeTravada("gplan__40|M", "importado", "integravel", true)).toBe("Produto na Integração (bloqueado)");
  });
  it("coluna que não é de grade planejada não ganha motivo de lacre", () => {
    expect(motivoGradeTravada("nome", "revenda", "nao_integravel", true)).toBeNull();
  });
});

describe("estadoCelula / motivoTravado da PreviaTabela com lacrado", () => {
  it("planejada lacrada: travada com o motivo; aberta: editável (entrada de grade)", () => {
    expect(estadoCelula("gplan__40|M", "revenda", "nao_integravel", true, true, true)).toEqual({ tipo: "travada", motivo: TEXTO });
    expect(estadoCelula("gplan__40|M", "revenda", "nao_integravel", true, true, false)).toEqual({ tipo: "editavel", entrada: "grade" });
    expect(estadoCelula("gplan__40|M", "revenda", "nao_integravel", true, true)).toEqual({ tipo: "editavel", entrada: "grade" });
    expect(motivoTravado("gplan__40|M", "revenda", "nao_integravel", true, true, true)).toBe(TEXTO);
    expect(motivoTravado("gplan__40|M", "revenda", "nao_integravel", true, true, false)).toBeNull();
  });
  it("lacrado não trava as outras células da linha", () => {
    expect(estadoCelula("ncm", "revenda", "nao_integravel", true, true, true)).toEqual({ tipo: "editavel", entrada: "texto" });
    expect(estadoCelula("greal__40|M", "revenda", "nao_integravel", true, true, true)).toEqual({ tipo: "leitura" });
  });
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
function montar(extra: Record<string, unknown>, linhas: Record<string, unknown>[], colunas: string[]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      createElement(PreviaTabela, {
        colunas, linhas, rotulos: new Map([["cor_base", "Cor base"], ["lacrado", "Lacrado"]]),
        setOrdem: () => {}, largura: [], setLargura: () => {}, congeladas: [], setCongeladas: () => {}, ...extra,
      } as any),
    );
  });
  return host;
}
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

const colunas = ["cor_base", "lacrado", "gplan__40|M"];
const linha = (lacrado: string) => ({
  cor_base: "Preto", lacrado, "gplan__40|M": 5, _modelo_id: "m1", _rev: 7, _origem: "revenda", _integracao_estado: "nao_integravel", _variante_ordem: 2,
});

describe("PreviaTabela — produto lacrado (revenda)", () => {
  it("aberto (coluna Lacrado = Não): a planejada vira input", () => {
    const h = montar({ editavel: true, onEditarCelula: vi.fn() }, [linha("Não")], colunas);
    expect(h.querySelector('input[aria-label="M (plan) (editar)"]')).not.toBeNull();
  });

  it("lacrado (coluna Lacrado = Sim): sem input; célula esmaecida com o motivo no title e o valor visível", () => {
    const h = montar({ editavel: true, onEditarCelula: vi.fn() }, [linha("Sim")], colunas);
    expect(h.querySelector('input[aria-label="M (plan) (editar)"]')).toBeNull();
    const td = Array.from(h.querySelectorAll("td")).find((t) => t.title === TEXTO);
    expect(td, "a célula da planejada tem de trazer o motivo do lacre").toBeDefined();
    expect(td!.className).toContain("opacity-60");
    expect(td!.textContent).toBe("5");
  });
});
