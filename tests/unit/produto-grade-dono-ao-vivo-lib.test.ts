// Task 10, I1/I3 (E2): o aviso quando o DONO da grade chega ao vivo + os predicados da recusa por dono (puros).
import { describe, it, expect } from "vitest";
import { TEXTO_GRADE_REAL_EXISTE } from "@/lib/grade-comprado";
import { ehMotivoGradePeloDono } from "@/lib/grade-dono-recusa";
import { ehRecusaGradePeloDono, textoGradeVoltouPeloDono } from "@/lib/produto-grade/grade-revenda";

describe("textoGradeVoltouPeloDono", () => {
  it("OC: nome + texto da OC (com o nº) + a grade voltou ao valor salvo", () => {
    expect(textoGradeVoltouPeloDono({ estado: "oc", ocNumero: "BELDIV-7" }, "Camisa Linho")).toBe(
      "Camisa Linho: Este produto está numa OC encomendada e é a OC que manda na grade. Ajuste pela OC nº BELDIV-7. A grade que você digitou voltou ao valor salvo.",
    );
  });
  it("OC sem número: 'Ajuste pela OC.'", () => {
    expect(textoGradeVoltouPeloDono({ estado: "oc", ocNumero: null }, "Camisa")).toContain("Ajuste pela OC. A grade que você digitou voltou ao valor salvo.");
  });
  it("recebido: o texto do recebido; sem nome, sem o 'Nome:'", () => {
    expect(textoGradeVoltouPeloDono({ estado: "real", ocNumero: "BELDIV-7" }, null)).toBe(`${TEXTO_GRADE_REAL_EXISTE} A grade que você digitou voltou ao valor salvo.`);
  });
  it("livre ou sem dono: nada a avisar (null)", () => {
    expect(textoGradeVoltouPeloDono({ estado: "livre", ocNumero: null }, "X")).toBeNull();
    expect(textoGradeVoltouPeloDono(null, "X")).toBeNull();
  });
});

describe("recusa por dono da grade (motivo cru do banco)", () => {
  it("`grade_pela_oc: <nº>` e `grade_real_existe` são dono; proporção, lacre e texto livre não", () => {
    expect(ehMotivoGradePeloDono("grade_pela_oc: BELDIV-9")).toBe(true);
    expect(ehMotivoGradePeloDono("grade_pela_oc")).toBe(true);
    expect(ehMotivoGradePeloDono("grade_real_existe")).toBe(true);
    expect(ehMotivoGradePeloDono('grade_fora_proporcao: v1 esperado {"36|PP": 1}')).toBe(false);
    expect(ehMotivoGradePeloDono("lacrado_grade_travada")).toBe(false);
    expect(ehMotivoGradePeloDono("grade_pela_ocupacao")).toBe(false);
    expect(ehMotivoGradePeloDono(undefined)).toBe(false);
  });
  it("erro do servidor: pela `message`", () => {
    expect(ehRecusaGradePeloDono({ code: "P0001", message: "grade_pela_oc: BELDIV-9" })).toBe(true);
    expect(ehRecusaGradePeloDono({ code: "P0001", message: "grade_real_existe" })).toBe(true);
    expect(ehRecusaGradePeloDono({ code: "P0409", message: "rev" })).toBe(false);
    expect(ehRecusaGradePeloDono(null)).toBe(false);
  });
});
