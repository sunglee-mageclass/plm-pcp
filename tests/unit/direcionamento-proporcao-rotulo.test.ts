import { describe, expect, test } from "vitest";
import { rotuloProporcao } from "@/lib/direcionamento/proporcao-rotulo";

describe("rotuloProporcao", () => {
  test("formata a proporção lida juntando os pesos não-zero", () => {
    expect(rotuloProporcao({ proporcao: [1, 1, 2, 2, 1, 1], foraDoPadrao: false, erro: 0, metodo: "marca" })).toBe("1-1-2-2-1-1");
    expect(rotuloProporcao({ proporcao: [0, 1, 1, 2, 2, 1], foraDoPadrao: false, erro: 0, metodo: "marca" })).toBe("1-1-2-2-1");
  });
  test("sem leitura / toda-zero / acessório vira travessão", () => {
    expect(rotuloProporcao(undefined)).toBe("—");
    expect(rotuloProporcao({ proporcao: [0, 0, 0], foraDoPadrao: false, erro: 0, metodo: "vazia" })).toBe("—");
    expect(rotuloProporcao({ proporcao: [], foraDoPadrao: false, erro: 0, metodo: "vazia" })).toBe("—");
  });
});
