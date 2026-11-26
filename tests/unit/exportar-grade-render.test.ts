// @vitest-environment happy-dom
// Exportar dados › Grade por tamanho (Task 4): aviso de nível Cor (puro) + render na PreviaTabela (editável só revenda).
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { PreviaTabela, estadoCelula, motivoTravado } from "@/components/exportar/PreviaTabela";
import {
  chaveGradeSuja,
  colunasDaPrevia,
  ehColunaGradeDinamica,
  gradeForaDoMenorNivel,
  gradePrecisaNivelCor,
  niveisComCor,
  rotuloColunaGrade,
  tamanhoDaColunaGrade,
} from "@/lib/exportar/grade-nivel";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe("grade — aviso de nível Cor (puro)", () => {
  it("avisa só quando há mestre de grade marcado e o nível 2 não está", () => {
    expect(gradePrecisaNivelCor(["grade_qtd_planejada"], ["1"])).toBe(true);
    expect(gradePrecisaNivelCor(["grade_qtd_real"], ["1", "3"])).toBe(true);
    expect(gradePrecisaNivelCor(["grade_qtd_planejada"], ["2"])).toBe(false);
    expect(gradePrecisaNivelCor(["grade_qtd_planejada"], ["1", "2"])).toBe(false);
    expect(gradePrecisaNivelCor(["cor_base", "ncm"], ["1"])).toBe(false);
    expect(gradePrecisaNivelCor([], ["1"])).toBe(false);
  });

  it("niveisComCor inclui o 2 na ordem do driver e é idempotente", () => {
    expect(niveisComCor(["1"], ["1", "2", "3"])).toEqual(["1", "2"]);
    expect(niveisComCor(["1", "3"], ["1", "2", "3"])).toEqual(["1", "2", "3"]);
    expect(niveisComCor(["1", "2"], ["1", "2", "3"])).toEqual(["1", "2"]);
    expect(niveisComCor([], ["1", "2", "3"])).toEqual(["2"]);
  });

  it("chave de sujas carrega a variante; tamanho e rótulo saem do sufixo", () => {
    expect(chaveGradeSuja(2, "40|M")).toBe("gplan__2__40|M");
    expect(tamanhoDaColunaGrade("gplan__40|M")).toBe("40|M");
    expect(tamanhoDaColunaGrade("greal__40|M")).toBe("40|M");
    expect(tamanhoDaColunaGrade("ncm")).toBeNull();
    const lado = (t: string) => (t === "40|M" ? "M" : null);
    expect(rotuloColunaGrade("gplan__40|M", lado)).toBe("M (plan)");
    expect(rotuloColunaGrade("greal__40|M", lado)).toBe("M (real)");
    expect(rotuloColunaGrade("gplan__XX", lado)).toBe("XX (plan)");
    expect(rotuloColunaGrade("cor_base", lado)).toBeNull();
  });
});

