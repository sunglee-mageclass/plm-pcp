import { describe, it, expect } from "vitest";
import { montarLabelByNumero } from "@/components/producao/cad/montar-label-by-numero";

describe("montarLabelByNumero (grade da Ficha: cor base + apelido por POSIÇÃO)", () => {
  it("variantes em ordem 1..N -> rótulo com cor e apelido", () => {
    const m = montarLabelByNumero([
      { ordem: 1, variante_cor: "Azul", variante_apelido: "Marinho" },
      { ordem: 2, variante_cor: "Verde", variante_apelido: null },
    ]);
    expect(m).toEqual({ 1: "1 - Azul - Marinho", 2: "2 - Verde" });
  });

  it("ordem fora de 1..N (5, 9) ainda casa 1 e 2 pela posição", () => {
    const m = montarLabelByNumero([
      { ordem: 9, variante_cor: "Verde" },
      { ordem: 5, variante_cor: "Azul" },
    ]);
    expect(m[1]).toBe("1 - Azul");
    expect(m[2]).toBe("2 - Verde");
    expect(m[5]).toBeUndefined();
    expect(m[9]).toBeUndefined();
  });

  it("embed sem ORDER BY: ordena por ordem antes de indexar", () => {
    const m = montarLabelByNumero([
      { ordem: 3, variante_cor: "C" },
      { ordem: 1, variante_cor: "A" },
      { ordem: 2, variante_cor: "B" },
    ]);
    expect(m).toEqual({ 1: "1 - A", 2: "2 - B", 3: "3 - C" });
  });

  it("variante sem cor/apelido/nome -> só o número", () => {
    expect(montarLabelByNumero([{ ordem: 1 }, { ordem: 2, variante_cor: "Rosa" }])).toEqual({ 1: "1", 2: "2 - Rosa" });
  });

  it("sem variantes / undefined -> vazio (cai em 'Variante N' na tela)", () => {
    expect(montarLabelByNumero([])).toEqual({});
    expect(montarLabelByNumero(undefined)).toEqual({});
  });
});
