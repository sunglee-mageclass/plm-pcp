// E2 (grade do Produto Acabado/Importado <-> card em mão dupla) — a regra PURA das telas do produto (`src/lib/grade-comprado-produto.ts`).
import { describe, it, expect } from "vitest";
import {
  donoDoProduto, gradeTravadaPelaOc, textoGradeTravada, manterGradeDoProduto, planejadaXRealPorCor, ocDifereDoProduto,
} from "@/lib/grade-comprado-produto";
import { TEXTO_GRADE_REAL_EXISTE } from "@/lib/grade-comprado";

const celula = (pedida: number, recebida = 0, defeito = 0) => ({ pedida, recebida, defeito });

describe("donoDoProduto / textoGradeTravada", () => {
  it("sem OC = livre (nada travado, sem aviso); OC encomendada = oc (aviso com o número); item recebido = real", () => {
    expect(donoDoProduto(null).estado).toBe("livre");
    expect(gradeTravadaPelaOc(donoDoProduto(null))).toBe(false);
    expect(textoGradeTravada(donoDoProduto(null))).toBeNull();
    const oc = donoDoProduto({ status: "encomendado", numero: "BELDIV-1" });
    expect(oc.estado).toBe("oc");
    expect(gradeTravadaPelaOc(oc)).toBe(true);
    expect(textoGradeTravada(oc)).toBe("Ajuste pela OC nº BELDIV-1.");
    const real = donoDoProduto({ status: "recebido", numero: "BELDIV-1" });
    expect(real.estado).toBe("real");
    expect(gradeTravadaPelaOc(real)).toBe(true);
    expect(textoGradeTravada(real)).toBe(TEXTO_GRADE_REAL_EXISTE);
  });
  it("status estranho conta como encomendado (nunca 'livre' por engano) e OC sem número vira 'Ajuste pela OC.'", () => {
    expect(donoDoProduto({ status: "xyz", numero: null }).estado).toBe("oc");
    expect(textoGradeTravada(donoDoProduto({ status: null, numero: null }))).toBe("Ajuste pela OC.");
  });
});

describe("manterGradeDoProduto — a grade não muda com OC/recebimento", () => {
  const atual = {
    nome: "Blusa", grade_proporcao: { P: 1, M: 1, G: 1 }, qtd_total: 10,
    variantes: [
      { ordem: 1, cor_id: "azul", cor_apelido_id: null, peso: 1, qtd: 6, distribuicao: { a: 1 } },
      { ordem: 2, cor_id: "rosa", cor_apelido_id: null, peso: 2, qtd: 4 },
    ],
  };
  it("igual: devolve o MESMO objeto e mudou=false (nome/preço/foto mudando não conta)", () => {
    const r = manterGradeDoProduto({ ...atual, nome: "Outro nome" }, atual);
    expect(r.mudou).toBe(false);
  });
  it("quantidade total, proporção, qtd, peso, cor e apelido voltam ao que o produto tinha; o nome da pessoa fica", () => {
    const proposto = {
      ...atual, nome: "Novo", qtd_total: 12, grade_proporcao: { P: 2, M: 1, G: 1 },
      variantes: [
        { ...atual.variantes[0], qtd: 8, peso: 5, cor_id: "verde", cor_apelido_id: "claro" },
        atual.variantes[1],
      ],
    };
    const r = manterGradeDoProduto(proposto, atual);
    expect(r.mudou).toBe(true);
    expect(r.draft.nome).toBe("Novo");
    expect(r.draft.qtd_total).toBe(10);
    expect(r.draft.grade_proporcao).toEqual({ P: 1, M: 1, G: 1 });
    expect(r.draft.variantes.map((v) => [v.ordem, v.cor_id, v.cor_apelido_id, v.peso, v.qtd])).toEqual([[1, "azul", null, 1, 6], [2, "rosa", null, 2, 4]]);
  });
  it("cor nova sai; cor tirada volta; a distribuição por loja da pessoa fica (não é da grade)", () => {
    const comNova = { ...atual, variantes: [...atual.variantes, { ordem: 3, cor_id: "x", cor_apelido_id: null, peso: 1, qtd: 0 }] };
    expect(manterGradeDoProduto(comNova, atual).draft.variantes.map((v) => v.ordem)).toEqual([1, 2]);
    const semUma = { ...atual, variantes: [atual.variantes[0]] };
    expect(manterGradeDoProduto(semUma, atual).draft.variantes.map((v) => v.ordem)).toEqual([1, 2]);
    const soDist = { ...atual, variantes: [{ ...atual.variantes[0], distribuicao: { b: 9 } }, atual.variantes[1]] };
    const r = manterGradeDoProduto(soDist, atual);
    expect(r.mudou).toBe(false);
    expect(r.draft.variantes[0].distribuicao).toEqual({ b: 9 });
  });
});

describe("planejadaXRealPorCor — a conta do recebimento (real = max(0, recebida − defeito))", () => {
  it("soma por cor (pela ordem) e no total; defeito maior que a recebida conta 0; cor sem linha na OC fica 0 × 0", () => {
    const g = { "1": { P: celula(4, 3, 1), M: celula(3, 3, 0), G: celula(3, 1, 5) }, "2": { UN: celula(5, 5, 0) } };
    const r = planejadaXRealPorCor(g, [1, 2, 3]);
    expect(r.linhas).toEqual([{ ordem: 1, planejada: 10, real: 5 }, { ordem: 2, planejada: 5, real: 5 }, { ordem: 3, planejada: 0, real: 0 }]);
    expect(r.planejada).toBe(15);
    expect(r.real).toBe(10);
  });
  it("dado malformado conta 0, nunca estoura", () => {
    expect(planejadaXRealPorCor(null, [1]).linhas).toEqual([{ ordem: 1, planejada: 0, real: 0 }]);
    expect(planejadaXRealPorCor({ "1": "x" }, [1]).linhas[0]).toEqual({ ordem: 1, planejada: 0, real: 0 });
    expect(planejadaXRealPorCor({ "1": { P: null, M: { pedida: "a" } } }, [1]).linhas[0]).toEqual({ ordem: 1, planejada: 0, real: 0 });
  });
});

describe("ocDifereDoProduto — custo fechado: a OC mudou e o produto não (E-d3)", () => {
  const produto = { qtd_total: 10, variantes: [{ ordem: 1, qtd: 6 }, { ordem: 2, qtd: 4 }] };
  const gradeIgual = { "1": { P: celula(3), M: celula(3) }, "2": { P: celula(4) } };
  it("igual ao produto = não difere; total diferente = difere; cor diferente com o mesmo total = difere", () => {
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: gradeIgual }, produto)).toBe(false);
    expect(ocDifereDoProduto({ qtd_total: 12, grade_detalhe: gradeIgual }, produto)).toBe(true);
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: { "1": { P: celula(5), M: celula(3) }, "2": { P: celula(2) } } }, produto)).toBe(true);
  });
  it("sem OC = não difere; OC sem grade compara só o total; cor da OC que o produto não tem = difere", () => {
    expect(ocDifereDoProduto(null, produto)).toBe(false);
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: {} }, produto)).toBe(false);
    expect(ocDifereDoProduto({ qtd_total: 10, grade_detalhe: { ...gradeIgual, "9": { P: celula(1) } } }, produto)).toBe(true);
  });
});