describe("grade — estado da célula (puro)", () => {
  it("planejada: editável só em revenda não travada; real: sempre leitura", () => {
    expect(estadoCelula("gplan__40|M", "revenda", "nao_integravel", false, false)).toEqual({ tipo: "editavel", entrada: "grade" });
    expect(estadoCelula("gplan__40|M", "interno", "nao_integravel", true, true)).toEqual({
      tipo: "travada",
      motivo: "Edição de grade só para revenda",
    });
    expect(estadoCelula("gplan__40|M", "revenda", "integrado", true, true)).toEqual({
      tipo: "travada",
      motivo: "Produto na Integração (bloqueado)",
    });
    expect(estadoCelula("greal__40|M", "revenda", "nao_integravel", true, true)).toEqual({ tipo: "leitura" });
    expect(motivoTravado("greal__40|M", "interno", "nao_integravel", true, true)).toBeNull();
    expect(motivoTravado("gplan__40|M", "revenda", "nao_integravel", false, false)).toBeNull();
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
        colunas,
        linhas,
        rotulos: new Map([["cor_base", "Cor base"]]),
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

const colunas = ["cor_base", "gplan__40|M", "greal__40|M"];
const linhaCor = (origem: string, estado = "nao_integravel") => ({
  cor_base: "Preto",
  "gplan__40|M": 5,
  "greal__40|M": 4,
  _modelo_id: "m1",
  _rev: 7,
  _origem: origem,
  _integracao_estado: estado,
  _variante_ordem: 2,
});

describe("PreviaTabela — colunas de grade", () => {
  it("revenda: planejada vira input; editar chama onEditarCelula com a chave carregando a variante", () => {
    const onEditarCelula = vi.fn();
    const h = montar({ editavel: true, onEditarCelula }, [linhaCor("revenda")], colunas);
    const input = h.querySelector<HTMLInputElement>('input[aria-label="M (plan) (editar)"]');
    expect(input).not.toBeNull();
    expect(input!.value).toBe("5");
    digitar(input!, "12");
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "gplan__2__40|M", "12");
  });

  it("só dígitos: letras digitadas são descartadas", () => {
    const onEditarCelula = vi.fn();
    const h = montar({ editavel: true, onEditarCelula }, [linhaCor("revenda")], colunas);
    digitar(h.querySelector<HTMLInputElement>('input[aria-label="M (plan) (editar)"]')!, "1a2");
    expect(onEditarCelula).toHaveBeenCalledWith("m1", "gplan__2__40|M", "12");
  });

  it("valor sujo (chave com variante) substitui o da linha na exibição", () => {
    const sujas = new Map([["m1", { "gplan__2__40|M": "9" }]]);
    const h = montar({ editavel: true, onEditarCelula: vi.fn(), sujas }, [linhaCor("revenda")], colunas);
    expect(h.querySelector<HTMLInputElement>('input[aria-label="M (plan) (editar)"]')!.value).toBe("9");
  });

  it("interno: planejada esmaecida com title do motivo, sem input", () => {
    const h = montar({ editavel: true, onEditarCelula: vi.fn() }, [linhaCor("interno")], colunas);
    expect(h.querySelector('input[aria-label="M (plan) (editar)"]')).toBeNull();
    const td = Array.from(h.querySelectorAll("td")).find((t) => t.title === "Edição de grade só para revenda");
    expect(td).toBeDefined();
    expect(td!.className).toContain("opacity-60");
    expect(td!.textContent).toBe("5");
  });

  it("B1: linha sem _variante_ordem (nível 1) em revenda NÃO vira input e não grava com variante undefined", () => {
    const onEditarCelula = vi.fn();
    const { _variante_ordem: _omit, ...linhaNivel1 } = linhaCor("revenda");
    const h = montar({ editavel: true, onEditarCelula }, [linhaNivel1], colunas);
    expect(h.querySelectorAll("input").length).toBe(0);
    expect(h.querySelector('input[aria-label="M (plan) (editar)"]')).toBeNull();
    expect(h.querySelectorAll("tbody td")[1].textContent).toBe("5");
    expect(onEditarCelula).not.toHaveBeenCalled();
  });

  it("real: nunca tem input, mesmo em revenda", () => {
    const h = montar({ editavel: true, onEditarCelula: vi.fn() }, [linhaCor("revenda")], colunas);
    expect(h.querySelector('input[aria-label="M (real) (editar)"]')).toBeNull();
    const tds = h.querySelectorAll("tbody td");
    expect(tds[2].textContent).toBe("4");
  });

  it("cabeçalho usa '<lado> (plan|real)'", () => {
    const h = montar({ editavel: false }, [linhaCor("revenda")], colunas);
    const txt = Array.from(h.querySelectorAll("th")).map((t) => t.textContent ?? "").join("|");
    expect(txt).toContain("M (plan)");
    expect(txt).toContain("M (real)");
    expect(txt).toContain("Cor base");
  });

  it("sem modo editável: tudo texto", () => {
    const h = montar({ editavel: false }, [linhaCor("revenda")], colunas);
    expect(h.querySelectorAll("input").length).toBe(0);
    expect(h.querySelectorAll("tbody td")[1].textContent).toBe("5");
  });
});

describe("colunasDaPrevia (grade dinâmica NÃO é descartada)", () => {
  const srv = ["nome", "preco_venda", "gplan__40|PP", "greal__40|PP", "gplan__40|M", "greal__40|M"];
  it("mantém as marcadas que o servidor trouxe (na ordem escolhida) e acrescenta TODAS as de grade, na ordem do servidor", () => {
    // `colunasSel` tem só os MESTRES (não as dinâmicas) — antes o filtro por colunasSel jogava as de grade fora.
    expect(colunasDaPrevia(["preco_venda", "nome", "grade_qtd_planejada", "grade_qtd_real"], srv)).toEqual([
      "preco_venda", "nome", "gplan__40|PP", "greal__40|PP", "gplan__40|M", "greal__40|M",
    ]);
  });
  it("não duplica e ignora marcada que o servidor não devolveu (mestre de grade, coluna sem dado)", () => {
    expect(colunasDaPrevia(["nome", "grade_qtd_planejada", "ncm"], ["nome", "gplan__40|M", "gplan__40|M"])).toEqual(["nome", "gplan__40|M"]);
  });
  it("sem coluna de grade no servidor (nível SKU, mestre desmarcado) = só as escalares", () => {
    expect(colunasDaPrevia(["nome", "grade_qtd_planejada"], ["nome"])).toEqual(["nome"]);
  });
  it("detector de coluna dinâmica", () => {
    expect(ehColunaGradeDinamica("gplan__40|M")).toBe(true);
    expect(ehColunaGradeDinamica("greal__40|M")).toBe(true);
    expect(ehColunaGradeDinamica("grade_qtd_real")).toBe(false);
    expect(ehColunaGradeDinamica("nome")).toBe(false);
  });
});

describe("gradeForaDoMenorNivel (grade vazia na prévia do SKU)", () => {
  it("mestre + níveis 1 e 2 = true (a prévia mostra o SKU); só o 2 = false; sem o 2 = false (outro aviso); sem mestre = false", () => {
    expect(gradeForaDoMenorNivel(["grade_qtd_planejada"], ["1", "2"])).toBe(true);
    expect(gradeForaDoMenorNivel(["grade_qtd_real"], ["2"])).toBe(false);
    expect(gradeForaDoMenorNivel(["grade_qtd_real"], ["1"])).toBe(false);
    expect(gradeForaDoMenorNivel(["nome"], ["1", "2"])).toBe(false);
  });
});
