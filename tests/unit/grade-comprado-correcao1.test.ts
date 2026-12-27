// @vitest-environment node
// E2 (Task 9, correção rodada 1) — A-2: a coluna Real de "Planejada × Real" vem do CAD (`cad_grades.grades_reais`); A-3: o texto da recusa do servidor com o NOME da cor; A-5: o aviso da grade devolvida.
// Os trechos de tela (select do `plan-cq`, efeito de descarte, bloco Planejada × Real) são conferidos no texto do código.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { gradeRealDoCad, textoGradeDescartadaPeloDono, textoGradeForaProporcaoDoErro } from "@/components/planejamento/planejamento-detail/grade-comprado-ui";

describe("gradeRealDoCad — a real autoritativa (A-2)", () => {
  it("usa `grades_reais` por cor (variante_numero = ordem), só nas cores com `grade_total_real`", () => {
    const real = gradeRealDoCad([
      { variante_numero: 0, grades_reais: { "38|P": 10, "40|M": 12 }, grade_total_real: 22 },
      { variante_numero: 1, grades_reais: { "38|P": 3 }, grade_total_real: null }, // sem real lançada: vale a planejada, não entra
      { variante_numero: 2, grades_reais: { "38|P": 4.6, "40|M": -2 }, grade_total_real: 5 },
    ]);
    expect(real).toEqual({ 0: { "38|P": 10, "40|M": 12 }, 2: { "38|P": 5, "40|M": 0 } });
  });
  it("caso só-CQ (sem item recebido na OC): a real do CAD aparece", () => {
    expect(gradeRealDoCad([{ variante_numero: 0, grades_reais: { UN: 7 }, grade_total_real: 7 }])).toEqual({ 0: { UN: 7 } });
  });
  it("nada lançado / sem CAD / dado malformado → null (a tela mostra '—'), nunca lança", () => {
    expect(gradeRealDoCad(null)).toBeNull();
    expect(gradeRealDoCad(undefined)).toBeNull();
    expect(gradeRealDoCad([])).toBeNull();
    expect(gradeRealDoCad([{ variante_numero: 0, grades_reais: null, grade_total_real: null }])).toBeNull();
    expect(gradeRealDoCad("x")).toBeNull();
    expect(gradeRealDoCad([{ variante_numero: "a", grades_reais: {}, grade_total_real: 1 }, null, 5])).toBeNull();
    expect(gradeRealDoCad([{ variante_numero: 0, grades_reais: [1, 2], grade_total_real: 0 }])).toEqual({ 0: {} });
    expect(gradeRealDoCad([{ variante_numero: 0, grades_reais: { P: "abc" }, grade_total_real: 0 }])).toEqual({ 0: { P: 0 } });
  });
  it("a tela: o `plan-cq` traz `cad_grades` na MESMA consulta (sem consulta por cor), o hook devolve `gradeReal` e o bloco lê dele", () => {
    const det = readFileSync("src/components/planejamento/PlanejamentoDetail.tsx", "utf8");
    expect(det).toContain("cad_grades(variante_numero, grades_reais, grade_total_real)");
    expect(det).toContain("gradeRealDoCad((cqInfo as any)?.cad_grades)");
    expect(det).toContain("real: gradeRealCad");
    expect(readFileSync("src/components/planejamento/planejamento-detail/useGradeComprado.ts", "utf8")).toContain("gradeReal: cq?.real ?? null");
    // T9-h: a coluna Real vem SÓ do CAD — sem a reserva pela OC (`gradeRealDoOc` foi apagada).
    const rev = readFileSync("src/components/planejamento/planejamento-detail/RevendaSetores.tsx", "utf8");
    expect(rev).toContain("const real = gc.gradeReal ?? {};");
    expect(rev).not.toContain("gradeRealDoOc");
    expect(readFileSync("src/components/planejamento/planejamento-detail/grade-comprado-ui.ts", "utf8")).not.toContain("gradeRealDoOc");
  });
});

