import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolverGradeDistribuicaoComprado, motivoDesabilitarDistribuir } from "@/lib/distribuicao-produto";

// Bug de produção: no card COMPRADO (PA/PI) sem card no Planejamento (modelo_id null) o botão "Distribuir por loja"
// ficava desabilitado mesmo com proporção de grade e qtd por variante. A grade é derivável da proporção × qtd.
const TAMANHOS = ["34", "36", "38", "40", "42", "44"];
const PROP = { "34": 1, "36": 2, "38": 3, "40": 3, "42": 2, "44": 1 };

describe("resolverGradeDistribuicaoComprado — sem card (modelo_grades vazio)", () => {
  it("deriva os tamanhos da proporção (>0) quando a grade do card vem vazia", () => {
    const r = resolverGradeDistribuicaoComprado({ tamanhosCard: [], tamanhosCadastro: TAMANHOS, proporcao: PROP, acessorio: false, tipo: "numero" });
    expect(r.tamanhosGrade).toEqual(TAMANHOS);
    expect(r.gradeVazia).toBe(false);
  });
  it("ignora tamanhos com proporção 0", () => {
    const r = resolverGradeDistribuicaoComprado({ tamanhosCard: [], tamanhosCadastro: TAMANHOS, proporcao: { "36": 2, "38": 1, "40": 0 }, acessorio: false, tipo: "numero" });
    expect(r.tamanhosGrade).toEqual(["36", "38"]);
    expect(r.gradeVazia).toBe(false);
  });
  it("sem proporção (Σ=0) → gradeVazia", () => {
    const r = resolverGradeDistribuicaoComprado({ tamanhosCard: [], tamanhosCadastro: TAMANHOS, proporcao: {}, acessorio: false, tipo: "numero" });
    expect(r.tamanhosGrade).toEqual([]);
    expect(r.gradeVazia).toBe(true);
  });
  it("com grade do card preenchida, mantém a do card", () => {
    const r = resolverGradeDistribuicaoComprado({ tamanhosCard: ["38", "40"], tamanhosCadastro: TAMANHOS, proporcao: PROP, acessorio: false, tipo: "numero" });
    expect(r.tamanhosGrade).toEqual(["38", "40"]);
    expect(r.gradeVazia).toBe(false);
  });
  it("acessório = UN e nunca bloqueado por proporção", () => {
    const r = resolverGradeDistribuicaoComprado({ tamanhosCard: [], tamanhosCadastro: [], proporcao: {}, acessorio: true, tipo: "letra" });
    expect(r.tamanhosGrade).toEqual(["UN"]);
    expect(r.gradeVazia).toBe(false);
  });
});

describe("motivoDesabilitarDistribuir", () => {
  const base = { erro: false, temCores: true, pronto: true, gradeVazia: false };
  it("sem card (nada de modelo_id no gate), com proporção e cores → HABILITADO (null)", () => {
    expect(motivoDesabilitarDistribuir(base)).toBeNull();
  });
  it("sem proporção → msg nova", () => {
    expect(motivoDesabilitarDistribuir({ ...base, gradeVazia: true })).toBe("Preencha a proporção de grade");
  });
  it("sem cores / erro / carregando mantêm os motivos", () => {
    expect(motivoDesabilitarDistribuir({ ...base, temCores: false })).toBe("Adicione as cores antes de distribuir");
    expect(motivoDesabilitarDistribuir({ ...base, erro: true })).toBe("Não foi possível carregar a grade — recarregue a página");
    expect(motivoDesabilitarDistribuir({ ...base, pronto: false })).toBe("Carregando a grade…");
  });
});

describe("PA e PI — fiação (sem gate !modelo_id)", () => {
  for (const [nome, arq] of [["PA", "src/components/produto-acabado/ProdutoCard.tsx"], ["PI", "src/components/produto-importado/ProdutoImportadoCard.tsx"]] as const) {
    const src = readFileSync(arq, "utf8");
    it(`${nome}: gatilho não depende de modelo_id e usa o motivo/grade derivados`, () => {
      expect(src).not.toContain("Crie o card no Planejamento e preencha a grade para distribuir");
      expect(src).toContain("motivoDesabilitarDistribuir(");
      expect(src).toContain("resolverGradeDistribuicaoComprado(");
      expect(src).toContain("tamanhosGrade: distGrade.tamanhosGrade");
    });
  }
  it("hook: sem card fica 'pronto' (não trava em Carregando)", () => {
    const src = readFileSync("src/components/shared/useDistribuicaoComprado.ts", "utf8");
    expect(src).toMatch(/if \(!modeloId\) return \{ \.\.\.VAZIO, pronto: true \}/);
  });
});