describe("textoGradeForaProporcaoDoErro — o nome da cor na recusa do servidor (A-3)", () => {
  const nome = (o: number) => (o === 1 ? "Rosa" : null);
  const erro = (message: string, code = "P0001") => ({ code, message });
  it("`v1` → a cor de ordem 1 pelo nome; não repete a linha esperada do servidor", () => {
    expect(textoGradeForaProporcaoDoErro(erro('grade_fora_proporcao: v1 esperado {"38|P": 3}'), nome)).toBe("Verifique a proporção. A cor Rosa não segue a proporção do produto.");
  });
  it("cor sem nome conhecido → 'Cor <ordem>'; produto sem proporção (esperado {}) → o texto de definir a proporção", () => {
    expect(textoGradeForaProporcaoDoErro(erro('grade_fora_proporcao: v3 esperado {"P": 1}'), nome)).toBe("Verifique a proporção. A cor Cor 3 não segue a proporção do produto.");
    expect(textoGradeForaProporcaoDoErro(erro("grade_fora_proporcao: v0 esperado {}"), nome)).toBe("Defina a proporção no produto antes de preencher a grade.");
  });
  it("outro erro ou mensagem ilegível → null (vale o texto geral de `mensagemErro`)", () => {
    expect(textoGradeForaProporcaoDoErro(erro("grade_pela_oc: 1"), nome)).toBeNull();
    expect(textoGradeForaProporcaoDoErro(erro("grade_fora_proporcao: lixo"), nome)).toBeNull();
    expect(textoGradeForaProporcaoDoErro(erro('grade_fora_proporcao: v1 esperado {"P": 1}', "42501"), nome)).toBeNull();
    expect(textoGradeForaProporcaoDoErro(null, nome)).toBeNull();
  });
});

describe("A-5 — o dono chega ao vivo com a grade suja: descarta só a grade e avisa", () => {
  it("o texto diz o produto, a OC e que o resto do rascunho fica", () => {
    expect(textoGradeDescartadaPeloDono("oc", "Vestido Lis", "OC-12")).toBe(
      "Este produto (Vestido Lis) agora está numa OC (nº OC-12) e é a OC que manda na grade: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.");
    expect(textoGradeDescartadaPeloDono("real", " ", null)).toBe(
      "Este produto já foi recebido e a grade planejada não muda mais: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.");
  });
  it("a tela: efeito só com dono oc/real + grade suja + nenhum Salvar em voo; reaproveita `recarregarDoServidor` (a saída do lacre) e avisa só se algo voltou", () => {
    const det = readFileSync("src/components/planejamento/PlanejamentoDetail.tsx", "utf8");
    const i = det.indexOf("const donoAoVivo = gradeComprado.dono.estado;");
    expect(i).toBeGreaterThan(0);
    const trecho = det.slice(i, i + 2400);
    expect(trecho).toContain('(donoAoVivo !== "oc" && donoAoVivo !== "real") || !gradeRevendaDirty || save.isPending');
    expect(trecho).toContain("await gradeComprado.recarregarDoServidor(");
    expect(trecho).toContain("[donoAoVivo, gradeRevendaDirty, save.isPending]");
  });
  it("M-2 (rodada 2): depois da espera da releitura, confere DE NOVO se o dono ainda é oc/real (como o lacre com `aindaLacrado`); se a OC foi desligada no meio, a grade digitada fica e nada é avisado", () => {
    const det = readFileSync("src/components/planejamento/PlanejamentoDetail.tsx", "utf8");
    const trecho = det.slice(det.indexOf("const donoAoVivo = gradeComprado.dono.estado;"), det.indexOf("[donoAoVivo, gradeRevendaDirty, save.isPending]"));
    // o dono ATUAL vem de um ref reescrito a cada renderização (a releitura é assíncrona: o `donoAoVivo` do closure é o de ANTES da espera)
    expect(trecho).toContain("donoAgoraRef.current = { estado: donoAoVivo, ocNumero: donoOcNumeroAoVivo };");
    expect(trecho).toContain('gradeComprado.recarregarDoServidor(() => donoAgoraRef.current.estado === "oc" || donoAgoraRef.current.estado === "real")');
    // o aviso nomeia o dono de DEPOIS da espera e só sai se ele ainda é oc/real
    expect(trecho).toContain('if (mudou && (dono.estado === "oc" || dono.estado === "real")) toast.warning(textoGradeDescartadaPeloDono(dono.estado, nome, dono.ocNumero));');
    // a guarda é a mesma do lacre: `recarregarDoServidor` devolve false SEM semear quando a conferência recusa (testes do lacre: `lacrado-grade-comprado`)
    const hook = readFileSync("src/components/planejamento/planejamento-detail/useGradeComprado.ts", "utf8");
    expect(hook).toContain("if (aindaLacrado && !aindaLacrado()) return false;");
  });
});
